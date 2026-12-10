// 게임 화면 표시: 위쪽 막대, 플레이어 패널, 사건 기록, 행동 버튼, 칸 정보, 알림
import { TILES, GROUPS, MOON_PHASES, SUN_STAGES, PLAYER_COLORS, TILE_TEXT, TILE_TYPE_NAMES, ECONOMY } from '../data/board.js';
import { findMissionCard, ZODIAC } from '../data/cards.js';
import { tollText, buildCost, BUILDING_NAMES, buildingKind, totalAssets, landsOf, playerById } from '../game/rules.js';

const $ = (id) => document.getElementById(id);

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const DIE_FACES = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

export function chip(seat) {
  const c = PLAYER_COLORS[seat];
  return `<span class="chip s${seat}" style="background:${c.hex}">${seat + 1}P</span>`;
}

export function pname(s, pid) {
  const p = playerById(s, pid);
  return p ? `${p.seat + 1}P ${p.name}` : '';
}

// 달 위상 아이콘(우리나라에서 보는 모습)
export function drawMoonIcon(canvas, phase, size) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  const r = (size || Math.min(w, h)) * 0.42;
  const cx = w / 2, cy = h / 2;
  ctx.clearRect(0, 0, w, h);
  // 어두운 부분
  ctx.fillStyle = '#2a2f45';
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(200,210,255,0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
  const lit = '#f4f1d8';
  // 위상각: 삭 0°, 초승 60°, 상현 90°, 망 180°, 하현 270°, 그믐 300°
  const ang = [0, 60, 90, 180, 270, 300][phase] * Math.PI / 180;
  if (phase === 0) {
    // 삭: 거의 보이지 않음
    ctx.strokeStyle = 'rgba(200,210,255,0.25)';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    return;
  }
  if (phase === 3) {
    ctx.fillStyle = lit;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    return;
  }
  const waxing = ang < Math.PI; // 차는 달: 오른쪽이 밝음
  const rx = Math.abs(Math.cos(ang)) * r;
  ctx.fillStyle = lit;
  ctx.beginPath();
  // 밝은 반원
  if (waxing) ctx.arc(cx, cy, r, -Math.PI / 2, Math.PI / 2, false);
  else ctx.arc(cx, cy, r, Math.PI / 2, -Math.PI / 2 + Math.PI * 2, false);
  ctx.closePath();
  ctx.fill();
  const crescent = waxing ? ang < Math.PI / 2 : ang > Math.PI * 1.5;
  if (rx > 0.5) {
    ctx.fillStyle = crescent ? '#2a2f45' : lit;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, r, 0, -Math.PI / 2, Math.PI / 2, !waxing);
    ctx.closePath();
    ctx.fill();
    if (crescent) {
      // 가운데 반쪽을 어둡게 덮는다
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, r, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function drawSunIcon(canvas, stage) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  const r = w * 0.38;
  ctx.clearRect(0, 0, w, h);
  const g = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, r);
  g.addColorStop(0, '#fff2a8'); g.addColorStop(1, '#ff9d2e');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2); ctx.fill();
  const n = [2, 5, 9][stage];
  ctx.fillStyle = '#3a1800';
  for (let i = 0; i < n; i++) {
    const a = i * 2.4;
    const rr = r * (0.2 + ((i * 37) % 10) / 16);
    ctx.beginPath(); ctx.arc(w / 2 + Math.cos(a) * rr, h / 2 + Math.sin(a) * rr * 0.6, 1.8, 0, Math.PI * 2); ctx.fill();
  }
  if (stage === 2) {
    ctx.strokeStyle = '#ff5a2a';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(w / 2 + r * 0.9, h / 2 - r * 0.5, 4, Math.PI, 0); ctx.stroke();
  }
}

export class Hud {
  constructor() {
    this.myId = null;
    this.prevCash = {};
    this.state = null;
  }

  show(on) {
    $('hud').hidden = !on;
  }

  render(s) {
    this.state = s;
    $('tb-round').textContent = `${Math.max(1, s.round)}/${s.settings.rounds}`;
    drawMoonIcon($('tb-moon'), s.moonPhase);
    $('tb-moon-name').textContent = MOON_PHASES[s.moonPhase].name;
    drawSunIcon($('tb-sun'), s.sunStage);
    $('tb-sun-name').textContent = SUN_STAGES[s.sunStage].name;
    $('tb-sun-box').title = '실제 흑점 수는 약 11년을 주기로 변하지만, 게임에서는 주사위로 정합니다.';
    $('tb-fund').textContent = `${s.fund}C`;
    $('tb-blood').hidden = !s.bloodMoon;
    this.renderPlayers(s);
    this.renderLog(s);
  }

  renderPlayers(s, connMap) {
    if (connMap) this.connMap = connMap;
    const left = $('players-left');
    const right = $('players-right');
    left.innerHTML = '';
    right.innerHTML = '';
    const cur = s.turn ? s.turn.pid : null;
    s.players.forEach((p, i) => {
      const c = PLAYER_COLORS[p.seat];
      const el = document.createElement('div');
      el.className = 'pp' + (p.id === cur && s.phase !== 'gameover' ? ' turn' : '') + (p.bankrupt ? ' bankrupt' : '') + (p.id === this.myId ? ' me' : '');
      el.style.setProperty('--pc', c.hex);
      const lands = landsOf(s, p.id).length;
      const cards = p.cards.map((k) => {
        const mc = findMissionCard(k);
        return `<span class="pp-card" title="${esc(mc.text)}">${esc(mc.name)}</span>`;
      }).join('');
      const flags = [];
      if (p.jailTurns > 0) flags.push(`📡 통신 두절(${p.jailTurns}턴)`);
      if (p.bhTurns > 0) flags.push(`🕳️ 블랙홀(${p.bhTurns}턴)`);
      if (p.oneDie) flags.push('🌀 다음 턴 주사위 1개');
      if (p.reverse) flags.push('↩️ 다음 턴 거꾸로');
      if (p.magStorm) flags.push('🧲 다음 턴 방향 동전');
      if (p.danuriReady) flags.push('🛰️ 다누리 탑승');
      if (p.bonusRoll > 0) flags.push('🎲 주사위 한 번 더');
      const conn = this.connMap && this.connMap[p.id] === false && !p.isAI ? '<div class="pp-conn">연결 끊김</div>' : '';
      const prev = this.prevCash[p.id];
      const cashCls = prev == null ? '' : p.cash > prev ? ' flash-up' : p.cash < prev ? ' flash-down' : '';
      this.prevCash[p.id] = p.cash;
      el.innerHTML = `
        <div class="pp-head">${chip(p.seat)}<span class="pp-name">${esc(p.name)}</span>${p.isAI ? `<span class="pp-tag">컴퓨터</span>` : ''}</div>
        <div class="pp-cash${cashCls}">${p.bankrupt ? '파산' : `${p.cash.toLocaleString()}C`}</div>
        <div class="pp-stats"><span>🪐 땅 ${lands}</span><span>✨ 별자리 ${p.zodiac.length}</span><span title="총자산">💎 ${totalAssets(s, p.id).toLocaleString()}</span></div>
        <div class="pp-cards">${cards}</div>
        <div class="pp-flags">${flags.join('<br>')}</div>${conn}`;
      el.title = p.zodiac.length ? `별자리: ${p.zodiac.map((z) => ZODIAC[z]).join(', ')}` : '';
      (i % 2 === 0 ? left : right).appendChild(el);
    });
  }

  renderLog(s) {
    const box = $('log');
    const last = s.log.slice(-5);
    box.innerHTML = last.map((l) => `<div title="${esc(l.text)}">${esc(l.text)}</div>`).join('');
  }

  setStatus(text) {
    $('status-line').textContent = text || '';
  }

  banner(html, ms = 1600) {
    const b = $('banner');
    b.classList.remove('show');
    void b.offsetWidth;
    b.innerHTML = html;
    b.style.animationDuration = `${ms}ms`;
    b.classList.add('show');
  }

  toast(text) {
    const box = $('toast');
    const el = document.createElement('div');
    el.className = 'toast-item';
    el.textContent = text;
    box.appendChild(el);
    while (box.children.length > 3) box.removeChild(box.firstChild);
    setTimeout(() => el.remove(), 3000);
  }

  floater(x, y, text, plus) {
    const el = document.createElement('div');
    el.className = 'floater ' + (plus ? 'plus' : 'minus');
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.textContent = text;
    $('floaters').appendChild(el);
    setTimeout(() => el.remove(), 1700);
  }

  bubble(x, y, text, ms = 3000) {
    const b = $('bubble');
    b.textContent = text;
    b.style.left = `${x}px`;
    b.style.top = `${y}px`;
    b.hidden = false;
    clearTimeout(this.bubbleT);
    this.bubbleT = setTimeout(() => { b.hidden = true; }, ms);
  }

  flash(kind, ms = 900) {
    const f = $('flash');
    f.className = '';
    void f.offsetWidth;
    f.className = kind;
    clearTimeout(this.flashT);
    if (kind !== 'warn') this.flashT = setTimeout(() => { f.className = ''; }, ms);
  }

  clearWarn() {
    const f = $('flash');
    if (f.className === 'warn') f.className = '';
  }

  // 칸 정보 카드
  showTileInfo(s, id) {
    const box = $('tile-info');
    if (id == null) { box.hidden = true; return; }
    const t = TILES[id];
    let html = `<button class="close" title="닫기">✕</button>`;
    if (t.type === 'land') {
      const st = s ? s.tiles[id] : { owner: null, level: 0 };
      const owner = s && st.owner ? playerById(s, st.owner) : null;
      const kind = buildingKind(id, st.level);
      let bText = kind ? BUILDING_NAMES[kind] : '없음';
      if (t.group === 'terrestrial' && st.level >= 1) bText = ['탐사 로봇', '탐사 로봇 + 탐사 기지', '탐사 로봇 + 탐사 기지 + 우주 도시'][st.level - 1];
      let canBuild = '';
      if (t.group === 'terrestrial') canBuild = `탐사 로봇 ${buildCost(id, 1)}C → 탐사 기지 ${buildCost(id, 2)}C → 우주 도시 ${buildCost(id, 3)}C`;
      else if (t.group === 'jovian') canBuild = `궤도 정거장 ${buildCost(id, 1)}C (표면이 기체라 착륙 불가)`;
      else canBuild = '짓지 못함';
      html += `<h4>🪐 ${esc(t.name)}</h4>
        <dl>
          <dt>그룹</dt><dd>${GROUPS[t.group].name}${t.satellite ? ' (위성)' : ''}</dd>
          <dt>땅값</dt><dd>${t.price}C</dd>
          <dt>현재 통행료</dt><dd>${s ? tollText(s, id) : (t.toll != null ? `${t.toll}C` : '위상에 따라')}</dd>
          <dt>주인</dt><dd>${owner ? `${chip(owner.seat)} ${esc(owner.name)}` : '없음'}</dd>
          <dt>건물</dt><dd>${bText}</dd>
          <dt>지을 수 있는 것</dt><dd>${canBuild}</dd>
          <dt>특수 능력</dt><dd><b>${esc(t.ability)}</b>: ${esc(t.abilityText)}</dd>
          <dt>교과서</dt><dd>${esc(t.basis)} (${esc(t.page)}쪽)</dd>
        </dl>`;
    } else {
      const desc = TILE_TEXT[t.type] || '';
      html += `<h4>${esc(t.name)}</h4><dl><dt>종류</dt><dd>${TILE_TYPE_NAMES[t.type]}</dd><dt>설명</dt><dd>${esc(desc)}</dd></dl>`;
    }
    box.innerHTML = html;
    box.hidden = false;
    box.querySelector('.close').onclick = () => { box.hidden = true; };
  }

  // 주사위 제한 시간 동그라미. left: 남은 ms(null이면 숨김)
  // 행동 버튼 옆과 미션 카드·천체 설명 카드 화면(화면을 덮으므로)에 함께 보여 준다
  setRollTimer(left, total) {
    for (const el of [$('roll-timer'), $('mission-timer'), $('study-timer')]) {
      if (!el) continue;
      if (left == null) { el.hidden = true; el.classList.remove('hurry'); continue; }
      const sec = Math.ceil(left / 1000);
      el.hidden = false;
      el.querySelector('span').textContent = String(sec);
      el.style.setProperty('--p', String(Math.max(0, Math.min(1, left / total))));
      el.classList.toggle('hurry', sec <= 2);
    }
  }

  // 순서 정하기 판. s.orderRoll이 없거나 숨길 때는 null
  renderOrder(s, flash = null) {
    const box = $('order-board');
    const o = s && s.orderRoll;
    if (!o) { box.hidden = true; box.innerHTML = ''; return; }
    const rank = {};
    if (o.done) o.order.forEach((id, i) => { rank[id] = i + 1; });
    else {
      let n = 0;
      for (const g of o.groups) {
        if (g.length === 1) rank[g[0]] = n + 1;
        n += g.length;
      }
    }
    const tiedIds = new Set(o.done ? [] : o.waiting.filter(() => o.round > 1));
    const list = o.done ? o.order.map((id) => s.players.find((p) => p.id === id)) : s.players;
    const rows = list.filter(Boolean).map((p) => {
      const roll = o.rolls[p.id];
      const waiting = o.waiting.includes(p.id);
      const sums = o.sums && o.sums[p.id] ? o.sums[p.id] : [];
      let dice;
      if (waiting) dice = tiedIds.has(p.id) ? `동점 ${sums[sums.length - 1]} · 다시 굴리는 중…` : '🎲 굴리는 중…';
      else if (roll) dice = `<b data-die="${p.id}">${DIE_FACES[roll[0]]}${DIE_FACES[roll[1]]}</b> ${roll[0]} + ${roll[1]} = <strong>${roll[0] + roll[1]}</strong>`;
      else dice = '';
      const note = sums.length > 1 ? `<span class="ob-note">처음 ${sums.slice(0, -1).join(' → ')} 동점이라 다시 굴림</span>` : '';
      const cls = ['ob-row', waiting ? 'wait' : '', waiting && tiedIds.has(p.id) ? 'tie' : '', p.id === this.myId ? 'me' : '', flash === p.id ? 'flash' : ''].join(' ');
      return `<div class="${cls}"><span class="ob-rank">${rank[p.id] ? `${rank[p.id]}번` : ''}</span>${chip(p.seat)}<span class="ob-name">${esc(p.name)}${p.isAI ? ' <small class="muted">컴퓨터</small>' : ''}</span><span class="ob-dice">${dice}${note}</span></div>`;
    }).join('');
    const title = o.done ? '🎲 순서가 정해졌어요!' : o.round > 1 ? `🎲 동점! 다시 굴리기 (${o.round}번째)` : '🎲 순서 정하기';
    const sub = o.done ? '1번부터 차례대로 시작해요. 말 색과 번호도 순서대로 바뀌었어요.' : `주사위 2개의 합이 큰 사람부터 1번 · ${ECONOMY.actSeconds}초 안에 안 굴리면 자동으로 굴려요`;
    box.innerHTML = `<h4>${title}</h4><p class="ob-sub">${sub}</p>${rows}`;
    box.hidden = false;
  }

  // 행동 버튼 켜고 끄기
  setActions(opts) {
    const set = (id, on, label) => {
      const b = $(id);
      b.disabled = !on;
      if (label) b.innerHTML = label;
    };
    set('act-roll', !!opts.roll);
    set('act-buy', !!opts.buy, opts.buyLabel || '🏷️ 사기');
    set('act-build', !!opts.build, opts.buildLabel || '🏗️ 짓기');
    set('act-end', !!opts.end, opts.endLabel || '⏭️ 넘기기');
    set('act-card', !!opts.card);
    const z = $('act-zodiac');
    z.hidden = !opts.zodiac;
    z.disabled = !opts.zodiac;
  }

  // 아래쪽 선택 창
  prompt(title, text, buttons) {
    const box = $('prompt');
    if (!title) { box.hidden = true; box.innerHTML = ''; return; }
    box.innerHTML = `<h4>${title}</h4>${text ? `<p>${text}</p>` : ''}<div class="opts"></div>`;
    const opts = box.querySelector('.opts');
    for (const b of buttons || []) {
      const el = document.createElement('button');
      el.className = 'btn' + (b.primary ? ' primary' : '');
      el.innerHTML = b.label;
      el.disabled = !!b.disabled;
      if (b.title) el.title = b.title;
      el.onclick = () => { box.hidden = true; b.onClick(); };
      opts.appendChild(el);
    }
    box.hidden = false;
  }
}

export { ECONOMY };
