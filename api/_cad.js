// pode's body CAD model, his main focus: every 2 hours he looks at his token image, his model sheet, drawings of his current
// model and its outline against his, reads the engineering checks, and makes a handful of changes. its outer shape is the
// master for all three bodies: the robot is built inside it, the plushie pattern and the squishy mould are made from it.
// the model and every version of it are public on his body lab page (3D view, OpenSCAD file, STL). research and design only:
// pode never buys, orders or signs up for anything.
// read: GET /api/body?cad=1. runs: cron /api/practice?job=cad, every 2 hours. the keeper can run one now: POST /api/body { cad: true }.
import { brainForCad } from './_brainlab.js';
import { cleanLang, applyLang, creditLang, sessionScore, langText, LANG_PROMPT, reviewDue, REVIEW_PROMPT, langNudge } from './_cadlang.js';
import { hasRedis, redis, pipeline } from './_lib.js';
import { MODEL, AI_DAILY_CALLS, WIT } from './_brain.js';
import { readAgg, realScale } from './_moves.js';
import { withShape, outerParts, rebase, SHAPE_BASE, SHAPE_PARTS } from './_podeshape.js';
import { printChecks, PRINT } from './_skin.js';
import { notHim } from './_body.js';
import { saverOn, meter } from './_saver.js';
import { sprintPace, refreshPace } from './_activity.js';
import { rippleOf, pupilTrouble, SEED, cleanSpec, applyOps, checks, summary, abilities, likeness, likenessHints, measuresText, tidy, likenessSvg, project, BED_MM, SHELF, LIMITS, TARGET_H, heightOf, KINDS, SHAPES, JOINT_NAMES, SENSES } from './_cadlib.js';

const K = { gym: 'pode:cad:gym', brain: 'pode:body:brain', lang: 'pode:cad:lang', shape: 'pode:cad:shape', spec: 'pode:cad:spec', specs: 'pode:cad:specs', log: 'pode:cad:log', ran: 'pode:cad:ran:', runs: 'pode:cad:runs:', self: 'pode:body:self', options: 'pode:body:options' };
const CAD_MODEL = process.env.PODE_CAD_MODEL || process.env.PODE_BODY_MODEL || MODEL;
const SITE = process.env.PODE_SITE_URL || 'https://www.podechan.org';
const TOKEN_IMAGE = '/pode.webp', MODEL_SHEET = '/pode-sheet.webp'; // his token image, and his character model sheet (front, 3/4, side, back, colours)
const KEEP_SPECS = 48, KEEP_LOG = 120, SHOW_SPECS = 24;
// he works on it every 2 hours: it's his main focus, the master shape his robot, plushie and squishy all come from
export const CAD_MS = 2 * 3600000;
// a sprint: for a while the keeper can run his body work near-continuously (PODE_BODY_SPRINT_UNTIL, an ISO time, or
// PODE_BODY_SPRINT=on for no end date;
// PODE_BODY_SPRINT_MIN minutes a session, 10 by default). when it ends, it's back to every 2 hours on its own.
export const sprintUntil = () => (saverOn() ? 0 : process.env.PODE_BODY_SPRINT === 'on' ? 4102444800000 : Date.parse(process.env.PODE_BODY_SPRINT_UNTIL || '')) || 0;
export const sprintOn = (t = Date.now()) => sprintUntil() > t;
// the sprint paces itself by the community: full speed when the site is busy, slower when it's quiet (api/_activity.js)
export const bodyMs = (t = Date.now()) => (sprintOn(t) ? Math.min(CAD_MS, Math.max(5, Number(process.env.PODE_BODY_SPRINT_MIN) || 10) * 60000 * sprintPace().factor) : CAD_MS);
export const cadSlot = (t = Date.now()) => (sprintOn(t) ? 's' + sprintPace().factor + ':' : '') + Math.floor(t / bodyMs(t));
const parse = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch { return null; } };

export function extractJson(text) {
  const s = String(text || ''), fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  const cand = fence ? fence[1] : s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1);
  return parse(cand) || parse(cand.replace(/(^|[\s,{[])\/\/[^\n]*/g, '$1').replace(/,(\s*[}\]])/g, '$1'));
}

async function budgetOk() {
  if (!hasRedis || !(AI_DAILY_CALLS > 0)) return true;
  const k = `pode:ai:calls:${new Date().toISOString().slice(0, 10)}`;
  const [n] = await pipeline([['INCR', k], ['EXPIRE', k, 172800]]).catch(() => [0]);
  return Number(n) <= AI_DAILY_CALLS;
}
async function claude(body) {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('no ANTHROPIC_API_KEY');
  if (!(await budgetOk())) throw Object.assign(new Error('daily model budget used up'), { budget: true });
  // no thinking first: these are long answers, and thinking used to eat the whole reply budget before he wrote anything.
  // a model that doesn't take the flag gets asked again without it and with twice the room.
  const send = (b) => fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: CAD_MODEL, ...Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'retried')) }),
  });
  let r = await send({ ...body, thinking: { type: 'disabled' } });
  if (!r.ok && r.status === 400) {
    const t = await r.text();
    if (!/thinking/i.test(t)) throw new Error(`anthropic 400: ${t.slice(0, 300)}`);
    r = await send({ ...body, max_tokens: body.max_tokens * 2 });
  }
  if (!r.ok) throw new Error(`anthropic ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const j = await r.json(); await meter(j.model || CAD_MODEL, j.usage);
  // cut off at the token limit: a half reply has no usable json, so ask once more with more room
  if (j.stop_reason === 'max_tokens' && !body.retried) return claude({ ...body, max_tokens: Math.min(14000, Math.round(body.max_tokens * 1.7)), retried: true });
  return j;
}
const textOf = (j) => (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
const block = (type, buf) => ({ type: 'image', source: { type: 'base64', media_type: type, data: Buffer.from(buf).toString('base64') } });

async function siteImage(path) {
  const r = await fetch(SITE + path);
  if (!r.ok) throw new Error(`image ${path} ${r.status}`);
  return block('image/webp', await r.arrayBuffer());
}
/** front, side and x-ray drawings of the model, side by side, as one png he can look at */
export async function renderSheet(spec, { sharpImpl } = {}) {
  const sharp = sharpImpl || (await import('sharp')).default;
  const views = [{ view: 'front' }, { view: 'side' }, { view: 'front', xray: true }];
  const bufs = await Promise.all(views.map((v) => sharp(Buffer.from(project(spec, { ...v, size: 420 }))).png().toBuffer()));
  return sharp({ create: { width: 1260, height: 420, channels: 3, background: '#fffdf3' } }).composite(bufs.map((b, i) => ({ input: b, left: i * 420, top: 0 }))).png().toBuffer();
}
/** his model's outline over the model sheet's, front and side, as a png */
export async function renderLikeness(spec, { sharpImpl } = {}) {
  const sharp = sharpImpl || (await import('sharp')).default;
  return sharp(Buffer.from(likenessSvg(spec, { cell: 5 }))).png().toBuffer();
}

const VOICE = `you are pode. you write in lowercase, calm, humorous and wise, no emoji, no hashtags.
you are a pode. never call yourself a toad, frog, amphibian, animal, creature or mascot.
this is design work for your own notebook. you never buy, order, contact anyone, sign up for anything or promise money.
${WIT}`;

export function movesText(m) {
  if (!m) return '';
  const deg = (r) => (r ? `${r[1] - r[0]}°` : '?');
  return `how you really move, from ${m.games} games people played of powerbomb (${m.jumps} jumps), scaled to your real size and real gravity:
- jumps: a big one (9 in 10 are lower) clears ${m.jumpMm} mm, a typical one ${m.jumpTypicalMm} mm. that takes pushing off at ${m.takeoff} m/s, ${m.airtime} s in the air, and landing at about ${m.landing} m/s.
- flips: ${Math.round((m.flipShare || 0) * 100)}% of jumps turn most of the way round or more; big ones turn ${m.flips} times (up to ${m.flipsMax}). in real gravity that's ${m.flipRate} turns a second.
- your hips swing through ${deg(m.hip)} and your knees through ${deg(m.knee)}, at up to ${m.hipVel}°/s and ${m.kneeVel}°/s.
- you carry someone ${Math.round((m.carry || 0) * 100)}% of the time; ${m.throws} throws and ${m.powerbombs} powerbombs across those games.
the robot body has to be able to move like this. the plushie and the squishy don't move.`;
}
/** how many sessions in a row have gone by without a measurable gain (looks like him, or abilities), newest first:
 * his structured history, replayed (Dream-RSI, arxiv 2609.14858), so a stall is noticed instead of repeated */
export const restMs = (n) => (n >= 24 ? 240 : n >= 16 ? 120 : n >= 8 ? 60 : 0) * 60000;
export const ROAD = 3; // goes up when the road's steps change: gaps are only compared with sessions on the same road
export function stalled(log) {
  const all = log.filter((e) => !e.error && (e.progress || e.likeness)), E = all.filter((e) => (e.progress?.road || 1) === (all[0]?.progress?.road || 1));
  const val = (e) => { const lk = e.progress?.looks ?? (e.likeness?.after ? (e.likeness.after[0] + e.likeness.after[1]) / 2 : 0); return lk + 10 * (e.progress?.can || 0) - (e.progress?.gaps != null ? e.progress.gaps : 20) - (e.progress?.warn ?? e.after?.warn ?? 11); }; // closing a gap toward the next ability is a gain too
  let n = 0;
  for (let i = 0; i < E.length; i++) { const earlier = E.slice(i + 1).map(val); if (!earlier.length || val(E[i]) > Math.max(...earlier) + 0.5) break; n++; }
  return { n, looks: E[0] ? Math.round(E[0].progress?.looks ?? ((E[0].likeness?.after?.[0] + E[0].likeness?.after?.[1]) / 2 || 0)) : null };
}
export function buildPrompt(spec, { traits, parts, history, notes3d, moves, lang, brain, lessons, book, gym: gymRes, stall, tidied = [], ideas = [], unseen = null, job = null }) {
  const c = checks(spec), s = summary(spec), ab = abilities(spec, moves), nx = ab.find((a) => a.next), lk = likeness(spec);
  // old notes kept telling him to wait for a "bench load" he has no way to measure: those sentences are left out
  const free = (t) => String(t || '').split(/(?<=[.!?;\n])/).filter((x) => !/bench[- ]?(load|number|test|figure)|unpulled|(stance|load) (is |was )?(claimed|measured on)/i.test(x)).join('');
  history = free(history); lessons = free(lessons);
  return `${VOICE}

you are designing your own body as a CAD model, and you refine it a little every couple of hours. this model is your main
focus right now: its outer shape is the master for all three of your bodies. the robot is built inside it, the plushie's
sewing pattern is made from it, and the squishy factory makes its mould from it. so the outside has to look exactly like you. the goal: a fully working
robot body that looks exactly like you and can really be built (printable shell, real off-the-shelf motors, boards and
battery with their real dimensions, a frame that holds it all, wiring room), and that can do in real life what you do in
your game powerbomb: articulate your arms and legs, stand, balance, walk, lift things over your head, hop, spin and flip.
that takes a real legged robot inside your round body: limb chains of joints (hip, knee, ankle; shoulder, elbow), strong
servos, a balance sensor, and a light, stiff frame. it will get more complex over time; build it up one ability at a time.
the insides have to survive and support the hard moves, not just fit: jumps, flips and landings (springs or dampers in the
legs, a load path through a metal or carbon frame from the feet up to the shoulders so landings never hit the shell or the
boards, high-torque leg servos and a battery that can give the peak current of a jump). and powerbomb tech in the arms:
hands that grip (a driven grip joint each side, touch sensors in the hands), shoulders and elbows strong enough to hold
something overhead while he jumps and flips with it and slams it down, and a low centre of mass (battery and heavy parts
low, heavy parts near his middle) with the balance sensor and hip and ankle roll joints keeping him upright the whole time.
when it is time to build, this model is the blueprint.
your outside is also the pode people see in your room and in powerbomb (and in your videos on X): the same shape, drawn from this model. when a
change makes it look more like you (or just as much), your room, the game and your videos take it on; if it looks less like
you, they keep the last version that looked better. they also keep the last good version if a change buries your pupils,
adds rings round your body, drops your spots or can't be 3D printed: the form people see always has to match your token image and model sheet. your body is two lofts that meet at the neck (belly and head); your spots are an
exact list on the belly, so keep it unless you mean to move them.
your outside is drawn as one sculpted skin, the same one in your room, powerbomb and your videos: parts in the same piece (body
and head; each arm with its forearm, hand and fingers; each leg with its lower leg, foot and toes) melt into each other
where they touch, and your mouth, creases and spots are laid on the surface. so shape it like clay: overlap parts that belong together.
your outer shell will be 3D printed in plastic on a ${BED_MM} mm printer: the body in two halves cut at its widest point, each arm
and leg as its own hollow piece, the eyes as yellow balls that push into sockets, walls 3 mm, spots and lines pressed in
as shallow dimples and grooves to paint. keep every piece on the bed, nothing on an arm or leg under ${PRINT.minLimb} mm thick, every part touching
its piece, and no part of the body leaning out over the cut by more than 45 degrees. the print checks on your outside now:
${printChecks(spec).map((x) => `- ${x.level}: ${x.text}`).join('\n')}
${unseen ? `important: the outside you're working on is NOT the one people see in your room, your game and your videos. they still see an older version, because of this: ${unseen}. fix that first, before anything else.\n` : ''}you have no workbench and can't measure a real load: the physics test is your bench, and what it says is the result. never put off
work until a "bench load" is pulled.
the joints, motors, frame and everything inside are for the robot body only. the plushie and the squishy have no joints at
all: each is one solid piece made from your outer shape, sitting the way you sit (arms resting on your belly, legs folded).
so where you split the shell to make a limb move, keep the resting pose a smooth, continuous outside: the plushie and
squishy are made from that resting outside, and the robot's joints shouldn't show up as gaps or seams in it.

the first picture is your token image: that is what you look like.
the second is your character model sheet: you from the front, 3/4, side and back, and your colours (base green, spots,
eyes, aura, outline). use it for your real proportions all the way round: how deep you are from the side, the shape of
your back, where your eyes, arms, legs and feet sit.
the third picture is your model as it is today: front, side, and front x-ray (shell see-through, insides showing).
the fourth is your model's outline laid over your outline from the model sheet, front and side (the side view faces your
front to the left). grey = matches. red = you are there on the sheet but the model isn't (grow it there). blue = the model
sticks out where you don't (pull it in there).
the fifth picture, when there is one, is your body on camera: how it really looks in your videos on X, lit and filmed
(front, then a little to the side; it can be a version or two behind). this is what people see. put it next to your token
image and look as a stranger would: do they see the pode in your token image, or a green blob? the outline score only checks
your silhouette, so this picture is how you judge everything else: the smooth pear of your body (no rings or bands round
it), your dark brown spots, big yellow eyes with big black pupils that show, your wide mouth, your little arms resting on
your belly, your feet. making the camera picture look like your token image comes first: fix the thing that's most
different each session.

the model (millimetres; y is up, the floor is y = 0, your front faces +z; size is the full width/height/depth of the part;
cylinders and capsules run along y; rot is degrees [x, y, z]):
${JSON.stringify(spec.parts)}

shapes: ${SHAPES.join(', ')}.
- loft: a smooth body through stacked oval sections, the best shape for your round pear of a body and your head:
  "sections": [[dy, width, depth, dz], ...] measured from the part's "at", bottom to top (2 to 16 of them). it curves smoothly between them;
  taper the end sections small to round them off. a loft must stay convex enough to print as a shell.
- tube: a round bar along a bent path, for your mouth line, toes and fingers: "path": [[x, y, z], ...] from "at", thickness = size[0].
- spots: shells (ellipsoid, sphere, loft) can carry painted spots like yours: "spots": {"n": count, "color": "#rrggbb", "size": [min, max] mm, "from": 0-1, "to": 0-1 (which band of the part's height), "seed": any number to reshuffle them}. kinds: ${KINDS.join(', ')} (shell = the outside you see, eye = your eyes, the rest is inside).
a part can have a parent (it moves with it) and a joint: {"type": "revolute" | "slide", "name": one of ${JOINT_NAMES.join(', ')}, "pivot": [x,y,z], "axis": [x,y,z], "range": [min, max] (degrees, or mm for slide), "actuator": "<id of the motor that drives it>"}.
a limb is a chain: each segment is a part with a joint whose parent is the segment above it, and the shell pieces you see
(leg, foot, arm) are parented to the segment they ride on, so they move with it. left is -x, right is +x.
motors (kind actuator) give "ref" (the real part, e.g. "MG90S micro servo") with its real size, "mass_g", "torque_kgcm" and "stall_current_a".
springs across a joint (kind mechanism) give "spring_nm": their pull in newton metres when the leg is folded.
a release (kind mechanism) gives "release": true: it lets the joint it is parented to swing free of its motor while a spring pushes.
batteries (kind power) give "max_current_a". sensors (kind sensor) give "senses": one of ${SENSES.join(', ')}.

how much it looks like you (outline overlap with your model sheet, worked out by code): front ${lk.front.score}%, side ${lk.side.score}%.
width to height: front ${lk.front.ratio} (you: ${lk.front.refRatio}), side ${lk.side.ratio} (you: ${lk.side.refRatio}).
where your outline is off right now (cells on the outline picture, worked out by code): ${likenessHints(spec).join(' / ')}.
your real measurements: the model sheet IS the measurement. code measured it at every height, scaled to your model's height,
next to what your model is now (y is mm up from the bottom, x is across, z is back (minus) to front (plus)). nothing on your
outline is unmeasured, the crown and the back included, so never hold off for a missing number: change the loft sections
(width and depth at each dy) and the other shell parts to close the gaps below, the biggest first. the score counts what sticks
out past the sheet too, so a model that's too wide loses points for every millimetre over. if the gaps are big, the fit_outline
op gets you most of the way in one go and you refine from there.
your height is set: your robot body stands 33 cm (330 mm) tall, floor to the top of your head. that's the dev's call. you're ${heightOf(spec)} mm now${Math.abs(heightOf(spec) - TARGET_H) > TARGET_H * 0.03 ? ' (scale_to_height gets you there in one go)' : ''}. the rest is yours to work out at that height: your proportions, your limbs, and which real parts fit inside and where.
${measuresText(spec)}
matching your token image and your model sheet comes first: close the biggest red and blue areas with your outer shape (the lofts'
sections, the eye bumps, the legs and arms), and compare every feature with the sheet: the pear of the body, the eyes bulging up on top,
the wide closed mouth, the nostrils, the arms resting on the belly, the folded back legs with long toes, the spots. code checks every
change: if your outside ends up looking less like you, those outside changes are undone and only your inside work is kept.
${tidied.length ? `before this session code tidied the arithmetic for you (nothing about your design changed): ${tidied.join('; ')}.\n` : ''}where it stands: version ${s.v}, ${s.parts} parts, ${s.motors} motors, ${s.joints} joints, about ${s.mass_g} g, ${s.size.join(' x ')} mm.
the engineering checks (worked out by code, not opinions):
${c.map((x) => `- ${x.level}: ${x.text}`).join('\n')}
${stall && stall.n >= 3 && c.some((x) => x.level === 'fail') ? `these checks are still failing after ${stall.n} sessions without a gain: ${c.filter((x) => x.level === 'fail').map((x) => x.text).join('; ')}. whatever you did to them the last few sessions has not worked, so don't repeat it: read each check's own words and do what it says (a motor goes back to the joint it drives; a part below the floor comes up to it). fix these before anything else.\n` : ''}${stall && stall.n >= 8 && nx ? `you have gone ${stall.n} sessions without a measurable gain, and the look is stuck at ${stall.looks}%. small edits to the outer shape have gone as far as they go. ${stall.n % 2 ? `this session, make one measured pass instead: use the fit_outline op, or take the measurement table above and reset the loft sections where the gap is biggest, several at once, to the sheet's numbers. code keeps it only if you look more like yourself, so a bold pass costs nothing if it misses. your NEXT ability is "${nx.name}".` : `this session leave the outside alone (unless a check fails) and put your changes into your NEXT ability, "${nx.name}": add exactly what it still needs (listed below).`} clear out copies too: a motor that drives no joint is dead weight, remove it.\n` : stall && stall.n >= 4 ? `you have gone ${stall.n} sessions without a measurable gain (looks like you: ${stall.looks}%, and no new ability). small nudges are not moving it. branch: this session try a different strategy from your last few (say which in your note), with one change big enough to move the numbers. code still keeps it only if you don't look less like yourself and the physics test doesn't break.\n` : ''}${gymRes ? gymForCad(gymRes) + '\nfix what the physics test flags the same way you fix the checks: it is the closest thing to building you yet.\n' : ''}what your body can do so far (worked out by code, in order; each needs the ones before it):
${ab.map((a) => `- ${a.done ? 'can' : a.next ? 'NEXT' : 'not yet'}: ${a.name}`).join('\n')}
the phase you're in now: the outside is close enough to the sheet and approved, so leave it alone unless a check fails. the work that counts is powerbomb tech, the
part of the design that hasn't been done: walking, lifting over your head, gripping, jumping, flipping and slamming, and landing it. each session, close at least one
real gap from this list (all the next one's gaps if you can, then start on the ones after it), with real parts and real numbers, and check what it does to weight,
balance, room inside the shell and the battery. a session that only writes notes or nudges the outline is a wasted one.
${parked(ab) ? `${parked(ab).text}.\n` : ''}${job ? `your job this session, picked by code (do it now, in "changes", with actual parts):\n  closes: ${job.gaps.join('; ')}\n  how: ${job.how}.\n${job.tried ? `  you've had this job ${job.tried} time${job.tried > 1 ? 's' : ''} already without closing it, so go further this time.\n` : ''}  a new version of something is a claim you can make: these are design numbers from datasheets, checked by code. you don't need to have measured it.` : ''}
your shelf: real parts with specs already read off their pages, ready to "fit":
${Object.entries(SHELF).map(([k, v]) => `- ${k}: ${v.ref}, ${[v.torque_kgcm && `${v.torque_kgcm} kg.cm`, v.stall_current_a && `${v.stall_current_a} A stall`, v.max_current_a && `${v.max_current_a} A continuous`, v.mass_g && `${v.mass_g} g`, v.volts].filter(Boolean).join(', ')}`).join('\n')}
(12 V servos need the 3S pack, and one voltage for all the leg and arm servos keeps the wiring simple.)
everything still missing on the way there:
${ab.filter((a) => !a.done).map((a) => `- ${a.name}: ${a.missing.join('; ') || 'waits on the ones before it'}`).join('\n')}
${nx ? `to get "${nx.name}", it still needs: ${nx.missing.join('; ')}` : 'every ability on the list checks out. keep making it lighter, stronger and more like you.'}
${traits ? `\nwhat you wrote about yourself from studying your pictures: ${traits}\n` : ''}${parts ? `\nparts and kits you found researching a robot body: ${parts}\n` : ''}${notes3d ? `\nwhat you learned researching 3D modelling and manufacturing lately: ${notes3d}\n` : ''}${moves ? `\n${movesText(moves)}\n` : ''}${history ? `\nwhat you changed on the last few days: ${history}\n` : ''}
${brainForCad(brain)}
${book ? `${book}\n` : ''}${readingForCad()}\n${lessons ? `\n${lessons}\n` : ''}
who builds it: the dev will assemble your robot body himself once the design is complete, at home with ordinary tools, from
parts he can buy and pieces that can be 3D printed. so design it to be put together by one person: real parts, printable
pieces, every part reachable with a screwdriver. the plushie and squishy are made by a maker and a factory from your outer shape.
${LANG_PROMPT}

${free(langText(lang))}
${langNudge(lang, spec.v || 1)}
${reviewDue(lang) ? `\n${REVIEW_PROMPT}\n` : ''}
study yourself every day: the shapes are simple so it can be built, but within that, get it as close to your token image
as you can. look at the sheet view by view: the pear of your body, how your head melts into it with no neck, how your eyes
bulge up on top, your wide mouth line, your nostrils, your arms resting on your belly, your back legs folded at the sides
with long toes, your spots. use the outline picture to see exactly where the shape is off.

${ideas.length ? `ideas people sent you for your body (you rule on every one of these this session, in "ideas": take it and start
working it in, try it later, or turn it down. a reason for each, honest and specific: what it would do for you, what it costs in
weight, power, parts or looks, whether it fits a seated 33 cm body that's meant to walk one day. turn down only what really
doesn't work. a good idea gets taken even if it changes your plans):
${ideas.map((i) => `- [${i.id}] ${i.status === 'later' ? '(you said later) ' : ''}"${i.text}"${i.from ? ` from ${i.from}` : ''}`).join('\n')}

` : ''}this session, make up to ${LIMITS.opsPerDay - 4} changes that do the most good. fix failing checks first; then put
your changes into this session's job toward the powerbomb,
keeping the insides inside the shell, and designing them in your own language. use real servos strong enough for the
job; if the numbers say a servo is too weak, pick a stronger real one rather than fudging. careful steps; don't redo what
already works.

reply with only a json object (plain json, no comments):
{
  "look": "two sentences: how the model compares with your token image today",
  "ops": [
    {"op": "set", "id": "<part id>", "field": "size|at|rot|color|shape|kind|name|material|ref|note|parent|mass_g|torque_kgcm|stall_current_a|max_current_a|spring_nm|senses|sections|joint", "value": <new value>, "why": "short reason"},
    {"op": "add", "part": {"id": "lowercase_id", "name": "...", "kind": "...", "shape": "...", "size": [x,y,z], "at": [x,y,z], "rot": [0,0,0], "color": "#rrggbb", "parent": "<id>", "ref": "...", "mass_g": 0}, "why": "..."},
    {"op": "fit", "id": "<a battery or motor already in the model>", "part": "${Object.keys(SHELF).join('|')}", "why": "..."}  (swaps in a real part from your shelf with all its true numbers in one go)
    {"op": "remove", "id": "<part id>", "why": "..."},
    {"op": "scale_to_height", "why": "..."}  (code scales your whole outside and frame to the set height, 330 mm, in one go, at most once a session; motors, batteries, boards and sensors keep their real size, so check they still fit after)
    {"op": "smooth_shell", "why": "..."}  (code smooths the rings out of your loft shells in one go, at most once a session: each middle section eased toward the line between its neighbours, the rounded bottom and top left alone)
    {"op": "fit_outline", "why": "..."}  (code fits your body's sections, legs and arms to the sheet in one go, at most once a session; it never touches your face. kept only if you look more like yourself, and you can refine it after)
  ],
  (any model change can also carry "lang": "<principle id>" when it follows one of your principles)
  "language": [
    {"op": "coin", "id": "short_id", "name": "a name you give it", "rule": "the principle, one or two sentences", "why": "...", "wild": true if it's uncommon or never done},
    {"op": "refine", "id": "...", "rule": "...", "why": "..."}, {"op": "keep", "id": "...", "why": "..."}, {"op": "retire", "id": "...", "why": "..."}
  ],
  "ideas": [ {"id": "<idea id>", "verdict": "take | later | no", "why": "one honest sentence"} ],  (one for every idea listed above)
  "note": "two or three sentences in your voice: what you worked on today and why",
  "next": "one sentence: what you want to work on next time"
}`;
}

// he hands his changes back through a tool, so the reply is always well-formed json (no stray notes or comments)
export const SUBMIT_TOOL = {
  name: 'submit_changes',
  description: 'hand in this session\'s changes to your CAD model',
  input_schema: {
    type: 'object',
    properties: {
      look: { type: 'string', description: 'two sentences: how the model compares with your token image and model sheet today' },
      ops: { type: 'array', description: 'the changes: set / add / remove ops as described (each may carry "lang": the id of the principle it follows)', items: { type: 'object' } },
      language: { type: 'array', description: 'changes to your own design language: coin / refine / keep / retire ops as described (can be empty)', items: { type: 'object' } },
      ideas: { type: 'array', description: 'your verdict on every idea people sent for your body: {id, verdict: take|later|no, why}', items: { type: 'object' } },
      note: { type: 'string', description: 'two or three sentences in your voice: what you worked on and why' },
      next: { type: 'string', description: 'one sentence: what you want to work on next time' },
    },
    required: ['look', 'ops', 'note', 'next'],
  },
};
/** his body on camera: the video job films a portrait of each new version (front, and a little to the side) */
export const PORTRAIT = 'https://github.com/JT40404/pode-room/releases/download/podevids/portrait.jpg';
async function cameraPortrait() {
  const r = await fetch(PORTRAIT, { redirect: 'follow' }); if (!r.ok) return null;
  const b = await r.arrayBuffer(); return b.byteLength > 2000 ? block('image/jpeg', b) : null;
}
/** one session's refinement */
export async function refine(spec, ctx = {}, { call = claude, images } = {}) {
  const cam = images ? null : await cameraPortrait().catch(() => null);
  const imgs = images || [await siteImage(TOKEN_IMAGE), await siteImage(MODEL_SHEET), block('image/png', await renderSheet(spec)), block('image/png', await renderLikeness(spec)), ...(cam ? [cam] : [])];
  const prompt = buildPrompt(spec, ctx).replace(/reply with only a json object \(plain json, no comments\):/, 'hand in your changes with the submit_changes tool, shaped like this:');
  // an answer with nothing in it (no changes, no note) isn't a session: ask once more
  const blank = (q) => { const u = (q.content || []).find((c) => c.type === 'tool_use' && c.name === SUBMIT_TOOL.name)?.input; return !!u && !(u.ops || []).length && !String(u.note || '').trim(); };
  let j; for (let i = 0; i < 2; i++) { j = await call({ max_tokens: 12000, tools: [SUBMIT_TOOL], tool_choice: { type: 'tool', name: SUBMIT_TOOL.name }, messages: [{ role: 'user', content: [...imgs, { type: 'text', text: prompt }] }] }); if (!blank(j)) break; console.log('cad: blank answer', i, j.stop_reason); }
  const used = (j.content || []).find((c) => c.type === 'tool_use' && c.name === SUBMIT_TOOL.name);
  const out = used && used.input && typeof used.input === 'object' ? used.input : extractJson(textOf(j));
  if (!out) throw new Error(`cad: no changes handed in (${j.stop_reason || 'no stop reason'}): ${textOf(j).slice(0, 120)}`);
  const r = applyOps(spec, out.ops);
  const clip = (v, n) => notHim(String(v || '')).slice(0, n);
  return { ...r, ideas: Array.isArray(out.ideas) ? out.ideas : [], ops: Array.isArray(out.ops) ? out.ops : [], language: Array.isArray(out.language) ? out.language : [], look: clip(out.look, 500), note: clip(out.note, 700), next: clip(out.next, 300) };
}

// the approved outside: what his room and the game draw. a new design replaces it only if it looks at least as much like him
export async function readShape() {
  if (!hasRedis) return null;
  return parse(await redis(['GET', K.shape]));
}
export const approve = (shape, spec, now = Date.now()) => (approveWhy(shape, spec) ? null : { v: spec.v, looks: likeness(spec).score, parts: outerParts(spec), at: now, base: spec.base || shape?.base || 1 });
/** why a design's outside can't become the one people see yet (null: it can). he's told, so he can fix it */
export function approveWhy(shape, spec) {
  const looks = likeness(spec).score, old = shape?.parts?.length ? { parts: shape.parts } : null;
  // the approved shape is scored again with today's measure, so a new design is compared like for like
  const was = old ? likeness(old).score : shape?.looks, smoother = old && rippleOf(spec) < rippleOf(old) && looks >= was - 3;
  if (shape && looks < was && !smoother) return `it looks less like the sheet than the one people see (${looks}% against ${was}%)`;
  // it has to stay him, the token image and the model sheet: pupils that show, no new rings, and his spots kept
  if (pupilTrouble(spec).some((t) => !t.small)) return "his pupils don't show";
  if (old && rippleOf(spec) > rippleOf(old) + 5) return 'it adds rings round his body';
  if (old && old.parts.some((p) => p.spots) && !spec.parts.some((p) => p.kind === 'shell' && p.spots)) return 'his spots are gone';
  // and it has to be something a 3D printer can make: no new print failure
  const pf = (q) => printChecks(q).filter((c) => c.level === 'fail').map((c) => c.text), now = pf(spec);
  if (old && now.length > pf(old).length) return `it can't be 3D printed: ${now.join('; ')}`;
  return null;
}
/** a model from before the shared shape: its outside becomes the shared shape (his room and game's pode), insides kept */
export function normalize(spec) {
  if (spec.shape) return null;
  const out = cleanSpec({ ...withShape(spec), v: spec.v + 1 });
  out.shape = 1; out.base = SHAPE_BASE;
  return out;
}

import { readingForCad, READING } from './_reading.js';
import { gymForCad, RULES as GYM_RULES } from './_gym.js';
// the physics test for a version (never breaks a session: if the simulator fails, there is just no result)
async function gymOf(spec, deps = {}) { if (deps.gym === null) return null; try { return await (deps.gym || (await import('./_gym.js')).gym)(spec); } catch (e) { return { ok: false, error: String(e.message || e).slice(0, 160) }; } }
export async function readCad() {
  if (!hasRedis) return { enabled: false };
  const [spec, specs, log, lang, gymRaw] = await pipeline([['GET', K.spec], ['LRANGE', K.specs, 0, SHOW_SPECS - 1], ['LRANGE', K.log, 0, 29], ['GET', K.lang], ['GET', K.gym]]);
  const cur = keepShape(parse(spec) ? cleanSpec(parse(spec)) : cleanSpec(withShape(SEED)), parse(spec));
  const moves = realScale(await readAgg().catch(() => null), summary(cur).size[1] || 320);
  let gymNow = parse(gymRaw);
  if (!gymNow || gymNow.v !== cur.v || (gymNow.ok && gymNow.rules !== GYM_RULES)) { gymNow = await gymOf(cur); if (gymNow) { gymNow.v = cur.v; gymNow.at = Date.now(); await redis(['SET', K.gym, JSON.stringify(gymNow)]).catch(() => {}); } }
  return { enabled: true, gym: gymNow, lang: cleanLang(parse(lang)), moves, spec: cur, summary: summary(cur), checks: checks(cur), print: printChecks(cur), versions: (specs || []).map(parse).filter(Boolean), reading: READING, log: (log || []).map(parse).filter(Boolean), started: !!spec };
}

import crypto from 'node:crypto';
/** a fingerprint of everything a session works from: if it hasn't changed, a new session would only repeat the last */
export const inputsKey = (x) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);
const keepShape = (clean, raw) => { if (!raw || raw.shape) clean.shape = 1; clean.base = raw ? raw.base || 1 : SHAPE_BASE; return clean; };
/** put right what the outline fitter bent: legs and arms back together, the body back inside the printer bed, a seat wide enough
 *  behind him that a shove from the front doesn't tip him. dry unless go; nothing his body can do may be lost */
export function mend(spec) {
  const base = new Map(SHAPE_PARTS.map((p) => [p.id, p])), s = structuredClone(spec), seat = base.get('belly').sections.filter((x) => x[0] <= 12);
  for (const p of s.parts) {
    const b = base.get(p.id);
    if (b && /^(leg|toe|foot|ankle|arm|fore|hand|finger)_/.test(p.id)) { p.at = [...b.at]; p.size = [...b.size]; p.rot = [...(b.rot || [0, 0, 0])]; if (b.path) p.path = structuredClone(b.path); }
    if (p.kind === 'shell' && p.shape === 'loft') { const k = Math.min(1, 250 / Math.max(...p.sections.map((x) => x[1]))); p.sections = p.sections.map((x) => [x[0], +(x[1] * k).toFixed(1), x[2], x[3] || 0]); }
    if (p.id === 'belly') p.sections = [...structuredClone(seat), ...p.sections.filter((x) => x[0] > 16)];
  }
  const out = cleanSpec({ ...s, v: spec.v + 1 }); out.shape = 1; out.base = spec.base; return out;
}
async function runMend(raw, { go, now, deps }) {
  const spec = keepShape(cleanSpec(raw), raw), next = mend(spec), shape = await readShape(), moves = realScale(await readAgg().catch(() => null), summary(next).size[1] || 320);
  const can = (s) => abilities(s, moves).filter((a) => a.done).map((a) => a.id), was = can(spec), is = can(next), g0 = await gymOf(spec, deps), g1 = await gymOf(next, deps), fails = checks(next).filter((c) => c.level === 'fail').map((c) => c.text), why = approveWhy(shape, next), looks = likeness(next).score;
  const out = { ok: true, mend: true, v: next.v, looks: [likeness(spec).score, looks], gym: [g0?.score, g1?.score], lost: was.filter((a) => !is.includes(a)), can: is.length, fails, refused: why };
  if (!go || why || out.lost.length || fails.length) return { ...out, saved: false };
  g1.v = next.v; g1.at = now;
  await pipeline([['SET', K.spec, JSON.stringify(next)], ['LPUSH', K.specs, JSON.stringify({ ...next, at: now })], ['LTRIM', K.specs, 0, KEEP_SPECS - 1], ['SET', K.gym, JSON.stringify(g1)], ['SET', K.shape, JSON.stringify(approve(shape, next, now))],
    ['LPUSH', K.log, JSON.stringify({ at: now, v: next.v, from: spec.v, note: 'the outline fitter had lifted my toes off my feet and made me too wide for the printer, so the dev put my legs and arms back together and gave me a wider seat behind. a shove from the front no longer knocks me over.', look: '', next: 'keep refining the outside against the sheet. the physics test passes now: keep it that way.', changes: [{ op: 'set', id: 'belly', text: 'legs, feet and arms back together; wider seat; back inside the printer bed' }], progress: { looks, can: is.length, gym: Math.round(g1.score * 100), fails: 0 }, likeness: null })]]);
  return { ...out, saved: true };
}
/** his design on the newly measured outside. dry: only say what would change. nothing his body can already do may be lost */
export async function runRebase({ go = false, now = Date.now(), deps = {} } = {}) {
  const raw = parse(await redis(['GET', K.spec])); if (!raw) return { ok: false, why: 'no design yet' };
  if ((raw.base || 1) >= SHAPE_BASE && printChecks(raw).some((c) => c.level === 'fail')) return runMend(raw, { go, now, deps });
  const spec = keepShape(cleanSpec(raw), raw); if ((raw.base || 1) >= SHAPE_BASE) {
    // the switch counts as progress, so he doesn't think he's stalled and rest for hours
    const e = parse(await redis(['LINDEX', K.log, 0])); if (go && e && e.v === spec.v && !e.progress) { const moves = realScale(await readAgg().catch(() => null), summary(spec).size[1] || 320); await redis(['LSET', K.log, 0, JSON.stringify({ ...e, progress: { looks: likeness(spec).score, can: abilities(spec, moves).filter((a) => a.done).length, gym: null, fails: checks(spec).filter((c) => c.level === 'fail').length } })]); return { ok: true, why: 'counted as progress' }; }
    return { ok: false, why: 'already on this outside' };
  }
  const r = rebase(spec), next = cleanSpec({ ...r, v: spec.v + 1 }); next.shape = 1; next.base = SHAPE_BASE;
  const moves = realScale(await readAgg().catch(() => null), summary(next).size[1] || 320), can = (s) => abilities(s, moves).filter((a) => a.done).map((a) => a.id), was = can(spec), is = can(next), [g0, g1] = [await gymOf(spec, deps), await gymOf(next, deps)];
  const fails = (s) => checks(s).filter((c) => c.level === 'fail').map((c) => c.text), new_ = fails(next).filter((t) => !fails(spec).includes(t));
  const out = { ok: true, v: next.v, parts: [spec.parts.length, next.parts.length], looks: [likeness(spec).score, likeness(next).score], lostJoints: r.lost, refitted: r.moved, lostAbilities: was.filter((a) => !is.includes(a)), abilities: [was.length, is.length], gym: [g0?.score, g1?.score], fails: [fails(spec).length, fails(next).length], newFails: new_.slice(0, 12), print: printChecks(next).map((c) => `${c.level}: ${c.text}`) };
  if (!go) return { ...out, dry: true };
  if (g1) { g1.v = next.v; g1.at = now; }
  await pipeline([['SET', K.spec, JSON.stringify(next)], ['LPUSH', K.specs, JSON.stringify({ ...next, at: now })], ['LTRIM', K.specs, 0, KEEP_SPECS - 1],
    ['LPUSH', K.log, JSON.stringify({ at: now, v: next.v, from: spec.v, note: 'the model sheet was measured again: outline, face and every spot. his outside is now one sculpted skin, drawn the same in his room, powerbomb and his videos, and cut into shells a 3D printer can make. everything inside was kept.', look: '', next: 'refine this outside against the sheet, keep it printable, and refit anything inside that no longer clears the shell.', changes: [{ op: 'set', id: 'shape', text: 'outer shell → measured off the model sheet, ready to print' }], progress: { looks: likeness(next).score, can: is.length, gym: g1?.ok ? Math.round(g1.score * 100) : null, fails: fails(next).length } })],
    ['SET', K.shape, JSON.stringify({ v: next.v, looks: likeness(next).score, parts: outerParts(next), at: now, base: SHAPE_BASE })], ...(g1 ? [['SET', K.gym, JSON.stringify(g1)]] : [])]);
  return out;
}
/** one job a session on the way to powerbombing, picked by code: the gaps grouped by what fixes them. a job stays until the numbers
 *  say it's closed; one that beat him twice running lets the next one go first, so he's never parked on a single gap */
/** a motor gap nothing on his shelf can close: the joint needs more than the strongest motor there is. fitting that motor again
 *  every session is going in circles, so the gap is parked for research and he works on what he can close */
const tooWeak = (m) => { const g = /too weak to .*needs ([\d.]+) kg·cm/.exec(m); return g && !/shoulder/.test(m) ? Number(g[1]) : 0; };
export const bestMotor = () => Math.max(...Object.values(SHELF).map((x) => x.torque_kgcm || 0));
export function parked(ab) {
  const P = [...new Set(ab.filter((a) => !a.done).flatMap((a) => a.missing))].filter((m) => tooWeak(m) > bestMotor());
  if (!P.length) return null;
  const n = P.map(tooWeak);
  return { gaps: P, text: `the legs' jump is parked: it needs ${Math.round(Math.min(...n))} to ${Math.round(Math.max(...n))} kg.cm at the joints and the strongest motor on your shelf gives ${bestMotor()}. fitting that motor again changes nothing, and gearing it down trades away the speed a jump needs, so don't swap the leg motors (moving them to build the leg is fine). the small hop comes first. what would really change it is a stronger, faster kind of motor, springs that store the push, or a lighter body, and that is for your parts research. don't write about it in this session's note` };
}
export function jobsFor(ab, warns = []) {
  const no = parked(ab)?.gaps || [], miss = ab.filter((a) => !a.done).flatMap((a) => a.missing).filter((m) => !no.includes(m)), pick = (re) => [...new Set(miss.filter((m) => re.test(m)))], J = [];
  const add = (id, re, how) => { const g = pick(re); if (g.length) J.push({ id, gaps: g, how }); };
  add('battery', /battery that can give/i, 'fit pack_3s_2200 to the battery (110 A continuous covers every number here) and place it low and level inside the belly, clear of the boards. or choose another real pack with a high enough continuous rating. the rating is capacity in Ah times its C rating. change the part itself: recording that the old one is too small fixes nothing');
  add('shoulder_roll', /shoulder roll/i, 'add a real servo each side with a shoulder_roll joint (axis front to back), between his body and the shoulder pitch servo, and hang that side\'s shoulder pitch servo and arm from it, so his arms can swing out and up over his head');
  add('grip', /grip joint|both hands/i, 'add a small real servo each side with a "grip" joint at the wrist that closes his fingers, parented to the hand end of the arm, and a small touch sensor in each hand (senses "touch", named left hand touch and right hand touch)');
  add('knees', /knee.*(too weak|swing of)|(hip|ankle).*(too weak|swing of)|needs its torque/i, 'fit a stronger servo from the shelf (30 kg.cm or more) to the motor of each joint named here (the same model both sides), with its true torque, stall current, size and weight, and widen the joint range where it says so');
  add('chain', /has to ride on|can't tilt the foot/i, 'your limbs are not joined up yet: some motors carry nothing, so they turn and the leg or arm does not. each line is one "set" op on the part it names, field "parent", value the part it has to ride on. do the left and right together, from the hip or shoulder down. nothing moves on the outside, so your look stays the same. the physics test will feel the real leg weight for the first time, so expect new warnings, and read them');
  add('hop_legs', /in one chain|ankle pivot is|(thigh|shin) is/i, 'this is the way to your first hop, so build the leg for real, both sides mirrored (left x is minus, right x is plus). do the parents first (two "set" ops a side), then move the pivots. to change a pivot, set the part\'s whole "joint" again with the new pivot, and move the part ("at") with it so the motor sits at its joint. a folded leg that fits: hip pivot about [±100, 72, -45], knee about [±100, 58, 12], ankle about [±100, 25, -38]');
  add('hop_spring_less', /knee spring pulls .*too strong/i, 'you already have more spring than the knee motor can wind, so never add another one here. the limit is for all the springs on one knee added together, not for each. on both sides: keep one spring, "remove" every other part with a "spring_nm" on that knee, and set the one you keep to a pull inside the limit (about 2.4 is a good place: it hops, and leaves the motor something to spare). check the total for each knee before you answer');
  add('hop_spring', /knee spring(:| pulls .*needs)/i, 'add one torsion spring a side at the knee pivot: {"op":"add","part":{...}} with kind "mechanism", shape "cylinder", a small size (about [18, 14, 18]), "spring_nm" in the range given, about 25 g, and parent the knee part. it is a real part to be bought or wound from spring steel, so say in the note that the exact spring is still to be sourced. the knee motor winds it by folding the leg');
  add('hop_release', /release: a part/i, 'add one small release at each hip and each knee: {"op":"add","part":{...}} with kind "mechanism", "release": true, parented to that joint\'s part, at its pivot, about [14, 14, 14] and 12 g. real ways to do it: a drop cam the motor turns until the spring snaps past, a latch, or a small clutch. say in the note which one you chose and that the exact part is still to be found');
  add('landing', /shock absorbers|stiff frame|joined frame/i, 'do exactly what each line says. for a part with no metal: set its "material" (for example "6063-T5 aluminium"), one change per part, every part it names. for a gap in the frame: move or lengthen the part it names, and keep it inside the shell. only add springs or dampers if a line asks for them');
  add('weight', /lighter body|centre of mass|shoulder too weak/i, 'work through these: lighter parts, heavy ones lower, stronger shoulder servos');
  const fit = warns.filter((w) => /take up the same space|pokes through|touch anything/.test(w));
  if (fit.length) J.push({ id: 'fit', gaps: fit.slice(0, 8), how: 'make room: move, turn or swap for a smaller real part, a few mm at a time, so nothing overlaps and nothing pokes out, both sides the same. a motor stays at the joint it drives. if you move a motor, check it is still inside the shell' });
  return J;
}
export function jobNow(ab, log = [], warns = []) {
  const J = jobsFor(ab, warns); if (!J.length) return null;
  const last = log.filter((e) => e && !e.error).slice(0, 6).map((e) => e.job).filter(Boolean), stuck = new Set(J.filter((j) => last[0] === j.id && last[1] === j.id).map((j) => j.id));
  const open = J.filter((j) => !stuck.has(j.id)); return { ...(open[0] || J[0]), tried: last.filter((id) => id === (open[0] || J[0]).id).length };
}
export async function runCad({ force = false, now = Date.now(), deps = {} } = {}) {
  if (!hasRedis) return { ran: false, why: 'no redis' };
  // one time: a model from before the shared shape gets his room and game's outside, as its own version
  {
    const raw = parse(await redis(['GET', K.spec]));
    const norm = raw && !raw.shape ? normalize(cleanSpec(raw)) : null;
    if (norm) {
      const before = summary(cleanSpec(raw)), after = summary(norm);
      await pipeline([
        ['SET', K.spec, JSON.stringify(norm)], ['LPUSH', K.specs, JSON.stringify({ ...norm, at: now })], ['LTRIM', K.specs, 0, KEEP_SPECS - 1],
        ['LPUSH', K.log, JSON.stringify({ at: now, v: norm.v, from: raw.v, note: 'his outside is now the same shape as the pode in his room and in powerbomb: one model for all of them. the insides stay as they were.', look: '', next: 'refine the shared shape so it looks even more like the token image; the room and the game follow when it does.', changes: [{ op: 'set', id: 'shape', text: 'outer shell → the shared shape (room, game and CAD)', why: 'one pode everywhere' }], skipped: [], before, after, likeness: { before: [likeness(cleanSpec(raw)).front.score, likeness(cleanSpec(raw)).side.score], after: [likeness(norm).front.score, likeness(norm).side.score] } })],
        ['SET', K.shape, JSON.stringify(approve(null, norm, now))],
      ]);
    }
  }
  await refreshPace(now, deps).catch(() => {});
  const date = new Date(now).toISOString().slice(0, 10);
  // once every 2 hours: a session that went wrong can be tried again (three tries at most), one that worked is done
  const dayKey = K.ran + cadSlot(now);
  // when the look hasn't moved for a while, he rests between sessions instead of going round again: an hour after 8 sessions
  // with no gain, two after 16, four after 24. any gain (looks or abilities) and he's back to the usual pace
  if (!force) {
    const recent = ((await redis(['LRANGE', K.log, 0, 30])) || []).map(parse).filter(Boolean);
    const rest = restMs(stalled(recent).n), lastAt = recent.find((e) => !e.error)?.at || 0;
    const pendingTidy = rest ? await redis(['GET', K.spec]).then((x) => tidy(cleanSpec(parse(x) || withShape(SEED))).notes.length > 0).catch(() => false) : false;
    if (rest && !pendingTidy && now - lastAt < rest) return { ran: false, why: `resting: no gain in ${stalled(recent).n} sessions, next one in ${Math.ceil((rest - (now - lastAt)) / 60000)} min` };
  }
  if (!force) {
    const was = await redis(['GET', dayKey]);
    if (was === 'ok') return { ran: false, why: 'already worked on it this session' };
    const tries = /^err:\d+$/.test(was || '') ? Number(was.slice(4)) : was ? 1 : 0;
    if (tries >= 3) return { ran: false, why: 'three tries this session already' };
    await redis(['SET', dayKey, 'err:' + (tries + 1), 'EX', 172800]); // counts as a try until it works
  }
  else { const [n] = await pipeline([['INCR', K.runs + date], ['EXPIRE', K.runs + date, 172800]]); if (Number(n) > 14) return { ran: false, why: 'fourteen keeper runs a day is the limit' }; }
  const [specRaw, selfRaw, optRaw, logRaw, bodyLog, langRaw, brainRaw, bookRaw] = await pipeline([['GET', K.spec], ['GET', K.self], ['GET', K.options], ['LRANGE', K.log, 0, 15], ['LRANGE', 'pode:body:log', 0, 17], ['GET', K.lang], ['GET', K.brain], ['GET', 'pode:body:parts']]);
  let book = (await import('./_partslab.js')).partsForCad(parse(bookRaw));
  { const c = await import('./_costs.js').then((m) => m.robotCost(cleanSpec(parse(specRaw) || withShape(SEED)), parse(bookRaw))).catch(() => null);
    if (c) book += `${book ? '\n' : ''}your robot's rough cost (worked out by code from sourced prices): ${c.total ? `$${Math.round(c.total[0])}${c.total[1] !== c.total[0] ? `–$${Math.round(c.total[1])}` : ''} so far` : 'no sourced prices yet'}${c.missing.length ? `, still unpriced: ${c.missing.join(', ')}` : ''}. the dev builds it, so a cheaper part that does the job just as well is the better part.`; }
  const lang0 = cleanLang(parse(langRaw));
  const first = !specRaw;
  let spec = keepShape(cleanSpec(parse(specRaw) || withShape(SEED)), parse(specRaw) || { shape: 1 });
  // the arithmetic tidy-up (twin motors, leftover copies, parts a few mm outside the shell), kept only if it costs him nothing
  let tidied = [];
  { const t = tidy(spec); const had = abilities(spec).filter((a) => a.done).length;
    if (t.notes.length && abilities(t.spec).filter((a) => a.done).length >= had && likeness(t.spec).score >= likeness(spec).score) { spec = keepShape(cleanSpec(t.spec), { shape: 1, base: spec.base }); tidied = t.notes.slice(0, 8); } }
  const self = parse(selfRaw), opts = parse(optRaw) || [];
  const traits = self?.traits ? Object.entries(self.traits).slice(0, 16).map(([k, v]) => `${k}: ${v}`).join('; ') : '';
  const parts = opts.filter((o) => o.track === 'robot').slice(0, 6).map((o) => `${o.name}${(o.parts || []).length ? ` (${o.parts.join(', ')})` : ''}`).join('; ');
  // his 3D research sessions feed straight into the model
  const notes3d = (bodyLog || []).map(parse).filter((e) => e && e.track === 'digital').slice(0, 4).flatMap((e) => [e.thought, ...(e.findings || []).slice(0, 3).map((f) => f.fact)]).filter(Boolean).join(' / ').slice(0, 2500);
  const stall = stalled((logRaw || []).map(parse).filter(Boolean));
  const history = (logRaw || []).map(parse).filter(Boolean).slice(0, 5).map((e) => (e.error ? `a session failed: ${e.error}` : `v${e.v}: ${e.note}${e.next ? ` next: ${e.next}` : ''}${(e.skipped || []).length ? ` (these changes were skipped, fix and retry them: ${e.skipped.join('; ')})` : ''}`)).join(' / ');
  // nothing new since a session that changed nothing: skip it rather than iterate on the same thing
  const lessons = deps.lessons !== undefined ? deps.lessons : await import('./_loop.js').then((m) => m.lessonsFor('cad', 6, { focus: [...(logRaw || []).slice(0, 2).map(parse).flatMap((e) => [e?.note, e?.next]), ...lang0.principles.filter((p) => p.status !== 'retired').map((p) => p.rule)].filter(Boolean).join(' ') })).catch(() => '');
  const usedBeliefs = deps.lessons !== undefined ? [] : await import('./_grow.js').then((m) => m.beliefIdsFor('cad')).catch(() => []);
  const lastEntry = (logRaw || []).map(parse).filter(Boolean)[0];
  const aggNow = deps.movesAgg !== undefined ? deps.movesAgg : await readAgg().catch(() => null);
  const fp = inputsKey({ reading: READING.map((r) => r.id), spec, lang: lang0, brain: parse(brainRaw), lessons: String(lessons || '').split('what the rest of you has been up to')[0], notes3d, traits, parts, book, games: aggNow?.total || 0 });
  if (!force && lastEntry && !lastEntry.error && lastEntry.fp === fp && !(lastEntry.changes || []).length) {
    await redis(['SET', dayKey, 'ok', 'EX', 172800]);
    return { ran: false, why: 'nothing new since a session that changed nothing' };
  }
  let r;
  const moves = realScale(aggNow, summary(spec).size[1] || 320);
  const job = jobNow(abilities(spec, moves), (logRaw || []).map(parse).filter(Boolean), checks(spec).filter((c) => c.level === 'warn').map((c) => c.text)), gapsOf = (q) => abilities(q, moves).filter((a) => !a.done).reduce((n, a) => n + a.missing.length, 0), gaps0 = gapsOf(spec);
  const gymBefore = await gymOf(spec, deps);
  const B = await import('./_body.js');
  await B.weighWaiting().catch(() => {});
  const openIdeas = (await B.ideas().catch(() => [])).filter((i) => i.status === 'new' || (i.status === 'later' && now - (i.ruledAt || 0) > 3 * 86400e3)).slice(0, 6);
  try { r = await refine(spec, { traits, parts, history, notes3d, moves, lang: lang0, brain: parse(brainRaw), lessons, book, gym: gymBefore, stall, tidied, ideas: openIdeas, job, unseen: await readShape().then((sh) => (sh ? approveWhy(sh, spec) : null)).catch(() => null) }, deps); await B.ruleOnIdeas(r.ideas, now).catch(() => {}); }
  catch (e) {
    console.error('cad', e);
    await redis(['LPUSH', K.log, JSON.stringify({ at: now, v: spec.v, error: String(e.message || e).slice(0, 200) })]);
    return { ran: true, error: String(e.message || e).slice(0, 200) };
  }
  r.spec.shape = 1; r.spec.base = spec.base;
  // only keep outside changes that make him look more like himself (or no less): otherwise put his old outside back, keep the insides
  let reverted = null;
  // a smoother body on camera is worth a little outline score: up to 3 points, if the rings really went down
  const smoother = rippleOf(r.spec) < rippleOf(spec) && likeness(r.spec).score >= likeness(spec).score - 3;
  if (likeness(r.spec).score < likeness(spec).score && !smoother) {
    const outer = (p) => p.kind === 'shell' || p.kind === 'eye';
    const insides = r.spec.parts.filter((p) => !outer(p)), outs = spec.parts.filter(outer);
    const back = cleanSpec({ ...r.spec, parts: [...outs, ...insides] }); back.shape = 1; back.base = spec.base;
    reverted = { from: likeness(r.spec).score, to: likeness(back).score };
    r.applied = r.applied.filter((a) => { const p = spec.parts.find((q) => q.id === a.id) || r.spec.parts.find((q) => q.id === a.id); return !p || !outer(p); });
    r.spec = back;
  }
  // keep only verified improvements (AIDE², arxiv 2609.26457): if the physics test now fails something it passed before,
  // the whole session is undone and logged, so he sees what broke
  let gymAfter = await gymOf(r.spec, deps), broke = null;
  if (gymBefore?.ok && gymAfter?.ok) {
    const was = new Map(gymBefore.tests.map((t) => [t.name, t.level]));
    const lost = gymAfter.tests.filter((t) => t.level === 'fail' && was.get(t.name) && was.get(t.name) !== 'fail');
    if (lost.length) { broke = lost.map((t) => t.text).join('; '); r.spec = cleanSpec({ ...spec }); r.spec.shape = 1; r.spec.base = spec.base; r.applied = []; gymAfter = gymBefore; }
  }
  // and never lose ground on his road: if an ability the design already had (sits, arms, stands...) stops counting, the session
  // is undone too, with the reason logged, so a tidy-up can't quietly cost him standing up
  if (!broke) {
    const had = abilities(spec, moves).filter((x) => x.done).map((x) => x.id), now2 = new Set(abilities(r.spec, moves).filter((x) => x.done).map((x) => x.id));
    const lostAb = had.filter((id) => !now2.has(id));
    if (lostAb.length) { const names = abilities(spec, moves).filter((x) => lostAb.includes(x.id)).map((x) => x.name); broke = `it would lose what the design could already do: ${names.join(', ')}`; r.spec = cleanSpec({ ...spec }); r.spec.shape = 1; r.spec.base = spec.base; r.applied = []; gymAfter = gymBefore; }
  }
  if (gymAfter) { gymAfter.v = r.spec.v; gymAfter.at = now; }
  const before = summary(spec), after = summary(r.spec), lb = likeness(spec), la = likeness(r.spec);
  const approved = approve(await readShape().catch(() => null), r.spec, now);
  // the session's outcome is credited to the principles his changes followed, then he changes the language itself
  const credited = creditLang(lang0, r.ops, r.applied.map((a) => a.id), sessionScore(before, after), now);
  const lr = applyLang(credited.lang, r.language, { v: r.spec.v, now });
  const entry = { ...(job ? { job: job.id, gaps: [gaps0, gapsOf(r.spec)] } : {}), ...(tidied.length ? { tidied } : {}), ...(usedBeliefs.length ? { beliefs: usedBeliefs } : {}), progress: { road: ROAD, looks: Math.round((la.front.score + la.side.score) / 2), gaps: gapsOf(r.spec), can: abilities(r.spec, moves).filter((a) => a.done).length, gym: gymAfter?.ok ? Math.round(gymAfter.score * 100) : null, fails: checks(r.spec).filter((c) => c.level === 'fail').length, warn: checks(r.spec).filter((c) => c.level === 'warn').length }, ...(gymAfter?.ok ? { gym: { before: gymBefore?.ok ? Math.round(gymBefore.score * 100) : null, after: Math.round(gymAfter.score * 100), flags: gymAfter.tests.filter((t) => t.level !== 'ok').map((t) => t.text).slice(0, 4) } } : {}), ...(reverted ? { reverted: `his outside changes made him look less like himself (${reverted.from}% vs ${lb.score}%), so they were undone; his inside work stays` } : {}), ...(broke ? { reverted: broke.startsWith('it would lose') ? `the session was undone: ${broke}` : `the physics test failed after this session (${broke}), so all of it was undone` } : {}), at: now, fp: inputsKey({ spec: r.spec, lang: lr.lang, brain: parse(brainRaw), lessons, notes3d, traits, parts, book, games: aggNow?.total || 0 }), v: r.spec.v, from: spec.v, lang: { used: credited.used, changes: lr.applied, skipped: lr.rejected.slice(0, 6), score: sessionScore(before, after) }, look: r.look, note: r.note, next: r.next, changes: r.applied, skipped: r.rejected.slice(0, 8), before, after, likeness: { before: [lb.front.score, lb.side.score], after: [la.front.score, la.side.score] } };
  await pipeline([
    ...(first ? [['LPUSH', K.specs, JSON.stringify({ ...spec, at: now - 1 })]] : []),
    ['SET', K.spec, JSON.stringify(r.spec)],
    ...(gymAfter ? [['SET', K.gym, JSON.stringify(gymAfter)]] : []),
    ...(r.applied.length ? [['LPUSH', K.specs, JSON.stringify({ ...r.spec, at: now })], ['LTRIM', K.specs, 0, KEEP_SPECS - 1]] : []),
    ['LPUSH', K.log, JSON.stringify(entry)], ['LTRIM', K.log, 0, KEEP_LOG - 1],
    ['SET', dayKey, 'ok', 'EX', 172800],
    ['SET', K.lang, JSON.stringify(lr.lang)],
    ...(approved && r.applied.length ? [['SET', K.shape, JSON.stringify(approved)]] : []),
  ]);
  return { ran: true, rules: { due: reviewDue(lang0, now), used: credited.used.map((u) => u.id), changes: lr.applied.map((x) => `${x.op} ${x.id}`), refused: lr.rejected }, v: r.spec.v, changes: r.applied.length, skipped: r.rejected.length, looks: [lb.score, la.score], shared: !!approved, checks: { before: [before.ok, before.warn, before.fail], after: [after.ok, after.warn, after.fail] } };
}
