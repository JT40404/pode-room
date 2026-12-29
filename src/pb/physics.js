// pode powerbomb: the physics side of the game, with no graphics, so it can be tested on its own.
// everything moves in one flat lane (the x/y plane) like QWOP, and three.js draws it in 3D.
import * as C from 'cannon-es';

export const ARENA = { left: -7.6, right: 6.2, tableX: 5.25, tableW: 0.9, tableH: 0.78, door: -7.0, sectors: 6 };
export const SECTOR_HP = 100;
// new game plus: each trip to space and back upgrades the glass table and pode's powerbomb technique
export const TABLE_LEVELS = [
  { name: 'glass table', hp: 100, tint: 0xbfeaf5 },
  { name: 'tempered glass table', hp: 160, tint: 0x9ff0c8 },
  { name: 'bulletproof glass table', hp: 240, tint: 0xd2b8ff },
  { name: 'hypercube glass table', hp: 340, tint: 0xffd27a },
  { name: 'penteract glass table', hp: 460, tint: 0xff8fc0 },
];
export const TECHNIQUES = ['powerbomb', 'hypercube driver', 'supernova bomb', 'penteract piledriver', 'big bang buster'];
export const tableLevel = (cycle) => TABLE_LEVELS[Math.min(cycle, TABLE_LEVELS.length - 1)];
export const techniqueName = (cycle) => TECHNIQUES[Math.min(cycle, TECHNIQUES.length - 1)] + (cycle >= TECHNIQUES.length ? ` ${cycle - TECHNIQUES.length + 2}` : '');
const sectorMax = (cycle) => Math.round(tableLevel(cycle).hp * (1 + Math.max(0, cycle - (TABLE_LEVELS.length - 1)) * 0.3));
const G = { WORLD: 1, PODE: 2, TABLE: 4, SHARD: 8 };
const ENEMY_BITS = [16, 32, 64, 128, 256, 512];
const TAU = Math.PI * 2;
const GRAV = 14;

const angleOf = (b) => 2 * Math.atan2(b.quaternion.z, b.quaternion.w);
const wrap = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function addBody(world, { shape, shapes, mass, x, y, angle = 0, group, mask, material, damping = 0.04, inertia }) {
  const b = new C.Body({ mass, material });
  if (shape) b.addShape(shape);
  if (shapes) for (const [s, off] of shapes) b.addShape(s, new C.Vec3(off[0], off[1], 0));
  // light limbs get a bit more rotational weight so the joint springs stay stable
  if (inertia) { b.inertia.z = Math.max(b.inertia.z, inertia); b.invInertia.z = 1 / b.inertia.z; b.updateInertiaWorld(true); }
  b.position.set(x, y, 0);
  b.quaternion.setFromAxisAngle(new C.Vec3(0, 0, 1), angle);
  b.linearFactor.set(1, 1, 0);
  b.angularFactor.set(0, 0, 1);
  b.collisionFilterGroup = group;
  b.collisionFilterMask = mask;
  b.linearDamping = damping;
  b.angularDamping = 0.12;
  b.allowSleep = false;
  world.addBody(b);
  return b;
}
function joint(world, a, pa, b, pb, maxForce = 1e6) {
  const c = new C.PointToPointConstraint(a, new C.Vec3(pa[0], pa[1], 0), b, new C.Vec3(pb[0], pb[1], 0), maxForce);
  c.collideConnected = false;
  world.addConstraint(c);
  return c;
}
// a spring between two parts, pulling the angle of b relative to a toward a target
const DT = 1 / 120;
function pd(a, b, target, k, c, max) {
  // keep the spring stiffness and damping inside what a 1/120 s step can integrate without blowing up
  const ie = 1 / (b.invInertia.z + a.invInertia.z);
  k = Math.min(k, 0.3 * ie / (DT * DT)); c = Math.min(c, 0.45 * ie / DT);
  const rel = wrap(angleOf(b) - angleOf(a));
  const t = clamp(k * wrap(target - rel) - c * (b.angularVelocity.z - a.angularVelocity.z), -max, max);
  b.torque.z += t; a.torque.z -= t;
  return rel;
}

// over-the-top trick names
const FLIP_NAMES = {
  back: ['', 'back pode', 'double bean flip', 'triple pode-ocalypse', 'quad podezilla', 'PODE GOD'],
  front: ['', 'front pode', 'double frontside beaner', 'triple glass gazer', 'quad table prophecy', 'PODE GOD'],
};
const POSE_NAMES = { tuck: 'bean tuck', spread: 'pode star', both: 'the full podey' };
// grab tricks (hold K in the air; the arrow you hold picks the grab). leg poses are hip/knee targets
export const GRABS = {
  none: { name: 'pode grab', hipL: 1.2, hipR: 1.2, kneeL: -1.3, kneeR: -1.3 },
  left: { name: 'indy bean', hipL: 1.4, hipR: 0.2, kneeL: -1.5, kneeR: -0.1 },
  right: { name: 'melon pode', hipL: 0.2, hipR: 1.4, kneeL: -0.1, kneeR: -1.5 },
  down: { name: 'stalefish spud', hipL: -0.7, hipR: -0.7, kneeL: -1.6, kneeR: -1.6 },
  up: { name: 'method podey', hipL: -0.9, hipR: 1.3, kneeL: -1.4, kneeR: -0.6 },
};
// pacing: how quickly the action starts and comes back around (seconds unless said)
export const PACE = {
  firstSpawn: 0.5,   // the first guy comes through the door right away
  waveBreak: 1.4,    // a short breather after a wave is cleared
  gap0: 2.8, gapPerWave: 0.25, gapMin: 1.1, // time between guys coming in
  pairsFrom: 4,      // from this wave, they come in two at a time
  hurry: 1.9, hurryDist: 2.2, // far from pode they jog over, close up they slow to a walk
  tableBack: 3.2,    // a new glass table after the last one is wiped out
  koLinger: 2.8,     // knocked-out guys clear off the floor
};
export const JUMP_CHARGE = 1.2; // seconds of holding space for a full-power jump
const spinName = (deg) => ({ 180: '180', 360: '360', 540: '540', 720: '720', 900: '900', 1080: '1080' }[deg] || `${deg}`);

export function createGame(hooks = {}) {
  const emit = (type, data) => hooks.onEvent && hooks.onEvent(type, data);
  const perk = (k) => state.perks[k] || 0; // the good bean's skills (src/pb/beans.js)
  const world = new C.World({ gravity: new C.Vec3(0, -GRAV, 0) });
  world.broadphase = new C.NaiveBroadphase();
  world.solver.iterations = 18;
  const matGround = new C.Material('ground');
  const matFoot = new C.Material('foot');
  const matBody = new C.Material('body');
  const matGlass = new C.Material('glass');
  world.addContactMaterial(new C.ContactMaterial(matGround, matFoot, { friction: 0.9, restitution: 0.0 }));
  world.addContactMaterial(new C.ContactMaterial(matGround, matBody, { friction: 0.5, restitution: 0.05 }));
  world.addContactMaterial(new C.ContactMaterial(matBody, matBody, { friction: 0.4, restitution: 0.05 }));
  world.addContactMaterial(new C.ContactMaterial(matFoot, matBody, { friction: 0.6, restitution: 0.0 }));
  world.addContactMaterial(new C.ContactMaterial(matGlass, matBody, { friction: 0.3, restitution: 0.1 }));
  world.addContactMaterial(new C.ContactMaterial(matGlass, matFoot, { friction: 0.6, restitution: 0.0 }));

  // floor and the two end walls
  const floor = new C.Body({ mass: 0, material: matGround });
  floor.addShape(new C.Plane());
  floor.quaternion.setFromAxisAngle(new C.Vec3(1, 0, 0), -Math.PI / 2);
  floor.collisionFilterGroup = G.WORLD; floor.collisionFilterMask = -1;
  world.addBody(floor);
  for (const [x, sgn] of [[ARENA.left, 1], [ARENA.right, -1]]) {
    const w = new C.Body({ mass: 0, material: matGround });
    w.addShape(new C.Plane());
    w.quaternion.setFromAxisAngle(new C.Vec3(0, 1, 0), sgn * Math.PI / 2);
    w.position.set(x, 0, 0);
    w.collisionFilterGroup = G.WORLD; w.collisionFilterMask = -1;
    world.addBody(w);
  }

  const state = {
    time: 0, score: 0, powerbombs: 0, nukes: 0, hearts: 3, wave: 0, over: false,
    toSpawn: 0, spawnAt: 0, down: 0, gettingUp: 0, armTarget: 0, armAngle: 0,
    // tricks
    mult: 1, meter: 0, podeMode: 0, air: false, airTime: 0, groundTime: 0, charge: 0,
    trickLog: [], spin0: 0, spinNow: 0, poseTime: { tuck: 0, spread: 0, both: 0 }, poses: new Set(),
    lastStep: 1, shake: 0, gait: 0,
    twist: 0, twistVel: 0, grabs: [], grabNow: null, grabTime: 0, liveText: '',
    cycle: 0, launch: 0, space: false, perks: {}, shield: 0,
  };

  // ---------- pode ----------
  const PODE_MASK = G.WORLD | G.TABLE | ENEMY_BITS.reduce((m, b) => m | b, 0);
  const P = {};
  function buildPode(x) {
    const o = { group: G.PODE, mask: PODE_MASK };
    P.torso = addBody(world, { ...o, shape: new C.Sphere(0.45), mass: 7, x, y: 0.86, material: matBody });
    for (const side of ['L', 'R']) {
      P['thigh' + side] = addBody(world, { ...o, shape: new C.Box(new C.Vec3(0.085, 0.13, 0.12)), mass: 1.4, x, y: 0.48, material: matBody, inertia: 0.06 });
      P['shin' + side] = addBody(world, {
        ...o, mass: 1.3, x, y: 0.16, material: matFoot, inertia: 0.06,
        shapes: [[new C.Box(new C.Vec3(0.08, 0.11, 0.12)), [0, 0.05]], [new C.Box(new C.Vec3(0.21, 0.05, 0.14)), [0, -0.11]]],
      });
      joint(world, P.torso, [0, -0.25], P['thigh' + side], [0, 0.13]);
      joint(world, P['thigh' + side], [0, -0.13], P['shin' + side], [0, 0.19]);
    }
    P.arms = addBody(world, { ...o, shape: new C.Box(new C.Vec3(0.07, 0.24, 0.1)), mass: 0.9, x, y: 0.78, material: matBody, inertia: 0.07 });
    joint(world, P.torso, [0, 0.2], P.arms, [0, 0.22]);
    P.parts = [P.torso, P.thighL, P.thighR, P.shinL, P.shinR, P.arms];
    P.feet = new Set([P.shinL, P.shinR]);
  }

  // ---------- the glass table, in sections that crack and break off ----------
  const table = { sectors: [], shards: [], respawnAt: 0, gone: false };
  const SW = ARENA.tableW / ARENA.sectors; // half-width of one section
  function sectorX(i) { return ARENA.tableX - ARENA.tableW + SW * (2 * i + 1); }
  function placeTable() {
    for (const s of table.sectors) if (s.body) world.removeBody(s.body);
    table.sectors = [];
    for (let i = 0; i < ARENA.sectors; i++) {
      const b = new C.Body({ mass: 0, material: matGlass });
      b.addShape(new C.Box(new C.Vec3(SW, 0.045, 0.5)));
      b.position.set(sectorX(i), ARENA.tableH, 0);
      b.collisionFilterGroup = G.TABLE; b.collisionFilterMask = -1;
      world.addBody(b);
      const s = { i, hp: sectorMax(state.cycle), body: b };
      b._sector = s;
      b.addEventListener('collide', (e) => onSectorHit(s, e));
      table.sectors.push(s);
    }
    table.gone = false;
    emit('table', {});
  }
  function spawnShards(x, n, power = 1) {
    for (let k = 0; k < n; k++) {
      const s = new C.Body({ mass: 0.05 });
      s.addShape(new C.Box(new C.Vec3(0.04 + Math.random() * 0.08, 0.012, 0.04 + Math.random() * 0.1)));
      s.position.set(x + (Math.random() * 2 - 1) * SW, ARENA.tableH, (Math.random() * 2 - 1) * 0.45);
      s.velocity.set((Math.random() * 2 - 1) * 3 * power, (Math.random() * 4 + 1) * power, (Math.random() * 2 - 1) * 3 * power);
      s.angularVelocity.set(Math.random() * 20 - 10, Math.random() * 20 - 10, Math.random() * 20 - 10);
      s.collisionFilterGroup = G.SHARD; s.collisionFilterMask = G.WORLD;
      s.linearDamping = 0.1;
      world.addBody(s);
      table.shards.push({ body: s, until: state.time + 5 + Math.random() * 2 });
    }
  }
  function damageSector(s, dmg, power = 1) {
    if (!s.body || dmg <= 0) return;
    const before = s.hp;
    s.hp -= dmg;
    if (s.hp <= 0) {
      world.removeBody(s.body);
      s.body = null; s.hp = 0;
      spawnShards(sectorX(s.i), 8, power);
      emit('sectorBreak', { i: s.i });
      if (table.sectors.every((t) => !t.body)) { table.gone = true; table.respawnAt = state.time + PACE.tableBack; emit('tableGone', {}); }
    } else if (Math.floor(before / 34) !== Math.floor(s.hp / 34)) emit('crack', { i: s.i, hp: s.hp });
  }
  function onSectorHit(s, e) {
    if (!s.body) return;
    const other = e.body;
    const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
    const en = other._enemy;
    if (hooks.debug) hooks.debug('hit', { s: s.i, v: +v.toFixed(2), who: en ? (other === en.torso ? 'torso' : other === en.head ? 'head' : 'leg') + (en.grabbed ? ' held' : '') : P.feet.has(other) ? 'foot' : other === P.torso ? 'pode' : other === P.arms ? 'arms' : '?', t: +state.time.toFixed(2) });
    if (en && !en.ko) {
      const flying = !en.grabbed && state.time - en.thrownAt < 1.5;
      if (v > 3.2 && (en.grabbed || flying)) { powerbomb(en, s, v); return; }
      damageSector(s, Math.max(0, v - 2) * 18);
    } else if (P.feet.has(other) || other === P.torso) {
      damageSector(s, Math.max(0, v - 6) * 12); // crashing onto the table chips it too
    }
  }

  // ---------- the hungry guys ----------
  const enemies = [];
  let nextId = 1;
  function spawnEnemy() {
    const used = new Set(enemies.map((e) => e.bit));
    const bit = ENEMY_BITS.find((b) => !used.has(b));
    if (!bit) return null;
    const mask = G.WORLD | G.PODE | G.TABLE | ENEMY_BITS.filter((b) => b !== bit).reduce((m, b) => m | b, 0);
    const o = { group: bit, mask };
    const x = ARENA.door + Math.random() * 0.4;
    const en = { id: nextId++, bit, ko: false, koAt: 0, stunUntil: 0, grabbed: false, chomp: 0, cool: 0, thrownAt: -9, phase: Math.random() * 6, look: Math.floor(Math.random() * 1e6) };
    en.torso = addBody(world, { ...o, shape: new C.Sphere(0.58), mass: 6.5, x, y: 1.05, material: matBody });
    en.head = addBody(world, { ...o, shape: new C.Sphere(0.3), mass: 1.1, x, y: 1.9, material: matBody });
    en.legL = addBody(world, { ...o, shape: new C.Box(new C.Vec3(0.11, 0.25, 0.12)), mass: 1.3, x, y: 0.27, material: matFoot, inertia: 0.09 });
    en.legR = addBody(world, { ...o, shape: new C.Box(new C.Vec3(0.11, 0.25, 0.12)), mass: 1.3, x, y: 0.27, material: matFoot, inertia: 0.09 });
    joint(world, en.torso, [0, 0.55], en.head, [0, -0.28]);
    joint(world, en.torso, [0, -0.5], en.legL, [0, 0.22]);
    joint(world, en.torso, [0, -0.5], en.legR, [0, 0.22]);
    en.parts = [en.torso, en.head, en.legL, en.legR];
    for (const b of en.parts) {
      b._enemy = en;
      b.addEventListener('collide', (e) => onEnemyHit(en, b, e));
    }
    enemies.push(en);
    emit('spawn', { id: en.id });
    return en;
  }
  function onEnemyHit(en, part, e) {
    const oe = e.body._enemy;
    if (oe && oe !== en) { bonk(en, oe); return; }
    if (en.ko) return;
    if (e.body === floor && (part === en.torso || part === en.head)) {
      const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
      if (v > 7.5 && (en.grabbed || state.time - en.thrownAt < 2)) knockOut(en, 'slam', 15 * state.mult, v);
    }
  }
  // a guy that's flying (thrown, or knocked flying by another one) bowls over whoever he hits, and they chain
  function bonk(proj, tgt) {
    if (tgt.ko || tgt.grabbed || P.held === tgt) return;
    const swung = proj.grabbed && P.held === proj;
    const flying = !proj.grabbed && state.time - proj.thrownAt < 1.6 && (!proj.ko || state.time < (proj.bonkUntil || 0));
    if (!swung && !flying) return;
    const a = proj.torso.velocity, b = tgt.torso.velocity;
    const rv = Math.hypot(a.x - b.x, a.y - b.y);
    if (rv < (swung ? 5 : 3.2)) return;
    const chain = proj.chain || (proj.chain = { n: 0 });
    chain.n++;
    tgt.chain = chain; tgt.thrownAt = state.time; tgt.flung = 'bonk'; tgt.bonkUntil = state.time + 1.2;
    const dir = Math.sign(a.x - b.x) || 1;
    for (const p of tgt.parts) { p.velocity.x += dir * Math.min(9, rv * 0.65); p.velocity.y += 3.2; p.angularVelocity.z += -dir * 7; }
    const pts = Math.round(100 * chain.n * state.mult);
    knockOut(tgt, 'bonk', pts, rv);
    state.mult = Math.round((state.mult + 0.25 * chain.n) * 4) / 4;
    emit('bonk', { n: chain.n, pts, swung, x: tgt.torso.position.x, y: tgt.torso.position.y });
  }
  function knockOut(en, how, pts, v) {
    if (en.ko) return;
    en.ko = true; en.koAt = state.time;
    if (P.held === en) release();
    state.score += Math.round(pts);
    emit('ko', { how, pts: Math.round(pts), x: en.torso.position.x, y: en.torso.position.y, v });
  }
  function removeEnemy(en) {
    for (const b of en.parts) world.removeBody(b);
    enemies.splice(enemies.indexOf(en), 1);
  }

  // ---------- launching into space ----------
  // powerbombs charge the launch gauge (three do it, a nuke does it at once). full = pode blasts off with a fat dude
  function chargeLaunch(amt) {
    if (state.space) return;
    const was = state.launch;
    state.launch = Math.min(1, state.launch + amt);
    if (was < 1 && state.launch >= 1) emit('launchReady', { cycle: state.cycle });
  }
  function movePodeTo(x, y) {
    const dx = x - P.torso.position.x, dy = y - P.torso.position.y;
    for (const b of P.parts) { b.position.x += dx; b.position.y += dy; b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0); }
  }
  // into space: the room freezes, everybody in it is cleared, and one fat dude comes along as pode's ammo
  function beginSpace() {
    if (P.grip) release();
    for (const en of [...enemies]) { removeEnemy(en); emit('gone', { id: en.id }); }
    state.toSpawn = 0;
    state.space = true;
    state.air = false; state.twist = 0; state.liveText = '';
    const guy = spawnEnemy(true);
    if (guy) { guy.space = true; guy.stunUntil = 1e9; }
    return guy;
  }
  // back down. won: the technique and the table go up a level (new game plus). the next wave starts
  function endSpace(won) {
    for (const en of [...enemies]) { removeEnemy(en); emit('gone', { id: en.id }); }
    state.space = false;
    state.launch = 0;
    if (won) state.cycle++;
    movePodeTo(0, 1.0);
    for (const s of table.shards) world.removeBody(s.body);
    table.shards = [];
    placeTable();
    emit('landed', { won, cycle: state.cycle, table: tableLevel(state.cycle).name, technique: techniqueName(state.cycle) });
    startWave();
  }

  // ---------- the powerbomb ----------
  function powerbomb(en, s, v) {
    // judge the slam by the section right under his body, not whichever edge he clipped first
    // a thrown guy is judged by where his body is coming down (a leg usually clips the edge first)
    const lead = !en.grabbed && en.flung ? clamp(en.torso.velocity.x * 0.14, -0.5, 0.5) : 0;
    const idx = clamp(Math.floor((en.torso.position.x + lead - (ARENA.tableX - ARENA.tableW)) / (2 * SW)), 0, ARENA.sectors - 1);
    const under = table.sectors[idx].body ? table.sectors[idx] : s;
    const center = under.i >= 1 && under.i <= 4; // anywhere but the two end pieces
    const full = sectorMax(state.cycle);
    const fresh = under.hp >= full && s.hp >= full;
    const mult = state.mult * (state.podeMode > 0 ? 2 : 1);
    const tossed = !en.grabbed && en.flung === 'toss' && state.time - en.thrownAt < 1.5; // a flat-footed toss can't go nuclear
    // each new technique (new game plus) makes the nuke a little easier to reach: x3, then x2.5, x2, ...
    const needMult = Math.max(1.5, 3 - 0.5 * state.cycle - 0.5 * perk('bomb'));
    const tech = 1 + 0.5 * state.cycle, technique = techniqueName(state.cycle);
    const nuclear = center && fresh && v > 6.0 && mult >= needMult && !tossed;
    state.powerbombs++;
    if (nuclear) {
      state.nukes++;
      const base = Math.round(1000 * mult * tech);
      state.score += base;
      state.shake = 2.2;
      for (const t of table.sectors) if (t.body) damageSector(t, 9999, 3);
      emit('nuke', { x: s.body ? s.body.position.x : sectorX(s.i), pts: base, mult, technique });
      chargeLaunch(1);
      knockOut(en, 'nuke', 0, v);
      // the blast takes everybody else in the room with it
      for (const other of enemies) {
        if (other.ko) continue;
        const dx = other.torso.position.x - ARENA.tableX;
        for (const b of other.parts) b.applyImpulse(new C.Vec3(Math.sign(dx || -1) * 60, 45, 0));
        knockOut(other, 'blast', 250 * mult, 0);
      }
      P.torso.applyImpulse(new C.Vec3(Math.sign(P.torso.position.x - ARENA.tableX || -1) * 40, 30, 0));
    } else {
      const pts = Math.round(100 * (1 + v / 6) * mult * tech);
      state.shake = 0.6;
      damageSector(s, v * 60 * (1 + 0.5 * perk('bomb')), 1.5);
      for (const t of table.sectors) if (t.body && Math.abs(t.i - s.i) === 1) damageSector(t, v * 22 * (1 + 0.5 * perk('bomb')));
      emit('powerbomb', { pts, mult, v, center, i: under.i, technique });
      chargeLaunch(0.34);
      knockOut(en, 'powerbomb', pts, v);
    }
    state.mult = 1; state.trickLog = [];
    emit('mult', { mult: state.mult });
  }

  // ---------- grabbing ----------
  const HAND = new C.Vec3(0, -0.27, 0);
  function handPos() { return P.arms.pointToWorldFrame(HAND); }
  function tryGrab(quiet = false) {
    const h = handPos();
    let best = null, bd = 1e9;
    for (const en of enemies) {
      if (en.ko) continue;
      const d = Math.min(h.distanceTo(en.torso.position), P.torso.position.distanceTo(en.torso.position) - 0.45) - 0.58;
      if (d < bd) { bd = d; best = en; }
    }
    if (!best || bd > 0.8 + 0.4 * perk('arms')) { if (!quiet) emit('whiff', {}); return; }
    P.grip = true; P.gripAt = state.time; state.overTop = false; state.armTarget = armUnwrapped;
    state.armSide = Math.sign(best.torso.position.x - P.torso.position.x) || 1;
    P.held = best; best.grabbed = true;
    for (const b of best.parts) b.collisionFilterMask &= ~G.PODE; // he passes through pode while held
    P.side = Math.sign(best.torso.position.x - P.torso.position.x) || 1;
    emit('grab', { id: best.id });
  }
  function release() {
    if (!P.grip) return;
    const en = P.held;
    P.grip = null; P.held = null; state.overTop = false;
    if (en) {
      en.grabbed = false; en.stunUntil = state.time + 1.6; en.thrownAt = state.time;
      en.solidAt = state.time + 0.35; // and becomes solid to pode again a moment later
    }
    emit('release', {});
  }


  // ---------- throwing ----------
  // 'throw' (T): a big heave at the table. 'fling' (R mid-flip): let go and he flies off with the spin,
  // with a nudge toward the table if the spin is already sending him that way. both count as a powerbomb if he lands on the glass.
  function aimAt(et, t, lob) {
    const tx = clamp(lob ? (et.position.x < ARENA.tableX ? ARENA.tableX + 0.2 : ARENA.tableX - 0.2) : et.position.x < ARENA.tableX ? ARENA.tableX - 0.35 : ARENA.tableX, ARENA.tableX - ARENA.tableW + 0.3, ARENA.tableX + ARENA.tableW - 0.3);
    const dx = tx - et.position.x, dy = ARENA.tableH + (lob ? 0.62 : 0.75) - et.position.y; // aim over the glass so he clears the edge and drops onto it
    return { x: dx / t, y: dy / t + 0.5 * GRAV * t, dx };
  }
  function throwHeld(mode) {
    const en = P.held;
    if (!en) return;
    const et = en.torso, T = P.torso;
    const w = T.angularVelocity.z;
    const flips = Math.abs(torsoUnwrapped - state.spin0) / TAU;
    // how he's already moving: pode's body, his swinging arms, and his spin all carry into it
    const rx = et.position.x - T.position.x, ry = et.position.y - T.position.y;
    let vx = et.velocity.x + -w * ry * 0.35, vy = et.velocity.y + w * rx * 0.35;
    const dist = Math.abs(ARENA.tableX - et.position.x);
    // T + the arrow pointing away from the table throws him at the nearest guy that way instead
    const dirKey = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    let target = null;
    if (mode === 'throw' && dirKey && (dirKey !== Math.sign(ARENA.tableX - et.position.x) || table.gone)) {
      let best = 10;
      for (const o of enemies) {
        if (o === en || o.ko || o.grabbed) continue;
        const dx = o.torso.position.x - et.position.x;
        if (Math.sign(dx) === dirKey && Math.abs(dx) < best && Math.abs(dx) > 0.5) { best = Math.abs(dx); target = o; }
      }
    }
    // standing flat-footed it's a toss. mid-lift (arms up) or in the air it's a full-power slam that can go nuclear
    const strong = mode === 'throw' && (state.air || (input.arms && Math.abs(state.armAngle) > 1.0));
    const t = mode === 'throw' ? clamp(dist / 6 + 0.62, 0.8, 1.05) : clamp(dist / 8, 0.32, 0.85);
    const aim = aimAt(et, t, mode === 'throw');
    if (target) {
      const tt = clamp(Math.abs(target.torso.position.x - et.position.x) / 9 + 0.25, 0.3, 0.8);
      const tx = target.torso.position.x + target.torso.velocity.x * tt * 0.6, ty = target.torso.position.y + 0.15;
      vx = (tx - et.position.x) / tt; vy = (ty - et.position.y) / tt + 0.5 * GRAV * tt;
    } else if (mode === 'throw') {
      // a throw always goes at the table (that's the point of it). no table: he goes flying the way he's already headed
      if (!table.gone) { vx = vx * 0.1 + aim.x * 0.9; vy = vy * 0.1 + aim.y * 0.9; }
      else { vx = (Math.sign(vx) || state.armSide || 1) * 7; vy = Math.max(vy, 4.5); }
    } else {
      vx *= 1.35; vy *= 1.35;
      if (Math.sign(vx) === Math.sign(aim.dx) && Math.abs(w) > 2.5) { vx = vx * 0.5 + aim.x * 0.5; vy = vy * 0.5 + aim.y * 0.5; }
    }
    if (mode === 'throw' && !table.gone && !target) { const k = 1 / Math.pow(1 - (et.linearDamping || 0), t * 0.6); vx *= k; vy *= k; } // make up for air drag so he gets there
    const sp = Math.hypot(vx, vy), cap = 15;
    if (sp > cap) { vx *= cap / sp; vy *= cap / sp; }
    release();
    for (const b of en.parts) { b.velocity.x = vx; b.velocity.y = vy; b.angularVelocity.z = (mode === 'fling' ? w * 0.6 : 0) + (Math.random() - 0.5) * 4; }
    en.thrownAt = state.time; en.flung = target ? 'bowl' : mode === 'fling' ? 'fling' : strong ? 'slam' : 'toss'; en.chain = { n: 0 };
    // thrown from right up against the table: let him slide up past its edge for a moment instead of snagging on it
    const near = ARENA.tableX - ARENA.tableW;
    if (!table.gone && !target && et.position.x < near && near - et.position.x < 0.8 && et.position.y < ARENA.tableH + 0.7 && vy > 0) {
      for (const b of en.parts) b.collisionFilterMask &= ~G.TABLE;
      en.noTableUntil = state.time + 0.16;
    }
    // pode feels the throw push back on him
    T.applyImpulse(new C.Vec3(-vx * 0.9, -Math.max(0, vy) * 0.25, 0));
    if (mode === 'fling') addTrick(flips >= 0.5 ? `mid-flip fling (${flips.toFixed(1)} flips in)` : 'spin fling', 120 + Math.round(flips * 120), 0.5 + Math.min(1, flips) * 0.5);
    else if (target) addTrick('guy toss', 50, 0.25);
    else addTrick(state.air ? 'air slam' : strong ? 'powerbomb toss' : 'heave-ho', state.air ? 90 : strong ? 70 : 40, state.air ? 0.5 : strong ? 0.25 : 0);
    emit('throw', { mode, vx, vy, flips, strong, atGuy: !!target });
  }

  // ---------- tricks ----------
  function addTrick(name, pts, multAdd, count = 1) {
    const carrying = !!P.held;
    if (carrying) { pts *= 2; multAdd *= 2; name += ' (with a guy)'; }
    state.score += Math.round(pts);
    state.mult = Math.round((state.mult + multAdd) * 4) / 4;
    state.trickLog.push(name);
    state.meter += pts;
    emit('trick', { name, pts: Math.round(pts), mult: state.mult, count });
    if (state.podeMode <= 0 && state.meter >= 2000) { state.podeMode = 15 * (1 + 0.4 * perk('mode')); state.meter = 0; emit('podemode', {}); }
  }
  function endGrab() {
    const g = state.grabNow; if (!g) return;
    const held = state.grabTime;
    if (held > 0.12) state.grabs.push({ name: GRABS[g].name, held });
    state.grabNow = null; state.grabTime = 0;
  }
  // what pode has going right now in the air, for the live trick text
  function liveTricks() {
    const parts = [];
    const half = Math.round(Math.abs(state.twist) / Math.PI);
    if (half >= 1) parts.push(spinName(half * 180));
    const rot = state.spinNow - state.spin0, flips = Math.floor((Math.abs(rot) + 0.9) / TAU);
    if (flips > 0) parts.push(FLIP_NAMES[rot > 0 ? 'back' : 'front'][Math.min(flips, 5)]);
    for (const g of state.grabs) parts.push(g.name);
    if (state.grabNow) parts.push(GRABS[state.grabNow].name + (state.grabTime > 0.6 ? ' (tweaked)' : ''));
    return parts.join(' + ');
  }
  function land(upright) {
    endGrab();
    const rot = state.spinNow - state.spin0;
    const flips = Math.floor((Math.abs(rot) + 0.9) / TAU);
    // Q spins one way (backflips), W the other (front flips)
    const dir = rot > 0 ? 'back' : 'front';
    // a spin has to come round to a half turn: land sideways and he eats it
    const half = Math.round(state.twist / Math.PI);
    const sideways = Math.abs(state.twist - half * Math.PI) > 0.8;
    const tricks = [];
    if (upright && !sideways) {
      const turns = Math.abs(half);
      if (turns >= 1) tricks.push({ name: spinName(turns * 180), pts: 150 * turns * (1 + 0.25 * (turns - 1)), mult: 0.25 * turns });
      if (flips > 0) tricks.push({ name: FLIP_NAMES[dir][Math.min(flips, 5)] + (flips > 5 ? ` x${flips}` : ''), pts: [0, 250, 700, 1500, 3000, 5000][Math.min(flips, 5)] + Math.max(0, flips - 5) * 2500, mult: 0.5 * flips + (flips >= 2 ? 0.5 : 0) });
      for (const g of state.grabs) tricks.push({ name: g.name + (g.held > 0.6 ? ' (tweaked)' : ''), pts: Math.min(1500, 200 + 450 * g.held), mult: 0.25 + (g.held > 0.6 ? 0.25 : 0) });
      for (const p of state.poses) tricks.push({ name: POSE_NAMES[p], pts: 150, mult: 0.25 });
      if (state.airTime > 1.4 && !tricks.length) tricks.push({ name: 'big air', pts: 100, mult: 0.25 });
      if (tricks.length) {
        // a combo: every trick in the jump adds up, then gets multiplied by how many there were
        const sum = tricks.reduce((t, x) => t + x.pts, 0);
        addTrick(tricks.map((x) => x.name).join(' + '), sum * tricks.length, tricks.reduce((t, x) => t + x.mult, 0), tricks.length);
      }
      // he lands facing the other way after an odd number of half turns
      if (Math.abs(half) % 2 === 1) state.lastStep *= -1;
    } else if (flips > 0 || state.poses.size || state.grabs.length || Math.abs(half) >= 1 || sideways) {
      emit('bail', { lost: state.mult }); state.mult = 1; state.trickLog = []; emit('mult', { mult: 1 });
    }
    state.poses.clear();
    state.poseTime = { tuck: 0, spread: 0, both: 0 };
    state.grabs = []; state.twist = 0; state.twistVel = 0; state.liveText = '';
  }

  buildPode(1.0);
  placeTable();

  function startWave() {
    state.wave++;
    state.toSpawn = Math.min(1 + state.wave, 7);
    state.spawnAt = state.time + (state.wave === 1 ? PACE.firstSpawn : PACE.waveBreak);
    emit('wave', { wave: state.wave });
  }

  let input = { q: 0, w: 0, o: 0, p: 0, arms: 0, jump: 0 };
  let armUnwrapped = 0, lastArmRel = 0, torsoUnwrapped = 0, lastTorso = 0, grounded = true;

  // never stuck on the glass. he can end up astride the table with a leg caught under it, where walking and jumping can't free
  // him. if he's caught on it and getting nowhere, he hops clear, back to the open side, and the glass lets him through for that hop
  const glassEdge = ARENA.tableX - ARENA.tableW, caught = { x: 0, t: 0, off: 0 };
  function freeFromGlass(dt, wantsOff) {
    const T = P.torso, x = T.position.x;
    if (caught.off) { // on his way: carried clear, then the glass is solid to him again
      const clear = P.parts.every((b) => b.position.x < glassEdge - 0.3); if (!clear) for (const b of P.parts) b.velocity.x = Math.min(b.velocity.x, -2.6);
      if (clear || state.time > caught.off + 2.5 || table.gone) { caught.off = 0; caught.t = 0; for (const b of P.parts) b.collisionFilterMask |= G.TABLE; }
      return;
    }
    const over = x > glassEdge - 0.1, under = P.parts.some((b) => b.position.x > glassEdge - 0.05 && b.position.y < ARENA.tableH);
    if (table.gone || (!over && !(under && wantsOff)) || T.position.y > 2.1 || (P.held && !wantsOff)) { caught.t = 0; caught.x = x; return; }
    if (Math.abs(x - caught.x) > 0.3) { caught.x = x; caught.t = 0; return; }
    caught.t += dt * (wantsOff ? 1 : under ? 0.6 : 0.2); // trying to leave counts in full; just standing on top is allowed for a while
    if (caught.t < 0.6) return;
    const a = angleOf(T), up = 6.4; caught.off = state.time; state.charge = 0;
    for (const b of P.parts) { b.collisionFilterMask &= ~G.TABLE; b.velocity.set(-2.6, up, 0); b.angularVelocity.set(0, 0, clamp(-wrap(a) * 1.5, -2.5, 2.5)); }
    if (P.held) for (const b of P.held.parts) b.velocity.set(-2.6, up, 0);
    state.airGrace = 0.15; emit('hopOff', {});
  }
  function feetOnSomething() {
    for (const c of world.contacts) {
      const a = c.bi, b = c.bj;
      const foot = P.feet.has(a) ? a : P.feet.has(b) ? b : null;
      if (!foot) continue;
      const other = foot === a ? b : a;
      if (other.collisionFilterGroup === G.PODE || other.collisionFilterGroup === G.SHARD) continue;
      return true;
    }
    return false;
  }

  world.addEventListener('preStep', () => {
    const dt = world.dt;
    const T = P.torso;
    const torsoA = angleOf(T);
    torsoUnwrapped += wrap(torsoA - lastTorso); lastTorso = torsoA;
    const upright = Math.abs(wrap(torsoA)) < 0.75;
    const fallen = Math.abs(wrap(torsoA)) > 1.15;

    // ----- legs. on the ground they're QWOP; in the air Q/W spin pode and O/P strike poses -----
    let hipL = 0, hipR = 0, kneeL = 0.1, kneeR = 0.1, kHip = 70, kKnee = 80;
    // walking is arcade-easy: left/right moves pode, his legs step on their own and he keeps himself upright
    const move = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (!state.air) {
      if (move && state.gettingUp <= 0) {
        state.gait += dt * (P.held ? 8 : 11);
        state.lastStep = move;
        const sw = Math.sin(state.gait);
        hipL = 0.6 * sw * move; hipR = -0.6 * sw * move; // step the way he's walking
        kneeL = -0.7 * Math.max(0, -sw); kneeR = -0.7 * Math.max(0, sw);
        kHip = 120; kKnee = 100;
      }
      if (input.jump && move && state.gettingUp <= 0) { hipL += 0.3; hipR += 0.3; kneeL -= 0.3; kneeR -= 0.3; } // charging on the move: keep stepping, just lower
      else if (input.jump) { kneeL = kneeR = -0.75; hipL = hipR = 0.75; kHip = kKnee = 110; } // crouch to charge
      // carry him along: a steady push toward walking speed (and a brake when no key is held)
      const target = move * (P.held ? 2.4 : 3.3);
      if (state.gettingUp <= 0) for (const b of P.parts) b.force.x += b.mass * clamp(9 * (target - b.velocity.x), -16, 16) * (move ? 1 : 0.5);
      // standing still, his feet hold their spot. before, his balancing slowly walked him sideways all on its own
      const knocked = state.feetAt && [...P.feet].some((f, i) => Math.abs(f.position.x - state.feetAt[i]) > 0.35);
      // (not while he's carrying or heaving a guy: the slam needs his body free to move with the swing)
      if (move || !state.feetAt || knocked || P.held || input.arms || Math.abs(T.velocity.x) > 1.2) state.feetAt = [...P.feet].map((f) => f.position.x);
      else if (state.gettingUp <= 0) [...P.feet].forEach((f, i) => { f.force.x += f.mass * clamp(60 * (state.feetAt[i] - f.position.x) - 12 * f.velocity.x, -40, 40); });
    } else {
      state.feetAt = null; // he'll plant his feet wherever he lands
      // a little steering in the air
      if (move) for (const b of P.parts) b.force.x += b.mass * clamp(3 * (move * 3 - b.velocity.x), -5, 5);
      // grab tricks: hold K, and the arrow picks the grab. while grabbing, the arrows don't flip him
      const gkey = input.trick ? (input.left ? 'left' : input.right ? 'right' : input.down ? 'down' : input.jump ? 'up' : 'none') : null;
      if (gkey) {
        if (state.grabNow && state.grabNow !== gkey) endGrab();
        if (!state.grabNow) { state.grabNow = gkey; state.grabTime = 0; emit('grabTrick', { name: GRABS[gkey].name }); }
        state.grabTime += dt;
        const gp = GRABS[gkey]; hipL = gp.hipL; hipR = gp.hipR; kneeL = gp.kneeL; kneeR = gp.kneeR; kHip = kKnee = 130;
      } else if (state.grabNow) endGrab();
      // spins (J / L): pode twists around, and settles onto the nearest half turn when you let go
      const tw = (input.spinR ? 1 : 0) - (input.spinL ? 1 : 0);
      if (tw) state.twistVel += (tw * (input.o || input.down ? 15 : 11) - state.twistVel) * Math.min(1, dt * 10);
      else { const goal = Math.round(state.twist / Math.PI) * Math.PI; state.twistVel = clamp(9 * (goal - state.twist), -12, 12); }
      state.twist += state.twistVel * dt;
      // in the air, left/right (or Q/W) flip him: left = backflip, right = front flip (as he faces right)
      const spin = gkey ? 0 : (input.q || input.left ? 1 : 0) - (input.w || input.right ? 1 : 0);
      // hold to spin, let go and pode slows his spin so he can land it
      if (spin) T.torque.z += clamp(140 * (spin * (input.o || input.down ? 17 : 10) - T.angularVelocity.z), -230, 230);
      else {
        // let go of flip and pode rights himself onto the nearest whole flip, so big air lands clean (SSX-style)
        const goal = state.spin0 + Math.round((torsoUnwrapped - state.spin0) / TAU) * TAU;
        T.torque.z += clamp(70 * (goal - torsoUnwrapped) - 16 * T.angularVelocity.z, -140, 140);
      }
      const tuck = !input.trick && (input.o || input.down), spread = !input.trick && input.p;
      if (tuck && spread) { hipL = 1.3; hipR = -1.3; kneeL = kneeR = 0; kHip = kKnee = 120; }
      else if (tuck) { hipL = hipR = 1.4; kneeL = kneeR = -1.6; kHip = kKnee = 120; }
      else if (spread) { hipL = 1.1; hipR = -1.1; kneeL = kneeR = 0.0; kHip = kKnee = 120; }
      const pose = tuck && spread ? 'both' : tuck ? 'tuck' : spread ? 'spread' : null;
      if (pose) { state.poseTime[pose] += dt; if (state.poseTime[pose] > 0.35) state.poses.add(pose); }
    }
    pd(T, P.thighL, hipL, kHip, 6, 150);
    pd(T, P.thighR, hipR, kHip, 6, 150);
    pd(P.thighL, P.shinL, kneeL, kKnee, 4, 110);
    pd(P.thighR, P.shinR, kneeR, kKnee, 4, 110);

    // ----- arms: hold to lift overhead, let go to bring them down -----
    const rel = wrap(angleOf(P.arms) - torsoA);
    armUnwrapped += wrap(rel - lastArmRel); lastArmRel = rel;
    // the lift direction locks in when you start lifting
    if (input.arms && !state.armsWere && !P.held) state.armSide = state.lastStep;
    state.armsWere = input.arms;
    // lifting is a slow heave up to just past straight up; let go and the arms whip down, over the top if he's past vertical
    if (input.arms) {
      const goal = state.armSide * Math.PI * 1.22;
      const rate = (P.held ? 4.2 : 9) * dt;
      state.armTarget += clamp(goal - state.armTarget, -rate, rate);
      if (!state.armsWereLifting) state.armTarget = armUnwrapped;
    } else if (P.held) {
      // carrying: he goes up over pode's head and stays there. let go of the heave once he's past straight up and he goes
      // over the top (the powerbomb). ↓ on the ground slams him down in front instead
      const side = state.armSide || P.side;
      if (state.armsWereLifting && Math.abs(armUnwrapped) > Math.PI * 1.05) state.overTop = true;
      if (state.overTop) state.armTarget = Math.round(armUnwrapped / TAU) * TAU;
      else if (input.down && !state.air) state.armTarget = Math.round(armUnwrapped / TAU) * TAU;
      else {
        const up = side * Math.PI * 0.97 + TAU * Math.round((armUnwrapped - side * Math.PI * 0.97) / TAU); // the nearest way up (the same 0.97 both places, or a guy on his left gets swung the long way round)
        state.armTarget += clamp(up - state.armTarget, -4.2 * dt, 4.2 * dt);
      }
    } else state.armTarget = Math.round(armUnwrapped / TAU) * TAU;
    state.armsWereLifting = input.arms;
    const armIe = 1 / (P.arms.invInertia.z + T.invInertia.z);
    const armMax = P.held ? 230 : 170;
    const armT = clamp(Math.min(160, 0.3 * armIe / (DT * DT)) * (state.armTarget - armUnwrapped) - Math.min(9, 0.45 * armIe / DT) * (P.arms.angularVelocity.z - T.angularVelocity.z), -armMax, armMax);
    P.arms.torque.z += armT; T.torque.z -= armT * (P.held ? 0.3 : 0.6); // pode braces with his legs, so only part of the swing rocks him
    state.armAngle = armUnwrapped;

    // a held guy is light in pode's arms (pode is strong), but he still pulls pode off balance
    // pode holds the guy out at arm's length: a stiff spring to a spot just past his hands
    if (P.held) {
      const en = P.held, et = en.torso;
      // arms down: he's out in front of pode. arms up: he's overhead. keep going: he's over on the far side
      const shoulder = P.torso.pointToWorldFrame(new C.Vec3(0, 0.2, 0));
      const th = angleOf(P.arms);
      const side = state.armSide || P.side;
      const phi = th + side * (Math.PI / 2) * (1 - Math.abs(armUnwrapped) / Math.PI);
      const tx = shoulder.x + 1.22 * Math.sin(phi), ty = Math.max(0.62, shoulder.y - 1.22 * Math.cos(phi));
      const hv = P.arms.velocity;
      const fx = 2000 * (tx - et.position.x) - 85 * (et.velocity.x - hv.x);
      const fy = 2000 * (ty - et.position.y) - 85 * (et.velocity.y - hv.y);
      et.force.x += fx; et.force.y += fy;
      P.arms.force.x -= clamp(fx * 0.1, -120, 120); P.arms.force.y -= clamp(fy * 0.1, -120, 120); // he's heavy, and pode feels it
      for (const b of en.parts) b.force.y += b.mass * GRAV * 0.9;
      et.angularVelocity.z *= 0.96;
      state.holdErr = Math.hypot(tx - et.position.x, ty - et.position.y);
    }

    // ----- getting back up after falling over -----
    if (fallen && !state.air && !state.over) state.down += dt; else state.down = Math.max(0, state.down - dt * 2);
    if (state.down > 0.8) { state.gettingUp = 0.8; state.down = 0; if (P.held) release(); emit('getup', {}); }
    if (state.gettingUp > 0) {
      state.gettingUp -= dt;
      const t = clamp(-260 * wrap(torsoA) - 30 * T.angularVelocity.z, -400, 400);
      T.torque.z += t;
      T.force.y += 120 * state.gettingUp;
    } else if (!state.air) {
      // on his feet pode keeps himself upright, even with a guy overhead
      T.torque.z += clamp(-240 * wrap(torsoA) - 22 * T.angularVelocity.z, -260, 260);
    }

    // ----- the hungry guys walk at pode and try to eat him -----
    for (const en of enemies) {
      const t = en.torso;
      // he turns solid to pode again only once they aren't overlapping
      if (en.solidAt && state.time > en.solidAt && t.position.distanceTo(P.torso.position) > 1.1) { en.solidAt = 0; for (const b of en.parts) b.collisionFilterMask |= G.PODE; }
      if (en.ko) { if (state.time - en.koAt > PACE.koLinger) en.gone = true; continue; }
      if (en.grabbed) {
        // floppy: legs flail wildly and his head lolls about
        en.legL.torque.z += Math.sin(state.time * 13 + en.phase) * 16;
        en.legR.torque.z -= Math.sin(state.time * 11 + en.phase) * 16;
        pd(t, en.head, Math.sin(state.time * 7 + en.phase) * 0.6, 6, 0.6, 12);
        continue;
      }
      const stunned = state.time < en.stunUntil;
      const a = angleOf(t);
      const kUp = stunned ? 0 : (Math.abs(wrap(a)) > 0.9 ? 520 : 240);
      t.torque.z += clamp(-kUp * wrap(a) - 26 * t.angularVelocity.z, -700, 700);
      pd(t, en.head, 0, 40, 3, 60);
      if (stunned) continue;
      const dx = P.torso.position.x - t.position.x;
      const dir = Math.sign(dx) || 1;
      const close = Math.abs(dx) < 1.05 && Math.abs(P.torso.position.y - en.head.position.y) < 1.4;
      const walk = 1.0 + Math.min(state.wave, 8) * 0.08;
      const speed = close || state.time < en.cool ? 0 : Math.abs(dx) > PACE.hurryDist ? walk * PACE.hurry : walk;
      for (const b of en.parts) b.force.x += b.mass * clamp(14 * (dir * speed - b.velocity.x), -30, 30); // the whole guy moves, so his feet don't drag him back
      en.phase += dt * (speed > 0 ? 7 : 2);
      pd(t, en.legL, Math.sin(en.phase) * 0.45 * (speed > 0 ? 1 : 0.2), 60, 4, 80);
      pd(t, en.legR, -Math.sin(en.phase) * 0.45 * (speed > 0 ? 1 : 0.2), 60, 4, 80);
      const reach = Math.min(en.head.position.distanceTo(P.torso.position), t.position.distanceTo(P.torso.position) - 0.2);
      if (reach < 1.15 && state.time >= en.cool && state.gettingUp <= 0 && !state.over) {
        en.chomp += dt;
        if (en.chomp > 0.9) {
          en.chomp = 0; en.cool = state.time + 1.8;
          if (state.shield > 0) { state.shield--; P.torso.applyImpulse(new C.Vec3(dir * 26, 14, 0)); emit('beanSkin', { x: P.torso.position.x, y: P.torso.position.y }); return; }
          state.hearts--;
          if (state.mult > 1) emit('bail', { lost: state.mult });
          state.mult = 1; state.trickLog = [];
          P.torso.applyImpulse(new C.Vec3(dir * 26, 14, 0));
          if (P.held) release();
          emit('chomp', { hearts: state.hearts, x: en.head.position.x, y: en.head.position.y });
          if (state.hearts <= 0) { state.over = true; emit('gameover', { score: state.score, powerbombs: state.powerbombs, nukes: state.nukes }); }
        }
      } else en.chomp = Math.max(0, en.chomp - dt);
    }
  });

  let jumpWas = 0, armsHeldBefore = false, lastGroundAt = 0, jumpQueue = null;
  const COYOTE = 0.16, BUFFER = 0.2;
  function step(dt, inp) {
    if (state.space) return; // the room is frozen while pode is up in space
    input = inp;
    if (inp.grabPressed) {
      if (P.grip) { if (state.air && Math.abs(P.torso.angularVelocity.z) > 3) throwHeld('fling'); else release(); }
      else tryGrab();
    }
    if (inp.throwPressed && P.held) throwHeld('throw');
    // E grabs and lifts in one go: pressing it empty-handed picks up the guy in front first
    if (inp.arms && !armsHeldBefore && !P.grip) tryGrab(true);
    armsHeldBefore = !!inp.arms;
    // jumping: hold to crouch and charge, let go to jump
    // walking makes his feet skip off the floor for a frame here and there, so "on the ground" means "touched it a moment ago",
    // and a release that comes a hair early (still coming down from a hop) waits a moment instead of getting lost
    const nearGround = state.time - lastGroundAt < COYOTE;
    if (inp.jump && (!state.air || nearGround)) state.charge = Math.min(JUMP_CHARGE, state.charge + dt);
    if (!inp.jump && jumpWas) jumpQueue = { charge: state.charge, at: state.time };
    if (jumpQueue && state.time - jumpQueue.at > BUFFER) jumpQueue = null;
    if (jumpQueue && nearGround && state.gettingUp <= 0 && !(state.airGrace > 0)) {
      // a tap hops, a full charge sends him way up (there's no ceiling any more)
      const charge = jumpQueue.charge; jumpQueue = null; lastGroundAt = -9;
      if (state.air) { state.air = false; state.airTime = 0; }
      const c = 0.35 + Math.pow(Math.min(charge, JUMP_CHARGE) / JUMP_CHARGE, 0.85) * 1.35;
      const vy = (P.held ? 7.2 : 8.4) * c * (1 + 0.1 * perk('legs'));
      for (const b of P.parts) b.velocity.y = Math.max(b.velocity.y, 0) + vy;
      if (P.held) for (const b of P.held.parts) b.velocity.y += vy * 0.9;
      emit('jump', { c, full: charge >= JUMP_CHARGE - 0.01 });
      state.charge = 0;
      state.airGrace = 0.15;
    }
    if (!inp.jump) state.charge = 0;
    jumpWas = inp.jump;

    freeFromGlass(dt, !!(inp.left || inp.jump || state.charge > 0));
    world.step(1 / 120, dt, 6);
    state.time += dt;
    state.spinNow = torsoUnwrapped;
    state.liveText = state.air ? liveTricks() : '';
    if (state.podeMode > 0) { state.podeMode -= dt; if (state.podeMode <= 0) emit('podemodeEnd', {}); }
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt);

    // air and landing
    grounded = feetOnSomething();
    if (grounded && !(state.airGrace > 0)) lastGroundAt = state.time;
    const touchingAnything = grounded || world.contacts.some((c) => (c.bi === P.torso || c.bj === P.torso) && (c.bi.collisionFilterGroup & (G.WORLD | G.TABLE) || c.bj.collisionFilterGroup & (G.WORLD | G.TABLE)));
    if (state.airGrace > 0) state.airGrace -= dt;
    if (!state.air) {
      if (!touchingAnything && state.airGrace <= 0.15) { state.groundTime = 0; state.airTime += dt; if (state.airTime > 0.12) { state.air = true; state.spin0 = torsoUnwrapped; state.poses.clear(); state.grabs = []; state.grabNow = null; state.twist = 0; state.twistVel = 0; } }
      else state.airTime = 0;
    } else {
      state.airTime += dt;
      if (touchingAnything && state.airGrace <= 0) {
        state.air = false;
        land(grounded && Math.abs(wrap(angleOf(P.torso))) < 0.8);
        state.airTime = 0;
      }
    }

    // the hold breaks if he gets yanked too far out of pode's hands (like when he hits the table)
    if (P.grip && state.time - P.gripAt > 0.5 && state.holdErr > (state.air ? 1.5 : 1.25)) release();
    if (!state.over) {
      if (state.toSpawn > 0 && state.time >= state.spawnAt) {
        if (spawnEnemy()) {
          state.toSpawn--;
          // from wave 4 on they come through the door two at a time
          if (state.wave >= PACE.pairsFrom && state.toSpawn > 0 && spawnEnemy()) state.toSpawn--;
          state.spawnAt = state.time + Math.max(PACE.gapMin, PACE.gap0 - state.wave * PACE.gapPerWave);
        }
        else state.spawnAt = state.time + 1;
      }
      if (state.wave > 0 && state.toSpawn === 0 && enemies.every((e) => e.ko)) startWave();
    }
    for (const en of enemies) if (en.noTableUntil && state.time > en.noTableUntil) { for (const b of en.parts) b.collisionFilterMask |= G.TABLE; en.noTableUntil = 0; }
    for (const en of [...enemies]) if (en.gone) { removeEnemy(en); emit('gone', { id: en.id }); }
    for (const s of [...table.shards]) if (state.time > s.until) { world.removeBody(s.body); table.shards.splice(table.shards.indexOf(s), 1); }
    if (table.gone && state.time > table.respawnAt) {
      const blocked = enemies.some((e) => !e.ko && Math.abs(e.torso.position.x - ARENA.tableX) < ARENA.tableW + 0.6 && e.torso.position.y < 2.2)
        || Math.abs(P.torso.position.x - ARENA.tableX) < ARENA.tableW + 0.5;
      if (!blocked) placeTable();
    }
  }

  return { state, step, throwHeld, beginSpace, endSpace, movePodeTo, sectorMaxNow: () => sectorMax(state.cycle), startWave, angleOf, ARENA, pode: P, enemies, table, world, sectorX, spawnEnemy, SW };
}
