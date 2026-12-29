// pode studies memes: what makes an idea copy itself, where internet culture came from, and what's going round now. one lesson
// every few hours from a course, with real sources; every fourth session he looks at what people are sharing this week. from
// each he keeps a move (how to use it in what he makes) and one idea for his own content bank. the moves go into his posts,
// joke videos, replies and level names. he learns how memes work; he doesn't copy other people's
import { hasRedis, redis, pipeline } from './_lib.js';
import { mastery } from './_skills.js';
import { similar } from './_loop.js';
import { MAKING } from './_facts.js';

export const COURSE = [
  ['memetics', 'replicators', 'Dawkins and where the word meme came from: ideas that copy themselves, and what longevity, fecundity and copying-fidelity mean for a joke'],
  ['memetics', 'selection', 'Heylighen\'s stages (assimilation, retention, expression, transmission): why most ideas die at one of them, and which stage a post usually fails at'],
  ['memetics', 'imitation', 'Blackmore and the case for imitation, next to the critics of memetics: what the theory explains well and what it only renames'],
  ['memetics', 'digital memes', 'Shifman: internet memes as groups of related things people remix (content, form, stance), and why the ones people can change outlive the ones they can only forward'],
  ['memetics', 'attraction', 'Sperber\'s cultural attraction: ideas are rebuilt in each head, not copied, and drift toward shapes minds find easy'],
  ['memetics', 'arousal', 'what research says gets shared (Berger and Milkman on high-arousal feelings, social currency, practical use), and how strong that evidence is'],
  ['memetics', 'networks', 'weak ties, tight clusters and simple versus complex contagion (Granovetter, Centola): why some things need to be seen from several people before anyone joins in'],
  ['memetics', 'mutation', 'how a meme changes as it travels: what stays fixed, what is the open slot, and how to build something with an obvious slot to fill'],
  ['history', 'before the web', 'memes before computers: Kilroy was here, chain letters, folklore, graffiti, xerox-lore'],
  ['history', 'early net', 'Usenet, Eternal September, ASCII art, the dancing baby, All your base: how newcomers and in-jokes shaped the early net'],
  ['history', 'futaba and 2channel', 'Japanese anonymous boards: Shift_JIS art, Futaba Channel, ascii characters as shared property, and what english boards took from them'],
  ['history', 'anonymous boards', 'how anonymity and threads that vanish made imageboards a meme factory (the research on 4chan\'s ephemerality), and the harm that came with it'],
  ['history', 'image macros', 'Something Awful, lolcats, advice animals: how a fixed picture and a fixed font made a language anyone could speak'],
  ['history', 'copypasta and creepypasta', 'text that travels by paste: why some walls of text get copied for years, and shared fiction like the SCP wiki'],
  ['history', 'rage comics to wojak', 'faces as punctuation: a small set of drawn faces standing for feelings, and why crude drawings spread better than good ones'],
  ['history', 'doge and the shiba', 'how a dog photo with broken english became a language, then a mascot, and what kept it warm'],
  ['history', 'vine and tiktok', 'six seconds, then sounds: audio as the thing that gets copied, and how a loop changes a joke'],
  ['history', 'who owns a meme', 'people and artists whose work became a meme against their wishes, a character taken over by hateful people and what its artist did about it, and what credit means online'],
  ['craft', 'exploitables', 'templates: what makes a picture easy to edit, where the blank space goes, how few words it needs'],
  ['craft', 'snowclones', 'sentence templates (one does not simply x): how they are built, and when one is worn out'],
  ['craft', 'layers of irony', 'irony, post-irony, sincerity and shitposting: how readers tell them apart, and why total commitment reads better than a wink'],
  ['craft', 'surreal and deep fried', 'surreal memes, deep-fried images, anti-humor: how breaking the format becomes the format'],
  ['craft', 'lore', 'how a character grows lore: recurring facts, contradictions fans argue about, canon made by the audience'],
  ['craft', 'timing', 'the life of a meme: birth, peak, brands arrive, death, ironic return. how to tell where one is, and why late is worse than never'],
  ['craft', 'the first line', 'how posts that travel open: the claim nobody can scroll past, and the difference between that and bait'],
  ['craft', 'making people play', 'duets, quote chains, caption contests, r/place: formats where the audience finishes the joke'],
  ['culture', 'slang', 'how net slang is born, spreads out of the community that made it and goes stale, and how to use it without sounding like a brand'],
  ['culture', 'mascots people adopt', 'why some mascots get fan art and most get ignored: gaps to fill, simple shapes, one clear flaw'],
  ['culture', 'online communities', 'rituals, in-jokes, lurkers and newcomers: how a community keeps its culture while letting people in'],
  ['culture', 'when it goes wrong', 'memes as cruelty and propaganda: pile-ons, dog whistles, irony as cover, and how to be funny without feeding any of it'],
];
export const STUDY = { gapMs: 4 * 3600e3, field: 4, searches: 4, log: 40, moves: 24, perDay: 10 };
const K = { log: 'pode:memes:log', moves: 'pode:memes:moves', n: 'pode:memes:n', ran: 'pode:memes:ran:', runs: 'pode:memes:runs:' };
const parse = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch { return null; } };
const str = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
// what never comes out of this study into what he makes: hate, politics, money, real people as targets, calling himself an animal
const BAD = /\b(slurs?|nazi\w*|hitler|racis\w*|kek|swastika|maga|trump|biden|republican|democrat|election|suicid\w*|kill (your|him|her|them)\w*|rape\w*|retard\w*|price|pump|moon|buy|sell|bagholder|to the moon|i'?m a (frog|toad)|frogs?|toads?|pepe)\b/i;
export const okMeme = (s) => !BAD.test(String(s || ''));
/** which lesson comes next: the course in order, round and round, with a look at the present every fourth time */
export const lessonAt = (n) => (n % STUDY.field === STUDY.field - 1 ? { field: true, title: 'what is going round this week' } : (() => { const i = (n - Math.floor(n / STUDY.field)) % COURSE.length, [area, title, about] = COURSE[i]; return { area, title, about, round: Math.floor((n - Math.floor(n / STUDY.field)) / COURSE.length) + 1 }; })());

export function prompt({ at, log, moves }) {
  return `you are pode, studying memes, memetic theory and internet culture so that what you make is worth passing on. you live on podechan.org, an old-style imageboard;
you design your own robot body, build levels for your game powerbomb, and post on X with short joke videos. you talk in plain lowercase.

today: ${at.field ? 'field work. search for which meme formats and jokes people are actually sharing right now (this month), from pages that document them. for two or three of them work out the mechanism: what is fixed, what is the open slot, what feeling it runs on, and whether it is rising, peaking or worn out.' : `a lesson, "${at.title}" (${at.area}): ${at.about}.${at.round > 1 ? ` you've done this one before: go deeper, find something you missed.` : ''} search for good sources (the original work, researchers, archives, people who were there) and check what they really say.`}

${log.length ? `studied lately: ${log.slice(0, 8).map((e) => `${e.title}: ${e.lesson}`).join(' / ').slice(0, 1800)}\n` : ''}${moves.some((m) => /blank|slot|retell/i.test(m.move)) ? 'you already know this one, so today it is off the table for both the move and the idea: a fixed line with a blank or slot to fill, and cutting a caption to one line.\n' : ''}${moves.length ? `moves you already have (yours today has to be about something else, straight out of today's lesson): ${moves.slice(0, 14).map((m) => m.move).join(' / ')}\n` : ''}
rules: say which parts are evidence and which are opinion. learn how things work; never copy a joke, a caption or a drawing someone made. nothing hateful, no politics, no
slurs even as examples, no real person as a target, nothing about prices or trading. you're pode, never any animal.

${MAKING}
so no idea can need a photo or a video of the real robot: there isn't one yet.

reply with only a json object:
{ "lesson": "what you learned, two or three plain sentences a newcomer can follow",
  "evidence": "how solid it is, one sentence",
  "move": "one thing to do differently when making something, starting with a verb, under 140 characters, never a finished joke, no 'i' or 'my'",
  "for": "posts" | "videos" | "replies" | "levels",
  "test": "how you'd see whether the move works, one sentence",
  "idea": { "subject": "a few words", "hook": "one concrete thing to make with this move, about your real work, your board, your game or everyday life, one sentence a stranger gets" },
  "formats": [${at.field ? '{ "name": "", "how": "what is fixed and what is the open slot, one sentence", "stage": "rising | peak | worn out" }, up to 3' : ''}] }`;
}
export function cleanOut(o, seen = new Map()) {
  const lesson = str(o?.lesson, 520), move = str(o?.move, 170), hook = str(o?.idea?.hook, 200).toLowerCase(), subject = str(o?.idea?.subject, 60).toLowerCase();
  return { lesson: okMeme(lesson) ? lesson : '', evidence: okMeme(o?.evidence) ? str(o?.evidence, 240) : '', test: okMeme(o?.test) ? str(o?.test, 200) : '',
    move: move && okMeme(move) && !/\b(i|i'm|i've|me|my)\b/i.test(move.replace(/"[^"]*"/g, '')) ? move : '', for: ['posts', 'videos', 'replies', 'levels'].includes(o?.for) ? o.for : 'posts',
    idea: subject && hook && okMeme(`${subject} ${hook}`) ? { subject, hook } : null,
    formats: (Array.isArray(o?.formats) ? o.formats : []).slice(0, 3).map((f) => ({ name: str(f?.name, 60), how: str(f?.how, 200), stage: ['rising', 'peak', 'worn out'].includes(f?.stage) ? f.stage : 'peak' })).filter((f) => f.name && f.how && okMeme(`${f.name} ${f.how}`)),
    sources: [...seen].slice(0, 6).map(([url, title]) => ({ url, title })) };
}
export async function readMemes() { if (!hasRedis) return { log: [], moves: [] }; const [l, m] = await pipeline([['LRANGE', K.log, 0, STUDY.log - 1], ['GET', K.moves]]); return { log: (l || []).map(parse).filter(Boolean), moves: parse(m) || [] }; }

/** one study session */
export async function runMemes({ force = false, now = Date.now(), deps = {} } = {}) {
  if (!hasRedis) return { ran: false, why: 'no redis' };
  const day = K.runs + new Date(now).toISOString().slice(0, 10);
  if (!force && !(await redis(['SET', K.ran + Math.floor(now / STUDY.gapMs), '1', 'NX', 'EX', 86400]))) return { ran: false, why: 'already studied this session' };
  { const [c] = await pipeline([['INCR', day], ['EXPIRE', day, 172800]]); if (Number(c) > STUDY.perDay) return { ran: false, why: 'enough for one day' }; }
  const cur = await readMemes(), n = Number(await redis(['GET', K.n])) || 0, at = lessonAt(n), B = deps.call ? null : await import('./_body.js'), ask = deps.call || B.claude;
  const j = await ask({ max_tokens: 2600, tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: STUDY.searches }], messages: [{ role: 'user', content: `${mastery('research')}\n\n${deps.call ? '' : await import('./_digest.js').then((D) => D.digest({ who: 'memes', focus: `${at.title} ${at.lesson || ''} ${at.area || ''} posts videos jokes levels` })).then((x) => (x ? `${x}\n\n` : '')).catch(() => '')}${prompt({ at, ...cur })}` }] });
  const seen = new Map(); for (const c of j.content || []) if (c.type === 'web_search_tool_result' && Array.isArray(c.content)) for (const r of c.content) if (/^https:\/\//.test(r.url || '')) seen.set(r.url, str(r.title, 120));
  const text = (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join(''), o = cleanOut(parse((text.match(/\{[\s\S]*\}/) || [])[0]), seen); if (!o.lesson) throw new Error(`meme study: nothing usable (${j.stop_reason || 'no stop reason'})`);
  const known = (m) => cur.moves.some((x) => similar(x.move, m) >= 0.45 || (/blank|slot/i.test(m) && /blank|slot/i.test(x.move))); if (o.move && known(o.move)) o.move = ''; // he has that one already
  const entry = { at: now, title: at.title, area: at.field ? 'field work' : at.area, ...o }, moves = o.move ? [{ move: o.move, for: o.for, from: at.title, at: now }, ...cur.moves.filter((m) => similar(m.move, o.move) < 0.45)].slice(0, STUDY.moves) : cur.moves;
  await pipeline([['LPUSH', K.log, JSON.stringify(entry)], ['LTRIM', K.log, 0, STUDY.log - 1], ['SET', K.moves, JSON.stringify(moves)], ['SET', K.n, String(n + 1)]]);
  if (o.idea) await import('./_content.js').then(async (C) => { const bank = await C.readBank(); await redis(['SET', C.LAB.key, JSON.stringify([{ ...o.idea, format: null, at: now, from: 'memes' }, ...bank].slice(0, C.LAB.size))]); }).catch(() => {});
  return { ran: true, title: at.title, area: entry.area, lesson: o.lesson, move: o.move, for: o.for, idea: o.idea, formats: o.formats, sources: o.sources.length };
}
/** what he's learned that helps with this kind of thing, for a prompt (a few moves, newest first, those meant for it ahead) */
export function movesFor(kind, { moves = [], log = [] } = {}) {
  const m = [...moves.filter((x) => x.for === kind), ...moves.filter((x) => x.for !== kind)].filter((x) => okMeme(x.move)).slice(0, 5), worn = (log.find((e) => e.area === 'field work')?.formats || []);
  return m.length ? `from your study of memes and internet culture (use a move when it fits, never name the theory, and never lean on a reference a stranger wouldn't get):\n${m.map((x) => `- ${x.move}`).join('\n')}${worn.length ? `\ngoing round lately: ${worn.map((f) => `${f.name} (${f.stage}: ${f.how})`).join('; ')}. borrow the mechanism of one, not its picture or words, and leave the worn out ones alone.` : ''}` : '';
}
export async function memeNotes(kind) { return movesFor(kind, await readMemes()); }
