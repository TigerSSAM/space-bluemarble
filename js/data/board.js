// 보드 24칸과 경제 수치(초안). 숫자는 이 폴더(js/data/)에서만 바꾸면 됩니다.

export const ECONOMY = {
  startMoney: 1500,          // 시작 자금
  passStart: 200,            // 지구 기지를 지나갈 때
  stopStart: 300,            // 지구 기지에 정확히 멈출 때
  roundOptions: [8, 12, 16], // 라운드 선택지
  defaultRounds: 12,
  maxPlayers: 4,

  terrestrialBuildCost: [50, 100, 150], // 탐사 로봇 → 탐사 기지 → 우주 도시
  terrestrialTollMult: [1, 2, 4, 8],    // 건물 단계별 통행료 배수(0단계=기본)
  jovianBuildCost: 200,                 // 궤도 정거장
  jovianTollMult: 3,
  monopolyMult: 2,                      // 그룹 독점
  sellBuildingRate: 0.5,                // 건물 팔 때(건설비의 절반)
  sellLandRate: 0.5,                    // 땅 팔 때(땅값의 절반)

  jailTurns: 2,          // 통신 두절 최대 턴
  blackHoleTurns: 3,     // 블랙홀에 갇히는 턴(더블이면 탈출, 한 번 더 굴리기는 없음)
  jailFee: 100,          // 통신 두절 복구비
  danuriFee: 50,         // 다누리 탑승료
  asteroidIncome: 20,    // 소행성 채굴권(라운드 시작마다)
  marsReward: 100,       // 화성 물의 흔적 퀴즈 정답
  coronaReward: 100,     // 코로나 관측 찬스 정답
  zodiacExchange: 300,   // 서로 다른 별자리 3장 교환
  interceptFailFee: 50,  // 가로채기 실패
  tier3FailFee: 50,      // ★★★ 오답
  maxStoredCards: 2,     // 보관 카드 최대 장수

  eclipseSuccess: [5, 6],  // 일식·월식 룰렛: 주사위 1개가 이 숫자면 일어남
  bloodMoonMult: 3,        // 개기 월식 때 달 통행료 배수
  sunActiveMult: 2,        // 태양 활동 활발: 우주 사건 카드 손해·이익 배수
  sunspotEvery: 3,         // 3라운드마다 흑점 주사위

  quizSeconds: 20,         // 퀴즈 제한 시간
  quizWarnSeconds: 5,      // 마지막 n초 째깍 + 붉은 테두리
  interceptSeconds: 5,     // 가로채기 대기 시간
  revealSeconds: 4,        // 정답·해설 자동 넘김
  disconnectWaitSeconds: 30, // 연결이 끊긴 뒤 컴퓨터가 대신 두기까지(끊긴 뒤 한 번만 기다림)
  rollSeconds: 5,          // 주사위 굴리기 제한 시간. 지나면 자동으로 굴림
  rollGraceOnline: 3,      // 온라인 방: 그 사람 화면이 멈췄을 때 방장이 대신 굴리기까지 더 기다리는 시간
};

export const MOON_PHASES = [
  { key: 'new', name: '삭', toll: 0 },
  { key: 'waxingCrescent', name: '초승달', toll: 30 },
  { key: 'firstQuarter', name: '상현달', toll: 60 },
  { key: 'full', name: '망(보름달)', toll: 120 },
  { key: 'lastQuarter', name: '하현달', toll: 60 },
  { key: 'waningCrescent', name: '그믐달', toll: 30 },
];

export const SUN_STAGES = [
  { key: 'quiet', name: '조용', dice: [1, 2] },
  { key: 'normal', name: '보통', dice: [3, 4] },
  { key: 'active', name: '활발', dice: [5, 6] },
];
export const SUNSPOT_NOTE = '실제 흑점 수는 약 11년을 주기로 변하지만, 게임에서는 주사위로 정합니다.';

export const GROUPS = {
  terrestrial: { name: '지구형 행성', members: [1, 3, 5], color: '#d98b4a' },
  jovian: { name: '목성형 행성', members: [9, 11, 14, 16], color: '#6d7fd8' },
  minor: { name: '행성 아닌 천체', members: [7, 19, 20, 23], color: '#7fa7a4' },
};

// 태양계 정복: 지구를 뺀 행성 7개
export const CONQUEST_TILES = [1, 3, 5, 9, 11, 14, 16];

// type: start | land | mission | event | jail | fund | observatory | danuri | blackhole | timewarp
// 모서리: 0 지구 기지, 6 통신 두절, 12 블랙홀, 18 타임 워프
export const TILES = [
  { id: 0, type: 'start', name: '지구 기지', sub: '출발' },
  {
    id: 1, type: 'land', key: 'mercury', name: '수성', group: 'terrestrial', price: 80, toll: 10,
    ability: '낮밤 룰렛', abilityText: '손님이 오면 동전을 던져 낮이면 통행료 2배, 밤이면 절반',
    basis: '낮과 밤의 표면 온도 차 약 600°C', page: '230',
  },
  { id: 2, type: 'mission', name: '미션 카드' },
  {
    id: 3, type: 'land', key: 'venus', name: '금성', group: 'terrestrial', price: 100, toll: 15,
    ability: '찜통 대기', abilityText: '건설비 1.5배, 통행료도 1.5배',
    basis: '두꺼운 이산화 탄소 대기, 매우 높은 표면 온도', page: '230',
    buildMult: 1.5, tollMult: 1.5,
  },
  { id: 4, type: 'event', name: '우주 사건 카드' },
  {
    id: 5, type: 'land', key: 'mars', name: '화성', group: 'terrestrial', price: 120, toll: 20,
    ability: '물의 흔적', abilityText: '주인이 화성에 멈추면 난이도 1 퀴즈, 맞히면 +100C',
    basis: '물이 흘렀던 흔적', page: '230',
  },
  { id: 6, type: 'jail', name: '통신 두절 구역' },
  {
    id: 7, type: 'land', key: 'asteroid', name: '소행성', group: 'minor', price: 100, toll: 20,
    ability: '채굴권', abilityText: '주인은 라운드 시작마다 +20C',
    basis: '암석으로 된 불규칙한 모양의 작은 천체', page: '241',
  },
  { id: 8, type: 'mission', name: '미션 카드' },
  {
    id: 9, type: 'land', key: 'jupiter', name: '목성', group: 'jovian', price: 220, toll: 60,
    ability: '대적점 소용돌이', abilityText: '손님은 다음 턴에 주사위 1개만 굴림',
    basis: '거대한 대기 소용돌이 대적점', page: '231',
  },
  { id: 10, type: 'event', name: '우주 사건 카드' },
  {
    id: 11, type: 'land', key: 'saturn', name: '토성', group: 'jovian', price: 240, toll: 60,
    ability: '고리 관광', abilityText: '통행료 1.5배',
    basis: '얼음과 암석으로 된 뚜렷한 고리', page: '231', tollMult: 1.5,
  },
  { id: 12, type: 'blackhole', name: '블랙홀' },
  { id: 13, type: 'observatory', name: '별자리 관측소' },
  {
    id: 14, type: 'land', key: 'uranus', name: '천왕성', group: 'jovian', price: 260, toll: 70,
    ability: '누워서 도는 행성', abilityText: '손님은 다음 턴에 거꾸로 이동',
    basis: '자전축과 공전 궤도면이 거의 나란함', page: '231',
  },
  { id: 15, type: 'fund', name: '우주 탐사 기금' },
  {
    id: 16, type: 'land', key: 'neptune', name: '해왕성', group: 'jovian', price: 300, toll: 80,
    ability: '태양계 끝', abilityText: '손님은 통행료를 낸 뒤 우주 사건 카드 1장을 뽑음',
    basis: '가장 바깥쪽 행성, 대흑점', page: '231',
  },
  { id: 17, type: 'danuri', name: '다누리 탐사선' },
  { id: 18, type: 'timewarp', name: '타임 워프' },
  {
    id: 19, type: 'land', key: 'pluto', name: '명왕성', group: 'minor', price: 50, toll: 10,
    ability: '행성 자격 미달', abilityText: '가장 싸지만 능력 없음',
    basis: '왜소 행성', page: '226',
  },
  {
    id: 20, type: 'land', key: 'comet', name: '혜성', group: 'minor', price: 120, toll: 30,
    ability: '꼬리 부스터', abilityText: '도착한 사람은 주인이든 손님이든 주사위를 한 번 더 굴림(한 턴에 1번)',
    basis: '태양과 가까워지면 긴 꼬리', page: '227',
  },
  { id: 21, type: 'mission', name: '미션 카드' },
  { id: 22, type: 'observatory', name: '별자리 관측소' },
  {
    id: 23, type: 'land', key: 'moon', name: '달', group: 'minor', price: 150, toll: null,
    ability: '위상 통행료', abilityText: '삭 0C, 초승달·그믐달 30C, 상현달·하현달 60C, 망(보름달) 120C',
    basis: '달의 위상 변화', page: '254', satellite: true,
  },
];

export const BOARD_SIZE = TILES.length; // 24
export const JAIL_TILE = 6;
export const BLACKHOLE_TILE = 12;
export const FUND_TILE = 15;
export const DANURI_TILE = 17;
export const TIMEWARP_TILE = 18;
export const COMET_TILE = 20;
export const START_TILE = 0;

export const TILE_TYPE_NAMES = {
  start: '출발 코너', land: '땅', mission: '퀴즈 칸', event: '운 칸',
  jail: '코너', fund: '특수 칸', observatory: '퀴즈 칸', danuri: '특수 칸',
  blackhole: '코너', timewarp: '코너',
};

// 땅이 아닌 칸의 설명(칸 종류별)
export const TILE_TEXT = {
  start: '지나가면 +200C, 정확히 멈추면 +300C',
  jail: '강한 태양 활동으로 무선 통신이 끊긴 곳. 최대 2턴 갇힘. 더블·탈출 퀴즈·복구비 100C로 탈출',
  fund: '모든 벌금과 수수료가 쌓이는 곳. 멈춘 사람이 전부 가져감',
  danuri: '탑승료 50C를 기금에 내면 다음 턴에 원하는 칸으로 바로 이동',
  blackhole: '멈추면 3턴 동안 움직이지 못함. 내 차례에 주사위를 굴려 더블이 나오면 탈출(나온 수만큼 이동, 한 번 더 굴리기는 없음)',
  timewarp: '다른 사람 1명의 말을 원하는 칸으로 보냄. 남의 땅이면 그 자리에서 통행료를 내고, 블랙홀이면 갇힘. 지구 기지 보급은 없음',
  mission: '잠긴 카드 3장(★, ★★, ★★★) 중 하나를 골라 퀴즈를 맞히면 카드가 열립니다.',
  event: '퀴즈 없이 우주 사건 카드를 바로 뒤집습니다.',
  observatory: '7-2 단원 문제(난이도 2∼3)를 맞히면 황도 12궁 별자리 카드 1장을 받습니다. 별자리 카드 1장은 통행료 1회 면제, 서로 다른 3장은 +300C.',
};

export const PLAYER_COLORS = [
  { key: 'red', name: '빨강', hex: '#ef4444', num: 0xef4444 },
  { key: 'blue', name: '파랑', hex: '#3b82f6', num: 0x3b82f6 },
  { key: 'green', name: '초록', hex: '#22c55e', num: 0x22c55e },
  { key: 'yellow', name: '노랑', hex: '#facc15', num: 0xfacc15 },
];

export const AI_LEVELS = {
  easy: { name: '쉬움', accuracy: 0.5, tier: 1 },
  normal: { name: '보통', accuracy: 0.7, tier: 2 },
  hard: { name: '어려움', accuracy: 0.9, tier: 3 },
};

export const AI_RULES = {
  buyKeepCash: 300,     // 사고 나서 현금이 이보다 많이 남을 때만 산다
  buildKeepCash: 400,   // 짓고 나서 현금이 이보다 많이 남을 때만 짓는다
  negotiateMinAcc: 0.7, // 정답률이 이 이상일 때만 통행료 협상
  interceptChance: 0.5, // 가로채기 시도 확률
  otherTierChance: 0.2, // 가끔 다른 등급 선택
};
