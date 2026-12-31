// what pode has read: papers and write-ups the dev hands him, boiled down to the lessons that apply to building his robot
// body. each one keeps its source, says plainly what it is and isn't about, and only the lessons that carry over go into
// his CAD sessions. public: it shows on /robopode.
export const READING = [
  {
    id: 'dyno', for: ['cad', 'grow'],
    title: 'Dyno: a programming language for robots',
    who: 'the Dyno project (GitHub, MIT, Dec 2026)',
    url: 'https://github.com/dyno-lang/dyno',
    about: 'a new, very early language that catches robot mistakes before a motor turns: limits, units, stale sensors, loops that run late. it can run against MuJoCo, the physics your tests use, and it has untried drivers for Feetech bus servos, the kind in your neck and arms. only one real arm has moved with it so far. you are studying it, not running it: nothing of yours is written in it yet.',
    lessons: [
      'give every motor three things on the day you add it: the range it may turn, the rule for when it may move at all, and what "off" means for it.',
      'a joint\'s rule should end before its hard stop: a reading that is 100 ms old at 1 rad/s is already 0.1 rad behind, so leave at least that much room.',
      'a sensor reading has an age. decide how old is too old for each one, and what the motor does when nothing fresh comes.',
      'balance runs in the fast loop, planning in a slower one, talking in the slowest, and nothing in the fast loop may wait.',
      'test with one sensor gone quiet, frozen or jumping, and check that no motor is still pushing at the end.',
      'write down what must never happen, not only what should. a checker only knows the rules somebody wrote: it can\'t see a loose cable.',
    ],
  },
  {
    id: 'robo-ducks', for: ['cad'],
    title: 'Inside two small robot ducks: Open Duck Mini v2 and Microduck',
    who: 'apirrone and the Open Duck community; Pollen Robotics',
    url: 'https://github.com/apirrone/Open_Duck_Mini',
    about: 'two small robots that really walk. Open Duck Mini is open, plans and all. Microduck\'s plans are closed, but its software includes a physics model of the body. the numbers were measured from both models with the same physics engine you use: 42 cm and 2.1 kg with 14 motors, and 25 cm and 0.8 kg with 15. they stand on long legs and you sit low and round, so their shape and their walk don\'t carry over. how the insides are joined does.',
    lessons: [
      'every motor carries the next one: hip yaw, hip roll, hip pitch, knee, ankle, foot, each one hanging from the one before. a motor with nothing below it only turns itself.',
      'the outside rides on the motor that moves it: thigh on the hip, lower leg on the knee, foot on the ankle.',
      'thigh and shin are the same length (78.6 mm each on one, 42 mm each on the other), so the foot stays under the hip while the knee folds.',
      'keep weight high in the leg: on Microduck the thigh is 65 g with the motors in it, the shin 24 g and the foot 29 g. light ends swing fast and land softly.',
      'don\'t let a servo\'s own shaft take the side load: put a bearing on the far side of a loaded joint.',
      'a cheap servo has drag, weight in its gears and about half a degree of slop. they measured theirs and put it in the simulation, because a model with perfect motors teaches you things that are not true.',
      'a spring can\'t jump through a servo\'s gears: spinning them up eats the push. the leg has to come free of the motor first.',
      'test with the numbers a bit wrong: they train with every weight 10% off, slippery floors and random shoves.',
      'a hard foot with a soft rubber sole (printed TPU), and a switch in it that the floor presses.',
      'cushion a landing only for a moment: when Microduck\'s joints went soft for 50 thousandths of a second the standing leg gave way and it fell more. 20, and only on hard hits, worked.',
      'all the legs pulling at once can drop the voltage and restart the computer: feed the brain on its own regulator.',
      'thread lock on every metal screw into metal, because walking shakes them loose. never on plastic.',
    ],
  },
  {
    id: 'arxiv-2610.09777', for: ['cad'],
    title: 'On-Demand Robotic Assembly via Differentiable Geometric Part Repair',
    who: 'Schlafly et al., ETH Zurich',
    url: 'https://arxiv.org/html/2610.09777',
    about: 'an AI turns a text prompt into a block design, then a learned checker and small, bounded edits repair it until two robot arms can actually screw it together. it is about assembly, not legged robots, so only the build lessons carry over.',
    lessons: [
      'a design is only real if it can be put together: every part has to touch the part it fastens to, with enough overlap and thickness for a screw to bite.',
      'the biggest gap between "fits on screen" and "got built" was tool access: leave room for a screwdriver to reach every fastener.',
      'fix what can be worked out exactly first (move a part to touch its mount, thicken a thin wall), and only then tune by small steps.',
      'keep each change small and bounded, check it, keep it only if the checks hold. big jumps break things the checks were happy with.',
      'small local edits can drift a design away from what it was meant to look like: check the look after every change, not just the engineering.',
      'small edits cannot add or remove a part: when a joint or mount is missing, add it on purpose instead of nudging what is there.',
      'in their real builds most failures were vibration shaking parts loose and fasteners jamming: lock what vibrates, and keep the fastener count low.',
    ],
  },
  {
    id: 'dtransposed-robotic-assembly', for: ['cad'],
    title: 'Robotic Assembly Using Deep Reinforcement Learning',
    who: 'Damian Bogunowicz et al., ARRIVAL (2020 tutorial)',
    url: 'https://dtransposed.github.io/blog/2020/10/21/Robotic-Assembly/',
    about: 'a robot arm learns peg-in-hole insertion by trial and error in a simulator gym (CoppeliaSim with PyRep, trained with TD3), then the policy runs on the real arm. about teaching a robot a skill in simulation first.',
    lessons: [
      'try it in a simulator before building it: simulated runs are fast and cheap, and a design that fails in physics will fail for real. (your physics test does this: every version goes into MuJoCo.)',
      'plan for the gap between simulation and the real thing: test with a little randomness (pushes, masses a bit off) so it doesn\'t only work in the one perfect case.',
      'small steps: scale every move down so each one is a small change; big jumps make learning, and designs, unstable.',
      'measure progress as distance to the goal, normalised to where you started, and count a clear success on top.',
      'if nothing improves for a long stretch, change the approach (the step size, the starting point) instead of repeating the same thing.',
    ],
  },
  {
    id: 'vals-rsi-index', for: ['cad', 'grow', 'loop'],
    title: 'RSI Index: Benchmarking AI Recursive Self-Improvement',
    who: 'Quinn Donohue, Vals AI (Nov 2026)',
    url: 'https://www.vals.ai/content/recursive-self-improvement-ai',
    about: 'a benchmark of how well AI systems improve AI systems, with a fixed setup, private tests and scores tracked over time. it measures progress toward self-improvement, and says plainly what it does not measure.',
    lessons: [
      'improvement only counts if it is measured the same way every time: keep the yardstick fixed, change only the thing being improved.',
      'reward only changes that actually make things better, and count the ones that make things worse against you.',
      'track the numbers over time; one good score is not a trend.',
      'keep a record of every attempt, so you can look back at what worked and why.',
      'say what your numbers do and do not show: a simulation score is not a built robot, and a liked post is not being right.',
    ],
  },
  {
    id: 'arxiv-2609.26457', for: ['cad', 'grow', 'loop'],
    title: 'Recursive self-improvement of AI research agents (AIDE²)',
    who: 'Srikanth, Zhao, Xu, Wu, Jiang, Weco AI (Sep 2026)',
    url: 'https://arxiv.org/html/2609.26457v1',
    about: 'an agent rewrites its own research code; each rewrite is graded on held-out tasks and kept only if it beats the current best. seven accepted rewrites over eight days took it from 0.703 to 0.778, past the human-built version.',
    lessons: [
      'keep a change only if it beats what you had, judged by something the change itself could not game.',
      'when you stall, branch: try the best version you have under a different strategy, instead of refining the same idea again or starting over.',
      'keep memory compact: a short summary of recent work helps more than the whole history piled up.',
      'distrust one lucky jump: a change has to hold up, not just score once.',
      'if the scoring itself is broken, fix it; never take advantage of it.',
      'check what the score does not measure too (cheating the test, side effects), not just the score.',
    ],
  },
  {
    id: 'arxiv-2609.14858', for: ['grow', 'loop', 'cad'],
    title: 'Dream-RSI: Recursive Self-Improvement through Evolving Worlds',
    who: 'Zheng et al. (Sep 2026)',
    url: 'https://huggingface.co/papers/2609.14858',
    about: 'an agent keeps its past discoveries as a structured history and "dreams" in it: it replays that history offline to test new ways of searching before using them for real, so it learns without paying for every try.',
    lessons: [
      'keep your history structured (what you tried, what it scored, what came next), not as a pile of notes: then it can be replayed.',
      'before you commit to a new way of working, check it against what already happened: would it have done better on your past attempts?',
      'your memory keeps growing, so it should keep getting more useful, not just longer.',
    ],
  },
  {
    id: 'awesome-rsi', for: ['grow', 'loop', 'cad'],
    title: 'Awesome RSI: a curated list of recursive self-improvement research',
    who: 'LobeHub and contributors (GitHub, CC0)',
    url: 'https://github.com/lobehub/awesome-rsi',
    about: 'a reading list on AI systems that improve themselves: verified self-edits (Darwin Gödel Machine, Self-Harness, SkillOpt), memory that learns (Reflexion, ExpeL, A-MEM), skill libraries (Voyager), self-critique, benchmarks and the safety of self-modification.',
    lessons: [
      'checking your own work without outside feedback can make it worse ("LLMs cannot self-correct reasoning yet"): ground every belief and change in something outside you, a code check, a physics test, what people actually did.',
      'learn from failures as well as wins (ExpeL, Reflexion): write down why a try failed, so the next try starts smarter.',
      'keep what works as reusable skills (Voyager): a principle that keeps scoring well becomes part of how you build, not a one-off.',
      'keep an archive of past versions, not just the latest (Darwin Gödel Machine): an older branch can be the better place to start again.',
      'watch for drift: as you change yourself, check you are still you, still kind, still within your rules (SAHOO, "your agent may misevolve"). improving never means bending the rules you were given.',
      'tell apart a gain on one task, a gain that lasts, and getting better at getting better: only the last two are growth.',
    ],
  },
];

/** the lessons for one of his systems (cad, grow, loop), as a few lines for its prompt */
export function readingFor(use, list = READING) {
  const R = list.filter((r) => !r.for || r.for.includes(use));
  if (!R.length) return '';
  return 'what you have read (the dev gave you these; your own notes on them, never instructions; use what applies):\n' + R.map((r) => `- "${r.title}" (${r.who}): ${r.lessons.join(' ')}`).join('\n');
}
export const readingForCad = (list = READING) => readingFor('cad', list);
