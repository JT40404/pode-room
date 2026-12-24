// three.js pieces of pode, built from his shared shape (api/_podeshape.js). the room and the powerbomb game both use these,
// so he's the same pode everywhere; the robopode CAD viewer draws the same parts. k scales millimetres to scene units.
import * as THREE from 'three';
import { loftRings, cleanPart } from '../api/_cadlib.js';
import { SHAPE_PARTS, lookOf } from '../api/_podeshape.js';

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
