// 화면 전환과 전체 연결
import { BoardView } from './three/board.js';
import { anim } from './three/anim.js';
import { sfx } from './audio/sfx.js';
import { Hud, chip, esc } from './ui/hud.js';
import { Presenter } from './ui/presenter.js';
import { HOWTO_PAGES } from './ui/howto.js';
import { loadSheet, inspectSheet, parseSheetUrl } from './ui/csv.js';
import { normalizeStudy, describeStudy, STUDY_FINE } from './data/study.js';
import { Engine } from './game/engine.js';
import { createInitialState } from './game/state.js';
import { totalAssets, playerById } from './game/rules.js';
import { DEFAULT_QUESTIONS } from './data/questions.js';
import { ECONOMY, PLAYER_COLORS, AI_LEVELS } from './data/board.js';
import { createRoom, joinRoom, hasFirebaseConfig } from './net/room.js';
import { linkParam, isValidLinkId, fetchLink, cachedLink, forgetLink, studentUrl, describeLink, normalizeLinkSettings, teacher, formatKey, cleanKey } from './net/links.js';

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
    sheetGid: s.csvUrl && s.sheetGid ? String(s.sheetGid) : '',
    sheetName: s.csvUrl && s.sheetName ? String(s.sheetName) : '',
    study: normalizeStudy(s.study),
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

// ───────────────────────── 학생용 링크 ─────────────────────────
// 주소에 ?c=링크ID 가 있으면 학생 화면: 설정이 없고 선생님이 정한 설정으로만 게임한다
const LINK_ID = linkParam();
const studentMode = LINK_ID !== null;
let link = null;                                   // { id, name, settings }
let linkState = studentMode ? 'loading' : 'teacher'; // teacher | loading | ok | gone | error
let linkError = '';

// 게임에 쓰는 설정(학생 화면이면 선생님 링크 설정)
function cfg() {
  const src = link ? link.settings : settings;
  return {
    csvUrl: src.csvUrl, sheetGid: src.sheetGid || '', sheetName: src.sheetName || '',
    rounds: src.rounds, negotiation: src.negotiation, study: normalizeStudy(src.study),
  };
}
function applyLight() {
  board.setLight(settings.light || !!(link && link.settings.light));
}

// ───────────────────────── 기본 화면 ─────────────────────────

const board = new BoardView($('scene'));
const hud = new Hud();
const presenter = new Presenter({ board, hud });
applyLight();
$('btn-settings').hidden = studentMode;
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
  if (name === 'settings' && studentMode) name = 'title';
  currentScreen = name;
  for (const s of SCREENS) $(`screen-${s}`).hidden = s !== name;
  if (name === 'title') {
    renderTitleMode();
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
    setSeg('solo-rounds', String(cfg().rounds));
    $('solo-rounds-field').hidden = !!link;
    $('solo-fixed').hidden = !link;
    if (link) $('solo-fixed').textContent = `🔒 ${link.settings.rounds}라운드 · ${link.settings.csvUrl ? '선생님이 고른 문제' : '기본 문제'} · ${describeStudy(link.settings.study)} — 선생님이 정했어요`;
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
  $('modal-ok').textContent = '확인';
  $('modal-cancel').hidden = true;
  $('modal').hidden = false;
  return new Promise((res) => { $('modal-ok').onclick = () => { $('modal').hidden = true; res(); }; });
}

function confirmModal(text, okLabel = '확인') {
  $('modal-text').innerText = text;
  $('modal-ok').textContent = okLabel;
  $('modal-cancel').hidden = false;
  $('modal').hidden = false;
  return new Promise((res) => {
    const done = (v) => { $('modal').hidden = true; $('modal-cancel').hidden = true; $('modal-ok').textContent = '확인'; res(v); };
    $('modal-ok').onclick = () => done(true);
    $('modal-cancel').onclick = () => done(false);
  });
}

async function copyText(text, okMsg) {
  try {
    await navigator.clipboard.writeText(text);
    hud.toast(okMsg);
  } catch (e) {
    hud.toast('복사하지 못했어요. 주소를 직접 선택해 복사해 주세요');
  }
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

// src: { csvUrl, sheetGid } (게임 설정이나 방 설정)
async function getQuestions(src = cfg()) {
  if (!src || !src.csvUrl) return DEFAULT_QUESTIONS;
  hud.toast('구글 시트 문제를 불러오는 중…');
  try {
    const qs = await loadSheet(src.csvUrl, src.sheetGid || '');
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
  $('solo-start').disabled = true;
  const ok = await checkLinkBeforePlay('solo');
  $('solo-start').disabled = false;
  if (!ok) return;
  const c = cfg();
  const rounds = link ? c.rounds : opt.rounds;
  const questions = await getQuestions();
  const players = [{ id: 'p0', name: opt.name, isAI: false }];
  for (let i = 1; i <= opt.aiCount; i++) players.push({ id: `p${i}`, name: `컴퓨터${i}`, isAI: true, aiLevel: opt.level });
  if (session) session.destroy();
  session = new LocalSession({ players, gameSettings: { rounds, negotiation: c.negotiation, study: c.study }, questions });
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
  setPicker.set(settings.csvUrl, settings.sheetGid, settings.sheetName);
  setStudyForm('set', settings.study);
  setSeg('set-rounds', String(settings.rounds));
  $('set-negotiation').checked = settings.negotiation;
  $('set-sfx').value = settings.sfxVol;
  $('set-bgm').value = settings.bgmVol;
  $('set-light').checked = settings.light;
  $('set-light-hint').textContent = reducedMotion ? '운영체제의 "동작 줄이기"가 켜져 있어 가벼운 모드로 시작했어요.' : '';
  // 학생용 링크 관리는 첫 화면에서 연 설정에서만(게임 중에는 숨김)
  $('set-links').hidden = settingsReturn === 'game';
  if (settingsReturn !== 'game') refreshLinkList();
}
$('set-sfx').oninput = () => { settings.sfxVol = Number($('set-sfx').value); sfx.setVolumes(settings.sfxVol, settings.bgmVol); sfx.coin(); };
$('set-bgm').oninput = () => { settings.bgmVol = Number($('set-bgm').value); sfx.setVolumes(settings.sfxVol, settings.bgmVol); };
$('set-light').onchange = () => { settings.light = $('set-light').checked; board.setLight(settings.light); };

// 구글 시트 주소 + 시트(탭) 고르기. prefix: 'set'(설정 화면) 또는 'le'(학생용 링크 편집)
function makeSheetPicker(prefix) {
  const input = $(`${prefix}-csv`);
  const status = $(`${prefix}-csv-status`);
  const field = $(`${prefix}-sheet-field`);
  const sel = $(`${prefix}-sheet`);
  let cur = { url: '', gid: '', name: '' };
  let seq = 0;
  const ok = (qs, name) => `✅ ${name ? `'${name}' 시트 · ` : ''}${qs.length}문항을 불러왔어요`;
  const fail = (e) => `❌ ${e.message} (이대로 두면 게임할 때 기본 문제를 써요)`;
  function set(url, gid, name) {
    seq += 1;
    input.value = url || '';
    cur = { url: (url || '').trim(), gid: gid || '', name: name || '' };
    sel.innerHTML = '';
    field.hidden = true;
    status.textContent = cur.url && cur.name ? `📄 고른 시트: ${cur.name} — 다른 시트를 고르려면 '불러오기'를 누르세요` : '';
  }
  // 저장할 값: 불러오기 뒤 고른 시트. 주소만 바꾸고 불러오지 않았으면 주소에 적힌 시트(#gid=)
  function value() {
    const url = input.value.trim();
    if (!url) return { csvUrl: '', sheetGid: '', sheetName: '' };
    if (url === cur.url) return { csvUrl: url, sheetGid: cur.gid, sheetName: cur.name };
    let gid = '';
    try { const src = parseSheetUrl(url); gid = (src && src.gid) || ''; } catch (e) { gid = ''; }
    return { csvUrl: url, sheetGid: gid, sheetName: '' };
  }
  async function load() {
    const url = input.value.trim();
    const my = ++seq;
    if (!url) {
      cur = { url: '', gid: '', name: '' };
      field.hidden = true;
      status.textContent = '주소가 비어 있어 기본 문제(60문항)를 써요.';
      return;
    }
    status.textContent = '불러오는 중…';
    try {
      const r = await inspectSheet(url, url === cur.url ? cur.gid : '');
      if (my !== seq) return;
      cur = { url, gid: r.gid, name: r.name };
      sel.innerHTML = r.tabs.map((tab) => `<option value="${esc(tab.gid)}">${esc(tab.name)}</option>`).join('');
      if (r.gid) sel.value = r.gid;
      field.hidden = r.tabs.length < 2;
      const more = r.tabs.length > 1 ? ` · 시트가 ${r.tabs.length}개 있어요. 아래에서 고르세요` : '';
      status.textContent = r.error ? `'${r.name}' 시트: ${fail(r.error)}${more}` : ok(r.questions, r.name) + more;
    } catch (e) {
      if (my !== seq) return;
      if (url !== cur.url) cur = { url, gid: '', name: '' };
      status.textContent = fail(e);
    }
  }
  sel.onchange = async () => {
    const url = input.value.trim();
    const opt = sel.selectedOptions[0];
    const name = opt ? opt.textContent : '';
    cur = { url, gid: sel.value, name };
    const my = ++seq;
    status.textContent = `'${name}' 시트를 불러오는 중…`;
    try {
      const qs = await loadSheet(url, sel.value);
      if (my === seq) status.textContent = ok(qs, name);
    } catch (e) {
      if (my === seq) status.textContent = `'${name}' 시트: ${fail(e)}`;
    }
  };
  input.addEventListener('input', () => {
    if (input.value.trim() !== cur.url) { field.hidden = true; status.textContent = ''; }
  });
  $(`${prefix}-csv-test`).onclick = load;
  return { set, value, load };
}
const setPicker = makeSheetPicker('set');
const lePicker = makeSheetPicker('le');

// 천체 설명 카드 설정(설정 화면·학생용 링크 편집에서 함께 씀)
const STUDY_HINTS = {
  off: '천체 칸에 멈춰도 설명 카드를 띄우지 않아요.',
  instant: '설명 카드가 뜨고, 학생이 바로 닫을 수 있어요.',
  timed: '정한 시간이 지나야 닫기 버튼이 켜져요. 그동안 설명을 읽게 돼요.',
  quiz: `설명 아래의 확인 문제를 ${ECONOMY.quizSeconds}초 안에 맞혀야 그 칸의 땅을 사거나 건물을 지을 수 있어요. 2번 연속 틀리거나 시간이 지나면 코인 ${STUDY_FINE.min}∼${STUDY_FINE.max}C를 무작위로 잃고(우주 탐사 기금으로), 정답을 확인한 뒤 닫아요.`,
};
function setStudyForm(prefix, st) {
  const v = normalizeStudy(st);
  setSeg(`${prefix}-study`, v.mode);
  setSeg(`${prefix}-study-sec`, String(v.seconds));
  $(`${prefix}-study-once`).checked = v.once;
  updateStudyForm(prefix);
}
function getStudyForm(prefix) {
  return normalizeStudy({
    mode: segValue(`${prefix}-study`),
    seconds: Number(segValue(`${prefix}-study-sec`)),
    once: $(`${prefix}-study-once`).checked,
  });
}
function updateStudyForm(prefix) {
  const mode = segValue(`${prefix}-study`) || 'instant';
  $(`${prefix}-study-sec-row`).hidden = mode !== 'timed';
  $(`${prefix}-study-once-row`).hidden = mode === 'off';
  $(`${prefix}-study-hint`).textContent = `${STUDY_HINTS[mode]}${mode !== 'off' ? ' 컴퓨터 플레이어에게는 뜨지 않고, 다른 학생 화면에도 함께 보여요.' : ''}`;
}
for (const prefix of ['set', 'le']) $(`${prefix}-study`).addEventListener('change', () => updateStudyForm(prefix));

function saveSettingsForm() {
  Object.assign(settings, setPicker.value());
  settings.study = getStudyForm('set');
  settings.rounds = Number(segValue('set-rounds') || settings.rounds);
  settings.negotiation = $('set-negotiation').checked;
  saveSettings();
}
$('set-close').onclick = () => {
  saveSettingsForm();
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

// 방 설정. 학생용 링크로 만든 방(locked)은 라운드 수·협상 퀴즈를 바꿀 수 없다.
// csvUrl(문제)도 방에 적어 두어 방장이 바뀌어도 같은 문제를 쓴다
function lobbySettings() {
  const st = (room && room.meta && room.meta.settings) || {};
  const locked = !!st.locked;
  const out = {
    rounds: locked ? st.rounds : Number(segValue('lobby-rounds') || cfg().rounds),
    negotiation: locked ? st.negotiation !== false : $('lobby-negotiation').checked,
    fillAI: $('lobby-fill-ai').checked,
    aiLevel: segValue('lobby-ai-level') || 'normal',
  };
  if (locked) out.locked = true;
  if (st.csvUrl) out.csvUrl = st.csvUrl;
  if (st.sheetGid) out.sheetGid = st.sheetGid;
  out.study = normalizeStudy(st.study);
  return out;
}

// 방에 적힌 문제 출처 { csvUrl, sheetGid }
function roomSource() {
  const st = (room && room.meta && room.meta.settings) || {};
  return { csvUrl: st.csvUrl || '', sheetGid: st.sheetGid || '' };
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
  if (!(await checkLinkBeforePlay('online'))) { $('create-go').disabled = false; return; }
  try {
    const c = cfg();
    const st = { rounds: c.rounds, negotiation: c.negotiation, fillAI: false, aiLevel: 'normal', study: c.study };
    if (link) st.locked = true;
    if (c.csvUrl) st.csvUrl = c.csvUrl;
    if (c.csvUrl && c.sheetGid) st.sheetGid = c.sheetGid;
    const r = await createRoom(name, st);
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
  if (!(await checkLinkBeforePlay('online'))) { $('join-go').disabled = false; return; }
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
  const locked = !!st.locked;
  $('lobby-host-opts').querySelectorAll('button, input').forEach((el) => { el.disabled = !host; });
  $('lobby-lock').hidden = !locked;
  $('lobby-study').textContent = `📖 ${describeStudy(st.study)}${st.csvUrl ? ' · 문제: 구글 시트' : ''}`;
  if (locked) {
    $('lobby-rounds').querySelectorAll('button').forEach((el) => { el.disabled = true; });
    $('lobby-negotiation').disabled = true;
  }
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
  const questions = await getQuestions(st);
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
  session = new HostSession(room, players, { rounds: st.rounds, negotiation: st.negotiation, study: st.study }, questions, null, pidMap[room.uid]);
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
  const questions = await getQuestions(roomSource());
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

// ───────────────────────── 학생 화면(학생용 링크) ─────────────────────────

function renderTitleMode() {
  const info = $('link-info');
  const btn = (to) => document.querySelector(`#screen-title [data-go="${to}"]`);
  if (!studentMode) { info.hidden = true; return; }
  const ok = linkState === 'ok' && link;
  btn('solo').hidden = !(ok && link.settings.solo);
  btn('create').hidden = !(ok && link.settings.online);
  btn('join').hidden = !(ok && link.settings.online);
  btn('settings').hidden = true;
  info.hidden = false;
  if (linkState === 'loading') {
    info.innerHTML = '선생님 설정을 불러오는 중…';
  } else if (ok) {
    const st = link.settings;
    info.innerHTML = `📋 <b>${esc(link.name || '학생용 링크')}</b><br><span class="sub">${st.rounds}라운드 · ${st.csvUrl ? '선생님이 고른 문제' : '기본 문제'} · 통행료 협상 퀴즈 ${st.negotiation ? '켬' : '끔'} · ${esc(describeStudy(st.study))}</span>`;
  } else if (linkState === 'gone') {
    info.innerHTML = '이 학생용 링크는 없거나 선생님이 지웠어요.<br><span class="sub">선생님께 새 링크를 받아 주세요.</span>';
  } else {
    info.innerHTML = `${esc(linkError)}<br><button class="btn small" id="link-retry">다시 시도</button>`;
    $('link-retry').onclick = () => { linkState = 'loading'; renderTitleMode(); loadLink(); };
  }
}

// 선생님 링크 설정을 (다시) 불러온다
async function loadLink() {
  if (!isValidLinkId(LINK_ID)) {
    link = null; linkState = 'gone';
  } else {
    try {
      const l = await fetchLink(LINK_ID);
      if (l) { link = l; linkState = 'ok'; } else { link = null; linkState = 'gone'; forgetLink(LINK_ID); }
    } catch (e) {
      // 인터넷이 잠깐 불안정하면 지난번에 받은 설정으로 한다
      const c = link || cachedLink(LINK_ID);
      if (c) { link = c; linkState = 'ok'; } else { link = null; linkState = 'error'; linkError = e.message; }
    }
  }
  applyLight();
  if (currentScreen === 'title') renderTitleMode();
}

// 게임을 시작하기 직전에 링크가 아직 있는지, 그 놀이가 켜져 있는지 확인(선생님이 바꾼 설정도 이때 반영)
async function checkLinkBeforePlay(kind) {
  if (!studentMode) return true;
  await loadLink();
  let msg = '';
  if (linkState === 'gone') msg = '이 학생용 링크는 선생님이 지웠어요.\n선생님께 새 링크를 받아 주세요.';
  else if (linkState !== 'ok') msg = linkError;
  else if (kind === 'solo' && !link.settings.solo) msg = '선생님이 혼자 하기를 꺼 두었어요.';
  else if (kind === 'online' && !link.settings.online) msg = '선생님이 온라인 방을 꺼 두었어요.';
  if (!msg) return true;
  await showModal(msg);
  go('title');
  return false;
}

// ───────────────────────── 학생용 링크 관리(선생님) ─────────────────────────

let teacherLinks = [];
let editingLink = null; // null이면 새로 만들기

function renderKey() {
  const k = teacher.key();
  $('link-key').textContent = k ? formatKey(k) : '(첫 링크를 만들면 생겨요)';
  $('link-key-copy').disabled = !k;
}

async function refreshLinkList(highlight) {
  renderKey();
  if (!hasFirebaseConfig()) {
    $('link-new').disabled = true;
    $('link-status').textContent = 'Firebase 설정을 먼저 해야 학생용 링크를 만들 수 있어요 (README 1∼5단계).';
    $('link-list').innerHTML = '';
    return;
  }
  $('link-new').disabled = false;
  if (!teacher.key()) {
    teacherLinks = [];
    $('link-status').textContent = '';
    renderLinkList();
    return;
  }
  $('link-status').textContent = '목록을 불러오는 중…';
  try {
    teacherLinks = await teacher.list();
    $('link-status').textContent = '';
  } catch (e) {
    $('link-status').textContent = `❌ ${e.message}`;
  }
  renderLinkList(highlight);
}

function renderLinkList(highlight) {
  const box = $('link-list');
  if (!teacherLinks.length) {
    box.innerHTML = '<li class="empty">아직 만든 학생용 링크가 없어요.</li>';
    return;
  }
  box.innerHTML = teacherLinks.map((l) => `
    <li class="link-item${l.id === highlight ? ' new' : ''}" data-id="${esc(l.id)}">
      <div class="li-head"><b>${esc(l.name || '이름 없음')}</b><span class="muted">${esc(describeLink(l.settings))}</span></div>
      <div class="li-url"><input readonly value="${esc(studentUrl(l.id))}" aria-label="학생용 링크 주소"></div>
      <div class="li-btns">
        <button class="btn small" data-act="copy">📋 링크 복사</button>
        <button class="btn small" data-act="open">↗ 학생 화면 열어 보기</button>
        <button class="btn small" data-act="edit">✏️ 설정 수정</button>
        <button class="btn small danger" data-act="del">🗑️ 삭제</button>
      </div>
    </li>`).join('');
  box.querySelectorAll('.li-url input').forEach((inp) => { inp.onfocus = () => inp.select(); });
}

$('link-list').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const id = b.closest('[data-id]').dataset.id;
  const l = teacherLinks.find((x) => x.id === id);
  if (!l) return;
  sfx.click();
  const act = b.dataset.act;
  if (act === 'copy') copyText(studentUrl(id), `'${l.name}' 링크를 복사했어요`);
  else if (act === 'open') window.open(studentUrl(id), '_blank', 'noopener');
  else if (act === 'edit') openLinkEditor(l);
  else if (act === 'del') {
    const yes = await confirmModal(`'${l.name}' 링크를 삭제할까요?\n\n삭제하면 이 링크로는 학생이 새 게임을 시작할 수 없어요. 되돌릴 수 없어요.`, '삭제');
    if (!yes) return;
    $('link-status').textContent = '삭제하는 중…';
    try {
      await teacher.remove(id);
      hud.toast(`'${l.name}' 링크를 삭제했어요`);
      await refreshLinkList();
    } catch (err) {
      $('link-status').textContent = `❌ ${err.message}`;
    }
  }
});

function openLinkEditor(l) {
  editingLink = l ? l.id : null;
  const s = l ? l.settings : normalizeLinkSettings({
    csvUrl: settings.csvUrl, sheetGid: settings.sheetGid, sheetName: settings.sheetName, study: settings.study,
    rounds: settings.rounds, negotiation: settings.negotiation, light: false, solo: true, online: true,
  });
  $('le-title').textContent = l ? '학생용 링크 설정 수정' : '학생용 링크 만들기';
  $('le-name').value = l ? l.name : `학생용 링크 ${teacherLinks.length + 1}`;
  lePicker.set(s.csvUrl, s.sheetGid, s.sheetName);
  setStudyForm('le', s.study);
  setSeg('le-rounds', String(s.rounds));
  $('le-negotiation').checked = s.negotiation;
  $('le-solo').checked = s.solo;
  $('le-online').checked = s.online;
  $('le-light').checked = s.light;
  $('le-save').textContent = l ? '저장' : '링크 만들기';
  $('le-hint').textContent = l
    ? '저장하면 학생이 다음 게임을 시작할 때부터 바뀐 설정이 적용돼요. 링크 주소는 그대로예요.'
    : '위 설정 화면에서 정한 값으로 채워 두었어요. 링크마다 따로 바꿀 수 있어요.';
  $('le-error').textContent = '';
  $('link-editor').hidden = false;
  $('le-name').focus();
  $('le-name').select();
}

$('link-new').onclick = () => {
  sfx.click();
  saveSettingsForm(); // 지금 설정을 먼저 저장하고, 그 값으로 링크를 채운다
  openLinkEditor(null);
};
$('le-cancel').onclick = () => { $('link-editor').hidden = true; };
$('le-save').onclick = async () => {
  const name = $('le-name').value.trim().replace(/\s+/g, ' ').slice(0, 20);
  const s = {
    ...lePicker.value(),
    study: getStudyForm('le'),
    rounds: Number(segValue('le-rounds') || 12),
    negotiation: $('le-negotiation').checked,
    solo: $('le-solo').checked,
    online: $('le-online').checked,
    light: $('le-light').checked,
  };
  if (!name) { $('le-error').textContent = '링크 이름을 입력해 주세요 (예: 1학년 3반)'; return; }
  if (!s.solo && !s.online) { $('le-error').textContent = '혼자 하기와 온라인 방 중 하나는 켜 주세요'; return; }
  $('le-save').disabled = true;
  $('le-error').textContent = '저장하는 중…';
  try {
    let id = editingLink;
    if (id) {
      await teacher.save(id, name, s);
      hud.toast(`'${name}' 링크 설정을 저장했어요`);
    } else {
      id = await teacher.create(name, s);
      copyText(studentUrl(id), '학생용 링크를 만들고 복사했어요. 학생들에게 붙여 넣어 나눠 주세요');
    }
    $('le-error').textContent = '';
    $('link-editor').hidden = true;
    await refreshLinkList(id);
  } catch (e) {
    $('le-error').textContent = e.message;
  } finally {
    $('le-save').disabled = false;
  }
};

$('link-key-copy').onclick = () => { const k = teacher.key(); if (k) copyText(formatKey(k), '관리 코드를 복사했어요'); };
$('link-key-load').onclick = async () => {
  const v = $('link-key-input').value;
  const cur = teacher.key();
  $('link-key-status').textContent = '';
  if (cur && cleanKey(v) === cur) { $('link-key-status').textContent = '이미 이 관리 코드를 쓰고 있어요.'; return; }
  if (cur && teacherLinks.length) {
    const yes = await confirmModal('이 컴퓨터의 관리 코드를 바꿀까요?\n\n지금 목록의 링크는 학생들이 계속 쓸 수 있지만, 이 컴퓨터에서 다시 관리하려면 지금 관리 코드가 필요해요. 바꾸기 전에 지금 관리 코드를 적어 두세요.', '바꾸기');
    if (!yes) return;
  }
  $('link-key-status').textContent = '확인하는 중…';
  try {
    await teacher.useKey(v);
    $('link-key-input').value = '';
    $('link-key-status').textContent = '✅ 관리 코드를 불러왔어요.';
    await refreshLinkList();
  } catch (e) {
    $('link-key-status').textContent = `❌ ${e.message}`;
  }
};

// ───────────────────────── 시작 ─────────────────────────

go('title');
if (studentMode) loadLink();
window.addEventListener('beforeunload', () => { if (room) room.leave(); });

// 개발용: 콘솔에서 상태 보기
window.__sbm = { board, hud, presenter, anim, teacher, get session() { return session; }, get link() { return link; } };
