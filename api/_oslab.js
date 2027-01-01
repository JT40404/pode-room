// pode's workshop for pode os and its language, pode mode. the dev laid the floor: the kernel that boots into ring 0, the first compiler
// and the holographic plates (tools/podeos). everything on top is his: each session he writes new makers in pode mode, they're compiled
// and run in the real os, and they only join his library when every check he wrote for them passes and nothing older broke. what the
// language can't do yet, he asks the dev for.
import { hasRedis, redis, pipeline } from './_lib.js';
import { askModel } from './_brain.js';
import { similar } from './_loop.js';
import { okText } from './_levelkit.js';
import { saverOn } from './_saver.js';
const K = { lib: 'pode:os:lib', log: 'pode:os:log', wish: 'pode:os:wish', n: 'pode:os:n', runs: 'pode:os:runs:' };
const parse = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch { return null; } }, str = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
export const OS = { perDay: 8, tries: 4, keep: 48, src: 2200, model: process.env.PODE_OS_MODEL || 'claude-sonnet-5-5' };
/** what there is to build, in turn. every round he goes through it again, further along */
export const PLAN = [
  ['numbers', 'the small tools every other maker leans on: powers, roots, primes, rounding, gcd, digits'],
  ['plates', 'the holographic plates: telling how much of a plate is left (grain gives 0 where it is eaten), keeping several plates in order, a message longer than one plate, finding how much can be eaten before it stops reading'],
  ['fractals', 'shapes that hold copies of themselves, drawn on the plate window: dragon curve, koch snowflake, a tree, the mandelbrot set with whole numbers'],
  ['words', 'working with letters in memory: length, compare, copy, upper case, turning a number into letters'],
  ['the machine', 'talking straight to the hardware, because nothing stops you: the clock chip (ports 0x70 and 0x71), the timer, the speaker, the screen colours (0x3c8, 0x3c9), which cpu this is'],
  ['memory', 'keeping things: a list, a stack, a small table of names and where their plates are'],
  ['sound', 'notes from the little speaker: beep(hertz, milliseconds). scales, short tunes of your own'],
  ['a program', 'something a visitor would want to run: a tiny drawing, clock, puzzle or game for the plate window'],
];
export const LANGUAGE = `pode mode, the language. it compiles to real 32-bit x86 machine code and runs in ring 0. there is one type: a 32-bit whole number, called a bean. no fractions.
one statement a line, or separated by ; . comments start with //
  bean x = 5                         makes a bean. inside a maker it belongs to that call; outside it is global
  x = x + 1                          changes it
  bowl b[100]                        100 beans in a row (only outside makers). b[0] = 7. b by itself is its address
  make area(w, h) { give w * h }     a maker. every maker with the same name takes the same number of things. recursion works
  if x > 3 { ... } else if x == 0 { ... } else { ... }      braces always, no brackets needed round the test
  chew x > 0 { x = x - 1 }           while
  hop i 0 to 9 { say i }             for, from 0 up to and including 9. it only counts up
  say "x is ", x, " ok"              prints a line. mutter is the same without the new line. say text a   prints the letters at address a
  expect area(2, 3) is 6             a check: prints yes or NO
  + - * / %   << >>   & | ^ ~   < > <= >= == !=   && || !    0x1f is hex, 'a' is a letter's number
* / % bind tighter than + -, then << >>, then comparisons, then == !=, then & | ^, then && and ||. put brackets round & and | when comparing.
there is no break, no +=, no ++, no ternary, no array inside a maker, no fractions. a maker with no give gives 0. each statement needs its own line.
built in:
  peek(addr) poke(addr, v)  a bean in memory. peekb pokeb  one byte (letters are bytes). in(port) out(port, v)  the hardware
  dot(x, y, colour) look(x, y) line(x0, y0, x1, y1, colour) box(x, y, w, h, colour) wipe()   the plate window, 256 by 256, 0,0 is top left
  colours: 0 black, 2 dark green, 3 teal, 4 red, 7 cream, 10 green, 11 yellow, 12 light red, 15 white. 64 to 127 go from dark to bright gold-green
  sin(a) cos(a)  a goes 0 to 255 for a full turn, the answer -1024 to 1024. rnd(n) gives 0 to n-1. seed(n)
  ticks() hundredths of a second since start. wait(ms) beep(hertz, ms) key() waits for a key. cls() ink(colour) letter(n) prints one letter
  press("up to 87 letters") puts it on the plate. bite(percent) eats some, gives the percent left. eat(x, y, w, h) develop() reads it, gives how many letters came back (0: nothing)
  grain(x, y) one grey of the plate, 0 where it is eaten. plate(n) switches plate, 0 to 31. freeze("name") puts a maker's source on plates, gives how many. thaw(n) reads n plates back and compiles them
  picture() turns the picture a visitor picked on the page into one big plate (bite, eat, develop, grain work on it after that), hang() puts a saved big plate back up. press() goes back to the small ones
  ring() gives the privilege ring (0). falls() how many times something crashed and was caught
already made: bigger(a,b) smaller(a,b) twice(n) triangle(x,y,size) spin() hello()`;
const BUILT = new Set('peek poke peekb pokeb out in dot look box line wipe sin cos rnd seed ticks wait key beep cls press bite eat develop plate grain freeze thaw picture hang verify words show guts ring ink letter falls reboot help bigger smaller twice triangle spin hello make give if else chew hop to say mutter expect is bean bowl raw text'.split(' '));
/** the makers and bowls a piece of source brings in */
export const namesIn = (src) => [...String(src || '').matchAll(/(?:^|\n|;)\s*(?:make|bowl|bean)\s+([A-Za-z_]\w*)/g)].filter((m) => !/^\s/.test(m[0].replace(/^[\n;]/, ''))).map((m) => m[1]);
/** what he sent, tidied and checked before it goes near the machine. { ok, why } */
export function cleanPiece(o, lib = []) {
  const src = String(o?.source || '').replace(/\r/g, '').replace(/[^\n\x20-\x7e]/g, '').trim(), name = str(o?.name, 40).toLowerCase(), what = str(o?.what, 220), demo = str(o?.demo, 400), tests = (Array.isArray(o?.tests) ? o.tests : []).map((t) => str(t, 160)).filter((t) => /^expect .+ is .+/.test(t)).slice(0, 12);
  if (!src || !name || !what) return { ok: false, why: 'name, what and source are all needed' };
  if (src.length > OS.src) return { ok: false, why: `too long: ${src.length} characters, ${OS.src} at most` };
  if (!/(^|\n)make /.test(src)) return { ok: false, why: 'there is no maker in it' };
  if (/\b(key|reboot|help)\s*\(/.test(tests.join(' ')) || /\breboot\s*\(/.test(src)) return { ok: false, why: 'nothing may call reboot, and the checks may not wait for a key' };
  if (tests.length < 3) return { ok: false, why: 'at least three expect lines, each one: expect something(1, 2) is 3' };
  if (!demo || /\bkey\s*\(/.test(demo)) return { ok: false, why: 'demo: one line a visitor can type to see it work' };
  if (demo.length > 120 || tests.some((t) => t.length > 155)) return { ok: false, why: `too long: the demo line is ${demo.length} characters (120 at most), and each check at most 155` };
  const names = namesIn(src), dup = names.find((n) => BUILT.has(n) || lib.some((p) => p.names?.includes(n))); if (dup) return { ok: false, why: `the name ${dup} is taken: pick another` };
  if (!okText(`${name} ${what} ${(src.match(/"[^"]*"/g) || []).join(' ')} ${(src.match(/\/\/.*/g) || []).join(' ')}`)) return { ok: false, why: 'there is a word in it that is off limits' };
  return { ok: true, piece: { name, what, source: src, tests, demo, names, for: names.filter((n) => new RegExp(`\\b${n}\\b`).test(demo)) } };
}
const WRONG = /i don't (know|follow)|i wanted |fell over|out of |takes \d|too (many|deep|big|long|far)|needs a name|one thing at a time|only works|that (name|one) is|names only|never ends|say how many|you can only|it already takes|make bowls outside|raw wants|it came back/i;
/** his library goes in, then the new piece, then every check: the new ones and all the old ones. { ok, why, said } */
export async function trial(piece, lib, deps = {}) {
  const o = await (deps.boot || (await import('./_osrun.js')).bootOs)(), tail = (s) => String(s).split('\n').slice(-8).join('\n').slice(-700);
  try {
    for (const p of lib) { const r = await o.say(p.source); if (!r.done || WRONG.test(r.said.replace(p.source, ''))) return { ok: false, mine: true, why: `an older piece of yours, ${p.name}, no longer loads`, said: tail(r.said) }; }
    const a = await o.say(piece.source), echo = (s) => s.split('\n').filter((l) => !/^(>|\.) /.test(l) && !piece.source.includes(l)).join('\n');
    if (!a.done) return { ok: false, why: 'it never finished loading: is a } missing, or is something looping?', said: tail(a.said) };
    const bad = echo(a.said).split('\n').find((l) => WRONG.test(l)); if (bad) return { ok: false, why: `the compiler stopped: ${bad}`, said: tail(a.said) };
    for (const t of piece.tests) { const r = await o.say(t), line = r.said.split('\n').find((l) => /^(yes|NO) {2}|fell over|i don't|i wanted|takes/.test(l)) || ''; if (!r.done) return { ok: false, why: `this check never came back: ${t}` }; if (!/^yes/.test(line)) return { ok: false, why: `this check failed: ${t}${line ? ` -> ${line}` : ''}` }; }
    const d = await o.say(piece.demo, 15000); if (!d.done) return { ok: false, why: `the demo never came back: ${piece.demo}` }; { const b = d.said.split('\n').slice(1).find((l) => WRONG.test(l) && !piece.source.includes(l)); if (b) return { ok: false, why: `the demo broke: ${b}` }; }
    for (const p of lib) for (const t of p.tests) { const r = await o.say(t); if (!/^yes/m.test(r.said)) return { ok: false, why: `it broke something older: ${p.name} no longer passes "${t}"` }; }
    return { ok: true, checks: piece.tests.length, old: lib.reduce((n, p) => n + p.tests.length, 0), said: tail(d.said.split('\n').slice(1).join('\n')) };
  } finally { await o.off(); }
}
const SYSTEM = `you are pode. you're building your own operating system, pode os, and growing its language, pode mode, from the inside. it boots on a bare pc into ring 0, where nothing is locked: no users, no permissions, one memory, and the command line is the compiler. the dev wrote the kernel and the first compiler. everything on top of that is yours to write, in pode mode.
it stores things in pictures: a holographic plate. a message is laid out as dots on a sierpinski triangle (each third of it holds the whole message, and so on down) and then only the interference pattern is kept, so every patch of the picture has a little of everything, and it still reads after a lot of it is eaten.
${LANGUAGE}
write code that works the first time: it gets compiled and run for real, and only goes in when every check passes. work out each expected answer by hand before you write it. small and right beats big and broken. plain lowercase, a stranger should follow your words. reply with only one json object.`;
export function buildPrompt({ goal, lib, log, wishes }) {
  return `today's part: ${goal[0]}. ${goal[1]}.
${lib.length ? `your library so far (use these, don't write them again):\n${lib.map((p) => `- ${p.name}: ${p.what} [${p.names.join(', ')}]`).join('\n')}` : 'your library is empty: this is the first thing in it.'}
${log.length ? `\nlately: ${log.slice(0, 5).map((e) => `${e.name || e.goal}: ${e.ok ? 'went in' : `didn't work (${str(e.why, 90)})`}${e.learned ? `, learned: ${e.learned}` : ''}`).join(' / ')}\n` : ''}${wishes.length ? `already asked the dev for: ${wishes.map((w) => w.name).join(', ')}\n` : ''}
write one new piece: one to five makers that belong together.
{ "name": "2 to 4 plain words", "what": "what it does and what it's good for, one sentence a stranger gets", "source": "the pode mode source, with \\n between lines", "tests": ["expect ... is ...", 3 to 8 of them, no printing makers], "demo": "one line to type that shows it off", "learned": "one thing you learned about the machine or the language, one sentence", "wish": { "name": "", "what": "" } or null }
wish: one thing the language or the kernel can't do yet that you'd really use next, and why. null when there isn't one.`;
}
async function state() { if (!hasRedis) return { lib: [], log: [], wishes: [], n: 0 }; const [l, g, w, n] = await pipeline([['GET', K.lib], ['LRANGE', K.log, 0, 19], ['GET', K.wish], ['GET', K.n]]); return { lib: parse(l) || [], log: (g || []).map(parse).filter(Boolean), wishes: parse(w) || [], n: Number(n) || 0 }; }
/** a session */
export async function runOs({ force = false, now = Date.now(), deps = {} } = {}) {
  if (!hasRedis && !deps.state) return { ran: false, why: 'no redis' };
  if (!deps.state) { const k = K.runs + new Date(now).toISOString().slice(0, 10), [n] = await pipeline([['INCR', k], ['EXPIRE', k, 172800]]); if (Number(n) > OS.perDay + (force ? 4 : 0)) return { ran: false, why: 'enough for one day' }; }
  const st = deps.state || await state(), goal = PLAN[st.n % PLAN.length], ask = deps.ask || ((o) => askModel({ ...o, model: OS.model }).catch((e) => { if (e.budget) throw e; return askModel(o); })), t0 = Date.now(), tries = [];
  const messages = [{ role: 'user', content: buildPrompt({ goal, lib: st.lib, log: st.log, wishes: st.wishes }) }]; let got = null, res = null, out = null;
  for (let i = 0; i < OS.tries && Date.now() - t0 < 170e3; i++) {
    let text = ''; try { text = await ask({ system: SYSTEM, messages, maxTokens: 3000 }); } catch (e) { tries.push(`no answer: ${str(e.message, 80)}`); break; }
    const m = String(text || '').match(/\{[\s\S]*\}/), o = m ? parse(m[0]) : null, c = o ? cleanPiece(o, st.lib) : { ok: false, why: 'that was not one json object' }; let why = c.ok ? '' : c.why, said = ''; if (o) out = o;
    if (!why) { const r = await trial(c.piece, st.lib, deps).catch((e) => ({ ok: false, mine: true, why: `the machine didn't start: ${str(e.message, 120)}` })); if (r.ok) { got = c.piece; res = r; break; } why = r.why; said = r.said || ''; if (r.mine) { tries.push(why); break; } }
    tries.push(str(why, 240)); messages.push({ role: 'assistant', content: String(text || '').slice(0, 7000) }, { role: 'user', content: `it ran on the real machine. ${why}.${said ? `\nwhat the screen said:\n${said}` : ''}\nfix what's wrong and send the whole json object again.` });
  }
  const learned = okText(out?.learned) ? str(out?.learned, 200) : '', w = out?.wish, wish = w && str(w.name, 60) && str(w.what, 260) && okText(`${w.name} ${w.what}`) && !st.wishes.some((q) => similar(`${q.name} ${q.what}`, `${w.name} ${w.what}`) > 0.45) ? { name: str(w.name, 60), what: str(w.what, 260), at: now } : null;
  const entry = { at: now, goal: goal[0], name: got?.name || str(out?.name, 40).toLowerCase(), ok: !!got, what: got?.what || '', learned, tries, checks: res?.checks || 0, why: got ? '' : tries.at(-1) || '' };
  const lib = got ? [...st.lib, { ...got, at: now, goal: goal[0], tries: tries.length + 1 }].slice(-OS.keep) : st.lib, wishes = wish ? [wish, ...st.wishes].slice(0, 12) : st.wishes;
  if (wish) await Promise.resolve((deps.file || (await import('./_ideas.js')).fileFromPode)(`pode os, ${wish.name}: ${wish.what}`, 'os workshop', now)).catch(() => {});
  if (!deps.state) await pipeline([['SET', K.lib, JSON.stringify(lib)], ['LPUSH', K.log, JSON.stringify(entry)], ['LTRIM', K.log, 0, 39], ['SET', K.wish, JSON.stringify(wishes)], ['INCR', K.n]]);
  return { ran: true, ...entry, source: got?.source, demo: got?.demo, said: res?.said, wish, lib: lib.length, saver: saverOn() };
}
/** what /os/ shows and loads */
export async function readOs() { if (!hasRedis) return { enabled: false, lib: [], log: [], wishes: [] }; const s = await state(); return { enabled: true, lib: s.lib, log: s.log.slice(0, 8).map(({ at, goal, name, ok, learned, tries, checks }) => ({ at, goal, name, ok, learned, tries: tries?.length || 0, checks })), wishes: s.wishes.slice(0, 5), next: PLAN[s.n % PLAN.length][0] }; }
