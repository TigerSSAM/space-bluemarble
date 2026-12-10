// 규칙 계산 (순수 함수: 상태 + 행동 → 새 상태 + 사건 목록)
// 3D·소리·네트워크와 완전히 분리되어 있습니다.
// 무작위 값은 행동(action.rand: 0 이상 1 미만의 수 목록)으로 받아서 차례로 씁니다.

import {
  ECONOMY, TILES, GROUPS, MOON_PHASES, SUN_STAGES, CONQUEST_TILES,
  BOARD_SIZE, JAIL_TILE, DANURI_TILE, COMET_TILE, AI_LEVELS, BLACKHOLE_TILE, TIMEWARP_TILE,
} from '../data/board.js';
import { EVENT_CARDS, MISSION_CARDS, MISSION_TRAPS, ZODIAC, findMissionCard, findEventCard } from '../data/cards.js';
import { publicQuiz } from './state.js';
import { STUDY, STUDY_FINE } from '../data/study.js';

const E = ECONOMY;

// 방장(또는 혼자 모드의 엔진)만 보낼 수 있는 행동
export const SYSTEM_ACTIONS = ['start', 'quizTimeout', 'interceptEnd'];

// ───────────────────────── 공개 도우미 ─────────────────────────

export function currentPlayer(s) {
  return s.players[s.turnIndex];
}

export function playerById(s, id) {
  return s.players.find((p) => p.id === id) || null;
}

export function activePlayers(s) {
  return s.players.filter((p) => !p.bankrupt);
}

export function buildCost(tileId, nextLevel) {
  const t = TILES[tileId];
  if (!t || t.type !== 'land') return null;
  if (t.group === 'terrestrial') {
    if (nextLevel < 1 || nextLevel > 3) return null;
    return Math.round(E.terrestrialBuildCost[nextLevel - 1] * (t.buildMult || 1));
  }
  if (t.group === 'jovian') return nextLevel === 1 ? Math.round(E.jovianBuildCost * (t.buildMult || 1)) : null;
  return null;
}

export function maxLevel(tileId) {
  const t = TILES[tileId];
  if (!t || t.type !== 'land') return 0;
  if (t.group === 'terrestrial') return 3;
  if (t.group === 'jovian') return 1;
  return 0;
}

export function buildingKind(tileId, level) {
  const t = TILES[tileId];
  if (!t || level <= 0) return null;
  if (t.group === 'jovian') return 'station';
  return ['rover', 'base', 'city'][level - 1];
}

export const BUILDING_NAMES = { rover: '탐사 로봇', base: '탐사 기지', city: '우주 도시', station: '궤도 정거장' };

export function investedBuildCost(tileId, level) {
  let sum = 0;
  for (let l = 1; l <= level; l++) sum += buildCost(tileId, l) || 0;
  return sum;
}

export function ownsGroup(s, ownerId, group) {
  if (!ownerId || !GROUPS[group]) return false;
  return GROUPS[group].members.every((id) => s.tiles[id] && s.tiles[id].owner === ownerId);
}

function roundTo10(x) {
  return Math.round(x / 10) * 10;
}

// coin: 'day' | 'night' (수성 낮밤 룰렛 결과). 없으면 기본 배수로 계산
export function tollFor(s, tileId, coin) {
  const t = TILES[tileId];
  const st = s.tiles[tileId];
  if (!t || t.type !== 'land' || !st || !st.owner) return 0;
  const base = t.key === 'moon' ? MOON_PHASES[s.moonPhase].toll : t.toll;
  let mult = 1;
  if (t.group === 'terrestrial') mult *= E.terrestrialTollMult[st.level] || 1;
  if (t.group === 'jovian' && st.level >= 1) mult *= E.jovianTollMult;
  if (ownsGroup(s, st.owner, t.group)) mult *= E.monopolyMult;
  if (t.tollMult) mult *= t.tollMult;
  if (t.key === 'mercury') {
    if (coin === 'day') mult *= 2;
    else if (coin === 'night') mult *= 0.5;
  }
  if (t.key === 'moon' && s.bloodMoon) mult *= E.bloodMoonMult;
  return roundTo10(base * mult);
}

export function totalAssets(s, pid) {
  const p = playerById(s, pid);
  if (!p) return 0;
  let sum = p.cash;
  s.tiles.forEach((st, i) => {
    if (st && st.owner === pid) sum += TILES[i].price + investedBuildCost(i, st.level);
  });
  return sum;
}

export function landsOf(s, pid) {
  const out = [];
  s.tiles.forEach((st, i) => { if (st && st.owner === pid) out.push(i); });
  return out;
}

export function distinctZodiac(p) {
  return [...new Set(p.zodiac)];
}

export function canExchangeZodiac(p) {
  return distinctZodiac(p).length >= 3;
}

export function canBuildOn(s, p, tileId) {
  const st = s.tiles[tileId];
  if (!st || st.owner !== p.id) return false;
  const next = st.level + 1;
  if (next > maxLevel(tileId)) return false;
  const cost = buildCost(tileId, next);
  return cost != null && p.cash >= cost;
}

// 지금 누가 행동해야 하는지 (엔진·화면·컴퓨터가 함께 씀)
export function whoMustAct(s) {
  if (!s || s.phase === 'gameover' || s.phase === 'setup') return { kind: s ? s.phase : 'none', actors: [] };
  if (s.phase === 'quiz' && s.quiz) {
    const q = s.quiz;
    if (q.stage === 'answer') {
      if (q.kind === 'corona') {
        return { kind: 'quizAnswer', actors: q.participants.filter((id) => !(q.answers && id in q.answers)) };
      }
      return { kind: 'quizAnswer', actors: [q.actor] };
    }
    if (q.stage === 'intercept') {
      return { kind: 'intercept', actors: activePlayers(s).map((p) => p.id).filter((id) => id !== q.actor) };
    }
    if (q.stage === 'interceptAnswer') return { kind: 'quizAnswer', actors: [q.interceptor] };
    if (q.stage === 'reveal') return { kind: 'reveal', actors: [] };
  }
  if (s.phase === 'order' && s.orderRoll) return { kind: 'order', actors: s.orderRoll.waiting.slice() };
  if (s.pending) return { kind: s.pending.kind, actors: [s.pending.actor] };
  return { kind: 'none', actors: [] };
}

// 제한 시간이 있는 결정(기본 5초). 퀴즈 답은 따로 20초를 잰다(문제를 읽어야 해서).
// 천체 설명 카드: 닫기 버튼이 켜진 뒤 5초(선생님이 정한 '읽는 시간'이 있으면 그만큼 더), 확인 문제는 퀴즈처럼 20초.
// key가 같으면 같은 기다림이다(순서 정하기는 다른 사람이 굴려도 시간이 다시 시작되지 않는다)
const TIMED_KINDS = ['roll', 'act', 'buy', 'toll', 'jail', 'blackHole', 'danuriBoard', 'danuriPick', 'adjust', 'missionPick', 'target', 'discard', 'study'];

export function timedNeed(s) {
  if (!s || s.phase === 'gameover') return null;
  if (s.phase === 'order' && s.orderRoll) return { kind: 'order', key: `order:${s.orderRoll.round}`, seconds: E.actSeconds };
  const need = whoMustAct(s);
  if (!TIMED_KINDS.includes(need.kind) || !need.actors[0]) return null;
  let seconds = E.actSeconds;
  if (need.kind === 'study') {
    const pend = s.pending;
    // 확인 문제는 한 번 틀려도 시간이 이어진다(20초 안에 맞혀야 함)
    if (pend.mode === 'quiz' && !pend.done) return { kind: 'study', key: `studyQuiz:${pend.id}`, seconds: E.quizSeconds };
    if (pend.mode === 'timed') seconds += pend.seconds || 0;
  }
  return { kind: need.kind, key: `${need.kind}:${s.version}`, seconds };
}

// 시간이 다 됐을 때 대신 할 행동. 굴리기·넘기기는 그대로 하고, 여러 개 중 고르는 것은 무작위로 고른다.
// 천체 설명 카드의 확인 문제는 시간이 지나면 틀린 것으로 한다
export function autoChoice(s, pid, rnd = Math.random) {
  const need = whoMustAct(s);
  if (!need.actors.includes(pid)) return null;
  const p = playerById(s, pid);
  if (!p) return null;
  const pend = s.pending || {};
  const one = (arr) => arr[Math.min(arr.length - 1, Math.floor(rnd() * arr.length))];
  const at = s.version;
  const base = { pid, auto: true, at };
  switch (need.kind) {
    case 'order': return { pid, auto: true, type: 'orderRoll', round: s.orderRoll.round };
    case 'roll': return { ...base, type: 'roll' };
    case 'blackHole': return { ...base, type: 'bhRoll' };
    case 'act': return { ...base, type: s.turn && s.turn.extraRoll ? 'roll' : 'endTurn' };
    case 'buy': {
      const opts = ['pass'];
      if (p.cash >= TILES[p.pos].price) opts.push('buy');
      return { ...base, type: one(opts) };
    }
    case 'toll': {
      const opts = ['tollPay'];
      if (s.settings.negotiation) opts.push('tollQuiz');
      if (p.zodiac.length) opts.push('tollZodiac');
      if (p.cards.includes('tollPass')) opts.push('tollPass');
      return { ...base, type: one(opts) };
    }
    case 'jail': {
      const opts = ['jailRoll', 'jailQuiz'];
      if (p.cash >= E.jailFee) opts.push('jailPay');
      return { ...base, type: one(opts) };
    }
    case 'danuriBoard': return { ...base, type: 'danuriBoard', yes: rnd() < 0.5 };
    case 'danuriPick': {
      const tiles = [];
      for (let i = 0; i < BOARD_SIZE; i++) if (i !== p.pos) tiles.push(i);
      return { ...base, type: 'danuriPick', tile: one(tiles) };
    }
    case 'adjust': return { ...base, type: 'adjust', delta: one([-1, 0, 1].filter((d) => pend.sum + d >= 1)) };
    case 'missionPick': return { ...base, type: 'missionPick', slot: one([0, 1, 2]) };
    case 'target': return pend.options && pend.options.length ? { ...base, type: 'target', value: one(pend.options) } : null;
    case 'study': {
      if (pend.mode === 'quiz' && !pend.done) return { ...base, type: 'studyTimeout' };
      return { ...base, type: 'studyClose' };
    }
    case 'discard': {
      const owner = playerById(s, pend.actor);
      return owner && owner.cards.length ? { ...base, type: 'discard', index: Math.floor(rnd() * owner.cards.length) % owner.cards.length } : null;
    }
    default: return null;
  }
}

// ───────────────────────── 메인 함수 ─────────────────────────

export function applyAction(prev, action, ctx = {}) {
  const s = JSON.parse(JSON.stringify(prev));
  const ev = [];
  const env = { s, ev, action, ctx, R: makeRng(action.rand || []), error: null };
  let ok;
  try {
    ok = handle(env);
  } catch (e) {
    console.error('규칙 처리 오류', e);
    return { ok: false, error: e.message, state: prev, events: [] };
  }
  if (ok === false) return { ok: false, error: env.error || '할 수 없는 행동', state: prev, events: [] };
  s.version = (prev.version || 0) + 1;
  return { ok: true, state: s, events: ev };
}

function makeRng(list) {
  let i = 0;
  // 목록을 다 쓰면, 목록의 값으로 씨앗을 만든 의사 난수로 이어 간다
  // (같은 목록이면 같은 결과가 나오므로 규칙 계산은 그대로 결정적이다)
  let seed = 0x9e3779b9;
  for (const x of list) seed = (Math.imul(seed ^ Math.floor(x * 4294967296), 0x85ebca6b) + 0x27d4eb2f) >>> 0;
  return () => {
    if (i < list.length) return list[i++];
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fail(env, msg) {
  env.error = msg;
  return false;
}

function d6(env) {
  return Math.min(6, Math.floor(env.R() * 6) + 1);
}

function pick(env, arr) {
  return arr[Math.min(arr.length - 1, Math.floor(env.R() * arr.length))];
}

function shuffled(env, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(env.R() * (i + 1)));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function log(env, text) {
  env.s.log.push({ r: env.s.round, text });
  if (env.s.log.length > 40) env.s.log.splice(0, env.s.log.length - 40);
}

function nameOf(s, pid) {
  const p = playerById(s, pid);
  return p ? p.name : '';
}

function handle(env) {
  const { s, action } = env;
  const a = action;
  if (s.phase === 'gameover') return fail(env, '게임이 끝났어요');
  // 어떤 상태를 보고 보낸 행동인지(at = 그때의 version). 그사이 상태가 바뀌었으면 받지 않는다
  // (시간이 다 돼 자동으로 굴린 뒤 늦게 도착한 클릭이 다음 굴림을 대신하지 않게)
  if (a.at != null && a.at !== s.version) return fail(env, '이미 지난 행동이에요');

  if (a.type === 'start') {
    if (s.phase !== 'setup') return fail(env, '이미 시작됨');
    s.round = 1;
    s.turnIndex = 0;
    s.eventDeck = buildEventDeck(env);
    env.ev.push({ t: 'gameStart', rounds: s.settings.rounds });
    log(env, `게임 시작! ${s.settings.rounds}라운드`);
    startOrderRoll(env);
    return true;
  }

  if (a.type === 'orderRoll') return handleOrderRoll(env);

  // 시간이 다 돼 대신 고른 행동은 모두에게 알린다(굴리기는 주사위 연출에서 따로 알림)
  if (a.auto && !['roll', 'bhRoll'].includes(a.type)) {
    env.ev.push({ t: 'autoPick', pid: a.pid, type: a.type, tile: a.tile, slot: a.slot, yes: a.yes, delta: a.delta, value: a.value });
  }

  // 퀴즈 관련 행동
  if (['answer', 'buzz', 'interceptEnd', 'quizTimeout', 'continue'].includes(a.type)) {
    return handleQuizAction(env);
  }

  const p = currentPlayer(s);
  const pend = s.pending;
  if (!pend) return fail(env, '기다리는 행동이 없어요');
  if (a.pid !== pend.actor) return fail(env, '차례가 아니에요');
  const actor = playerById(s, a.pid);

  switch (a.type) {
    case 'studyClose':
    case 'studyAnswer':
    case 'studyTimeout':
      return handleStudy(env, p);

    case 'roll':
      if (s.phase === 'roll' || (s.phase === 'act' && s.turn.extraRoll)) return doRoll(env, p);
      return fail(env, '지금은 주사위를 굴릴 수 없어요');

    case 'adjust': {
      if (s.phase !== 'adjust') return fail(env, '궤도 수정 단계가 아님');
      const delta = [-1, 0, 1].includes(a.delta) ? a.delta : 0;
      const sum = pend.sum + delta;
      if (sum < 1) return fail(env, '1보다 작게 만들 수 없어요');
      if (delta !== 0) {
        removeCard(p, 'orbitFix');
        env.ev.push({ t: 'cardUsed', pid: p.id, key: 'orbitFix', delta });
        log(env, `${p.name}: 궤도 수정 카드로 ${delta > 0 ? '+1' : '-1'} (이동 ${sum}칸)`);
      }
      s.pending = null;
      moveSteps(env, p, sum, pend.dir);
      landOn(env);
      return true;
    }

    case 'buy': {
      if (s.phase !== 'buy') return fail(env, '살 수 있는 단계가 아님');
      const tile = TILES[p.pos];
      if (p.cash < tile.price) return fail(env, '돈이 모자라요');
      p.cash -= tile.price;
      s.tiles[p.pos].owner = p.id;
      s.tiles[p.pos].level = 0;
      env.ev.push({ t: 'buy', pid: p.id, tile: p.pos, price: tile.price, cash: p.cash });
      log(env, `${p.name}: ${tile.name} 구매 (${tile.price}C)`);
      s.pending = null;
      if (checkConquest(env, p)) return true;
      finishLanding(env);
      return true;
    }

    case 'pass': {
      if (s.phase !== 'buy') return fail(env, '건너뛸 단계가 아님');
      env.ev.push({ t: 'passBuy', pid: p.id, tile: p.pos });
      s.pending = null;
      finishLanding(env);
      return true;
    }

    case 'build': {
      if (s.phase !== 'act' || !s.turn.canBuild || s.turn.built) return fail(env, '지금은 지을 수 없어요');
      const tid = p.pos;
      if (!canBuildOn(s, p, tid)) return fail(env, '지을 수 없어요');
      const st = s.tiles[tid];
      const next = st.level + 1;
      const cost = buildCost(tid, next);
      p.cash -= cost;
      st.level = next;
      s.turn.built = true;
      s.turn.canBuild = false;
      const kind = buildingKind(tid, next);
      env.ev.push({ t: 'build', pid: p.id, tile: tid, level: next, kind, cost, cash: p.cash });
      log(env, `${p.name}: ${TILES[tid].name}에 ${BUILDING_NAMES[kind]} 건설 (${cost}C)`);
      return true;
    }

    case 'endTurn': {
      if (s.phase !== 'act') return fail(env, '아직 차례를 넘길 수 없어요');
      if (s.turn.extraRoll) return fail(env, '주사위를 한 번 더 굴려야 해요');
      nextTurn(env);
      return true;
    }

    case 'exchangeZodiac': {
      if (!['roll', 'act'].includes(s.phase)) return fail(env, '지금은 바꿀 수 없어요');
      if (!canExchangeZodiac(actor)) return fail(env, '서로 다른 별자리 3장이 필요해요');
      const kinds = distinctZodiac(actor);
      // 겹치지 않는 카드부터 쓰도록, 적게 가진 별자리부터 3종류를 낸다
      kinds.sort((x, y) => countOf(actor.zodiac, x) - countOf(actor.zodiac, y));
      const used = kinds.slice(0, 3);
      for (const z of used) actor.zodiac.splice(actor.zodiac.indexOf(z), 1);
      actor.cash += E.zodiacExchange;
      env.ev.push({ t: 'zodiacExchange', pid: actor.id, used, amount: E.zodiacExchange, cash: actor.cash });
      log(env, `${actor.name}: 별자리 3장을 ${E.zodiacExchange}C로 교환`);
      return true;
    }

    case 'useTicket': {
      if (s.phase !== 'roll' || s.turn.rolled) return fail(env, '턴 시작에만 쓸 수 있어요');
      if (!p.cards.includes('danuriTicket')) return fail(env, '다누리 탑승권이 없어요');
      removeCard(p, 'danuriTicket');
      env.ev.push({ t: 'cardUsed', pid: p.id, key: 'danuriTicket' });
      log(env, `${p.name}: 다누리 탑승권 사용`);
      s.phase = 'danuriPick';
      s.pending = { kind: 'danuriPick', actor: p.id };
      return true;
    }

    case 'danuriBoard': {
      if (s.phase !== 'danuriBoard') return fail(env, '탑승 단계가 아님');
      s.pending = null;
      if (a.yes && p.cash >= E.danuriFee) {
        charge(env, p, E.danuriFee, 'fund', '다누리 탑승료');
        p.danuriReady = true;
        env.ev.push({ t: 'danuriBoarded', pid: p.id });
        log(env, `${p.name}: 다누리 탐사선 탑승 (다음 턴에 원하는 칸으로)`);
      }
      finishLanding(env);
      return true;
    }

    case 'danuriPick': {
      if (s.phase !== 'danuriPick') return fail(env, '칸 고르기 단계가 아님');
      const target = Number(a.tile);
      if (!(target >= 0 && target < BOARD_SIZE) || target === p.pos) return fail(env, '다른 칸을 골라 주세요');
      p.danuriReady = false;
      s.pending = null;
      s.turn.rolled = true;
      log(env, `${p.name}: ${TILES[target].name}(으)로 바로 이동`);
      flyTo(env, p, target, 'danuri');
      landOn(env);
      return true;
    }

    case 'missionPick': {
      if (s.phase !== 'missionPick') return fail(env, '미션 카드 단계가 아님');
      const slot = Number(a.slot);
      if (![0, 1, 2].includes(slot)) return fail(env, '미션 카드를 골라 주세요');
      // 3장 중 1장이 불이익 카드. 고른 뒤에 정해도 확률은 같고, 상태를 들여다봐도 미리 알 수 없다
      const trap = env.R() < 1 / 3;
      const others = [0, 1, 2].filter((x) => x !== slot);
      const trapSlot = trap ? slot : others[Math.min(1, Math.floor(env.R() * 2))];
      env.ev.push({ t: 'missionPick', pid: p.id, slot, trapSlot });
      s.pending = null;
      if (trap) {
        applyMissionTrap(env, p, pick(env, MISSION_TRAPS).key);
        return true;
      }
      startQuiz(env, { kind: 'mission', actor: p.id, levels: null, unit: null, resume: 'landing' });
      return true;
    }

    case 'tollPay':
    case 'tollQuiz':
    case 'tollZodiac':
    case 'tollPass':
      return handleToll(env, p);

    case 'jailRoll':
    case 'jailQuiz':
    case 'jailPay':
      return handleJail(env, p);

    case 'bhRoll':
      return handleBlackHole(env, p);

    case 'target':
      return handleTarget(env);

    case 'discard': {
      if (s.phase !== 'discard') return fail(env, '버릴 단계가 아님');
      const owner = playerById(s, pend.actor);
      const idx = Number(a.index);
      if (!(idx >= 0 && idx < owner.cards.length)) return fail(env, '버릴 카드를 골라 주세요');
      const [gone] = owner.cards.splice(idx, 1);
      env.ev.push({ t: 'cardDiscard', pid: owner.id, key: gone });
      log(env, `${owner.name}: 보관 카드 '${findMissionCard(gone).name}' 버림`);
      const resume = pend.resume;
      s.pending = null;
      doResume(env, resume);
      return true;
    }

    default:
      return fail(env, '알 수 없는 행동');
  }
}

function countOf(arr, v) {
  return arr.filter((x) => x === v).length;
}

function removeCard(p, key) {
  const i = p.cards.indexOf(key);
  if (i >= 0) p.cards.splice(i, 1);
}

// ───────────────────────── 순서 정하기 ─────────────────────────
// 게임을 시작하면 모두 주사위 2개를 굴려 합이 큰 사람부터 1번, 2번… 순서가 된다.
// 합이 같은 사람끼리는 그 사람들만 다시 굴려 순서를 가린다.
// groups: 순서대로 늘어선 묶음. 1명짜리 묶음은 순서가 정해진 것, 여러 명이면 다시 굴릴 사람들

function startOrderRoll(env) {
  const { s, ev } = env;
  const ids = activePlayers(s).map((p) => p.id);
  s.phase = 'order';
  s.pending = { kind: 'order', actor: null };
  s.orderRoll = { round: 1, groups: [ids], waiting: ids.slice(), rolls: {}, sums: {}, tie: null, done: false };
  ev.push({ t: 'orderStart', players: ids });
  log(env, '순서 정하기: 모두 주사위를 굴려요 (합이 큰 사람부터 1번)');
}

function handleOrderRoll(env) {
  const { s, ev, action: a } = env;
  const o = s.orderRoll;
  if (s.phase !== 'order' || !o) return fail(env, '순서 정하기 단계가 아님');
  if (!o.waiting.includes(a.pid)) return fail(env, '이미 굴렸어요');
  // 몇 번째 굴림을 보고 보낸 것인지(동점으로 다시 굴릴 때 늦게 온 지난 클릭을 막는다)
  if (a.round != null && a.round !== o.round) return fail(env, '이미 지난 굴림이에요');
  const d1 = d6(env);
  const d2 = d6(env);
  o.rolls[a.pid] = [d1, d2];
  o.sums[a.pid] = [...(o.sums[a.pid] || []), d1 + d2];
  o.waiting = o.waiting.filter((id) => id !== a.pid);
  ev.push({ t: 'orderDice', pid: a.pid, dice: [d1, d2], round: o.round, auto: !!a.auto });
  log(env, `${nameOf(s, a.pid)}: 순서 주사위 ${d1}+${d2} = ${d1 + d2}${a.auto ? ' (시간이 다 돼 자동)' : ''}`);
  if (o.waiting.length) return true;

  // 모두 굴렸으면 묶음마다 합이 큰 순서로 나눈다
  const sum = (id) => o.rolls[id][0] + o.rolls[id][1];
  const groups = [];
  const tied = [];
  for (const g of o.groups) {
    if (g.length === 1) { groups.push(g); continue; }
    const sums = [...new Set(g.map(sum))].sort((x, y) => y - x);
    for (const v of sums) {
      const sub = g.filter((id) => sum(id) === v);
      groups.push(sub);
      if (sub.length > 1) tied.push(sub);
    }
  }
  o.groups = groups;
  if (tied.length) {
    o.round += 1;
    o.waiting = tied.flat();
    o.tie = tied.map((g) => ({ ids: g, sum: sum(g[0]) }));
    ev.push({ t: 'orderTie', tie: o.tie, round: o.round });
    for (const g of o.tie) log(env, `합 ${g.sum} 동점: ${g.ids.map((id) => nameOf(s, id)).join(', ')} 다시 굴려요`);
    return true;
  }
  finishOrderRoll(env);
  return true;
}

function finishOrderRoll(env) {
  const { s, ev } = env;
  const order = s.orderRoll.groups.map((g) => g[0]);
  const byId = new Map(s.players.map((p) => [p.id, p]));
  // 순서대로 자리 번호(1P, 2P…와 색)를 다시 매긴다
  const rest = s.players.filter((p) => !order.includes(p.id));
  s.players = [...order.map((id) => byId.get(id)), ...rest];
  s.players.forEach((p, i) => { p.seat = i; });
  s.turnIndex = 0;
  s.pending = null;
  // 화면에 결과를 보여 주려고 남겨 둔다(phase가 order가 아니면 더는 쓰지 않음)
  s.orderRoll.done = true;
  s.orderRoll.order = order;
  s.orderRoll.waiting = [];
  ev.push({ t: 'turnOrder', order });
  log(env, `순서: ${order.map((id, i) => `${i + 1}번 ${nameOf(s, id)}`).join(', ')}`);
  roundStart(env);
  if (s.phase !== 'quiz') beginTurn(env);
}

// ───────────────────────── 라운드와 턴 ─────────────────────────

function roundStart(env) {
  const { s, ev } = env;
  s.bloodMoon = false;
  if (s.round > 1) s.moonPhase = (s.moonPhase + 1) % MOON_PHASES.length;
  ev.push({ t: 'round', round: s.round, moonPhase: s.moonPhase });
  log(env, `${s.round}라운드 시작 · 달: ${MOON_PHASES[s.moonPhase].name}`);

  if ((s.round - 1) % E.sunspotEvery === 0) {
    const die = d6(env);
    const stage = SUN_STAGES.findIndex((st) => st.dice.includes(die));
    s.sunStage = stage < 0 ? 1 : stage;
    ev.push({ t: 'sunspot', die, stage: s.sunStage });
    log(env, `흑점 주사위 ${die} → 태양 활동 '${SUN_STAGES[s.sunStage].name}'`);
  }

  const ast = s.tiles[7];
  if (ast && ast.owner) {
    const owner = playerById(s, ast.owner);
    if (owner && !owner.bankrupt) {
      owner.cash += E.asteroidIncome;
      ev.push({ t: 'income', pid: owner.id, amount: E.asteroidIncome, reason: '소행성 채굴권', tile: 7, cash: owner.cash });
      log(env, `${owner.name}: 소행성 채굴권 +${E.asteroidIncome}C`);
    }
  }

  const phaseKey = MOON_PHASES[s.moonPhase].key;
  if (phaseKey === 'new' || phaseKey === 'full') {
    const kind = phaseKey === 'new' ? 'solar' : 'lunar';
    const die = d6(env);
    const success = E.eclipseSuccess.includes(die);
    ev.push({ t: 'eclipseRoulette', kind, die, success });
    if (success && kind === 'solar') {
      ev.push({ t: 'eclipse', kind });
      log(env, '개기 일식! 코로나 관측 찬스');
      startQuiz(env, {
        kind: 'corona', actor: 'all', levels: [2], unit: null, resume: 'beginTurn',
        participants: activePlayers(s).map((p) => p.id),
      });
      return;
    }
    if (success && kind === 'lunar') {
      s.bloodMoon = true;
      ev.push({ t: 'eclipse', kind });
      log(env, `개기 월식! 이번 라운드 달 통행료 ${E.bloodMoonMult}배`);
    } else {
      log(env, `${kind === 'solar' ? '일식' : '월식'} 룰렛 ${die} → 일어나지 않음`);
    }
  }
}

function beginTurn(env) {
  const { s, ev } = env;
  const p = currentPlayer(s);
  if (p.bankrupt) { nextTurn(env); return; }
  s.quiz = null;
  s.turn = {
    pid: p.id, doubles: 0, lastDouble: false, rolled: false, extraRoll: null,
    canBuild: false, built: false, cometUsed: false, cometPending: false,
  };
  ev.push({ t: 'turn', pid: p.id, round: s.round });
  if (p.bhTurns > 0) {
    s.phase = 'blackHole';
    s.pending = { kind: 'blackHole', actor: p.id, left: p.bhTurns };
    return;
  }
  if (p.jailTurns > 0) {
    s.phase = 'jail';
    s.pending = { kind: 'jail', actor: p.id };
    return;
  }
  if (p.danuriReady) {
    s.phase = 'danuriPick';
    s.pending = { kind: 'danuriPick', actor: p.id };
    return;
  }
  s.phase = 'roll';
  s.pending = { kind: 'roll', actor: p.id };
}

function nextTurn(env) {
  const { s } = env;
  const n = s.players.length;
  if (activePlayers(s).length <= 1) { gameOver(env, 'lastStanding'); return; }
  let idx = s.turnIndex;
  let wrapped = false;
  for (let k = 0; k < n; k++) {
    idx = (idx + 1) % n;
    if (idx === 0) wrapped = true;
    if (!s.players[idx].bankrupt) break;
  }
  s.turnIndex = idx;
  s.pending = null;
  if (wrapped) {
    s.round += 1;
    if (s.round > s.settings.rounds) {
      s.round = s.settings.rounds;
      gameOver(env, 'rounds');
      return;
    }
    roundStart(env);
    if (s.phase === 'quiz' || s.phase === 'gameover') return;
  }
  beginTurn(env);
}

// ───────────────────────── 주사위와 이동 ─────────────────────────

function doRoll(env, p) {
  const { s, ev } = env;
  const t = s.turn;
  let oneDie = false;
  let dir = 1;
  const notes = [];
  if (!t.rolled) {
    // 지난 턴에 받은 효과는 이번 턴 첫 굴림에만 적용
    if (p.oneDie) { oneDie = true; p.oneDie = false; notes.push('jupiter'); }
    if (p.reverse) { dir = -1; p.reverse = false; notes.push('uranus'); }
    if (p.magStorm) {
      p.magStorm = false;
      const coin = env.R() < 0.5 ? 1 : -1;
      dir = coin;
      ev.push({ t: 'coin', kind: 'magStorm', pid: p.id, result: coin > 0 ? 'forward' : 'backward' });
      notes.push('magStorm');
    }
  }
  const d1 = d6(env);
  const d2 = oneDie ? 0 : d6(env);
  const isDouble = !oneDie && d1 === d2;
  t.rolled = true;
  t.lastDouble = isDouble;
  t.extraRoll = null;
  t.canBuild = false;
  if (isDouble) t.doubles += 1;
  s.pending = null;
  ev.push({ t: 'dice', pid: p.id, dice: oneDie ? [d1] : [d1, d2], double: isDouble, dir, notes, doubles: t.doubles, auto: !!env.action.auto });
  log(env, `${p.name}: 주사위 ${oneDie ? d1 : `${d1}+${d2}`}${isDouble ? ' (더블!)' : ''}${dir < 0 ? ' · 거꾸로 이동' : ''}`);
  if (isDouble && t.doubles >= 3) {
    ev.push({ t: 'triple', pid: p.id });
    log(env, `${p.name}: 더블 3번! 통신 두절 구역으로`);
    sendToJail(env, p);
    finishLanding(env);
    return true;
  }
  const sum = d1 + d2;
  if (p.cards.includes('orbitFix')) {
    s.phase = 'adjust';
    s.pending = { kind: 'adjust', actor: p.id, sum, dir };
    return true;
  }
  moveSteps(env, p, sum, dir);
  landOn(env);
  return true;
}

function gainSalary(env, p, amount, kind) {
  p.cash += amount;
  env.ev.push({ t: 'salary', pid: p.id, amount, kind, cash: p.cash });
  log(env, `${p.name}: 지구 기지 보급 +${amount}C`);
}

function moveSteps(env, p, steps, dir) {
  const path = [];
  let pos = p.pos;
  let passed = false;
  for (let i = 1; i <= steps; i++) {
    pos = (pos + dir + BOARD_SIZE) % BOARD_SIZE;
    path.push(pos);
    if (dir > 0 && pos === 0 && i < steps) passed = true;
  }
  const from = p.pos;
  p.pos = pos;
  env.ev.push({ t: 'move', pid: p.id, from, path, dir });
  if (passed) gainSalary(env, p, E.passStart, 'pass');
  if (pos === 0 && steps > 0) gainSalary(env, p, E.stopStart, 'stop');
}

// 앞으로 바로 날아가기(다누리, 혜성 접근). 지구 기지를 지나면 보급
function flyTo(env, p, target, why) {
  const from = p.pos;
  const steps = (target - from + BOARD_SIZE) % BOARD_SIZE;
  const passed = steps > 0 && from + steps > BOARD_SIZE; // 0을 지나침(멈추는 것은 제외)
  p.pos = target;
  env.ev.push({ t: 'fly', pid: p.id, from, to: target, why });
  if (passed) gainSalary(env, p, E.passStart, 'pass');
  if (target === 0 && steps > 0) gainSalary(env, p, E.stopStart, 'stop');
}

function sendToJail(env, p) {
  const { s } = env;
  const from = p.pos;
  p.pos = JAIL_TILE;
  p.jailTurns = E.jailTurns;
  p.bhTurns = 0;
  p.danuriReady = false;
  env.ev.push({ t: 'jail', pid: p.id, from });
  log(env, `${p.name}: 통신 두절 구역에 갇힘 (최대 ${E.jailTurns}턴)`);
  if (s.turn && s.turn.pid === p.id) {
    s.turn.lastDouble = false;
    s.turn.cometPending = false;
  }
}

// ───────────────────────── 칸 처리 ─────────────────────────

function landOn(env) {
  const { s, ev } = env;
  const p = currentPlayer(s);
  s.turn.built = false;
  ev.push({ t: 'land', pid: p.id, tile: p.pos });
  // 천체 칸이면 먼저 천체 설명 카드를 띄운다(닫으면 원래 칸 처리)
  if (openStudy(env, p)) return;
  resolveTile(env);
}

function resolveTile(env) {
  const { s, ev } = env;
  const p = currentPlayer(s);
  const tile = TILES[p.pos];

  switch (tile.type) {
    case 'start':
    case 'jail':
      finishLanding(env);
      return;
    case 'fund': {
      const amount = s.fund;
      s.fund = 0;
      p.cash += amount;
      ev.push({ t: 'fundCollect', pid: p.id, amount, cash: p.cash });
      log(env, `${p.name}: 우주 탐사 기금 ${amount}C 획득`);
      finishLanding(env);
      return;
    }
    case 'danuri':
      if (p.cash >= E.danuriFee) {
        s.phase = 'danuriBoard';
        s.pending = { kind: 'danuriBoard', actor: p.id };
      } else finishLanding(env);
      return;
    case 'mission':
      s.phase = 'missionPick';
      s.pending = { kind: 'missionPick', actor: p.id };
      ev.push({ t: 'missionOffer', pid: p.id });
      return;
    case 'event':
      drawEventCard(env, p);
      return;
    case 'observatory':
      startQuiz(env, { kind: 'observatory', actor: p.id, levels: [2, 3], unit: '7-2', resume: 'landing' });
      return;
    case 'blackhole':
      trapInBlackHole(env, p);
      finishLanding(env);
      return;
    case 'timewarp': {
      const others = activePlayers(s).filter((o) => o.id !== p.id).map((o) => o.id);
      if (!others.length) { finishLanding(env); return; }
      ev.push({ t: 'warpOffer', pid: p.id });
      s.phase = 'target';
      s.pending = { kind: 'target', target: 'warpWho', actor: p.id, options: others, optional: true, resume: 'landing' };
      return;
    }
    case 'land':
      landProperty(env, p, tile);
      return;
    default:
      finishLanding(env);
  }
}

// ───────────────────────── 천체 설명 카드 ─────────────────────────
// 설정(s.settings.study.mode): off | instant(바로 닫기) | timed(몇 초 뒤 닫기) | quiz(문제 풀고 닫기)
// 사람 플레이어만 띄운다. 문제를 2번 연속 틀리면 코인을 무작위로 잃고 정답을 본 뒤 닫는다.

function openStudy(env, p) {
  const { s, ev } = env;
  const st = s.settings.study;
  if (!st || st.mode === 'off' || p.isAI || p.bankrupt) return false;
  const info = STUDY[p.pos];
  if (!info) return false;
  if (!p.studied) p.studied = [];
  if (st.once && p.studied.includes(p.pos)) return false;
  if (!p.studied.includes(p.pos)) p.studied.push(p.pos);
  s.seq += 1;
  const pend = { kind: 'study', id: s.seq, actor: p.id, tile: p.pos, mode: st.mode, seconds: st.seconds || 0 };
  if (st.mode === 'quiz') {
    pend.qi = Math.min(info.questions.length - 1, Math.floor(env.R() * info.questions.length));
    pend.order = shuffled(env, [0, 1, 2, 3]);
    pend.tries = [];
    pend.misses = 0;
    pend.done = null;
  }
  s.phase = 'study';
  s.pending = pend;
  ev.push({ t: 'study', pid: p.id, tile: p.pos, study: { ...pend } });
  return true;
}

function handleStudy(env, p) {
  const { s, ev, action: a } = env;
  const pend = s.pending;
  if (s.phase !== 'study' || !pend || pend.kind !== 'study') return fail(env, '천체 설명 단계가 아님');
  const info = STUDY[pend.tile];
  if (a.type === 'studyClose') {
    if (pend.mode === 'quiz' && !pend.done) return fail(env, '문제를 먼저 풀어야 해요');
    closeStudy(env, p, pend.done === 'fail' ? 'fail' : 'close');
    return true;
  }
  if (a.type === 'studyTimeout') {
    if (pend.mode !== 'quiz' || pend.done) return fail(env, '지금은 시간 초과가 아니에요');
    failStudy(env, p, -1, true);
    return true;
  }
  if (pend.mode !== 'quiz' || pend.done) return fail(env, '지금은 답할 수 없어요');
  const choice = Number.isInteger(a.choice) && a.choice >= 0 && a.choice < 4 ? a.choice : -1;
  if (choice < 0 || pend.tries.includes(choice)) return fail(env, '고를 수 없는 보기예요');
  const answer = pend.order.indexOf(0);
  if (choice === answer) {
    pend.done = 'correct';
    ev.push({ t: 'studyResult', pid: p.id, tile: pend.tile, choice, answer, correct: true, misses: pend.misses });
    log(env, `${p.name}: ${info.name} 확인 문제 정답`);
    closeStudy(env, p, 'correct');
    return true;
  }
  pend.tries.push(choice);
  pend.misses += 1;
  if (pend.misses < 2) {
    ev.push({ t: 'studyResult', pid: p.id, tile: pend.tile, choice, correct: false, misses: pend.misses });
    return true;
  }
  failStudy(env, p, choice, false);
  return true;
}

// 확인 문제 실패(2번 연속 오답 또는 20초 초과): 코인을 무작위로 잃고(우주 탐사 기금으로),
// 닫은 뒤 이 칸에서는 땅을 사거나 건물을 지을 수 없다
function failStudy(env, p, choice, timeout) {
  const { s, ev } = env;
  const pend = s.pending;
  const info = STUDY[pend.tile];
  const answer = pend.order.indexOf(0);
  const n = Math.floor((STUDY_FINE.max - STUDY_FINE.min) / STUDY_FINE.step) + 1;
  const fine = STUDY_FINE.min + Math.min(n - 1, Math.floor(env.R() * n)) * STUDY_FINE.step;
  pend.done = 'fail';
  pend.fine = fine;
  pend.timeout = timeout;
  const why = timeout ? '시간 초과' : '2번 연속 오답';
  ev.push({ t: 'studyResult', pid: p.id, tile: pend.tile, choice, answer, correct: false, misses: pend.misses, fine, timeout });
  log(env, `${p.name}: ${info.name} 확인 문제 ${why} → ${fine}C를 잃음`);
  charge(env, p, fine, 'fund', `${info.name} 확인 문제 ${why}`);
  if (s.phase === 'gameover') return;
  if (p.bankrupt) { s.pending = null; finishLanding(env); }
}

function closeStudy(env, p, how) {
  const { s, ev } = env;
  const pend = s.pending;
  if (how === 'fail' && s.turn) s.turn.studyFail = pend.tile;
  s.pending = null;
  ev.push({ t: 'studyClose', pid: p.id, tile: pend.tile, how });
  resolveTile(env);
}

function landProperty(env, p, tile) {
  const { s, ev } = env;
  const st = s.tiles[tile.id];
  if (tile.key === 'comet' && !s.turn.cometUsed) s.turn.cometPending = true;

  if (!st.owner) {
    if (s.turn && s.turn.studyFail === tile.id) {
      ev.push({ t: 'studyNoBuy', pid: p.id, tile: tile.id });
      log(env, `${p.name}: 확인 문제를 못 맞혀 ${tile.name}을(를) 살 수 없음`);
      finishLanding(env);
      return;
    }
    if (p.cash >= tile.price) {
      s.phase = 'buy';
      s.pending = { kind: 'buy', actor: p.id, tile: tile.id, price: tile.price };
    } else {
      ev.push({ t: 'cantAfford', pid: p.id, tile: tile.id });
      finishLanding(env);
    }
    return;
  }

  if (st.owner === p.id) {
    if (tile.key === 'mars') {
      startQuiz(env, { kind: 'mars', actor: p.id, levels: [1], unit: null, resume: 'landing' });
      return;
    }
    finishLanding(env);
    return;
  }

  // 남의 땅
  let coin = null;
  if (tile.key === 'mercury') {
    coin = env.R() < 0.5 ? 'day' : 'night';
    ev.push({ t: 'coin', kind: 'mercury', pid: p.id, result: coin });
  }
  const amount = tollFor(s, tile.id, coin);
  const owner = playerById(s, st.owner);
  if (amount <= 0) {
    ev.push({ t: 'toll', pid: p.id, owner: owner.id, tile: tile.id, amount: 0, waived: 'zero' });
    log(env, `${p.name}: ${tile.name} 통행료 0C`);
    afterToll(env, p, tile.id);
    return;
  }
  s.phase = 'toll';
  s.pending = { kind: 'toll', actor: p.id, owner: owner.id, tile: tile.id, amount, coin };
  ev.push({ t: 'tollDue', pid: p.id, owner: owner.id, tile: tile.id, amount, coin });
}

function handleToll(env, p) {
  const { s, ev, action } = env;
  if (s.phase !== 'toll') return fail(env, '통행료 단계가 아님');
  const pend = s.pending;
  const owner = playerById(s, pend.owner);
  const tile = TILES[pend.tile];
  switch (action.type) {
    case 'tollPay':
      s.pending = null;
      charge(env, p, pend.amount, owner, `${tile.name} 통행료`);
      ev.push({ t: 'toll', pid: p.id, owner: owner.id, tile: tile.id, amount: pend.amount });
      log(env, `${p.name} → ${owner.name}: ${tile.name} 통행료 ${pend.amount}C`);
      break;
    case 'tollQuiz':
      if (!s.settings.negotiation) return fail(env, '통행료 협상 퀴즈가 꺼져 있어요');
      s.pending = null;
      ev.push({ t: 'negotiate', pid: p.id });
      startQuiz(env, {
        kind: 'toll', actor: p.id, levels: [2], unit: null, resume: 'toll',
        context: { owner: owner.id, tile: tile.id, amount: pend.amount },
      });
      return true;
    case 'tollZodiac': {
      if (!p.zodiac.length) return fail(env, '별자리 카드가 없어요');
      // 겹치는 별자리부터 쓴다
      let idx = p.zodiac.findIndex((z) => countOf(p.zodiac, z) > 1);
      if (idx < 0) idx = 0;
      const [z] = p.zodiac.splice(idx, 1);
      s.pending = null;
      ev.push({ t: 'toll', pid: p.id, owner: owner.id, tile: tile.id, amount: 0, waived: 'zodiac', zodiac: z });
      log(env, `${p.name}: ${ZODIAC[z]} 카드로 통행료 면제`);
      break;
    }
    case 'tollPass':
      if (!p.cards.includes('tollPass')) return fail(env, '통행료 면제권이 없어요');
      removeCard(p, 'tollPass');
      s.pending = null;
      ev.push({ t: 'cardUsed', pid: p.id, key: 'tollPass' });
      ev.push({ t: 'toll', pid: p.id, owner: owner.id, tile: tile.id, amount: 0, waived: 'pass' });
      log(env, `${p.name}: 통행료 면제권 사용`);
      break;
    default:
      return fail(env, '알 수 없는 선택');
  }
  if (s.phase === 'gameover') return true;
  afterToll(env, p, tile.id);
  return true;
}

function afterToll(env, p, tileId) {
  const { s, ev } = env;
  if (s.phase === 'gameover') return;
  if (p.bankrupt) { finishLanding(env); return; }
  const tile = TILES[tileId];
  if (tile.key === 'jupiter') {
    p.oneDie = true;
    ev.push({ t: 'ability', key: 'jupiter', pid: p.id });
    log(env, `${p.name}: 대적점 소용돌이 → 다음 턴 주사위 1개`);
  } else if (tile.key === 'uranus') {
    p.reverse = true;
    ev.push({ t: 'ability', key: 'uranus', pid: p.id });
    log(env, `${p.name}: 누워서 도는 행성 → 다음 턴 거꾸로 이동`);
  } else if (tile.key === 'neptune') {
    ev.push({ t: 'ability', key: 'neptune', pid: p.id });
    log(env, `${p.name}: 태양계 끝 → 우주 사건 카드 1장`);
    drawEventCard(env, p);
    return;
  }
  finishLanding(env);
}

function finishLanding(env) {
  const { s, ev } = env;
  if (s.phase === 'gameover') return;
  const p = currentPlayer(s);
  if (p.bankrupt) { nextTurn(env); return; }
  const t = s.turn;
  const jailed = (p.jailTurns > 0 && p.pos === JAIL_TILE) || (p.bhTurns > 0 && p.pos === BLACKHOLE_TILE);
  let extra = null;
  if (!jailed) {
    if (t.lastDouble) extra = 'double';
    else if (t.cometPending && !t.cometUsed) { extra = 'comet'; t.cometUsed = true; t.cometPending = false; }
    else if (p.bonusRoll > 0) { p.bonusRoll -= 1; extra = 'bonus'; }
  } else {
    t.cometPending = false;
  }
  t.extraRoll = extra;
  t.canBuild = !t.built && canBuildOn(s, p, p.pos) && t.studyFail !== p.pos;
  s.phase = 'act';
  s.pending = { kind: 'act', actor: p.id };
  s.quiz = null;
  if (extra) ev.push({ t: 'extraRoll', pid: p.id, why: extra });
}

function checkConquest(env, p) {
  const { s } = env;
  if (CONQUEST_TILES.every((id) => s.tiles[id] && s.tiles[id].owner === p.id)) {
    gameOver(env, 'conquest', p.id);
    return true;
  }
  return false;
}

// ───────────────────────── 돈 ─────────────────────────

// to: 플레이어 객체 | 'fund' | 'bank'
function charge(env, p, amount, to, reason) {
  const { s, ev } = env;
  amount = Math.max(0, Math.round(amount));
  if (amount === 0 || p.bankrupt) return 0;
  if (p.cash < amount) liquidate(env, p, amount);
  const paid = Math.min(p.cash, amount);
  p.cash -= paid;
  let toId = 'bank';
  if (to === 'fund') { s.fund += paid; toId = 'fund'; }
  else if (to && to.id) { to.cash += paid; toId = to.id; }
  ev.push({ t: 'pay', from: p.id, to: toId, amount: paid, reason, cash: p.cash, fund: s.fund,
    toCash: to && to.id ? to.cash : undefined });
  if (paid < amount) bankrupt(env, p);
  return paid;
}

function liquidate(env, p, need) {
  const { s, ev } = env;
  // 1) 건물을 건설비의 절반에 (싼 것부터 한 단계씩)
  while (p.cash < need) {
    let best = null;
    s.tiles.forEach((st, i) => {
      if (st && st.owner === p.id && st.level > 0) {
        const value = Math.round((buildCost(i, st.level) || 0) * E.sellBuildingRate);
        if (!best || value < best.value) best = { i, value };
      }
    });
    if (!best) break;
    const st = s.tiles[best.i];
    const kind = buildingKind(best.i, st.level);
    st.level -= 1;
    p.cash += best.value;
    ev.push({ t: 'sell', pid: p.id, tile: best.i, what: 'building', kind, level: st.level, amount: best.value, cash: p.cash });
    log(env, `${p.name}: ${TILES[best.i].name}의 ${BUILDING_NAMES[kind]}을(를) ${best.value}C에 팖`);
  }
  // 2) 땅을 땅값의 절반에 (싼 것부터)
  while (p.cash < need) {
    let best = null;
    s.tiles.forEach((st, i) => {
      if (st && st.owner === p.id) {
        const value = Math.round(TILES[i].price * E.sellLandRate);
        if (!best || value < best.value) best = { i, value };
      }
    });
    if (!best) break;
    s.tiles[best.i].owner = null;
    s.tiles[best.i].level = 0;
    p.cash += best.value;
    ev.push({ t: 'sell', pid: p.id, tile: best.i, what: 'land', amount: best.value, cash: p.cash });
    log(env, `${p.name}: ${TILES[best.i].name}을(를) ${best.value}C에 팖`);
  }
}

function bankrupt(env, p) {
  const { s, ev } = env;
  if (p.bankrupt) return;
  p.bankrupt = true;
  p.cash = 0;
  p.cards = [];
  p.jailTurns = 0;
  p.danuriReady = false;
  const freed = [];
  s.tiles.forEach((st, i) => {
    if (st && st.owner === p.id) { st.owner = null; st.level = 0; freed.push(i); }
  });
  ev.push({ t: 'bankrupt', pid: p.id, freed });
  log(env, `${p.name}: 파산!`);
  if (activePlayers(s).length <= 1) gameOver(env, 'lastStanding');
}

function gameOver(env, reason, winnerId) {
  const { s, ev } = env;
  const ranking = s.players.map((p) => ({
    pid: p.id, name: p.name, seat: p.seat, assets: p.bankrupt ? 0 : totalAssets(s, p.id),
    cash: p.cash, bankrupt: p.bankrupt,
  }));
  ranking.sort((a, b) => {
    if (winnerId) { if (a.pid === winnerId) return -1; if (b.pid === winnerId) return 1; }
    if (a.bankrupt !== b.bankrupt) return a.bankrupt ? 1 : -1;
    return b.assets - a.assets || b.cash - a.cash;
  });
  s.phase = 'gameover';
  s.pending = null;
  s.quiz = null;
  s.ranking = ranking;
  // 끝 화면의 '틀린 문제 다시 보기'용(온라인 방에서는 방장의 문제를 쓰므로 함께 담는다)
  const wrongIds = new Set(s.players.flatMap((p) => p.wrong));
  s.review = {};
  for (const q of env.ctx.questions || []) {
    if (wrongIds.has(q.id)) s.review[q.id] = { text: q.text, answer: q.choices[0], explain: q.explain, page: q.page };
  }
  s.winner = { pid: ranking[0].pid, reason };
  const reasonText = { rounds: '정해진 라운드 종료', lastStanding: '나머지 플레이어 모두 파산', conquest: '태양계 정복' }[reason];
  ev.push({ t: 'gameOver', reason, winner: ranking[0].pid, ranking });
  log(env, `게임 끝! ${ranking[0].name} 승리 (${reasonText})`);
}

// ───────────────────────── 통신 두절 ─────────────────────────

function handleJail(env, p) {
  const { s, ev, action } = env;
  if (s.phase !== 'jail') return fail(env, '통신 두절 단계가 아님');
  if (action.type === 'jailRoll') {
    const d1 = d6(env);
    const d2 = d6(env);
    const ok = d1 === d2;
    s.pending = null;
    s.turn.rolled = true;
    ev.push({ t: 'dice', pid: p.id, dice: [d1, d2], double: ok, dir: 1, notes: ['jail'], doubles: 0 });
    if (ok) {
      p.jailTurns = 0;
      ev.push({ t: 'jailEscape', pid: p.id, how: 'double' });
      log(env, `${p.name}: 더블로 통신 복구! 탈출`);
      moveSteps(env, p, d1 + d2, 1);
      landOn(env);
    } else {
      jailFail(env, p);
    }
    return true;
  }
  if (action.type === 'jailQuiz') {
    s.pending = null;
    const level = s.sunStage === 2 ? 2 : 1;
    startQuiz(env, { kind: 'jail', actor: p.id, levels: [level], unit: null, resume: 'jail' });
    return true;
  }
  if (action.type === 'jailPay') {
    if (p.cash < E.jailFee) return fail(env, '복구비가 모자라요');
    s.pending = null;
    charge(env, p, E.jailFee, 'fund', '통신 복구비');
    p.jailTurns = 0;
    ev.push({ t: 'jailEscape', pid: p.id, how: 'pay' });
    log(env, `${p.name}: 복구비 ${E.jailFee}C를 내고 탈출`);
    s.phase = 'roll';
    s.pending = { kind: 'roll', actor: p.id };
    return true;
  }
  return fail(env, '알 수 없는 선택');
}

function jailFail(env, p) {
  const { s, ev } = env;
  p.jailTurns -= 1;
  ev.push({ t: 'jailStay', pid: p.id, left: p.jailTurns });
  log(env, p.jailTurns > 0 ? `${p.name}: 탈출 실패 (남은 ${p.jailTurns}턴)` : `${p.name}: 탈출 실패 · 다음 차례에 자동으로 나와요`);
  s.turn.extraRoll = null;
  s.turn.canBuild = false;
  s.phase = 'act';
  s.pending = { kind: 'act', actor: p.id };
}

// ───────────────────────── 블랙홀 ─────────────────────────
// 멈추면 3턴 동안 갇힌다. 내 차례마다 주사위 2개를 굴려 더블이면 탈출(나온 수만큼 이동).
// 탈출할 때의 더블은 '한 번 더 굴리기'를 주지 않는다.

function trapInBlackHole(env, p) {
  const { s, ev } = env;
  p.bhTurns = E.blackHoleTurns;
  p.jailTurns = 0;
  p.danuriReady = false;
  ev.push({ t: 'blackHole', pid: p.id, turns: p.bhTurns });
  log(env, `${p.name}: 블랙홀에 빨려 들어감 (${p.bhTurns}턴 동안 못 움직임)`);
  if (s.turn && s.turn.pid === p.id) {
    s.turn.lastDouble = false;
    s.turn.cometPending = false;
  }
}

function handleBlackHole(env, p) {
  const { s, ev } = env;
  if (s.phase !== 'blackHole') return fail(env, '블랙홀 단계가 아님');
  const d1 = d6(env);
  const d2 = d6(env);
  const ok = d1 === d2;
  s.pending = null;
  s.turn.rolled = true;
  ev.push({ t: 'dice', pid: p.id, dice: [d1, d2], double: ok, dir: 1, notes: ['blackhole'], doubles: 0, auto: !!env.action.auto });
  if (ok) {
    p.bhTurns = 0;
    ev.push({ t: 'bhEscape', pid: p.id });
    log(env, `${p.name}: 더블! 블랙홀 탈출 (${d1 + d2}칸 이동, 한 번 더 굴리기 없음)`);
    moveSteps(env, p, d1 + d2, 1);
    landOn(env);
    return true;
  }
  p.bhTurns -= 1;
  ev.push({ t: 'bhStay', pid: p.id, left: p.bhTurns });
  log(env, p.bhTurns > 0 ? `${p.name}: 블랙홀 탈출 실패 (남은 ${p.bhTurns}턴)` : `${p.name}: 블랙홀 탈출 실패 · 다음 차례부터 움직일 수 있어요`);
  s.turn.extraRoll = null;
  s.turn.canBuild = false;
  s.phase = 'act';
  s.pending = { kind: 'act', actor: p.id };
  return true;
}

// ───────────────────────── 타임 워프 ─────────────────────────
// 다른 사람 1명의 말을 원하는 칸으로 보낸다. 지구 기지 보급은 없다.
// 도착한 칸이 남의 땅이면 그 자리에서 통행료를 내고, 블랙홀이면 갇힌다. 다른 칸은 말만 옮긴다.

export function warpTargets(s, whoId) {
  const who = playerById(s, whoId);
  const out = [];
  for (let i = 0; i < BOARD_SIZE; i++) if (i !== TIMEWARP_TILE && (!who || i !== who.pos)) out.push(i);
  return out;
}

function warpPlayer(env, p, whoId, tile) {
  const { s, ev } = env;
  const q = playerById(s, whoId);
  const from = q.pos;
  q.pos = tile;
  q.jailTurns = 0;
  q.bhTurns = 0;
  ev.push({ t: 'warp', pid: p.id, target: q.id, from, to: tile });
  log(env, `${p.name}: 타임 워프로 ${q.name}을(를) ${TILES[tile].name}(으)로 보냄`);
  const t = TILES[tile];
  if (t.type === 'blackhole') {
    trapInBlackHole(env, q);
    return;
  }
  if (t.type !== 'land') return;
  const st = s.tiles[tile];
  if (!st.owner || st.owner === q.id) return;
  const owner = playerById(s, st.owner);
  const amount = tollFor(s, tile, null);
  if (amount <= 0 || !owner || owner.bankrupt) return;
  const paid = charge(env, q, amount, owner, `${t.name} 통행료`);
  ev.push({ t: 'toll', pid: q.id, owner: owner.id, tile, amount: paid, warp: true });
  log(env, `${q.name} → ${owner.name}: ${t.name} 통행료 ${paid}C (타임 워프)`);
}

// ───────────────────────── 우주 사건 카드 ─────────────────────────

function buildEventDeck(env) {
  const all = [];
  for (const c of EVENT_CARDS) for (let i = 0; i < c.count; i++) all.push(c.key);
  return shuffled(env, all);
}

function drawEventCard(env, p) {
  const { s, ev } = env;
  if (!s.eventDeck.length) {
    s.eventDeck = buildEventDeck(env);
    ev.push({ t: 'deckShuffle' });
  }
  const key = s.eventDeck.shift();
  const card = findEventCard(key);
  const active = s.sunStage === 2;
  const mult = active ? E.sunActiveMult : 1;
  ev.push({ t: 'eventCard', pid: p.id, key, active });
  log(env, `${p.name}: 우주 사건 카드 '${card.name}'`);

  if (card.harmful && p.cards.includes('weatherForecast')) {
    removeCard(p, 'weatherForecast');
    ev.push({ t: 'cardUsed', pid: p.id, key: 'weatherForecast', blocked: key });
    log(env, `${p.name}: 우주 기상 예보로 피해를 막음`);
    finishLanding(env);
    return;
  }

  switch (key) {
    case 'flare':
      sendToJail(env, p);
      finishLanding(env);
      return;
    case 'solarWind': {
      for (let k = 0; k < mult; k++) {
        const target = cheapestFragile(s, p.id);
        if (target != null) {
          const st = s.tiles[target];
          const kind = buildingKind(target, st.level);
          st.level -= 1;
          ev.push({ t: 'demolish', pid: p.id, tile: target, kind, level: st.level });
          log(env, `${p.name}: 태양풍으로 ${TILES[target].name}의 ${BUILDING_NAMES[kind]} 철거`);
        } else {
          charge(env, p, card.amount, 'fund', '태양풍 피해');
          log(env, `${p.name}: 철거할 건물이 없어 ${card.amount}C를 기금에`);
        }
        if (s.phase === 'gameover') return;
      }
      finishLanding(env);
      return;
    }
    case 'polarRoute': {
      const steps = card.steps * mult;
      log(env, `${p.name}: ${steps}칸 뒤로`);
      moveSteps(env, p, steps, -1);
      landOn(env);
      return;
    }
    case 'blackout':
      charge(env, p, card.amount * mult, 'fund', '정전 복구비');
      finishLanding(env);
      return;
    case 'magStorm':
      p.magStorm = true;
      log(env, `${p.name}: 다음 턴 이동 방향은 동전 던지기로`);
      finishLanding(env);
      return;
    case 'aurora':
    case 'supply': {
      const amount = card.amount * mult;
      p.cash += amount;
      ev.push({ t: 'income', pid: p.id, amount, reason: card.name, cash: p.cash });
      finishLanding(env);
      return;
    }
    case 'cometApproach':
      flyTo(env, p, COMET_TILE, 'comet');
      landOn(env);
      return;
    case 'danuriContact':
      flyTo(env, p, DANURI_TILE, 'danuri');
      landOn(env);
      return;
    case 'plutoComplaint':
    default:
      finishLanding(env);
  }
}

// 태양풍이 철거하는 건물: 탐사 로봇(지구형 1단계)과 궤도 정거장, 가장 싼 것부터
function cheapestFragile(s, pid) {
  let best = null;
  s.tiles.forEach((st, i) => {
    if (!st || st.owner !== pid || st.level <= 0) return;
    const kind = buildingKind(i, st.level);
    if (kind !== 'rover' && kind !== 'station') return;
    const cost = buildCost(i, st.level);
    if (best == null || cost < best.cost) best = { i, cost };
  });
  return best ? best.i : null;
}

// ───────────────────────── 퀴즈 ─────────────────────────

function pickQuestion(env, levels, unit) {
  const { s, ctx } = env;
  const bank = (ctx.questions && ctx.questions.length) ? ctx.questions : [];
  if (!bank.length) throw new Error('문제가 없어요');
  let cands = bank.filter((q) => (!levels || levels.includes(q.level)) && (!unit || q.unit === unit));
  if (!cands.length) cands = bank.filter((q) => !levels || levels.includes(q.level));
  if (!cands.length) cands = bank.slice();
  let fresh = cands.filter((q) => !s.usedQ.includes(q.id));
  if (!fresh.length) {
    // 이 조건의 문제를 다 썼으면 다시 섞어 처음부터
    const ids = new Set(cands.map((q) => q.id));
    s.usedQ = s.usedQ.filter((id) => !ids.has(id));
    fresh = cands;
  }
  const q = pick(env, fresh);
  s.usedQ.push(q.id);
  return q;
}

function startQuiz(env, opt) {
  const { s, ev } = env;
  const q = pickQuestion(env, opt.levels, opt.unit);
  const order = shuffled(env, [0, 1, 2, 3]);
  s.seq += 1;
  const quiz = {
    id: s.seq,
    kind: opt.kind,
    actor: opt.actor,
    qid: q.id,
    text: q.text,
    choices: order.map((i) => q.choices[i]),
    answer: order.indexOf(0),
    level: q.level,
    unit: q.unit,
    explain: q.explain,
    page: q.page,
    stage: 'answer',
    interceptor: null,
    result: null,
    reward: null,
    context: opt.context || null,
    resume: opt.resume,
    participants: opt.participants || null,
    answers: opt.kind === 'corona' ? {} : null,
    results: null,
  };
  s.quiz = quiz;
  s.phase = 'quiz';
  s.pending = null;
  ev.push({ t: 'quiz', quiz: publicQuiz(quiz) });
}

function recordAnswer(s, pid, qid, correct) {
  const p = playerById(s, pid);
  if (!p) return;
  p.stats.asked += 1;
  if (correct) p.stats.correct += 1;
  else if (!p.wrong.includes(qid)) p.wrong.push(qid);
}

function revealPayload(q) {
  return { answer: q.answer, explain: q.explain, page: q.page, qid: q.qid, choices: q.choices };
}

function handleQuizAction(env) {
  const { s, ev, action: a } = env;
  const q = s.quiz;
  if (s.phase !== 'quiz' || !q) return fail(env, '퀴즈가 없어요');
  if (a.quizId != null && a.quizId !== q.id) return fail(env, '지난 퀴즈');

  // 시간 초과 → 답하지 않은 사람은 오답(-1)
  if (a.type === 'quizTimeout') {
    if (a.stage && a.stage !== q.stage) return fail(env, '지난 단계');
    if (q.stage === 'answer') {
      if (q.kind === 'corona') {
        for (const id of q.participants) if (!(id in q.answers)) q.answers[id] = -1;
        ev.push({ t: 'quizTimeout', quizId: q.id });
        resolveCorona(env);
        return true;
      }
      ev.push({ t: 'quizTimeout', quizId: q.id });
      return submitAnswer(env, q.actor, -1);
    }
    if (q.stage === 'interceptAnswer') {
      ev.push({ t: 'quizTimeout', quizId: q.id });
      return submitAnswer(env, q.interceptor, -1);
    }
    return fail(env, '시간 초과를 적용할 수 없음');
  }

  if (a.type === 'answer') {
    const choice = Number.isInteger(a.choice) && a.choice >= 0 && a.choice < 4 ? a.choice : -1;
    if (q.stage === 'answer' && q.kind === 'corona') {
      if (!q.participants.includes(a.pid)) return fail(env, '참가자가 아님');
      if (a.pid in q.answers) return fail(env, '이미 답했어요');
      q.answers[a.pid] = choice;
      ev.push({ t: 'quizAnswered', quizId: q.id, pid: a.pid });
      if (q.participants.every((id) => id in q.answers)) resolveCorona(env);
      return true;
    }
    if (q.stage === 'answer' && a.pid === q.actor) return submitAnswer(env, a.pid, choice);
    if (q.stage === 'interceptAnswer' && a.pid === q.interceptor) return submitAnswer(env, a.pid, choice);
    return fail(env, '지금 답할 수 없어요');
  }

  if (a.type === 'buzz') {
    if (q.stage !== 'intercept') return fail(env, '가로채기 시간이 아님');
    const p = playerById(s, a.pid);
    if (!p || p.bankrupt || p.id === q.actor) return fail(env, '가로챌 수 없어요');
    // 보기 순서를 다시 섞는다
    const perm = shuffled(env, [0, 1, 2, 3]);
    const old = q.choices.slice();
    q.choices = perm.map((i) => old[i]);
    q.answer = perm.indexOf(q.answer);
    q.interceptor = p.id;
    q.stage = 'interceptAnswer';
    ev.push({ t: 'buzz', quizId: q.id, pid: p.id, quiz: publicQuiz(q) });
    log(env, `${p.name}: 가로채기!`);
    return true;
  }

  if (a.type === 'interceptEnd') {
    if (q.stage !== 'intercept') return fail(env, '가로채기 시간이 아님');
    q.stage = 'reveal';
    ev.push({ t: 'interceptNone', quizId: q.id });
    ev.push({ t: 'quizReveal', quizId: q.id, kind: q.kind, correct: false, by: q.actor, ...revealPayload(q), reward: null });
    return true;
  }

  if (a.type === 'continue') {
    if (q.stage !== 'reveal') return fail(env, '아직 넘길 수 없어요');
    const cur = currentPlayer(s);
    if (a.pid && a.pid !== 'system' && a.pid !== q.actor && a.pid !== cur.id && q.actor !== 'all') {
      return fail(env, '넘길 수 없어요');
    }
    return finishQuiz(env);
  }
  return fail(env, '알 수 없는 퀴즈 행동');
}

function submitAnswer(env, pid, choice) {
  const { s, ev } = env;
  const q = s.quiz;
  const correct = choice === q.answer;
  recordAnswer(s, pid, q.qid, correct);
  q.result = { pid, choice, correct };

  if (q.kind === 'mission') {
    if (q.stage === 'answer') {
      if (correct) {
        const card = pick(env, MISSION_CARDS);
        q.reward = { to: pid, key: card.key };
        q.stage = 'reveal';
        ev.push({ t: 'quizReveal', quizId: q.id, kind: q.kind, correct: true, chosen: choice, by: pid, ...revealPayload(q), reward: q.reward });
        log(env, `${nameOf(s, pid)}: 정답! 미션 카드 '${card.name}'`);
        return true;
      }
      const p = playerById(s, pid);
      ev.push({ t: 'quizWrong', quizId: q.id, pid, chosen: choice, fee: E.missionFailFee });
      log(env, `${p.name}: 오답${choice < 0 ? '(시간 초과)' : ''} → ${E.missionFailFee}C를 기금에`);
      charge(env, p, E.missionFailFee, 'fund', `미션 ${choice < 0 ? '시간 초과' : '오답'}`);
      if (s.phase === 'gameover') return true;
      const others = activePlayers(s).filter((x) => x.id !== q.actor);
      if (others.length) {
        q.stage = 'intercept';
        ev.push({ t: 'interceptOpen', quizId: q.id, seconds: E.interceptSeconds });
      } else {
        q.stage = 'reveal';
        ev.push({ t: 'quizReveal', quizId: q.id, kind: q.kind, correct: false, chosen: choice, by: pid, ...revealPayload(q), reward: null });
      }
      return true;
    }
    if (q.stage === 'interceptAnswer') {
      const p = playerById(s, pid);
      if (correct) {
        const card = pick(env, MISSION_CARDS);
        q.reward = { to: pid, key: card.key };
        log(env, `${p.name}: 가로채기 성공! 미션 카드 '${card.name}'`);
      } else {
        charge(env, p, E.interceptFailFee, 'fund', '가로채기 실패');
        log(env, `${p.name}: 가로채기 실패 (${E.interceptFailFee}C를 기금에)`);
      }
      if (s.phase === 'gameover') return true;
      q.stage = 'reveal';
      ev.push({ t: 'quizReveal', quizId: q.id, kind: q.kind, correct, chosen: choice, by: pid, intercept: true, ...revealPayload(q), reward: q.reward });
      return true;
    }
  }

  q.stage = 'reveal';
  ev.push({ t: 'quizReveal', quizId: q.id, kind: q.kind, correct, chosen: choice, by: pid, ...revealPayload(q), reward: null });
  log(env, `${nameOf(s, pid)}: ${correct ? '정답!' : '오답'}`);
  return true;
}

function resolveCorona(env) {
  const { s, ev } = env;
  const q = s.quiz;
  const results = {};
  for (const id of q.participants) {
    const correct = q.answers[id] === q.answer;
    results[id] = correct;
    recordAnswer(s, id, q.qid, correct);
  }
  q.results = results;
  q.stage = 'reveal';
  ev.push({ t: 'quizReveal', quizId: q.id, kind: 'corona', correct: null, results, answers: q.answers, ...revealPayload(q), reward: null });
}

function finishQuiz(env) {
  const { s, ev } = env;
  const q = s.quiz;
  const cur = currentPlayer(s);
  ev.push({ t: 'quizClose', quizId: q.id, kind: q.kind });
  s.quiz = null;

  switch (q.kind) {
    case 'mission':
      if (q.reward) {
        applyMissionCard(env, q.reward.to, q.reward.key, q.resume);
        return true;
      }
      doResume(env, q.resume);
      return true;

    case 'observatory':
      if (q.result && q.result.correct) {
        const z = Math.min(11, Math.floor(env.R() * 12));
        cur.zodiac.push(z);
        ev.push({ t: 'zodiac', pid: cur.id, idx: z, name: ZODIAC[z] });
        log(env, `${cur.name}: 별자리 카드 '${ZODIAC[z]}' 획득`);
      }
      doResume(env, q.resume);
      return true;

    case 'mars':
      if (q.result && q.result.correct) {
        cur.cash += E.marsReward;
        ev.push({ t: 'income', pid: cur.id, amount: E.marsReward, reason: '화성 물의 흔적', tile: 5, cash: cur.cash });
        log(env, `${cur.name}: 물의 흔적 발견 +${E.marsReward}C`);
      }
      doResume(env, q.resume);
      return true;

    case 'jail':
      if (q.result && q.result.correct) {
        cur.jailTurns = 0;
        ev.push({ t: 'jailEscape', pid: cur.id, how: 'quiz' });
        log(env, `${cur.name}: 탈출 퀴즈 정답! 탈출`);
        s.phase = 'roll';
        s.pending = { kind: 'roll', actor: cur.id };
      } else {
        jailFail(env, cur);
      }
      return true;

    case 'toll': {
      const ctxt = q.context;
      const owner = playerById(s, ctxt.owner);
      if (q.result && q.result.correct) {
        const half = roundTo10(ctxt.amount / 2);
        charge(env, cur, half, owner, '통행료(협상 성공)');
        ev.push({ t: 'toll', pid: cur.id, owner: owner.id, tile: ctxt.tile, amount: half, negotiated: true });
        log(env, `${cur.name}: 협상 성공! 통행료 절반 ${half}C`);
      } else {
        charge(env, cur, ctxt.amount, owner, '통행료');
        ev.push({ t: 'toll', pid: cur.id, owner: owner.id, tile: ctxt.tile, amount: ctxt.amount });
        if (!cur.bankrupt && s.phase !== 'gameover') {
          const extra = roundTo10(ctxt.amount / 2);
          charge(env, cur, extra, 'fund', '협상 실패 벌금');
          log(env, `${cur.name}: 협상 실패. 통행료 ${ctxt.amount}C + 기금 ${extra}C`);
        }
      }
      if (s.phase === 'gameover') return true;
      afterToll(env, cur, ctxt.tile);
      return true;
    }

    case 'corona':
      for (const id of q.participants) {
        if (q.results && q.results[id]) {
          const p = playerById(s, id);
          if (p && !p.bankrupt) {
            p.cash += E.coronaReward;
            ev.push({ t: 'income', pid: p.id, amount: E.coronaReward, reason: '코로나 관측', cash: p.cash });
          }
        }
      }
      log(env, `코로나 관측 찬스 끝 (정답 ${Object.values(q.results || {}).filter(Boolean).length}명 +${E.coronaReward}C)`);
      doResume(env, q.resume);
      return true;

    default:
      doResume(env, q.resume);
      return true;
  }
}

function doResume(env, resume) {
  const { s } = env;
  if (s.phase === 'gameover') return;
  if (resume === 'beginTurn') { beginTurn(env); return; }
  finishLanding(env);
}

// ───────────────────────── 미션 카드 효과 ─────────────────────────

function terrestrialUpgradable(s, pid) {
  return GROUPS.terrestrial.members.filter((i) => s.tiles[i].owner === pid && s.tiles[i].level < 3);
}

// 불이익 카드(미션 카드 3장 중 1장). 미션 칸에 멈췄을 때만 나오므로 끝나면 칸 처리를 마친다
function applyMissionTrap(env, p, key) {
  const { s, ev } = env;
  const card = findMissionCard(key);
  ev.push({ t: 'missionTrap', pid: p.id, key });
  log(env, `${p.name}: 불이익 카드 '${card.name}' — ${card.text}`);
  switch (key) {
    case 'spaceDebris':
      charge(env, p, card.amount, 'fund', card.name);
      break;
    case 'fuelLeak':
      moveSteps(env, p, card.steps, -1);
      landOn(env);
      return;
    case 'commLoss':
      sendToJail(env, p);
      break;
    case 'asteroidHit': {
      const target = cheapestFragile(s, p.id);
      if (target != null) {
        const st = s.tiles[target];
        const kind = buildingKind(target, st.level);
        st.level -= 1;
        ev.push({ t: 'demolish', pid: p.id, tile: target, kind, level: st.level });
        log(env, `${p.name}: 소행성 충돌로 ${TILES[target].name}의 ${BUILDING_NAMES[kind]} 철거`);
      } else {
        charge(env, p, card.amount, 'fund', card.name);
      }
      break;
    }
    case 'lostCargo':
      if (p.cards.length) {
        const [gone] = p.cards.splice(Math.min(p.cards.length - 1, Math.floor(env.R() * p.cards.length)), 1);
        ev.push({ t: 'cardDiscard', pid: p.id, key: gone, lost: true });
        log(env, `${p.name}: 보관 카드 '${findMissionCard(gone).name}'을(를) 잃음`);
      } else {
        charge(env, p, card.amount, 'fund', card.name);
      }
      break;
    default:
      break;
  }
  if (s.phase === 'gameover') return;
  finishLanding(env);
}

function applyMissionCard(env, pid, key, resume) {
  const { s, ev } = env;
  const p = playerById(s, pid);
  const card = findMissionCard(key);
  ev.push({ t: 'missionApply', pid, key });

  if (card.use === 'keep') {
    p.cards.push(key);
    log(env, `${p.name}: '${card.name}' 카드 보관`);
    if (p.cards.length > E.maxStoredCards) {
      s.phase = 'discard';
      s.pending = { kind: 'discard', actor: p.id, resume };
      return;
    }
    doResume(env, resume);
    return;
  }

  switch (key) {
    case 'supplyShip':
    case 'plutoSouvenir':
    case 'solarFilter':
      p.cash += card.amount;
      ev.push({ t: 'income', pid, amount: card.amount, reason: card.name, cash: p.cash });
      break;
    case 'freeRover': {
      const opts = terrestrialUpgradable(s, pid);
      if (!opts.length) {
        p.cash += card.fallback;
        ev.push({ t: 'income', pid, amount: card.fallback, reason: card.name, cash: p.cash });
        break;
      }
      if (opts.length === 1) { upgradeFree(env, p, opts[0], 1); break; }
      s.phase = 'target';
      s.pending = { kind: 'target', target: 'freeRover', actor: pid, options: opts, resume };
      return;
    }
    case 'cometBoost':
      p.bonusRoll += 1;
      ev.push({ t: 'bonusRoll', pid });
      log(env, `${p.name}: 주사위 한 번 더!`);
      break;
    case 'flareAlert': {
      const opts = activePlayers(s).filter((x) => x.id !== pid).map((x) => x.id);
      if (!opts.length) break;
      if (opts.length === 1) { flareAlertOn(env, p, opts[0]); break; }
      s.phase = 'target';
      s.pending = { kind: 'target', target: 'flareAlert', actor: pid, options: opts, resume };
      return;
    }
    case 'planetSwap': {
      const mine = landsOf(s, pid);
      const theirs = s.tiles.map((st, i) => (st && st.owner && st.owner !== pid ? i : null)).filter((x) => x != null);
      if (!mine.length || !theirs.length) {
        ev.push({ t: 'noEffect', pid, key, reason: !mine.length ? '내 땅이 없어요' : '상대 땅이 없어요' });
        log(env, `${p.name}: 행성 교환 협정 → 바꿀 땅이 없어 효과 없음`);
        break;
      }
      s.phase = 'target';
      s.pending = { kind: 'target', target: 'swapMine', actor: pid, options: mine, theirs, resume };
      return;
    }
    case 'eclipseExpedition':
      for (const o of activePlayers(s).filter((x) => x.id !== pid)) {
        charge(env, o, card.amount, p, '개기 일식 원정대');
        if (s.phase === 'gameover') return;
      }
      log(env, `${p.name}: 개기 일식 원정대! 모두에게서 ${card.amount}C씩`);
      break;
    case 'cityApproval': {
      const opts = terrestrialUpgradable(s, pid);
      if (!opts.length) {
        ev.push({ t: 'noEffect', pid, key, reason: '올릴 수 있는 지구형 행성이 없어요' });
        log(env, `${p.name}: 우주 도시 승인 → 지구형 행성이 없어 효과 없음`);
        break;
      }
      if (opts.length === 1) { upgradeFree(env, p, opts[0], 2); break; }
      s.phase = 'target';
      s.pending = { kind: 'target', target: 'cityApproval', actor: pid, options: opts, resume };
      return;
    }
    case 'fundJackpot': {
      const amount = s.fund;
      s.fund = 0;
      p.cash += amount;
      ev.push({ t: 'fundCollect', pid, amount, cash: p.cash, jackpot: true });
      log(env, `${p.name}: 기금 잭팟 ${amount}C!`);
      break;
    }
    default:
      break;
  }
  if (s.phase === 'gameover') return;
  doResume(env, resume);
}

function upgradeFree(env, p, tileId, steps) {
  const { s, ev } = env;
  const st = s.tiles[tileId];
  const target = Math.min(maxLevel(tileId), st.level + steps);
  while (st.level < target) {
    st.level += 1;
    const kind = buildingKind(tileId, st.level);
    ev.push({ t: 'build', pid: p.id, tile: tileId, level: st.level, kind, cost: 0, free: true, cash: p.cash });
    log(env, `${p.name}: ${TILES[tileId].name}에 ${BUILDING_NAMES[kind]} 무료 건설`);
  }
}

function flareAlertOn(env, p, targetId) {
  const { s, ev } = env;
  const o = playerById(s, targetId);
  ev.push({ t: 'flareAlert', pid: p.id, target: o.id });
  log(env, `${p.name}: 플레어 경보! ${o.name}을(를) 통신 두절 구역으로`);
  sendToJail(env, o);
}

function handleTarget(env) {
  const { s, ev, action: a } = env;
  if (s.phase !== 'target') return fail(env, '대상 고르기 단계가 아님');
  const pend = s.pending;
  const p = playerById(s, pend.actor);
  const v = a.value;
  const resume = pend.resume;
  if (v == null && pend.optional) {
    s.pending = null;
    ev.push({ t: 'targetSkip', pid: p.id, target: pend.target });
    log(env, `${p.name}: 타임 워프를 쓰지 않음`);
    doResume(env, resume);
    return true;
  }
  if (!pend.options.includes(v)) return fail(env, '고를 수 없는 대상');
  switch (pend.target) {
    case 'warpWho':
      s.pending = { kind: 'target', target: 'warpWhere', actor: p.id, who: v, options: warpTargets(s, v), optional: true, resume };
      return true;
    case 'warpWhere':
      s.pending = null;
      warpPlayer(env, p, pend.who, v);
      break;
    case 'freeRover':
      s.pending = null;
      upgradeFree(env, p, v, 1);
      break;
    case 'cityApproval':
      s.pending = null;
      upgradeFree(env, p, v, 2);
      break;
    case 'flareAlert':
      s.pending = null;
      flareAlertOn(env, p, v);
      break;
    case 'swapMine':
      s.pending = { kind: 'target', target: 'swapTheirs', actor: p.id, options: pend.theirs, mine: v, resume };
      return true;
    case 'swapTheirs': {
      const mine = pend.mine;
      const a1 = s.tiles[mine];
      const b1 = s.tiles[v];
      const otherId = b1.owner;
      const tmp = { owner: a1.owner, level: a1.level };
      a1.owner = otherId; a1.level = b1.level;
      b1.owner = tmp.owner; b1.level = tmp.level;
      s.pending = null;
      ev.push({ t: 'swap', pid: p.id, other: otherId, mine, theirs: v });
      log(env, `${p.name}: ${TILES[mine].name} ↔ ${TILES[v].name} 교환`);
      if (checkConquest(env, p)) return true;
      const other = playerById(s, otherId);
      if (other && checkConquest(env, other)) return true;
      break;
    }
    default:
      return fail(env, '알 수 없는 대상');
  }
  if (s.phase === 'gameover') return true;
  doResume(env, resume);
  return true;
}

// 화면에 보여 줄 통행료 설명
export function tollText(s, tileId) {
  const t = TILES[tileId];
  if (!t || t.type !== 'land') return '';
  const st = s.tiles[tileId];
  if (!st || !st.owner) {
    if (t.key === 'moon') return `위상에 따라 (지금 ${MOON_PHASES[s.moonPhase].toll}C)`;
    return `${t.toll}C (주인 없음)`;
  }
  if (t.key === 'mercury') return `낮 ${tollFor(s, tileId, 'day')}C / 밤 ${tollFor(s, tileId, 'night')}C`;
  return `${tollFor(s, tileId)}C`;
}

export function aiAccuracy(p) {
  return (AI_LEVELS[p.aiLevel] || AI_LEVELS.normal).accuracy;
}
