// 초기 상태와 상태 구조
// 상태는 JSON으로 그대로 저장·전송할 수 있는 순수 데이터입니다.

import { ECONOMY, TILES, PLAYER_COLORS } from '../data/board.js';
import { normalizeStudy } from '../data/study.js';

/*
state = {
  version, seq,
  settings: { rounds, negotiation, study: { mode, seconds, once } },
  phase: setup | roll | adjust | buy | toll | act | quiz | study | missionPick | jail | blackHole
         | danuriBoard | danuriPick | target | discard | gameover,
  pending: { kind, actor, ... } | null,     // 지금 누가 무엇을 골라야 하는지
  round, turnIndex,
  players: [{ id, name, seat, color, isAI, aiLevel, cash, pos, bankrupt,
              jailTurns, bhTurns, zodiac: [별자리 번호], cards: [보관 카드 key],
              bonusRoll, oneDie, reverse, magStorm, danuriReady,
              stats: { asked, correct }, wrong: [문제 번호], studied: [천체 설명을 본 칸] }],
  tiles: [{ owner, level } | null],          // 땅 칸만 객체
  moonPhase(0∼5), sunStage(0∼2), bloodMoon, fund,
  eventDeck: [우주 사건 카드 key], usedQ: [나온 문제 번호],
  turn: { pid, doubles, lastDouble, rolled, extraRoll, canBuild, built,
          cometUsed, cometPending, oneDie, dir },
  quiz: null | { id, kind, actor, qid, text, choices, answer(비공개), ... },
  log: [{ r, text }], winner, ranking,
}
*/

export function createInitialState({ players, settings = {} }) {
  const rounds = ECONOMY.roundOptions.includes(Number(settings.rounds))
    ? Number(settings.rounds) : ECONOMY.defaultRounds;
  return {
    version: 0,
    seq: 0,
    settings: {
      rounds,
      negotiation: settings.negotiation !== false,
      study: normalizeStudy(settings.study),
    },
    phase: 'setup',
    pending: null,
    round: 0,
    turnIndex: 0,
    players: players.slice(0, ECONOMY.maxPlayers).map((p, i) => ({
      id: p.id,
      name: p.name,
      seat: i,
      color: PLAYER_COLORS[i].key,
      isAI: !!p.isAI,
      aiLevel: p.aiLevel || 'normal',
      cash: ECONOMY.startMoney,
      pos: 0,
      bankrupt: false,
      jailTurns: 0,
      bhTurns: 0,
      zodiac: [],
      cards: [],
      bonusRoll: 0,
      oneDie: false,
      reverse: false,
      magStorm: false,
      danuriReady: false,
      stats: { asked: 0, correct: 0 },
      wrong: [],
      studied: [],
    })),
    tiles: TILES.map((t) => (t.type === 'land' ? { owner: null, level: 0 } : null)),
    moonPhase: 0,
    sunStage: 1,
    bloodMoon: false,
    fund: 0,
    eventDeck: [],
    usedQ: [],
    turn: null,
    quiz: null,
    log: [],
    winner: null,
    ranking: null,
  };
}

// 데이터베이스나 다른 화면에 보낼 때: 아직 답하지 않은 퀴즈의 정답 번호와 해설을 뺀다.
export function publicState(state) {
  const s = JSON.parse(JSON.stringify(state));
  if (s.quiz) s.quiz = publicQuiz(s.quiz);
  return s;
}

export function publicQuiz(quiz) {
  if (!quiz) return quiz;
  const q = { ...quiz };
  if (q.stage !== 'reveal') {
    delete q.answer;
    delete q.explain;
    delete q.reward;
    if (q.answers) {
      const done = {};
      for (const k of Object.keys(q.answers)) done[k] = true;
      q.answers = done;
    }
  }
  return q;
}
