# 우주 부루마블 — 선생님용 안내

중학교 1학년 과학 7단원(태양계) 학습용 3D 보드게임입니다.

- **혼자 하기**(컴퓨터 1∼3명과 대결)는 설정 없이 바로 됩니다.
- **온라인 방**(학생 2∼4명이 각자 기기로 같은 판에 참여)은 선생님이 Firebase를 한 번 설정해야 합니다. 아래 1∼6을 순서대로 따라 하세요.

> 화면 이름은 Firebase 콘솔이 바뀌면서 조금 달라질 수 있습니다. 메뉴 위치가 다르면 비슷한 이름을 찾아 주세요.

---

## 0. 먼저 내 컴퓨터에서 실행해 보기

이 게임은 여러 파일로 나뉜 웹 페이지라서 `index.html`을 더블클릭하면 열리지 않습니다(브라우저 보안 규칙). 간단한 웹 서버로 여세요.

**방법 A — 파이썬이 있을 때**

```
python -m http.server 8123
```

`space-bluemarble` 폴더 안에서 실행한 뒤 브라우저로 `http://localhost:8123` 에 들어갑니다.

**방법 B — VS Code를 쓸 때**

확장 프로그램 'Live Server'를 설치하고 `index.html`에서 오른쪽 클릭 → 'Open with Live Server'.

- 크롬, 엣지, 웨일 최신 버전을 권장합니다(3D 그래픽 WebGL 필요).
- 컴퓨터가 느리면 ⚙️ 설정에서 **가벼운 모드**를 켜세요. 그림자를 끄고 파티클을 줄이며 연출이 짧아집니다. 기기에서 '동작 줄이기'를 켜 두었으면 처음부터 켜져 있습니다.

---

## 1. Firebase 콘솔에서 프로젝트 만들기

1. https://console.firebase.google.com 에 구글 계정으로 들어갑니다.
2. **프로젝트 만들기(프로젝트 추가)** → 이름 입력(예: `space-bluemarble`).
3. Google 애널리틱스는 **사용 안 함**으로 두어도 됩니다.
4. 요금제는 기본값인 **Spark(무료)** 그대로 둡니다. 결제 정보를 넣을 필요가 없습니다.

## 2. 웹 앱 추가 후 설정값을 `js/firebase-config.js`에 붙여 넣기

1. 프로젝트 첫 화면에서 **웹 아이콘(`</>`)** 을 눌러 웹 앱을 추가합니다. 앱 별명은 아무거나 괜찮습니다. 'Firebase 호스팅 설정'은 체크하지 않아도 됩니다(6단계에서 따로 안내).
2. 화면에 나오는 `const firebaseConfig = { ... }` 안의 값을 복사합니다.
3. `js/firebase-config.js` 파일을 메모장이나 VS Code로 열고 빈칸(`''`)에 값을 붙여 넣습니다.

```js
export const firebaseConfig = {
  apiKey: 'AIza....',
  authDomain: '프로젝트ID.firebaseapp.com',
  databaseURL: 'https://프로젝트ID-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: '프로젝트ID',
  storageBucket: '...',
  messagingSenderId: '...',
  appId: '...',
};
```

- **`databaseURL`이 꼭 있어야 합니다.** 3단계에서 Realtime Database를 만들기 전에 복사했다면 이 줄이 없습니다. 3단계를 마친 뒤 **프로젝트 설정(톱니바퀴) → 일반 → 내 앱**에서 설정값을 다시 복사하거나, Realtime Database 화면 위쪽에 보이는 주소(`https://...`)를 넣으세요.
- 이 값들은 웹 페이지에 공개되어도 괜찮은 값입니다. 데이터는 5단계의 보안 규칙이 지킵니다.

## 3. Realtime Database 만들기

1. 왼쪽 메뉴 **Databases & Storage(데이터베이스 및 스토리지) → Realtime Database** → **데이터베이스 만들기(Create database)**. (예전 화면에서는 **빌드(Build)** 메뉴 안에 있습니다.)
2. 위치: 한국에서 가까운 **싱가포르(asia-southeast1)** 를 권장합니다.
3. 보안 규칙 시작 방식은 **잠금 모드**를 고릅니다(5단계에서 규칙을 바꿉니다).

> Firestore(Cloud Firestore)가 아니라 **Realtime Database**입니다. 헷갈리기 쉬우니 주의하세요.

## 4. Authentication에서 익명 로그인 켜기

1. 왼쪽 메뉴 **Security(보안) → Authentication** → **시작하기(Get started)**. (예전 화면에서는 **빌드(Build)** 메뉴 안에 있습니다.)
2. **로그인 방법(Sign-in method)** 탭 → **익명(Anonymous)** → **사용 설정** → 저장.

학생은 이메일이나 계정 없이 닉네임만으로 들어옵니다. 개인정보를 받지 않습니다.

## 5. `database.rules.json` 내용을 보안 규칙에 붙여 넣기

1. **Realtime Database → 규칙(Rules)** 탭을 엽니다.
2. 편집 칸의 내용을 모두 지우고, 이 폴더의 `database.rules.json` 파일 내용을 **전부** 복사해 붙여 넣습니다.
3. **게시(Publish)** 를 누릅니다.

이 규칙이 하는 일

- 로그인(익명 포함)한 사람만 방을 읽을 수 있습니다.
- 게임 진행 상태는 **방장만** 쓸 수 있습니다. 다른 학생이 점수나 돈을 몰래 바꿀 수 없습니다.
- 학생은 '행동 요청'(주사위 굴리기, 답 고르기 등)만 보낼 수 있고, 방장 기기가 규칙대로 처리합니다.
- 2시간 넘게 쓰지 않은 방은 다음에 누군가 방을 만들 때 자동으로 지워집니다. 끝난 게임의 방은 1분 뒤에 지워집니다.

## 6. GitHub Pages 또는 Firebase Hosting으로 배포하고 학생에게 링크 나눠 주기

`space-bluemarble` 폴더 전체를 올리면 됩니다. 둘 중 편한 방법 하나를 고르세요.

### 방법 A — GitHub Pages (프로그램 설치 없이 웹에서)

1. https://github.com 에 가입하고 **New repository** → 이름(예: `space-bluemarble`), **Public** 선택 → 만들기.
2. 저장소 화면에서 **Add file → Upload files** → `space-bluemarble` 폴더 **안의** 파일과 폴더(`index.html`, `css`, `js`, `README.md`, `database.rules.json`)를 끌어다 놓고 **Commit changes**.
   - `index.html`이 저장소 맨 위에 있어야 합니다(폴더째 한 번 더 감싸지 않게).
3. **Settings → Pages** → Source를 **Deploy from a branch**, Branch를 **main / (root)** 로 두고 Save.
4. 1∼2분 뒤 위쪽에 나오는 주소(`https://아이디.github.io/space-bluemarble/`)가 학생용 링크입니다.

### 방법 B — Firebase Hosting (명령어 사용)

Node.js가 설치된 컴퓨터에서:

```
npm install -g firebase-tools
firebase login
firebase init hosting
firebase deploy
```

- `firebase init hosting`에서 1단계의 프로젝트를 고르고, public 폴더는 `space-bluemarble` 폴더를 지정합니다. "single-page app?"은 **No**, `index.html`을 덮어쓸지 물으면 **No**.
- 배포가 끝나면 나오는 `https://프로젝트ID.web.app` 이 학생용 링크입니다.

### 학생에게 나눠 주기

- 링크를 QR 코드나 클래스룸 게시물로 나눠 줍니다.
- 한 명이 **방 만들기** → 화면에 나오는 **6자리 방 코드**를 모둠원에게 알려 줍니다 → 나머지는 **방 참여하기**에서 코드와 닉네임을 넣고 **들어가기**를 누릅니다.
- 방장은 2∼4명이 모이면 **게임 시작**을 누릅니다.
- 방장 기기가 게임을 계산합니다. 방장 기기 인터넷이 5초 넘게 끊기면 다른 학생이 자동으로 방장을 이어받습니다. 학생이 나갔다가 **같은 방 코드와 같은 닉네임**으로 들어오면 다른 기기에서도 자기 자리로 돌아옵니다. 연결이 끊긴 학생의 차례가 오면 30초 기다린 뒤 그 턴은 컴퓨터가 대신 둡니다.
- 한 기기에서 탭을 여러 개 열면 탭마다 다른 사람으로 들어갑니다. 새로고침하면 같은 사람으로 남고, '방 참여하기'에 방 코드가 미리 채워져 있습니다.
- 방장 학생이 잠깐 다른 탭에 다녀와도 게임이 멈추지 않게 했습니다(그동안 연출은 건너뜀). 하지만 브라우저는 가려진 탭을 오래 두면 느리게 돌리므로 **방장 기기는 게임 화면을 켜 두게** 해 주세요. 방장 기기의 인터넷이 끊기거나 브라우저를 닫으면 5초 뒤 다른 학생이 방장을 이어받습니다.

### (선택) 구글 시트로 문제 바꾸기

1. 구글 시트 첫 줄에 `번호, 난이도, 단원, 문제, 보기1(정답), 보기2, 보기3, 보기4, 해설, 쪽` 열을 만듭니다(함께 준 `questions.csv`를 구글 시트로 가져와 고쳐 쓰면 편합니다).
   - 난이도는 1∼3, 단원은 `7-1` 또는 `7-2`, **보기1이 정답**입니다(화면에서는 순서를 섞어 보여 줍니다).
2. **파일 → 공유 → 웹에 게시** → 시트를 고르고 형식을 **쉼표로 구분된 값(.csv)** → 게시 → 나오는 주소를 복사합니다.
3. 게임의 ⚙️ **설정 → 구글 시트 CSV 주소**에 붙여 넣고 **불러오기 시험**으로 확인한 뒤 **저장하고 닫기**를 누릅니다.
   - 주소가 틀리거나 형식이 맞지 않으면 기본 문제 60개로 진행하고 그 사실을 알려 줍니다.
   - 온라인 방에서는 **방장의 문제**를 모두가 함께 씁니다. 같은 시트를 쓰려면 방장이 될 학생 기기에 주소를 넣거나, 선생님 기기로 방을 만드세요.

---

## 7. Firebase 무료 요금제(Spark)의 한도와 한 반이 동시에 접속할 때의 주의점

Firebase 공식 문서(2026년 12월 확인) 기준, 무료 요금제의 Realtime Database 한도는 다음과 같습니다.

| 항목 | Spark(무료) 한도 |
| --- | --- |
| **동시 접속** | **데이터베이스 하나당 100개** (무료 요금제에서는 늘릴 수 없음) |
| 저장 용량 | 1GB |
| 내려받기(다운로드) | 한 달 10GB |

- 동시 접속이 100개에 이르면 **그 뒤에 들어오는 접속은 거부**되고, 기존 접속이 끊겨 자리가 나야 들어올 수 있습니다.
- 한 달 한도를 넘으면 그달에는 데이터베이스가 멈출 수 있습니다(무료 요금제는 요금이 청구되지 않는 대신 멈춥니다).

출처: [Realtime Database 한도](https://firebase.google.com/docs/database/usage/limits), [Realtime Database FAQ](https://firebase.google.com/docs/database/faq-and-troubleshooting), [Realtime Database 요금](https://firebase.google.com/docs/database/usage/billing), [Firebase 요금제](https://firebase.google.com/pricing)

### 우리 반에서는 어떻게 되나요?

- 이 게임은 **온라인 방에 들어간 기기 1대 = 접속 1개**를 씁니다. 혼자 하기와 첫 화면은 Firebase에 접속하지 않습니다.
- 한 반 30명이 4명씩 모둠을 만들어 동시에 하면 약 **30개 접속**이라 한도 안에 넉넉히 들어옵니다.
- 저장 용량과 다운로드는 한 판에 아주 적게 쓰므로(방마다 상태 한 덩어리와 최근 사건 30개만 저장) 수업에서 쓰기에는 충분합니다.

### 주의할 점

1. **여러 반이 같은 시간에 같은 Firebase 프로젝트를 쓰면** 접속 수가 합쳐집니다. 예를 들어 같은 링크를 여러 선생님이 동시에 수업에 쓰면 100명을 넘을 수 있습니다. 이럴 때는 반(또는 선생님)마다 Firebase 프로젝트를 따로 만들고 `firebase-config.js`가 다른 사본을 배포하세요.
2. 학생이 **탭을 여러 개** 열고 방에 들어가면 그만큼 접속을 더 씁니다. 한 기기에서 탭 하나만 쓰도록 안내하세요.
3. 결과 화면에서 **처음 화면**을 누르면 접속이 끊겨 자리를 돌려줍니다. 게임이 끝나면 처음 화면으로 나가거나 탭을 닫게 해 주세요.
4. 사용량은 Firebase 콘솔 **Realtime Database → 사용량(Usage)** 탭에서 확인할 수 있습니다.

---

## 8. 학교 인터넷에서 접속이 안 될 때 확인할 것

| 증상 | 확인할 것 |
| --- | --- |
| 첫 화면이 까맣거나 우주 보드가 안 보임 | `cdn.jsdelivr.net`(3D 엔진 three.js)이 막혀 있지 않은지. 브라우저가 WebGL을 지원하는지(크롬 주소창에 `chrome://gpu` 입력 → WebGL 항목 확인). |
| '혼자 하기'는 되는데 방 만들기에서 "Firebase를 불러오지 못했어요" | `www.gstatic.com`(Firebase 프로그램)이 막혀 있지 않은지. |
| "익명 로그인에 실패했어요" | 4단계의 익명 로그인이 켜져 있는지. 학교 방화벽이 `identitytoolkit.googleapis.com`, `securetoken.googleapis.com`을 막지 않는지. Authentication → 설정 → **승인된 도메인**에 배포 주소(예: `아이디.github.io`)가 있는지. |
| 방 만들기에서 계속 기다리기만 하거나 "방을 찾을 수 없어요" | `firebase-config.js`의 `databaseURL`이 맞는지. 방화벽이 `*.firebaseio.com`, `*.firebasedatabase.app` 주소와 **웹소켓(wss://)** 연결을 막지 않는지. 5단계 보안 규칙을 **게시**했는지. |
| 몇 명만 들어가지고 나머지는 안 들어가짐 | 7번의 동시 접속 한도(100개). 다른 반이 같은 프로젝트를 쓰고 있지 않은지. |
| 구글 시트 문제를 못 불러옴 | 주소가 '웹에 게시 → CSV' 주소인지(보통 `output=csv`로 끝남). `docs.google.com`이 막혀 있지 않은지. |
| 소리가 안 남 | 화면을 한 번 눌러야 소리가 켜집니다(브라우저 규칙). 오른쪽 위 🔊 버튼과 설정의 음량을 확인하세요. |
| 너무 느리거나 버벅임 | ⚙️ 설정 → **가벼운 모드**를 켜세요. 노트북은 전원을 연결하면 더 빨라집니다. |

학교 전산 담당 선생님께 허용을 요청할 주소 목록:

```
cdn.jsdelivr.net
www.gstatic.com
*.firebaseio.com
*.firebasedatabase.app
identitytoolkit.googleapis.com
securetoken.googleapis.com
docs.google.com          (구글 시트 문제를 쓸 때만)
(배포 주소) 아이디.github.io 또는 프로젝트ID.web.app
```

---

## 부록 — 숫자 바꾸기

땅값, 통행료, 확률, 제한 시간 같은 숫자는 모두 `js/data/` 폴더에 모여 있습니다.

- `js/data/board.js` — 시작 자금, 칸별 땅값·통행료, 건물값, 달 위상 보너스, 퀴즈 제한 시간, 컴퓨터 실력
- `js/data/cards.js` — 우주 이벤트 카드, 미션 카드
- `js/data/questions.js` — 기본 문제 60개(`questions.csv`를 그대로 옮긴 것)

파일을 고친 뒤 다시 배포(GitHub에 다시 업로드 또는 `firebase deploy`)하면 반영됩니다. 브라우저가 예전 파일을 기억하고 있어 바로 바뀌지 않으면 **Ctrl + F5**(강력 새로고침)를 누르세요. GitHub Pages는 반영까지 최대 10분쯤 걸릴 수 있습니다.
