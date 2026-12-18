import * as THREE from 'three';
import { canvasTexture } from './materials.js';
import { mulberry32 } from './util.js';
import { HALF, DOOR } from './room.js';


const CEIL = 2.7;
const CELL = 4;
const X0 = -HALF - 0.2;
const COLS = 22; // cells running away from the door
const ROWS = 11; // cells either side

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

// mono-yellow wallpaper: pale stripes, a small diamond motif, a brown baseboard, old water stains.
// one tile covers a wall from floor to ceiling, so the baseboard sits at the bottom of every face
const wallpaperTex = () => canvasTexture(256, 256, (g) => {
  g.fillStyle = '#d8c86a';
  g.fillRect(0, 0, 256, 256);
  // light from the panels above: brighter near the top, a little dingier near the floor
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
  g.fillStyle = '#6e5527'; // baseboard
  g.fillRect(0, 240, 256, 16);
  g.fillStyle = 'rgba(255,240,180,0.35)';
  g.fillRect(0, 240, 256, 2);
}, { repeat: [1, 1], nearest: false });

// damp mustard carpet. one tile = one cell, with the pool of light from that cell's panel in the middle
const carpetTex = (cols, rows) => canvasTexture(256, 256, (g) => {
  const r = mulberry32(21);
  g.fillStyle = '#a3914c';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6000; i++) {
    const v = r();
    g.fillStyle = v < 0.5 ? 'rgba(90,75,30,0.3)' : 'rgba(205,190,120,0.25)';
    g.fillRect(r() * 256, r() * 256, 1.5, 1.5);
  }
  // damp patches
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

// drop-ceiling tiles, four per cell
const ceilingTex = (cols, rows) => canvasTexture(128, 128, (g) => {
  g.fillStyle = '#e3dcb4';
  g.fillRect(0, 0, 128, 128);
  const r = mulberry32(33);
  for (let i = 0; i < 900; i++) { g.fillStyle = 'rgba(150,140,100,0.25)'; g.fillRect(r() * 128, r() * 128, 1, 1); }
  g.fillStyle = '#b2a983';
  for (const k of [0, 64]) { g.fillRect(0, k, 128, 3); g.fillRect(k, 0, 3, 128); }
  g.fillStyle = 'rgba(150,120,50,0.18)';
  g.beginPath(); g.ellipse(90, 30, 14, 9, 0.4, 0, Math.PI * 2); g.fill(); // one stained tile
}, { repeat: [cols, rows], nearest: false });

// the soft glare under a lit panel, so the ceiling reads as lit from the doorway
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
    this.scene.fog = new THREE.Fog(0xcbb961, 12, 46); // it fades into yellow, not dark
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

    // first thing drawn: wipe the depth inside the doorway, so the meadow's hills
    // (which really are out there, behind the wall) can't poke through the hallways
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

    // floor and ceiling edges sit on cell boundaries, so one texture tile lines up with one cell
    const fx = COLS + 6, fz = ROWS * 2 + 7;
    const fcx = X0 - COLS * CELL / 2;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(fx * CELL, fz * CELL), stencilled(new THREE.MeshBasicMaterial({ map: carpetTex(fx, fz) })));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(fcx, 0.001, zMid);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(fx * CELL, fz * CELL), stencilled(new THREE.MeshBasicMaterial({ map: ceilingTex(fx, fz) })));
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(fcx, CEIL, zMid);
    // a shell around everything, so past the fog there is only more fog
    const shell = new THREE.Mesh(new THREE.BoxGeometry(span + 40, CEIL + 2, width + 40), stencilled(new THREE.MeshBasicMaterial({ color: 0xcbb961, side: THREE.BackSide })));
    shell.position.set(cx, CEIL / 2, zMid);
    S.add(floor, ceil, shell);

    // the wall around the doorway on this side, so the door sits in a wall here too
    const paper = wallpaperTex();
    const wallMat = stencilled(new THREE.MeshBasicMaterial({ map: paper }));
    this.wallMat = wallMat;
    const seg = new THREE.BoxGeometry(CELL, CEIL, 0.2);
    // the uvs on a segment cover one cell; repeat the paper about 3 times along it
    paper.repeat.set(3, 1);

    // walls along cell edges, chosen at random, with a clear-ish line straight out from the door
    // so a camera tilted low enough can find him. he is never close.
    const door = new THREE.Vector2(X0, zMid);
    this.spots = [50].map((deg) => {
      const a = THREE.MathUtils.degToRad(deg);
      const dir = new THREE.Vector2(-Math.cos(a), -Math.sin(a));
      return { at: door.clone().addScaledVector(dir, 27), end: door.clone().addScaledVector(dir, 28) };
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
        const nearDoor = i < 3 && j >= -3 && j <= 1; // an open stretch right inside the door, so you can see a long way in
        // walls running away from the door (along x)
        if (!nearDoor && j !== 0 && r() < 0.42 && !inSight(x, z + CELL / 2, 'x', 1.7)) walls.push([x, z + CELL / 2, 0]);
        // walls across the view (along z); keep the long sightline down the middle mostly open
        const across = j === 0 ? r() < 0.06 && i > 5 : r() < 0.38;
        if (!nearDoor && across && !inSight(x - CELL / 2, z, 'z', 1.7)) walls.push([x - CELL / 2, z, Math.PI / 2]);
      }
    }
    // the wall the door is set in, on this side: two pieces either side of the opening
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

    // square pillars at some of the corners
    const pil = [];
    for (let i = 1; i < COLS; i++) for (let j = -ROWS; j <= ROWS; j++) if (r() < 0.22 && !(i < 3 && Math.abs(j) < 1) && !inSight(X0 - i * CELL, zMid + j * CELL + CELL / 2, '', 1.5)) pil.push([X0 - i * CELL, zMid + j * CELL + CELL / 2]);
    const pillars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, CEIL, 0.55), wallMat, pil.length);
    pil.forEach(([x, z], k) => { o.position.set(x, CEIL / 2, z); o.rotation.set(0, 0, 0); o.updateMatrix(); pillars.setMatrixAt(k, o.matrix); });
    S.add(pillars);
    this.blockers.push(pillars);

    // fluorescent panels, one per cell, some of them out
    const lights = [];
    for (let i = 0; i < COLS; i++) for (let j = -ROWS; j <= ROWS; j++) {
      const lx = X0 - i * CELL - CELL / 2, lz = zMid + j * CELL;
      const overHim = this.spots.some((sp) => Math.hypot(sp.at.x - lx, sp.at.y - lz) < 3);
      lights.push([lx, lz, overHim || r() < 0.07]);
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
    // the one by the door is the one that flickers
    this.flickIdx = lights.findIndex(([x, z]) => Math.abs(x - (X0 - CELL * 1.5)) < 0.1 && Math.abs(z - zMid) < 0.1);
    S.add(this.lights);
    // glare just under each lit panel (one draw call for all of them)
    const lit = lights.filter((l) => !l[2]);
    const glare = new THREE.InstancedMesh(new THREE.PlaneGeometry(3.2, 1.8),
      stencilled(new THREE.MeshBasicMaterial({ map: glareTex(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true })), lit.length);
    lit.forEach(([x, z], k) => { o.position.set(x, CEIL - 0.02, z); o.rotation.set(Math.PI / 2, 0, 0); o.updateMatrix(); glare.setMatrixAt(k, o.matrix); });
    S.add(glare);
    this._buildFigure();
  }

    _buildFigure() {
    const g = new THREE.Group();
    const body = stencilled(new THREE.MeshBasicMaterial({ color: 0x0b0906 }));
    const eye = stencilled(new THREE.MeshBasicMaterial({ color: 0xff1a0a, fog: false }));
    const sphere = (r, x, y, z, sx = 1, sy = 1, sz = 1, mat = body) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), mat);
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      g.add(m);
      return m;
    };
    sphere(0.8, 0, 0.78, 0, 1.15, 1.05, 0.95); // body
    sphere(0.3, -0.36, 1.55, 0.2);
    sphere(0.3, 0.36, 1.55, 0.2);
    // arms that hang a little too long
    for (const sx of [-1]) {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 1.0, 4, 8), body);
      arm.position.set(sx * 0.98, 0.62, 0.1);
      arm.rotation.z = sx * 0.12;
      g.add(arm);
    }
    this.eyes = [sphere(0.1, -0.36, 1.6, 0.44, 1, 0.75, 0.5, eye), sphere(0.1, 0.36, 1.6, 0.44, 1, 0.75, 0.5, eye)];
    // a faint red bloom around each eye, so they carry through the haze
    const glowTex = canvasTexture(64, 64, (c) => {
      const grd = c.createRadialGradient(32, 32, 2, 32, 32, 32);
      grd.addColorStop(0, 'rgba(255,40,20,0.9)');
      grd.addColorStop(0.35, 'rgba(255,20,10,0.35)');
      grd.addColorStop(1, 'rgba(255,0,0,0)');
      c.fillStyle = grd;
      c.fillRect(0, 0, 64, 64);
    }, { nearest: false });
    this.glows = this.eyes.map((e) => {
      const s = new THREE.Sprite(stencilled(new THREE.SpriteMaterial({ map: glowTex, fog: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending })));
      s.scale.set(0.75, 0.75, 1);
      s.position.copy(e.position);
      s.position.z += 0.05;
      g.add(s);
      return s;
    });
    g.scale.set(1.05, 1.22, 1.05);
    this.fig = g;
    // far enough for one eye. the wall moves with him so there is always a corner to be behind.
    this.grp = new THREE.Group();
    const cover = new THREE.Mesh(new THREE.BoxGeometry(3.2, CEIL, 0.22), this.wallMat);
    cover.position.set(-1.55, CEIL / 2, 1.0);
    g.position.set(-0.8, 0, 0);
    this.lean = -0.26;
    const nubGeo = new THREE.CapsuleGeometry(0.045, 0.22, 3, 6);
    const nubMat = g.children[0].material;
    for (const y of [1.32, 1.45, 1.58]) {
      const f = new THREE.Mesh(nubGeo, nubMat);
      f.rotation.z = Math.PI / 2;
      f.position.set(0.0, y, 1.13);
      this.grp.add(f);
    }
    this.grp.add(cover, g);
    this.spot = 0;
    this.blinkT = 3;
    this.moveT = 50 + Math.random() * 40;
    this._place();
    this.scene.add(this.grp);
  }

  /** a point straight down your line of sight through the doorway, short of any wall */
  _line(camera) {
    const door = new THREE.Vector3(X0, 0, (DOOR.z0 + DOOR.z1) / 2);
    const dir = new THREE.Vector3(door.x - camera.position.x, 0, door.z - camera.position.z);
    if (dir.x >= -0.2) return null; // you're not looking through it from the room side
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
    return this.eyes[1].getWorldPosition(out);
  }

  _place() {
    const sp = this.spots[this.spot];
    this.grp.position.set(sp.at.x, 0, sp.at.y);
    this.grp.rotation.y = Math.atan2(X0 - sp.at.x, (DOOR.z0 + DOOR.z1) / 2 - sp.at.y);
  }

  _eyes(open) {
    for (const e of this.eyes) e.visible = open;
    for (const s of this.glows) s.visible = open;
  }

  update(dt, camera) {
    if (this.fig && camera) {
      this.fig.rotation.z = this.lean + Math.sin(performance.now() / 1900) * 0.025;
      this.blinkT -= dt;
      if (this.blinkT <= 0) {
        this._eyes(false);
        if (this.blinkT < -0.18) {
          this._eyes(true);
          this.blinkT = 5 + Math.random() * 8;
        }
      }
    }
    if (this.flickIdx < 0) return;
    this.flickT -= dt;
    if (this.flickT <= 0) {
      this.flicker = 0.25 + Math.random() * 0.5; // a short stutter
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
