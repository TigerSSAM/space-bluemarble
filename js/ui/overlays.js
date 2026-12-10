// 퀴즈 창, 미션 카드, 카드 뒤집기, 별자리, 일식·월식, 룰렛
import { ECONOMY, MOON_PHASES } from '../data/board.js';
import { findMissionCard, findEventCard, ZODIAC, ZODIAC_SHAPES } from '../data/cards.js';
import { sfx } from '../audio/sfx.js';
import { anim } from '../three/anim.js';
import { esc } from './hud.js';
import { planetTexture } from '../three/textures.js';
import { STUDY } from '../data/study.js';

const $ = (id) => document.getElementById(id);
// 연출을 건너뛰는 중(탭이 가려졌을 때 포함)에는 바로 끝낸다.
// 가려진 탭에서는 setTimeout(0)도 1초씩 늦어져, 방장 탭이 가려지면 게임 전체가 늦어지기 때문
const sleep = (ms) => (anim.skipping ? Promise.resolve() : new Promise((r) => setTimeout(r, ms)));

// 건너뛸 수 있는 기다림(클릭하면 끝)
function skippableWait(ms, el) {
  return new Promise((resolve) => {
    let done = false;
    const end = () => { if (done) return; done = true; el && el.removeEventListener('click', end); resolve(); };
    if (anim.skipping) { end(); return; }
    if (el) el.addEventListener('click', end);
    setTimeout(end, ms / anim.speed);
  });
}

export const KIND_NAMES = {
  mission: '미션 카드', observatory: '별자리 관측소', jail: '통신 두절 탈출 퀴즈',
  toll: '통행료 협상 퀴즈', corona: '코로나 관측 찬스', mars: '화성 물의 흔적',
};

// ───────────────────────── 천체 설명 카드 ─────────────────────────

// 천체 그림: 표면 무늬를 둥글게 오려 그늘을 넣는다
function drawPlanet(canvas, key) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const r = w / 2 - 4;
  ctx.clearRect(0, 0, w, w);
  if (key === 'comet') {
    ctx.font = `${Math.round(w * 0.7)}px serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('☄️', w / 2, w / 2 + 4);
    return;
  }
  const src = planetTexture(key).image;
  ctx.save();
  ctx.beginPath();
  ctx.arc(w / 2, w / 2, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(src, src.width * 0.25, 0, src.width * 0.5, src.height, w / 2 - r, w / 2 - r, r * 2, r * 2);
  const g = ctx.createRadialGradient(w * 0.36, w * 0.34, r * 0.1, w / 2, w / 2, r);
  g.addColorStop(0, 'rgba(255,255,255,0.18)');
  g.addColorStop(0.55, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,20,0.65)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, w);
  ctx.restore();
  if (key === 'saturn') {
    ctx.strokeStyle = 'rgba(230,210,160,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(w / 2, w / 2, r * 1.0, r * 0.28, -0.35, 0, Math.PI * 2);
    ctx.stroke();
  }
}

export class StudyView {
  constructor() {
    this.onClose = null;   // () => void
    this.onAnswer = null;  // (choice) => void
    this.key = null;
    this.readyAt = 0;
    this.timer = null;
    this.mine = false;
    this.pend = null;
    this.busy = false;
    $('study-close').onclick = () => this.close();
    document.addEventListener('keydown', (e) => {
      if ($('study').hidden) return;
      if (['1', '2', '3', '4'].includes(e.key)) { e.preventDefault(); this.pick(Number(e.key) - 1); }
      if ((e.key === 'Enter' || e.key === 'Escape') && !$('study-close').hidden && !$('study-close').disabled) {
        e.preventDefault();
        this.close();
      }
    });
  }

  get open() {
    return !$('study').hidden;
  }

  // pend: 상태의 천체 설명 단계(s.pending), who: 도착한 사람 이름, mine: 내가 닫을 수 있는지
  show(pend, { who, mine, key }) {
    const info = STUDY[pend.tile];
    if (!info) return;
    if (this.key !== key) {
      this.key = key;
      this.readyAt = performance.now() + (pend.mode === 'timed' ? pend.seconds * 1000 : 0);
      drawPlanet($('study-planet'), info.key);
      $('study-kind').textContent = `${info.kind}${info.page ? ` · 📖 교과서 ${info.page}쪽` : ''}`;
      $('study-name').textContent = info.name;
      $('study-facts').innerHTML = info.facts.map((f) => `<li>${esc(f)}</li>`).join('');
      $('study-msg').textContent = '';
      $('study-msg').className = 'study-msg';
      $('study').hidden = false;
    }
    $('study-who').textContent = `${who}${mine ? ' (내 차례)' : ''} 도착`;
    this.pend = pend;
    this.mine = mine;
    this.who = who;
    this.busy = false;
    this.renderQuiz(pend, info);
    this.updateClose();
    clearInterval(this.timer);
    if (pend.mode === 'timed' && performance.now() < this.readyAt) {
      this.timer = setInterval(() => this.updateClose(), 250);
    }
  }

  renderQuiz(pend, info) {
    const box = $('study-quiz');
    if (pend.mode !== 'quiz') { box.hidden = true; return; }
    box.hidden = false;
    const q = info.questions[pend.qi] || info.questions[0];
    $('study-q').textContent = q.q;
    const answer = pend.order.indexOf(0);
    const list = $('study-choices');
    list.innerHTML = '';
    pend.order.forEach((src, i) => {
      const b = document.createElement('button');
      b.className = 'choice';
      b.innerHTML = `<span class="key">${i + 1}</span><span>${esc(q.choices[src])}</span>`;
      const tried = pend.tries.includes(i);
      if (tried) b.classList.add('wrong');
      if (pend.done && i === answer) b.classList.add('correct');
      b.disabled = !this.mine || tried || !!pend.done;
      b.onclick = () => this.pick(i);
      list.appendChild(b);
    });
    const msg = $('study-msg');
    const land = pend.tile !== 0; // 지구 기지(0번)는 땅이 아니다
    if (pend.done === 'fail') {
      msg.className = 'study-msg no';
      msg.textContent = `❌ ${pend.timeout ? `${ECONOMY.quizSeconds}초가 지나` : '2번 연속 틀려서'} ${pend.fine || 0}C를 잃었어요.${land ? ' 이번에는 이 땅을 사거나 지을 수 없어요.' : ''} 정답을 확인하고 닫으세요.`;
    } else if (pend.misses === 1) {
      msg.className = 'study-msg no';
      msg.textContent = this.mine ? '❌ 틀렸어요! 설명을 다시 읽고 한 번 더 골라 보세요. (또 틀리면 코인을 잃어요)' : '❌ 틀렸어요! 한 번 더 도전 중…';
    } else {
      msg.className = 'study-msg';
      msg.textContent = this.mine
        ? `설명을 읽고 ${ECONOMY.quizSeconds}초 안에 확인 문제를 맞혀요${land ? '. 맞혀야 이 땅을 사거나 지을 수 있어요' : ''} (1∼4 키)`
        : `${this.who}이(가) 확인 문제를 푸는 중…`;
    }
  }

  updateClose() {
    const btn = $('study-close');
    const p = this.pend;
    if (!p) return;
    if (!this.mine) {
      btn.hidden = true;
      if (p.mode !== 'quiz') {
        $('study-msg').className = 'study-msg';
        $('study-msg').textContent = `${this.who}이(가) 읽는 중…`;
      }
      return;
    }
    if (p.mode === 'quiz') {
      btn.hidden = p.done !== 'fail';
      btn.disabled = false;
      btn.textContent = '닫기';
      return;
    }
    btn.hidden = false;
    const left = Math.ceil((this.readyAt - performance.now()) / 1000);
    if (left > 0) {
      btn.disabled = true;
      btn.textContent = `${left}초 뒤에 닫을 수 있어요`;
    } else {
      btn.disabled = false;
      btn.textContent = '다 읽었어요 · 닫기';
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  pick(i) {
    const p = this.pend;
    if (!this.mine || this.busy || !p || p.mode !== 'quiz' || p.done || p.tries.includes(i)) return;
    this.busy = true;
    const btns = [...$('study-choices').children];
    btns.forEach((b, k) => { b.disabled = true; if (k === i) b.classList.add('picked'); });
    sfx.click();
    if (this.onAnswer) this.onAnswer(i);
  }

  close() {
    const btn = $('study-close');
    if (!this.mine || this.busy || btn.hidden || btn.disabled) return;
    this.busy = true;
    btn.disabled = true;
    if (this.onClose) this.onClose();
  }

  // 답을 맞혔는지 보여 준다(사건 'studyResult')
  result(ev) {
    const btns = [...$('study-choices').children];
    const b = btns[ev.choice];
    const msg = $('study-msg');
    if (ev.correct) {
      if (b) { b.classList.remove('picked'); b.classList.add('correct'); }
      btns.forEach((x) => { x.disabled = true; });
      msg.className = 'study-msg ok';
      msg.textContent = '⭕ 정답! 잘 읽었어요';
    } else if (b) {
      b.classList.remove('picked');
      b.classList.add('wrong');
    }
  }

  hide() {
    clearInterval(this.timer);
    this.timer = null;
    this.key = null;
    this.pend = null;
    this.busy = false;
    $('study').hidden = true;
  }
}

// ───────────────────────── 퀴즈 창 ─────────────────────────

export class QuizView {
  constructor() {
    this.onAnswer = null;  // (choice) => void
    this.onBuzz = null;
    this.onContinue = null;
    this.timer = null;
    this.icTimer = null;
    this.quiz = null;
    this.interactive = false;
    document.addEventListener('keydown', (e) => {
      if ($('quiz').hidden) return;
      if (['1', '2', '3', '4'].includes(e.key) && this.interactive) {
        e.preventDefault();
        this.pick(Number(e.key) - 1);
      }
      if (e.code === 'Space' && !$('quiz-intercept').hidden && !$('quiz-buzz').disabled) {
        e.preventDefault();
        $('quiz-buzz').click();
      }
      if ((e.key === 'Enter' || e.code === 'Space') && !$('quiz-reveal').hidden && this.onContinue) {
        e.preventDefault();
        this.onContinue();
      }
    });
    $('quiz-buzz').onclick = () => { if (this.onBuzz) { $('quiz-buzz').disabled = true; this.onBuzz(); } };
    $('quiz-reveal').onclick = () => { if (this.onContinue) this.onContinue(); };
  }

  // quiz: 공개 퀴즈 정보, who: 표시할 이름, interactive: 내가 답할 수 있는지
  open(quiz, { who, interactive, tierCard = false } = {}) {
    this.quiz = quiz;
    $('quiz').hidden = false;
    $('quiz').classList.toggle('with-card', tierCard);
    const stars = quiz.kind === 'mission' ? '' : '★'.repeat(quiz.level || 0);
    $('quiz-kind').textContent = KIND_NAMES[quiz.kind] || '퀴즈';
    $('quiz-stars').textContent = stars ? `난이도 ${stars}` : '';
    $('quiz-who').textContent = who || '';
    $('quiz-q').textContent = quiz.text;
    $('quiz-intercept').hidden = true;
    $('quiz-reveal').hidden = true;
    $('quiz-foot').textContent = interactive ? '보기를 클릭하거나 1∼4 키를 누르세요' : '';
    this.renderChoices(quiz.choices, interactive);
    this.startTimer(ECONOMY.quizSeconds);
  }

  renderChoices(choices, interactive) {
    this.interactive = interactive;
    const box = $('quiz-choices');
    box.innerHTML = '';
    choices.forEach((c, i) => {
      const b = document.createElement('button');
      b.className = 'choice';
      b.innerHTML = `<span class="key">${i + 1}</span><span>${esc(c)}</span>`;
      b.disabled = !interactive;
      b.onclick = () => this.pick(i);
      box.appendChild(b);
    });
  }

  pick(i) {
    if (!this.interactive) return;
    this.interactive = false;
    const btns = [...$('quiz-choices').children];
    btns.forEach((b, k) => { b.disabled = true; if (k === i) b.classList.add('picked'); });
    $('quiz-foot').textContent = '답을 보냈어요';
    sfx.click();
    if (this.onAnswer) this.onAnswer(i);
  }

  setWho(text) {
    $('quiz-who').textContent = text;
  }

  setFoot(text) {
    $('quiz-foot').textContent = text;
  }

  startTimer(sec) {
    this.stopTimer();
    const total = sec;
    const start = performance.now();
    const box = document.querySelector('.quiz-box');
    box.classList.remove('warn');
    let lastSec = -1;
    const tick = () => {
      const left = Math.max(0, total - (performance.now() - start) / 1000);
      $('quiz-bar').style.width = `${(left / total) * 100}%`;
      const s = Math.ceil(left);
      $('quiz-sec').textContent = `${s}초`;
      if (left <= ECONOMY.quizWarnSeconds && left > 0) {
        box.classList.add('warn');
        if (s !== lastSec) sfx.tick();
      }
      lastSec = s;
      if (left <= 0) { this.stopTimer(); return; }
    };
    tick();
    this.timer = setInterval(tick, 200);
  }

  stopTimer() {
    clearInterval(this.timer);
    this.timer = null;
    const box = document.querySelector('.quiz-box');
    if (box) box.classList.remove('warn');
  }

  // 오답 → 가로채기 5초
  openIntercept(canBuzz) {
    this.stopTimer();
    $('quiz-bar').style.width = '0%';
    $('quiz-sec').textContent = '';
    const box = $('quiz-intercept');
    box.hidden = false;
    $('quiz-buzz').disabled = !canBuzz;
    $('quiz-buzz').hidden = !canBuzz;
    let left = ECONOMY.interceptSeconds;
    $('quiz-ic-sec').textContent = left;
    clearInterval(this.icTimer);
    this.icTimer = setInterval(() => {
      left -= 1;
      $('quiz-ic-sec').textContent = Math.max(0, left);
      if (left <= 0) clearInterval(this.icTimer);
    }, 1000);
  }

  closeIntercept() {
    clearInterval(this.icTimer);
    $('quiz-intercept').hidden = true;
  }

  // 정답, 해설, 교과서 쪽
  reveal(r, { resultText, canContinue }) {
    this.stopTimer();
    this.closeIntercept();
    this.interactive = false;
    const btns = [...$('quiz-choices').children];
    btns.forEach((b, k) => {
      b.disabled = true;
      if (k === r.answer) b.classList.add('correct');
      else if (k === r.chosen) b.classList.add('wrong');
    });
    const box = $('quiz-reveal');
    box.innerHTML = `
      <div class="res ${r.correct === false ? 'no' : 'ok'}">${resultText}</div>
      <div><b>정답:</b> ${esc(r.choices[r.answer])}</div>
      ${r.explain ? `<div><b>해설:</b> ${esc(r.explain)}</div>` : ''}
      ${r.page ? `<div class="page">📖 교과서 ${esc(r.page)}쪽</div>` : ''}`;
    box.hidden = false;
    $('quiz-foot').textContent = canContinue ? '클릭하면 바로 넘어가요 (4초 뒤 자동)' : '4초 뒤 넘어가요';
  }

  close() {
    this.stopTimer();
    this.closeIntercept();
    $('quiz').hidden = true;
    this.quiz = null;
    this.onAnswer = null;
    this.onBuzz = null;
    this.onContinue = null;
  }
}

// ───────────────────────── 미션 카드 ─────────────────────────

export class MissionView {
  constructor() {
    this.onPick = null;
  }

  // 똑같이 생긴 잠긴 카드 3장이 떠오른다(1장은 불이익 카드)
  show(choosing) {
    const box = $('mission-cards');
    box.innerHTML = '';
    for (const slot of [0, 1, 2]) {
      const el = document.createElement('div');
      el.className = 'mcard';
      el.dataset.slot = slot;
      el.innerHTML = `
        <div class="face back"><div class="lock">🔒</div><div class="qmark">?</div><div class="label">미션 카드 ${slot + 1}</div></div>
        <div class="face front"></div>`;
      el.onclick = () => {
        if (!$('mission').classList.contains('choosing') || !this.onPick) return;
        const f = this.onPick;
        this.onPick = null;
        f(slot);
      };
      box.appendChild(el);
    }
    $('mission').hidden = false;
    $('mission').classList.toggle('choosing', !!choosing);
    $('mission').querySelector('.mission-title').textContent = choosing
      ? '미션 카드 — 3장 중 1장을 고르세요 (1장은 불이익 카드!)'
      : '미션 카드 — 고르는 중…';
    sfx.mission();
  }

  // 고른 카드가 가운데로 커진다. 고르지 않은 카드 중 불이익 카드가 있었으면 잠깐 뒤집어 보여 준다
  async choose(slot, trapSlot) {
    if ($('mission').hidden) this.show(false);
    $('mission').classList.remove('choosing');
    let peek = null;
    for (const el of $('mission-cards').children) {
      const i = Number(el.dataset.slot);
      if (i === slot) el.classList.add('chosen');
      else if (i === trapSlot) {
        peek = el;
        const front = el.querySelector('.front');
        front.classList.add('trap');
        front.innerHTML = '<div class="trap-ic">⚠️</div><div class="card-name">불이익 카드</div><div class="card-text">여기 있었어요!</div>';
        el.classList.add('peek');
      } else el.classList.add('gone');
    }
    await sleep(peek ? 1100 : 450);
    if (peek) { peek.classList.add('gone'); await sleep(300); }
  }

  // 고른 카드가 불이익 카드: 뒤집혀 빨갛게 보인다
  async trap(key) {
    const el = this.chosenEl();
    const card = findMissionCard(key);
    if (el && card) {
      const front = el.querySelector('.front');
      front.classList.add('trap');
      front.innerHTML = `<div class="trap-ic">⚠️</div><div class="card-name">${esc(card.name)}</div><div class="card-text">${esc(card.text)}</div><div class="card-use">불이익 카드</div>`;
      el.classList.add('flipped');
    }
    await sleep(2200);
    this.hide();
  }

  chosenEl() {
    return $('mission-cards').querySelector('.mcard.chosen');
  }

  // 오답: 자물쇠가 흔들림
  shake() {
    const el = this.chosenEl();
    if (!el) return;
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
  }

  // 정답: 자물쇠가 깨져 조각이 흩어지고, 카드가 뒤집히며 빛이 터진다
  async unlock(key) {
    const el = this.chosenEl();
    if (!el) return;
    const card = findMissionCard(key);
    const front = el.querySelector('.front');
    front.innerHTML = `<div class="card-name">${esc(card.name)}</div><div class="card-text">${esc(card.text)}</div><div class="card-use">${card.use === 'keep' ? `보관 · ${esc(card.when)}` : '바로 사용'}</div>`;
    const lock = el.querySelector('.lock');
    const r = lock.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    lock.style.visibility = 'hidden';
    for (let i = 0; i < 14; i++) {
      const s = document.createElement('div');
      s.className = 'shard';
      s.style.left = `${cx}px`;
      s.style.top = `${cy}px`;
      document.body.appendChild(s);
      const a = Math.random() * Math.PI * 2;
      const d = 80 + Math.random() * 120;
      s.animate([
        { transform: 'translate(-50%,-50%) rotate(0deg)', opacity: 1 },
        { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) rotate(${Math.random() * 720}deg)`, opacity: 0 },
      ], { duration: 700, easing: 'cubic-bezier(.2,.8,.2,1)' }).onfinish = () => s.remove();
    }
    await sleep(250);
    el.classList.add('flipped');
    sfx.flip();
    await sleep(350);
    const b = document.createElement('div');
    b.className = 'burst';
    const rr = el.getBoundingClientRect();
    b.style.left = `${rr.left + rr.width / 2}px`;
    b.style.top = `${rr.top + rr.height / 2}px`;
    document.body.appendChild(b);
    setTimeout(() => b.remove(), 800);
  }

  hide() {
    $('mission').hidden = true;
    $('mission-cards').innerHTML = '';
    this.onPick = null;
  }
}

// ───────────────────────── 카드 뒤집기 ─────────────────────────

const EVENT_ICONS = {
  flare: '💥', solarWind: '🌬️', polarRoute: '✈️', blackout: '🔌', magStorm: '🧲', aurora: '🌌',
  supply: '📦', cometApproach: '☄️', danuriContact: '🛰️', plutoComplaint: '🥲',
};

export async function showEventCard(key, active) {
  const c = findEventCard(key);
  const flip = document.querySelector('#cardshow .flip');
  flip.classList.remove('on');
  document.querySelector('#cardshow .flip-back').textContent = '🌌';
  document.querySelector('#cardshow .flip-front').innerHTML = `
    <div class="ic">${EVENT_ICONS[key] || '🌠'}</div>
    <div class="nm">${esc(c.name)}</div>
    <div class="tx">${esc(c.text)}</div>
    ${c.link ? `<div class="lk">📖 ${esc(c.link)}</div>` : ''}
    ${active && ['flare', 'polarRoute', 'magStorm', 'cometApproach', 'danuriContact', 'plutoComplaint'].indexOf(key) < 0 ? '<div class="ac">☀️ 태양 활동 활발: 효과 2배!</div>' : ''}`;
  $('cardshow').hidden = false;
  await sleep(anim.skipping ? 0 : 250);
  flip.classList.add('on');
  sfx.flip();
  await skippableWait(2300, $('cardshow'));
}

export async function showMissionCardResult(key, who) {
  const c = findMissionCard(key);
  const flip = document.querySelector('#cardshow .flip');
  flip.classList.add('on');
  document.querySelector('#cardshow .flip-front').innerHTML = `
    <div class="ic">🃏</div>
    <div class="nm">${esc(c.name)}</div>
    <div class="tx">${esc(c.text)}</div>
    <div class="lk">${esc(who)} · ${c.use === 'keep' ? `보관 카드 (${esc(c.when)})` : '바로 사용'}</div>`;
  $('cardshow').hidden = false;
  await skippableWait(1800, $('cardshow'));
  hideCardShow();
}

export function hideCardShow() {
  $('cardshow').hidden = true;
  document.querySelector('#cardshow .flip').classList.remove('on');
}

// 별자리 카드: 별이 하나씩 켜지며 별자리 선이 그려진다
export async function showZodiac(idx, who) {
  const shape = ZODIAC_SHAPES[idx];
  const flip = document.querySelector('#cardshow .flip');
  flip.classList.add('on');
  const stars = shape.stars.map(([x, y], i) => `<circle class="zstar" id="zs${i}" cx="${x * 2.2}" cy="${y * 1.8}" r="4"/>`).join('');
  const lines = shape.lines.map(([a, b], i) => {
    const [x1, y1] = shape.stars[a];
    const [x2, y2] = shape.stars[b];
    return `<line class="zline" id="zl${i}" x1="${x1 * 2.2}" y1="${y1 * 1.8}" x2="${x2 * 2.2}" y2="${y2 * 1.8}"/>`;
  }).join('');
  document.querySelector('#cardshow .flip-front').innerHTML = `
    <div class="nm">✨ ${esc(ZODIAC[idx])}</div>
    <svg viewBox="0 0 220 180">${lines}${stars}</svg>
    <div class="tx">황도 12궁 별자리 카드</div>
    <div class="lk">${esc(who)} · 1장 = 통행료 1회 면제, 서로 다른 3장 = +300C</div>`;
  $('cardshow').hidden = false;
  const fast = anim.skipping;
  for (let i = 0; i < shape.stars.length; i++) {
    const el = document.getElementById(`zs${i}`);
    if (el) el.classList.add('on');
    sfx.starTwinkle(i);
    if (!fast) await sleep(170);
  }
  for (let i = 0; i < shape.lines.length; i++) {
    const el = document.getElementById(`zl${i}`);
    if (el) el.classList.add('on');
    if (!fast) await sleep(120);
  }
  await skippableWait(1600, $('cardshow'));
  hideCardShow();
}

// ───────────────────────── 룰렛·동전 ─────────────────────────

export async function showRoulette(title, final, resultText, faces) {
  $('roulette').hidden = false;
  $('roulette-title').textContent = title;
  $('roulette-result').textContent = '';
  const face = $('roulette-face');
  const list = faces || ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
  sfx.roulette();
  if (!anim.skipping) {
    for (let i = 0; i < 12; i++) {
      face.textContent = list[Math.floor(Math.random() * list.length)];
      await sleep(50 + i * 12);
    }
  }
  face.textContent = typeof final === 'number' ? `${['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'][final - 1]} ${final}` : final;
  $('roulette-result').textContent = resultText;
  await sleep(anim.skipping ? 0 : 1300 / anim.speed);
  $('roulette').hidden = true;
}

// ───────────────────────── 일식·월식 ─────────────────────────

// 일식: 달이 태양을 오른쪽부터 가리고, 끝날 때도 오른쪽부터 다시 보인다
// 월식: 달이 왼쪽부터 어두워지고, 끝날 때도 왼쪽부터 밝아진다
export function playEclipse(kind) {
  return new Promise((resolve) => {
    const box = $('eclipse');
    const cv = $('eclipse-canvas');
    const ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    const cx = W / 2, cy = H / 2 - 10;
    const R = 80;
    box.hidden = false;
    $('eclipse-text').innerHTML = kind === 'solar'
      ? '개기 일식 — 달이 태양을 <b>오른쪽부터</b> 가립니다<br><small>완전히 가려지면 붉은 채층과 진주색 코로나가 보여요</small>'
      : '개기 월식 — 달이 <b>왼쪽부터</b> 어두워집니다<br><small>완전히 가려지면 달이 붉게 보여요</small>';
    sfx.eclipse();
    const dur = (anim.light ? 4200 : 6200) / anim.speed;
    const t0 = performance.now();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      box.hidden = true;
      box.removeEventListener('click', finish);
      resolve();
    };
    box.addEventListener('click', finish);
    const stars = Array.from({ length: 70 }, () => [Math.random() * W, Math.random() * H, Math.random()]);
    const draw = () => {
      if (done) return;
      const t = Math.min(1, (performance.now() - t0) / dur);
      // 0∼0.4 들어감, 0.4∼0.6 완전히 가림, 0.6∼1 빠져나감
      let u;
      if (t < 0.4) u = t / 0.4 * 0.5;
      else if (t < 0.6) u = 0.5;
      else u = 0.5 + (t - 0.6) / 0.4 * 0.5;
      ctx.clearRect(0, 0, W, H);
      if (kind === 'solar') drawSolar(ctx, W, H, cx, cy, R, u, stars);
      else drawLunar(ctx, W, H, cx, cy, R, u, stars);
      if (t >= 1) { setTimeout(finish, 300); return; }
      if (anim.skipping) { finish(); return; }
      requestAnimationFrame(draw);
    };
    if (anim.skipping || document.hidden) { finish(); return; }
    // 탭이 가려져 그리기가 멈춰도 끝나도록 시간으로도 마무리한다
    setTimeout(finish, dur + 1500);
    draw();
  });
}

function drawSolar(ctx, W, H, cx, cy, R, u, stars) {
  // 달 위치: 오른쪽(+) → 왼쪽(-)으로 지나감
  const travel = R * 2.3;
  const mx = cx + travel * (1 - 2 * u);
  const cover = Math.max(0, 1 - Math.abs(mx - cx) / (2 * R));
  const total = Math.abs(mx - cx) < 3;
  ctx.fillStyle = `rgb(${Math.round(20 * (1 - cover))},${Math.round(40 * (1 - cover))},${Math.round(90 * (1 - cover) + 5)})`;
  ctx.fillRect(0, 0, W, H);
  for (const [x, y, b] of stars) {
    ctx.fillStyle = `rgba(255,255,255,${b * cover})`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }
  if (cover > 0.9) {
    // 진주색 코로나
    const g = ctx.createRadialGradient(cx, cy, R * 0.95, cx, cy, R * 2.6);
    const k = (cover - 0.9) / 0.1;
    g.addColorStop(0, `rgba(245,240,255,${0.85 * k})`);
    g.addColorStop(0.35, `rgba(220,225,255,${0.35 * k})`);
    g.addColorStop(1, 'rgba(200,210,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, R * 2.6, 0, Math.PI * 2); ctx.fill();
  }
  // 태양
  const sg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
  sg.addColorStop(0, '#fffbe0'); sg.addColorStop(1, '#ffc23d');
  ctx.fillStyle = sg;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
  if (total || cover > 0.97) {
    // 붉은 채층 테두리
    ctx.strokeStyle = 'rgba(255,60,80,0.95)';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(cx, cy, R + 1, 0, Math.PI * 2); ctx.stroke();
  }
  // 달(검은 원)
  ctx.fillStyle = '#05060a';
  ctx.beginPath(); ctx.arc(mx, cy, R * 1.02, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#c8d2ff';
  ctx.font = 'bold 16px "Malgun Gothic", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(total ? '개기 일식!' : u < 0.5 ? '달이 태양의 오른쪽부터 가리는 중' : '태양의 오른쪽부터 다시 보이는 중', cx, H - 24);
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(200,210,255,0.6)';
  ctx.fillText('왼쪽', 16, cy);
  ctx.textAlign = 'right';
  ctx.fillText('오른쪽', W - 16, cy);
}

function drawLunar(ctx, W, H, cx, cy, R, u, stars) {
  ctx.fillStyle = '#04060f';
  ctx.fillRect(0, 0, W, H);
  for (const [x, y, b] of stars) {
    ctx.fillStyle = `rgba(255,255,255,${b * 0.8})`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }
  // 지구 그림자(본그림자): 왼쪽에서 오른쪽으로 지나감 = 달이 왼쪽부터 들어감
  const SR = R * 2.2;
  const travel = SR + R + 10;
  const sx = cx - travel * (1 - 2 * u);
  const overlap = Math.max(0, 1 - Math.abs(sx - cx) / (SR + R));
  const total = Math.abs(sx - cx) <= SR - R;
  // 달
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
  const mg = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.3, 0, cx, cy, R);
  mg.addColorStop(0, '#f2f2ee'); mg.addColorStop(1, '#bdbdb6');
  ctx.fillStyle = mg;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
  ctx.fillStyle = 'rgba(90,90,100,0.35)';
  [[-20, -15, 22], [18, 10, 16], [-5, 28, 12], [25, -25, 10]].forEach(([dx, dy, r]) => {
    ctx.beginPath(); ctx.arc(cx + dx, cy + dy, r, 0, Math.PI * 2); ctx.fill();
  });
  // 그림자 안쪽은 붉고 어둡게
  const deep = total ? 1 : overlap;
  ctx.fillStyle = total ? 'rgba(150,30,20,0.82)' : `rgba(40,10,10,${0.65 + 0.2 * deep})`;
  ctx.beginPath(); ctx.arc(sx, cy, SR, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath(); ctx.arc(sx, cy, SR, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#c8d2ff';
  ctx.font = 'bold 16px "Malgun Gothic", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(total ? '개기 월식! 붉은 달' : u < 0.5 ? '달의 왼쪽부터 어두워지는 중' : '달의 왼쪽부터 다시 밝아지는 중', cx, H - 24);
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(200,210,255,0.6)';
  ctx.fillText('왼쪽', 16, cy);
  ctx.textAlign = 'right';
  ctx.fillText('오른쪽', W - 16, cy);
}

export function moonPhaseName(i) {
  return MOON_PHASES[i].name;
}

