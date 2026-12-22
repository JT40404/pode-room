// annex: extra scene geometry drawn through the stencil (see main.js)
import * as THREE from 'three';

import { canvasTexture } from './materials.js';
import { mulberry32 } from './util.js';
import { HALF, DOOR } from './room.js';

const CEIL = 2.7;
const CELL = 4;
const X0 = -HALF - 0.2;
const COLS = 22;
const ROWS = 11;

function stencilled(mat) {
  Object.assign(mat, {
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: THREE.EqualStencilFunc,
    stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp,
    stencilZPass: THREE.KeepStencilOp,
  });
  return mat;
}

const wallpaperTex = () => canvasTexture(256, 256, (g) => {
  g.fillStyle = '#d8c86a';
  g.fillRect(0, 0, 256, 256);
  const lit = g.createLinearGradient(0, 0, 0, 256);
  lit.addColorStop(0, 'rgba(255,250,205,0.28)');
  lit.addColorStop(0.6, 'rgba(255,250,205,0)');
  lit.addColorStop(1, 'rgba(90,75,20,0.18)');
  g.fillStyle = lit;
  g.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 21) { g.fillStyle = 'rgba(150,125,40,0.16)'; g.fillRect(x, 0, 5, 256); g.fillStyle = 'rgba(255,245,190,0.18)'; g.fillRect(x + 9, 0, 3, 256); }
  g.fillStyle = 'rgba(140,115,35,0.22)';
  for (let y = 10; y < 230; y += 26) for (let x = 10 + ((y / 26) % 2) * 10; x < 256; x += 21) {
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + 4, y + 6); g.lineTo(x, y + 12); g.lineTo(x - 4, y + 6); g.closePath(); g.fill();
  }
  const r = mulberry32(8);
  for (let i = 0; i < 7; i++) {
    const x = r() * 256, w = 14 + r() * 30;
    const st = g.createLinearGradient(0, 160, 0, 240);
    st.addColorStop(0, 'rgba(120,95,25,0)');
    st.addColorStop(1, 'rgba(120,95,25,0.22)');
    g.fillStyle = st;
    g.fillRect(x, 160 + r() * 40, w, 80);
  }
  g.fillStyle = '#6e5527';
  g.fillRect(0, 240, 256, 16);
  g.fillStyle = 'rgba(255,240,180,0.35)';
  g.fillRect(0, 240, 256, 2);
}, { repeat: [1, 1], nearest: false });

const carpetTex = (cols, rows) => canvasTexture(256, 256, (g) => {
  const r = mulberry32(21);
  g.fillStyle = '#a3914c';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6000; i++) {
    const v = r();
    g.fillStyle = v < 0.5 ? 'rgba(90,75,30,0.3)' : 'rgba(205,190,120,0.25)';
    g.fillRect(r() * 256, r() * 256, 1.5, 1.5);
  }
  for (let i = 0; i < 3; i++) {
    const x = r() * 256, y = r() * 256, rad = 20 + r() * 40;
    const d = g.createRadialGradient(x, y, 2, x, y, rad);
    d.addColorStop(0, 'rgba(70,58,20,0.28)');
    d.addColorStop(1, 'rgba(70,58,20,0)');
    g.fillStyle = d;
    g.fillRect(0, 0, 256, 256);
  }
  const pool = g.createRadialGradient(128, 128, 8, 128, 128, 150);
  pool.addColorStop(0, 'rgba(255,248,200,0.5)');
  pool.addColorStop(0.45, 'rgba(255,245,190,0.22)');
  pool.addColorStop(1, 'rgba(255,245,190,0)');
  g.fillStyle = pool;
  g.fillRect(0, 0, 256, 256);
}, { repeat: [cols, rows], nearest: false });

const ceilingTex = (cols, rows) => canvasTexture(128, 128, (g) => {
  g.fillStyle = '#e3dcb4';
  g.fillRect(0, 0, 128, 128);
  const r = mulberry32(33);
  for (let i = 0; i < 900; i++) { g.fillStyle = 'rgba(150,140,100,0.25)'; g.fillRect(r() * 128, r() * 128, 1, 1); }
  g.fillStyle = '#b2a983';
  for (const k of [0, 64]) { g.fillRect(0, k, 128, 3); g.fillRect(k, 0, 3, 128); }
  g.fillStyle = 'rgba(150,120,50,0.18)';
  g.beginPath(); g.ellipse(90, 30, 14, 9, 0.4, 0, Math.PI * 2); g.fill();
}, { repeat: [cols, rows], nearest: false });

const glareTex = () => canvasTexture(128, 64, (g) => {
  const grd = g.createRadialGradient(64, 32, 4, 64, 32, 64);
  grd.addColorStop(0, 'rgba(255,252,225,0.75)');
  grd.addColorStop(0.4, 'rgba(255,248,205,0.25)');
  grd.addColorStop(1, 'rgba(255,248,205,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 64);
}, { nearest: false });

export class Annex {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xcbb961, 12, 46);
    this.flicker = 0;
    this.flickT = 3;
    this._build();
  }

  _build() {
    const S = this.scene;
    const r = mulberry32(404);
    const span = COLS * CELL;
    const width = ROWS * 2 * CELL + CELL;
    const zMid = (DOOR.z0 + DOOR.z1) / 2;
    const cx = X0 - span / 2;

    const wipe = new THREE.Mesh(
      new THREE.PlaneGeometry(DOOR.z1 - DOOR.z0, DOOR.top),
      stencilled(new THREE.ShaderMaterial({
        colorWrite: false, depthWrite: true, depthFunc: THREE.AlwaysDepth,
        vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'void main(){ gl_FragDepth = 1.0; gl_FragColor = vec4(0.0); }',
      })),
    );
    wipe.rotation.y = Math.PI / 2;
    wipe.position.set(-HALF - 0.1, DOOR.top / 2, zMid);
    wipe.renderOrder = -100;
    wipe.frustumCulled = false;
    S.add(wipe);

    const fx = COLS + 6, fz = ROWS * 2 + 7;
    const fcx = X0 - COLS * CELL / 2;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(fx * CELL, fz * CELL), stencilled(new THREE.MeshBasicMaterial({ map: carpetTex(fx, fz) })));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(fcx, 0.001, zMid);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(fx * CELL, fz * CELL), stencilled(new THREE.MeshBasicMaterial({ map: ceilingTex(fx, fz) })));
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(fcx, CEIL, zMid);
    const shell = new THREE.Mesh(new THREE.BoxGeometry(span + 40, CEIL + 2, width + 40), stencilled(new THREE.MeshBasicMaterial({ color: 0xcbb961, side: THREE.BackSide })));
    shell.position.set(cx, CEIL / 2, zMid);
    S.add(floor, ceil, shell);

    const paper = wallpaperTex();
    const wallMat = stencilled(new THREE.MeshBasicMaterial({ map: paper }));
    this.wallMat = wallMat;
    const seg = new THREE.BoxGeometry(CELL, CEIL, 0.2);
    paper.repeat.set(3, 1);

    const door = new THREE.Vector2(X0, zMid);
    this.spots = [50].map((deg) => {
      const a = THREE.MathUtils.degToRad(deg);
      const dir = new THREE.Vector2(-Math.cos(a), -Math.sin(a));
      // he stands 20 units back (light fog); the line stays clear of walls out to 28
      return { at: door.clone().addScaledVector(dir, 20), end: door.clone().addScaledVector(dir, 28) };
    });
    const segDist = (p, a, b) => {
      const ab = b.clone().sub(a), t = Math.min(1, Math.max(0, p.clone().sub(a).dot(ab) / ab.lengthSq()));
      return p.distanceTo(a.clone().addScaledVector(ab, t));
    };
    const inSight = (x, z, along, pad) => {
      for (let k = -2; k <= 2; k++) {
        const p = new THREE.Vector2(x + (along === 'x' ? k : 0), z + (along === 'z' ? k : 0));
        if (this.spots.some((sp) => segDist(p, door, sp.end) < pad)) return true;
      }
      return false;
    };
    const walls = [];
    for (let i = 0; i < COLS; i++) {
      for (let j = -ROWS; j <= ROWS; j++) {
        const x = X0 - i * CELL - CELL / 2;
        const z = zMid + j * CELL;
        const nearDoor = i < 3 && j >= -3 && j <= 1;
        if (!nearDoor && j !== 0 && r() < 0.42 && !inSight(x, z + CELL / 2, 'x', 1.7)) walls.push([x, z + CELL / 2, 0]);
        const across = j === 0 ? r() < 0.06 && i > 5 : r() < 0.38;
        if (!nearDoor && across && !inSight(x - CELL / 2, z, 'z', 1.7)) walls.push([x - CELL / 2, z, Math.PI / 2]);
      }
    }
    const w = DOOR.z1 - DOOR.z0;
    for (const [z0, z1] of [[zMid - width / 2, DOOR.z0], [DOOR.z1, zMid + width / 2]]) {
      const len = z1 - z0;
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.2, CEIL, len), wallMat);
      m.position.set(X0 - 0.1, CEIL / 2, (z0 + z1) / 2);
      S.add(m);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.2, CEIL - DOOR.top, w), wallMat);
    lintel.position.set(X0 - 0.1, (CEIL + DOOR.top) / 2, zMid);
    S.add(lintel);

    const inst = new THREE.InstancedMesh(seg, wallMat, walls.length);
    const o = new THREE.Object3D();
    walls.forEach(([x, z, ry], k) => {
      o.position.set(x, CEIL / 2, z);
      o.rotation.set(0, ry, 0);
      o.updateMatrix();
      inst.setMatrixAt(k, o.matrix);
    });
    S.add(inst);
    this.blockers = [inst];

    const pil = [];
    for (let i = 1; i < COLS; i++) for (let j = -ROWS; j <= ROWS; j++) if (r() < 0.22 && !(i < 3 && Math.abs(j) < 1) && !inSight(X0 - i * CELL, zMid + j * CELL + CELL / 2, '', 1.5)) pil.push([X0 - i * CELL, zMid + j * CELL + CELL / 2]);
    const pillars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, CEIL, 0.55), wallMat, pil.length);
    pil.forEach(([x, z], k) => { o.position.set(x, CEIL / 2, z); o.rotation.set(0, 0, 0); o.updateMatrix(); pillars.setMatrixAt(k, o.matrix); });
    S.add(pillars);
    this.blockers.push(pillars);

    const lights = [];
    for (let i = 0; i < COLS; i++) for (let j = -ROWS; j <= ROWS; j++) {
      const lx = X0 - i * CELL - CELL / 2, lz = zMid + j * CELL;
      const overHim = this.spots.some((sp) => Math.hypot(sp.at.x - lx, sp.at.y - lz) < 3);
      lights.push([lx, lz, !overHim && r() < 0.07]); // the lights over him stay on
    }
    this.lights = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.3, 0.55), stencilled(new THREE.MeshBasicMaterial({ color: 0xffffff })), lights.length);
    const on = new THREE.Color(0xfffbe2), off = new THREE.Color(0x8d8a78);
    lights.forEach(([x, z, dead], k) => {
      o.position.set(x, CEIL - 0.005, z);
      o.rotation.set(Math.PI / 2, 0, 0);
      o.updateMatrix();
      this.lights.setMatrixAt(k, o.matrix);
      this.lights.setColorAt(k, dead ? off : on);
    });
    this.on = on;
    this.dim = new THREE.Color(0xb8b294);
    this.flickIdx = lights.findIndex(([x, z]) => Math.abs(x - (X0 - CELL * 1.5)) < 0.1 && Math.abs(z - zMid) < 0.1);
    S.add(this.lights);
    const lit = lights.filter((l) => !l[2]);
    const glare = new THREE.InstancedMesh(new THREE.PlaneGeometry(3.2, 1.8),
      stencilled(new THREE.MeshBasicMaterial({ map: glareTex(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true })), lit.length);
    lit.forEach(([x, z], k) => { o.position.set(x, CEIL - 0.02, z); o.rotation.set(Math.PI / 2, 0, 0); o.updateMatrix(); glare.setMatrixAt(k, o.matrix); });
    S.add(glare);
    this._buildFigure();
  }

  // the gnome: low-poly and flat-coloured to match the backrooms. red cone hat, black jacket with a reflective
  // stripe, black trousers and boots. he stands in the open, far back on the clear line from the door: you see him
  // by turning the camera or clicking the door
  _buildFigure() {
    const g = new THREE.Group();
    const mat = (color) => stencilled(new THREE.MeshBasicMaterial({ color }));
    const skin = mat(0x5b3a26), skinDark = mat(0x47291a);
    const jacket = mat(0x17171c), jacketDark = mat(0x0e0e12), trousers = mat(0x1d1d22), boots = mat(0x0b0b0d);
    const stripe = mat(0xb9bec6), hatRed = mat(0xc42a1c), hatDark = mat(0x8f1d14);
    const add = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o; };
    // boots + trousers
    for (const sx of [-1, 1]) {
      add(new THREE.BoxGeometry(0.2, 0.15, 0.32), boots, sx * 0.13, 0.075, 0.05);
      add(new THREE.CylinderGeometry(0.095, 0.105, 0.42, 6), trousers, sx * 0.13, 0.36, 0);
    }
    // jacket: a chunky tapered body with the reflective band, a dark zip line and a collar
    add(new THREE.CylinderGeometry(0.28, 0.34, 0.62, 7), jacket, 0, 0.86, 0);
    add(new THREE.CylinderGeometry(0.3, 0.315, 0.07, 7), stripe, 0, 0.92, 0);
    add(new THREE.BoxGeometry(0.03, 0.6, 0.02), jacketDark, 0, 0.86, 0.315, -0.09);
    add(new THREE.CylinderGeometry(0.2, 0.27, 0.08, 7), jacketDark, 0, 1.18, 0);
    // arms hang at his sides, with a stripe on each sleeve and bare hands
    for (const sx of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.075, 0.085, 0.5, 6), jacket, sx * 0.37, 0.88, 0.02, 0, 0, sx * 0.12);
      add(new THREE.CylinderGeometry(0.088, 0.088, 0.05, 6), stripe, sx * 0.39, 0.8, 0.02, 0, 0, sx * 0.12);
      add(new THREE.SphereGeometry(0.075, 5, 4), skin, sx * 0.41, 0.6, 0.04);
    }
    // head, ears, and a small pixel face (16x16, nearest-filtered so it stays blocky)
    add(new THREE.SphereGeometry(0.23, 7, 5), skin, 0, 1.38, 0);
    for (const sx of [-1, 1]) add(new THREE.SphereGeometry(0.05, 4, 3), skinDark, sx * 0.225, 1.38, 0);
    const faceTex = canvasTexture(16, 16, (c) => {
      c.clearRect(0, 0, 16, 16);
      c.fillStyle = '#2a1a10'; c.fillRect(4, 5, 3, 1); c.fillRect(9, 5, 3, 1); // brows
      c.fillStyle = '#f2ead8'; c.fillRect(4, 7, 3, 2); c.fillRect(9, 7, 3, 2); // eyes
      c.fillStyle = '#1a0f08'; c.fillRect(5, 7, 2, 2); c.fillRect(9, 7, 2, 2); // pupils mirrored, looking straight ahead
      c.fillStyle = '#3d2416'; c.fillRect(7, 9, 2, 2); // nose
      c.fillStyle = '#2a1710'; c.fillRect(6, 12, 4, 1); c.fillRect(5, 11, 1, 1); c.fillRect(10, 11, 1, 1); // a small smile
    }, { nearest: true });
    const face = add(new THREE.PlaneGeometry(0.34, 0.34), stencilled(new THREE.MeshBasicMaterial({ map: faceTex, transparent: true, alphaTest: 0.5 })), 0, 1.38, 0.2);
    // the tall red cone hat, leaning back a little
    add(new THREE.CylinderGeometry(0.255, 0.255, 0.06, 7), hatDark, 0, 1.52, -0.01);
    add(new THREE.ConeGeometry(0.25, 1.05, 7), hatRed, 0, 2.06, -0.07, -0.13);
    g.scale.setScalar(1.25);
    this.fig = g;
    this.face = face;
    this.grp = new THREE.Group();
    this.grp.add(g);
    this.spot = 0;
    this._place();
    this.scene.add(this.grp);
  }

  _line(camera) {
    const door = new THREE.Vector3(X0, 0, (DOOR.z0 + DOOR.z1) / 2);
    const dir = new THREE.Vector3(door.x - camera.position.x, 0, door.z - camera.position.z);
    if (dir.x >= -0.2) return null;
    dir.normalize();
    this._ray = this._ray || new THREE.Raycaster();
    this._ray.set(new THREE.Vector3(door.x, 1.2, door.z), dir);
    this._ray.far = 40;
    const hit = this._ray.intersectObjects(this.blockers, false)[0];
    const d = Math.max(18, Math.min(32, (hit ? hit.distance : 40) - 2));
    return new THREE.Vector2(door.x + dir.x * d, door.z + dir.z * d);
  }

  focusPoint(out) {
    this.grp.updateMatrixWorld(true);
    return this.face.getWorldPosition(out);
  }

  _place() {
    const sp = this.spots[this.spot];
    this.grp.position.set(sp.at.x, 0, sp.at.y);
    this.grp.rotation.y = Math.atan2(X0 - sp.at.x, (DOOR.z0 + DOOR.z1) / 2 - sp.at.y);
  }

  update(dt, camera) {
    if (this.fig && camera) this.fig.rotation.z = Math.sin(performance.now() / 2100) * 0.02; // a slight sway, just standing there
    if (this.flickIdx < 0) return;
    this.flickT -= dt;
    if (this.flickT <= 0) {
      this.flicker = 0.25 + Math.random() * 0.5;
      this.flickT = 4 + Math.random() * 9;
    }
    if (this.flicker > 0) {
      this.flicker -= dt;
      const lit = this.flicker <= 0 || Math.random() > 0.5;
      this.lights.setColorAt(this.flickIdx, lit ? this.on : this.dim);
      this.lights.instanceColor.needsUpdate = true;
    }
  }
}
