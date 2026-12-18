import * as THREE from 'three';
import { canvasTexture } from './materials.js';
import { mulberry32 } from './util.js';

/*
  the outside: an endless, too-quiet meadow around pode's room.
  rolling green hills, a hard blue sky, fat white clouds, and nobody else.
  a couple of empty rooms like his sit out on the hills. nobody lives in those.
  everything here is unlit (colors baked per vertex) so it stays bright and flat,
  the way a place looks when you're not sure you're supposed to be there.
*/

const GROUND_Y = -0.31; // just under the room's floor slab
const SIZE = 1800;
const SEG = 220;
const SUN = new THREE.Vector3(-0.55, 0.75, 0.38).normalize();

// smooth value noise, cheap and deterministic
function noise2(seed) {
  const r = mulberry32(seed);
  const N = 256;
  const g = new Float32Array(N * N);
  for (let i = 0; i < g.length; i++) g[i] = r();
  const at = (x, y) => g[(((y % N) + N) % N) * N + (((x % N) + N) % N)];
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}
const n1 = noise2(41);
const n2 = noise2(97);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** height of the land at (x, z), in world units above GROUND_Y */
export function landHeight(x, z) {
  const r = Math.hypot(x, z);
  // the room sits on a flat patch; the hills start rolling a little way out
  const open = smooth(7, 40, r);
  let h = 0;
  h += (n1(x / 110, z / 110) - 0.5) * 16;          // long swells
  h += (n2(x / 40 + 9, z / 40) - 0.5) * 5;        // smaller rolls
  // one big, soft hill behind the room, the one your eye goes to
  const hx = (x + 40) / 260, hz = (z + 330) / 150;
  h += 42 * Math.exp(-(hx * hx + hz * hz));
  // and a long low ridge off to the right
  const rx = (x - 260) / 160, rz = (z + 120) / 240;
  h += 18 * Math.exp(-(rx * rx + rz * rz));
  return h * open;
}

function skyDome() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x0f4fc4) },
      mid: { value: new THREE.Color(0x3d86e6) },
      low: { value: new THREE.Color(0xb9d8f6) },
    },
    vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 low; varying vec3 vP;
      void main(){
        float y = max(vP.y, 0.0);
        vec3 c = mix(low, mid, smoothstep(0.0, 0.22, y));
        c = mix(c, top, smoothstep(0.22, 0.85, y));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), mat);
  m.renderOrder = -10;
  m.frustumCulled = false;
  return m;
}

function grassTex() {
  return canvasTexture(256, 256, (g) => {
    const r = mulberry32(5);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) {
      const x = r() * 256, y = r() * 256;
      const v = 200 + Math.floor(r() * 55);
      g.fillStyle = r() < 0.5 ? `rgb(${v - 30},${v},${v - 40})` : `rgb(${v},${v},${v - 10})`;
      g.fillRect(x, y, 1 + r() * 1.5, 2 + r() * 4);
    }
  }, { repeat: [SIZE / 6, SIZE / 6], nearest: false });
}

function terrain() {
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, landHeight(pos.getX(i), pos.getZ(i)));
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  const deep = new THREE.Color(0x1f7a1a), lit = new THREE.Color(0x7ccf2e), sun = new THREE.Color(0xc5e85a);
  const c = new THREE.Color(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    n.set(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
    const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i);
    // baked light: faces turned to the sun go lime, the backs of hills go deep green
    const d = Math.max(0, n.dot(SUN));
    const l = Math.min(1, Math.max(0, (d - 0.45) * 1.9));
    c.copy(deep).lerp(lit, l);
    if (l > 0.75) c.lerp(sun, (l - 0.75) * 1.6);
    // patchy darker grass, like the wind combed it
    const patch = n1(x / 14 + 50, z / 14) * 0.6 + n2(x / 5, z / 5 + 30) * 0.4;
    c.multiplyScalar(0.84 + patch * 0.28);
    // crests catch a bit more light
    c.offsetHSL(0, 0, Math.min(0.05, y * 0.002));
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, map: grassTex() }));
  m.position.y = GROUND_Y;
  m.name = 'meadow';
  return m;
}

/** a soft blob of shade under the room so it sits on the grass instead of floating */
function footprint() {
  const tex = canvasTexture(128, 128, (g) => {
    const grd = g.createRadialGradient(64, 64, 10, 64, 64, 64);
    grd.addColorStop(0, 'rgba(10,40,5,0.55)');
    grd.addColorStop(0.55, 'rgba(10,40,5,0.35)');
    grd.addColorStop(1, 'rgba(10,40,5,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
  }, { nearest: false });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(11, 11), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(0.3, GROUND_Y + 0.01, 0.6);
  return m;
}

function cloudTex(seed) {
  return canvasTexture(256, 128, (g) => {
    const r = mulberry32(seed);
    const puffs = [];
    const n = 7 + Math.floor(r() * 6);
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const x = 40 + t * 176 + (r() - 0.5) * 20;
      const rad = 18 + Math.sin(t * Math.PI) * 26 + r() * 10;
      puffs.push([x, 92 - rad * 0.75 + (r() - 0.5) * 8, rad]);
    }
    // a bluish underside first, then the white tops over it
    for (const [x, y, rad] of puffs) {
      const grd = g.createRadialGradient(x, y + rad * 0.35, rad * 0.2, x, y + rad * 0.35, rad);
      grd.addColorStop(0, 'rgba(200,215,235,0.95)');
      grd.addColorStop(1, 'rgba(200,215,235,0)');
      g.fillStyle = grd;
      g.beginPath(); g.arc(x, y + rad * 0.35, rad, 0, Math.PI * 2); g.fill();
    }
    for (const [x, y, rad] of puffs) {
      const grd = g.createRadialGradient(x - rad * 0.2, y - rad * 0.3, rad * 0.1, x, y, rad * 0.95);
      grd.addColorStop(0, 'rgba(255,255,255,1)');
      grd.addColorStop(0.7, 'rgba(250,252,255,0.92)');
      grd.addColorStop(1, 'rgba(245,249,255,0)');
      g.fillStyle = grd;
      g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    }
  }, { nearest: false });
}

function wispTex() {
  return canvasTexture(256, 64, (g) => {
    const r = mulberry32(77);
    for (let i = 0; i < 26; i++) {
      const x = 20 + r() * 216, y = 22 + r() * 20, w = 30 + r() * 70;
      const grd = g.createRadialGradient(x, y, 1, x, y, w);
      grd.addColorStop(0, 'rgba(255,255,255,0.35)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.save(); g.translate(x, y); g.scale(1, 0.12); g.beginPath(); g.arc(0, 0, w, 0, Math.PI * 2); g.fill(); g.restore();
    }
  }, { nearest: false });
}

function clouds() {
  const group = new THREE.Group();
  const r = mulberry32(19);
  const texs = [1, 2, 3, 4, 5].map((s) => cloudTex(s * 13));
  const wisp = wispTex();
  for (let i = 0; i < 46; i++) {
    const a = r() * Math.PI * 2;
    const d = 260 + r() * 700;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: texs[i % texs.length], fog: false, depthWrite: false, transparent: true }));
    const w = 70 + r() * 140;
    s.scale.set(w, w * 0.5, 1);
    s.position.set(Math.cos(a) * d, 55 + r() * 170 + d * 0.06, Math.sin(a) * d);
    s.userData = { a, d, speed: 0.0012 + r() * 0.0016 };
    group.add(s);
  }
  // thin streaks high up
  for (let i = 0; i < 14; i++) {
    const a = r() * Math.PI * 2;
    const d = 400 + r() * 600;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: wisp, fog: false, depthWrite: false, transparent: true, opacity: 0.8 }));
    const w = 260 + r() * 300;
    s.scale.set(w, w * 0.25, 1);
    s.position.set(Math.cos(a) * d, 260 + r() * 200, Math.sin(a) * d);
    s.userData = { a, d, speed: 0.0008 };
    group.add(s);
  }
  return group;
}

/** an empty room, exactly like his, out on the hills. the lights are off. */
function emptyRoom(x, z, turn) {
  const g = new THREE.Group();
  const shell = new THREE.MeshBasicMaterial({ color: 0x4a2f17 });
  const inner = new THREE.MeshBasicMaterial({ color: 0x7d7d82 });
  const floor = new THREE.MeshBasicMaterial({ color: 0xb98a31 });
  const add = (w, h, d, px, py, pz, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(px, py, pz); g.add(m); };
  add(6.6, 0.3, 6.6, 0, -0.15, 0, [shell, shell, floor, shell, shell, shell]);
  add(7.0, 3.2, 0.2, 0, 1.3, -3.4, [shell, shell, shell, shell, inner, shell]);
  add(0.2, 3.2, 6.6, -3.4, 1.3, 0, [inner, shell, shell, shell, shell, shell]);
  add(0.2, 3.2, 6.6, 3.4, 1.3, 0, [shell, inner, shell, shell, shell, shell]);
  g.position.set(x, GROUND_Y + landHeight(x, z) + 0.3, z);
  g.rotation.y = turn;
  return g;
}

/** a line of fence posts that starts somewhere and stops somewhere, for no reason */
function fence() {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: 0x6b5a44 });
  const post = new THREE.BoxGeometry(0.18, 1.3, 0.18);
  const rail = new THREE.MeshBasicMaterial({ color: 0x7a6850 });
  let prev = null;
  for (let i = 0; i < 22; i++) {
    const x = 26 + i * 4.2, z = -38 - i * 2.4 + Math.sin(i * 0.7) * 1.2;
    const y = GROUND_Y + landHeight(x, z) + 0.6;
    const p = new THREE.Mesh(post, mat);
    p.position.set(x, y, z);
    g.add(p);
    if (prev) {
      const a = prev, b = p.position;
      const len = a.distanceTo(b);
      const r = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, 0.06), rail);
      r.position.copy(a).add(b).multiplyScalar(0.5);
      r.position.y += 0.3;
      r.lookAt(b.x, r.position.y + (b.y - a.y) / 2, b.z);
      r.rotateY(Math.PI / 2);
      g.add(r);
    }
    prev = p.position.clone();
  }
  return g;
}

export class Outside {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'outside';
    this.sky = skyDome();
    this.clouds = clouds();
    this.group.add(this.sky, terrain(), footprint(), this.clouds, fence());
    // two empty rooms out there, facing different ways
    this.group.add(emptyRoom(-110, -150, 0.5), emptyRoom(170, -300, -0.9));
    scene.add(this.group);
    // haze the far hills into the sky
    scene.fog = new THREE.Fog(0xb9d8f6, 160, 950);
  }

  update(dt, camera) {
    // the dome follows the camera so you never reach the edge of the sky
    this.sky.position.copy(camera.position);
    for (const s of this.clouds.children) {
      const u = s.userData;
      u.a += u.speed * dt;
      s.position.x = Math.cos(u.a) * u.d;
      s.position.z = Math.sin(u.a) * u.d;
    }
  }
}
