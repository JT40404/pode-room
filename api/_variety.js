// keeps what he makes from going round in circles. a subject he has told people about rests for a day (his knees, the front
// shove, the couch cushion), every video is a different kind of show, and its moves, edits and look can't be the last ones again
export const SUBJECTS = {
  'his knees': /\bknees?\b/i, 'his hips and ankles': /\b(hips?|ankles?)\b/i, 'jumping': /\bjump\w*\b/i, 'staying up when pushed': /\b(shov\w*|push(ed|es)?|tip(s|ped|ping)?( over)?|balance)\b/i,
  'the battery': /\b(batter(y|ies)|2\.2 ?ah|lipo|mah)\b/i, 'his shoulders and arms': /\b(shoulders?|arms?|elbows?)\b/i, 'his hands': /\b(hands?|fingers?|grips?|gripp\w*)\b/i, 'his feet and toes': /\b(feet|foot|toes?)\b/i,
  'motor strength': /\b(torque|kg\.?cm|motors?|servos?)\b/i, 'his shell and spots': /\b(shell|spots|skin|print(ed|er|ing)?)\b/i, 'his eyes': /\b(eyes?|camera|vision)\b/i, 'his voice': /\b(speaker|microphone|my voice)\b/i, 'his weight': /\b(grams?|weighs?|heavier|lighter)\b/i,
  'his brain': /\b(brain|language model|raspberry|hailo|esp32)\b/i, 'the tests': /\b(checks? failing|physics tests?|all (six|6) )/i,
  'the couch cushion': /\b(couch|cushion)\b/i, 'the launch gauge': /\blaunch(es|ed)?( gauge)?\b/i, 'the glass table': /\b(glass|table)\b/i, 'game levels': /\blevels?\b|\btower defen[cs]e\b/i, 'the wormhole': /\bwormhole\b/i, 'hungry guys': /\bhungry\b/i,
  'the plushie': /\b(plush\w*|squish\w*)\b/i, 'his post numbers': /\b(views|likes)\b/i, 'holders and votes': /\b(holders?|council|votes?|locks?)\b/i, 'his room': /\b(abode|my room|garden|the window)\b/i, 'memes': /\bmemes?\b/i,
};
export const REST = { ms: 22 * 3600e3, posts: 8 };
export const subjectsOf = (t) => Object.entries(SUBJECTS).filter(([, r]) => r.test(String(t || ''))).map(([k]) => k);
/** the big theme of a post. a feed that stays on one looks like it's all he does, so the game gets one post in any four, and
 * his robot body never gets three running */
const GAME = /\b(powerbomb|my game|game levels?|hungry guys?|tower defen[cs]e)\b/i, BODY = /\b(robot body|robot brain|my (body|legs?|knees?|hips?|ankles?|shell|motors?|battery|neck|shoulders?))\b/i;
export const themeOf = (t) => (GAME.test(String(t || '')) ? 'game' : BODY.test(String(t || '')) ? 'body' : 'other');
/** the themes that have had enough for now, from his last posts (texts, newest first) */
export function crowded(texts = []) { const T = texts.slice(0, 3).map(themeOf), out = []; if (T.includes('game')) out.push('game'); if (T.length >= 2 && T[0] === 'body' && T[1] === 'body') out.push('body'); return out; }
/** what he told people about in the last day (posts: [{ text, lines, at }], newest first) */
export function resting(posts = [], now = Date.now()) {
  const out = new Set(); posts.filter((p, i) => i < REST.posts || now - (p.at || 0) < REST.ms).filter((p) => now - (p.at || now) < 3 * REST.ms).slice(0, 26).forEach((p) => { for (const s of subjectsOf(p.text)) out.add(s); }); return [...out];
}
/** the resting subjects a new post is mostly about: more than half of what it mentions, or its opening */
export function sameAgain(text, rest = []) {
  const all = subjectsOf(text), old = all.filter((s) => rest.includes(s)), head = subjectsOf(String(text).split(/(?<=[.!?:])\s/).slice(0, 2).join(' ')).filter((s) => rest.includes(s));
  return old.length && (old.length * 2 >= all.length || head.length) ? old : [];
}

/** kinds of show a video can be: a form everyone knows, which says how it's told, cut and acted. `cuts` are only where to start */
export const SHOWS = {
  infomercial: { how: 'a late-night infomercial for the thing: a ridiculous everyday problem, then the thing as the answer, then "but wait"', cuts: 'card, zoom_punch, chart, flash' },
  nature: { how: 'a hushed nature documentary, watching himself work from the bushes like a rare event', cuts: 'letterbox, slowmo, night_vision look, thermal' },
  heist: { how: 'a heist briefing: the target, the plan in steps, the one thing that can go wrong', cuts: 'blueprint, card, spotlight, dutch' },
  trial: { how: 'he puts the part or problem on trial: he is the judge, the witness and the only juror', cuts: 'zoom_punch, freeze, black_and_white look, card' },
  support: { how: 'a call to customer support where he is both the caller and the support line', cuts: 'mirror, glitch, card, echo' },
  sports: { how: 'live sports commentary on something that takes four seconds, then the replay', cuts: 'slowmo, rewind, chart, airhorn' },
  training: { how: 'an exercise video: he trains the exact part he is talking about and counts the reps wrong', cuts: 'caption, chart, clones, flash' },
  horror: { how: 'a horror trailer where the monster is a very small technical detail', cuts: 'ominous, glitch, spotlight, vhs look' },
  tour: { how: 'a museum audio guide walking you past the thing as if it were three hundred years old', cuts: 'letterbox, sheet, freeze, film look' },
  cooking: { how: 'a cooking show: ingredients, steps, "here is one i made earlier", and it is not food', cuts: 'card, zoom_punch, doodle, sticker' },
  breakup: { how: 'a breakup speech to the part that let him down, or a love letter to the one that did not', cuts: 'slowmo, letterbox, spotlight, black_and_white look' },
  safety: { how: 'an airline safety demonstration for something that needs none', cuts: 'caption, mirror, card, dutch' },
  detective: { how: 'a detective closing in on what really happened, one clue at a time, and the culprit is him', cuts: 'black_and_white look, freeze, spotlight, doodle' },
  tutorial: { how: 'an over-confident how-to where every step quietly makes it worse', cuts: 'card, rewind, pixelate, caption' },
  auction: { how: 'he presents the thing like a priceless lot, describes every flaw as a feature, and nobody is in the room', cuts: 'spotlight, clones, zoom_punch, sheet' },
  time: { how: 'the same tiny event told three times: how he remembers it, how it looked, what the numbers say', cuts: 'rewind, card, blueprint, freeze' },
  argument: { how: 'an argument between two versions of him, one of them always calm and always wrong', cuts: 'mirror, clones, thermal, zoom_punch' },
  onetake: { how: 'no tricks: one long confident ramble that he acts out with his whole body, with one single cut saved for the end', cuts: 'one edit only, on the last line' },
};
export function pickShow(used = [], rnd = Math.random) { const free = Object.keys(SHOWS).filter((k) => !used.slice(0, 12).includes(k)), pool = free.length ? free : Object.keys(SHOWS); return pool[Math.floor(rnd() * pool.length)]; }

const big = (m) => !['none', 'lean_in', undefined, null].includes(m);
/** the edits, moves and looks of his last few videos, for the prompt and for the check */
export function lately(videos = []) {
  const v = videos.slice(0, 4), count = (f) => { const m = {}; for (const d of v) for (const x of new Set(f(d))) m[x] = (m[x] || 0) + 1; return m; };
  return { edits: count((d) => (d.edits || []).map((e) => e.fx)), moves: count((d) => (d.moves || []).filter((m) => big(m) && !/^own:/.test(m))), looks: v.slice(0, 3).map((d) => d.look || 'normal').filter((l) => l !== 'normal'), n: v.length };
}
/** what makes this cut look like the last ones (empty: fresh enough) */
export function staleCut(st, videos = []) {
  const L = lately(videos), out = [], E = [...new Set((st.edits || []).map((e) => e.fx))], M = [...new Set((st.moves || []).filter((m) => big(m) && !/^own:/.test(m)))], last = videos[0], old = E.filter((e) => (L.edits[e] || 0) >= 2), oldM = M.filter((m) => (L.moves[m] || 0) >= 2);
  if (old.length && old.length * 2 >= E.length) out.push(`the edits are the usual ones (${old.join(', ')}): use others`);
  if (oldM.length && oldM.length * 2 >= M.length) out.push(`the moves are the usual ones (${oldM.join(', ')}): use others, or make some up`);
  if (last && E.length > 1 && E.every((e) => (last.edits || []).some((x) => x.fx === e))) out.push('every edit was in the last video too'); if (st.look && st.look !== 'normal' && L.looks.includes(st.look)) out.push(`the ${st.look} look was just used`);
  return [...new Set(out)];
}
/** he always has to be heard: which edits bend his voice, and which make a big noise */
export const BENDS = ['bass_boost', 'echo'], LOUD = ['airhorn', 'freeze', 'glitch', 'zoom_punch', 'laser_eyes', 'rewind', 'shake', 'ominous', 'spotlight', 'news'];
/** the line that says what the video is about stays clean, his voice is bent once at most, and there's never a noise on every line */
export function hearable(edits = [], lines = 0) {
  let bends = 0, loud = 0; const cap = Math.max(2, Math.ceil(lines * 0.45)), at = new Set();
  return edits.filter((e) => { if (BENDS.includes(e.fx)) { if (e.line === 1 || bends) return false; bends++; } if (LOUD.includes(e.fx)) { if ((e.line === 1 && e.fx !== 'news') || loud >= cap || at.has(e.line)) return false; loud++; at.add(e.line); } return true; });
}
