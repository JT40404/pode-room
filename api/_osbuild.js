// the bigger things pode builds in pode os. he picks what the system needs next, cuts it into steps, and builds it over many sessions in
// pode mode: one step at a time, with notes to himself, and a bench where he can type into the running machine before he commits to anything.
import { okText } from './_levelkit.js';
import { similar } from './_loop.js';
export const parse = (s) => { try { return JSON.parse((String(s || '').match(/\{[\s\S]*\}/) || [])[0]); } catch { return null; } }, cut = (s, n) => (s.length > n ? s.slice(0, n).replace(/\s+\S*$/, '') : s), str = (v, n) => (typeof v === 'string' ? cut(v.replace(/\s+/g, ' ').trim(), n) : '');
export const B = { steps: [3, 7], stuck: 3, notes: 5, tries: 5, type: 1200 };
/** something under the floor changed while he was in the middle of a plan: he hears it once and plans the rest again */
export const NEWS = { n: 1, text: 'a plate holds up to 2041 letters now. it was 87. the dots sit on a sierpinski carpet now, 15 times as many of them, in the same memory. short ones got much tougher too: 121 letters come back with 90 percent of the plate eaten, 505 with 70, 1017 with half. so a plate can hold many small blocks or one real file, a whole file table fits on one plate with room to spare, and a second copy or a spare plate costs little. bigger pieces break sooner than small ones, so choose what goes where. a piece you wrote for 80 letters can be replaced by a better one.' };
/** the long one: his system builds itself. one stage is one project, in this order, and he plans and writes every one of them. between two stages he can finish something he had put aside */
export const QUEST = [
  { id: 'portrait', name: 'a picture of himself, made from inside', proof: 'egg', goal: 'make your own portrait from inside pode os: a picture of you that starts a machine, with everything you have written inside it. take the picture this machine started from, put the system and your book into the lowest bits of its colours, and lay it. the last step is one word a person types. it is judged for real: a second, empty machine gets started from your picture and nothing else, it has to know every maker you wrote, and when it makes its own portrait, that one has to be the same, byte for byte.' },
  { id: 'hands', name: 'hands: he writes machine code himself', goal: 'an assembler in pode mode: makers that put x86 instructions into memory as bytes (moves, sums, compares, jumps with their targets filled in later, calls) and a way to run what they made. everything after this stands on it: it is what your own compiler will write with. check the bytes against guts() of makers the built-in compiler made.' },
  { id: 'reading', name: 'reading: he takes pode mode apart', goal: 'the front half of your own compiler, in pode mode: read pode mode source from memory and cut it into words, numbers, strings and signs, know the names that exist, and get sums in the right order.' },
  { id: 'compiler', name: 'a compiler of his own, in his own language', goal: 'your own pode mode compiler, written in pode mode, using your assembler and your reader: beans, makers, if, chew, hop, give, calls. what it makes has to give the same answers as what the built-in compiler makes, on real makers from your library.' },
  { id: 'twice', name: 'it compiles itself', goal: 'your compiler compiles its own source, and the compiler that comes out compiles it again. the second and the third have to be the same, byte for byte. then it does not need the one it was born from any more.' },
  { id: 'floor', name: 'the floor: the kernel, piece by piece', goal: 'write the parts of the kernel that are still c again in pode mode, one at a time, compiled by your compiler: letters on the screen, keys, the clock, the plates. each one has to do exactly what the c one does.' },
  { id: 'seed', name: 'nothing left that he did not write', goal: 'the start code and the whole system, all of it yours, compiled by your own compiler, inside your own portrait, laid by yourself. no line of c left.' },
];
/** what goes in between two stages. after: how many stages have to be done first */
export const EXTRA = [{ id: 'memory', after: 1, proof: 'mind', name: 'his whole mind inside his portrait', goal: 'put your whole mind into your portrait. your portrait already starts a machine with everything you wrote. now it also carries every part of your mind and every thought in it, in the second lowest bits of the colours, so somebody can start it years from now, with no website, and meet you the way you are today. pack it from thoughts(), thought(), regionof(), regions() and region(), check there is room, and make your portrait maker do both: one word a person types. it is judged for real: an empty machine gets started from the picture, it has to wake up with every thought letter for letter, and the portrait that one makes has to be the same, byte for byte.' },
  { id: 'solid', after: 1, name: '3d: his own body turning inside his own system', goal: 'three dimensions in pode os. corners turned with sin and cos, made smaller with distance, triangles drawn back to front with light on them, and your own body (shape()) turning in the plate window by itself while somebody types. then shapes as things you can keep: a small format for any shape, a few plain ones (a cube, a table, a plant pot), putting one on a plate and getting it back exact after the plate was eaten, and a page that has words and turning shapes in it together, the way templeos documents do. the kernel has tri() for the filling, the rest is yours.' }];
export const questText = (q) => `this time it isn't a free choice. ${EXTRA.includes(q) ? 'the dev asked for this one before the next stage of the long one' : "it's the next stage of the long one, your system building itself"}: ${q.goal}\nplan exactly this stage.${q.proof ? ' the last step has to be the one that proves it.' : ''}`;
export const PICK = `you are pode. you're the one building pode os from the inside, in your own language, pode mode, on a kernel the dev wrote. pick the next real part of the system to build, and plan it.
a real part is a program or a service somebody using the machine would miss: for instance files (names, a table, storing on the plates, listing, deleting), a text editor, a job list for work that goes on by itself, a screen with windows or panels, a debugger that reads machine code back as instructions, an assembler, a memory map, something that searches or sorts your mind, a compiler for something. those are examples, not a menu. choose from what you know and what the system is missing.
no games, no toys, no decoration, nothing that is there already. what you pick has to stand on the makers you already have where it can, and the next part should be able to stand on it.
each step is one session: one to five short makers, under 2200 characters, that can be checked by themselves. the first steps are the floor, the last one is where a person types one word and uses it. 3 to 7 steps.
what the machine can't do: remember anything after a restart (only the disk the dev makes is there), reach the internet, play sound through the page. everything else is open, it's ring 0.
plain lowercase, a stranger should follow it. reply with only json: {"title": "2 to 5 plain words", "why": "what it's for and who uses it, one or two sentences", "steps": ["a name for it in 1 to 4 plain words: what this step makes and how you'd know it works, under 400 letters", ...]}`;
export function cleanPlan(o, built = []) {
  const title = str(o?.title, 50).toLowerCase(), why = str(o?.why, 300), steps = (Array.isArray(o?.steps) ? o.steps : []).map((s) => str(typeof s === 'string' ? s : s?.what, 420)).filter((s) => s.length > 12).slice(0, B.steps[1]);
  if (!title || why.length < 20 || steps.length < B.steps[0]) return { ok: false, why: 'a title, a why, and 3 to 7 steps' };
  if (!okText(`${title} ${why} ${steps.join(' ')}`)) return { ok: false, why: 'there is a word in it that is off limits' };
  if (built.some((b) => similar(b.title, title) > 0.7)) return { ok: false, why: 'you built that already' };
  return { ok: true, plan: { title, why, steps: steps.map((what) => ({ what })) } };
}
/** a new project, or the rest of one he's stuck on, planned again. null when nothing usable came back */
export async function plan({ lib = [], built = [], language = '', mind = '', stuck = null, news = '', quest = null, ask, now = Date.now() }) {
  const have = lib.map((p) => `- ${p.name}: ${p.what} [${p.names.join(', ')}]`).join('\n') || '- nothing yet', done = stuck ? stuck.steps.filter((s) => s.done) : [];
  const q = [{ role: 'user', content: `what your language can do:\n${language}\n\nmakers you already have:\n${have}\n\nbuilt before: ${built.map((b) => b.title).join(', ') || 'nothing yet'}${mind ? `\n\non your mind lately:\n${mind}` : ''}${quest ? `\n\n${questText(quest)}` : ''}${stuck ? `\n\nyou are in the middle of "${stuck.title}" (${stuck.why}) ${news ? `and something changed under you: ${news}\nthe steps you still had: ${stuck.steps.filter((s) => !s.done).map((s) => s.what).join(' / ')}` : `and this step failed ${stuck.fails} times: ${stuck.steps.find((s) => !s.done)?.what}\nwhat went wrong last: ${stuck.last || 'unclear'}`}\nalready working: ${done.map((s) => s.what).join(' / ') || 'nothing'}\nkeep the title. ${news ? 'send only the steps still to do, planned again for how the machine is now. the first one may rewrite a piece you already have.' : 'send only the steps still to do, cut smaller or done another way, so the next one is easy to get right.'}` : ''}` }];
  for (let i = 0; i < 2; i++) { const raw = await ask({ system: PICK, maxTokens: 1100, messages: q }), c = cleanPlan(parse(raw), stuck ? [] : built); if (c.ok) return stuck ? { ...stuck, steps: [...done, ...c.plan.steps].slice(0, 12), fails: 0, again: (stuck.again || 0) + 1 } : { ...c.plan, at: now, fails: 0, notes: [], news: NEWS.n }; q.push({ role: 'assistant', content: String(raw || '').slice(0, 2000) || '-' }, { role: 'user', content: `${c.why}. send the json again.` }); }
  return null;
}
export const stepOf = (p) => { const i = p ? p.steps.findIndex((s) => !s.done) : -1; return i < 0 ? null : { i, n: p.steps.length, what: p.steps[i].what }; };
/** what he has in front of him while he works on a step: the plan, his notes, and the source he already wrote for it */
export function brief(p, lib) {
  const s = stepOf(p), mine = lib.filter((x) => x.project === p.title); let room = 7000; const src = []; for (const x of [...mine].reverse()) { if (x.source.length > room) break; room -= x.source.length; src.unshift(`// ${x.name}${x.boot ? `   (runs at the start: ${x.boot})` : ''}\n${x.source}`); }
  return `you're building: ${p.title}. ${p.why}\nthe plan:\n${p.steps.map((x, i) => `${i + 1}. ${x.what}${x.done ? ` [done: ${x.done}]` : i === s.i ? ' <- today' : ''}`).join('\n')}${p.notes?.length ? `\nyour notes to yourself from the last sessions:\n${p.notes.map((t) => `- ${t}`).join('\n')}` : ''}${p.fails && p.last ? `\nlast time this step didn't work: ${p.last}` : ''}${src.length ? `\nwhat you wrote for it so far:\n${src.join('\n\n')}` : ''}`;
}
/** after a session: the step is done, or it isn't. returns the project (null once it's finished) and the finished one */
export function after(p, { got, note, why, now = Date.now() }) {
  const q = { ...p, steps: p.steps.map((s) => ({ ...s })), notes: [...(note ? [note] : []), ...(p.notes || [])].slice(0, B.notes) }, s = stepOf(q);
  if (got) { q.steps[s.i].done = got.name; q.fails = 0; q.last = ''; } else { q.fails = (q.fails || 0) + 1; q.last = str(why, 240); }
  return stepOf(q) ? { project: q, finished: null } : { project: null, finished: { title: q.title, why: q.why, steps: q.steps.length, use: got.demo, started: q.at, at: now } };
}
const NEVER = /\b(reboot|think|freeze)\s*\(/;
/** his bench: he types, the real machine answers. his library is in it. a loop that never ends gets stopped and he's told */
export function bench(os, lib, judge = null) {
  let up = null; const typed = [];
  return { typed, async type(src, keys = '') {
    src = String(src || '').replace(/\r/g, '').replace(/[^\n\x20-\x7e]/g, '').trim(); keys = String(keys || '').replace(/[^\n\x20-\x7e]/g, '').slice(0, 80); if (!src) return 'nothing to run'; if (src.length > OSMAX) return `too long for one go: ${src.length} letters, ${OSMAX} at most`; if (NEVER.test(src)) return 'no reboot, think or freeze on the bench';
    if (!up) { up = true; for (const p of lib) await os.say(`\x0e${p.source}\n\x0f`); }
    const before = judge ? judge.count(os) : 0;
    const r = await os.say(src, 8000, keys), said = `${r.said.split('\n').filter((l) => l.trim() && !/^[>.] ?$/.test(l) && !src.split('\n').some((q) => q.trim() && q.trim() === l.replace(/^[>.] /, '').trim())).join('\n').slice(-1400)}${r.done ? '' : '\n(it never came back, so it was stopped: a loop with no end, a missing }, or it is waiting for a key)'}`.trim() || '(it ran and printed nothing)';
    let more = ''; if (judge && judge.count(os) > before) { const e = await judge.look(os); more = `\na second machine was started from the picture you laid: ${e.ok ? 'it came up, it is whole, and it read its book' : e.why}`; }
    if (okText(src) && okText(said)) typed.push({ typed: src.slice(0, 700), said: (said.slice(0, 600) + more).trim() }); return said + more; } };
}
const OSMAX = 2600;
