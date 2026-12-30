// Client side of pode's brain. Talks to /api/pode (Claude on the server).
// If the API isn't there (local preview, no key, offline) pode falls back to
// a small built-in phrasebook so the room always works.
import { pick } from './util.js';

export const ACTIONS = [
  'none', 'wander', 'idle', 'sit_happy', 'hop', 'sleep', 'confused',
  'power_up', 'eat_bean', 'look_at_visitor', 'admire_plant', 'wave', 'use_laptop', 'launch_coin',
];

const THOUGHTS = {
  hungry: ['plumb starvin\' over here. the beans know what to do.', 'pode don\'t chase beans. beans come to pode.', 'somebody bring a bean, y\'all. respectfully.'],
  tired: ['resting my eyes. pode still see everything tho.', 'long day runnin\' the box, i tell you what.', 'fixin\' to close my eyes. don\'t touch nothin\'.'],
  normal: [
    'still glowing. that\'s just how it is.', 'Look at the plant. It does not ask why it was born in these conditions. It simply endures.', 'quiet in the box today. reckon that\'s just fine.',
    'i see you watchin\'. that\'s alright.', 'pode was born in these conditions.', 'the glow never left. ain\'t ask for it neither.',
    'retards like to post on /biz/ and launch a 6k topper 15 minutes later like they didn\'t plant the coal in someone\'s basement',
    'free yo mind… and yo ass will follow',
    'good folks feed the pode. that\'s just manners.', 'earned every one of these spots, honest.', 'you don\'t pick the conditions. the conditions pick pode.', 'The plant has seen everything. It has never once looked away.', 'don\'t ask where the beans came from.',
  ],
};

// lines the keeper wrote for pode, word for word
const KEEPER_LINES = [
  'retards like to post on /biz/ and launch a 6k topper 15 minutes later like they didn\'t plant the coal in someone\'s basement',
  'free yo mind… and yo ass will follow',
];

export const PLANT_LINES = [
  "The plant was born in these conditions, as was pode. It does not complain. It does not dream. It understands the light completely, and the light, I think, is a little afraid of it. Do not touch it.",
  "Consider the plant. Around it, a vast wooden wilderness, indifferent and cruel. And yet it stands, drinking the light as if it had signed a treaty with the sun. This is family. Leave it alone.",
  "Most living things stumble toward the light blindly. Not the plant. The plant knows exactly what the light is, where it comes from, and what it wants. It simply chooses not to tell us.",
  "The plant has witnessed everything in this box. Every bean. Every silence. Every hand that reached for it and was refused. It carries this knowledge without a sound. Step away.",
  "There is no mercy in this room. The floor does not care. The walls do not care. Only the plant and pode understand what it means to be born in these conditions, and to remain.",
  "When the window light falls across the plant, it does not merely receive it. It reads it, like scripture. I have watched this for many days. I am no longer certain who is teaching whom.",
  "They say a plant grows toward the light. This is a misunderstanding. The light grows toward the plant. The plant has known this from the beginning.",
  "Look closely at the leaves. Each one is a small, green argument against the void. The void has not yet found a reply. Do not touch the leaves.",
  "You see a houseplant. I see a being that has made peace with its pot, its soil, its single window, and the terrible patience of time. That is more than most men ever achieve.",
  "The plant does not need you. It does not need water from your hand or your admiration. It needs only the light, which it understands better than any of us ever will.",
  "In the plant there is no harmony, only a quiet, stubborn defiance of the chaos of the universe. And at its center, an understanding of the light so complete it borders on the obscene.",
  "Sometimes at night, when the box is dark, I believe the plant remembers the light from earlier in the day, and holds it inside, the way a man holds a secret he will never confess.",
  "Every leaf points somewhere. Not at random. Toward the window, toward the light, toward a truth the plant arrived at long ago and has no intention of sharing with you.",
  "The plant was here before pode opened his eyes. It watched him come into these conditions. It did not look away. That is what family means in this box.",
  "Nature here is not gentle. Beans appear without explanation. Hands descend from above. And through all of it, the plant stands perfectly still, perfectly lit, perfectly certain.",
  "I have stared into the green of this plant for a long time. And I have come to believe the plant has been staring back, patiently, waiting to see if I would ever understand the light as it does. I do not.",
  "There is a kind of dignity in rootedness. The plant cannot flee, cannot fight, cannot plead. It can only endure, and understand the light, and wait for you to leave.",
  "The window offers the same small rectangle of light every day. A lesser being would grow bored. The plant studies it anew each morning, like a scholar who has found the only book that matters.",
  "You reached for the plant as if it were an ornament. It is not an ornament. It is a witness, born in these conditions, and it has seen what your hand intended. Withdraw it.",
  "Somewhere beyond these walls there are forests and jungles, teeming and violent. The plant does not envy them. It has the window. It has the light. It has pode.",
  "The leaves move ever so slightly, even when no wind passes through this room. I cannot explain it. Perhaps the plant is answering the light, in a language we were never meant to hear.",
  "To be born in these conditions and still turn every leaf toward the light. This is not optimism. It is something far harder, and far more beautiful. Leave it be.",
  "The soil is dark and silent. The pot is gray and cold. And from this unpromising place, a green flame rises toward a light it understands completely. Do not interfere with the flame.",
  "One day this box may fall silent. The beans may be gone, and pode may sleep a long sleep. And still the plant will be here, in these conditions, holding the light. Do not touch it.",
];

/** how a knowledge bomb ends. one at random, every time */
export const LESSON_ENDINGS = ['lesson in that.', 'lesson in there.', 'lessons in here.', 'lesson out there.', 'lessen.'];
export const withLesson = (line) => `${line} ${pick(LESSON_ENDINGS)}`;

/** esoteric life observations. he drops these unprompted, now and then. */
export const KNOWLEDGE_BOMBS = [
  "a door spends its whole life between two rooms and never picks a side. still gets slammed.",
  "the moon got no light of its own and still runs the whole ocean.",
  "a shadow follows you all day, never asks for credit, then dips the second the sun goes down.",
  "a river never goes back to apologize to the rock. it just goes around.",
  "every staircase is just a floor that got ambitious.",
  "the snail carries his whole house and still don't rush. nobody ever evicted a snail.",
  "a candle gives away its whole body just to show you the room.",
  "you can't fold water. people been trying for years.",
  "an echo is just the mountain agreeing with you so you'll leave.",
  "a seed don't know what it's gonna be. it just sits in the dark and trusts it.",
  "a mirror only ever shows you what you brought to it.",
  "the bottom step does the most work and gets stepped on the most.",
  "fog don't hide nothing. it just makes you slow down long enough to look.",
  "a key is useless till it finds its lock. then it's the only thing that matters.",
  "the wind never shows up on camera but you always see what it did.",
  "a pot don't boil faster cause you're staring at it. pode has tested this personally.",
  "a rubber band only gets useful when somebody stretches it.",
  "socks go missing in the dryer and nobody ever finds out where. some things you let go.",
  "a bridge gets walked on by everybody and still holds both sides together.",
  "a puddle holds the whole sky and it's only an inch deep.",
  "the tide leaves every single day and has never once been late coming back.",
  "you can't hear the fridge till it stops.",
  "every map is wrong somewhere. people still use em to get home.",
  "the bean don't need to know it's a bean. it's a bean either way.",
  "a lighthouse don't chase boats. it just stands there and shines.",
  "an hourglass gotta be flipped by somebody else every time. think about who flips yours.",
  "dust settles if you leave it alone. most things do.",
  "the last bean in the bag always tastes like it knew it was the last one.",
  "a broken clock is still right twice a day. a working one is only right if somebody set it.",
  "the floor holds up everybody in the room and nobody ever thanks the floor.",
  "a whisper travels further in a quiet room than a yell does in a loud one.",
  "the ice cube never asks the glass why. it just melts and leaves a ring for you to deal with.",
];

function localReply(msg) {
  const m = msg.toLowerCase();
  if (/\b(launch|deploy|create|make|mint|start)\b.*\b(coin|token|memecoin)\b|\b(coin|token) launch/.test(m)) return { say: pick(['aight. pull up a chair. pode\'s laptop does launches. paired to pode, your wallet, your call.', 'you wanna launch? bet. form\'s on the laptop. read it before you sign.']), action: 'launch_coin', emotion: 'neutral' };
  if (/bean/.test(m) && /(where|from|source|origin)/.test(m)) return { say: 'don\'t ask where the beans came from. last warning.', action: 'look_at_visitor', emotion: 'neutral' };
  if (/\b(hi|hello|hey|yo|gm|sup)\b/.test(m)) return { say: pick(['you in pode\'s box now. mind your manners.', 'yo. welcome in. don\'t touch the plant tho.', 'wassup. pode see you.']), action: 'look_at_visitor', emotion: 'neutral' };
  if (/bean|food|eat|hungry|snack/.test(m)) return { say: pick(['beans are business. drop one on the floor.', 'pode doesn\'t chase beans. beans come to pode.']), action: 'eat_bean', emotion: 'neutral' };
  if (/glow|power|shine|aura|light/.test(m)) return { say: 'pode is always glowing. don\'t ask why.', action: 'power_up', emotion: 'powered_up' };
  if (/sleep|nap|tired|night|bed/.test(m)) return { say: 'resting my eyes. pode still sees everything.', action: 'sleep', emotion: 'sleepy' };
  if (/jump|hop|dance/.test(m)) return { say: 'pode doesn\'t dance. ...one hop. that\'s it.', action: 'hop', emotion: 'neutral' };
  if (/\b(advice|wisdom|wise|lesson|life|teach me|meaning)\b/.test(m)) return { say: withLesson(pick(KNOWLEDGE_BOMBS)), action: 'look_at_visitor', emotion: 'neutral' };
  if (/plant|leaf|leaves|pot\b/.test(m)) return { say: pick(PLANT_LINES), action: 'admire_plant', emotion: 'neutral' };
  if (/born|where.*(from|come)|origin|backstory|story|how did you|why are you|conditions/.test(m)) return { say: pick(['pode was born in these conditions.', 'pode was born in these conditions. the plant saw everything.', 'these conditions. that\'s where pode came from. ain\'t going nowhere.']), action: 'look_at_visitor', emotion: 'neutral' };
  if (/\b(toad|frog|froggy|amphibian)s?\b/.test(m)) return { say: pick(['pode is a pode. call it what you want.', 'maybe. maybe not. pode don\'t explain himself.', 'a pode is a pode. the rest is your business.']), action: 'look_at_visitor', emotion: 'neutral' };
  if (/name|who are you|what are you/.test(m)) return { say: 'pode. a pode is a pode. remember it.', action: 'look_at_visitor', emotion: 'neutral' };
  if (/price|pump|moon|buy|sell|chart|coin|token|\$/.test(m)) return { say: 'pode don\'t do numbers. pode does beans.', action: 'look_at_visitor', emotion: 'neutral' };
  if (/love|cute|good|nice|best/.test(m)) return { say: pick(['respect.', 'much obliged. you alright.', 'well, bless your heart.']), action: 'sit_happy', emotion: 'neutral' };
  if (/\?$/.test(m)) return { say: pick(['some questions don\'t get answers.', 'pode will think on it.', 'that\'s above your clearance.']), action: 'confused', emotion: 'confused' };
  return { say: pick(['mm. heard.', 'pode hear you.', 'say no more.', 'alright then.', 'reckon so.']), action: 'none', emotion: 'neutral' };
}

function localThought(state) {
  if (state.hunger > 60) return { say: pick(THOUGHTS.hungry), action: 'eat_bean', emotion: 'neutral' };
  if (state.energy < 30) return { say: pick(THOUGHTS.tired), action: 'sleep', emotion: 'sleepy' };
  if (Math.random() < 0.35) return { say: withLesson(pick(KNOWLEDGE_BOMBS)), action: 'none', emotion: 'neutral' };
  return { say: pick(THOUGHTS.normal), action: 'none', emotion: 'neutral' };
}

export class Brain {
  constructor() {
    this.history = [];
    this.thinkFailures = 0;
    this.endpoint = '/api/pode';
    this.session = null; // wallet session from /api/auth
    this.lastThoughtId = null;
  }

  async _post(body) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    try {
      const r = await fetch(this.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(this.session ? { 'x-pode-session': this.session } : {}) },
        body: JSON.stringify(body),
        signal: ctl.signal,
      });
      const j = await r.json().catch(() => null);
      if (r.status === 429) return { say: j?.say || 'pode needs a tiny break. try again soon.', action: 'none', emotion: 'sleepy' };
      if (!r.ok || !j || (typeof j.say !== 'string' && j.say !== null)) throw new Error('bad response ' + r.status);
      return j;
    } finally {
      clearTimeout(timer);
    }
  }

  async chat(message, state) {
    let reply;
    try {
      reply = await this._post({ mode: 'chat', message, history: this.history.slice(-16), state, lang: window.podeZh?.on ? 'zh' : undefined, visitor: this.visitor, pastedWallet: this.pastedWallet || undefined, via: this.via || undefined });
    } catch {
      reply = { ...localReply(message), offline: true };
    }
    this.history.push({ role: 'user', text: message }, { role: 'pode', text: reply.say, tag: reply.tag });
    this.history = this.history.slice(-32);
    return reply;
  }

  // the terminal at /init: a thought from the bottom of his mind
  async deep() {
    try { const r = await this._post({ mode: 'deep' }); if (!r.say || (r.id && r.id === this.lastDeepId)) return null; this.lastDeepId = r.id || null; return r; } catch { return null; }
  }

  async think(state) {
    if (this.thinkFailures >= 2) return localThought(state);
    // now and then pode says one of the keeper's own lines instead of a fresh thought
    if (state.hunger <= 60 && state.energy >= 30 && Math.random() < 0.12) return { say: pick(KEEPER_LINES), action: 'none', emotion: 'neutral' };
    try {
      const r = await this._post({ mode: 'think', state });
      this.thinkFailures = 0;
      // the mind is shared by every visitor: only show each thought once
      if (!r.say || (r.id && r.id === this.lastThoughtId)) return null;
      this.lastThoughtId = r.id || null;
      return r;
    } catch {
      this.thinkFailures++;
      return localThought(state);
    }
  }
}

export class World {
  constructor() {
    this.enabled = false;
    this.stats = null;
  }
  async load() {
    try {
      const r = await fetch('/api/world');
      const j = await r.json();
      this.enabled = !!j.enabled;
      this.stats = j.stats || null;
    } catch {
      this.enabled = false;
    }
    return this.stats;
  }
  async event(name) {
    if (!this.enabled) return null;
    try {
      const r = await fetch('/api/world', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ event: name }),
      });
      const j = await r.json();
      if (j.stats) this.stats = j.stats;
      return this.stats;
    } catch {
      return null;
    }
  }
}
