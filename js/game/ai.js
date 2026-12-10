// 컴퓨터 플레이어: 지금 상태를 보고 행동 하나를 고른다.
// rnd: 0 이상 1 미만의 수를 돌려주는 함수(엔진이 넘김)

import { TILES, GROUPS, AI_LEVELS, AI_RULES, ECONOMY, BOARD_SIZE, BLACKHOLE_TILE } from '../data/board.js';
import {
  playerById, currentPlayer, tollFor, buildCost, canBuildOn, totalAssets,
  canExchangeZodiac, activePlayers, landsOf, whoMustAct,
} from './rules.js';

export function accuracyOf(p) {
  return (AI_LEVELS[p.aiLevel] || AI_LEVELS.normal).accuracy;
}

// 상대 중 총자산 1위
function richestOpponent(s, pid, candidates) {
  const ids = candidates || activePlayers(s).filter((p) => p.id !== pid).map((p) => p.id);
  let best = null;
  for (const id of ids) {
    const a = totalAssets(s, id);
    if (!best || a > best.a) best = { id, a };
  }
  return best ? best.id : null;
}

// 칸에 멈췄을 때 얼마나 좋은지 대략 점수로
function tileScore(s, p, tileId) {
  const t = TILES[tileId];
  const st = s.tiles[tileId];
  switch (t.type) {
    case 'start': return 40;
    case 'fund': return Math.min(80, s.fund / 2);
    case 'mission': return 15;
    case 'observatory': return 12;
    case 'event': return 5;
    case 'jail': return 0;
    case 'danuri': return 8;
    case 'blackhole': return -60;
    case 'timewarp': return 25;
    case 'land':
      if (!st.owner) return p.cash - t.price > AI_RULES.buyKeepCash ? 30 + t.price / 10 : 5;
      if (st.owner === p.id) return canBuildOn(s, p, tileId) ? 25 : 10;
      return -tollFor(s, tileId, 'day') / 2;
    default: return 0;
  }
}

export function decideAI(s, pid, rnd) {
  const p = playerById(s, pid);
  if (!p) return null;
  const acc = accuracyOf(p);
  const need = whoMustAct(s);

  if (need.kind === 'quizAnswer') {
    const q = s.quiz;
    const correct = rnd() < acc;
    let choice = q.answer;
    if (!correct || choice == null) {
      const wrong = [0, 1, 2, 3].filter((i) => i !== q.answer);
      choice = wrong[Math.floor(rnd() * wrong.length)];
    }
    return { type: 'answer', pid, choice, quizId: q.id };
  }
  if (need.kind === 'intercept') return null; // 엔진이 따로 처리
  if (need.kind === 'order') return need.actors.includes(pid) ? { type: 'orderRoll', pid } : null;

  const pend = s.pending;
  if (!pend || pend.actor !== pid) return null;

  switch (pend.kind) {
    case 'roll': {
      if (canExchangeZodiac(p)) return { type: 'exchangeZodiac', pid };
      if (p.cards.includes('danuriTicket') && !s.turn.rolled) {
        const best = bestTile(s, p);
        if (best.score >= 30) return { type: 'useTicket', pid };
      }
      return { type: 'roll', pid };
    }
    case 'adjust': {
      const opts = [-1, 0, 1].filter((d) => pend.sum + d >= 1);
      let best = { d: 0, score: -Infinity };
      for (const d of opts) {
        const steps = pend.sum + d;
        const tid = (p.pos + steps * pend.dir + BOARD_SIZE * 4) % BOARD_SIZE;
        let sc = tileScore(s, p, tid);
        if (d === 0) sc += 3; // 카드는 아껴 두는 편
        if (sc > best.score) best = { d, score: sc };
      }
      return { type: 'adjust', pid, delta: best.d };
    }
    case 'buy': {
      const t = TILES[pend.tile];
      return { type: p.cash - t.price > AI_RULES.buyKeepCash ? 'buy' : 'pass', pid };
    }
    case 'act': {
      if (s.turn.canBuild && !s.turn.built) {
        const st = s.tiles[p.pos];
        const cost = buildCost(p.pos, st.level + 1);
        if (cost != null && p.cash - cost > AI_RULES.buildKeepCash) return { type: 'build', pid };
      }
      if (canExchangeZodiac(p)) return { type: 'exchangeZodiac', pid };
      if (s.turn.extraRoll) return { type: 'roll', pid };
      return { type: 'endTurn', pid };
    }
    case 'toll': {
      if (p.cards.includes('tollPass') && pend.amount >= 40) return { type: 'tollPass', pid };
      const dup = p.zodiac.some((z) => p.zodiac.filter((x) => x === z).length > 1);
      if (p.zodiac.length && (pend.amount >= 60 || dup) && !(canExchangeZodiac(p) && !dup)) return { type: 'tollZodiac', pid };
      if (s.settings.negotiation && acc >= AI_RULES.negotiateMinAcc) return { type: 'tollQuiz', pid };
      return { type: 'tollPay', pid };
    }
    case 'blackHole':
      return { type: 'bhRoll', pid };
    case 'jail':
      if (p.cash > 600) return { type: 'jailPay', pid };
      if (acc >= 0.7) return { type: 'jailQuiz', pid };
      return { type: rnd() < 0.5 ? 'jailQuiz' : 'jailRoll', pid };
    case 'danuriBoard':
      return { type: 'danuriBoard', pid, yes: p.cash - ECONOMY.danuriFee > AI_RULES.buyKeepCash && rnd() < 0.7 };
    case 'danuriPick':
      return { type: 'danuriPick', pid, tile: bestTile(s, p).tile };
    case 'missionPick': {
      const base = (AI_LEVELS[p.aiLevel] || AI_LEVELS.normal).tier;
      let tier = base;
      if (rnd() < AI_RULES.otherTierChance) {
        const others = [1, 2, 3].filter((x) => x !== base);
        tier = others[Math.floor(rnd() * others.length)];
      }
      return { type: 'missionPick', pid, tier };
    }
    case 'target':
      return { type: 'target', pid, value: chooseTarget(s, p, pend) };
    case 'study': {
      // 천체 설명 카드(연결이 끊긴 사람 대신 둘 때): 문제가 있으면 풀고, 아니면 닫는다
      if (pend.mode === 'quiz' && !pend.done) {
        const answer = pend.order.indexOf(0);
        const left = [0, 1, 2, 3].filter((i) => !pend.tries.includes(i));
        const choice = rnd() < acc || left.length <= 1 ? answer : left.filter((i) => i !== answer)[Math.floor(rnd() * (left.length - 1))];
        return { type: 'studyAnswer', pid, choice };
      }
      return { type: 'studyClose', pid };
    }
    case 'discard': {
      const keep = ['tollPass', 'weatherForecast', 'orbitFix', 'danuriTicket'];
      let worst = 0;
      p.cards.forEach((c, i) => { if (keep.indexOf(c) > keep.indexOf(p.cards[worst])) worst = i; });
      return { type: 'discard', pid, index: worst };
    }
    default:
      return null;
  }
}

function bestTile(s, p) {
  let best = { tile: (p.pos + 1) % BOARD_SIZE, score: -Infinity };
  for (let i = 0; i < BOARD_SIZE; i++) {
    if (i === p.pos) continue;
    let sc = tileScore(s, p, i);
    // 지구 기지를 지나면 보급
    if (i < p.pos) sc += 20;
    if (sc > best.score) best = { tile: i, score: sc };
  }
  return best;
}

function chooseTarget(s, p, pend) {
  const o = pend.options;
  switch (pend.target) {
    case 'freeRover':
    case 'cityApproval': {
      // 통행료가 가장 비싸질 곳
      let best = o[0];
      let bestToll = -1;
      for (const i of o) {
        const tl = TILES[i].toll * (s.tiles[i].level + 1);
        if (tl > bestToll) { bestToll = tl; best = i; }
      }
      return best;
    }
    case 'flareAlert':
      return richestOpponent(s, p.id, o) || o[0];
    case 'warpWho': {
      // 갇혀 있지 않은 상대 중 총자산 1위
      const free = o.filter((id) => !(playerById(s, id).bhTurns > 0));
      return richestOpponent(s, p.id, free.length ? free : o) || o[0];
    }
    case 'warpWhere': {
      // 내 땅 중 통행료가 가장 비싼 곳. 내 땅이 없으면 블랙홀
      let best = null;
      let bestToll = 0;
      for (const i of o) {
        const st = s.tiles[i];
        if (!st || st.owner !== p.id) continue;
        const tl = tollFor(s, i, null);
        if (tl > bestToll) { bestToll = tl; best = i; }
      }
      if (best != null) return best;
      return o.includes(BLACKHOLE_TILE) ? BLACKHOLE_TILE : o[0];
    }
    case 'swapMine': {
      let best = o[0];
      for (const i of o) if (TILES[i].price < TILES[best].price) best = i;
      return best;
    }
    case 'swapTheirs': {
      const rich = richestOpponent(s, p.id);
      const pool = o.filter((i) => s.tiles[i].owner === rich);
      const list = pool.length ? pool : o;
      let best = list[0];
      const val = (i) => TILES[i].price + s.tiles[i].level * 100;
      for (const i of list) if (val(i) > val(best)) best = i;
      return best;
    }
    default:
      return o[0];
  }
}

// 가로채기: 50% 확률로 시도
export function aiWantsBuzz(p, rnd) {
  return rnd() < AI_RULES.interceptChance;
}

export { currentPlayer, landsOf, GROUPS };
