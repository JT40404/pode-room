// the 3D level, as pure logic (no graphics): the game draws it (src/pb/arena.js) and bots playtest it on the server.
// x is right, z is toward the camera, y is up. pode grabs a hungry guy, throws him through a glass table, or jumps and
// powerbombs him through it. when every table on the floor is smashed the next wave comes, and last the boss table
import { kindsOf, rng, lookFor } from './_levelkit.js';
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), hyp = Math.hypot;
export const A = { run: 5.4, carry: 4.4, jump: 7.6, grav: 18, reach: 2, spinR: 2, spinCd: 1.1, throwV: 14, slamR: 2.6, tableR: 1.15, bossR: 1.7, maxMult: 5 };

export function createArena({ level: L, hearts = 3, cycle = 0, seed = 1, perks = {}, onEvent = () => {} }) {
  const R = rng(seed * 7919 + 13), K = kindsOf(L), S = L.size, hard = 1 + cycle * 0.06;
  const st = { t: 0, phase: 'intro', phaseT: 0, wave: 0, waves: L.waves.length, hearts, shield: perks.shield || 0, score: 0, mult: 1, wind: { x: 0, z: 0, t: 0, a: R() * 6 }, bombs: 0, hits: 0,
    pode: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, face: Math.PI, held: null, spinT: 0, spinCd: 0, flip: 0, inv: 0, slam: false, air: false }, guys: [], tables: [], boss: null, rings: [], drops: [], spawnT: 0 };
  const P = st.pode, ev = (t, d = {}) => onEvent(t, d); let gid = 1, prev = { jump: 0, grab: 0, trick: 0 };
  const add = (n) => { const v = Math.round(n * st.mult); st.score += v; return v; };
  const blocked = (x, z, r) => { for (const [bx, bz, w, d] of L.blocks) { const dx = Math.max(0, Math.abs(x - bx) - w / 2), dz = Math.max(0, Math.abs(z - bz) - d / 2); if (hyp(dx, dz) < r) return true; } return false; };
  const keepIn = (o, r) => { // walls and blocks push back
    o.x = clamp(o.x, -S + r, S - r); o.z = clamp(o.z, -S + r, S - r);
    for (const [bx, bz, w, d] of L.blocks) { const nx = clamp(o.x, bx - w / 2, bx + w / 2), nz = clamp(o.z, bz - d / 2, bz + d / 2), dx = o.x - nx, dz = o.z - nz, q = hyp(dx, dz); if (q < r) { if (q > 1e-4) { o.x = nx + (dx / q) * r; o.z = nz + (dz / q) * r; } else if (Math.abs(o.x - bx) / w > Math.abs(o.z - bz) / d) o.x = bx + Math.sign(o.x - bx || 1) * (w / 2 + r); else o.z = bz + Math.sign(o.z - bz || 1) * (d / 2 + r); } }
  };
  function place(r, far) { for (let i = 0; i < 80; i++) { const x = (R() * 2 - 1) * (S - 3), z = (R() * 2 - 1) * (S - 3); if (!blocked(x, z, r + (i < 60 ? 1.7 : 0.5)) && hyp(x - P.x, z - P.z) > far && st.tables.every((t) => hyp(t.x - x, t.z - z) > 3.4)) return { x, z }; } return { x: (R() < 0.5 ? -1 : 1) * (S - 2), z: (R() * 2 - 1) * (S - 3) }; }
  function addTable(hp, baby = false, at = null) { const p = at || place(A.tableR, 3.5); st.tables.push({ id: gid++, x: p.x, z: p.z, r: baby ? 0.75 : A.tableR, hp, max: hp, baby, a: R() * 6 }); }
  function addGuy(k, at = null, small = 1) {
    const kind = K[k] || K.eater, side = Math.floor(R() * 4), u = (R() * 2 - 1) * (S - 1.5), e = S - 0.8, p = at || (side === 0 ? { x: u, z: -e } : side === 1 ? { x: e, z: u } : side === 2 ? { x: -e, z: u } : { x: u, z: e });
    const g = { id: gid++, k: kind.id, look: lookFor(gid + (seed % 12)), size: kind.size * small, speed: 2.35 * kind.speed * hard, ability: small < 1 ? 'none' : kind.ability, lives: kind.ability === 'bouncy' ? 2 : 1, x: p.x, y: 0, z: p.z, vx: 0, vy: 0, vz: 0, face: 0, state: 'chase', t: 0, cd: 0.6, burst: R() * 3, spin: 0 };
    st.guys.push(g); return g;
  }
  const want = () => (st.phase === 'boss' ? [{ k: 'eater', n: 3 }, ...(L.kinds[0] ? [{ k: L.kinds[0].id, n: 1 }] : [])] : L.waves[st.wave - 1]?.guys || []);
  function startWave() { st.wave++; st.phase = 'wave'; st.phaseT = 0; const w = L.waves[st.wave - 1]; for (let i = 0; i < w.tables; i++) addTable(w.hp); st.spawnT = 0; ev('wave3', { wave: st.wave, of: st.waves }); }
  function startBoss() { st.phase = 'boss'; st.phaseT = 0; const hp = Math.round(L.boss.hp * (1 + cycle * 0.2)), p = place(A.bossR, 6); st.boss = { x: p.x, z: p.z, y: 0, hp, max: hp, state: 'walk', t: 0, next: 2.6, i: 0, vx: 0, vz: 0, rage: false, hit: 0 }; ev('boss3', { name: L.boss.name }); }
  function hurt(why, from) {
    if (P.inv > 0 || st.phase === 'won' || st.phase === 'lost') return;
    if (st.shield > 0) { st.shield--; P.inv = 1.7; ev('beanSkin', {}); return; }
    st.hearts--; st.hits++; st.mult = 1; P.inv = 1.7; P.slam = false; if (P.held) drop(); const d = from ? hyp(P.x - from.x, P.z - from.z) || 1 : 1; if (from) { P.vx = ((P.x - from.x) / d) * 9; P.vz = ((P.z - from.z) / d) * 9; } P.vy = 3.5;
    ev('hurt', { why }); if (st.hearts <= 0) { st.phase = 'lost'; st.phaseT = 0; ev('lost', { why }); }
  }
  function drop() { const g = P.held; if (!g) return; P.held = null; g.state = 'stun'; g.t = 0.9; g.y = 0; g.x = P.x + Math.sin(P.face) * 0.9; g.z = P.z + Math.cos(P.face) * 0.9; }
  function ko(g, how) {
    if (g.state === 'ko') return; if (P.held === g) P.held = null;
    if (g.lives > 1 && how !== 'glass') { g.lives--; g.state = 'stun'; g.t = 1; g.y = 0; ev('bounce', g); return; }
    g.state = 'ko'; g.t = 1.3; add(100); ev('ko3', { x: g.x, y: g.y, z: g.z, how });
    if (g.ability === 'splits') for (const s of [-1, 1]) { const n = addGuy(g.k, { x: g.x + s * 0.7, z: g.z }, 0.62); n.state = 'stun'; n.t = 0.5; keepIn(n, 0.4); }
  }
  function hitTable(t, dmg) { t.hp -= dmg; ev('crack3', { id: t.id, x: t.x, z: t.z, hp: t.hp }); add(150 * dmg); if (t.hp <= 0) { st.tables.splice(st.tables.indexOf(t), 1); const pts = add(t.baby ? 300 : 1000); ev('smash3', { id: t.id, x: t.x, z: t.z, pts }); st.mult = Math.min(A.maxMult, st.mult + 1); } }
  function hitBoss(dmg) { const b = st.boss; if (!b || b.hp <= 0) return; b.hp -= dmg; b.hit = 0.25; const pts = add(400 * dmg); ev('bossHit', { x: b.x, z: b.z, hp: b.hp, dmg, pts });
    if (!b.rage && b.hp <= b.max * 0.45) { b.rage = true; ev('rage', {}); } if (b.hp <= 0) { st.phase = 'won'; st.phaseT = 0; st.rings = []; st.drops = []; for (const g of [...st.guys]) if (g.state !== 'ko') ko(g, 'blast'); st.tables = []; const p2 = add(8000 + cycle * 2000); ev('bossDown3', { x: b.x, z: b.z, pts: p2 }); } }

  function aim() { // what he'd hit throwing the way he faces: a table or the boss first, then a guy
    let best = null; const see = (o, w, r) => { const dx = o.x - P.x, dz = o.z - P.z, d = hyp(dx, dz), off = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - P.face), Math.cos(Math.atan2(dx, dz) - P.face))); if (d > 11 || off > 0.85) return; const s = off * 2 + d * 0.06 + w; if (!best || s < best.s) best = { s, a: Math.atan2(dx, dz), d, r }; };
    for (const t of st.tables) see(t, 0, t.r); if (st.boss && st.boss.hp > 0) see(st.boss, 0, A.bossR); for (const g of st.guys) if (g !== P.held && g.state !== 'ko' && g.state !== 'fly') see(g, 0.9, 0.6);
    return best;
  }
  function stepPode(dt, inp) {
    const low = L.twist === 'lowgrav', ice = L.twist === 'ice', m = hyp(inp.mx || 0, inp.mz || 0), k = m > 1 ? 1 / m : 1, sp = (P.held ? A.carry : A.run) * (1 + 0.1 * (perks.legs || 0)), tx = (inp.mx || 0) * k * sp, tz = (inp.mz || 0) * k * sp;
    const e = 1 - Math.exp(-dt * (P.air ? 5 : ice ? 2 : 13)); P.vx += (tx - P.vx) * e; P.vz += (tz - P.vz) * e;
    if (m > 0.15) { const a = Math.atan2(inp.mx, inp.mz); P.face += Math.atan2(Math.sin(a - P.face), Math.cos(a - P.face)) * (1 - Math.exp(-dt * 14)); }
    if (L.twist === 'wind') { const w = st.wind; w.t -= dt; if (w.t <= 0) { w.t = 5; w.a += 1.2 + R() * 2; w.x = Math.sin(w.a); w.z = Math.cos(w.a); ev('gust3', { x: w.x, z: w.z }); } P.x += w.x * 1.3 * dt; P.z += w.z * 1.3 * dt; }
    const press = (n) => { const p = inp[n] && !prev[n]; prev[n] = inp[n]; return p; }, jump = press('jump'), grab = press('grab'), trick = press('trick');
    P.inv = Math.max(0, P.inv - dt); P.spinCd = Math.max(0, P.spinCd - dt); P.spinT = Math.max(0, P.spinT - dt);
    if (jump && !P.air) { P.vy = A.jump * (low ? 1.15 : 1) * (1 + 0.08 * (perks.legs || 0)); P.air = true; ev('jump3'); }
    if (P.air) { P.vy -= (P.slam ? 60 : low ? 8.5 : A.grav) * dt; P.y += P.vy * dt; if (P.y <= 0) { P.y = 0; P.vy = 0; P.air = false; if (P.slam) land(); else ev('land3'); } }
    if (grab) {
      if (P.held && P.air && P.y > 0.35 && !P.slam) { P.slam = true; P.vy = Math.min(P.vy, -9); ev('slam3'); }
      else if (P.held && !P.slam) { const g = P.held, t = aim(), a = t ? t.a : P.face; P.held = null; P.face = a; g.state = 'fly'; g.t = 1.4; g.x = P.x; g.z = P.z; g.y = P.y + 1.35; const T = t ? Math.max(0.12, t.d / A.throwV) : 0.6; g.vx = Math.sin(a) * A.throwV; g.vz = Math.cos(a) * A.throwV; g.vy = Math.min(5, (0.5 - g.y) / T + 0.5 * 14 * T); g.chain = 0; ev('throw3', { aimed: !!t }); }
      else if (!P.held) { let best = null; for (const g of st.guys) { if (g.state === 'ko' || g.state === 'fly') continue; const dx = g.x - P.x, dz = g.z - P.z, d = hyp(dx, dz), off = Math.cos(Math.atan2(dx, dz) - P.face); if (d < A.reach + 0.45 * (perks.arms || 0) + g.size * 0.3 && P.y < 1.2 && (off > -0.3 || d < 1.2)) { const s = d - off; if (!best || s < best.s) best = { s, g }; } }
        if (!best) ev('whiff3'); else if (best.g.size > 1.55 && best.g.state !== 'stun') ev('heavy', { x: best.g.x, z: best.g.z }); else { P.held = best.g; best.g.state = 'held'; add(20); ev('grab3', { x: best.g.x, z: best.g.z }); } }
    }
    if (trick && P.spinCd <= 0) { P.spinT = 0.42; P.spinCd = A.spinCd; if (P.air && !P.slam) { st.mult = Math.min(A.maxMult, st.mult + 1); add(80); ev('flip3', { mult: st.mult }); } else ev('spin3');
      for (const g of st.guys) { if (g.state === 'ko' || g.state === 'held' || g.state === 'fly') continue; const dx = g.x - P.x, dz = g.z - P.z, d = hyp(dx, dz) || 1; if (d < A.spinR + g.size * 0.4) { g.vx = (dx / d) * 8; g.vz = (dz / d) * 8; g.state = 'stun'; g.t = g.ability === 'armored' ? 0.35 : 1.5; } }
      for (const t of [...st.tables]) if (t.baby && hyp(t.x - P.x, t.z - P.z) < A.spinR) hitTable(t, 1); }
    P.x += P.vx * dt; P.z += P.vz * dt; keepIn(P, 0.55);
    if (P.y < 0.7) for (const t of st.tables) if (!t.baby) { const dx = P.x - t.x, dz = P.z - t.z, d = hyp(dx, dz) || 1; if (d < t.r + 0.35) { const nx = t.x + (dx / d) * (t.r + 0.35), nz = t.z + (dz / d) * (t.r + 0.35);
      // never pinched: with a wall, a block or another table where the glass would push him, it lets him walk out instead
      if (Math.abs(nx) > S - 0.5 || Math.abs(nz) > S - 0.5 || blocked(nx, nz, 0.5) || st.tables.some((o) => o !== t && !o.baby && hyp(o.x - nx, o.z - nz) < o.r + 0.3)) continue; P.x = nx; P.z = nz; } }
    if (P.held) { P.held.x = P.x; P.held.z = P.z; P.held.y = P.y + 1.35; P.held.face = P.face; }
  }
  function land() { // the powerbomb: whoever he's carrying goes through whatever he lands on
    P.slam = false; const g = P.held; if (!g) return; P.held = null; st.bombs++; let through = false;
    for (const t of [...st.tables]) if (hyp(t.x - P.x, t.z - P.z) < A.slamR + t.r * 0.4) { hitTable(t, 3 + (perks.bomb || 0)); through = true; }
    if (st.boss && st.boss.hp > 0 && hyp(st.boss.x - P.x, st.boss.z - P.z) < A.slamR + A.bossR * 0.6) { hitBoss(3 + (perks.bomb || 0)); through = true; }
    g.y = 0; g.x = P.x + Math.sin(P.face) * 0.8; g.z = P.z + Math.cos(P.face) * 0.8; ko(g, 'glass'); for (const o of st.guys) if (o.state !== 'ko' && hyp(o.x - P.x, o.z - P.z) < 2.6) ko(o, 'blast');
    const pts = add(through ? 900 : 300); ev('bomb3', { x: P.x, z: P.z, through, pts }); P.vy = 4; P.air = true; P.inv = Math.max(P.inv, 0.6);
  }
  function stepGuys(dt) {
    for (const g of [...st.guys]) {
      if (g.state === 'held') continue; g.t -= dt; g.cd -= dt;
      if (g.state === 'ko') { g.y = Math.max(0, g.y - 6 * dt); if (g.t <= 0) st.guys.splice(st.guys.indexOf(g), 1); continue; }
      if (g.state === 'fly') {
        g.vy -= 14 * dt; g.x += g.vx * dt; g.z += g.vz * dt; g.y += g.vy * dt; g.spin += dt * 12;
        const t = st.tables.find((q) => g.y < 1.6 && hyp(q.x - g.x, q.z - g.z) < q.r + 0.55 * g.size); if (t) { hitTable(t, g.size > 1.3 ? 2 : 1); ko(g, 'glass'); continue; }
        if (st.boss && st.boss.hp > 0 && g.y < 2.6 && hyp(st.boss.x - g.x, st.boss.z - g.z) < A.bossR + 0.4) { hitBoss(g.size > 1.3 ? 2 : 1); ko(g, 'glass'); continue; }
        const o = st.guys.find((q) => q !== g && q.state !== 'ko' && q.state !== 'held' && q.state !== 'fly' && g.y < 1.6 && hyp(q.x - g.x, q.z - g.z) < 0.75 * (g.size + q.size)); if (o) { g.chain++; ko(o, 'bonk'); ev('bonk3', { x: o.x, z: o.z, n: g.chain, pts: add(200 * g.chain) }); }
        if (g.y <= 0 || Math.abs(g.x) > S - 0.4 || Math.abs(g.z) > S - 0.4 || blocked(g.x, g.z, 0.3)) { g.y = Math.max(0, g.y); g.x = clamp(g.x, -S + 0.6, S - 0.6); g.z = clamp(g.z, -S + 0.6, S - 0.6); ko(g, 'floor'); }
        continue;
      }
      const dx = P.x - g.x, dz = P.z - g.z, d = hyp(dx, dz) || 1;
      if (g.state === 'stun') { g.vx *= Math.exp(-dt * 4); g.vz *= Math.exp(-dt * 4); if (g.t <= 0) g.state = 'chase'; }
      else if (g.state === 'wind') { g.vx *= 0.8; g.vz *= 0.8; if (g.t <= 0) { g.state = 'chase'; g.cd = 1.3; ev('snap', { x: g.x, z: g.z }); if (d < 1.05 + g.size * 0.45 && P.y < 0.8) hurt('bite', g); } }
      else { g.face = Math.atan2(dx, dz); let v = g.speed; if (g.ability === 'charge') { g.burst -= dt; if (g.burst < 0) v *= 2.1; if (g.burst < -0.9) g.burst = 2.6; } if (d < 0.85 + g.size * 0.45) { v = 0; if (g.cd <= 0) { g.state = 'wind'; g.t = 0.5; } } const e = 1 - Math.exp(-dt * 6); g.vx += ((dx / d) * v - g.vx) * e; g.vz += ((dz / d) * v - g.vz) * e; }
      g.x += g.vx * dt; g.z += g.vz * dt;
      for (const o of st.guys) if (o !== g && o.state !== 'ko' && o.state !== 'held' && o.state !== 'fly') { const ox = g.x - o.x, oz = g.z - o.z, q = hyp(ox, oz) || 1, r = 0.62 * (g.size + o.size); if (q < r) { g.x += (ox / q) * (r - q) * 0.5; g.z += (oz / q) * (r - q) * 0.5; } }
      for (const t of st.tables) if (!t.baby) { const ox = g.x - t.x, oz = g.z - t.z, q = hyp(ox, oz) || 1, r = t.r + 0.5 * g.size; if (q < r) { g.x = t.x + (ox / q) * r; g.z = t.z + (oz / q) * r; } }
      keepIn(g, 0.55 * g.size);
    }
    // more keep coming: they're also what he throws
    st.spawnT -= dt; if (st.spawnT <= 0 && (st.phase === 'wave' || st.phase === 'boss')) { st.spawnT = 0.8; for (const w of want()) if (st.guys.filter((g) => g.k === w.k && g.state !== 'ko' && g.size > (K[w.k]?.size || 1) * 0.8).length < w.n) { const g = addGuy(w.k); ev('spawn3', { x: g.x, z: g.z }); break; } }
  }
  function stepBoss(dt) {
    const b = st.boss; if (!b || b.hp <= 0) return; b.t += dt; b.hit = Math.max(0, b.hit - dt); const dx = P.x - b.x, dz = P.z - b.z, d = hyp(dx, dz) || 1, sp = L.boss.speed * hard * (b.rage ? 1.25 : 1);
    if (b.state === 'walk') { b.x += (dx / d) * 1.35 * sp * dt; b.z += (dz / d) * 1.35 * sp * dt; b.next -= dt * (b.rage ? 1.35 : 1); if (b.next <= 0) { b.move = L.boss.moves[b.i++ % L.boss.moves.length]; b.state = 'warn'; b.t = 0; b.dx = dx / d; b.dz = dz / d; ev('warn', { move: b.move, x: b.x, z: b.z }); if (b.move === 'rain') for (let i = 0; i < (b.rage ? 7 : 5); i++) st.drops.push({ x: clamp(P.x + (i ? (R() * 2 - 1) * 5 : P.vx * 0.4), -S + 1, S - 1), z: clamp(P.z + (i ? (R() * 2 - 1) * 5 : P.vz * 0.4), -S + 1, S - 1), r: 1.15, t: 1.15 + i * 0.12, id: gid++ }); } }
    else if (b.state === 'warn') { const T = b.move === 'charge' ? 0.85 : 0.75; if (b.t > T) { b.t = 0;
      if (b.move === 'stomp') { st.rings.push({ x: b.x, z: b.z, r: 1.2, v: 7.5, id: gid++ }); if (b.rage) st.rings.push({ x: b.x, z: b.z, r: -2.8, v: 7.5, id: gid++ }); b.state = 'rest'; ev('stomp3', { x: b.x, z: b.z }); }
      else if (b.move === 'charge') { b.state = 'charge'; ev('charge', {}); }
      else if (b.move === 'babies') { for (const s of [-1, 1]) if (st.tables.length < 4) addTable(1, true, { x: clamp(b.x + s * 2, -S + 1, S - 1), z: b.z }); b.state = 'rest'; ev('babies', {}); }
      else b.state = 'rest'; } }
    else if (b.state === 'charge') { b.x += b.dx * 9.5 * dt; b.z += b.dz * 9.5 * dt; if (b.t > 1.05 || Math.abs(b.x) > S - 1.8 || Math.abs(b.z) > S - 1.8) { b.state = 'rest'; b.t = -1; ev('thud', { x: b.x, z: b.z }); } }
    else if (b.t > 0.7) { b.state = 'walk'; b.next = 2.4 / sp; }
    b.x = clamp(b.x, -S + 1.6, S - 1.6); b.z = clamp(b.z, -S + 1.6, S - 1.6);
    if (d < A.bossR + 0.25 && P.y < 1.1 && !P.slam && b.state !== 'rest') hurt('table', b); else if (d < A.bossR && P.y < 1) { P.x = b.x + (dx / d) * A.bossR; P.z = b.z + (dz / d) * A.bossR; }
  }
  function stepHazards(dt) {
    for (const r of [...st.rings]) { r.r += r.v * dt; const d = hyp(P.x - r.x, P.z - r.z); if (r.r > 0.5 && Math.abs(d - r.r) < 0.35 && P.y < 0.3) hurt('stomp', r); if (r.r > S * 2.2) st.rings.splice(st.rings.indexOf(r), 1); }
    for (const q of [...st.drops]) { q.t -= dt; if (q.t <= 0) { st.drops.splice(st.drops.indexOf(q), 1); ev('drop', q); if (hyp(P.x - q.x, P.z - q.z) < q.r + 0.2 && P.y < 1.6) hurt('glass', q); } }
    for (const t of [...st.tables]) if (t.baby) { const dx = P.x - t.x, dz = P.z - t.z, d = hyp(dx, dz) || 1; t.x += (dx / d) * 2 * hard * dt; t.z += (dz / d) * 2 * hard * dt; if (d < 1.05 && P.y < 0.6) { hurt('baby table', t); hitTable(t, 1); } }
  }
  /** inp: mx, mz (-1 to 1), jump, grab, trick (held; a press is worked out here) */
  st.step = (dt, inp = {}) => {
    const n = Math.max(1, Math.ceil(dt / (1 / 30))), h = dt / n;
    for (let i = 0; i < n; i++) {
      st.t += h; st.phaseT += h; if (st.phase === 'won' || st.phase === 'lost') { for (const g of [...st.guys]) { g.t -= h; if (g.t <= 0 && g.state === 'ko') st.guys.splice(st.guys.indexOf(g), 1); } if (st.phase === 'won') stepPode(h, { mx: 0, mz: 0 }); continue; }
      stepPode(h, inp); stepGuys(h); stepBoss(h); stepHazards(h);
      if (st.phase === 'intro' && st.phaseT > 1.4) startWave();
      else if (st.phase === 'wave' && !st.tables.length) { ev('clear3', { wave: st.wave, pts: add(500 * st.wave) }); st.phase = 'gap'; st.phaseT = 0; }
      else if (st.phase === 'gap' && st.phaseT > 1.8) { if (st.wave < st.waves) startWave(); else startBoss(); }
    }
  };
  return st;
}

/** a player made of rules. skill 0 to 1: how fast it reacts, how well it dodges, and whether it bothers with powerbombs */
export function arenaBot(skill, seed = 1) {
  const R = rng(seed * 31 + 7), o = { think: 0, plan: null }; let hold = 0, sx = 0, sz = 0, stuck = 0, side = 0;
  return (st, dt) => {
    const P = st.pode, out = { mx: 0, mz: 0, jump: 0, grab: 0, trick: 0 }, to = (x, z) => { const dx = x - P.x, dz = z - P.z, d = hyp(dx, dz) || 1; out.mx = dx / d; out.mz = dz / d; return d; };
    if (hold > 0) { hold -= dt; if (o.last) { out.mx = o.last.mx; out.mz = o.last.mz; } return out; }
    const live = st.guys.filter((g) => !['ko', 'fly', 'held'].includes(g.state)), near = live.map((g) => ({ g, d: hyp(g.x - P.x, g.z - P.z) })).sort((a, b) => a.d - b.d), tgt = [...st.tables, ...(st.boss?.hp > 0 ? [st.boss] : [])].map((t) => ({ t, d: hyp(t.x - P.x, t.z - P.z) })).sort((a, b) => a.d - b.d)[0];
    if (P.held && tgt) { const d = to(tgt.t.x, tgt.t.z); if (P.air) { if (skill > 0.5 && P.vy < 1 && P.y > 0.5) out.grab = 1; } else if (skill > 0.5 && d < 3.1) out.jump = 1; else if (d < (skill > 0.5 ? 0 : 6)) out.grab = 1; if (st.boss && d < 6 && skill > 0.5 && !P.air && (st.boss.state === 'charge' || R() < 0.02)) out.grab = 1; }
    else if (near[0]) { const pick = near.find((n) => n.g.size <= 1.55 || n.g.state === 'stun') || near[0], d = to(pick.g.x, pick.g.z); if (d < 1.75) out.grab = 1; if (pick.g.size > 1.55 && d < 2) { out.grab = 0; out.trick = 1; } }
    // dodging: only as well as it can
    if (R() < 0.25 + skill * 0.75) {
      if (near.some((n) => n.g.state === 'wind' && n.d < 1.9) && P.spinCd <= 0) { out.trick = 1; out.grab = 0; }
      if (st.rings.some((r) => { const g = hyp(P.x - r.x, P.z - r.z) - r.r; return g > 0 && g < 1.5; }) && !P.air) out.jump = 1;
      const q = st.drops.find((c) => c.t < 0.9 && hyp(c.x - P.x, c.z - P.z) < c.r + 0.7); if (q) { const d = hyp(P.x - q.x, P.z - q.z) || 1; out.mx = (P.x - q.x) / d; out.mz = (P.z - q.z) / d; }
      const b = st.boss; if (b?.hp > 0 && (b.state === 'charge' || (b.state === 'warn' && b.move === 'charge'))) { const s = (P.x - b.x) * b.dz - (P.z - b.z) * b.dx > 0 ? 1 : -1; out.mx = b.dz * s; out.mz = -b.dx * s; } else if (b?.hp > 0 && !P.held && hyp(b.x - P.x, b.z - P.z) < 3) { const d = hyp(b.x - P.x, b.z - P.z) || 1; out.mx = (P.x - b.x) / d; out.mz = (P.z - b.z) / d; }
    }
    // walked into something: go round it for a moment
    if (side > 0) { side -= dt; const a = o.turn; [out.mx, out.mz] = [out.mx * Math.cos(a) - out.mz * Math.sin(a), out.mx * Math.sin(a) + out.mz * Math.cos(a)]; } else if (hyp(out.mx, out.mz) > 0.3) { stuck = hyp(P.x - sx, P.z - sz) < 1.2 * dt ? stuck + dt : 0; if (stuck > 0.35) { stuck = 0; side = 0.8 + R() * 0.8; o.turn = (R() < 0.5 ? -1 : 1) * 1.45; } }
    sx = P.x; sz = P.z;
    if (skill < 0.5 && R() < 0.12) { hold = 0.3 + R() * 0.5; } o.last = out; return out;
  };
}
