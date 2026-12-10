// 우주 사건 카드, 미션 카드, 황도 12궁 별자리 카드 (수치는 초안)

// harmful: 우주 기상 예보로 막을 수 있는 손해 카드
export const EVENT_CARDS = [
  { key: 'flare', name: '플레어 폭발', count: 2, harmful: true,
    text: '통신 두절 구역으로 이동', link: '무선 통신 장애, 델린저 현상 (236쪽)', fx: 'flare' },
  { key: 'solarWind', name: '태양풍 강화', count: 2, harmful: true, amount: 50,
    text: '내 궤도 정거장이나 탐사 로봇 1개 철거(가장 싼 것부터, 없으면 50C를 기금에)',
    link: '인공위성 성능 저하 (236쪽)', fx: 'wind' },
  { key: 'polarRoute', name: '북극 항로 폐쇄', count: 1, harmful: true, steps: 3,
    text: '3칸 뒤로', link: '비행기의 북극 항로 우회 (236·237쪽)', fx: 'none' },
  { key: 'blackout', name: '정전 사고', count: 1, harmful: true, amount: 100,
    text: '복구비 100C를 기금에 냄', link: '전력 장비 손상 (236쪽)', fx: 'blackout' },
  { key: 'magStorm', name: '자기 폭풍', count: 1, harmful: true,
    text: '다음 턴 이동 방향을 동전 던지기로 정함', link: '지구 자기장의 일시적 변화 (236쪽)', fx: 'none' },
  { key: 'aurora', name: '오로라 관광', count: 2, amount: 150,
    text: '+150C', link: '태양 활동이 활발할 때 넓은 지역에서 강하게 발생 (236쪽)', fx: 'aurora' },
  { key: 'supply', name: '보급선 도착', count: 2, amount: 100,
    text: '+100C', link: '', fx: 'none' },
  { key: 'cometApproach', name: '혜성 접근', count: 1,
    text: '혜성 칸으로 바로 이동(지구 기지를 지나면 보급 받음)', link: '혜성 (227쪽)', fx: 'none' },
  { key: 'danuriContact', name: '다누리 교신 성공', count: 1,
    text: '다누리 탐사선 칸으로 바로 이동', link: '다누리 (255쪽)', fx: 'none' },
  { key: 'plutoComplaint', name: '명왕성의 하소연', count: 1,
    text: '아무 일도 없다. "명왕성은 여전히 왜소 행성이다."', link: '왜소 행성 (226쪽)', fx: 'none' },
];

// 미션 카드: 난이도 없이 잠긴 카드 3장 중 1장을 고른다. 3장 중 1장은 불이익 카드(고르면 바로 적용).
// 나머지는 퀴즈를 맞히면 아래 보상 중 1장이 무작위로 나온다. use: now(바로) | keep(보관)
export const MISSION_CARDS = [
  { key: 'supplyShip', name: '보급선 도착', text: '+100C', use: 'now', amount: 100 },
  { key: 'freeRover', name: '탐사 로봇 무료 설치', text: '내 지구형 행성 1곳에 탐사 로봇(이미 있으면 다음 단계). 지구형 행성이 없으면 +50C', use: 'now', fallback: 50 },
  { key: 'cometBoost', name: '혜성 꼬리 부스터', text: '주사위 한 번 더', use: 'now' },
  { key: 'plutoSouvenir', name: '명왕성 기념품', text: '+30C ("행성은 못 됐지만 기념품은 팔린다")', use: 'now', amount: 30 },
  { key: 'weatherForecast', name: '우주 기상 예보', text: '손해를 보는 우주 사건 카드 1회 무효', use: 'keep', when: '자동 발동' },
  { key: 'tollPass', name: '통행료 면제권', text: '통행료 1회 면제', use: 'keep', when: '통행료를 낼 때' },
  { key: 'danuriTicket', name: '다누리 탑승권', text: '원하는 칸으로 이동', use: 'keep', when: '내 턴 시작에 사용' },
  { key: 'orbitFix', name: '궤도 수정', text: '주사위 합에 1을 더하거나 뺌', use: 'keep', when: '주사위 결과 직후 사용' },
  { key: 'solarFilter', name: '태양 필터 장착', text: '태양을 안전하게 관측해 +150C', use: 'now', amount: 150 },
  { key: 'flareAlert', name: '플레어 경보 발령', text: '상대 1명을 통신 두절 구역으로 보냄', use: 'now' },
  { key: 'planetSwap', name: '행성 교환 협정', text: '내 땅 1곳과 상대 땅 1곳을 건물째 맞바꿈', use: 'now' },
  { key: 'eclipseExpedition', name: '개기 일식 원정대', text: '다른 플레이어 모두에게서 50C씩 받음', use: 'now', amount: 50 },
  { key: 'cityApproval', name: '우주 도시 승인', text: '내 지구형 행성 1곳의 건물을 2단계 무료로 올림', use: 'now' },
  { key: 'fundJackpot', name: '기금 잭팟', text: '우주 탐사 기금에 쌓인 돈을 모두 받음', use: 'now' },
];

// 불이익 카드: 미션 카드 3장 중 1장
export const MISSION_TRAPS = [
  { key: 'spaceDebris', name: '우주 쓰레기 충돌', text: '탐사선 수리비 100C를 우주 탐사 기금에 냄', amount: 100 },
  { key: 'fuelLeak', name: '연료 누출', text: '3칸 뒤로', steps: 3 },
  { key: 'commLoss', name: '통신 장비 고장', text: '통신 두절 구역으로 이동' },
  { key: 'asteroidHit', name: '소행성 충돌', text: '내 건물 1개 철거(가장 싼 것부터, 없으면 50C를 기금에)', amount: 50 },
  { key: 'lostCargo', name: '보급품 분실', text: '보관 카드 1장을 잃음(없으면 50C를 기금에)', amount: 50 },
];

export function findMissionCard(key) {
  return MISSION_CARDS.find((x) => x.key === key) || MISSION_TRAPS.find((x) => x.key === key) || null;
}

export function findEventCard(key) {
  return EVENT_CARDS.find((c) => c.key === key) || null;
}

export const ZODIAC = [
  '양자리', '황소자리', '쌍둥이자리', '게자리', '사자자리', '처녀자리',
  '천칭자리', '전갈자리', '궁수자리', '염소자리', '물병자리', '물고기자리',
];

// 별자리 카드 연출용 별 배치(모양을 단순하게 나타낸 그림. 0∼100 좌표)
export const ZODIAC_SHAPES = [
  { stars: [[15, 60], [45, 45], [70, 42], [85, 55]], lines: [[0, 1], [1, 2], [2, 3]] },
  { stars: [[10, 20], [35, 45], [50, 55], [60, 50], [55, 70], [85, 30], [80, 80]], lines: [[0, 1], [1, 2], [2, 3], [3, 5], [2, 4], [4, 6]] },
  { stars: [[25, 15], [30, 40], [28, 65], [20, 88], [65, 15], [62, 40], [66, 65], [75, 88]], lines: [[0, 1], [1, 2], [2, 3], [4, 5], [5, 6], [6, 7], [1, 5]] },
  { stars: [[50, 15], [48, 45], [25, 75], [72, 80], [50, 55]], lines: [[0, 1], [1, 4], [4, 2], [4, 3]] },
  { stars: [[70, 15], [58, 22], [55, 38], [65, 48], [40, 55], [20, 65], [25, 85], [50, 75]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [4, 7], [7, 3]] },
  { stars: [[15, 25], [30, 40], [45, 45], [60, 40], [75, 30], [55, 65], [45, 85], [80, 75]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [2, 5], [5, 6], [5, 7]] },
  { stars: [[50, 15], [25, 45], [75, 45], [30, 80], [70, 80]], lines: [[0, 1], [0, 2], [1, 2], [1, 3], [2, 4]] },
  { stars: [[15, 25], [25, 30], [35, 35], [45, 45], [55, 58], [62, 72], [72, 82], [85, 78], [90, 65]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8]] },
  { stars: [[30, 30], [50, 25], [65, 35], [70, 55], [50, 60], [30, 55], [20, 75], [80, 80]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [5, 6], [3, 7]] },
  { stars: [[15, 30], [35, 40], [60, 55], [85, 35], [75, 70], [45, 75]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]] },
  { stars: [[15, 25], [35, 30], [50, 45], [65, 40], [80, 55], [60, 70], [40, 80]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [2, 5], [5, 6]] },
  { stars: [[10, 70], [30, 60], [50, 55], [70, 50], [85, 30], [80, 15], [90, 45], [60, 80]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [4, 6], [2, 7]] },
];
