// rules.js가 돌려준 사건 목록을 차례로 연출하고, 내 차례면 고를 것을 보여 준다.
import * as THREE from 'three';
import { TILES, MOON_PHASES, SUN_STAGES, SUNSPOT_NOTE, ECONOMY, PLAYER_COLORS, BOARD_SIZE } from '../data/board.js';
import { findMissionCard, findEventCard, ZODIAC } from '../data/cards.js';
import {
  whoMustAct, playerById, currentPlayer, buildCost, canExchangeZodiac, BUILDING_NAMES, tollFor, timedNeed, autoChoice,
} from '../game/rules.js';
import { sfx } from '../audio/sfx.js';
import { anim } from '../three/anim.js';
import { tileCenter } from '../three/board.js';
import { chip, esc, pname } from './hud.js';
import {
  QuizView, MissionView, StudyView, showEventCard, showZodiac, showRoulette, playEclipse, hideCardShow, KIND_NAMES,
} from './overlays.js';

const $ = (id) => document.getElementById(id);
// 건너뛰는 중(탭이 가려졌을 때 포함)에는 바로 끝낸다(가려진 탭은 setTimeout(0)도 1초씩 늦어진다)
const sleep = (ms) => (anim.skipping ? Promise.resolve() : new Promise((r) => setTimeout(r, ms / anim.speed)));

export class Presenter {
  constructor({ board, hud }) {
    this.board = board;
    this.hud = hud;
    this.quiz = new QuizView();
    this.mission = new MissionView();
    this.study = new StudyView();
    this.study.onClose = () => this.send({ type: 'studyClose' });
    this.study.onAnswer = (choice) => this.send({ type: 'studyAnswer', choice });
    this.queue = [];
    this.playing = false;
    this.state = null;
    this.myId = null;
    this.session = null;
    this.onGameOver = null;
    this.onIdle = null;
    this.lastShownVersion = -1;
    this.pendingDanuri = false;
    this.targetMode = null;

    $('skip-btn').onclick = (e) => { e.stopPropagation(); this.skip(); };
    // 탭이 가려지면(다른 탭·창 최소화) 브라우저가 화면 그리기를 멈춘다.
    // 그때는 연출을 건너뛰어, 방장 기기가 연출에 묶여 게임 전체가 멈추지 않게 한다
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.playing) this.skip(); });
    // 화면을 클릭하면 연출 건너뛰기
    board.renderer.domElement.addEventListener('pointerdown', (e) => { this.downAt = this.playing ? { x: e.clientX, y: e.clientY } : null; });
    board.renderer.domElement.addEventListener('pointerup', (e) => {
      const d = this.downAt;
      this.downAt = null;
      if (this.playing && d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) this.skip();
    });
    board.onTileClick = (id) => this.tileClicked(id);

    $('act-roll').onclick = () => this.send({ type: 'roll', at: this.state ? this.state.version : undefined });
    $('act-buy').onclick = () => this.send({ type: 'buy' });
    $('act-build').onclick = () => this.send({ type: 'build' });
    $('act-end').onclick = () => {
      const need = this.state && whoMustAct(this.state);
      if (need && need.kind === 'buy') this.send({ type: 'pass' });
      else this.send({ type: 'endTurn' });
    };
    $('act-card').onclick = () => this.useStoredCard();
    $('act-zodiac').onclick = () => this.send({ type: 'exchangeZodiac' });
    document.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && this.state && whoMustAct(this.state).kind === 'intercept' && !$('quiz-buzz').disabled && $('quiz').hidden === false) return;
    });
  }

  attach(session, myId) {
    this.session = session;
    this.myId = myId;
    this.hud.myId = myId;
    this.queue = [];
    this.playing = false;
    this.state = null;
    this.lastShownVersion = -1;
    this.study.hide();
  }

  // 내 자리(pid)가 나중에 정해졌을 때(다른 기기에서 자리를 되찾은 경우)
  setMe(myId) {
    if (!myId || this.myId === myId) return;
    this.myId = myId;
    this.hud.myId = myId;
    if (this.state && !this.playing) {
      this.hud.render(this.state);
      this.clearPrompt();
      this.showPrompt(this.state);
    }
  }

  send(action) {
    if (!this.session) return;
    sfx.click();
    this.clearPrompt();
    this.session.send(action);
  }

  isMine(pid) {
    return pid === this.myId;
  }

  skip() {
    if (!this.playing) return;
    anim.skipping = true;
    anim.skipAll();
  }

  enqueue(batch) {
    this.queue.push(batch);
    if (!this.playing) this.run();
  }

  async run() {
    this.playing = true;
    while (this.queue.length) {
      const batch = this.queue.shift();
      if (this.state && batch.version <= this.state.version) continue;
      const prev = this.state;
      this.state = batch.state;
      // 중간에 들어왔거나(첫 상태) 말이 아직 없으면 보드를 상태에 맞춘다
      const hasStart = batch.events.some((e) => e.t === 'gameStart');
      if (!hasStart && Object.keys(this.board.pieces).length !== batch.state.players.length) {
        this.board.resetBoard();
        this.board.setPlayers(batch.state.players);
        this.board.syncState(batch.state);
        this.board.setMoonPhase(batch.state.moonPhase, false);
      }
      this.setSpeed(batch.state);
      $('skip-btn').hidden = false;
      this.clearPrompt();
      for (const ev of batch.events) {
        if (document.hidden) anim.skipping = true;
        try {
          await this.play(ev, batch.state, prev);
        } catch (e) {
          console.error('연출 오류', ev, e);
        }
      }
      anim.skipping = false;
      $('skip-btn').hidden = true;
      this.board.syncState(batch.state);
      this.hud.render(batch.state);
      if (batch.state.phase === 'gameover') {
        this.playing = false;
        if (this.onGameOver) this.onGameOver(batch.state);
        return;
      }
    }
    this.playing = false;
    anim.speed = 1;
    this.showPrompt(this.state);
    if (this.onIdle && this.state) this.onIdle(this.state.version);
  }

  setSpeed(s) {
    // 컴퓨터 차례는 1.5배 빠르게
    const cur = s.turn ? playerById(s, s.turn.pid) : null;
    anim.speed = cur && cur.isAI ? 1.5 : 1;
  }

  // 사건 → 연출
  async play(ev, s, prev) {
    const b = this.board;
    const H = this.hud;
    const P = (pid) => playerById(s, pid);
    const name = (pid) => pname(s, pid);
    const pieceScreen = (pid) => b.toScreen(b.piecePos(pid).add(new THREE.Vector3(0, 1.3, 0)));
    const money = (pid, amount) => {
      if (!amount) return;
      const sc = pieceScreen(pid);
      H.floater(sc.x, sc.y, `${amount > 0 ? '+' : ''}${amount}C`, amount > 0);
    };

    switch (ev.t) {
      case 'autoPick': {
        const what = {
          endTurn: '넘기기', pass: '안 사고 넘기기', buy: '사기', build: '짓기',
          tollPay: '통행료 내기', tollQuiz: '협상 퀴즈 도전', tollZodiac: '별자리 카드 쓰기', tollPass: '통행료 면제권 쓰기',
          jailQuiz: '탈출 퀴즈', jailPay: '복구비 내기', jailRoll: '탈출 주사위',
          danuriBoard: ev.yes ? '다누리 탑승' : '다누리 타지 않기',
          danuriPick: ev.tile != null && TILES[ev.tile] ? `${TILES[ev.tile].name}(으)로 이동` : '칸 고르기',
          adjust: ev.delta > 0 ? '궤도 수정 +1' : ev.delta < 0 ? '궤도 수정 -1' : '궤도 수정 안 함',
          missionPick: ev.slot != null ? `미션 카드 ${ev.slot + 1}번` : '미션 카드',
          target: ev.value != null && TILES[ev.value] ? TILES[ev.value].name : ev.value && P(ev.value) ? P(ev.value).name : '무작위 대상',
          discard: '보관 카드 버리기', useTicket: '다누리 탑승권', exchangeZodiac: '별자리 교환',
          studyClose: '천체 설명 카드 닫기', studyTimeout: '확인 문제 시간 초과(오답)',
        }[ev.type] || '자동 선택';
        H.toast(`⏱ ${name(ev.pid)}: 시간이 다 돼 '${what}' (자동)`);
        break;
      }

      case 'orderStart':
        H.banner('🎲 순서 정하기<small>주사위 2개의 합이 큰 사람부터 1번이에요</small>', 1800);
        H.renderOrder(s);
        await sleep(900);
        break;

      case 'orderDice': {
        sfx.dice(0.5);
        H.renderOrder(s, ev.pid);
        // 주사위 눈이 잠깐 굴러가다 멈추는 모습
        const el = document.querySelector(`#order-board [data-die="${ev.pid}"]`);
        if (el && !anim.skipping) {
          const F = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
          const fin = el.textContent;
          for (let i = 0; i < 7 && !anim.skipping; i++) {
            el.textContent = F[Math.floor(Math.random() * 6)] + F[Math.floor(Math.random() * 6)];
            await sleep(55);
          }
          el.textContent = fin;
        }
        if (ev.auto) H.toast(`⏱ ${name(ev.pid)}: 시간이 다 돼 자동으로 굴렸어요`);
        await sleep(250);
        break;
      }

      case 'orderTie': {
        const txt = ev.tie.map((g) => `${g.ids.map((id) => name(id)).join(', ')} (합 ${g.sum})`).join(' / ');
        H.banner(`🎲 동점!<small>${esc(txt)} 다시 굴려요</small>`, 1800);
        H.renderOrder(s);
        await sleep(1000);
        break;
      }

      case 'turnOrder': {
        // 순서대로 자리 번호(1P, 2P…)와 색을 다시 매겼으므로 말을 새로 놓는다
        b.setPlayers(s.players.map((p) => ({ ...p, pos: 0, bankrupt: false })));
        H.render(this.stateAt(s));
        H.renderOrder(s);
        sfx.correct();
        H.banner(`🎲 순서 결정!<small>${ev.order.map((id, i) => `${i + 1}번 ${esc(name(id))}`).join(' → ')}</small>`, 2400);
        await sleep(2600);
        H.renderOrder(null);
        break;
      }

      case 'gameStart':
        b.resetBoard();
        b.setPlayers(s.players.map((p) => ({ ...p, pos: 0, bankrupt: false })));
        b.resetView();
        H.banner(`🚀 게임 시작!<small>${ev.rounds}라운드 · 총자산 1위를 노려라</small>`, 1800);
        await sleep(1500);
        break;

      case 'round': {
        H.banner(`${ev.round}라운드<small>달 위상: ${MOON_PHASES[ev.moonPhase].name}</small>`, 1600);
        H.render({ ...this.stateAt(s), round: ev.round, moonPhase: ev.moonPhase });
        b.focusOn(b.earthPos, 14, 1.4);
        await b.setMoonPhase(ev.moonPhase, true);
        await sleep(500);
        break;
      }

      case 'sunspot':
        await showRoulette('흑점 주사위 (3라운드마다)', ev.die, `태양 활동: ${SUN_STAGES[ev.stage].name}`);
        b.focusOn(b.sunPos, 16, 1.6);
        b.setSunStage(ev.stage);
        H.toast(`☀️ 태양 활동 '${SUN_STAGES[ev.stage].name}' — ${SUNSPOT_NOTE}`);
        if (ev.stage === 2) H.toast('활발 단계: 우주 사건 카드의 손해와 이익이 모두 2배, 탈출 퀴즈 난이도 2');
        await sleep(900);
        break;

      case 'income':
        sfx.coin();
        money(ev.pid, ev.amount);
        if (ev.reason) H.toast(`${name(ev.pid)}: ${ev.reason} +${ev.amount}C`);
        await sleep(500);
        break;

      case 'eclipseRoulette': {
        const nm = ev.kind === 'solar' ? '일식 룰렛 (삭)' : '월식 룰렛 (망)';
        await showRoulette(`${nm} · 5∼6이면 일어나요`, ev.die, ev.success ? (ev.kind === 'solar' ? '개기 일식이 일어나요!' : '개기 월식이 일어나요!') : '일어나지 않았어요');
        break;
      }

      case 'eclipse':
        $('flash').className = '';
        await playEclipse(ev.kind);
        if (ev.kind === 'solar') H.banner('☀️ 코로나 관측 찬스!<small>모두 같은 문제에 답하고, 맞히면 +100C</small>', 2000);
        else H.banner('🌕 붉은 달 관광!<small>이번 라운드 동안 달 통행료 3배</small>', 2000);
        await sleep(1400);
        break;

      case 'turn': {
        const p = P(ev.pid);
        b.hideDice();
        b.followPid(ev.pid);
        H.render(this.stateAt(s, { turnPid: ev.pid }));
        H.banner(`${chip(p.seat)} ${esc(p.name)} 차례`, 1300);
        await sleep(800);
        break;
      }

      case 'coin': {
        if (ev.kind === 'mercury') {
          await showRoulette('수성 낮밤 룰렛', ev.result === 'day' ? '☀️ 낮' : '🌙 밤', ev.result === 'day' ? '낮: 통행료 2배' : '밤: 통행료 절반', ['☀️ 낮', '🌙 밤']);
        } else {
          await showRoulette('자기 폭풍 · 동전 던지기', ev.result === 'forward' ? '➡️ 앞으로' : '⬅️ 거꾸로', ev.result === 'forward' ? '이번 턴은 앞으로 이동' : '이번 턴은 거꾸로 이동', ['➡️ 앞으로', '⬅️ 거꾸로']);
        }
        break;
      }

      case 'dice': {
        sfx.dice(1.15 / anim.speed);
        await b.rollDice(ev.dice, ev.pid);
        const sum = ev.dice.reduce((a, c) => a + c, 0);
        let txt = ev.dice.length === 1 ? `🎲 ${ev.dice[0]}` : `🎲 ${ev.dice[0]} + ${ev.dice[1]} = ${sum}`;
        let small = '';
        if (ev.double) {
          if (ev.notes && ev.notes.includes('jail')) small = '더블! 통신 복구';
          else if (ev.notes && ev.notes.includes('blackhole')) small = '더블! 블랙홀 탈출 (한 번 더 굴리기는 없어요)';
          else small = `더블! (${ev.doubles}번째)`;
        } else if (ev.notes && ev.notes.includes('blackhole')) small = '더블이 아니에요 — 탈출 실패';
        if (ev.notes && ev.notes.includes('jupiter')) small = '대적점 소용돌이: 주사위 1개';
        if (ev.dir < 0) small += (small ? ' · ' : '') + '거꾸로 이동';
        H.banner(`${txt}${small ? `<small>${small}</small>` : ''}`, 1300);
        if (ev.auto) H.toast(`⏱ ${name(ev.pid)}: ${ECONOMY.actSeconds}초가 지나 자동으로 굴렸어요`);
        await sleep(500);
        break;
      }

      case 'triple':
        H.banner('더블 3번!<small>통신 두절 구역으로 바로 이동</small>', 1600);
        await sleep(900);
        break;

      case 'move':
        await b.movePiece(ev.pid, ev.path, (i) => sfx.step(i));
        break;

      case 'fly':
        sfx.whoosh();
        await b.flyPiece(ev.pid, ev.to);
        break;

      case 'salary':
        sfx.salary();
        money(ev.pid, ev.amount);
        H.toast(`${name(ev.pid)}: 지구 기지 ${ev.kind === 'stop' ? '정확히 도착' : '통과'} +${ev.amount}C`);
        await sleep(400);
        break;

      case 'land': {
        const t = TILES[ev.tile];
        b.hideDice();
        if (t.key === 'pluto') {
          sfx.pluto();
          const sc = b.toScreen(tileCenter(19).add(new THREE.Vector3(0, 2.2, 0)));
          H.bubble(sc.x, sc.y, '명왕성! 자넨 행성 자격 미달로 퇴출일세.', 3200);
          await sleep(1200);
        }
        break;
      }

      case 'study':
        // 천체 설명 카드: 모두에게 보이고, 도착한 사람만 닫거나 답할 수 있다(연출이 끝난 뒤 showPrompt에서)
        sfx.flip();
        this.study.show(ev.study, { who: name(ev.pid), mine: false, key: ev.study.id });
        await sleep(500);
        break;

      case 'studyResult':
        this.study.result(ev);
        if (ev.correct) {
          sfx.correct();
          await sleep(1300);
        } else {
          sfx.wrong();
          H.flash('red');
          await sleep(500);
        }
        break;

      case 'studyClose':
        this.study.hide();
        break;

      case 'fundCollect':
        if (ev.amount > 0) {
          if (ev.jackpot || ev.amount >= 150) sfx.jackpot(); else sfx.toll(6);
          await b.fundSpill(ev.pid);
          b.setFund(0);
          money(ev.pid, ev.amount);
          H.banner(`💰 ${ev.jackpot ? '기금 잭팟! ' : ''}${ev.amount}C 획득`, 1400);
        } else {
          H.toast('우주 탐사 기금이 비어 있어요');
        }
        await sleep(500);
        break;

      case 'missionOffer':
        this.mission.show(false);
        await sleep(400);
        break;

      case 'missionPick':
        await this.mission.choose(ev.slot, ev.trapSlot);
        break;

      case 'missionTrap': {
        const c = findMissionCard(ev.key);
        sfx.wrong();
        H.flash('red');
        H.toast(`⚠️ ${name(ev.pid)}: 불이익 카드 '${c ? c.name : ''}'`);
        await this.mission.trap(ev.key);
        break;
      }

      case 'studyNoBuy':
        H.toast(`📖 ${name(ev.pid)}: 확인 문제를 못 맞혀 ${TILES[ev.tile].name}을(를) 살 수 없어요`);
        break;

      case 'quiz':
        await this.openQuiz(ev.quiz, s);
        break;

      case 'quizAnswered':
        if (this.quiz.quiz && this.quiz.quiz.kind === 'corona') {
          const done = Object.keys((s.quiz && s.quiz.answers) || {}).length;
          this.quiz.setFoot(`답한 사람 ${done}/${this.quiz.quiz.participants.length}명`);
        }
        break;

      case 'quizTimeout':
        H.toast('⏰ 시간 초과!');
        break;

      case 'quizWrong':
        sfx.wrong();
        this.mission.shake();
        H.flash('red');
        this.quiz.stopTimer();
        [...$('quiz-choices').children].forEach((el, k) => { el.disabled = true; if (k === ev.chosen) el.classList.add('wrong'); });
        this.quiz.setFoot(`${name(ev.pid)} 오답${ev.chosen < 0 ? '(시간 초과)' : ''}${ev.fee ? ` · ${ev.fee}C를 기금에` : ''}`);
        await sleep(900);
        break;

      case 'interceptOpen': {
        const q = this.quiz.quiz;
        const me = P(this.myId);
        const can = !!(me && !me.bankrupt && q && q.actor !== this.myId);
        this.quiz.openIntercept(can);
        this.quiz.onBuzz = () => { sfx.buzzer(); this.session.buzz(); };
        break;
      }

      case 'buzz':
        sfx.buzzer();
        this.quiz.closeIntercept();
        H.banner(`✋ ${esc(name(ev.pid))} 가로채기!`, 1200);
        await sleep(600);
        this.quiz.quiz = ev.quiz;
        this.quiz.renderChoices(ev.quiz.choices, this.isMine(ev.pid));
        this.quiz.setWho(`가로채기: ${name(ev.pid)}`);
        this.quiz.setFoot(this.isMine(ev.pid) ? '보기 순서를 다시 섞었어요. 보기를 고르세요 (1∼4 키)' : `${name(ev.pid)}이(가) 푸는 중… (보기 순서를 다시 섞었어요)`);
        this.quiz.startTimer(ECONOMY.quizSeconds);
        this.quiz.onAnswer = (choice) => this.session.send({ type: 'answer', choice, quizId: ev.quizId });
        break;

      case 'interceptNone':
        this.quiz.closeIntercept();
        this.quiz.setFoot('가로챈 사람이 없어요');
        break;

      case 'quizReveal':
        await this.revealQuiz(ev, s);
        break;

      case 'quizClose':
        this.quiz.close();
        this.mission.hide();
        H.clearWarn();
        break;

      case 'missionApply': {
        const c = findMissionCard(ev.key);
        H.toast(`🃏 ${name(ev.pid)}: '${c.name}' ${c.use === 'keep' ? '보관' : '사용'}`);
        if (['supplyShip', 'plutoSouvenir', 'solarFilter'].includes(ev.key)) sfx.salary();
        await sleep(300);
        break;
      }

      case 'buy':
        sfx.buy();
        b.setOwner(ev.tile, P(ev.pid).seat);
        b.focusOn(tileCenter(ev.tile), 15, 1.2);
        b.effects.sparks(tileCenter(ev.tile).add(new THREE.Vector3(0, 0.4, 0)), PLAYER_COLORS[P(ev.pid).seat].hex, 30);
        money(ev.pid, -ev.price);
        await sleep(700);
        break;

      case 'cantAfford':
        H.toast('돈이 모자라 살 수 없어요');
        break;

      case 'build':
        if (ev.kind === 'station') sfx.dock(); else sfx.build(ev.level);
        if (ev.cost) money(ev.pid, -ev.cost);
        H.toast(`${name(ev.pid)}: ${TILES[ev.tile].name}에 ${BUILDING_NAMES[ev.kind]}${ev.free ? ' (무료)' : ''}`);
        await b.animateBuild(ev.tile, ev.level, ev.kind);
        break;

      case 'tollDue':
        H.banner(`💸 통행료 ${ev.amount}C<small>${esc(TILES[ev.tile].name)} · 주인 ${esc(name(ev.owner))}</small>`, 1400);
        await sleep(700);
        break;

      case 'negotiate':
        H.toast(`${name(ev.pid)}: 통행료 협상 퀴즈 도전! (맞히면 절반, 틀리면 전액 + 절반을 기금에)`);
        break;

      case 'toll':
        if (ev.amount > 0) {
          sfx.toll(Math.min(8, 2 + Math.round(ev.amount / 40)));
          await this.board.effects.coinFlight(b.piecePos(ev.pid).add(new THREE.Vector3(0, 0.5, 0)), b.piecePos(ev.owner).add(new THREE.Vector3(0, 0.5, 0)), Math.min(10, 3 + Math.round(ev.amount / 40)));
          money(ev.owner, ev.amount);
        } else if (ev.waived === 'zodiac') {
          H.toast(`✨ ${ZODIAC[ev.zodiac]} 카드로 통행료 면제!`);
        } else if (ev.waived === 'pass') {
          H.toast('🎫 통행료 면제권 사용!');
        } else if (ev.waived === 'zero') {
          H.toast('🌑 삭: 달 통행료 0C');
        }
        await sleep(300);
        break;

      case 'pay':
        if (ev.amount > 0) {
          money(ev.from, -ev.amount);
          if (ev.to === 'fund') {
            sfx.toll(3);
            await b.effects.coinFlight(b.piecePos(ev.from).add(new THREE.Vector3(0, 0.5, 0)), b.fundWorldPos(), 4);
            b.setFund(ev.fund);
            H.toast(`${name(ev.from)}: ${ev.reason} ${ev.amount}C → 우주 탐사 기금`);
          } else if (ev.to !== 'bank' && !/통행료/.test(ev.reason)) {
            sfx.toll(4);
            await b.effects.coinFlight(b.piecePos(ev.from).add(new THREE.Vector3(0, 0.5, 0)), b.piecePos(ev.to).add(new THREE.Vector3(0, 0.5, 0)), 4);
            money(ev.to, ev.amount);
          }
        }
        break;

      case 'ability': {
        const txt = {
          jupiter: '🌀 대적점 소용돌이!<small>다음 턴에 주사위 1개만 굴려요</small>',
          uranus: '↩️ 누워서 도는 행성!<small>다음 턴에 거꾸로 이동해요</small>',
          neptune: '🌊 태양계 끝!<small>우주 사건 카드 1장을 뽑아요</small>',
        }[ev.key];
        H.banner(txt, 1500);
        await sleep(1000);
        break;
      }

      case 'eventCard':
        await this.playEventCard(ev, s);
        break;

      case 'cardUsed': {
        const c = findMissionCard(ev.key);
        if (ev.blocked) {
          H.banner(`🛰️ 우주 기상 예보!<small>'${esc(findEventCard(ev.blocked).name)}' 피해를 막았어요</small>`, 1600);
          sfx.aurora();
          await sleep(900);
        } else H.toast(`🃏 ${name(ev.pid)}: '${c.name}' 사용`);
        break;
      }

      case 'cardDiscard':
        H.toast(`${name(ev.pid)}: '${findMissionCard(ev.key).name}' 카드를 ${ev.lost ? '잃었어요' : '버렸어요'}`);
        break;

      case 'demolish':
        sfx.static();
        await b.animateDemolish(ev.tile, ev.kind, ev.level);
        H.toast(`⚡ ${TILES[ev.tile].name}의 ${BUILDING_NAMES[ev.kind]} 철거`);
        break;

      case 'jail':
        sfx.static();
        H.flash('red');
        if (ev.from !== 6) await b.flyPiece(ev.pid, 6);
        b.setNoSignal(ev.pid, true);
        H.banner(`📡 ${esc(name(ev.pid))}<small>통신 두절 구역 (최대 2턴)</small>`, 1500);
        await sleep(900);
        break;

      case 'blackHole':
        sfx.whoosh();
        H.flash('dim', 900);
        await b.swallowPiece(ev.pid, 12);
        b.setTrapped(ev.pid, true);
        H.banner(`🕳️ ${esc(name(ev.pid))}<small>블랙홀에 빨려 들어갔어요! ${ev.turns}턴 동안 못 움직여요 (더블이면 탈출)</small>`, 1800);
        await sleep(1000);
        break;

      case 'bhEscape':
        b.setTrapped(ev.pid, false);
        H.banner('🚀 블랙홀 탈출!<small>나온 수만큼 이동해요 (한 번 더 굴리기는 없어요)</small>', 1400);
        sfx.correct();
        await sleep(700);
        break;

      case 'bhStay':
        H.toast(ev.left > 0 ? `🕳️ 블랙홀 탈출 실패 · 남은 ${ev.left}턴` : '🕳️ 탈출 실패 · 다음 차례부터 움직일 수 있어요');
        sfx.wrong();
        await sleep(500);
        break;

      case 'warpOffer':
        sfx.whoosh();
        H.banner('⏳ 타임 워프!<small>다른 사람 1명의 말을 원하는 칸으로 보낼 수 있어요</small>', 1400);
        await sleep(600);
        break;

      case 'warp':
        sfx.whoosh();
        b.setNoSignal(ev.target, false);
        b.setTrapped(ev.target, false);
        H.toast(`⏳ ${name(ev.pid)}: ${name(ev.target)}을(를) ${TILES[ev.to].name}(으)로 보냈어요 (보급 없음)`);
        await b.warpPiece(ev.target, ev.to);
        await sleep(300);
        break;

      case 'targetSkip':
        H.toast(`${name(ev.pid)}: 타임 워프를 쓰지 않았어요`);
        await sleep(300);
        break;

      case 'jailEscape':
        b.setNoSignal(ev.pid, false);
        H.banner(`📶 통신 복구!<small>${{ double: '더블', quiz: '탈출 퀴즈 정답', pay: '복구비 100C' }[ev.how]}</small>`, 1300);
        sfx.correct();
        await sleep(700);
        break;

      case 'jailStay':
        H.toast(ev.left > 0 ? `탈출 실패 · 남은 ${ev.left}턴` : '탈출 실패 · 다음 차례에 자동으로 나와요');
        sfx.wrong();
        await sleep(500);
        break;

      case 'extraRoll':
        H.banner({ double: '🎲 더블! 한 번 더', comet: '☄️ 꼬리 부스터! 한 번 더', bonus: '☄️ 혜성 꼬리 부스터! 한 번 더' }[ev.why], 1200);
        await sleep(600);
        break;

      case 'bonusRoll':
        H.toast(`${name(ev.pid)}: 주사위 한 번 더 굴릴 수 있어요`);
        break;

      case 'zodiac':
        sfx.mission();
        await showZodiac(ev.idx, name(ev.pid));
        break;

      case 'zodiacExchange':
        sfx.salary();
        money(ev.pid, ev.amount);
        H.toast(`✨ ${name(ev.pid)}: 별자리 ${ev.used.map((z) => ZODIAC[z]).join(', ')} → +${ev.amount}C`);
        await sleep(500);
        break;

      case 'danuriBoarded':
        sfx.dock();
        H.toast(`🛰️ ${name(ev.pid)}: 다누리 탐사선 탑승! 다음 턴에 원하는 칸으로`);
        await sleep(500);
        break;

      case 'sell':
        H.toast(`💱 ${name(ev.pid)}: ${TILES[ev.tile].name} ${ev.what === 'land' ? '땅' : BUILDING_NAMES[ev.kind]}을(를) ${ev.amount}C에 팔았어요`);
        if (ev.what === 'land') b.setOwner(ev.tile, null), b.setBuildingsInstant(ev.tile, 0);
        else b.setBuildingsInstant(ev.tile, ev.level);
        await sleep(400);
        break;

      case 'bankrupt': {
        sfx.bankrupt();
        H.banner(`💥 ${esc(name(ev.pid))} 파산`, 1800);
        const piece = b.pieces[ev.pid];
        if (piece) await b.effects.sinkPiece(piece);
        for (const t of ev.freed) { b.setOwner(t, null); b.setBuildingsInstant(t, 0); }
        break;
      }

      case 'flareAlert':
        sfx.static();
        H.banner(`🚨 플레어 경보 발령!<small>${esc(name(ev.target))} → 통신 두절 구역</small>`, 1600);
        await b.effects.flare();
        break;

      case 'swap':
        sfx.whoosh();
        b.setOwner(ev.mine, P(ev.other) ? P(ev.other).seat : null);
        b.setOwner(ev.theirs, P(ev.pid).seat);
        b.setBuildingsInstant(ev.mine, s.tiles[ev.mine].level);
        b.setBuildingsInstant(ev.theirs, s.tiles[ev.theirs].level);
        b.effects.burst(tileCenter(ev.mine).add(new THREE.Vector3(0, 0.6, 0)), '#c4a5ff', 40);
        b.effects.burst(tileCenter(ev.theirs).add(new THREE.Vector3(0, 0.6, 0)), '#c4a5ff', 40);
        H.banner(`🔄 행성 교환!<small>${TILES[ev.mine].name} ↔ ${TILES[ev.theirs].name}</small>`, 1600);
        await sleep(900);
        break;

      case 'noEffect':
        H.toast(`${findMissionCard(ev.key).name}: ${ev.reason} (효과 없음)`);
        break;

      case 'deckShuffle':
        H.toast('우주 사건 카드를 다시 섞었어요');
        break;

      case 'gameOver':
        await this.playGameOver(ev, s);
        break;

      default:
        break;
    }
  }

  // 사건 중간의 화면 표시용(아직 끝나지 않은 사건 반영 전 상태와 비슷하게)
  stateAt(s, opt = {}) {
    if (!opt.turnPid) return s;
    return { ...s, turn: { ...(s.turn || {}), pid: opt.turnPid } };
  }

  async openQuiz(quiz, s) {
    let who;
    let interactive;
    if (quiz.kind === 'corona') {
      who = '모두 함께';
      const me = playerById(s, this.myId);
      interactive = !!(me && quiz.participants.includes(this.myId));
    } else {
      who = pname(s, quiz.actor);
      interactive = this.isMine(quiz.actor);
    }
    if (quiz.kind !== 'mission') this.mission.hide();
    this.quiz.open(quiz, { who: `${who} ${interactive ? '(내 차례)' : '푸는 중'}`, interactive, tierCard: quiz.kind === 'mission' });
    if (!interactive) this.quiz.setFoot(quiz.kind === 'corona' ? '관전 중' : `${who}이(가) 푸는 중…`);
    this.quiz.onAnswer = (choice) => this.session.send({ type: 'answer', choice, quizId: quiz.id });
    if (quiz.kind === 'mission') sfx.whoosh();
  }

  async revealQuiz(ev, s) {
    const H = this.hud;
    let resultText;
    if (ev.kind === 'corona') {
      const winners = Object.keys(ev.results || {}).filter((k) => ev.results[k]);
      const mine = ev.results && this.myId in ev.results ? ev.results[this.myId] : null;
      resultText = `코로나 관측 결과: 정답 ${winners.length}명${winners.length ? ` (${winners.map((w) => pname(s, w)).join(', ')})` : ''}`;
      if (mine === true) sfx.correct(); else if (mine === false) sfx.wrong(); else sfx.correct();
      const chosen = ev.answers && this.myId in ev.answers ? ev.answers[this.myId] : -1;
      this.quiz.reveal({ ...ev, chosen, correct: mine !== false }, { resultText, canContinue: false });
      return;
    }
    const who = pname(s, ev.by);
    if (ev.correct) {
      sfx.correct();
      resultText = `⭕ ${who} 정답!`;
    } else {
      sfx.wrong();
      resultText = ev.intercept ? `❌ ${who} 가로채기 실패 (50C를 기금에)` : `❌ 오답${ev.chosen < 0 ? ' (시간 초과)' : ''}`;
    }
    if (ev.kind === 'mission' && ev.reward) {
      resultText += ` → 미션 카드 '${findMissionCard(ev.reward.key).name}'`;
      this.quiz.reveal(ev, { resultText, canContinue: this.canContinue(s) });
      await this.mission.unlock(ev.reward.key);
    } else {
      if (!ev.correct) H.flash('red');
      this.quiz.reveal(ev, { resultText, canContinue: this.canContinue(s) });
    }
    this.quiz.onContinue = () => {
      if (this.canContinue(s)) {
        this.quiz.onContinue = null;
        this.session.send({ type: 'continue', quizId: ev.quizId });
      }
    };
  }

  canContinue(s) {
    const q = s.quiz;
    const cur = s.turn ? s.turn.pid : null;
    if (!q) return this.isMine(cur);
    return this.isMine(q.actor) || this.isMine(cur);
  }

  async playEventCard(ev, s) {
    const b = this.board;
    sfx.flip();
    const fx = findEventCard(ev.key).fx;
    if (fx === 'flare') {
      b.focusOn(b.sunPos, 16, 1.5);
      const fl = b.effects.flare();
      sfx.static();
      document.body.classList.add('glitch');
      this.hud.flash('white');
      setTimeout(() => document.body.classList.remove('glitch'), 800);
      await fl;
    }
    await showEventCard(ev.key, ev.active);
    hideCardShow();
    if (fx === 'wind') {
      sfx.wind();
      await b.effects.solarWind(b.piecePos(ev.pid).add(new THREE.Vector3(0, 0.5, 0)));
    } else if (fx === 'aurora') {
      sfx.aurora();
      await b.effects.aurora(anim.light ? 1.6 : 2.6);
    } else if (fx === 'blackout') {
      sfx.static();
      this.hud.flash('dim', 1200);
      await sleep(900);
    } else if (ev.key === 'plutoComplaint') {
      sfx.pluto();
    }
  }

  async playGameOver(ev, s) {
    const b = this.board;
    this.quiz.close();
    this.mission.hide();
    this.clearPrompt();
    this.study.hide();
    sfx.victory();
    const w = playerById(s, ev.winner);
    const reason = { rounds: '정해진 라운드가 끝났어요', lastStanding: '나머지 플레이어가 모두 파산했어요', conquest: '지구를 뺀 행성 7개를 모두 가졌어요 — 태양계 정복!' }[ev.reason];
    this.hud.banner(`🏆 ${esc(w.name)} 승리!<small>${reason}</small>`, 3000);
    b.resetView();
    await b.effects.fireworksShow(new THREE.Vector3(0, 0, 0), anim.light ? 2 : 3.2);
  }

  // ───────────────────────── 고르기 ─────────────────────────

  // ── 결정 제한 시간(5초) ──
  // 내 화면에 버튼이 뜬 때부터 잰다(화면마다 연출이 끝나는 때가 달라서). 다 되면 굴리기·넘기기는 그대로 하고,
  // 고르는 것은 무작위로 고른다. 같은 기다림(key)이면 화면을 다시 그려도 이어서 잰다(순서 정하기 등)
  armRollTimer(s, mine) {
    this.stopRollTimer();
    const tn = timedNeed(s);
    if (!tn) return;
    if (!this.rollClock || this.rollClock.key !== tn.key) this.rollClock = { key: tn.key, at: Date.now() };
    const total = tn.seconds * 1000;
    const tick = () => {
      const left = Math.max(0, this.rollClock.at + total - Date.now());
      this.hud.setRollTimer(left, total);
      if (left > 0) return;
      this.stopRollTimer();
      if (!mine) return;
      const a = autoChoice(s, this.myId, Math.random);
      if (!a) return;
      const { pid, ...rest } = a;
      this.send(rest);
    };
    this.rollTick = setInterval(tick, 200);
    tick();
  }

  stopRollTimer() {
    if (this.rollTick) { clearInterval(this.rollTick); this.rollTick = null; }
    this.hud.setRollTimer(null);
  }

  clearPrompt() {
    this.stopRollTimer();
    this.hud.prompt(null);
    this.hud.setActions({});
    this.hud.setStatus('');
    this.board.highlightTiles(null);
    this.targetMode = null;
    if (!$('mission').hidden && $('mission').classList.contains('choosing')) {
      $('mission').classList.remove('choosing');
    }
  }

  showPrompt(s) {
    if (!s || s.phase === 'gameover') return;
    const need = whoMustAct(s);
    const mine = need.actors.includes(this.myId);
    const H = this.hud;
    const me = playerById(s, this.myId);
    const cur = currentPlayer(s);
    const curName = pname(s, cur.id);
    H.setStatus('');
    H.renderOrder(s.phase === 'order' ? s : null);
    this.armRollTimer(s, mine);

    if (need.kind === 'order') {
      if (mine) {
        const round = s.orderRoll.round;
        H.prompt(round > 1 ? '🎲 동점! 다시 굴려요' : '🎲 순서 정하기', `주사위 2개의 합이 큰 사람부터 1번이에요. ${ECONOMY.actSeconds}초 안에 굴리지 않으면 자동으로 굴려요`, [
          { label: '🎲 주사위 굴리기', primary: true, onClick: () => this.send({ type: 'orderRoll', round }) },
        ]);
        H.setStatus('');
      } else {
        const names = need.actors.map((id) => pname(s, id)).join(', ');
        H.setStatus(`⏳ ${names} — 순서 주사위를 굴리는 중…`);
      }
      return;
    }

    if (need.kind === 'study') {
      const pend = s.pending;
      const who = pname(s, pend.actor);
      this.study.show(pend, { who, mine, key: pend.id });
      if (!mine) H.setStatus(`⏳ ${who} — 천체 설명을 읽는 중…`);
      else if (pend.mode !== 'quiz') H.setStatus('📖 천체 설명을 읽어 보세요 (시간이 다 되면 자동으로 닫혀요)');
      else H.setStatus(pend.done === 'fail' ? '📖 정답을 확인하고 닫기를 누르세요' : `📖 천체 설명을 읽고 ${ECONOMY.quizSeconds}초 안에 확인 문제를 맞혀 보세요 (시간이 지나면 오답)`);
      return;
    }
    if (this.study.open) this.study.hide();

    if (need.kind === 'quizAnswer' || need.kind === 'intercept' || need.kind === 'reveal') {
      // 퀴즈 창이 열려 있으면 그대로(새로 들어온 사람은 다시 연다)
      if ($('quiz').hidden && s.quiz) {
        this.openQuiz(s.quiz, s);
        if (s.quiz.stage === 'intercept') {
          this.quiz.openIntercept(!!(me && !me.bankrupt && s.quiz.actor !== this.myId));
          this.quiz.onBuzz = () => { sfx.buzzer(); this.session.buzz(); };
        }
      }
      return;
    }

    if (!mine) {
      const label = {
        roll: '주사위를 굴리는 중', act: '행동을 고르는 중', buy: '땅을 살지 고르는 중', toll: '통행료를 어떻게 낼지 고르는 중',
        jail: '통신 두절 탈출 방법을 고르는 중', danuriBoard: '다누리 탑승을 고르는 중', danuriPick: '갈 칸을 고르는 중',
        adjust: '궤도 수정을 고르는 중', missionPick: '미션 카드를 고르는 중', target: '대상을 고르는 중', discard: '버릴 카드를 고르는 중',
        blackHole: '블랙홀 탈출 주사위를 굴리는 중',
      }[need.kind] || '생각하는 중';
      const warpLabel = s.pending && { warpWho: '타임 워프로 보낼 사람을 고르는 중', warpWhere: '타임 워프로 보낼 칸을 고르는 중' }[s.pending.target];
      const actor = need.actors[0];
      H.setStatus(`⏳ ${pname(s, actor)} — ${warpLabel || label}…`);
      if (need.kind === 'missionPick' && $('mission').hidden) this.mission.show(false);
      return;
    }

    const pend = s.pending;
    const ticket = me.cards.includes('danuriTicket') && s.phase === 'roll' && !s.turn.rolled;
    const zodiac = canExchangeZodiac(me) && ['roll', 'act'].includes(s.phase);

    switch (need.kind) {
      case 'roll':
        H.setActions({ roll: true, card: ticket, zodiac });
        H.setStatus(`🎲 내 차례! ${ECONOMY.actSeconds}초 안에 주사위를 굴리세요`);
        break;

      case 'act': {
        const t = s.turn;
        const st = s.tiles[me.pos];
        let buildLabel = '🏗️ 짓기';
        if (t.canBuild && st) {
          const next = st.level + 1;
          const kind = TILES[me.pos].group === 'jovian' ? 'station' : ['rover', 'base', 'city'][next - 1];
          buildLabel = `🏗️ ${BUILDING_NAMES[kind]} 짓기 (${buildCost(me.pos, next)}C)`;
        }
        H.setActions({ roll: !!t.extraRoll, build: t.canBuild && !t.built, buildLabel, end: !t.extraRoll, zodiac });
        H.setStatus(t.extraRoll ? `🎲 주사위를 한 번 더 굴리세요 (${ECONOMY.actSeconds}초)` : t.canBuild ? `내 땅! 건물을 지을 수 있어요. ${ECONOMY.actSeconds}초 안에 안 누르면 넘어가요` : `다 했으면 넘기기 (${ECONOMY.actSeconds}초 뒤 자동으로 넘어가요)`);
        break;
      }

      case 'buy': {
        const t = TILES[pend.tile];
        H.setActions({ buy: true, end: true, buyLabel: `🏷️ 사기 (${t.price}C)`, endLabel: '⏭️ 안 사고 넘기기' });
        H.setStatus(`빈 땅 '${t.name}' — 땅값 ${t.price}C. 살까요? (${ECONOMY.actSeconds}초 안에 안 고르면 무작위)`);
        break;
      }

      case 'toll': {
        const t = TILES[pend.tile];
        const btns = [{ label: `💸 그냥 내기 (${pend.amount}C)`, primary: true, onClick: () => this.send({ type: 'tollPay' }) }];
        if (s.settings.negotiation) btns.push({ label: '🧠 협상 퀴즈 도전', title: '맞히면 통행료 절반, 틀리면 전액 + 절반을 기금에', onClick: () => this.send({ type: 'tollQuiz' }) });
        if (me.zodiac.length) btns.push({ label: `✨ 별자리 카드 쓰기 (${me.zodiac.length}장)`, onClick: () => this.send({ type: 'tollZodiac' }) });
        if (me.cards.includes('tollPass')) btns.push({ label: '🎫 통행료 면제권', onClick: () => this.send({ type: 'tollPass' }) });
        const coin = pend.coin ? ` (${pend.coin === 'day' ? '낮: 2배' : '밤: 절반'})` : '';
        H.prompt(`💸 ${esc(t.name)} 통행료 ${pend.amount}C${coin}`, `주인: ${esc(pname(s, pend.owner))}${s.settings.negotiation ? ' · 협상 퀴즈: 맞히면 절반, 틀리면 전액 + 절반을 기금에' : ''}`, btns);
        break;
      }

      case 'blackHole':
        H.prompt('🕳️ 블랙홀', `남은 ${me.bhTurns}턴 · 주사위 2개가 같은 수(더블)면 탈출해요. 탈출할 때는 한 번 더 굴리기가 없어요 · ${ECONOMY.actSeconds}초 안에 안 굴리면 자동`, [
          { label: '🎲 탈출 주사위 굴리기', primary: true, onClick: () => this.send({ type: 'bhRoll', at: s.version }) },
        ]);
        break;

      case 'jail': {
        const lvl = s.sunStage === 2 ? 2 : 1;
        H.prompt('📡 통신 두절 구역', `남은 ${me.jailTurns}턴 · 탈출 방법을 고르세요`, [
          { label: '🎲 주사위 (더블이면 탈출)', primary: true, onClick: () => this.send({ type: 'jailRoll' }) },
          { label: `🧠 탈출 퀴즈 (난이도 ${lvl})`, onClick: () => this.send({ type: 'jailQuiz' }) },
          { label: `💰 복구비 ${ECONOMY.jailFee}C`, disabled: me.cash < ECONOMY.jailFee, onClick: () => this.send({ type: 'jailPay' }) },
        ]);
        break;
      }

      case 'danuriBoard':
        H.prompt('🛰️ 다누리 탐사선', `탑승료 ${ECONOMY.danuriFee}C를 기금에 내면 다음 턴에 주사위 대신 원하는 칸으로 바로 가요`, [
          { label: `탑승 (${ECONOMY.danuriFee}C)`, primary: true, onClick: () => this.send({ type: 'danuriBoard', yes: true }) },
          { label: '타지 않기', onClick: () => this.send({ type: 'danuriBoard', yes: false }) },
        ]);
        break;

      case 'danuriPick': {
        const ids = [];
        for (let i = 0; i < BOARD_SIZE; i++) if (i !== me.pos) ids.push(i);
        this.board.highlightTiles(ids);
        this.targetMode = { kind: 'danuri', ids };
        H.setStatus('🛰️ 갈 칸을 보드에서 클릭하세요 (지구 기지를 지나면 보급)');
        this.board.resetView();
        break;
      }

      case 'adjust': {
        const opts = [-1, 0, 1].filter((d) => pend.sum + d >= 1);
        H.prompt('🛰️ 궤도 수정 카드', `주사위 합 ${pend.sum}. 1을 더하거나 뺄 수 있어요 (쓰면 카드가 없어져요)`, opts.map((d) => ({
          label: d === 0 ? `그대로 ${pend.sum}칸` : `${d > 0 ? '+1' : '-1'} → ${pend.sum + d}칸 (${TILES[(me.pos + (pend.sum + d) * pend.dir + BOARD_SIZE * 2) % BOARD_SIZE].name})`,
          primary: d === 0,
          onClick: () => this.send({ type: 'adjust', delta: d }),
        })));
        break;
      }

      case 'missionPick':
        this.mission.show(true);
        this.mission.onPick = (slot) => this.send({ type: 'missionPick', slot });
        H.setStatus(`🔒 미션 카드 3장 중 1장을 고르세요 (1장은 불이익 카드!) · ${ECONOMY.actSeconds}초 안에 안 고르면 무작위`);
        break;

      case 'target':
        this.promptTarget(s, pend, me);
        break;

      case 'discard':
        H.prompt('🃏 보관 카드는 최대 2장', '버릴 카드 1장을 고르세요', me.cards.map((k, i) => ({
          label: `🗑️ ${esc(findMissionCard(k).name)}`,
          onClick: () => this.send({ type: 'discard', index: i }),
        })));
        break;

      default:
        break;
    }
  }

  promptTarget(s, pend, me) {
    const H = this.hud;
    const tileBtn = (i) => ({
      label: `${esc(TILES[i].name)}${s.tiles[i].owner && s.tiles[i].owner !== me.id ? ` (${esc(pname(s, s.tiles[i].owner))})` : ''}`,
      onClick: () => this.send({ type: 'target', value: i }),
    });
    switch (pend.target) {
      case 'freeRover':
        H.prompt('🤖 탐사 로봇 무료 설치', '건물을 올릴 내 지구형 행성을 고르세요', pend.options.map(tileBtn));
        this.board.highlightTiles(pend.options);
        this.targetMode = { kind: 'tile', ids: pend.options };
        break;
      case 'cityApproval':
        H.prompt('🏙️ 우주 도시 승인', '건물을 2단계 무료로 올릴 내 지구형 행성을 고르세요', pend.options.map(tileBtn));
        this.board.highlightTiles(pend.options);
        this.targetMode = { kind: 'tile', ids: pend.options };
        break;
      case 'flareAlert':
        H.prompt('🚨 플레어 경보 발령', '통신 두절 구역으로 보낼 상대를 고르세요', pend.options.map((pid) => ({
          label: `${chip(playerById(s, pid).seat)} ${esc(playerById(s, pid).name)}`,
          onClick: () => this.send({ type: 'target', value: pid }),
        })));
        break;
      case 'warpWho':
        H.prompt('⏳ 타임 워프 (1/2)', '말을 보낼 사람을 고르세요. 지구 기지 보급은 없어요', [
          ...pend.options.map((pid) => {
            const o = playerById(s, pid);
            return { label: `${chip(o.seat)} ${esc(o.name)} (${esc(TILES[o.pos].name)})`, onClick: () => this.send({ type: 'target', value: pid }) };
          }),
          { label: '쓰지 않기', onClick: () => this.send({ type: 'target', value: null }) },
        ]);
        break;
      case 'warpWhere': {
        const who = playerById(s, pend.who);
        // 내 땅은 통행료와 함께 버튼으로, 나머지는 보드에서 클릭
        const mine = pend.options.filter((i) => s.tiles[i] && s.tiles[i].owner === me.id)
          .map((i) => ({ i, toll: tollFor(s, i, null) }))
          .sort((x, y) => y.toll - x.toll);
        const btns = mine.map(({ i, toll }) => ({ label: `${esc(TILES[i].name)} (통행료 ${toll}C)`, primary: false, onClick: () => this.send({ type: 'target', value: i }) }));
        if (btns.length) btns[0].primary = true;
        if (pend.options.includes(12)) btns.push({ label: '🕳️ 블랙홀 (3턴 갇힘)', onClick: () => this.send({ type: 'target', value: 12 }) });
        btns.push({ label: '쓰지 않기', onClick: () => this.send({ type: 'target', value: null }) });
        H.prompt('⏳ 타임 워프 (2/2)', `${esc(who.name)}을(를) 보낼 칸을 고르세요 (보드에서 칸을 클릭해도 돼요). 남의 땅이면 그 자리에서 통행료를 내요`, btns);
        this.board.highlightTiles(pend.options);
        this.targetMode = { kind: 'tile', ids: pend.options };
        break;
      }
      case 'swapMine':
        H.prompt('🔄 행성 교환 협정 (1/2)', '내줄 내 땅을 고르세요', pend.options.map(tileBtn));
        this.board.highlightTiles(pend.options);
        this.targetMode = { kind: 'tile', ids: pend.options };
        break;
      case 'swapTheirs':
        H.prompt('🔄 행성 교환 협정 (2/2)', `${esc(TILES[pend.mine].name)}과(와) 바꿀 상대 땅을 고르세요`, pend.options.map(tileBtn));
        this.board.highlightTiles(pend.options);
        this.targetMode = { kind: 'tile', ids: pend.options };
        break;
      default:
        break;
    }
  }

  useStoredCard() {
    const s = this.state;
    const me = s && playerById(s, this.myId);
    if (!me) return;
    if (me.cards.includes('danuriTicket') && s.phase === 'roll' && !s.turn.rolled) {
      this.hud.prompt('🃏 보관 카드 쓰기', '다누리 탑승권: 주사위 대신 원하는 칸으로 바로 가요', [
        { label: '🛰️ 다누리 탑승권 쓰기', primary: true, onClick: () => this.send({ type: 'useTicket' }) },
        { label: '취소', onClick: () => this.showPrompt(this.state) },
      ]);
    }
  }

  tileClicked(id) {
    if (this.targetMode && id != null && this.targetMode.ids.includes(id)) {
      if (this.targetMode.kind === 'danuri') this.send({ type: 'danuriPick', tile: id });
      else this.send({ type: 'target', value: id });
      return;
    }
    if (this.playing) return;
    this.hud.showTileInfo(this.state, id);
  }
}
