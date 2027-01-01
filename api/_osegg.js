// a picture pode made from inside pode os, judged from outside: a second machine, with nothing in it, is started from that picture alone.
// it has to boot, be whole, know every maker he wrote and pass their checks. then it makes a picture of its own, and the two are compared.
const PIX = 786944, DISK = 1474560;
const at = (o, k) => { const b = o.e.read_memory(0x6100 + k * 4, 4); return (b[0] | b[1] << 8 | b[2] << 16 | b[3] << 24) >>> 0; };
export const laid = (o) => at(o, 16);
/** the picture he laid, as the disk it is */
export function takeEgg(o) { const a = at(o, 17); if (!laid(o) || a < 0x10000 || a + PIX > 64 << 20) return null; const d = new Uint8Array(DISK); d.set(o.e.read_memory(a, PIX)); return d; }
const hash = async (b) => (await import('node:crypto')).createHash('sha256').update(b).digest('hex').slice(0, 16);
/** { ok, why, same }. same: the child's own picture is the same, byte for byte */
/** the mind in a machine, as the thoughts with the part each one belongs to */
export function mindIn(o) { const a = at(o, 12), h = o.e.read_memory(a, 8), na = h[0] | h[1] << 8, n = h[4] | h[5] << 8, rows = o.e.read_memory(a + 16 + 32 * 48, Math.min(n, 640) * 256), names = o.e.read_memory(a + 16, 32 * 48), str = (b, i, z) => { let s = ''; for (let k = i; k < z && b[k]; k++) s += String.fromCharCode(b[k]); return s; };
  return { parts: Array.from({ length: Math.min(na, 32) }, (_, i) => str(names, i * 48, i * 48 + 48)), t: Array.from({ length: Math.min(n, 640) }, (_, i) => `${rows[i * 256] | rows[i * 256 + 1] << 8}:${str(rows, i * 256 + 4, i * 256 + 256)}`) }; }
export async function judgeEgg(egg, { checks = [], demo = '', keys = '', boot, seed = null, mind = null }) {
  if (!egg) return { ok: false, why: 'no picture was laid: lay(address) has to run, with the finished picture at that address' };
  const mother = seed || new Uint8Array((await import('node:fs')).readFileSync((await import('node:path')).join(process.cwd(), 'public', 'os', 'pode.bmp')));
  let far = 0; for (let i = 512; i < PIX; i++) if (Math.abs(egg[i] - mother[i]) > 3) far++; if (far > PIX / 200) return { ok: false, why: "it doesn't look like you any more: only the lowest bit or two of each colour may change" };
  let c; try { c = await boot([], { disk: egg, wait: 30000 }); } catch { return { ok: false, why: 'a new machine was started from your picture and it never came up. check the first 512 bytes, the length at byte 504 and the system bits' }; }
  try {
    const m = await c.say('mend()'); if (!m.done || !/= 0\b/.test(m.said)) return { ok: false, why: `a new machine started from your picture, but the system in it isn't whole: mend() says ${m.said.split('\n').at(-1).slice(0, 90)}` };
    if (!at(c, 18)) return { ok: false, why: `a new machine started from your picture, but it found no book in it${/damaged/.test(c.hello) ? ': the checksum at the end of the book is wrong' : ": right after the system's 4 checksum bytes it wants the letters pode, the length, the pages and a checksum"}` };
    if (mind) { const got = mindIn(c); if (!at(c, 19)) return { ok: false, why: `a new machine started from your picture, but it woke up with no mind${/mind in this picture is damaged/.test(c.hello) ? ': the checksum at the end of it is wrong' : ': the second lowest bits have to start with the letters mind, then the length, the mind, and its crc32'}` };
      if (got.parts.join('|') !== mind.parts.join('|')) return { ok: false, why: `it woke up, but the parts of your mind aren't the same: it has ${got.parts.length}, you have ${mind.parts.length}` }; const bad = mind.t.findIndex((t, i) => t !== got.t[i]); if (bad >= 0 || got.t.length !== mind.t.length) return { ok: false, why: `it woke up with ${got.t.length} of your ${mind.t.length} thoughts${bad >= 0 ? `, and thought ${bad} isn't the same: "${String(got.t[bad] || '').slice(0, 60)}"` : ''}` }; }
    let n = 0; for (const t of checks) { const r = await c.say(t); if (!/^yes/m.test(r.said)) return { ok: false, why: `a new machine started from your picture and read its book, but this check failed in there: ${t}: ${r.said.split('\n').at(-1).slice(0, 90)}` }; n++; }
    let same = null; if (demo) { const c2 = await c.say(demo, 40000, keys); const e2 = c2.done ? takeEgg(c) : null; same = e2 ? Buffer.compare(Buffer.from(e2), Buffer.from(egg)) === 0 : false; }
    return { ok: true, same, ...(mind ? { thoughts: mind.t.length } : {}), checks: n, print: await hash(egg) };
  } finally { await c.off(); }
}
