// pode's skin: one smooth sculpted surface made from his CAD parts, drawn the same everywhere (his room, powerbomb, his
// videos, the body lab) and cut into the shells a 3D printer makes. his design is still the parts (api/_cad.js): his balls,
// bars and lofts are blended together here, the way clay is, so every place shows the same sculpture.
// pure maths, no three.js and no node: arrays in millimetres, y up, floor at 0, his front facing +z.
import { cleanPart, loftAt, rotMat, spotPoints, BED_MM } from './_cadlib.js';
import { outerParts, bodySections } from './_podeshape.js';

export const INK = '#0d0b08', INK_MM = 2.6;
const names = (p) => `${p.id} ${p.name || ''}`.toLowerCase();
const DARK = /mouth|smile|chin|crease|under.?eye|line|nostril|nose/;
const sideOf = (p) => (/(^|_)l(\d|_|$)|\bleft\b/.test(names(p)) ? 'l' : /(^|_)r(\d|_|$)|\bright\b/.test(names(p)) ? 'r' : p.at[0] < 0 ? 'l' : 'r');
export const GROUPS = ['torso', 'arm_l', 'arm_r', 'leg_l', 'leg_r'];
/** which piece of him a part belongs to */
export function groupOf(p) {
  const n = names(p);
  if (/arm|finger|hand|elbow|wrist|palm|thumb/.test(n)) return `arm_${sideOf(p)}`;
  if (/leg|toe|foot|haunch|thigh|knee|ankle|heel/.test(n)) return `leg_${sideOf(p)}`;
  return 'torso';
}

// ---------- distance to each kind of part (minus inside) ----------
const local = (p) => { const m = rotMat(p.rot || [0, 0, 0]), [X, Y, Z] = p.at; return (x, y, z, o) => { x -= X; y -= Y; z -= Z; o[0] = m[0][0] * x + m[1][0] * y + m[2][0] * z; o[1] = m[0][1] * x + m[1][1] * y + m[2][1] * z; o[2] = m[0][2] * x + m[1][2] * y + m[2][2] * z; }; };
function loftField(sec) {
  // the profile as a table, one row a millimetre, so the field is quick to read
  const y0 = sec[0][0], y1 = sec[sec.length - 1][0], n = Math.ceil(y1 - y0) + 1, T = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) { const [w, d, dz] = loftAt(sec, y0 + i); T[i * 3] = w / 2; T[i * 3 + 1] = d / 2; T[i * 3 + 2] = dz; }
  // rounded over a few millimetres, so the joins between his sections never show as faint bands in the light
  for (let pass = 0; pass < 3; pass++) { const C = T.slice(); for (let i = 1; i < n - 1; i++) { const R = Math.min(5, i, n - 1 - i); for (let c = 0; c < 3; c++) { let s = 0; for (let j = -R; j <= R; j++) s += C[(i + j) * 3 + c]; T[i * 3 + c] = s / (2 * R + 1); } } }
  return (x, y, z) => {
    const cy = Math.max(y0, Math.min(y1 - 1e-6, y)), u = Math.min(n - 1.001, cy - y0), i = Math.floor(u), t = u - i, a = i * 3, b = a + 3;
    const A = T[a] + (T[b] - T[a]) * t, C = T[a + 1] + (T[b + 1] - T[a + 1]) * t, zz = z - (T[a + 2] + (T[b + 2] - T[a + 2]) * t);
    const r = Math.sqrt((x * x) / (A * A) + (zz * zz) / (C * C)), out = y > y1 ? y - y1 : y < y0 ? y0 - y : 0;
    if (r < 0.05) return out || -Math.min(A, C, y - y0, y1 - y);
    const gx = x / (A * A), gz = zz / (C * C), gy = -((x * x) / (A * A * A) * (T[b] - T[a]) + (zz * zz) / (C * C * C) * (T[b + 1] - T[a + 1]) + gz * (T[b + 2] - T[a + 2]));
    const flat = gx * gx + gz * gz, d = ((r - 1) * r) / Math.sqrt(flat + gy * gy);
    // where the profile closes over (crown, base) the quick estimate is wrong for points off to the side: walk the profile
    const steep = out ? 1 : Math.max(0, Math.min(1, ((gy * gy) / flat - 0.25) / 0.35));
    if (r > 1 && steep > 0) {
      let best = 1e9; const row = (h) => { const k = Math.max(0, Math.min(n - 1, Math.round(h - y0))) * 3, A2 = T[k], C2 = T[k + 1], w = z - T[k + 2], q = Math.sqrt((x * x) / (A2 * A2) + (w * w) / (C2 * C2)), l = q <= 1 ? 0 : ((q - 1) * q) / Math.sqrt((x / (A2 * A2)) ** 2 + (w / (C2 * C2)) ** 2); return Math.hypot(l, y - h); };
      let bh = cy; for (let h = Math.max(y0, cy - 60); h <= Math.min(y1, cy + 60); h += 5) { const v = row(h); if (v < best) { best = v; bh = h; } }
      for (let h = Math.max(y0, bh - 4); h <= Math.min(y1, bh + 4); h += 1) best = Math.min(best, row(h));
      return best * steep + (steep < 1 ? d * (1 - steep) : 0); // eased in, so the surface has no seam where the two meet
    }
    return out ? Math.hypot(out, Math.max(0, d)) : Math.max(d, y0 - y, y - y1); // never deeper than its flat ends
  };
}
export function partField(part) {
  const p = cleanPart(part) || part, [a, b, c] = p.size.map((v) => v / 2), L = local(p), q = [0, 0, 0];
  if (p.shape === 'loft') { const f = loftField(p.sections); return (x, y, z) => { L(x, y, z, q); return f(q[0], q[1], q[2]); }; }
  if (p.shape === 'sphere') return (x, y, z) => Math.sqrt((x - p.at[0]) ** 2 + (y - p.at[1]) ** 2 + (z - p.at[2]) ** 2) - a;
  if (p.shape === 'ellipsoid') return (x, y, z) => { L(x, y, z, q); const k0 = Math.sqrt((q[0] / a) ** 2 + (q[1] / b) ** 2 + (q[2] / c) ** 2), k1 = Math.sqrt((q[0] / (a * a)) ** 2 + (q[1] / (b * b)) ** 2 + (q[2] / (c * c)) ** 2); return k1 < 1e-6 ? -Math.min(a, b, c) : (k0 * (k0 - 1)) / k1; };
  if (p.shape === 'box') return (x, y, z) => { L(x, y, z, q); const dx = Math.abs(q[0]) - a, dy = Math.abs(q[1]) - b, dz = Math.abs(q[2]) - c; return Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dy, dz), 0); };
  if (p.shape === 'cylinder') return (x, y, z) => { L(x, y, z, q); const dr = Math.hypot(q[0], q[2]) - Math.min(a, c), dy = Math.abs(q[1]) - b; return Math.hypot(Math.max(dr, 0), Math.max(dy, 0)) + Math.min(Math.max(dr, dy), 0); };
  if (p.shape === 'tube') { const P = p.path; return (x, y, z) => { L(x, y, z, q); let m = 1e9; for (let i = 0; i < P.length - 1; i++) m = Math.min(m, segD(q, P[i], P[i + 1])); return m - a; }; }
  const r = Math.min(a, c), h = Math.max(0, b - r); // capsule
  return (x, y, z) => { L(x, y, z, q); const y2 = Math.max(-h, Math.min(h, q[1])); return Math.hypot(q[0], q[1] - y2, q[2]) - r; };
}
function segD(q, A, B) { const bx = B[0] - A[0], by = B[1] - A[1], bz = B[2] - A[2], px = q[0] - A[0], py = q[1] - A[1], pz = q[2] - A[2]; const t = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz || 1))); return Math.hypot(px - bx * t, py - by * t, pz - bz * t); }
/** two shapes melted into each other over k millimetres */
const melt = (a, b, k) => { const h = Math.max(0, k - Math.abs(a - b)) / k; return Math.min(a, b) - (h * h * k) / 4; };
function boxOf(parts) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const p0 of parts) {
    const p = cleanPart(p0) || p0; let pts;
    const m = rotMat(p.rot || [0, 0, 0]), put = (v) => [0, 1, 2].map((i) => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2] + p.at[i]);
    if (p.shape === 'tube') pts = p.path.flatMap((v) => { const w = put(v), r = p.size[0] / 2; return [w.map((c) => c - r), w.map((c) => c + r)]; });
    else if (p.shape === 'loft') { const s = p.sections, W = p.size[0] / 2; pts = s.flatMap((q) => [put([W, q[0], q[3] + q[2] / 2]), put([-W, q[0], q[3] - q[2] / 2])]); }
    else if (p.shape === 'sphere') { const r = p.size[0] / 2; pts = [p.at.map((c) => c - r), p.at.map((c) => c + r)]; }
    else { const [a, b, c] = p.size.map((v) => v / 2); pts = []; for (const x of [-a, a]) for (const y of [-b, b]) for (const z of [-c, c]) pts.push(put([x, y, z])); }
    for (const q of pts) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); }
  }
  return { lo: lo.map((v) => v - 8), hi: hi.map((v) => v + 8) };
}
/** a group of parts as one surface */
export function groupField(parts, isTorso, sections) {
  const F = [];
  if (isTorso && sections) F.push({ f: loftField(sections), k: 0, big: 1e9 });
  for (const p of parts.filter((q) => !(isTorso && sections && q.shape === 'loft'))) { const t = p.shape === 'tube' ? p.size[0] : Math.min(...p.size); F.push({ f: partField(p), k: isTorso ? Math.max(3, Math.min(9, t * 0.3)) : Math.max(3, Math.min(16, t * 0.42)), big: t }); }
  F.sort((a, b) => b.big - a.big);
  const f = (x, y, z) => { let d = F[0].f(x, y, z); for (let i = 1; i < F.length; i++) d = melt(d, F[i].f(x, y, z), F[i].k); return d; };
  return { f, box: boxOf(parts) };
}

// ---------- a field into triangles (surface nets), then every point settled exactly onto the surface ----------
const grad = (f, x, y, z, e = 0.4) => { const a = f(x + e, y, z) - f(x - e, y, z), b = f(x, y + e, z) - f(x, y - e, z), c = f(x, y, z + e) - f(x, y, z - e), l = Math.hypot(a, b, c) || 1; return [a / l, b / l, c / l, l / (2 * e)]; };
export function settle(f, p, off = 0, n = 4) { let [x, y, z] = p; for (let i = 0; i < n; i++) { const g = grad(f, x, y, z), d = (f(x, y, z) - off) / Math.max(0.35, g[3]); x -= g[0] * d; y -= g[1] * d; z -= g[2] * d; if (Math.abs(d) < 0.01) break; } return [x, y, z]; }
const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
const FACES = [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]].map((c) => ({ c, e: c.map((a, i) => { const b = c[(i + 1) % 4]; return E.findIndex(([x, y]) => (x === a && y === b) || (x === b && y === a)); }) }));
const CELLS = [];
/** for the corners inside (a bit each), which of the cell's 12 edges belong to the same sheet of surface */
function CELL(m) {
  if (CELLS[m]) return CELLS[m];
  const up = E.map((_, i) => i), root = (i) => { while (up[i] !== i) i = up[i]; return i; }, on = E.map(([a, b]) => ((m >> a) & 1) !== ((m >> b) & 1));
  for (const { c, e } of FACES) { const x = e.filter((q) => on[q]); if (x.length === 2) up[root(x[0])] = root(x[1]); else if (x.length === 4) for (let i = 0; i < 4; i++) if ((m >> c[i]) & 1) up[root(e[i])] = root(e[(i + 3) % 4]); }
  const ids = new Map(), of = E.map((_, i) => { if (!on[i]) return -1; const r = root(i); if (!ids.has(r)) ids.set(r, ids.size); return ids.get(r); });
  return (CELLS[m] = { of, n: ids.size });
}
export function meshField(f, box, cell, { snap = true } = {}) {
  const N = [0, 1, 2].map((i) => Math.ceil((box.hi[i] - box.lo[i]) / cell) + 2), [nx, ny, nz] = N, [ox, oy, oz] = box.lo;
  const V = new Float32Array(nx * ny * nz), at = (i, j, k) => i + nx * (j + ny * k), B = 4;
  // blocks far from the surface are filled with one value instead of being worked out point by point
  for (let kb = 0; kb < nz; kb += B) for (let jb = 0; jb < ny; jb += B) for (let ib = 0; ib < nx; ib += B) {
    const c = f(ox + (ib + 1.5) * cell, oy + (jb + 1.5) * cell, oz + (kb + 1.5) * cell), far = Math.abs(c) > cell * 4.6;
    for (let k = kb; k < Math.min(nz, kb + B); k++) for (let j = jb; j < Math.min(ny, jb + B); j++) for (let i = ib; i < Math.min(nx, ib + B); i++) V[at(i, j, k)] = far ? c : f(ox + i * cell, oy + j * cell, oz + k * cell);
  }
  const id = new Int32Array(nx * ny * nz).fill(-1), pos = [], idx = [], off = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
  const sheets = new Uint8Array(nx * ny * nz), pt = (o, e) => (id[o] < 0 ? -1 : id[o] + CELL(sheets[o]).of[e]);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const o = at(i, j, k); let m = 0; for (let c = 0; c < 8; c++) if (V[o + off[c]] < 0) m |= 1 << c;
    if (!m || m === 255) continue;
    // one point per separate sheet of surface in the cell, so two walls that pass close by never share a point
    id[o] = pos.length / 3; sheets[o] = m; const C = CELL(m);
    for (let q = 0; q < C.n; q++) {
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (let e = 0; e < 12; e++) { if (C.of[e] !== q) continue; const [a, b] = E[e], va = V[o + off[a]], t = Math.max(0.02, Math.min(0.98, va / (va - V[o + off[b]]))); sx += (a & 1) + ((b & 1) - (a & 1)) * t; sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t; n++; }
      pos.push(ox + (i + sx / n) * cell, oy + (j + sy / n) * cell, oz + (k + sz / n) * cell);
    }
  }
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const o = at(i, j, k), s = V[o] < 0;
    if (s !== V[o + 1] < 0) quad(pt(o - nx - nx * ny, 3), pt(o - nx * ny, 2), pt(o, 0), pt(o - nx, 1), !s);
    if (s !== V[o + nx] < 0) quad(pt(o - 1 - nx * ny, 7), pt(o - 1, 5), pt(o, 4), pt(o - nx * ny, 6), !s);
    if (s !== V[o + nx * ny] < 0) quad(pt(o - 1 - nx, 11), pt(o - nx, 10), pt(o, 8), pt(o - 1, 9), !s);
  }
  const nor = new Float32Array(pos.length);
  if (snap) for (let i = 0; i < pos.length; i += 3) { const q = settle(f, [pos[i], pos[i + 1], pos[i + 2]], 0, 3); pos[i] = q[0]; pos[i + 1] = q[1]; pos[i + 2] = q[2]; const g = grad(f, q[0], q[1], q[2], 1); nor[i] = g[0]; nor[i + 1] = g[1]; nor[i + 2] = g[2]; }
  return { pos: Float32Array.from(pos), nor, idx: Uint32Array.from(idx) };
}

// ---------- his markings, laid onto the surface ----------
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const bag = () => ({ pos: [], nor: [], idx: [] });
/** one round-ish patch that follows the skin's curve */
function patch(out, f, at, rx, ry, turn, lift) {
  const c = settle(f, at, 0, 6), n = grad(f, ...c, 1).slice(0, 3), up = Math.abs(n[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0], u0 = unit(cross(up, n)), v0 = cross(n, u0), C = Math.cos(turn), S = Math.sin(turn);
  const u = u0.map((a, i) => a * C + v0[i] * S), v = v0.map((a, i) => a * C - u0[i] * S), base = out.pos.length / 3, SEG = 18, RINGS = 3;
  const put = (q) => { const w = settle(f, q, 0, 4), g = grad(f, ...w, 1); out.pos.push(w[0] + g[0] * lift, w[1] + g[1] * lift, w[2] + g[2] * lift); out.nor.push(g[0], g[1], g[2]); };
  put(c);
  for (let r = 1; r <= RINGS; r++) for (let j = 0; j < SEG; j++) { const t = (j / SEG) * Math.PI * 2, wob = 1 + 0.05 * Math.sin(3 * t + turn * 5), a = (Math.cos(t) * rx * r * wob) / RINGS, b = (Math.sin(t) * ry * r * wob) / RINGS; put(c.map((q, i) => q + u[i] * a + v[i] * b)); }
  for (let j = 0; j < SEG; j++) { const k = (j + 1) % SEG; out.idx.push(base, base + 1 + j, base + 1 + k); for (let r = 0; r < RINGS - 1; r++) { const a = base + 1 + r * SEG; out.idx.push(a + j, a + SEG + j, a + k, a + k, a + SEG + j, a + SEG + k); } }
}
const spline = (P, n) => { const out = [], g = (i) => P[Math.max(0, Math.min(P.length - 1, i))]; for (let i = 0; i < P.length - 1; i++) for (let s = 0; s < n; s++) { const t = s / n, a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2); out.push([0, 1, 2].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t))); } out.push(P[P.length - 1]); return out; };
/** an ink line drawn on the skin, thin at both ends like a pen stroke */
function stroke(out, f, path, r) {
  const P = spline(path, 6).map((q) => settle(f, q, 0, 6)), S = 7, base = out.pos.length / 3, L = P.length;
  P.forEach((q, i) => { const n = grad(f, ...q, 1).slice(0, 3), t = unit(P[Math.min(L - 1, i + 1)].map((v, k) => v - P[Math.max(0, i - 1)][k])), b = cross(t, n), w = r * (0.35 + 0.65 * Math.min(1, (4 * Math.min(i, L - 1 - i)) / L)); for (let j = 0; j < S; j++) { const a = (j / S) * Math.PI * 2, d = [0, 1, 2].map((k) => b[k] * Math.cos(a) + n[k] * Math.sin(a) * 0.7); out.pos.push(...q.map((v, k) => v + d[k] * w)); out.nor.push(...d); } });
  for (let i = 0; i < L - 1; i++) for (let j = 0; j < S; j++) { const a = base + i * S + j, b = base + i * S + ((j + 1) % S); out.idx.push(a, a + S, b, b, a + S, b + S); }
  for (const [ring, flip] of [[0, false], [L - 1, true]]) for (let j = 1; j < S - 1; j++) { const a = base + ring * S; if (flip) out.idx.push(a, a + j + 1, a + j); else out.idx.push(a, a + j, a + j + 1); }
}
/** the black ring round an eyeball, exactly where it comes out of his skin */
function rim(out, f, e, dir, w) {
  const u = unit(cross(Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], dir)), v = cross(dir, u), N = 56, S = 8, R = e.size[0] / 2, base = out.pos.length / 3, P = [];
  const on = (a, th) => e.at.map((c, i) => c + R * (dir[i] * Math.cos(th) + (u[i] * Math.cos(a) + v[i] * Math.sin(a)) * Math.sin(th)));
  if (f(...on(0, 0)) < 0) return; // buried
  for (let j = 0; j < N; j++) { const a = (j / N) * Math.PI * 2; let lo = 0, hi = 2.2; for (let th = 0.1; th < 2.2; th += 0.05) if (f(...on(a, th)) < 0) { hi = th; lo = th - 0.05; break; } for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (f(...on(a, m)) < 0) hi = m; else lo = m; } P.push(hi); }
  const Q = P.map((_, j) => on((j / N) * Math.PI * 2, (P[(j + N - 1) % N] + P[j] * 2 + P[(j + 1) % N]) / 4));
  Q.forEach((q, j) => { const t = unit(Q[(j + 1) % N].map((c, i) => c - Q[(j + N - 1) % N][i])), n = unit(q.map((c, i) => c - e.at[i])), b = cross(t, n); for (let k = 0; k < S; k++) { const a = (k / S) * Math.PI * 2, d = [0, 1, 2].map((i) => b[i] * Math.cos(a) + n[i] * Math.sin(a)); out.pos.push(...q.map((c, i) => c + d[i] * w)); out.nor.push(...d); } });
  for (let j = 0; j < N; j++) for (let k = 0; k < S; k++) { const a = base + j * S + k, b = base + j * S + ((k + 1) % S), c = base + ((j + 1) % N) * S + k, d = base + ((j + 1) % N) * S + ((k + 1) % S); out.idx.push(a, c, b, b, c, d); }
}
const lookDir = (P, e) => { const pu = P.find((p) => p.kind === 'eye' && /pupil/.test(names(p)) && Math.sign(p.at[0]) === Math.sign(e.at[0])); return pu ? unit(pu.at.map((v, i) => v - e.at[i])) : [0, 0, 1]; };
const done = (b) => ({ pos: Float32Array.from(b.pos), nor: Float32Array.from(b.nor), idx: Uint32Array.from(b.idx) });

/** the crease where a leg meets his body, as his sheet draws it: the line round the leg where the body's surface crosses it */
function crease(out, m, body, w) {
  const { pos, nor, idx } = m, D = new Float32Array(pos.length / 3), S = 5; for (let i = 0; i < D.length; i++) D[i] = body(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]) - 0.5;
  for (let t = 0; t < idx.length; t += 3) {
    const e = []; for (let j = 0; j < 3; j++) { const a = idx[t + j], b = idx[t + ((j + 1) % 3)]; if (D[a] < 0 !== D[b] < 0) { const u = D[a] / (D[a] - D[b]); e.push([0, 1, 2].map((k) => pos[a * 3 + k] + (pos[b * 3 + k] - pos[a * 3 + k]) * u), [0, 1, 2].map((k) => nor[a * 3 + k])); } }
    if (e.length !== 4 || (e[0][1] < 3 && e[2][1] < 3)) continue;
    const dir = unit(e[2].map((v, k) => v - e[0][k])), n = unit(e[1]), b = cross(dir, n), base = out.pos.length / 3;
    for (const [q, far] of [[e[0], -0.6], [e[2], 0.6]]) for (let k = 0; k < S; k++) { const a = (k / S) * Math.PI * 2, d = [0, 1, 2].map((i) => b[i] * Math.cos(a) + n[i] * Math.sin(a)); out.pos.push(...q.map((v, i) => v + d[i] * w + dir[i] * far)); out.nor.push(...d); }
    for (let k = 0; k < S; k++) { const l = (k + 1) % S; out.idx.push(base + k, base + S + k, base + l, base + l, base + S + k, base + S + l, base + k, base + l, base + S + k, base + l, base + S + l, base + S + k); }
  }
}
/** his parts sorted into the pieces he's made of */
export function sort(spec) {
  const P = outerParts(spec), color = (P.find((p) => p.id === 'belly') || P.find((p) => p.kind === 'shell'))?.color || '#57943d';
  const inked = (p) => p.kind === 'shell' && DARK.test(names(p)) && !/arm|leg/.test(p.id), green = (p) => p.kind === 'shell' && !inked(p);
  const G = Object.fromEntries(GROUPS.map((g) => [g, []])), lines = [], dots = [], extras = [];
  for (const p of P) { if (inked(p)) (p.shape === 'tube' ? lines : dots).push(p); else if (green(p)) { if (p.color.toLowerCase() === color.toLowerCase()) G[groupOf(p)].push(p); else extras.push(p); } }
  const F = {}, sec = bodySections({ parts: P });
  for (const g of GROUPS) if (G[g].length) F[g] = groupField(G[g], g === 'torso', sec);
  const spots = P.filter((p) => p.spots).flatMap((p) => spotPoints({ ...p, rot: p.rot || [0, 0, 0] })), spotColor = P.find((p) => p.spots)?.spots.color || '#5a3d1e';
  const bySpot = Object.fromEntries(GROUPS.map((g) => [g, []]));
  for (const s of spots) { let best = null, bd = 1e9; for (const g of GROUPS) if (F[g]) { const d = Math.abs(F[g].f(...s.at)); if (d < bd - 0.01) { bd = d; best = g; } } if (best) bySpot[best].push(s); }
  return { P, G, F, lines, dots, extras, spots: bySpot, color, spotColor };
}
const hash = (a) => { const s = Math.sin(a[0] * 12.9898 + a[1] * 78.233 + a[2] * 37.719) * 43758.5453; return s - Math.floor(s); };
const cache = new Map();
/** the whole outside: { torso, arm_l, arm_r, leg_l, leg_r: { skin, spots, lines } } plus colours */
export function skinOf(spec, { cell = 7, limb = 4.2 } = {}) {
  const key = JSON.stringify([outerParts(spec), cell, limb]);
  if (cache.has(key)) return cache.get(key);
  const S = sort(spec), out = { groups: {}, color: S.color, spotColor: S.spotColor, extras: S.extras };
  for (const g of GROUPS) {
    const F = S.F[g]; if (!F) continue;
    const spots = bag(), lines = bag();
    for (const s of S.spots[g]) { const h = hash(s.at); patch(spots, F.f, s.at, s.d / 2, (s.d / 2) * (0.84 + 0.12 * h), h * 6, 0.45); }
    if (g === 'torso') {
      for (const p of S.lines) stroke(lines, F.f, p.path.map((q) => q.map((v, i) => v + p.at[i])), p.size[0] / 2);
      for (const e of S.P.filter((p) => p.kind === 'eye' && !/pupil/.test(names(p)))) rim(lines, F.f, e, lookDir(S.P, e), 2.4);
      for (const p of S.dots) patch(lines, F.f, p.at, p.size[0] / 2, (p.size[1] ?? p.size[0]) / 2, 0, 0.5);
    }
    const skin = meshField(F.f, F.box, g === 'torso' ? cell : limb);
    if (g.startsWith('leg') && S.F.torso) crease(lines, skin, S.F.torso.f, 1.15);
    out.groups[g] = { skin, spots: done(spots), lines: done(lines) };
  }
  if (cache.size > 6) cache.delete(cache.keys().next().value);
  cache.set(key, out);
  return out;
}

// ---------- the shells a printer makes ----------
export const PRINT = { wall: 3, gap: 0.3, groove: 1.1, dimple: 0.5, pin: 1.6, boss: 5, minLimb: 9, bed: BED_MM };
/** where the body is cut in two: its widest point, so both halves stand on the cut and lean inwards all the way up */
export function cutAt(spec) { const s = bodySections(spec); if (!s) return 115; let best = s[0], b = 0; for (let y = s[0][0]; y < s[s.length - 1][0] * 0.6; y += 1) { const [w, d] = loftAt(s, y); if (w * d > b) { b = w * d; best = y; } } return Math.round(best); }
/** every printed piece as a field: { id, name, f, box, color, count, flip } (flip: printed upside down) */
export function printPieces(spec) {
  const S = sort(spec), { wall: W, gap, groove, dimple, pin, boss } = PRINT, T = S.F.torso, cut = cutAt(spec), out = [];
  if (!T) return out;
  const eyes = S.P.filter((p) => p.kind === 'eye' && !/pupil/.test(names(p))), ball = (e, r) => (x, y, z) => Math.hypot(x - e.at[0], y - e.at[1], z - e.at[2]) - r;
  const marks = [...S.lines.map((p) => { const P = spline(p.path.map((q) => q.map((v, i) => v + p.at[i])), 3).map((q) => settle(T.f, q, 0, 6)), r = p.size[0] / 2, lo = [0, 1, 2].map((i) => Math.min(...P.map((q) => q[i])) - 9), hi = [0, 1, 2].map((i) => Math.max(...P.map((q) => q[i])) + 9); return (x, y, z) => { if (x < lo[0] || y < lo[1] || z < lo[2] || x > hi[0] || y > hi[1] || z > hi[2]) return 9; let m = 9; const q = [x, y, z]; for (let i = 0; i < P.length - 1; i++) m = Math.min(m, segD(q, P[i], P[i + 1])); return m - Math.max(r, 1.3); }; }),
    ...S.dots.map((p) => { const c = settle(T.f, p.at, 0, 6); return (x, y, z) => Math.hypot(x - c[0], y - c[1], z - c[2]) - p.size[0] / 2; })];
  // mouth and creases are pressed in as grooves and each spot as a shallow dimple, so there's an edge to paint up to
  const dimples = (list, f) => { const C = list.map((s) => [...settle(f, s.at, 0, 6), s.d / 2]); return (x, y, z) => { let h = 0; for (const c of C) { const dx = x - c[0], dy = y - c[1], dz = z - c[2]; if (Math.abs(dx) > c[3] + 2 || Math.abs(dy) > c[3] + 2 || Math.abs(dz) > c[3] + 2) continue; h = Math.max(h, Math.min(1, Math.max(0, c[3] + 0.8 - Math.hypot(dx, dy, dz)) / 1.6)); } return h * dimple; }; };
  const dT = dimples(S.spots.torso, T.f);
  const outside = (x, y, z) => { const t = T.f(x, y, z); if (t < -W - 4 || t > 6) return t; let d = t + dT(x, y, z); let h = 0; for (const m of marks) h = Math.max(h, Math.min(1, Math.max(0, (0.9 - m(x, y, z)) / 1.8))); return d + h * h * (3 - 2 * h) * groove; };
  const eyeR = (e) => e.size[0] / 2;
  // six bosses round the inside of the cut, with a hole for a 3 mm pin or screw in each half
  const posts = []; for (let i = 0; i < 6; i++) { const a = ((i + 0.5) / 6) * Math.PI * 2, u = [Math.cos(a), Math.sin(a)]; let r = 300; while (r > 5 && T.f(u[0] * r, cut, u[1] * r) > -(W + boss - 2.2)) r -= 0.5; posts.push([u[0] * r, u[1] * r]); }
  const shell = (x, y, z) => {
    const t = T.f(x, y, z), o = outside(x, y, z); let depth = t;
    if (t < 0 && t > -W * 3) depth = t / Math.max(1, grad(T.f, x, y, z, 0.6)[3]); // the wall measured square to the surface, so it's never thinner than it says
    let d = Math.max(o, -(depth + W));
    const dy = Math.abs(y - cut);
    if (dy < 24) for (const p of posts) { const rr = Math.hypot(x - p[0], z - p[1]); d = Math.min(d, Math.max(rr - boss, dy - 14, t + 1)); d = Math.max(d, Math.min(rr < pin + 4 ? pin - rr : -4, 12 - dy)); }
    // a socket round each eyeball: the eyes print on their own, in yellow, and push in
    for (const e of eyes) { const b = ball(e, 0)(x, y, z), R = eyeR(e) + gap; d = Math.min(d, Math.max(b - (R + W), t)); d = Math.max(d, R + 1.4 * Math.max(0, Math.min(1, (t + 2.4) / 2)) - b); } // the rim is eased open, so it isn't a knife edge
    return d;
  };
  const tb = T.box;
  out.push({ id: 'body-lower', name: 'body, lower half', color: S.color, count: 1, flip: true, f: (x, y, z) => Math.max(shell(x, y, z), y - cut), box: { lo: tb.lo, hi: [tb.hi[0], cut + 6, tb.hi[2]] } });
  out.push({ id: 'body-upper', name: 'body, upper half and head', color: S.color, count: 1, f: (x, y, z) => Math.max(shell(x, y, z), cut - y), box: { lo: [tb.lo[0], cut - 6, tb.lo[2]], hi: tb.hi } });
  for (const g of GROUPS.slice(1)) {
    const F = S.F[g]; if (!F) continue; const dm = dimples(S.spots[g], F.f), leg = g.startsWith('leg');
    // trimmed to the body it sits against, and flat under the foot
    const solid = (x, y, z) => Math.max(F.f(x, y, z), gap - T.f(x, y, z), leg ? -y : -1e9);
    out.push({ id: g.replace('_l', '-left').replace('_r', '-right'), name: `${g.endsWith('l') ? 'left' : 'right'} ${leg ? 'leg and foot' : 'arm and hand'}`, color: S.color, count: 1, f: (x, y, z) => { const s = solid(x, y, z); if (s > 6 || s < -W - 6) return s < 0 ? -(s + W) : s; return Math.max(s + dm(x, y, z), -(s + W)); }, box: F.box });
  }
  for (const e of eyes.slice(0, 1)) {
    const pu = S.P.find((p) => p.kind === 'eye' && /pupil/.test(names(p)) && Math.sign(p.at[0]) === Math.sign(e.at[0])), dir = pu ? unit(pu.at.map((v, i) => v - e.at[i])) : [0, 0, 1], R = eyeR(e), pr = pu ? pu.size[0] / 2 : R * 0.4, ph = pu ? pu.size[1] / 2 : pr;
    const c = [0, R * 0.8, 0]; // sits on a flat at the back, pupil on top
    out.push({ id: 'eye', name: 'eye (print two)', color: e.color, count: eyes.length, box: { lo: [-R - 4, -4, -R - 4], hi: [R + 4, R * 1.8 + 4, R + 4] }, f: (x, y, z) => { const b = Math.hypot(x, y - c[1], z) - R, m = Math.hypot(x / pr, z / ph); return Math.max(b + (y > c[1] ? 0.7 * Math.min(1, Math.max(0, (1.08 - m) * 6)) : 0), -y); }, dir });
  }
  return out.map((p) => ({ ...p, cut }));
}
/** drop flecks: bits smaller than half a cubic centimetre that aren't joined to the piece */
function clean({ pos, idx }) {
  const n = pos.length / 3, up = new Int32Array(n).map((_, i) => i), root = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  for (let i = 0; i < idx.length; i += 3) { up[root(idx[i])] = root(idx[i + 1]); up[root(idx[i + 1])] = root(idx[i + 2]); }
  const vol = new Map(); for (let i = 0; i < idx.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => idx[i + k] * 3), r = root(idx[i]); vol.set(r, (vol.get(r) || 0) + (pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c])) / 6); }
  const out = []; for (let i = 0; i < idx.length; i += 3) if (Math.abs(vol.get(root(idx[i]))) > 500) out.push(idx[i], idx[i + 1], idx[i + 2]);
  const at = new Int32Array(n).fill(-1), P = []; const I = Uint32Array.from(out, (v) => { if (at[v] < 0) { at[v] = P.length / 3; P.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); } return at[v]; });
  return { pos: Float32Array.from(P), idx: I };
}
/** edges that aren't shared by exactly two triangles: a sealed solid has none */
export function openEdges({ idx }) { const K = new Float64Array(idx.length); for (let t = 0, o = 0; t < idx.length; t += 3) for (let j = 0; j < 3; j++) { const a = idx[t + j], b = idx[t + ((j + 1) % 3)]; K[o++] = a < b ? a * 2097152 + b : b * 2097152 + a; } K.sort(); let bad = 0; for (let i = 0; i < K.length;) { let j = i; while (j < K.length && K[j] === K[i]) j++; if (j - i !== 2) bad++; i = j; } return bad; }
/** where two folds share one edge (four triangles on it), give each fold its own: the solid stays sealed and slicers read it cleanly */
function unpinch({ pos, idx }) {
  const at = new Map(), K = (a, b) => (a < b ? a * 2097152 + b : b * 2097152 + a);
  for (let i = 0; i < idx.length; i++) { const t = i - (i % 3), k = K(idx[i], idx[t + ((i + 1) % 3)]); at.set(k, (at.get(k) || 0) + 1); }
  const bad = new Set([...at].filter(([, n]) => n === 4).map(([k]) => k)); if (!bad.size) return { pos, idx };
  let T = []; for (let i = 0; i < idx.length; i += 3) T.push([idx[i], idx[i + 1], idx[i + 2]]);
  const P = Array.from(pos), pt = (v) => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
  for (const k of bad) {
    const on = []; T.forEach((t, i) => { for (let j = 0; j < 3; j++) if (K(t[j], t[(j + 1) % 3]) === k) on.push({ i, a: t[j], b: t[(j + 1) % 3], c: t[(j + 2) % 3] }); });
    if (on.length !== 4) continue;
    const go = on.filter((f) => f.a === on[0].a), back = on.filter((f) => f.a !== on[0].a); if (go.length !== 2) continue;
    const far = (f, g) => Math.hypot(...pt(f.c).map((v, q) => v - pt(g.c)[q])), swap = far(go[0], back[0]) + far(go[1], back[1]) > far(go[0], back[1]) + far(go[1], back[0]);
    const mid = pt(on[0].a).map((v, q) => (v + pt(on[0].b)[q]) / 2), drop = new Set(on.map((f) => f.i)), add = [];
    for (const pair of [[go[0], back[swap ? 1 : 0]], [go[1], back[swap ? 0 : 1]]]) { const to = mid.map((v, q) => v + ((pt(pair[0].c)[q] + pt(pair[1].c)[q]) / 2 - v) * 0.05), id = P.length / 3; P.push(...to); for (const f of pair) add.push([f.a, id, f.c], [id, f.b, f.c]); }
    T = T.filter((_, i) => !drop.has(i)).concat(add);
  }
  return { pos: Float32Array.from(P), idx: Uint32Array.from(T.flat()) };
}
/** one piece as triangles, standing the way it goes on the printer (z up, on the bed at 0) */
export function pieceMesh(p, cell = 1.6) {
  const m = unpinch(clean(meshField(p.f, p.box, cell, { snap: false }))), open = openEdges(m);
  const pos = m.pos, idx = m.idx; let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < pos.length; i += 3) { const [x, y, z] = [pos[i], pos[i + 1], pos[i + 2]]; const q = p.flip ? [x, z, -y] : [x, -z, y]; pos[i] = q[0]; pos[i + 1] = q[1]; pos[i + 2] = q[2]; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); } }
  const mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]]; for (let i = 0; i < pos.length; i++) pos[i] -= mid[i % 3];
  return { pos, idx, open, size: hi.map((v, k) => +(v - lo[k]).toFixed(1)) };
}
/** binary STL */
export function stl(m) {
  const n = m.idx.length / 3, b = new ArrayBuffer(84 + n * 50), d = new DataView(b); d.setUint32(80, n, true);
  for (let i = 0, o = 84; i < n; i++, o += 50) { const T = [0, 1, 2].map((k) => { const a = m.idx[i * 3 + k] * 3; return [m.pos[a], m.pos[a + 1], m.pos[a + 2]]; }), N = unit(cross(T[1].map((v, k) => v - T[0][k]), T[2].map((v, k) => v - T[0][k]))); [N, ...T].forEach((q, a) => q.forEach((v, k) => d.setFloat32(o + a * 12 + k * 4, v, true))); }
  return new Uint8Array(b);
}
/** can the outside be printed? quick checks on the shape itself, for his design sessions and for approving a shape */
const pcache = new Map();
export function printChecks(spec) {
  const key = JSON.stringify(outerParts(spec)); if (pcache.has(key)) return pcache.get(key);
  const out = [], add = (level, text) => out.push({ level, text }), S = sort(spec);
  if (!S.F.torso) return [{ level: 'fail', text: 'there is no body to print' }];
  const cut = cutAt(spec), K = skinOf(spec, { cell: 9, limb: 5 }), dims = (m, keep = () => true) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < m.pos.length; i += 3) if (keep(m.pos[i + 1])) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], m.pos[i + k]); hi[k] = Math.max(hi[k], m.pos[i + k]); } return hi.map((v, k) => Math.round(v - lo[k])); };
  const T = K.groups.torso.skin, pcs = [['lower body', dims(T, (y) => y <= cut)], ['upper body', dims(T, (y) => y >= cut)], ...GROUPS.slice(1).filter((g) => K.groups[g]).map((g) => [g.replace('_l', ' left').replace('_r', ' right'), dims(K.groups[g].skin)])];
  const big = pcs.filter(([, d]) => d.some((v) => v > PRINT.bed));
  if (big.length) add('fail', `${big.map(([n, d]) => `the ${n} shell is ${d.join(' x ')} mm`).join('; ')}: bigger than a ${PRINT.bed} mm printer bed`); else add('ok', `every shell piece fits a ${PRINT.bed} mm printer bed (biggest: ${pcs.sort((a, b) => Math.max(...b[1]) - Math.max(...a[1]))[0][1].join(' x ')} mm)`);
  // the body leaning out over its cut by more than 45 degrees needs support material on the side everyone sees
  let hang = 0, all = 0; for (let i = 0; i < T.pos.length; i += 3) { const y = T.pos[i + 1]; all++; if ((y > cut + 4 && T.nor[i + 1] < -0.71) || (y < cut - 4 && T.nor[i + 1] > 0.71)) hang++; }
  const pc = Math.round((100 * hang) / all); add(pc > 6 ? 'fail' : pc > 2 ? 'warn' : 'ok', `${pc}% of the body shell hangs over at more than 45° when printed on its cut (under 2% is clean)`);
  const thin = GROUPS.slice(1).flatMap((g) => S.G[g]).filter((p) => (p.shape === 'tube' ? p.size[0] : Math.min(...p.size)) < PRINT.minLimb);
  if (thin.length) add('fail', `${thin.map((p) => p.name).slice(0, 4).join(', ')} ${thin.length > 1 ? 'are' : 'is'} under ${PRINT.minLimb} mm thick and would snap off`); else add('ok', `fingers and toes are at least ${PRINT.minLimb} mm thick`);
  const up = ['leg_l', 'leg_r'].flatMap((g) => S.G[g]).filter((p) => /toe|foot/.test(names(p))).map((p) => { const b = boxOf([p]); return [p, b.lo[1] + 8]; }).filter(([, y]) => y > 5);
  if (up.length) add('fail', `${up.map(([p]) => p.name).slice(0, 4).join(', ')} ${up.length > 1 ? 'float' : 'floats'} ${Math.round(Math.max(...up.map(([, y]) => y)))} mm off the floor: a leg, its lower leg, foot and toes move together`);
  const loose = GROUPS.flatMap((g) => S.G[g].filter((p) => S.G[g].length > 1 && !S.G[g].some((q) => q !== p && touches(p, q))));
  if (loose.length) add('fail', `${loose.map((p) => p.name).slice(0, 4).join(', ')} ${loose.length > 1 ? "don't" : "doesn't"} touch the piece ${loose.length > 1 ? 'they belong' : 'it belongs'} to, so ${loose.length > 1 ? 'they' : 'it'} would print as loose bits`);
  for (const g of GROUPS.slice(1)) { const m = K.groups[g]?.skin; if (!m) continue; let hit = false; for (let i = 0; i < m.pos.length && !hit; i += 3) hit = S.F.torso.f(m.pos[i], m.pos[i + 1], m.pos[i + 2]) < 1; if (!hit) add('fail', `the ${g.replace('_l', ' on his left').replace('_r', ' on his right')} doesn't touch his body`); }
  if (pcache.size > 8) pcache.clear(); pcache.set(key, out); return out;
}
function touches(a, b) { const f = partField(a), g = partField(b), A = boxOf([a]), n = 9; for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) for (let k = 0; k <= n; k++) { const q = [i, j, k].map((t, c) => A.lo[c] + ((A.hi[c] - A.lo[c]) * t) / n), x = settle(f, q, 0, 2); if (Math.abs(f(...x)) < 2 && g(...x) < 2) return true; } return false; }
