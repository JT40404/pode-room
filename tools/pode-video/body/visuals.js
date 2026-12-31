// draws what pode is talking about while he says it: api/_visuals.js says which kinds there are and checks them. the two that use his
// real model (a part lit up, a physics test) move the 3D scene, the rest are drawn as a board with him talking in the corner.
import { PARTS } from '../../../api/_visuals.js';
const INK = '#3a1a10', PAPER = '#fbf4e2', LINE = '#e6d8b8', RED = '#8a1212', YEL = '#ffd21c', GREEN = '#2f9e44', BAD = '#c92a2a', SANS = '"DejaVu Sans", "Noto Sans", sans-serif';
const BAR = ['#2f9e44', '#e8890c', '#2b6cb0', '#b0413e', '#6b4fa0'];
const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const pop = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2);
export const is3D = (v) => v && (v.show === 'part' || v.show === 'test');
/** which parts of the design a "part" picture lights up (the shell and his spots are the whole of him, turning round) */
export const lit = (v, p) => (v.part === 'motors' ? p.kind === 'actuator' : v.part === 'insides' ? !['shell', 'eye'].includes(p.kind) : PARTS[v.part]?.[1] ? PARTS[v.part][1].test(p.id) : false);
export const wholeBody = (v) => v.part === 'shell' || v.part === 'spots';

export function createVisuals(cx, W, H, MEDIA) {
  const font = (s, w = 700) => { cx.font = `${w} ${s}px ${SANS}`; };
  const rows = (text, maxW) => { const out = []; let r = ''; for (const w of String(text).split(' ')) { const q = r ? `${r} ${w}` : w; if (r && cx.measureText(q).width > maxW) { out.push(r); r = w; } else r = q; } if (r) out.push(r); return out; };
  /** text that fits a box: the biggest size that does, down to `min` */
  const fit = (text, maxW, maxRows, size, min = 24, w = 700) => { let s = size, r; do { font(s, w); r = rows(text, maxW); if (r.length <= maxRows && r.every((x) => cx.measureText(x).width <= maxW)) break; s -= 2; } while (s > min); return { s, r }; };
  const put = (text, x, y, maxW, { size = 40, max = 2, color = INK, align = 'center', w = 700, mid = false } = {}) => { const f = fit(text, maxW, max, size, 22, w), lh = f.s * 1.18; cx.fillStyle = color; cx.textAlign = align; const y0 = mid ? y - ((f.r.length - 1) * lh) / 2 + f.s * 0.35 : y; f.r.forEach((t, i) => cx.fillText(t, x, y0 + i * lh)); return y0 + (f.r.length - 1) * lh; };
  const box = (x, y, w, h, r, fill, stroke, lw = 5) => { cx.beginPath(); cx.roundRect(x, y, w, h, r); if (fill) { cx.fillStyle = fill; cx.fill(); } if (stroke) { cx.strokeStyle = stroke; cx.lineWidth = lw; cx.stroke(); } };
  const paper = () => { cx.fillStyle = PAPER; cx.fillRect(0, 0, W, H); cx.strokeStyle = LINE; cx.lineWidth = 1; for (let i = 45; i < W; i += 45) { cx.beginPath(); cx.moveTo(i, 0); cx.lineTo(i, H); cx.moveTo(0, i); cx.lineTo(W, i); cx.stroke(); } };
  const heading = (t) => { if (!t) return 70; put(t, W / 2, 104, W - 140, { size: 56, max: 1, w: 900 }); return 150; };
  /** a label with a line to the exact spot it names */
  const pin = (text, sub, tx, ty, bx, by, a = 1, size = 44) => {
    if (a <= 0) return; cx.save(); cx.globalAlpha = Math.min(1, a); font(size, 900); const f = fit(text, 620, 1, size), w1 = cx.measureText(f.r[0]).width; let w2 = 0; if (sub) { font(30, 700); w2 = cx.measureText(sub).width; }
    const w = Math.min(W - 60, Math.max(w1, w2) + 48), h = sub ? 118 : 74, x = Math.max(30, Math.min(W - 30 - w, bx - w / 2)), y = by - h / 2, ex = Math.max(x + 20, Math.min(x + w - 20, tx)), ey = ty > by ? y + h : y;
    cx.lineCap = 'round'; for (const [c, lw] of [[INK, 11], [YEL, 5]]) { cx.strokeStyle = c; cx.lineWidth = lw; cx.beginPath(); cx.moveTo(ex, ey); cx.lineTo(ex + (tx - ex) * Math.min(1, a), ey + (ty - ey) * Math.min(1, a)); cx.stroke(); }
    cx.beginPath(); cx.arc(tx, ty, 11, 0, 7); cx.fillStyle = YEL; cx.fill(); cx.strokeStyle = INK; cx.lineWidth = 4; cx.stroke();
    box(x, y, w, h, 12, '#fffdf4', INK, 5); cx.textAlign = 'center'; font(f.s, 900); cx.fillStyle = INK; cx.fillText(f.r[0], x + w / 2, y + (sub ? 50 : 52)); if (sub) { font(30, 700); cx.fillStyle = '#6b3a22'; cx.fillText(sub, x + w / 2, y + 96, w - 30); } cx.restore();
  };
  const face = (x, y, r) => { cx.save(); cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fillStyle = '#ffcf3a'; cx.fill(); cx.clip(); if (MEDIA.art) { const k = (r * 2.5) / Math.min(MEDIA.art.width, MEDIA.art.height); cx.drawImage(MEDIA.art, x - (MEDIA.art.width * k) / 2, y - (MEDIA.art.height * k) / 2, MEDIA.art.width * k, MEDIA.art.height * k); } cx.restore(); cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.strokeStyle = INK; cx.lineWidth = 4; cx.stroke(); };
  const SKIN = ['#f0c6a0', '#c98d62', '#8d5a3a', '#e8b088'], SHIRT = ['#d94a3a', '#2b6cb0', '#e8890c', '#6b4fa0'];
  /** a hungry guy from above: a body in a shirt and a head with his mouth open */
  const guy = (x, y, r, n, t) => { cx.save(); cx.translate(x, y + Math.sin(t * 9 + n) * 2); cx.lineWidth = 3; cx.strokeStyle = INK; cx.fillStyle = SHIRT[n % 4]; cx.beginPath(); cx.ellipse(0, r * 0.75, r * 1.05, r * 0.8, 0, 0, 7); cx.fill(); cx.stroke(); cx.fillStyle = SKIN[(n * 3) % 4]; cx.beginPath(); cx.arc(0, -r * 0.1, r * 0.8, 0, 7); cx.fill(); cx.stroke(); cx.fillStyle = '#111'; cx.beginPath(); cx.arc(-r * 0.28, -r * 0.3, r * 0.1, 0, 7); cx.arc(r * 0.28, -r * 0.3, r * 0.1, 0, 7); cx.fill(); cx.beginPath(); cx.ellipse(0, r * 0.18, r * 0.28, r * (0.16 + 0.12 * Math.abs(Math.sin(t * 7 + n))), 0, 0, 7); cx.fill(); cx.restore(); };
  const glass = (x, y, w, h) => { box(x - w / 2, y - h / 2, w, h, 8, 'rgba(190,235,250,.85)', '#4a7a8c', 5); cx.strokeStyle = 'rgba(255,255,255,.95)'; cx.lineWidth = 5; cx.beginPath(); cx.moveTo(x - w * 0.3, y + h * 0.25); cx.lineTo(x - w * 0.02, y - h * 0.28); cx.moveTo(x - w * 0.12, y + h * 0.28); cx.lineTo(x + w * 0.16, y - h * 0.25); cx.stroke(); };
  const DRAW = {
    level(v, u, t) {
      const L = v.level, y0 = 190; put(`"${L.name}"`, W / 2, 92, W - 120, { size: 56, max: 1, w: 900 }); put(L.mode === 'siege' ? 'a level in his game, seen from above' : 'a 3D level in his game, seen from above', W / 2, 148, W - 120, { size: 32, max: 1, color: '#6b3a22' });
      if (L.mode === 'siege') {
        const k = 48, X = (x) => 60 + x * k, Y = (y) => y0 + y * k; cx.save(); box(60, y0, 20 * k, 12 * k, 14, L.look.floor, INK, 6); cx.clip(); cx.fillStyle = L.look.floor2; for (let i = 0; i < 20; i++) for (let j = 0; j < 12; j++) if ((i + j) % 2) cx.fillRect(X(i), Y(j), k, k);
        const seg = []; let len = 0; for (let i = 1; i < L.path.length; i++) { const [a, b] = [L.path[i - 1], L.path[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); seg.push({ a, b, l, at: len }); len += l; }
        const pos = (d) => { const s = seg.find((q) => d <= q.at + q.l) || seg.at(-1), w = Math.max(0, Math.min(1, (d - s.at) / s.l)); return [X(s.a[0] + (s.b[0] - s.a[0]) * w), Y(s.a[1] + (s.b[1] - s.a[1]) * w)]; }, trace = (from, to) => { cx.beginPath(); cx.moveTo(...pos(from)); for (const s of seg) if (s.at > from && s.at < to) cx.lineTo(X(s.a[0]), Y(s.a[1])); cx.lineTo(...pos(to)); };
        cx.lineCap = 'round'; cx.lineJoin = 'round'; for (const [c, w] of [[INK, 62], ['#e2c48a', 52]]) { trace(0, len); cx.strokeStyle = c; cx.lineWidth = w; cx.stroke(); }
        for (const f of L.floor || []) { cx.lineCap = 'butt'; trace(f.from * len, f.to * len); cx.strokeStyle = f.kind === 'slick' ? '#8fd3f0' : '#7a5a3a'; cx.lineWidth = 50; cx.stroke(); }
        for (const s of L.spots || []) { cx.beginPath(); cx.arc(X(s[0]), Y(s[1]), 19, 0, 7); cx.fillStyle = 'rgba(255,255,255,.5)'; cx.fill(); cx.setLineDash([8, 6]); cx.strokeStyle = INK; cx.lineWidth = 3; cx.stroke(); cx.setLineDash([]); }
        for (let i = 0; i < 7; i++) { const d = ((t * 1.5 + 9 + i * 2.1) % (len * 0.94)); guy(...pos(d), 21, i, t); }
        cx.restore(); box(60, y0, 20 * k, 12 * k, 14, null, INK, 6); const e = L.path.at(-1); face(Math.min(X(e[0]), 1000), Y(e[1]), 42);
        const key = [...(L.floor || []).map((f) => f.kind)]; let kx = 70; font(26, 700); for (const q of new Set(key)) { cx.fillStyle = q === 'slick' ? '#8fd3f0' : '#7a5a3a'; cx.fillRect(kx, 784, 30, 24); cx.strokeStyle = INK; cx.lineWidth = 3; cx.strokeRect(kx, 784, 30, 24); cx.fillStyle = INK; cx.textAlign = 'left'; const s = q === 'slick' ? 'slippery floor' : 'rough floor'; cx.fillText(s, kx + 40, 805); kx += 70 + cx.measureText(s).width; }
      } else {
        const R = 290, X = W / 2, Y = y0 + R + 8, k = R / (L.size || 12); cx.save(); cx.beginPath(); cx.arc(X, Y, R, 0, 7); cx.fillStyle = L.look.floor; cx.fill(); cx.clip(); cx.fillStyle = L.look.floor2; for (let i = -8; i < 8; i++) for (let j = -8; j < 8; j++) if ((i + j) & 1) cx.fillRect(X + i * 48, Y + j * 48, 48, 48);
        for (const b of L.blocks || []) box(X + (b[0] - b[2] / 2) * k, Y + (b[1] - b[3] / 2) * k, b[2] * k, b[3] * k, 6, L.look.wall, INK, 4); const n = L.tables || 3; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + 0.6; glass(X + Math.cos(a) * R * 0.66, Y + Math.sin(a) * R * 0.66, 104, 66); }
        for (let i = 0; i < 6; i++) { const a = i * 1.05 + t * 0.35; guy(X + Math.cos(a) * R * 0.42, Y + Math.sin(a) * R * 0.42, 23, i, t); } cx.restore(); cx.beginPath(); cx.arc(X, Y, R, 0, 7); cx.strokeStyle = INK; cx.lineWidth = 7; cx.stroke(); face(X, Y, 46);
      }
    },
    page(v, u) {
      const im = MEDIA.shots?.[v.page], x = 60, y = v.text ? 150 : 90, w = W - 120, h = 790 - y; if (v.text) put(v.text, W / 2, 104, W - 140, { size: 54, max: 1, w: 900 });
      box(x, y, w, h, 14, '#fff', INK, 6); cx.save(); cx.beginPath(); cx.roundRect(x, y, w, h, 14); cx.clip(); cx.fillStyle = '#efe0d6'; cx.fillRect(x, y, w, 56); for (const [i, c] of ['#d94a3a', '#e8b21c', '#2f9e44'].entries()) { cx.beginPath(); cx.arc(x + 32 + i * 30, y + 28, 9, 0, 7); cx.fillStyle = c; cx.fill(); }
      box(x + 130, y + 10, w - 160, 36, 18, '#fff'); font(24, 700); cx.fillStyle = '#6b3a22'; cx.textAlign = 'left'; cx.fillText(`podechan.org${v.path === '/' ? '' : v.path.replace(/\/$/, '')}`, x + 152, y + 37);
      const ih = h - 56; if (im) { cx.beginPath(); cx.rect(x, y + 56, w, ih); cx.clip(); const k = Math.max(w / im.width, ih / im.height) * (1 + 0.03 * ease(u)), iw = im.width * k, hh = im.height * k; cx.drawImage(im, x + (w - iw) / 2, y + 56 + (ih - hh) * 0.35, iw, hh); } else put(v.name, W / 2, y + h / 2, w - 100, { size: 60 }); cx.restore(); box(x, y, w, h, 14, null, INK, 6);
    },
    bars(v, u) {
      const y0 = heading(v.title) + 20, n = v.items.length, gap = 620 / n, top = Math.max(...v.items.map((x) => x.value)) || 1;
      v.items.forEach((it, i) => { const y = y0 + i * gap, a = ease((u - i * 0.09) / 0.35), bh = Math.min(74, gap * 0.46), full = 690, w = Math.max(8, (it.value / top) * full * a); put(it.name, 80, y + 34, 700, { size: 38, max: 1, align: 'left' }); box(80, y + 50, full, bh, 8, '#eee0c0'); box(80, y + 50, w, bh, 8, BAR[i % 5], INK, 4); const val = Number.isInteger(it.value) ? Math.round(it.value * a) : (it.value * a).toFixed(String(it.value).split('.')[1]?.length || 1); font(42, 900); cx.textAlign = 'left'; cx.fillStyle = INK; cx.fillText(`${val.toLocaleString?.('en-US') ?? val}${v.unit ? ` ${v.unit}` : ''}`, 80 + full + 22, y + 50 + bh / 2 + 15, W - full - 130); });
    },
    number(v, u) { const a = pop(Math.min(1, u / 0.18)); cx.save(); cx.translate(W / 2, 380); cx.scale(a, a); const f = fit(v.value, 900, 1, 270, 90, 900); font(f.s, 900); cx.textAlign = 'center'; cx.lineJoin = 'round'; cx.lineWidth = 26; cx.strokeStyle = INK; cx.strokeText(v.value, 0, f.s * 0.35); cx.fillStyle = YEL; cx.fillText(v.value, 0, f.s * 0.35); cx.restore(); put(v.text, W / 2, 630, 880, { size: 60, max: 2, w: 800 }); },
    steps(v, u) {
      const y0 = heading(v.title), n = v.steps.length, area = 790 - y0, bh = Math.min(118, area / n - 34), step = area / n, on = Math.min(n - 1, Math.floor(u * n * 1.08));
      v.steps.forEach((s, i) => { const y = y0 + i * step, a = ease((u * n * 1.08 - i) / 0.35); if (i && a > 0) { cx.fillStyle = INK; cx.beginPath(); cx.moveTo(W / 2 - 18, y - 30); cx.lineTo(W / 2 + 18, y - 30); cx.lineTo(W / 2, y - 8); cx.fill(); } cx.save(); cx.globalAlpha = 0.14 + 0.86 * a; box(80, y, W - 160, bh, 14, i === on ? YEL : '#fffdf4', INK, 5); cx.beginPath(); cx.arc(140, y + bh / 2, 32, 0, 7); cx.fillStyle = RED; cx.fill(); font(36, 900); cx.textAlign = 'center'; cx.fillStyle = '#fff'; cx.fillText(String(i + 1), 140, y + bh / 2 + 13); put(s, 200, y + bh / 2, W - 320, { size: 42, max: 2, align: 'left', mid: true }); cx.restore(); });
    },
    compare(v, u) {
      const y = 100, h = 660, w = 455; [[v.left, 60, '#e8f3e4', GREEN], [v.right, W - 60 - w, '#e4edf7', '#2b6cb0']].forEach(([s, x, bg, c], i) => { const a = ease((u - i * 0.28) / 0.16); cx.save(); cx.globalAlpha = 0.12 + 0.88 * a; cx.translate(0, (1 - a) * 30); box(x, y, w, h, 16, bg, INK, 6); cx.save(); cx.beginPath(); cx.roundRect(x, y, w, 150, [16, 16, 0, 0]); cx.fillStyle = c; cx.fill(); cx.restore(); box(x, y, w, h, 16, null, INK, 6); put(s.name, x + w / 2, y + 75, w - 50, { size: 50, max: 2, color: '#fff', w: 900, mid: true }); put(s.text, x + w / 2, y + 150 + (h - 150) / 2, w - 60, { size: 52, max: 6, mid: true }); cx.restore(); });
    },
    drawing(v, u, t, img) {
      const y0 = heading(v.title), sz = 790 - y0 - 10, x0 = (W - sz) / 2; if (!img) return; cx.save(); cx.beginPath(); cx.roundRect(x0, y0, sz, sz, 16); cx.clip(); cx.drawImage(img, x0, y0, sz, sz); cx.restore(); box(x0, y0, sz, sz, 16, null, INK, 6);
      // labels go to the side their point is on, spread out so none cover each other or the spot
      const L = v.labels.map((l, i) => ({ ...l, i, px: x0 + (l.x / 600) * sz, py: y0 + (l.y / 600) * sz, left: l.x < 300 })); for (const side of [true, false]) { const S = L.filter((l) => l.left === side).sort((a, b) => a.py - b.py); let last = y0 - 20; for (const l of S) { l.by = Math.max(l.py - 50, last + 92); last = l.by; } const over = last - (770); if (over > 0) for (const l of S) l.by -= over; }
      for (const l of L) pin(l.text, '', l.px, l.py, l.left ? 150 : W - 150, l.by, ease((u - 0.1 - l.i * 0.14) / 0.12), 38);
    },
  };
  /** the board behind it all, then the picture itself */
  function board(v, u, t, img) { paper(); DRAW[v.show]?.(v, u, t, img); }
  /** him, talking, in the corner of the board */
  function corner(gl, a = 1) { const s = 262, x = W - s - 34, y = H - s - 40; cx.save(); cx.globalAlpha = a; cx.beginPath(); cx.roundRect(x, y, s, s, 24); cx.save(); cx.clip(); cx.drawImage(gl, W * 0.13, H * 0.1, W * 0.74, H * 0.74, x, y, s, s); cx.restore(); cx.strokeStyle = INK; cx.lineWidth = 12; cx.stroke(); cx.strokeStyle = YEL; cx.lineWidth = 6; cx.stroke(); cx.restore(); }
  /** what he's saying, written out: most people watch with the sound off */
  function subtitle(text, narrow) { if (!text) return; cx.save(); const w = narrow ? 700 : 980, x = narrow ? 34 + w / 2 : W / 2, f = fit(text, w - 50, narrow ? 4 : 3, narrow ? 42 : 44, 28, 700), lh = f.s * 1.24, h = f.r.length * lh + 34, y = narrow ? Math.min(930 - h / 2, 1018 - h) : 1016 - h; box(x - w / 2, y, w, h, 12, 'rgba(24,10,6,.86)'); cx.textAlign = 'center'; cx.fillStyle = '#fff7dc'; font(f.s, 700); f.r.forEach((r, i) => cx.fillText(r, x, y + 17 + lh * (i + 0.78))); cx.restore(); }
  /** passes or fails, stamped on like it was done by hand */
  function stamp(pass, a) { if (a <= 0) return; cx.save(); cx.translate(W - 270, 300); cx.rotate(-0.14); const k = 1 + (1 - Math.min(1, a)) * 1.4; cx.scale(k, k); cx.globalAlpha = Math.min(1, a); box(-190, -66, 380, 132, 14, '#fffdf4', pass ? GREEN : BAD, 12); font(76, 900); cx.textAlign = 'center'; cx.fillStyle = pass ? GREEN : BAD; cx.fillText(pass ? 'PASSES' : 'FAILS', 0, 28); cx.restore(); }
  function plate(small, big) { font(54, 900); const f = fit(big, 900, 1, 54, 30, 900); font(f.s, 900); const w = Math.max(cx.measureText(f.r[0]).width, 340) + 60; box(W / 2 - w / 2, 34, w, 134, 14, '#fffdf4', INK, 5); put(small, W / 2, 80, w - 40, { size: 30, max: 1, color: '#6b3a22' }); font(f.s, 900); cx.textAlign = 'center'; cx.fillStyle = INK; cx.fillText(f.r[0], W / 2, 138); }
  return { board, corner, subtitle, pin, stamp, plate };
}
