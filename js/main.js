// 화면 전환과 전체 연결
import { BoardView } from './three/board.js';
import { anim } from './three/anim.js';
import { sfx } from './audio/sfx.js';
import { Hud, chip, esc } from './ui/hud.js';
import { Presenter } from './ui/presenter.js';
import { HOWTO_PAGES } from './ui/howto.js';
import { loadSheet } from './ui/csv.js';
import { Engine } from './game/engine.js';
import { createInitialState } from './game/state.js';
import { totalAssets, playerById } from './game/rules.js';
import { DEFAULT_QUESTIONS } from './data/questions.js';
import { ECONOMY, PLAYER_COLORS, AI_LEVELS } from './data/board.js';
import { createRoom, joinRoom, hasFirebaseConfig } from './net/room.js';

const $ = (id) => document.getElementById(id);

// ───────────────────────── 설정 ─────────────────────────

const SETTINGS_KEY = 'spaceBluemarble.settings';
const BEST_KEY = 'spaceBluemarble.best';
const NAME_KEY = 'spaceBluemarble.name';
const LAST_ROOM_KEY = 'spaceBluemarble.lastRoom';

const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function loadSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch (e) { s = {}; }
  return {
    csvUrl: s.csvUrl || '',
    rounds: ECONOMY.roundOptions.includes(s.rounds) ? s.rounds : ECONOMY.defaultRounds,
    negotiation: s.negotiation !== false,
    sfxVol: typeof s.sfxVol === 'number' ? s.sfxVol : 0.7,
    bgmVol: typeof s.bgmVol === 'number' ? s.bgmVol : 0.25,
    light: typeof s.light === 'boolean' ? s.light : reducedMotion,
    muted: !!s.muted,
  };
}
const settings = loadSettings();
function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

// ───────────────────────── 기본 화면 ─────────────────────────

const board = new BoardView($('scene'));
const hud = new Hud();
const presenter = new Presenter({ board, hud });
board.setLight(settings.light);
board.setAutoRotate(true);
sfx.setVolumes(settings.sfxVol, settings.bgmVol);
sfx.setMuted(settings.muted);
$('loading').hidden = true;

let session = null;      // 지금 게임
let room = null;         // 온라인 방
let lastSolo = null;     // 다시 하기용
let currentScreen = 'title';
let settingsReturn = 'title';

// 첫 클릭 뒤에 소리 시작
function unlockAudio() {
  sfx.init();
  sfx.setVolumes(settings.sfxVol, settings.bgmVol);
  sfx.setMuted(settings.muted);
  sfx.startBgm();
}
window.addEventListener('pointerdown', unlockAudio, { once: false, capture: true });
window.addEventListener('keydown', unlockAudio, { once: false, capture: true });

const SCREENS = ['title', 'solo', 'create', 'join', 'lobby', 'howto', 'settings', 'end'];
function go(name) {
  currentScreen = name;
  for (const s of SCREENS) $(`screen-${s}`).hidden = s !== name;
  if (name === 'title') {
    renderBest();
    hud.show(false);
    board.setAutoRotate(true);
  }
  if (name === 'settings') fillSettingsForm();
  if (name === 'howto') renderHowto(0);
  if (name === 'solo' || name === 'create' || name === 'join') {
    const n = localStorage.getItem(NAME_KEY) || '';
    for (const id of ['solo-name', 'create-name', 'join-name']) if (!$(id).value) $(id).value = n;
    $('create-error').textContent = '';
    $('join-error').textContent = '';
    // 새로고침했으면 이 탭에서 마지막으로 들어갔던 방 코드를 미리 채운다
    const last = sessionStorage.getItem(LAST_ROOM_KEY);
    if (name === 'join' && last && !$('join-code').value) $('join-code').value = last;
    setSeg('solo-rounds', String(settings.rounds));
  }
}

document.querySelectorAll('[data-go]').forEach((b) => {
  b.addEventListener('click', () => {
    sfx.click();
    const to = b.dataset.go;
    if (to === 'settings') settingsReturn = 'title';
    if ((to === 'create' || to === 'join') && !hasFirebaseConfig()) {
      showModal('온라인 방을 쓰려면 선생님이 Firebase 설정을 먼저 해야 해요.\n(교사용 README.md의 1∼5단계)\n\n지금은 "혼자 하기"를 이용해 주세요.');
      return;
    }
    go(to);
  });
});

function setSeg(id, v) {
  $(id).querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
}
function segValue(id) {
  const b = $(id).querySelector('button.on');
  return b ? b.dataset.v : null;
}
document.querySelectorAll('.seg').forEach((seg) => {
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !b.dataset.v) return;
    seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    seg.dispatchEvent(new CustomEvent('change'));
  });
});

function showModal(text) {
  $('modal-text').innerText = text;
  $('modal').hidden = false;
  return new Promise((res) => { $('modal-ok').onclick = () => { $('modal').hidden = true; res(); }; });
}

function cleanName(v) {
  return (v || '').trim().replace(/\s+/g, ' ').slice(0, 8);
}

function renderBest() {
  let best = null;
  try { best = JSON.parse(localStorage.getItem(BEST_KEY) || 'null'); } catch (e) { best = null; }
  $('best-record').textContent = best ? `🏆 이 노트북 최고 총자산: ${best.assets.toLocaleString()}C (${best.name}, ${best.date})` : '';
}

// ───────────────────────── 문제 불러오기 ─────────────────────────

async function getQuestions() {
  if (!settings.csvUrl) return DEFAULT_QUESTIONS;
  hud.toast('구글 시트 문제를 불러오는 중…');
  try {
    const qs = await loadSheet(settings.csvUrl);
    hud.toast(`구글 시트 문제 ${qs.length}개를 불러왔어요`);
    return qs;
  } catch (e) {
    await showModal(`구글 시트 문제를 불러오지 못해 기본 문제(60문항)를 씁니다.\n이유: ${e.message}`);
    return DEFAULT_QUESTIONS;
  }
}

// ───────────────────────── 혼자 하기 ─────────────────────────

class LocalSession {
  constructor({ players, gameSettings, questions }) {
    this.myId = 'p0';
    this.engine = new Engine({
      state: createInitialState({ players, settings: gameSettings }),
      questions,
      emit: (batch) => presenter.enqueue(batch),
    });
  }
  start() { this.engine.start(); }
  send(action) { this.engine.submit(action, this.myId); }
  buzz() { this.engine.buzz(this.myId); }
  idle(v) { this.engine.onIdle(v); }
  destroy() { this.engine.destroy(); }
}

$('solo-start').onclick = async () => {
  const name = cleanName($('solo-name').value) || '탐사대원';
  localStorage.setItem(NAME_KEY, name);
  const aiCount = Number(segValue('solo-ai-count') || 3);
  const level = segValue('solo-ai-level') || 'normal';
  const rounds = Number(segValue('solo-rounds') || settings.rounds);
  lastSolo = { name, aiCount, level, rounds };
  await startSolo(lastSolo);
};

async function startSolo(opt) {
  const questions = await getQuestions();
  const players = [{ id: 'p0', name: opt.name, isAI: false }];
  for (let i = 1; i <= opt.aiCount; i++) players.push({ id: `p${i}`, name: `컴퓨터${i}`, isAI: true, aiLevel: opt.level });
  if (session) session.destroy();
  session = new LocalSession({ players, gameSettings: { rounds: opt.rounds, negotiation: settings.negotiation }, questions });
  session.mode = 'solo';
  enterGame(session, 'p0');
  session.start();
}

function enterGame(sess, myId) {
  for (const s of SCREENS) $(`screen-${s}`).hidden = true;
  currentScreen = 'game';
  board.setAutoRotate(false);
  board.resetView(true);
  hud.show(true);
  presenter.attach(sess, myId);
  presenter.onIdle = (v) => sess.idle(v);
  presenter.onGameOver = (state) => showEnd(state, sess);
}

// ───────────────────────── 끝 화면 ─────────────────────────

function showEnd(state, sess) {
  setTimeout(() => {
    hud.show(false);
    go('end');
    const reason = { rounds: '정해진 라운드가 끝나 총자산으로 순위를 정했어요', lastStanding: '나머지 플레이어가 모두 파산했어요', conquest: '지구를 뺀 행성 7개를 모두 가졌어요 — 태양계 정복!' }[state.winner.reason];
    const w = playerById(state, state.winner.pid);
    $('end-title').innerHTML = `🏆 ${chip(w.seat)} ${esc(w.name)} 승리!`;
    $('end-reason').textContent = reason;
    $('end-rank').innerHTML = state.ranking.map((r, i) => {
      const p = playerById(state, r.pid);
      const acc = p.stats.asked ? `${Math.round((p.stats.correct / p.stats.asked) * 100)}% (${p.stats.correct}/${p.stats.asked})` : '-';
      return `<tr class="${i === 0 ? 'first' : ''}"><td>${i + 1}</td><td>${chip(p.seat)} ${esc(p.name)}${p.isAI ? ' <span class="muted">컴퓨터</span>' : ''}</td><td>${r.bankrupt ? '파산' : `${r.assets.toLocaleString()}C`}</td><td>${acc}</td></tr>`;
    }).join('');
    // 틀린 문제 다시 보기
    const tabs = $('end-tabs');
    tabs.innerHTML = '';
    const humans = state.players;
    const showWrong = (p) => {
      tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === p.id));
      const list = p.wrong.map((qid) => state.review && state.review[qid]).filter(Boolean);
      $('end-wrong').innerHTML = list.length ? list.map((q) => `
        <div class="wrong-item"><div class="q">Q. ${esc(q.text)}</div><div class="a">정답: ${esc(q.answer)}</div><div class="e">${esc(q.explain)}</div><div class="pg">📖 교과서 ${esc(q.page)}쪽</div></div>`).join('')
        : '<p class="hint">틀린 문제가 없어요! 👏</p>';
    };
    humans.forEach((p) => {
      const b = document.createElement('button');
      b.dataset.v = p.id;
      b.innerHTML = `${p.seat + 1}P ${esc(p.name)} (${p.wrong.length})`;
      b.onclick = () => showWrong(p);
      tabs.appendChild(b);
    });
    const me = playerById(state, presenter.myId) || humans[0];
    showWrong(me);
    // 최고 기록(이 노트북)
    if (sess && sess.mode === 'solo') {
      const mine = playerById(state, 'p0');
      const assets = mine && !mine.bankrupt ? totalAssets(state, 'p0') : 0;
      let best = null;
      try { best = JSON.parse(localStorage.getItem(BEST_KEY) || 'null'); } catch (e) { best = null; }
      if (!best || assets > best.assets) {
        const d = new Date();
        localStorage.setItem(BEST_KEY, JSON.stringify({ assets, name: mine.name, date: `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}` }));
        if (assets > 0) hud.toast(`🏆 새 최고 기록! ${assets.toLocaleString()}C`);
      }
    }
    $('end-again').hidden = !(sess && sess.mode === 'solo');
    if (sess && sess.mode === 'host' && room) room.endGame();
  }, 2400);
}

$('end-home').onclick = async () => {
  if (session) { session.destroy(); session = null; }
  if (room) { await room.leave(); room = null; }
  board.resetBoard();
  board.setPlayers([]);
  go('title');
};
$('end-again').onclick = () => { if (lastSolo) startSolo(lastSolo); };

// ───────────────────────── 게임 화면 버튼 ─────────────────────────

function updateSoundBtn() {
  $('btn-sound').textContent = settings.muted ? '🔇' : '🔊';
}
updateSoundBtn();
$('btn-sound').onclick = () => {
  settings.muted = !settings.muted;
  sfx.setMuted(settings.muted);
  saveSettings();
  updateSoundBtn();
};
$('btn-settings').onclick = () => { settingsReturn = 'game'; go('settings'); hud.show(true); $('screen-settings').hidden = false; };
$('btn-view').onclick = () => board.resetView(true);

// ───────────────────────── 설정 화면 ─────────────────────────

function fillSettingsForm() {
  $('set-csv').value = settings.csvUrl;
  setSeg('set-rounds', String(settings.rounds));
  $('set-negotiation').checked = settings.negotiation;
  $('set-sfx').value = settings.sfxVol;
  $('set-bgm').value = settings.bgmVol;
  $('set-light').checked = settings.light;
  $('set-light-hint').textContent = reducedMotion ? '운영체제의 "동작 줄이기"가 켜져 있어 가벼운 모드로 시작했어요.' : '';
  $('set-csv-status').textContent = '';
}
$('set-sfx').oninput = () => { settings.sfxVol = Number($('set-sfx').value); sfx.setVolumes(settings.sfxVol, settings.bgmVol); sfx.coin(); };
$('set-bgm').oninput = () => { settings.bgmVol = Number($('set-bgm').value); sfx.setVolumes(settings.sfxVol, settings.bgmVol); };
$('set-light').onchange = () => { settings.light = $('set-light').checked; board.setLight(settings.light); };
$('set-csv-test').onclick = async () => {
  const url = $('set-csv').value.trim();
  if (!url) { $('set-csv-status').textContent = '주소가 비어 있어 기본 문제(60문항)를 씁니다.'; return; }
  $('set-csv-status').textContent = '불러오는 중…';
  try {
    const qs = await loadSheet(url);
    const c = { 1: 0, 2: 0, 3: 0 };
    qs.forEach((q) => { c[q.level]++; });
    $('set-csv-status').textContent = `✅ ${qs.length}문항 (난이도1 ${c[1]} · 난이도2 ${c[2]} · 난이도3 ${c[3]})`;
  } catch (e) {
    $('set-csv-status').textContent = `❌ ${e.message} → 기본 문제를 씁니다`;
  }
};
$('set-close').onclick = () => {
  settings.csvUrl = $('set-csv').value.trim();
  settings.rounds = Number(segValue('set-rounds') || settings.rounds);
  settings.negotiation = $('set-negotiation').checked;
  saveSettings();
  if (settingsReturn === 'game') {
    $('screen-settings').hidden = true;
    currentScreen = 'game';
  } else go('title');
};

// ───────────────────────── 게임 방법 ─────────────────────────

let howtoIdx = 0;
function renderHowto(i) {
  howtoIdx = Math.max(0, Math.min(HOWTO_PAGES.length - 1, i));
  const p = HOWTO_PAGES[howtoIdx];
  $('howto-page').textContent = `${howtoIdx + 1} / ${HOWTO_PAGES.length}`;
  $('howto-body').innerHTML = `<div class="howto-page">${p.svg}<div><h3>${p.title}</h3><ul>${p.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div></div>`;
  $('howto-prev').disabled = howtoIdx === 0;
  $('howto-next').disabled = howtoIdx === HOWTO_PAGES.length - 1;
}
$('howto-prev').onclick = () => renderHowto(howtoIdx - 1);
$('howto-next').onclick = () => renderHowto(howtoIdx + 1);
$('howto-close').onclick = () => go('title');

// ───────────────────────── 온라인 방 ─────────────────────────

class HostSession {
  constructor(room, players, gameSettings, questions, state, myId) {
    this.room = room;
    this.mode = 'host';
    this.myId = myId || room.myPid;
    this.engine = new Engine({
      state: state || createInitialState({ players, settings: gameSettings }),
      questions,
      online: true,
      emit: (batch) => {
        presenter.enqueue(batch);
        room.writeBatch(batch);
      },
    });
    room.subscribeActions((action, uid) => {
      const pid = room.pidOfUid(uid);
      if (pid) this.engine.submit(action, pid);
    });
    room.subscribeBuzz((questionId, uid) => {
      const q = this.engine.state.quiz;
      if (q && q.id === questionId && q.stage === 'intercept') {
        const pid = room.pidOfUid(uid);
        if (pid) this.engine.buzz(pid);
      }
    });
    this.applyConnections();
  }
  applyConnections() {
    const conn = this.room.connectionMap();
    for (const [pid, on] of Object.entries(conn)) this.engine.setDisconnected(pid, !on);
    if (presenter.state) hud.renderPlayers(presenter.state, conn);
  }
  start() { this.engine.start(); }
  send(action) { this.engine.submit(action, this.myId); }
  buzz() {
    const q = this.engine.state.quiz;
    if (q) this.room.buzz(q.id);
  }
  idle(v) { this.engine.onIdle(v); }
  destroy() { this.engine.destroy(); this.room.unsubActions(); }
}

class ClientSession {
  constructor(room) {
    this.room = room;
    this.mode = 'client';
    this.myId = room.myPid;
    room.subscribeEvents((batch) => presenter.enqueue(batch));
  }
  send(action) { this.room.sendAction(action).catch(() => hud.toast('보내지 못했어요. 연결을 확인해 주세요')); }
  buzz() {
    const s = presenter.state;
    if (s && s.quiz) this.room.buzz(s.quiz.id);
  }
  idle() {}
  destroy() { this.room.unsubEvents(); }
}

function lobbySettings() {
  return {
    rounds: Number(segValue('lobby-rounds') || settings.rounds),
    negotiation: $('lobby-negotiation').checked,
    fillAI: $('lobby-fill-ai').checked,
    aiLevel: segValue('lobby-ai-level') || 'normal',
  };
}

function wireRoom(r) {
  room = r;
  sessionStorage.setItem(LAST_ROOM_KEY, r.code);
  r.on('meta', (meta) => {
    if (currentScreen === 'lobby') renderLobby();
    if (meta.status === 'playing' && !session) enterOnline();
    // 자리를 되찾으면 방장이 pidMap을 고친 뒤에야 내 번호가 정해진다
    if (session && session.mode === 'client' && r.myPid && session.myId !== r.myPid) {
      session.myId = r.myPid;
      presenter.setMe(r.myPid);
    }
    if (session && session.mode === 'host') session.applyConnections();
  });
  r.on('players', () => {
    if (currentScreen === 'lobby') renderLobby();
    if (session && session.mode === 'host') session.applyConnections();
    else if (session && presenter.state) hud.renderPlayers(presenter.state, r.connectionMap());
  });
  r.on('seats', () => { if (currentScreen === 'lobby') renderLobby(); });
  r.on('closed', async () => {
    if (session && presenter.state && presenter.state.phase === 'gameover') return;
    if (session) { session.destroy(); session = null; }
    room = null;
    hud.show(false);
    await showModal('방이 닫혔어요.');
    go('title');
  });
  r.on('becameHost', () => becomeHost());
  r.on('error', (msg) => hud.toast(msg));
}

$('create-go').onclick = async () => {
  const name = cleanName($('create-name').value);
  if (!name) { $('create-error').textContent = '닉네임을 입력해 주세요'; return; }
  localStorage.setItem(NAME_KEY, name);
  $('create-go').disabled = true;
  $('create-error').textContent = '방을 만드는 중…';
  try {
    const r = await createRoom(name, { rounds: settings.rounds, negotiation: settings.negotiation, fillAI: false, aiLevel: 'normal' });
    wireRoom(r);
    $('create-error').textContent = '';
    go('lobby');
    renderLobby();
  } catch (e) {
    $('create-error').textContent = e.message;
  } finally {
    $('create-go').disabled = false;
  }
};

$('join-go').onclick = async () => {
  const code = $('join-code').value.trim();
  const name = cleanName($('join-name').value);
  if (!/^\d{6}$/.test(code)) { $('join-error').textContent = '방 코드 6자리를 입력해 주세요'; return; }
  if (!name) { $('join-error').textContent = '닉네임을 입력해 주세요'; return; }
  localStorage.setItem(NAME_KEY, name);
  $('join-go').disabled = true;
  $('join-error').textContent = '들어가는 중…';
  try {
    const r = await joinRoom(code, name);
    wireRoom(r);
    $('join-error').textContent = '';
    if (r.meta && r.meta.status === 'playing') enterOnline();
    else { go('lobby'); renderLobby(); }
  } catch (e) {
    $('join-error').textContent = e.message;
  } finally {
    $('join-go').disabled = false;
  }
};

function renderLobby() {
  if (!room || !room.meta) return;
  const meta = room.meta;
  $('lobby-code').textContent = room.code;
  const list = $('lobby-players');
  list.innerHTML = '';
  const st = meta.settings || {};
  const bySeat = {};
  for (const [uid, p] of Object.entries(room.players)) {
    if (room.seats[p.seat] === uid || p.reclaim) bySeat[p.seat] = { uid, ...p };
  }
  const humans = Object.values(bySeat).length;
  for (let s = 0; s < 4; s++) {
    const p = bySeat[s];
    const li = document.createElement('li');
    const c = PLAYER_COLORS[s];
    if (p) {
      li.innerHTML = `${chip(s)} <b>${esc(p.name)}</b> ${p.uid === meta.hostId ? '<span class="pp-tag">방장</span>' : ''} ${p.uid === room.uid ? '<span class="pp-tag">나</span>' : ''}
        <span style="margin-left:auto"><span class="dot ${p.connected ? 'on' : 'off'}"></span> ${p.connected ? '연결됨' : '끊김'}</span>`;
    } else if (st.fillAI) {
      li.innerHTML = `${chip(s)} 컴퓨터 <span class="pp-tag">${AI_LEVELS[st.aiLevel || 'normal'].name}</span>`;
    } else {
      li.className = 'empty';
      li.innerHTML = `<span class="chip" style="background:${c.hex}55">${s + 1}P</span> 빈자리`;
    }
    list.appendChild(li);
  }
  const host = room.isHost;
  $('lobby-host-opts').querySelectorAll('button, input').forEach((el) => { el.disabled = !host; });
  if (!host || !document.activeElement || !$('lobby-host-opts').contains(document.activeElement)) {
    setSeg('lobby-rounds', String(st.rounds || 12));
    $('lobby-negotiation').checked = st.negotiation !== false;
    $('lobby-fill-ai').checked = !!st.fillAI;
    setSeg('lobby-ai-level', st.aiLevel || 'normal');
  }
  const canStart = host && (humans >= 2 || st.fillAI);
  $('lobby-start').disabled = !canStart;
  $('lobby-hint').textContent = host
    ? (canStart ? '준비되면 게임 시작을 누르세요.' : '사람이 2명 이상이거나 빈자리를 컴퓨터로 채워야 시작할 수 있어요.')
    : '방장이 게임을 시작하기를 기다리는 중…';
}

for (const id of ['lobby-rounds', 'lobby-ai-level']) $(id).addEventListener('change', () => room && room.setSettings(lobbySettings()));
for (const id of ['lobby-negotiation', 'lobby-fill-ai']) $(id).addEventListener('change', () => room && room.setSettings(lobbySettings()));

$('lobby-copy').onclick = async () => {
  try { await navigator.clipboard.writeText(room.code); hud.toast('방 코드를 복사했어요'); } catch (e) { hud.toast(`방 코드: ${room.code}`); }
};
$('lobby-leave').onclick = async () => {
  if (room) await room.leave();
  room = null;
  go('title');
};

$('lobby-start').onclick = async () => {
  if (!room || !room.isHost) return;
  $('lobby-start').disabled = true;
  const st = lobbySettings();
  const questions = await getQuestions();
  // 자리 순서대로 플레이어를 모은다
  const bySeat = {};
  for (const [uid, p] of Object.entries(room.players)) if (room.seats[p.seat] === uid) bySeat[p.seat] = { uid, ...p };
  const players = [];
  const pidMap = {};
  for (let s = 0; s < 4; s++) {
    const p = bySeat[s];
    if (p) {
      const pid = `p${players.length}`;
      pidMap[p.uid] = pid;
      players.push({ id: pid, name: p.name, isAI: false });
    } else if (st.fillAI) {
      players.push({ id: `p${players.length}`, name: `컴퓨터${s + 1}`, isAI: true, aiLevel: st.aiLevel });
    }
  }
  if (players.length < 2) { $('lobby-start').disabled = false; return; }
  session = new HostSession(room, players, { rounds: st.rounds, negotiation: st.negotiation }, questions, null, pidMap[room.uid]);
  enterGame(session, session.myId);
  await room.startGame(pidMap);
  session.start();
};

// 손님(또는 다시 들어온 사람)이 게임 화면으로
async function enterOnline() {
  if (!room || session) return;
  if (room.isHost) { await becomeHost(); return; }
  session = new ClientSession(room);
  enterGame(session, room.myPid);
  const state = await room.readState();
  if (state) presenter.enqueue({ events: [], state, version: state.version });
  hud.renderPlayers(state || presenter.state || { players: [] }, room.connectionMap());
}

// 방장이 바뀌어 내가 이어받음 → 상태에서 이어서 진행
async function becomeHost() {
  if (!room) return;
  hud.toast('방장 역할을 이어받았어요');
  const state = await room.readState();
  if (!state) return;
  if (session) session.destroy();
  const questions = await getQuestions();
  session = new HostSession(room, null, null, questions, state);
  if (currentScreen !== 'game') enterGame(session, room.myPid);
  else {
    presenter.session = session;
    presenter.onIdle = (v) => session.idle(v);
    presenter.onGameOver = (st) => showEnd(st, session);
  }
  if (!presenter.state || presenter.state.version < state.version) presenter.enqueue({ events: [], state, version: state.version });
  setTimeout(() => session.engine.onIdle(session.engine.state.version), 500);
}

// ───────────────────────── 시작 ─────────────────────────

go('title');
window.addEventListener('beforeunload', () => { if (room) room.leave(); });

// 개발용: 콘솔에서 상태 보기
window.__sbm = { board, hud, presenter, anim, get session() { return session; } };
