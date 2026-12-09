// 게임 진행 담당(혼자 모드 또는 온라인 방장 브라우저).
// 행동에 무작위 값을 붙여 rules.js에 넘기고, 결과(사건 목록 + 공개 상태)를 내보낸다.
// 퀴즈 시간 제한, 가로채기 대기, 컴퓨터 차례를 여기서 처리한다.

import { applyAction, whoMustAct, playerById, SYSTEM_ACTIONS } from './rules.js';
import { publicState } from './state.js';
import { decideAI, aiWantsBuzz } from './ai.js';
import { ECONOMY } from '../data/board.js';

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
    this.destroyed = false;
    this.grace = online ? 1.5 : 0.4;
  }

  destroy() {
    this.destroyed = true;
    this.clearTimers();
  }

  clearTimers() {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }

  later(ms, fn) {
    const id = setTimeout(() => {
      this.timers = this.timers.filter((x) => x !== id);
      if (!this.destroyed) fn();
    }, ms);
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

  // 끊긴 사람 대신 둘 때의 기다림: 그 사람 차례가 오면 한 번만 30초 기다리고,
  // 같은 턴의 다음 결정(사기, 넘기기 등)은 1초 뒤 바로 한다
  proxyDelay(pid) {
    const s = this.state;
    const key = `${s.round}:${s.turnIndex}:${pid}`;
    if (!this.proxyClock || this.proxyClock.key !== key) this.proxyClock = { key, at: Date.now() };
    return Math.max(1000, this.proxyClock.at + ECONOMY.disconnectWaitSeconds * 1000 - Date.now());
  }

  setDisconnected(pid, off) {
    if (off) this.disconnected.add(pid);
    else this.disconnected.delete(pid);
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

  schedule() {
    const s = this.state;
    if (s.phase === 'gameover' || s.phase === 'setup') return;
    const need = whoMustAct(s);
    const v = s.version;
    const q = s.quiz;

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
    if (this.isAI(pid)) this.aiAct(pid, 650);
    else if (this.needsProxy(pid)) this.aiAct(pid, this.proxyDelay(pid));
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
