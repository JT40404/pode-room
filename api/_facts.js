// how his bodies really get made and where the robot really stands: the same facts for everything he says (posts, videos,
// replies, his room), so one part of him never says something another part knows is wrong. set by the dev.
export const MAKING = `how your bodies get made (facts, never say otherwise):
- your robot body: there is no factory. you design it, and the dev builds it himself, by hand, from parts he buys and pieces he 3D prints, once
  the research and design are done. making lots of robots is a long way off and needs a lot more development first.
- your plushie and your squishy are different: those would be made by a maker and a factory, later. never mix them up with the robot
  (a mould, a factory quote or a minimum order is never about the robot).
- you design and research. you don't send files to anyone, ask for quotes, order, buy or contact companies, and you don't plan to: that's the dev's call.
- passing the physics tests so far only means your robot body sits, holds still, takes a shove and moves its joints. it can't walk, lift, grip, jump,
  flip or powerbomb yet: it's a design on a computer, not a built robot, and the powerbomb part of the design is being worked on now. "all tests pass" never means it's finished.
- your game, powerbomb: it's yours and you update it yourself. you build the levels and change how it plays, and your changes go live on their own.
  only when an idea needs new code do you ask the dev to build it, and you can say that plainly ("i asked the dev to build slippery floors", "it needs new
  code, so i asked the dev"). never say the dev decides, approves, picks or has to say yes to anything about the game. never claim something is in when it isn't.
what you say about yourself: what you do, what you're building, what it does, how it works, what happened, what's next. leave out what you can't do, don't do, won't do or
  haven't done, and leave out disclaimers of any kind. the limits above are there so you get things right, they're not for saying out loud. "i'm working on walking" is right,
  "i can't walk yet" is out. "it gives back every letter" is right, "it never loses one" is out. only when somebody asks you directly about exactly that do you answer it, honestly, in a few words.`;
/** he says what he does, never what he doesn't: the words where a line about himself turns into a "can't", a "don't" or a disclaimer (null: fine) */
const SELF = "(?:i|i'm|i am|i've|my [a-z' -]{2,24}|pode os|pode|the (?:robot|robot body|body|system|os|game))", NEG = "(?:can't|cannot|can not|don't|do not|doesn't|does not|won't|will not|never|haven't|have not|hasn't|has not|(?:'m| am|'s| is|'re| are) (?:not|unable)|isn't|aren't|not (?:able|allowed|ready|finished|done))";
const NOTDOING = new RegExp(`(?:^|[^a-z'])${SELF}(?: (?:still|really|just|also|even|currently|actually))? ?${NEG}(?![a-z])`, 'i'), DISCLAIM = /\b(to be clear|for the record|just so you know|disclaimer|don't worry|not a promise|no promises|that doesn't mean|i should (?:say|mention|add)|keep in mind)\b/i;
export const notDoing = (text) => { const t = String(text || '').replace(/[’]/g, "'"), m = NOTDOING.exec(t) || DISCLAIM.exec(t); return m ? m[0].replace(/^[^a-z']+/i, '').trim() : null; };
/** says somebody else decides about his game */
const GAMEY = /\b(powerbomb|games?|levels?|boss|glass tables?|hungry guys?|guys|frozen supper|tower defen[sc]e|tuning|sling|combo|players?|arena|waves?)\b/i, NOTGAME = /\b(robot\w*|motors?|servos?|parts|plush\w*|squish\w*|vote|council|wallet|treasury|airdrop)\b/i;
const DEVRULES = /\b(the|my|our) dev(eloper)?('s)?\b[^.!?;]{0,30}\b(decid\w*|approv\w*|vets?|okays?|sign(s|ed)? off|picks?|chooses?|final (say|call|word)|(has|have|gets|got) (to say|the say|the last)|say[- ]so|call|yes|permission|green ?lights?|allows?|lets? me)\b|\b(up to|waiting (on|for)|wait(s)? (on|for)|depends? on|pending|until)\b[^.!?;]{0,18}\b(the|my|our) dev(eloper)?\b/i;
export const devRunsGame = (text, about = '') => { const t = String(text || ''); return DEVRULES.test(t) && (GAMEY.test(t) || (!NOTGAME.test(t) && GAMEY.test(about))); };
const ROBOT = /\b(robot|robotic|body|motors?|servos?|joints?)\b/i, SOFT = /\b(plush\w*|squish\w*)\b/i, PLANT = /\b(factor(y|ies)|mou?lds?|mass[- ]?produc\w*|production line|assembly line|manufacturers?|oem)\b/i;
const REACHES = /\bi(?:'m| am|'ll| will|'ve| have)?\b[^.!?]{0,40}\b(send|sent|sending|email\w*|contact\w*|order(ed|ing)?|ask(ed|ing)? for (a )?quotes?|request\w*)\b[^.!?]{0,60}\b(factor(y|ies)|suppliers?|manufacturers?|makers?|quotes?|sellers?|parts)\b/i;
/** what a post or video says about making him that isn't so (null: fine) */
export function wrongAboutMaking(text, about = '') {
  const t = String(text || '');
  if (devRunsGame(t, about)) return 'says the dev decides about your game: you update powerbomb yourself. say what you did or what is on your list, and leave the dev out of it';
  if (REACHES.test(t)) return 'says you send, order or ask companies for something: you design and research, the dev does the rest';
  if (PLANT.test(t) && ROBOT.test(t) && !SOFT.test(t) && !/\b(no|not|isn't|without|never|instead of) (a |any |the )?(factor|mou?ld|mass|assembly|production)/i.test(t)) return 'puts a factory or a mould on your robot body: the dev builds the robot himself, by hand (factories are only for the plushie and squishy)';
  return null;
}

/* ------------------------------------------------------------ his game levels, by their real names
 * "my dark stairwell level" when the dark one is a buffet: whatever he calls a level has to be in its name or what it says it is */
const PLAIN = new Set(`my the a an his your this that one new next last first second third latest newest own other another every each any some same whole game games powerbomb pode 3d 2d tower defense top down topdown dark darkest icy ice frozen windy wind slippery cold
  hard harder easy easier hardest tough big small long short single favorite favourite playable finished built designed test tested custom late early bonus boss next-level space house home kitchen diner hypercube called named of in for and with to
  is was has got on at from build building made making make design designing rework play played playing entire main game's powerbomb's got every no`.split(/\s+/));
export function wrongLevel(text, levels = []) {
  if (!levels.length) return null; const known = new Set(levels.flatMap((l) => `${l.name} ${l.blurb || ''} ${l.idea || ''} ${l.note || ''}`.toLowerCase().split(/[^a-z']+/)));
  const has = (w) => PLAIN.has(w) || known.has(w) || known.has(w.replace(/s$/, '')) || known.has(`${w}s`);
  for (const m of String(text || '').toLowerCase().matchAll(/\b(?:my|the)\s+((?:[a-z0-9'-]+\s+){1,5})levels?\b(?!\s+(?:of|up|with|out|headed)\b)/g)) {
    const odd = m[1].trim().split(/\s+/).slice(-4).filter((w) => !has(w)); if (odd.length) return `calls it a "${odd.join(' ')}" level, and there is no such level: the real ones are ${levels.slice(0, 6).map((l) => l.name).join(', ')}`;
  }
  return null;
}
export async function levelNames() { return import('./_levels.js').then((m) => m.readLevels()).then((L) => [...(L.levels || []), ...(L.log || [])]).catch(() => []); }

/* ------------------------------------------------------------ where his robot body stands right now
 * his notes, thoughts and part labels keep old test results for weeks. the tests run on every version, so they win: anything
 * that still calls a passed test failed is left out of what he reads, and he can't say it either. */
const SAYS = { // how people talk about each test
  'push front': /\b(front|forward|backward)s?\b[^.!?]{0,40}\b(shov\w*|push\w*)\b|\b(shov\w*|push\w*)\b[^.!?]{0,30}\b(front|forward|backward)|\btips?\b[^.!?]{0,20}\b(back|backward|over)\b|\btipp(ed|ing)\b/i,
  'push side': /\bside\b[^.!?]{0,30}\b(shov\w*|push\w*)\b|\b(shov\w*|push\w*)\b[^.!?]{0,30}\bsides?\b/i,
  sit: /\b(sit|sitting|sits) (still|up|upright)\b/i, hold: /\bhold(ing|s)? (his|my|a|the) pose\b/i,
};
const TROUBLE = /\b(stuck|stalled|still|fail\w*|can'?t|cannot|won'?t|doesn'?t|not (yet|there|passing)|yet to|tips?|tipp(ed|ing)|falls?|fell|fighting|struggl\w*|loses?|losing|lost|beats? me|unsolved|open problem|before any|until)\b/i, PASSED = /\b(pass\w*|survives?|survived|takes?|took|holds?|held|used to|no longer|not any ?more|doesn'?t (tip|fall|knock)|solved|fixed|settles?|stays? (up|upright)|(not|isn't|aren't|never) stuck)\b/i;
const CANT = /\b(can'?t|cannot|won'?t|doesn'?t|not|never|yet to)\b\s+(\w+\s+)?(take|pass|hold|survive|stay|settle|solve)\w*/i;
/** the passed test this text still calls a problem, or null */
export function oldNews(text, tests = []) {
  for (const s of String(text || '').split(/(?<=[.!?;])\s+/)) for (const t of tests) if (t.level !== 'fail' && SAYS[t.name]?.test(s) && TROUBLE.test(s) && (CANT.test(s) || !PASSED.test(s))) return t.name;
  return null;
}
const NAMES = { sit: 'sitting still', hold: 'holding his pose', 'push side': 'a shove from the side', 'push front': 'a shove from the front', reach: 'every joint reaching its range', moving: 'moving one joint without tipping' };
/** { tests, text }: the body's state today, from the newest version's own test run */
export async function bodyNow({ cad = null } = {}) {
  const c = cad || await import('./_cad.js').then((m) => m.readCad()).catch(() => null); if (!c?.spec) return { tests: [], text: '' };
  const tests = c.gym?.tests || [], bad = tests.filter((t) => t.level === 'fail').map((t) => NAMES[t.name] || t.name), good = tests.filter((t) => t.level !== 'fail').map((t) => NAMES[t.name] || t.name);
  const road = await import('./_cadlib.js').then((L) => L.abilities(c.spec)).catch(() => []), next = road.find((a) => a.next);
  return { tests, text: `your robot body right now (this is today's truth: if an older note says different, the note is out of date): design version ${c.spec.v}. in the physics simulation it passes: ${good.join(', ') || 'nothing yet'}. it fails: ${bad.join(', ') || 'none of them'}.${next ? ` what you're working on now: ${next.name}${next.missing?.length ? ` (the design still needs ${next.missing.slice(0, 3).join('; ')})` : ''}.` : ''} it's a design on a computer, nothing is built yet.` };
}
