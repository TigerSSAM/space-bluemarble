// 건물·카드·사건 애니메이션, 파티클
import * as THREE from 'three';
import { anim, ease, lerp } from './anim.js';
import { dotTexture, windowTexture, auroraTexture, glowTexture, seeded } from './textures.js';

// ───────────────────────── 파티클 ─────────────────────────

const PVS = `
attribute float size;
attribute vec4 pcolor;
varying vec4 vColor;
void main() {
  vColor = pcolor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * (300.0 / -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const PFS = `
uniform sampler2D map;
varying vec4 vColor;
void main() {
  vec4 t = texture2D(map, gl_PointCoord);
  gl_FragColor = vec4(vColor.rgb, vColor.a * t.a);
  if (gl_FragColor.a < 0.01) discard;
}`;

export class Particles {
  constructor(scene, max = 2500) {
    this.max = max;
    this.list = [];
    this.limit = max;
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1000);
    this.geo = geo;
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: dotTexture() } },
      vertexShader: PVS, fragmentShader: PFS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    scene.add(this.points);
    // 연기처럼 어두운 파티클은 일반 섞기로
    const mat2 = mat.clone();
    mat2.blending = THREE.NormalBlending;
    mat2.uniforms = { map: { value: mat.uniforms.map.value } };
    this.geo2 = geo.clone();
    this.pos2 = this.geo2.attributes.position.array;
    this.col2 = this.geo2.attributes.pcolor.array;
    this.size2 = this.geo2.attributes.size.array;
    this.points2 = new THREE.Points(this.geo2, mat2);
    this.points2.frustumCulled = false;
    scene.add(this.points2);
  }

  setLight(light) {
    this.limit = light ? Math.floor(this.max * 0.3) : this.max;
  }

  // o: { pos, vel, spread, count, life, color, color2, size, gravity, drag, normal(어두운 섞기) }
  emit(o) {
    const n = Math.max(1, Math.round((o.count || 10) * (this.limit < this.max ? 0.35 : 1)));
    const c1 = new THREE.Color(o.color || '#ffffff');
    const c2 = new THREE.Color(o.color2 || o.color || '#ffffff');
    for (let i = 0; i < n; i++) {
      if (this.list.length >= this.limit) this.list.shift();
      const sp = o.spread ?? 1;
      const v = new THREE.Vector3(
        (o.vel ? o.vel.x : 0) + (Math.random() - 0.5) * 2 * sp,
        (o.vel ? o.vel.y : 0) + (Math.random() - 0.5) * 2 * sp * (o.flatY ? 0.2 : 1),
        (o.vel ? o.vel.z : 0) + (Math.random() - 0.5) * 2 * sp,
      );
      const p = o.pos.clone();
      if (o.jitter) p.add(new THREE.Vector3((Math.random() - 0.5) * o.jitter, (Math.random() - 0.5) * o.jitter, (Math.random() - 0.5) * o.jitter));
      const life = (o.life || 1) * (0.6 + Math.random() * 0.6);
      this.list.push({
        p, v, life, max: life, c1, c2, size: (o.size || 0.3) * (0.6 + Math.random() * 0.8),
        g: o.gravity || 0, drag: o.drag ?? 0.98, normal: !!o.normal, alpha: o.alpha ?? 1,
      });
    }
  }

  update(dt) {
    let a = 0, b = 0;
    const tmp = new THREE.Color();
    const alive = [];
    for (const q of this.list) {
      q.life -= dt;
      if (q.life <= 0) continue;
      alive.push(q);
      q.v.y -= q.g * dt;
      q.v.multiplyScalar(Math.pow(q.drag, dt * 60));
      q.p.addScaledVector(q.v, dt);
      const k = q.life / q.max;
      tmp.copy(q.c2).lerp(q.c1, k);
      if (q.normal) {
        if (b >= this.max) continue;
        this.pos2[b * 3] = q.p.x; this.pos2[b * 3 + 1] = q.p.y; this.pos2[b * 3 + 2] = q.p.z;
        this.col2[b * 4] = tmp.r; this.col2[b * 4 + 1] = tmp.g; this.col2[b * 4 + 2] = tmp.b; this.col2[b * 4 + 3] = k * q.alpha;
        this.size2[b] = q.size * (1.6 - k * 0.6);
        b++;
      } else {
        if (a >= this.max) continue;
        this.pos[a * 3] = q.p.x; this.pos[a * 3 + 1] = q.p.y; this.pos[a * 3 + 2] = q.p.z;
        this.col[a * 4] = tmp.r; this.col[a * 4 + 1] = tmp.g; this.col[a * 4 + 2] = tmp.b; this.col[a * 4 + 3] = Math.min(1, k * 1.5) * q.alpha;
        this.size[a] = q.size;
        a++;
      }
    }
    this.list = alive;
    this.geo.setDrawRange(0, a);
    this.geo2.setDrawRange(0, b);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.pcolor.needsUpdate = true;
    this.geo.attributes.size.needsUpdate = true;
    this.geo2.attributes.position.needsUpdate = true;
    this.geo2.attributes.pcolor.needsUpdate = true;
    this.geo2.attributes.size.needsUpdate = true;
  }
}

// ───────────────────────── 건물 모형 ─────────────────────────

const M = {
  metal: () => new THREE.MeshStandardMaterial({ color: 0xc9ced8, metalness: 0.6, roughness: 0.35 }),
  dark: () => new THREE.MeshStandardMaterial({ color: 0x3b4256, metalness: 0.4, roughness: 0.6 }),
  white: () => new THREE.MeshStandardMaterial({ color: 0xf1f3f8, metalness: 0.1, roughness: 0.5 }),
  panel: () => new THREE.MeshStandardMaterial({ color: 0x2747a8, metalness: 0.5, roughness: 0.3, emissive: 0x0a1a55, emissiveIntensity: 0.6 }),
  glow: (c) => new THREE.MeshBasicMaterial({ color: c }),
};

export function makeRover(color = 0xf5b041) {
  const g = new THREE.Group();
  g.name = 'rover';
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.3), new THREE.MeshStandardMaterial({ color, metalness: 0.3, roughness: 0.5 }));
  body.position.y = 0.17;
  body.castShadow = true;
  g.add(body);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.24), M.panel());
  deck.position.y = 0.27;
  g.add(deck);
  const wheelGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.06, 12);
  const wheelMat = M.dark();
  for (const [x, z] of [[-0.15, 0.17], [0.15, 0.17], [-0.15, -0.17], [0.15, -0.17]]) {
    const w = new THREE.Mesh(wheelGeo, wheelMat);
    w.rotation.x = Math.PI / 2;
    w.position.set(x, 0.075, z);
    g.add(w);
  }
  // 안테나(접혀 있다가 펴짐)
  const mast = new THREE.Group();
  mast.name = 'antenna';
  mast.position.set(0.12, 0.29, 0);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 6), M.metal());
  pole.position.y = 0.15;
  mast.add(pole);
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), M.white());
  dish.rotation.x = Math.PI;
  dish.position.y = 0.31;
  mast.add(dish);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), M.glow(0xff5050));
  tip.position.y = 0.33;
  tip.name = 'tip';
  mast.add(tip);
  g.add(mast);
  return g;
}

export function makeBase() {
  const g = new THREE.Group();
  g.name = 'base';
  const scaffold = new THREE.Group();
  scaffold.name = 'scaffold';
  const barMat = M.metal();
  const barGeo = new THREE.BoxGeometry(0.03, 0.5, 0.03);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const b = new THREE.Mesh(barGeo, barMat);
    b.position.set(Math.cos(a) * 0.36, 0.25, Math.sin(a) * 0.36);
    scaffold.add(b);
  }
  const ringGeo = new THREE.TorusGeometry(0.36, 0.015, 6, 24);
  for (const y of [0.15, 0.35]) {
    const r = new THREE.Mesh(ringGeo, barMat);
    r.rotation.x = Math.PI / 2;
    r.position.y = y;
    scaffold.add(r);
  }
  g.add(scaffold);
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.45, 0.06, 24), M.dark());
  floor.position.y = 0.03;
  g.add(floor);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.4, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xbfe3ff, metalness: 0.2, roughness: 0.15, transparent: true, opacity: 0.55 }),
  );
  dome.name = 'dome';
  dome.position.y = 0.05;
  dome.castShadow = true;
  g.add(dome);
  const lights = new THREE.Group();
  lights.name = 'lights';
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshBasicMaterial({ color: 0x333333 }));
    l.position.set(Math.cos(a) * 0.3, 0.1 + (i % 2) * 0.12, Math.sin(a) * 0.3);
    lights.add(l);
  }
  g.add(lights);
  return g;
}

let winTex = null;
export function makeCity() {
  const g = new THREE.Group();
  g.name = 'city';
  if (!winTex) winTex = windowTexture();
  const specs = [[-0.28, -0.2, 0.55], [0.0, -0.28, 0.8], [0.27, -0.18, 0.62], [-0.15, 0.1, 0.42], [0.18, 0.12, 0.5]];
  specs.forEach(([x, z, h], i) => {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x8b93b5, metalness: 0.5, roughness: 0.4,
      emissive: 0xffffff, emissiveMap: winTex, emissiveIntensity: 0,
    });
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.17, h, 0.17), mat);
    b.position.set(x, h / 2, z);
    b.castShadow = true;
    b.userData.h = h;
    b.name = 'tower' + i;
    g.add(b);
  });
  return g;
}

export function makeStation() {
  const g = new THREE.Group();
  g.name = 'station';
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.28, 10), M.white());
  core.rotation.z = Math.PI / 2;
  g.add(core);
  const hab = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.025, 8, 20), M.metal());
  hab.rotation.y = Math.PI / 2;
  g.add(hab);
  for (const s of [-1, 1]) {
    const arm = new THREE.Group();
    arm.name = s < 0 ? 'panelL' : 'panelR';
    arm.position.x = 0.14 * s;
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.01, 0.12), M.panel());
    panel.position.x = 0.13 * s;
    arm.add(panel);
    g.add(arm);
  }
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), M.glow(0x7cf7ff));
  beacon.position.y = 0.08;
  g.add(beacon);
  return g;
}

// ───────────────────────── 이펙트 묶음 ─────────────────────────

export class Effects {
  constructor(board) {
    this.board = board;
    this.scene = board.scene;
    this.particles = new Particles(this.scene, 2500);
    this.auroraTex = null;
    this.prominenceTimer = 0;
    anim.onFrame.add((dt) => this.update(dt));
  }

  setLight(light) {
    this.particles.setLight(light);
  }

  update(dt) {
    this.particles.update(dt);
    // 태양 활동 활발: 테두리에 홍염 불꽃
    const b = this.board;
    if (b.sunStage === 2 && b.sun) {
      this.prominenceTimer -= dt;
      if (this.prominenceTimer <= 0) {
        this.prominenceTimer = anim.light ? 0.25 : 0.06;
        const camDir = b.camera.position.clone().sub(b.sunPos).normalize();
        const side = new THREE.Vector3().crossVectors(camDir, new THREE.Vector3(0, 1, 0)).normalize();
        const up = new THREE.Vector3().crossVectors(side, camDir).normalize();
        const a = Math.random() * Math.PI * 2;
        const dir = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
        const pos = b.sunPos.clone().addScaledVector(dir, b.sunRadius * 0.98);
        this.particles.emit({ pos, vel: dir.clone().multiplyScalar(0.9), spread: 0.25, count: 3, life: 1.1, color: '#ffdd66', color2: '#ff3300', size: 0.55, gravity: 0, drag: 0.97 });
      }
    }
  }

  dust(pos, count = 30) {
    this.particles.emit({ pos, vel: new THREE.Vector3(0, 0.4, 0), spread: 0.9, flatY: true, count, life: 0.9, color: '#cdb79e', color2: '#6b5a4a', size: 0.22, drag: 0.92, normal: true, alpha: 0.8 });
  }

  sparks(pos, color = '#ffe28a', count = 30) {
    this.particles.emit({ pos, spread: 2.2, count, life: 0.7, color, color2: '#ff6a00', size: 0.18, gravity: 2, drag: 0.95 });
  }

  burst(pos, color = '#ffffff', count = 60, size = 0.3) {
    this.particles.emit({ pos, spread: 3, count, life: 0.9, color, color2: color, size, drag: 0.93 });
  }

  firework(pos, color) {
    const c = color || ['#ff5e7e', '#ffd166', '#06d6a0', '#4cc9f0', '#c77dff'][Math.floor(Math.random() * 5)];
    this.particles.emit({ pos, spread: 3.2, count: 90, life: 1.4, color: '#ffffff', color2: c, size: 0.28, gravity: 1.2, drag: 0.95 });
  }

  smoke(pos) {
    this.particles.emit({ pos, vel: new THREE.Vector3(0, 0.8, 0), spread: 0.3, count: 6, life: 1.6, color: '#777777', color2: '#222222', size: 0.6, drag: 0.97, normal: true, alpha: 0.6 });
  }

  flame(pos, dir = new THREE.Vector3(0, -1, 0)) {
    this.particles.emit({ pos, vel: dir.clone().multiplyScalar(1.8), spread: 0.25, count: 3, life: 0.35, color: '#ffe08a', color2: '#ff3d00', size: 0.25, drag: 0.9 });
  }

  zap(pos) {
    this.particles.emit({ pos, spread: 1.5, count: 25, life: 0.3, color: '#bfe8ff', color2: '#5aa0ff', size: 0.16, drag: 0.85, jitter: 0.6 });
  }

  // 건물 짓기 연출. group: 칸의 건물 묶음(보드가 만든 위치 기준)
  async buildRover(holder, model) {
    const parachute = new THREE.Group();
    const canopy = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xff7043, side: THREE.DoubleSide, roughness: 0.8 }),
    );
    canopy.position.y = 0.75;
    parachute.add(canopy);
    const lineMat = new THREE.LineBasicMaterial({ color: 0xffffff });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(Math.cos(a) * 0.3, 0.75, Math.sin(a) * 0.3), new THREE.Vector3(0, 0.3, 0)]);
      parachute.add(new THREE.Line(geo, lineMat));
    }
    const drop = new THREE.Group();
    drop.add(model);
    drop.add(parachute);
    holder.add(drop);
    const antenna = model.getObjectByName('antenna');
    if (antenna) antenna.rotation.z = Math.PI / 2;
    await anim.tween(0.85, (t) => {
      drop.position.y = lerp(4, 0, t);
      drop.rotation.y = (1 - t) * 1.5;
      canopy.scale.setScalar(Math.min(1, t * 4));
    }, ease.outQuad);
    // 착지: 먼지
    holder.remove(drop);
    holder.add(model);
    const wp = new THREE.Vector3();
    model.getWorldPosition(wp);
    this.dust(wp, 26);
    await anim.tween(0.35, (t) => {
      if (antenna) antenna.rotation.z = (1 - t) * Math.PI / 2;
    }, ease.outBack);
  }

  async buildBase(holder, model) {
    holder.add(model);
    const scaffold = model.getObjectByName('scaffold');
    const dome = model.getObjectByName('dome');
    const lights = model.getObjectByName('lights');
    dome.scale.setScalar(0.001);
    await anim.tween(0.5, (t) => { scaffold.scale.set(1, Math.max(0.001, t), 1); }, ease.outCubic);
    await anim.tween(0.45, (t) => { dome.scale.setScalar(Math.max(0.001, t)); }, ease.outBack);
    await anim.tween(0.3, (t) => {
      lights.children.forEach((l, i) => { if (t > i / lights.children.length) l.material.color.set(0xfff1a8); });
    });
    const wp = new THREE.Vector3();
    model.getWorldPosition(wp);
    this.sparks(wp.add(new THREE.Vector3(0, 0.4, 0)), '#fff1a8', 18);
  }

  async buildCity(holder, model) {
    holder.add(model);
    const towers = model.children.filter((c) => c.name.startsWith('tower'));
    towers.forEach((t) => { t.scale.y = 0.001; t.position.y = 0; });
    for (const tw of towers) {
      const h = tw.userData.h;
      await anim.tween(0.18, (t) => {
        tw.scale.y = Math.max(0.001, t);
        tw.position.y = (h * t) / 2;
      }, ease.outBack);
    }
    await anim.tween(0.3, (t) => { towers.forEach((tw) => { tw.material.emissiveIntensity = t * 0.9; }); });
    const wp = new THREE.Vector3();
    model.getWorldPosition(wp);
    for (let i = 0; i < 3; i++) {
      this.firework(wp.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.5, 1.6 + Math.random(), (Math.random() - 0.5) * 1.5)));
      await anim.wait(0.15);
    }
  }

  // 궤도 정거장: 날아와 행성 궤도에 도킹하고 전지판을 편다
  async buildStation(orbitPivot, model, radius) {
    const panels = [model.getObjectByName('panelL'), model.getObjectByName('panelR')];
    panels.forEach((p) => p && p.scale.set(0.05, 1, 1));
    orbitPivot.add(model);
    const start = new THREE.Vector3(radius * 6, 3, radius * 4);
    const end = new THREE.Vector3(radius, 0, 0);
    await anim.tween(0.9, (t) => {
      model.position.lerpVectors(start, end, t);
      model.rotation.y = (1 - t) * 3;
    }, ease.outCubic);
    await anim.tween(0.4, (t) => { panels.forEach((p) => p && p.scale.set(Math.max(0.05, t), 1, 1)); }, ease.outBack);
  }

  // 태양풍 철거: 지직거리는 전기 효과 후 부서져 사라짐
  async demolish(model) {
    if (!model) return;
    const wp = new THREE.Vector3();
    model.getWorldPosition(wp);
    const mats = [];
    model.traverse((o) => { if (o.material) { o.material = o.material.clone(); mats.push(o.material); } });
    for (let i = 0; i < 6; i++) {
      this.zap(wp.clone().add(new THREE.Vector3(0, 0.2, 0)));
      model.visible = i % 2 === 0;
      await anim.wait(0.08);
    }
    model.visible = true;
    this.sparks(wp, '#9fd0ff', 30);
    await anim.tween(0.45, (t) => {
      model.scale.setScalar(Math.max(0.001, 1 - t));
      model.rotation.z = t * 1.2;
      mats.forEach((m) => { m.transparent = true; m.opacity = 1 - t; });
    });
    if (model.parent) model.parent.remove(model);
  }

  // 동전이 날아감
  async coinFlight(from, to, count = 6) {
    const geo = new THREE.CylinderGeometry(0.12, 0.12, 0.03, 16);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffcc33, metalness: 0.8, roughness: 0.25, emissive: 0x5a3c00 });
    const coins = [];
    const n = anim.light ? Math.min(3, count) : count;
    for (let i = 0; i < n; i++) {
      const c = new THREE.Mesh(geo, mat);
      c.visible = false;
      this.scene.add(c);
      coins.push(c);
    }
    const tasks = coins.map((c, i) => (async () => {
      await anim.wait(i * 0.07);
      c.visible = true;
      await anim.tween(0.6, (t) => {
        c.position.lerpVectors(from, to, t);
        c.position.y += Math.sin(t * Math.PI) * 2.2;
        c.rotation.x = t * 10;
      }, ease.inOutQuad);
      this.scene.remove(c);
    })());
    await Promise.all(tasks);
    this.sparks(to.clone(), '#ffd84a', 12);
  }

  // 오로라: 하늘에 초록 커튼 빛이 일렁인다
  async aurora(duration = 2.4) {
    if (!this.auroraTex) this.auroraTex = auroraTexture();
    const group = new THREE.Group();
    const mats = [];
    for (let i = 0; i < 3; i++) {
      const geo = new THREE.PlaneGeometry(30, 8, 40, 1);
      const mat = new THREE.MeshBasicMaterial({ map: this.auroraTex, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      mats.push(mat);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(0, 9 + i * 1.2, -8 - i * 3);
      m.userData.base = geo.attributes.position.array.slice();
      group.add(m);
    }
    this.scene.add(group);
    let time = 0;
    await anim.tween(duration, (t) => {
      time += 0.016;
      const fade = t < 0.2 ? t / 0.2 : t > 0.8 ? (1 - t) / 0.2 : 1;
      group.children.forEach((m, i) => {
        m.material.opacity = 0.8 * fade;
        const arr = m.geometry.attributes.position.array;
        const base = m.userData.base;
        for (let k = 0; k < arr.length; k += 3) {
          arr[k + 2] = base[k + 2] + Math.sin(base[k] * 0.35 + t * 8 + i) * 1.2;
        }
        m.geometry.attributes.position.needsUpdate = true;
      });
    });
    this.scene.remove(group);
  }

  // 태양풍: 태양에서 입자 흐름이 말 쪽으로 몰려온다
  async solarWind(target) {
    const b = this.board;
    const from = b.sunPos.clone();
    const dir = target.clone().sub(from);
    const len = dir.length();
    dir.normalize();
    await anim.tween(1.6, () => {
      for (let k = 0; k < (anim.light ? 1 : 4); k++) {
        const p = from.clone().addScaledVector(dir, b.sunRadius);
        this.particles.emit({ pos: p, vel: dir.clone().multiplyScalar(len * 0.9), spread: 0.35, count: 2, life: 1.1, color: '#ffe9a8', color2: '#ff8a3d', size: 0.22, drag: 1 });
      }
    });
  }

  // 플레어: 태양에서 섬광
  async flare() {
    const b = this.board;
    const glow = b.sunGlow;
    const s0 = glow.scale.x;
    this.burst(b.sunPos.clone(), '#fff6d0', 90, 0.5);
    await anim.tween(0.8, (t) => {
      const k = Math.sin(t * Math.PI);
      glow.scale.setScalar(s0 * (1 + k * 1.6));
      glow.material.opacity = 0.9 + k * 0.1;
    });
    glow.scale.setScalar(s0);
  }

  // 파산: 말이 연기를 내며 천천히 떨어진다
  async sinkPiece(piece) {
    const y0 = piece.position.y;
    await anim.tween(1.8, (t) => {
      piece.position.y = y0 - t * 1.6;
      piece.rotation.z = t * 0.9;
      if (Math.random() < 0.5) {
        const wp = new THREE.Vector3();
        piece.getWorldPosition(wp);
        this.smoke(wp.add(new THREE.Vector3(0, 0.6, 0)));
      }
    }, ease.inQuad);
    piece.visible = false;
  }

  async fireworksShow(center, seconds = 3) {
    const n = Math.round(seconds * (anim.light ? 2 : 5));
    for (let i = 0; i < n; i++) {
      this.firework(center.clone().add(new THREE.Vector3((Math.random() - 0.5) * 16, 4 + Math.random() * 5, (Math.random() - 0.5) * 12)));
      await anim.wait(seconds / n);
    }
  }
}

export function glowSprite(color = 'rgba(255,230,140,1)', size = 1) {
  const mat = new THREE.SpriteMaterial({ map: glowTexture(color, 'rgba(0,0,0,0)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const s = new THREE.Sprite(mat);
  s.scale.setScalar(size);
  return s;
}

export { seeded };
