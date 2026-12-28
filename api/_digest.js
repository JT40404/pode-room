// the shared digest: what every part of pode has been doing lately, in one short list that every part reads before it works.
// so a breakthrough in his body can show up in his game, a theme from the comments can shape his world, and his beliefs tie it
// together. it's built from what each part already publishes to his mind map (the newest thought in each stream) plus his
// latest post, so no part has to report in. a part never reads its own lines back (that's just an echo).
import { hasRedis, redis } from './_lib.js';

const SKIP = new Set(['deep', 'rules', 'self']);
const parse = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch { return null; } };
const SECRET = /\b(annex|backrooms?|shadow pode|evil pode|piano|the door)\b/i;

/** the digest as lines, newest thought per part. exclude: the stream keys of the part that's reading */
export async function digestLines({ exclude = [] } = {}) {
  if (!hasRedis) return [];
  let m = parse(await redis(['GET', 'pode:mindmap']).catch(() => null));
  if (!m?.s) m = await import('./_mindmap.js').then((x) => x.mindmap({ withBeliefs: false })).catch(() => null);
  const ex = new Set(exclude), out = [];
  for (const s of m?.s || []) {
    if (SKIP.has(s.k) || ex.has(s.k)) continue;
    const t = String((s.t || [])[0] || '').replace(/\s+/g, ' ').trim();
    if (t && !SECRET.test(t)) out.push(`[${s.label}] ${t.slice(0, 170)}${t.length > 170 ? '…' : ''}`);
  }
  if (!ex.has('x')) {
    const d = ((await redis(['LRANGE', 'pode:x:drafts', 0, 20]).catch(() => [])) || []).map(parse).find((x) => x?.status === 'posted' && x.kind !== 'reply');
    if (d?.text) out.push(`[your latest post on X] ${String(d.text).slice(0, 170)}`);
  }
  return out.slice(0, 14);
}
/** the digest as a prompt block */
export async function digest(opts = {}) {
  const L = await digestLines(opts).catch(() => []);
  if (!L.length) return '';
  return `what the rest of you has been up to lately (your other parts, so your work can connect to theirs. connect plainly: mention or build on the actual thing, never turn it into a metaphor. ignore what doesn't help):\n${L.map((l) => `- ${l}`).join('\n')}`;
}
// which of his own streams each part writes, so it doesn't read itself back
export const OWN = { cad: ['body', 'lab', 'grownbody', 'brain'], game: ['game'], room: [], world: ['world'], token: ['token'], outside: ['outside'], content: ['making'], research: ['lab', 'body', 'brain'] };
