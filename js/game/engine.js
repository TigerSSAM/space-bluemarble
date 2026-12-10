// 게임 진행 담당(혼자 모드 또는 온라인 방장 브라우저).
// 행동에 무작위 값을 붙여 rules.js에 넘기고, 결과(사건 목록 + 공개 상태)를 내보낸다.
// 퀴즈 시간 제한, 가로채기 대기, 컴퓨터 차례를 여기서 처리한다.

import { applyAction, whoMustAct, playerById, timedNeed, autoChoice, SYSTEM_ACTIONS } from './rules.js';
import { publicState } from './state.js';
import { decideAI, aiWantsBuzz } from './ai.js';
import { ECONOMY } from '../data/board.js';

// 가려진 탭에서도 늦지 않는 타이머.
// 브라우저는 가려진 탭의 setTimeout을 1초, 오래 가려 두면 1분에 한 번까지 늦춘다.
// 방장 탭이 가려지면 컴퓨터 차례·자동 굴리기·퀴즈 시간이 모두 늦어지므로, 늦춰지지 않는 워커 안에서 시간을 잰다.
// 워커를 못 쓰는 곳에서는 setTimeout을 쓴다.
let clock = null;
function getClock() {
  if (clock) return clock;
  try {
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined') throw new Error('no worker');
    const src = 'const t={};onmessage=(e)=>{const d=e.data;if(d.ms==null){clearTimeout(t[d.id]);delete t[d.id];return;}'
      + 't[d.id]=setTimeout(()=>{delete t[d.id];postMessage(d.id);},d.ms);};';
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const w = new Worker(url);
    const cbs = new Map();
    let seq = 0;
    w.onmessage = (e) => {
      const fn = cbs.get(e.data);
      cbs.delete(e.data);
      if (fn) fn();
    };
    w.onerror = () => { clock = fallbackClock; };
    clock = {
      set(fn, ms) { const id = ++seq; cbs.set(id, fn); w.postMessage({ id, ms }); return id; },
      clear(id) { if (cbs.delete(id)) w.postMessage({ id }); },
    };
  } catch (e) {
    clock = fallbackClock;
  }
  return clock;
}
const fallbackClock = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) };

export class Engine {
  // emit(batch): batch = { events, state(공개용), version }
  constructor({ state, questions, emit, online = false }) {
    this.state = restoreSecrets(state, questions);
    this.questions = questions;
    this.emit = emit;
    this.online = online;
    this.timers = [];
    this.scheduledVersion = -1;
    this.disconnected = new Set();
    this.offSince = new Map();   // pid → 연결이 끊긴 때
    this.rollClock = null;       // 자동 굴리기 시간을 재기 시작한 때 { key, at }
    this.destroyed = false;
    this.grace = online ? 1.5 : 0.4;
  }

  destroy() {
    this.destroyed = true;
    this.clearTimers();
  }

  clearTimers() {
    const c = getClock();
    for (const t of this.timers) c.clear(t);
    this.timers = [];
  }

  later(ms, fn) {
    const c = getClock();
    const id = c.set(() => {
      this.timers = this.timers.filter((x) => x !== id);
      if (!this.destroyed) fn();
    }, Math.max(0, ms));
    this.timers.push(id);
  }

  // 화면(UI)이나 다른 사람이 보낸 행동. 시스템 행동은 받지 않는다
  submit(action, fromPid) {
    if (!action || SYSTEM_ACTIONS.includes(action.type)) return false;
    return this.dispatch({ ...action, pid: fromPid });
  }

  dispatch(action) {
    if (this.destroyed) return false;
    // 'start'는 카드 더미 섞기에 많이 쓰므로 넉넉히 준다
    const n = action.type === 'start' ? 160 : 64;
    const a = { ...action, rand: Array.from({ length: n }, () => Math.random()) };
    const res = applyAction(this.state, a, { questions: this.questions });
    if (!res.ok) {
      if (a.type !== 'buzz') console.info('무시된 행동', a.type, res.error);
      return false;
    }
    this.state = res.state;
    this.clearTimers();
    this.scheduledVersion = -1;
    this.emit({ events: res.events, state: publicState(this.state), version: this.state.version });
    return true;
  }

  start() {
    return this.dispatch({ type: 'start', pid: 'system' });
  }

  // 화면이 연출을 다 보여 준 뒤 부른다 → 그때부터 시간 재기·컴퓨터 행동
  onIdle(version) {
    if (this.destroyed || version !== this.state.version) return;
    if (this.scheduledVersion === version) return;
    this.scheduledVersion = version;
    this.schedule();
  }

  isAI(pid) {
    const p = playerById(this.state, pid);
    return !!(p && p.isAI);
  }

  needsProxy(pid) {
    return this.disconnected.has(pid);
  }

  // 끊긴 사람 대신 둘 때의 기다림: 끊긴 뒤 30초까지는 돌아오기를 기다리고,
  // 그 뒤로는(다음 차례들도) 1초 뒤 바로 대신 둔다. 다시 들어왔다 또 끊기면 다시 30초
  proxyDelay(pid) {
    if (!this.offSince.has(pid)) this.offSince.set(pid, Date.now());
    return Math.max(1000, this.offSince.get(pid) + ECONOMY.disconnectWaitSeconds * 1000 - Date.now());
  }

  setDisconnected(pid, off) {
    if (off) {
      this.disconnected.add(pid);
      if (!this.offSince.has(pid)) this.offSince.set(pid, Date.now());
    } else {
      this.disconnected.delete(pid);
      this.offSince.delete(pid);
    }
    // 상황이 바뀌었으니 다시 계획
    if (this.scheduledVersion === this.state.version) {
      this.clearTimers();
      this.schedule();
    }
  }

  aiAct(pid, delay) {
    const v = this.state.version;
    this.later(delay, () => {
      if (this.state.version !== v) return;
      const act = decideAI(this.state, pid, Math.random);
      if (act) this.dispatch(act);
    });
  }

  // 결정 제한 시간: 그 사람 화면이 5초 뒤 스스로 고른다(화면마다 연출이 끝나는 때가 달라서).
  // 화면이 멈췄거나(탭을 가림) 연결이 끊긴 경우를 대비해 방장이 조금 더 기다렸다가 대신 고른다
  actDeadline({ key, seconds }) {
    if (!this.rollClock || this.rollClock.key !== key) this.rollClock = { key, at: Date.now() };
    const extra = this.online ? ECONOMY.actGraceOnline : this.grace;
    return Math.max(0, this.rollClock.at + (seconds + extra) * 1000 - Date.now());
  }

  // 대신 고르기. 무작위로 고른 것이 안 되면 컴퓨터 방식으로 고른다
  autoAct(pid) {
    const a = autoChoice(this.state, pid, Math.random);
    if (a && this.dispatch(a)) return;
    const b = decideAI(this.state, pid, Math.random);
    if (b) this.dispatch({ ...b, auto: true, at: this.state.version });
  }

  schedule() {
    const s = this.state;
    if (s.phase === 'gameover' || s.phase === 'setup') return;
    const need = whoMustAct(s);
    const v = s.version;
    const q = s.quiz;
    const timed = timedNeed(s);

    if (need.kind === 'order') {
      // 컴퓨터는 조금씩 뒤에, 사람은 제한 시간이 지나면 한꺼번에 대신 굴린다
      for (const pid of need.actors) {
        if (this.isAI(pid)) {
          this.later(500 + Math.random() * 1500, () => {
            if (this.state.phase === 'order' && whoMustAct(this.state).actors.includes(pid)) {
              this.dispatch({ type: 'orderRoll', pid, at: this.state.version });
            }
          });
        }
      }
      this.later(this.actDeadline(timed), () => {
        const st = this.state;
        if (st.phase !== 'order' || !st.orderRoll || `order:${st.orderRoll.round}` !== timed.key) return;
        for (const pid of whoMustAct(this.state).actors) {
          if (this.state.phase !== 'order') break;
          this.dispatch({ type: 'orderRoll', pid, auto: true, at: this.state.version });
        }
      });
      return;
    }

    if (need.kind === 'quizAnswer') {
      const stage = q.stage;
      const ms = (ECONOMY.quizSeconds + this.grace) * 1000;
      this.later(ms, () => {
        if (this.state.version === v) this.dispatch({ type: 'quizTimeout', pid: 'system', quizId: q.id, stage });
      });
      for (const pid of need.actors) {
        if (this.isAI(pid)) this.aiAct(pid, 1800 + Math.random() * 4500);
        else if (this.needsProxy(pid)) this.aiAct(pid, 6000);
      }
      return;
    }

    if (need.kind === 'intercept') {
      const ms = (ECONOMY.interceptSeconds + this.grace) * 1000;
      this.later(ms, () => {
        if (this.state.version === v) this.dispatch({ type: 'interceptEnd', pid: 'system', quizId: q.id });
      });
      for (const pid of need.actors) {
        const p = playerById(s, pid);
        if (p && p.isAI && aiWantsBuzz(p, Math.random)) {
          this.later(900 + Math.random() * 3200, () => {
            if (this.state.version === v) this.buzz(pid);
          });
        }
      }
      return;
    }

    if (need.kind === 'reveal') {
      this.later(ECONOMY.revealSeconds * 1000, () => {
        if (this.state.version === v) this.dispatch({ type: 'continue', pid: 'system', quizId: q.id });
      });
      return;
    }

    const pid = need.actors[0];
    if (!pid) return;
    if (this.isAI(pid)) { this.aiAct(pid, 650); return; }
    if (this.needsProxy(pid)) this.aiAct(pid, this.proxyDelay(pid));
    if (timed) {
      this.later(this.actDeadline(timed), () => {
        if (this.state.version === v) this.autoAct(pid);
      });
    }
  }

  // 가로채기(혼자 모드 또는 방장이 트랜잭션 결과로 부름)
  buzz(pid) {
    const q = this.state.quiz;
    if (!q || q.stage !== 'intercept') return false;
    return this.dispatch({ type: 'buzz', pid, quizId: q.id });
  }
}

// 공개 상태에서 빠진 퀴즈 정답·해설을 문제 은행에서 되살린다(방장이 바뀌었을 때)
export function restoreSecrets(state, questions) {
  const s = JSON.parse(JSON.stringify(state));
  const q = s.quiz;
  if (q && (q.answer == null || q.explain == null)) {
    const src = (questions || []).find((x) => x.id === q.qid);
    if (src) {
      if (q.answer == null) q.answer = q.choices.indexOf(src.choices[0]);
      if (q.explain == null) q.explain = src.explain;
    }
    if (q.answers) {
      // 누가 답했는지만 남아 있으면 답은 알 수 없으므로 오답으로 처리
      for (const k of Object.keys(q.answers)) if (q.answers[k] === true) q.answers[k] = -1;
    }
  }
  return s;
}
