// /os/: a pc emulator with pode os on its disk. what pode has written so far is read from the site and compiled into it after it boots.
const $ = (id) => document.getElementById(id), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
let pc = null, ready = false, lib = []; const queue = [];
const TRY = [['press a message', 'press("the plant saw everything")'], ['eat 80% of it', 'bite(80)'], ['read it back', 'develop()'], ['draw the fractal', 'wipe() ; triangle(0, 0, 256)'], ['where am i?', 'say "ring ", ring()'], ['crash it', '1 / 0'], ['help', 'help()']];
const type = (s) => { if (!ready) { queue.push(s); return; } pc.serial0_send(`${s}\n`); };
const keys = { Enter: '\n', Backspace: '\b', ArrowUp: '\x01', ArrowDown: '\x02' };
function press(e) { if (!ready || e.ctrlKey && e.key !== 'c' || e.metaKey || e.altKey || e.key === 'Tab') return; if (e.key === 'Escape' || (e.ctrlKey && e.key === 'c')) { stop(); e.preventDefault(); return; } const k = keys[e.key] || (e.key.length === 1 && e.key >= ' ' && e.key <= '~' ? e.key : ''); if (k) { pc.serial0_send(k); e.preventDefault(); } }
const stop = () => pc?.keyboard_send_scancodes([1, 129]);
async function start() {
  ready = false; $('wait').hidden = false; $('wait').textContent = 'starting the machine…';
  try {
    if (pc) { await pc.destroy(); pc = null; $('screen').querySelector('canvas').replaceWith(el('canvas')); }
    const at = '/os/libv86.mjs', { V86 } = await import(/* @vite-ignore */ at);
    pc = new V86({ wasm_path: '/os/v86.wasm', bios: { url: '/os/seabios.bin' }, vga_bios: { url: '/os/vgabios.bin' }, fda: { url: '/os/podeos.img' }, memory_size: 32 << 20, vga_memory_size: 4 << 20, screen_container: $('screen'), autostart: true, disable_keyboard: true, disable_mouse: true });
    const slow = setTimeout(() => { if (!ready) $('wait').textContent = "still starting. the first time takes a few seconds on a slow connection."; }, 6000);
    let up = false; pc.add_listener('serial0-output-byte', (b) => { if (b !== 4 || up) return; up = true; clearTimeout(slow); $('wait').hidden = true;
      for (const p of lib) pc.serial0_send(`\x0e${p.source}\n\x0f`); // his library, compiled without a word
      ready = true; while (queue.length) type(queue.shift()); });
  } catch (e) { console.error(e); $('wait').textContent = "the machine didn't start here. it needs a browser with webassembly turned on."; }
}
for (const [t, s] of TRY) { const b = el('button', '', t); b.type = 'button'; b.title = s; b.onclick = () => type(s.replace(' ; ', '\n')); $('try').append(b); }
$('form').addEventListener('submit', (e) => { e.preventDefault(); const v = $('line').value.trim(); if (v) { type(v); $('line').value = ''; } });
$('screen').addEventListener('keydown', press); $('stop').onclick = stop; $('again').onclick = start;
document.addEventListener('visibilitychange', () => { if (!pc || !ready) return; if (document.hidden) pc.stop(); else pc.run(); });
const ago = (t) => { const h = (Date.now() - t) / 36e5; return h < 1 ? 'just now' : h < 24 ? `${Math.round(h)} hour${Math.round(h) === 1 ? '' : 's'} ago` : `${Math.round(h / 24)} day${Math.round(h / 24) === 1 ? '' : 's'} ago`; };
function show(d) {
  const L = $('lib'); L.replaceChildren(); $('next').textContent = d.next ? `he adds something about twice a day. next up: ${d.next}.` : '';
  if (!d.lib?.length) L.append(el('p', 'o-small', "nothing yet. his first piece goes in once it passes its checks."));
  for (const p of [...(d.lib || [])].reverse()) { const x = el('details'), s = el('summary'); s.append(el('b', '', p.name), el('span', '', ` · ${p.what} · ${ago(p.at)}`)); const b = el('button', '', `try it: ${p.demo}`); b.type = 'button'; b.onclick = () => { type(p.demo); $('screen').scrollIntoView({ behavior: 'smooth', block: 'center' }); }; x.append(s, el('pre', '', p.source), el('p', 'o-small', `${p.tests.length} checks passed${p.tries > 1 ? `, on try ${p.tries}` : ', first try'}.`), b); L.append(x); }
  if (d.wishes?.length) { $('wantbox').hidden = false; for (const w of d.wishes) { const li = el('li'); li.append(el('b', '', w.name), `: ${w.what}`); $('wants').append(li); } }
}
fetch('/api/world?mod=os').then((r) => (r.ok ? r.json() : null)).catch(() => null).then((got) => { lib = got?.lib || []; show(got || {}); start(); });
