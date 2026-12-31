// one part of his work at a time. every post about his work starts from one of these: a small, real corner of the robot body, the
// brain, the game, his world or his studies, with its own facts, and always the one people have heard about least recently.
// before this he got everything at once, so whatever was unsolved (his knees) won every hour
import { SUBJECTS } from './_course.js';
const line = (x, n = 260) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, n);
/** each corner of the robot body: which parts make it, and what they're for, in words anyone follows */
const BODY = [
  ['eyes', 'his eyes', /^(eye_servo|vision_cam)/, 'both eyes turn together, moved by one tiny motor behind them, and a small camera is meant to look out through the right one. his pupils are fixed to the eyes, so where he looks is where they point.'],
  ['ears', 'his hearing', /^mic_/, 'two microphones, one on each side of his head, so he can tell which side a voice comes from. he has no ears on the outside.'],
  ['voice', 'his voice', /^(speaker|audio_amp)/, 'a small speaker sits in his head behind the mouth, with its own little amplifier, so he can talk out loud. the mouth itself is a painted line and does not move.'],
  ['balance', 'his sense of balance', /^imu/, 'one chip, about the size of a stamp, tells him which way is up and how fast he is tipping. without it he would only find out he is falling when he hits the floor.'],
  ['footfeel', 'feeling the floor', /^touch_foot/, 'a touch sensor under each foot, so he knows when a foot is really on the ground instead of guessing.'],
  ['handfeel', 'his hands', /^(hand_touch|grip_)/, 'four fingers on each hand, one motor per hand to close them, and a touch sensor in the palm, so he knows he is holding something before he squeezes.'],
  ['shoulders', 'his shoulders and arms', /^shoulder/, 'each shoulder needs two motors: one to swing the arm forward and up, one to swing it out to the side. lifting anything over his head starts here.'],
  ['neck', 'his neck', /^neck_servo/, 'one motor nods his whole head, which is the heaviest thing on him that moves by itself. it only goes ten degrees each way.'],
  ['power', 'his battery', /^battery/, 'one battery pack runs every motor and the computer. it sits as low as it can, because a low weight is what keeps him from falling over.'],
  ['computer', 'the computer inside him', /^(brain|driver)$/, 'a computer the size of a playing card, and a second small board whose only job is telling all the motors what to do.'],
  ['spine', 'his skeleton', /^(base|spine)$/, 'under the shell there is one metal post and one metal plate, and everything else is bolted to those two.'],
  ['legs', 'his legs', /^(hip_|knee_|ankle_)/, 'each leg has a hip that turns three ways, a knee and an ankle. they fold under him when he sits, which is how he rests.'],
];
function bodyCorners(cad) {
  const S = cad?.spec, out = []; if (!S?.parts) return out; const sum = cad.summary || {};
  for (const [id, subject, re, about] of BODY) { const parts = S.parts.filter((p) => re.test(p.id) && p.kind !== 'shell'); if (!parts.length) continue; const refs = [...new Set(parts.map((p) => p.ref).filter(Boolean))].slice(0, 2), g = Math.round(parts.reduce((a, p) => a + (p.mass_g || 0), 0)); out.push({ id: `body-${id}`, angle: 'update', subject: `${subject} (part of the robot body he is designing)`, facts: [about, `it is ${parts.length} part${parts.length === 1 ? '' : 's'} in the design${g ? `, ${g} grams in all` : ''}.`, refs.length ? `picked so far: ${refs.map((r) => line(r, 70)).join('; ')}.` : ''].filter(Boolean) }); }
  const spots = S.parts.find((p) => p.spots?.list)?.spots.list.length; if (spots) out.push({ id: 'body-spots', angle: 'update', subject: 'his spots (part of the robot body he is designing)', facts: [`his body has ${spots} painted spots, and every one was measured off the original drawing of him and put where it belongs, front, side and back.`, 'the shell gets 3D printed first and painted after.'] });
  out.push({ id: 'body-shell', angle: 'update', subject: 'his shell (the outside of the robot body he is designing)', facts: ['his whole outside is one sculpted skin, cut into 7 pieces so a home 3D printer can make it, then put together around the insides.', `he comes out about 33 centimetres tall${sum.looks ? `, and his outline matches his own drawing ${sum.looks}%` : ''}.`, 'the dev will print and build it by hand.'] });
  if (sum.mass_g) out.push({ id: 'body-weight', angle: 'update', subject: 'how much he will weigh (the robot body he is designing)', facts: [`the design adds up to ${(sum.mass_g / 1000).toFixed(1)} kilos over ${sum.parts} parts and ${sum.motors} motors.`, 'every gram he adds is a gram his own legs have to pick up later.'] });
  return out;
}
function levelCorners(L) {
  const out = [], lv = (L?.levels || []).slice(0, 6);
  for (const l of lv) { const e = (L.log || []).find((x) => x.name === l.name); out.push({ id: `level-${l.id}`, angle: 'work', subject: `a level he built for his game powerbomb, called "${l.name}"`, facts: [`it is a ${l.mode === 'arena' ? '3D level where you run round a floor and throw hungry guys through glass tables' : 'tower defense level seen from above, where hungry guys walk down a path to eat him'}.`, line(l.blurb), l.idea ? `the idea: ${line(l.idea)}` : '', `the boss at the end is ${l.boss?.name}.`, l.kinds?.length ? `guys he made up for it: ${l.kinds.map((k) => k.name).join(', ')}.` : '', l.special ? `a tower he invented for it: ${l.special.name}${l.special.note ? ` (${line(l.special.note, 100)})` : ''}.` : '', e?.tries ? `test bots turned down ${e.tries} version${e.tries === 1 ? '' : 's'} of it before one was good enough to play.` : '', l.plays >= 5 ? `people have played it ${l.plays} times and won ${l.wins}.` : ''].filter(Boolean) }); }
  out.push({ id: 'level-bots', angle: 'work', subject: 'the robots that play-test his game levels', facts: ['before a level he designs goes into his game, test bots play it: some play well, some play carelessly.', 'it only goes in if a good player can win and a careless one mostly loses. if not, he gets told why and has to fix it.', 'the last thing standing in every level is a glass table.'] });
  for (const w of (L?.wishes || []).slice(0, 3)) out.push({ id: `wish-${line(w.name, 30)}`, angle: 'work', subject: `something he wants his game to be able to do: ${line(w.name, 60)}`, facts: [w.from ? `he wanted it while building his level called "${w.from}".` : '', line(w.what), 'it is only a wish so far: the game can not do it yet. it is in the dev\'s suggestion box, and the dev decides.'].filter(Boolean) });
  return out;
}
function studyCorners({ memes, shop, lab, studies }) {
  const out = [];
  for (const [id, e] of Object.entries(studies || {}).sort((a, b) => b[1].at - a[1].at).filter(([, x]) => x.p).slice(0, 24)) out.push({ id: `study-${id}`, angle: 'learning', subject: `something he just learned studying ${SUBJECTS[e.s]?.[0] || 'science'}`, facts: [line(e.p, 240), e.e ? `how sure that is: ${line(e.e, 200)}` : '', e.u ? `what he wants to do with it (not done yet): ${line(e.u.how, 220)}` : '', 'he is studying twenty subjects at once, one lesson at a time. say it the way you would tell a friend, with no technical words and no names of scientists.'].filter(Boolean) });
  for (const e of (memes?.log || []).slice(0, 8)) if (e.lesson) out.push({ id: `meme-${e.title}`, angle: 'learning', subject: `something from his study of memes and internet culture: ${e.title}`, facts: [line(e.lesson, 420), e.evidence ? `how sure that is: ${line(e.evidence, 200)}` : '', e.move ? `what he does differently now: ${line(e.move, 160)}` : '', 'he is studying this for his posts, his videos and his game.'].filter(Boolean) });
  (shop || []).slice(0, 5).forEach((s, i) => out.push({ id: `shop-${s.key || i}`, angle: 'learning', subject: 'something he learned studying how a small toy business works, for a plushie of him one day', facts: [line(s.post, 320), 'the plushie is not made and nothing is for sale: never hint at when or how to get one.'] }));
  const B = lab?.brain?.layers || {}, WHAT = { memory: 'how he will remember things inside a robot body', voice: 'how he will hear and talk by himself, without the internet', thinking: 'how he will think on a small computer instead of big servers', reflexes: 'the quick part of his brain that catches him before he falls', senses: 'how his brain will take in what he sees and hears', safety: 'the off switch and the limits he is designing for himself', personality: 'how his personality gets carried into a robot body' };
  for (const [k, w] of Object.entries(WHAT)) if (B[k]) out.push({ id: `brain-${k}`, angle: 'learning', subject: `${w} (the brain he is designing for his robot body)`, facts: [line(B[k], 360), 'none of it is built yet: it is a design.'] });
  return out;
}
function worldCorners(W) { const e = (W?.log || []).find((x) => (x.changes || []).some((c) => c.op === 'add_place')), p = e && (W.world?.places || []).find((q) => e.changes.some((c) => c.id === q.id)); return p ? [{ id: `place-${p.id}`, angle: 'work', subject: `the ${p.name} he just built in pode abode, his little 3D world on his website`, facts: [line(p.about), 'anyone can walk round it on podechan, and look down on it from above.'] }] : []; }
const OWN = [
  { id: 'craft-video', angle: 'work', subject: 'how he makes his own videos', facts: ['he writes the joke, picks the cuts and makes up his own body moves, and every video has to be a different kind of show from the last ones.', 'the sound effects have to stay under his voice, so people can always hear what he is saying.'] },
  { id: 'craft-wrong', angle: 'learning', subject: 'the time he got his own robot body wrong in public', facts: ['he told somebody he was still stuck on a test his design had already passed, because he was reading an old note.', 'now he checks the latest test results before he talks about his body.'] },
];
/** every corner there is right now */
export function corners({ cad, levels, memes, shop, lab, world, rules, studies } = {}) { return [...ruleCorners(rules), ...bodyCorners(cad), ...levelCorners(levels), ...studyCorners({ memes, shop, lab, studies }), ...worldCorners(world), ...OWN]; }
/** a rule he made for himself building levels, once it exists */
function ruleCorners(rules) { return (rules || []).slice(0, 4).map((r) => ({ id: `rule-${line(r.rule, 24)}`, angle: 'learning', subject: 'a rule he made for himself about building game levels', facts: [line(r.rule), r.from ? `he came up with it while building a level called "${r.from}" for his game powerbomb.` : 'it is for his game powerbomb.', 'he reads his own rules before he builds the next one.'] })); }
const familyOf = (id) => String(id).split('-')[0];
/** the next one for this angle: never used lately, not from the same family as the last two if there's a choice, and nothing resting */
export function nextCorner(all, { angle, used = [], skip = [], rest = [], subjectsOf = () => [], rnd = Math.random } = {}) {
  let pool = all.filter((c) => c.angle === angle && !skip.includes(c.id)); if (!pool.length) return null;
  const fresh = pool.filter((c) => !used.includes(c.id)); if (fresh.length) pool = fresh; else { const far = Math.max(...pool.map((c) => used.indexOf(c.id))); pool = pool.filter((c) => used.indexOf(c.id) === far); }
  const quiet = pool.filter((c) => !subjectsOf(`${c.subject.split('(')[0]} ${c.id.startsWith('body-') ? c.facts[0] : ''}`).some((s) => rest.includes(s))); if (quiet.length) pool = quiet;
  const other = pool.filter((c) => !used.slice(0, 2).some((u) => familyOf(u) === familyOf(c.id))); if (other.length && angle !== 'update') pool = other;
  return pool[Math.floor(rnd() * pool.length)];
}
export async function readCorners() {
  const safe = (p) => p.catch(() => null), [cad, levels, memes, shop, lab, world, rules, studies] = await Promise.all([safe(import('./_cad.js').then((m) => m.readCad())), safe(import('./_levels.js').then((m) => m.readLevels())), safe(import('./_memes.js').then((m) => m.readMemes())), safe(import('./_market.js').then(async (m) => (await m.readMarket()).log.filter((e) => e.post && !m.AMOUNT.test(e.post)).slice(0, 5).map((e) => ({ key: e.at, post: e.post })))), safe(import('./_body.js').then((m) => m.readLab())), safe(import('./_worldlab.js').then((m) => m.readWorld())), safe(import('./_levels.js').then((m) => m.readLevelRules())), safe(import('./_scholar.js').then(async (m) => (await m.readScholar()).index))]);
  return corners({ cad, levels, memes, shop, lab, world, rules, studies });
}
export const cornerText = (c) => `what this post is about, and the only thing it's about: ${c.subject}.\nwhat's true about it:\n${c.facts.map((f) => `- ${f}`).join('\n')}\n("he" in these facts is you: always write "i", "me" and "my".) use only these facts, never say you did something they don't say you did, and keep it under 230 characters. name the thing in the first few words ("the robot body i'm designing", "my game"). pick the one detail in there that's strange, funny or surprising, and build on that. nothing about the knees, jumping or how strong the motors are, unless it's in the facts above.`;
