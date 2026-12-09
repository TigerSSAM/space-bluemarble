// 트윈(시간에 따라 값 바꾸기). 렌더 루프에서 update(dt)를 부른다.
// 클릭으로 건너뛰기(skip)하면 진행 중인 연출이 바로 끝난다.

export const ease = {
  linear: (t) => t,
  inQuad: (t) => t * t,
  outQuad: (t) => t * (2 - t),
  inOutQuad: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outBack: (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
  outBounce: (t) => {
    const n1 = 7.5625, d1 = 2.75;
    if (t < 1 / d1) return n1 * t * t;
    if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
    if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
    return n1 * (t -= 2.625 / d1) * t + 0.984375;
  },
  outElastic: (t) => (t === 0 || t === 1 ? t : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI) / 3) + 1),
};

class Animator {
  constructor() {
    this.tweens = new Set();
    this.speed = 1;      // 1.5면 1.5배 빠르게
    this.skipping = false;
    this.light = false;  // 가벼운 모드
    this.onFrame = new Set();
  }

  // duration: 초. fn(진행률 0∼1). 끝나면 Promise가 풀린다.
  tween(duration, fn, easing = ease.linear) {
    return new Promise((resolve) => {
      const tw = { t: 0, d: Math.max(0.0001, duration / this.speed), fn, easing, resolve };
      if (this.skipping || duration <= 0) {
        try { fn(1); } catch (e) { console.error(e); }
        resolve();
        return;
      }
      try { fn(0); } catch (e) { console.error(e); }
      this.tweens.add(tw);
    });
  }

  wait(seconds) {
    return this.tween(seconds, () => {});
  }

  update(dt) {
    for (const f of this.onFrame) {
      try { f(dt); } catch (e) { console.error(e); }
    }
    for (const tw of [...this.tweens]) {
      tw.t += dt;
      const p = Math.min(1, tw.t / tw.d);
      try { tw.fn(tw.easing(p)); } catch (e) { console.error(e); }
      if (p >= 1) {
        this.tweens.delete(tw);
        tw.resolve();
      }
    }
  }

  // 진행 중인 연출을 모두 끝낸다
  skipAll() {
    for (const tw of [...this.tweens]) {
      try { tw.fn(tw.easing(1)); } catch (e) { console.error(e); }
      this.tweens.delete(tw);
      tw.resolve();
    }
  }

  get busy() {
    return this.tweens.size > 0;
  }
}

export const anim = new Animator();

export function lerp(a, b, t) {
  return a + (b - a) * t;
}
