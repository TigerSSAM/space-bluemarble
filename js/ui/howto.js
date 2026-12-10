// 게임 방법: 그림과 함께 6장
export const HOWTO_PAGES = [
  {
    title: '1. 목표',
    svg: `<svg viewBox="0 0 260 240"><defs><radialGradient id="hs" cx="50%" cy="50%"><stop offset="0" stop-color="#fff3b0"/><stop offset="1" stop-color="#ff9d2e"/></radialGradient></defs>
      <circle cx="130" cy="110" r="38" fill="url(#hs)"/>
      <circle cx="130" cy="110" r="70" fill="none" stroke="#3a5bbf" stroke-dasharray="4 4"/>
      <circle cx="200" cy="110" r="9" fill="#8c8784"/><circle cx="60" cy="110" r="12" fill="#d8b96a"/>
      <circle cx="130" cy="40" r="10" fill="#b4532f"/><circle cx="130" cy="180" r="16" fill="#d9b48a"/>
      <text x="130" y="225" fill="#ffd166" font-size="16" text-anchor="middle" font-weight="bold">총자산 1위를 노려라!</text></svg>`,
    items: [
      '태양계 천체를 땅처럼 사고 탐사 기지를 지어 자산을 불리는 게임이에요.',
      '시작 자금 1,500C, 기본 12라운드(설정에서 8·12·16·20).',
      '승리: 라운드가 끝났을 때 총자산(현금 + 땅값 + 건물 건설비) 1위, 또는 나머지 모두 파산, 또는 지구를 뺀 행성 7개를 모두 가지면 즉시 승리(태양계 정복)!',
    ],
  },
  {
    title: '2. 차례 진행',
    svg: `<svg viewBox="0 0 260 240"><rect x="40" y="60" width="70" height="70" rx="12" fill="#f7f7fb"/><circle cx="60" cy="80" r="7" fill="#1e2340"/><circle cx="90" cy="110" r="7" fill="#1e2340"/><circle cx="75" cy="95" r="7" fill="#1e2340"/>
      <rect x="140" y="80" width="70" height="70" rx="12" fill="#f7f7fb"/><circle cx="160" cy="100" r="7" fill="#1e2340"/><circle cx="190" cy="130" r="7" fill="#1e2340"/><circle cx="160" cy="130" r="7" fill="#1e2340"/><circle cx="190" cy="100" r="7" fill="#1e2340"/>
      <text x="130" y="190" fill="#7cf7ff" font-size="16" text-anchor="middle">주사위 2개 → 이동 → 칸 처리</text>
      <text x="130" y="215" fill="#ffd166" font-size="14" text-anchor="middle">더블이면 한 번 더! (3번 연속은 통신 두절)</text></svg>`,
    items: [
      '순서 정하기: 게임을 시작하면 모두 주사위 2개를 굴려 합이 큰 사람부터 1번, 2번… 순서가 돼요. 합이 같으면 그 사람들만 다시 굴려요.',
      '굴리기·사기·넘기기·카드 고르기 같은 모든 결정은 5초 안에! 시간이 지나면 굴리기·넘기기는 자동으로, 고르는 것은 무작위로 정해져요. 퀴즈 답은 20초(넘으면 오답).',
      '라운드 시작: 달 위상이 한 칸 진행하고, 3라운드마다 흑점 주사위로 태양 활동 단계를 정해요.',
      '주사위 2개를 굴려 시계 방향으로 이동해요. 지구 기지를 지나면 +200C, 정확히 멈추면 +300C.',
      '빈 땅이면 살지 고르고, 남의 땅이면 통행료를 내요(통행료 협상 퀴즈 도전 가능).',
      '내 땅에 멈추면 건물을 1단계 지을 수 있어요. 다 했으면 넘기기!',
    ],
  },
  {
    title: '3. 땅과 건물',
    svg: `<svg viewBox="0 0 260 240"><circle cx="70" cy="80" r="30" fill="#b4532f"/><rect x="40" y="140" width="60" height="16" rx="4" fill="#f5b041"/><path d="M45 175 a25 25 0 0 1 50 0z" fill="#bfe3ff" opacity=".8"/>
      <text x="70" y="215" fill="#e8edff" font-size="13" text-anchor="middle">지구형: 착륙 건물</text>
      <circle cx="190" cy="100" r="40" fill="#d9b48a"/><ellipse cx="190" cy="100" rx="62" ry="12" fill="none" stroke="#c9a070" stroke-width="3" opacity=".5"/><rect x="235" y="60" width="18" height="6" fill="#2747a8"/>
      <text x="190" y="215" fill="#e8edff" font-size="13" text-anchor="middle">목성형: 궤도 정거장</text></svg>`,
    items: [
      '지구형 행성(표면이 암석): 탐사 로봇 → 탐사 기지 → 우주 도시 (통행료 2배 / 4배 / 8배).',
      '목성형 행성(표면이 기체라 착륙 불가): 궤도 정거장 1개 (통행료 3배).',
      '행성 아닌 천체(소행성·명왕성·혜성·달): 건물을 짓지 못해요.',
      '같은 그룹을 모두 가지면 통행료 2배! 천체마다 특수 능력이 있어요(칸을 클릭하면 정보가 보여요).',
      '천체 칸에 멈추면 📖 천체 설명 카드가 떠요. 선생님 설정에 따라 확인 문제가 나오면 20초 안에 맞혀야 그 땅을 사거나 지을 수 있어요. 2번 틀리거나 시간이 지나면 코인도 잃어요!',
    ],
  },
  {
    title: '4. 퀴즈와 카드',
    svg: `<svg viewBox="0 0 260 240"><g transform="translate(30,50)"><rect width="56" height="80" rx="8" fill="#0b1030" stroke="#a78bfa" stroke-width="3"/><text x="28" y="40" font-size="24" text-anchor="middle">🔒</text><text x="28" y="68" fill="#a78bfa" font-size="18" font-weight="bold" text-anchor="middle">?</text></g>
      <g transform="translate(102,40)"><rect width="56" height="80" rx="8" fill="#0b1030" stroke="#a78bfa" stroke-width="3"/><text x="28" y="40" font-size="24" text-anchor="middle">🔒</text><text x="28" y="68" fill="#a78bfa" font-size="18" font-weight="bold" text-anchor="middle">?</text></g>
      <g transform="translate(174,50)"><rect width="56" height="80" rx="8" fill="#0b1030" stroke="#a78bfa" stroke-width="3"/><text x="28" y="40" font-size="24" text-anchor="middle">🔒</text><text x="28" y="68" fill="#a78bfa" font-size="18" font-weight="bold" text-anchor="middle">?</text></g>
      <text x="130" y="175" fill="#e8edff" font-size="14" text-anchor="middle">맞히면 보상 카드가 무작위로! · 20초</text>
      <text x="130" y="200" fill="#ff8a9a" font-size="14" text-anchor="middle">3장 중 1장은 불이익 카드</text></svg>`,
    items: [
      '미션 카드 칸: 똑같이 생긴 잠긴 카드 3장 중 1장을 골라요(5초). 1장은 불이익 카드라 고르면 바로 손해(수리비, 3칸 뒤로, 통신 두절 등)!',
      '나머지 카드는 퀴즈(4지선다, 20초)를 맞히면 열리고, 보상 카드가 무작위로 나와요. 틀리거나 20초가 지나면 50C를 기금에 내요.',
      '틀리면 다른 사람이 가로채기 버튼(스페이스바)으로 도전할 수 있어요. 성공하면 카드를 가져가고, 실패하면 50C를 기금에.',
      '별자리 관측소: 맞히면 황도 12궁 별자리 카드! 1장은 통행료 1회 면제, 서로 다른 3장은 +300C.',
      '우주 사건 카드: 퀴즈 없이 바로 뒤집어요. 태양 활동이 활발하면 손해와 이익이 2배!',
    ],
  },
  {
    title: '5. 하늘의 변화',
    svg: `<svg viewBox="0 0 260 240">
      <g fill="#f4f1d8"><circle cx="30" cy="60" r="14" fill="#2a2f45"/><path d="M75 46 a14 14 0 0 1 0 28 a8 14 0 0 0 0 -28z"/><path d="M120 46 a14 14 0 0 1 0 28z"/><circle cx="160" cy="60" r="14"/><path d="M205 46 a14 14 0 0 0 0 28z"/><path d="M245 46 a14 14 0 0 0 0 28 a8 14 0 0 1 0 -28z"/></g>
      <g fill="#9aa6cf" font-size="10" text-anchor="middle"><text x="30" y="90">삭</text><text x="75" y="90">초승달</text><text x="120" y="90">상현달</text><text x="160" y="90">망</text><text x="205" y="90">하현달</text><text x="245" y="90">그믐달</text></g>
      <circle cx="80" cy="160" r="30" fill="#ffc23d"/><circle cx="100" cy="160" r="31" fill="#05060a"/><text x="80" y="208" fill="#e8edff" font-size="12" text-anchor="middle"><tspan x="80" font-weight="bold">일식</tspan><tspan x="80" dy="15">오른쪽부터 가려짐</tspan></text>
      <circle cx="190" cy="160" r="30" fill="#c9c9c2"/><path d="M190 130 a30 30 0 0 0 0 60 a12 30 0 0 1 0 -60z" fill="#5a1a14" opacity=".85"/><text x="190" y="208" fill="#e8edff" font-size="12" text-anchor="middle"><tspan x="190" font-weight="bold">월식</tspan><tspan x="190" dy="15">왼쪽부터 어두워짐</tspan></text></svg>`,
    items: [
      '달 위상 시계: 라운드마다 삭 → 초승달 → 상현달 → 망 → 하현달 → 그믐달 순으로 바뀌어요. 달 통행료가 위상에 따라 달라져요.',
      '삭이 되는 라운드에는 일식 룰렛, 망이 되는 라운드에는 월식 룰렛(주사위 5∼6이면 일어남).',
      '개기 일식 → 코로나 관측 찬스(모두 같은 문제, 맞히면 +100C). 개기 월식 → 이번 라운드 달 통행료 3배.',
      '통신 두절 구역: 최대 2턴. 더블, 탈출 퀴즈, 복구비 100C 중 하나로 탈출해요.',
    ],
  },
  {
    title: '6. 블랙홀과 타임 워프',
    svg: `<svg viewBox="0 0 260 240">
      <g transform="translate(70,95)"><ellipse rx="56" ry="17" fill="none" stroke="#b06bff" stroke-width="7" opacity=".55"/><ellipse rx="44" ry="13" fill="none" stroke="#ffa64d" stroke-width="7"/><circle r="26" fill="#000" stroke="#c08cff" stroke-width="2"/></g>
      <text x="70" y="160" fill="#e2ccff" font-size="15" font-weight="bold" text-anchor="middle">블랙홀</text>
      <text x="70" y="182" fill="#9aa6cf" font-size="12" text-anchor="middle">3턴 동안 정지</text>
      <text x="70" y="200" fill="#ffd166" font-size="12" text-anchor="middle">더블이면 탈출!</text>
      <g transform="translate(192,95)" fill="none" stroke-width="3"><ellipse rx="38" ry="14" stroke="#5ff0e0" transform="rotate(25)"/><ellipse rx="32" ry="12" stroke="#7aa2ff" transform="rotate(-35)"/><ellipse rx="24" ry="24" stroke="#c4a5ff"/></g>
      <text x="192" y="104" font-size="26" text-anchor="middle">⏳</text>
      <text x="192" y="160" fill="#c8fff7" font-size="15" font-weight="bold" text-anchor="middle">타임 워프</text>
      <text x="192" y="182" fill="#9aa6cf" font-size="12" text-anchor="middle">상대 말 보내기</text>
      <text x="192" y="200" fill="#ffd166" font-size="12" text-anchor="middle">보급은 없어요</text></svg>`,
    items: [
      '🕳️ 블랙홀(지구 기지의 맞은편 모서리): 멈추면 3턴 동안 움직이지 못해요.',
      '내 차례마다 주사위 2개를 굴려 같은 수(더블)가 나오면 탈출해 나온 수만큼 이동해요. 이때는 더블이어도 한 번 더 굴리지 않아요.',
      '⏳ 타임 워프(블랙홀 다음 모서리): 다른 사람 1명의 말을 원하는 칸으로 보내요. 지구 기지를 지나가도 보급(200C)은 없어요.',
      '내가 건물을 높이 지은 땅으로 보내면 그 자리에서 통행료를 내야 해요! 블랙홀로 보내면 3턴 동안 갇혀요.',
    ],
  },
];
