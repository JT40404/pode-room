import * as THREE from 'three';
import { toon, addOutline, canvasTexture } from './materials.js';
import { mulberry32, rand, damp } from './util.js';

export const HALF = 3.3; // inner half-size of the box
export const WALL_H = 3.2;
export const BOUNDS = { minX: -2.55, maxX: 2.55, minZ: -2.4, maxZ: 2.55 };
const PLANT_POS = new THREE.Vector3(-2.55, 0, -2.55);
const SHELF_POS = new THREE.Vector3(2.0, 0, -3.02); // against the back wall, right side
const PILE_POS = new THREE.Vector3(1.9, 0, 2.05);
const TABLE_POS = new THREE.Vector3(1.55, 0, 0.35); // the glass table
const TABLE_TOP_Y = 0.62;
const TABLE_HALF = { x: 0.625, z: 0.4 }; // top is 1.25 x 0.8
const PODE_R = 0.74; // how close pode's body can get to furniture
const DESK_HALF = { x: 0.75, z: 0.32 };
const DESK_TOP_Y = 0.78;
// under the window on the back wall
const DESK_POS = new THREE.Vector3(0.15, 0, -HALF + DESK_HALF.z + 0.03);
const MAX_BEANS = 14;
// the doorway in the left wall (z range along the wall, height from the floor)
export const DOOR = { z0: -1.8, z1: -0.3, top: 2.3 };

function plankTex() {
  return canvasTexture(256, 256, (g) => {
    const r = mulberry32(7);
    const cols = ['#c99a3d', '#c09036', '#d3a64a', '#b98a31', '#cfa043'];
    const ph = 32;
    for (let row = 0; row < 8; row++) {
      let x = -Math.floor(r() * 120);
      while (x < 256) {
        const len = 90 + Math.floor(r() * 120);
        g.fillStyle = cols[Math.floor(r() * cols.length)];
        g.fillRect(x, row * ph, len, ph);
        g.fillStyle = 'rgba(110,68,18,0.28)';
        for (let k = 0; k < 7; k++) g.fillRect(x + Math.floor(r() * len), row * ph + 5 + Math.floor(r() * (ph - 10)), 6 + Math.floor(r() * 20), 2);
        g.fillStyle = '#6b4518';
        g.fillRect(x, row * ph, 3, ph);
        x += len;
      }
      g.fillStyle = '#6b4518';
      g.fillRect(0, row * ph, 256, 3);
    }
  }, { repeat: [1.65, 1.65] });
}

function wallTex() {
  return canvasTexture(128, 128, (g) => {
    const r = mulberry32(3);
    g.fillStyle = '#8b8b90';
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 260; i++) {
      const v = 128 + Math.floor((r() - 0.5) * 22);
      g.fillStyle = `rgb(${v + 6},${v + 6},${v + 10})`;
      g.fillRect(Math.floor(r() * 32) * 4, Math.floor(r() * 32) * 4, 4, 4);
    }
  }, { repeat: [2.5, 1.5] });
}

function woodWallTex() {
  return canvasTexture(128, 128, (g) => {
    const r = mulberry32(11);
    const cols = ['#6e4524', '#64401f', '#76502b'];
    for (let i = 0; i < 4; i++) {
      g.fillStyle = cols[i % 3];
      g.fillRect(i * 32, 0, 32, 128);
      g.fillStyle = 'rgba(40,22,8,0.35)';
      for (let k = 0; k < 6; k++) g.fillRect(i * 32 + 4 + Math.floor(r() * 24), Math.floor(r() * 120), 2, 8 + Math.floor(r() * 20));
      g.fillStyle = '#3b2410';
      g.fillRect(i * 32, 0, 3, 128);
    }
  }, { repeat: [3, 1.5] });
}

function box(w, h, d, mat, outline = 0.02) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.castShadow = true;
  m.receiveShadow = true;
  if (outline) addOutline(m, outline, 'scale');
  return m;
}

export class Room {
  constructor() {
    this.group = new THREE.Group();
    this.beans = [];
    this.refillT = 6;
    this.plantWiggle = 0;
    this.poofs = [];
    this._build();
    for (let i = 0; i < 6; i++) this.spawnBean(PILE_POS.x + rand(-0.35, 0.35), PILE_POS.z + rand(-0.3, 0.3), 0.06);
  }

  _build() {
    const G = this.group;
    const T = HALF * 2;
    const floorMat = toon(0xffffff, { map: plankTex() });
    const wallMat = toon(0xffffff, { map: wallTex() });
    const woodMat = toon(0xffffff, { map: woodWallTex() });
    const shellMat = toon(0x4a2f17);

    // floor slab
    this.floor = new THREE.Mesh(new THREE.BoxGeometry(T, 0.3, T), [shellMat, shellMat, floorMat, shellMat, shellMat, shellMat]);
    this.floor.position.y = -0.15;
    this.floor.receiveShadow = true;
    this.floor.name = 'floor';
    addOutline(this.floor, 0.03, 'scale');
    G.add(this.floor);

    // walls: back + left gray, right wood (like the reference)
    const back = box(T + 0.4, WALL_H, 0.2, [shellMat, shellMat, shellMat, shellMat, wallMat, shellMat], 0.03);
    back.position.set(0, WALL_H / 2 - 0.3, -HALF - 0.1);
    // the left wall has a doorway cut in it
    const leftPiece = (z0, z1, y0, y1) => {
      const w = z1 - z0, h = y1 - y0;
      const mat = wallMat.clone();
      mat.map = wallMat.map.clone();
      mat.map.repeat.set(2.5 * w / T, 1.5 * h / WALL_H);
      mat.map.needsUpdate = true;
      const m = box(0.2, h, w, [mat, shellMat, shellMat, shellMat, shellMat, shellMat], 0.03);
      m.position.set(-HALF - 0.1, (y0 + y1) / 2, (z0 + z1) / 2);
      return m;
    };
    const D = DOOR;
    const left = leftPiece(-HALF, D.z0, -0.3, WALL_H - 0.3);
    const leftB = leftPiece(D.z1, HALF, -0.3, WALL_H - 0.3);
    const lintel = leftPiece(D.z0, D.z1, D.top, WALL_H - 0.3);
    for (const w of [leftB, lintel]) w.castShadow = false;
    G.add(leftB, lintel);
    this._buildDoorway(shellMat);
    const right = box(0.2, WALL_H, T, [shellMat, woodMat, shellMat, shellMat, shellMat, shellMat], 0.03);
    right.position.set(HALF + 0.1, WALL_H / 2 - 0.3, 0);
    for (const w of [back, left, right]) w.castShadow = false;
    G.add(back, left, right);
    this.walls = [back, left, right];

    // baseboards
    const trim = toon(0x5b4a3a);
    const bb1 = box(T, 0.14, 0.05, trim, 0.012);
    bb1.position.set(0, 0.07, -HALF + 0.025);
    const bb2 = box(0.05, 0.14, DOOR.z0 + HALF, trim, 0.012);
    bb2.position.set(-HALF + 0.025, 0.07, (DOOR.z0 - HALF) / 2);
    const bb3 = box(0.05, 0.14, HALF - DOOR.z1, trim, 0.012);
    bb3.position.set(-HALF + 0.025, 0.07, (DOOR.z1 + HALF) / 2);
    G.add(bb1, bb2, bb3);

    // a little window glow on the back wall (warm light leaking in)
    const win = new THREE.Group();
    const frame = box(1.0, 0.8, 0.06, toon(0x6e4524), 0.02);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.64), new THREE.MeshBasicMaterial({ color: 0xffe9a8 }));
    glass.position.z = 0.032;
    const bar1 = box(0.05, 0.64, 0.02, toon(0x6e4524), 0);
    bar1.position.z = 0.04;
    const bar2 = box(0.84, 0.05, 0.02, toon(0x6e4524), 0);
    bar2.position.z = 0.04;
    win.add(frame, glass, bar1, bar2);
    win.position.set(0.15, 1.85, -HALF + 0.03);
    G.add(win);

    this._buildPlant();
    this._buildShelf();
    this._buildTable();
    this._buildDesk();
  }

  _buildDoorway(shellMat) {
    const G = this.group;
    const D = DOOR;
    const w = D.z1 - D.z0;
    const zc = (D.z0 + D.z1) / 2;
    const trim = toon(0x5b4a3a);
    // a plain painted frame, like any office door
    const jambA = box(0.26, D.top, 0.08, trim, 0.012);
    jambA.position.set(-HALF - 0.1, D.top / 2, D.z0 + 0.04);
    const jambB = jambA.clone();
    jambB.position.z = D.z1 - 0.04;
    const head = box(0.26, 0.08, w, trim, 0.012);
    head.position.set(-HALF - 0.1, D.top - 0.04, zc);
    // the threshold strip where the planks stop and the carpet starts
    const sill = box(0.24, 0.02, w, toon(0x6e5a3a), 0);
    sill.position.set(-HALF - 0.1, 0.01, zc);
    G.add(jambA, jambB, head, sill);
    // stencil mask for the doorway
    this.doorway = new THREE.Mesh(
      new THREE.PlaneGeometry(w, D.top),
      new THREE.MeshBasicMaterial({
        colorWrite: false, depthWrite: false,
        stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
      }),
    );
    this.doorway.rotation.y = Math.PI / 2; // faces into the room
    this.doorway.position.set(-HALF - 0.1, D.top / 2, zc);
    this.doorway.renderOrder = 5;
    G.add(this.doorway);
    // outer face over the opening
    const outerMat = new THREE.MeshBasicMaterial({ color: 0x4a2f17 });
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(w, D.top + 0.3), outerMat);
    outer.rotation.y = -Math.PI / 2;
    outer.position.set(-HALF - 0.205, (D.top - 0.3) / 2, zc);
    G.add(outer);
  }

  _buildPlant() {
    const plant = new THREE.Group();
    plant.position.copy(PLANT_POS);
    plant.name = 'plant';
    const prof = [[0, 0], [0.3, 0], [0.34, 0.06], [0.42, 0.52], [0.46, 0.54], [0.47, 0.64], [0.41, 0.65], [0.4, 0.6], [0, 0.6]]
      .map(([x, y]) => new THREE.Vector2(x, y));
    const pot = new THREE.Mesh(new THREE.LatheGeometry(prof, 36), toon(0x9a9aa2));
    pot.castShadow = pot.receiveShadow = true;
    addOutline(pot, 0.02);
    const soil = new THREE.Mesh(new THREE.CircleGeometry(0.4, 24), toon(0x3a2614));
    soil.rotation.x = -Math.PI / 2;
    soil.position.y = 0.6;
    plant.add(pot, soil);

    this.leaves = [];
    const r = mulberry32(5);
    const cols = [0x3e8a3a, 0x58a848, 0x2f7a32];
    for (let i = 0; i < 13; i++) {
      const len = 0.9 + r() * 0.8;
      const geo = new THREE.PlaneGeometry(1, 1, 1, 10);
      const p = geo.attributes.position;
      const bend = 0.35 + r() * 0.5;
      for (let v = 0; v < p.count; v++) {
        const t = p.getY(v) + 0.5;
        const w = 0.17 * (1 - Math.pow(t, 1.6)) + 0.012;
        p.setXYZ(v, p.getX(v) * w, t * len, t * t * bend * len);
      }
      geo.computeVertexNormals();
      const leaf = new THREE.Mesh(geo, toon(cols[i % 3], { side: THREE.DoubleSide }));
      leaf.castShadow = true;
      const holder = new THREE.Group();
      holder.position.set((r() - 0.5) * 0.25, 0.58, (r() - 0.5) * 0.25);
      holder.rotation.y = (i / 13) * Math.PI * 2 + r() * 0.4;
      holder.rotation.x = 0.1 + r() * 0.25;
      holder.add(leaf);
      plant.add(holder);
      this.leaves.push({ holder, baseX: holder.rotation.x, phase: r() * 10 });
    }
    this.plant = plant;
    this.group.add(plant);
  }

  _buildShelf() {
    const shelf = new THREE.Group();
    shelf.position.copy(SHELF_POS);
    shelf.name = 'shelf';
    const wood = toon(0xffffff, { map: woodWallTex() });
    const dark = toon(0x5a3518);
    const W = 1.35, H = 1.7, D = 0.46, T = 0.06;
    // frame: two sides, a back, and four boards
    for (const x of [-W / 2 + T / 2, W / 2 - T / 2]) {
      const side = box(T, H, D, wood, 0.016);
      side.position.set(x, H / 2, 0);
      shelf.add(side);
    }
    const back = box(W, H, 0.03, dark, 0);
    back.position.set(0, H / 2, -D / 2 + 0.015);
    back.castShadow = false;
    shelf.add(back);
    const levels = [0.06, 0.6, 1.14, H - T / 2];
    for (const y of levels) {
      const board = box(W, T, D, wood, 0.014);
      board.position.set(0, y, 0);
      shelf.add(board);
    }

    shelf.traverse((o) => { if (o.isMesh && o.name !== 'outline' && o !== back) { o.castShadow = true; o.receiveShadow = true; } });
    this.shelf = shelf;
    this.group.add(shelf);
  }

  /* ------------------------------------------------------------ the glass table */

  _buildTable() {
    const t = new THREE.Group();
    t.position.copy(TABLE_POS);
    t.name = 'table';
    this.glassMat = new THREE.MeshToonMaterial({ color: 0xbfe6f0, transparent: true, opacity: 0.42, depthWrite: false });
    const edgeMat = new THREE.MeshToonMaterial({ color: 0x9fd3e2, transparent: true, opacity: 0.75 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.045, 0.8), this.glassMat);
    top.position.y = TABLE_TOP_Y;
    addOutline(top, 0.01, 'scale');
    t.add(top);
    // glass legs
    for (const [x, z] of [[-0.55, -0.33], [0.55, -0.33], [-0.55, 0.33], [0.55, 0.33]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, TABLE_TOP_Y - 0.02, 0.06), edgeMat);
      leg.position.set(x, (TABLE_TOP_Y - 0.02) / 2, z);
      addOutline(leg, 0.006, 'scale');
      t.add(leg);
    }
    // a little shine streak on the top
    const shine = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.05), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
    shine.rotation.set(-Math.PI / 2, 0, 0.5);
    shine.position.set(-0.2, TABLE_TOP_Y + 0.025, -0.1);
    t.add(shine);
    this.table = t;
    this.tableIntact = true;
    this.tableRespawnT = 0;
    this.shards = [];
    this.shake = 0;
    this.group.add(t);
  }

  tableCenter() { return TABLE_POS.clone(); }

  /* ------------------------------------------------------------ collision (table + desk) */

  tableRect(margin = 0) {
    return {
      minX: TABLE_POS.x - TABLE_HALF.x - margin, maxX: TABLE_POS.x + TABLE_HALF.x + margin,
      minZ: TABLE_POS.z - TABLE_HALF.z - margin, maxZ: TABLE_POS.z + TABLE_HALF.z + margin,
    };
  }
  deskRect(margin = 0) {
    return {
      minX: DESK_POS.x - DESK_HALF.x - margin, maxX: DESK_POS.x + DESK_HALF.x + margin,
      minZ: DESK_POS.z - DESK_HALF.z - margin, maxZ: DESK_POS.z + DESK_HALF.z + margin,
    };
  }
  /** solid things pode can't walk through, as rects grown by `margin` */
  obstacles(margin) {
    const list = [this.deskRect(margin)];
    if (this.tableIntact) list.push(this.tableRect(margin));
    const lab = this.lab?.rect(margin); if (lab) list.push(lab); // his test bench, while it's up
    return list;
  }

  /** what a falling bean lands on at this point */
  groundAt(x, z) {
    const on = (r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
    if (on(this.deskRect(0))) return DESK_TOP_Y + 0.03;
    if (this.tableIntact && on(this.tableRect(0))) return TABLE_TOP_Y + 0.0225;
    return 0;
  }

  static _inside(p, r) { return p.x > r.minX && p.x < r.maxX && p.z > r.minZ && p.z < r.maxZ; }

  /** does the floor segment a->b pass through rect r? (Liang-Barsky) */
  static _segHits(a, b, r) {
    const dx = b.x - a.x, dz = b.z - a.z;
    let t0 = 0, t1 = 1;
    for (const [p, q] of [[-dx, a.x - r.minX], [dx, r.maxX - a.x], [-dz, a.z - r.minZ], [dz, r.maxZ - a.z]]) {
      if (Math.abs(p) < 1e-9) { if (q <= 0) return false; continue; }
      const t = q / p;
      if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
    return t1 - t0 > 1e-6;
  }

  static _pushOut(p, r) {
    const d = [[p.x - r.minX, 'x', r.minX], [r.maxX - p.x, 'x', r.maxX], [p.z - r.minZ, 'z', r.minZ], [r.maxZ - p.z, 'z', r.maxZ]];
    d.sort((u, v) => u[0] - v[0]);
    const out = p.clone();
    out[d[0][1]] = d[0][2] + (d[0][2] === r.minX || d[0][2] === r.minZ ? -0.01 : 0.01);
    return out;
  }

  /** waypoints from -> to that go around the desk and the table (if it's standing) */
  planPath(from, to) {
    const Rs = this.obstacles(PODE_R);
    let g = to.clone().setY(0);
    for (let i = 0; i < 3; i++) for (const R of Rs) if (Room._inside(g, R)) g = Room._pushOut(g, R);
    const start = from.clone().setY(0);
    const blocked = (a, b) => Rs.some((R) => Room._segHits(a, b, R));
    if (!blocked(start, g)) return [g];
    const lim = HALF - 0.55;
    const corners = this.obstacles(PODE_R + 0.08)
      .flatMap((C) => [[C.minX, C.minZ], [C.maxX, C.minZ], [C.maxX, C.maxZ], [C.minX, C.maxZ]])
      .map(([x, z]) => new THREE.Vector3(x, 0, z))
      .filter((c) => Math.abs(c.x) < lim && Math.abs(c.z) < lim && !Rs.some((R) => Room._inside(c, R)));
    let best = null;
    let bestLen = Infinity;
    const tryPath = (pts) => {
      const all = [start, ...pts, g];
      for (let i = 0; i < all.length - 1; i++) if (blocked(all[i], all[i + 1])) return;
      let len = 0;
      for (let i = 0; i < all.length - 1; i++) len += all[i].distanceTo(all[i + 1]);
      if (len < bestLen) { bestLen = len; best = pts; }
    };
    for (const c of corners) tryPath([c]);
    for (const a of corners) for (const b of corners) if (a !== b) tryPath([a, b]);
    return best ? [...best, g] : [g];
  }

  /** hard stop: never let pode's body overlap the desk or the standing table */
  resolveCollision(pos) {
    for (const R of this.obstacles(PODE_R)) {
      if (Room._inside(pos, R)) {
        const o = Room._pushOut(pos, R);
        pos.x = o.x;
        pos.z = o.z;
      }
    }
  }

  /* ------------------------------------------------------------ the desk + laptop */

  _buildDesk() {
    const d = new THREE.Group();
    d.position.copy(DESK_POS);
    d.name = 'desk';
    const wood = toon(0xffffff, { map: woodWallTex() });
    const dark = toon(0x4a2c12);
    const top = box(DESK_HALF.x * 2, 0.06, DESK_HALF.z * 2, wood, 0.016);
    top.position.y = DESK_TOP_Y - 0.03;
    d.add(top);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const leg = box(0.07, DESK_TOP_Y - 0.06, 0.07, dark, 0.01);
      leg.position.set(x * (DESK_HALF.x - 0.07), (DESK_TOP_Y - 0.06) / 2, z * (DESK_HALF.z - 0.07));
      d.add(leg);
    }
    const drawer = box(0.5, 0.14, DESK_HALF.z * 2 - 0.08, wood, 0.01);
    drawer.position.set(DESK_HALF.x - 0.33, DESK_TOP_Y - 0.13, 0);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), toon(0xc9a23a));
    knob.position.set(DESK_HALF.x - 0.33, DESK_TOP_Y - 0.13, DESK_HALF.z - 0.03);
    d.add(drawer, knob);

    // the laptop
    const lap = new THREE.Group();
    lap.position.set(-0.1, DESK_TOP_Y, 0.02);
    const shell = toon(0x3b3f46);
    const base = box(0.5, 0.025, 0.34, shell, 0.008);
    base.position.y = 0.0125;
    const keys = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.18), toon(0x24272c));
    keys.rotation.x = -Math.PI / 2;
    keys.position.set(0, 0.026, 0.03);
    lap.add(base, keys);
    const hinge = new THREE.Group();
    hinge.position.set(0, 0.025, -0.16);
    hinge.rotation.x = -0.28; // screen tilted back a little
    const lid = box(0.5, 0.32, 0.018, shell, 0.008);
    lid.position.set(0, 0.16, 0);
    hinge.add(lid);
    // screen faces into the room, so visitors can peek over pode's shoulder
    this.screenCanvas = document.createElement('canvas');
    this.screenCanvas.width = 256;
    this.screenCanvas.height = 160;
    this.screenTex = new THREE.CanvasTexture(this.screenCanvas);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    this.screenTex.magFilter = THREE.NearestFilter;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.28), new THREE.MeshBasicMaterial({ map: this.screenTex }));
    screen.position.set(0, 0.16, 0.011);
    hinge.add(screen);
    lap.add(hinge);
    // an invisible, slightly bigger box around the laptop so it's easy to click
    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.42, 0.48), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    hit.position.set(0, 0.2, -0.04);
    hit.name = 'laptop-hit';
    lap.add(hit);
    this.laptop = lap;
    d.add(lap);
    d.traverse((o) => { if (o.isMesh && o.name !== 'outline') { o.castShadow = true; o.receiveShadow = true; } });
    screen.castShadow = false;

    this.laptopActive = false;
    this.screenLines = ['> pode.exe', '> idle'];
    this.screenT = 0;
    this._drawScreen(0);
    this.desk = d;
    this.group.add(d);
  }

  _drawScreen(time) {
    const g = this.screenCanvas.getContext('2d');
    const on = this.laptopActive;
    g.fillStyle = on ? '#0d1a12' : '#11161d';
    g.fillRect(0, 0, 256, 160);
    g.fillStyle = on ? '#1f3a26' : '#1a2230';
    g.fillRect(0, 0, 256, 18);
    g.font = 'bold 12px monospace';
    g.fillStyle = '#ffd81c';
    g.fillText('pode.exe', 8, 13);
    g.fillStyle = on ? '#5be37a' : '#5c7a8c';
    g.font = '12px monospace';
    const lines = this.screenLines.slice(-8);
    lines.forEach((l, i) => g.fillText(l, 8, 36 + i * 15));
    if (on && Math.floor(time * 2) % 2 === 0) g.fillRect(8 + g.measureText(lines[lines.length - 1] || '').width + 3, 26 + (lines.length - 1) * 15, 7, 12);
    this.screenTex.needsUpdate = true;
  }

  /** pode starts/stops working on the laptop. `lines` scroll on the screen */
  setLaptop(on, lines) {
    this.laptopActive = on;
    if (lines) this.screenQueue = [...lines];
    if (!on) { this.screenLines = [...this.screenLines.slice(-3), '> idle']; this.screenQueue = []; }
  }

  deskSpot() { return new THREE.Vector3(DESK_POS.x - 0.1, 0, DESK_POS.z + DESK_HALF.z + PODE_R + 0.06); }
  laptopPoint() { return new THREE.Vector3(DESK_POS.x - 0.1, DESK_TOP_Y + 0.2, DESK_POS.z); }

  tableTopY() { return TABLE_TOP_Y; }
  approachB() { return TABLE_POS.clone().add(new THREE.Vector3(-1.35, 0, 0.9)); }

  resetFx() {
    if (!this.tableIntact) return;
    this.tableIntact = false;
    this.table.visible = false;
    for (const b of this.beans) if (b.mesh.position.y > 0.2) { b.landed = false; b.vy = 1.5; }
    this.tableRespawnT = 28;
    this.shake = 1;
    const r = Math.random;
    for (let i = 0; i < 70; i++) {
      const s = 0.05 + r() * 0.12;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, s, r() * s * 0.6, 0, r() * s, s, 0], 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: r() < 0.3 ? 0xffffff : 0xcdeef6, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
      m.position.set(TABLE_POS.x + (r() - 0.5) * 1.2, TABLE_TOP_Y + r() * 0.1, TABLE_POS.z + (r() - 0.5) * 0.75);
      const dir = new THREE.Vector3(m.position.x - TABLE_POS.x, 0, m.position.z - TABLE_POS.z).normalize();
      this.group.add(m);
      this.shards.push({
        mesh: m,
        v: new THREE.Vector3(dir.x * (1.5 + r() * 3), 1.5 + r() * 3.5, dir.z * (1.5 + r() * 3)),
        w: new THREE.Vector3(r() * 14 - 7, r() * 14 - 7, r() * 14 - 7),
        life: 5 + r() * 3,
      });
    }
  }

  _updateTable(dt) {
    this.shake = Math.max(0, this.shake - dt * 2.2);
    for (const s of this.shards) {
      s.life -= dt;
      if (s.mesh.position.y > 0.012) {
        s.v.y -= 13 * dt;
        s.mesh.position.addScaledVector(s.v, dt);
        s.mesh.rotation.x += s.w.x * dt;
        s.mesh.rotation.y += s.w.y * dt;
        s.mesh.rotation.z += s.w.z * dt;
        if (s.mesh.position.y <= 0.012) {
          s.mesh.position.y = 0.012;
          s.mesh.rotation.x = -Math.PI / 2; // settle flat on the floor
          s.mesh.rotation.y = 0;
          s.v.set(0, 0, 0);
        }
        const lim = HALF - 0.1;
        s.mesh.position.x = THREE.MathUtils.clamp(s.mesh.position.x, -lim, lim);
        s.mesh.position.z = THREE.MathUtils.clamp(s.mesh.position.z, -lim, lim);
      }
      if (s.life < 1) s.mesh.material.opacity = Math.max(0, s.life) * 0.85;
    }
    for (const s of this.shards) if (s.life <= 0) { this.group.remove(s.mesh); s.mesh.geometry.dispose(); s.mesh.material.dispose(); }
    this.shards = this.shards.filter((s) => s.life > 0);
    // a new table shows up eventually. don't ask.
    if (!this.tableIntact) {
      this.tableRespawnT -= dt;
      if (this.tableRespawnT <= 0) {
        this.tableIntact = true;
        this.table.visible = true;
        this.table.scale.setScalar(0.01);
        this.tableGrow = 0;
      }
    }
    if (this.tableGrow !== undefined) {
      this.tableGrow = Math.min(1, this.tableGrow + dt * 2);
      this.table.scale.setScalar(Math.max(0.01, this.tableGrow));
      if (this.tableGrow >= 1) delete this.tableGrow;
    }
  }

  plantApproach() { return new THREE.Vector3(-1.45, 0, -1.45); }
  plantTop() { return PLANT_POS.clone().add(new THREE.Vector3(0, 1.3, 0)); }
  /** right in front of the plant, between it and the visitor */
  plantGuardSpot() { return new THREE.Vector3(-1.65, 0, -1.15); }
  wigglePlant() { this.plantWiggle = 1; }

  /* ------------------------------------------------------------ beans */

  spawnBean(x, z, y = 2.6, { golden = false } = {}) {
    if (this.beans.length >= MAX_BEANS && !golden) return null;
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), golden ? toon(0xf5c431, { emissive: 0x6a4a00 }) : toon(0x6e4a2a));
    m.scale.set(0.12, 0.072, 0.085).multiplyScalar(golden ? 1.35 : 1);
    m.castShadow = true;
    addOutline(m, 0.012);
    m.position.set(x, y, z);
    m.rotation.y = Math.random() * Math.PI;
    m.name = 'bean';
    this.group.add(m);
    const bean = { mesh: m, vy: 0, landed: y <= 0.07, claimed: false, golden };
    this.beans.push(bean);
    return bean;
  }

  dropBean(point) {
    const x = THREE.MathUtils.clamp(point.x, -HALF + 0.2, HALF - 0.2);
    const z = THREE.MathUtils.clamp(point.z, -HALF + 0.2, HALF - 0.2);
    return this.spawnBean(x, z, 2.4);
  }

  removeBean(bean) {
    this.group.remove(bean.mesh);
    bean.mesh.geometry.dispose();
    this.beans = this.beans.filter((b) => b !== bean);
  }

  nearestBean(pos) {
    let best = null;
    let bd = Infinity;
    for (const b of this.beans) {
      if (!b.landed || b.claimed) continue;
      const d = Math.hypot(b.mesh.position.x - pos.x, b.mesh.position.z - pos.z) - (b.golden ? 3 : 0); // golden first
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  /** random floor point pode can wander to */
  randomSpot() {
    for (let i = 0; i < 30; i++) {
      const p = new THREE.Vector3(rand(BOUNDS.minX, BOUNDS.maxX), 0, rand(BOUNDS.minZ, BOUNDS.maxZ));
      if (p.distanceTo(PLANT_POS) < 1.35) continue;
      if (Math.abs(p.x - SHELF_POS.x) < 1.35 && p.z < SHELF_POS.z + 1.1) continue;
      if (Math.abs(p.x - TABLE_POS.x) < 1.25 && Math.abs(p.z - TABLE_POS.z) < 1.05) continue;
      if (Math.abs(p.x - DESK_POS.x) < 1.4 && p.z < DESK_POS.z + 1.2) continue;
      return p;
    }
    return new THREE.Vector3(0, 0, 0.3);
  }

  /* ------------------------------------------------------------ update */

  update(dt, time, onRefill) {
    for (const b of this.beans) {
      if (b.landed) continue;
      b.vy -= 14 * dt;
      b.mesh.position.y += b.vy * dt;
      b.mesh.rotation.x += dt * 6;
      const rest = this.groundAt(b.mesh.position.x, b.mesh.position.z) + 0.072;
      if (b.mesh.position.y <= rest) {
        b.mesh.position.y = rest;
        if (Math.abs(b.vy) > 2) {
          b.vy = -b.vy * 0.32;
        } else {
          b.vy = 0;
          b.landed = true;
          b.mesh.rotation.x = 0;
        }
      }
    }

    // the bean pile refills itself. don't ask where the beans came from.
    this.refillT -= dt;
    if (this.refillT <= 0) {
      this.refillT = 18 + Math.random() * 14;
      if (this.beans.length < 5) {
        const b = this.spawnBean(PILE_POS.x + rand(-0.35, 0.35), PILE_POS.z + rand(-0.3, 0.3), 0.072);
        if (b) {
          b.mesh.scale.multiplyScalar(0.01);
          b.grow = 0;
          onRefill?.(b);
        }
      }
    }
    for (const b of this.beans) {
      if (b.grow === undefined) continue;
      b.grow = Math.min(1, b.grow + dt * 3);
      const k = b.grow;
      b.mesh.scale.set(0.12 * k, 0.072 * k, 0.085 * k);
      if (k >= 1) delete b.grow;
    }

    this._updateTable(dt);
    this.screenT -= dt;
    if (this.screenT <= 0) {
      this.screenT = 0.35;
      if (this.laptopActive && this.screenQueue?.length) this.screenLines.push(this.screenQueue.shift());
      this._drawScreen(time);
    }
    this.plantWiggle = damp(this.plantWiggle, 0, 1.5, dt);
    for (const l of this.leaves) {
      l.holder.rotation.x = l.baseX + Math.sin(time * 1.1 + l.phase) * 0.025 + Math.sin(time * 14 + l.phase) * 0.18 * this.plantWiggle;
    }
  }
}
