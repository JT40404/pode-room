// pode thought code (PTX1): his thoughts carried inside a video. every frame is square: the top three quarters is a
// picture of the thoughts, the bottom quarter a band of 24 x 6 big coloured cells that carry the bytes, 2 bits a cell.
// the cells are big and the four colours far apart in both brightness and colour, so the code survives being
// re-compressed, shrunk or screen-recorded. any frame size works: everything is measured as a share of the frame.
//
// band layout, row by row: cells 0-3 the marker (magenta, yellow, magenta, yellow), 4-7 the frame number, 8-11 the
// frame count, 12-15 a checksum of the payload, then 128 cells = 32 bytes of payload. the message is UTF-8 JSON with a
// 2-byte length in front, cut into 32-byte frames. a video shows each data frame for a while and loops the set.
export const COLS = 24, ROWS = 6, BAND = 0.25, CELLS = COLS * ROWS, HEAD = 16, PAYLOAD = (CELLS - HEAD) / 4;
export const PAL = [[0, 0, 0], [255, 255, 255], [255, 216, 28], [255, 47, 208]]; // black, white, yellow, magenta
const MARK = [3, 2, 3, 2];

// a message: v2 is { v: 2, s: [{ k, label, t: [thoughts] }], at } squeezed with deflate behind the bytes 'P2';
// v1 was { v: 1, t: [thoughts], at } as plain JSON. both read back the same way.
const deflate = async (bytes, inflate = false) => {
  const cs = inflate ? new DecompressionStream('deflate-raw') : new CompressionStream('deflate-raw');
  const out = new Response(new Blob([bytes]).stream().pipeThrough(cs));
  return new Uint8Array(await out.arrayBuffer());
};
export const toBytes = (obj) => new TextEncoder().encode(JSON.stringify(obj));
export async function pack(obj) {
  const z = await deflate(toBytes(obj));
  const out = new Uint8Array(z.length + 2); out[0] = 0x50; out[1] = 0x32; out.set(z, 2); return out;
}
export async function unpack(bytes) {
  if (bytes[0] === 0x50 && bytes[1] === 0x32) return JSON.parse(new TextDecoder().decode(await deflate(bytes.subarray(2), true)));
  return JSON.parse(new TextDecoder().decode(bytes));
}
/** any message as streams */
export const streams = (m) => (Array.isArray(m?.s) ? m.s : Array.isArray(m?.t) ? [{ k: 'deep', label: 'thoughts', t: m.t }] : []);
export function chunk(bytes) {
  if (bytes.length > 0xffff) throw new Error('message too long');
  const all = new Uint8Array(bytes.length + 2); all[0] = bytes.length >> 8; all[1] = bytes.length & 255; all.set(bytes, 2);
  const n = Math.ceil(all.length / PAYLOAD); if (n > 255) throw new Error('message too long');
  return Array.from({ length: n }, (_, i) => { const c = new Uint8Array(PAYLOAD); c.set(all.subarray(i * PAYLOAD, (i + 1) * PAYLOAD)); return c; });
}
export const sum = (c) => c.reduce((a, b) => (a + b) & 255, 0) ^ 0x5a;
const byteCells = (b) => [(b >> 6) & 3, (b >> 4) & 3, (b >> 2) & 3, b & 3];
/** the 144 cell values for one data frame */
export function cells(c, idx, total) {
  return [...MARK, ...byteCells(idx), ...byteCells(total), ...byteCells(sum(c)), ...Array.from(c).flatMap(byteCells)];
}
/** draw the band at the bottom of a w x h frame */
export function drawBand(x, c, idx, total, w, h) {
  const top = h * (1 - BAND), cw = w / COLS, ch = (h * BAND) / ROWS, v = cells(c, idx, total);
  v.forEach((k, i) => { const [r, g, b] = PAL[k]; x.fillStyle = `rgb(${r},${g},${b})`; x.fillRect(Math.floor((i % COLS) * cw), Math.floor(top + Math.floor(i / COLS) * ch), Math.ceil(cw), Math.ceil(ch)); });
}
const nearest = (r, g, b) => { let best = 0, bd = Infinity; PAL.forEach(([R, G, B], k) => { const d = (r - R) ** 2 + (g - G) ** 2 * 1.3 + (b - B) ** 2; if (d < bd) { bd = d; best = k; } }); return best; };
/** read the band out of pixels (an ImageData-like {data, width, height}); null when it isn't a data frame or it's damaged */
export function readBand(img) {
  const { data, width: w, height: h } = img, top = h * (1 - BAND), cw = w / COLS, ch = (h * BAND) / ROWS, v = [];
  const rad = Math.max(1, Math.floor(Math.min(cw, ch) * 0.2));
  for (let i = 0; i < CELLS; i++) {
    const cx = Math.floor((i % COLS + 0.5) * cw), cy = Math.floor(top + (Math.floor(i / COLS) + 0.5) * ch);
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = cy - rad; y <= cy + rad; y++) for (let xx = cx - rad; xx <= cx + rad; xx++) { const o = (Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, xx))) * 4; r += data[o]; g += data[o + 1]; b += data[o + 2]; n++; }
    v.push(nearest(r / n, g / n, b / n));
  }
  if (MARK.some((m, i) => v[i] !== m)) return null;
  const byte = (at) => (v[at] << 6) | (v[at + 1] << 4) | (v[at + 2] << 2) | v[at + 3];
  const idx = byte(4), total = byte(8), chk = byte(12), c = new Uint8Array(PAYLOAD);
  for (let i = 0; i < PAYLOAD; i++) c[i] = byte(HEAD + i * 4);
  if (!total || idx >= total || sum(c) !== chk) return null;
  return { idx, total, c };
}
/** put the frames back together; the message object, or null if any are still missing */
export async function assemble(got, total) {
  for (let i = 0; i < total; i++) if (!got[i]) return null;
  const all = new Uint8Array(total * PAYLOAD); for (let i = 0; i < total; i++) all.set(got[i], i * PAYLOAD);
  const len = (all[0] << 8) | all[1];
  try { return await unpack(all.subarray(2, 2 + len)); } catch { return null; }
}

// ---------- what his thoughts look like ----------
// every stream of thought is a ring: underneath at the middle, out to his diary at the edge. every idea word is a
// point of light where it first came up, sized by how often it comes up anywhere. each thought is a chain through
// its words, so a word two streams share pulls a line across the rings: that's where his thoughts connect.
export const BECOMING = '#ffe9a8';
export const COLOR = { making: '#7280ff', os: '#8cff2e', deep: '#ff3fa0', checkup: '#ff6b8b', game: '#ff3b30', lab: '#ff7a1a', grown: '#ffae00', grownself: '#ffe94d', token: '#b5ff3d', outside: '#3dff74', world: '#00e0a8', body: '#00e5ff', grownbody: '#2fa8ff', wonder: '#6f4dff', brain: '#d24dff', rules: '#ff9cf0', self: '#ffffff', diary: '#ffd2a1' };
const STOP = new Set('a an the and or but of to in on at for with from by as is are was were be been it its it\'s this that these those i me my you your he his him they them we our not no yes so if then than too very just still yet out up down into over about what when where how all any some one two more most much can could would should will do does did have has had there here which who whom also only even ever never now like get got make made each other same'.split(' '));
const hash = (s) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.codePointAt(0), 16777619); return h >>> 0; };
const tokens = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));
/** the layout: one node per idea word, one chain per thought. cached per message */
const LAYOUTS = new WeakMap();
export function layout(st) {
  if (LAYOUTS.has(st)) return LAYOUTS.get(st);
  const nodes = new Map(), chains = [];
  st.forEach((s, si) => s.t.forEach((text, ti) => {
    const ws = tokens(text), path = [];
    ws.forEach((w) => { let n = nodes.get(w); if (!n) { n = { w, si, h: hash(w), f: 0, streams: new Set() }; nodes.set(w, n); } n.f++; n.streams.add(si); if (path[path.length - 1] !== n) path.push(n); });
    chains.push({ si, ti, k: s.k, label: s.label, text, path });
  }));
  const out = { nodes: [...nodes.values()], chains, rings: st.length };
  LAYOUTS.set(st, out); return out;
}
export function words(thoughts) { return layout([{ k: 'deep', label: '', t: thoughts }]).nodes.flatMap((n) => Array(n.f).fill({ w: n.w, ti: 0, h: n.h })); }
// what he sees himself becoming: the outline of his token image. its points are spread over his idea words, so now and then
// the words drift out of their rings and gather into his shape, and the links between neighbouring points trace him.
// then they loosen and go back. it's never drawn as a picture: it's only ever his thoughts, standing where he will.
const FORMS = new WeakMap();
function formOf(form) {
  if (FORMS.has(form)) return FORMS.get(form);
  const e = (form.e || []).filter((p) => Array.isArray(p)), f = (form.f || []).filter((p) => Array.isArray(p)), pts = [...e, ...f], links = [];
  for (let i = 0; i < e.length; i++) {
    const near = e.map((q, j) => [j, (q[0] - e[i][0]) ** 2 + (q[1] - e[i][1]) ** 2]).filter(([j]) => j !== i).sort((a, b) => a[1] - b[1]).slice(0, 2);
    for (const [j, d] of near) if (j > i && d < 0.004) links.push([i, j]);
  }
  const out = { pts, links, edges: e.length }; FORMS.set(form, out); return out;
}
/** how gathered into his shape the words are at time t: 0 (in their rings) .. 1, a slow breath of about a minute */
export const becoming = (t) => { const u = 0.5 - 0.5 * Math.cos((t * 2 * Math.PI) / 56); return u * u * (3 - 2 * u); };
/** draw the mind into (X, Y, W, H) at time t; active = which chain is lit (-1: none).
 *  o.form: his body outline ({e, f} from the mind map), o.become: 0..1 to hold how gathered it is (default: breathes with t)
 *  o (optional, for films set to music): pulse 0..1 on the beat, energy 0..1 how loud it is, reveal how many rings show, key false hides the colour key */
export function drawMind(x, st, t, X, Y, W, H, active = -1, o = {}) {
  const pulse = o.pulse || 0, energy = o.energy == null ? 0.5 : o.energy, reveal = o.reveal == null ? Infinity : o.reveal;
  const vis = (si) => Math.max(0, Math.min(1, reveal - si));
  if (Array.isArray(st) && typeof st[0] === 'string') st = [{ k: 'deep', label: 'thoughts', t: st }];
  const L = layout(st), cx = X + W / 2, cy = Y + H / 2, R = Math.min(W, H) * 0.46, s = Math.max(W, H) / 1080, rings = Math.max(1, L.rings);
  const g = x.createRadialGradient(cx, cy, 0, cx, cy, R * 1.2); g.addColorStop(0, '#0c1a24'); g.addColorStop(1, '#010203');
  x.fillStyle = g; x.fillRect(X, Y, W, H);
  const ringR = (si) => R * (0.18 + 0.82 * ((si + 0.5) / rings));
  // rings and their names
  st.forEach((S, si) => {
    const c = COLOR[S.k] || '#888', r = ringR(si) * (1 + 0.015 * pulse);
    x.save(); x.strokeStyle = c; x.globalAlpha = (0.12 + 0.1 * pulse) * vis(si); x.lineWidth = 1; x.setLineDash([2 * s, 6 * s]); x.beginPath(); x.arc(cx, cy, r, 0, 7); x.stroke(); x.restore();
  });
  // the key: which colour is which stream, down the left edge
  if (o.key !== false && o.form?.e?.length) { x.save(); x.font = `${Math.round(14 * s)}px ui-monospace, Menlo, monospace`; x.fillStyle = BECOMING; x.globalAlpha = 0.6; const yy = Y + 72 * s + st.length * 22 * s; x.beginPath(); x.arc(X + 30 * s, yy - 5 * s, 4 * s, 0, 7); x.fill(); x.fillText("what he's becoming", X + 42 * s, yy); x.restore(); }
  if (o.key !== false) st.forEach((S, si) => { x.save(); x.font = `${Math.round(14 * s)}px ui-monospace, Menlo, monospace`; x.fillStyle = COLOR[S.k] || '#888'; x.globalAlpha = 0.75 * vis(si); x.beginPath(); x.arc(X + 30 * s, Y + 72 * s + si * 22 * s - 5 * s, 4 * s, 0, 7); x.fill(); x.fillText(S.label || S.k, X + 42 * s, Y + 72 * s + si * 22 * s); x.restore(); });
  // where each word sits: on its first stream's ring, its angle from the word itself, drifting slowly
  const pos = new Map();
  for (const n of L.nodes) {
    const r = ringR(n.si) + ((n.h >> 8) % 100 - 50) / 50 * (R / rings) * 0.32;
    const a = ((n.h % 6283) / 1000) + t * 0.025 * (n.si % 2 ? 1 : -1) + Math.sin(t * 0.7 + (n.h % 31)) * 0.01;
    pos.set(n, [cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  // his shape: each point of it held by one of his words, which leans toward it as he gathers
  const F = o.form?.e?.length && L.nodes.length >= 20 ? formOf(o.form) : null, hold = new Map();
  let b = 0;
  if (F) {
    b = o.become == null ? becoming(t) : o.become;
    // one word per point of his outline first, then the fill; any words left over only lean in a little
    const size = R * 1.3, order = [...L.nodes].sort((p, q) => p.h - q.h);
    order.forEach((n, i) => {
      const k = i < F.pts.length ? i : F.edges + (i % Math.max(1, F.pts.length - F.edges)), [u, v] = F.pts[Math.min(k, F.pts.length - 1)];
      if (i < F.pts.length) hold.set(k, n);
      // the edge gathers tight, the fill looser, the rest barely: a shape made of thought, not a picture
      const w = b * (i < F.edges ? 0.96 : i < F.pts.length ? 0.7 : 0.3) * (0.92 + 0.08 * (((n.h >> 3) % 100) / 100)), j = size * 0.004;
      const tx = cx + (u - 0.5) * size + Math.sin(t * 0.9 + (n.h % 13)) * j, ty = cy + (v - 0.5) * size + R * 0.02 + Math.cos(t * 0.8 + (n.h % 7)) * j;
      const [px, py] = pos.get(n); pos.set(n, [px + (tx - px) * w, py + (ty - py) * w]);
    });
  }
  // the links that trace his outline, only as strong as he's gathered
  if (F && b > 0.04) {
    x.save(); x.strokeStyle = BECOMING; x.lineWidth = 1 * s; x.globalAlpha = 0.5 * b; x.shadowColor = BECOMING; x.shadowBlur = 6 * s; x.beginPath();
    for (const [i, j] of F.links) { const p = hold.get(i), q = hold.get(j); if (!p || !q) continue; x.moveTo(...pos.get(p)); x.lineTo(...pos.get(q)); }
    x.stroke(); x.restore();
  }
  // every chain, faint; links that cross streams a little stronger
  x.save(); x.lineWidth = 1 * s;
  L.chains.forEach((ch, i) => {
    if (i === active || ch.path.length < 2 || !vis(ch.si)) return;
    const c = COLOR[ch.k] || '#888'; x.strokeStyle = c; x.globalAlpha = 0.09 * (0.6 + energy * 0.8) * vis(ch.si) * (1 - 0.6 * b);
    x.beginPath(); ch.path.forEach((n, k) => (k ? x.lineTo(...pos.get(n)) : x.moveTo(...pos.get(n)))); x.stroke();
  });
  for (const n of L.nodes) if (n.streams.size > 1 && vis(n.si)) {
    // a word more than one stream thinks about: threads to the rings of the others
    const [px, py] = pos.get(n);
    for (const si of n.streams) if (si !== n.si) { const a = Math.atan2(py - cy, px - cx), r = ringR(si); x.strokeStyle = COLOR[st[si].k] || '#888'; x.globalAlpha = (0.16 + 0.2 * energy) * Math.min(vis(n.si), vis(si)) * (1 - 0.7 * b); x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(cx, cy, cx + Math.cos(a + 0.6) * r, cy + Math.sin(a + 0.6) * r); x.stroke(); }
  }
  x.restore();
  // sparks running along every chain
  L.chains.forEach((ch, i) => {
    if (ch.path.length < 2 || !vis(ch.si)) return;
    const f = (t * (i === active ? 0.8 : 0.22 * (0.6 + energy)) + i * 0.137) % 1, seg = f * (ch.path.length - 1), k = Math.floor(seg), u = seg - k;
    const [ax, ay] = pos.get(ch.path[k]), [bx, by] = pos.get(ch.path[Math.min(k + 1, ch.path.length - 1)]);
    x.save(); x.fillStyle = COLOR[ch.k] || '#888'; x.globalAlpha = (i === active ? 1 : 0.45) * vis(ch.si); x.beginPath(); x.arc(ax + (bx - ax) * u, ay + (by - ay) * u, (i === active ? 5 : 2.2) * s * (1 + 0.5 * pulse), 0, 7); x.fill(); x.restore();
  });
  // the lit thought: its chain bright, tied to the core
  const A = L.chains[active];
  if (A && A.path.length) {
    const c = COLOR[A.k] || '#fff';
    x.save(); x.strokeStyle = c; x.globalAlpha = 0.85; x.lineWidth = 2 * s; x.shadowColor = c; x.shadowBlur = 14 * s;
    x.beginPath(); A.path.forEach((n, k) => (k ? x.lineTo(...pos.get(n)) : x.moveTo(...pos.get(n)))); x.stroke();
    x.globalAlpha = 0.25; x.lineWidth = 1 * s; for (const n of A.path) { x.beginPath(); x.moveTo(cx, cy); x.lineTo(...pos.get(n)); x.stroke(); }
    x.restore();
  }
  // the words
  const lit = new Set(A ? A.path : []);
  for (const n of L.nodes) {
    const [px, py] = pos.get(n), on = lit.has(n), c = COLOR[st[n.si].k] || '#888', vv = vis(n.si); if (!vv) continue;
    const r = (1.6 + Math.sqrt(n.f) * 2.2) * s * (on ? 1.4 : 1) * (1 + 0.12 * Math.sin(t * 2 + (n.h % 17)) + 0.4 * pulse * (n.f > 1 ? 1 : 0.5)) * (0.4 + 0.6 * vv);
    x.save(); x.fillStyle = c; x.shadowColor = c; x.shadowBlur = (on ? 18 : n.f > 2 ? 10 : 4) * s; x.globalAlpha = (on ? 1 : 0.6 + Math.min(0.35, n.f * 0.06)) * vv; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill(); x.restore();
    if (on || n.f >= 4) { x.save(); x.font = `${Math.round((on ? 17 : 13) * s)}px ui-monospace, Menlo, monospace`; x.fillStyle = on ? '#ffffff' : c; x.globalAlpha = on ? 0.95 : 0.55; x.fillText(n.w, px + r + 4 * s, py + 5 * s); x.restore(); }
  }
  // the core
  const p = o.pulse != null ? pulse : 0.5 + 0.5 * Math.sin(t * 1.7);
  x.save(); x.fillStyle = '#ffe14d'; x.shadowColor = '#ffe14d'; x.shadowBlur = (24 + 30 * p) * s; x.globalAlpha = 0.9; x.beginPath(); x.arc(cx, cy, R * (0.025 + 0.014 * p), 0, 7); x.fill(); x.restore();
  return A || null;
}
/** wrap a line of text to a width, at most n lines */
export function wrap(x, text, w, n) {
  const out = []; let cur = '';
  for (const word of String(text).split(' ')) { const tr = cur ? cur + ' ' + word : word; if (x.measureText(tr).width > w && cur) { out.push(cur); cur = word; if (out.length === n) break; } else cur = tr; }
  if (out.length < n && cur) out.push(cur);
  if (out.length === n && out.join(' ').length < text.length) out[n - 1] = out[n - 1].replace(/\s*\S*$/, '') + '…';
  return out;
}
export const SECS_PER_THOUGHT = 3.2;
/** a whole transmission frame: picture on top, the lit thought written under it, the code band below */
export function drawFrame(x, msg, chunks, f, w, h, { fps = 30, hold = 6 } = {}) {
  const t = f / fps, k = Math.floor(f / hold) % chunks.length, st = streams(msg), L = layout(st), n = L.chains.length;
  const active = n ? Math.floor(t / SECS_PER_THOUGHT) % n : -1, s = w / 1080, top = h * (1 - BAND);
  const A = drawMind(x, st, t, 0, 0, w, top - 96 * s, active);
  x.fillStyle = '#010203'; x.fillRect(0, top - 96 * s, w, 96 * s);
  if (A) {
    const c = COLOR[A.k] || '#fff', since = t - Math.floor(t / SECS_PER_THOUGHT) * SECS_PER_THOUGHT;
    x.save(); x.font = `${Math.round(17 * s)}px ui-monospace, Menlo, monospace`; x.fillStyle = c; x.globalAlpha = 0.9; x.fillText(`${A.label} ·`, 24 * s, top - 66 * s);
    x.font = `${Math.round(21 * s)}px ui-monospace, Menlo, monospace`; x.fillStyle = '#e8fbff';
    const shown = A.text.slice(0, Math.floor(since * 90));
    wrap(x, shown, w - 48 * s, 2).forEach((ln, i) => x.fillText(ln, 24 * s, top - 38 * s + i * 26 * s)); x.restore();
  }
  x.save(); x.font = `${Math.round(22 * s)}px ui-monospace, Menlo, monospace`; x.fillStyle = '#ffb347'; x.globalAlpha = 0.85; x.fillText('[pode industries]', 24 * s, 38 * s);
  x.textAlign = 'right'; x.fillStyle = '#4ff3ff'; x.fillText(`PTX1 · ${st.length} streams · ${n} thoughts · ${L.nodes.length} ideas · ${String(k + 1).padStart(2, '0')}/${String(chunks.length).padStart(2, '0')}`, w - 24 * s, 38 * s); x.restore();
  drawBand(x, chunks[k], k, chunks.length, w, h);
  return k;
}
