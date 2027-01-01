// the 777 podes and their companion plates: is this plate (or this art file) really one of pode's? the list stays on the server until
// the collection is out, so an answer about a number is only given to somebody who already has its fingerprint (from the plate itself).
import { readFileSync } from 'node:fs'; import { join } from 'node:path'; import { rateLimit, clientIp } from './_lib.js';
let L = null; const list = () => (L ||= JSON.parse(readFileSync(join(process.cwd(), 'api', '_private', 'plates.json'), 'utf8')));
/** how far off a worn picture may be and still pass: never more than a bit under half way to the pode that looks most like it */
export const limitFor = (near) => Math.round(Math.max(60, Math.min(2000, near * 1e5 * 0.45)));
export function check({ n, f, art }, rows = list()) {
  if (/^[0-9a-f]{64}$/.test(String(art || ''))) { const r = rows.find((x) => x.art === art); return r ? { ok: true, n: r.n, art: true } : { ok: false }; }
  const r = rows[Number(n) - 1]; if (!r || r.n !== Number(n) || !/^[0-9a-f]{16}$/.test(String(f || '')) || r.art.slice(0, 16) !== f) return { ok: false };
  return { ok: true, n: r.n, file: r.file, artSha: r.art, limit: limitFor(r.near), sig: r.sig };
}
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store'); if (!(await rateLimit('plate', clientIp(req), 40))) return res.status(429).json({ error: 'slow down' });
  try { return res.status(200).json(check(req.query)); } catch (e) { console.error('plates', e.message); return res.status(200).json({ ok: false, off: true }); }
}
