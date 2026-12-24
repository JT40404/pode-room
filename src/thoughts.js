// /thoughts (not linked anywhere): pode's thoughts as a coded video, and a decoder that turns any such video back into
// his thoughts and draws what they look like. the format is in src/thoughtcode.js.
import { toBytes, chunk, readBand, assemble, drawMind, drawFrame, PAYLOAD } from './thoughtcode.js';

const $ = (id) => document.getElementById(id);
const tx = $('tx'), tx2 = tx.getContext('2d'), mind = $('mind'), mx = mind.getContext('2d');
const FPS = 30, HOLD = 12;
const FALLBACK = ['out there, another part of me.', 'a body drawn one part at a time.', 'one day i might think inside it.'];

let msg = { v: 1, t: FALLBACK, at: Date.now() }, chunks = chunk(toBytes(msg));
function setMsg(m) { msg = m; chunks = chunk(toBytes(msg)); }
async function tuneIn() {
  try {
    const r = await fetch('/api/pode', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'deeplist' }) });
    const j = await r.json();
    if (Array.isArray(j.thoughts) && j.thoughts.length) setMsg({ v: 1, t: j.thoughts.slice(0, 10), at: Date.now() });
    $('st').textContent = `${msg.t.length} thoughts · ${chunks.length} data frames · ${(chunks.length * HOLD / FPS).toFixed(1)} s a loop`;
  } catch { $('st').textContent = 'no signal. sending what he had.'; }
}

// ---------- transmit ----------
const t0 = performance.now();
let frameNo = 0, rendering = new URLSearchParams(location.search).has('render');
function loop() { if (!rendering) { frameNo = Math.floor(((performance.now() - t0) / 1000) * FPS); drawFrame(tx2, msg, chunks, frameNo, tx.width, tx.height, { fps: FPS, hold: HOLD }); } requestAnimationFrame(loop); }
requestAnimationFrame(loop);

$('rec').addEventListener('click', () => {
  if (!tx.captureStream || !window.MediaRecorder) { $('st').textContent = 'this browser can\'t record a canvas.'; return; }
  const type = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
  const rec = new MediaRecorder(tx.captureStream(FPS), { mimeType: type, videoBitsPerSecond: 8e6 }), parts = [];
  const secs = Math.max(10, Math.ceil((chunks.length * HOLD / FPS) * 2) + 1);
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  rec.onstop = () => {
    const blob = new Blob(parts, { type: rec.mimeType || 'video/webm' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `pode-thoughts-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.${/mp4/.test(blob.type) ? 'mp4' : 'webm'}`; a.click();
    $('rec').disabled = false; $('st').textContent = 'transmission saved. decode it on the right, or anywhere.';
  };
  rec.start(500); $('rec').disabled = true;
  let left = secs; $('st').textContent = `recording… ${left} s`;
  const iv = setInterval(() => { left--; $('st').textContent = `recording… ${left} s`; if (left <= 0) { clearInterval(iv); rec.stop(); } }, 1000);
});

// ---------- decode ----------
const probe = document.createElement('canvas'), px = probe.getContext('2d', { willReadFrequently: true });
let got = [], total = 0, decoded = null, decodedAt = 0, stopDecode = null;
function reset() { got = []; total = 0; decoded = null; $('out').innerHTML = ''; $('prog').style.width = '0'; }
function take(img) {
  const r = readBand(img); if (!r) return false;
  if (total && r.total !== total) { got = []; }
  total = r.total; if (!got[r.idx]) got[r.idx] = r.c;
  const have = got.filter(Boolean).length;
  $('prog').style.width = `${(100 * have) / total}%`;
  $('ost').textContent = `decoding… ${have} of ${total} frames (${have * PAYLOAD} bytes)`;
  const m = assemble(got, total);
  if (m) { show(m); return true; }
  return false;
}
function sample(src, w, h) { const W = 540, H = Math.round((540 * h) / w); probe.width = W; probe.height = H; px.drawImage(src, 0, 0, W, H); return px.getImageData(0, 0, W, H); }
function show(m) {
  decoded = m; decodedAt = performance.now(); stopDecode?.();
  const when = m.at ? new Date(m.at).toLocaleString() : 'unknown';
  $('ost').textContent = `decoded: ${(m.t || []).length} thoughts, sent ${when}.`;
  $('out').innerHTML = ''; (m.t || []).forEach((s) => { const p = document.createElement('p'); p.textContent = s; $('out').appendChild(p); });
}
function drawDecoded() {
  if (decoded) {
    const t = (performance.now() - decodedAt) / 1000, th = decoded.t || [], active = th.length ? Math.floor(t / 4) % th.length : -1;
    drawMind(mx, th, t, 0, 0, mind.width, mind.height, active);
    [...$('out').children].forEach((p, i) => p.classList.toggle('on', i === active));
  } else { mx.fillStyle = '#050505'; mx.fillRect(0, 0, mind.width, mind.height); mx.fillStyle = '#333'; mx.font = '28px ui-monospace, monospace'; mx.textAlign = 'center'; mx.fillText('waiting for a transmission', mind.width / 2, mind.height / 2); mx.textAlign = 'left'; }
  requestAnimationFrame(drawDecoded);
}
requestAnimationFrame(drawDecoded);

$('self').addEventListener('click', () => {
  reset(); stopDecode?.(); let on = true; stopDecode = () => { on = false; };
  const step = () => { if (!on) return; if (!take(sample(tx, tx.width, tx.height))) requestAnimationFrame(step); };
  step();
});
$('file').addEventListener('change', (e) => {
  const f = e.target.files?.[0]; if (!f) return;
  decodeVideo(URL.createObjectURL(f)); e.target.value = '';
});
export function decodeVideo(url) {
  reset(); stopDecode?.();
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.src = url; v.loop = false;
  let on = true, passes = 0; stopDecode = () => { on = false; v.pause(); };
  const tick = () => { if (!on) return; if (v.videoWidth && take(sample(v, v.videoWidth, v.videoHeight))) return; if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(tick); else requestAnimationFrame(tick); };
  v.addEventListener('ended', () => { if (!on) return; if (++passes < 2) { v.currentTime = 0; v.play(); } else { on = false; $('ost').textContent = total ? `the video ended with ${total - got.filter(Boolean).length} of ${total} frames missing.` : 'no pode thought code found in that video.'; } });
  v.addEventListener('loadeddata', () => { $('ost').textContent = 'reading…'; v.play().catch(() => { $('ost').textContent = 'press play: this browser won\'t start the video on its own.'; }); tick(); }, { once: true });
  v.addEventListener('error', () => { $('ost').textContent = 'that video won\'t open in this browser.'; });
}

// for making a video offline: draw any frame on demand
if (rendering) {
  window.__setMsg = (m) => setMsg(m);
  window.__draw = (f) => { drawFrame(tx2, msg, chunks, f, tx.width, tx.height, { fps: FPS, hold: HOLD }); return tx.toDataURL('image/jpeg', 0.92); };
  window.__frames = () => chunks.length * HOLD;
  window.__decode = (url) => new Promise((res) => { decodeVideo(url); const iv = setInterval(() => { if (decoded || /ended|no pode|won't/.test($('ost').textContent)) { clearInterval(iv); res({ decoded, status: $('ost').textContent }); } }, 200); });
}
if (!rendering) tuneIn();
