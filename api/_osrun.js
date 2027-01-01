// boots pode os (tools/podeos) in a pc emulator with no screen, so what pode writes in pode mode is really compiled and really run
// before anyone sees it. mind: the streams of his mind map, loaded into the machine whole. the same disk image and the same emulator the page /os/ uses.
import { readFileSync } from 'node:fs'; import { join } from 'node:path'; import { pathToFileURL } from 'node:url';
import { loadMind, newThoughts } from '../src/mindpack.js';
const DIR = join(process.cwd(), 'public', 'os'), ab = (f) => { const b = readFileSync(join(DIR, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
export async function bootOs(mind = [], { disk = null, wait: patience = 25000 } = {}) {
  const { V86 } = await import(/* @vite-ignore */ pathToFileURL(join(DIR, 'libv86.mjs')).href);
  const e = new V86({ wasm_path: join(DIR, 'v86.wasm'), bios: { buffer: ab('seabios.bin') }, vga_bios: { buffer: ab('vgabios.bin') }, fda: { buffer: disk ? disk.buffer.slice(disk.byteOffset, disk.byteOffset + disk.length) : ab('pode.bmp') }, memory_size: 64 << 20, vga_memory_size: 4 << 20, autostart: true, disable_speaker: true, disable_keyboard: true, disable_mouse: true, screen: {} });
  let out = '', want = 4, hook = null; e.add_listener('serial0-output-byte', (b) => { if (b === want) hook?.(); else if (b !== 4 && b !== 5) out += String.fromCharCode(b); });
  const wait = (ms) => new Promise((ok) => { const t = setTimeout(() => { hook = null; ok(false); }, ms); hook = () => { clearTimeout(t); hook = null; ok(true); }; });
  if (!(await wait(patience))) { await e.destroy?.(); throw new Error('pode os did not boot'); }
  const hello = out; want = 6;
  if (mind.length) loadMind(e, mind);
  /** type something (and the keys somebody presses while it runs), get back everything it said. done: false when it never came back (a loop with no end, or a missing }) */
  const say = async (src, ms = 6000, keys = '') => { out = ''; const p = wait(ms); e.serial0_send(`${String(src).trim()}\n${keys}letter(6)\n`); let done = await p; const said = out; if (!done) { e.keyboard_send_scancodes([1, 129]); await new Promise((r) => setTimeout(r, 300)); e.serial0_send('\x0f'); await new Promise((r) => setTimeout(r, 100)); } return { done, said: said.replace(/letter\(6\)/g, '').replace(/\n(> )?\s*$/, '').trim() }; };
  return { hello, say, e, thoughts: () => newThoughts(e), off: async () => { try { await e.stop(); await e.destroy(); } catch {} } };
}
