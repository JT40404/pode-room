// pode's CAD body, talking: one frame at a time for a joke video. window.frame(t) draws time t (seconds) and returns a jpeg.
import * as THREE from 'three';
import { loftRings } from '../../../api/_cadlib.js';

const W = 1080, H = 1080;
const gl = document.createElement('canvas'); gl.width = W; gl.height = H;
const out = document.createElement('canvas'); out.width = W; out.height = H; const cx = out.getContext('2d');
const renderer = new THREE.WebGLRenderer({ canvas: gl, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false); renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(30, 1, 10, 8000);

// ---------- the room: warm planks, a dark wall, the glow behind him ----------
function planks() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024; const g = c.getContext('2d');
  g.fillStyle = '#b8862e'; g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#c4923a' : '#ad7d2a'; g.fillRect(0, i * 128, 1024, 124); g.fillStyle = '#5a3a12'; g.fillRect(0, i * 128 + 124, 1024, 4); }
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(90,58,18,${0.05 + Math.random() * 0.08})`; g.fillRect(Math.random() * 1024, Math.random() * 1024, 40 + Math.random() * 160, 2); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const floor = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshStandardMaterial({ map: planks(), color: '#9a8060', roughness: 0.9 }));
floor.rotation.x = -Math.PI / 2; floor.position.y = -8; scene.add(floor);
const wall = new THREE.Mesh(new THREE.PlaneGeometry(6000, 3000), new THREE.MeshStandardMaterial({ color: '#3a2a18', roughness: 1 }));
wall.position.set(0, 1400, -900); scene.add(wall);
function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
  const r = g.createRadialGradient(256, 256, 20, 256, 256, 256);
  r.addColorStop(0, 'rgba(255,230,90,0.95)'); r.addColorStop(0.45, 'rgba(255,205,40,0.45)'); r.addColorStop(1, 'rgba(255,200,40,0)');
  g.fillStyle = r; g.fillRect(0, 0, 512, 512); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const glow = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshBasicMaterial({ map: glowTex(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
glow.position.set(0, 190, -260); scene.add(glow); // moved to his size in build
scene.add(new THREE.HemisphereLight('#fff3d0', '#5a3a12', 1.5));
const key = new THREE.DirectionalLight('#fff6e0', 2.2); key.position.set(400, 700, 700); scene.add(key);
const rim = new THREE.DirectionalLight('#ffd23a', 2.4); rim.position.set(-300, 400, -700); scene.add(rim);
const glint = new THREE.PointLight('#ffd23a', 0, 900); glint.position.set(0, 60, 120); scene.add(glint);

// ---------- his body, from the CAD spec ----------
function loftGeometry(p) {
  const n = 64, R = loftRings(p, n, 10), pos = [], idx = [];
  for (const ring of R) for (const q of ring) pos.push(...q);
  for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + ((j + 1) % n); idx.push(a, a + n, b, b, a + n, b + n); }
  for (const [ri, flip] of [[0, true], [R.length - 1, false]]) {
    const c = pos.length / 3, ring = R[ri], m = ring.reduce((s, q) => [s[0] + q[0] / n, s[1] + q[1] / n, s[2] + q[2] / n], [0, 0, 0]);
    pos.push(...m); for (let j = 0; j < n; j++) { const a = ri * n + j, b = ri * n + ((j + 1) % n); if (flip) idx.push(c, b, a); else idx.push(c, a, b); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function tube(p, mat) {
  const g = new THREE.Group(), r = p.size[0] / 2;
  p.path.forEach((a, i) => {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 10), mat); ball.position.set(...a); g.add(ball);
    const b = p.path[i + 1]; if (!b) return;
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), bar = new THREE.Mesh(new THREE.CylinderGeometry(r, r, A.distanceTo(B), 16), mat);
    bar.position.copy(A).add(B).multiplyScalar(0.5); bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()); g.add(bar);
  });
  return g;
}
function geometry(p) {
  const [x, y, z] = p.size;
  if (p.shape === 'loft') return loftGeometry(p);
  if (p.shape === 'box') return new THREE.BoxGeometry(x, y, z);
  if (p.shape === 'sphere') return new THREE.SphereGeometry(x / 2, 48, 32);
  if (p.shape === 'ellipsoid') { const g = new THREE.SphereGeometry(1, 48, 32); g.scale(x / 2, y / 2, z / 2); return g; }
  if (p.shape === 'cylinder') return new THREE.CylinderGeometry(z / 2, z / 2, y, 40);
  const r = Math.min(x, z) / 2; return new THREE.CapsuleGeometry(r, Math.max(0.1, y - 2 * r), 10, 24);
}
// the rig: whole body (for tipping and bouncing), head on its neck pivot, eyes, arms at the shoulders, legs at the hips
const tipG = new THREE.Group(); scene.add(tipG);
const root = new THREE.Group(); tipG.add(root);
let pivots = {};
const rig = {};
// what each part moves with: found from its id and name and its parents (so new parts he adds still move right)
const SIDE = (p) => (/(^|_)l(\d|_|$)|left/.test(`${p.id} ${p.name || ''}`) ? 'l' : /(^|_)r(\d|_|$)|right/.test(`${p.id} ${p.name || ''}`) ? 'r' : (p.at[0] < 0 ? 'l' : 'r'));
const LIMB = (p) => { const n = `${p.id} ${p.name || ''}`; if (/pupil|eye(?!_servo| servo|bump|brow)/.test(n) && p.kind === 'eye') return 'eye'; if (/arm|finger|hand|elbow|wrist/.test(n) && p.kind !== 'actuator') return 'arm'; if (/leg|toe|foot|knee|ankle|hip/.test(n) && p.kind === 'shell') return 'leg'; return null; };
function setupRig(spec) {
  const by = new Map(spec.parts.map((p) => [p.id, p])), J = (re) => spec.parts.find((p) => p.joint && re.test(`${p.id} ${p.joint.name || ''}`));
  const head = by.get('head') || spec.parts.find((p) => /head/.test(p.id) && p.kind === 'shell');
  const piv = (p, fb) => (p?.joint?.pivot ? p.joint.pivot : fb);
  const arm = (sd) => spec.parts.find((p) => p.kind === 'shell' && /arm/.test(p.id) && SIDE(p) === sd), leg = (sd) => spec.parts.find((p) => p.kind === 'shell' && /leg/.test(p.id) && SIDE(p) === sd);
  const sh = (sd) => spec.parts.find((p) => p.joint && /shoulder/.test(p.id) && SIDE(p) === sd), hp = (sd) => spec.parts.find((p) => p.joint && /hip/.test(p.id) && /pitch/.test(p.id + (p.joint.name || '')) && SIDE(p) === sd);
  const eye = (sd) => spec.parts.find((p) => p.kind === 'eye' && !/pupil/.test(p.id) && SIDE(p) === sd);
  pivots = { head: piv(head, head ? head.at : [0, 200, 0]) };
  for (const sd of ['l', 'r']) {
    const a = arm(sd), l = leg(sd), e = eye(sd);
    pivots['arm_' + sd] = sh(sd)?.joint?.pivot || (a ? [a.at[0] * 0.82, a.at[1] + 18, a.at[2] * 0.72] : [0, 0, 0]);
    pivots['leg_' + sd] = hp(sd)?.joint?.pivot || (l ? l.at : [0, 0, 0]);
    pivots['eye_' + sd] = e ? piv(e, e.at) : pivots.head;
  }
  for (const k of ['head', 'arm_l', 'arm_r', 'leg_l', 'leg_r']) { const g = new THREE.Group(); g.position.set(...pivots[k]); root.add(g); rig[k] = g; }
  for (const k of ['eye_l', 'eye_r']) { const g = new THREE.Group(); const p = pivots[k], h = pivots.head; g.position.set(p[0] - h[0], p[1] - h[1], p[2] - h[2]); rig.head.add(g); rig[k] = g; }
  return by;
}
const shellMats = [], glowParts = [];
let mouthOpen = null, HT = 330, FRONT = 150;
function rigFor(p, by) {
  const headId = by.has('head') ? 'head' : null;
  for (let q = p; q; q = q.parent ? by.get(q.parent) : null) {
    const l = LIMB(q);
    if (l) return `${l}_${SIDE(q)}`;
    if (q.id === headId) return 'head';
  }
  return null;
}
const worldPivot = (k) => (k ? pivots[k] : [0, 0, 0]);
export function build(spec) {
  const by = setupRig(spec);
  for (const p of spec.parts) {
    const k = rigFor(p, by), g = k ? rig[k] : root, off = worldPivot(k);
    const shell = p.kind === 'shell';
    const mat = new THREE.MeshStandardMaterial({ color: p.color, roughness: shell ? 0.72 : 0.4, metalness: p.kind === 'frame' ? 0.6 : 0.05, transparent: shell, opacity: 1 });
    if (p.kind === 'eye' && p.color !== '#111111') { mat.emissive = new THREE.Color('#ffb800'); mat.emissiveIntensity = 0.25; mat.roughness = 0.25; }
    if (shell) shellMats.push(mat);
    const m = p.shape === 'tube' ? tube(p, mat) : new THREE.Mesh(geometry(p), mat);
    m.position.set(p.at[0] - off[0], p.at[1] - off[1], p.at[2] - off[2]);
    m.rotation.set(...p.rot.map((d) => (d * Math.PI) / 180), 'XYZ');
    if (!shell && p.kind !== 'eye') { m.visible = false; glowParts.push({ m, mat, p }); }
    g.add(m);
  }
  // his mouth opening: a dark lens under the mouth line that opens with his voice
  const mp = spec.parts.find((p) => /mouth/.test(p.id)), h = pivots.head, ma = mp ? mp.at : [0, h[1] + 10, 130];
  const mm = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), new THREE.MeshStandardMaterial({ color: '#2a0d08', roughness: 0.9 }));
  mm.position.set(ma[0] - h[0], ma[1] - 4 - h[1], ma[2] - 2 - h[2]); mm.scale.set(48, 1, 12); (mp && rigFor(mp, by) === 'head' ? rig.head : root).add(mm); mouthOpen = mm;
  // aim: the middle of him, whatever size he is now
  const box = new THREE.Box3().setFromObject(root); HT = Math.max(120, box.max.y - box.min.y); FRONT = Math.max(40, box.max.z); glow.position.y = HT * 0.58; glow.scale.setScalar(HT / 330);
}

// ---------- sparkles in the glow ----------
const sparkC = []; { let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647); for (let i = 0; i < 34; i++) sparkC.push({ x: 160 + r() * 760, y: 90 + r() * 760, ph: r() * 6, sz: 6 + r() * 12 }); }
function star(x, y, s, a) { cx.save(); cx.globalAlpha = a; cx.strokeStyle = '#fff6c8'; cx.lineWidth = 2.2; cx.beginPath(); cx.moveTo(x - s, y); cx.lineTo(x + s, y); cx.moveTo(x, y - s); cx.lineTo(x, y + s); cx.stroke(); cx.restore(); }

// ---------- animation ----------
const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
// a 0..1 window: rises over `a` seconds from t0, holds, falls over `a` seconds to t1
const win = (t, t0, t1, a = 0.35) => Math.min(ease((t - t0) / a), 1 - ease((t - (t1 - a)) / a));
const D = (d) => (d * Math.PI) / 180;
let BEATS = [], ENV = [], FPS = 30, TAG = '', LABELS = [];
window.setup = (o) => { BEATS = o.beats; ENV = o.env; FPS = o.fps || 30; TAG = o.tag || ''; LABELS = o.labels || []; };
const env = (t) => { const i = Math.floor(t * FPS); return ENV[Math.max(0, Math.min(ENV.length - 1, i))] || 0; };
const beat = (t, move) => BEATS.filter((b) => b.move === move).reduce((m, b) => Math.max(m, win(t, b.t0, b.t1, b.a || 0.35)), 0);

window.frame = (t) => {
  const v = env(t), v2 = env(t - 0.06);
  const lean = beat(t, 'lean_in'), leg = beat(t, 'lift_leg'), arms = beat(t, 'arms_up'), tip = beat(t, 'tip_over'), xr = beat(t, 'xray'), dart = beat(t, 'side_eye'), bounce = beat(t, 'bounce'), shake = beat(t, 'head_shake'), spin = beat(t, 'show_off');
  tipG.position.z = FRONT; root.position.z = -FRONT;
  // breathing and talking
  const breathe = Math.sin(t * 2.1) * 0.012;
  root.scale.set(1 + breathe, 1 - breathe * 0.6, 1 + breathe);
  const hop = bounce * Math.abs(Math.sin(t * 7.5)) * 38;
  // tipping over forward: he rolls onto his front toes, slams the floor, then springs back
  const tp = tip;
  tipG.rotation.set(D(80) * ease(Math.min(1, tp * 1.15)), 0, 0); tipG.position.y = hop;
  root.rotation.set(0, 0, 0);
  if (spin > 0) { const b = BEATS.find((x) => x.move === 'show_off'); root.rotation.y = D(360) * ease((t - b.t0) / (b.t1 - b.t0)); }
  // head: nods a little on loud syllables, leans in, shakes no
  rig.head.rotation.set(D(-5 * v + 6 * lean - 3 * arms), D(shake * 9 * Math.sin(t * 16)), D(Math.sin(t * 1.3) * 2.5 + dart * 4));
  mouthOpen.scale.set(48 + v * 10, 0.5 + v * 22, 12);
  // eyes: slow wander, a hard side-eye on the beat
  const wander = Math.sin(t * 0.7) * 6 + Math.sin(t * 2.3) * 3;
  rig.eye_l.rotation.y = rig.eye_r.rotation.y = D(Math.max(-25, Math.min(25, wander + dart * 24)));
  // arms: resting on his belly, flung up in triumph, a little talking wave
  const talkArm = Math.sin(t * 5) * 6 * v;
  rig.arm_l.rotation.set(D(-arms * 115 - talkArm), 0, D(-arms * 35));
  rig.arm_r.rotation.set(D(-arms * 115 + talkArm), 0, D(arms * 35));
  // one leg up, wobbling
  rig.leg_l.rotation.set(D(-leg * 35), 0, D(-leg * (28 + Math.sin(t * 9) * 5)));
  root.rotation.z += D(leg * (6 + Math.sin(t * 9) * 2.5));
  // x-ray: shell goes see-through, the motors light up
  for (const m of shellMats) { m.opacity = 1 - xr * 0.84; m.depthWrite = xr < 0.5; }
  for (const g of glowParts) { g.m.visible = xr > 0.02; if (g.p.kind === 'actuator') { g.mat.emissive = new THREE.Color('#ffcc00'); g.mat.emissiveIntensity = xr * (0.12 + 0.12 * Math.sin(t * 8 + g.p.at[0] * 0.05)); } }
  glint.intensity = tp * 3 * Math.max(0, Math.sin(t * 30));
  // camera: slow drift, pushes in on lean, swings round for the x-ray, backs off at the end
  const k = HT / 330, ang = D(Math.sin(t * 0.25) * 14 + xr * 38), dist = k * (1250 - lean * 380 - xr * 80 + beat(t, 'pull_out') * 260);
  const ty = k * (165 + lean * 70);
  cam.position.set(Math.sin(ang) * dist, ty + k * (120 - lean * 40), Math.cos(ang) * dist); cam.lookAt(0, ty, 0);
  glow.material.opacity = 0.75 + v * 0.35 + arms * 0.2;
  renderer.render(scene, cam);
  // overlay: sparkles, labels, the mark
  cx.drawImage(gl, 0, 0);
  for (const s of sparkC) { const a = Math.max(0, Math.sin(t * 2.2 + s.ph)); if (a > 0.1) star(s.x, s.y, s.sz * a, a * 0.9); }
  for (const L of LABELS) { const a = win(t, L.t0, L.t1, 0.25); if (a < 0.01) continue;
    cx.save(); cx.globalAlpha = a; cx.font = '700 46px "DejaVu Sans Mono", monospace'; cx.textAlign = 'center';
    const y = L.y || 160, wv = cx.measureText(L.text).width + 44;
    cx.fillStyle = 'rgba(20,14,6,0.78)'; cx.fillRect(540 - wv / 2, y - 50, wv, 70); cx.fillStyle = '#ffd81c'; cx.fillText(L.text, 540, y); cx.restore(); }
  cx.save(); cx.font = '500 22px "DejaVu Sans Mono", monospace'; cx.textAlign = 'left'; cx.fillStyle = 'rgba(255,240,200,0.75)'; cx.fillText(TAG, 28, 46); cx.restore();
  cx.save(); cx.font = '600 24px "DejaVu Sans Mono", monospace'; cx.textAlign = 'center'; cx.fillStyle = '#ffd81c'; cx.fillText('[pode industries]', 540, 1050); cx.restore();
  return out.toDataURL('image/jpeg', 0.92);
};
window.ready = fetch('spec.json').then((r) => r.json()).then((j) => build(j.spec || j));
