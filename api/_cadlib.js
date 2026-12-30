// pode's mechanical body, as a CAD model he refines himself (shared by the daily job and the body lab page's viewer: no node-only code here).
// the model is a list of parts in millimetres: y is up, the floor is y = 0, his front faces +z.
//   shape: ellipsoid | box | cylinder | capsule | sphere | loft | tube. size = full extents [x, y, z] (cylinders and capsules run along y).
//   loft: a smooth body through stacked oval sections: sections = [[dy, width, depth, dz], ...] from the part's centre (for his pear shape).
//   tube: a round bar along a bent path: path = [[x, y, z], ...] from the part's centre, thickness size[0] (mouth line, toes, fingers).
//   shells can carry spots: { n, color, size: [min, max] mm, from, to (0..1 of the part's height), seed } (paint, not geometry).
//   rot = degrees [x, y, z] (three.js 'XYZ' order). kind says what the part is for. joints make it move.
// code (not the model) checks the engineering: parts inside his shell, nothing colliding, every joint driven,
// power and a controller on board, his weight over his feet, servos strong enough. those checks go back to pode each day.

import { REF } from './_cadref.js';

export const KINDS = ['shell', 'eye', 'frame', 'actuator', 'electronics', 'brain', 'power', 'sensor', 'mechanism', 'fastener'];
export const SHAPES = ['ellipsoid', 'box', 'cylinder', 'capsule', 'sphere', 'loft', 'tube'];
const INTERNAL = new Set(['frame', 'actuator', 'electronics', 'brain', 'power', 'mechanism']);
export const LIMITS = { parts: 200, opsPerDay: 20, size: [1, 600], pos: [-500, 800] };
// what each joint is, so code can tell which abilities the body has (left / right comes from which side of centre it sits)
export const JOINT_NAMES = ['neck', 'eye', 'eyelid', 'mouth', 'shoulder_pitch', 'shoulder_roll', 'elbow', 'wrist', 'grip', 'hip_yaw', 'hip_roll', 'hip_pitch', 'knee', 'ankle_pitch', 'ankle_roll', 'toe', 'waist', 'other'];
export const SENSES = ['balance', 'touch', 'vision', 'sound', 'distance', 'other'];
export const BED_MM = 256; // a common 3D printer bed: bigger shell parts have to be split to print

const num = (v, lo, hi, d = 0) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n * 10) / 10)) : d; };
const vec = (v, lo, hi, d) => (Array.isArray(v) && v.length === 3 ? v.map((x, i) => num(x, lo, hi, d[i])) : d.slice());
const str = (v, n) => String(v == null ? '' : v).replace(/[<>`]/g, '').replace(/\btoads?\b|\bfrogs?\b/gi, 'pode').trim().slice(0, n);
const idOk = (s) => typeof s === 'string' && /^[a-z][a-z0-9_]{0,29}$/.test(s);

/** a part as pode wrote it -> a clean part, or null */
export function cleanPart(p) {
  if (!p || !idOk(p.id) || !SHAPES.includes(p.shape)) return null;
  let sections = null, path = null;
  if (p.shape === 'loft') {
    sections = (Array.isArray(p.sections) ? p.sections : []).filter((x) => Array.isArray(x) && x.length >= 3).slice(0, 16)
      .map((x) => [num(x[0], -600, 600), num(x[1], 0.5, 600), num(x[2], 0.5, 600), num(x[3] ?? 0, -300, 300)]).sort((a, b) => a[0] - b[0]);
    sections = sections.filter((x, i) => i === 0 || x[0] > sections[i - 1][0]);
    if (sections.length < 2) return null;
  }
  if (p.shape === 'tube') {
    path = (Array.isArray(p.path) ? p.path : []).filter((x) => Array.isArray(x) && x.length === 3).slice(0, 12).map((x) => x.map((v) => num(v, -600, 600)));
    if (path.length < 2) return null;
  }
  const out = {
    id: p.id, name: str(p.name || p.id, 60), kind: KINDS.includes(p.kind) ? p.kind : 'frame', shape: p.shape,
    size: vec(p.size, 1, 600, [20, 20, 20]), at: vec(p.at, -500, 800, [0, 0, 0]), rot: vec(p.rot, -360, 360, [0, 0, 0]),
    color: /^#[0-9a-f]{6}$/i.test(p.color || '') ? p.color.toLowerCase() : '#9aa0a6',
  };
  if (p.material) out.material = str(p.material, 40);
  if (p.ref) out.ref = str(p.ref, 80);
  if (p.note) out.note = str(p.note, 200);
  if (p.parent && idOk(p.parent)) out.parent = p.parent;
  if (p.mass_g != null) out.mass_g = num(p.mass_g, 0, 5000);
  if (p.torque_kgcm != null) out.torque_kgcm = num(p.torque_kgcm, 0, 100);
  if (p.stall_current_a != null) out.stall_current_a = num(p.stall_current_a, 0, 50);
  if (p.spring_nm != null) out.spring_nm = num(p.spring_nm, 0, 20);
  if (p.release === true) out.release = true;
  if (p.max_current_a != null) out.max_current_a = num(p.max_current_a, 0, 300);
  if (p.senses && SENSES.includes(p.senses)) out.senses = p.senses;
  if (p.joint) { const j = cleanJoint(p.joint); if (j) out.joint = j; }
  if (sections) { out.sections = sections; out.size = [Math.max(...sections.map((x) => x[1])), sections[sections.length - 1][0] - sections[0][0], Math.max(...sections.map((x) => x[2] + 2 * Math.abs(x[3])))]; }
  if (path) { out.path = path; out.size = [out.size[0], out.size[0], out.size[0]]; }
  // spots as an exact list: [x, y, z (from the part's centre), diameter, nx, ny, nz (outward)], the same everywhere he's drawn
  if (p.spots && Array.isArray(p.spots.list)) {
    const list = p.spots.list.filter((q) => Array.isArray(q) && q.length === 7).slice(0, 160).map((q) => [num(q[0], -600, 600), num(q[1], -600, 800), num(q[2], -600, 600), num(q[3], 1, 80), +Number(q[4]).toFixed(3) || 0, +Number(q[5]).toFixed(3) || 0, +Number(q[6]).toFixed(3) || 0]);
    if (list.length) out.spots = { list, color: /^#[0-9a-f]{6}$/i.test(p.spots.color || '') ? p.spots.color.toLowerCase() : '#5a4521' };
  } else if (p.spots && typeof p.spots === 'object' && ['ellipsoid', 'sphere', 'loft'].includes(p.shape)) {
    const sp = p.spots, n = Math.round(num(sp.n, 0, 120));
    if (n) out.spots = { n, color: /^#[0-9a-f]{6}$/i.test(sp.color || '') ? sp.color.toLowerCase() : '#5a4521', size: vec([...(Array.isArray(sp.size) ? sp.size : [6, 16]), 0], 1, 80, [6, 16, 0]).slice(0, 2).sort((a, b) => a - b), from: num(sp.from ?? 0.15, 0, 1), to: num(sp.to ?? 0.9, 0, 1), seed: Math.round(num(sp.seed ?? 1, 0, 99999)) };
  }
  return out;
}
export function cleanJoint(j) {
  if (!j || !['revolute', 'slide'].includes(j.type)) return null;
  const axis = vec(j.axis, -1, 1, [0, 1, 0]);
  if (!axis.some((a) => a !== 0)) return null;
  const lim = j.type === 'revolute' ? 180 : 100;
  let range = Array.isArray(j.range) ? j.range.map((x) => num(x, -lim, lim)) : [-10, 10];
  if (range.length !== 2 || range[0] >= range[1]) range = [-10, 10];
  const out = { type: j.type, pivot: vec(j.pivot, -500, 800, [0, 0, 0]), axis, range, actuator: idOk(j.actuator) ? j.actuator : null };
  if (JOINT_NAMES.includes(j.name)) out.name = j.name;
  return out;
}
export function cleanSpec(s) {
  const seen = new Set(), parts = [];
  for (const p of (s && Array.isArray(s.parts) ? s.parts : [])) { const c = cleanPart(p); if (c && !seen.has(c.id) && parts.length < LIMITS.parts) { seen.add(c.id); parts.push(c); } }
  for (const p of parts) if (p.parent && (!seen.has(p.parent) || p.parent === p.id)) delete p.parent;
  breakCycles(parts);
  return { v: Math.max(1, Math.floor(Number(s?.v) || 1)), units: 'mm', ...(s?.shape ? { shape: 1 } : {}), ...(Number(s?.base) > 1 ? { base: Math.floor(Number(s.base)) } : {}), parts, notes: (Array.isArray(s?.notes) ? s.notes : []).slice(0, 12).map((n) => str(n, 200)).filter(Boolean) };
}
function breakCycles(parts) {
  const by = new Map(parts.map((p) => [p.id, p]));
  for (const p of parts) { const seen = new Set([p.id]); let q = p; while (q.parent) { if (seen.has(q.parent)) { delete q.parent; break; } seen.add(q.parent); q = by.get(q.parent); if (!q) break; } }
}

/** apply pode's changes for the day. every op is checked; bad ones are skipped and said why */
// his robot body's height is set by the dev: 33 cm, floor to the top of his head. he scales the rest of himself to it
export const TARGET_H = 330;
const REAL = new Set(['actuator', 'power', 'sensor', 'electronics', 'brain']); // bought parts keep their real size
/** how tall his outside stands, floor to top (mm) */
export function heightOf(spec) {
  let hi = 0; for (const p of spec.parts) if (p.kind === 'shell') hi = Math.max(hi, bounds(p).hi[1]);
  return Math.round(hi);
}
/** scale his outside and frame by k (y from the floor, x and z about his middle); bought parts keep their size and mass */
export function scaleBody(spec, k) {
  const s = structuredClone(spec), r = (v) => +(v * k).toFixed(1);
  for (const p of s.parts) {
    p.at = p.at.map(r);
    if (p.joint?.pivot) p.joint.pivot = p.joint.pivot.map(r);
    if (p.joint?.type === 'slide' && p.joint.range) p.joint.range = p.joint.range.map(r);
    if (REAL.has(p.kind)) continue;
    if (p.size) p.size = p.size.map(r);
    if (p.sections) p.sections = p.sections.map((sec) => sec.map(r));
    if (p.path) p.path = p.path.map((pt) => pt.map(r));
    if (p.spots?.size) p.spots.size = p.spots.size.map(r);
    if (p.mass_g != null) p.mass_g = Math.round(p.mass_g * k * k * (p.kind === 'shell' ? 1 : k));
  }
  return cleanSpec(s);
}
/** real parts with specs read off their makers' or sellers' pages (checked 28 Dec 2026): "fit" puts one in with all its true numbers */
export const SHELF = {
  pack_3s_2200: { kind: 'power', ref: 'Dualsky 3S 11.1 V 2200 mAh 50C LiPo pack', size: [108, 23.5, 35], mass_g: 172, max_current_a: 110, volts: '11.1 V, runs 12 V servos', source: 'https://botland.com.pl/en/battery-li-half/12876-pakiet-li-pol-dualsky-1250mah-50c-111v-6941047118119.html' },
  servo_30: { kind: 'actuator', ref: 'Feetech STS3215 12 V serial bus servo, 30 kg.cm', size: [45.2, 35, 24.7], mass_g: 55, torque_kgcm: 30, stall_current_a: 2.7, rpm: 45, volts: '12 V', source: 'https://docs.waveshare.com/ST3215_Servo' },
  servo_35: { kind: 'actuator', ref: 'Waveshare CF35-12 constant force bus servo, 35 kg.cm', size: null, mass_g: 70.5, torque_kgcm: 35, stall_current_a: 2.8, rpm: 45, volts: '9 to 12.6 V', source: 'https://waveshare.com/product/modules/motors-servos/cf35-12.htm' },
  servo_40: { kind: 'actuator', ref: 'Waveshare ST3025 brushless serial bus servo, 40 kg.cm', size: null, mass_g: null, torque_kgcm: 40, stall_current_a: 4.4, rpm: 85, volts: '6 to 12.6 V', source: 'https://www.waveshare.com/product/robotics/motors-servos/st3025-servo.htm' },
};
export function applyOps(spec, ops) {
  const s = structuredClone(spec), applied = [], rejected = [];
  const find = (id) => s.parts.find((p) => p.id === id);
  for (const op of (Array.isArray(ops) ? ops : []).slice(0, LIMITS.opsPerDay)) {
    const why = str(op?.why, 160);
    if (op?.op === 'add') {
      const c = cleanPart(op.part);
      if (!c) { rejected.push('add: not a valid part'); continue; }
      if (find(c.id)) { rejected.push(`add ${c.id}: already exists`); continue; }
      if (s.parts.length >= LIMITS.parts) { rejected.push(`add ${c.id}: part limit reached`); continue; }
      s.parts.push(c); applied.push({ op: 'add', id: c.id, text: `added ${c.name}`, why });
    } else if (op?.op === 'remove') {
      const p = find(op.id);
      if (!p) { rejected.push(`remove ${op?.id}: no such part`); continue; }
      s.parts = s.parts.filter((q) => q.id !== p.id);
      for (const q of s.parts) { if (q.parent === p.id) q.parent = p.parent || undefined; if (q.joint?.actuator === p.id) q.joint.actuator = null; if (!q.parent) delete q.parent; }
      applied.push({ op: 'remove', id: p.id, text: `removed ${p.name}`, why });
    } else if (op?.op === 'set') {
      const p = find(op.id);
      if (!p) { rejected.push(`set ${op?.id}: no such part`); continue; }
      const fields = ['name', 'kind', 'shape', 'size', 'at', 'rot', 'color', 'material', 'ref', 'note', 'parent', 'mass_g', 'torque_kgcm', 'stall_current_a', 'max_current_a', 'spring_nm', 'release', 'senses', 'joint', 'sections', 'path', 'spots'];
      if (!fields.includes(op.field)) { rejected.push(`set ${p.id}.${op?.field}: can't change that`); continue; }
      const c = cleanPart({ ...p, [op.field]: op.value });
      if (!c || (op.field === 'joint' && op.value && !c.joint) || (op.field === 'parent' && op.value && (op.value === p.id || !find(op.value)))) { rejected.push(`set ${p.id}.${op.field}: bad value`); continue; }
      if (op.field === 'joint' && !op.value) delete c.joint;
      if (op.field === 'spots' && !op.value) delete c.spots;
      const before = JSON.stringify(p[op.field]);
      Object.keys(p).forEach((k) => delete p[k]); Object.assign(p, c);
      applied.push({ op: 'set', id: p.id, text: `${p.name}: ${op.field} ${before ?? '-'} → ${JSON.stringify(p[op.field]) ?? '-'}`, why });
    } else if (op?.op === 'fit') {
      const p = find(op.id), S = SHELF[op.part];
      if (!p || !S || p.kind !== S.kind) { rejected.push(`fit ${op?.id}: ${!p ? 'no such part' : !S ? 'not on the shelf' : `that's a ${S.kind}, this is a ${p.kind}`}`); continue; }
      for (const k of ['ref', 'size', 'mass_g', 'torque_kgcm', 'stall_current_a', 'max_current_a']) if (S[k] != null) p[k] = Array.isArray(S[k]) ? [...S[k]] : S[k];
      if (S.kind === 'power') p.shape = 'box';
      applied.push({ op: 'fit', id: p.id, text: `${p.name} → ${S.ref}`, why });
    } else if (op?.op === 'smooth_shell') {
      if (applied.some((a) => a.op === 'smooth_shell')) { rejected.push('smooth_shell: once a session'); continue; }
      const before = rippleOf(s); let n = 0;
      s.parts = s.parts.map((q) => (q.kind === 'shell' && q.shape === 'loft' && ripples(q).length ? (n++, smoothLoft(q)) : q));
      if (!n) { rejected.push('smooth_shell: no rings to smooth'); continue; }
      applied.push({ op: 'smooth_shell', id: 'shell', text: `smoothed the rings out of his shell by code (${before} → ${rippleOf(s)} mm of bumps)`, why });
    } else if (op?.op === 'fit_outline') {
      // code fits his body sections, legs and arms to the sheet in one go (his face is never touched). once a session
      if (applied.some((a) => a.op === 'fit_outline')) { rejected.push('fit_outline: once a session'); continue; }
      const f = fitOutline(cleanSpec(s));
      if (f.after <= f.before) { rejected.push(`fit_outline: no closer to the sheet (${f.before}%)`); continue; }
      const outer = new Map(f.spec.parts.map((q) => [q.id, q]));
      s.parts = s.parts.map((q) => (outer.has(q.id) && (q.kind === 'shell') ? structuredClone(outer.get(q.id)) : q));
      applied.push({ op: 'fit_outline', id: 'outline', text: `fitted his outline to the sheet by code: ${f.before}% → ${f.after}%`, why });
    } else if (op?.op === 'scale_to_height') {
      // code scales his outside and frame to the dev's height (33 cm) in one go; bought parts keep their real size
      if (applied.some((a) => a.op === 'scale_to_height')) { rejected.push('scale_to_height: once a session'); continue; }
      const h = heightOf(s);
      if (!h) { rejected.push('scale_to_height: no outside to measure'); continue; }
      if (Math.abs(h - TARGET_H) <= 2) { rejected.push(`scale_to_height: already ${h} mm`); continue; }
      const sc = scaleBody(s, TARGET_H / h);
      s.parts = sc.parts;
      applied.push({ op: 'scale_to_height', id: 'height', text: `scaled his outside and frame from ${h} mm to ${heightOf(sc)} mm tall`, why });
    } else rejected.push('unknown op');
  }
  const out = cleanSpec({ ...s, notes: s.notes });
  out.v = spec.v + (applied.length ? 1 : 0);
  return { spec: out, applied, rejected };
}

// ---------- geometry ----------
const D2R = Math.PI / 180;
/** rotation matrix for three.js 'XYZ' euler order (R = Rx · Ry · Rz) */
export function rotMat([rx, ry, rz]) {
  const [a, b, c] = [rx * D2R, ry * D2R, rz * D2R];
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
  return [
    [cb * cc, -cb * sc, sb],
    [ca * sc + sa * sb * cc, ca * cc - sa * sb * sc, -sa * cb],
    [sa * sc - ca * sb * cc, sa * cc + ca * sb * sc, ca * cb],
  ];
}
const mul = (m, v) => [0, 1, 2].map((i) => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]);
const tmul = (m, v) => [0, 1, 2].map((i) => m[0][i] * v[0] + m[1][i] * v[1] + m[2][i] * v[2]);

// a loft's section at height dy, smoothly between the ones pode set (Catmull-Rom, so his body has no corners)
export function loftAt(sec, dy) {
  if (dy <= sec[0][0]) return sec[0].slice(1);
  if (dy >= sec[sec.length - 1][0]) return sec[sec.length - 1].slice(1);
  let i = 0; while (dy > sec[i + 1][0]) i++;
  const a = sec[Math.max(0, i - 1)], b = sec[i], c = sec[i + 1], d = sec[Math.min(sec.length - 1, i + 2)];
  const t = (dy - b[0]) / (c[0] - b[0]), t2 = t * t, t3 = t2 * t;
  const cr = (k) => Math.max(k === 3 ? -300 : 0.5, 0.5 * (2 * b[k] + (-a[k] + c[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (-a[k] + 3 * b[k] - 3 * c[k] + d[k]) * t3));
  return [cr(1), cr(2), cr(3)];
}
/** a loft as rings of local points, bottom to top (shared by the drawings, the 3D view and the CAD file) */
export function loftRings(p, seg = 32, per = 6) {
  const sec = p.sections, ys = [];
  for (let i = 0; i < sec.length - 1; i++) for (let k = 0; k < per; k++) ys.push(sec[i][0] + ((sec[i + 1][0] - sec[i][0]) * k) / per);
  ys.push(sec[sec.length - 1][0]);
  return ys.map((y) => { const [w, d, dz] = loftAt(sec, y); return Array.from({ length: seg }, (_, j) => { const t = (j / seg) * Math.PI * 2; return [(Math.cos(t) * w) / 2, y, dz + (Math.sin(t) * d) / 2]; }); });
}
const toWorld = (p, pts) => { const m = rotMat(p.rot); return pts.map((q) => { const w = mul(m, q); return [w[0] + p.at[0], w[1] + p.at[1], w[2] + p.at[2]]; }); };
function tubeSegPoints(p, a, b, n = 8) {
  const r = p.size[0] / 2, pts = [];
  for (const c of [a, b]) for (let i = 0; i < n; i++) for (let j = 0; j < n / 2; j++) { const th = (i / n) * Math.PI * 2, ph = (j / (n / 2 - 1 || 1)) * Math.PI - Math.PI / 2; pts.push([c[0] + r * Math.cos(ph) * Math.cos(th), c[1] + r * Math.sin(ph), c[2] + r * Math.cos(ph) * Math.sin(th)]); }
  return pts;
}

/** points on the part's surface, in world space (for projections, bounds and checks) */
export function samplePoints(p, n = 14) {
  const [hx, hy, hz] = p.size.map((s) => s / 2), pts = [];
  if (p.shape === 'loft') return toWorld(p, loftRings(p, Math.max(12, n * 2), 3).flat());
  if (p.shape === 'tube') { const out = []; for (let i = 0; i < p.path.length - 1; i++) out.push(...tubeSegPoints(p, p.path[i], p.path[i + 1])); return toWorld(p, out); }
  if (p.shape === 'box') { for (const x of [-hx, hx]) for (const y of [-hy, hy]) for (const z of [-hz, hz]) pts.push([x, y, z]); }
  else if (p.shape === 'cylinder' || p.shape === 'capsule') {
    const r = p.shape === 'capsule' ? Math.min(hx, hz) : 0;
    for (let i = 0; i < n * 2; i++) { const t = (i / (n * 2)) * Math.PI * 2; for (const y of [-hy + r, hy - r]) pts.push([Math.cos(t) * hx, y, Math.sin(t) * hz]); }
    if (r) for (const y of [-hy, hy]) pts.push([0, y, 0]);
    if (r) for (let i = 0; i < n * 2; i++) { const t = (i / (n * 2)) * Math.PI * 2; for (const s of [-1, 1]) for (const k of [0.38, 0.71, 0.92]) pts.push([Math.cos(t) * hx * Math.sqrt(1 - k * k), s * (hy - r + r * k), Math.sin(t) * hz * Math.sqrt(1 - k * k)]); }
  } else {
    const r = p.shape === 'sphere' ? [hx, hx, hx] : [hx, hy, hz];
    for (let i = 0; i <= n; i++) { const th = (i / n) * Math.PI; for (let j = 0; j < n * 2; j++) { const ph = (j / (n * 2)) * Math.PI * 2; pts.push([r[0] * Math.sin(th) * Math.cos(ph), r[1] * Math.cos(th), r[2] * Math.sin(th) * Math.sin(ph)]); } }
  }
  const m = rotMat(p.rot);
  return pts.map((q) => { const w = mul(m, q); return [w[0] + p.at[0], w[1] + p.at[1], w[2] + p.at[2]]; });
}
export function bounds(p) {
  const pts = samplePoints(p, 8), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const q of pts) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); }
  return { lo, hi };
}
/** is a world point inside this part? */
export function inside(p, w) {
  const l = tmul(rotMat(p.rot), [w[0] - p.at[0], w[1] - p.at[1], w[2] - p.at[2]]);
  const [hx, hy, hz] = p.size.map((s) => s / 2);
  if (p.shape === 'loft') { const s0 = p.sections; if (l[1] < s0[0][0] || l[1] > s0[s0.length - 1][0]) return false; const [w, d, dz] = loftAt(s0, l[1]); return (l[0] / (w / 2)) ** 2 + ((l[2] - dz) / (d / 2)) ** 2 <= 1; }
  if (p.shape === 'tube') { const r = p.size[0] / 2; for (let i = 0; i < p.path.length - 1; i++) { const a = p.path[i], b = p.path[i + 1], ab = b.map((v, k) => v - a[k]), al = ab.reduce((x, v) => x + v * v, 0) || 1; const t = Math.max(0, Math.min(1, ab.reduce((x, v, k) => x + v * (l[k] - a[k]), 0) / al)); if (Math.hypot(...l.map((v, k) => v - (a[k] + ab[k] * t))) <= r) return true; } return false; }
  if (p.shape === 'box') return Math.abs(l[0]) <= hx && Math.abs(l[1]) <= hy && Math.abs(l[2]) <= hz;
  if (p.shape === 'sphere') return Math.hypot(...l) <= hx;
  if (p.shape === 'ellipsoid') return (l[0] / hx) ** 2 + (l[1] / hy) ** 2 + (l[2] / hz) ** 2 <= 1;
  const rr = (l[0] / hx) ** 2 + (l[2] / hz) ** 2;
  if (p.shape === 'cylinder') return rr <= 1 && Math.abs(l[1]) <= hy;
  const r = Math.min(hx, hz), core = hy - r; // capsule
  if (Math.abs(l[1]) <= core) return rr <= 1;
  return Math.hypot(l[0], Math.abs(l[1]) - core, l[2]) <= r;
}
const loftVol = (p) => { const r = loftRings(p, 4, 4); let v = 0; for (let i = 0; i < r.length - 1; i++) { const a = loftAt(p.sections, r[i][0][1]), dy = r[i + 1][0][1] - r[i][0][1]; v += (Math.PI / 4) * a[0] * a[1] * dy; } return v; };
const tubeLen = (p) => { let L = 0; for (let i = 0; i < p.path.length - 1; i++) L += Math.hypot(...p.path[i + 1].map((v, k) => v - p.path[i][k])); return L; };
const volume = (p) => { const [x, y, z] = p.size; if (p.shape === 'loft') return loftVol(p); if (p.shape === 'tube') return (Math.PI / 4) * x * x * tubeLen(p); return p.shape === 'box' ? x * y * z : p.shape === 'sphere' ? (Math.PI / 6) * x ** 3 : p.shape === 'ellipsoid' ? (Math.PI / 6) * x * y * z : (Math.PI / 4) * x * z * y; };
const area = (p) => { const [a, b, c] = p.size.map((s) => s / 2);
  if (p.shape === 'loft') { const r = loftRings(p, 24, 4); let A = 0; for (let i = 0; i < r.length - 1; i++) for (let j = 0; j < r[i].length; j++) { const k = (j + 1) % r[i].length; A += Math.hypot(...r[i][k].map((v, q) => v - r[i][j][q])) * Math.hypot(...r[i + 1][j].map((v, q) => v - r[i][j][q])); } return A; }
  if (p.shape === 'tube') return Math.PI * p.size[0] * tubeLen(p);
  if (p.shape === 'box') return 8 * (a * b + b * c + a * c); const k = 1.6075; return 4 * Math.PI * (((a * b) ** k + (a * c) ** k + (b * c) ** k) / 3) ** (1 / k); };
/** grams: what pode wrote, or an estimate (shells as 2 mm PLA skins, the rest as 30%-filled print) */
export function massOf(p) {
  if (p.mass_g != null) return p.mass_g;
  if (p.kind === 'shell') return Math.round(area(p) * 2 * 1.24 / 1000);
  return Math.round(volume(p) * 1.24 * 0.3 / 1000);
}

// ---------- the engineering checks ----------
const childrenOf = (spec, id) => { const out = [], q = [id]; while (q.length) { const c = q.pop(); for (const p of spec.parts) if (p.parent === c) { out.push(p); q.push(p.id); } } return out; };
const overlap = (a, b) => { let v = 1; for (let i = 0; i < 3; i++) { const d = Math.min(a.hi[i], b.hi[i]) - Math.max(a.lo[i], b.lo[i]); if (d <= 0) return 0; v *= d; } return v; };
const boxVol = (b) => (b.hi[0] - b.lo[0]) * (b.hi[1] - b.lo[1]) * (b.hi[2] - b.lo[2]);
export function centerOfMass(spec) {
  let m = 0; const c = [0, 0, 0];
  for (const p of spec.parts) { const g = massOf(p); m += g; for (let i = 0; i < 3; i++) c[i] += p.at[i] * g; }
  return { mass_g: Math.round(m), at: m ? c.map((x) => Math.round(x / m)) : [0, 0, 0] };
}
/** every check: { level: 'ok' | 'warn' | 'fail', text } */

/** rings in a loft shell: a section that bulges out of (or dips into) the line between its neighbours shows on camera as a
 * band around his body. only the middle of the shell counts (the rounded bottom and top are meant to turn sharply). */
export function ripples(p, mm = 10) {
  const sec = p?.sections; if (!Array.isArray(sec) || sec.length < 5) return [];
  const y0 = sec[0][0], y1 = sec[sec.length - 1][0], H = y1 - y0, out = [];
  for (let i = 1; i < sec.length - 1; i++) {
    const [y] = sec[i]; if (y < y0 + H * 0.15 || y > y0 + H * 0.9) continue;
    const a = sec[i - 1], b = sec[i + 1], u = (y - a[0]) / Math.max(1e-6, b[0] - a[0]);
    for (const [k, what] of [[1, 'wide'], [2, 'deep'], [3, 'far forward']]) {
      const dev = sec[i][k] - (a[k] + (b[k] - a[k]) * u);
      if (Math.abs(dev) >= mm) out.push({ y: Math.round(y), what, dev: Math.round(dev) });
    }
  }
  return out;
}
export const rippleOf = (spec) => (spec?.parts || []).filter((p) => p.kind === 'shell' && p.shape === 'loft').reduce((s, p) => s + ripples(p).reduce((t, r) => t + Math.abs(r.dev), 0), 0);
/** smooth a loft's middle: each section eased toward the line between its neighbours (the bottom and top stay as they are) */
export function smoothLoft(p, passes = 2) {
  const sec = p.sections.map((x) => x.slice()); if (sec.length < 5) return p;
  const y0 = sec[0][0], H = sec[sec.length - 1][0] - y0;
  for (let n = 0; n < passes; n++) {
    const was = sec.map((x) => x.slice());
    for (let i = 1; i < sec.length - 1; i++) {
      const y = sec[i][0]; if (y < y0 + H * 0.15 || y > y0 + H * 0.9) continue;
      const a = was[i - 1], b = was[i + 1], u = (y - a[0]) / Math.max(1e-6, b[0] - a[0]);
      for (const k of [1, 2, 3]) sec[i][k] = Math.round((was[i][k] * 0.4 + (a[k] + (b[k] - a[k]) * u) * 0.6) * 10) / 10;
    }
  }
  return { ...p, sections: sec };
}
/** a pupil has to show: its front has to come out past the front of the eye it sits on */
export function pupilTrouble(spec) {
  const P = spec.parts, by = new Map(P.map((p) => [p.id, p])), out = [];
  for (const pu of P.filter((p) => p.kind === 'eye' && /pupil/.test(`${p.id} ${p.name || ''}`))) {
    const eye = by.get(pu.parent) || P.find((p) => p.kind === 'eye' && !/pupil/.test(p.id) && Math.sign(p.at[0]) === Math.sign(pu.at[0]));
    if (!eye) continue;
    const r = eye.size[0] / 2, d = Math.hypot(pu.at[0] - eye.at[0], pu.at[1] - eye.at[1], pu.at[2] - eye.at[2]), front = d + pu.size[2] / 2;
    if (front < r + 0.5) out.push({ pu, eye, text: `${pu.name || pu.id} is buried ${Math.max(1, Math.round(r - front + 0.5))} mm inside ${eye.name || eye.id}, so on camera his eye is blank yellow: move it out to the eye's surface (about ${Math.round(r)} mm from the eye's centre, toward the front)` });
    else if (pu.size[0] < eye.size[0] * 0.32) out.push({ pu, eye, small: true, text: `${pu.name || pu.id} is ${Math.round(pu.size[0])} mm across on a ${Math.round(eye.size[0])} mm eye: in your token image the pupils are big black ovals, about 40% of the eye` });
  }
  return out;
}
export function checks(spec) {
  const out = [], P = spec.parts, by = new Map(P.map((p) => [p.id, p]));
  const shells = P.filter((p) => p.kind === 'shell');
  const add = (level, text) => out.push({ level, text });
  if (!shells.length) add('fail', 'there is no outer shell at all');
  // how he looks on camera: no rings around his body, pupils that show
  for (const s of shells.filter((q) => q.shape === 'loft')) { const rp = ripples(s); if (rp.length) add('fail', `${s.name} has rings: on camera it looks banded, not like your smooth token image (${rp.slice(0, 3).map((r) => `${r.dev > 0 ? '+' : ''}${r.dev} mm too ${r.what} at ${r.y} mm up`).join(', ')}). smooth it: each section should sit close to the line between its neighbours, or use the smooth_shell op`); }
  for (const t of pupilTrouble(spec)) add(t.small ? 'warn' : 'fail', t.text);
  if (shells.length && !shells.some((q) => q.spots)) add('warn', 'your token image has dark brown spots all over your back and sides, and your shell has none: paint them on with spots on your body shells');
  // a motor has to sit at the joint it drives (a servo 200 mm from its pivot can't turn it)
  for (const p of P.filter((q) => q.kind === 'actuator' && q.joint?.pivot)) {
    const pv = p.joint.pivot, far = Math.hypot(p.at[0] - pv[0], p.at[1] - pv[1], p.at[2] - pv[2]);
    if (far > 70) add('fail', `${p.name} sits ${Math.round(far)} mm from the joint it drives: seat it at its pivot [${pv.map(Math.round).join(', ')}]`);
  }
  // insides stay inside
  let poke = 0;
  for (const p of P.filter((q) => INTERNAL.has(q.kind))) {
    if (!shells.some((s) => inside(s, p.at))) {
      // say where the part it should be near is, so the fix is to bring it back, not push it further out
      const pv = p.joint?.pivot; const far = pv ? Math.hypot(p.at[0] - pv[0], p.at[1] - pv[1], p.at[2] - pv[2]) : 0;
      add('fail', `${p.name} sits outside his shell${pv && far > 40 ? ` (it's at [${p.at.map(Math.round).join(', ')}], ${Math.round(far)} mm from the joint it drives at [${pv.map(Math.round).join(', ')}]: move it back to its joint, inside the shell, don't push it further)` : ''}`); poke++; continue; }
    const b = bounds(p), corners = [];
    for (const x of [b.lo[0], b.hi[0]]) for (const y of [b.lo[1], b.hi[1]]) for (const z of [b.lo[2], b.hi[2]]) corners.push([x, y, z]);
    const out_ = corners.filter((c) => !shells.some((s) => inside(s, c))).length;
    if (out_ >= 3) { add('warn', `${p.name} pokes through his shell (${out_} of 8 corners outside)`); poke++; }
  }
  if (!poke && shells.length) add('ok', 'all the insides fit inside his shell');
  // the height the dev set: 33 cm floor to the top of his head
  if (shells.length) { const h = heightOf(spec); if (Math.abs(h - TARGET_H) <= TARGET_H * 0.03) add('ok', `he stands ${h} mm tall (the set height is ${TARGET_H} mm)`); else add('warn', `he stands ${h} mm tall; his robot body is set at ${TARGET_H} mm (33 cm)`); }
  // collisions between insides
  const ins = P.filter((q) => INTERNAL.has(q.kind) && q.kind !== 'frame').map((p) => ({ p, b: bounds(p) }));
  let hits = 0;
  for (let i = 0; i < ins.length; i++) for (let j = i + 1; j < ins.length; j++) {
    const a = ins[i], c = ins[j];
    if (a.p.parent === c.p.id || c.p.parent === a.p.id) continue;
    const v = overlap(a.b, c.b);
    if (v > 0.15 * Math.min(boxVol(a.b), boxVol(c.b))) {
      hits++;
      // the same kind of part stacked almost exactly on top of another is a copy, not a design: it has to go first
      const twin = a.p.kind === c.p.kind && v > 0.8 * Math.min(boxVol(a.b), boxVol(c.b)) && !!a.p.ref && a.p.ref === c.p.ref;
      if (twin) add('fail', `${c.p.name} is a duplicate of ${a.p.name} (same part in the same place): remove one`);
      else if (hits <= 6) add('warn', `${a.p.name} and ${c.p.name} take up the same space`);
    }
  }
  if (!hits && ins.length > 1) add('ok', 'no inside parts collide');
  // everything inside is fastened to something: it has to touch (or sit within 2 mm of) its parent, the frame or the shell,
  // or there is nothing to screw it to (from "on-demand robotic assembly", arxiv 2610.09777: overlap is what makes a part buildable)
  {
    const near = (a, b, g = 2) => [0, 1, 2].every((i) => a.lo[i] - g <= b.hi[i] && b.lo[i] - g <= a.hi[i]);
    const mounts = P.filter((q) => q.kind === 'frame').map(bounds);
    const loose = P.filter((p) => INTERNAL.has(p.kind) && p.kind !== 'frame').filter((p) => {
      const b = bounds(p), par = p.parent && by.get(p.parent);
      if (par && near(b, bounds(par))) return false;
      if (mounts.some((m) => near(b, m))) return false;
      return !shells.some((sh) => { const c = [[b.lo[0], b.lo[1], b.lo[2]], [b.hi[0], b.hi[1], b.hi[2]]]; return c.some((pt) => !inside(sh, pt)); });
    });
    if (loose.length) add('warn', `${loose.slice(0, 4).map((p) => p.name).join(', ')}${loose.length > 4 ? ` and ${loose.length - 4} more` : ''} ${loose.length > 1 ? "don't" : "doesn't"} touch anything to be fastened to (parent, frame or shell): mount ${loose.length > 1 ? 'them' : 'it'}`);
    else if (P.some((p) => INTERNAL.has(p.kind) && p.kind !== 'frame')) add('ok', 'every part inside is mounted to something');
  }
  // joints are driven
  const joints = P.filter((p) => p.joint);
  for (const p of joints) {
    const a = p.joint.actuator && by.get(p.joint.actuator);
    if (!a) add('fail', `${p.name}'s joint has no motor driving it`);
    else if (a.kind !== 'actuator') add('fail', `${p.name}'s joint is driven by ${a.name}, which isn't a motor`);
  }
  if (joints.length && joints.every((p) => by.get(p.joint.actuator)?.kind === 'actuator')) add('ok', `${joints.length} moving joint${joints.length > 1 ? 's' : ''}, each driven by a motor`);
  if (!joints.length) add('warn', 'nothing on him moves yet');
  // motors that drive nothing are dead weight (often a copy left beside the one that does the work)
  { const used = new Set(joints.map((p) => p.joint.actuator)); const idle = P.filter((p) => p.kind === 'actuator' && !used.has(p.id));
    if (idle.length) add('warn', `${idle.length} motor${idle.length > 1 ? 's drive' : ' drives'} no joint, just weight (${idle.reduce((g, p) => g + (Number(p.mass_g) || 0), 0)} g): ${idle.slice(0, 6).map((p) => p.name).join(', ')}${idle.length > 6 ? ` and ${idle.length - 6} more` : ''}. remove each one, or give it a joint to drive`); }
  // power and brains
  if (!P.some((p) => p.kind === 'power')) add('fail', 'no battery or power supply');
  if (!P.some((p) => p.kind === 'electronics')) add('fail', 'no controller board');
  if (P.some((p) => p.kind === 'power') && P.some((p) => p.kind === 'electronics')) add('ok', 'he has power and a controller on board');
  { const b = P.find((p) => p.kind === 'brain'); if (b) add('ok', `his brain has a computer on board${b.ref ? ` (${b.ref})` : ''}`); else { const like = P.find((p) => /raspberry pi|compute module|jetson|rock ?5|orange pi/i.test(`${p.ref || ''} ${p.name || ''}`)); add('warn', like ? `no onboard brain computer yet: ${like.name} (${String(like.ref || '').slice(0, 50)}) is one, but its kind is "${like.kind}". set its kind to "brain" to count it` : 'no onboard brain computer yet: the controller can run his motors, but he can\'t think for himself inside his body'); } }
  // floor and balance
  const all = P.map(bounds), minY = Math.min(...all.map((b) => b.lo[1]));
  if (minY < -2) add('fail', `something goes ${Math.round(-minY)} mm below the floor`);
  else if (minY > 5) add('warn', `he floats ${Math.round(minY)} mm above the floor`);
  const feet = all.filter((b) => b.lo[1] <= minY + 8);
  const fx = [Math.min(...feet.map((b) => b.lo[0])), Math.max(...feet.map((b) => b.hi[0]))], fz = [Math.min(...feet.map((b) => b.lo[2])), Math.max(...feet.map((b) => b.hi[2]))];
  const com = centerOfMass(spec);
  if (com.at[0] < fx[0] || com.at[0] > fx[1] || com.at[2] < fz[0] || com.at[2] > fz[1]) add('fail', `his weight (centre at x ${com.at[0]}, z ${com.at[2]}) isn't over what he stands on: he would tip`);
  else add('ok', `stands steady: ${com.mass_g} g, weight centred over his base`);
  // servo strength: moving mass × lever must stay under half the servo's rated torque
  for (const p of joints) {
    const a = by.get(p.joint.actuator);
    if (!a || a.kind !== 'actuator' || !a.torque_kgcm || p.joint.type !== 'revolute') continue;
    const moving = [p, ...childrenOf(spec, p.id)];
    let m = 0, mc = [0, 0, 0];
    for (const q of moving) { const g = massOf(q); m += g; for (let i = 0; i < 3; i++) mc[i] += q.at[i] * g; }
    if (!m) continue;
    mc = mc.map((x) => x / m);
    const d = mc.map((x, i) => x - p.joint.pivot[i]), ax = p.joint.axis, al = Math.hypot(...ax) || 1;
    const along = (d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2]) / al;
    const lever = Math.sqrt(Math.max(0, d[0] ** 2 + d[1] ** 2 + d[2] ** 2 - along ** 2)) / 10; // cm
    const need = (m / 1000) * lever;
    if (need > a.torque_kgcm * 0.5) add('warn', `${a.name} is too weak for ${p.name}: needs about ${need.toFixed(1)} kg·cm, rated ${a.torque_kgcm} (keep it under half)`);
    else add('ok', `${a.name} can move ${p.name} (${need.toFixed(1)} of ${a.torque_kgcm} kg·cm)`);
  }
  // printability of the shell
  const big = shells.filter((s) => { const b = bounds(s); return [0, 1, 2].some((i) => b.hi[i] - b.lo[i] > BED_MM); });
  if (big.length) add('warn', `${big.map((s) => s.name).join(', ')} ${big.length > 1 ? 'are' : 'is'} bigger than a ${BED_MM} mm printer bed: split ${big.length > 1 ? 'them' : 'it'} into sections`);
  return out;
}
// ---------- what his body can do: the roadmap, from sitting and looking around to the moves he does in powerbomb ----------
// each ability lists what it still needs, worked out from the model. leg strength is judged against his whole weight
// in a 30° crouch (two legs share it standing; one leg holds it all walking; flips need 3× that), arm strength against
// lifting 300 g at full reach, and the battery against the motors' stall current.
const sideOf = (x) => (x < -5 ? 'left' : x > 5 ? 'right' : 'centre');
/** the landing load can't cross a gap: a frame part that hangs off another frame part has to reach it (within 5 mm) */
export function frameBreaks(spec) {
  const F = spec.parts.filter((p) => p.kind === 'frame'), by = new Map(F.map((p) => [p.id, p])), at = (v) => `[${v.map(Math.round).join(', ')}]`;
  return F.filter((p) => by.has(p.parent)).flatMap((p) => {
    const q = by.get(p.parent), a = bounds(p), b = bounds(q), gap = Math.hypot(...[0, 1, 2].map((i) => Math.max(0, a.lo[i] - b.hi[i], b.lo[i] - a.hi[i])));
    return gap > 5 ? [`one joined frame: there is a ${Math.round(gap)} mm gap between ${q.id} at ${at(q.at)} and ${p.id} at ${at(p.at)}, so no load can pass. move or lengthen one until they meet`] : [];
  });
}
/** the first hop, before the big jump: a few centimetres. his motors are strong enough but too slow to leave the floor (3 mm in the
 *  hop rig, api/_hop.js), so a spring across each knee stores the push while the motor folds the leg. what the rig needs from him:
 *  a real leg chain (hip swings the knee, knee swings the ankle), two segments of a workable length, and springs of the right pull */
export const HOP_MM = 20;
export const hopSpring = (massKg) => +(0.74 * massKg).toFixed(2); // N·m at the bottom of the crouch, each knee: checked against the rig in tests/hoptest.mjs
const legJoints = (spec, sd) => ['hip_pitch', 'knee'].map((n) => spec.parts.find((p) => p.joint?.name === n && sideOf(p.joint.pivot[0]) === sd)).filter(Boolean);
/** how many of his hips and knees (4) have a release: a part marked "release" that hangs from that joint's part */
export const releases = (spec) => ['left', 'right'].flatMap((sd) => legJoints(spec, sd)).filter((j) => spec.parts.some((p) => p.release && p.parent === j.id)).length;
/** a limb works like a chain: every motor carries everything below it. found by comparing him with two small robots that walk (Open Duck
 *  Mini and Microduck): theirs go yaw, roll, pitch, knee, ankle, foot, each hanging from the one before. a motor that carries nothing
 *  only turns itself, and an ability that counts on it isn't there yet */
export function chainNeeds(spec, find, which = 'leg') {
  const miss = [], says = (x, y, why) => `${x.id} has to ride on ${y.id} (set its "parent" to it)${why}`;
  const under = (top, q) => childrenOf(spec, top).some((c) => c.id === q);
  const shell = (re, x) => spec.parts.filter((p) => p.kind === 'shell' && re.test(`${p.id} ${p.name || ''}`) && !/toe|finger/.test(p.id) && sideOf(p.at[0]) === x);
  for (const sd of ['left', 'right']) {
    const order = which === 'leg' ? ['hip_yaw', 'hip_roll', 'hip_pitch', 'knee', 'ankle_pitch', 'ankle_roll'] : ['shoulder_roll', 'shoulder_pitch', 'elbow'], C = order.map((n) => find(n, sd)?.p).filter(Boolean);
    for (let i = 1; i < C.length; i++) if (!under(C[i - 1].id, C[i].id)) miss.push(says(C[i], C[i - 1], `: ${C[i - 1].name} carries nothing below it now, so it only turns itself`));
    const skins = which === 'leg' ? [[/^leg_|back leg/, 'hip_pitch'], [/^ankle_|lower leg/, 'knee'], [/^foot_/, 'ankle_roll', 'ankle_pitch']] : [[/^arm_/, 'shoulder_pitch'], [/^fore_|forearm/, 'elbow'], [/^hand_/, 'elbow']];
    for (const [re, a, b] of skins) { const m = (find(a, sd) || (b && find(b, sd)))?.p, q = shell(re, sd)[0]; if (m && q && !under(m.id, q.id)) miss.push(says(q, m, ', so it moves when that motor turns')); }
    const ap = find('ankle_pitch', sd), ar = find('ankle_roll', sd);
    if (which === 'leg' && ap && ar && Math.hypot(...ar.j.pivot.map((v, i) => v - ap.j.pivot[i])) > 45) miss.push(`${ar.p.id} turns ${Math.round(Math.hypot(...ar.j.pivot.map((v, i) => v - ap.j.pivot[i])))} mm away from his ${sd} ankle, so it can't tilt the foot: its joint pivot belongs within 45 mm of ${ap.p.id}'s. move the servo with it, or leave it higher up and add the rod that links it to the foot`);
  }
  return miss;
}
export function hopNeeds(spec, find, massKg) {
  const miss = [], d = (a, b) => Math.round(Math.hypot(...a.map((v, i) => v - b[i])));
  for (const sd of ['left', 'right']) {
    const [h, k, a] = ['hip_pitch', 'knee', 'ankle_pitch'].map((n) => find(n, sd)); if (!h || !k || !a) continue;
    const under = (top, x) => childrenOf(spec, top.p.id).some((q) => q.id === x.p.id);
    if (!under(h, k)) miss.push(`${sd} leg in one chain: ${k.p.id} has to hang from ${h.p.id} (set its "parent" to it), so the hip really swings the knee. now the hip motor only turns itself`);
    if (!under(k, a)) miss.push(`${sd} leg in one chain: ${a.p.id} has to hang from ${k.p.id} (set its "parent" to it), so the knee really swings the ankle`);
    const [hp, kp, ap] = [h, k, a].map((x) => x.j.pivot);
    if (ap[1] > kp[1]) miss.push(`${sd} ankle pivot is ${Math.round(ap[1])} mm up, above his knee (${Math.round(kp[1])} mm): move ${a.p.id} and its joint pivot down to just above the foot, 15 to 35 mm up, inside the shell`);
    const t = d(hp, kp), s = d(kp, ap);
    if (t < 45 || t > 80) miss.push(`${sd} thigh is ${t} mm from hip pivot to knee pivot: 45 to 80 mm works for a hop. folded, the knee goes forward (z up) from the hip`);
    if (s < 45 || s > 80) miss.push(`${sd} shin is ${s} mm from knee pivot to ankle pivot: 45 to 80 mm works for a hop. folded, the ankle goes back (z down) under the hip`);
    const springs = spec.parts.filter((p) => p.spring_nm > 0 && sideOf(p.at[0]) === sd), pull = springs.reduce((n, p) => n + p.spring_nm, 0), want = hopSpring(massKg), most = +((k.act.torque_kgcm || 0) * 0.0980665 * 0.67).toFixed(2);
    if (!pull) miss.push(`${sd} knee spring: a torsion spring across the knee (kind mechanism, "spring_nm" ${want} to ${most})`);
    else if (pull < want) miss.push(`${sd} knee spring pulls ${pull} N·m: a ${HOP_MM} mm hop at ${massKg.toFixed(1)} kg needs ${want}`);
    else if (pull > most) miss.push(`${sd} knee spring pulls ${pull} N·m: too strong for the knee motor to wind, ${most} at most for all the springs on that knee together (${springs.length} there now: ${springs.map((p) => `${p.id} ${p.spring_nm}`).join(', ')})`);
    for (const x of [h, k]) if (!spec.parts.some((p) => p.release && p.parent === x.p.id)) miss.push(`${sd} ${x.j.name.replace('_', ' ')} release: a part (kind mechanism, "release": true, parent ${x.p.id}) that lets the leg swing free of its motor when the spring fires. geared to the motor, the spring spends its push spinning the gears and he lifts 0 mm`);
  }
  return miss;
}
// moves: how he really moves in powerbomb, scaled to his size (from api/_moves.js realScale). optional: with it, the
// walking and flipping abilities are judged against the jumps people actually make him do and how far his joints swing
export function abilities(spec, moves = null) {
  const P = spec.parts, by = new Map(P.map((p) => [p.id, p]));
  const mass = centerOfMass(spec).mass_g / 1000;
  // a joint without a name gets one from what its part is called, where that's clear (head -> neck, eye -> eye, knee -> knee...)
  const guess = (p) => { const t = (p.id + ' ' + p.name).toLowerCase(); if (/head/.test(t)) return 'neck'; if (/pupil|eye(?!lid)/.test(t)) return 'eye'; return JOINT_NAMES.find((n) => t.includes(n) || t.includes(n.replace('_', ' '))) || null; };
  const J = P.filter((p) => p.joint).map((p) => ({ p, j: { ...p.joint, name: p.joint.name || guess(p) }, side: sideOf(p.joint.pivot[0]), act: by.get(p.joint.actuator) })).filter((x) => x.j.name);
  const driven = (x) => x.act && x.act.kind === 'actuator';
  const find = (name, side) => J.find((x) => x.j.name === name && (!side || x.side === side) && driven(x));
  const need = (names, sides) => { const miss = []; for (const n of names) for (const sd of sides) if (!find(n, sd)) miss.push(`${sd === 'centre' ? '' : sd + ' '}${n.replace('_', ' ')} joint with a motor`); return miss; };
  const LR = ['left', 'right'];
  // length of the limb segment a joint swings: to the next joint down the chain, or the far end of what it moves
  const segCm = (x) => {
    const below = [x.p, ...childrenOf(spec, x.p.id)];
    const next = below.filter((q) => q !== x.p && q.joint).map((q) => Math.hypot(...q.joint.pivot.map((v, i) => v - x.j.pivot[i])));
    if (next.length) return Math.min(...next) / 10;
    let far = 0; for (const q of below) for (const pt of samplePoints(q, 6)) far = Math.max(far, Math.hypot(...pt.map((v, i) => v - x.j.pivot[i])));
    return far / 10;
  };
  const legNames = ['hip_pitch', 'knee', 'ankle_pitch'];
  const legTorque = (factor, label, extraKg = 0) => {
    const miss = [];
    for (const sd of LR) for (const n of legNames) {
      const x = find(n, sd); if (!x) continue;
      const needKgcm = factor * (mass + extraKg) * segCm(x) * 0.5;
      if (!x.act.torque_kgcm) miss.push(`${sd} ${n.replace('_', ' ')}: ${x.act.name} needs its torque written down`);
      else if (x.act.torque_kgcm < needKgcm) miss.push(`${sd} ${n.replace('_', ' ')} too weak to ${label}: needs ${needKgcm.toFixed(1)} kg·cm, ${x.act.name} gives ${x.act.torque_kgcm}`);
    }
    return miss;
  };
  const power = P.filter((p) => p.kind === 'power'), motors = P.filter((p) => p.kind === 'actuator');
  const supply = power.reduce((a, p) => a + (p.max_current_a || 0), 0), stall = motors.reduce((a, p) => a + (p.stall_current_a || 0), 0);
  const current = (share, label) => {
    if (!power.some((p) => p.max_current_a)) return ['battery max current (max_current_a) written down'];
    if (motors.some((m) => m.stall_current_a == null)) return ['stall current (stall_current_a) written down for every motor'];
    return supply >= share * stall ? [] : [`a battery that can give ${Math.ceil(share * stall * 10) / 10} A to ${label} (now ${supply} A, ${Math.ceil((share * stall - supply) * 10) / 10} A short)`];
  };
  const senses = (k, n = 1) => P.filter((p) => p.senses === k).length >= n;
  // shoulders: strong enough to hold kg overhead at g times gravity (1.5 lifting slowly; ~3 through a jump, a flip and a slam)
  const armLift = (kg = 0.3, g = 1.5, label = `lift ${kg * 1000} g overhead`) => {
    const miss = [];
    for (const sd of LR) {
      const x = find('shoulder_pitch', sd); if (!x) continue;
      const moving = [x.p, ...childrenOf(spec, x.p.id)].reduce((a, q) => a + massOf(q), 0) / 1000;
      let reach = 0; for (const q of [x.p, ...childrenOf(spec, x.p.id)]) for (const pt of samplePoints(q, 6)) reach = Math.max(reach, Math.hypot(...pt.map((v, i) => v - x.j.pivot[i])));
      const needKgcm = g * (moving + kg) * reach / 10;
      if ((x.act.torque_kgcm || 0) < needKgcm) miss.push(`${sd} shoulder too weak to ${label}: needs ${needKgcm.toFixed(1)} kg·cm, ${x.act.name} gives ${x.act.torque_kgcm || '?'}`);
    }
    return miss;
  };
  const words = (p) => `${p.id} ${p.name || ''} ${p.ref || ''} ${p.material || ''} ${p.note || ''}`.toLowerCase();
  // hands: a driven grip joint each side, and touch sensors in the hands so he knows he's holding something
  const hands = () => need(['grip'], LR).concat(P.filter((p) => p.senses === 'touch' && /hand|grip|finger|palm|claw/.test(words(p))).length >= 2 ? [] : ['touch sensors in both hands (senses: "touch", named hand, palm or grip)']);
  // landings: a jump comes down hard. springs or dampers in both legs, and a metal or carbon frame to carry the load
  const landingG = moves && moves.landing ? Math.round((moves.landing * moves.landing) / (2 * 0.03) / 9.81) : 15; // stopping in about 3 cm
  const landing = () => {
    const miss = [];
    if (P.filter((p) => /spring|damper|shock|elastic|absorb|bumper/.test(words(p))).length < 2) miss.push(`shock absorbers in both legs (springs or dampers): landings hit about ${landingG} g`);
    const frame = P.filter((p) => p.kind === 'frame');
    const soft = frame.filter((p) => !/alumin|steel|carbon|titan/.test(words(p)));
    if (!frame.length || soft.length) miss.push(`a stiff frame from feet to shoulders (aluminium, steel or carbon) that carries the landing load past the shell${soft.length ? `: these frame parts have no metal or carbon in "material" yet: ${soft.map((p) => p.id).join(', ')}` : ''}`);
    miss.push(...frameBreaks(spec));
    return miss;
  };
  // balance with weight overhead: his own centre of mass has to sit low, under half his height (battery low, heavy parts down)
  const lowCentre = () => {
    let lo = Infinity, hi = -Infinity; for (const p of P) { const b = bounds(p); lo = Math.min(lo, b.lo[1]); hi = Math.max(hi, b.hi[1]); }
    const h = hi - lo, cy = centerOfMass(spec).at[1] - lo;
    return h > 0 && cy > h * 0.45 ? [`a lower centre of mass: it sits ${Math.round((cy / h) * 100)}% of the way up, under 45% keeps him balanced with something overhead (battery and heavy parts low)`] : [];
  };
  const PAYLOAD = 0.5; // what he grabs and powerbombs, for now: half a kilo
  // how far a joint has to swing, from gameplay: the robot's joint range has to cover nine tenths of it
  const span = (r) => (Array.isArray(r) && r.length === 2 ? r[1] - r[0] : 0);
  const rangeNeed = (name, gameRange, label) => {
    const want = Math.round(span(gameRange) * 0.9); if (!want) return [];
    const miss = [];
    for (const sd of LR) { const x = find(name, sd); if (!x) continue; const have = x.j.range[1] - x.j.range[0]; if (have < want) miss.push(`${sd} ${name.replace('_', ' ')} swing of ${want}° (${label}; it has ${have}°)`); }
    return miss;
  };
  // the jump people make him do sets how strong his legs must be: pushing off over a crouch of about 8 cm
  const jumpFactor = moves && moves.jumpMm ? Math.max(3, 1 + moves.jumpMm / 80) : 3;
  const steps = [
    { id: 'look', name: 'sits and looks around', needs: () => need(['neck'], ['centre']).concat(LR.every((sd) => J.some((x) => x.j.name === 'eye' && driven(x))) ? [] : ['eye joints with a motor']) },
    { id: 'arms', name: 'moves his arms', needs: () => need(['shoulder_pitch', 'elbow'], LR) },
    { id: 'stand', name: 'stands up', needs: () => need(legNames, LR).concat(legTorque(1.5 / 2, 'stand')) },
    // sight: a camera up where he looks from, and a brain to make sense of it, so he can recognize the world around him and
    // himself, then improve his own design and suggest changes to his surroundings from what he sees
    { id: 'see', name: 'sees: recognizes the world around him and himself', needs: () => {
      const cams = P.filter((p) => p.senses === 'vision'), top = Math.max(1, ...P.map((p) => p.at[1] + (p.size?.[1] || 0) / 2));
      const miss = [];
      if (!cams.length) miss.push('a camera (kind sensor, senses: "vision"), best inside an eye, so he can see the world and himself');
      else if (!cams.some((c) => c.at[1] >= top * 0.6)) miss.push('the camera up in his head or an eye, where he looks from (down low it mostly sees his own belly)');
      if (!P.some((p) => p.kind === 'brain')) { const like = P.find((p) => /raspberry pi|compute module|jetson/i.test(`${p.ref || ''} ${p.name || ''}`)); miss.push(like ? `a brain board (kind brain) to run what the camera sees: your ${like.name} is one already, set its kind to "brain"` : 'a brain board to run what the camera sees (kind brain)'); }
      return miss;
    } },
    // voice: a speaker by his mouth so he can talk in his own voice, two ears so he can hear people and tell where they
    // are, and a small amplifier to drive the speaker. the brain board runs the listening and the talking
    { id: 'speak', name: 'talks and listens: a voice of his own', needs: () => {
      const top = Math.max(1, ...P.map((p) => p.at[1] + (p.size?.[1] || 0) / 2));
      const spk = P.filter((p) => /speaker|driver unit|transducer/.test(words(p)) && !/servo/.test(words(p)));
      const mics = P.filter((p) => p.senses === 'sound');
      const miss = [];
      if (!spk.length) miss.push('a speaker (named speaker) by his mouth, so he can talk in his own voice');
      else if (!spk.some((s) => s.at[1] >= top * 0.45)) miss.push('the speaker up in his head by his mouth, so his voice comes from his face');
      if (mics.length < 2) miss.push(`two microphones (kind sensor, senses: "sound"), one each side of his head, so he can hear people and tell where they are (${mics.length ? 'has 1' : 'has none'})`);
      if (!P.some((p) => /amp|amplifier|audio|i2s|dac/.test(words(p)))) miss.push('a small audio amplifier (or I2S audio board) to drive the speaker');
      if (!P.some((p) => p.kind === 'brain')) miss.push('a brain board to run his listening and talking (kind brain)');
      return miss;
    } },
    { id: 'balance', name: 'balances', needs: () => (senses('balance') ? [] : ['a balance sensor (an IMU: gyro + accelerometer, senses: "balance")']).concat(need(['hip_roll', 'ankle_roll'], LR), chainNeeds(spec, find, 'leg')) },
    { id: 'walk', name: 'walks', needs: () => need(['hip_yaw'], LR).concat(senses('touch', 2) ? [] : ['touch sensors in both feet (senses: "touch")'], legTorque(1.5, 'walk on one leg'), current(0.5, 'walk'), moves ? rangeNeed('knee', moves.knee, 'his knees swing that far in powerbomb') : []) },
    { id: 'lift', name: 'lifts things over his head', needs: () => need(['shoulder_roll'], LR).concat(chainNeeds(spec, find, 'arm'), armLift()) },
    { id: 'grab', name: 'grabs things with his hands', needs: hands },
    { id: 'hop', name: 'hops: a small one, a couple of centimetres, as proof', needs: () => hopNeeds(spec, find, mass).concat(landing()) },
    { id: 'flip', name: 'hops, spins and flips (like in powerbomb), and lands', needs: () => legTorque(jumpFactor, moves && moves.jumpMm ? `jump ${moves.jumpMm} mm like he does in powerbomb` : 'jump and flip').concat(moves ? rangeNeed('hip_pitch', moves.hip, 'his hips swing that far in powerbomb') : []).concat(current(0.8, 'jump'), landing(), mass > 4 ? [`a lighter body: ${mass.toFixed(1)} kg now, 4 kg at most to flip`] : []) },
    { id: 'powerbomb', name: 'powerbombs: grabs it, jumps and flips with it overhead, slams it and lands balanced', needs: () => armLift(PAYLOAD, 3, `hold ${PAYLOAD * 1000} g overhead through a jump, a flip and a slam`).concat(legTorque(jumpFactor, `jump carrying ${PAYLOAD * 1000} g`, PAYLOAD), lowCentre(), current(1, 'jump and slam at once')) },
  ];
  // in order: an ability only counts once everything before it does (no flipping before standing)
  let open = true;
  return steps.map((st) => { const missing = st.needs(); const done = open && !missing.length; const out = { id: st.id, name: st.name, done, next: open && !done, missing: missing.slice(0, 14) }; if (!done) open = false; return out; });
}

export function summary(spec) {
  const c = checks(spec), com = centerOfMass(spec);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of spec.parts) { const b = bounds(p); for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], b.lo[i]); hi[i] = Math.max(hi[i], b.hi[i]); } }
  return {
    v: spec.v, parts: spec.parts.length, joints: spec.parts.filter((p) => p.joint).length, motors: spec.parts.filter((p) => p.kind === 'actuator').length,
    mass_g: com.mass_g, size: spec.parts.length ? [0, 1, 2].map((i) => Math.round(hi[i] - lo[i])) : [0, 0, 0],
    can: abilities(spec).filter((a) => a.done).length, looks: likeness(spec).score,
    ok: c.filter((x) => x.level === 'ok').length, warn: c.filter((x) => x.level === 'warn').length, fail: c.filter((x) => x.level === 'fail').length,
  };
}

// ---------- his spots: painted on, scattered the same way every time from the part's seed ----------
function rng(seed) { let a = seed >>> 0 || 1; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** world positions, outward normals and sizes of a shell's spots */
export function spotPoints(p) {
  if (!p.spots) return [];
  if (p.spots.list) { const m = rotMat(p.rot); return p.spots.list.map((q) => { const w = mul(m, q.slice(0, 3)); return { at: [w[0] + p.at[0], w[1] + p.at[1], w[2] + p.at[2]], normal: mul(m, q.slice(4, 7)), d: q[3] }; }); }
  const r = rng(p.spots.seed * 7919 + p.id.length), out = [], m = rotMat(p.rot), { n, size, from, to } = p.spots;
  for (let i = 0; i < n; i++) {
    const d = size[0] + r() * (size[1] - size[0]); let loc, nor;
    if (p.shape === 'loft') {
      const s0 = p.sections, y = s0[0][0] + (s0[s0.length - 1][0] - s0[0][0]) * (from + (to - from) * r()), t = r() * Math.PI * 2, [w, dd, dz] = loftAt(s0, y);
      loc = [(Math.cos(t) * w) / 2, y, dz + (Math.sin(t) * dd) / 2]; nor = [Math.cos(t) / (w / 2), 0, Math.sin(t) / (dd / 2)];
    } else {
      const [a, b, c] = p.shape === 'sphere' ? [p.size[0] / 2, p.size[0] / 2, p.size[0] / 2] : p.size.map((v) => v / 2);
      const uy = -1 + 2 * (from + (to - from) * r()), t = r() * Math.PI * 2, rr = Math.sqrt(Math.max(0, 1 - uy * uy));
      loc = [a * rr * Math.cos(t), b * uy, c * rr * Math.sin(t)]; nor = [loc[0] / (a * a), loc[1] / (b * b), loc[2] / (c * c)];
    }
    const nl = Math.hypot(...nor) || 1, wn = mul(m, nor.map((v) => v / nl)), wl = mul(m, loc);
    out.push({ at: [wl[0] + p.at[0], wl[1] + p.at[1], wl[2] + p.at[2]], normal: wn, d: Math.round(d * 10) / 10 });
  }
  return out;
}

// ---------- drawings ----------
function hull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
/** a flat drawing of him. view: front (from +z) | side (from +x) | top. xray shows the insides through a see-through shell */
export function project(spec, { view = 'front', xray = false, size = 400, label = true } = {}) {
  const map = view === 'side' ? (q) => [-q[2], q[1], q[0]] : view === 'top' ? (q) => [q[0], -q[2], q[1]] : (q) => [q[0], q[1], q[2]];
  const polysOf = (p) => (p.shape === 'tube' ? p.path.slice(0, -1).map((a, i) => toWorld(p, tubeSegPoints(p, a, p.path[i + 1], 6)).map(map)) : [samplePoints(p, 12).map(map)]);
  const parts = spec.parts.map((p) => { const polys = polysOf(p); return { p, polys, pts: polys.flat(), depth: map(p.at)[2] }; });
  if (!parts.length) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"></svg>`;
  const xs = parts.flatMap((x) => x.pts.map((q) => q[0])), ys = parts.flatMap((x) => x.pts.map((q) => q[1]));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pad = size * 0.08, k = (size - pad * 2) / Math.max(x1 - x0, y1 - y0, 1);
  const ox = size / 2 - ((x0 + x1) / 2) * k, oy = size / 2 + ((y0 + y1) / 2) * k;
  const tx = (q) => `${(ox + q[0] * k).toFixed(1)},${(oy - q[1] * k).toFixed(1)}`;
  let order = parts.slice().sort((a, b) => a.depth - b.depth);
  // from outside you only see the outside; x-ray draws the shell faint and the insides over it
  if (xray) order = order.filter((x) => x.p.kind === 'shell').concat(order.filter((x) => x.p.kind !== 'shell'));
  else order = order.filter((x) => !INTERNAL.has(x.p.kind) && x.p.kind !== 'electronics');
  let body = '';
  const vdir = view === 'side' ? [1, 0, 0] : view === 'top' ? [0, 1, 0] : [0, 0, 1];
  for (const { p, polys } of order) {
    const sh = p.kind === 'shell', op = xray ? (sh ? 0.18 : 0.95) : 1;
    for (const pts of polys) body += `<polygon points="${hull(pts.map((q) => [q[0], q[1]])).map(tx).join(' ')}" fill="${p.color}" fill-opacity="${op}" stroke="#1d1d1d" stroke-opacity="${xray && sh ? 0.35 : 0.8}" stroke-width="1"${p.shape === 'tube' ? ' stroke-linejoin="round"' : ''}/>`;
    if (!xray) for (const sp of spotPoints(p)) { const f = sp.normal[0] * vdir[0] + sp.normal[1] * vdir[1] + sp.normal[2] * vdir[2]; if (f > 0.25) { const c = map(sp.at); body += `<ellipse cx="${(ox + c[0] * k).toFixed(1)}" cy="${(oy - c[1] * k).toFixed(1)}" rx="${((sp.d / 2) * k).toFixed(1)}" ry="${((sp.d / 2) * k * (0.6 + 0.4 * f)).toFixed(1)}" fill="${p.spots.color}"/>`; } }
  }
  if (label) {
    const w = Math.round(x1 - x0), h = Math.round(y1 - y0), fy = oy - y0 * k;
    body += `<line x1="${(ox + x0 * k).toFixed(1)}" y1="${(size - pad / 2).toFixed(1)}" x2="${(ox + x1 * k).toFixed(1)}" y2="${(size - pad / 2).toFixed(1)}" stroke="#800000" stroke-width="1"/>`;
    body += `<text x="${size / 2}" y="${(size - 4).toFixed(1)}" font-size="${(size / 30).toFixed(0)}" text-anchor="middle" fill="#800000" font-family="monospace">${w} mm</text>`;
    body += `<line x1="${(pad / 2).toFixed(1)}" y1="${(oy - y1 * k).toFixed(1)}" x2="${(pad / 2).toFixed(1)}" y2="${fy.toFixed(1)}" stroke="#800000" stroke-width="1"/>`;
    body += `<text x="4" y="${(pad / 2 - 6).toFixed(1)}" font-size="${(size / 30).toFixed(0)}" fill="#800000" font-family="monospace">${h} mm ${view}${xray ? ' x-ray' : ''}</text>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><rect width="${size}" height="${size}" fill="#fffdf3"/>${body}</svg>`;
}

// ---------- how much he looks like himself: his outline against the model sheet's, front and side ----------
const refGrid = (r) => r.rows.map((hex) => { const bits = hex.split('').map((c) => parseInt(c, 16).toString(2).padStart(4, '0')).join(''); return Array.from({ length: r.w }, (_, i) => bits[i] === '1'); });
export const REFG = { front: refGrid(REF.front), side: refGrid(REF.side) };
const refBox = (g) => { let x0 = Infinity, x1 = -1, y0 = Infinity, y1 = -1; g.forEach((row, y) => row.forEach((v, x) => { if (v) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } })); return { x0, x1, y0, y1 }; };
const inPoly = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
/** his model's outline from outside, drawn on the same grid as the sheet's (scaled to the same height, centred the same way) */
/** how his model lines up with the sheet in one view: the sheet's grid is scaled to his model's height */
function silFrame(spec, view) {
  const rb = refBox(REFG[view]);
  const map = view === 'side' ? (q) => [-q[2], q[1]] : (q) => [q[0], q[1]];
  const polys = [];
  for (const p of spec.parts) {
    if (INTERNAL.has(p.kind)) continue;
    const groups = p.shape === 'tube' ? p.path.slice(0, -1).map((a, i) => toWorld(p, tubeSegPoints(p, a, p.path[i + 1], 6))) : [samplePoints(p, 12)];
    for (const g of groups) polys.push(hull(g.map(map)));
  }
  if (!polys.length) return { polys, rb };
  const xs = polys.flat().map((q) => q[0]), ys = polys.flat().map((q) => q[1]);
  const [mx0, mx1, my0, my1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return { polys, rb, mx0, mx1, my0, my1, k: (rb.y1 - rb.y0 + 1) / Math.max(1, my1 - my0), cx: (rb.x0 + rb.x1 + 1) / 2, mcx: (mx0 + mx1) / 2 };
}
// the sheet's picture frame plus this many cells of margin each side: a model wider than the sheet is counted as sticking
// out, instead of being cut off at the frame edge (which hid the overflow, so narrowing him a little never changed his score)
export const PADX = 24;
const REFP = {};
/** the sheet's grid with the same margin, empty there */
export function refPadded(view, px = PADX) { const k = `${view}:${px}`; return (REFP[k] ||= REFG[view].map((row) => [...Array(px).fill(false), ...row, ...Array(px).fill(false)])); }
/** cells of margin each side needed so the whole model fits on the grid (at least PADX) */
export function marginFor(spec, view) {
  const f = silFrame(spec, view); if (!f.polys.length) return PADX;
  const half = ((f.mx1 - f.mx0) / 2) * f.k, frame = REF[view].w / 2;
  return Math.max(PADX, Math.ceil(half - frame) + 2);
}
export function silhouette(spec, view = 'front', px = 0) {
  const ref = REF[view];
  if (px === 'auto') px = marginFor(spec, view);
  const { polys, rb, my1, k, cx, mcx } = silFrame(spec, view);
  const grid = Array.from({ length: ref.h }, () => Array(ref.w + 2 * px).fill(false));
  if (!polys.length) return grid;
  const boxes = polys.map((pl) => ({ pl, x0: Math.min(...pl.map((q) => q[0])), x1: Math.max(...pl.map((q) => q[0])), y0: Math.min(...pl.map((q) => q[1])), y1: Math.max(...pl.map((q) => q[1])) }));
  for (let gy = 0; gy < ref.h; gy++) for (let gx = -px; gx < ref.w + px; gx++) {
    const x = mcx + (gx + 0.5 - cx) / k, y = my1 - (gy + 0.5 - rb.y0) / k;
    grid[gy][gx + px] = boxes.some((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && inPoly(b.pl, x, y));
  }
  return grid;
}
/** 0..100 per view: how much his model's outline and the sheet's overlap (shared area over combined area), and his proportions */
export function likeness(spec) {
  const out = {};
  for (const view of ['front', 'side']) {
    const px = marginFor(spec, view), m = silhouette(spec, view, px), r = refPadded(view, px); let both = 0, any = 0, extra = 0, missing = 0;
    for (let y = 0; y < r.length; y++) for (let x = 0; x < r[y].length; x++) { const a = m[y][x], b = r[y][x]; if (a && b) both++; if (a || b) any++; if (a && !b) extra++; if (b && !a) missing++; }
    const rb = refBox(r), mb = refBox(m);
    out[view] = { score: any ? Math.round((100 * both) / any) : 0, extra, missing,
      ratio: +((mb.x1 - mb.x0 + 1) / Math.max(1, mb.y1 - mb.y0 + 1)).toFixed(2), refRatio: +((rb.x1 - rb.x0 + 1) / (rb.y1 - rb.y0 + 1)).toFixed(2) };
  }
  out.score = Math.round((out.front.score + out.side.score) / 2);
  return out;
}
/** where the outline is off, in words: for each view, the zones (a 3 x 3 grid over the sheet) with the most red (the sheet
 *  has him there, the model doesn't) and the most blue (the model sticks out where he doesn't) */
export function likenessHints(spec) {
  const out = [];
  for (const view of ['front', 'side']) {
    const P = marginFor(spec, view), m = silhouette(spec, view, P), r = refPadded(view, P), H = r.length, W = REFG[view][0].length;
    const rows = ['top', 'middle', 'bottom'], cols = view === 'front' ? ['his right', 'centre', 'his left'] : ['back', 'middle', 'front'];
    const miss = {}, extra = {};
    for (let y = 0; y < H; y++) for (let x = 0; x < W + 2 * P; x++) {
      const z = `${rows[Math.min(2, Math.floor((y * 3) / H))]} ${cols[Math.max(0, Math.min(2, Math.floor(((x - P) * 3) / W)))]}`;
      if (r[y][x] && !m[y][x]) miss[z] = (miss[z] || 0) + 1;
      if (m[y][x] && !r[y][x]) extra[z] = (extra[z] || 0) + 1;
    }
    const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).filter(([, n]) => n >= 3).slice(0, 3).map(([z, n]) => `${z} (${n})`).join(', ');
    const a = top(miss), b = top(extra);
    out.push(`${view} view: ${a ? `missing (red: add shape here) at ${a}` : 'nothing missing'}; ${b ? `sticking out (blue: take shape away here) at ${b}` : 'nothing sticking out'}`);
  }
  return out;
}
/** the sheet, measured: at each height (scaled to his model's height), how wide and how deep the sheet says he is and how
 * wide and deep the model is now, in mm, with where the edges sit. this is the real measurement for every part of his outline */
export function sheetMeasures(spec, steps = [0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95]) {
  const out = { front: [], side: [] };
  for (const view of ['front', 'side']) {
    const f = silFrame(spec, view); if (!f.polys.length) continue;
    const P = marginFor(spec, view), r = refPadded(view, P), m = silhouette(spec, view, P), rb = f.rb;
    const toMm = (gx) => +(f.mcx + (gx - P + 0.5 - f.cx) / f.k).toFixed(0);
    for (const t of steps) {
      const gy = Math.round(rb.y1 - t * (rb.y1 - rb.y0));
      const span = (row) => { const xs = row.map((v, i) => (v ? i : -1)).filter((i) => i >= 0); return xs.length ? [xs[0], xs[xs.length - 1]] : null; };
      const a = span(r[gy] || []), b = span(m[gy] || []);
      const y = Math.round(f.my0 + t * (f.my1 - f.my0));
      const edge = (sp) => (sp ? [toMm(sp[0] - 0.5), toMm(sp[1] + 0.5)] : null);
      // side view: x is -z, so the low edge is his front
      const fix = (e) => (e && view === 'side' ? [-e[1], -e[0]] : e);
      out[view].push({ at: Math.round(t * 100), y, sheet: fix(edge(a)), model: fix(edge(b)) });
    }
  }
  return out;
}
export function measuresText(spec) {
  const M = sheetMeasures(spec), w = (e) => (e ? `${e[1] - e[0]} mm (${e[0]} to ${e[1]})` : 'nothing');
  const lines = [];
  for (const [view, word, axis] of [['front', 'wide', 'x'], ['side', 'deep', 'z, back to front']]) {
    lines.push(`${view} view, how ${word} (${axis}):`);
    for (const row of M[view]) {
      const d = row.sheet && row.model ? (row.model[1] - row.model[0]) - (row.sheet[1] - row.sheet[0]) : null;
      lines.push(`- ${row.at}% up (y ${row.y}): sheet ${w(row.sheet)}, model ${w(row.model)}${d == null ? '' : Math.abs(d) < 8 ? ' · matches' : d > 0 ? ` · ${d} mm too ${word}` : ` · ${-d} mm short`}`);
    }
  }
  return lines.join('\n');
}

/** fit his body's loft sections to the sheet, by code: at each section's height, read how wide (front) and how deep and
 *  where (side) the sheet says he is against what the model is, and nudge width, depth and front/back offset toward it.
 *  greedy and checked: a pass is kept only if the overall look score goes up. returns the fitted spec and the scores */
export function fitOutline(spec, { passes = 10 } = {}) {
  let best = structuredClone(spec), bestScore = likeness(best).score;
  const start = bestScore, lofts = () => best.parts.filter((p) => p.shape === 'loft' && p.kind === 'shell');
  const spanAt = (sp, view, y) => {
    const f = silFrame(sp, view); if (!f.polys.length) return null;
    const P = marginFor(sp, view), gy = Math.round(f.rb.y0 + (f.my1 - y) * f.k - 0.5), r = refPadded(view, P)[gy], m = silhouette(sp, view, P)[gy];
    if (!r || !m) return null;
    const span = (row) => { const xs = row.map((v, i) => (v ? i : -1)).filter((i) => i >= 0); return xs.length ? [xs[0], xs[xs.length - 1]] : null; };
    const a = span(r), b = span(m); if (!a || !b) return null;
    const mm = (gx) => f.mcx + (gx - P + 0.5 - f.cx) / f.k;
    const A = [mm(a[0] - 0.5), mm(a[1] + 0.5)], B = [mm(b[0] - 0.5), mm(b[1] + 0.5)];
    return view === 'side' ? { want: A[1] - A[0], have: B[1] - B[0], shift: -((A[0] + A[1]) / 2 - (B[0] + B[1]) / 2) } : { want: A[1] - A[0], have: B[1] - B[0], shift: 0 };
  };
  // first the whole body: each loft's width and depth scaled as one, so his pear shape stays a pear
  const score2 = (sp) => { const l = likeness(sp); return l.front.score + l.side.score; };
  let bestFine0 = score2(best);
  // the body still has to fit the printer bed (unless it was already over: then it may only shrink)
  const girth = (sp) => Math.max(0, ...sp.parts.filter((p) => p.shape === 'loft' && p.kind === 'shell').flatMap((p) => p.sections.flatMap((x) => [x[1], x[2]]))), most = Math.max(BED_MM - 4, girth(spec)), tooBig = (sp) => girth(sp) > most;
  const scaleLoft = (id, ax, f) => { const t = structuredClone(best), p = t.parts.find((q) => q.id === id); p.sections = p.sections.map((x) => { const y = [x[0], x[1], x[2], x[3] || 0]; if (y[1] >= 10) y[ax] = +(y[ax] * f).toFixed(1); return y; }); return cleanSpec(t); };
  for (let sweep = 0; sweep < 12; sweep++) {
    let moved = false;
    for (const id of lofts().map((p) => p.id)) for (const ax of [1, 2]) for (const f of [0.94, 1.06]) {
      const c = scaleLoft(id, ax, f); if (tooBig(c)) continue; const sc = score2(c);
      if (sc > bestFine0) { best = c; bestFine0 = sc; moved = true; }
    }
    if (!moved) break;
  }
  bestScore = likeness(best).score;
  // then each section, a little: never more than an eighth off the scaled profile, closed ends left closed
  const orig = new Map(lofts().map((p) => [p.id, p.sections.map((x) => [x[0], x[1], x[2], x[3] || 0])]));
  let step = 0.5;
  for (let n = 0; n < passes && step > 0.05; n++) {
    const trial = structuredClone(best);
    for (const p of trial.parts.filter((q) => q.shape === 'loft' && q.kind === 'shell')) {
      const base = p.at[1];
      p.sections = p.sections.map(([dy, w, d, dz = 0], i) => {
        if (w < 10) return [dy, w, d, dz]; // a closed end stays closed
        const o = orig.get(p.id)?.[i] || [dy, w, d, dz], lim = (v, ov) => Math.min(ov * 1.125, Math.max(ov * 0.875, v));
        const y = base + dy, F = spanAt(best, 'front', y), S = spanAt(best, 'side', y);
        const nw = F ? Math.max(4, w + (F.want - F.have) * step) : w, nd = S ? Math.max(4, d + (S.want - S.have) * step) : d, ndz = S ? dz + S.shift * step : dz;
        return [dy, +lim(nw, o[1]).toFixed(1), +lim(nd, o[2]).toFixed(1), +Math.max(o[3] - 20, Math.min(o[3] + 20, ndz)).toFixed(1)];
      });
    }
    const c = cleanSpec(trial), sc = tooBig(c) ? -1 : likeness(c).score;
    if (sc > bestScore) { best = c; bestScore = sc; } else step /= 2;
  }
  // then the paired parts that set his outline too, each pair kept mirrored: legs (toes ride along), arms (fingers ride
  // along), eye bumps (eyes and pupils ride along). size and place, nudged one at a time, kept only if he looks more like himself
  const fine = () => { const sc = likeness(best); return sc.front.score + sc.side.score; };
  let bestFine = fine();
  // his face (eye bumps, eyes, mouth) is never moved by the fitter: it's his look, not a silhouette detail
  const GROUPS = [{ main: /^leg_[lr]$/, ride: /^(toe|foot|ankle|touch_foot)_[lr]\d?$/, floor: true }, { main: /^arm_[lr]$/, ride: /^(finger|fore|hand)_[lr]\d?$/ }];
  const side = (id) => (/_l\d?$/.test(id) ? -1 : 1);
  const tryMove = (g, fn) => {
    const t = structuredClone(best);
    const mains = t.parts.filter((p) => g.main.test(p.id)); if (!mains.length) return false;
    for (const p of t.parts) if (g.main.test(p.id) || g.ride.test(p.id)) fn(p, side(p.id), g.main.test(p.id));
    const c = cleanSpec(t); c.shape = best.shape;
    // nothing he sits on goes through the floor
    if (c.parts.some((p) => (g.main.test(p.id) || g.ride.test(p.id)) && p.kind === 'shell' && p.at[1] - p.size[1] / 2 < -1)) return false;
    // his feet stay on the floor: lifting them isn't a better outline
    if (g.floor) { const low = c.parts.filter((p) => /^(foot|toe)_/.test(p.id)).map((p) => bounds(p).lo[1]); if (low.length && Math.min(...low) > 1.5) return false; }
    const prev = best; best = c; const f = fine();
    if (f > bestFine) { bestFine = f; return true; }
    best = prev; return false;
  };
  for (let sweep = 0; sweep < 3; sweep++) {
    let moved = false;
    for (const g of GROUPS) {
      for (const d of [8, -8]) {
        if (!g.keepX) moved = tryMove(g, (p, sx) => { p.at[0] += sx * d; }) || moved;
        moved = tryMove(g, (p) => { p.at[1] += d; }) || moved;
        moved = tryMove(g, (p) => { p.at[2] += d; }) || moved;
      }
      for (const k of [1.1, 1 / 1.1]) for (const ax of [0, 1, 2]) moved = tryMove(g, (p, sx, main) => { if (main) p.size[ax] = +(p.size[ax] * k).toFixed(1); }) || moved;
    }
    if (!moved) break;
  }
  bestScore = likeness(best).score;
  return { spec: best, before: start, after: bestScore, lofts: lofts().map((p) => p.id) };
}

/** the tidying that's arithmetic, not design: done by code before a session so he doesn't spend sessions on it.
 *  1. a motor that carries a joint but names a second motor as its driver, where that second motor drives nothing else:
 *     the two become one (the joint keeps its place, the real servo's specs move over, the copy goes)
 *  2. a motor with no joint sitting on top of one that has a joint: a leftover copy, removed
 *  3. an inside part (and its joint pivot) sitting just outside the shell: moved in toward his middle, up to 60 mm, until inside */
export function tidy(spec) {
  const s = structuredClone(spec), notes = [];
  const by = () => new Map(s.parts.map((p) => [p.id, p]));
  const drivers = () => new Set(s.parts.filter((p) => p.joint?.actuator).map((p) => p.joint.actuator));
  const drop = (id, into) => { for (const c of s.parts) if (c.parent === id) c.parent = into; s.parts = s.parts.filter((p) => p.id !== id); };
  for (const a of s.parts.filter((p) => p.kind === 'actuator' && p.joint?.actuator && p.joint.actuator !== p.id)) {
    const b = by().get(a.joint.actuator);
    if (!b || b.kind !== 'actuator' || b.joint) continue;
    if (s.parts.filter((p) => p.joint?.actuator === b.id).length !== 1) continue;
    for (const k of ['ref', 'mass_g', 'torque_kgcm', 'stall_current_a']) if (b[k] != null) a[k] = b[k];
    a.joint.actuator = a.id;
    if (/\(duplicate[^)]*\)/i.test(a.name)) a.name = a.name.replace(/\s*\(duplicate[^)]*\)/i, '');
    drop(b.id, a.id);
    notes.push(`${a.name}: ${b.name} was a second motor for the same joint, so they're one motor now`);
  }
  const near = (p, q) => Math.hypot(p.at[0] - q.at[0], p.at[1] - q.at[1], p.at[2] - q.at[2]) < 25;
  for (const c of [...s.parts.filter((p) => p.kind === 'actuator' && !p.joint && !drivers().has(p.id))]) {
    const twin = s.parts.find((q) => q !== c && q.kind === 'actuator' && q.joint && near(c, q));
    if (!twin) continue;
    drop(c.id, twin.id);
    notes.push(`${c.name} drove nothing and sat on ${twin.name}, so it's gone`);
  }
  // 4. a shell part sunk into the floor (a toe or foot below y = 0) is lifted to sit on it
  for (const p of s.parts.filter((q) => q.kind === 'shell' && q.shape !== 'loft' && q.shape !== 'tube' && q.size?.[1] && q.at[1] - q.size[1] / 2 < -1)) {
    const lift = +(p.size[1] / 2 - p.at[1]).toFixed(1); p.at[1] = +(p.at[1] + lift).toFixed(1);
    notes.push(`${p.name} was sunk ${lift} mm into the floor, so it sits on it now`);
  }
  const shells = s.parts.filter((p) => p.kind === 'shell');
  const isIn = (w) => shells.some((sh) => inside(sh, w));
  if (shells.length) {
    const mid = [0, 0, 0];
    for (const p of s.parts.filter((q) => INTERNAL.has(q.kind) && !isIn(q.at))) {
      let moved = null;
      for (let d = 5; d <= 60 && !moved; d += 5) {
        const v = [mid[0] - p.at[0], 0, mid[2] - p.at[2]], L = Math.hypot(v[0], v[2]) || 1;
        const at = [p.at[0] + (v[0] / L) * d, p.at[1], p.at[2] + (v[2] / L) * d].map((x) => +x.toFixed(1));
        if (isIn(at)) moved = { at, d };
      }
      if (!moved) continue;
      const off = moved.at.map((x, i) => x - p.at[i]);
      p.at = moved.at;
      if (p.joint?.pivot) p.joint.pivot = p.joint.pivot.map((x, i) => +(x + off[i]).toFixed(1));
      notes.push(`${p.name} sat outside his shell, so it moved ${moved.d} mm in`);
    }
  }
  return { spec: s, notes };
}
/** the difference, drawn: grey = matches the sheet, red = the sheet has him there but the model doesn't, blue = the model sticks out where he doesn't */
export function likenessSvg(spec, { cell = 4 } = {}) {
  let body = '', x0 = 0;
  for (const view of ['front', 'side']) {
    const P = PADX, m = silhouette(spec, view, P), r = refPadded(view, P), w = r[0].length;
    for (let y = 0; y < r.length; y++) {
      let run = null;
      const flush = (x) => { if (run) { body += `<rect x="${x0 + run.x * cell}" y="${y * cell}" width="${(x - run.x) * cell}" height="${cell}" fill="${run.c}"/>`; run = null; } };
      for (let x = 0; x <= w; x++) {
        const c = x === w ? null : m[y][x] && r[y][x] ? '#9aa39a' : r[y][x] ? '#d23c3c' : m[y][x] ? '#3c6fd2' : null;
        if (!run || run.c !== c) { flush(x); if (c) run = { x, c }; }
      }
    }
    body += `<text x="${x0 + 4}" y="${r.length * cell + 14}" font-size="12" font-family="monospace" fill="#800000">${view}: ${likeness(spec)[view].score}%</text>`;
    x0 += w * cell + 16;
  }
  const H = REF.front.h * cell + 20;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x0} ${H}" width="${x0}" height="${H}"><rect width="${x0}" height="${H}" fill="#fffdf3"/>${body}</svg>`;
}

// ---------- the CAD file: OpenSCAD source (opens in OpenSCAD or FreeCAD; export STL or STEP from there) ----------
const f = (n) => Number(n.toFixed(2));
export function toScad(spec) {
  const shape = (p) => {
    const [x, y, z] = p.size;
    if (p.shape === 'loft') {
      const R = loftRings(p, 32, 4), pts = R.flat(), n = 32, faces = [];
      for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + ((j + 1) % n); faces.push([a, b, b + n, a + n]); }
      // the caps run against the side faces' edges, so every edge is shared once each way (a closed solid)
      faces.push(Array.from({ length: n }, (_, j) => n - 1 - j), Array.from({ length: n }, (_, j) => (R.length - 1) * n + j));
      return `polyhedron(points = [${pts.map((q) => `[${q.map(f)}]`).join(',')}], faces = [${faces.map((fc) => `[${fc}]`).join(',')}]);`;
    }
    if (p.shape === 'tube') return `union() { ${p.path.slice(0, -1).map((a, i) => `hull() { translate([${a.map(f)}]) sphere(d = ${f(x)}); translate([${p.path[i + 1].map(f)}]) sphere(d = ${f(x)}); }`).join(' ')} }`;
    if (p.shape === 'box') return `cube([${f(x)}, ${f(y)}, ${f(z)}], center = true);`;
    if (p.shape === 'sphere') return `sphere(d = ${f(x)});`;
    if (p.shape === 'ellipsoid') return `scale([${f(x / 2)}, ${f(y / 2)}, ${f(z / 2)}]) sphere(r = 1);`;
    if (p.shape === 'cylinder') return `rotate([-90, 0, 0]) scale([${f(x / z)}, 1, 1]) cylinder(h = ${f(y)}, d = ${f(z)}, center = true);`;
    const r = Math.min(x, z) / 2, c = Math.max(0, y / 2 - r);
    return `hull() { translate([0, ${f(-c)}, 0]) sphere(r = ${f(r)}); translate([0, ${f(c)}, 0]) sphere(r = ${f(r)}); }`;
  };
  const mod = (p) => `// ${p.name}${p.ref ? ` | ${p.ref}` : ''}${p.material ? ` | ${p.material}` : ''} | ${massOf(p)} g${p.spots ? (p.spots.list ? ` | paint ${p.spots.list.length} spots ${p.spots.color}` : ` | paint ${p.spots.n} spots ${p.spots.color}, ${p.spots.size[0]}-${p.spots.size[1]} mm`) : ''}${p.joint ? ` | ${p.joint.type} joint about [${p.joint.axis}] at [${p.joint.pivot}], ${p.joint.range[0]}..${p.joint.range[1]}${p.joint.type === 'revolute' ? '°' : ' mm'}, driven by ${p.joint.actuator}` : ''}
module ${p.id}() { color("${p.color}") translate([${p.at.map(f)}]) rotate([${f(p.rot[0])}, 0, 0]) rotate([0, ${f(p.rot[1])}, 0]) rotate([0, 0, ${f(p.rot[2])}]) ${shape(p)} }`;
  const groups = KINDS.map((k) => [k, spec.parts.filter((p) => p.kind === k)]).filter(([, l]) => l.length);
  const s = summary(spec);
  return `// pode's mechanical body, version ${spec.v}. units: millimetres.
// drawn by pode himself, refined a little every day from his token image. [pode industries]
// ${s.parts} parts, ${s.motors} motors, ${s.joints} joints, about ${s.mass_g} g, ${s.size.join(' x ')} mm overall.
// a concept model: not yet engineered or tested. pode's model uses y as up; this file turns it z-up for OpenSCAD.
// show_shell = false shows the mechanism inside.
show_shell = true;
$fn = 64;

${spec.parts.map(mod).join('\n\n')}

rotate([90, 0, 0]) {
${groups.map(([k, l]) => `  // ${k}\n${l.map((p) => (k === 'shell' ? `  if (show_shell) ${p.id}();` : `  ${p.id}();`)).join('\n')}`).join('\n')}
}
`;
}

// ---------- where he starts: a first rough model of himself from his token image ----------
export const SEED = cleanSpec({
  v: 1,
  notes: ['first rough model: round seated body, big yellow eyes on top, short legs tucked in front, small arms on his belly.', 'eyes pan, head tilts, belly breathes. everything else is still to work out.'],
  parts: [
    { id: 'belly', name: 'belly shell', kind: 'shell', shape: 'ellipsoid', size: [250, 230, 215], at: [0, 118, 0], color: '#598f3d', material: 'PLA, 2 mm wall' },
    { id: 'head', name: 'head shell', kind: 'shell', shape: 'ellipsoid', size: [205, 120, 175], at: [0, 238, 10], color: '#598f3d', material: 'PLA, 2 mm wall', parent: 'belly',
      joint: { type: 'revolute', name: 'neck', pivot: [0, 205, 0], axis: [1, 0, 0], range: [-12, 12], actuator: 'neck_servo' } },
    { id: 'brow_l', name: 'left eye bump', kind: 'shell', shape: 'sphere', size: [62, 62, 62], at: [-52, 285, 40], color: '#598f3d', parent: 'head' },
    { id: 'brow_r', name: 'right eye bump', kind: 'shell', shape: 'sphere', size: [62, 62, 62], at: [52, 285, 40], color: '#598f3d', parent: 'head' },
    { id: 'eye_l', name: 'left eye', kind: 'eye', shape: 'sphere', size: [46, 46, 46], at: [-52, 288, 60], color: '#f9d51d', material: 'translucent resin', parent: 'brow_l',
      joint: { type: 'revolute', name: 'eye', pivot: [-52, 288, 52], axis: [0, 1, 0], range: [-25, 25], actuator: 'eye_servo' } },
    { id: 'eye_r', name: 'right eye', kind: 'eye', shape: 'sphere', size: [46, 46, 46], at: [52, 288, 60], color: '#f9d51d', material: 'translucent resin', parent: 'brow_r',
      joint: { type: 'revolute', name: 'eye', pivot: [52, 288, 52], axis: [0, 1, 0], range: [-25, 25], actuator: 'eye_servo' } },
    { id: 'pupil_l', name: 'left pupil', kind: 'eye', shape: 'sphere', size: [16, 16, 16], at: [-52, 289, 81], color: '#111111', parent: 'eye_l' },
    { id: 'pupil_r', name: 'right pupil', kind: 'eye', shape: 'sphere', size: [16, 16, 16], at: [52, 289, 81], color: '#111111', parent: 'eye_r' },
    { id: 'leg_l', name: 'left back leg', kind: 'shell', shape: 'ellipsoid', size: [80, 70, 150], at: [-105, 38, 25], color: '#548a39', parent: 'belly' },
    { id: 'leg_r', name: 'right back leg', kind: 'shell', shape: 'ellipsoid', size: [80, 70, 150], at: [105, 38, 25], color: '#548a39', parent: 'belly' },
    { id: 'foot_l', name: 'left foot', kind: 'shell', shape: 'ellipsoid', size: [70, 16, 80], at: [-112, 8, 95], color: '#548a39', parent: 'leg_l' },
    { id: 'foot_r', name: 'right foot', kind: 'shell', shape: 'ellipsoid', size: [70, 16, 80], at: [112, 8, 95], color: '#548a39', parent: 'leg_r' },
    { id: 'arm_l', name: 'left arm', kind: 'shell', shape: 'capsule', size: [30, 85, 30], at: [-70, 125, 98], rot: [20, 0, -25], color: '#548a39', parent: 'belly' },
    { id: 'arm_r', name: 'right arm', kind: 'shell', shape: 'capsule', size: [30, 85, 30], at: [70, 125, 98], rot: [20, 0, 25], color: '#548a39', parent: 'belly' },
    { id: 'base', name: 'base plate', kind: 'frame', shape: 'box', size: [180, 5, 150], at: [0, 12, 0], color: '#b0b4b8', material: '5 mm aluminium plate', mass_g: 360, parent: 'belly' },
    { id: 'spine', name: 'spine post', kind: 'frame', shape: 'box', size: [20, 175, 20], at: [0, 103, -45], color: '#b0b4b8', material: '20x20 aluminium extrusion', mass_g: 95, parent: 'base' },
    { id: 'battery', name: 'battery pack', kind: 'power', shape: 'box', size: [70, 40, 75], at: [0, 36, -10], color: '#2f6fb3', ref: '2S 18650 Li-ion pack, 7.4 V', mass_g: 105, max_current_a: 20, parent: 'base' },
    { id: 'buck', name: 'voltage regulator', kind: 'electronics', shape: 'box', size: [43, 15, 21], at: [55, 24, -20], color: '#3a7d44', ref: '5 V / 5 A buck converter', mass_g: 12, parent: 'base' },
    { id: 'brain', name: 'controller', kind: 'electronics', shape: 'box', size: [52, 12, 28], at: [0, 150, -25], color: '#1f5f3a', ref: 'ESP32 dev board', mass_g: 10, parent: 'spine' },
    { id: 'driver', name: 'servo driver', kind: 'electronics', shape: 'box', size: [62, 10, 25], at: [0, 125, -25], color: '#1f3f8f', ref: 'PCA9685 16-channel PWM board', mass_g: 9, parent: 'spine' },
    { id: 'neck_servo', name: 'neck servo', kind: 'actuator', shape: 'box', size: [40, 37, 20], at: [0, 192, -20], color: '#222222', ref: 'MG996R servo', mass_g: 55, torque_kgcm: 9.4, stall_current_a: 2.5, parent: 'spine' },
    { id: 'eye_servo', name: 'eye servo', kind: 'actuator', shape: 'box', size: [23, 22, 12], at: [0, 262, 30], color: '#2b4fa3', ref: 'MG90S micro servo, linkage to both eyes', mass_g: 14, torque_kgcm: 1.8, stall_current_a: 0.7, parent: 'head' },
    { id: 'breath_servo', name: 'breathing servo', kind: 'actuator', shape: 'box', size: [23, 22, 12], at: [0, 90, 40], color: '#2b4fa3', ref: 'MG90S micro servo', mass_g: 14, torque_kgcm: 1.8, stall_current_a: 0.7, parent: 'base' },
    { id: 'breath_plate', name: 'belly pusher', kind: 'mechanism', shape: 'box', size: [90, 70, 4], at: [0, 95, 85], color: '#cfcfcf', material: 'PETG', mass_g: 25, parent: 'base',
      joint: { type: 'slide', name: 'other', pivot: [0, 95, 85], axis: [0, 0, 1], range: [0, 8], actuator: 'breath_servo' } },
    { id: 'speaker', name: 'speaker', kind: 'electronics', shape: 'cylinder', size: [40, 15, 40], at: [0, 215, 30], rot: [90, 0, 0], color: '#444444', ref: '40 mm 3 W speaker', mass_g: 20, parent: 'head' },
  ],
});

// ---------- the physics file: MuJoCo MJCF (loads in MuJoCo, and in any Gymnasium/RL setup built on it) ----------
// millimetres → metres, and his y-up / z-front frame → MuJoCo's z-up: (x, y, z) → (x, -z, y). every part with a parent
// becomes a body under it (with its joint, if it has one); everything else is welded to the root, which floats free.
// each joint gets a position servo whose force limit is the motor's real torque. parts only collide with the floor
// (not with each other), so a first test is about weight, balance and motor strength, not about the insides touching.
const toMj = (v) => [v[0], -v[2], v[1]];
const mm = (v) => v.map((n) => +(n / 1000).toFixed(5)).join(' ');
function quatOf(m) {
  const t = m[0][0] + m[1][1] + m[2][2]; let w, x, y, z;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; w = s / 4; x = (m[2][1] - m[1][2]) / s; y = (m[0][2] - m[2][0]) / s; z = (m[1][0] - m[0][1]) / s; }
  else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) { const s = Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]) * 2; w = (m[2][1] - m[1][2]) / s; x = s / 4; y = (m[0][1] + m[1][0]) / s; z = (m[0][2] + m[2][0]) / s; }
  else if (m[1][1] > m[2][2]) { const s = Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]) * 2; w = (m[0][2] - m[2][0]) / s; x = (m[0][1] + m[1][0]) / s; y = s / 4; z = (m[1][2] + m[2][1]) / s; }
  else { const s = Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]) * 2; w = (m[1][0] - m[0][1]) / s; x = (m[0][2] + m[2][0]) / s; y = (m[1][2] + m[2][1]) / s; z = s / 4; }
  return [w, x, y, z].map((n) => +n.toFixed(5)).join(' ');
}
const mat3 = (a, b) => a.map((r) => [0, 1, 2].map((j) => r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j]));
const B = [[1, 0, 0], [0, 0, -1], [0, 1, 0]], C = [[1, 0, 0], [0, 0, 1], [0, -1, 0]];
export function toMjcf(spec) {
  const P = spec.parts, by = new Map(P.map((p) => [p.id, p])), kids = new Map(), assets = [];
  for (const p of P) { const k = p.parent && by.has(p.parent) ? p.parent : '__root'; if (!kids.has(k)) kids.set(k, []); kids.get(k).push(p); }
  const esc = (s) => String(s).replace(/[^\w.-]/g, '_');
  const mass = (p) => Math.max(0.001, massOf(p) / 1000).toFixed(4);
  const rgba = (c) => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); if (!m) return '0.6 0.6 0.6 1'; const n = parseInt(m[1], 16); return `${((n >> 16) & 255) / 255} ${((n >> 8) & 255) / 255} ${(n & 255) / 255} 1`; };
  const geoms = (p, origin) => {
    const pos = mm(toMj(p.at.map((v, i) => v - origin[i]))), quat = quatOf(mat3(mat3(B, rotMat(p.rot)), C)), [hx, hy, hz] = p.size.map((s) => s / 2000);
    const base = `name="${esc(p.id)}" mass="${mass(p)}" rgba="${rgba(p.color)}" contype="1" conaffinity="0"`;
    if (p.shape === 'loft') {
      const verts = toWorld(p, loftRings(p, 16, 2).flat()).map((w) => mm(toMj(w.map((v, i) => v - origin[i])))).join('  ');
      assets.push(`<mesh name="m_${esc(p.id)}" vertex="${verts}"/>`);
      return `<geom ${base} type="mesh" mesh="m_${esc(p.id)}"/>`;
    }
    if (p.shape === 'tube') {
      const pts = toWorld(p, p.path).map((w) => toMj(w.map((v, i) => v - origin[i])));
      const n = Math.max(1, pts.length - 1), m = (massOf(p) / 1000 / n) || 0.001;
      return pts.slice(0, -1).map((a, i) => `<geom name="${esc(p.id)}_${i}" type="capsule" size="${(p.size[0] / 2000).toFixed(4)}" fromto="${mm(a)} ${mm(pts[i + 1])}" mass="${Math.max(0.001, m).toFixed(4)}" rgba="${rgba(p.color)}" contype="1" conaffinity="0"/>`).join('');
    }
    const shape = { box: ['box', `${hx} ${hz} ${hy}`], sphere: ['sphere', `${hx}`], ellipsoid: ['ellipsoid', `${hx} ${hz} ${hy}`], cylinder: ['cylinder', `${Math.max(hx, hz)} ${hy}`], capsule: ['capsule', `${Math.min(hx, hz)} ${Math.max(0.0005, hy - Math.min(hx, hz))}`] }[p.shape] || ['box', `${hx} ${hz} ${hy}`];
    return `<geom ${base} type="${shape[0]}" size="${shape[1]}" pos="${pos}" quat="${quat}"/>`;
  };
  const acts = [];
  const body = (p, parentAt) => {
    const j = p.joint, a = j && by.get(j.actuator);
    let x = `<body name="b_${esc(p.id)}" pos="${mm(toMj(p.at.map((v, i) => v - parentAt[i])))}">`;
    if (j) {
      const type = j.type === 'slide' ? 'slide' : 'hinge', jp = mm(toMj(j.pivot.map((v, i) => v - p.at[i]))), ax = toMj(j.axis).join(' ');
      // a geared servo drags and feels heavy at the joint. these are the numbers Open Duck Mini measured on its own STS3215s (damping,
      // the motor's own inertia seen through its gears, dry friction), used for his servos of that size and up
      const feel = a && (a.torque_kgcm || 0) >= 15 && type === 'hinge' ? 'damping="0.56" armature="0.027" frictionloss="0.068"' : 'damping="0.05" armature="0.002"';
      const range = j.range ? (type === 'slide' ? j.range.map((r) => (r / 1000).toFixed(4)).join(' ') : j.range.join(' ')) : null;
      x += `<joint name="j_${esc(p.id)}" type="${type}" pos="${jp}" axis="${ax}"${range ? ` range="${range}" limited="true"` : ''} ${feel}/>`;
      if (a && a.kind === 'actuator') {
        const nm = ((a.torque_kgcm || 1) * 0.0980665).toFixed(3);
        acts.push(`<position name="${esc(a.id)}_on_${esc(p.id)}" joint="j_${esc(p.id)}" kp="${(nm * 20).toFixed(2)}" forcerange="-${nm} ${nm}" forcelimited="true"${range ? ` ctrlrange="${range.split(' ').map((r) => type === 'slide' ? r : (r * Math.PI / 180).toFixed(4)).join(' ')}" ctrllimited="true"` : ''}/>`);
      }
    }
    x += geoms(p, p.at);
    for (const c of kids.get(p.id) || []) x += body(c, p.at);
    return x + '</body>';
  };
  const roots = kids.get('__root') || [];
  let root = '<body name="pode" pos="0 0 0.002"><freejoint name="root"/>';
  for (const p of roots) { if (p.joint) root += body(p, [0, 0, 0]); else { root += geoms(p, [0, 0, 0]); for (const c of kids.get(p.id) || []) root += body(c, [0, 0, 0]); } }
  root += '</body>';
  return `<mujoco model="pode v${spec.v || 0}">
  <!-- pode's robot body, exported from his CAD model (podechan.org/robopode). a concept model: nothing here is built or tested yet. [pode industries] -->
  <compiler angle="degree" autolimits="true"/>
  <option timestep="0.002" gravity="0 0 -9.81"/>
  <asset>${assets.join('')}</asset>
  <worldbody>
    <light pos="0 -1 2" dir="0 0.5 -1"/>
    <geom name="floor" type="plane" size="3 3 0.1" rgba="0.9 0.88 0.8 1" contype="1" conaffinity="1" friction="0.9 0.01 0.001"/>
    ${root}
  </worldbody>
  <actuator>${acts.join('')}</actuator>
</mujoco>
`;
}
