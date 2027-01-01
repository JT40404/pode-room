// crumbs: a picture in 85 pieces. any few of them give the whole picture back, soft. more give it sharper. enough of them, any ones, give
// it back exactly, down to the last bit. fourier does both halves of the work:
//  - the picture: a soft version is kept as waves (16 x 16 cosine transforms), in three layers from big shapes to fine detail. the exact
//    pixels are then coded as what the waves and the neighbouring pixels didn't already say
//  - the pieces: every byte position across the pieces is a list of 85 numbers in a field of 256, and only lists whose (finite field)
//    fourier spectrum is empty at the top are used. that is a reed-solomon code: lose some numbers and the rest pin them down
// each layer gets its own amount of cover, so the soft picture needs 4 pieces, and the exact one nearly all of them (you choose how many
// may go missing). no library, no dom: the same file runs in the page and in the tests.
export const PIECES = 85, NEED = [4, 9, 21]; const MAGIC = [0x70, 0x6f, 0x64, 0x65, 0x85], BLOCK = 16, SIDE = 1024;
/* ---------------- numbers in, bits out: a range coder whose guesses learn as they go ---------------- */
class Enc { constructor() { this.b = new Uint8Array(1 << 16); this.n = 0; this.low = 0; this.r = 0xffffffff; this.c = 0; this.cs = 1; }
  put(v) { if (this.n === this.b.length) { const q = new Uint8Array(this.n * 2); q.set(this.b); this.b = q; } this.b[this.n++] = v; }
  shift() { if (this.low < 0xff000000 || this.low >= 0x100000000) { const carry = this.low >= 0x100000000 ? 1 : 0; let c = this.c; do { this.put((c + carry) & 255); c = 255; } while (--this.cs); this.c = Math.floor(this.low / 0x1000000) & 255; } this.cs++; this.low = (this.low % 0x1000000) * 256; }
  bit(P, i, v) { const a = P[i], f = a >>> 16, s = a & 0xffff, p = ((f + s) >>> 6) * 32 + 16, k = Math.floor((this.r >>> 16) * p); if (v) { this.r = k; P[i] = ((f + ((65535 - f) >> 4)) << 16 | (s + ((65535 - s) >> 7))) >>> 0; } else { this.low += k; this.r = (this.r - k) >>> 0; P[i] = ((f - (f >> 4)) << 16 | (s - (s >> 7))) >>> 0; } while (this.r < 0x1000000) { this.r = (this.r << 8) >>> 0; this.shift(); } return v; }
  raw(v) { this.r >>>= 1; if (v) this.low += this.r; while (this.r < 0x1000000) { this.r = (this.r << 8) >>> 0; this.shift(); } return v; }
  end() { for (let i = 0; i < 5; i++) this.shift(); return this.b.slice(1, this.n); } }
class Dec { constructor(b) { this.b = b; this.n = 0; this.r = 0xffffffff; this.v = 0; for (let i = 0; i < 4; i++) this.v = (this.v * 256 + this.next()) >>> 0; }
  next() { return this.n < this.b.length ? this.b[this.n++] : 0; }
  bit(P, i) { const a = P[i], f = a >>> 16, s = a & 0xffff, p = ((f + s) >>> 6) * 32 + 16, k = Math.floor((this.r >>> 16) * p); let v; if (this.v < k) { v = 1; this.r = k; P[i] = ((f + ((65535 - f) >> 4)) << 16 | (s + ((65535 - s) >> 7))) >>> 0; } else { v = 0; this.v = (this.v - k) >>> 0; this.r = (this.r - k) >>> 0; P[i] = ((f - (f >> 4)) << 16 | (s - (s >> 7))) >>> 0; } while (this.r < 0x1000000) { this.r = (this.r << 8) >>> 0; this.v = (this.v << 8 | this.next()) >>> 0; } return v; }
  raw() { this.r >>>= 1; let v = 0; if (this.v >= this.r) { this.v = (this.v - this.r) >>> 0; v = 1; } while (this.r < 0x1000000) { this.r = (this.r << 8) >>> 0; this.v = (this.v << 8 | this.next()) >>> 0; } return v; } }
const model = (n) => new Uint32Array(n).fill(0x80008000), CTX = 52;
/** a signed number, from how big the ones around it were. c: start of its 52 guesses */
function num(Q, P, c, sg, v) {
  const en = v !== undefined; let m = en ? Math.abs(v) : 0, n = en ? 32 - Math.clz32(m) : 0, i = 0; while (i < 15 && Q.bit(P, c + i, en ? +(n > i) : 0)) i++; n = i; if (!n) return 0;
  if (!en) m = 1; if (n > 1) { let k = n - 2, pre = 1; for (let d = 0; k >= 0; k--, d++) { const b = en ? m >> k & 1 : 0, g = d < 2 ? Q.bit(P, c + 16 + (n > 10 ? 10 : n) * 3 - 3 + (d ? 1 + (pre & 1) : 0), b) : Q.raw(b); pre = pre * 2 + g; if (!en) m = m * 2 + g; } }
  const neg = Q.bit(P, c + 48 + sg, en ? +(v < 0) : 0); return neg ? -m : m;
}
/* ---------------- the waves ---------------- */
const COS = (() => { const t = new Int32Array(256); for (let u = 0; u < 16; u++) for (let x = 0; x < 16; x++) t[u * 16 + x] = Math.round(Math.cos((2 * x + 1) * u * Math.PI / 32) * (u ? Math.SQRT1_2 / 2 : 0.25) * 4096 ); return t; })();
const ZIG = (() => { const a = []; for (let s = 0; s < 31; s++) for (let u = 0; u <= s; u++) if (u < 16 && s - u < 16) a.push(s & 1 ? [u, s - u] : [s - u, u]); return a.map(([x, y]) => y * 16 + x); })(), CUT = [0, 1, 10, 256];
const stepOf = (k, c) => { const z = ZIG[k], f = (z & 15) + (z >> 4); return k ? Math.round((c ? 20 : 12) * (1 + f * (c ? 0.22 : 0.16))) : (c ? 20 : 16); };
const STEP = [0, 1].map((c) => Int32Array.from({ length: 256 }, (_, k) => stepOf(k, c)));
function planesOf(rgba, w, h, bw, bh) { // the soft version: averaged down, light and two colours, colours at half size
  const sum = [0, 1, 2].map(() => new Float64Array(bw * bh)), cnt = new Uint32Array(bw * bh); for (let y = 0; y < h; y++) { const by = Math.floor(y * bh / h); for (let x = 0; x < w; x++) { const j = by * bw + Math.floor(x * bw / w), i = (y * w + x) * 4; sum[0][j] += rgba[i]; sum[1][j] += rgba[i + 1]; sum[2][j] += rgba[i + 2]; cnt[j]++; } }
  const cw = (bw + 1) >> 1, ch = (bh + 1) >> 1, Y = new Float32Array(bw * bh), A = new Float32Array(cw * ch), B = new Float32Array(cw * ch), n = new Uint8Array(cw * ch);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const j = y * bw + x, c = cnt[j] || 1, r = sum[0][j] / c, g = sum[1][j] / c, b = sum[2][j] / c, k = (y >> 1) * cw + (x >> 1); Y[j] = r * 0.25 + g * 0.5 + b * 0.25 - 128; A[k] += r / 2 - b / 2; B[k] += g / 2 - r * 0.25 - b * 0.25; n[k]++; }
  for (let k = 0; k < n.length; k++) { A[k] /= n[k]; B[k] /= n[k]; } return [[Y, bw, bh], [A, cw, ch], [B, cw, ch]];
}
function waves([p, w, h], c) { const nx = Math.ceil(w / 16), ny = Math.ceil(h / 16), out = new Int16Array(nx * ny * 256), t = new Float32Array(256), S = STEP[c ? 1 : 0];
  for (let by = 0; by < ny; by++) for (let bx = 0; bx < nx; bx++) { for (let y = 0; y < 16; y++) { const r = Math.min(h - 1, by * 16 + y) * w; for (let u = 0; u < 16; u++) { let s = 0; for (let x = 0; x < 16; x++) s += p[r + Math.min(w - 1, bx * 16 + x)] * COS[u * 16 + x]; t[y * 16 + u] = s / 4096; } }
    const o = (by * nx + bx) * 256; for (let k = 0; k < 256; k++) { const z = ZIG[k], u = z & 15, v = z >> 4; let s = 0; for (let y = 0; y < 16; y++) s += t[y * 16 + u] * COS[v * 16 + y]; s /= 4096 * S[k]; out[o + k] = k ? Math.trunc(s + (s > 0 ? 0.38 : -0.38)) : Math.round(s); } }
  return out; }
/** back to whole-number pixels (4 bits up), the same on every machine. upto: how many layers there are */
function unwaves(q, w, h, c, upto) { const nx = Math.ceil(w / 16), ny = Math.ceil(h / 16), out = new Int16Array(w * h), t = new Int32Array(256), S = STEP[c ? 1 : 0], top = CUT[upto], z = new Int32Array(256);
  if (upto === 1) { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const fx = x * 2 + 1 - 16, fy = y * 2 + 1 - 16, x0 = Math.floor(fx / 32), y0 = Math.floor(fy / 32), ax = fx - x0 * 32, ay = fy - y0 * 32, g = (X, Y) => q[(Math.min(ny - 1, Math.max(0, Y)) * nx + Math.min(nx - 1, Math.max(0, X))) * 256]; out[y * w + x] = ((g(x0, y0) * (32 - ax) + g(x0 + 1, y0) * ax) * (32 - ay) + (g(x0, y0 + 1) * (32 - ax) + g(x0 + 1, y0 + 1) * ax) * ay) * S[0] >> 10; } return out; } // only the averages: blended, so there are no squares
  for (let by = 0; by < ny; by++) for (let bx = 0; bx < nx; bx++) { const o = (by * nx + bx) * 256; z.fill(0); let mv = 0; for (let k = 0; k < top; k++) { const v = q[o + k]; if (v) { z[ZIG[k]] = v * S[k]; if (ZIG[k] >> 4 > mv) mv = ZIG[k] >> 4; } }
    for (let v = 0; v <= mv; v++) for (let x = 0; x < 16; x++) { let s = 0; for (let u = 0; u < 16; u++) { const a = z[v * 16 + u]; if (a) s += a * COS[u * 16 + x]; } t[v * 16 + x] = (s + 32) >> 6; }
    for (let y = 0; y < 16 && by * 16 + y < h; y++) for (let x = 0; x < 16 && bx * 16 + x < w; x++) { let s = 0; for (let v = 0; v <= mv; v++) s += t[v * 16 + x] * COS[v * 16 + y]; out[(by * 16 + y) * w + bx * 16 + x] = (s + 8192) >> 14; } }
  return out; }
function layer(Q, q, nx, ny, c, l) { const en = Q instanceof Enc, P = model(CTX * 400), a = CUT[l], z = CUT[l + 1], lst = model(64 * 9);
  for (let by = 0; by < ny; by++) for (let bx = 0; bx < nx; bx++) { const o = (by * nx + bx) * 256, L = bx ? o - 256 : -1, U = by ? o - nx * 256 : -1;
    if (!l) { const W = L >= 0 ? q[L] : U >= 0 ? q[U] : 0, N = U >= 0 ? q[U] : W, D = L >= 0 && U >= 0 ? q[U - 256] : N, p = D >= Math.max(W, N) ? Math.min(W, N) : D <= Math.min(W, N) ? Math.max(W, N) : W + N - D, e = Math.min(11, 32 - Math.clz32(Math.abs(W - D) + Math.abs(N - D))); q[o] = p + num(Q, P, CTX * e, 0, en ? q[o] - p : undefined); continue; }
    // how far this block goes, then each wave, from the same wave next door and the ones just before it
    let last = a; if (en) for (let k = a; k < z; k++) if (q[o + k]) last = k + 1; let near = 0; for (const s of [L, U]) if (s >= 0) for (let k = a; k < Math.min(z, a + 40); k++) if (q[s + k]) near++; const nc = Math.min(8, near >> 1) * 64; let lo = 0, hi = 32 - Math.clz32(last - a), i = 0; while (i < 8 && Q.bit(lst, nc + i, en ? +(hi > i) : 0)) i++; hi = i; lo = hi ? 1 : 0; for (let k = hi - 2; k >= 0; k--) lo = lo * 2 + (k === hi - 2 ? Q.bit(lst, nc + 16 + hi, en ? last - a >> k & 1 : 0) : Q.raw(en ? last - a >> k & 1 : 0)); last = a + lo;
    let run = 0; for (let k = a; k < last; k++) { const g = (L >= 0 ? Math.abs(q[L + k]) : 0) + (U >= 0 ? Math.abs(q[U + k]) : 0), e = Math.min(4, g) + 5 * Math.min(5, run), b = k < 4 ? k : k < 10 ? 4 : k < 28 ? 5 : k < 64 ? 6 : 7; const v = num(Q, P, CTX * (30 * b + e), 0, en ? q[o + k] : undefined); q[o + k] = v; run = (run + Math.abs(v) * 2 + 1) >> 1; } } }
/** the soft picture at full size, as light and two colours, whole numbers */
function soften(S, w, h, rgbOut) { const [Y, A, B] = S.p, { bw, bh } = S, cw = (bw + 1) >> 1, ch = (bh + 1) >> 1, row = [0, 1, 2].map(() => new Int32Array(w));
  const line = (p, pw, ph, y, out) => { const fy = Math.floor(((2 * y + 1) * ph * 32) / h) - 32, y0 = Math.max(0, fy >> 6), ay = fy < 0 ? 0 : fy & 63, y1 = Math.min(ph - 1, y0 + 1); for (let x = 0; x < w; x++) { const fx = Math.floor(((2 * x + 1) * pw * 32) / w) - 32, x0 = Math.max(0, fx >> 6), ax = fx < 0 ? 0 : fx & 63, x1 = Math.min(pw - 1, x0 + 1); out[x] = ((p[y0 * pw + x0] * (64 - ax) + p[y0 * pw + x1] * ax) * (64 - ay) + (p[y1 * pw + x0] * (64 - ax) + p[y1 * pw + x1] * ax) * ay) >> 12; } };
  return (y) => { line(Y, bw, bh, y, row[0]); line(A, cw, ch, y, row[1]); line(B, cw, ch, y, row[2]); if (rgbOut) for (let x = 0, i = y * w * 4; x < w; x++, i += 4) { const l = row[0][x] + 128 * 16, a = row[1][x], b = row[2][x], t = l - b; rgbOut[i] = (t + a + 8) >> 4; rgbOut[i + 1] = (l + b + 8) >> 4; rgbOut[i + 2] = (t - a + 8) >> 4; rgbOut[i + 3] = 255; } return row; }; }
/* ---------------- the exact pixels ---------------- */
const INV = (() => { const t = new Int32Array(4096); for (let i = 0; i < 4096; i++) t[i] = Math.min(65536, Math.floor(65536 * 16 / ((i + 2) * (i + 2)))) + 1; return t; })();
function pixels(Q, rgba, w, h, soft, tick) {
  const en = Q instanceof Enc, K = 6, P = model(CTX * 3 * 24), W2 = w + 4; const ch = [0, 1, 2].map(() => ({ v: [0, 1, 2].map(() => new Int32Array(W2)), e: [0, 1].map(() => new Int32Array(W2)), pe: Array.from({ length: K }, () => [new Int32Array(W2), new Int32Array(W2)]), bs: new Int32Array(24 * 8), bn: new Int32Array(24 * 8).fill(1), sp: new Int32Array(W2) })), cur = [0, 0, 0], pr = new Int32Array(K);
  for (let y = 0; y < h; y++) { const s = soft(y); if (tick && !(y & 63)) tick(y / h);
    for (const C of ch) { C.v.unshift(C.v.pop()); C.e.reverse(); for (const p of C.pe) p.reverse(); }
    for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, X = x + 2; if (en) { const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2], o = r - b, t = b + (o >> 1), c = g - t; cur[1] = o; cur[2] = c; cur[0] = t + (c >> 1); } let eY = 0;
      for (let c = 0; c < 3; c++) { const C = ch[c], v0 = C.v[0], v1 = C.v[1], v2 = C.v[2], e0 = C.e[0], e1 = C.e[1], sp = C.sp; const first = !y; let N = v1[X], Wv = x ? v0[X - 1] : N; if (first) N = Wv; const NW = first ? Wv : x ? v1[X - 1] : N, NE = first ? N : x < w - 1 ? v1[X + 1] : N, NN = y > 1 ? v2[X] : N, WW = x > 1 ? v0[X - 2] : Wv;
        // the soft picture says what the light and colours should be about here (its colours are half scale)
        const b = c === 0 ? (s[0][x] >> 4) + 128 : c === 1 ? s[1][x] >> 3 : s[2][x] >> 3, bW = x ? sp[X - 1] : b, bN = first ? bW : C.bp ? C.bp[X] : b;
        pr[0] = N + Wv - NW; pr[1] = Wv + NE - N; pr[2] = (N + Wv) >> 1; pr[3] = b + (((Wv - bW) + (N - bN)) >> 1); pr[4] = N + ((N - NN + NE - NW) >> 2); pr[5] = Wv + ((Wv - WW + NE - NW) >> 2);
        let ws = 0, ps = 0, lo = pr[0], hi = pr[0]; for (let k = 0; k < K; k++) { const a = C.pe[k][0], u = C.pe[k][1], er = u[X] + u[X - 1] + u[X + 1] + a[X - 1] * 2, q = INV[er > 4095 ? 4095 : er]; ws += q; ps += q * pr[k]; if (pr[k] < lo) lo = pr[k]; if (pr[k] > hi) hi = pr[k]; }
        let p = Math.round(ps / ws); const eW = e0[X - 1], eN = e1[X], en_ = (eW < 0 ? -eW : eW) * 2 + (eN < 0 ? -eN : eN) * 2 + Math.abs(e1[X - 1]) + Math.abs(e1[X + 1]) + ((hi - lo) >> 1) + (c ? eY : 0); let q = 0; { const z = en_; q = z < 6 ? z : z < 8 ? 6 : z < 11 ? 7 : z < 15 ? 8 : z < 20 ? 9 : z < 27 ? 10 : z < 36 ? 11 : z < 48 ? 12 : z < 64 ? 13 : z < 86 ? 14 : z < 115 ? 15 : z < 155 ? 16 : z < 210 ? 17 : z < 300 ? 18 : z < 450 ? 19 : 20; }
        const bc = q * 8 + (N > p ? 1 : 0) + (Wv > p ? 2 : 0) + (b > p ? 4 : 0); p += Math.trunc(C.bs[bc] / C.bn[bc]);
        const mn = c ? -255 : 0, mx = 255; if (p < mn) p = mn; else if (p > mx) p = mx; const sg = (eW < 0 ? 1 : 0) + (eN < 0 ? 2 : 0), d = num(Q, P, CTX * (c * 24 + q), sg, en ? cur[c] - p : undefined), v = p + d; cur[c] = v; v0[X] = v; e0[X] = d; sp[X] = b; if (!c) eY = Math.abs(d); else eY += Math.abs(d);
        C.bs[bc] += d; if (++C.bn[bc] > 255) { C.bn[bc] >>= 1; C.bs[bc] >>= 1; } for (let k = 0; k < K; k++) C.pe[k][0][X] = Math.abs(pr[k] - v); }
      if (!en) { const t = cur[0] - (cur[2] >> 1), g = cur[2] + t, b = t - (cur[1] >> 1); rgba[i] = b + cur[1]; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = 255; } }
    for (const C of ch) { C.v[0][1] = C.v[0][2]; for (const p of C.pe) { p[0][1] = 0; p[0][w + 2] = 0; } C.e[0][1] = 0; C.e[0][w + 2] = 0; const t = C.bp || new Int32Array(W2); C.bp = C.sp; C.sp = t; } } }
/* ---------------- the pieces: numbers in a field of 256, and their fourier transform ---------------- */
const EXP = new Uint8Array(512), LOG = new Uint8Array(256); for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = x << 1 ^ (x & 128 ? 0x11d : 0); } const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0), inv = (a) => EXP[255 - LOG[a]], PT = Array.from({ length: PIECES }, (_, i) => EXP[i * 3]); // 85 steps round the circle bring you back to the start
/** from the pieces `have` (k of them) to piece `t`: the weights. the one list with an empty top spectrum that passes through them */
function weights(have, t) { const x = PT[t]; return have.map((a) => { let n = 1, d = 1; for (const b of have) if (b !== a) { n = mul(n, x ^ PT[b]); d = mul(d, PT[a] ^ PT[b]); } return mul(n, inv(d)); }); }
function blend(out, src, c) { if (!c) return; if (c === 1) { for (let i = 0; i < out.length; i++) out[i] ^= src[i]; return; } const T = new Uint8Array(256), l = LOG[c]; for (let i = 1; i < 256; i++) T[i] = EXP[LOG[i] + l]; for (let i = 0; i < out.length; i++) out[i] ^= T[src[i]]; }
function spread(data, k) { const n = Math.ceil(data.length / k), S = Array.from({ length: k }, (_, i) => { const s = new Uint8Array(n); s.set(data.subarray(i * n, (i + 1) * n)); return s; }), ids = S.map((_, i) => i); for (let t = k; t < PIECES; t++) { const W = weights(ids, t), o = new Uint8Array(n); W.forEach((c, i) => blend(o, S[i], c)); S.push(o); } return S; }
function gather(got, k, len) { const have = [...got.keys()].sort((a, b) => a - b).slice(0, k); if (have.length < k) return null; const n = Math.ceil(len / k), out = new Uint8Array(n * k); for (let i = 0; i < k; i++) { if (got.has(i)) { out.set(got.get(i), i * n); continue; } const W = weights(have, i), o = out.subarray(i * n, (i + 1) * n); W.forEach((c, j) => blend(o, got.get(have[j]), c)); } return out.subarray(0, len); }
const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ 0xedb88320 : c >>> 1; t[i] = c >>> 0; } return t; })(), crc = (b) => { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ c >>> 8; return ~c >>> 0; };
/* ---------------- all together ----------------
 * a piece: magic(5) crc32(4) then: id(4) number(1) kind(1) need of the exact part(1) w(3) h(3) length of each of the 4 parts(4 x 4), name(1 + n), the shares */
/** rgba: the pixels. file: the original file, kept instead of the pixels when that is smaller (then it comes back byte for byte). spare: the share of pieces that may go missing */
export function pack({ w, h, rgba, file = null, name = '', spare = 0.1, tick = null }) {
  const say = tick || (() => {}), k = Math.min(1, SIDE / Math.max(w, h)), bw = Math.max(1, Math.round(w * k)), bh = Math.max(1, Math.round(h * k)), pl = planesOf(rgba, w, h, bw, bh), qs = pl.map((p, c) => waves(p, c)), parts = []; say(0.1, 'waves');
  for (let l = 0; l < 3; l++) { const e = new Enc(); qs.forEach((q, c) => layer(e, q, Math.ceil(pl[c][1] / 16), Math.ceil(pl[c][2] / 16), c, l)); parts.push(e.end()); }
  const S = { bw, bh, p: qs.map((q, c) => unwaves(q, pl[c][1], pl[c][2], c, 3)) }; let clear = true; for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) { clear = false; break; }
  let px = null; if (clear || !file) { const e = new Enc(); pixels(e, rgba, w, h, soften(S, w, h), (t) => say(0.15 + t * 0.7, 'pixels')); px = e.end(); } const keep = !!file && (!px || file.length <= px.length); parts.push(keep ? file : px);
  const need = [...NEED, Math.max(NEED[2] + 1, Math.min(PIECES, Math.ceil(PIECES * (1 - spare))))], sh = parts.map((p, l) => spread(p, need[l])); say(0.95, 'pieces');
  const nm = new TextEncoder().encode(name).slice(0, 80), id = crc(parts[3]), body = sh.reduce((a, s) => a + s[0].length, 0), one = 5 + 4 + 4 + 3 + 6 + 16 + 1 + nm.length + body, out = new Uint8Array(one * PIECES);
  for (let i = 0; i < PIECES; i++) { const b = out.subarray(i * one, (i + 1) * one), d = new DataView(b.buffer, b.byteOffset); b.set(MAGIC); d.setUint32(9, id); b[13] = i; b[14] = keep ? 1 : 0; b[15] = need[3]; b[16] = w >> 16; d.setUint16(17, w & 65535); b[19] = h >> 16; d.setUint16(20, h & 65535); parts.forEach((p, l) => d.setUint32(22 + l * 4, p.length)); b[38] = nm.length; b.set(nm, 39); let o = 39 + nm.length; for (const s of sh) { b.set(s[i], o); o += s[i].length; } d.setUint32(5, crc(b.subarray(9))); }
  say(1, 'done'); return { bytes: out, sizes: parts.map((p) => p.length), pixels: px?.length || 0, kept: keep ? 'file' : 'pixels', need, piece: one };
}
/** find the pieces that are still whole in whatever is left of one or more files */
export function pieces(chunks) { const sets = new Map(); for (const b of chunks) for (let i = b.indexOf(MAGIC[0]); i >= 0 && i + 39 < b.length; i = b.indexOf(MAGIC[0], i + 1)) { if (b[i + 1] !== MAGIC[1] || b[i + 2] !== MAGIC[2] || b[i + 3] !== MAGIC[3] || b[i + 4] !== MAGIC[4]) continue; const d = new DataView(b.buffer, b.byteOffset + i), need = [...NEED, b[i + 15]], len = [0, 1, 2, 3].map((l) => d.getUint32(22 + l * 4)), nn = b[i + 38]; if (!need[3] || need[3] > PIECES || b[i + 13] >= PIECES) continue; const sl = len.map((n, l) => Math.ceil(n / need[l])), one = 39 + nn + sl.reduce((a, c) => a + c, 0); if (i + one > b.length || crc(b.subarray(i + 9, i + one)) !== d.getUint32(5)) continue;
    const id = d.getUint32(9), M = sets.get(id) || { id, file: b[i + 14] === 1, w: b[i + 16] << 16 | d.getUint16(17), h: b[i + 19] << 16 | d.getUint16(20), len, need, name: new TextDecoder().decode(b.subarray(i + 39, i + 39 + nn)), got: [0, 1, 2, 3].map(() => new Map()) }; sets.set(id, M); let o = i + 39 + nn; sl.forEach((n, l) => { M.got[l].set(b[i + 13], b.subarray(o, o + n)); o += n; }); i += one - 1; }
  return [...sets.values()].sort((a, b) => b.got[0].size - a.got[0].size)[0] || null; }
/** chunks: any leftovers, in any order. gives back the best picture they can make. level 0 nothing, 1 soft, 2 fair, 3 good, 4 exact */
export function unpack(chunks, { tick = null, upto = 4 } = {}) {
  const M = pieces(chunks); if (!M) return { level: 0, have: 0 }; const have = M.got[0].size; if (M.w * M.h > 1e8 || !M.w || !M.h) return { level: 0, have }; let level = 0; while (level < upto && have >= M.need[level]) level++; const base = { level, have, need: M.need, name: M.name, w: M.w, h: M.h, kept: M.file ? 'file' : 'pixels' }; if (!level) return base;
  const { w, h } = M; if (level === 4 && M.file) return { ...base, file: gather(M.got[3], M.need[3], M.len[3]) };
  const k = Math.min(1, SIDE / Math.max(w, h)), bw = Math.max(1, Math.round(w * k)), bh = Math.max(1, Math.round(h * k)), dim = [[bw, bh], [(bw + 1) >> 1, (bh + 1) >> 1], [(bw + 1) >> 1, (bh + 1) >> 1]], qs = dim.map(([a, b]) => new Int16Array(Math.ceil(a / 16) * Math.ceil(b / 16) * 256)), L = Math.min(3, level);
  for (let l = 0; l < L; l++) { const d = new Dec(gather(M.got[l], M.need[l], M.len[l])); qs.forEach((q, c) => layer(d, q, Math.ceil(dim[c][0] / 16), Math.ceil(dim[c][1] / 16), c, l)); }
  const S = { bw, bh, p: qs.map((q, c) => unwaves(q, dim[c][0], dim[c][1], c, L)) }, rgba = new Uint8ClampedArray(w * h * 4);
  if (level < 4) { const f = soften(S, w, h, rgba); for (let y = 0; y < h; y++) f(y); return { ...base, rgba }; }
  pixels(new Dec(gather(M.got[3], M.need[3], M.len[3])), rgba, w, h, soften(S, w, h), tick); return { ...base, rgba };
}
