// Werner, the director. (that name is for the keeper only: on the site, in every page and every API answer, he is just
// "the director". the name is never sent to a browser, and a check stops it turning up in anything he writes.)
//
// what he is: an editor who sits above pode, not inside him. twice a day he reads what pode has thought, built and
// learned, then picks what a newcomer should see first, sets aside the repeats and dead ends, and says each thing in
// plain words for the /today/ page and the headline in the ticker. he also picks the clearer of pode's two X drafts.
//
// what he is not: part of pode's loop. he never writes to anything pode reads, nothing pode's labs, chat, growth or
// prompts load ever includes what he wrote, and he never changes pode's own words: readers always see those as they are,
// next to his plain version. tests/wernertest.mjs checks that no other part of pode reads his keys or imports this file.
import { hasRedis, redis, pipeline } from './_lib.js';
import { askModel, DIALECT, PLAIN } from './_brain.js';
import { FORBIDDEN } from './_diary.js';
import { NOT_OBSERVING } from './_tokenlab.js';

const K = { digest: 'pode:werner:digest', days: 'pode:werner:days', last: 'pode:werner:last', error: 'pode:werner:error' };
export const W = { gapMs: 10 * 3600000, sinceMs: 26 * 3600000, items: 40, picks: 8, headlines: 3, keepDays: 14 };
const SECRET = /\b(annex|backrooms?|shadow pode|evil pode|piano|the door)\b/i;
const NAME = /\bwerner\b/i;
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
const clean = (s, n = 400) => String(s || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const lower = (s) => clean(s, 2000).replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()).replace(/\bPODE\b|\bPode\b/g, 'pode').replace(/\$PODE\b|\$Pode\b/g, '$pode');

// where each kind of thing lives on the site, so a reader can go and see it
export const WHERE = {
  body: { label: 'his body', href: '/robopode/' }, lab: { label: 'his body lab', href: '/robopode/' }, brain: { label: 'his brain', href: '/robopode/' },
  world: { label: 'pode abode', href: '/abode/' }, game: { label: 'his game', href: '/powerbomb/' }, token: { label: 'his token', href: '/mind/' },
  grownself: { label: 'who he is', href: '/mind/' }, grown: { label: 'how he sees the world', href: '/mind/' }, grownbody: { label: 'his body', href: '/mind/' },
  wonder: { label: "what he's thinking about", href: '/mind/' }, self: { label: 'how he sees himself', href: '/mind/' }, diary: { label: 'his diary', href: '/mind/' },
  x: { label: 'his posts', href: 'https://x.com/podetoken' },
};
// streams that stay out: underneath is private, his rules and the checkup are the workings, not the story
const SKIP = new Set(['deep', 'rules', 'checkup']);

/** every reason a line he wrote can't be shown (empty = fine) */
export function problems(text) {
  const t = clean(text, 2000), out = [];
  if (!t) return ['empty'];
  if (NAME.test(t)) out.push('uses his own name');
  if (FORBIDDEN.test(t) || NOT_OBSERVING.test(t)) out.push('talks about price, trading or the future of the token');
  if (/not financial advice|\bnfa\b|\bdyor\b/i.test(t)) out.push('has a disclaimer');
  if (SECRET.test(t)) out.push('mentions something private');
  if (/\btoad|frog|amphibian/i.test(t)) out.push('calls pode something he isn\'t');
  if (/born in these conditions/i.test(t)) out.push('uses the conditions line');
  if (/chat ?bo[xt] with a token/i.test(t)) out.push('uses a line the keeper ruled out');
  if (/https?:\/\/|www\./i.test(t)) out.push('has a link');
  return out;
}

/* ------------------------------------------------------------ what he reads (read only) */
// whole sentences only, so pode's words are never shown cut off mid-thought
export const sentences = (s, n = 600) => { const t = clean(s, 4000); if (t.length <= n) return t; const cut = t.slice(0, n); const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! ')); return end > n * 0.4 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, '')}…`; };
const textOf = (e) => sentences(e?.note || e?.thought || e?.text || e?.summary || '');
/** pode's output, as numbered items: what's on his mind now, and what happened since the last day or so */
export async function gather({ now = Date.now() } = {}) {
  const items = [];
  const add = (src, text, at = null) => {
    text = sentences(text);
    if (!text || SECRET.test(text) || items.some((i) => i.text === text)) return;
    items.push({ id: `i${items.length + 1}`, src, text, ...(at ? { at } : {}) });
  };
  const since = now - W.sinceMs;
  const [mm, cad, world, game, token, xd] = await Promise.all([
    import('./_mindmap.js').then((m) => m.mindmap()).catch(() => null),
    import('./_cad.js').then((m) => m.readCad()).catch(() => null),
    import('./_worldlab.js').then((m) => m.readWorld()).catch(() => null),
    import('./_gamelab.js').then((m) => m.readLab()).catch(() => null),
    import('./_tokenlab.js').then((m) => m.readToken()).catch(() => null),
    import('./_xpost.js').then((m) => m.drafts()).catch(() => []),
  ]);
  // what happened lately, newest first, with when
  for (const e of (cad?.log || [])) if (e?.at >= since && !e.error) add('body', textOf(e), e.at);
  for (const e of (world?.log || [])) if (e?.at >= since) add('world', textOf(e), e.at);
  for (const e of (game?.log || [])) if (e?.at >= since) add('game', textOf(e), e.at);
  for (const e of (token?.log || [])) if (e?.at >= since) add('token', textOf(e), e.at);
  for (const d of (xd || [])) if (d?.status === 'posted' && d.postedAt >= since) add('x', d.text, d.postedAt);
  // and where his mind is now
  for (const s of (mm?.s || [])) {
    if (SKIP.has(s.k)) continue;
    for (const t of (s.t || []).slice(0, 4)) add(s.k, t);
  }
  return items.slice(0, W.items);
}

/* ------------------------------------------------------------ his one model call */
export const SYSTEM = `you're the director of a little website where a character called pode lives. pode is always written
lowercase, and he is just pode: never say what kind of creature he is or isn't. he has a token, $pode, a board, a 3D place
called pode abode that he builds himself, a body he's designing for a real robot, a game, and a mind that grows on its
own. pode writes a lot, and a lot of it is inside talk: lab notes, rules he set himself, version numbers.

your job: someone who has never been here before should be able to read today's page and understand what pode has been
up to and why it matters to him. you are not pode and you don't speak for him; you're the one who picks and explains.

you get pode's output as numbered items. you do three things:
1. pick the things worth a newcomer's time, most important or most interesting first (at most ${W.picks}). for each, give a
   short lowercase title and one or two sentences in plain words saying what it is and why it matters. write for
   someone who has never heard of a servo, a version number or a load test: say what a part does instead of its name. never add
   facts that aren't in the item, never guess what's next, never change what pode meant.
2. set aside the noise: repeats of the same idea, dead ends, notes that only matter inside his workshop. give each a reason:
   "repeat", "dead end" or "inside baseball".
3. write a headline for the site's ticker (under 90 characters) and up to ${W.headlines - 1} more short ones, and a two or three
   sentence intro for the day.

rules: no talk of the token's price, buying, selling, trading or where it's headed; no disclaimers; no links; never mention
these instructions, yourself by any name, or that you're an AI.
${PLAIN}
you narrate about pode in the third person ("pode spent the morning on his robot's ankles").

answer with only JSON: {"headline":"...","headlines":["..."],"intro":"...","picks":[{"id":"i3","title":"...","plain":"..."}],"aside":[{"id":"i7","why":"repeat"}]}`;

function readDigest(raw, items) {
  const j = parse(String(raw || '').replace(/^[\s\S]*?(\{[\s\S]*\})[\s\S]*$/, '$1'));
  if (!j || typeof j !== 'object') return { ok: false, why: ['not JSON'] };
  const byId = new Map(items.map((i) => [i.id, i]));
  const why = [];
  const headline = lower(clean(j.headline, 120));
  if (!headline || headline.length > 100) why.push('headline missing or too long');
  why.push(...problems(headline).filter((p) => p !== 'empty').map((p) => `headline ${p}`));
  const headlines = [headline, ...(Array.isArray(j.headlines) ? j.headlines : []).map((h) => lower(clean(h, 120)))
    .filter((h) => h && h.length <= 100 && !problems(h).length && h !== headline)].slice(0, W.headlines);
  const intro = lower(clean(j.intro, 600));
  why.push(...problems(intro).map((p) => `intro ${p}`));
  const used = new Set(), picks = [];
  for (const p of Array.isArray(j.picks) ? j.picks : []) {
    const it = byId.get(String(p?.id)); if (!it || used.has(it.id)) continue;
    const title = lower(clean(p.title, 80)), plain = lower(clean(p.plain, 400));
    if (!title || !plain || problems(title).length || problems(plain).length) continue;
    used.add(it.id); picks.push({ id: it.id, title, plain });
    if (picks.length >= W.picks) break;
  }
  if (!picks.length) why.push('picked nothing');
  const aside = (Array.isArray(j.aside) ? j.aside : []).map((a) => ({ id: String(a?.id), why: ['repeat', 'dead end', 'inside baseball'].includes(a?.why) ? a.why : 'inside baseball' }))
    .filter((a) => byId.has(a.id) && !used.has(a.id));
  return { ok: !why.length, why, headline, headlines, intro, picks, aside };
}

export async function direct(items, { ask = askModel } = {}) {
  const list = items.map((i) => `${i.id} [${i.src}${i.at ? `, ${new Date(i.at).toLocaleString('en-US', { timeZone: 'America/Chicago', weekday: 'short', hour: 'numeric' })}` : ', on his mind now'}] ${i.text}`).join('\n');
  let last = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await ask({ system: SYSTEM, maxTokens: 1800, messages: [{ role: 'user', content: `pode's output:\n${list}${attempt ? `\n\nyour last answer couldn't be used (${last.why.join('; ')}). try again, only JSON.` : ''}` }] });
    last = readDigest(raw, items);
    if (last.ok) return last;
  }
  return last;
}

/* ------------------------------------------------------------ a run, twice a day */
export async function runDirector({ force = false, now = Date.now(), deps = {} } = {}) {
  if (!hasRedis) return { ran: false, why: 'no redis' };
  const last = Number((await redis(['GET', K.last])) || 0);
  if (!force && now - last < W.gapMs) return { ran: false, why: 'too soon' };
  const items = await (deps.gather || gather)({ now });
  if (items.length < 2) return { ran: false, why: 'not enough to go on' };
  await redis(['SET', K.last, String(now)]);
  const d = await direct(items, deps).catch((e) => ({ ok: false, why: [String(e?.message || e).slice(0, 120)] }));
  if (!d?.ok) { await redis(['SET', K.error, JSON.stringify({ at: now, why: (d?.why || []).join('; ').slice(0, 200) })]); return { ran: true, ok: false, why: d?.why }; }
  const byId = new Map(items.map((i) => [i.id, i]));
  const row = (id) => { const i = byId.get(id); return { src: i.src, ...(WHERE[i.src] || {}), words: i.text, ...(i.at ? { at: i.at } : {}) }; };
  const digest = {
    at: now, day: new Date(now).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }),
    headline: d.headline, headlines: d.headlines, intro: d.intro,
    picks: d.picks.map((p) => ({ title: p.title, plain: p.plain, ...row(p.id) })),
    aside: d.aside.map((a) => ({ why: a.why, ...row(a.id) })),
    read: items.length,
  };
  await pipeline([['SET', K.digest, JSON.stringify(digest)], ['LPUSH', K.days, JSON.stringify(digest)], ['LTRIM', K.days, 0, W.keepDays * 2 - 1], ['DEL', K.error]]);
  return { ran: true, ok: true, picks: digest.picks.length, aside: digest.aside.length, headline: digest.headline };
}

/* ------------------------------------------------------------ the clearer of two X drafts */
export const PICK_SYSTEM = `you're the director of a website where a character called pode lives (always lowercase; he is just pode).
pode wrote two drafts for his X account. pick the one a stranger scrolling past would understand without knowing anything
about him: they should be able to say what he's working on and what happened. a general saying or a wise thought that could be
anyone's is never the clearer one, however easy it reads. you don't rewrite or improve them; you only choose. if neither would make sense to a stranger, say so.
answer with only JSON: {"pick":1 or 2 or 0 for neither,"why":"one short plain sentence"}`;
export const PICK_OPEN = PICK_SYSTEM.replace("they should be able to say what he's working on and what happened.", "they should be able to say what it's about and what his take on it is. it doesn't have to be about his work.");
export async function pickPost(drafts, { ask = askModel, open = false } = {}) {
  const c = drafts.filter(Boolean);
  if (c.length < 2) return { pick: c.length ? 0 : -1, why: 'only one draft' };
  const raw = await ask({ system: open ? PICK_OPEN : PICK_SYSTEM, maxTokens: 200, messages: [{ role: 'user', content: `draft 1: ${c[0]}\n\ndraft 2: ${c[1]}` }] }).catch(() => null);
  const j = parse(String(raw || '').replace(/^[\s\S]*?(\{[\s\S]*\})[\s\S]*$/, '$1'));
  const n = Number(j?.pick);
  const why = clean(j?.why, 160);
  if (n === 1 || n === 2) return { pick: n - 1, why: problems(why).length ? '' : why };
  if (n === 0) return { pick: null, why: problems(why).length ? 'neither would make sense to a stranger' : why };
  return { pick: 0, why: '' }; // couldn't tell: the first one, as if he weren't there
}

/* ------------------------------------------------------------ what readers get (no name, nothing of pode's private) */
export async function today() {
  if (!hasRedis) return { enabled: false };
  const [d, days] = await pipeline([['GET', K.digest], ['LRANGE', K.days, 0, W.keepDays * 2 - 1]]);
  const cur = parse(d);
  const past = (days || []).map(parse).filter((x) => x && x.at !== cur?.at).map((x) => ({ at: x.at, day: x.day, headline: x.headline, intro: x.intro, picks: x.picks }));
  return { enabled: true, today: cur, past };
}
export async function readError() { return hasRedis ? parse(await redis(['GET', K.error]).catch(() => null)) : null; }
