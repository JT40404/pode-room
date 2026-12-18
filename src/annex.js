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

const wallpaperTex = () => canvasTexture(128, 128, (g) => {
  g.fillStyle = '#c8b663';
  g.fillRect(0, 0, 128, 128);
  // faint stripes and a little repeating mark, the pattern you stop seeing after a minute
  for (let x = 0; x < 128; x += 16) { g.fillStyle = 'rgba(120,100,30,0.12)'; g.fillRect(x, 0, 3, 128); }
  g.fillStyle = 'rgba(120,100,30,0.18)';
  for (let y = 8; y < 128; y += 32) for (let x = 8; x < 128; x += 16) {
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + 3, y + 5); g.lineTo(x, y + 10); g.lineTo(x - 3, y + 5); g.closePath(); g.fill();
  }
  // water stains low on the wall
  const r = mulberry32(8);
  for (let i = 0; i < 5; i++) { g.fillStyle = 'rgba(110,90,30,0.08)'; g.beginPath(); g.ellipse(r() * 128, 110 + r() * 18, 10 + r() * 20, 6 + r() * 10, 0, 0, Math.PI * 2); g.fill(); }
}, { repeat: [1, 1], nearest: false });

const carpetTex = () => canvasTexture(128, 128, (g) => {
  const r = mulberry32(21);
  g.fillStyle = '#9a8a4a';
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1800; i++) {
    const v = r();
    g.fillStyle = v < 0.5 ? 'rgba(80,68,28,0.35)' : 'rgba(190,175,110,0.25)';
    g.fillRect(r() * 128, r() * 128, 1.5, 1.5);
  }
}, { repeat: [60, 60], nearest: false });

const ceilingTex = () => canvasTexture(128, 128, (g) => {
  g.fillStyle = '#d9d2ad';
  g.fillRect(0, 0, 128, 128);
  const r = mulberry32(33);
  for (let i = 0; i < 500; i++) { g.fillStyle = 'rgba(150,140,100,0.25)'; g.fillRect(r() * 128, r() * 128, 1, 1); }
  g.fillStyle = '#a79f7c';
  g.fillRect(0, 0, 128, 3); g.fillRect(0, 0, 3, 128);
}, { repeat: [80, 80], nearest: false });

export class Annex {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x6f6230, 13, 52);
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

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(span + 20, width + 20), stencilled(new THREE.MeshBasicMaterial({ map: carpetTex() })));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(cx, 0.001, zMid);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(span + 20, width + 20), stencilled(new THREE.MeshBasicMaterial({ map: ceilingTex() })));
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(cx, CEIL, zMid);
    // a shell around everything, so past the fog there is only more fog
    const shell = new THREE.Mesh(new THREE.BoxGeometry(span + 40, CEIL + 2, width + 40), stencilled(new THREE.MeshBasicMaterial({ color: 0x6f6230, side: THREE.BackSide })));
    shell.position.set(cx, CEIL / 2, zMid);
    S.add(floor, ceil, shell);

    // the wall around the doorway on this side, so the door sits in a wall here too
    const paper = wallpaperTex();
    const wallMat = stencilled(new THREE.MeshBasicMaterial({ map: paper }));
    const seg = new THREE.BoxGeometry(CELL, CEIL, 0.2);
    // the uvs on a segment cover one cell; repeat the paper about 3 times along it
    paper.repeat.set(3, 1);

    // walls along cell edges, chosen at random, with a clear-ish line straight out from the door
    const walls = [];
    for (let i = 0; i < COLS; i++) {
      for (let j = -ROWS; j <= ROWS; j++) {
        const x = X0 - i * CELL - CELL / 2;
        const z = zMid + j * CELL;
        const nearDoor = i < 3 && j >= -3 && j <= 1; // an open stretch right inside the door, so you can see a long way in
        // walls running away from the door (along x)
        if (!nearDoor && j !== 0 && r() < 0.34) walls.push([x, z + CELL / 2, 0]);
        // walls across the view (along z); keep the long sightline down the middle mostly open
        const across = j === 0 ? r() < 0.06 && i > 5 : r() < 0.3;
        if (!nearDoor && across) walls.push([x - CELL / 2, z, Math.PI / 2]);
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

    // square pillars at some of the corners
    const pil = [];
    for (let i = 1; i < COLS; i++) for (let j = -ROWS; j <= ROWS; j++) if (r() < 0.22 && !(i < 3 && Math.abs(j) < 1)) pil.push([X0 - i * CELL, zMid + j * CELL + CELL / 2]);
    const pillars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, CEIL, 0.55), wallMat, pil.length);
    pil.forEach(([x, z], k) => { o.position.set(x, CEIL / 2, z); o.rotation.set(0, 0, 0); o.updateMatrix(); pillars.setMatrixAt(k, o.matrix); });
    S.add(pillars);

    // fluorescent panels, one per cell, some of them out
    const lights = [];
    for (let i = 0; i < COLS; i++) for (let j = -ROWS; j <= ROWS; j++) lights.push([X0 - i * CELL - CELL / 2, zMid + j * CELL, r() < 0.07]);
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
  }

  update(dt) {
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
