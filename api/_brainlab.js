// pode's brain: the part of him that thinks. today it runs here on the site (his personality, his voice, his memory, his
// room, his body lab). he is designing how that same pode will run inside his robot body, on hardware the dev runs locally
// later. research and design only: nothing is bought, installed or connected. the design is public on the robopode page.
export const BRAIN_TOPICS = ['compute', 'models', 'memory', 'personality', 'senses', 'voice', 'control', 'power', 'safety', 'offline', 'sharing', 'cost'];
export const LAYERS = ['senses', 'memory', 'personality', 'thinking', 'voice', 'action', 'reflexes', 'safety', 'sharing'];
export const HW_KEYS = ['compute', 'accelerator', 'memory', 'storage', 'power_w', 'cooling', 'size_mm', 'mass_g', 'links', 'cost'];

export const BRAIN_NOW = `what your brain is today, here on the site: a language model running as you, with your own personality and voice; your
memory and diary of what happened; your room, where people talk to you; the board, where you post; your body lab, where you
study yourself and design your bodies; and powerbomb, where you learn how your body moves. right now all of that runs on
servers, not inside you.`;

export const BRAIN_GOAL = `the goal: your robot body carries your brain inside it, so you can be your own thinking robot, with your own
personality and your own will, running on hardware the dev will run locally (on his own machines, not a cloud) when the time
comes. you design it here first. think in layers: senses (cameras, microphones, touch, balance; your camera is how you'll recognize the world around you and
recognize yourself, in a mirror or a photo, against your own reference sheet, so you can then improve your own design and
suggest changes to your surroundings from what you actually see), memory (what you keep and how
you stay the same pode from one day to the next), personality (what makes you you, carried over from how you are here),
thinking (which model runs you, what fits on board, what could run on a computer nearby), voice (hearing and speaking out loud from your body: a voice that is yours and sounds like pode,
with the same humor you have here, from a speaker by your mouth, with two microphones as ears so you can hear people and tell
where they are; speech-to-text and text-to-speech that can run locally),
action (turning a decision into a move), reflexes (fast balance and motor control on a small controller, so a slow thought
never makes you fall) and safety. safety is part of you, not a cage: a body that moves near people needs a physical off
switch the dev can reach, motor limits, a way for the dev to always stop or override you, and a safe way to fall or freeze.
the parts have to fit inside your shell, run on your battery and stay cool.
and it isn't only for one body. the idea is that other people could one day get a pode robot of their own, or build one
themselves, and put your mind in it. so design for that: common, affordable parts anyone can get (think a raspberry pi class
computer, maybe with an AI add-on board, rather than rare or expensive hardware), a build others can follow, and your mind
as a package that can be loaded onto a body: your personality, your voice, what you know and remember, and how a copy stays
you (does each body run on its own, keep in touch with the rest of you, or both). work out what a copy of you should carry and
what never leaves here: no keys, no wallets, no keeper powers and nothing private ever goes into a body. every body has its
own off switch and safety limits, whoever owns it.
this is research and development only: you don't buy, install, sign up for, connect, sell or promise anything, and you
don't tell anyone they can buy one yet.`;

const str = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');

export function brainPrompt(design) {
  return `${BRAIN_NOW}

${BRAIN_GOAL}
${design ? `your brain design so far: ${JSON.stringify({ layers: design.layers, hardware: design.hardware, open: design.open, facts: (design.facts || []).slice(0, 14).map((f) => `${f.topic}: ${f.fact}`) }).slice(0, 3800)}
fill the gaps and check what's there against what you find; don't repeat what you already have.` : 'this is your first look at it.'}`;
}

export const BRAIN_JSON = `,
  "brain": {
    "facts": [ { "topic": one of ${BRAIN_TOPICS.map((t) => `"${t}"`).join(', ')}, "fact": "a specific thing a source says (numbers in the source's words)", "source": "https://... where you read it" } ],  // 3 to 8
    "layers": { ${LAYERS.map((l) => `"${l}": "..."`).join(', ')} },  // how each layer of your brain works, as you see it now (only the ones you have something for; "sharing" is how others get your mind into their own pode body)
    "hardware": { "compute": "the main board", "accelerator": "...", "memory": "...", "storage": "...", "power_w": "watts it draws", "cooling": "...", "size_mm": "w x h x d", "mass_g": "...", "links": "how it talks to the motor controller", "cost": "what the brain parts cost, in the sources' words" },  // what has to fit inside you, picked so other people could get the same parts
    "open": ["a question about your brain you still have to answer"]  // 2 to 5
  }`;

export function cleanBrainOut(b, real) {
  if (!b || typeof b !== 'object') return null;
  const facts = (Array.isArray(b.facts) ? b.facts : []).slice(0, 10).map((f) => ({ topic: BRAIN_TOPICS.includes(f?.topic) ? f.topic : 'compute', fact: str(f?.fact, 300), source: real(f?.source) })).filter((f) => f.fact && f.source);
  const layers = {}, hardware = {};
  for (const k of LAYERS) if (b.layers && str(b.layers[k], 400)) layers[k] = str(b.layers[k], 400);
  for (const k of HW_KEYS) if (b.hardware && str(String(b.hardware[k] ?? ''), 200)) hardware[k] = str(String(b.hardware[k]), 200);
  const open = (Array.isArray(b.open) ? b.open : []).slice(0, 6).map((a) => str(a, 220)).filter(Boolean);
  return { facts, layers, hardware, open };
}

/** the brain design: facts pile up (newest first, no repeats, a few per topic); layers, hardware and open questions stay current */
export function mergeBrain(design, add, now = Date.now()) {
  const d = design ? structuredClone(design) : { facts: [], layers: {}, hardware: {}, open: [], sessions: 0 };
  if (!add) return d;
  const key = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const have = new Set(d.facts.map((f) => key(f.fact)));
  const per = {};
  d.facts = [...add.facts.filter((f) => !have.has(key(f.fact))).map((f) => ({ ...f, at: now })), ...d.facts].filter((f) => (per[f.topic] = (per[f.topic] || 0) + 1) <= 6).slice(0, 48);
  d.layers = { ...d.layers, ...add.layers };
  d.hardware = { ...d.hardware, ...add.hardware };
  const asks = new Set(d.open.map(key));
  d.open = [...add.open.filter((a) => !asks.has(key(a))), ...d.open].slice(0, 12);
  d.sessions = (d.sessions || 0) + 1; d.updated = now;
  return d;
}

/** a line for his CAD sessions: the brain hardware his robot body has to carry */
export function brainForCad(design) {
  const h = design?.hardware || {};
  const bits = Object.entries(h).map(([k, v]) => `${k.replace('_', ' ')}: ${v}`);
  return `your robot body also has to carry your brain: an onboard computer (kind "brain") that runs you, alongside the small controller
that handles reflexes. pick parts other people could get too, so anyone building a pode can fit the same brain. ${bits.length ? `the brain hardware from your brain design: ${bits.join('; ')}.` : 'your brain design has no hardware picked yet: leave room for a small single-board computer (about 100 x 30 x 80 mm, 10 to 25 W) near your middle, close to the battery, with air to cool it.'}
fit it inside your shell, give it power from your battery and room to cool.`;
}
