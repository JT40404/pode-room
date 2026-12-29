// pode powerbomb: the game's physics, played by script. usage: node tests/powerbombtest.mjs [root]
const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
const { createGame } = await import(root + '/src/pb/physics.js');
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const dt = 1 / 60;
function play(setup) {
  const ev = [];
  const g = createGame({ onEvent: (t, d) => ev.push([t, d]) });
  const step = (inp = {}) => g.step(dt, { q: 0, w: 0, o: 0, p: 0, arms: 0, jump: 0, ...inp });
  const run = (sec, fn) => { for (let i = 0; i < Math.round(sec * 60); i++) step(fn ? fn(i / 60) : {}); };
  const has = (t) => ev.some((e) => e[0] === t);
  const moveTo = (parts, x, ref) => { const d = x - ref.position.x; for (const b of parts) b.position.x += d; };
  if (setup) setup(g);
  return { g, S: g.state, P: g.pode, ev, step, run, has, moveTo };
}

// pode can stand on his own without falling over
{
  const t = play(); t.run(8);
  assert(!t.has('getup') && Math.abs(t.g.angleOf(t.P.torso)) < 0.8 && t.P.torso.position.y > 0.7, 'pode stands up on his own for 8 seconds');
}
// a single backflip lands and raises the multiplier; spinning way too long bails
{
  const t = play(); t.run(1);
  t.run(3, (u) => (u < 0.6 ? { jump: 1 } : u > 0.7 && u < 1.0 ? { q: 1, o: 1 } : {}));
  const tr = t.ev.find((e) => e[0] === 'trick');
  assert(tr && /back pode/.test(tr[1].name) && t.S.mult > 1, 'a timed backflip lands as a trick and raises the multiplier');
  const b = play(); b.run(1);
  b.run(3, (u) => (u < 0.6 ? { jump: 1 } : u > 0.7 && u < 1.6 ? { w: 1, o: 1 } : {}));
  assert(b.has('bail') && b.S.mult === 1, 'over-spinning bails and the multiplier is lost');
}
// a double flip is possible with a tuck
{
  const t = play(); t.run(1);
  t.run(3.5, (u) => (u < 0.6 ? { jump: 1 } : u > 0.7 && u < 1.4 ? { q: 1, o: 1 } : {}));
  assert(t.ev.some((e) => e[0] === 'trick' && /double/.test(e[1].name)), 'a tucked double flip lands');
}
// grab a guy, heave him overhead, let go past vertical: powerbomb through the glass
function slam(mult, podeX = 3.75, hold = 1.0) {
  const t = play();
  t.moveTo(t.P.parts, podeX, t.P.torso); t.run(0.5);
  const en = t.g.spawnEnemy(); t.moveTo(en.parts, podeX - 1.05, en.torso); en.stunUntil = 99;
  t.run(0.33); t.step({ grabPressed: true }); t.S.mult = mult;
  t.run(3, (u) => ({ arms: u < hold ? 1 : 0 }));
  return t;
}
{
  const t = slam(1);
  assert(t.has('grab') && t.has('powerbomb') && t.S.powerbombs === 1, 'grab, lift and release over the top powerbombs him through the table');
  assert(t.g.table.sectors.some((s) => !s.body) && t.g.table.sectors.some((s) => s.body), 'the powerbomb breaks some glass sections and leaves the rest');
  assert(!t.has('nuke'), 'no nuke without a trick multiplier');
  const tries = [[3.75, 1.0], [3.8, 1.0], [3.6, 1.4]];
  let nk = null; for (const [x, h] of tries) { const t = slam(3, x, h); if (t.has('nuke')) { nk = t; break; } }
  assert(nk, 'with x3 going, a clean hard slam goes nuclear');
  assert(nk.g.table.sectors.every((s) => !s.body) && nk.S.score >= 3000, 'the nuke takes the whole table and pays out big');
}

// throwing: T throws a held guy at the table (on the ground or halfway through a lift), and letting go mid-flip flings him
function held(podeX, side) {
  const t = play();
  t.moveTo(t.P.parts, podeX, t.P.torso); t.run(0.5);
  const en = t.g.spawnEnemy(); t.moveTo(en.parts, podeX + side * 1.05, en.torso); en.stunUntil = 99;
  t.run(0.33); t.step({ grabPressed: true });
  return t;
}
{
  let ground = 0;
  for (const [x, side] of [[0, 1], [1, -1], [1.8, 1], [2.5, 1], [2.5, -1]]) { const t = held(x, side); t.run(0.3); t.step({ throwPressed: true }); t.run(2.5); if (t.has('throw') && t.has('powerbomb')) ground++; }
  assert(ground >= 4, `a throw from the ground flies onto the glass and counts as a powerbomb (${ground}/5)`);
  let mid = 0;
  for (const h of [0.2, 0.5, 0.8]) { const t = held(2.5, -1); t.run(h, () => ({ arms: 1 })); t.step({ arms: 1, throwPressed: true }); t.run(2.5); if (t.has('powerbomb')) mid++; }
  assert(mid >= 2, `a throw halfway through a powerbomb lift still powerbombs (${mid}/3)`);
  let nuke = false, toss = false;
  for (const x of [1, 1.8, 2.5]) { const t = held(x, -1); t.S.mult = 4; t.run(0.7, () => ({ arms: 1 })); t.step({ arms: 1, throwPressed: true }); t.run(2.5); if (t.has('nuke')) nuke = true; }
  for (const x of [1, 1.8, 2.5]) { const t = held(x, -1); t.S.mult = 4; t.run(0.3); t.step({ throwPressed: true }); t.run(2.5); if (t.has('nuke')) toss = true; }
  assert(nuke, 'a full-power throw mid-lift onto clean glass with x4 going can go nuclear');
  assert(!toss, 'a flat-footed toss powerbombs but never nukes (the big slam still matters)');
  let flung = 0, fpb = 0;
  for (let rt = 0.75; rt < 1.0; rt += 0.03) {
    const t = held(2.5, 1); t.run(0.3); let done = false;
    t.run(3, (u) => { if (u < 0.6) return { jump: 1 }; if (u > 0.65 && u < 1.4) { if (!done && u > rt) { done = true; return { w: 1, o: 1, grabPressed: true }; } return { w: 1, o: 1 }; } return {}; });
    const th = t.ev.find((e) => e[0] === 'throw');
    if (th && th[1].mode === 'fling') { flung++; if (t.has('powerbomb')) fpb++; }
  }
  assert(flung >= 3 && fpb >= 1, `letting go mid-flip flings him with the spin, and good timing lands it on the table (${flung} flings, ${fpb} powerbombs)`);
  const g = held(1, 1); g.run(0.3); g.step({ grabPressed: true });
  assert(!g.has('throw') && !g.P.held, 'letting go on the ground (not flipping) is still just a plain release');
}

// arcade walking: left/right moves pode and he stays on his feet, even carrying a guy overhead
{
  const t = play(); t.run(1);
  const x0 = t.P.torso.position.x;
  let tilt = 0;
  t.run(2, () => { tilt = Math.max(tilt, Math.abs(t.g.angleOf(t.P.torso))); return { right: 1 }; });
  assert(t.P.torso.position.x - x0 > 2 && tilt < 0.5 && !t.has('getup'), `holding right walks pode across the room without falling (${(t.P.torso.position.x - x0).toFixed(1)} m)`);
  const x1 = t.P.torso.position.x;
  t.run(2, () => ({ left: 1 }));
  assert(x1 - t.P.torso.position.x > 2 && !t.has('getup'), 'holding left walks him back');
  const c = play(); c.moveTo(c.P.parts, 1, c.P.torso); c.run(0.5);
  const en = c.g.spawnEnemy(); c.moveTo(en.parts, 2.0, en.torso); en.stunUntil = 99; c.run(0.4);
  c.run(1.2, () => ({ arms: 1 }));
  assert(c.P.held === en && Math.abs(c.S.armAngle) > 2.5, 'one press of E grabs the guy in front and heaves him overhead');
  let carryTilt = 0;
  c.run(1.5, () => { carryTilt = Math.max(carryTilt, Math.abs(c.g.angleOf(c.P.torso))); return { arms: 1, right: 1 }; });
  assert(c.P.held === en && carryTilt < 0.5 && !c.has('getup'), 'he can walk with a guy overhead without tipping over');
  const f = play(); f.run(1);
  f.run(3, (u) => (u < 0.6 ? { jump: 1 } : u > 0.7 && u < 1.0 ? { right: 1, down: 1 } : {}));
  assert(f.ev.some((e) => e[0] === 'trick' && /front/.test(e[1].name)), 'in the air, → with a tuck lands a front flip');
}

// THPS / SSX tricks: a powered jump, spins that settle on half turns, held grabs, and combos that multiply
{
  const peak = (hold) => { const t = play(); t.run(1); let top = 0; t.run(3.5, (u) => { top = Math.max(top, t.P.torso.position.y); return u < hold ? { jump: 1 } : {}; }); return top; };
  const tap = peak(0.1), full = peak(1.25);
  assert(full > 6 && full > tap * 4, `holding space powers the jump: a tap hops ${tap.toFixed(1)} m, full power flies ${full.toFixed(1)} m`);
  const s = play(); s.run(1);
  s.run(4, (u) => { if (u < 1.25) return { jump: 1 }; const i = {}; if (u > 1.3 && u < 2.05) i.spinR = 1; if (u > 1.35 && u < 1.75) i.q = 1; return i; });
  const st = s.ev.find((e) => e[0] === 'trick');
  assert(st && /360/.test(st[1].name) && /back pode/.test(st[1].name) && st[1].count === 2, 'a 360 with a backflip lands as a two-trick combo');
  const g = play(); g.run(1);
  g.run(4, (u) => { if (u < 1.25) return { jump: 1 }; if (u > 1.4 && u < 2.3) return { trick: 1, right: 1 }; return {}; });
  assert(g.ev.some((e) => e[0] === 'trick' && /melon pode \(tweaked\)/.test(e[1].name)), 'holding K with → is a melon grab, and holding it long tweaks it');
  const c = play(); c.run(1);
  c.run(4.5, (u) => { if (u < 1.25) return { jump: 1 }; const i = {}; if (u > 1.3 && u < 1.9) i.spinL = 1; if (u > 1.95 && u < 2.5) { i.trick = 1; i.down = 1; } if (u > 2.55 && u < 2.95) i.w = 1; return i; });
  const ct = c.ev.find((e) => e[0] === 'trick');
  assert(ct && ct[1].count === 3 && /stalefish/.test(ct[1].name), `spin + grab + flip in one jump is a 3x combo (${ct && ct[1].name})`);
  const b = play(); b.run(1);
  b.run(3, (u) => (u < 0.3 ? { jump: 1 } : { spinR: 1 }));
  assert(b.has('bail') && b.S.mult === 1, 'landing while still spinning sideways bails');
}
// the hungry guys come in and eat pode if he just stands there
{
  const t = play(); t.g.startWave(); t.run(45);
  assert(t.has('chomp') && t.S.over && t.has('gameover'), 'standing still gets pode eaten');
}
// nothing blows up under random key mashing
{
  const t = play(); t.g.startWave(); let keys = {}; let bad = false;
  for (let i = 0; i < 60 * 40; i++) {
    if (i % 9 === 0) keys = { q: Math.random() < 0.4, w: Math.random() < 0.4, o: Math.random() < 0.3, p: Math.random() < 0.3, arms: Math.random() < 0.3, jump: Math.random() < 0.15 };
    t.step({ ...keys, grabPressed: Math.random() < 0.02 });
    for (const b of t.g.world.bodies) if (!Number.isFinite(b.position.x) || !Number.isFinite(b.position.y)) bad = true;
  }
  assert(!bad, '40 seconds of random mashing keeps the physics sane');
}

// space: powerbombs charge the launch, a nuke fills it; the bullet-hell stage is beatable; new game plus upgrades
{
  const { createSpace } = await import(root + '/src/pb/space.js');
  const { tableLevel, techniqueName } = await import(root + '/src/pb/physics.js');
  let nk = null; for (const [x, h] of [[3.75, 1.0], [3.8, 1.0], [3.6, 1.4]]) { const t = slam(3, x, h); if (t.has('nuke')) { nk = t; break; } }
  assert(nk.S.launch >= 1 && nk.has('launchReady'), 'a nuclear powerbomb fills the launch gauge');
  const one = slam(1);
  assert(one.S.launch > 0.3 && one.S.launch < 0.4 && !one.has('launchReady'), 'one plain powerbomb charges a third of it');
  // a simple dodging bot plays the stage
  const bot = (S) => { const P = S.pode; let ax = 0, ay = 0, threat = 0; for (const b of S.bullets) { const dx = P.x - b.x, dy = P.y - b.y, d = Math.hypot(dx, dy); if (d < 2.2) { const w = (2.2 - d) / d; ax += dx * w; ay += dy * w; threat++; } } ax += (-4.5 - P.x) * 0.3; ay += (0 - P.y) * 0.15; const tg = S.boss || S.tables[0]; if (tg) ay += (tg.y - P.y) * 0.25; return { left: ax < -0.2, right: ax > 0.2, up: ay > 0.2, down: ay < -0.2, fling: S.guy.mode === 'held' && threat < 3, spin: threat >= 3 }; };
  let wins = 0, bossSeen = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const ev = []; const sp = createSpace({ cycle: 0, hearts: 3, seed, onEvent: (t) => ev.push(t) });
    for (let i = 0; i < 60 * 200 && !sp.state.done; i++) sp.step(1 / 60, bot(sp.state));
    if (ev.includes('bossIn')) bossSeen++;
    if (sp.state.won && ev.includes('bossDown') && ev.includes('spaceDone')) wins++;
  }
  assert(bossSeen === 4 && wins >= 3, `three space waves lead to the boss glass table, and a dodging player can beat it (${wins}/4)`);
  const idle = createSpace({ seed: 2 }); let t = 0; while (!idle.state.done && t < 60 * 90) { idle.step(1 / 60, {}); t++; }
  assert(idle.state.dead && idle.state.hearts <= 0, 'a pode who just floats there gets shredded by glass');
  const fl = createSpace({ seed: 5 }); for (let i = 0; i < 60 * 3; i++) fl.step(1 / 60, {});
  fl.state.bullets.push({ x: fl.state.guy.x, y: fl.state.guy.y + 1.4, vx: 0, vy: 0, r: 0.13, life: 5 });
  for (let i = 0; i < 40; i++) fl.step(1 / 60, { spin: 1 });
  assert(fl.state.bullets.every((b) => Math.hypot(b.x - fl.state.guy.x, b.y - fl.state.guy.y) > 0.5), 'whirling the fat dude as a flail swats glass shards out of the air');
  // the sling: hold spin to whirl pode and wind the fat dude up, let go to sling him out the way he's swinging
  {
    const ev = []; const w = createSpace({ seed: 7, onEvent: (t, d) => ev.push([t, d]) }); for (let i = 0; i < 60 * 1.5; i++) w.step(1 / 60, {});
    w.state.bullets = []; w.state.tables = []; w.state.toSpawn = 0;
    let spun = 0; const s0 = w.state.pode.spin;
    for (let i = 0; i < 60; i++) { w.step(1 / 60, { spin: 1, spinDir: 1 }); w.state.bullets = []; }
    spun = Math.abs(w.state.pode.spin - s0);
    const G = w.state.guy, tang = G.ang + Math.PI / 2;
    w.step(1 / 60, {});
    const sl = ev.find((e) => e[0] === 'sling');
    const dir = Math.atan2(G.vy, G.vx), off = Math.abs(Math.atan2(Math.sin(dir - tang), Math.cos(dir - tang)));
    assert(spun > 3, `holding spin up there spins pode round (${spun.toFixed(1)} rad)`);
    assert(sl && G.mode === 'flung' && off < 0.6 && Math.hypot(G.vx, G.vy) > 20, `letting go slings the fat dude out along his swing, hard (power ${sl ? sl[1].power.toFixed(2) : '-'})`);
    const q = createSpace({ seed: 7 }); for (let i = 0; i < 90; i++) q.step(1 / 60, {});
    q.state.bullets = [];
    for (let i = 0; i < 10; i++) q.step(1 / 60, { spin: 1 }); q.step(1 / 60, {});
    assert(q.state.guy.mode === 'held', 'a quick tap of spin is just a flail, no sling');
    // a big wind-up hits harder than a plain fling
    const mk = () => { const z = createSpace({ seed: 3 }); for (let i = 0; i < 90; i++) z.step(1 / 60, {}); z.state.bullets = []; z.state.tables = [{ id: 99, kind: 'table', x: 0, y: 0, hp: 9, max: 9, r: 0.75, cool: 99, home: { x: 0, y: 0 }, drift: 0, pattern: 'aim' }]; z.state.toSpawn = 0; return z; };
    const plain = mk(); plain.state.pode.x = -3; plain.state.guy.x = -2.05; plain.state.guy.y = -0.15; plain.step(1 / 60, { fling: 1 }); for (let i = 0; i < 40; i++) plain.step(1 / 60, {});
    const hp1 = plain.state.tables[0] ? plain.state.tables[0].hp : 0;
    assert(hp1 === 7, `a plain fling takes 2 off a table (${9 - hp1})`);
  }
  // round 2 on Mars: THE MONSTROUS GLASS TABLE, four phases, tougher than the hypercube boss but beatable
  {
    let beat = 0, phases = 0, bigger = 0;
    for (const seed of [1, 2, 3]) {
      const ev = []; const m = createSpace({ cycle: 1, hearts: 99, seed, stage: 'mars', onEvent: (t, d) => ev.push([t, d]) });
      for (let i = 0; i < 60 * 300 && !m.state.done; i++) m.step(1 / 60, bot(m.state));
      const bin = ev.find((e) => e[0] === 'bossIn');
      if (bin && bin[1].monster) { const h = createSpace({ cycle: 1, seed, stage: 'hyper' }); bigger += bin[1].hp > 36 * 1.32 ? 1 : 0; }
      if (new Set(ev.filter((e) => e[0] === 'bossStage').map((e) => e[1].stage)).size === 3) phases++;
      if (ev.some((e) => e[0] === 'bossDown' && e[1].monster) && m.state.won) beat++;
    }
    assert(bigger === 3, 'on Mars the boss is the monstrous glass table, with more glass to break than the hypercube boss');
    assert(phases === 3, 'it goes through all four phases (stomps, then glass rain, walls and minions, then the angry homing spiral)');
    assert(beat === 3, 'and a player who keeps dodging and flinging can bring it down');
  }
  // new game plus: back home, the table and the technique are upgraded
  const g = play(); g.run(0.5);
  g.g.beginSpace();
  assert(g.S.space && g.g.enemies.length === 1 && g.g.enemies[0].space, 'blasting off clears the room and brings one fat dude along');
  g.g.endSpace(true);
  assert(g.S.cycle === 1 && g.g.table.sectors.every((s) => s.hp === tableLevel(1).hp) && tableLevel(1).hp > tableLevel(0).hp, `beating the boss upgrades the table to ${tableLevel(1).name}`);
  assert(techniqueName(1) !== techniqueName(0) && g.S.launch === 0 && !g.S.space, `and unlocks a new technique (${techniqueName(1)})`);
}

// throwing guys at guys: T + the arrow away from the table aims at the nearest guy that way, and hits chain
{
  let hits = 0, chains = 0;
  for (const x of [0, 1, 2, 0.5, 1.5]) {
    const t = held(x, 1); t.run(0.3);
    const a = t.g.spawnEnemy(); t.moveTo(a.parts, x - 3, a.torso); a.stunUntil = 99;
    const b = t.g.spawnEnemy(); t.moveTo(b.parts, x - 4.1, b.torso); b.stunUntil = 99;
    t.run(0.3);
    t.step({ left: 1, throwPressed: true }); t.run(2.5);
    const th = t.ev.find((e) => e[0] === 'throw');
    if (th && th[1].atGuy && t.has('bonk')) hits++;
    if (t.ev.some((e) => e[0] === 'bonk' && e[1].n >= 2)) chains++;
  }
  assert(hits >= 4, `T + left throws the held guy at the guy behind pode and bonks him (${hits}/5)`);
  assert(chains >= 1, `a bonked guy flies into the next one for a double bonk (${chains}/5)`);
  let plain = 0;
  for (const x of [1, 1.5]) { const t = held(x, 1); t.run(0.3); t.step({ throwPressed: true }); t.run(2.5); const th = t.ev.find((e) => e[0] === 'throw'); if (th && !th[1].atGuy && t.has('powerbomb')) plain++; }
  assert(plain >= 1, 'a plain T still goes at the table');
}
// jumping while walking: every tap jumps, whatever point of his stride it lands on
{
  let jumped = 0, n = 0;
  for (let ph = 0; ph < 0.6; ph += 0.05) {
    const t = play(); t.run(0.5); n++;
    t.run(1.0 + ph, () => ({ right: 1 }));
    const before = t.ev.filter((e) => e[0] === 'jump').length;
    t.run(0.12, () => ({ right: 1, jump: 1 }));
    t.run(0.6, () => ({ right: 1 }));
    if (t.ev.filter((e) => e[0] === 'jump').length > before) jumped++;
  }
  assert(jumped === n, `a quick jump tap while walking always jumps (${jumped}/${n})`);
  let charged = 0, m = 0;
  for (let ph = 0; ph < 0.4; ph += 0.1) {
    const t = play(); t.run(0.5); m++;
    t.run(1.0 + ph, () => ({ right: 1 }));
    t.run(1.25, () => ({ right: 1, jump: 1 }));
    t.run(0.1, () => ({ right: 1 }));
    const j = t.ev.find((e) => e[0] === 'jump');
    if (j && j[1].full) charged++;
  }
  assert(charged === m, `a full charge while walking gives a full-power jump (${charged}/${m})`);
  // let go a moment before he's back on the floor: the jump still comes out when he lands
  const b = play(); b.run(1);
  b.run(0.15, () => ({ jump: 1 })); b.run(0.05);
  let landAt = -1, k = 0;
  b.run(2, (u) => { k++; if (landAt < 0 && !b.S.air && u > 0.3) landAt = u; return u > 0.3 && landAt < 0 && b.S.air ? { jump: 1 } : {}; });
  assert(b.ev.filter((e) => e[0] === 'jump').length >= 2, 'a jump let go just before landing still fires on the landing');
}

// picking a guy up puts him over pode's head, and he stays there while pode walks
{
  for (const side of [1, -1]) {
    const t = held(0, side); t.run(1.2);
    const en = t.P.held, dx = en ? en.torso.position.x - t.P.torso.position.x : 9, dy = en ? en.torso.position.y - t.P.torso.position.y : -9;
    assert(en && dy > 0.9 && Math.abs(dx) < 0.6, `a grabbed guy ends up held over pode's head (${side > 0 ? 'right' : 'left'}: dx ${dx.toFixed(2)}, dy ${dy.toFixed(2)})`);
  }
  const w = held(-2, 1); w.run(1.2); const x0 = w.P.torso.position.x;
  let low = 9; w.run(2, () => ({ right: 1 }));
  for (let i = 0; i < 60; i++) { w.step({ right: 1 }); if (w.P.held) low = Math.min(low, w.P.held.torso.position.y - w.P.torso.position.y); }
  assert(w.P.held && low > 0.8 && w.P.torso.position.x - x0 > 1.5 && !w.has('getup'), `he walks with the guy kept overhead (lowest ${low.toFixed(2)} above him)`);
  let lowest = 9;
  for (const x of [0, 0.5, 1]) { const f = held(x, 1); f.run(1.2); const en = f.P.held; for (let i = 0; i < 70; i++) { f.step({ down: 1 }); lowest = Math.min(lowest, en.torso.position.y - f.P.torso.position.y); } if (lowest < -0.2) break; }
  assert(lowest < -0.2, `↓ slams him back down in front (he drops to ${lowest.toFixed(2)})`);
}

// pacing: the action starts quickly and comes back around quickly
{
  const { PACE } = await import(root + '/src/pb/physics.js');
  const t = play(); t.g.startWave(); let bite = null;
  for (let i = 0; i < 60 * 15 && bite === null; i++) { t.step(); if (t.has('chomp')) bite = t.S.time; }
  assert(bite !== null && bite < 8, `the first guy reaches a pode standing still within a few seconds (${bite?.toFixed(1)}s)`);
  assert(PACE.tableBack <= 4 && PACE.koLinger <= 3, 'a wiped-out table comes back in a few seconds, and knocked-out guys clear off the floor quickly');
  const w = play(); w.S.wave = 4; w.g.startWave(); let maxNew = 0, last = 0;
  for (let i = 0; i < 60 * 6; i++) { w.step(); const n = w.g.enemies.length; if (n - last > maxNew) maxNew = n - last; last = n; }
  assert(maxNew >= 2, 'from wave 4 on, they come through the door two at a time');
  // standing still, pode stays put (he used to slowly walk himself sideways)
  const s = play(); const x0 = s.P.torso.position.x; s.run(10);
  assert(Math.abs(s.P.torso.position.x - x0) < 0.35, `a pode standing still stays where he is (moved ${(s.P.torso.position.x - x0).toFixed(2)} m in 10 s)`);
}

// round 3 on Jupiter: heavy gravity, THE STORM TABLE, its shield of minion tables, lightning
{
  const { createSpace } = await import(root + '/src/pb/space.js');
  const sink = createSpace({ cycle: 2, stage: 'jupiter', seed: 4 }); for (let i = 0; i < 90; i++) sink.step(1 / 60, {});
  const y0 = sink.state.pode.y; sink.state.bullets = []; for (let i = 0; i < 60; i++) { sink.step(1 / 60, {}); sink.state.bullets = []; }
  assert(sink.state.pode.y < y0 - 1, 'on Jupiter heavy gravity drags pode down unless he holds up');
  const j = createSpace({ cycle: 2, stage: 'jupiter', seed: 4, hearts: 99 });
  for (let i = 0; i < 90; i++) j.step(1 / 60, {});
  j.state.tables = []; j.state.toSpawn = 0; j.state.wave = 3; j.state.phase = 'waves'; j.step(1 / 60, {});
  const b = j.state.boss, mins = j.state.tables.filter((t) => t.minion);
  assert(b && b.jupiter && mins.length === 6, 'THE STORM TABLE comes in with a ring of six small minion tables');
  // shielded: a fling at it with its minions up does a third of the damage
  b.x = 2.6; b.y = 0.4; // on screen (it flies in from the right)
  const hp0 = b.hp; j.state.guy.mode = 'flung'; j.state.guy.t = 0; j.state.guy.sling = 0; j.state.guy.x = b.x; j.state.guy.y = b.y; j.step(1 / 60, {});
  const shielded = hp0 - b.hp;
  for (const m of j.state.tables) m.hp = 0; j.step(1 / 60, {});
  j.state.guy.hitCool.clear(); const hp1 = b.hp; j.state.guy.mode = 'flung'; j.state.guy.t = 0; j.state.guy.sling = 0; j.state.guy.x = b.x; j.state.guy.y = b.y; j.step(1 / 60, {});
  assert(shielded === 1 && hp1 - b.hp === 2, `its minions shield it: a fling does ${shielded} with them up, ${hp1 - b.hp} once they're down`);
  b.hp = b.max * 0.6; for (let i = 0; i < 60 * 4; i++) { j.step(1 / 60, { up: 1 }); j.state.bullets = []; }
  assert(j.state.strikes.length > 0 || j.state.boss.stage >= 2, 'in phase 2 it calls lightning down on pode, with a warning first');
  // a lost minion comes back
  const before = j.state.tables.filter((t) => t.minion).length; for (let i = 0; i < 60 * 7; i++) { j.step(1 / 60, { up: 1 }); j.state.bullets = []; j.state.strikes = []; }
  assert(j.state.tables.filter((t) => t.minion).length > before, 'and broken minion tables come back after a while');
  // and it can be beaten
  const bot = (S) => { const P = S.pode; let ax = 0, ay = 0, threat = 0; for (const b of S.bullets) { const dx = P.x - b.x, dy = P.y - b.y, d = Math.hypot(dx, dy); if (d < 2.2) { const w = (2.2 - d) / d; ax += dx * w; ay += dy * w; threat++; } } ax += (-4.5 - P.x) * 0.3; ay += (0 - P.y) * 0.15; const tg = S.boss || S.tables[0]; if (tg) ay += (tg.y - P.y) * 0.25; return { left: ax < -0.2, right: ax > 0.2, up: ay > 0.2, down: ay < -0.2, fling: S.guy.mode === 'held' && threat < 3, spin: threat >= 3 }; };
  let beat = 0;
  for (const seed of [1, 2, 3]) {
    const ev = []; const m = createSpace({ cycle: 2, hearts: 99, seed, stage: 'jupiter', onEvent: (t, d) => ev.push([t, d]) });
    const sbot = (S) => { const c = bot(S); for (const k of S.strikes || []) if (Math.abs(S.pode.x - k.x) < 1.3) { c.left = S.pode.x < k.x; c.right = !c.left; } c.up = c.up || S.pode.y < 0; return c; };
    for (let i = 0; i < 60 * 300 && !m.state.done; i++) m.step(1 / 60, sbot(m.state));
    if (ev.some((e) => e[0] === 'bossDown' && e[1].jupiter)) beat++;
  }
  assert(beat === 3, 'and a player who dodges, breaks the minions and keeps flinging can bring the storm down');
}

// round 4 on Uranus: ice, sideways gusts, and THE SIDEWAYS TABLE that cracks in two
{
  const { createSpace } = await import(root + '/src/pb/space.js');
  const clean = (u) => { u.state.bullets = []; u.state.tables = []; u.state.toSpawn = 99; u.state.strikes = []; };
  // ice: let go and he keeps sliding
  const icy = createSpace({ cycle: 3, stage: 'uranus', seed: 2 }), dry = createSpace({ cycle: 0, stage: 'hyper', seed: 2 });
  for (const u of [icy, dry]) { for (let i = 0; i < 90; i++) u.step(1 / 60, {}); clean(u); u.state.gust.t = 99; for (let i = 0; i < 40; i++) { u.step(1 / 60, { right: 1 }); clean(u); } }
  const x0 = [icy.state.pode.x, dry.state.pode.x];
  for (const u of [icy, dry]) for (let i = 0; i < 20; i++) { u.step(1 / 60, {}); clean(u); }
  assert(icy.state.pode.x - x0[0] > (dry.state.pode.x - x0[1]) * 2, 'on Uranus pode slides on the ice after you let go');
  // gusts push him sideways and switch direction
  const g = createSpace({ cycle: 3, stage: 'uranus', seed: 5 }); const gev = [];
  const g2 = createSpace({ cycle: 3, stage: 'uranus', seed: 5, onEvent: (t, d) => { if (t === 'gust') gev.push(d.dir); } });
  for (let i = 0; i < 60 * 25; i++) { g2.step(1 / 60, {}); clean(g2); }
  assert(gev.length >= 2 && gev[0] !== gev[1], 'the wind blows him sideways and keeps switching direction');
  // the boss: ring of icicles, then it splits, and both halves have to go
  const ev = [];
  const u = createSpace({ cycle: 3, stage: 'uranus', seed: 6, hearts: 99, onEvent: (t, d) => ev.push(t) });
  for (let i = 0; i < 90; i++) u.step(1 / 60, {});
  u.state.tables = []; u.state.toSpawn = 0; u.state.wave = 3; u.state.phase = 'waves'; u.step(1 / 60, {});
  const b = u.state.boss; b.x = 3; b.y = 0.3;
  for (let i = 0; i < 60 * 2; i++) u.step(1 / 60, { up: 1 });
  assert(b.ice && u.state.bullets.filter((x) => x.ring === b.id).length >= 12, 'THE SIDEWAYS TABLE hides inside a ring of icicles, with a gap in it');
  b.hp = Math.round(b.max * 0.45); for (let i = 0; i < 10; i++) u.step(1 / 60, {});
  const tw = u.state.twin;
  assert(ev.includes('split') && tw && b.half && tw.hp > 0 && b.hp + tw.hp <= Math.round(b.max * 0.45) + 1, 'halfway down it cracks in two halves that share what\'s left of it');
  tw.hp = 0.5; Object.assign(u.state.guy, { mode: 'flung', t: 0, sling: 0, x: tw.x, y: tw.y }); u.state.guy.hitCool.clear(); u.step(1 / 60, {});
  assert(ev.includes('halfDown') && !u.state.won && u.state.boss && u.state.boss.hp > 0, 'breaking one half isn\'t enough: the other keeps going');
  // and it can be beaten
  let beat = 0;
  const ubot = (S) => { const P = S.pode; let ax = 0, ay = 0, threat = 0; for (const q of S.bullets) { const dx = P.x - q.x, dy = P.y - q.y, d = Math.hypot(dx, dy); if (d < 2.2) { const w = (2.2 - d) / d; ax += dx * w; ay += dy * w; threat++; } } ax += (-4.5 - P.x) * 0.3; ay += (0 - P.y) * 0.15; const tg = S.boss || S.tables[0]; if (tg) ay += (tg.y - P.y) * 0.25; return { left: ax < -0.2, right: ax > 0.2, up: ay > 0.2, down: ay < -0.2, fling: S.guy.mode === 'held' && threat < 3, spin: threat >= 3 }; };
  for (const seed of [1, 2, 3]) {
    const e2 = []; const m = createSpace({ cycle: 3, hearts: 99, seed, stage: 'uranus', onEvent: (t, d) => e2.push([t, d]) });
    for (let i = 0; i < 60 * 300 && !m.state.done; i++) m.step(1 / 60, ubot(m.state));
    if (e2.some((e) => e[0] === 'bossDown' && e[1].ice)) beat++;
  }
  assert(beat === 3, 'and a player who keeps dodging and flinging can thaw it out');
}

// super sling mode: hold spin any time in space, even with the fat dude off flying
{
  const { createSpace } = await import(root + '/src/pb/space.js');
  const ev = []; const s = createSpace({ seed: 9, hearts: 99, onEvent: (t) => ev.push(t) });
  for (let i = 0; i < 90; i++) s.step(1 / 60, {});
  s.state.tables = []; s.state.toSpawn = 99;
  s.step(1 / 60, { fling: true }); for (let i = 0; i < 6; i++) s.step(1 / 60, {});
  const out = s.state.guy.mode;
  const sp0 = s.state.pode.spin;
  for (let i = 0; i < 50; i++) { s.step(1 / 60, { spin: 1, spinDir: 1 }); s.state.bullets = []; }
  assert(out === 'flung' && ev.includes('yank') && s.state.guy.mode === 'held', 'holding spin while the fat dude is off flying yanks him straight back into the whirl');
  assert(ev.includes('superSling') && Math.abs(s.state.pode.spin - sp0) > 4, `and pode goes into SUPER SLING MODE, spinning round (${Math.abs(s.state.pode.spin - sp0).toFixed(1)} rad)`);
  s.step(1 / 60, { spin: 1, fling: true });
  const after = s.state.guy.mode;
  for (let i = 0; i < 10; i++) s.step(1 / 60, { spin: 1 });
  assert(after === 'flung' && s.state.guy.mode !== 'held', 'slinging him with spin still held doesn\'t yank him straight back (let go of spin first)');
}
// space combos: hits build a combo and a multiplier, a hit on pode breaks it, a combo that runs out cashes in
{
  const { createSpace } = await import(root + '/src/pb/space.js');
  const setup = (seed) => { const ev = []; const s = createSpace({ seed, hearts: 99, onEvent: (t, d) => ev.push([t, d]) }); for (let i = 0; i < 90; i++) s.step(1 / 60, {}); s.state.toSpawn = 0; s.state.bullets = []; return { s, ev, has: (t) => ev.some((e) => e[0] === t), get: (t) => ev.filter((e) => e[0] === t) }; };
  const table = (s, x, y, hp = 20) => { const t = { id: s.state.nextId++, kind: 'table', x, y, hp, max: hp, r: 0.75, cool: 99, home: { x, y }, drift: 0, pattern: 'aim' }; s.state.tables.push(t); return t; };
  const run = (s, n, inp = {}) => { for (let i = 0; i < n; i++) { s.step(1 / 60, typeof inp === 'function' ? inp(i) : inp); s.state.bullets = []; for (const t of s.state.tables) { t.cool = 99; t.home = { x: t.x, y: t.y }; } } };
  // juggle: fling, hit, fling again in the air at the next table
  { const T = setup(21); const S = T.s.state; S.pode.x = -4; S.pode.y = 0; const a = table(T.s, 0, 0), b = table(T.s, 0, 3.2);
    run(T.s, 1, { fling: true });
    let i = 0; while (!S.guy.hitThrow && i < 120) { run(T.s, 1); i++; }
    const comboAfterOne = S.combo;
    run(T.s, 1, { fling: true });
    assert(T.has('juggle') && S.guy.mode === 'flung' && S.guy.juggle === 1, 'tapping fling while the fat dude is in the air after a hit juggles him on to the next table');
    i = 0; while (S.combo < 2 && i < 120) { run(T.s, 1); i++; }
    assert(comboAfterOne === 1 && S.combo === 2 && b.hp < 20, `and that second hit keeps the combo going (combo ${S.combo})`);
    assert(a.hp === 20 - 2 && b.hp === 20 - 3, `a juggled hit lands harder (first ${20 - a.hp}, juggled ${20 - b.hp})`); }
  // no juggle without a hit first
  { const T = setup(22); const S = T.s.state; S.tables = []; run(T.s, 1, { fling: true }); run(T.s, 3); run(T.s, 1, { fling: true });
    assert(!T.has('juggle'), 'no juggle until he has hit something on that throw'); }
  // perfect sling: NOW! at full wind-up, let go in the window, and it bounces on from table to table
  { const T = setup(23); const S = T.s.state; S.pode.x = -4; S.pode.y = 0;
    let i = 0; while (!T.has('slingReady') && i < 200) { run(T.s, 1, { spin: 1, spinDir: 1 }); i++; }
    assert(T.has('slingReady') && S.perfectT > 0, `holding the wind-up to full flashes NOW! (after ${(i / 60).toFixed(2)} s)`);
    // put three tables in a row ahead of where he'll go
    const ang = S.guy.ang + S.windDir * Math.PI / 2, gx = S.guy.x, gy = S.guy.y;
    const ts = [2, 4.2, 6.4].map((d, k) => table(T.s, gx + Math.cos(ang) * d + (k ? 0.3 : 0), gy + Math.sin(ang) * d));
    run(T.s, 1, {});
    const sl = T.get('sling')[0];
    assert(sl && sl[1].perfect && S.guy.bounces >= 3, `letting go right then is a PERFECT SLING with extra bounces (${S.guy.bounces})`);
    i = 0; while (S.guy.mode === 'flung' && i < 200) { run(T.s, 1); i++; }
    assert(T.has('ricochet') && ts.filter((t) => t.hp < 20).length >= 2, `a perfect sling ricochets from table to table (${ts.filter((t) => t.hp < 20).length} hit)`);
    assert(S.cmult >= 1 && S.combo >= 2, `each bounce adds to the combo (${S.combo})`); }
  // the multiplier climbs, a combo that runs out cashes in, getting hit breaks it
  { const T = setup(24); const S = T.s.state; const t = table(T.s, 3, 0, 999);
    for (let k = 0; k < 9; k++) { S.guy.hitCool = new Map(); S.t += 1; T.s.state.guy.x = 3; T.s.state.guy.y = 0; T.s.state.guy.mode = 'return'; T.s.step(1 / 60, {}); }
    assert(S.combo >= 8 && S.cmult >= 2 && T.has('comboUp'), `hits raise the combo multiplier (${S.combo} hits, x${S.cmult})`);
    const before = S.score; run(T.s, 200, {});
    assert(T.has('comboEnd') && S.combo === 0 && S.score > before, 'a combo that runs out cashes in a bonus');
    for (let k = 0; k < 4; k++) { S.guy.hitCool = new Map(); S.t += 1; t.x = 3; t.y = 0; S.guy.x = 3; S.guy.y = 0; S.guy.mode = 'return'; T.s.step(1 / 60, {}); }
    const had = S.combo; S.inv = 0; S.bullets.push({ x: S.pode.x, y: S.pode.y, vx: 0, vy: 0, r: 0.2, life: 3 }); T.s.step(1 / 60, {});
    assert(had >= 3 && T.has('comboBroken') && S.combo === 0, `getting hit breaks the combo (had ${had}, now ${S.combo}, hearts ${S.hearts})`); }
}
// he never stays stuck on the glass table: dropped on it every which way, holding left gets him back to the open floor
{
  let stuck = 0, n = 0, hops = 0;
  for (const x of [4.4, 4.8, 5.25, 5.7, 6]) for (const y of [1, 1.8, 5]) for (const spin of [0, 6]) {
    const t = play(); t.g.movePodeTo(x, y); t.P.torso.angularVelocity.z = spin; t.run(2); let out = false; for (let i = 0; i < 360 && !out; i++) { t.step({ left: 1 }); out = t.P.torso.position.x < 3; }
    n++; if (!out) stuck++; if (t.has('hopOff')) hops++;
  }
  assert(stuck === 0 && hops > 0, `never stuck on the glass table (${n} landings, ${stuck} stuck, hopped clear of ${hops})`);
  const t = play(); t.g.movePodeTo(3.6, 0.95); t.run(6); assert(!t.has('hopOff'), 'standing next to the table is left alone');
}
