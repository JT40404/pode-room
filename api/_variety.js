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

/** the ways a video can show its thing. each is a straight way of explaining something real, never a costume for it (the heists, trials and
 * breakup speeches are gone, dec 30: people couldn't tell what they were about). `cuts` are only where to start */
export const SHOWS = {
  how_it_works: { how: 'a plain "here is how it works": the thing, its parts, and what each one does, in order', cuts: 'zoom_punch, freeze' },
  demo: { how: 'a demo: show the thing doing what it does, then say what just happened', cuts: 'slowmo, zoom_punch' },
  before_after: { how: 'before and after: how it was, what changed, how it is now', cuts: 'flash, rewind' },
  build_log: { how: 'a build log: what he made or changed, step by step, up to where it stands', cuts: 'freeze, zoom_punch' },
  mistake: { how: 'what went wrong: what he expected, what happened, why, and what he will try', cuts: 'freeze, shake' },
  test_report: { how: 'a test report: what was tested, how, the result, and what the result does not mean', cuts: 'slowmo, caption' },
  numbers: { how: 'told through its real numbers: how big, how many, how heavy, next to things everyone knows', cuts: 'zoom_punch, caption' },
  expected: { how: 'what everybody expects it to be, then what it actually is', cuts: 'flash, dutch' },
  question: { how: 'the question everyone would ask about it, answered properly, one step at a time', cuts: 'caption, zoom_punch' },
  tour: { how: 'a tour of the thing: go to each part or place in turn and say what it is for', cuts: 'spotlight, freeze' },
  choice: { how: 'a choice he had to make: the two real options, what each one costs, and which he picked', cuts: 'mirror, zoom_punch' },
  why: { how: 'why it is like that: the odd thing you can see first, then the reason behind it', cuts: 'freeze, dutch' },
  small_part: { how: 'one small part nobody notices: find it, zoom in on it, say what would happen without it', cuts: 'spotlight, shake' },
  fact: { how: 'one true surprising fact, then how we know it, then what it changes', cuts: 'zoom_punch, flash' },
  step_by_step: { how: 'the whole thing in numbered steps, first to last', cuts: 'flash, caption' },
  next_up: { how: 'where it stands today and the exact next thing to be done, and why that one first', cuts: 'freeze, zoom_punch' },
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
