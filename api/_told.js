// what he has already told people about the world (bridges, ice, zips). his repeat check used to look at his last few posts only, so the same
// fact came back every couple of days until people asked about it. this remembers every one of them, for good.
import { hasRedis, redis } from './_lib.js';
export const TOLD = { key: 'pode:x:told', keep: 600 };
/** done for good: people said he kept going on about these (jan 1: the gaps in steel bridges) */
export const RETIRED = /\bbridges?\b|\bexpansion (?:gaps?|joints?)\b|\bgaps? (?:in|between) (?:the |its |their )?(?:decks?|roads?|rails?)\b/i;
/** told before this list existed */
const SEED = ['why ice floats on water and lakes freeze from the top', 'how a zip slider closes the teeth', 'gaps in steel bridges for the heat'];
const DULL = new Set('about after again against all also always another around because been before being between both could does down each even every first from have here into itself just keep keeps know like little long made make makes making many more most much never only other over people really same should since small some still such than that their them then there these they thing things think this those through time turn turns under until used using very want water well what when where which while whole will with without work works would your yours surprising true ordinary reason actually'.split(' '));
const stem = (w) => w.replace(/(ing|ed|es|s)$/, '');
/** the words that say what a text is about: its first sentence, without the filler */
export const gist = (t) => [...new Set((String(t || '').toLowerCase().split(/(?<=[.!?])\s/).slice(0, 2).join(' ').match(/[a-z]{3,}/g) || []).filter((w) => w.length > 3 || /^(ice|zip|bee|sea|ant|egg|sun|cat|dog|owl|tea|gum|ink|jar|key)$/.test(w)).filter((w) => !DULL.has(w)).map(stem))];
export async function readTold() { const l = hasRedis ? await redis(['LRANGE', TOLD.key, 0, TOLD.keep - 1]).catch(() => []) : []; return [...(l || []).map((x) => { try { return JSON.parse(x); } catch { return null; } }).filter((x) => x?.t), ...SEED.map((t) => ({ t, at: 0 }))]; }
export async function remember(text, about = '', now = Date.now()) { if (!hasRedis || !text) return; await redis(['LPUSH', TOLD.key, JSON.stringify({ t: String(text).slice(0, 240), a: String(about || '').slice(0, 80), at: now })]); await redis(['LTRIM', TOLD.key, 0, TOLD.keep - 1]); }
/** the one he already told that this is about again, or null. half of what the shorter one is about has to be the same, and at least two words */
export function toldBefore(text, told = []) {
  if (RETIRED.test(String(text))) return String(text).match(RETIRED)[0].toLowerCase();
  const A = gist(text); for (const x of told) { const B = gist(`${x.a ? `${x.a}. ` : ''}${x.t}`), n = A.filter((w) => B.includes(w)).length; if (n >= 2 && n * 2 >= Math.min(A.length, B.length)) return x.a || x.t.slice(0, 60); }
  return null;
}
/** for his prompts: what not to come back to */
export const toldText = (told = []) => (told.length ? `\n\nyou have already told people about these, so never again, not even from another side: ${told.slice(0, 60).map((x) => x.a || x.t.split(/(?<=[.!?])\s/)[0].slice(0, 70)).join(' / ')}.` : '');
