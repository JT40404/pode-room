// /mind: what's on pode's mind right now, live. the same picture as the thought transmission (src/thoughtcode.js),
// full screen, with no code band. every cycle he runs bumps his mind's revision; the page checks it every few seconds
// and redraws the moment something changes, lighting up anything new.
import { drawMind, streams, layout, COLOR } from './thoughtcode.js';

const cv = document.getElementById('c'), x = cv.getContext('2d');
const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SECS = 7, CHECK = 10e3, FULL = 5 * 60e3;
let st = [], seen = new Set(), at = 0, rev = -1, counts = null, lastFull = 0, i0 = 0, tStart = performance.now(), lastSwap = 0, fresh = new Set();

function size() { const d = Math.min(2, devicePixelRatio || 1); cv.width = Math.round(innerWidth * d); cv.height = Math.round(innerHeight * d); }
addEventListener('resize', size); size();

async function tune() {
  try {
    const r = await fetch('/api/pode', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'mindmap' }) });
    const j = await r.json();
    if (!Array.isArray(j.s) || !j.s.length) return;
    const all = j.s.flatMap((s) => s.t);
    const added = seen.size ? all.filter((t) => !seen.has(t)) : [];
    st = streams(j); at = j.at || Date.now(); seen = new Set(all); lastFull = Date.now(); if (Number.isFinite(j.rev)) rev = j.rev;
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
cv.addEventListener('click', () => { const n = chains().length; if (n) { i0 = (i0 + 1) % n; lastSwap = performance.now(); } });
addEventListener('keydown', (e) => { const n = chains().length; if (!n) return; if (e.key === 'ArrowRight' || e.key === ' ') { i0 = (i0 + 1) % n; lastSwap = performance.now(); } if (e.key === 'ArrowLeft') { i0 = (i0 - 1 + n) % n; lastSwap = performance.now(); } });

function frame(now) {
  const t = (now - tStart) / 1000, n = chains().length;
  if (n && now - lastSwap > SECS * 1000) { i0 = (i0 + 1) % n; lastSwap = now; }
  const W = cv.width, H = cv.height, s = W / innerWidth;
  x.fillStyle = '#010203'; x.fillRect(0, 0, W, H);
  if (st.length) {
    // the square that holds the mind: as big as fits between the header and the caption
    const top = 96 * s, bottom = 150 * s, side = Math.min(W - 16 * s, H - top - bottom);
    const X = (W - side) / 2, Y = top + (H - top - bottom - side) / 2;
    const beat = calm ? 0.3 : Math.max(0, Math.sin(t * 2.2)) ** 6; // a slow heartbeat
    const A = drawMind(x, st, calm ? 0 : t, X, Y, side, side, i0, { pulse: beat * 0.6, energy: 0.55, key: true });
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
