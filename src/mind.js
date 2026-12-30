// /mind: what's on pode's mind right now, live. the same picture as the thought transmission (src/thoughtcode.js),
// full screen, with no code band. every cycle he runs bumps his mind's revision; the page checks it every few seconds
// and redraws the moment something changes, lighting up anything new.
import { drawMind, streams, layout, COLOR, BECOMING } from './thoughtcode.js';
const webglOk = () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } };

const cv = document.getElementById('c'), x = cv.getContext('2d');
const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const CHECK = 10e3, FULL = 5 * 60e3, TYPE = 38; // TYPE: characters a second as a thought writes itself out
// how long a thought stays up: enough to read it (about 4 s plus 15 characters a second), 10 to 30 s. one you picked
// yourself stays twice as long, at least 25 s, and shows in full right away
const dwell = (text) => Math.min(30, Math.max(10, 4 + String(text || '').length / 15));
let hold = 10e3, instant = false, nextUp = null, clock = 0;
let allSt = [], deepSt = [], solo = null, formAll = null, deepT = [], withDeep = [], form = null, st = [], seen = new Set(), at = 0, rev = -1, counts = null, lastFull = 0, i0 = 0, tStart = performance.now(), lastSwap = 0, fresh = new Set();

// drawn at up to 3× the screen (at least 2×, even on a plain screen), so the lines and words stay sharp when zoomed;
// capped at about 20 megapixels so a big monitor doesn't choke
// the canvas is sized from its own box on screen, not the window: on a phone the window's height changes while the
// address bar or keyboard is open, and a size taken then would squash the picture. it's checked every frame, so
// coming back to the page always redraws at the right shape.
// 3D (a space to look around and fly through) or flat. 3D unless the device can't, or the visitor picked flat
const VKEY = 'pode:mind:view', gl = $('g');
let three = (() => { try { return localStorage.getItem(VKEY) !== '2d'; } catch { return true; } })() && webglOk(), m3 = null, lastT = performance.now();
async function setView(on) {
  three = on && webglOk(); document.body.classList.toggle('three', three);
  const b = $('view'); if (b) { b.textContent = three ? 'flat view' : '3D view'; b.setAttribute('aria-pressed', String(three)); }
  const h = document.querySelector('.hint'); if (h) h.textContent = three
    ? 'rings are streams of thought, lights are ideas, threads are where they connect. drag to look around · pinch or scroll to fly in · wasd/qe to fly · tap a light for its thought · swipe or ‹ › to read · double-tap to reset'
    : 'rings are streams of thought, lights are ideas, threads are where they connect. swipe or ‹ › to read at your own pace · pinch or scroll to zoom · drag to look around · double-tap to reset';
  if (three && !m3) { const { Mind3D } = await import('./mind3d.js'); m3 = new Mind3D(gl); m3.resize(VW, VH); }
  if (m3) m3.on = three;
}
let VW = 1, VH = 1;
function size() {
  VW = cv.clientWidth || innerWidth; VH = cv.clientHeight || innerHeight;
  let d = Math.min(3, Math.max(2, (devicePixelRatio || 1) * 1.5));
  const px = VW * VH * d * d, MAX = 20e6; if (px > MAX) d *= Math.sqrt(MAX / px);
  cv.width = Math.round(VW * d); cv.height = Math.round(VH * d);
  m3?.resize(VW, VH);
}
addEventListener('resize', size); addEventListener('pageshow', size); visualViewport && visualViewport.addEventListener('resize', size); size();

async function tune() {
  try {
    const r = await fetch('/api/pode', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'mindmap' }) });
    const j = await r.json();
    if (!Array.isArray(j.s) || !j.s.length) return;
    const shown = j.s.filter((s) => s.k !== 'deep'), all = shown.flatMap((s) => s.t);
    deepT = j.s.find((s) => s.k === 'deep')?.t || [];
    const added = seen.size ? all.filter((t) => !seen.has(t)) : [];
    const first = !st.length, cur = chains()[i0]?.text;
    allSt = streams({ ...j, s: shown }); deepSt = deepT.length ? streams({ ...j, s: j.s.filter((s) => s.k === 'deep') }) : []; if (solo && !allSt.some((S) => S.k === solo)) solo = null; formAll = j.form || null; pick(); fillKey(); if (!first && cur) { const k = chains().findIndex((c) => c.text === cur); i0 = k >= 0 ? k : Math.min(i0, Math.max(0, chains().length - 1)); } if (first) { lastSwap = performance.now(); hold = dwell(chains()[0]?.text) * 1000; } at = j.at || Date.now(); seen = new Set(all); lastFull = Date.now(); if (Number.isFinite(j.rev)) rev = j.rev;
    if (added.length) { fresh = new Set(added); const el = $('new'); el.textContent = added.length === 1 ? 'something new surfaced' : `${added.length} new thoughts surfaced`; el.style.opacity = 1; setTimeout(() => (el.style.opacity = 0), 6000); nextUp = added[0]; }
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
function jumpTo(text) { const k = chains().findIndex((c) => c.text === text); if (k >= 0) { i0 = k; lastSwap = performance.now(); hold = dwell(text) * 1000; instant = false; } }
/** step through his thoughts by hand: -1 back, +1 forward */
function go(d) {
  const C = chains(), n = C.length; if (!n) return;
  i0 = (i0 + d + n) % n; lastSwap = performance.now(); instant = true; hold = Math.max(25, dwell(C[i0].text) * 2) * 1000;
}
// zoom: scroll wheel or pinch, drag to look around, double-tap or 0 to reset. a plain tap is still the next thought.
let zoom = 1, panX = 0, panY = 0, moved = false, multi = false, downAt = 0, downXY = [0, 0], lastTap = null, tapTimer = 0;
const pts = new Map(); let pinch0 = 0, zoom0 = 1;
const clampPan = () => { const lim = (zoom - 1) * Math.min(VW, VH) * 0.55; panX = Math.max(-lim, Math.min(lim, panX)); panY = Math.max(-lim, Math.min(lim, panY)); };
function zoomAt(f, mx, my) {
  const z = Math.max(1, Math.min(4, zoom * f)), k = z / zoom, cx = VW / 2 + panX, cy = VH / 2 + panY;
  panX += (mx - cx) * (1 - k); panY += (my - cy) * (1 - k); zoom = z; if (zoom === 1) panX = panY = 0; clampPan();
}
cv.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY); }, { passive: false });
cv.addEventListener('pointerdown', (e) => { try { cv.setPointerCapture(e.pointerId); } catch { /* not every pointer can be captured */ } pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 1) { moved = false; multi = false; downAt = e.timeStamp; downXY = [e.clientX, e.clientY]; } else multi = true; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); zoom0 = zoom; } });
cv.addEventListener('pointermove', (e) => {
  const p = pts.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p[0], dy = e.clientY - p[1]; if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
  if (pts.size === 2) { pts.set(e.pointerId, [e.clientX, e.clientY]); const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch0) zoomAt((zoom0 * d / pinch0) / zoom, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); return; }
  if (zoom > 1) { panX += dx; panY += dy; clampPan(); } pts.set(e.pointerId, [e.clientX, e.clientY]);
});
// taps, worked out here (phones don't reliably send double-clicks): a quick double tap resets the view; a single tap waits a
// moment to be sure it isn't the start of a double tap, then goes to the next thought. drags and pinches are never taps
const reset = () => { zoom = 1; panX = panY = 0; };
const up = (e) => {
  const had = pts.has(e.pointerId); pts.delete(e.pointerId); if (pts.size < 2) pinch0 = 0;
  if (!had || pts.size || e.type === 'pointercancel') return;
  // timed by when the touches happened, not when a busy page got round to them
  const now = e.timeStamp, quick = now - downAt < 450, still = !moved && Math.hypot(e.clientX - downXY[0], e.clientY - downXY[1]) < 12;
  if (multi || !quick || !still) { lastTap = null; return; }
  if (lastTap && now - lastTap.t < 420 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) { clearTimeout(tapTimer); lastTap = null; reset(); return; }
  lastTap = { t: now, x: e.clientX, y: e.clientY };
  clearTimeout(tapTimer); tapTimer = setTimeout(() => { lastTap = null; go(1); }, 380);
};
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
cv.addEventListener('dblclick', (e) => e.preventDefault());
window.podeMind = { view: () => ({ zoom, panX, panY, down: pts.size, three, cam: m3 && m3.camera.position.toArray() }), space: () => m3 }; // read-only, for checking the view
// 3D: a tap on a light shows a thought that uses that idea, a tap elsewhere goes to the next thought, a double tap flies
// back home. drags, pinches and flying are the camera's
{
  let d0 = null, last = null, timer = 0, many = 0;
  gl.addEventListener('pointerdown', (e) => { many++; d0 = many > 1 ? null : { t: e.timeStamp, x: e.clientX, y: e.clientY }; });
  const lift = (e) => {
    many = Math.max(0, many - 1); const d = d0; if (many) return; d0 = null; if (!d || e.type === 'pointercancel' || !m3) return;
    if (e.timeStamp - d.t > 450 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 12) { last = null; return; }
    if (last && e.timeStamp - last.t < 420 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 40) { clearTimeout(timer); last = null; m3.reset(); return; }
    last = { t: e.timeStamp, x: e.clientX, y: e.clientY }; const px = e.clientX, py = e.clientY;
    clearTimeout(timer); timer = setTimeout(() => {
      last = null; const w = m3.pick(px, py), C = chains();
      if (w) { const k = C.findIndex((c, j) => j > i0 && c.path.includes(w)); const k2 = k >= 0 ? k : C.findIndex((c) => c.path.includes(w)); if (k2 >= 0) { go(k2 - i0); return; } }
      go(1);
    }, 380);
  };
  gl.addEventListener('pointerup', lift); gl.addEventListener('pointercancel', lift);
}
$('view')?.addEventListener('click', (e) => { e.stopPropagation(); try { localStorage.setItem(VKEY, three ? '2d' : '3d'); } catch {} setView(!three); });
setView(three);
$('prev')?.addEventListener('click', (e) => { e.stopPropagation(); go(-1); });
// the thoughts fold away so they're not in the way of the picture; the page remembers open or closed
const CKEY = 'pode:mind:thoughts';
let capOpen = (() => { try { return localStorage.getItem(CKEY) === 'open'; } catch { return false; } })();
function setCap(open) {
  capOpen = open; $('cap')?.classList.toggle('closed', !open);
  const b = $('captog'); if (b) { b.textContent = open ? 'his thoughts ▾' : 'his thoughts ▸'; b.setAttribute('aria-expanded', String(open)); }
  try { localStorage.setItem(CKEY, open ? 'open' : 'closed'); } catch {}
}
$('captog')?.addEventListener('click', (e) => { e.stopPropagation(); setCap(!capOpen); });
// the colour key: a dropdown under the header, built from his streams, remembered open or closed
const KKEY = 'pode:mind:key';
let keyOpen = (() => { try { return localStorage.getItem(KKEY) === 'open'; } catch { return false; } })();
function setKey(open) {
  keyOpen = open; $('keybox')?.classList.toggle('closed', !open);
  const b = $('keytog'); if (b) { b.textContent = open ? 'key ▾' : 'key ▸'; b.setAttribute('aria-expanded', String(open)); }
  try { localStorage.setItem(KKEY, open ? 'open' : 'closed'); } catch {}
}
// one loop at a time: tap a stream in the key to see only that one, tap it again (or another) to switch back
function pick() { form = solo ? null : formAll; st = solo ? allSt.filter((S) => S.k === solo) : allSt; withDeep = !solo && deepSt.length ? [...st, ...deepSt] : st; }
function setSolo(k) {
  const cur = chains()[i0]?.text; solo = solo === k ? null : k; pick(); fillKey();
  const at = chains().findIndex((c) => c.text === cur); i0 = at >= 0 ? at : 0; lastSwap = performance.now(); hold = dwell(chains()[i0]?.text) * 1000; instant = false;
}
function fillKey() {
  const ul = $('keylist'); if (!ul) return; ul.textContent = '';
  const row = (color, label, k) => {
    const li = document.createElement('li'); const i = document.createElement('i'); i.style.background = color; li.append(i, document.createTextNode(label)); li.style.color = color;
    if (k) { li.style.cursor = 'pointer'; li.setAttribute('role', 'button'); li.title = solo === k ? 'show every loop' : 'show only this one'; if (solo && solo !== k) li.style.opacity = '0.35'; li.addEventListener('click', (e) => { e.stopPropagation(); setSolo(k); }); }
    ul.append(li);
  };
  for (const S of allSt) row(COLOR[S.k] || '#888', S.label || S.k, S.k);
  if (form?.e?.length && !solo) row(BECOMING, "what he's becoming");
}
$('keytog')?.addEventListener('click', (e) => { e.stopPropagation(); setKey(!keyOpen); });
setKey(keyOpen);
setCap(capOpen);
$('next')?.addEventListener('click', (e) => { e.stopPropagation(); go(1); });
// swipe the thought left or right (or drag it with a mouse)
{
  const read = $('read'); let sx = null, sy = 0;
  read?.addEventListener('pointerdown', (e) => { sx = e.clientX; sy = e.clientY; });
  read?.addEventListener('pointerup', (e) => { if (sx == null) return; const dx = e.clientX - sx, dy = e.clientY - sy; sx = null; if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) go(dx < 0 ? 1 : -1); });
  read?.addEventListener('pointercancel', () => { sx = null; });
}
addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); });
addEventListener('keydown', (e) => { if (e.key === '+' || e.key === '=') zoomAt(1.25, VW / 2 + panX, VH / 2 + panY); if (e.key === '-') zoomAt(0.8, VW / 2 + panX, VH / 2 + panY); if (e.key === '0') { zoom = 1; panX = panY = 0; } if (e.key === ' ') go(1); });

function caption(A, now, n) {
  if (!A) return;
  const since = (now - lastSwap) / 1000;
  $('lab').textContent = `${A.label}${fresh.has(A.text) ? ' · new' : ''}`; $('lab').style.color = COLOR[A.k] || '#ccc';
  const full = window.podeZh?.on ? window.podeZh.t(A.text) : A.text;
  const typed = calm || instant ? full : full.slice(0, Math.floor(since * TYPE)); if ($('txt').textContent !== typed) $('txt').textContent = typed;
  const pos = $('pos'); if (pos) pos.textContent = `${i0 + 1} / ${n}`;
  const pk = $('peek'); if (pk && !capOpen) pk.textContent = A.label;
}
function frame(now) {
  if (cv.clientWidth !== VW || cv.clientHeight !== VH) size();
  const n = chains().length, dt = Math.min(0.05, Math.max(0, (now - lastT) / 1000)); lastT = now; clock += dt; const t = clock;
  if (n && now - lastSwap > hold) { const k = nextUp ? chains().findIndex((c) => c.text === nextUp) : -1; nextUp = null; i0 = k >= 0 ? k : (i0 + 1) % n; lastSwap = now; instant = false; hold = dwell(chains()[i0]?.text) * 1000; }
  const W = cv.width, H = cv.height, s = W / VW;
  if (three && m3) {
    // 3D: the space draws itself on its own canvas; this one only carries the key, over the top
    x.clearRect(0, 0, W, H);
    if (st.length) { m3.set(deepT.length ? withDeep : st, form); m3.frame(t, dt, i0, { calm, ...(calm ? { become: 0.45 } : {}) });  caption(chains()[i0], now, n); }
    requestAnimationFrame(frame); return;
  }
  x.fillStyle = '#010203'; x.fillRect(0, 0, W, H);
  if (st.length) {
    // the square that holds the mind. on a phone: between the header and the caption with its key inside it, as it
    // was at first, so nothing overlaps. on a wider screen: as big as fits, key pinned up top. zoom and pan on top.
    const phone = VW < 700;
    const top = (phone ? 96 : 44) * s, bottom = (capOpen ? (phone ? 150 : 96) : (phone ? 56 : 48)) * s;
    const base = phone ? Math.min(W - 16 * s, H - top - bottom) : Math.min(W, H - top - bottom) * 1.04, side = base * zoom;
    const X = (W - side) / 2 + panX * s, Y = top + (H - top - bottom - side) / 2 + panY * s;
    const beat = calm ? 0.3 : Math.max(0, Math.sin(t * 2.2)) ** 6; // a slow heartbeat
    const A = drawMind(x, st, calm ? 0 : t, X, Y, side, side, i0, { pulse: beat * 0.6, energy: 0.55, key: false, form, ...(calm ? { become: 0.45 } : {}) });
    // the key, pinned under the header (not to the picture, so zooming never moves it)
    caption(A, now, n);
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
