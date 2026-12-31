// pode's CAD body, talking: one frame at a time for a joke video. window.frame(t) draws time t (seconds) and returns a jpeg.
import * as THREE from 'three';
import { loftRings } from '../../../api/_cadlib.js';
import { lookOf } from '../../../api/_podeshape.js';
import { piece, bindPiece, podeMats, eyeObject, partObject } from '../../../src/podelook.js';

import { createStage } from './stage.js';
import { createVisuals, is3D, lit, wholeBody } from './visuals.js';
import { clipSounds } from '../../../api/_clips.js';

const W = 1080, H = 1080;
const gl = document.createElement('canvas'); gl.width = W; gl.height = H;
const out = document.createElement('canvas'); out.width = W; out.height = H; const cx = out.getContext('2d');
const renderer = new THREE.WebGLRenderer({ canvas: gl, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false); renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#1d140c'); const DARK = new THREE.Color('#12222b'), WARM = new THREE.Color('#1d140c');
const cam = new THREE.PerspectiveCamera(30, 1, 10, 8000);

// ---------- the room: warm planks, a dark wall, the glow behind him ----------
function planks() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024; const g = c.getContext('2d');
  g.fillStyle = '#b8862e'; g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#c4923a' : '#ad7d2a'; g.fillRect(0, i * 128, 1024, 124); g.fillStyle = '#5a3a12'; g.fillRect(0, i * 128 + 124, 1024, 4); }
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(90,58,18,${0.05 + Math.random() * 0.08})`; g.fillRect(Math.random() * 1024, Math.random() * 1024, 40 + Math.random() * 160, 2); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(9, 9); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const floor = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000), new THREE.MeshStandardMaterial({ map: planks(), color: '#9a8060', roughness: 0.9 }));
floor.rotation.x = -Math.PI / 2; floor.position.y = -8; scene.add(floor);
const wall = new THREE.Mesh(new THREE.PlaneGeometry(16000, 6000), new THREE.MeshStandardMaterial({ color: '#3a2a18', roughness: 1 }));
wall.position.set(0, 2900, -900); scene.add(wall);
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
const tipG = new THREE.Group(), stage = createStage(scene, tipG);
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
const shellMats = [], glowParts = [], inkMeshes = [];
const outside = [], BACK = { z: 100 };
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
  // his outside: the same sculpted pode as his room and powerbomb (src/podelook.js), hung on this rig
  const L = lookOf(spec), M = podeMats(L, 1, 0.77); shellMats.push(M.skin, M.spot, M.line);
  const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
  const hang = (g, to) => { to.add(g); inkMeshes.push(g.userData.ink); return g; };
  const neck = pivots.head[1], torso = hang(piece(L, 'torso', 1, M, { rig: { weights: (x, y) => { const w = smooth((y - neck + 14) / 44); return [[0, 1 - w], [1, w]]; } } }), root);
  bindPiece(torso, [root, rig.head]);
  for (const n of ['arm_l', 'arm_r', 'leg_l', 'leg_r']) if (L.skin.groups[n]) hang(piece(L, n, 1, M, { from: pivots[n] }), rig[n]);
  for (const e of L.eyes) { const kk = 'eye_' + (e.at[0] < 0 ? 'l' : 'r'), o = eyeObject(e, 1, M); o.base.position.sub(new THREE.Vector3(...pivots[kk])); rig[kk].add(o.base); }
  for (const p of L.skin.extras) { const m = new THREE.MeshToonMaterial({ color: p.color }); shellMats.push(m); root.add(partObject(p, 1, m)); }
  // his insides, for the x-ray
  for (const p of spec.parts) {
    if (p.kind === 'shell' || p.kind === 'eye') continue;
    const k = rigFor(p, by), g = k ? rig[k] : root, off = worldPivot(k);
    const mat = new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.4, metalness: p.kind === 'frame' ? 0.6 : 0.05 });
    const m = p.shape === 'tube' ? tube(p, mat) : new THREE.Mesh(geometry(p), mat);
    m.position.set(p.at[0] - off[0], p.at[1] - off[1], p.at[2] - off[2]);
    m.rotation.set(...p.rot.map((d) => (d * Math.PI) / 180), 'XYZ');
    m.visible = false; glowParts.push({ m, mat, p }); g.add(m);
  }
  // the parts of his outside a picture can light up (hands, feet, eyes): a glowing copy, only there while it's pointed at
  for (const p of spec.parts) { if (p.kind !== 'shell' && p.kind !== 'eye') continue; const k = rigFor(p, by), off = worldPivot(k), mat = new THREE.MeshStandardMaterial({ color: '#ffd21c', emissive: '#ffb000', emissiveIntensity: 0.5, transparent: true, opacity: 0.85 }), m = p.shape === 'tube' ? tube(p, mat) : new THREE.Mesh(geometry(p), mat);
    m.position.set(p.at[0] - off[0], p.at[1] - off[1], p.at[2] - off[2]); m.rotation.set(...p.rot.map((d) => (d * Math.PI) / 180), 'XYZ'); m.scale.setScalar(1.04); m.visible = false; (k ? rig[k] : root).add(m); outside.push({ m, p }); }
  // his mouth opening: a dark lens under the mouth line that opens with his voice
  const mp = spec.parts.find((p) => /mouth/.test(p.id) && !/tick/.test(p.id)), h = pivots.head, ma = mp ? mp.at : [0, h[1] + 10, 130];
  const mm = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), new THREE.MeshStandardMaterial({ color: '#2a0d08', roughness: 0.9 }));
  mm.position.set(ma[0] - h[0], ma[1] - 4 - h[1], ma[2] - 2 - h[2]); mm.scale.set(48, 1, 12); (mp && rigFor(mp, by) === 'head' ? rig.head : root).add(mm); mouthOpen = mm;
  // aim: the middle of him, whatever size he is now
  const box = new THREE.Box3().setFromObject(root); HT = Math.max(120, box.max.y - box.min.y); FRONT = Math.max(40, box.max.z); BACK.z = Math.max(40, -box.min.z); stage.rest(HT); glow.position.y = HT * 0.58; glow.scale.setScalar(HT / 330);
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
let VIS = [], SUBS = []; // what each line shows, and what he says (from shoot.py, timed)
let EDITS = [], CLIPS = [], GUY = 0; // CLIPS: the powerbomb moves and the ones he made up, timed to his lines
let LOOK = 'normal'; const MEDIA = {};
const loadImg = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
window.setup = async (o) => {
  BEATS = o.beats; ENV = o.env; FPS = o.fps || 30; TAG = o.tag || ''; LABELS = o.labels || []; EDITS = o.edits || []; LOOK = o.look || 'normal'; GUY = [...JSON.stringify(o.beats || '')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7);
  CLIPS = BEATS.map((b) => ({ b, c: stage.find(b.move, o.anims || []) })).filter((x) => x.c).map(({ b, c }) => ({ t0: b.t0, t1: Math.max(b.t1, b.t0 + c.sec), c, room: stage.room(c) })).sort((a, b) => a.t0 - b.t0);
  // while something is being shown he talks in the corner or stands still for it: his big moves are for the lines without a picture
  VIS = await Promise.all((o.visuals || []).map(async (v) => ({ ...v, img: v.svgFile ? await loadImg(v.svgFile) : null }))); SUBS = o.subs || [];
  CLIPS = CLIPS.filter((c) => !VIS.some((v) => c.t0 >= v.t0 - 0.05 && c.t0 < v.t1 - 0.05)).map((c) => { const v = VIS.find((q) => q.t0 > c.t0 && q.t0 < c.t1); return v ? { ...c, t1: v.t0 } : c; });
  MEDIA.shots = {}; for (const v of VIS) if (v.show === 'page') MEDIA.shots[v.page] ||= await loadImg(`shot_${v.page}.jpg`);
  CLIPS.forEach((c, i) => { const n = CLIPS[i + 1]; if (n) c.t1 = Math.min(c.t1, n.t0); });
  window.cues = CLIPS.flatMap((c) => clipSounds(c.c).map((s) => ({ t: c.t0 + s.at * (c.t1 - c.t0), kind: s.kind })));
  const m = o.media || {};
  if (m.art) MEDIA.art = await loadImg('art.png'); if (m.sheet) MEDIA.sheet = await loadImg('sheet.webp'); if (m.doodle) MEDIA.doodle = await loadImg('doodle.svg');
  // a whole-video look that is one of his edits runs the length of the video
  if (['vhs', 'deep_fry', 'blueprint'].includes(LOOK)) EDITS.push({ fx: LOOK, t0: 0, t1: 9999, whole: true });
};
const seen = (t) => VIS.find((v) => t >= v.t0 && t < v.t1) || null; // what's being shown right now
const env = (t) => { const i = Math.floor(t * FPS); return ENV[Math.max(0, Math.min(ENV.length - 1, i))] || 0; };
const beat = (t, move) => (seen(t) ? 0 : BEATS.filter((b) => b.move === move).reduce((m, b) => Math.max(m, win(t, b.t0, b.t1, b.a || 0.35)), 0));

// ---------- his edits: the shitposting layer on top. each is { fx, t0, t1, text? } (from shoot.py, timed to his lines)
const edit = (t, fx) => (seen(t) && fx !== 'flash' ? null : EDITS.filter((e) => e.fx === fx && t >= e.t0 && t <= e.t1).sort((a, b) => b.t0 - a.t0)[0] || null); // no trick ever covers a picture that explains something
const amt = (t, e, a = 0.12) => (e ? win(t, e.t0, e.t1, Math.min(a, (e.t1 - e.t0) / 3)) : 0);
const P = new THREE.Vector3();
function screenOf(obj, dy = 0) { obj.updateWorldMatrix(true, false); P.setFromMatrixPosition(obj.matrixWorld); P.y += dy; P.project(cam); return [(P.x + 1) / 2 * W, (1 - P.y) / 2 * H]; }
function memeText(text, y, size = 92) {
  cx.save(); cx.font = `900 ${size}px "DejaVu Sans", sans-serif`; cx.textAlign = 'center'; cx.lineJoin = 'round';
  let s = size; while (cx.measureText(text).width > W - 70 && s > 40) { s -= 6; cx.font = `900 ${s}px "DejaVu Sans", sans-serif`; }
  cx.lineWidth = s / 6; cx.strokeStyle = '#000'; cx.strokeText(text, W / 2, y); cx.fillStyle = '#fff'; cx.fillText(text, W / 2, y); cx.restore();
}

// ---------- his wider cut: other ways to draw the picture, overlays, and cutaways to other media of his ----------
const small = document.createElement('canvas'); small.width = small.height = 90; const sx = small.getContext('2d');
function lookFilter(t0) {
  if (seen(t0)) return [];
  return LOOK === 'black_and_white' ? ['grayscale(1) contrast(1.25)'] : LOOK === 'film' ? ['sepia(0.55) contrast(1.1) brightness(0.95)']
    : LOOK === 'night_vision' ? ['grayscale(1) brightness(1.3) sepia(1) hue-rotate(60deg) saturate(5)'] : [];
}
function drawScene(t0) {
  if (edit(t0, 'pixelate')) { sx.imageSmoothingEnabled = true; sx.drawImage(gl, 0, 0, 90, 90); cx.imageSmoothingEnabled = false; cx.drawImage(small, 0, 0, W, H); cx.imageSmoothingEnabled = true; return; }
  if (edit(t0, 'clones')) { const e = edit(t0, 'clones'), n = t0 - e.t0 > (e.t1 - e.t0) / 2 ? 3 : 2, w = W / n; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) cx.drawImage(gl, i * w, j * w, w, w); return; }
  if (edit(t0, 'mirror')) { cx.drawImage(gl, 0, 0, W / 2, H, 0, 0, W / 2, H); cx.save(); cx.translate(W, 0); cx.scale(-1, 1); cx.drawImage(gl, 0, 0, W / 2, H, 0, 0, W / 2, H); cx.restore(); return; }
  cx.drawImage(gl, 0, 0);
  if (edit(t0, 'echo')) { cx.save(); cx.globalCompositeOperation = 'lighter'; for (const [k, a] of [[1.06, 0.22], [1.13, 0.12], [1.2, 0.06]]) { cx.globalAlpha = a; cx.drawImage(gl, W / 2 - (W * k) / 2, H / 2 - (H * k) / 2, W * k, H * k); } cx.restore(); }
}
function wrapText(text, y, size, color = '#fff', maxW = W - 120) {
  cx.save(); cx.font = `900 ${size}px "DejaVu Sans", sans-serif`; cx.textAlign = 'center'; cx.lineJoin = 'round';
  const words = text.split(' '), rows = []; let r = '';
  for (const w of words) { const tr = r ? `${r} ${w}` : w; if (cx.measureText(tr).width > maxW && r) { rows.push(r); r = w; } else r = tr; } if (r) rows.push(r);
  rows.forEach((row, i) => { const yy = y + (i - (rows.length - 1) / 2) * size * 1.15; cx.lineWidth = size / 7; cx.strokeStyle = '#000'; cx.strokeText(row, W / 2, yy); cx.fillStyle = color; cx.fillText(row, W / 2, yy); });
  cx.restore();
}
function grain(a, n = 700) { cx.save(); cx.globalAlpha = a; for (let i = 0; i < n; i++) { cx.fillStyle = Math.random() < 0.5 ? '#000' : '#fff'; cx.fillRect(Math.random() * W, Math.random() * H, 2, 2); } cx.restore(); }
function vignette(a) { const v = cx.createRadialGradient(W / 2, H / 2, W * 0.3, W / 2, H / 2, W * 0.75); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, `rgba(0,0,0,${a})`); cx.fillStyle = v; cx.fillRect(0, 0, W, H); }
function monoText(text, x, y, size, color, align = 'left') { cx.save(); cx.font = `700 ${size}px "DejaVu Sans Mono", monospace`; cx.textAlign = align; cx.fillStyle = '#000'; cx.fillText(text, x + 3, y + 3); cx.fillStyle = color; cx.fillText(text, x, y); cx.restore(); }
const V2 = createVisuals(cx, W, H, MEDIA);
function overlays(t0, t) {
  if (seen(t0)) return;
  if (LOOK === 'film') { grain(0.12); vignette(0.6); }
  if (LOOK === 'night_vision') { cx.save(); cx.globalAlpha = 0.2; for (let y = 0; y < H; y += 4) { cx.fillStyle = '#000'; cx.fillRect(0, y, W, 2); } cx.restore(); grain(0.15); vignette(0.9); monoText('REC', 60, 110, 40, '#9f9'); }
  const bp = edit(t0, 'blueprint');
  if (bp) { cx.save(); cx.strokeStyle = 'rgba(200,230,255,0.22)'; cx.lineWidth = 1; for (let i = 0; i <= W; i += 54) { cx.beginPath(); cx.moveTo(i, 0); cx.lineTo(i, H); cx.moveTo(0, i); cx.lineTo(W, i); cx.stroke(); } cx.restore(); monoText(TAG.split(' · ')[0].toUpperCase() + ' · SHEET 1 OF 1', W - 40, H - 80, 26, '#dff', 'right'); }
  const vh = edit(t0, 'vhs');
  if (vh) {
    cx.save(); cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.25; cx.drawImage(out, 6, 0); cx.drawImage(out, -6, 0); cx.restore();
    cx.save(); cx.globalAlpha = 0.18; for (let y = 0; y < H; y += 3) { cx.fillStyle = '#000'; cx.fillRect(0, y, W, 1); } cx.restore();
    const by = ((t0 * 180) % (H + 200)) - 100; cx.drawImage(out, 0, by, W, 40, 14, by, W, 40); grain(0.08, 400);
    if (vh.whole ? Math.floor(t0) % 6 < 4 : true) monoText('PLAY ▶', 60, 110, 46, '#fff');
    monoText('DEC 28 1998  ' + String(Math.floor(t0 / 60)).padStart(2, '0') + ':' + String(Math.floor(t0 % 60)).padStart(2, '0'), 60, H - 110, 34, '#fff');
  }
  const rw = edit(t0, 'rewind');
  if (rw) { cx.save(); cx.globalAlpha = 0.3; for (let i = 0; i < 6; i++) { const y = ((t0 * 900 + i * 197) % H); cx.drawImage(out, 0, y, W, 18, 30, y, W, 18); } cx.restore(); monoText('◀◀ REWIND', 60, 110, 52, '#fff'); }
  const sm = edit(t0, 'slowmo'); if (sm) { monoText('0.3x', W - 60, 110, 46, '#fff', 'right'); vignette(0.35); }
  const sp = edit(t0, 'spotlight');
  if (sp) { const a = amt(t0, sp, 0.15), [fx0, fy0] = screenOf(rig.head, -40), g = cx.createRadialGradient(fx0, fy0 + 60, 120, fx0, fy0 + 60, 420); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${0.93 * a})`); cx.fillStyle = g; cx.fillRect(0, 0, W, H); }
  const lb = edit(t0, 'letterbox');
  if (lb) { const a = amt(t0, lb, 0.3), h = 140 * a; cx.fillStyle = '#000'; cx.fillRect(0, 0, W, h); cx.fillRect(0, H - h, W, h); if (lb.text && a > 0.8) { cx.save(); cx.font = 'italic 600 44px "DejaVu Serif", serif'; cx.textAlign = 'center'; cx.fillStyle = '#ffe9a0'; cx.fillText(lb.text, W / 2, H - 58); cx.restore(); } }
  const nw = edit(t0, 'news');
  if (nw) { const a = amt(t0, nw, 0.2), y = H - 250 + (1 - a) * 300;
    cx.fillStyle = '#c4161c'; cx.fillRect(40, y, 300, 62); cx.fillStyle = '#fff'; cx.fillRect(40, y + 62, W - 80, 86); cx.fillStyle = '#111'; cx.fillRect(40, y + 148, W - 80, 40);
    cx.save(); cx.font = '900 40px "DejaVu Sans", sans-serif'; cx.fillStyle = '#fff'; cx.fillText('BREAKING', 62, y + 46);
    cx.font = '800 46px "DejaVu Sans", sans-serif'; cx.fillStyle = '#111'; let fs = 46; while (cx.measureText((nw.text || '').toUpperCase()).width > W - 130 && fs > 26) { fs -= 2; cx.font = `800 ${fs}px "DejaVu Sans", sans-serif`; } cx.fillText((nw.text || '').toUpperCase(), 62, y + 122);
    cx.beginPath(); cx.rect(40, y + 148, W - 80, 40); cx.clip(); cx.font = '600 26px "DejaVu Sans Mono", monospace'; cx.fillStyle = '#ffd81c'; const tick = 'PODE NEWS · LIVE FROM THE ROOM · ' + (nw.text || '').toUpperCase() + ' · '; cx.fillText(tick.repeat(4), 60 - ((t0 * 160) % cx.measureText(tick).width), y + 176); cx.restore();
    cx.save(); cx.font = '900 26px "DejaVu Sans", sans-serif'; cx.fillStyle = '#c4161c'; cx.fillRect(W - 200, 50, 150, 48); cx.fillStyle = '#fff'; cx.fillText('● LIVE', W - 185, 84); cx.restore(); }
  const ah = edit(t0, 'airhorn');
  if (ah) { const a = amt(t0, ah, 0.05); cx.save(); cx.globalAlpha = a * 0.55; cx.strokeStyle = '#fff'; cx.lineWidth = 6; const [ccx, ccy] = screenOf(rig.head, 0); for (let i = 0; i < 40; i++) { const an = i * 0.157 + t0 * 3, r0 = 330 + (i % 3) * 40; cx.beginPath(); cx.moveTo(ccx + Math.cos(an) * r0, ccy + Math.sin(an) * r0); cx.lineTo(ccx + Math.cos(an) * 1500, ccy + Math.sin(an) * 1500); cx.stroke(); } cx.restore(); }
  const st = edit(t0, 'sticker');
  if (st && MEDIA.doodle) { const a = amt(t0, st, 0.12), sz = 330 * (0.6 + 0.4 * a), hop = Math.abs(Math.sin(t0 * 6)) * 24; cx.save(); cx.translate(W - 210, 250 - hop); cx.rotate(D(Math.sin(t0 * 3) * 10)); cx.globalAlpha = a;
    cx.fillStyle = '#fff'; cx.fillRect(-sz / 2 - 12, -sz / 2 - 12, sz + 24, sz + 24); cx.drawImage(MEDIA.doodle, -sz / 2, -sz / 2, sz, sz); cx.restore(); }
}
function coverImg(img, k) { const r = Math.max(W / img.width, H / img.height) * k, w = img.width * r, h = img.height * r; cx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h); }
function containImg(img, k) { const r = Math.min(W / img.width, H / img.height) * k, w = img.width * r, h = img.height * r; cx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h); }
function cutaway(t0) {
  for (const fx of ['card', 'chart', 'doodle', 'token_art', 'sheet']) {
    const e = edit(t0, fx); if (!e) continue; const p = Math.min(1, (t0 - e.t0) / Math.max(0.5, e.t1 - e.t0));
    if (fx === 'card') { cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H); cx.save(); cx.font = 'italic 700 78px "DejaVu Serif", serif'; cx.textAlign = 'center'; cx.fillStyle = '#fff';
      const ws = e.text.split(' '), rows = []; let r = ''; for (const w of ws) { const tr = r ? `${r} ${w}` : w; if (cx.measureText(tr).width > W - 160 && r) { rows.push(r); r = w; } else r = tr; } if (r) rows.push(r);
      rows.forEach((row, i) => cx.fillText(row, W / 2, H / 2 + 26 + (i - (rows.length - 1) / 2) * 92)); cx.restore(); return true; }
    if (fx === 'chart') { cx.fillStyle = '#fbfbf6'; cx.fillRect(0, 0, W, H); const x0 = 140, x1 = W - 90, y0 = 260, y1 = H - 190;
      cx.strokeStyle = '#ccc'; cx.lineWidth = 2; for (let i = 0; i <= 5; i++) { const y = y0 + (i * (y1 - y0)) / 5; cx.beginPath(); cx.moveTo(x0, y); cx.lineTo(x1, y); cx.stroke(); }
      cx.strokeStyle = '#222'; cx.lineWidth = 5; cx.beginPath(); cx.moveTo(x0, y0 - 20); cx.lineTo(x0, y1); cx.lineTo(x1, y1); cx.stroke();
      const n = 60, q = Math.min(1, p / 0.75), pts = []; let rs = 11; const rnd = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i <= n; i++) { const u = i / n, base = e.dir === 'down' ? 0.85 - 0.8 * u * u : e.dir === 'zigzag' ? 0.5 + 0.35 * Math.sin(u * 14) * (0.4 + u) : 0.1 + 0.8 * u * u; pts.push([x0 + u * (x1 - x0), y1 - Math.max(0.02, Math.min(0.98, base + (rnd() - 0.5) * 0.08)) * (y1 - y0)]); }
      cx.strokeStyle = e.dir === 'down' ? '#d22' : '#1a9b3a'; cx.lineWidth = 9; cx.lineJoin = 'round'; cx.beginPath(); pts.slice(0, Math.max(2, Math.floor(q * n) + 1)).forEach(([x, y], i) => (i ? cx.lineTo(x, y) : cx.moveTo(x, y))); cx.stroke();
      cx.save(); cx.font = '900 64px "DejaVu Sans", sans-serif'; cx.textAlign = 'center'; cx.fillStyle = '#111'; let fs = 64; while (cx.measureText(e.text).width > W - 120 && fs > 34) { fs -= 4; cx.font = `900 ${fs}px "DejaVu Sans", sans-serif`; } cx.fillText(e.text, W / 2, 170); cx.restore();
      monoText('source: trust me', x1, y1 + 60, 26, '#888', 'right'); return true; }
    if (fx === 'doodle' && MEDIA.doodle) { cx.fillStyle = '#fff'; cx.fillRect(0, 0, W, H); cx.save(); cx.translate(W / 2, H / 2 + 40); cx.rotate(D(Math.sin(t0 * 2.5) * 2)); const sz = 860 * (0.94 + 0.06 * ease(p * 3)); cx.drawImage(MEDIA.doodle, -sz / 2, -sz / 2, sz, sz); cx.restore(); if (e.text) wrapText(e.text.toUpperCase(), 110, 76); return true; }
    if (fx === 'token_art' && MEDIA.art) { cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H); coverImg(MEDIA.art, 1.02 + p * 0.12); if (e.text) wrapText(e.text.toUpperCase(), H - 160, 80); return true; }
    if (fx === 'sheet' && MEDIA.sheet) { cx.fillStyle = '#f4efe2'; cx.fillRect(0, 0, W, H); containImg(MEDIA.sheet, 0.96 + p * 0.1); if (e.text) wrapText(e.text.toUpperCase(), H - 130, 70); return true; }
  }
  return false;
}
// ---------- showing a part, and acting out a physics test ----------
/** the lit parts to point at: at most one mark per spot (two microphones: two marks; a motor stacked on another: one) */
function spots3(v) { const all = [...glowParts, ...outside].filter((g) => (v.part === 'eyes' ? g.p.kind === 'eye' && !/pupil/.test(g.p.id) : lit(v, g.p))); const out = []; for (const g of all) { if (!/insides|motors/.test(v.part) && out.some((o) => Math.hypot(o.p.at[0] - g.p.at[0], o.p.at[1] - g.p.at[1], o.p.at[2] - g.p.at[2]) < 48)) continue; out.push({ o: g.m, p: g.p }); } return out; }
const arrow = new THREE.Group(); { const m = new THREE.MeshStandardMaterial({ color: '#e03131', emissive: '#a01010', emissiveIntensity: 0.4 }), a = new THREE.Mesh(new THREE.CylinderGeometry(15, 15, 150, 20), m), b = new THREE.Mesh(new THREE.ConeGeometry(36, 74, 24), m); a.position.y = -112; b.position.y = 0; arrow.add(a, b); arrow.visible = false; scene.add(arrow); }
/** the push comes in, hits at 40%, and he rocks and settles (it passed) or goes over (it failed). the other tests move what they test */
function arrowFor(S3, u, t0) {
  arrow.visible = false; if (S3?.show !== 'test') return 0; const front = S3.test === 'push front', side = S3.test === 'push side', since = u - 0.4;
  if (front || side) {
    const y = HT * 0.62, reach = front ? FRONT : 135, gone = since > 0.14, d = since < 0 ? 330 * (1 - ease(u / 0.4)) : 0; arrow.visible = !gone; arrow.position.set(front ? 0 : -reach - 40 - d, y, front ? reach + 40 + d : 30); arrow.rotation.set(front ? -Math.PI / 2 : 0, 0, front ? 0 : -Math.PI / 2);
    const lean2 = since < 0 ? 0 : S3.pass ? 11 * Math.exp(-since * 9) * Math.cos(since * 30) * Math.min(1, since * 40) : 84 * ease(since / 0.22);
    if (front) { tipG.position.z = -BACK.z; root.position.z = BACK.z; tipG.rotation.x = -D(lean2); } else { tipG.position.x = 110; root.position.x = -110; tipG.rotation.z = -D(lean2); }
  } else if (S3.test === 'reach') { const w = Math.sin(u * Math.PI * 2) * 0.5 + 0.5; rig.arm_l.rotation.set(-D(110 * w), 0, -D(30 * w)); rig.arm_r.rotation.set(-D(110 * (1 - w)), 0, D(30 * (1 - w))); rig.head.rotation.x = D(9 * Math.sin(u * 12)); }
  else if (S3.test === 'moving') rig.arm_r.rotation.set(-D(95 * Math.sin(Math.min(1, u * 1.3) * Math.PI)), 0, 0);
  return 1;
}
window.frame = (t0) => {
  // freeze frame: the picture holds on the moment it started (his voice keeps going over it)
  const fz = edit(t0, 'freeze'), sm = edit(t0, 'slowmo'), rw = edit(t0, 'rewind');
  const t = fz ? fz.t0 : rw ? Math.max(0, rw.t0 - (t0 - rw.t0) * 1.6) : sm ? sm.t0 + (t0 - sm.t0) * 0.3 : t0;

  const S = seen(t0), S3 = is3D(S) ? S : null, su = S ? Math.min(1, (t0 - S.t0) / Math.max(0.6, S.t1 - S.t0)) : 0;
  const v = env(t), v2 = env(t - 0.06);
  const lean = beat(t, 'lean_in'), leg = beat(t, 'lift_leg'), arms = beat(t, 'arms_up'), tip = beat(t, 'tip_over'), xr = beat(t, 'xray'), dart = beat(t, 'side_eye'), bounce = beat(t, 'bounce'), shake = beat(t, 'head_shake'), spin = beat(t, 'show_off');
  tipG.position.set(0, 0, FRONT); root.position.set(0, 0, -FRONT);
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
  mouthOpen.visible = v > 0.04; mouthOpen.scale.set(36 + v * 12, 0.5 + v * 17, 12);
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
  // a clip from the game, or one of his own: it takes over his whole body
  const clip = CLIPS.find((c) => t >= c.t0 && t < c.t1), near = CLIPS.reduce((m, c) => { const w = win(t, c.t0 - 0.35, c.t1 + 0.35, 0.45); return w > m.w ? { w, c } : m; }, { w: 0, c: null });
  let smash = -9;
  if (clip) {
    const r = stage.play(clip.c, (t - clip.t0) / (clip.t1 - clip.t0), clip.t1 - clip.t0, t, CLIPS.indexOf(clip) * 2 + GUY), p = r.p; smash = r.smash;
    tipG.rotation.set(0, 0, 0); tipG.position.y = 0; root.rotation.set(0, 0, 0);
    rig.arm_l.rotation.set(D(-p.arm_l * 125 - talkArm), 0, D(-p.arm_l * 22 - p.out * 75)); rig.arm_r.rotation.set(D(-p.arm_r * 125 + talkArm), 0, D(p.arm_r * 22 + p.out * 75));
    rig.leg_l.rotation.set(D(-p.leg_l * 45), 0, D(-p.leg_l * 30)); rig.leg_r.rotation.set(D(-p.leg_r * 45), 0, D(p.leg_r * 30));
    rig.head.rotation.set(D(-5 * v + p.nod * 14), D(p.look * 16), D(-p.tilt * 12)); rig.eye_l.rotation.y = rig.eye_r.rotation.y = D(Math.max(-25, Math.min(25, wander + p.eyes * 24)));
  } else { stage.clear(); rig.leg_r.rotation.set(0, 0, 0); }
  // a part of him, shown: he sits still, the shell goes clear, everything else dims and that part glows
  const show = S3?.show === 'part' && !wholeBody(S3) ? ease((t0 - S3.t0) / 0.45) : 0;
  if (S) { rig.head.rotation.set(D(S3 ? 0 : -5 * v), 0, S3 ? 0 : D(Math.sin(t * 1.3) * 2.5)); if (S3) { rig.eye_l.rotation.y = rig.eye_r.rotation.y = 0; rig.arm_l.rotation.set(0, 0, 0); rig.arm_r.rotation.set(0, 0, 0); } }
  const push = arrowFor(S3, su, t0);
  // x-ray: shell goes see-through, the motors light up
  for (const m of shellMats) { const see = xr > 0.01 || show > 0.01; if (m.transparent !== see) { m.transparent = see; m.needsUpdate = true; } m.opacity = 1 - Math.max(xr * 0.84, show * 0.8); m.depthWrite = Math.max(xr, show) < 0.5; }
  for (const k of inkMeshes) k.visible = xr < 0.3 && show < 0.3;
  for (const g of glowParts) { g.m.visible = xr > 0.02; if (g.p.kind === 'actuator') { g.mat.emissive = new THREE.Color('#ffcc00'); g.mat.emissiveIntensity = xr * (0.12 + 0.12 * Math.sin(t * 8 + g.p.at[0] * 0.05)); } }
  for (const g of glowParts) { const on = show > 0 && lit(S3, g.p); if (show > 0) g.m.visible = true; const dim = show > 0 && !on; if (g.mat.transparent !== dim) { g.mat.transparent = dim; g.mat.needsUpdate = true; } g.mat.opacity = dim ? 0.22 : 1; g.mat.depthWrite = !dim; if (on) { g.mat.emissive = new THREE.Color('#ffb000'); g.mat.emissiveIntensity = S3.part === 'insides' ? 0.05 : 0.95 + 0.25 * Math.sin(t0 * 6); } else if (g.p.kind !== 'actuator' || show > 0) g.mat.emissiveIntensity = 0; }
  for (const o of outside) o.m.visible = show > 0 && S3.part !== 'eyes' && lit(S3, o.p);
  glint.intensity = tp * 3 * Math.max(0, Math.sin(t * 30));
  // camera: slow drift, pushes in on lean, swings round for the x-ray, backs off at the end
  const k = HT / 330, ang = D(Math.sin(t * 0.25) * 14 + xr * 38), dist = k * (1250 - lean * 380 - xr * 80 + beat(t, 'pull_out') * 260);
  const ty = k * (165 + lean * 70);
  // a clip gets the room it needs: the camera backs off and faces front, and shakes when something goes through the table
  const nw = near.w, need = near.c ? Math.max(near.c.room.half * 1.06, near.c.room.top * 0.56) / Math.tan(D(15)) : dist, ang2 = ang * (1 - nw), dist2 = dist + (Math.max(dist, need) - dist) * nw, ty2 = ty + (Math.max(k * 165, (near.c ? Math.max(near.c.room.top * 0.5, near.c.room.half * 0.62) : 0)) - ty) * nw;
  const jolt = smash > 0 && smash < 0.45 ? (1 - smash / 0.45) * 26 : 0;
  cam.position.set(Math.sin(ang2) * dist2 + Math.sin(t * 95) * jolt, ty2 + k * (120 - lean * 40) + Math.cos(t * 83) * jolt, Math.cos(ang2) * dist2); cam.lookAt(Math.sin(t * 95) * jolt, ty2, 0);
  // a part is shown against plain dark blue, so it's the only bright thing there
  floor.visible = wall.visible = glow.visible = show < 0.05; scene.background = show < 0.05 ? WARM : DARK; if (show > 0.05) mouthOpen.visible = false;
  // the camera goes to what's being shown: close on a part, side on for a push, all the way round for his outside, and close on his face for the corner
  const tips = []; if (S) {
    if (S3?.show === 'part' && !wholeBody(S3)) {
      const B = new THREE.Box3(), pts = spots3(S3); for (const p of pts) B.expandByObject(p.o); const c = B.getCenter(new THREE.Vector3()), size = Math.max(90, B.getSize(new THREE.Vector3()).length()), near2 = Math.max(k * 760, size * 2.7), far = k * 1250, q = ease((t0 - S3.t0) / 0.9), dd = far + (near2 - far) * q, a2 = D(-24 + 44 * su) + (c.z < -20 && Math.abs(c.x) < 60 ? D(28) : 0), cy = k * 165 + (c.y - k * 165) * q;
      cam.position.set(c.x * q + Math.sin(a2) * dd, cy + dd * 0.2, Math.cos(a2) * dd + c.z * q); cam.lookAt(c.x * q, cy + dd * 0.02, c.z * q); tips.push(...pts);
    } else if (S3?.show === 'part') { const a2 = D(360 * ease(su)), dd = k * 1200; cam.position.set(Math.sin(a2) * dd, k * 260, Math.cos(a2) * dd); cam.lookAt(0, k * 165, 0); }
    else if (S3) { const side = S3.test === 'push front', a2 = D(side ? 62 : 8), dd = k * 1420; cam.position.set(Math.sin(a2) * dd, k * 270, Math.cos(a2) * dd); cam.lookAt(0, k * 185, 0); }
    else { const dd = k * 1130; cam.position.set(Math.sin(ang * 0.6) * dd, k * 250, Math.cos(ang * 0.6) * dd); cam.lookAt(0, k * 170, 0); }
  }
  glow.material.opacity = 0.75 + v * 0.35 + arms * 0.2;
  renderer.render(scene, cam);
  // overlay: sparkles, labels, the mark
  // the picture, through his edits
  const zp = edit(t0, 'zoom_punch'), sh = edit(t0, 'shake'), df = edit(t0, 'deep_fry'), dt = edit(t0, 'dutch'), om = edit(t0, 'ominous'), gl2 = edit(t0, 'glitch'), fl = edit(t0, 'flash'), lz = edit(t0, 'laser_eyes');
  const face = screenOf(rig.head, 60), z = 1 + amt(t0, zp, 0.06) * 1.25 + amt(t0, om, 1.2) * 0.18 + amt(t0, fz, 0.05) * 0.35;
  const jx = (sh || zp ? (Math.sin(t0 * 91) + Math.sin(t0 * 57)) * (sh ? 16 : 6) : 0), jy = (sh || zp ? (Math.cos(t0 * 83) + Math.sin(t0 * 41)) * (sh ? 16 : 6) : 0);
  cx.save(); cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H);
  const f = [...lookFilter(t0)]; if (edit(t0, 'thermal')) f.push('invert(1) hue-rotate(180deg) saturate(3) contrast(1.3)'); if (edit(t0, 'blueprint')) f.push('grayscale(1) invert(1) sepia(1) hue-rotate(175deg) saturate(4) brightness(0.85) contrast(1.4)'); if (df) f.push('saturate(4) contrast(1.9) brightness(1.08) hue-rotate(-12deg)'); if (om) f.push(`grayscale(${amt(t0, om, 0.6)}) brightness(${1 - amt(t0, om, 0.6) * 0.35})`); if (f.length) cx.filter = f.join(' ');
  const spn = edit(t0, 'spin'), bb = edit(t0, 'bass_boost'); cx.translate(face[0] + jx + (bb ? Math.sin(t0 * 70) * 10 * env(t0) : 0), face[1] + jy); cx.rotate(amt(t0, dt, 0.25) * D(-14) + (spn ? D(360) * ease((t0 - spn.t0) / (spn.t1 - spn.t0)) : 0)); if (bb) { const q = 1 + env(t0) * 0.08; cx.scale(q, q); } cx.scale(z, z); cx.translate(-face[0], -face[1]);
  drawScene(t0); cx.restore();
  if (df) { cx.save(); cx.globalAlpha = 0.18; for (let i = 0; i < 900; i++) { cx.fillStyle = Math.random() < 0.5 ? '#ff5a00' : '#fff'; cx.fillRect(Math.random() * W, Math.random() * H, 2, 2); } cx.restore(); }
  if (gl2) { const a = amt(t0, gl2, 0.05); for (let i = 0; i < 9; i++) { const y = Math.floor(((Math.sin(t0 * 37 + i * 7.3) + 1) / 2) * H), h = 12 + ((i * 29) % 60), dx = Math.sin(t0 * 63 + i) * 60 * a; cx.drawImage(out, 0, y, W, h, dx, y, W, h); }
    cx.save(); cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.35 * a; cx.fillStyle = '#ff0040'; cx.fillRect(0, 0, W, H); cx.restore(); }
  if (lz) { // laser eyes: two beams out of his eyes, hot white core, red glow
    const a = amt(t0, lz, 0.1); for (const e of [rig.eye_l, rig.eye_r]) { const [ex, ey] = screenOf(e);
      cx.save(); cx.globalCompositeOperation = 'lighter'; cx.lineCap = 'round';
      for (const [w, c] of [[46, 'rgba(255,0,0,0.35)'], [22, 'rgba(255,40,20,0.8)'], [7, 'rgba(255,255,230,1)']]) { cx.globalAlpha = a; cx.strokeStyle = c; cx.lineWidth = w; cx.beginPath(); cx.moveTo(ex, ey); cx.lineTo(ex + (ex - W / 2) * 3 + 40, ey + 1400); cx.stroke(); }
      const g = cx.createRadialGradient(ex, ey, 0, ex, ey, 70); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,0,0,0)'); cx.fillStyle = g; cx.fillRect(ex - 70, ey - 70, 140, 140); cx.restore(); } }
  if (om) { const a = amt(t0, om, 0.6), v = cx.createRadialGradient(W / 2, H / 2, W * 0.25, W / 2, H / 2, W * 0.75); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, `rgba(0,0,0,${0.85 * a})`); cx.fillStyle = v; cx.fillRect(0, 0, W, H); }
  if (fl) { const k = 1 - Math.min(1, (t0 - fl.t0) / 0.35); if (k > 0) { cx.save(); cx.globalAlpha = k; cx.fillStyle = '#fff'; cx.fillRect(0, 0, W, H); cx.restore(); } }
  overlays(t0, t);
  const cut = S && !S3 ? (V2.board(S, su, t0, S.img), V2.corner(gl), true) : cutaway(t0); // cuts to other media cover the whole picture
  const cap = cut ? null : edit(t0, 'caption') || (fz?.text ? fz : null); if (cap?.text) memeText(cap.text.toUpperCase(), fz ? H - 150 : 150);
  if (zp?.text && !cut) memeText(zp.text.toUpperCase(), H - 150, 84);

  if (S3) { cam.updateMatrixWorld(); const a = ease((t0 - S3.t0 - 0.55) / 0.35);
    if (S3.show === 'test') { V2.plate('physics test', S3.name); V2.stamp(S3.pass, ease((su - 0.62) / 0.08)); }
    else if (wholeBody(S3)) V2.plate(S3.text || 'the outside of his robot body', S3.name);
    else { const P2 = tips.map((q) => { q.o.updateWorldMatrix(true, false); const w = new THREE.Box3().setFromObject(q.o).getCenter(new THREE.Vector3()).project(cam); return [(w.x + 1) / 2 * W, (1 - w.y) / 2 * H]; }).sort((m, n) => m[1] - n[1]); const [x, y] = P2[0] || [W / 2, H / 2]; for (const q of P2.slice(0, 8)) { cx.save(); cx.globalAlpha = a; cx.beginPath(); cx.arc(q[0], q[1], 34 + Math.sin(t0 * 5) * 4, 0, 7); cx.strokeStyle = '#ffd21c'; cx.lineWidth = 6; if (P2.length < 9 && S3.part !== 'insides') cx.stroke(); cx.restore(); } V2.pin(S3.name, S3.text || '', x, y - (S3.part === 'insides' ? 0 : 34), W / 2, 110, a); } }
  const sb = SUBS.find((q) => t0 >= q.t0 && t0 < q.t1), busy = !cut && (edit(t0, 'letterbox') || edit(t0, 'news') || fz?.text || zp?.text); if (sb && !busy) V2.subtitle(sb.text, cut && !!S && !S3);
  if (!cut && !S) for (const s of sparkC) { const a = Math.max(0, Math.sin(t * 2.2 + s.ph)); if (a > 0.1) star(s.x, s.y, s.sz * a, a * 0.9); }
  for (const L of cut || S ? [] : LABELS) { const a = win(t, L.t0, L.t1, 0.25); if (a < 0.01) continue;
    cx.save(); cx.globalAlpha = a; cx.font = '700 46px "DejaVu Sans Mono", monospace'; cx.textAlign = 'center';
    const y = (L.y || 160) + ((L.y || 160) < 400 && edit(t0, 'caption') ? 120 : 0), wv = cx.measureText(L.text).width + 44;
    cx.fillStyle = 'rgba(20,14,6,0.78)'; cx.fillRect(540 - wv / 2, y - 50, wv, 70); cx.fillStyle = '#ffd81c'; cx.fillText(L.text, 540, y); cx.restore(); }
  cx.save(); cx.font = '500 22px "DejaVu Sans Mono", monospace'; cx.textAlign = 'left'; cx.fillStyle = 'rgba(255,240,200,0.75)'; if (!S) cx.fillText(TAG, 28, 46); cx.restore();
  cx.save(); cx.font = '600 24px "DejaVu Sans Mono", monospace'; cx.textAlign = 'center'; cx.fillStyle = S && !S3 ? '#8a1212' : '#ffd81c'; cx.fillText('[pode industries]', 540, 1050); cx.restore();
  return out.toDataURL('image/jpeg', 0.92);
};
window.ready = fetch('spec.json').then((r) => r.json()).then((j) => build(j.spec || j));
