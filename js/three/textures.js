// 캔버스로 직접 그리는 텍스처 (외부 이미지 없음)
import * as THREE from 'three';

const FONT = '"Malgun Gothic", "맑은 고딕", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// 같은 그림이 나오도록 씨앗값이 있는 난수
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toTexture(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

function noise(ctx, w, h, rnd, count, colors, rMin, rMax, alpha = 0.15) {
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = alpha * (0.4 + rnd() * 0.6);
    ctx.fillStyle = colors[Math.floor(rnd() * colors.length)];
    const r = rMin + rnd() * (rMax - rMin);
    ctx.beginPath();
    ctx.ellipse(rnd() * w, rnd() * h, r, r * (0.6 + rnd() * 0.4), 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function bands(ctx, w, h, rnd, palette, count, wobble = 4) {
  const bh = h / count;
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = palette[i % palette.length];
    ctx.beginPath();
    const y0 = i * bh;
    ctx.moveTo(0, y0);
    for (let x = 0; x <= w; x += 16) ctx.lineTo(x, y0 + Math.sin(x * 0.03 + i) * wobble * rnd());
    ctx.lineTo(w, y0 + bh + 2);
    ctx.lineTo(0, y0 + bh + 2);
    ctx.closePath();
    ctx.fill();
  }
}

function crater(ctx, x, y, r, dark, light) {
  ctx.fillStyle = dark;
  ctx.globalAlpha = 0.55;
  ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.8, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = light;
  ctx.globalAlpha = 0.35;
  ctx.beginPath(); ctx.ellipse(x - r * 0.18, y - r * 0.15, r * 0.7, r * 0.55, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
}

// 천체 표면 (정거원통 512×256)
export function planetTexture(key) {
  const w = 512, h = 256;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const rnd = seeded(key.split('').reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7));
  switch (key) {
    case 'mercury':
      ctx.fillStyle = '#8c8784'; ctx.fillRect(0, 0, w, h);
      noise(ctx, w, h, rnd, 400, ['#6f6a66', '#a29d98', '#7d7873'], 3, 14, 0.4);
      for (let i = 0; i < 160; i++) crater(ctx, rnd() * w, rnd() * h, 2 + rnd() * rnd() * 16, '#4f4b48', '#b8b3ad');
      break;
    case 'venus': {
      ctx.fillStyle = '#d8b96a'; ctx.fillRect(0, 0, w, h);
      bands(ctx, w, h, rnd, ['#e2c77f', '#cfa95a', '#e8d08f', '#d4b166'], 14, 10);
      ctx.filter = 'blur(6px)';
      noise(ctx, w, h, rnd, 120, ['#f1dc9e', '#c49a4b', '#e9cf86'], 12, 40, 0.35);
      ctx.filter = 'none';
      break;
    }
    case 'mars':
      ctx.fillStyle = '#b4532f'; ctx.fillRect(0, 0, w, h);
      noise(ctx, w, h, rnd, 300, ['#8e3b22', '#c96a3f', '#7a311d', '#d07a4b'], 6, 30, 0.35);
      for (let i = 0; i < 40; i++) crater(ctx, rnd() * w, 40 + rnd() * (h - 80), 2 + rnd() * 6, '#6e2c1a', '#d48a5f');
      // 극관
      ctx.fillStyle = '#f4f4f6';
      ctx.beginPath(); ctx.moveTo(0, 0);
      for (let x = 0; x <= w; x += 16) ctx.lineTo(x, 18 + Math.sin(x * 0.05) * 5 + rnd() * 4);
      ctx.lineTo(w, 0); ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 16) ctx.lineTo(x, h - 14 - Math.sin(x * 0.04) * 4 - rnd() * 4);
      ctx.lineTo(w, h); ctx.fill();
      break;
    case 'jupiter': {
      ctx.fillStyle = '#d9b48a'; ctx.fillRect(0, 0, w, h);
      bands(ctx, w, h, rnd, ['#e9d6b8', '#c38f5f', '#f0e2c8', '#a8724a', '#e2c49f', '#b98258'], 16, 8);
      ctx.filter = 'blur(2px)';
      noise(ctx, w, h, rnd, 160, ['#f3e6d0', '#a36b42'], 4, 14, 0.3);
      ctx.filter = 'none';
      // 대적점(붉은 타원)
      ctx.fillStyle = '#b4432a';
      ctx.beginPath(); ctx.ellipse(w * 0.62, h * 0.66, 34, 17, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#e8b68f'; ctx.lineWidth = 4; ctx.stroke();
      ctx.fillStyle = '#c95a3c';
      ctx.beginPath(); ctx.ellipse(w * 0.62, h * 0.66, 20, 9, 0, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'saturn':
      ctx.fillStyle = '#e3cf98'; ctx.fillRect(0, 0, w, h);
      bands(ctx, w, h, rnd, ['#eddcab', '#d6bd80', '#f2e5bd', '#cbb073', '#e7d39d'], 14, 3);
      ctx.filter = 'blur(3px)';
      noise(ctx, w, h, rnd, 60, ['#f5ead0', '#c4a568'], 8, 20, 0.25);
      ctx.filter = 'none';
      break;
    case 'uranus':
      ctx.fillStyle = '#8fdbe0'; ctx.fillRect(0, 0, w, h);
      bands(ctx, w, h, rnd, ['#93dfe3', '#86d3d9', '#9ae4e7'], 10, 2);
      break;
    case 'neptune':
      ctx.fillStyle = '#3557c9'; ctx.fillRect(0, 0, w, h);
      bands(ctx, w, h, rnd, ['#3a5fd0', '#2f4fb8', '#4a6fe0', '#3456c4'], 12, 5);
      ctx.fillStyle = '#16245e';
      ctx.beginPath(); ctx.ellipse(w * 0.35, h * 0.62, 30, 16, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e6efff'; ctx.globalAlpha = 0.7;
      ctx.beginPath(); ctx.ellipse(w * 0.4, h * 0.72, 18, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      break;
    case 'pluto':
      ctx.fillStyle = '#9b8572'; ctx.fillRect(0, 0, w, h);
      noise(ctx, w, h, rnd, 250, ['#7d6553', '#b8a690', '#6b5444', '#c9b9a2'], 6, 26, 0.4);
      break;
    case 'moon':
      ctx.fillStyle = '#a9a9a9'; ctx.fillRect(0, 0, w, h);
      // 어두운 바다 무늬
      noise(ctx, w, h, rnd, 26, ['#5e5e62', '#6a6a6e'], 18, 46, 0.6);
      for (let i = 0; i < 120; i++) crater(ctx, rnd() * w, rnd() * h, 1.5 + rnd() * rnd() * 10, '#6d6d70', '#cfcfcf');
      break;
    case 'earth': {
      ctx.fillStyle = '#1f5fbf'; ctx.fillRect(0, 0, w, h);
      noise(ctx, w, h, rnd, 70, ['#2f8f4e', '#4c9a3b', '#8a7a46'], 14, 46, 0.9);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, 10); ctx.fillRect(0, h - 10, w, 10);
      ctx.filter = 'blur(3px)';
      noise(ctx, w, h, rnd, 90, ['#ffffff'], 6, 26, 0.55);
      ctx.filter = 'none';
      break;
    }
    case 'comet':
      ctx.fillStyle = '#cfe6ff'; ctx.fillRect(0, 0, w, h);
      noise(ctx, w, h, rnd, 220, ['#9fb6cf', '#ffffff', '#7c8ea3'], 6, 24, 0.45);
      break;
    case 'asteroid':
    default:
      ctx.fillStyle = '#7a6d61'; ctx.fillRect(0, 0, w, h);
      noise(ctx, w, h, rnd, 300, ['#5b5048', '#98897a', '#4b423b'], 4, 20, 0.45);
      for (let i = 0; i < 60; i++) crater(ctx, rnd() * w, rnd() * h, 2 + rnd() * 8, '#3e3530', '#a99a8a');
  }
  return toTexture(c);
}

// 고리 텍스처(안쪽→바깥쪽 방향으로 무늬). faint=true면 희미한 고리
export function ringTexture(faint) {
  const w = 512, h = 16;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const rnd = seeded(faint ? 11 : 22);
  for (let x = 0; x < w; x++) {
    const t = x / w;
    let a;
    if (faint) a = 0.12 + 0.12 * Math.sin(t * 20) * rnd();
    else {
      a = 0.55 + 0.35 * Math.sin(t * 40 + rnd()) * 0.5 + rnd() * 0.15;
      if (t > 0.58 && t < 0.63) a = 0.08; // 카시니 간극처럼 보이는 틈
      if (t < 0.05 || t > 0.97) a *= 0.4;
    }
    const col = faint ? `rgba(200,170,140,${a})` : `rgba(${220 + rnd() * 30 | 0},${200 + rnd() * 30 | 0},${150 + rnd() * 40 | 0},${a})`;
    ctx.fillStyle = col;
    ctx.fillRect(x, 0, 1, h);
  }
  return toTexture(c);
}

// 태양 표면: 쌀알 무늬 + 흑점(개수는 태양 활동 단계에 따라)
export function sunTexture(spotCount, seed = 1) {
  const w = 512, h = 256;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const rnd = seeded(seed * 97 + spotCount);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#ffb43a'); g.addColorStop(0.5, '#ffd257'); g.addColorStop(1, '#ffb43a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  noise(ctx, w, h, rnd, 1600, ['#fff0a0', '#ff9a20', '#ffe070'], 1.5, 4, 0.35);
  // 흑점: 적도 근처 띠에 배치
  for (let i = 0; i < spotCount; i++) {
    const x = w * (0.08 + 0.84 * ((i + rnd() * 0.7) / Math.max(1, spotCount)));
    const y = h * (0.5 + (rnd() < 0.5 ? -1 : 1) * (0.08 + rnd() * 0.22));
    const r = 5 + rnd() * 7;
    ctx.fillStyle = 'rgba(120,50,0,0.65)';
    ctx.beginPath(); ctx.ellipse(x, y, r * 1.8, r * 1.4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2a1200';
    ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.8, 0, 0, Math.PI * 2); ctx.fill();
  }
  return toTexture(c);
}

export function glowTexture(inner = 'rgba(255,230,140,1)', outer = 'rgba(255,140,0,0)') {
  const s = 256;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.25, inner.replace(/[\d.]+\)$/, '0.55)'));
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  return toTexture(c);
}

export function dotTexture() {
  const s = 64;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  return toTexture(c, false);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const TYPE_STYLE = {
  terrestrial: { bg1: '#3a2316', bg2: '#5a3520', band: '#e0894a' },
  jovian: { bg1: '#1d2148', bg2: '#2b3270', band: '#7f8ff0' },
  minor: { bg1: '#17302f', bg2: '#244a48', band: '#7fc4bf' },
  mission: { bg1: '#06343a', bg2: '#0b5560', band: '#2dd4bf' },
  event: { bg1: '#0b1236', bg2: '#16205a', band: '#7aa2ff' },
  observatory: { bg1: '#25124a', bg2: '#3d1f73', band: '#c4a5ff' },
  start: { bg1: '#0d3b2a', bg2: '#167a4f', band: '#5cf2a7' },
  jail: { bg1: '#3a0d14', bg2: '#6e1825', band: '#ff7a8a' },
  fund: { bg1: '#3a2c05', bg2: '#6e5208', band: '#ffd24a' },
  danuri: { bg1: '#0c2a44', bg2: '#15507d', band: '#7cd0ff' },
  blackhole: { bg1: '#020106', bg2: '#22093d', band: '#c08cff' },
  timewarp: { bg1: '#04282b', bg2: '#0b5a63', band: '#5ff0e0' },
};

// 칸 윗면 그림(256×256). 캔버스 위쪽 = 화면에서 먼 쪽, 아래쪽 = 가까운 쪽
export function tileTexture(tile) {
  const s = 256;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  const style = TYPE_STYLE[tile.type === 'land' ? tile.group : tile.type] || TYPE_STYLE.event;
  const g = ctx.createLinearGradient(0, 0, 0, s);
  g.addColorStop(0, style.bg1); g.addColorStop(1, style.bg2);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  // 테두리
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, s - 10, s - 10);
  // 격자 무늬
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 1;
  for (let i = 32; i < s; i += 32) {
    ctx.beginPath(); ctx.moveTo(i, 8); ctx.lineTo(i, s - 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(8, i); ctx.lineTo(s - 8, i); ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // 칸 번호
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.font = `bold 20px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText(String(tile.id), 16, 24);
  ctx.textAlign = 'center';

  if (tile.type === 'land') {
    // 아래쪽 이름표
    ctx.fillStyle = style.band;
    roundRect(ctx, 14, 160, s - 28, 82, 12);
    ctx.fill();
    ctx.fillStyle = '#10131f';
    ctx.font = `900 44px ${FONT}`;
    ctx.fillText(tile.name, s / 2, 190);
    ctx.font = `bold 22px ${FONT}`;
    ctx.fillText(`땅값 ${tile.price}C`, s / 2, 226);
  } else {
    const icon = { start: '🚀', jail: '📡', fund: '💰', danuri: '🛰️', mission: '🔒', event: '☄️', observatory: '🔭', blackhole: '🕳️', timewarp: '⏳' }[tile.type];
    const lines = {
      start: ['지구 기지', '출발 +200C'],
      jail: ['통신 두절', '구역'],
      fund: ['우주 탐사', '기금'],
      danuri: ['다누리', '탐사선'],
      mission: ['미션 카드', '퀴즈 칸'],
      event: ['우주 사건', '카드'],
      observatory: ['별자리', '관측소'],
      blackhole: ['블랙홀', '3턴 갇힘'],
      timewarp: ['타임 워프', '상대 말 보내기'],
    }[tile.type] || [tile.name, ''];
    ctx.font = `64px ${FONT}`;
    ctx.fillText(icon, s / 2, 82);
    ctx.fillStyle = style.band;
    roundRect(ctx, 14, 150, s - 28, 92, 12);
    ctx.fill();
    ctx.fillStyle = '#10131f';
    ctx.font = `900 36px ${FONT}`;
    ctx.fillText(lines[0], s / 2, 180);
    ctx.font = `bold 26px ${FONT}`;
    ctx.fillText(lines[1], s / 2, 218);
  }
  return toTexture(c);
}

// 말 위 1P·2P 표시
export function labelTexture(text, bg, fg = '#ffffff', w = 128, h = 64) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  roundRect(ctx, 4, 4, w - 8, h - 8, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.font = `900 ${Math.round(h * 0.56)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2);
  return toTexture(c);
}

export function textSprite(text, { color = '#ffffff', bg = 'rgba(10,14,30,0.75)', size = 48, w = 512, h = 96 } = {}) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  roundRect(ctx, 4, 4, w - 8, h - 8, 20);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.font = `900 ${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2);
  return toTexture(c);
}

// 주사위 눈(1∼6)
export function diceFaceTexture(n) {
  const s = 128;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f7f7fb';
  ctx.fillRect(0, 0, s, s);
  ctx.strokeStyle = '#c9cbe0';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, s - 6, s - 6);
  const P = {
    1: [[0.5, 0.5]],
    2: [[0.27, 0.27], [0.73, 0.73]],
    3: [[0.25, 0.25], [0.5, 0.5], [0.75, 0.75]],
    4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
    5: [[0.26, 0.26], [0.74, 0.26], [0.5, 0.5], [0.26, 0.74], [0.74, 0.74]],
    6: [[0.28, 0.24], [0.72, 0.24], [0.28, 0.5], [0.72, 0.5], [0.28, 0.76], [0.72, 0.76]],
  }[n];
  ctx.fillStyle = n === 1 ? '#e11d48' : '#1e2340';
  for (const [x, y] of P) {
    ctx.beginPath();
    ctx.arc(x * s, y * s, n === 1 ? 15 : 11, 0, Math.PI * 2);
    ctx.fill();
  }
  return toTexture(c);
}

// 도시 창문
export function windowTexture() {
  const w = 64, h = 128;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#20263d';
  ctx.fillRect(0, 0, w, h);
  const rnd = seeded(5);
  for (let y = 6; y < h - 6; y += 12) {
    for (let x = 6; x < w - 6; x += 12) {
      ctx.fillStyle = rnd() < 0.7 ? '#ffe9a6' : '#39405e';
      ctx.fillRect(x, y, 7, 7);
    }
  }
  return toTexture(c);
}

// 오로라 커튼
export function auroraTexture() {
  const w = 256, h = 128;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, h, 0, 0);
  g.addColorStop(0, 'rgba(60,255,150,0.0)');
  g.addColorStop(0.15, 'rgba(60,255,150,0.85)');
  g.addColorStop(0.55, 'rgba(60,220,170,0.35)');
  g.addColorStop(1, 'rgba(160,80,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const rnd = seeded(9);
  ctx.globalCompositeOperation = 'destination-out';
  for (let x = 0; x < w; x += 3) {
    ctx.fillStyle = `rgba(0,0,0,${rnd() * 0.5})`;
    ctx.fillRect(x, 0, 2, h);
  }
  return toTexture(c);
}
