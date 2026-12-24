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

export const toBytes = (obj) => new TextEncoder().encode(JSON.stringify(obj));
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
export function assemble(got, total) {
  for (let i = 0; i < total; i++) if (!got[i]) return null;
  const all = new Uint8Array(total * PAYLOAD); for (let i = 0; i < total; i++) all.set(got[i], i * PAYLOAD);
  const len = (all[0] << 8) | all[1];
  try { return JSON.parse(new TextDecoder().decode(all.subarray(2, 2 + len))); } catch { return null; }
}

// ---------- what his thoughts look like: every word a point of light on a spiral, each thought a chain through them ----------
const COLORS = ['#ffe14d', '#4ff3ff', '#ff4fd8', '#7dff9a', '#ffffff'];
const hash = (s) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.codePointAt(0), 16777619); return h >>> 0; };
export function words(thoughts) {
  const out = [];
  thoughts.forEach((s, ti) => String(s).toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, ' ').split(/\s+/).filter(Boolean).forEach((w) => out.push({ w, ti, h: hash(w) })));
  return out;
}
/** draw the thoughts into the box (X, Y, W, H) at time t (seconds); active: which thought is lit up */
export function drawMind(x, thoughts, t, X, Y, W, H, active = -1) {
  const ws = words(thoughts), n = Math.max(1, ws.length), cx = X + W / 2, cy = Y + H / 2, R = Math.min(W, H) * 0.44;
  const g = x.createRadialGradient(cx, cy, 0, cx, cy, R * 1.25); g.addColorStop(0, '#0b1a22'); g.addColorStop(1, '#010203');
  x.fillStyle = g; x.fillRect(X, Y, W, H);
  const pos = ws.map((o, i) => {
    const a = i * 2.39996 + t * 0.06 * (o.ti % 2 ? 1 : -1) + (o.h % 628) / 100 * 0.05, r = R * Math.sqrt((i + 0.5) / n);
    const wob = Math.sin(t * 1.3 + (o.h % 97)) * R * 0.012;
    return [cx + Math.cos(a) * (r + wob), cy + Math.sin(a) * (r + wob)];
  });
  // each thought: a line through its words, with a spark running along it
  x.save(); x.lineWidth = 1.5;
  for (let ti = 0; ti < thoughts.length; ti++) {
    const idx = ws.map((o, i) => (o.ti === ti ? i : -1)).filter((i) => i >= 0); if (idx.length < 2) continue;
    const on = ti === active, col = COLORS[ti % COLORS.length];
    x.strokeStyle = col; x.globalAlpha = on ? 0.75 : 0.18; x.shadowColor = col; x.shadowBlur = on ? 12 : 0;
    x.beginPath(); idx.forEach((i, k) => (k ? x.lineTo(...pos[i]) : x.moveTo(...pos[i]))); x.stroke();
    const f = (t * (on ? 0.9 : 0.35) + ti * 0.37) % 1, seg = f * (idx.length - 1), k = Math.floor(seg), u = seg - k;
    const [ax, ay] = pos[idx[k]], [bx, by] = pos[idx[Math.min(k + 1, idx.length - 1)]];
    x.globalAlpha = on ? 1 : 0.5; x.fillStyle = col; x.beginPath(); x.arc(ax + (bx - ax) * u, ay + (by - ay) * u, on ? 6 : 3.5, 0, 7); x.fill();
  }
  x.restore();
  // the words themselves
  ws.forEach((o, i) => {
    const on = o.ti === active, col = COLORS[o.h % COLORS.length], [px, py] = pos[i], s = Math.max(W, H) / 1080;
    const r = (2.5 + Math.min(o.w.length, 10) * 0.9) * s * (on ? 1.5 : 1) * (1 + 0.15 * Math.sin(t * 2 + i));
    x.save(); x.fillStyle = col; x.shadowColor = col; x.shadowBlur = on ? 18 : 8; x.globalAlpha = on ? 1 : 0.7; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill(); x.restore();
    if (on) { x.save(); x.font = `${Math.round(22 * s)}px ui-monospace, Menlo, monospace`; x.fillStyle = '#e8fbff'; x.globalAlpha = 0.9; x.fillText(o.w, px + r + 5 * s, py + 7 * s); x.restore(); }
  });
  // the core
  const p = 0.5 + 0.5 * Math.sin(t * 1.7);
  x.save(); x.fillStyle = '#ffe14d'; x.shadowColor = '#ffe14d'; x.shadowBlur = 30 + 20 * p; x.globalAlpha = 0.85; x.beginPath(); x.arc(cx, cy, R * (0.03 + 0.01 * p), 0, 7); x.fill(); x.restore();
}

/** a whole transmission frame: picture on top, code band below. f = video frame number, hold = video frames per data frame */
export function drawFrame(x, msg, chunks, f, w, h, { fps = 30, hold = 12 } = {}) {
  const t = f / fps, k = Math.floor(f / hold) % chunks.length, th = msg.t || [];
  const active = th.length ? Math.floor(t / 4) % th.length : -1;
  drawMind(x, th, t, 0, 0, w, h * (1 - BAND), active);
  const s = w / 1080;
  x.save(); x.font = `${Math.round(24 * s)}px ui-monospace, Menlo, monospace`; x.fillStyle = '#ffb347'; x.globalAlpha = 0.85; x.fillText('[pode industries]', 24 * s, 40 * s);
  x.textAlign = 'right'; x.fillStyle = '#4ff3ff'; x.fillText(`PTX1 · ${String(k + 1).padStart(2, '0')}/${String(chunks.length).padStart(2, '0')}`, w - 24 * s, 40 * s); x.restore();
  drawBand(x, chunks[k], k, chunks.length, w, h);
  return k;
}
