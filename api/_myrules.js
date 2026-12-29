// the rules he makes for himself, from everything he does: how he designs his body (api/_cadlang.js, added by the mind map),
// builds levels, makes videos and posts, and what his meme study taught him. each comes with what it's a rule for
import { hasRedis, redis } from './_lib.js';
const parse = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch { return null; } };
/** turn the notes each part keeps into lines for the ring, a few from each, newest first */
export function rulesFrom({ levels = [], craft = null, moves = [], isLesson = () => true } = {}) {
  const note = (k, n) => (craft?.[k] || []).filter(isLesson).slice(0, n), out = [];
  for (const r of levels.slice(0, 3)) out.push(`building levels: ${r.rule}`);
  for (const x of note('jokes', 2)) out.push(`making videos: ${x}`); for (const x of note('posts', 2)) out.push(`writing posts: ${x}`); for (const x of note('replies', 1)) out.push(`talking to people: ${x}`);
  for (const m of moves.slice(0, 2)) out.push(`from studying memes: ${m.move}`); return out;
}
export async function readRules() {
  if (!hasRedis) return []; const [L, M, X, craft] = await Promise.all([import('./_levels.js').then((m) => m.readLevelRules()).catch(() => []), import('./_memes.js').then((m) => m.readMemes()).catch(() => null), import('./_xpost.js'), redis(['GET', 'pode:x:craft']).then(parse).catch(() => null)]);
  return rulesFrom({ levels: L, craft, moves: M?.moves || [], isLesson: X.isLesson });
}
