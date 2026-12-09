// 3D 보드, 칸, 천체, 말, 주사위, 카메라
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TILES, PLAYER_COLORS, BOARD_SIZE, MOON_PHASES } from '../data/board.js';
import {
  planetTexture, ringTexture, sunTexture, tileTexture, labelTexture, diceFaceTexture, textSprite, seeded,
} from './textures.js';
import { anim, ease, lerp } from './anim.js';
import { Effects, makeRover, makeBase, makeCity, makeStation, glowSprite } from './effects.js';

export const CELL = 3;
const TILE_SIZE = 2.8;
const TILE_H = 0.25;
const PLANET_Y = 1.45;

// 크기는 순서만 반영(수성 < 화성 < 금성 < 지구 < 해왕성 < 천왕성 < 토성 < 목성)
const SIZES = {
  mercury: 0.36, mars: 0.43, venus: 0.5, earth: 0.56, neptune: 0.64, uranus: 0.69,
  saturn: 0.74, jupiter: 0.82, pluto: 0.2, moon: 0.3, comet: 0.2, asteroid: 0.22,
};

function gridOf(i) {
  if (i === 0) return [6, 6];
  if (i < 6) return [6 - i, 6];
  if (i === 6) return [0, 6];
  if (i < 12) return [0, 6 - (i - 6)];
  if (i === 12) return [0, 0];
  if (i < 18) return [i - 12, 0];
  if (i === 18) return [6, 0];
  return [6, i - 18];
}

export function tileCenter(i) {
  const [gx, gz] = gridOf(i);
  return new THREE.Vector3((gx - 3) * CELL, 0, (gz - 3) * CELL);
}

// 말 자리(자리 번호별 고정)
const SLOTS = [[-0.85, -0.55], [0.85, -0.55], [-0.85, 0.12], [0.85, 0.12]];

export class BoardView {
  constructor(container) {
    this.container = container;
    this.light = false;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x02030a);
    this.camera = new THREE.PerspectiveCamera(42, container.clientWidth / container.clientHeight, 0.1, 600);
    this.camera.position.set(0, 21, 19);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 12;
    this.controls.maxDistance = 46;
    this.controls.minPolarAngle = 0.12;
    this.controls.maxPolarAngle = 1.2;
    this.controls.target.set(0, 0, 0);
    this.controls.addEventListener('start', () => { this.userActive = true; this.distAnim = null; this.homeAnim = false; });
    this.controls.addEventListener('end', () => { this.userActive = false; this.userDist = this.camDist(); });
    this.userDist = this.camDist();
    this.homeOffset = this.camera.position.clone(); // 처음 시점(보드 전체가 보이는 방향·거리)
    this.homeAnim = false;
    this.followTarget = new THREE.Vector3();
    this.follow = false;
    this.distAnim = null;

    this.tileMeshes = [];
    this.tileGroups = [];
    this.celestials = {};
    this.buildings = {};    // tileId → { holder, orbit, models: {rover, base, city, station} }
    this.levels = {};
    this.owners = {};
    this.pieces = {};       // pid → group
    this.pieceSeat = {};
    this.spinners = [];
    this.sunStage = 1;
    this.sunPos = new THREE.Vector3(0, 3.2, -1.2);
    this.sunRadius = 1.9;
    this.moonPhase = 0;

    this.buildLights();
    this.buildStars();
    this.buildBoard();
    this.buildCenter();
    this.buildDice();
    this.effects = new Effects(this);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.clock = new THREE.Clock();
    this.onTileClick = null;
    this.setupPicking();

    window.addEventListener('resize', () => this.resize());
    this.renderer.setAnimationLoop(() => this.frame());

    // 화면이 그려지지 않을 때(탭이 가려짐, 창 최소화 등)도 연출 시간이 흐르게 한다.
    // 그렇지 않으면 방장 기기의 연출이 멈춰 방 전체 게임이 멈출 수 있다
    this.lastFrameAt = performance.now();
    this.fallbackAt = this.lastFrameAt;
    setInterval(() => {
      const now = performance.now();
      if (now - this.lastFrameAt < 400) { this.fallbackAt = now; return; }
      let left = Math.min(2, (now - this.fallbackAt) / 1000);
      this.fallbackAt = now;
      while (left > 0) {
        const d = Math.min(0.05, left);
        anim.update(d);
        left -= d;
      }
    }, 200);
  }

  // ───────────── 기본 장면 ─────────────

  buildLights() {
    this.scene.add(new THREE.AmbientLight(0x8090b0, 0.55));
    const hemi = new THREE.HemisphereLight(0x9fb8ff, 0x1a1020, 0.35);
    this.scene.add(hemi);
    this.sunLight = new THREE.PointLight(0xfff0d0, 2.4, 0, 0);
    this.sunLight.position.copy(new THREE.Vector3(0, 3.2, -1.2));
    this.scene.add(this.sunLight);
    const dir = new THREE.DirectionalLight(0xffffff, 0.85);
    dir.position.set(8, 22, 14);
    dir.castShadow = true;
    dir.shadow.mapSize.set(2048, 2048);
    const sc = dir.shadow.camera;
    sc.left = -14; sc.right = 14; sc.top = 14; sc.bottom = -14; sc.near = 1; sc.far = 60;
    dir.shadow.bias = -0.0008;
    this.dirLight = dir;
    this.scene.add(dir);
  }

  buildStars() {
    const n = 2600;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const rnd = seeded(77);
    for (let i = 0; i < n; i++) {
      const u = rnd() * 2 - 1;
      const th = rnd() * Math.PI * 2;
      const r = 160 + rnd() * 60;
      const s = Math.sqrt(1 - u * u);
      pos[i * 3] = r * s * Math.cos(th);
      pos[i * 3 + 1] = r * u;
      pos[i * 3 + 2] = r * s * Math.sin(th);
      const tint = rnd();
      const c = tint < 0.15 ? [0.75, 0.82, 1] : tint < 0.25 ? [1, 0.88, 0.75] : [1, 1, 1];
      const b = 0.5 + rnd() * 0.5;
      col[i * 3] = c[0] * b; col[i * 3 + 1] = c[1] * b; col[i * 3 + 2] = c[2] * b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({ size: 1.1, vertexColors: true, sizeAttenuation: true, transparent: true, opacity: 0.95, depthWrite: false });
    this.stars = new THREE.Points(geo, mat);
    this.scene.add(this.stars);
  }

  buildBoard() {
    this.boardGroup = new THREE.Group();
    this.scene.add(this.boardGroup);
    // 가운데 판(유리 같은 원판 + 궤도 무늬)
    const inner = new THREE.Mesh(
      new THREE.BoxGeometry(CELL * 5 - 0.3, 0.12, CELL * 5 - 0.3),
      new THREE.MeshStandardMaterial({ color: 0x0b1330, metalness: 0.3, roughness: 0.6, transparent: true, opacity: 0.88 }),
    );
    inner.position.y = -0.1;
    inner.receiveShadow = true;
    this.boardGroup.add(inner);
    for (let r = 2.5; r <= 7; r += 1.5) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(r - 0.02, r + 0.02, 96),
        new THREE.MeshBasicMaterial({ color: 0x3a5bbf, transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(this.sunPos.x, -0.03, this.sunPos.z);
      this.boardGroup.add(ring);
    }
    // 바깥 테두리
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(CELL * 7 + 0.6, 0.18, CELL * 7 + 0.6),
      new THREE.MeshStandardMaterial({ color: 0x141a33, metalness: 0.6, roughness: 0.4 }),
    );
    frame.position.y = -0.2;
    frame.receiveShadow = true;
    this.boardGroup.add(frame);

    const sideMat = new THREE.MeshStandardMaterial({ color: 0x1b2242, metalness: 0.5, roughness: 0.45 });
    for (const t of TILES) {
      const g = new THREE.Group();
      g.position.copy(tileCenter(t.id));
      const body = new THREE.Mesh(new THREE.BoxGeometry(TILE_SIZE, TILE_H, TILE_SIZE), sideMat);
      body.position.y = TILE_H / 2 - 0.05;
      body.receiveShadow = true;
      body.castShadow = false;
      body.userData.tile = t.id;
      g.add(body);
      const top = new THREE.Mesh(
        new THREE.PlaneGeometry(TILE_SIZE - 0.06, TILE_SIZE - 0.06),
        new THREE.MeshStandardMaterial({ map: tileTexture(t), roughness: 0.75, metalness: 0.05 }),
      );
      top.rotation.x = -Math.PI / 2;
      top.position.y = TILE_H - 0.05 + 0.003;
      top.receiveShadow = true;
      top.userData.tile = t.id;
      g.add(top);
      // 주인 표시 테두리(처음엔 숨김)
      const border = new THREE.Mesh(
        new THREE.RingGeometry(1.28, 1.42, 4, 1, Math.PI / 4),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
      );
      border.rotation.x = -Math.PI / 2;
      border.position.y = TILE_H - 0.03;
      border.scale.set(1.414, 1.414, 1);
      border.visible = false;
      border.name = 'border';
      g.add(border);
      this.boardGroup.add(g);
      this.tileGroups[t.id] = g;
      this.tileMeshes.push(body, top);

      if (t.type === 'land') this.addCelestial(t, g);
      else this.addCornerDecor(t, g);

      const holder = new THREE.Group();
      holder.position.set(0, TILE_H - 0.05, -0.15);
      g.add(holder);
      this.buildings[t.id] = { holder, models: {} };
    }
  }

  addCelestial(t, g) {
    const key = t.key;
    const r = SIZES[key] || 0.3;
    const pivot = new THREE.Group();
    pivot.position.set(0, PLANET_Y, -0.35);
    g.add(pivot);
    const info = { pivot, key, radius: r };

    if (key === 'asteroid') {
      const rnd = seeded(31);
      const rocks = new THREE.Group();
      const tex = planetTexture('asteroid');
      for (let i = 0; i < 5; i++) {
        const geo = new THREE.IcosahedronGeometry(0.12 + rnd() * 0.16, 1);
        const p = geo.attributes.position;
        for (let k = 0; k < p.count; k++) {
          const v = new THREE.Vector3().fromBufferAttribute(p, k);
          v.multiplyScalar(0.7 + rnd() * 0.55);
          v.x *= 1 + rnd() * 0.5;
          p.setXYZ(k, v.x, v.y, v.z);
        }
        geo.computeVertexNormals();
        const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, flatShading: true }));
        const a = (i / 5) * Math.PI * 2;
        m.position.set(Math.cos(a) * 0.42, (rnd() - 0.5) * 0.3, Math.sin(a) * 0.42);
        m.castShadow = true;
        m.userData.spin = new THREE.Vector3(rnd(), rnd(), rnd()).multiplyScalar(1.2);
        rocks.add(m);
        this.spinners.push({ obj: m, axis: 'xyz' });
      }
      pivot.add(rocks);
      info.body = rocks;
      info.spin = 0.25;
      this.celestials[t.id] = info;
      return;
    }

    const tilt = new THREE.Group();
    pivot.add(tilt);
    const geo = new THREE.SphereGeometry(r, 40, 24);
    if (key === 'comet') {
      const p = geo.attributes.position;
      const rnd = seeded(5);
      for (let k = 0; k < p.count; k++) {
        const v = new THREE.Vector3().fromBufferAttribute(p, k);
        v.multiplyScalar(0.85 + rnd() * 0.25);
        v.x *= 1.3;
        p.setXYZ(k, v.x, v.y, v.z);
      }
      geo.computeVertexNormals();
    }
    const mat = new THREE.MeshStandardMaterial({ map: planetTexture(key), roughness: 0.9, metalness: 0 });
    if (key === 'venus') { mat.roughness = 1; mat.emissive = new THREE.Color(0x3a2a00); mat.emissiveIntensity = 0.4; }
    if (key === 'comet') { mat.emissive = new THREE.Color(0x2a4a6a); mat.emissiveIntensity = 0.5; }
    const sphere = new THREE.Mesh(geo, mat);
    sphere.castShadow = true;
    tilt.add(sphere);
    info.body = sphere;
    info.tilt = tilt;
    info.spin = 0.4;

    if (key === 'venus') {
      // 두꺼운 대기
      const atm = new THREE.Mesh(new THREE.SphereGeometry(r * 1.08, 32, 16), new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.22 }));
      tilt.add(atm);
    }
    if (key === 'saturn' || key === 'jupiter') {
      const faint = key === 'jupiter';
      const inR = faint ? r * 1.45 : r * 1.3;
      const outR = faint ? r * 1.75 : r * 2.25;
      const rg = new THREE.RingGeometry(inR, outR, 96, 1);
      const pos = rg.attributes.position;
      const uv = rg.attributes.uv;
      for (let k = 0; k < pos.count; k++) {
        const v = new THREE.Vector3().fromBufferAttribute(pos, k);
        uv.setXY(k, (v.length() - inR) / (outR - inR), 0.5);
      }
      const ring = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({
        map: ringTexture(faint), transparent: true, side: THREE.DoubleSide, depthWrite: false, opacity: faint ? 0.55 : 1,
      }));
      ring.rotation.x = -Math.PI / 2;
      tilt.add(ring);
      tilt.rotation.z = key === 'saturn' ? 0.45 : 0.06;
      tilt.rotation.x = key === 'saturn' ? 0.2 : 0;
    }
    if (key === 'uranus') {
      // 자전축이 거의 누운 채 자전
      tilt.rotation.z = THREE.MathUtils.degToRad(98);
      const axis = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, r * 3, 6), new THREE.MeshBasicMaterial({ color: 0xcffaff, transparent: true, opacity: 0.6 }));
      tilt.add(axis);
      info.spin = 0.8;
    }
    if (key === 'comet') {
      const coma = glowSprite('rgba(170,220,255,1)', 1.2);
      tilt.add(coma);
      info.tail = this.makeCometTail(pivot);
    }
    this.celestials[t.id] = info;
  }

  makeCometTail(pivot) {
    const n = 140;
    const pos = new Float32Array(n * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color: 0x9fd8ff, size: 0.16, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.scene.add(pts);
    const seeds = [];
    for (let i = 0; i < n; i++) seeds.push({ t: Math.random(), off: new THREE.Vector3((Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.25) });
    return { pts, seeds, pivot };
  }

  addCornerDecor(t, g) {
    const deco = new THREE.Group();
    deco.position.set(0, TILE_H, -0.35);
    g.add(deco);
    if (t.type === 'start') {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 0.12, 24), new THREE.MeshStandardMaterial({ color: 0x2d6a4f, metalness: 0.5, roughness: 0.4 }));
      pad.position.y = 0.06;
      deco.add(pad);
      const earth = new THREE.Mesh(new THREE.SphereGeometry(0.42, 32, 16), new THREE.MeshStandardMaterial({ map: planetTexture('earth'), roughness: 0.8 }));
      earth.position.y = 1.2;
      deco.add(earth);
      this.spinners.push({ obj: earth, axis: 'y', speed: 0.4 });
    } else if (t.type === 'jail') {
      const dish = new THREE.Mesh(new THREE.SphereGeometry(0.45, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2.4), new THREE.MeshStandardMaterial({ color: 0xd0d4de, side: THREE.DoubleSide, metalness: 0.5 }));
      dish.rotation.x = Math.PI * 0.75;
      dish.position.y = 0.6;
      deco.add(dish);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.6, 8), new THREE.MeshStandardMaterial({ color: 0x777e8c }));
      pole.position.y = 0.3;
      deco.add(pole);
      const x = textSprite('✕ 신호 없음', { color: '#ff8a8a', size: 40, w: 320, h: 80 });
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: x, transparent: true, depthWrite: false }));
      sp.scale.set(1.4, 0.35, 1);
      sp.position.y = 1.35;
      deco.add(sp);
    } else if (t.type === 'fund') {
      this.fundPile = new THREE.Group();
      deco.add(this.fundPile);
      this.fundCoinGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.05, 16);
      this.fundCoinMat = new THREE.MeshStandardMaterial({ color: 0xffcc33, metalness: 0.85, roughness: 0.25, emissive: 0x4a3000 });
      this.fundAnchor = deco;
    } else if (t.type === 'danuri') {
      const probe = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 0.35), new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.8, roughness: 0.3 }));
      probe.add(body);
      for (const s of [-1, 1]) {
        const panel = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.02, 0.3), new THREE.MeshStandardMaterial({ color: 0x2747a8, metalness: 0.5, emissive: 0x0a1a55 }));
        panel.position.x = s * 0.55;
        probe.add(panel);
      }
      const dish = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.1, 16), new THREE.MeshStandardMaterial({ color: 0xffffff }));
      dish.position.y = 0.25;
      probe.add(dish);
      probe.position.y = 1.2;
      deco.add(probe);
      this.spinners.push({ obj: probe, axis: 'y', speed: 0.5 });
    } else if (t.type === 'mission' || t.type === 'event') {
      const color = t.type === 'mission' ? 0x2dd4bf : 0x7aa2ff;
      const card = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.86, 0.04), new THREE.MeshStandardMaterial({ color: t.type === 'mission' ? 0x0b5560 : 0x16205a, emissive: color, emissiveIntensity: 0.35, metalness: 0.4 }));
      card.position.y = 1.1;
      deco.add(card);
      const glow = glowSprite(t.type === 'mission' ? 'rgba(45,212,191,1)' : 'rgba(122,162,255,1)', 1.6);
      glow.position.y = 1.1;
      deco.add(glow);
      this.spinners.push({ obj: card, axis: 'y', speed: 0.9 });
    } else if (t.type === 'blackhole') {
      // 검은 구 + 빛나는 강착 원반(기울어진 고리 두 겹) + 보랏빛 번짐
      const hole = new THREE.Group();
      hole.position.y = 1.05;
      deco.add(hole);
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.34, 32, 16), new THREE.MeshBasicMaterial({ color: 0x000000 }));
      hole.add(core);
      const halo = glowSprite('rgba(170,110,255,1)', 2.1);
      hole.add(halo);
      const disk = new THREE.Group();
      disk.rotation.x = Math.PI / 2 - 0.35;
      hole.add(disk);
      for (const [r1, r2, color, op] of [[0.42, 0.78, 0xffa64d, 0.85], [0.78, 1.0, 0xb06bff, 0.5]]) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(r1, r2, 48, 1),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        disk.add(ring);
      }
      this.spinners.push({ obj: disk, axis: 'y', speed: 1.4 });
      this.blackHoleDisk = disk;
    } else if (t.type === 'timewarp') {
      // 서로 다른 방향으로 도는 고리 세 개와 모래시계 빛
      const warp = new THREE.Group();
      warp.position.y = 1.05;
      deco.add(warp);
      const mat = (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
      const rings = [[0.62, 0x5ff0e0, { x: 0.9, y: 0.4, z: 0 }], [0.5, 0x7aa2ff, { x: 0, y: 1.1, z: 0.6 }], [0.38, 0xc4a5ff, { x: 0.5, y: 0, z: 1.3 }]];
      for (const [r, c, spin] of rings) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.035, 8, 48), mat(c));
        ring.userData.spin = spin;
        warp.add(ring);
        this.spinners.push({ obj: ring, axis: 'xyz' });
      }
      const glass = textSprite('⏳', { color: '#ffffff', bg: 'rgba(0,0,0,0)', size: 72, w: 128, h: 128 });
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glass, transparent: true, depthWrite: false }));
      sp.scale.set(0.55, 0.55, 1);
      warp.add(sp);
      warp.add(glowSprite('rgba(95,240,224,1)', 1.5));
    } else if (t.type === 'observatory') {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.45, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xe8e8f0, metalness: 0.3 }));
      deco.add(dome);
      const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.7, 10), new THREE.MeshStandardMaterial({ color: 0x5b4b9a }));
      scope.position.set(0.1, 0.45, 0);
      scope.rotation.z = -0.7;
      deco.add(scope);
      const star = glowSprite('rgba(200,170,255,1)', 0.8);
      star.position.set(0.45, 1.2, 0);
      deco.add(star);
    }
  }

  buildCenter() {
    // 태양
    this.sunTexSeed = 1;
    const sun = new THREE.Mesh(
      new THREE.SphereGeometry(this.sunRadius, 48, 32),
      new THREE.MeshBasicMaterial({ map: sunTexture(0, 1) }),
    );
    sun.position.copy(this.sunPos);
    this.scene.add(sun);
    this.sun = sun;
    const glow = glowSprite('rgba(255,210,110,1)', this.sunRadius * 5.2);
    glow.position.copy(this.sunPos);
    glow.material.opacity = 0.9;
    this.scene.add(glow);
    this.sunGlow = glow;
    // 흑점(항상 보이는 쪽에 표시하고 천천히 흘러감 = 태양의 자전)
    this.spotGroup = new THREE.Group();
    this.scene.add(this.spotGroup);
    this.spots = [];
    this.setSunStage(1, false);

    // 지구와 달(달 위상 시계)
    this.earthPos = new THREE.Vector3(5.2, 1.4, 3.6);
    const earth = new THREE.Mesh(new THREE.SphereGeometry(SIZES.earth, 40, 24), new THREE.MeshStandardMaterial({ map: planetTexture('earth'), roughness: 0.8 }));
    earth.position.copy(this.earthPos);
    earth.rotation.z = 0.41;
    earth.castShadow = true;
    this.scene.add(earth);
    this.earth = earth;
    this.spinners.push({ obj: earth, axis: 'y', speed: 0.5 });
    this.moonOrbitR = 1.35;
    const orbit = new THREE.Mesh(
      new THREE.RingGeometry(this.moonOrbitR - 0.015, this.moonOrbitR + 0.015, 96),
      new THREE.MeshBasicMaterial({ color: 0x9fb3ff, transparent: true, opacity: 0.45, side: THREE.DoubleSide }),
    );
    orbit.rotation.x = -Math.PI / 2;
    orbit.position.copy(this.earthPos);
    this.scene.add(orbit);
    const moon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 32, 16), new THREE.MeshStandardMaterial({ map: planetTexture('moon'), roughness: 0.95 }));
    this.scene.add(moon);
    this.moon = moon;
    // 6개 위상 자리 표시
    this.phaseMarks = [];
    for (let i = 0; i < 6; i++) {
      const mk = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: 0x6f7fb8 }));
      mk.position.copy(this.moonPosFor(i));
      this.scene.add(mk);
      this.phaseMarks.push(mk);
    }
    this.moonAngle = this.moonAngleFor(0);
    this.placeMoon(this.moonAngle);
    const label = textSprite('지구와 달', { size: 40, w: 300, h: 72, color: '#cfe0ff' });
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: label, transparent: true, depthWrite: false }));
    sp.scale.set(1.6, 0.38, 1);
    sp.position.copy(this.earthPos).add(new THREE.Vector3(0, 1.0, 0));
    this.scene.add(sp);
  }

  moonAngleFor(phase) {
    const toSun = this.sunPos.clone().sub(this.earthPos);
    const base = Math.atan2(-toSun.z, toSun.x); // +y 축 회전 기준 각도
    return base + phase * (Math.PI / 3);
  }

  moonPosFor(phase) {
    const a = this.moonAngleFor(phase);
    return new THREE.Vector3(Math.cos(a) * this.moonOrbitR, 0, -Math.sin(a) * this.moonOrbitR).add(this.earthPos);
  }

  placeMoon(a) {
    this.moon.position.set(this.earthPos.x + Math.cos(a) * this.moonOrbitR, this.earthPos.y, this.earthPos.z - Math.sin(a) * this.moonOrbitR);
    this.moon.lookAt(this.earthPos);
  }

  async setMoonPhase(phase, animate = true) {
    const from = this.moonAngle;
    let to = this.moonAngleFor(phase);
    while (to < from - 0.001) to += Math.PI * 2;
    this.moonPhase = phase;
    this.phaseMarks.forEach((m, i) => m.material.color.set(i === phase ? 0xffffff : 0x6f7fb8));
    if (!animate) { this.moonAngle = to; this.placeMoon(to); return; }
    await anim.tween(0.9, (t) => { this.moonAngle = lerp(from, to, t); this.placeMoon(this.moonAngle); }, ease.inOutCubic);
  }

  setSunStage(stage, regenerate = true) {
    this.sunStage = stage;
    const counts = [1 + Math.round(Math.random()), 4 + Math.round(Math.random()), 8 + Math.round(Math.random() * 2)];
    const n = counts[stage];
    if (regenerate) this.sunTexSeed++;
    this.sun.material.map = sunTexture(0, this.sunTexSeed);
    this.sun.material.needsUpdate = true;
    for (const s of this.spots) this.spotGroup.remove(s.mesh);
    this.spots = [];
    const rnd = seeded(this.sunTexSeed * 13 + stage);
    for (let i = 0; i < n; i++) {
      const size = 0.12 + rnd() * 0.14;
      const g = new THREE.Group();
      const pen = new THREE.Mesh(new THREE.CircleGeometry(size * 1.7, 20), new THREE.MeshBasicMaterial({ color: 0x9a4a10, transparent: true, opacity: 0.75 }));
      const umb = new THREE.Mesh(new THREE.CircleGeometry(size, 20), new THREE.MeshBasicMaterial({ color: 0x221000 }));
      umb.position.z = 0.002;
      g.add(pen, umb);
      this.spotGroup.add(g);
      this.spots.push({
        mesh: g,
        lon: -1.0 + 2.0 * ((i + rnd() * 0.8) / n),
        lat: (rnd() < 0.5 ? -1 : 1) * (0.12 + rnd() * 0.45),
      });
    }
    this.sunGlow.scale.setScalar(this.sunRadius * (stage === 2 ? 6 : stage === 1 ? 5.2 : 4.6));
  }

  updateSpots(dt) {
    const camDir = this.camera.position.clone().sub(this.sunPos);
    camDir.y = 0;
    camDir.normalize();
    const base = Math.atan2(camDir.x, camDir.z);
    for (const s of this.spots) {
      s.lon += dt * 0.03;
      if (s.lon > 1.15) s.lon -= 2.3;
      const lon = base + s.lon;
      const cl = Math.cos(s.lat);
      const dir = new THREE.Vector3(Math.sin(lon) * cl, Math.sin(s.lat), Math.cos(lon) * cl);
      s.mesh.position.copy(this.sunPos).addScaledVector(dir, this.sunRadius * 1.002);
      s.mesh.lookAt(this.sunPos.clone().addScaledVector(dir, this.sunRadius * 2));
      const edge = Math.abs(s.lon) > 0.95 ? Math.max(0, (1.15 - Math.abs(s.lon)) / 0.2) : 1;
      s.mesh.scale.setScalar(Math.max(0.001, edge));
    }
  }

  // ───────────── 주사위 ─────────────

  buildDice() {
    const mats = [2, 5, 1, 6, 3, 4].map((n) => new THREE.MeshStandardMaterial({ map: diceFaceTexture(n), roughness: 0.35, metalness: 0.05 }));
    const geo = new THREE.BoxGeometry(0.9, 0.9, 0.9);
    this.dice = [0, 1].map(() => {
      const m = new THREE.Mesh(geo, mats);
      m.castShadow = true;
      m.visible = false;
      this.scene.add(m);
      return m;
    });
  }

  faceQuat(v) {
    const e = { 1: [0, 0, 0], 6: [Math.PI, 0, 0], 2: [0, 0, Math.PI / 2], 5: [0, 0, -Math.PI / 2], 3: [-Math.PI / 2, 0, 0], 4: [Math.PI / 2, 0, 0] }[v];
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0], e[1], e[2]));
  }

  // 결과를 먼저 정하고 그 숫자로 멈추게 굴린다
  async rollDice(values, nearPid) {
    const piece = this.pieces[nearPid];
    const base = piece ? piece.position.clone().multiplyScalar(0.55) : new THREE.Vector3(0, 0, 3);
    base.y = 0.45;
    const dir = base.clone().setY(0).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    this.focusOn(base, 20, 1.2);
    const tasks = values.map((v, i) => {
      const die = this.dice[i];
      die.visible = true;
      const end = base.clone().addScaledVector(side, values.length === 1 ? 0 : (i === 0 ? -0.7 : 0.7));
      const start = end.clone().addScaledVector(dir, 4).add(new THREE.Vector3((Math.random() - 0.5) * 2, 3.5, 0));
      const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI * 2);
      const qEnd = yaw.multiply(this.faceQuat(v));
      const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      const turns = (3 + Math.random() * 2) * Math.PI * 2;
      const tmp = new THREE.Quaternion();
      return anim.tween(1.15 + i * 0.12, (t) => {
        const e = ease.outCubic(t);
        die.position.lerpVectors(start, end, e);
        const bounce = Math.abs(Math.sin(t * Math.PI * 3)) * Math.pow(1 - t, 2) * 2.2;
        die.position.y = end.y + bounce + (1 - e) * 1.5;
        tmp.setFromAxisAngle(axis, (1 - e) * turns);
        die.quaternion.copy(qEnd).multiply(tmp);
      });
    });
    if (values.length === 1) this.dice[1].visible = false;
    await Promise.all(tasks);
  }

  hideDice() {
    this.dice.forEach((d) => { d.visible = false; });
  }

  // ───────────── 말 ─────────────

  makePiece(seat) {
    const color = PLAYER_COLORS[seat].num;
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color, metalness: 0.4, roughness: 0.35 });
    const pts = [];
    const prof = [[0, 0], [0.13, 0.02], [0.16, 0.12], [0.17, 0.35], [0.15, 0.5], [0.1, 0.62], [0.04, 0.7], [0, 0.72]];
    for (const [x, y] of prof) pts.push(new THREE.Vector2(x, y));
    const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 20), bodyMat);
    body.position.y = 0.12;
    body.castShadow = true;
    g.add(body);
    const win = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), new THREE.MeshStandardMaterial({ color: 0xbfe9ff, emissive: 0x3aa0ff, emissiveIntensity: 0.6 }));
    win.position.set(0, 0.55, 0.13);
    g.add(win);
    const finMat = new THREE.MeshStandardMaterial({ color: 0xf1f3f8, metalness: 0.3 });
    for (let i = 0; i < 3; i++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.2, 0.14), finMat);
      const a = (i / 3) * Math.PI * 2;
      fin.position.set(Math.sin(a) * 0.16, 0.2, Math.cos(a) * 0.16);
      fin.rotation.y = a;
      fin.castShadow = true;
      g.add(fin);
    }
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.35, 12), new THREE.MeshBasicMaterial({ color: 0xffa23a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending }));
    flame.rotation.x = Math.PI;
    flame.position.y = -0.05;
    flame.visible = false;
    flame.name = 'flame';
    g.add(flame);
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture(`${seat + 1}P`, PLAYER_COLORS[seat].hex, seat === 3 ? '#1a1a1a' : '#ffffff'), depthTest: false, transparent: true }));
    label.scale.set(0.62, 0.31, 1);
    label.position.y = 1.15;
    label.renderOrder = 20;
    g.add(label);
    const noSignal = new THREE.Sprite(new THREE.SpriteMaterial({ map: textSprite('📡 신호 없음', { color: '#ffb3b3', bg: 'rgba(60,0,10,0.85)', size: 38, w: 320, h: 72 }), depthTest: false, transparent: true }));
    noSignal.scale.set(1.2, 0.27, 1);
    noSignal.position.y = 1.55;
    noSignal.visible = false;
    noSignal.name = 'noSignal';
    noSignal.renderOrder = 21;
    g.add(noSignal);
    const trapped = new THREE.Sprite(new THREE.SpriteMaterial({ map: textSprite('🕳️ 블랙홀', { color: '#e2ccff', bg: 'rgba(30,0,60,0.85)', size: 38, w: 320, h: 72 }), depthTest: false, transparent: true }));
    trapped.scale.set(1.2, 0.27, 1);
    trapped.position.y = 1.55;
    trapped.visible = false;
    trapped.name = 'trapped';
    trapped.renderOrder = 21;
    g.add(trapped);
    g.userData.seat = seat;
    return g;
  }

  setPlayers(players) {
    for (const pid of Object.keys(this.pieces)) {
      this.scene.remove(this.pieces[pid]);
    }
    this.pieces = {};
    this.pieceSeat = {};
    for (const p of players) {
      const g = this.makePiece(p.seat);
      this.pieces[p.id] = g;
      this.pieceSeat[p.id] = p.seat;
      g.position.copy(this.slotPos(p.pos, p.seat));
      g.visible = !p.bankrupt;
      this.scene.add(g);
    }
  }

  slotPos(tileId, seat) {
    const c = tileCenter(tileId);
    const s = SLOTS[seat % 4];
    return new THREE.Vector3(c.x + s[0], TILE_H - 0.05, c.z + s[1]);
  }

  piecePos(pid) {
    const g = this.pieces[pid];
    return g ? g.position.clone() : new THREE.Vector3();
  }

  setFlame(pid, on) {
    const g = this.pieces[pid];
    if (!g) return;
    g.getObjectByName('flame').visible = on;
  }

  async movePiece(pid, path, onStep) {
    const g = this.pieces[pid];
    if (!g) return;
    const seat = this.pieceSeat[pid];
    this.setFlame(pid, true);
    let i = 0;
    for (const tileId of path) {
      const from = g.position.clone();
      const to = this.slotPos(tileId, seat);
      this.followTo(to);
      const idx = i++;
      await anim.tween(0.24, (t) => {
        g.position.lerpVectors(from, to, t);
        g.position.y = to.y + Math.sin(t * Math.PI) * 0.65;
        if (Math.random() < 0.5) {
          const fp = g.position.clone();
          fp.y -= 0.02;
          this.effects.flame(fp);
        }
      }, ease.inOutQuad);
      if (onStep) onStep(idx, tileId);
    }
    this.setFlame(pid, false);
  }

  async flyPiece(pid, toTile) {
    const g = this.pieces[pid];
    if (!g) return;
    const seat = this.pieceSeat[pid];
    const from = g.position.clone();
    const to = this.slotPos(toTile, seat);
    this.setFlame(pid, true);
    this.followTo(to, 1.2);
    await anim.tween(1.25, (t) => {
      g.position.lerpVectors(from, to, t);
      g.position.y = to.y + Math.sin(t * Math.PI) * 5;
      if (Math.random() < 0.7) this.effects.flame(g.position.clone());
    }, ease.inOutCubic);
    this.setFlame(pid, false);
  }

  placePiece(pid, tileId) {
    const g = this.pieces[pid];
    if (!g) return;
    g.position.copy(this.slotPos(tileId, this.pieceSeat[pid]));
    g.rotation.set(0, 0, 0);
  }

  setNoSignal(pid, on) {
    const g = this.pieces[pid];
    if (!g) return;
    const ns = g.getObjectByName('noSignal');
    ns.userData.on = on;
    ns.visible = on;
  }

  // 블랙홀에 갇힌 말 표시
  setTrapped(pid, on) {
    const g = this.pieces[pid];
    if (!g) return;
    const tr = g.getObjectByName('trapped');
    if (tr) tr.visible = on;
  }

  // 블랙홀로 빨려 들어가는 연출: 칸 위에서 빙글빙글 돌며 작아졌다가 돌아온다
  async swallowPiece(pid, tileId) {
    const g = this.pieces[pid];
    if (!g) return;
    const center = tileCenter(tileId).add(new THREE.Vector3(0, 1.0, -0.35));
    const start = g.position.clone();
    const end = this.slotPos(tileId, this.pieceSeat[pid]);
    this.followTo(center, 1.0);
    await anim.tween(1.1, (t) => {
      const a = t * Math.PI * 5;
      const r = (1 - t) * start.distanceTo(center) * 0.6 + 0.05;
      g.position.set(center.x + Math.cos(a) * r, lerp(start.y, center.y, t), center.z + Math.sin(a) * r);
      g.rotation.y = a;
      g.scale.setScalar(Math.max(0.05, 1 - t * 0.95));
    }, ease.inOutCubic);
    if (this.blackHoleDisk) this.effects.burst(center, '#c08cff', 50, 0.25);
    g.position.copy(end);
    g.rotation.set(0, 0, 0);
    await anim.tween(0.35, (t) => g.scale.setScalar(0.05 + t * 0.95));
    g.scale.setScalar(1);
  }

  // 타임 워프: 사라졌다가 다른 칸에서 나타난다
  async warpPiece(pid, toTile) {
    const g = this.pieces[pid];
    if (!g) return;
    const from = g.position.clone();
    this.effects.burst(from.clone().add(new THREE.Vector3(0, 0.5, 0)), '#5ff0e0', 50, 0.25);
    await anim.tween(0.45, (t) => { g.scale.setScalar(Math.max(0.02, 1 - t)); g.rotation.y = t * 8; });
    const to = this.slotPos(toTile, this.pieceSeat[pid]);
    g.position.copy(to);
    this.followTo(to, 0.8);
    this.effects.burst(to.clone().add(new THREE.Vector3(0, 0.5, 0)), '#5ff0e0', 50, 0.25);
    await anim.tween(0.45, (t) => { g.scale.setScalar(0.02 + t * 0.98); g.rotation.y = (1 - t) * 8; });
    g.scale.setScalar(1);
    g.rotation.set(0, 0, 0);
  }

  // ───────────── 주인과 건물 ─────────────

  setOwner(tileId, seat) {
    const g = this.tileGroups[tileId];
    if (!g) return;
    const border = g.getObjectByName('border');
    let flag = g.getObjectByName('flag');
    if (seat == null || seat < 0) {
      border.visible = false;
      if (flag) g.remove(flag);
      this.owners[tileId] = null;
      return;
    }
    this.owners[tileId] = seat;
    border.visible = true;
    border.material.color.set(PLAYER_COLORS[seat].num);
    if (flag) g.remove(flag);
    flag = new THREE.Group();
    flag.name = 'flag';
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.7, 6), new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 0.6 }));
    pole.position.y = 0.35;
    flag.add(pole);
    const shape = new THREE.Shape();
    shape.moveTo(0, 0); shape.lineTo(0.34, -0.1); shape.lineTo(0, -0.2); shape.lineTo(0, 0);
    const cloth = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color: PLAYER_COLORS[seat].num, side: THREE.DoubleSide, emissive: PLAYER_COLORS[seat].num, emissiveIntensity: 0.3 }));
    cloth.position.y = 0.7;
    flag.add(cloth);
    flag.position.set(-1.12, TILE_H - 0.05, -1.12);
    g.add(flag);
  }

  holderFor(tileId) {
    return this.buildings[tileId];
  }

  stationOrbit(tileId) {
    const info = this.celestials[tileId];
    if (!info) return null;
    if (!info.orbit) {
      info.orbit = new THREE.Group();
      info.pivot.add(info.orbit);
      info.orbit.rotation.x = 0.35;
    }
    return info.orbit;
  }

  clearBuildings(tileId) {
    const b = this.buildings[tileId];
    for (const k of Object.keys(b.models)) {
      const m = b.models[k];
      if (m && m.parent) m.parent.remove(m);
    }
    b.models = {};
  }

  // 레벨에 맞게 건물을 바로 놓기(애니메이션 없음)
  setBuildingsInstant(tileId, level) {
    const t = TILES[tileId];
    this.clearBuildings(tileId);
    this.levels[tileId] = level;
    if (!t || t.type !== 'land' || level <= 0) return;
    const b = this.buildings[tileId];
    if (t.group === 'jovian') {
      const orbit = this.stationOrbit(tileId);
      const m = makeStation();
      m.position.set(this.celestials[tileId].radius * 1.9, 0, 0);
      orbit.add(m);
      b.models.station = m;
      return;
    }
    const order = ['rover', 'base', 'city'];
    for (let l = 1; l <= level; l++) {
      const kind = order[l - 1];
      const m = this.makeBuildingModel(kind);
      this.positionBuilding(kind, m);
      if (kind === 'base') { m.getObjectByName('lights').children.forEach((x) => x.material.color.set(0xfff1a8)); }
      if (kind === 'city') { m.children.forEach((c) => { if (c.material && c.material.emissiveMap) c.material.emissiveIntensity = 0.9; }); }
      b.holder.add(m);
      b.models[kind] = m;
    }
  }

  makeBuildingModel(kind) {
    if (kind === 'rover') return makeRover();
    if (kind === 'base') return makeBase();
    if (kind === 'city') return makeCity();
    return makeStation();
  }

  positionBuilding(kind, m) {
    if (kind === 'rover') { m.position.set(-0.4, 0, 0.0); m.scale.setScalar(1); }
    if (kind === 'base') { m.position.set(0.25, 0, -0.35); m.scale.setScalar(0.85); }
    if (kind === 'city') { m.position.set(0.05, 0, -0.9); m.scale.setScalar(1.1); }
  }

  async animateBuild(tileId, level, kind) {
    const b = this.buildings[tileId];
    this.levels[tileId] = level;
    const wp = tileCenter(tileId).add(new THREE.Vector3(0, 0.6, 0));
    this.focusOn(wp, 15, 2.6);
    if (kind === 'station') {
      const orbit = this.stationOrbit(tileId);
      const m = makeStation();
      b.models.station = m;
      await this.effects.buildStation(orbit, m, this.celestials[tileId].radius * 1.9);
      return;
    }
    const m = this.makeBuildingModel(kind);
    this.positionBuilding(kind, m);
    b.models[kind] = m;
    if (kind === 'rover') await this.effects.buildRover(b.holder, m);
    else if (kind === 'base') await this.effects.buildBase(b.holder, m);
    else await this.effects.buildCity(b.holder, m);
  }

  async animateDemolish(tileId, kind, newLevel) {
    const b = this.buildings[tileId];
    const m = b.models[kind];
    this.focusOn(tileCenter(tileId), 15, 2);
    delete b.models[kind];
    this.levels[tileId] = newLevel;
    await this.effects.demolish(m);
  }

  // ───────────── 우주 탐사 기금 동전 더미 ─────────────

  setFund(amount) {
    if (!this.fundPile) return;
    const n = Math.min(36, Math.ceil(amount / 25));
    while (this.fundPile.children.length > n) this.fundPile.remove(this.fundPile.children[this.fundPile.children.length - 1]);
    while (this.fundPile.children.length < n) {
      const i = this.fundPile.children.length;
      const c = new THREE.Mesh(this.fundCoinGeo, this.fundCoinMat);
      const col = i % 6;
      const a = (col / 6) * Math.PI * 2;
      const rr = col === 0 ? 0 : 0.3;
      c.position.set(Math.cos(a) * rr + (Math.random() - 0.5) * 0.05, 0.03 + Math.floor(i / 6) * 0.055, Math.sin(a) * rr);
      c.castShadow = true;
      this.fundPile.add(c);
    }
  }

  fundWorldPos() {
    return tileCenter(12).add(new THREE.Vector3(0, 0.6, -0.35));
  }

  async fundSpill(toPid) {
    const from = this.fundWorldPos();
    const to = this.piecePos(toPid).add(new THREE.Vector3(0, 0.6, 0));
    this.focusOn(from, 16, 2);
    for (let i = 0; i < 3; i++) this.effects.sparks(from.clone().add(new THREE.Vector3(0, 0.5, 0)), '#ffd84a', 25);
    await this.effects.coinFlight(from, to, 12);
  }

  // ───────────── 카메라 ─────────────

  camDist() {
    return this.camera.position.distanceTo(this.controls.target);
  }

  followTo(pos, speed = 3) {
    this.follow = true;
    this.followSpeed = speed;
    this.followTarget.copy(pos).multiplyScalar(0.65).setY(0);
  }

  followPid(pid) {
    if (this.pieces[pid]) this.followTo(this.pieces[pid].position);
  }

  // 잠깐 다가갔다가 돌아온다
  focusOn(pos, dist = 16, hold = 1.5) {
    this.follow = true;
    this.followSpeed = anim.light ? 6 : 3;
    this.followTarget.copy(pos).setY(Math.min(pos.y, 1));
    const back = this.userDist;
    this.distAnim = { to: Math.min(dist, back), until: performance.now() + hold * 1000 / anim.speed, back };
  }

  // full: 처음 시점의 방향·거리로도 돌아간다(게임 시작, 🔭 버튼)
  resetView(full = false) {
    this.follow = true;
    this.followTarget.set(0, 0, 0);
    this.distAnim = null;
    if (full) this.homeAnim = true;
  }

  setAutoRotate(on) {
    this.controls.autoRotate = on;
    this.controls.autoRotateSpeed = 0.5;
  }

  updateCamera(dt) {
    if (this.follow && !this.userActive) {
      const k = 1 - Math.exp(-dt * (this.followSpeed || 3));
      const nt = this.controls.target.clone().lerp(this.followTarget, k);
      const d = nt.clone().sub(this.controls.target);
      this.controls.target.copy(nt);
      this.camera.position.add(d);
    }
    if (this.homeAnim && !this.userActive) {
      // 구면 좌표로 보간해서 보드 위를 돌아 처음 시점으로 간다
      const off = this.camera.position.clone().sub(this.controls.target);
      const cur = new THREE.Spherical().setFromVector3(off);
      const want = new THREE.Spherical().setFromVector3(this.homeOffset);
      let dTheta = want.theta - cur.theta;
      dTheta = Math.atan2(Math.sin(dTheta), Math.cos(dTheta));
      const k = 1 - Math.exp(-dt * (anim.light ? 8 : 3));
      cur.theta += dTheta * k;
      cur.phi += (want.phi - cur.phi) * k;
      cur.radius += (want.radius - cur.radius) * k;
      this.camera.position.copy(this.controls.target).add(new THREE.Vector3().setFromSpherical(cur));
      if (Math.abs(dTheta) < 0.004 && Math.abs(want.phi - cur.phi) < 0.004 && Math.abs(want.radius - cur.radius) < 0.05) {
        this.homeAnim = false;
        this.userDist = this.camDist();
      }
    }
    if (this.distAnim && !this.userActive) {
      const now = performance.now();
      const want = now < this.distAnim.until ? this.distAnim.to : this.distAnim.back;
      const cur = this.camDist();
      const k = 1 - Math.exp(-dt * (anim.light ? 8 : 3.5));
      const nd = cur + (want - cur) * k;
      const off = this.camera.position.clone().sub(this.controls.target).setLength(nd);
      this.camera.position.copy(this.controls.target).add(off);
      if (now >= this.distAnim.until && Math.abs(nd - this.distAnim.back) < 0.05) this.distAnim = null;
    }
    // 보드가 화면을 벗어나지 않게: 목표점을 보드 안에 묶는다
    const lim = 7;
    const t = this.controls.target;
    const cx = THREE.MathUtils.clamp(t.x, -lim, lim);
    const cz = THREE.MathUtils.clamp(t.z, -lim, lim);
    if (cx !== t.x || cz !== t.z) {
      const d = new THREE.Vector3(cx - t.x, 0, cz - t.z);
      t.add(d);
      this.camera.position.add(d);
    }
  }

  // ───────────── 고르기(칸 클릭) ─────────────

  setupPicking() {
    const el = this.renderer.domElement;
    let down = null;
    el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
    el.addEventListener('pointerup', (e) => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 6) return;
      const id = this.pickTile(e.clientX, e.clientY);
      if (this.onTileClick) this.onTileClick(id, e);
    });
  }

  pickTile(x, y) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.tileMeshes, false);
    return hits.length ? hits[0].object.userData.tile : null;
  }

  highlightTiles(ids) {
    for (const t of TILES) {
      const g = this.tileGroups[t.id];
      let hl = g.getObjectByName('hl');
      if (ids && ids.includes(t.id)) {
        if (!hl) {
          hl = new THREE.Mesh(new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE), new THREE.MeshBasicMaterial({ color: 0x7cf7ff, transparent: true, opacity: 0.25, depthWrite: false }));
          hl.rotation.x = -Math.PI / 2;
          hl.position.y = TILE_H - 0.02;
          hl.name = 'hl';
          g.add(hl);
        }
      } else if (hl) g.remove(hl);
    }
  }

  // 3D 좌표 → 화면 좌표(말풍선 위치)
  toScreen(pos) {
    const v = pos.clone().project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  // ───────────── 상태 맞추기 ─────────────

  syncState(s) {
    for (const p of s.players) {
      const g = this.pieces[p.id];
      if (!g) continue;
      if (p.bankrupt) { g.visible = false; continue; }
      g.visible = true;
      const want = this.slotPos(p.pos, p.seat);
      if (g.position.distanceTo(want) > 0.05) g.position.copy(want);
      g.rotation.set(0, 0, 0);
      this.setNoSignal(p.id, p.jailTurns > 0);
      this.setTrapped(p.id, (p.bhTurns || 0) > 0);
      g.scale.setScalar(1);
    }
    s.tiles.forEach((st, i) => {
      if (!st) return;
      const seat = st.owner ? (s.players.find((p) => p.id === st.owner) || {}).seat : null;
      if ((this.owners[i] ?? null) !== (seat ?? null)) this.setOwner(i, seat);
      if ((this.levels[i] || 0) !== st.level) this.setBuildingsInstant(i, st.level);
    });
    if (this.sunStage !== s.sunStage) this.setSunStage(s.sunStage);
    if (this.moonPhase !== s.moonPhase) this.setMoonPhase(s.moonPhase, false);
    this.setFund(s.fund);
  }

  resetBoard() {
    for (const t of TILES) {
      if (t.type !== 'land') continue;
      this.setOwner(t.id, null);
      this.setBuildingsInstant(t.id, 0);
    }
    this.setFund(0);
    this.hideDice();
  }

  // ───────────── 가벼운 모드 ─────────────

  setLight(light) {
    this.light = light;
    anim.light = light;
    this.renderer.setPixelRatio(light ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.shadowMap.enabled = !light;
    this.dirLight.castShadow = !light;
    this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
    this.effects.setLight(light);
    this.resize();
  }

  resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  frame() {
    this.lastFrameAt = performance.now();
    const dt = Math.min(0.05, this.clock.getDelta());
    anim.update(dt);
    this.stars.rotation.y += dt * 0.004;
    this.sun.rotation.y += dt * 0.05;
    this.updateSpots(dt);
    for (const id of Object.keys(this.celestials)) {
      const c = this.celestials[id];
      if (c.tilt) c.body.rotation.y += dt * c.spin;
      else c.body.rotation.y += dt * c.spin;
      if (c.orbit) c.orbit.rotation.y += dt * 0.6;
      if (c.tail) this.updateTail(c, dt);
    }
    for (const s of this.spinners) {
      if (s.axis === 'xyz') {
        const v = s.obj.userData.spin;
        s.obj.rotation.x += v.x * dt; s.obj.rotation.y += v.y * dt; s.obj.rotation.z += v.z * dt;
      } else s.obj.rotation.y += dt * (s.speed || 0.5);
    }
    // 신호 없음 깜빡임
    const blink = Math.floor(performance.now() / 450) % 2 === 0;
    for (const pid of Object.keys(this.pieces)) {
      const ns = this.pieces[pid].getObjectByName('noSignal');
      if (ns && ns.userData.on !== undefined) ns.visible = ns.userData.on && blink;
    }
    this.updateCamera(dt);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  updateTail(c, dt) {
    const tail = c.tail;
    const head = new THREE.Vector3();
    c.pivot.getWorldPosition(head);
    const away = head.clone().sub(this.sunPos).normalize(); // 태양 반대쪽
    const arr = tail.pts.geometry.attributes.position.array;
    tail.seeds.forEach((sd, i) => {
      sd.t += dt * 0.35;
      if (sd.t > 1) sd.t -= 1;
      const d = sd.t * 2.6;
      arr[i * 3] = head.x + away.x * d + sd.off.x * (1 + d);
      arr[i * 3 + 1] = head.y + away.y * d + sd.off.y * (1 + d) + 0.0;
      arr[i * 3 + 2] = head.z + away.z * d + sd.off.z * (1 + d);
    });
    tail.pts.geometry.attributes.position.needsUpdate = true;
    tail.pts.material.opacity = 0.75;
  }
}

export { MOON_PHASES };
