// pode's shape measured off his model sheet (public/pode-sheet.webp), written as CAD parts: node tools/sculpt.mjs spots.json
// millimetres, 330 tall, floor at 0. widths and depths come from the front and side drawings, spots from where they're drawn.
import fs from 'node:fs';
import { cleanPart } from '../api/_cadlib.js';
import { groupField, settle } from '../api/_skin.js';
const G = '#57943d', INKC = '#15110c', K = 330 / 325, X = (px) => (px - 200.5) * K, Y = (py) => (372 - py) * K;
const P = [], add = (p) => P.push({ rot: [0, 0, 0], color: G, kind: 'shell', ...p });
// [height, width, depth, how far forward]
add({ id: 'belly', name: 'body (lower)', shape: 'loft', at: [0, 0, 0], material: 'PLA shell, 3 mm wall', sections: [[0.5, 110, 106, -7], [5, 136, 128, -7], [12, 156, 148, -5.6], [26, 184, 182, 3], [45, 214, 211, 3], [70, 237, 233, 1], [100, 249, 246, 0], [130, 249, 246, -1], [160, 239, 236, -2], [185, 222, 214, -3], [205, 204, 194, -3], [226, 190, 182, 1]] });
add({ id: 'head', name: 'body (upper, head)', shape: 'loft', at: [0, 200, 0], parent: 'belly', sections: [[-6, 210, 199, -3], [12, 197, 186, -1], [26, 192, 185, 6], [37, 200, 190, 14], [50, 203, 191, 21], [65, 189, 178, 27], [81, 162, 154, 29], [98, 134, 122, 27], [109, 104, 88, 24], [116, 66, 54, 21], [120, 14, 12, 20]] });
for (const [s, n, sd] of [[-1, 'l', 'left'], [1, 'r', 'right']]) {
  const eye = [s * 56.3, 298.7, 52], dir = [s * 0.52, 0.05, 0.853];
  add({ id: `brow_${n}`, name: `${sd} eye bump`, shape: 'sphere', size: [68, 68, 68], at: [s * 49, 298, 40], parent: 'head' });
  add({ id: `eye_${n}`, name: `${sd} eye`, kind: 'eye', shape: 'sphere', size: [50, 50, 50], at: eye, color: '#ffd81c', material: 'yellow PLA', parent: `brow_${n}` });
  add({ id: `pupil_${n}`, name: `${sd} pupil`, kind: 'eye', shape: 'ellipsoid', size: [26, 17, 5], at: eye.map((v, i) => +(v + dir[i] * 24).toFixed(1)), rot: [-2.5, s * 31.4, 0], color: '#111111', parent: `eye_${n}` });
  // folded back leg: a big round haunch, then a long foot turned out, flat on the floor
  add({ id: `leg_${n}`, name: `${sd} back leg`, shape: 'ellipsoid', size: [80, 92, 120], at: [s * 111, 67, -24], rot: [0, s * 18, 0], parent: 'belly' });
  add({ id: `ankle_${n}`, name: `${sd} lower leg`, shape: 'ellipsoid', size: [54, 50, 92], at: [s * 104, 31, -26], rot: [0, s * 24, 0], parent: `leg_${n}` });
  add({ id: `foot_${n}`, name: `${sd} foot`, shape: 'ellipsoid', size: [42, 25, 98], at: [s * 101, 12.5, 0], rot: [0, s * 34, 0], parent: `leg_${n}` });
  [[-147, 7.5, 34], [-143, 7, 60], [-124, 7, 74], [-99, 7.5, 70]].forEach((t, i) => { const a = [[-118, 12, 14], [-118, 11, 24], [-114, 11, 30], [-102, 11, 26]][i]; add({ id: `toe_${n}${i + 1}`, name: `${sd} toe ${i + 1}`, shape: 'tube', size: [14, 14, 14], at: [-s * a[0], a[1], a[2]], path: [[0, 0, 0], [-s * (t[0] - a[0]), t[1] - a[1], t[2] - a[2]]], parent: `foot_${n}` }); });
  // arm: out from the shoulder, bent at the elbow, hand resting on his belly
  const sh = [s * 92, 196, 22], el = [s * 120, 143, 36], ha = [s * 88, 112, 98], bar = (id, name, a, b, w, parent) => { const d = b.map((v, i) => v - a[i]), L = Math.hypot(...d), u = d.map((v) => v / L), rx = (Math.atan2(u[2], Math.hypot(u[0], u[1])) * 180) / Math.PI, rz = (Math.atan2(-u[0], u[1]) * 180) / Math.PI;
    // y axis turned onto the bar: XYZ order, so solve for x then z
    const X1 = Math.asin(Math.max(-1, Math.min(1, u[0]))) * 180 / Math.PI, A = Math.atan2(u[2], u[1]) * 180 / Math.PI; void rx; void rz;
    add({ id, name, shape: 'capsule', size: [w, +(L + w).toFixed(1), w], at: a.map((v, i) => +((v + b[i]) / 2).toFixed(1)), rot: [+A.toFixed(1), 0, +(-X1).toFixed(1)], parent }); };
  bar(`arm_${n}`, `${sd} arm`, sh, el, 42, 'belly');
  bar(`fore_${n}`, `${sd} forearm`, el, ha, 32, `arm_${n}`);
  add({ id: `hand_${n}`, name: `${sd} hand`, shape: 'ellipsoid', size: [29, 25, 23], at: ha, parent: `fore_${n}` });
  [[-58, 121, 121], [-61, 97, 124], [-77, 81, 121], [-97, 83, 113]].forEach((t, i) => add({ id: `finger_${n}${i + 1}`, name: `${sd} finger ${i + 1}`, shape: 'tube', size: [12, 12, 12], at: ha, path: [[0, 0, 0], [-s * t[0] - ha[0], t[1] - ha[1], t[2] - ha[2]]], parent: `hand_${n}` }));
}
// his face: ink lines, drawn on the head from the front
const ld = (id, name, w, pts) => add({ id, name, shape: 'tube', size: [w, w, w], at: [0, 230, 118], path: pts.map(([x, y]) => [+X(x).toFixed(1), +(Y(y) - 230).toFixed(1), 0]), color: INKC, parent: 'head', note: 'painted line' });
ld('mouth', 'mouth line', 4.4, [[121, 118], [128, 124], [146, 128], [166, 127.5], [184, 127.5], [201, 133.5], [218, 127.5], [236, 127.5], [256, 128], [274, 124], [281, 118]]);
ld('mouth_tick_l', 'mouth corner line left', 3.8, [[118, 125], [120, 119], [126, 116]]); ld('mouth_tick_r', 'mouth corner line right', 3.8, [[284, 125], [282, 119], [276, 116]]);
ld('chin', 'chin crease', 3.4, [[171, 155.5], [186, 160], [201, 161], [216, 160], [231, 155.5]]);
ld('under_eye_l', 'under-eye line left', 3, [[136, 100.5], [147, 103.5], [161, 97.5]]); ld('under_eye_r', 'under-eye line right', 3, [[266, 100.5], [255, 103.5], [241, 97.5]]);
ld('nostril_l', 'left nostril', 3.6, [[183, 103], [186.5, 100], [189, 106]]); ld('nostril_r', 'right nostril', 3.6, [[219, 103], [215.5, 100], [213, 106]]);
const all = P.map((p) => cleanPart(p)).filter(Boolean);
const torso = groupField(all.filter((p) => ['belly', 'head', 'brow_l', 'brow_r'].includes(p.id)), true, (await import('../api/_podeshape.js')).bodySections({ parts: all }));
// press each line onto his face from straight in front
const ray = (f0, o, d) => { let t = 0; for (let i = 0; i < 400 && t < 420; i++) { const q = o.map((v, k) => v + d[k] * t), v = f0(...q); if (v < 0.15) return q; t += Math.max(0.3, v * 0.6); } return null; };
for (const p of all.filter((q) => q.shape === 'tube' && q.color === INKC)) { const w = p.path.map((q) => ray(torso.f, [q[0] + p.at[0], q[1] + p.at[1], 220], [0, 0, -1]) || settle(torso.f, q.map((v, i) => v + p.at[i]))); p.at = w[Math.floor(w.length / 2)].map((v) => +v.toFixed(1)); p.path = w.map((q) => q.map((v, i) => +(v - p.at[i]).toFixed(1))); }
// spots: every one drawn on the front, side and back views, put where that view's line of sight meets him
const S = JSON.parse(fs.readFileSync(process.argv[2] || '/tmp/spots.json')), list = [];
const grp = (re) => groupField(all.filter((p) => p.color === G && re.test(p.id)), false, null).f;
const limbs = [grp(/^(arm|fore|hand|finger)_l/), grp(/^(arm|fore|hand|finger)_r/), grp(/^(leg|ankle|foot|toe)_l/), grp(/^(leg|ankle|foot|toe)_r/)], any = (x, y, z) => Math.min(torso.f(x, y, z), ...limbs.map((q) => q(x, y, z)));
const nrm = (q) => { const e = 0.5, g = [0, 1, 2].map((i) => { const a = q.slice(), b = q.slice(); a[i] += e; b[i] -= e; return any(...a) - any(...b); }), l = Math.hypot(...g); return g.map((v) => v / l); };
const put = (q, d, min, axis) => { if (!q) return; const n = nrm(q), face = axis[0] * n[0] + axis[1] * n[1] + axis[2] * n[2]; if (face < min) return; if (list.some((o) => Math.hypot(o[0] - q[0], o[1] - q[1], o[2] - q[2]) < (o[3] + d) / 2 + 3)) return; list.push([...q.map((v) => +v.toFixed(1)), +Math.max(8, d * 1.25).toFixed(1), ...n.map((v) => +v.toFixed(3))]); };
for (const [v, x, y, d] of S.filter((q) => q[0] === 'front')) put(ray(any, [X(x), Y(y), 260], [0, 0, -1]), d * K, 0.3, [0, 0, 1]);
for (const [v, x, y, d] of S.filter((q) => q[0] === 'back')) put(ray(any, [(1199 - x) * -K * -1, Y(y), -260], [0, 0, 1]), d * K, 0.3, [0, 0, -1]);
for (const [v, x, y, d] of S.filter((q) => q[0] === 'side')) for (const s of [-1, 1]) put(ray(any, [s * 260, Y(y), (873 - x) * K], [-s, 0, 0]), d * K, 0.62, [s, 0, 0]);
all.find((p) => p.id === 'belly').spots = { color: '#5a3d1e', list };
// the joints of his neck and eyes, so the design he starts from can look around
const J = (id, name, pivot, axis, range, actuator) => { all.find((p) => p.id === id).joint = { type: 'revolute', name, pivot, axis, range, actuator }; };
J('head', 'neck', [0, 200, -10], [1, 0, 0], [-10, 10], 'neck_servo'); for (const id of ['eye_l', 'eye_r']) J(id, 'eye', all.find((p) => p.id === id).at, [0, 1, 0], [-25, 25], 'eye_servo');
const out = all.map((p) => cleanPart(p));
fs.writeFileSync('/tmp/sculpt.json', JSON.stringify(out));
console.log('parts', out.length, 'spots', list.length);
