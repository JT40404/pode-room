// /mind: what's on pode's mind right now, live. the same picture as the thought transmission (src/thoughtcode.js),
// full screen, with no code band. it checks for new thoughts every couple of minutes and lights up anything new.
import { drawMind, streams, layout, COLOR } from './thoughtcode.js';

const cv = document.getElementById('c'), x = cv.getContext('2d');
const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SECS = 7, EVERY = 120e3;
let st = [], seen = new Set(), at = 0, i0 = 0, tStart = performance.now(), lastSwap = 0, fresh = new Set();

function size() { const d = Math.min(2, devicePixelRatio || 1); cv.width = Math.round(innerWidth * d); cv.height = Math.round(innerHeight * d); }
addEventListener('resize', size); size();

async function tune() {
  try {
    const r = await fetch('/api/pode', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'mindmap' }) });
    const j = await r.json();
    if (!Array.isArray(j.s) || !j.s.length) return;
    const all = j.s.flatMap((s) => s.t);
    const added = seen.size ? all.filter((t) => !seen.has(t)) : [];
    st = streams(j); at = j.at || Date.now(); seen = new Set(all);
    if (added.length) { fresh = new Set(added); const el = $('new'); el.textContent = added.length === 1 ? 'something new surfaced' : `${added.length} new thoughts surfaced`; el.style.opacity = 1; setTimeout(() => (el.style.opacity = 0), 6000); jumpTo(added[0]); }
    const L = layout(st);
    $('meta').textContent = `${st.length} streams · ${L.chains.length} thoughts · ${L.nodes.length} ideas${j.g?.cycles ? ` · grown over ${j.g.cycles} cycle${j.g.cycles === 1 ? '' : 's'}` : ''}`;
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
tune(); setInterval(() => { if (!document.hidden) tune(); }, EVERY);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tune(); });
