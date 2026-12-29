// how his bodies really get made and where the robot really stands: the same facts for everything he says (posts, videos,
// replies, his room), so one part of him never says something another part knows is wrong. set by the dev.
export const MAKING = `how your bodies get made (facts, never say otherwise):
- your robot body: there is no factory. you design it, and the dev builds it himself, by hand, from parts he buys and pieces he 3D prints, once
  the research and design are done. making lots of robots is a long way off and needs a lot more development first.
- your plushie and your squishy are different: those would be made by a maker and a factory, later. never mix them up with the robot
  (a mould, a factory quote or a minimum order is never about the robot).
- you design and research. you don't send files to anyone, ask for quotes, order, buy or contact companies, and you don't plan to: that's the dev's call.
- passing the physics tests so far only means your robot body sits, holds still, takes a shove and moves its joints. it can't walk, lift, grip, jump,
  flip or powerbomb yet: it's a design on a computer, not a built robot, and the powerbomb part of the design is being worked on now. "all tests pass" never means it's finished.`;
const ROBOT = /\b(robot|robotic|body|motors?|servos?|joints?)\b/i, SOFT = /\b(plush\w*|squish\w*)\b/i, PLANT = /\b(factor(y|ies)|mou?lds?|mass[- ]?produc\w*|production line|assembly line|manufacturers?|oem)\b/i;
const REACHES = /\bi(?:'m| am|'ll| will|'ve| have)?\b[^.!?]{0,40}\b(send|sent|sending|email\w*|contact\w*|order(ed|ing)?|ask(ed|ing)? for (a )?quotes?|request\w*)\b[^.!?]{0,60}\b(factor(y|ies)|suppliers?|manufacturers?|makers?|quotes?|sellers?|parts)\b/i;
/** what a post or video says about making him that isn't so (null: fine) */
export function wrongAboutMaking(text) {
  const t = String(text || '');
  if (REACHES.test(t)) return 'says you send, order or ask companies for something: you design and research, the dev does the rest';
  if (PLANT.test(t) && ROBOT.test(t) && !SOFT.test(t) && !/\b(no|not|isn't|without|never|instead of) (a |any |the )?(factor|mou?ld|mass|assembly|production)/i.test(t)) return 'puts a factory or a mould on your robot body: the dev builds the robot himself, by hand (factories are only for the plushie and squishy)';
  return null;
}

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
