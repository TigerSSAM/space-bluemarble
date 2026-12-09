// 효과음·배경음 합성 (Web Audio API, 외부 음원 없음)
// 브라우저 정책 때문에 첫 클릭 뒤에 init()을 부른다.

class Sound {
  constructor() {
    this.ctx = null;
    this.sfxVol = 0.7;
    this.bgmVol = 0.25;
    this.muted = false;
    this.bgmOn = false;
    this.bgmNodes = null;
    this.lastTick = 0;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.sfxVol;
    this.sfxBus.connect(this.master);
    this.bgmBus = ctx.createGain();
    this.bgmBus.gain.value = this.bgmVol;
    this.bgmBus.connect(this.master);
    this.noiseBuf = this.makeNoise();
    if (this.bgmWanted) this.startBgm();
  }

  setVolumes(sfx, bgm) {
    this.sfxVol = sfx;
    this.bgmVol = bgm;
    if (this.sfxBus) this.sfxBus.gain.setTargetAtTime(sfx, this.ctx.currentTime, 0.05);
    if (this.bgmBus) this.bgmBus.gain.setTargetAtTime(bgm, this.ctx.currentTime, 0.2);
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.05);
  }

  get now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  makeNoise() {
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  ok() {
    return this.ctx && !this.muted && this.ctx.state === 'running';
  }

  // 기본 음
  tone(freq, dur, o = {}) {
    if (!this.ok()) return;
    const ctx = this.ctx;
    const t0 = this.now + (o.when || 0);
    const osc = ctx.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (o.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.slideTo), t0 + dur);
    if (o.detune) osc.detune.value = o.detune;
    const g = ctx.createGain();
    const vol = o.vol ?? 0.25;
    const a = o.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node = osc.connect(g);
    if (o.filter) {
      const f = ctx.createBiquadFilter();
      f.type = o.filter;
      f.frequency.value = o.ffreq || 1200;
      g.connect(f);
      node = f;
    }
    node.connect(o.bus || this.sfxBus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  noise(dur, o = {}) {
    if (!this.ok()) return;
    const ctx = this.ctx;
    const t0 = this.now + (o.when || 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = o.filter || 'bandpass';
    f.frequency.setValueAtTime(o.freq || 1000, t0);
    if (o.slideTo) f.frequency.exponentialRampToValueAtTime(o.slideTo, t0 + dur);
    f.Q.value = o.q ?? 1;
    const g = ctx.createGain();
    const vol = o.vol ?? 0.2;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + (o.attack ?? 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(o.bus || this.sfxBus);
    src.start(t0, Math.random());
    src.stop(t0 + dur + 0.05);
  }

  // ───── 상황별 소리 ─────

  // 짧은 딸깍 소리가 빠르게 이어지다 마지막에 '탁'
  dice(seconds = 1.1) {
    let t = 0;
    let gap = 0.05;
    while (t < seconds - 0.12) {
      this.noise(0.03, { when: t, freq: 2500 + Math.random() * 1500, q: 4, vol: 0.18 });
      this.tone(900 + Math.random() * 400, 0.025, { when: t, type: 'square', vol: 0.04 });
      t += gap;
      gap *= 1.12;
    }
    this.noise(0.09, { when: seconds, freq: 400, q: 1.5, vol: 0.45, filter: 'lowpass' });
    this.tone(140, 0.12, { when: seconds, type: 'sine', vol: 0.35, slideTo: 80 });
  }

  // 칸마다 '뿅', 지날수록 음이 조금씩 올라감
  step(i) {
    const f = 420 * Math.pow(1.06, i);
    this.tone(f, 0.09, { type: 'triangle', vol: 0.22, slideTo: f * 1.6 });
  }

  coin(when = 0) {
    this.tone(1318, 0.08, { when, type: 'square', vol: 0.09 });
    this.tone(1976, 0.22, { when: when + 0.07, type: 'square', vol: 0.08 });
  }

  // 지구 기지 보급: 밝은 동전 소리 2번
  salary() {
    this.coin(0);
    this.coin(0.18);
  }

  // 땅 구매: 밝은 두 음 '띠링'
  buy() {
    this.tone(880, 0.16, { type: 'triangle', vol: 0.3 });
    this.tone(1318, 0.35, { when: 0.12, type: 'triangle', vol: 0.3 });
  }

  // 건물 짓기: 단계마다 올라가는 상승음 뒤에 화음
  build(level) {
    const base = [262, 330, 392][Math.max(0, Math.min(2, level - 1))];
    for (let i = 0; i < 4; i++) this.tone(base * Math.pow(1.26, i), 0.12, { when: i * 0.07, type: 'triangle', vol: 0.2 });
    const t = 0.32;
    [1, 1.25, 1.5].forEach((m) => this.tone(base * 2 * m, 0.6, { when: t, type: 'sine', vol: 0.14, attack: 0.02 }));
    if (level >= 3) this.fanfare(0.55, 0.8);
  }

  fanfare(when = 0, scale = 1) {
    const notes = [[523, 0], [523, 0.12], [523, 0.24], [659, 0.36], [784, 0.6]];
    for (const [f, t] of notes) {
      this.tone(f, t === 0.6 ? 0.6 : 0.14, { when: when + t * scale, type: 'sawtooth', vol: 0.12, filter: 'lowpass', ffreq: 2400 });
      this.tone(f / 2, t === 0.6 ? 0.6 : 0.14, { when: when + t * scale, type: 'square', vol: 0.05 });
    }
  }

  // 궤도 정거장 도킹: 낮은 '우웅' 뒤에 '철컥'
  dock() {
    this.tone(70, 0.8, { type: 'sawtooth', vol: 0.18, slideTo: 110, filter: 'lowpass', ffreq: 400, attack: 0.15 });
    this.noise(0.06, { when: 0.85, freq: 3000, q: 6, vol: 0.35 });
    this.tone(220, 0.08, { when: 0.85, type: 'square', vol: 0.12 });
    this.noise(0.05, { when: 0.95, freq: 2000, q: 6, vol: 0.25 });
  }

  // 통행료: 동전이 여러 번 떨어지는 소리
  toll(n = 5) {
    for (let i = 0; i < n; i++) {
      const w = i * 0.09 + Math.random() * 0.03;
      this.tone(1500 + Math.random() * 900, 0.07, { when: w, type: 'square', vol: 0.06 });
      this.noise(0.04, { when: w, freq: 6000, q: 3, vol: 0.06 });
    }
  }

  // 미션 카드 등장: 신비로운 반짝임(빠른 아르페지오)
  mission() {
    const notes = [523, 659, 784, 988, 1175, 1568, 1976];
    notes.forEach((f, i) => this.tone(f, 0.35, { when: i * 0.05, type: 'sine', vol: 0.12 }));
    this.tone(2637, 0.6, { when: 0.35, type: 'sine', vol: 0.06 });
  }

  tick() {
    this.tone(1800, 0.04, { type: 'square', vol: 0.1 });
    this.noise(0.02, { freq: 5000, q: 8, vol: 0.08 });
  }

  // 정답: 상승 세 음 + 자물쇠 깨지는 '챙'
  correct() {
    [659, 831, 988].forEach((f, i) => this.tone(f, 0.18, { when: i * 0.1, type: 'triangle', vol: 0.25 }));
    this.noise(0.25, { when: 0.32, freq: 5000, q: 2, vol: 0.3 });
    [2093, 2637, 3322].forEach((f) => this.tone(f, 0.5, { when: 0.32, type: 'sine', vol: 0.06 }));
  }

  // 오답: 하강 두 음 '뚜둥'
  wrong() {
    this.tone(330, 0.22, { type: 'square', vol: 0.14, filter: 'lowpass', ffreq: 1400 });
    this.tone(220, 0.4, { when: 0.2, type: 'square', vol: 0.14, filter: 'lowpass', ffreq: 1000 });
  }

  buzzer() {
    this.tone(160, 0.45, { type: 'sawtooth', vol: 0.18, filter: 'lowpass', ffreq: 900 });
    this.tone(163, 0.45, { type: 'sawtooth', vol: 0.18, filter: 'lowpass', ffreq: 900 });
  }

  // 플레어·통신 두절: 지직거리는 잡음 + 짧은 경보음
  static() {
    for (let i = 0; i < 8; i++) this.noise(0.05, { when: i * 0.06 + Math.random() * 0.02, freq: 1500 + Math.random() * 3000, q: 0.7, vol: 0.2 });
    [0, 0.25, 0.5].forEach((w) => this.tone(880, 0.15, { when: 0.5 + w, type: 'square', vol: 0.1 }));
  }

  // 태양풍: 쏴아 하는 바람 소리
  wind() {
    this.noise(1.8, { freq: 400, slideTo: 2200, q: 0.8, vol: 0.28, attack: 0.5 });
  }

  // 오로라: 부드럽게 퍼지는 화음
  aurora() {
    [392, 494, 587, 740].forEach((f, i) => this.tone(f, 2.2, { when: i * 0.12, type: 'sine', vol: 0.09, attack: 0.5 }));
  }

  // 일식·월식: 낮은 울림과 정적
  eclipse() {
    this.tone(55, 2.6, { type: 'sine', vol: 0.35, attack: 0.4 });
    this.tone(82, 2.4, { type: 'triangle', vol: 0.12, attack: 0.6 });
  }

  // 기금 잭팟: 동전이 쏟아지는 소리
  jackpot() {
    for (let i = 0; i < 22; i++) {
      const w = i * 0.045;
      this.tone(1200 + Math.random() * 1600, 0.08, { when: w, type: 'square', vol: 0.06 });
    }
    this.fanfare(0.9, 0.6);
  }

  // 명왕성: 힘 빠지는 '뾰로롱'
  pluto() {
    this.tone(900, 0.5, { type: 'triangle', vol: 0.2, slideTo: 300 });
    this.tone(700, 0.4, { when: 0.35, type: 'triangle', vol: 0.15, slideTo: 200 });
  }

  // 파산: 아래로 미끄러지는 음
  bankrupt() {
    this.tone(660, 1.4, { type: 'sawtooth', vol: 0.14, slideTo: 60, filter: 'lowpass', ffreq: 1500 });
  }

  victory() {
    this.fanfare(0, 1);
    [523, 659, 784, 1047].forEach((f) => this.tone(f, 1.4, { when: 0.9, type: 'triangle', vol: 0.12, attack: 0.05 }));
  }

  whoosh() {
    this.noise(0.6, { freq: 300, slideTo: 2500, q: 1, vol: 0.2, attack: 0.1 });
  }

  click() {
    this.tone(1000, 0.03, { type: 'square', vol: 0.05 });
  }

  flip() {
    this.noise(0.15, { freq: 2500, slideTo: 800, q: 1.2, vol: 0.18 });
  }

  starTwinkle(i) {
    this.tone(1046 * Math.pow(1.12, i % 8), 0.25, { type: 'sine', vol: 0.08 });
  }

  roulette() {
    for (let i = 0; i < 10; i++) this.tone(600 + (i % 2) * 200, 0.05, { when: i * (0.05 + i * 0.01), type: 'square', vol: 0.06 });
  }

  // ───── 배경음: 잔잔한 우주 분위기 ─────

  startBgm() {
    this.bgmWanted = true;
    if (!this.ctx || this.bgmNodes) return;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0.0001;
    out.gain.setTargetAtTime(0.5, ctx.currentTime, 2);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 700;
    lp.Q.value = 0.5;
    lp.connect(out).connect(this.bgmBus);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.05;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 300;
    lfo.connect(lfoGain).connect(lp.frequency);
    lfo.start();
    const oscs = [];
    for (const [f, type, det] of [[110, 'sawtooth', -6], [110, 'sawtooth', 7], [164.8, 'triangle', 0], [220, 'sine', 3]]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.detune.value = det;
      const g = ctx.createGain();
      g.gain.value = type === 'sawtooth' ? 0.05 : 0.08;
      o.connect(g).connect(lp);
      o.start();
      oscs.push(o);
    }
    // 가끔 울리는 맑은 종소리
    const scale = [440, 494, 587, 659, 740, 880, 988];
    const timer = setInterval(() => {
      if (!this.ok()) return;
      const f = scale[Math.floor(Math.random() * scale.length)];
      this.tone(f, 2.5, { type: 'sine', vol: 0.06, attack: 0.3, bus: this.bgmBus });
      if (Math.random() < 0.4) this.tone(f * 1.5, 2.5, { when: 0.4, type: 'sine', vol: 0.04, attack: 0.3, bus: this.bgmBus });
    }, 3800);
    this.bgmNodes = { out, oscs, lfo, timer };
  }

  stopBgm() {
    this.bgmWanted = false;
    if (!this.bgmNodes) return;
    const { out, oscs, lfo, timer } = this.bgmNodes;
    clearInterval(timer);
    out.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.5);
    setTimeout(() => { oscs.forEach((o) => o.stop()); lfo.stop(); }, 2000);
    this.bgmNodes = null;
  }
}

export const sfx = new Sound();
