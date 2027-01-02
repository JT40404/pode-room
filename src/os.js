// /os/: a pc emulator with pode os on its disk. what pode has written so far is read from the site and compiled into it after it boots.
import { loadMind } from './mindpack.js';
const $ = (id) => document.getElementById(id), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
let pc = null, ready = false, lib = [], mind = []; const queue = [];
const TRY = [['press a message', 'press("the plant saw everything")'], ['eat 80% of it', 'bite(80)'], ['read it back', 'develop()'], ['draw the fractal', 'wipe() ; carpet(6, 6, 243)'], ['see him in 3d', 'bodyturn()'], ["what's on his mind", 'mind()']];
const type = (s) => { heed(s); if (!ready) { queue.push(s); return; } pc.serial0_send(`${s}\n`); };
/** his turning body lets go of the picture window before something else is drawn in it */
// and his file prompt closes first, or the line would land in there (an empty line ends a file that's being written)
let inFiles = '', typedLine = ''; const heed = (s) => { const m = /^\s*(files|asm|front|comp)\s*\(\s*\)\s*$/.exec(s); if (m) inFiles = m[1]; else if (/^(front|comp)$/.test(inFiles) ? !s.trim() : inFiles === 'files' ? /^q/.test(s) : /^\s*(say |bean |make |expect |\w+\()/.test(s)) inFiles = ''; };
const leave = () => { const w = inFiles; inFiles = ''; if (ready && w) pc.serial0_send(w !== 'files' ? '\n\n' : '\nquit\n'); };
const settle = () => { leave(); if (ready && listening && lib.some((p) => p.names?.includes('bodystop'))) type('bodystop()'); };
const keys = { Enter: '\n', Backspace: '\b', ArrowUp: '\x01', ArrowDown: '\x02' };
function press(e) { if (!ready || e.ctrlKey && e.key !== 'c' || e.metaKey || e.altKey || e.key === 'Tab') return; if (listening && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { pull(e.key === 'ArrowLeft' ? -6 : 6, 0); e.preventDefault(); return; } if (e.key === 'Escape' || (e.ctrlKey && e.key === 'c')) { stop(); e.preventDefault(); return; } const k = keys[e.key] || (e.key.length === 1 && e.key >= ' ' && e.key <= '~' ? e.key : ''); if (k) { if (k === '\n') { heed(typedLine); typedLine = ''; } else typedLine = k === '\b' ? typedLine.slice(0, -1) : typedLine + k; pc.serial0_send(k); e.preventDefault(); } }
const stop = () => { inFiles = ''; typedLine = ''; pc?.keyboard_send_scancodes([1, 129]); };
let born = null; // a portrait somebody brought: the machine starts from that one, with its own book and without what the site would add
async function start() {
  inFiles = ''; typedLine = '';
  ready = false; $('wait').hidden = false; $('wait').textContent = 'starting the machine…';
  try {
    if (pc) { await pc.destroy(); pc = null; $('screen').querySelector('canvas').replaceWith(el('canvas')); }
    const lib86 = '/os/libv86.mjs', { V86 } = await import(/* @vite-ignore */ lib86);
    pc = new V86({ wasm_path: '/os/v86.wasm', bios: { url: '/os/seabios.bin' }, vga_bios: { url: '/os/vgabios.bin' }, fda: born ? { buffer: born.slice(0) } : { url: '/os/pode.bmp' }, memory_size: 64 << 20, vga_memory_size: 4 << 20, screen_container: $('screen'), autostart: true, disable_keyboard: true, disable_mouse: true });
    const slow = setTimeout(() => { if (!ready) $('wait').textContent = "still starting. the first time takes a few seconds on a slow connection."; }, 6000);
    let up = false; pc.add_listener('serial0-output-byte', (b) => { if (b !== 4 || up) return; up = true; clearTimeout(slow); $('wait').hidden = true;
      if (mind.length && !(born && at(19))) loadMind(pc, mind); // his whole mind, every part of it
      if (!born) for (const p of lib) pc.serial0_send(`\x0e${p.source}\n\x0f`); // his library, compiled without a word
      if (!born) for (const p of lib) if (p.boot) pc.serial0_send(`\x0eatstart("${p.boot}")\n${p.boot}\n\x0f`); // and what he wants running from the start
      ready = true; watch(); while (queue.length) type(queue.shift()); });
  } catch (e) { console.error(e); $('wait').textContent = "the machine didn't start here. it needs a browser with webassembly turned on."; }
}
for (const [t, s] of TRY) { const b = el('button', '', t); b.type = 'button'; b.title = s; b.onclick = () => { if (!/^(bodyturn|mind)\(/.test(s)) settle(); else leave(); type(s.replace(' ; ', '\n')); }; $('try').append(b); }
$('form').addEventListener('submit', (e) => { e.preventDefault(); const v = $('line').value.trim(); if (v || inFiles) { type(v); $('line').value = ''; } });
$('screen').addEventListener('keydown', press); $('again').onclick = () => { born = null; $('whose').hidden = true; start(); };
/** is this file a portrait that starts a machine? a bmp whose first 512 bytes are also start code */
async function portrait(file) { if (!file || file.size < 786944 || file.size > 3e6) return false; const b = new Uint8Array(await file.arrayBuffer()); if (b[0] !== 66 || b[1] !== 77 || b[510] !== 0x55 || b[511] !== 0xaa || b[18] + b[19] * 256 !== 512) return false; const d = new Uint8Array(1474560); d.set(b.subarray(0, d.length)); born = d.buffer; $('whose').hidden = false; await start(); $('screen').scrollIntoView({ behavior: 'smooth', block: 'center' }); return true; }
/** a portrait laid from inside: the page only carries it out */
let laidN = 0; setInterval(() => { if (!ready || document.hidden) return; const n = at(16); if (n === laidN) return; laidN = n; $('savel').hidden = !n; if (n) $('savel').textContent = 'save the portrait it just made'; }, 400);
$('savel').onclick = () => { const a = at(17), d = new Uint8Array(1474560); if (!a) return; d.set(pc.read_memory(a, 786944)); const l = el('a'); l.href = URL.createObjectURL(new Blob([d], { type: 'image/bmp' })); l.download = 'pode portrait.bmp'; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 5000); };
document.addEventListener('visibilitychange', () => { if (!pc || !ready) return; if (document.hidden) pc.stop(); else pc.run(); });
/* ---- pictures. the page only carries them in and out of the machine's memory: pode os does the work, in ring 0 ---- */
const N = 1024, FOOT = 48, RAMP = new Uint8Array(768), LUM = new Float32Array(256); // the plate's colours: one shade for each of the 255 greys, black is eaten
for (let i = 1; i < 256; i++) { const t = i / 255, c = [t < 0.5 ? 8 + t * 80 : 48 + (t - 0.5) * 414, 16 + t * 222, t < 0.5 ? 10 + t * 60 : 40 - (t - 0.5) * 24].map(Math.round); RAMP.set(c, i * 3); LUM[i] = c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114; }
const INV = new Uint8Array(1024); for (let k = 0, g = 1; k < 1024; k++) { while (g < 255 && Math.abs(LUM[g + 1] - k / 4) <= Math.abs(LUM[g] - k / 4)) g++; INV[k] = k / 4 < LUM[1] * 0.55 ? 0 : g; }
const at = (k) => { const b = pc.read_memory(0x6100 + k * 4, 4); return (b[0] | b[1] << 8 | b[2] << 16 | b[3] << 24) >>> 0; }, said = (t) => { $('said').textContent = t; };
let has = 0, seen = 0, timer = 0, name = '', sha = '', orig = null, job = null;
const heard = (t) => { $('heard').hidden = !t; $('heard').textContent = t || ''; }, mode = () => document.querySelector('[name=how]:checked').value, words = (n) => { const b = new TextEncoder().encode($('msg').value.trim()); return b.length > n ? null : b; };
const hex = async (f) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join('');
const ask = (q) => fetch(`/api/world?mod=plate&${q}`).then((r) => (r.ok ? r.json() : null)).catch(() => null), verdict = (t, k) => { $('ver').hidden = !t; $('ver').textContent = t || ''; $('ver').className = `o-ver ${k || ''}`; };
const clean = (t) => String(t || '').replace(/[^\x20-\x7e]|\|/g, '').trim().slice(0, 40);
const canvas = (w, h) => { const c = el('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; };
/** drawn smaller (or bigger) in halves, so nothing fine gets skipped over, on white */
function shrink(img, W, H) { let src = img, w = img.width, h = img.height; while (w > W * 2 && h > H * 2) { w >>= 1; h >>= 1; const [k, kg] = canvas(w, h); kg.drawImage(src, 0, 0, w, h); src = k; } const [c, g] = canvas(W, H); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, W, H); return c; }
/** is this a plate? plates only have colours from one ramp, and no two neighbours alike */
function plateOf(img) {
  const h = img.height / img.width, foot = Math.abs(h - (N + FOOT) / N) < 0.012; if (!foot && Math.abs(h - 1) > 0.012) return null;
  const [, g] = canvas(N, N), c = g.canvas; g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, img.width, foot ? img.height * N / (N + FOOT) : img.height, 0, 0, N, N);
  const p = c.getContext('2d').getImageData(0, 0, N, N).data, out = new Uint8Array(N * N); let d = 0, n = 0, rough = 0, was = -1;
  for (let i = 0; i < N * N; i++) { const r = p[i * 4], q = p[i * 4 + 1], b = p[i * 4 + 2], l = r * 0.299 + q * 0.587 + b * 0.114, v = out[i] = INV[Math.min(1023, Math.round(l * 4))]; if (v) { n++; d += Math.abs(r - RAMP[v * 3]) + Math.abs(q - RAMP[v * 3 + 1]) + Math.abs(b - RAMP[v * 3 + 2]); if (was >= 0) rough += Math.abs(v - was); was = v; } else was = -1; }
  if (n <= N * N / 100 || d / n >= 42) return null; if (rough / n > 9) { const s = small(p); return s ? { small: s } : { big: out }; } const s = small(p); return s ? { small: s } : null;
}
/** a small plate (a message, or a program) saved from the screen: 256 by 256 spots, each one four dots wide here. looks for the blocks */
function small(p) { const M = 256, out = new Uint8Array(M * M); let inn = 0, btw = 0, was = 0; for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) { let s = 0; const L = []; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const k = ((y * 4 + j) * N + x * 4 + i) * 4, l = p[k] * 0.299 + p[k + 1] * 0.587 + p[k + 2] * 0.114; L.push(l); s += l; } const m = s / 16; for (const l of L) inn += Math.abs(l - m) / 16; if (x) btw += Math.abs(m - was); was = m; out[y * M + x] = INV[Math.min(1023, Math.round(m * 4))]; } return btw / (M * M) > 4 && inn < btw * 0.45 ? out : null; }
async function take(file) {
  if (await portrait(file).catch(() => false)) return;
  if (!file || !/^image\//.test(file.type)) { said("that's not a picture."); return; }
  verdict('');
  if (!ready) { said('the machine is still starting. try again in a moment.'); return; }
  const img = await createImageBitmap(file).catch(() => null); if (!img) { said("i can't open that one. a png, jpg or webp works."); return; }
  const p = plateOf(img); heard(''); orig = null; $('saveh').disabled = true; $('out').hidden = true; verdict(''); $('saveo').disabled = true;
  if (p?.small) { pc.write_memory(p.small, at(13) + 31 * 65536); has = 0; buttons(); said('a plate with a message on it. it reads it on the screen up there.'); type('plate(31)\ndevelop()'); $('screen').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  if (p) { sha = await hex(file); pc.write_memory(p.big, at(1)); has = 1; said("that's a plate. reading it…"); type('hang()\ndevelop()'); buttons(); return; }
  // the size and kind the collection's art comes in: see if it is one of the 777 (only its fingerprint is sent)
  if (img.width === 2048 && img.height === 2048 && file.type === 'image/webp') hex(file).then((h) => ask(`art=${h}`)).then((a) => { if (a?.ok) verdict(`this is the original art file of pode #${a.n}.`, 'yes'); });
  // its light, at the one size the machine works in: to hear if something is hidden in it, or to hide something
  const light = shrink(img, N, N).getContext('2d').getImageData(0, 0, N, N).data, lum = new Uint8Array(N * N); for (let i = 0; i < N * N; i++) lum[i] = Math.round(light[i * 4] * 0.299 + light[i * 4 + 1] * 0.587 + light[i * 4 + 2] * 0.114);
  pc.write_memory(lum, at(1)); has = 0; buttons(); orig = { img, file }; job = { lum }; said('listening for a hidden message…'); settle(); type('listen()');
}
/** nothing was hidden in it (or that's been read): now what the visitor wanted */
function go() { const { img } = orig, m = mode(), b = words(m === 'hide' ? 80 : 280); if (!b) { said(`that message is too long for this: ${m === 'hide' ? 80 : 280} letters at most.`); return; }
  if (m === 'hide') { if (!b.length) { said('write a message first, then choose the picture again.'); return; } const q = new Uint8Array(304); q.set(b); pc.write_memory(job.lum, at(1)); pc.write_memory(q, at(10)); said('hiding it…'); type('hide()'); return; }
  const c = shrink(img, 512, 512), g = c.getContext('2d');
  const q = g.getImageData(0, 0, 512, 512).data, rgb = new Uint8Array(786432); for (let i = 0, j = 0; i < q.length; i += 4) { rgb[j++] = q[i]; rgb[j++] = q[i + 1]; rgb[j++] = q[i + 2]; }
  name = clean($('title').value); const lab = new Uint8Array(100); new TextEncoder().encodeInto(`${Math.min(img.width, 99999)}x${Math.min(img.height, 99999)}|${name}`, lab);
  { const q2 = new Uint8Array(304); q2.set(b); pc.write_memory(q2, at(10)); } pc.write_memory(rgb, at(2)); pc.write_memory(lab, at(3)); has = 0; buttons(); said('turning it into a plate…'); settle(); type('picture()');
}
function buttons() { for (const k of ['savep', 'bitep', 'readp']) $(k).disabled = !has; }
/** the machine bumps a counter each time it finishes a picture job */
function watch() { clearInterval(timer); seen = at(5); has = 0; buttons(); timer = setInterval(() => { if (!ready || document.hidden) return; const k = at(5); if (k === seen) return; seen = k; if (at(6) === 5) { const l = at(7); if (l) { heard(new TextDecoder().decode(pc.read_memory(at(11), l))); said('there was a message hidden in this picture.'); if (!$('msg').value.trim()) return; } if (orig) go(); return; } if (at(6) === 4) { hidden(); return; }
  has = 1; buttons(); if (at(6) === 1) said("that's your picture now. save the plate, or eat some of it and read it back."); else if (at(6) === 3) judged(); else came(); }, 300); }
/** the machine gave back what to add to the light of each spot: put it on the picture at its own size */
function hidden() { const { img } = orig, d = pc.read_memory(at(1), N * N), D = new Float32Array(N * N); for (let i = 0; i < N * N; i++) D[i] = (d[i] - 128) / 16; const k = Math.min(1, Math.sqrt(24e6 / (img.width * img.height))), w = Math.round(img.width * k), h = Math.round(img.height * k), [c, g] = canvas(w, h); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, w, h); const q = g.getImageData(0, 0, w, h), p = q.data;
  for (let y = 0; y < h; y++) { const fy = Math.max(0, (y + 0.5) * N / h - 0.5), y0 = Math.floor(fy), y1 = Math.min(N - 1, y0 + 1), ay = fy - y0; for (let x = 0; x < w; x++) { const fx = Math.max(0, (x + 0.5) * N / w - 0.5), x0 = Math.floor(fx), x1 = Math.min(N - 1, x0 + 1), ax = fx - x0, v = (D[y0 * N + x0] * (1 - ax) + D[y0 * N + x1] * ax) * (1 - ay) + (D[y1 * N + x0] * (1 - ax) + D[y1 * N + x1] * ax) * ay, i = (y * w + x) * 4; p[i] += v; p[i + 1] += v; p[i + 2] += v; } }
  g.putImageData(q, 0, 0); const B = $('back'), s = Math.min(1, 1024 / Math.max(w, h)); B.width = Math.round(w * s); B.height = Math.round(h * s); B.getContext('2d').drawImage(c, 0, 0, B.width, B.height); $('cap').textContent = 'your picture, with the message in it'; $('out').hidden = false; $('saveh').disabled = false; orig.done = c; real(B, c); said('hidden. save it, and anyone who brings it here can read it.'); }
function label() { const b = pc.read_memory(at(3), 99), t = new TextDecoder().decode(b.slice(0, b.indexOf(0) < 0 ? 99 : b.indexOf(0))), m = /^(\d+)x(\d+)\|(.*)$/.exec(t); return m ? { w: Math.max(1, +m[1]), h: Math.max(1, +m[2]), name: m[3] } : { w: 1, h: 1, name: t }; }
function came() {
  const l = label(), rgb = pc.read_memory(at(2), 786432), d = new ImageData(512, 512); for (let i = 0, j = 0; j < 786432; i += 4) { d.data[i] = rgb[j++]; d.data[i + 1] = rgb[j++]; d.data[i + 2] = rgb[j++]; d.data[i + 3] = 255; }
  const [c, g] = canvas(512, 512); g.putImageData(d, 0, 0); const r = Math.min(4, Math.max(0.25, l.w / l.h)), B = $('back'); B.width = Math.round(r >= 1 ? 512 : 512 * r); B.height = Math.round(r >= 1 ? 512 / r : 512); B.getContext('2d').drawImage(c, 0, 0, B.width, B.height);
  const [nm, print] = l.name.split('|'); name = nm; real(B, B); $('cap').textContent = `${name || 'a picture'}, read out of the plate${print ? `. fingerprint of the original file: ${print}` : ''}`; $('out').hidden = false; $('saveo').disabled = false; said('there it is.'); { const b = pc.read_memory(at(11), 300), z = b.indexOf(0); heard(z > 0 ? new TextDecoder().decode(b.slice(0, z)) : ''); }
  const num = /^pode #(\d{1,3})$/.exec(name), f = /^[0-9a-f]{16}$/.test(print || ''); if (num && f) certify(num[1], print); else verdict('');
}
/** a plate that says it's one of the 777: pode os holds the picture against pode's own list */
async function certify(n, f) {
  said('it says it is one of the 777. checking…'); const a = await ask(`n=${n}&f=${f}`);
  if (!a || a.off) { verdict("couldn't reach pode's list just now, so this one isn't checked.", 'no'); return; } if (!a.ok) { verdict(`not real. the label says pode #${n}, but the fingerprint isn't the one pode gave it.`, 'no'); said('there it is.'); return; }
  const b = new Uint8Array(16 + 3072), d = new DataView(b.buffer); d.setUint32(0, a.n, true); d.setUint32(4, a.limit, true); d.setUint32(8, sha === a.file ? 1 : 0, true); for (let i = 0; i < 3072; i++) b[16 + i] = parseInt(a.sig.substr(i * 2, 2), 16); pc.write_memory(b, at(8)); type('verify()');
}
function judged() { const v = at(7), t = `pode #${name.split('#')[1]}`; said('there it is.'); verdict([, `real. this is the exact companion plate of ${t}, nothing changed.`, `real. this is the companion plate of ${t}. the file was changed on the way (resized, resaved or partly eaten), but the picture matches.`, `it says ${t} and it looks close, but too much of it is gone to be sure.`, `not real. the label says ${t}, but that isn't the picture pode made.`][v] || '', v <= 2 ? 'yes' : 'no'); }
const save = (c, n) => c.toBlob((b) => { const a = el('a'); a.href = URL.createObjectURL(b); a.download = `${n.replace(/[^a-z0-9]+/gi, ' ').trim() || 'pode'}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }, 'image/png');
function plateCanvas() {
  const p = pc.read_memory(at(1), N * N), [c, g] = canvas(N, N + FOOT), d = new ImageData(N, N); for (let i = 0; i < N * N; i++) { const v = p[i]; d.data[i * 4] = RAMP[v * 3]; d.data[i * 4 + 1] = RAMP[v * 3 + 1]; d.data[i * 4 + 2] = RAMP[v * 3 + 2]; d.data[i * 4 + 3] = 255; }
  g.putImageData(d, 0, 0); g.fillStyle = '#0d0806'; g.fillRect(0, N, N, FOOT); g.font = '22px ui-monospace, Menlo, Consolas, monospace'; g.textBaseline = 'middle'; g.fillStyle = '#8cdc6e'; g.fillText('there is a picture in here. read it at podechan.org/os', 16, N + FOOT / 2); g.textAlign = 'right'; g.fillStyle = '#eb503c'; g.fillText('[pode industries]', N - 16, N + FOOT / 2);
  return c;
}
const savePlate = () => save(plateCanvas(), `${name || 'pode'} plate`);
/** a small plate at four dots a spot, so it can be brought back and read */
function smallCanvas() { const q = pc.read_memory(at(13) + at(14) * 65536, 65536), [t, tg] = canvas(256, 256), d = new ImageData(256, 256); for (let i = 0; i < 65536; i++) { const v = q[i]; d.data[i * 4] = RAMP[v * 3]; d.data[i * 4 + 1] = RAMP[v * 3 + 1]; d.data[i * 4 + 2] = RAMP[v * 3 + 2]; d.data[i * 4 + 3] = 255; } tg.putImageData(d, 0, 0);
  const [c, g] = canvas(N, N + FOOT); g.imageSmoothingEnabled = false; g.drawImage(t, 0, 0, N, N); g.fillStyle = '#0d0806'; g.fillRect(0, N, N, FOOT); g.font = '22px ui-monospace, Menlo, Consolas, monospace'; g.textBaseline = 'middle'; g.fillStyle = '#8cdc6e'; g.fillText('there is a message in here. read it at podechan.org/os', 16, N + FOOT / 2); g.textAlign = 'right'; g.fillStyle = '#eb503c'; g.fillText('[pode industries]', N - 16, N + FOOT / 2); return c; }
const glass = () => $('screen').querySelector('canvas');
/** whatever is in the picture window right now, at its real quality: a plate that can be read again, a picture, or a drawing */
function inWindow() { const k = at(15); if (k === 0) return [smallCanvas(), 'pode message plate']; if (k === 1) return [plateCanvas(), `${name || 'pode'} plate`]; if (k === 2 && !$('out').hidden) { const B = $('back'), [c, g] = canvas(B.width, B.height); g.drawImage(B, 0, 0); return [c, `${name || 'picture'} read back`]; }
  const s = glass(), [c, g] = canvas(N, N); g.imageSmoothingEnabled = false; g.drawImage(s, 376 * s.width / 640, 24 * s.height / 480, 256 * s.width / 640, 256 * s.height / 480, 0, 0, N, N); return [c, 'pode os drawing']; }
/** a real picture on top of the drawn one, at full size, so right-click and long-press save the good one */
function real(B, full) { let im = B.nextElementSibling; if (im?.tagName !== 'IMG') { im = el('img'); B.after(im); } im.alt = 'the picture. right-click or long-press to save it'; im.hidden = true; B.hidden = false; full.toBlob((b) => { if (!b) return; if (im.src) URL.revokeObjectURL(im.src); im.onload = () => { im.hidden = false; B.hidden = true; }; im.src = URL.createObjectURL(b); }, 'image/png'); }
// the same on the machine's own picture window: the moment before the menu opens, the real file slides in under the pointer
// something on the picture window that asks to be pulled around (his body, when it turns): a mouse, a finger or the arrow keys
setInterval(() => { for (const k of ['files', 'asm', 'front', 'comp']) { const h = !(ready && inFiles === k), e = $(`${k}help`); if (e.hidden !== h) e.hidden = h; } }, 300);
let listening = false, heardBy = 0, left2 = [0, 0], hand = null;
function pull(dx, dy) { [dx, dy].forEach((d, k) => { left2[k] += d; const n = Math.trunc(left2[k]); if (!n) return; left2[k] -= n; const v = (at(20 + k) | 0) + n; pc.write_memory(new Uint8Array([v & 255, v >> 8 & 255, v >> 16 & 255, v >> 24 & 255]), 0x6100 + (20 + k) * 4); }); }
setInterval(() => { const v = ready ? at(22) : 0, on = ready && v !== heardBy; heardBy = v; if (on === listening) return; listening = on; $('screen').classList.toggle('pullable', on); $('turnme').hidden = !on; if (!on) hand = null; }, 400);
const spotOf = (e) => { const r = glass().getBoundingClientRect(); return [(e.clientX - r.left) / r.width * 640, (e.clientY - r.top) / r.height * 480]; };
$('screen').addEventListener('pointermove', (e) => { if (!hand || e.pointerId !== hand.id) return; const [x, y] = spotOf(e); pull((x - hand.x) / 2, (y - hand.y) / 2); hand.x = x; hand.y = y; });
for (const t of ['pointerup', 'pointercancel']) $('screen').addEventListener(t, () => { hand = null; });
$('screen').addEventListener('pointerdown', (e) => { const old = $('grab'); if (old) old.remove(); if (listening && e.button === 0) { const [x, y] = spotOf(e); if (x >= 376 && x <= 632 && y >= 24 && y <= 280) { hand = { id: e.pointerId, x, y }; try { $('screen').setPointerCapture(e.pointerId); } catch {} return; } } if (!ready || (e.button !== 2 && e.pointerType === 'mouse')) return; const r = glass().getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 640, y = (e.clientY - r.top) / r.height * 480; if (x < 376 || x > 632 || y < 24 || y > 280) return; const im = el('img'); im.id = 'grab'; im.alt = ''; im.src = inWindow()[0].toDataURL('image/png'); $('screen').append(im); setTimeout(() => im.remove(), 9000); });
$('savew').onclick = () => { if (ready) save(...inWindow()); };
$('file').onchange = (e) => { take(e.target.files[0]); e.target.value = ''; }; $('savep').onclick = savePlate; $('bitep').onclick = () => { sha = ''; type('bite(50)'); }; $('readp').onclick = () => { said('reading it. this takes a few seconds…'); type('develop()'); }; $('saveh').onclick = () => { if (orig?.done) save(orig.done, `${clean($('title').value) || orig.file.name.replace(/\.\w+$/, '')} with a message`); }; $('saveo').onclick = () => save($('back'), `${name || 'picture'} read back`);
for (const t of [$('screen'), $('pic')]) { t.addEventListener('dragover', (e) => { e.preventDefault(); $('screen').classList.add('over'); }); t.addEventListener('dragleave', () => $('screen').classList.remove('over')); t.addEventListener('drop', (e) => { e.preventDefault(); $('screen').classList.remove('over'); take(e.dataTransfer.files[0]); }); }
document.addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])].find((x) => /^image\//.test(x.type)); if (f) { e.preventDefault(); take(f); } });
const ago = (t) => { const h = (Date.now() - t) / 36e5; return h < 1 ? 'just now' : h < 24 ? `${Math.round(h)} hour${Math.round(h) === 1 ? '' : 's'} ago` : `${Math.round(h / 24)} day${Math.round(h / 24) === 1 ? '' : 's'} ago`; };
function show(d) {
  const L = $('lib'); L.replaceChildren(); $('next').textContent = `he works on it ${d.pace || 'about twice a day'}.`;
  if (!d.lib?.length) L.append(el('p', 'o-small', "nothing yet. his first piece goes in once it passes its checks."));
  for (const p of [...(d.lib || [])].reverse()) { const x = el('details'), s = el('summary'); s.append(el('b', '', p.name), el('span', '', ` · ${p.what} · ${ago(p.at)}${p.was && p.bytes ? `, cut from ${p.was} to ${p.bytes} bytes` : p.bytes ? `, ${p.bytes} bytes` : ''}`)); const b = el('button', '', `try it: ${p.demo}`); b.type = 'button'; b.onclick = () => { type(p.demo); $('screen').scrollIntoView({ behavior: 'smooth', block: 'center' }); }; x.append(s, el('pre', '', p.source), el('p', 'o-small', `${p.tests.length} checks passed${p.tries > 1 ? `, on try ${p.tries}` : ', first try'}.`), b); L.append(x); }
  if (mind.length) { $('mindbox').hidden = false; $('minds').textContent = `${mind.reduce((n, s) => n + s.t.length, 0)} thoughts in ${mind.length} parts are loaded right now.`; } if (d.look?.asked) { $('looked').hidden = false; $('asked').textContent = d.look.asked; $('found').textContent = d.look.said; $('kept').textContent = d.look.kept?.length ? `the thought he left behind: ${d.look.kept.join(' / ')}` : ''; $('askit').onclick = () => { type(d.look.asked); $('screen').scrollIntoView({ behavior: 'smooth', block: 'center' }); }; } if (d.study) $('study').textContent = `he's also working through a course, in order: assembly, c, compilers, algorithms and the rest. next lesson: ${d.study.title} (${d.study.area}).`;
  if (d.quest) { $('long').hidden = false; d.quest.stages.forEach((t, i) => { const li = el('li', i < d.quest.stage ? 'done' : '', t); li.append(el('span', '', i < d.quest.stage ? ' · done' : i === d.quest.stage ? (d.quest.now ? ' · next' : ' · now') : '')); $('stages').append(li); }); const w = [...(d.quest.after || []), d.quest.waiting].filter(Boolean); if (d.quest.now) $('waiting').textContent = `right now, before that: ${d.quest.now}.`; else if (w.length) $('waiting').textContent = `right after this stage: ${w.join('. then ')}.`; }
  const go = (s) => { leave(); type(s); $('screen').scrollIntoView({ behavior: 'smooth', block: 'center' }); }, P = d.project;
  if (P || d.built?.length) { $('now').hidden = false; $('ptitle').textContent = P ? `${P.title}.` : ''; $('pwhy').textContent = P ? P.why : 'between two things. he picks the next part of the system himself.'; for (const s of P?.steps || []) { const k = /^([^:]{3,40}): (.+)$/.exec(s.what), li = el('li', s.done ? 'done' : ''), x = el('details'), h = el('summary', '', k ? k[1] : `${s.what.split(' ').slice(0, 8).join(' ')}…`); h.append(el('span', '', s.done ? ' · done' : s === P.steps.find((q) => !q.done) ? ' · next' : '')); x.append(h, el('p', 'o-small', k ? k[2] : s.what)); li.append(x); $('psteps').append(li); } $('pnote').textContent = P?.note ? `his note to himself: ${P.note}` : '';
    if (d.bench?.lines?.length) { $('benchbox').hidden = false; $('bwhen').textContent = `what he tried on the machine last time he sat down at it, ${ago(d.bench.at)}:`; $('benchlog').textContent = d.bench.lines.map((l) => `> ${l.typed}\n${l.said}`).join('\n\n'); }
    if (d.built?.length) { $('builtbox').hidden = false; for (const q of d.built) { const b = q.use === 'frdemo()' ? { ...q, use: 'front()' } : q.title === 'my own compiler' ? { ...q, use: 'comp()' } : q, x = el('button', '', `${b.title}: ${b.use}`); x.type = 'button'; x.title = b.why; x.onclick = () => go(b.use); $('builts').append(x); } } }
  if (d.wishes?.length) { $('wantbox').hidden = false; for (const w of d.wishes) { const li = el('li'); li.append(el('b', '', w.name), `: ${w.what}`); $('wants').append(li); } }
}
const get = (m) => fetch(`/api/world?mod=${m}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
Promise.all([get('os'), get('mind')]).then(([got, map]) => { lib = got?.lib || []; mind = (map?.s || []).filter((s) => s.t?.length); show(got || {}); start(); });
