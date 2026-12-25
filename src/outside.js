import * as THREE from 'three';
import { canvasTexture } from './materials.js';
import { mulberry32 } from './util.js';

/*
  the outside: an endless, too-quiet meadow around pode's room.
  rolling green hills, a hard blue sky, fat white clouds, and nobody else.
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

// pode's own landscape: landforms he lays down on top of (or in place of) the meadow's own rolling hills
let FORMS = [], BASE = 1;
/** his landforms ({kind, at, radius, height, length, angle}) and how much of the meadow's own hills to keep (0 to 1) */
export function setLandforms(list, base = 1) { FORMS = Array.isArray(list) ? list : []; BASE = Number.isFinite(base) ? base : 1; }
function formHeight(x, z) {
  let h = 0;
  for (const f of FORMS) {
    const dx = x - f.at[0], dz = z - f.at[1], R = Math.max(1, f.radius);
    let u;
    if (f.kind === 'ridge') {
      const a = ((f.angle || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), L = Math.max(R, f.length || R * 3);
      const al = (dx * c + dz * s) / L, ac = (-dx * s + dz * c) / R; u = al * al + ac * ac;
    } else u = (dx * dx + dz * dz) / (R * R);
    const r = Math.sqrt(u);
    if (f.kind === 'plateau' || f.kind === 'mesa') h += f.height * (1 - smooth(0.6, 1, r));
    else if (f.kind === 'crater') h += Math.abs(f.height) * (Math.exp(-((r - 0.8) ** 2) / 0.04) - 0.7 * Math.exp(-(r * r) / 0.3));
    else if (f.kind === 'terrace') { const steps = 4, t = 1 - smooth(0, 1, r); h += f.height * (Math.round(t * steps) / steps) * (1 - smooth(0.85, 1, r)); }
    else h += f.height * Math.exp(-u * 2.2); // hill, valley, basin, pond, dune: a soft rise or dip
  }
  return h;
}
/** where his pond water sits: just under the lowest point of its rim */
export function pondLevel(f) {
  let lo = Infinity;
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; lo = Math.min(lo, landHeight(f.at[0] + Math.cos(a) * f.radius * 0.95, f.at[1] + Math.sin(a) * f.radius * 0.95)); }
  return lo - 0.15;
}

/** height of the land at (x, z), in world units above GROUND_Y */
export function landHeight(x, z) {
  const r = Math.hypot(x, z);
  // his own landforms: anywhere past the patch the room sits on
  const mine = FORMS.length ? formHeight(x, z) * smooth(6, 14, r) : 0;
  return meadowHeight(x, z, r) * BASE + mine;
}
function meadowHeight(x, z, r) {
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

/** shape and colour the meadow: rerun whenever he reshapes the land or repaints it */
export function shapeMeadow(geo, { ground = {}, paint = [] } = {}) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, landHeight(pos.getX(i), pos.getZ(i)));
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  const col = geo.attributes.color?.array || new Float32Array(pos.count * 3);
  const deep = new THREE.Color(ground.deep || 0x1f7a1a), lit = new THREE.Color(ground.lit || 0x7ccf2e), sun = new THREE.Color(ground.sun || 0xc5e85a);
  const P = paint.map((p) => ({ x: p.at[0], z: p.at[1], r: Math.max(1, p.radius), c: new THREE.Color(p.color), k: p.strength ?? 0.85 }));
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
    // his painted ground: sand, stone, flowers, gold, whatever he likes, soft at the edges, still lit by the sun
    for (const q of P) {
      const t = 1 - smooth(0.6, 1, Math.hypot(x - q.x, z - q.z) / q.r);
      if (t > 0) { const shade = 0.82 + l * 0.3; c.lerp(new THREE.Color(q.c.r * shade, q.c.g * shade, q.c.b * shade), t * q.k); }
    }
    col.set([c.r, c.g, c.b], i * 3);
  }
  if (!geo.attributes.color) geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  else geo.attributes.color.needsUpdate = true;
  geo.computeBoundingSphere();
}

function terrain() {
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  shapeMeadow(geo);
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

/*
  someone behind the big hill. a flat cut-out that always faces you, set just past the crest.
  each frame it rises or sinks to the hill's skyline as seen from where you are, so only the
  top of the head and the eyes ever clear it, from any angle you look.
*/
const PEEK_AT = new THREE.Vector2(-40, -330).multiplyScalar(1 + 16 / 332); // just behind the peak
const PEEK_H = 18;      // world units, top of the hair to chin
const PEEK_SHOW = 0.68; // how much clears the skyline: hair, forehead and eyes
function peeker() {
  const tex = new THREE.TextureLoader().load('/over.webp');
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, alphaTest: 0.04, fog: false }));
  s.scale.set(PEEK_H * (384 / 514), PEEK_H, 1);
  s.name = 'over';
  s.visible = false;
  return s;
}
const _d = new THREE.Vector2();
/** height of the skyline toward the peeker, as seen from the camera (world y right at the peeker) */
function skylineAt(cam) {
  _d.set(PEEK_AT.x - cam.x, PEEK_AT.y - cam.z);
  const dist = _d.length();
  let best = -Infinity;
  for (let i = 1; i <= 48; i++) {
    const t = i / 48;
    const d = dist * t;
    const y = GROUND_Y + landHeight(cam.x + _d.x * t, cam.z + _d.y * t);
    best = Math.max(best, (y - cam.y) / d);
  }
  return cam.y + best * dist;
}

export class Outside {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'outside';
    this.sky = skyDome();
    this.clouds = clouds();
    this.over = peeker();
    this.group.add(this.sky, terrain(), footprint(), this.clouds, this.over);
    scene.add(this.group);
    // haze the far hills into the sky
    scene.fog = new THREE.Fog(0xb9d8f6, 160, 950);
  }

  update(dt, camera) {
    // the dome follows the camera so you never reach the edge of the sky
    this.sky.position.copy(camera.position);
    // only from the front, where the hill is between you and him
    const p = camera.position;
    this.over.visible = p.z > -2;
    if (this.over.visible) this.over.position.set(PEEK_AT.x, skylineAt(p) + PEEK_H * (PEEK_SHOW - 0.5), PEEK_AT.y);
    for (const s of this.clouds.children) {
      const u = s.userData;
      u.a += u.speed * dt;
      s.position.x = Math.cos(u.a) * u.d;
      s.position.z = Math.sin(u.a) * u.d;
    }
  }
}
