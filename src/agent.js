// pode's autonomous behaviour.
// Needs (energy, hunger, boredom, social) drift over time; when an activity
// finishes pode scores every activity against his needs and picks one.
// Activities are generators, so multi-step behaviour reads top to bottom.
import * as THREE from 'three';
import { rand, pick, clamp, weightedPick } from './util.js';
import { PLANT_LINES } from './brain.js';
import { landHeight } from './outside.js';
const GROUND_Y = -0.31, FLOOR_EDGE_Z = 2.5;
const dec = (x) => decodeURIComponent(escape(atob(x)));

const LABELS = {
  idle: 'vibing', wander: 'wandering around', sit_happy: 'feeling happy', hop: 'hopping',
  sleep: 'napping', confused: 'confused', power_up: 'POWERED UP', eat_bean: 'going for a bean',
  look_at_visitor: 'looking at you', stare: 'watching you', admire_plant: 'admiring the plant',
  wave: 'waving', talk: 'talking', wake: 'waking up', poked: 'giggling',
  protect_plant: 'protecting the plant', guard_plant: 'guarding the plant', notice: 'noticing something',
  reset_b: dec('R09JTkcgVEhST1VHSCBUSEUgVEFCTEU='),
  use_laptop: 'on the laptop',
  help_desk: 'at the help desk',
  go_out: 'out in pode abode',
  test: 'testing something in his lab',
};

export class Agent {
  constructor({ pode, room, ui, camera, sound, world, podeWorld }) {
    Object.assign(this, { pode, room, ui, camera, sound, world, podeWorld });
    this.outside = false; // out on the land of his world, away from his room
    this.needs = { energy: 85, hunger: 35, boredom: 20, social: 0 };
    this.task = null;
    this.pending = null; // { name, opts } interrupts current task on next frame
    this.suggested = null; // brain's suggestion for the next pick
    this.last = null;
    this.dt = 0;
    this.pokes = [];
    this.activity = 'idle';
    this.chainLevel = 'calm'; // how busy pode's token is on solana
    this.chainOn = false; // set once the on-chain side is configured
  }

  /* ------------------------------------------------------------ plumbing */

  start(name, opts) {
    if (!ACTIVITIES[name]) name = 'idle';
    this.pending = { name, opts };
  }

  _begin(name, opts) {
    if (this.task) this.task.gen.return();
    this.activity = name;
    this.last = name;
    this.ui.setStatus(LABELS[name] || name);
    this.task = { name, gen: ACTIVITIES[name](this, opts || {}) };
  }

  /** the visitor did something (mouse, click, typing) */
  onInput() { this.lastInput = performance.now(); }

  /** his eyes keep drifting back to you: on for a few seconds, off for a few, at random */
  _watch(dt) {
    this.watchT = (this.watchT ?? 2) - dt;
    if (this.watchT <= 0) {
      this.watching = !this.watching;
      this.watchT = this.watching ? rand(3, 8) : rand(1.5, 4.5);
    }
    const busy = ['sleep', 'help_desk', 'use_laptop', 'reset_b'].includes(this.activity);
    this.pode.watchTarget = this.watching && !busy ? (this.cursorTarget || this.camera.position) : null;
  }

  update(dt) {
    this.dt = dt;
    this._needs(dt);
    this._watch(dt);
    if (this.pending) {
      const p = this.pending;
      this.pending = null;
      this._begin(p.name, p.opts);
    }
    if (!this.task) this._begin(this._choose());
    const r = this.task.gen.next();
    if (r.done) this.task = null;
    if (this.activity !== 'reset_b' && !this.outside) this.room.resolveCollision(this.pode.position);
  }

  _needs(dt) {
    const n = this.needs;
    const sleeping = this.activity === 'sleep';
    n.energy = clamp(n.energy + (sleeping ? 4 : this.pode.walking ? -0.45 : -0.18) * dt, 0, 100);
    n.hunger = clamp(n.hunger + (sleeping ? 0.15 : 0.45) * dt, 0, 100);
    n.boredom = clamp(n.boredom + 0.6 * dt, 0, 100);
    n.social = clamp(n.social - 1.2 * dt, 0, 100);
  }

  _choose() {
    if (this.helpDesk) return 'help_desk';
    if (this.lab && !this._tested && this.needs.energy > 25) { this._tested = true; return 'test'; } // the first thing you see him do
    const n = this.needs;
    const beans = this.room.beans.some((b) => b.landed && !b.claimed);
    const scores = {
      idle: 0.7,
      wander: 0.6 + n.boredom / 60,
      sit_happy: 0.15 + n.social / 80,
      hop: 0.07 + n.social / 200, // pode doesn't dance (much)
      sleep: n.energy < 22 ? 6 : n.energy < 45 ? 0.5 : 0,
      confused: 0.12,
      power_up: 0.22 + (n.hunger < 25 ? 0.3 : 0),
      eat_bean: beans ? (n.hunger > 55 ? 4 : n.hunger > 35 ? 0.6 : 0.05) : 0,
      look_at_visitor: 0.2 + n.social / 40,
      admire_plant: 0.22,
      stare: 0.35,
      // his lab: what he does most when nothing else is going on
      test: this.lab ? 1.7 + n.boredom / 50 : 0,
      // he owns the place: now and then he walks out to something he built and spends a while there
      go_out: (this.podeWorld?.data?.places || []).length ? 0.18 + n.boredom / 120 : 0,
    };
    // the quieter you are, the more he watches you
    const quiet = (performance.now() - (this.lastInput ?? performance.now())) / 1000;
    if (quiet > 20) scores.stare += Math.min(3, (quiet - 20) / 15);
    // a busy pond on solana makes pode excitable
    const buzz = { calm: 0, lively: 0.15, busy: 0.4, frenzy: 0.9 }[this.chainLevel] || 0;
    scores.power_up += buzz;
    scores.hop += buzz * 0.6;
    scores.sleep *= 1 - buzz * 0.5;
    scores.use_laptop = 0.14 + buzz * 0.5; // checks on things now and then, more when the pond is busy
    if (this.suggested && scores[this.suggested] !== undefined) scores[this.suggested] += 3;
    this.suggested = null;
    if (this.last && scores[this.last] !== undefined) scores[this.last] *= 0.25;
    return weightedPick(Object.entries(scores));
  }

  snapshot() {
    const n = this.needs;
    return {
      activity: this.activity,
      energy: Math.round(n.energy),
      hunger: Math.round(n.hunger),
      beansOnFloor: this.room.beans.length,
      localHour: new Date().getHours(),
    };
  }

  /* ------------------------------------------------------------ helpers */

  *wait(sec) {
    let t = 0;
    while (t < sec) { t += this.dt; yield; }
  }
  *walk(target, speed) {
    // route around the glass table when it's standing
    const points = this.room.planPath(this.pode.position, target);
    let guard = 0;
    for (const p of points) {
      while (!this.pode.walkTo(p, this.dt, speed)) {
        guard += this.dt;
        if (guard > 14) break;
        yield;
      }
    }
    this.pode.stopWalk();
  }
  *turn(angle) {
    let guard = 0;
    while (!this.pode.turnTo(angle, this.dt) && (guard += this.dt) < 2) yield;
  }
  /** a slow, deliberate turn */
  *turnSlow(angle, rate = 1.5) {
    let guard = 0;
    while (!this.pode.turnTo(angle, this.dt, rate) && (guard += this.dt) < 5) yield;
  }
  *faceVisitor() {
    yield* this.turn(this.pode.angleTo(this.camera.position));
  }
  *jump(height = 0.32, dur = 0.42) {
    let t = 0;
    while (t < dur) {
      t += this.dt;
      this.pode.s.jump = Math.sin(Math.PI * Math.min(1, t / dur)) * height;
      yield;
    }
    this.pode.s.jump = 0;
    this.pode.jiggle();
  }

  /* ------------------------------------------------------------ events from the world */

  onPoke() {
    const now = performance.now();
    this.pokes = this.pokes.filter((t) => now - t < 6000);
    this.pokes.push(now);
    this.needs.social = clamp(this.needs.social + 18, 0, 100);
    this.needs.boredom = 0;
    this.pode.jiggle();
    this.sound.croak();
    if (this.activity === 'sleep') return this.start('wake');
    if (this.pokes.length >= 5) {
      this.pokes = [];
      return this.start('talk', { say: pick(['keep poking. see what happens.', 'aight that\'s enough.', 'you poke pode one more time fr...']), emotion: 'neutral', then: 'look_at_visitor' });
    }
    if (['talk', 'eat_bean'].includes(this.activity)) return;
    this.start('poked');
  }

  onBean(bean) {
    this.needs.social = clamp(this.needs.social + 10, 0, 100);
    this.needs.hunger = clamp(this.needs.hunger + 8, 0, 100);
    if (this.activity === 'sleep' || this.activity === 'talk') return;
    if (this.activity === 'eat_bean') return;
    if (this.needs.hunger > 30 || Math.random() < 0.6) this.start('eat_bean', { bean, delay: 0.5 });
  }

  /** someone touched the plant. pode does not play about the plant. */
  onPlant() {
    const now = performance.now();
    this.plantTouches = (this.plantTouches || []).filter((t) => now - t < 25000);
    this.plantTouches.push(now);
    const n = this.plantTouches.length;
    if (this.activity === 'reset_b') return;
    if ((this.activity === 'guard_plant' || n >= 5) && this.room.tableIntact) {
      this.plantTouches = [];
      return this.start('reset_b');
    }
    if (this.activity === 'guard_plant') return;
    if (this.activity === 'sleep') this.needs.energy = Math.max(this.needs.energy, 50); // touching the plant wakes him
    if (n >= 3) return this.start('guard_plant');
    const say = n === 1
      ? pick(['You have touched the plant. The plant will remember this, though it will never speak of it. Do not do it again.', 'Your hand reached for the plant, as hands always do. But the plant was born in these conditions. It owes you nothing. Step back.'])
      : pick(['Again you reach for the plant. There is something desperate in it. The plant is family. This is your last warning.', 'The plant does not fear you. It has endured worse than you. But pode is watching now.']);
    this.start('protect_plant', { say });
  }


  /** a reply from the brain arrived after a visitor spoke */
  onReply(reply, signedOk = false) {
    if (this.activity === 'sleep') this.needs.energy = Math.max(this.needs.energy, 40);
    if (reply.action === 'use_laptop') {
      // token business: go look it up on the laptop first, then answer
      return this.start('use_laptop', {
        lines: this.chainOn ? ['> pulling it up...', '> wallet: ok', `> pond: ${this.chainLevel}`, '> ok'] : ['> pulling it up...', '> reading notes...', '> on-chain: not live yet', '> ok'],
        duration: 2.2,
        after: { say: reply.say, emotion: reply.emotion, signed: signedOk },
      });
    }
    this.start('talk', { say: reply.say, emotion: reply.emotion, then: reply.action, signed: signedOk });
  }

  /** the help desk: pode sits at the laptop until the ticket is closed */
  deskOpen() { this.helpDesk = true; this.start('help_desk'); }
  deskClose() { this.helpDesk = false; }
  deskType(line) {
    this.deskTypeUntil = performance.now() + 1300;
    this.room.setLaptop(true, [line]);
  }

  /** a coin launched from the laptop actually landed on chain */
  onLaunched(done) {
    const fees = { pode: 'fees to the house', split: 'fees split with the house, locked', holders: 'fees to the holders' }[done.feeMode] || '';
    this.start('use_laptop', {
      lines: ['> tx confirmed', `> $${done.symbol}`, '> pair: $pode', `> ${fees}`],
      duration: 1.8,
      after: { say: `listen to me, bean gang. $${done.symbol} just came out the laptop, paired to pode. ${fees}. that's it. do your own thing.`, emotion: 'neutral', announce: true, then: 'look_at_visitor' },
    });
  }

  /** a visitor told pode who they are */
  onIdentity(kind, who) {
    const say = kind === 'verified'
      ? pick([`${who}. verified. pode will remember you.`, `aight ${who}, you proved it. pode got you in the book now.`])
      : pick([`${who}. pode will remember… but anybody can type an address. unverified.`, `${who}, noted. unverified tho.`]);
    this.start('use_laptop', {
      lines: ['> whoami', `> wallet ${who}`, kind === 'verified' ? '> signature: valid' : '> signature: none (pasted)', '> saved'],
      duration: 1.6,
      after: { say, emotion: 'neutral', then: 'look_at_visitor' },
    });
  }

  /** someone signed in with pode's own wallet: his keeper. he checks twice, then stares */
  onKeeper(who) {
    this.start('use_laptop', {
      lines: ['> whoami', `> wallet ${who}`, '> signature: valid', '> owner: …', '> owner: pode', '> …that\'s my wallet'],
      duration: 3.2,
      after: {
        say: pick([
          'that\'s my wallet. so you the one holding my keys. aight. pode sees you.',
          'huh. you signed with my keys. guess that makes you the keeper. pode got his eye on you.',
          'my own wallet just logged in. either you the keeper or pode got problems. pode gonna assume keeper.',
        ]),
        emotion: 'confused',
        then: 'stare',
      },
    });
  }

  /** the visitor disconnected (or cleared a pasted address) */
  onDisconnect(kind) {
    if (['sleep', 'reset_b', 'help_desk'].includes(this.activity)) return;
    this.start('talk', {
      say: kind === 'connected'
        ? pick(['aight. wallet\'s out. pode still know your face tho.', 'disconnected. you\'re just a browser to pode now.', 'wallet gone. nothing moved. come back whenever.'])
        : pick(['address cleared.', 'aight. forgot the address.']),
      emotion: 'neutral',
      then: 'look_at_visitor',
    });
  }

  /** someone pasted pode's own address. anyone can do that */
  onPodePasted() {
    this.start('talk', {
      say: pick(['that\'s my address. you can type it all day. don\'t make it yours.', 'you pasted my wallet. cute. still mine.']),
      emotion: 'neutral',
      then: 'stare',
    });
  }

  /** something landed in the public ledger (burn, reward, airdrop, council) */
  onLedger(l) {
    const council = this.councilLine(l);
    if (council && !['reset_b', 'help_desk'].includes(this.activity)) {
      return this.start('use_laptop', { lines: council.lines, duration: 2.2, after: { say: council.say, emotion: 'neutral', announce: true, then: 'look_at_visitor' } });
    }
    if (['talk', 'sleep', 'reset_b', 'guard_plant', 'protect_plant', 'eat_bean', 'use_laptop'].includes(this.activity)) return;
    const what = { burn: '> burn recorded', reward: '> reward sent', airdrop: '> airdrop sent', council: '> council minutes saved', pause: '> spending paused' }[l.type] || '> new ledger entry';
    this.start('use_laptop', { lines: ['> ledger updated', what, '> memo signed', '> ok'], duration: 2 });
  }

  /** the council (holder governance): what pode announces */
  councilLine(l) {
    const n = (v) => Math.floor(Number(v || 0)).toLocaleString('en-US');
    const r = String(l.round || '').replace(/^r/, '');
    if (l.type === 'gov_open') return { lines: ['> council.open', `> round ${r}`, `> ${n(l.amount)} on the table`], say: `listen to me, bean gang. council round ${r} is open. ${n(l.amount)} pode on the table. ${l.options ? `${l.options} options on the ballot` : l.lp ? 'airdrop, burn, lock or liquidity' : 'airdrop, burn or lock'}. holders vote. you got 48 hours. don't make pode wait.` };
    if (l.type === 'gov_result' && l.winner) return { lines: ['> council.close', `> round ${r}`, `> winner: ${l.winner}`], say: `listen to me, bean gang. the council has spoken. round ${r}: ${l.winner}. pode does what the people say.` };
    if (l.type === 'gov_result') return { lines: ['> council.close', `> round ${r}`, `> ${l.why}`], say: l.why === 'tie' ? `round ${r} came out a tie. nothing moves. pode doesn't flip coins with the treasury.` : `round ${r}: not enough of y'all voted. nothing moves. next time show up.` };
    if (l.type === 'gov_option') return { lines: ['> council.option', `> round ${String(l.round || '').replace(/^r/, '')}`, `> + ${(l.options || ['liquidity']).length} options`], say: `listen to me, bean gang. new on the ballot: ${(l.options || ['liquidity']).join(', ')}. your call, not mine.` };
    if (l.type === 'lp') return l.pending ? { lines: ['> council.liquidity', `> ${n(l.amount)} pode`, '> waiting to land'], say: `council said liquidity. ${n(l.amount)} pode going into a pool. pode checks it on the chain when it lands.${l.dryrun ? ' (test mode.)' : ''}` } : { lines: ['> council.liquidity', `> ${n(l.amount)} pode in the pool`, '> checked on-chain', '> ok'], say: `${n(l.amount)} pode in the pool. checked it on the chain. fees come to pode.${l.dryrun ? ' (test mode.)' : ''}` };
    if (l.type === 'lock' && l.pending) return { lines: ['> council.lock', `> ${n(l.amount)} pode`, '> waiting to land'], say: `council said lock. ${n(l.amount)} pode going into a lock. pode checks it on the chain when it lands.${l.dryrun ? ' (test mode.)' : ''}` };
    if (l.type === 'lock') return { lines: ['> jupiter.lock', `> ${n(l.amount)} locked`, '> cancel: none', '> ok'], say: `${n(l.amount)} pode locked up. nobody touching it. not even pode.${l.dryrun ? ' (test mode, nothing moved.)' : ''}` };
    if (l.type === 'burn' && /council/.test(l.reason || '')) return { lines: ['> burn', `> ${n(l.amount)}`, '> gone'], say: `${n(l.amount)} pode burned. gone. that's what the council wanted.${l.dryrun ? ' (test mode, nothing moved.)' : ''}` };
    if (l.type === 'airdrop_open') return { lines: ['> airdrop.open', `> ${n(l.amount)} pode`, '> claims: open'], say: `airdrop's open. ${n(l.amount)} pode. paste your wallet in the airdrop window and claim.${l.dryrun ? ' test mode for now.' : ''}` };
    return null;
  }

  onVote(r) {
    const say = r.changed ? `changed your mind to ${r.choice}. noted. pode don't judge. much.` : pick([`${r.choice}. vote's in. pode wrote it down.`, `${r.choice}. counted. that's your voice, use it.`]);
    this.start('use_laptop', { lines: ['> council.vote', `> ${r.choice}`, r.weight != null ? `> weight ${Math.floor(r.weight).toLocaleString('en-US')}` : '> 1 vote'], duration: 1.6, after: { say, emotion: 'neutral', then: 'look_at_visitor' } });
  }

  /** a golden bean arrived on-chain (from this visitor or anyone else) */
  onChainFeed(feed, bean, mine) {
    this.needs.social = clamp(this.needs.social + 30, 0, 100);
    this.needs.hunger = clamp(this.needs.hunger + 15, 0, 100);
    if (this.activity === 'sleep') this.needs.energy = Math.max(this.needs.energy, 50);
    const who = mine ? 'you' : `${feed.from.slice(0, 4)}…`;
    const say = mine
      ? pick(['golden bean. respect. you a real one.', 'pode ain\'t forgetting this. it\'s on the chain forever.', 'now that\'s loyalty fr.'])
      : pick([`${who} sent a golden bean. real one.`, `respect to ${who}.`, 'golden bean. somebody knows how this works.']);
    this.start('talk', { say, emotion: 'neutral', then: 'eat_bean', thenOpts: { bean, delay: 0.3 } });
  }

  onWallet(shortAddr, holder) {
    if (holder) this.start('talk', { say: pick([`${shortAddr}. you're bean gang. welcome home.`, `bean gang in the building. respect, ${shortAddr}.`]), emotion: 'powered_up', then: 'power_up' });
    else this.start('talk', { say: `${shortAddr}. noted. you're a guest here. mind your manners.`, emotion: 'neutral', then: 'look_at_visitor' });
  }

  /** someone checked a wallet in the airdrop window */
  onAirdropCheck(r, who) {
    let say;
    if (r.eligible && r.tier === 'og') say = pick([`${who}. ${Math.floor(r.days)} days. that's OG fr. pode remember.`, `OG status. ${Math.floor(r.days)} days and never folded. respect.`]);
    else if (r.eligible) say = pick([`${Math.floor(r.days)} days. you stayed. pode sees that.`, `${who} held ${Math.floor(r.days)} days. that counts.`]);
    else if (r.days !== undefined && r.days < (r.params?.minDays ?? 3)) say = pick(['you just got here. come back when you been around.', `${Math.floor(r.days)} days? pode don't know you yet.`]);
    else if (/program-owned|pode's own|excluded/.test(r.reason || '')) say = 'nice try.';
    else say = pick(['you don\'t hold. pode doesn\'t know you.', 'no beans, no drop. that\'s just math.']);
    this.start('use_laptop', {
      lines: ['> airdrop.check', `> wallet ${who}`, '> scanning holding history...', r.days !== undefined ? `> ${Math.floor(r.days)} days held` : '> no history', r.eligible ? '> eligible' : '> not eligible'],
      duration: 2.2,
      after: { say, emotion: r.eligible ? 'neutral' : 'confused', then: r.eligible && r.tier === 'og' ? 'power_up' : 'look_at_visitor' },
    });
  }

  onAirdropClaim(r, who) {
    const drip = r.drip ? ` it drips: about ${Math.round(r.drip.perDay).toLocaleString('en-US')} a day for ${r.drip.days} days.` : '';
    const say = (r.dryrun ? 'test run. nothing moved. but pode saw that.' : pick([`sent. pode take care of the ones who stayed.`, `${who}, that's yours. stay loyal.`])) + drip;
    this.start('use_laptop', {
      lines: ['> airdrop.claim', `> wallet ${who}`, '> verifying...', r.dryrun ? '> test mode: nothing sent' : r.drip ? `> drip: ${r.drip.days} days` : '> sending beans...', '> done. memo signed'],
      duration: 2.4,
      after: { say, emotion: 'powered_up', then: 'power_up' },
    });
  }

  /** an inner thought arrived (no visitor message) */
  onThought(reply, signedOk = false) {
    if (!reply?.say) return;
    if (reply.announce) {
      // bean council business: he works it out on the laptop, then turns and announces it
      return this.start('use_laptop', {
        lines: ['> bean council: in session', '> reading the ledger...', '> counting real ones...', '> decision: signed'],
        duration: 2.8,
        after: { say: reply.say, emotion: 'neutral', then: reply.action, signed: signedOk, announce: true },
      });
    }
    if (this.activity === 'sleep' || this.activity === 'talk') return;
    this.ui.say(reply.say, 4.5, true, signedOk);
    if (reply.action && reply.action !== 'none' && ACTIVITIES[reply.action]) this.suggested = reply.action;
  }
}

/* ===================================================================== activities */

// what he says at the bench. short, and never more than the result says
const LAB_SAYS = {
  front: ['pushing my own robot body in the face. for science.', 'front shove. brace yourself, little me.'], side: ['side shove. he won\'t see it coming. i will.', 'hitting him from the side now.'],
  joints: ['every joint, all the way out and back. count with me.', 'stretching. all of it.'], weigh: ['weigh-in. nobody look.', 'let\'s see what the robot body weighs today.'],
  strength: ['strength test. i already know. i\'m doing it anyway.', 'come on. lift.'], level: ['got a bot playing one of my levels. watch the table.', 'level test. if the bot cries i keep the level.'],
};
const LAB_AFTER = {
  front: { ok: ['barely moved. good robot.', 'took it and sat back down. next.'], no: ['down he goes. back to the drawing.'] }, side: { ok: ['didn\'t even blink. he can\'t blink. still.', 'solid. next.'], no: ['over he goes. noted.'] },
  joints: { ok: ['all of them. not one complaint.', 'everything bends the way i drew it.'], no: ['one of you is lying to me. i\'ll find you.'] }, weigh: { ok: ['that\'s not weight. that\'s presence.', 'my legs are going to have opinions about that.'], no: ['hm.'] },
  strength: { ok: ['it lifted. it finally lifted.'], no: ['nope. needs a stronger one. writing it down.', 'too weak. so now i know exactly how weak. that\'s science.'] },
  level: { ok: ['that\'s how it should go. the level stays.', 'fair fight. i\'m keeping it.'], no: ['that\'s not how it was supposed to go. i\'ll look at it.', 'huh. that level needs another look.'] },
};

const ACTIVITIES = {
  /** his lab: the bench comes up, he runs one real test on it, reads the result, and it goes back down */
  *test(a) {
    const lab = a.lab; if (!lab) return;
    const id = lab.choose(), dt = () => a.dt; let through = false;
    try {
      a.needs.boredom *= 0.25; a.pode.setExpression('neutral'); lab.load();
      yield* a.walk(lab.spot()); a.pode.lookTarget = lab.point(0.2); yield* a.turn(a.pode.angleTo(lab.point()));
      lab.raise(); a.sound?.boop?.(); while (lab.up < 1) yield;
      a.pode.lookTarget = lab.point(0.85); a.ui.say(pick(LAB_SAYS[id]), 4.5, true); a.ui.setStatus(`in his lab: ${{ front: 'shoving his robot body', side: 'shoving his robot body', joints: 'checking every joint', weigh: 'weighing his robot body', strength: 'testing his motors', level: 'testing a game level' }[id]}`);
      a.pode.setHold(1); yield* a.wait(0.35); a.pode.setHold(0);
      const g = lab.run(id, dt); let q = g.next(), look = 0; while (!q.done) { if (lab.hit) { lab.hit = false; a.pode.jiggle(); a.sound?.boop?.(); } look += a.dt; a.pode.lookTarget = lab.point(look % 5 < 3.4 ? 0.8 : 2.05); yield; q = g.next(); }
      const res = q.value, good = res?.ok; through = true; a.pode.lookTarget = lab.point(2.05); yield* a.wait(0.7);
      a.pode.setExpression(good ? 'happy' : 'confused'); a.ui.say(pick(LAB_AFTER[id][good ? 'ok' : 'no']), 5, true); if (good && Math.random() < 0.5) yield* a.jump(); yield* a.wait(4.2);
      if (Math.random() < 0.6) { a.pode.lookTarget = a.camera.position; yield* a.turn(a.pode.angleTo(a.camera.position)); yield* a.wait(1.2); }
    } finally { if (!through) a._tested = false; lab.lower(); a.pode.setHold(0); a.pode.setExpression('neutral'); a.pode.lookTarget = null; } // interrupted: he comes back to it
  },

  *idle(a) {
    a.pode.setExpression('neutral');
    const T = rand(3, 6);
    let t = 0;
    let lookT = 0;
    while (t < T) {
      t += a.dt;
      lookT -= a.dt;
      if (lookT <= 0) {
        lookT = rand(1.2, 2.6);
        a.pode.lookTarget = Math.random() < 0.4 ? a.camera.position : (Math.random() < 0.5 ? null : a.room.randomSpot().setY(0.5));
      }
      yield;
    }
    a.pode.lookTarget = null;
  },

  *go_out(a) {
    const places = a.podeWorld?.data?.places || [];
    if (!places.length) return;
    const pl = pick(places), k = () => a.podeWorld?.heightK ?? 1;
    const ground = (x, z) => (z > FLOOR_EDGE_Z || Math.abs(x) > 3.35 || z < -3.35 ? GROUND_Y + landHeight(x, z) * k() : 0);
    const P = a.pode.position, V = (x, z) => new THREE.Vector3(x, 0, z);
    // walk the land: every frame he stands on the ground under him
    const stroll = function* (to, speed = 3.2) {
      let guard = 0;
      while (!a.pode.walkTo(to, a.dt, speed)) { a.pode.groundY = ground(P.x, P.z); if ((guard += a.dt) > 40) break; yield; }
      a.pode.groundY = ground(P.x, P.z);
    };
    const side = pl.at[0] < 0 ? -1 : 1;
    // stand a little way in front of it, on the side facing his room
    const [px, pz] = pl.at, d = Math.hypot(px, pz) || 1, stand = 2.2 + Math.min(8, (pl.parts || []).reduce((r, q) => Math.max(r, Math.hypot(q.at[0], q.at[2]) + Math.max(q.size[0], q.size[2]) / 2), 0.5));
    const spot = V(px - (px / d) * stand, pz - (pz / d) * stand);
    const route = [V(side * 4.4, 3.4), V(side * 4.4, Math.min(3.4, spot.z)), spot];
    try {
      a.pode.setExpression('neutral');
      a.needs.boredom *= 0.2;
      // to the front of his room, and off the edge onto the land
      yield* a.walk(V(clamp(P.x, -2.2, 2.2), 2.45));
      a.outside = true;
      a.ui.setStatus(`out at ${pl.name}`);
      if ((a._toldOut || 0) < 3) { a._toldOut = (a._toldOut || 0) + 1; try { a.ui.toast(`pode went out to ${pl.name}. tap here to follow him.`, () => dispatchEvent(new Event('pode:find'))); } catch {} }
      for (const w of route) yield* stroll(w);
      // a while with what he made
      const look = new THREE.Vector3(px, ground(px, pz) + 1, pz);
      a.pode.lookTarget = look;
      yield* a.turnSlow(a.pode.angleTo(look), 1.4);
      yield* a.wait(rand(10, 22));
      if (Math.random() < 0.4) { a.pode.setExpression('happy'); yield* a.wait(rand(2, 4)); a.pode.setExpression('neutral'); }
      a.pode.lookTarget = null;
      // and home again
      for (const w of route.slice(0, -1).reverse()) yield* stroll(w);
      yield* stroll(V(clamp(P.x, -2.2, 2.2), 3.0));
      a.outside = false; a.pode.groundY = 0;
      yield* a.walk(V(rand(-1.5, 1.5), rand(0, 1.6)));
    } finally {
      // interrupted out there (someone talked to him): he's back in his room for it
      if (a.outside) { a.outside = false; a.pode.groundY = 0; P.set(clamp(P.x, -2.2, 2.2), 0, 2.2); }
      a.pode.groundY = 0; a.pode.lookTarget = null; a.pode.stopWalk();
    }
  },

  *wander(a) {
    a.pode.setExpression('neutral');
    a.pode.lookTarget = null;
    a.needs.boredom *= 0.4;
    const to = a.room.randomSpot();
    if (Math.random() < 0.3) {
      // stops halfway. turns. looks at you. carries on like nothing happened
      const mid = a.pode.position.clone().lerp(to, rand(0.35, 0.6));
      yield* a.walk(mid);
      try {
        a.pode.noBlink = true;
        a.pode.lookTarget = a.camera.position;
        yield* a.turnSlow(a.pode.angleTo(a.camera.position), 1.6);
        yield* a.wait(rand(1.8, 3.2));
      } finally {
        a.pode.noBlink = false;
        a.pode.lookTarget = null;
      }
    }
    yield* a.walk(to);
    yield* a.wait(rand(0.4, 1.4));
  },

  *stare(a) {
    try {
      a.pode.setExpression('neutral');
      a.pode.lookTarget = a.camera.position;
      a.pode.noBlink = true;
      yield* a.wait(rand(0.3, 0.8));
      yield* a.turnSlow(a.pode.angleTo(a.camera.position), 1.4);
      // a small shuffle closer, if there's room
      if (Math.random() < 0.6) {
        const p = a.pode.position;
        const toward = a.camera.position.clone().setY(0).sub(p.clone().setY(0)).normalize().multiplyScalar(rand(0.3, 0.6));
        const spot = p.clone().add(toward);
        if (Math.abs(spot.x) < 2.3 && Math.abs(spot.z) < 2.3) yield* a.walk(spot, 0.35);
        yield* a.turnSlow(a.pode.angleTo(a.camera.position), 2);
      }
      if (Math.random() < 0.3) a.ui.say('…', 2.5);
      yield* a.wait(rand(5, 9));
    } finally {
      a.pode.noBlink = false;
      a.pode.lookTarget = null;
    }
  },

  *sit_happy(a) {
    try {
      yield* a.faceVisitor();
      a.pode.lookTarget = a.camera.position;
      a.pode.setExpression('happy');
      a.ui.emote('mm.', 3);
      a.sound.croak();
      yield* a.wait(rand(3, 4.5));
    } finally {
      a.pode.setExpression('neutral');
      a.pode.lookTarget = null;
    }
  },

  *hop(a) {
    try {
      yield* a.faceVisitor();
      a.pode.setExpression('happy');
      a.ui.emote('...', 2.2);
      for (let i = 0; i < 3; i++) {
        a.sound.boop();
        yield* a.jump(0.3 + i * 0.06);
        yield* a.wait(0.08);
      }
      a.needs.boredom = 0;
    } finally {
      a.pode.s.jump = 0;
      a.pode.setExpression('neutral');
    }
  },

  *wave(a) {
    try {
      yield* a.faceVisitor();
      a.pode.lookTarget = a.camera.position;
      a.pode.setExpression('happy');
      a.pode.setWave(1);
      yield* a.wait(2.2);
    } finally {
      a.pode.setWave(0);
      a.pode.setExpression('neutral');
      a.pode.lookTarget = null;
    }
  },

  *poked(a) {
    try {
      a.pode.lookTarget = a.camera.position;
      a.pode.setExpression(pick(['neutral', 'surprised', 'confused']));
      a.ui.emote(pick(['...', '!', 'hm.']), 1.4);
      if (Math.random() < 0.4) yield* a.jump(0.22, 0.35);
      yield* a.wait(1.1);
    } finally {
      a.pode.s.jump = 0;
      a.pode.setExpression('neutral');
      a.pode.lookTarget = null;
    }
  },

  *sleep(a) {
    try {
      a.pode.lookTarget = null;
      a.pode.setExpression('sleepy');
      a.ui.emote('…', 1.5);
      yield* a.wait(1.6);
      a.pode.setExpression('asleep');
      a.ui.emote('z z', Infinity);
      let t = 0;
      while (a.needs.energy < 98 && t < 40) { t += a.dt; yield; }
    } finally {
      a.ui.emote(null);
      a.pode.setExpression('neutral');
    }
  },

  *wake(a) {
    try {
      a.pode.setExpression('surprised');
      a.ui.emote('!?', 1.5);
      yield* a.jump(0.18, 0.3);
      a.pode.setExpression('sleepy');
      yield* a.faceVisitor();
      a.pode.lookTarget = a.camera.position;
      a.ui.say(pick(['pode wasn\'t sleeping. pode was watching.', 'you woke the boss. this better be about beans.', 'aight. i\'m up. what.']), 3.5);
      a.sound.babble('mmm huh');
      yield* a.wait(3);
    } finally {
      a.pode.setExpression('neutral');
      a.pode.lookTarget = null;
    }
  },

  *confused(a) {
    try {
      a.pode.setExpression('confused');
      a.ui.emote('?', 3);
      yield* a.wait(rand(2.8, 3.6));
    } finally {
      a.pode.setExpression('neutral');
    }
  },

  *power_up(a) {
    try {
      yield* a.faceVisitor();
      a.pode.setExpression('surprised');
      yield* a.wait(0.4);
      a.pode.setExpression('powered_up');
      a.ui.emote('!!', 2);
      a.sound.power();
      a.needs.boredom = 0;
      yield* a.wait(rand(4, 5.5));
    } finally {
      a.pode.setExpression('neutral');
    }
  },

  *eat_bean(a, { bean, delay = 0 }) {
    let target = bean && a.room.beans.includes(bean) ? bean : null;
    try {
      a.pode.setExpression('neutral');
      if (delay) yield* a.wait(delay);
      while (target && !target.landed) yield;
      if (!target || target.claimed) target = a.room.nearestBean(a.pode.position);
      if (!target) {
        a.ui.emote('?', 2);
        yield* a.wait(1.5);
        return;
      }
      target.claimed = true;
      const bp = target.mesh.position;
      const from = a.pode.position.clone().setY(0);
      const dir = new THREE.Vector3(bp.x, 0, bp.z).sub(from);
      const dist = dir.length();
      if (dist > 0.95) {
        dir.normalize();
        const stop = new THREE.Vector3(bp.x, 0, bp.z).addScaledVector(dir, -0.85);
        stop.x = clamp(stop.x, -2.75, 2.75);
        stop.z = clamp(stop.z, -2.75, 2.75);
        a.pode.lookTarget = bp;
        yield* a.walk(stop);
      }
      yield* a.turn(a.pode.angleTo(bp));
      // tongue!
      a.pode.setExpression('surprised');
      let t = 0;
      const world = bp.clone();
      while (t < 0.14) { t += a.dt; a.pode.setTongue(world, t / 0.14); yield; }
      const mouth = new THREE.Vector3();
      t = 0;
      const start = bp.clone();
      while (t < 0.2) {
        t += a.dt;
        const k = Math.min(1, t / 0.2);
        a.pode.tongue.getWorldPosition(mouth);
        target.mesh.position.lerpVectors(start, mouth, k);
        a.pode.setTongue(target.mesh.position, 1);
        yield;
      }
      a.pode.setTongue(null, 0);
      a.room.removeBean(target);
      target = null;
      a.sound.gulp();
      a.pode.jiggle();
      a.needs.hunger = clamp(a.needs.hunger - 32, 0, 100);
      a.needs.energy = clamp(a.needs.energy + 6, 0, 100);
      a.world.event('bean').then((s) => s && a.ui.setStats(s));
      a.pode.setExpression('happy');
      a.ui.emote(pick(['mm.', 'nom', 'good.']), 1.6);
      yield* a.wait(1.4);
    } finally {
      a.pode.setTongue(null, 0);
      if (target) target.claimed = false;
      a.pode.setExpression('neutral');
      a.pode.lookTarget = null;
    }
  },

  *look_at_visitor(a) {
    try {
      yield* a.faceVisitor();
      a.pode.lookTarget = a.camera.position;
      a.pode.noBlink = Math.random() < 0.6;
      if (Math.random() < 0.5) a.ui.emote('?', 1.5);
      yield* a.wait(rand(3, 5.5));
    } finally {
      a.pode.noBlink = false;
      a.pode.lookTarget = null;
    }
  },

  *admire_plant(a) {
    try {
      a.pode.setExpression('neutral');
      yield* a.walk(a.room.plantApproach());
      const top = a.room.plantTop();
      yield* a.turn(a.pode.angleTo(top));
      a.pode.lookTarget = top;
      a.pode.setExpression('happy');
      if (Math.random() < 0.5) a.ui.say(pick(PLANT_LINES), 6, true); else a.ui.emote('family.', 2);
      yield* a.wait(2.5);
    } finally {
      a.pode.setExpression('neutral');
      a.pode.lookTarget = null;
    }
  },

  /** turns to the plant, then stares down whoever touched it */
  *protect_plant(a, { say }) {
    try {
      a.pode.stopWalk();
      const top = a.room.plantTop();
      yield* a.turn(a.pode.angleTo(top));
      a.pode.lookTarget = top;
      a.pode.setExpression('surprised');
      a.ui.emote('!', 1.2);
      yield* a.wait(0.6);
      yield* a.faceVisitor();
      a.pode.lookTarget = a.camera.position;
      a.pode.setExpression('neutral');
      a.ui.say(say, 6);
      a.sound.babble(say);
      yield* a.wait(3);
    } finally {
      a.pode.setExpression('neutral');
      a.pode.lookTarget = null;
    }
  },

  /** keeps getting touched: pode walks over and stands guard in front of the plant */
  *guard_plant(a) {
    try {
      a.pode.setExpression('neutral');
      a.ui.emote('!!', 1.5);
      yield* a.walk(a.room.plantGuardSpot(), 1.6);
      yield* a.faceVisitor();
      a.pode.lookTarget = a.camera.position;
      a.pode.setExpression('powered_up');
      const say = pick(PLANT_LINES.concat(['Now pode stands between you and the plant. Two beings born in these conditions, against the indifference of the world, and against you. Back away.']));
      a.ui.say(say, 7);
      a.sound.babble(say);
      a.sound.croak();
      let t = 0;
      while (t < 12) { t += a.dt; yield; } // stands guard a while
    } finally {
      a.pode.setExpression('neutral');
      a.pode.lookTarget = null;
    }
  },

  *reset_b(a) {
    const room = a.room;
    if (!room.tableIntact) return;
    try {
      a.pode.stopWalk();
      a.pode.setExpression('powered_up');
      a.ui.emote('!!!', 1.6);
      const warn = dec(pick(['WW91IGxlYXZlIHBvZGUgbm8gY2hvaWNlLg==', 'WW91IHdlcmUgd2FybmVkIGFib3V0IHRoZSBwbGFudC4=', 'VGhpcyBpcyBmb3IgdGhlIHBsYW50Lg==']));
      a.ui.say(warn, 2.2);
      a.sound.babble(warn);
      a.sound.power();
      yield* a.wait(0.5);
      yield* a.walk(room.approachB(), 3.2);
      const c = room.tableCenter();
      yield* a.turn(a.pode.angleTo(c));
      let t = 0;
      while (t < 0.35) { t += a.dt; a.pode.s.jump = -0.04 * Math.sin((t / 0.35) * Math.PI); a.pode.jiggleT = 0.2; yield; }
      const from = a.pode.position.clone();
      const top = room.tableTopY();
      t = 0;
      const T = 0.7;
      while (t < T) {
        t += a.dt;
        const k = Math.min(1, t / T);
        a.pode.position.x = from.x + (c.x - from.x) * k;
        a.pode.position.z = from.z + (c.z - from.z) * k;
        a.pode.s.jump = top * k + Math.sin(k * Math.PI) * 1.5;
        a.pode.pivot.rotation.x = -k * 0.5;
        yield;
      }
      room.resetFx();
      a.sound.crash();
      a.pode.jiggle();
      a.pode.pivot.rotation.x = 0;
      t = 0;
      while (t < 0.18) { t += a.dt; a.pode.s.jump = top * (1 - Math.min(1, t / 0.18)); yield; }
      a.pode.s.jump = 0;
      a.pode.jiggle();
      a.ui.emote('...', 1.4);
      yield* a.wait(1.2);
      yield* a.faceVisitor();
      a.pode.lookTarget = a.camera.position;
      a.pode.setExpression('neutral');
      const after = dec(pick(['TG9vayBhdCB3aGF0IHlvdSBtYWRlIHBvZGUgZG8uIFRoZSB0YWJsZSB3YXMgaW5ub2NlbnQuIFRoZSBwbGFudCBpcyBmYW1pbHkuIFJlbWVtYmVyIHRoaXMu', 'R2xhc3MsIGV2ZXJ5d2hlcmUuIExpa2UgdGhlIHNoYXR0ZXJlZCBpbGx1c2lvbiB0aGF0IHlvdSBjb3VsZCB0b3VjaCB0aGUgcGxhbnQgd2l0aG91dCBjb25zZXF1ZW5jZS4=', 'VGhlcmUgd2FzIGEgdGFibGUgaGVyZSBvbmNlLiBOb3cgdGhlcmUgaXMgb25seSB0aGUgbGVzc29uLiBEbyBub3QgdG91Y2ggdGhlIHBsYW50Lg==']));
      a.ui.say(after, 7);
      a.sound.babble(after);
      yield* a.wait(5);
    } finally {
      a.pode.s.jump = 0;
      a.pode.pivot.rotation.x = 0;
      a.pode.setExpression('neutral');
      a.pode.lookTarget = null;
    }
  },

  /** pode goes to his desk and handles token business on the laptop */
  *help_desk(a) {
    try {
      a.pode.setExpression('neutral');
      a.pode.lookTarget = null;
      yield* a.walk(a.room.deskSpot());
      yield* a.turn(Math.PI);
      a.pode.lookTarget = a.room.laptopPoint();
      a.room.setLaptop(true, ['> helpdesk.exe']);
      let t = 0;
      while (a.helpDesk) {
        t += a.dt;
        const typing = performance.now() < (a.deskTypeUntil || 0);
        a.pode.target.hold = typing ? 0.26 + 0.12 * Math.abs(Math.sin(t * 17)) : 0.2;
        yield;
      }
    } finally {
      a.pode.setHold(0);
      a.room.setLaptop(false);
      a.pode.lookTarget = null;
    }
  },

  *use_laptop(a, { lines, duration = 2.6, after } = {}) {
    try {
      a.pode.setExpression('neutral');
      a.pode.lookTarget = null;
      yield* a.walk(a.room.deskSpot());
      yield* a.turn(Math.PI); // face the desk
      a.pode.lookTarget = a.room.laptopPoint();
      a.room.setLaptop(true, lines || (a.chainOn ? ['> checking the wallet', `> pond: ${a.chainLevel}`, '> the plant: fine', '> ok'] : ['> checking on the box', '> beans: accounted for', '> the plant: fine', '> ok']));
      a.ui.emote('...', duration);
      let t = 0;
      while (t < duration) {
        t += a.dt;
        a.pode.target.hold = 0.26 + 0.12 * Math.abs(Math.sin(t * 17)); // typing
        yield;
      }
    } finally {
      a.pode.setHold(0);
      a.room.setLaptop(false);
      a.pode.lookTarget = null;
    }
    if (after?.say) {
      a.activity = 'talk';
      a.ui.setStatus(LABELS.talk);
      yield* ACTIVITIES.talk(a, after);
    }
  },

  *notice(a, { target, say }) {
    try {
      a.pode.stopWalk();
      yield* a.turn(a.pode.angleTo(target));
      a.pode.lookTarget = target;
      a.pode.setExpression('surprised');
      if (say) { a.ui.say(say, 2.8); a.sound.babble(say); }
      yield* a.wait(2.4);
    } finally {
      a.pode.setExpression('neutral');
      a.pode.lookTarget = null;
    }
  },

  *talk(a, { say, emotion, then, thenOpts, signed, announce }) {
    try {
      a.pode.stopWalk();
      yield* a.faceVisitor();
      a.pode.lookTarget = a.camera.position;
      const expr = { happy: 'happy', confused: 'confused', sleepy: 'sleepy', powered_up: 'powered_up' }[emotion] || 'neutral';
      a.pode.setExpression(expr === 'powered_up' ? 'surprised' : expr);
      const dur = clamp(1.8 + say.length / 13, 2.5, 16);
      a.ui.say(say, announce ? dur + 3 : dur, false, signed, announce);
      a.sound.babble(say);
      yield* a.wait(Math.min(dur, 3.2));
      a.pode.setExpression('neutral');
      a.pode.lookTarget = null;
      if (then && then !== 'none' && ACTIVITIES[then] && !['talk', 'wake', 'poked', 'notice'].includes(then)) {
        a.activity = then;
        a.ui.setStatus(LABELS[then] || then);
        yield* ACTIVITIES[then](a, thenOpts || {});
      }
    } finally {
      a.pode.setExpression('neutral');
      a.pode.lookTarget = null;
    }
  },
};
