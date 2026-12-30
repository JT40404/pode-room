// the top-down level, as pure logic: hungry guys march down the path to eat pode, towers go up on the build spots, and pode
// himself is on the field too (he hurls guys back and powerbombs the ground). last in line: the boss table. nothing may
// get past with it still standing. the game draws it (src/pb/siege.js) and bots playtest it on the server
import { kindsOf, towersOf, rng, pathLen, SIEGE, GRIP } from './_levelkit.js';
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), hyp = Math.hypot;
export const D = { guyHp: 18, guySpeed: 1.15, crumbs: 8, grow: 0.21, rest: 9, hero: 4.8, hurlCd: 0.9, hurlDmg: 14, hurlBack: 4.5, bombCd: 7, bombR: 2.1, bombDmg: 32, bombGlass: 60, maxLv: 3, markT: 1.05, markR: 0.95, shardEvery: 7, knocked: 1.1 };
export const upCost = (t, lv) => Math.round((t.cost * (lv === 1 ? 1.1 : 1.7)) / 5) * 5;
export const power = (lv) => [1, 1.9, 3.3][lv - 1];

/** the good bean's SIDE OF BEANS: 15% off every tower a level, in fives like every other price */
export const cheaper = (T, lv = 0) => (lv ? Object.fromEntries(Object.entries(T).map(([k, t]) => [k, { ...t, cost: Math.round((t.cost * (1 - 0.15 * lv)) / 5) * 5 }])) : T);

export function createSiege({ level: L, cycle = 0, seed = 1, perks = {}, onEvent = () => {} }) {
  const R = rng(seed * 104729 + 5), K = kindsOf(L), T = cheaper(towersOf(L), perks.crumbs), len = pathLen(L.path), hard = 1 + cycle * 0.14, segs = []; { let a = 0; for (let i = 1; i < L.path.length; i++) { const p = L.path[i - 1], q = L.path[i], l = hyp(q[0] - p[0], q[1] - p[1]); segs.push({ a, l, p, q }); a += l; } }
  const at = (d) => { const s = segs.find((g) => d <= g.a + g.l) || segs.at(-1), u = clamp((d - s.a) / s.l, 0, 1); return { x: s.p[0] + (s.q[0] - s.p[0]) * u, y: s.p[1] + (s.q[1] - s.p[1]) * u, dx: (s.q[0] - s.p[0]) / s.l, dy: (s.q[1] - s.p[1]) / s.l }; };
  const home = at(len), tw = L.twist, ev = (t, d = {}) => onEvent(t, d); let gid = 1, prev = {};
  const st = { t: 0, phase: 'rest', rest: 14, wave: 0, waves: L.waves.length, crumbs: Math.round(L.crumbs * (1 + 0.35 * (perks.crumbs || 0))), bites: L.bites + 2 * (perks.heart || 0), maxBites: L.bites + 2 * (perks.heart || 0), shield: perks.shield || 0, score: 0, guys: [], towers: [], shots: [], marks: [], shardT: 5, queue: [], qT: 0, boss: null, home, len, at, T, bombT: 0, hurlT: 0, pode: { x: home.x - 1.5, y: home.y, face: Math.PI, goal: null, slam: 0 }, leaked: 0, built: 0 };
  const P = st.pode, hero = D.hero * (1 + 0.12 * (perks.legs || 0)), arm = 1.5 + 0.5 * (perks.arms || 0), boom = 1 + 0.5 * (perks.bomb || 0);
  function spawn(k, o = {}) {
    const kind = K[k] || K.eater, w = Math.max(1, st.wave), hp = D.guyHp * kind.hp * (1 + D.grow * (w - 1)) * hard * (tw === 'feast' ? 0.72 : 1) * (o.small || 1);
    const g = { id: gid++, k: kind.id, glass: false, look: gid * 3 + (seed % 8), size: kind.size * (o.small ? 0.65 : 1), hp, max: hp, speed: D.guySpeed * kind.speed * (tw === 'rush' ? 1.25 : tw === 'ice' ? 1.15 : 1), ability: o.small ? 'none' : kind.ability, lives: kind.ability === 'bouncy' && !o.small ? 2 : 1, d: o.d ?? 0, off: (R() * 2 - 1) * 0.38, slow: 0, stun: 0, burst: R() * 3, worth: Math.max(2, Math.round(D.crumbs * Math.sqrt(kind.hp) * (tw === 'rush' ? 1.35 : 1) * (o.small ? 0.4 : 1))), ...o.extra };
    st.guys.push(g); return g;
  }
  /** the patch of floor a spot on the path has right now */
  st.floorAt = (d) => (L.floor || []).find((f) => st.wave >= f.wave && d >= f.from * len && d <= f.to * len) || null;
  /** glass on its way down: the spot is outlined in red first, so stepping out of it is a choice */
  const shards = (n) => { for (let i = 0; i < n; i++) { const q = i ? (i % 2 && st.towers.length ? st.towers[Math.floor(R() * st.towers.length)] : { x: P.x + (R() * 2 - 1) * 3, y: P.y + (R() * 2 - 1) * 3 }) : P; st.marks.push({ id: gid++, x: clamp(q.x, 0.6, SIEGE.w - 0.6), y: clamp(q.y, 0.6, SIEGE.h - 0.6), t: -i * 0.18 }); } ev('shardsS', { n }); };
  function stepMarks(dt) {
    if (L.shards && st.phase === 'wave' && !st.boss) { st.shardT -= dt; if (st.shardT <= 0) { st.shardT = D.shardEvery; shards(L.shards); } }
    for (const m of [...st.marks]) { m.t += dt; if (m.t < D.markT) continue; st.marks.splice(st.marks.indexOf(m), 1); const got = hyp(P.x - m.x, P.y - m.y) < D.markR && P.slam <= 0; if (got) { P.knocked = D.knocked; P.goal = null; } for (const q of st.towers) if (hyp(q.x - m.x, q.y - m.y) < D.markR) q.stun = Math.max(q.stun, 2); ev('shardS', { x: m.x, y: m.y, got }); }
  }
  const baby = (d) => spawn('runner', { d, extra: { glass: true, baby: true, size: 0.8, speed: 1.2, ability: 'none', lives: 1, hp: 55 * hard, max: 55 * hard, worth: 6 } });
  function nextWave(early) {
    if (st.phase !== 'rest') return false; if (early && st.wave && st.rest > 1) { const b = Math.round(st.rest * 2.5); st.crumbs += b; ev('early', { b }); }
    st.wave++; st.phase = 'wave'; st.queue = [];
    if (st.wave <= st.waves) { const w = L.waves[st.wave - 1], left = w.guys.map((g) => ({ k: g.k, n: Math.round(g.n * (tw === 'feast' ? 1.4 : 1)) })); while (left.some((g) => g.n > 0)) for (const g of left) if (g.n > 0) { g.n--; st.queue.push(g.k); } st.gap = w.gap; ev('waveS', { wave: st.wave, of: st.waves }); }
    else { const hp = L.boss.hp * hard; st.boss = spawn('eater', { extra: { glass: true, boss: true, size: 2.2, speed: 0.62 * L.boss.speed, ability: 'none', lives: 1, hp, max: hp, worth: 200, next: 5, mi: 0, shield: 0 } }); st.queue = ['eater', 'runner', 'eater', 'eater', 'runner', 'eater']; st.gap = 2.2; ev('bossS', { name: L.boss.name }); }
    st.qT = 0; return true;
  }
  function hit(g, dmg, how = {}) {
    if (g.hp <= 0) return; if (g.shield > 0 && !how.pode && !how.glass) dmg *= 0.1; if (g.ability === 'armored' && how.light) dmg *= 0.5; if (g.glass && how.glass) dmg *= 3; else if (g.glass && how.light) dmg *= 0.7;
    g.hp -= dmg; if (g.hp > 0) return; if (g.lives > 1) { g.lives--; g.hp = g.max * 0.5; g.stun = 0.4; ev('bounceS', g); return; }
    st.guys.splice(st.guys.indexOf(g), 1); st.crumbs += g.worth; st.score += Math.round((g.boss ? 8000 + cycle * 2000 : g.max * 6) * (g.glass ? 1.2 : 1)); const p = at(g.d); ev(g.boss ? 'bossDownS' : 'downS', { x: p.x, y: p.y, glass: g.glass, worth: g.worth, look: g.look, size: g.size });
    if (g.ability === 'splits') for (const s of [-0.35, 0.35]) spawn(g.k, { d: Math.max(0, g.d + s), small: 0.35 });
    if (g.boss) { st.boss = null; st.phase = 'won'; for (const o of [...st.guys]) { const q = at(o.d); ev('downS', { x: q.x, y: q.y, glass: o.glass, worth: 0, look: o.look, size: o.size }); } st.guys = []; st.queue = []; st.score += st.bites * 500; ev('wonS', {}); }
  }
  st.canBuild = (i, id) => { const t = T[id], has = st.towers.find((q) => q.spot === i); return !!t && !has && !!L.spots[i] && st.crumbs >= t.cost; };
  st.build = (i, id) => { if (!st.canBuild(i, id) || st.phase === 'won' || st.phase === 'lost') return false; const t = T[id]; st.crumbs -= t.cost; st.towers.push({ id: gid++, spot: i, type: id, x: L.spots[i][0], y: L.spots[i][1], lv: 1, cd: 0.2, stun: 0, spent: t.cost, aim: 0, fire: 0 }); st.built++; ev('built', { x: L.spots[i][0], y: L.spots[i][1], id }); return true; };
  st.upgrade = (i) => { const q = st.towers.find((o) => o.spot === i); if (!q || q.lv >= D.maxLv) return false; const c = upCost(T[q.type], q.lv); if (st.crumbs < c) return false; st.crumbs -= c; q.lv++; q.spent += c; ev('upgraded', { x: q.x, y: q.y, lv: q.lv }); return true; };
  st.sell = (i) => { const q = st.towers.find((o) => o.spot === i); if (!q) return false; st.crumbs += Math.round(q.spent * 0.6); st.towers.splice(st.towers.indexOf(q), 1); ev('sold', { x: q.x, y: q.y }); return true; };
  st.next = () => nextWave(true);
  st.range = (t) => t.range * (tw === 'night' ? 0.8 : 1);
  function stepTowers(dt) {
    for (const q of st.towers) {
      q.cd -= dt; q.fire = Math.max(0, q.fire - dt); if (q.stun > 0) { q.stun -= dt; continue; } if (q.cd > 0) continue; const t = T[q.type], r = st.range(t), dmg = t.dmg * power(q.lv);
      const inR = st.guys.filter((g) => { const p = at(g.d); return hyp(p.x - q.x, p.y - q.y) <= r + g.size * 0.3; }); if (!inR.length) continue; inR.sort((a, b) => b.d - a.d); q.cd = t.rate; q.fire = 0.18;
      if (t.effect === 'pulse' || t.effect === 'slow') { for (const g of [...inR]) { if (t.effect === 'slow') { if (g.ability !== 'bouncy') g.slow = Math.max(g.slow, 0.9); else if (!g.loose) { g.loose = true; g.stun = Math.max(g.stun, 1.3); const p = at(g.d); ev('caughtS', { x: p.x, y: p.y }); } } if (t.effect === 'slow') g.slowK = g.boss ? 0.8 : (tw === 'ice' ? 0.42 : 0.55) - (q.lv - 1) * 0.07; hit(g, dmg, { light: true }); } ev('pulse', { x: q.x, y: q.y, r, id: q.type }); continue; }
      const g = t.effect === 'glass' ? inR.find((o) => o.glass) || inR[0] : inR[0], p = at(g.d); q.aim = Math.atan2(p.x - q.x, p.y - q.y); st.shots.push({ id: gid++, type: q.type, x: q.x, y: q.y, sx: q.x, sy: q.y, to: g, tx: p.x, ty: p.y, dmg, effect: t.effect, u: 0, T: hyp(p.x - q.x, p.y - q.y) / (t.effect === 'glass' ? 9 : 14) + 0.05 }); ev('shot', { id: q.type, x: q.x, y: q.y });
    }
    for (const s of [...st.shots]) { s.u += dt / s.T; if (s.to.hp > 0) { const p = at(s.to.d); s.tx = p.x; s.ty = p.y; } s.x = s.sx + (s.tx - s.sx) * s.u; s.y = s.sy + (s.ty - s.sy) * s.u; if (s.u < 1) continue; st.shots.splice(st.shots.indexOf(s), 1);
      const light = s.effect === 'none', area = s.effect === 'glass' ? 0.8 : s.effect === 'splash' ? 1.4 : 0; if (area) for (const g of [...st.guys]) { const p = at(g.d); if (hyp(p.x - s.tx, p.y - s.ty) < area + g.size * 0.25) hit(g, s.dmg * (g === s.to ? 1 : 0.6), { glass: s.effect === 'glass' }); } else hit(s.to, s.dmg, { light }); if (s.effect === 'stun' && s.to.hp > 0 && !s.to.boss && R() < 0.35) s.to.stun = 0.5; ev('impact', { x: s.tx, y: s.ty, id: s.type }); }
  }
  function stepGuys(dt) {
    if (st.queue.length) { st.qT -= dt; if (st.qT <= 0) { spawn(st.queue.shift()); st.qT = st.gap; } }
    for (const g of [...st.guys]) {
      if (!st.guys.includes(g)) continue; g.slow = Math.max(0, g.slow - dt); g.shield = Math.max(0, (g.shield || 0) - dt); if (g.stun > 0) { g.stun -= dt; continue; }
      let v = g.speed * (g.slow > 0 ? g.slowK || 0.55 : 1); const fl = st.floorAt(g.d); if (fl) v *= g.boss ? 1 + (GRIP[fl.kind] - 1) * 0.4 : GRIP[fl.kind]; if (g.ability === 'charge') { g.burst -= dt; if (g.burst < 0) v *= 2; if (g.burst < -1) g.burst = 3; }
      g.d += v * dt;
      if (g.boss) { g.next -= dt; if (g.next <= 0) { g.next = 6; const m = L.boss.moves[g.mi++ % L.boss.moves.length], p = at(g.d); ev('bossMoveS', { move: m, x: p.x, y: p.y }); if (m === 'babies') { baby(g.d + 0.8); baby(Math.max(0, g.d - 0.8)); } else if (m === 'shield') g.shield = 2.6; else if (m === 'shards') shards(4); else { const q = [...st.towers].sort((a, b) => hyp(a.x - p.x, a.y - p.y) - hyp(b.x - p.x, b.y - p.y))[0]; if (q) q.stun = 3; } } }
      if (g.d >= len) { st.guys.splice(st.guys.indexOf(g), 1); if (st.shield > 0 && !g.boss) { st.shield--; const q = at(len); ev('beanSkin', { x: q.x, y: q.y }); continue; } st.leaked++; st.bites -= g.boss ? 99 : g.size > 1.3 ? 2 : 1; ev('leak', { boss: !!g.boss }); if (st.bites <= 0) { st.bites = 0; st.phase = 'lost'; ev('lostS', { boss: !!g.boss }); return; } }
    }
    if (st.phase === 'wave' && !st.queue.length && !st.guys.length) { st.phase = 'rest'; st.rest = D.rest; const b = 20 + st.wave * 6; st.crumbs += b; st.score += 400 * st.wave; ev('clearS', { wave: st.wave, b, boss: st.wave >= st.waves }); }
  }
  st.near = () => st.guys.map((g) => { const p = at(g.d); return { g, p, d: hyp(p.x - P.x, p.y - P.y) }; }).sort((a, b) => a.d - b.d);
  st.spotNear = (r = 1.3) => { let best = -1, bd = r; L.spots.forEach((s, i) => { const d = hyp(s[0] - P.x, s[1] - P.y); if (d < bd) { bd = d; best = i; } }); return best; };
  function stepPode(dt, inp) {
    if (P.knocked > 0) { P.knocked -= dt; inp = { ...inp, mx: 0, my: 0, grab: 0, trick: 0 }; }
    let mx = inp.mx || 0, my = inp.my || 0; if (hyp(mx, my) > 0.15) P.goal = null; else if (P.goal) { const d = hyp(P.goal.x - P.x, P.goal.y - P.y); if (d < 0.15) P.goal = null; else { mx = (P.goal.x - P.x) / d; my = (P.goal.y - P.y) / d; } }
    const m = hyp(mx, my); if (m > 1) { mx /= m; my /= m; } P.x = clamp(P.x + mx * hero * dt, 0.5, SIEGE.w - 0.5); P.y = clamp(P.y + my * hero * dt, 0.5, SIEGE.h - 0.5); if (m > 0.15) P.face = Math.atan2(mx, my); P.moving = m > 0.15;
    st.bombT = Math.max(0, st.bombT - dt); st.hurlT = Math.max(0, st.hurlT - dt); if (P.slam > 0) { P.slam -= dt; if (P.slam <= 0) { for (const n of st.near()) if (n.d < D.bombR + n.g.size * 0.3) { hit(n.g, (n.g.glass ? D.bombGlass : D.bombDmg) * boom * (1 + D.grow * 0.7 * (st.wave - 1)), { pode: true }); if (n.g.hp > 0) n.g.stun = n.g.boss ? 0.5 : 1; } ev('bombS', { x: P.x, y: P.y }); } }
    const press = (n) => { const p = inp[n] && !prev[n]; prev[n] = inp[n]; return p; };
    if (press('trick') && st.bombT <= 0) { st.bombT = D.bombCd; P.slam = 0.45; ev('leapS', {}); }
    if (press('grab')) { const n = st.near()[0]; if (n && n.d < arm && st.hurlT <= 0) { st.hurlT = D.hurlCd; if (!n.g.boss) { n.g.d = Math.max(0, n.g.d - D.hurlBack / Math.max(1, n.g.size)); n.g.stun = 0.5; } hit(n.g, D.hurlDmg * (1 + D.grow * 0.7 * (st.wave - 1)), { pode: true }); ev('hurl', { x: n.p.x, y: n.p.y, boss: !!n.g.boss }); } else if (!(n && n.d < arm)) ev('menu', { spot: st.spotNear() }); }
    if (press('jump')) nextWave(true);
  }
  /** inp: mx, my (-1 to 1), grab, trick, jump (held) */
  st.step = (dt, inp = {}) => { const n = Math.max(1, Math.ceil(dt / (1 / 30))), h = dt / n; for (let i = 0; i < n; i++) { st.t += h; if (st.phase === 'won' || st.phase === 'lost') return; stepPode(h, inp); stepMarks(h); if (st.phase === 'rest') { st.rest -= h; if (st.rest <= 0) nextWave(false); } if (st.phase === 'wave') stepGuys(h); if (st.phase === 'wave') stepTowers(h); } };
  return st;
}

/** a player made of rules. skill 0 to 1: how well it spends, and whether pode himself does anything */
export function siegeBot(skill, L, seed = 1) {
  const R = rng(seed * 57 + 3), T = towersOf(L); let think = 0; let cover = null;
  return (st, dt) => {
    const out = { mx: 0, my: 0, grab: 0, trick: 0, jump: 0 }, P = st.pode;
    if (!cover) cover = L.spots.map((s, i) => { let c = 0; for (let d = 0; d < st.len; d += 0.4) { const p = st.at(d); if (hyp(p.x - s[0], p.y - s[1]) < 3.1) c++; } return { i, c: skill > 0.5 ? c : R() }; }).sort((a, b) => b.c - a.c);
    think -= dt; if (think <= 0) { think = skill > 0.5 ? 0.6 : 3.5; const free = cover.filter((q) => !st.towers.some((t) => t.spot === q.i)), n = st.towers.length, plan = ['beans', 'beans', 'plant', 'beans', 'sling', 'speaker', 'sling', 'beans', 'sling', 'plant', 'sling', 'speaker'], id = skill > 0.5 ? (L.special && n === 3 ? 'special' : plan[n % plan.length]) : Object.keys(T)[Math.floor(R() * Object.keys(T).length)];
      if (free.length && (n < 5 || skill <= 0.5 || n < L.spots.length * 0.8)) { if (st.crumbs >= T[id].cost) st.build(free[0].i, id); } else { const up = [...st.towers].filter((t) => t.lv < 3 && (t.type !== 'plant' || t.lv < 1)).sort((a, b) => a.lv - b.lv || (b.type === 'sling') - (a.type === 'sling'))[0]; if (up) st.upgrade(up.spot); } }
    if (skill > 0.5) { const near = st.near(), front = near.sort((a, b) => b.g.d - a.g.d)[0], b = st.boss && near.find((n) => n.g.boss), g = b || front; if (g) { const dx = g.p.x - P.x, dy = g.p.y - P.y, d = hyp(dx, dy) || 1; if (d > 0.9) { out.mx = dx / d; out.my = dy / d; } if (d < 1.4) { if (st.bombT <= 0) out.trick = 1; else if (st.hurlT <= 0 && Math.floor(st.t * 8) % 2) out.grab = 1; } } }
    // a good player reads the red outline and steps out of it
    if (skill > 0.5) { const m = st.marks.filter((q) => q.t > 0.2 - (skill - 0.5) * 0.2 && hyp(q.x - P.x, q.y - P.y) < D.markR + 0.35).sort((a, b) => b.t - a.t)[0]; if (m) { const dx = P.x - m.x, dy = P.y - m.y, d = hyp(dx, dy); out.mx = d > 0.05 ? dx / d : 1; out.my = d > 0.05 ? dy / d : 0; out.grab = 0; } }
    return out;
  };
}
