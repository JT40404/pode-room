// pode's whole mind, laid out the way pode os keeps it in memory (M in tools/podeos/kernel.c): a header, 32 names of parts, then one 256 byte row
// for each thought. the page and pode's own sessions both use this to carry it in, and his sessions use it to carry new thoughts back out.
export const MT = 640, HERE = 'what he thinks in pode os', AT = { names: 16, th: 16 + 32 * 48 };
const ascii = (t) => String(t || '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...').replace(/→/g, '->').replace(/[–—]/g, '-').replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim();
const put = (b, at, t, n) => { for (let i = 0; i < Math.min(t.length, n); i++) b[at + i] = t.charCodeAt(i); };
/** streams: [{ label, t: [...] }], the way /mind has them */
export function packMind(streams) {
  const S = (streams || []).filter((s) => s?.t?.length).slice(0, 31), rows = []; S.forEach((s, r) => { for (const t of s.t) { let x = ascii(t); if (x.length > 250) x = x.slice(0, 250).replace(/\s+\S*$/, ''); if (x.length > 2 && rows.length < MT - 40) rows.push([r, x]); } });
  const b = new Uint8Array(AT.th + rows.length * 256), d = new DataView(b.buffer); d.setUint32(0, S.length, true); d.setUint32(4, rows.length, true); d.setUint32(8, 1, true); d.setUint32(12, MT, true);
  S.forEach((s, r) => put(b, AT.names + r * 48, ascii(s.label), 47)); rows.forEach(([r, x], i) => { const at = AT.th + i * 256; d.setUint16(at, r, true); put(b, at + 4, x, 251); }); return b;
}
const u32 = (b, i = 0) => (b[i] | b[i + 1] << 8 | b[i + 2] << 16 | b[i + 3] << 24) >>> 0;
const where = (pc) => u32(pc.read_memory(0x6100 + 48, 4));
export const loadMind = (pc, streams) => { const b = packMind(streams); pc.write_memory(b, where(pc)); return u32(b, 4); };
/** the thoughts he had in there, and the older thought each one sits closest to */
export function newThoughts(pc) { const a = where(pc), n = Math.min(MT, u32(pc.read_memory(a + 4, 4))), out = []; for (let i = 0; i < n; i++) { const q = pc.read_memory(a + AT.th + i * 256, 256); if (q[3] !== 1) continue; let s = ''; for (let k = 4; k < 256 && q[k]; k++) s += String.fromCharCode(q[k]); out.push(s); } return out; }
