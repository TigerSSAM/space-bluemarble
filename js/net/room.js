// 방 만들기·참여·동기화 (Firebase Realtime Database + 익명 로그인)
//
// rooms/{방코드}/
//   meta    : hostId, status(lobby|playing|ended), createdAt, lastActive, settings, pidMap
//   seats/{n}     : 자리를 차지한 uid (0∼3)
//   players/{uid} : name, seat, connected, joinedAt, reclaim
//   state   : { json, version }       ← 방장만 씀
//   actions/{pushId} : uid, type, payload, ts
//   buzz    : questionId, uid, ts      ← 트랜잭션, 가장 먼저 성공한 사람만
//   events/{pushId}  : type, data      ← 방장만 씀(애니메이션 재생용)

import { firebaseConfig } from '../firebase-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
const ROOM_TTL = 2 * 60 * 60 * 1000; // 2시간
const KEEP_EVENTS = 30;

let FB = null;

export function hasFirebaseConfig() {
  const c = firebaseConfig || {};
  return !!(c.apiKey && c.databaseURL && c.projectId);
}

async function boot() {
  if (FB) { FB.goOnline(FB.db); return FB; }
  if (!hasFirebaseConfig()) {
    throw new Error('온라인 방을 쓰려면 선생님이 Firebase 설정을 해야 해요. (README.md 참고)');
  }
  let appM, authM, dbM;
  try {
    [appM, authM, dbM] = await Promise.all([
      import(`${SDK}firebase-app.js`),
      import(`${SDK}firebase-auth.js`),
      import(`${SDK}firebase-database.js`),
    ]);
  } catch (e) {
    throw new Error('Firebase를 불러오지 못했어요. 인터넷 연결이나 학교 방화벽을 확인해 주세요.');
  }
  const app = appM.initializeApp(firebaseConfig);
  // 로그인은 탭마다 따로 기억한다(sessionStorage): 같은 기기에서 탭 2개를 열어도 다른 사람으로 들어가고,
  // 새로고침해도 같은 사람으로 남는다
  let auth;
  try {
    auth = authM.initializeAuth(app, { persistence: authM.browserSessionPersistence });
  } catch (e) {
    auth = authM.getAuth(app);
  }
  let cred;
  try {
    cred = await authM.signInAnonymously(auth);
  } catch (e) {
    throw new Error('익명 로그인에 실패했어요. Firebase 콘솔에서 익명 로그인이 켜져 있는지 확인해 주세요.');
  }
  const db = dbM.getDatabase(app);
  FB = { app, auth, db, uid: cred.user.uid, ...dbM };
  return FB;
}

// 학생용 링크 관리(links.js)도 같은 Firebase 연결을 쓴다
export async function getFirebase() {
  return boot();
}

function r(path) {
  return FB.ref(FB.db, path);
}

async function cleanupOldRooms() {
  try {
    const cutoff = Date.now() - ROOM_TTL;
    const snap = await FB.get(FB.query(r('rooms'), FB.orderByChild('meta/lastActive'), FB.endAt(cutoff), FB.limitToFirst(30)));
    const jobs = [];
    snap.forEach((ch) => { jobs.push(FB.remove(ch.ref)); });
    await Promise.allSettled(jobs);
  } catch (e) {
    console.warn('오래된 방 정리 실패', e);
  }
}

export async function createRoom(name, settings) {
  await boot();
  await cleanupOldRooms();
  for (let tries = 0; tries < 25; tries++) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const res = await FB.runTransaction(r(`rooms/${code}/meta`), (cur) => {
      if (cur !== null) return undefined; // 이미 있는 코드면 다시 뽑기
      return { hostId: FB.uid, status: 'lobby', createdAt: Date.now(), lastActive: Date.now(), settings };
    });
    if (!res.committed) continue;
    await FB.update(r(`rooms/${code}/meta`), { createdAt: FB.serverTimestamp(), lastActive: FB.serverTimestamp() });
    const room = new Room(code);
    await room.claimSeat(name);
    room.listen();
    return room;
  }
  throw new Error('방 코드를 만들지 못했어요. 다시 해 주세요.');
}

export async function joinRoom(code, name) {
  await boot();
  if (!/^\d{6}$/.test(code)) throw new Error('방 코드는 6자리 숫자예요');
  const metaSnap = await FB.get(r(`rooms/${code}/meta`));
  if (!metaSnap.exists()) throw new Error('방을 찾을 수 없어요');
  const meta = metaSnap.val();
  if (meta.status === 'ended') throw new Error('방을 찾을 수 없어요');
  const pSnap = await FB.get(r(`rooms/${code}/players`));
  const players = pSnap.val() || {};
  const room = new Room(code);
  // 같은 기기(같은 uid)로 다시 들어옴
  if (players[FB.uid]) {
    await room.rejoin(name, players[FB.uid].seat);
    room.listen();
    return room;
  }
  const same = Object.entries(players).find(([, p]) => p.name === name);
  if (same) {
    const [oldUid, old] = same;
    if (old.connected) throw new Error('다른 닉네임을 써 주세요');
    // 같은 닉네임으로 다시 들어오면 자리를 되찾는다(방장이 확인)
    await room.reclaim(name, old.seat, oldUid);
    room.listen();
    return room;
  }
  if (meta.status !== 'lobby') throw new Error('이미 게임이 시작됐어요');
  const seatsSnap = await FB.get(r(`rooms/${code}/seats`));
  const seats = seatsSnap.val() || {};
  if (Object.keys(seats).length >= 4) throw new Error('방이 가득 찼어요');
  await room.claimSeat(name);
  room.listen();
  return room;
}

export class Room {
  constructor(code) {
    this.code = code;
    this.uid = FB.uid;
    this.seat = null;
    this.meta = null;
    this.players = {};
    this.seats = {};
    this.unsubs = [];
    this.handlers = {};
    this.eventKeys = [];
    this.left = false;
  }

  on(name, fn) { this.handlers[name] = fn; }
  emit(name, ...args) { if (this.handlers[name]) this.handlers[name](...args); }

  get isHost() { return this.meta && this.meta.hostId === this.uid; }
  get myPid() { return this.meta && this.meta.pidMap ? this.meta.pidMap[this.uid] : null; }

  async claimSeat(name) {
    for (let n = 0; n < 4; n++) {
      const res = await FB.runTransaction(r(`rooms/${this.code}/seats/${n}`), (cur) => (cur == null ? this.uid : undefined));
      if (res.committed) { this.seat = n; break; }
    }
    if (this.seat == null) throw new Error('방이 가득 찼어요');
    await this.writeMe(name, this.seat);
  }

  async rejoin(name, seat) {
    this.seat = seat;
    await this.writeMe(name, seat);
  }

  async reclaim(name, seat, oldUid) {
    this.seat = seat;
    await this.writeMe(name, seat, oldUid);
  }

  async writeMe(name, seat, reclaim = null) {
    const me = r(`rooms/${this.code}/players/${this.uid}`);
    await FB.set(me, { name, seat, connected: true, joinedAt: FB.serverTimestamp(), reclaim });
    FB.onDisconnect(r(`rooms/${this.code}/players/${this.uid}/connected`)).set(false);
    // 다시 연결되면 connected를 되살린다
    const unsub = FB.onValue(r('.info/connected'), (snap) => {
      if (snap.val() === true && !this.left && !this.closed) {
        FB.set(r(`rooms/${this.code}/players/${this.uid}/connected`), true).catch(() => {});
        FB.onDisconnect(r(`rooms/${this.code}/players/${this.uid}/connected`)).set(false);
      }
    });
    this.unsubs.push(unsub);
  }

  listen() {
    this.unsubs.push(FB.onValue(r(`rooms/${this.code}/meta`), (snap) => {
      const prevHost = this.meta && this.meta.hostId;
      this.meta = snap.val();
      if (!this.meta) {
        // 방이 지워졌으면 '연결 끊김' 예약을 취소한다(빈 방 기록이 다시 생기지 않게)
        this.closed = true;
        FB.onDisconnect(r(`rooms/${this.code}/players/${this.uid}/connected`)).cancel().catch(() => {});
        this.emit('closed');
        return;
      }
      this.emit('meta', this.meta);
      if (prevHost && prevHost !== this.meta.hostId) this.emit('hostChanged', this.meta.hostId);
      this.checkHost();
    }));
    this.unsubs.push(FB.onValue(r(`rooms/${this.code}/players`), (snap) => {
      this.players = snap.val() || {};
      this.emit('players', this.players);
      if (this.isHost) this.processReclaims();
      this.checkHost();
    }));
    this.unsubs.push(FB.onValue(r(`rooms/${this.code}/seats`), (snap) => {
      this.seats = snap.val() || {};
      this.emit('seats', this.seats);
    }));
  }

  // 방장이 나가면 남은 사람 중 자리 번호가 가장 앞선 사람이 이어받는다
  checkHost() {
    clearTimeout(this.hostTimer);
    if (!this.meta || this.meta.status === 'ended') return;
    const host = this.players[this.meta.hostId];
    if (host && host.connected) return;
    this.hostTimer = setTimeout(() => this.tryTakeover(), 5000);
  }

  async tryTakeover() {
    if (!this.meta || this.left) return;
    const host = this.players[this.meta.hostId];
    if (host && host.connected) return;
    const alive = Object.entries(this.players).filter(([, p]) => p.connected).sort((a, b) => a[1].seat - b[1].seat);
    if (!alive.length || alive[0][0] !== this.uid) return;
    const oldHost = this.meta.hostId;
    const res = await FB.runTransaction(r(`rooms/${this.code}/meta`), (cur) => {
      if (!cur || cur.hostId !== oldHost) return undefined;
      return { ...cur, hostId: this.uid };
    });
    if (res.committed) this.emit('becameHost');
  }

  // 같은 닉네임으로 다시 들어온 사람에게 자리 돌려주기(방장)
  async processReclaims() {
    for (const [uid, p] of Object.entries(this.players)) {
      if (!p.reclaim) continue;
      const old = this.players[p.reclaim];
      if (old && old.connected) continue;
      const upd = {};
      upd[`seats/${p.seat}`] = uid;
      upd[`players/${uid}/reclaim`] = null;
      if (old) upd[`players/${p.reclaim}`] = null;
      try {
        await FB.update(r(`rooms/${this.code}`), upd);
        if (this.meta && this.meta.pidMap && this.meta.pidMap[p.reclaim]) {
          const pidMap = { ...this.meta.pidMap, [uid]: this.meta.pidMap[p.reclaim] };
          delete pidMap[p.reclaim];
          await FB.update(r(`rooms/${this.code}/meta`), { pidMap });
        }
      } catch (e) {
        console.warn('자리 되찾기 실패', e);
      }
    }
  }

  async setSettings(settings) {
    if (!this.isHost) return;
    await FB.update(r(`rooms/${this.code}/meta`), { settings, lastActive: FB.serverTimestamp() });
  }

  // 방장: 게임 시작
  async startGame(pidMap) {
    await FB.update(r(`rooms/${this.code}/meta`), { status: 'playing', pidMap, lastActive: FB.serverTimestamp() });
  }

  // 방장: 사건 묶음과 상태 쓰기
  async writeBatch(batch) {
    const data = JSON.stringify(batch);
    const ref = FB.push(r(`rooms/${this.code}/events`));
    this.eventKeys.push(ref.key);
    const upd = {};
    upd[`events/${ref.key}`] = { type: 'batch', v: batch.version, data };
    upd.state = { json: JSON.stringify(batch.state), version: batch.version };
    upd['meta/lastActive'] = FB.serverTimestamp();
    while (this.eventKeys.length > KEEP_EVENTS) upd[`events/${this.eventKeys.shift()}`] = null;
    try {
      await FB.update(r(`rooms/${this.code}`), upd);
    } catch (e) {
      console.error('상태 쓰기 실패', e);
      this.emit('error', '연결이 불안정해요');
    }
  }

  async readState() {
    const snap = await FB.get(r(`rooms/${this.code}/state`));
    const v = snap.val();
    return v && v.json ? JSON.parse(v.json) : null;
  }

  // 손님: 사건 묶음 받기
  subscribeEvents(cb) {
    this.unsubEvents();
    const q = FB.query(r(`rooms/${this.code}/events`), FB.limitToLast(1));
    this.evUnsub = FB.onChildAdded(q, (snap) => {
      const v = snap.val();
      if (!v || !v.data) return;
      try { cb(JSON.parse(v.data)); } catch (e) { console.error(e); }
    });
  }

  unsubEvents() {
    if (this.evUnsub) { this.evUnsub(); this.evUnsub = null; }
  }

  // 손님: 행동 요청
  async sendAction(action) {
    const { type, ...rest } = action;
    await FB.push(r(`rooms/${this.code}/actions`), { uid: this.uid, type, payload: JSON.stringify(rest), ts: FB.serverTimestamp() });
  }

  // 방장: 행동 받기
  subscribeActions(cb) {
    this.unsubActions();
    this.actUnsub = FB.onChildAdded(r(`rooms/${this.code}/actions`), (snap) => {
      const v = snap.val();
      FB.remove(snap.ref).catch(() => {});
      if (!v) return;
      let payload = {};
      try { payload = JSON.parse(v.payload || '{}'); } catch (e) { /* 무시 */ }
      cb({ ...payload, type: v.type }, v.uid);
    });
  }

  unsubActions() {
    if (this.actUnsub) { this.actUnsub(); this.actUnsub = null; }
  }

  // 가로채기: 트랜잭션으로 가장 먼저 성공한 사람만
  async buzz(questionId) {
    const res = await FB.runTransaction(r(`rooms/${this.code}/buzz`), (cur) => {
      if (cur && cur.questionId === questionId) return undefined;
      return { questionId, uid: this.uid, ts: Date.now() };
    });
    return res.committed;
  }

  subscribeBuzz(cb) {
    if (this.buzzUnsub) this.buzzUnsub();
    this.buzzUnsub = FB.onValue(r(`rooms/${this.code}/buzz`), (snap) => {
      const v = snap.val();
      if (v) cb(v.questionId, v.uid);
    });
  }

  uidOfPid(pid) {
    const map = (this.meta && this.meta.pidMap) || {};
    return Object.keys(map).find((u) => map[u] === pid) || null;
  }

  pidOfUid(uid) {
    const map = (this.meta && this.meta.pidMap) || {};
    return map[uid] || null;
  }

  // 게임 화면용 연결 상태 { pid: true/false }
  connectionMap() {
    const out = {};
    const map = (this.meta && this.meta.pidMap) || {};
    for (const [uid, pid] of Object.entries(map)) {
      const p = this.players[uid];
      out[pid] = !!(p && p.connected);
    }
    return out;
  }

  async endGame() {
    if (!this.isHost) return;
    await FB.update(r(`rooms/${this.code}/meta`), { status: 'ended', lastActive: FB.serverTimestamp() }).catch(() => {});
    // 게임이 끝난 방은 잠시 뒤 지운다
    setTimeout(() => { FB.remove(r(`rooms/${this.code}`)).catch(() => {}); }, 60 * 1000);
  }

  async leave() {
    this.left = true;
    clearTimeout(this.hostTimer);
    this.unsubEvents();
    this.unsubActions();
    if (this.buzzUnsub) this.buzzUnsub();
    for (const u of this.unsubs) { try { u(); } catch (e) { /* 무시 */ } }
    this.unsubs = [];
    try {
      await FB.onDisconnect(r(`rooms/${this.code}/players/${this.uid}/connected`)).cancel();
      if (this.closed || !this.meta) {
        // 이미 지워진 방: 아무것도 쓰지 않는다
      } else if (this.meta.status === 'lobby') {
        if (this.isHost) await FB.remove(r(`rooms/${this.code}`));
        else {
          await FB.remove(r(`rooms/${this.code}/players/${this.uid}`));
          if (this.seat != null) await FB.remove(r(`rooms/${this.code}/seats/${this.seat}`));
        }
      } else if (this.meta.status === 'ended') {
        // 끝난 방은 방장이 나갈 때 바로 지운다(다른 사람은 결과 화면만 보고 있음)
        if (this.isHost) await FB.remove(r(`rooms/${this.code}`));
      } else {
        await FB.set(r(`rooms/${this.code}/players/${this.uid}/connected`), false);
      }
    } catch (e) {
      console.warn(e);
    }
    // 동시 접속 수를 아끼려고 연결을 끊는다(다시 방에 들어가면 자동으로 다시 연결)
    try { FB.goOffline(FB.db); } catch (e) { /* 무시 */ }
  }
}
