// three.js pieces of pode, built from his shared shape (api/_podeshape.js). the room and the powerbomb game both use these,
// so he's the same pode everywhere; the robopode CAD viewer draws the same parts. k scales millimetres to scene units.
import * as THREE from 'three';
import { loftRings, cleanPart } from '../api/_cadlib.js';
import { SHAPE_PARTS, lookOf } from '../api/_podeshape.js';
import { skinOf, INK, INK_MM } from '../api/_skin.js';

export const CANON_LOOK = lookOf({ parts: SHAPE_PARTS });

/** his body: one smooth loft through the merged sections, in scene units */
export function bodyGeometry(sections, k, seg = 64, per = 6) {
  const fake = { sections: sections.map((s) => [s[0], s[1], s[2], s[3]]) };
  const R = loftRings(fake, seg, per), pos = [], idx = [];
  for (const ring of R) for (const q of ring) pos.push(q[0] * k, q[1] * k, q[2] * k);
  const n = seg;
  for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + ((j + 1) % n); idx.push(a, a + n, b, b, a + n, b + n); }
  for (const [ri, flip] of [[0, true], [R.length - 1, false]]) {
    const c = pos.length / 3, ring = R[ri], m = ring.reduce((acc, q) => [acc[0] + q[0] / n, acc[1] + q[1] / n, acc[2] + q[2] / n], [0, 0, 0]);
    pos.push(m[0] * k, m[1] * k, m[2] * k);
    for (let j = 0; j < n; j++) { const a = ri * n + j, b = ri * n + ((j + 1) % n); if (flip) idx.push(c, b, a); else idx.push(c, a, b); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** any one CAD part as a mesh (or a group, for tubes), positioned and turned, in scene units */
export function partObject(part, k, mat) {
  const p = cleanPart(part) || part;
  const [a, b, c] = p.size.map((v) => v * k);
  let o;
  if (p.shape === 'tube') {
    o = new THREE.Group();
    const pts = p.path.map((q) => new THREE.Vector3(q[0] * k, q[1] * k, q[2] * k));
    const r = a / 2;
    if (pts.length > 2) o.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 8, r, 8), mat));
    else { const A = pts[0], B = pts[1], len = A.distanceTo(B); const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.001, len), 4, 8), mat); m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()); o.add(m); }
  } else if (p.shape === 'loft') o = new THREE.Mesh(bodyGeometry(p.sections, k), mat);
  else {
    let g;
    if (p.shape === 'box') g = new THREE.BoxGeometry(a, b, c);
    else if (p.shape === 'sphere') g = new THREE.SphereGeometry(a / 2, 28, 18);
    else if (p.shape === 'ellipsoid') { g = new THREE.SphereGeometry(1, 32, 20); g.scale(a / 2, b / 2, c / 2); }
    else if (p.shape === 'cylinder') { g = new THREE.CylinderGeometry(c / 2, c / 2, b, 28); g.scale(a / c, 1, 1); }
    else { const r = Math.min(a, c) / 2; g = new THREE.CapsuleGeometry(r, Math.max(0.001, b - 2 * r), 8, 16); }
    o = new THREE.Mesh(g, mat);
  }
  o.position.set(p.at[0] * k, p.at[1] * k, p.at[2] * k);
  if (p.rot) o.rotation.set(...p.rot.map((d) => (d * Math.PI) / 180), 'XYZ');
  o.name = p.id;
  return o;
}

/** his spots as flat discs: [{ position, normal, radius }] in scene units */
export function spotDiscs(look, k) {
  if (!look.spots) return [];
  return look.spots.list.map((q) => ({ position: new THREE.Vector3(q[0] * k, q[1] * k, q[2] * k), normal: new THREE.Vector3(q[4], q[5], q[6]).normalize(), radius: (q[3] / 2) * k }));
}

// ---------- the one way he's drawn: his room, powerbomb, his videos and the body lab all call these ----------
let ramp = null;
/** flat cartoon light in three steps, the same steps everywhere */
export function podeRamp() {
  if (!ramp) { ramp = new THREE.DataTexture(new Uint8Array([150, 150, 150, 255, 214, 214, 214, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat); ramp.minFilter = ramp.magFilter = THREE.NearestFilter; ramp.needsUpdate = true; }
  return ramp;
}
const toonMat = (color, o = {}) => new THREE.MeshToonMaterial({ color: new THREE.Color(color), gradientMap: podeRamp(), toneMapped: false, ...o });
/** a fresh set of his materials (one set per scene, so one can fade without the others). k: scene units per millimetre */
export function podeMats(look, k, gain = 1) { // gain evens out how bright each place's lights are, so his green is the sheet's green in all of them
  const lit = (m) => { m.color.multiplyScalar(gain); return m; };
  const ink = (mm, pull = 0) => { const m = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide, toneMapped: false }), w = { value: mm * k }; m.onBeforeCompile = (sh) => { sh.uniforms.inkW = w; sh.vertexShader = 'uniform float inkW;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += normalize(normal) * inkW;')
    // a limb's line is drawn a little nearer, so it still shows where the limb rests against his body
    .replace('#include <project_vertex>', `#include <project_vertex>\n mvPosition.xyz *= 1.0 - ${(pull * k).toFixed(5)} / max(0.001, length(mvPosition.xyz)); gl_Position = projectionMatrix * mvPosition;`); }; m.customProgramCacheKey = () => `pode-ink${pull * k}`; return m; };
  return {
    skin: lit(toonMat(look.color)), spot: lit(toonMat(look.spots?.color || '#5a3d1e', { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -3 })),
    line: new THREE.MeshBasicMaterial({ color: INK, toneMapped: false }), eye: lit(toonMat('#ffd81c')), pupil: new THREE.MeshBasicMaterial({ color: '#0b0b0b', toneMapped: false }),
    lid: lit(toonMat(look.color, { side: THREE.DoubleSide })), ink: ink(INK_MM), inkArm: ink(INK_MM * 0.85, 9), inkLeg: ink(INK_MM * 0.9, 6),
  };
}
export function skinGeometry(m, k, from = [0, 0, 0]) {
  const pos = new Float32Array(m.pos.length); for (let i = 0; i < pos.length; i++) pos[i] = (m.pos[i] - from[i % 3]) * k;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(m.nor), 3)); g.setIndex(new THREE.BufferAttribute(m.idx, 1)); return g;
}
/** one piece of him (torso, arm_l, arm_r, leg_l, leg_r) with its ink line, spots and face lines. from: the point (mm) that sits at
 * the object's origin. rig: { bones, weights(x,y,z in mm) => [[bone, weight], ...] } makes it bend with those bones */
export function piece(look, name, k, M, { from = [0, 0, 0], rig = null } = {}) {
  const S = (look.skin ||= skinOf({ parts: look.parts })).groups[name], g = new THREE.Group(); g.name = name; if (!S) return g;
  const mk = (m, mat) => {
    const geo = skinGeometry(m, k, from); let o;
    if (rig) {
      const n = m.pos.length / 3, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) rig.weights(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]).forEach(([b, w], j) => { si[i * 4 + j] = b; sw[i * 4 + j] = w; });
      geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
      o = new THREE.SkinnedMesh(geo, mat); o.frustumCulled = false; o.userData.rigged = true;
    } else o = new THREE.Mesh(geo, mat);
    g.add(o); return o;
  };
  const skin = mk(S.skin, M.skin); skin.castShadow = true; g.userData.skin = skin;
  const ink = mk(S.skin, name === 'torso' ? M.ink : name.startsWith('arm') ? M.inkArm : M.inkLeg); ink.raycast = () => {}; ink.renderOrder = -1; ink.userData.isInk = true; g.userData.ink = ink;
  if (S.spots.idx.length) { const o = mk(S.spots, M.spot); o.userData.noInk = true; g.userData.spots = o; }
  if (S.lines.idx.length) { const o = mk(S.lines, M.line); o.userData.noInk = true; g.userData.lines = o; }
  return g;
}
/** join a bending piece to its bones: call once they're where they rest */
export function bindPiece(g, bones) { g.updateMatrixWorld(true); for (const b of bones) b.updateWorldMatrix(true, false); const sk = new THREE.Skeleton(bones); g.traverse((o) => { if (o.isSkinnedMesh) o.bind(sk, o.matrixWorld); }); return sk; }
/** an eye, looking along +z (its black ring is part of his face lines): { base, gaze }. turn gaze to make him look around */
export function eyeObject(e, k, M) {
  const r = e.r * k, base = new THREE.Group(), gaze = new THREE.Group(); base.add(gaze);
  gaze.add(new THREE.Mesh(new THREE.SphereGeometry(r, 36, 24), M.eye));
  // his pupil: a black lens, wider than tall, wrapped on the front of the ball
  const w = (e.pupil ? e.pupil.size[0] / 2 : e.r * 0.5) * k, h = (e.pupil ? e.pupil.size[1] / 2 : e.r * 0.33) * k, pos = [0, 0, r * 1.012], idx = [], N = 32, R = 4;
  for (let i = 1; i <= R; i++) for (let j = 0; j < N; j++) { const t = (j / N) * Math.PI * 2, x = (Math.cos(t) * w * i) / R, y = (Math.sin(t) * Math.pow(Math.abs(Math.sin(t)), 0.35) * h * i) / R; pos.push(x, y, Math.sqrt(Math.max(0, r * r - x * x - y * y)) * 1.012); }
  for (let j = 0; j < N; j++) { const n = (j + 1) % N; idx.push(0, 1 + j, 1 + n); for (let i = 0; i < R - 1; i++) { const a = 1 + i * N; idx.push(a + j, a + N + j, a + n, a + n, a + N + j, a + N + n); } }
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); pg.setIndex(idx); pg.computeVertexNormals(); gaze.add(new THREE.Mesh(pg, M.pupil));
  base.position.set(...e.at.map((v) => v * k)); base.lookAt(base.position.clone().add(new THREE.Vector3(...e.fwd)));
  return { base, gaze, r };
}

/** the approved shape, fetched once (the room and the game share it); falls back to the built-in one */
let pending = null;
export function fetchLook({ timeout = 1500, url = '/api/body?shape=1' } = {}) {
  if (!pending) {
    pending = Promise.race([
      fetch(url, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => (d && Array.isArray(d.parts) && d.parts.length ? lookOf({ parts: d.parts, v: d.v }) : null)).catch(() => null),
      new Promise((res) => setTimeout(() => res(null), timeout)),
    ]).then((l) => l || CANON_LOOK);
  }
  return pending;
}
