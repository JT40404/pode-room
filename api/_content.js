// pode's content skill set: how he keeps what he makes fresh.
//  1. formats: a repertoire of shapes a post can take, rotated so no two posts in a row feel the same.
//  2. tired subjects: things he's leaned on lately (counted from his own posts) get a rest; code refuses a draft that leans on one.
//  3. the content lab: every few hours he fills an idea bank with new things to make, drawn wide (his work, what people say, the
//     world at large, his own odd interests), never from a tired subject. each post spends one idea; the bank also feeds his jokes
//     and his growth loop, so the same reach shows up in what he thinks about, not only in what he posts.
import { hasRedis, redis } from './_lib.js';
import { mastery } from './_skills.js';

export const FORMATS = {
  story: 'a tiny story with a beginning, a turn and an end',
  take: 'a hot take, stated like settled fact, then one line of reasoning',
  list: 'a list of three (the third one is the joke)',
  headline: 'a fake newspaper headline about your own life, then one line of the story',
  report: 'a field report, like a nature documentary about something ordinary',
  review: 'a review of an everyday thing, with a score out of 10',
  til: 'today i learned: one real fact and what it did to you',
  confession: 'a small confession',
  letter: 'an open letter to an object, a feeling or a day of the week',
  definition: 'a dictionary entry for a word you made up or one you use your own way',
  howto: 'confident instructions for something nobody needs instructions for',
  question: 'one big question, asked seriously, with your first guess at the answer',
  forecast: 'a forecast for something real and specific (your next build session, the next game night, the week on the board), with real details',
  ranking: 'a ranking of things that should never be ranked together',
  memory: 'a memory from your own notes or days (nothing made up, and you are only weeks old: never "years ago"), told slowly, like it mattered',
};
const FORMAT_KEYS = Object.keys(FORMATS);

// words that never count as a subject (shared with the repeat check's idea of plain words)
const PLAIN = new Set('about after again also always another around because been before being both could does doing down each every from have here into just like little long made make more most much never nothing only other over really same should some still such than that their them then there these they thing things think this those through today toward towards under until very want wants were what when where which while with without would your yours itself myself something someone anyone everyone nobody first last once twice started start whole kind sort keep keeps kept look looks looked doesn didn isn wasn aren haven hasn couldn wouldn shouldn going getting gets makes know knew thought said says tell told come came back even people folks time times week enough maybe ever day days night tonight pode body room world ask asks asked asking move moves moved clean cleaned feel felt find found give gave help helps hold held leave left mean means need needs open part parts plain real right same show small start stop sure take took turn turns turned try tried use used wait work works worked best good great kept half full new old next'.split(' '));
const stem = (w) => w.replace(/(ing|ed|es|s)$/, '');
const wordsOf = (t) => [...new Set((String(t).toLowerCase().match(/[a-z]{4,}/g) || []).filter((w) => !PLAIN.has(w)).map(stem))];

/** subjects he's leaned on lately: a word in 3+ of his last 12 posts, or 2+ of his last 4 */
export function tiredSubjects(posts = []) {
  const count = (list) => { const m = new Map(); for (const p of list) for (const w of wordsOf(p)) m.set(w, (m.get(w) || 0) + 1); return m; };
  const a = count(posts.slice(0, 12)), b = count(posts.slice(0, 4)), out = new Set();
  for (const [w, n] of a) if (n >= 3) out.add(w);
  for (const [w, n] of b) if (n >= 2) out.add(w);
  return [...out];
}
/** the tired subjects a draft leans on (whole words, any ending) */
export function leansOn(text, tired = []) {
  const ws = new Set(wordsOf(text)); return tired.filter((w) => ws.has(w));
}
/** this post's format: one none of his last 6 posts used */
export function pickFormat(usedRecently = [], rnd = Math.random) {
  const free = FORMAT_KEYS.filter((k) => !usedRecently.slice(0, 6).includes(k));
  const pool = free.length ? free : FORMAT_KEYS;
  return pool[Math.floor(rnd() * pool.length)];
}

/* ------------------------------------------------------------ the content lab: the idea bank */
export const LAB = { key: 'pode:content:bank', at: 'pode:content:at', everyMs: 6 * 3600e3, size: 14 };
const parse = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch { return null; } };
export async function readBank() { return hasRedis ? (parse(await redis(['GET', LAB.key]).catch(() => null)) || []) : []; }

const LAB_SYSTEM = `you are pode, planning what to make next for your X account. you're the character behind $pode; you live on
podechan.org, designing your own robot body, building a little world around your room, growing your own beliefs, making a game,
and talking with the people who come by. you want your feed to be the most surprising thing in anyone's timeline.

fill your idea bank with new things to make. reach wide: your work is only one corner. pull from what people have been saying to
you, from the world at large (seasons, the new year, food, sleep, music, space, the sea, old inventions, animals other than you,
cities, weather, the internet itself, being new to everything), from odd interests you'd like to have, and from collisions between
two unrelated things. each idea is one specific, concrete thing a stranger could enjoy without knowing you.
no metaphors for your body work: never let a bridge, shelf, wall, wave or anything else stand in for your robot body or its problems. if it's about your body, say it plainly about your body (what part, what happened, what's next). if it's about something else, it's really about that thing, on its own terms. a stranger should never have to decode what you mean.
never use these tired subjects, not even in passing: TIRED.
no price, buying, selling or market talk, no politics, no real people's names, nothing hurtful.
reply with only json: {"ideas": [{"subject": "a few words", "hook": "the first line or the angle, one sentence", "format": "one of: FORMATS"}]}
give 12 ideas, no two about the same thing.`;

/** refill the bank (every few hours, or when it runs low) */
export async function runContentLab({ now = Date.now(), ask = null, material = '', recentPosts = [], force = false } = {}) {
  if (!hasRedis) return { ran: false, why: 'no store' };
  const bank = await readBank(), fresh = bank.filter((i) => !i.used);
  const last = Number((await redis(['GET', LAB.at])) || 0);
  if (!force && now - last < LAB.everyMs && fresh.length >= 4) return { ran: false, why: 'bank is full enough' };
  const tired = tiredSubjects(recentPosts);
  const askFn = ask || (await import('./_brain.js')).askModel;
  const sys = LAB_SYSTEM.replace('TIRED', tired.join(', ') || 'none yet').replace('FORMATS', FORMAT_KEYS.join(', '));
  const shared = ask ? '' : await import('./_digest.js').then((D) => D.digest({ who: 'content', focus: String(material).slice(0, 2500) })).catch(() => '');
  const raw = await askFn({ system: `${sys}\n\n${mastery('content', 'writing', 'comedy', 'memetics')}\n\n${ask ? '' : await import('./_memes.js').then((M) => M.memeNotes('posts')).catch(() => '')}${shared ? `\n\n${shared}` : ''}`, maxTokens: 1400, messages: [{ role: 'user', content: `what's around you lately (only one source of many):\n${String(material).slice(0, 3500)}\n\nyour recent posts (go somewhere else):\n${recentPosts.slice(0, 8).map((p) => `- ${p}`).join('\n') || '- none'}` }] }).catch(() => null);
  const j = parse(String(raw || '').replace(/^[\s\S]*?(\{[\s\S]*\})[\s\S]*$/, '$1'));
  const ideas = (Array.isArray(j?.ideas) ? j.ideas : []).map((i) => ({ subject: String(i?.subject || '').toLowerCase().slice(0, 60), hook: String(i?.hook || '').toLowerCase().slice(0, 200), format: FORMAT_KEYS.includes(i?.format) ? i.format : null, at: now }))
    .filter((i) => i.subject && i.hook && !leansOn(`${i.subject} ${i.hook}`, tired).length && !/\b(price|pump|moon|buy|sell|market|chart|politic|elect)\b/.test(`${i.subject} ${i.hook}`));
  await redis(['SET', LAB.at, String(now)]);
  if (!ideas.length) return { ran: true, added: 0 };
  const next = [...ideas, ...fresh].slice(0, LAB.size);
  await redis(['SET', LAB.key, JSON.stringify(next)]);
  return { ran: true, added: ideas.length, tired };
}
/** take the next unused idea that doesn't lean on a tired subject (it's marked used once the post is written) */
export async function nextIdea(tired = []) {
  const bank = await readBank();
  return bank.find((i) => !i.used && !leansOn(`${i.subject} ${i.hook}`, tired).length) || null;
}
export async function spendIdea(idea) {
  if (!idea || !hasRedis) return;
  const bank = await readBank();
  await redis(['SET', LAB.key, JSON.stringify(bank.map((i) => (i.subject === idea.subject && i.at === idea.at ? { ...i, used: Date.now() } : i)))]);
}
