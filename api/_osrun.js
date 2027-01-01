// boots pode os (tools/podeos) in a pc emulator with no screen, so what pode writes in pode mode is really compiled and really run
// before anyone sees it. the same disk image and the same emulator the page /os/ uses.
import { readFileSync } from 'node:fs'; import { join } from 'node:path'; import { pathToFileURL } from 'node:url';
const DIR = join(process.cwd(), 'public', 'os'), ab = (f) => { const b = readFileSync(join(DIR, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
export async function bootOs(minds = []) {
  const { V86 } = await import(/* @vite-ignore */ pathToFileURL(join(DIR, 'libv86.mjs')).href);
  const e = new V86({ wasm_path: join(DIR, 'v86.wasm'), bios: { buffer: ab('seabios.bin') }, vga_bios: { buffer: ab('vgabios.bin') }, fda: { buffer: ab('podeos.img') }, memory_size: 64 << 20, vga_memory_size: 4 << 20, autostart: true, disable_speaker: true, disable_keyboard: true, disable_mouse: true, screen: {} });
  let out = '', want = 4, hook = null; e.add_listener('serial0-output-byte', (b) => { if (b === want) hook?.(); else if (b !== 4 && b !== 5) out += String.fromCharCode(b); });
  const wait = (ms) => new Promise((ok) => { const t = setTimeout(() => { hook = null; ok(false); }, ms); hook = () => { clearTimeout(t); hook = null; ok(true); }; });
  if (!(await wait(25000))) { await e.destroy?.(); throw new Error('pode os did not boot'); }
  const hello = out; want = 6;
  if (minds.length) { const at = e.read_memory(0x6100 + 48, 4), base = (at[0] | at[1] << 8 | at[2] << 16 | at[3] << 24) >>> 0; minds.slice(0, 24).forEach((t, i) => { const b = new Uint8Array(164); for (let k = 0; k < Math.min(160, t.length); k++) b[k] = t.charCodeAt(k) < 127 ? t.charCodeAt(k) : 63; e.write_memory(b, base + i * 164); }); }
  /** type something, get back everything it said. done: false when it never came back (a loop with no end, or a missing }) */
  const say = async (src, ms = 6000) => { out = ''; const p = wait(ms); e.serial0_send(`${String(src).trim()}\nletter(6)\n`); let done = await p; const said = out; if (!done) { e.keyboard_send_scancodes([1, 129]); await new Promise((r) => setTimeout(r, 300)); } return { done, said: said.replace(/letter\(6\)/g, '').replace(/\n(> )?\s*$/, '').trim() }; };
  return { hello, say, e, off: async () => { try { await e.stop(); await e.destroy(); } catch {} } };
}
