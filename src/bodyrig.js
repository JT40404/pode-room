// pode's body as a 3D object with working joints, built from his CAD model: his sculpted skin outside, every real part inside, a
// group per joint nested the way the parts are. the robopode viewer turns the joints by hand; his gym plays real test runs on them
import * as THREE from 'three';
import { lookOf } from '../api/_podeshape.js';
import { GROUPS, sort as sortParts, partField } from '../api/_skin.js';
import { loftRings } from '../api/_cadlib.js';
import { piece, bindPiece, podeMats, eyeObject } from './podelook.js';

function loftGeometry(p) {
  const R = loftRings(p, 48, 8), n = 48, pos = [], idx = [];
  for (const ring of R) for (const q of ring) pos.push(...q);
  for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + ((j + 1) % n); idx.push(a, a + n, b, b, a + n, b + n); }
  // close the bottom and top with a centre point each
  for (const [ri, flip] of [[0, true], [R.length - 1, false]]) {
    const c = pos.length / 3, ring = R[ri], m = ring.reduce((acc, q) => [acc[0] + q[0] / n, acc[1] + q[1] / n, acc[2] + q[2] / n], [0, 0, 0]);
    pos.push(...m);
    for (let j = 0; j < n; j++) { const a = ri * n + j, b = ri * n + ((j + 1) % n); if (flip) idx.push(c, b, a); else idx.push(c, a, b); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// a tube is round bars between its path points, with round joints (the same as the CAD file's hull chain)
function tubeObject(p, mat) {
  const g = new THREE.Group(), r = p.size[0] / 2;
  p.path.forEach((a, i) => {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 10), mat); ball.position.set(...a); g.add(ball);
    const b = p.path[i + 1]; if (!b) return;
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), len = A.distanceTo(B);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 16), mat);
    bar.position.copy(A).add(B).multiplyScalar(0.5); bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()); g.add(bar);
  });
  return g;
}
function geometry(p) {
  const [x, y, z] = p.size;
  if (p.shape === 'loft') return loftGeometry(p);
  if (p.shape === 'box') return new THREE.BoxGeometry(x, y, z);
  if (p.shape === 'sphere') return new THREE.SphereGeometry(x / 2, 40, 24);
  if (p.shape === 'ellipsoid') { const g = new THREE.SphereGeometry(1, 48, 28); g.scale(x / 2, y / 2, z / 2); return g; }
  if (p.shape === 'cylinder') { const g = new THREE.CylinderGeometry(z / 2, z / 2, y, 40); g.scale(x / z, 1, 1); return g; }
  const r = Math.min(x, z) / 2; return new THREE.CapsuleGeometry(r, Math.max(0.1, y - 2 * r), 10, 24);
}
/** { root, joints: [{ g, p, home }], shellMats, inks, bind }. add root to a scene, then call bind once */
export function bodyRig(s) {
    const root = new THREE.Group(), joints = [], shellMats = [], inks = [];
    const by = new Map(s.parts.map((p) => [p.id, p]));
    const jointOf = (p) => { for (let q = p; q; q = q.parent ? by.get(q.parent) : null) if (q.joint) return q; return null; };
    // a group per joint, nested like the parts are, so moving a joint carries everything attached to it
    const groups = new Map();
    const groupFor = (jp) => {
      if (!jp) return root;
      if (groups.has(jp.id)) return groups.get(jp.id).g;
      const parentJ = jp.parent ? jointOf(by.get(jp.parent)) : null, pg = groupFor(parentJ);
      const g = new THREE.Group(), base = parentJ ? parentJ.joint.pivot : [0, 0, 0];
      g.position.set(jp.joint.pivot[0] - base[0], jp.joint.pivot[1] - base[1], jp.joint.pivot[2] - base[2]);
      pg.add(g); groups.set(jp.id, { g, p: jp }); joints.push({ g, p: jp, home: g.position.clone() });
      return g;
    };
    // his outside, the same sculpted skin as everywhere else: every point follows the parts it's nearest, so it bends at his joints
    const L = lookOf(s), M = podeMats(L, 1, 0.95); shellMats.push(M.skin, M.spot, M.line);
    const S0 = sortParts(s), bind = [];
    for (const name of GROUPS) {
      const own = S0.G[name]; if (!own.length) continue;
      const bones = own.map((p) => groupFor(jointOf(p))), F = own.map((p) => partField(p));
      const g = piece(L, name, 1, M, { rig: { weights: (x, y, z) => { const d = F.map((f, i) => [i, f(x, y, z)]).sort((a, b) => a[1] - b[1]).slice(0, 3), w = d.map((q) => Math.exp((d[0][1] - q[1]) / 7)), t = w.reduce((a, b) => a + b, 0); return d.map((q, i) => [q[0], w[i] / t]); } } });
      g.traverse((o) => { o.userData.kind = 'skin'; }); inks.push(g.userData.ink); root.add(g); bind.push([g, bones]);
    }
    for (const e of L.eyes) { const src = s.parts.find((p) => p.kind === 'eye' && !/pupil/.test(p.id) && Math.sign(p.at[0]) === Math.sign(e.at[0])), jp = jointOf(src), g = groupFor(jp), o = eyeObject(e, 1, M); if (jp) o.base.position.sub(new THREE.Vector3(...jp.joint.pivot)); o.base.traverse((q) => { q.userData.kind = 'skin'; }); g.add(o.base); }
    for (const p of s.parts) {
      if (p.kind === 'eye' || (p.kind === 'shell' && !L.skin.extras.some((q) => q.id === p.id))) continue;
      const jp = jointOf(p), g = groupFor(jp), off = jp ? jp.joint.pivot : [0, 0, 0];
      const shell = p.kind === 'shell';
      const mat = new THREE.MeshStandardMaterial({ color: p.color, roughness: shell ? 0.75 : 0.45, metalness: p.kind === 'frame' ? 0.6 : 0.05, transparent: shell, opacity: 1 });
      if (shell) shellMats.push(mat);
      const m = p.shape === 'tube' ? tubeObject(p, mat) : new THREE.Mesh(geometry(p), mat);
      m.position.set(p.at[0] - off[0], p.at[1] - off[1], p.at[2] - off[2]);
      m.rotation.set(...p.rot.map((d) => (d * Math.PI) / 180), 'XYZ');
      m.name = p.id; m.userData.kind = p.kind; m.traverse((o) => { o.userData.kind = p.kind; }); g.add(m);
    }
    return { root, joints, shellMats, inks, bind: () => { for (const [g, bones] of bind) bindPiece(g, bones); } };
}
/** turn (or slide) one joint: degrees, or millimetres for a slide */
export function setJoint(j, amt) {
  const { type, axis } = j.p.joint, ax = new THREE.Vector3(...axis).normalize();
  if (type === 'revolute') { j.g.quaternion.setFromAxisAngle(ax, (amt * Math.PI) / 180); j.g.position.copy(j.home); }
  else { j.g.quaternion.identity(); j.g.position.copy(j.home).addScaledVector(ax, amt); }
}
