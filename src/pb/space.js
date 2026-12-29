// pode in space: a bullet-hell stage up by the hypercube.
// pode flies around with a fat dude on a tether. fling him (T / E) at the glass tables that drift in, or whirl him
// round as a flail (J / L), which also swats glass shards out of the air. hold J / L to spin pode round and wind the
// fat dude up faster and faster, then let go (or fling) to sling him out the way he's swinging, harder the longer the wind-up.
// clear the waves, then beat the boss table.
// pure logic, no drawing: game.js draws it, tests drive it. coordinates are the arena's own, x -8..8, y -4.5..4.5.

export const SPACE = { w: 8, h: 4.5 };

const rnd = (() => { let s = 1; return { seed(n) { s = n >>> 0 || 1; }, next() { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; } }; })();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const len = (x, y) => Math.hypot(x, y);

// stage 'hyper' is up by the hypercube. stage 'mars' is round 2 (new game plus): the same flying, on Mars,
// against THE MONSTROUS GLASS TABLE, a four-phase boss with legs that stomp, shard rain, walls of glass and minions.
// stage 'jupiter' is round 3, in Jupiter's storm clouds: heavy gravity drags pode down, and THE STORM TABLE is
// guarded by a ring of small minion tables that shield it (it takes a third of the damage while three or more are
// up), calls lightning down on pode, sucks him toward its storm eye, and in the end sends its minions homing.
// stage 'uranus' is round 4, by the planet that spins on its side: pode slides on ice (momentum), sideways gusts
// shove him and switch direction, and THE SIDEWAYS TABLE, frozen and spinning on its side, hides inside a rotating
// ring of icicles, leaves ice mines about, and halfway down cracks in two: both halves have to go.
export function createSpace({ cycle = 0, hearts = 3, seed = Date.now(), onEvent, stage = 'hyper', tune = {}, perks = {} } = {}) {
  rnd.seed(seed);
  const emit = (t, d = {}) => onEvent && onEvent(t, d);
  const T = { perfectWindow: 0.45, comboWindow: 2.6, spaceWaves: 0, spaceDifficulty: 1, ...tune }; // the game lab's tuning
  const hard = (1.22 + 0.1 * cycle) * T.spaceDifficulty; // each trip up is a bit meaner (and the first one is no picnic)
  const S = {
    phase: 'intro', t: 0, phaseT: 0, cycle, stage,
    hearts, inv: 0, score: 0, shield: perks.shield || 0,
    pode: { x: -5, y: 0, vx: 0, vy: 0, spin: 0 },
    wind: 0, windDir: 1, windT: 0, // the sling: how fast he's whirling, which way, and how long it's been wound up
    guy: { x: -4, y: 0, vx: 0, vy: 0, mode: 'held', t: 0, ang: 0, spin: 0, hitCool: new Map() },
    flail: 0, // >0 while whirling
    tables: [], bullets: [], boss: null,
    wave: 0, waves: (stage === 'mars' ? [4, 6, 7] : stage === 'jupiter' ? [5, 6, 7] : stage === 'uranus' ? [3, 4, 5] : [5, 7, 9]).map((n) => Math.max(1, n + Math.floor(cycle / 3) + T.spaceWaves)), toSpawn: 0, spawnT: 0,
    strikes: [], // jupiter: lightning, a warning glow and then the bolt
    gust: { dir: 1, t: 4 }, twin: null, // uranus: the sideways wind, and the second half of the boss once it splits
    won: false, dead: false, nextId: 1,
    // combos: every hit, swat and shattered table keeps the chain going and raises the multiplier. get hit and it breaks
    combo: 0, comboT: 0, cmult: 1, comboBest: 0,
    perfectT: 0, perfectDone: false, // the sling's sweet spot: let go in this window at full wind-up for a perfect sling
  };
  const COMBO = { window: T.comboWindow, per: 4, step: 0.5, max: 3 };
  function addCombo(n, base) {
    const was = S.cmult;
    S.combo += n; S.comboT = COMBO.window;
    S.cmult = Math.min(COMBO.max, 1 + Math.floor(S.combo / COMBO.per) * COMBO.step);
    S.comboBest = Math.max(S.comboBest, S.combo);
    const pts = Math.round(base * S.cmult); S.score += pts;
    if (S.cmult > was) emit('comboUp', { mult: S.cmult, combo: S.combo });
    return pts;
  }
  function endCombo(broken) {
    const n = S.combo;
    if (!n) return;
    if (broken) { if (n >= 3) emit('comboBroken', { n }); }
    else if (n >= 5) { const bonus = Math.round(n * n * 8 * hard); S.score += bonus; emit('comboEnd', { n, bonus }); }
    S.combo = 0; S.comboT = 0; S.cmult = 1;
  }
  // the next thing for the fat dude to hit: the closest target to him, not the one he just hit if there's another
  function nextTarget(G, targets) {
    let best = null, bd = 1e9;
    for (const t of targets) { if (t.id === G.lastHit && targets.length > 1) continue; const d = len(t.x - G.x, t.y - G.y); if (d < bd) { bd = d; best = t; } }
    return best;
  }
  function launchAt(G, t, v) { const a = Math.atan2(t.y - G.y, t.x - G.x); G.vx = Math.cos(a) * v; G.vy = Math.sin(a) * v; G.mode = 'flung'; G.t = 0; }

  function startWave() {
    S.wave++;
    S.toSpawn = S.waves[S.wave - 1];
    S.spawnT = 0.6;
    S.phase = 'waves';
    emit('spaceWave', { wave: S.wave, of: S.waves.length });
  }
  function spawnTable() {
    const edge = rnd.next();
    const t = {
      id: S.nextId++, kind: 'table',
      x: edge < 0.6 ? SPACE.w + 1 : -SPACE.w + 3 + rnd.next() * 10,
      y: edge < 0.6 ? (rnd.next() * 2 - 1) * 3.4 : (edge < 0.8 ? SPACE.h + 1 : -SPACE.h - 1),
      hp: 3 + Math.floor(cycle / 2), max: 3 + Math.floor(cycle / 2), r: 0.75,
      cool: 1 + rnd.next() * 1.2, home: { x: 1 + rnd.next() * 6, y: (rnd.next() * 2 - 1) * 3.2 }, drift: rnd.next() * 6.28,
      pattern: ['aim', 'spread', 'ring', 'burst', 'spiral'][Math.floor(rnd.next() * Math.min(5, 2 + S.wave))],
    };
    S.tables.push(t);
  }
  function spawnBoss() {
    S.boss = { id: S.nextId++, kind: 'boss', x: SPACE.w + 3, y: 0, hp: Math.round(40 * hard), max: Math.round(40 * hard), r: 1.7, cool: 1.5, t: 0, stage: 1, spinA: 0 };
    S.phase = 'boss';
    emit('bossIn', { hp: S.boss.max });
  }
  function shoot(x, y, ang, speed, r = 0.13, home = 0) {
    S.bullets.push({ x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, r, life: 9, home });
  }
  // ---- THE MONSTROUS GLASS TABLE (Mars) ----
  function spawnMonster() {
    const hp = Math.round(56 * hard);
    S.boss = { id: S.nextId++, kind: 'boss', monster: true, x: SPACE.w + 5, y: 0.6, hp, max: hp, r: 2.2, cool: 2.2, t: 0, stage: 1, spinA: 0, stompT: 1.5, stomp: 0, rainT: 0, wallT: 3, minionT: 4 };
    S.phase = 'boss';
    emit('bossIn', { hp, monster: true });
  }
  // ---- THE STORM TABLE (Jupiter) ----
  const MINIONS = 6;
  function addMinion(b, slot) {
    const m = { id: S.nextId++, kind: 'table', minion: true, slot, x: b.x, y: b.y, hp: 2, max: 2, r: 0.55, cool: 1 + rnd.next() * 2, home: { x: b.x, y: b.y }, drift: 0, pattern: 'aim' };
    S.tables.push(m);
    return m;
  }
  function spawnStorm() {
    const hp = Math.round(66 * hard);
    const b = S.boss = { id: S.nextId++, kind: 'boss', jupiter: true, x: SPACE.w + 5, y: 0.4, hp, max: hp, r: 2.0, cool: 2, t: 0, stage: 1, spinA: 0, orbitA: 0, strikeT: 3, minionT: 6, ringT: 2.5 };
    for (let i = 0; i < MINIONS; i++) addMinion(b, i);
    S.phase = 'boss';
    emit('bossIn', { hp, jupiter: true, minions: MINIONS });
  }
  const minionsUp = () => S.tables.filter((t) => t.minion && t.hp > 0).length;
  function stormFire(b, dt) {
    const sp = 3.9 * hard, f = b.hp / b.max;
    const st = f > 0.75 ? 1 : f > 0.5 ? 2 : f > 0.25 ? 3 : 4;
    if (st !== b.stage) { b.stage = st; emit('bossStage', { stage: st, jupiter: true }); }
    // the ring of minion tables circles it; a lost one comes back after a while
    b.orbitA += dt * (0.55 + st * 0.12);
    b.minionT -= dt;
    if (b.minionT <= 0) {
      b.minionT = st >= 3 ? 4.5 : 6;
      const taken = new Set(S.tables.filter((t) => t.minion).map((t) => t.slot));
      for (let i = 0; i < MINIONS; i++) if (!taken.has(i)) { addMinion(b, i); emit('minionBack', {}); break; }
    }
    // a slow ring of glass bursting out of the storm eye
    b.ringT -= dt;
    if (b.ringT <= 0) { b.ringT = st >= 4 ? 1.5 : 2.1; const n = 18, o = rnd.next(); for (let i = 0; i < n; i++) shoot(b.x, b.y, o + (i / n) * Math.PI * 2, sp * 0.7, 0.15); }
    // phase 2 on: lightning. a warning glow where pode is, then the bolt comes down
    if (st >= 2) {
      b.strikeT -= dt;
      if (b.strikeT <= 0) {
        b.strikeT = st >= 4 ? 1.8 : 2.6;
        S.strikes.push({ x: S.pode.x, warn: 0.95, hot: 0.35 });
        if (st >= 2) S.strikes.push({ x: clamp(S.pode.x + (rnd.next() < 0.5 ? -2.4 : 2.4), -SPACE.w + 0.5, SPACE.w - 0.5), warn: 1.1, hot: 0.35 });
        emit('strikeWarn', {});
      }
    }
    // phase 4: a spiral out of the eye
    if (st >= 4) {
      b.spinA += dt * 2.2; b.spiralT = (b.spiralT || 0) - dt;
      if (b.spiralT <= 0) { for (let k = 0; k < 2; k++) shoot(b.x, b.y, b.spinA + k * Math.PI, sp * 0.8, 0.14); b.spiralT = 0.2; }
    }
    // and always an aimed fan
    b.cool -= dt;
    if (b.cool <= 0) {
      const a = aimAt(b.x, b.y), n = st >= 3 ? 7 : 5;
      for (let i = 0; i < n; i++) shoot(b.x, b.y, a + (i - (n - 1) / 2) * 0.2, sp * 1.25, 0.14);
      b.cool = (st >= 4 ? 1.2 : 1.6) / hard;
    }
  }

  // ---- THE SIDEWAYS TABLE (Uranus) ----
  const RING = 20, RING_GAP = 5;
  function spawnIce() {
    const hp = Math.round(72 * hard);
    S.boss = { id: S.nextId++, kind: 'boss', ice: true, x: SPACE.w + 5, y: 0.3, hp, max: hp, r: 1.8, cool: 2, t: 0, stage: 1, spinA: 0, ringA: 0, ringT: 0.5, mineT: 4, spin: 0 };
    S.phase = 'boss';
    emit('bossIn', { hp, ice: true });
  }
  const iceHp = () => (S.boss ? Math.max(0, S.boss.hp) : 0) + (S.twin ? Math.max(0, S.twin.hp) : 0);
  function iceFire(b, dt, main) {
    const sp = 3.8 * hard, f = iceHp() / (main ? b.max : S.boss.max);
    const st = f > 0.75 ? 1 : f > 0.5 ? 2 : f > 0.25 ? 3 : 4;
    if (main && st !== b.stage) { b.stage = st; emit('bossStage', { stage: st, ice: true }); }
    if (!main) b.stage = S.boss.stage;
    b.spin += dt * (1.2 + b.stage * 0.6);
    // the ring of icicles: a spinning wall with a gap in it. the fat dude's flail can smash shards out of it
    if (main && !b.half) {
      b.ringA += dt * (0.7 + b.stage * 0.2);
      b.ringT -= dt;
      const have = new Set(S.bullets.filter((x) => x.ring === b.id).map((x) => x.slot));
      if (b.ringT <= 0) { b.ringT = 3.5; for (let i = 0; i < RING; i++) if (i >= RING_GAP && !have.has(i)) S.bullets.push({ x: b.x, y: b.y, vx: 0, vy: 0, r: 0.16, life: 1e9, home: 0, ring: b.id, slot: i }); }
      for (const x of S.bullets) if (x.ring === b.id) { const a = b.ringA + (x.slot / RING) * Math.PI * 2; x.x = b.x + Math.cos(a) * 3.1; x.y = b.y + Math.sin(a) * 3.1; }
    }
    // phase 2 on: ice mines left hanging about for a few seconds
    if (b.stage >= 2) {
      b.mineT -= dt;
      if (b.mineT <= 0) { b.mineT = b.stage >= 4 ? 2.6 : 3.6; for (let i = 0; i < (main ? 3 : 1); i++) S.bullets.push({ x: -SPACE.w + 1 + rnd.next() * (SPACE.w * 1.4), y: -SPACE.h + 1 + rnd.next() * (SPACE.h * 2 - 2), vx: 0, vy: 0, r: 0.2, life: 4.5, home: 0, mine: true }); emit('mines', {}); }
    }
    // and icicles at pode: a fan, homing once it's angry
    b.cool -= dt;
    if (b.cool <= 0) {
      const a = aimAt(b.x, b.y), n = b.half ? 3 : 5;
      for (let i = 0; i < n; i++) shoot(b.x, b.y, a + (i - (n - 1) / 2) * 0.22, sp * 1.1, 0.14, b.stage >= 4 ? 0.6 : 0);
      b.cool = (b.stage >= 4 ? 1.5 : 1.8) / hard * (b.half ? 1.3 : 1);
    }
    // halfway down it cracks in two
    if (main && !b.half && b.stage >= 3) {
      const h = Math.max(1, Math.floor(b.hp / 2));
      S.twin = { ...b, id: S.nextId++, hp: b.hp - h, half: true, y: b.y + 2.2, t: b.t + 2, cool: 1, mineT: 2 };
      b.hp = h; b.half = true;
      S.bullets = S.bullets.filter((x) => x.ring !== b.id); // the ring shatters with it
      emit('split', { x: b.x, y: b.y });
    }
  }

  function monsterFire(b, dt) {
    const sp = 3.5 * hard, f = b.hp / b.max;
    const st = f > 0.75 ? 1 : f > 0.5 ? 2 : f > 0.25 ? 3 : 4;
    if (st !== b.stage) { b.stage = st; emit('bossStage', { stage: st }); }
    const rage = st === 4 ? 1.2 : 1;
    // it stomps: half-rings of glass burst along the ground from both front feet
    b.stompT -= dt * rage; b.stomp = Math.max(0, b.stomp - dt * 3);
    if (b.stompT <= 0) {
      b.stomp = 1; b.stompT = 2.4;
      for (const fx of [b.x - 2.2, b.x + 0.4]) { const n = 7, fy = b.y - 1.9; for (let i = 0; i <= n; i++) shoot(fx, fy, Math.PI * (i / n), sp * 0.7, 0.14); }
      emit('stomp', { x: b.x, y: b.y });
    }
    // phase 2 on: glass rains down out of the dust
    if (st >= 2) {
      b.rainT -= dt;
      if (b.rainT <= 0) { b.rainT = (st >= 4 ? 0.22 : 0.26); const x = -SPACE.w + rnd.next() * (b.x - 2 + SPACE.w); S.bullets.push({ x, y: SPACE.h + 0.5, vx: -0.4, vy: -(3 + rnd.next() * 1.6) * hard * 0.8, r: 0.12, life: 6, home: 0 }); }
    }
    // phase 3 on: a wall of glass with one gap sweeps across, and it calls in small tables to help
    if (st >= 3) {
      b.wallT -= dt * rage;
      if (b.wallT <= 0) {
        b.wallT = 4.6;
        const gap = (rnd.next() * 2 - 1) * 2.8;
        for (let y = -SPACE.h + 0.2; y <= SPACE.h - 0.2; y += 0.5) if (Math.abs(y - gap) > 1.25) S.bullets.push({ x: b.x - 2.6, y, vx: -2.6 * hard * 0.85, vy: 0, r: 0.15, life: 8, home: 0 });
        emit('wall', {});
      }
      b.minionT -= dt;
      if (b.minionT <= 0 && S.tables.length < 2) { b.minionT = 7; spawnTable(); const m = S.tables[S.tables.length - 1]; m.x = b.x; m.y = b.y + 2; m.hp = m.max = 2; }
      else if (b.minionT <= 0) b.minionT = 2;
    }
    // phase 4: a spinning spiral of homing shards on top of everything
    if (st >= 4) {
      b.spinA += dt * 2.4; b.spiralT = (b.spiralT || 0) - dt;
      if (b.spiralT <= 0) { for (let k = 0; k < 3; k++) shoot(b.x - 1.4, b.y + 0.4, b.spinA + k * (Math.PI * 2 / 3), sp * 0.8, 0.14); b.spiralT = 0.3; }
    }
    // and always: a fan of glass straight at pode from its jaw (homing a little once it's angry)
    b.cool -= dt;
    if (b.cool <= 0) {
      const a = aimAt(b.x - 2, b.y - 0.4), n = st >= 3 ? 5 : 3;
      for (let i = 0; i < n; i++) shoot(b.x - 2, b.y - 0.4, a + (i - (n - 1) / 2) * 0.2, sp * 1.05, 0.14, st >= 4 ? 0.7 : 0);
      b.cool = (st === 1 ? 1.6 : st === 2 ? 1.8 : st === 3 ? 1.8 : 1.4) / hard;
    }
  }
  const aimAt = (x, y) => Math.atan2(S.pode.y - y, S.pode.x - x);

  function fire(t) {
    const sp = 3.9 * hard, a = aimAt(t.x, t.y);
    if (t.pattern === 'aim') { shoot(t.x, t.y, a, sp * 1.2); shoot(t.x, t.y, a, sp * 0.9); t.cool = 1.3 / hard; }
    else if (t.pattern === 'spread') { for (const d of [-0.4, -0.2, 0, 0.2, 0.4]) shoot(t.x, t.y, a + d, sp); t.cool = 1.8 / hard; }
    else if (t.pattern === 'ring') { const n = 12, o = rnd.next(); for (let i = 0; i < n; i++) shoot(t.x, t.y, o + (i / n) * Math.PI * 2, sp * 0.8); t.cool = 2.3 / hard; }
    else if (t.pattern === 'burst') { t.burst = 5; t.burstT = 0; t.cool = 2.4 / hard; } // a quick stream of aimed shards
    else { t.spinA = (t.spinA || 0) + 0.5; for (let k = 0; k < 4; k++) shoot(t.x, t.y, t.spinA + k * Math.PI / 2, sp * 0.75); t.cool = 0.55 / hard; }
  }
  function bossFire(b, dt) {
    const sp = 4.1 * hard;
    b.stage = b.hp > b.max * 0.66 ? 1 : b.hp > b.max * 0.33 ? 2 : 3;
    if (b.stage >= 2) { // a turning spiral of glass
      b.spinA += dt * (b.stage === 3 ? 2.6 : 1.8);
      b.spiralT = (b.spiralT || 0) - dt;
      const arms = b.stage === 3 ? 4 : 3;
      if (b.spiralT <= 0) { for (let k = 0; k < arms; k++) shoot(b.x - 1, b.y, b.spinA + k * (Math.PI * 2 / arms), sp * 0.85, 0.15); b.spiralT = 0.12; }
    }
    b.cool -= dt;
    if (b.cool <= 0) {
      if (b.stage === 1 || b.stage === 3) { const n = b.stage === 3 ? 24 : 18, o = rnd.next(); for (let i = 0; i < n; i++) shoot(b.x - 1, b.y, o + (i / n) * Math.PI * 2, sp * 0.75, 0.16); }
      const a = aimAt(b.x - 1, b.y); for (const d of [-0.3, -0.15, 0, 0.15, 0.3]) shoot(b.x - 1, b.y, a + d, sp * 1.25, 0.14);
      b.cool = (b.stage === 1 ? 1.25 : b.stage === 2 ? 1.4 : 0.95) / hard;
    }
  }
  function hurtPode() {
    if (S.inv > 0 || S.dead || S.won) return;
    if (S.shield > 0) { S.shield--; S.inv = 1.6; emit('beanSkin', {}); return; }
    S.hearts--; S.inv = 1.6;
    endCombo(true);
    emit('spaceHit', { hearts: S.hearts });
    if (S.hearts <= 0) { S.dead = true; S.phase = 'dead'; S.phaseT = 0; emit('spaceDead', {}); }
  }
  // the fat dude hits a table: guy-to-table damage, with a short cooldown per table so one pass counts once
  function guyHits(target, dmg) {
    const last = S.guy.hitCool.get(target.id) || -9;
    if (S.t - last < 0.35) return false;
    S.guy.hitCool.set(target.id, S.t);
    // the storm table is shielded while three or more of its minions are still up
    if (target.jupiter && minionsUp() >= 3) { dmg = Math.max(1, Math.round(dmg / 3)); emit('shielded', { x: target.x, y: target.y }); }
    target.hp -= dmg;
    addCombo(1, (target.kind === 'boss' ? 80 : 60) * hard);
    emit('tableHit', { id: target.id, boss: target.kind === 'boss', x: target.x, y: target.y, hp: target.hp });
    if (target.hp <= 0) {
      // the sideways table split in two: one half down, the other still going
      if (target.kind === 'boss' && target.ice && (target === S.twin ? S.boss && S.boss.hp > 0 : S.twin && S.twin.hp > 0)) {
        if (target === S.twin) S.twin = null; else { S.boss = S.twin; S.twin = null; }
        S.score += Math.round(3000 * hard); emit('halfDown', { x: target.x, y: target.y, pts: Math.round(3000 * hard) });
        return true;
      }
      if (target.kind === 'boss') { S.twin = null; const pts = Math.round((target.ice ? 18000 : target.jupiter ? 14000 : target.monster ? 9000 : 5000) * hard); S.score += pts; S.won = true; S.phase = 'win'; S.phaseT = 0; S.bullets = []; S.tables = []; S.strikes = []; emit('bossDown', { x: target.x, y: target.y, pts, monster: !!target.monster, jupiter: !!target.jupiter, ice: !!target.ice }); return true; }
      const pts = Math.round(300 * hard * S.cmult); S.score += pts; emit('tableDown', { x: target.x, y: target.y, pts, mult: S.cmult });
    }
    return true;
  }

  function step(dt, inp = {}) {
    S.t += dt; S.phaseT += dt;
    if (S.inv > 0) S.inv -= dt;
    if (S.comboT > 0) { S.comboT -= dt; if (S.comboT <= 0) endCombo(false); }
    if (S.perfectT > 0) S.perfectT -= dt;
    const P = S.pode, G = S.guy;
    if (S.phase === 'intro') { if (S.phaseT > 1.2) startWave(); }
    // pode flies: arrows / WASD, a little momentum so it feels like floating
    if (S.phase !== 'dead') {
      const ax = (inp.right ? 1 : 0) - (inp.left ? 1 : 0), ay = (inp.up ? 1 : 0) - (inp.down ? 1 : 0);
      const n = len(ax, ay) || 1, speed = 6.5 * (1 + 0.12 * (perks.legs || 0));
      // on Uranus pode's on ice: he speeds up and slows down slowly, and slides
      // (steering still bites, but let go and he glides a long way)
      const grip = S.stage === 'uranus' ? (ax || ay ? 7 : 1.6) : 10;
      P.vx += ((ax / n) * speed - P.vx) * Math.min(1, dt * grip);
      P.vy += ((ay / n) * speed - P.vy) * Math.min(1, dt * grip);
      // and the wind blows sideways, switching every so often
      if (S.stage === 'uranus' && (S.phase === 'waves' || S.phase === 'boss')) {
        S.gust.t -= dt;
        if (S.gust.t <= 0) { S.gust.dir *= -1; S.gust.t = 6 + rnd.next() * 3; emit('gust', { dir: S.gust.dir }); }
        P.vx += S.gust.dir * 0.6 * dt;
      }
      // Jupiter's gravity drags pode down: hold up to stay level
      const sink = S.stage === 'jupiter' && S.phase !== 'intro' && S.phase !== 'win' ? 1.6 : 0;
      P.x = clamp(P.x + P.vx * dt, -SPACE.w + 0.6, SPACE.w - 0.6);
      P.y = clamp(P.y + (P.vy - sink) * dt, -SPACE.h + 0.6, SPACE.h - 0.6);
    }
    // the fat dude
    // SUPER SLING MODE: hold spin any time. if he's off flying, the tether yanks him straight back into the whirl
    if (!inp.spin) S.spinLock = false; // after a sling, let go of spin before the next one
    if (inp.spin && !S.spinLock && (G.mode === 'flung' || G.mode === 'return')) {
      G.mode = 'held'; G.ang = Math.atan2(G.y - P.y, G.x - P.x); S.flail = Math.max(S.flail, 0.35); G.juggle = 0; G.bounces = 0; G.perfect = false; emit('yank', {});
    }
    const spinning = !!inp.spin && !S.spinLock && G.mode === 'held';
    S.flail = spinning ? Math.min(1, S.flail + dt * 4) : Math.max(0, S.flail - dt * 3);
    const targets = [...S.tables.filter((t) => t.hp > 0), ...(S.boss && S.boss.hp > 0 ? [S.boss] : []), ...(S.twin && S.twin.hp > 0 ? [S.twin] : [])];
    // the wind-up: holding spin whirls pode round and the fat dude speeds up the longer it's held
    if (spinning) {
      if (S.windT === 0) { S.windDir = inp.spinDir || S.windDir || 1; S.perfectDone = false; S.perfectT = 0; }
      S.windT += dt; S.wind = Math.min(1, S.wind + dt * 0.9);
      if (S.wind >= 1 && !S.perfectDone) { S.perfectDone = true; S.perfectT = T.perfectWindow; emit('slingReady', {}); }
      if (S.windT >= 0.25 && !S.superOn) { S.superOn = true; emit('superSling', {}); }
    }
    const letGo = (!inp.spin && S.windT > 0) || (inp.fling && S.windT > 0);
    if (letGo && G.mode === 'held') {
      if (S.windT >= 0.3 && S.flail > 0.3) {
        // sling him out the way he's swinging, nudged toward a table if one's close to that line
        let a = G.ang + S.windDir * Math.PI / 2;
        let best = null, bd = 0.7;
        for (const t of targets) { const ta = Math.atan2(t.y - G.y, t.x - G.x); const d = Math.abs(Math.atan2(Math.sin(ta - a), Math.cos(ta - a))); if (d < bd) { bd = d; best = ta; } }
        if (best !== null) a += Math.atan2(Math.sin(best - a), Math.cos(best - a)) * 0.6;
        const power = S.wind, perfect = S.perfectT > 0;
        const v = (14 + 12 * power) * (perfect ? 1.15 : 1);
        G.vx = Math.cos(a) * v; G.vy = Math.sin(a) * v; G.mode = 'flung'; G.t = 0; G.sling = 1 + Math.round(power * 2); // 1-3 damage
        // a strong sling ricochets on from table to table; a perfect one hits harder and bounces once more
        G.perfect = perfect; G.bounces = G.sling - 1 + (perfect ? 1 : 0); G.juggle = 0; G.hitThrow = false; G.lastHit = null;
        emit('sling', { power, perfect, x: G.x, y: G.y });
        if (inp.spin) S.spinLock = true;
      }
      S.windT = 0; S.wind = 0; S.superOn = false; S.perfectT = 0;
    } else if (!spinning) { S.windT = 0; S.wind = Math.max(0, S.wind - dt * 2); S.superOn = false; }
    if (inp.fling && G.hitThrow && (G.mode === 'flung' || G.mode === 'return')) {
      // JUGGLE: he hit something, he's still in the air: fling him on at the next table, a little harder each time
      const t = nextTarget(G, targets);
      if (t) { G.juggle = (G.juggle || 0) + 1; G.hitThrow = false; launchAt(G, t, 18 + 2 * Math.min(4, G.juggle)); G.bounces = 0; emit('juggle', { n: G.juggle + 1, x: G.x, y: G.y }); }
    } else if (inp.fling && G.mode === 'held' && S.flail < 0.3) {
      // auto-aim at the nearest table (the dodging is the hard part)
      let best = null, bd = 1e9;
      for (const t of targets) { const d = len(t.x - P.x, t.y - P.y); if (d < bd) { bd = d; best = t; } }
      const a = best ? Math.atan2(best.y - G.y, best.x - G.x) : (P.vx < -0.5 ? Math.PI : 0);
      G.vx = Math.cos(a) * 17; G.vy = Math.sin(a) * 17; G.mode = 'flung'; G.t = 0; G.sling = 0;
      G.juggle = 0; G.bounces = 0; G.perfect = false; G.hitThrow = false; G.lastHit = null;
      emit('fling', {});
    }
    if (G.mode === 'held') {
      if (S.flail > 0.05) {
        // whirl him round pode on the tether
        G.ang += dt * (8 + 6 * S.flail + 10 * S.wind) * S.windDir;
        const r = 1.0 + 0.9 * S.flail + 0.3 * S.wind;
        G.x = P.x + Math.cos(G.ang) * r; G.y = P.y + Math.sin(G.ang) * r;
      } else {
        const hx = P.x + 0.95, hy = P.y - 0.15;
        G.x += (hx - G.x) * Math.min(1, dt * 12); G.y += (hy - G.y) * Math.min(1, dt * 12);
        G.ang = Math.atan2(G.y - P.y, G.x - P.x);
      }
      G.spin += dt * (S.flail * 14);
    } else if (G.mode === 'flung') {
      G.t += dt; G.x += G.vx * dt; G.y += G.vy * dt; G.spin += dt * 16;
      if (G.t > (G.sling ? 1.0 : 0.75) || Math.abs(G.x) > SPACE.w + 1.5 || Math.abs(G.y) > SPACE.h + 1.5) G.mode = 'return';
    } else if (G.mode === 'return') {
      const dx = P.x - G.x, dy = P.y - G.y, d = len(dx, dy) || 1;
      G.vx += ((dx / d) * 20 - G.vx) * Math.min(1, dt * 8); G.vy += ((dy / d) * 20 - G.vy) * Math.min(1, dt * 8);
      G.x += G.vx * dt; G.y += G.vy * dt; G.spin += dt * 10;
      if (d < 0.9) { G.mode = 'held'; emit('catch', { juggle: G.juggle || 0 }); G.juggle = 0; G.hitThrow = false; G.bounces = 0; G.perfect = false; }
    }
    // pode himself spins with the whirl, and settles back upright when he stops
    if (G.mode === 'held' && S.flail > 0.05) P.spin += dt * (6 + 16 * S.wind) * S.windDir * S.flail; // faster the longer he winds up
    else { const up = Math.round(P.spin / (Math.PI * 2)) * Math.PI * 2; P.spin += (up - P.spin) * Math.min(1, dt * 8); }
    // the guy smashes what he touches: hard when flung, a bit when flailed
    if (G.mode !== 'held' || S.flail > 0.3) {
      const dmg = G.mode === 'flung' ? (G.sling ? 2 + G.sling : 2) + Math.min(3, G.juggle || 0) + (G.perfect ? 2 : 0) + (perks.sling || 0) : 1;
      for (const t of targets) if (len(t.x - G.x, t.y - G.y) < t.r + 0.6) {
        if (!guyHits(t, dmg) || G.mode !== 'flung') continue;
        G.hitThrow = true; G.lastHit = t.id;
        const live = targets.filter((x) => x.hp > 0);
        const next = G.bounces > 0 ? nextTarget(G, live) : null;
        if (next && next.id !== t.id) { G.bounces--; launchAt(G, next, Math.max(16, len(G.vx, G.vy))); emit('ricochet', { x: G.x, y: G.y }); }
        else G.mode = 'return';
        break;
      }
    }
    // the flail swats glass shards out of the air
    if (S.flail > 0.3 || G.mode !== 'held') {
      const before = S.bullets.length;
      S.bullets = S.bullets.filter((b) => len(b.x - G.x, b.y - G.y) > 0.62 + b.r);
      if (S.bullets.length < before) { const n = before - S.bullets.length; addCombo(n, 15 * n * hard); emit('swat', { n }); }
    }
    // tables drift to their spot, bob about, and shoot
    if (S.phase === 'waves') {
      S.spawnT -= dt;
      if (S.toSpawn > 0 && S.spawnT <= 0) { spawnTable(); S.toSpawn--; S.spawnT = Math.max(0.5, 1.4 - 0.1 * S.wave); }
    }
    for (const t of S.tables) {
      if (t.hp <= 0) continue;
      t.drift += dt;
      if (t.minion && S.boss && S.boss.hp > 0) {
        // minions ride a ring round the storm table
        const b = S.boss, a = b.orbitA + t.slot * (Math.PI * 2 / MINIONS);
        const hx = b.x + Math.cos(a) * 3.4, hy = b.y + Math.sin(a) * 2.6;
        t.x += (hx - t.x) * Math.min(1, dt * 4); t.y += (hy - t.y) * Math.min(1, dt * 4);
        t.cool -= dt;
        if (t.cool <= 0 && t.x < SPACE.w - 0.2) { shoot(t.x, t.y, aimAt(t.x, t.y), 3.8 * hard, 0.12, b.stage >= 4 ? 0.9 : 0); t.cool = (b.stage >= 4 ? 1.1 : 1.7) + rnd.next() * 0.8; }
        continue;
      }
      const hx = t.home.x + Math.sin(t.drift * 0.7) * 0.9, hy = t.home.y + Math.cos(t.drift * 0.9) * 0.7;
      t.x += (hx - t.x) * Math.min(1, dt * 1.4); t.y += (hy - t.y) * Math.min(1, dt * 1.4);
      t.cool -= dt;
      if (t.cool <= 0 && t.x < SPACE.w - 0.2) fire(t);
      if (t.burst > 0) { t.burstT -= dt; if (t.burstT <= 0) { shoot(t.x, t.y, aimAt(t.x, t.y), 3.9 * hard * 1.3, 0.12); t.burst--; t.burstT = 0.09; } }
    }
    S.tables = S.tables.filter((t) => t.hp > 0);
    if (S.phase === 'waves' && S.toSpawn === 0 && !S.tables.length) {
      if (S.wave < S.waves.length) startWave(); else if (S.stage === 'mars') spawnMonster(); else if (S.stage === 'jupiter') spawnStorm(); else if (S.stage === 'uranus') spawnIce(); else spawnBoss();
    }
    if (S.boss && S.boss.hp > 0 && S.phase === 'boss') {
      const b = S.boss; b.t += dt;
      const hx = b.monster ? 4.3 + Math.sin(b.t * 0.4) * 0.5 : b.jupiter ? 2.6 + Math.sin(b.t * 0.3) * 1.2 : b.ice ? 3.4 + Math.sin(b.t * 0.33) * 1.2 : 5.2 + Math.sin(b.t * 0.6) * 0.8;
      const hy = b.monster ? 0.6 + Math.sin(b.t * 0.35) * 1.6 : b.jupiter ? 0.4 + Math.sin(b.t * 0.28) * 1.3 : b.ice ? (b.half ? -1.6 : 0.3) + Math.sin(b.t * 0.4) * 1.2 : Math.sin(b.t * 0.45) * 2.6;
      b.x += (hx - b.x) * Math.min(1, dt * 1.2); b.y += (hy - b.y) * Math.min(1, dt * 1.6);
      if (b.x < SPACE.w) { if (b.ice) iceFire(b, dt, true); else (b.monster ? monsterFire : b.jupiter ? stormFire : bossFire)(b, dt); }
      // the other half of the sideways table, once it's split
      if (S.twin && S.twin.hp > 0) {
        const w = S.twin; w.t += dt;
        const tx = 3.0 + Math.sin(w.t * 0.37) * 1.4, ty = 1.8 + Math.sin(w.t * 0.45) * 1.3;
        w.x += (tx - w.x) * Math.min(1, dt * 1.4); w.y += (ty - w.y) * Math.min(1, dt * 1.6);
        iceFire(w, dt, false);
        if (len(w.x - P.x, w.y - P.y) < w.r + 0.4) hurtPode();
      }
      // phase 3 on, the storm eye pulls pode in
      if (b.jupiter && b.stage >= 3 && S.phase === 'boss') { const dx = b.x - P.x, dy = b.y - P.y, d = len(dx, dy) || 1; P.x = clamp(P.x + (dx / d) * 2.6 * dt, -SPACE.w + 0.6, SPACE.w - 0.6); P.y = clamp(P.y + (dy / d) * 2.6 * dt, -SPACE.h + 0.6, SPACE.h - 0.6); }
      // ramming the boss hurts
      if (len(b.x - P.x, b.y - P.y) < b.r + 0.4) hurtPode();
    }
    // glass shards fly and hit pode
    for (const b of S.bullets) {
      if (b.home > 0) { // homing shards bend toward pode for a short while
        b.home -= dt;
        const sp = Math.hypot(b.vx, b.vy), want = Math.atan2(S.pode.y - b.y, S.pode.x - b.x), cur = Math.atan2(b.vy, b.vx);
        const na = cur + clamp(Math.atan2(Math.sin(want - cur), Math.cos(want - cur)), -1.6 * dt, 1.6 * dt);
        b.vx = Math.cos(na) * sp; b.vy = Math.sin(na) * sp;
      }
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    }
    S.bullets = S.bullets.filter((b) => b.life > 0 && Math.abs(b.x) < SPACE.w + 2 && Math.abs(b.y) < SPACE.h + 2);
    // lightning: after the warning it strikes the whole column
    for (const k of S.strikes) {
      if (k.warn > 0) { k.warn -= dt; if (k.warn <= 0) emit('strike', { x: k.x }); }
      else { k.hot -= dt; if (S.phase === 'boss' && Math.abs(S.pode.x - k.x) < 0.55) hurtPode(); }
    }
    S.strikes = S.strikes.filter((k) => k.warn > 0 || k.hot > 0);
    if (S.phase === 'win' || S.phase === 'dead') S.strikes = [];
    if (S.phase !== 'win' && S.phase !== 'dead') {
      for (const b of S.bullets) if (len(b.x - P.x, b.y - P.y) < 0.42 + b.r) { hurtPode(); b.life = 0; break; }
      for (const t of S.tables) if (len(t.x - P.x, t.y - P.y) < t.r + 0.35) hurtPode();
    }
    if ((S.phase === 'win' || S.phase === 'dead') && S.combo) endCombo(S.phase === 'dead');
    if (S.phase === 'win' && S.phaseT > 2.6 && !S.done) { S.done = true; emit('spaceDone', { won: true, score: S.score }); }
    if (S.phase === 'dead' && S.phaseT > 1.6 && !S.done) { S.done = true; emit('spaceDone', { won: false, score: S.score }); }
  }
  return { state: S, step };
}
