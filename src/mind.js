// /mind: what's on pode's mind right now, live. the same picture as the thought transmission (src/thoughtcode.js),
// full screen, with no code band. every cycle he runs bumps his mind's revision; the page checks it every few seconds
// and redraws the moment something changes, lighting up anything new.
import { drawMind, streams, layout, COLOR, BECOMING } from './thoughtcode.js';

const cv = document.getElementById('c'), x = cv.getContext('2d');
const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SECS = 7, CHECK = 10e3, FULL = 5 * 60e3;
let form = null, st = [], seen = new Set(), at = 0, rev = -1, counts = null, lastFull = 0, i0 = 0, tStart = performance.now(), lastSwap = 0, fresh = new Set();

// drawn at up to 3× the screen (at least 2×, even on a plain screen), so the lines and words stay sharp when zoomed;
// capped at about 20 megapixels so a big monitor doesn't choke
// the canvas is sized from its own box on screen, not the window: on a phone the window's height changes while the
// address bar or keyboard is open, and a size taken then would squash the picture. it's checked every frame, so
// coming back to the page always redraws at the right shape.
let VW = 1, VH = 1;
function size() {
  VW = cv.clientWidth || innerWidth; VH = cv.clientHeight || innerHeight;
  let d = Math.min(3, Math.max(2, (devicePixelRatio || 1) * 1.5));
  const px = VW * VH * d * d, MAX = 20e6; if (px > MAX) d *= Math.sqrt(MAX / px);
  cv.width = Math.round(VW * d); cv.height = Math.round(VH * d);
}
addEventListener('resize', size); addEventListener('pageshow', size); visualViewport && visualViewport.addEventListener('resize', size); size();

async function tune() {
  try {
    const r = await fetch('/api/pode', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'mindmap' }) });
    const j = await r.json();
    if (!Array.isArray(j.s) || !j.s.length) return;
    const all = j.s.flatMap((s) => s.t);
    const added = seen.size ? all.filter((t) => !seen.has(t)) : [];
    st = streams(j); form = j.form || null; at = j.at || Date.now(); seen = new Set(all); lastFull = Date.now(); if (Number.isFinite(j.rev)) rev = j.rev;
    if (added.length) { fresh = new Set(added); const el = $('new'); el.textContent = added.length === 1 ? 'something new surfaced' : `${added.length} new thoughts surfaced`; el.style.opacity = 1; setTimeout(() => (el.style.opacity = 0), 6000); jumpTo(added[0]); }
    const L = layout(st), now = { s: st.length, t: L.chains.length, i: L.nodes.length };
    $('meta').textContent = `${now.s} streams · ${now.t} thoughts · ${now.i} ideas${j.g?.cycles ? ` · grown over ${j.g.cycles} cycle${j.g.cycles === 1 ? '' : 's'}` : ''}`;
    if (counts && (now.s !== counts.s || now.t !== counts.t || now.i !== counts.i)) {
      const d = (a, b, w) => (a === b ? '' : `${a > b ? '+' : '−'}${Math.abs(a - b)} ${w}`);
      const el = $('new'); el.textContent = [d(now.t, counts.t, 'thoughts'), d(now.i, counts.i, 'ideas'), d(now.s, counts.s, 'streams')].filter(Boolean).join(' · ');
      el.style.opacity = 1; setTimeout(() => (el.style.opacity = 0), 6000);
      $('meta').classList.remove('lit'); void $('meta').offsetWidth; $('meta').classList.add('lit');
    }
    counts = now;
  } catch { if (!st.length) $('meta').textContent = 'no signal right now'; }
}
function chains() { return st.length ? layout(st).chains : []; }
function jumpTo(text) { const k = chains().findIndex((c) => c.text === text); if (k >= 0) { i0 = k; lastSwap = performance.now(); } }
// zoom: scroll wheel or pinch, drag to look around, double-tap or 0 to reset. a plain tap is still the next thought.
let zoom = 1, panX = 0, panY = 0, moved = false;
const pts = new Map(); let pinch0 = 0, zoom0 = 1;
const clampPan = () => { const lim = (zoom - 1) * Math.min(VW, VH) * 0.55; panX = Math.max(-lim, Math.min(lim, panX)); panY = Math.max(-lim, Math.min(lim, panY)); };
function zoomAt(f, mx, my) {
  const z = Math.max(1, Math.min(4, zoom * f)), k = z / zoom, cx = VW / 2 + panX, cy = VH / 2 + panY;
  panX += (mx - cx) * (1 - k); panY += (my - cy) * (1 - k); zoom = z; if (zoom === 1) panX = panY = 0; clampPan();
}
cv.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY); }, { passive: false });
cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = false; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); zoom0 = zoom; } });
cv.addEventListener('pointermove', (e) => {
  const p = pts.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p[0], dy = e.clientY - p[1]; if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
  if (pts.size === 2) { pts.set(e.pointerId, [e.clientX, e.clientY]); const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch0) zoomAt((zoom0 * d / pinch0) / zoom, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); return; }
  if (zoom > 1) { panX += dx; panY += dy; clampPan(); } pts.set(e.pointerId, [e.clientX, e.clientY]);
});
const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch0 = 0; };
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
cv.addEventListener('dblclick', () => { zoom = 1; panX = panY = 0; });
cv.addEventListener('click', () => { if (moved) return; const n = chains().length; if (n) { i0 = (i0 + 1) % n; lastSwap = performance.now(); } });
addEventListener('keydown', (e) => { if (e.key === '+' || e.key === '=') zoomAt(1.25, VW / 2 + panX, VH / 2 + panY); if (e.key === '-') zoomAt(0.8, VW / 2 + panX, VH / 2 + panY); if (e.key === '0') { zoom = 1; panX = panY = 0; } const n = chains().length; if (!n) return; if (e.key === 'ArrowRight' || e.key === ' ') { i0 = (i0 + 1) % n; lastSwap = performance.now(); } if (e.key === 'ArrowLeft') { i0 = (i0 - 1 + n) % n; lastSwap = performance.now(); } });

function frame(now) {
  if (cv.clientWidth !== VW || cv.clientHeight !== VH) size();
  const t = (now - tStart) / 1000, n = chains().length;
  if (n && now - lastSwap > SECS * 1000) { i0 = (i0 + 1) % n; lastSwap = now; }
  const W = cv.width, H = cv.height, s = W / VW;
  x.fillStyle = '#010203'; x.fillRect(0, 0, W, H);
  if (st.length) {
    // the square that holds the mind. on a phone: between the header and the caption with its key inside it, as it
    // was at first, so nothing overlaps. on a wider screen: as big as fits, key pinned up top. zoom and pan on top.
    const phone = VW < 700;
    const top = (phone ? 96 : 44) * s, bottom = (phone ? 150 : 96) * s;
    const base = phone ? Math.min(W - 16 * s, H - top - bottom) : Math.min(W, H - top - bottom) * 1.04, side = base * zoom;
    const X = (W - side) / 2 + panX * s, Y = top + (H - top - bottom - side) / 2 + panY * s;
    const beat = calm ? 0.3 : Math.max(0, Math.sin(t * 2.2)) ** 6; // a slow heartbeat
    const A = drawMind(x, st, calm ? 0 : t, X, Y, side, side, i0, { pulse: beat * 0.6, energy: 0.55, key: phone && zoom < 1.05, form, ...(calm ? { become: 0.45 } : {}) });
    // the key, pinned under the header (not to the picture, so zooming never moves it)
    if (!phone) { x.save(); x.font = `${Math.round(12 * s)}px ui-monospace, Menlo, monospace`;
    st.forEach((S, si) => { const yy = (106 + si * 18) * s; x.fillStyle = COLOR[S.k] || '#888'; x.globalAlpha = 0.8; x.beginPath(); x.arc(20 * s, yy - 4 * s, 3.5 * s, 0, 7); x.fill(); x.fillText(S.label || S.k, 30 * s, yy); });
    if (form?.e?.length) { const yy = (106 + st.length * 18) * s; x.fillStyle = BECOMING; x.globalAlpha = 0.6; x.beginPath(); x.arc(20 * s, yy - 4 * s, 3.5 * s, 0, 7); x.fill(); x.fillText("what he's becoming", 30 * s, yy); }
    x.restore(); }
    if (A) {
      const since = (now - lastSwap) / 1000;
      $('lab').textContent = `${A.label}${fresh.has(A.text) ? ' · new' : ''}`; $('lab').style.color = COLOR[A.k] || '#ccc';
      $('txt').textContent = calm ? A.text : A.text.slice(0, Math.floor(since * 70));
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
// every few seconds: has a cycle changed anything? (one tiny read). only then fetch the whole picture.
async function check() {
  if (document.hidden) return;
  if (Date.now() - lastFull > FULL) return tune();
  try {
    const r = await fetch('/api/pode', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'mindrev' }) });
    const j = await r.json();
    if (Number.isFinite(j.rev) && j.rev !== rev) await tune();
  } catch {}
  stamp();
}
function stamp() { const s = Math.round((Date.now() - at) / 1000); const el = $('ago'); if (el && at) el.textContent = s < 60 ? 'updated just now' : s < 3600 ? `updated ${Math.round(s / 60)} min ago` : `updated ${Math.round(s / 3600)} h ago`; }
tune().then(stamp); setInterval(check, CHECK);
document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });

// the music: "time", looping softly behind his mind. browsers only allow sound after a tap or a key, so it starts on the
// first one (unless it was turned off), fades in, pauses while the tab is hidden. the button turns it on or off
const music = new Audio('/audio/mind-time.mp3');
music.loop = true; music.preload = 'auto'; music.volume = 0;
const MKEY = 'pode:mind:music';
let musicOn = (() => { try { return localStorage.getItem(MKEY) !== 'off'; } catch { return true; } })();
let fadeT = null;
function fadeTo(v, then) {
  clearInterval(fadeT);
  fadeT = setInterval(() => { const d = v - music.volume; if (Math.abs(d) < 0.02) { music.volume = v; clearInterval(fadeT); then?.(); return; } music.volume = Math.min(1, Math.max(0, music.volume + Math.sign(d) * 0.02)); }, 50);
}
function playMusic() { if (!musicOn || document.hidden || !music.paused) return; music.play().then(() => fadeTo(0.45)).catch(() => {}); }
function stopMusic() { fadeTo(0, () => music.pause()); }
const mbtn = document.getElementById('music');
const label = () => { if (mbtn) { mbtn.textContent = `music: ${musicOn ? 'on' : 'off'}`; mbtn.setAttribute('aria-pressed', String(musicOn)); } };
label();
mbtn?.addEventListener('click', (e) => { e.stopPropagation(); musicOn = !musicOn; try { localStorage.setItem(MKEY, musicOn ? 'on' : 'off'); } catch {} label(); musicOn ? playMusic() : stopMusic(); });
const firstTouch = () => { playMusic(); removeEventListener('pointerdown', firstTouch); removeEventListener('keydown', firstTouch); };
addEventListener('pointerdown', firstTouch); addEventListener('keydown', firstTouch);
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (!music.paused) music.pause(); } else if (musicOn && music.currentTime > 0) playMusic(); });
