// the 3D level, drawn: a camera that follows pode round the floor, over the logic in api/_arena.js
import * as THREE from 'three';
import { createArena, A } from '../../api/_arena.js';
import { THEMES, TWISTS } from '../../api/_levelkit.js';
import { createPode, createGuy, createTable, createPlace, createBits, freeScene } from './actors.js';
import { toon, ink } from './toon.js';
import { hear } from './hear.js';

export function createArenaMode({ level: L, look, hearts, cycle, perks = {}, sfx, pop, flash, rumble, onDone, tint = 0xbfeaf5 }) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 160), T = THEMES[L.theme], place = createPlace(scene, T, L.size * 2, L.size * 2, { dark: L.twist === 'dark' }), bits = createBits(scene);
  for (const [x, z, w, d] of L.blocks) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, d), toon(T.wall)); m.position.set(x, 0.55, z); m.castShadow = m.receiveShadow = true; ink(m, 0.03); scene.add(m); const top = new THREE.Mesh(new THREE.BoxGeometry(w * 0.96, 0.05, d * 0.96), toon(T.accent)); top.position.set(x, 1.12, z); scene.add(top); }
  const pode = createPode(scene, look), guys = new Map(), tables = new Map(), rings = new Map(), drops = new Map(); let boss = null, yaw = 0, shake = 0, doneAt = 0, flip = 0, spin = 0, warnT = 0; const cam = new THREE.Vector3(0, 6, 12), at = new THREE.Vector3();
  const aimRing = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.95, 32), new THREE.MeshBasicMaterial({ color: T.accent, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false })); aimRing.rotation.x = -Math.PI / 2; scene.add(aimRing);
  // a dark level is played by ear too: a sound from the side a hidden thing is on, and a faint pulse on the floor that way
  const dark = L.twist === 'dark', heard = new Map(), pulses = dark ? [0, 1, 2].map(() => { const m = new THREE.Mesh(new THREE.RingGeometry(2.1, 2.45, 24, 1, -0.32, 0.64), new THREE.MeshBasicMaterial({ color: 0xffc07a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, fog: false })); m.rotation.x = -Math.PI / 2; m.visible = false; scene.add(m); return { m, t: 0 }; }) : [];
  function listen(dt) {
    const P = st.pode, b = st.boss, things = [...st.guys.filter((g) => !['ko', 'fly', 'held'].includes(g.state)).map((g) => ({ id: `g${g.id}`, x: g.x, z: g.z })), ...st.tables.map((t) => ({ id: `t${t.id}`, x: t.x, z: t.z, glass: true })), ...(b && b.hp > 0 ? [{ id: 'boss', x: b.x, z: b.z, glass: true }] : [])];
    for (const h of st.phase === 'won' || st.phase === 'lost' ? [] : hear(things, P, yaw, dt, heard)) { sfx.near(h); const q = pulses.reduce((a, c) => (c.t < a.t ? c : a)); q.t = 0.7; q.k = 0.35 + h.near * 0.45; q.m.material.color.set(h.glass ? 0x9fe8ff : 0xffc07a); q.m.rotation.z = Math.atan2(-h.z, h.x); }
    for (const q of pulses) { q.t = Math.max(0, q.t - dt); q.m.visible = q.t > 0; q.m.position.set(P.x, 0.07, P.z); q.m.material.opacity = q.k * Math.sin((1 - q.t / 0.7) * Math.PI) || 0; q.m.scale.setScalar(1 + (1 - q.t / 0.7) * 0.25); }
  }
  const st = createArena({ level: L, hearts, cycle, perks, seed: (Math.random() * 1e6) | 0, onEvent });
  pop(L.name.toUpperCase(), 'nuke', 2600); if (L.by === 'pode') pop('a level pode built', 'small', 2600); if (L.twist !== 'none') pop(dark ? 'the lights are out. listen for them' : TWISTS.arena[L.twist], 'small', 3600); else pop('grab a guy, throw him through the glass', 'small', 3400);
  function onEvent(t, d) {
    switch (t) {
      case 'jump3': sfx.jump(); break; case 'grab3': sfx.grab(); pop('GRABBED', 'small', 700); break; case 'whiff3': sfx.whiff(); break; case 'heavy': sfx.whiff(); pop('too heavy: spin him dizzy first', 'small', 1500); break;
      case 'throw3': sfx.whiff(); sfx.jump(); pode.kick(1.6); break; case 'spin3': sfx.whiff(); spin = 0.42; break; case 'flip3': sfx.trick(d.mult); flip = 0.5; pop(`FLIP  x${d.mult}`, 'trick', 900); break;
      case 'slam3': sfx.whiff(); break; case 'bomb3': sfx.thud(1.3); rumble(0.9, 260); shake = 0.5; pode.kick(-3); bits.ring(d.x, d.z, A.slamR + 0.6); bits.burst(d.x, 0.1, d.z, 14, 0xd8cbb0, 5); pop(d.through ? `POWERBOMB!  +${d.pts.toLocaleString()}` : 'slammed', d.through ? 'big' : 'small', 1700); break;
      case 'crack3': sfx.crack(); bits.burst(d.x, 0.8, d.z, 10); break; case 'smash3': sfx.shatter(); shake = Math.max(shake, 0.3); rumble(0.6, 200); bits.burst(d.x, 0.8, d.z, 42); pop(`TABLE SMASHED  +${d.pts.toLocaleString()}`, 'trick', 1300); break;
      case 'ko3': if (d.how !== 'glass') sfx.thud(0.6); bits.burst(d.x, 0.5, d.z, 6, 0xd8cbb0, 3); break; case 'bonk3': sfx.thud(0.9); pop(d.n > 1 ? `BONK x${d.n}!` : 'BONK!', 'trick', 900); break;
      case 'beanSkin': sfx.crack(); flash('rgba(255,214,90,0.45)', 450); pop('BEAN SKIN: no damage', 'trick', 1500); break;
      case 'hurt': sfx.chomp(); flash('rgba(200,0,0,0.35)', 450); rumble(0.6, 200); pode.kick(2.4, 1); pop({ bite: 'CHOMP', stomp: 'jump the shockwave!', glass: 'GLASS!', table: 'FLATTENED' }[d.why] || 'OUCH', 'bad', 1300); break;
      case 'wave3': sfx.wave(); pop(`SMASH ${L.waves[d.wave - 1].tables} TABLES`, 'wave', 2000); break; case 'clear3': sfx.pode(); pop(d.wave < st.waves ? 'floor cleared' : 'the last table is waking up', d.wave < st.waves ? 'trick' : 'big', 1700); break;
      case 'boss3': sfx.nuke(); shake = 0.8; flash('rgba(255,60,20,0.4)', 800); pop(L.boss.name.toUpperCase(), 'nuke', 3000); pop('throw guys at it. powerbombs hit harder', 'small', 3000); break;
      case 'warn': warnT = 0.8; sfx.whiff(); break; case 'stomp3': sfx.thud(1.4); shake = Math.max(shake, 0.45); bits.burst(d.x, 0.1, d.z, 16, 0xd8cbb0, 6); break; case 'charge': sfx.jump(); break; case 'thud': sfx.thud(1); shake = Math.max(shake, 0.3); break; case 'babies': sfx.wave(); pop('it made more tables', 'small', 1200); break;
      case 'drop': sfx.crack(); bits.burst(d.x, 0.2, d.z, 12); break; case 'bossHit': sfx.crack(); sfx.thud(0.9); shake = Math.max(shake, 0.3); bits.burst(d.x, 2, d.z, 18); pop(`${d.dmg > 1 ? 'BIG HIT' : 'HIT'}  +${d.pts.toLocaleString()}`, d.dmg > 1 ? 'big' : 'trick', 900); break; case 'rage': sfx.pode(); flash('rgba(255,40,20,0.35)', 500); pop('IT\'S ANGRY NOW', 'big', 1800); break;
      case 'bossDown3': sfx.nuke(); sfx.shatter(); flash('#fff', 1400); shake = 1.2; rumble(1, 900); bits.burst(d.x, 2, d.z, 110, 0xdff8ff, 11, 1.8); pop('TABLE DESTROYED', 'nuke', 3000); pop(`+${d.pts.toLocaleString()}`, 'big', 2600); if (boss) { boss.dispose(); boss = null; } break;
      case 'gust3': pop('the wind turned', 'small', 900); sfx.whiff(); break; case 'lost': sfx.bail(); break; default: break;
    }
  }
  const upsert = (map, id, make) => { let o = map.get(id); if (!o) { o = make(); map.set(id, o); } return o; }, sweep = (map, live) => { for (const [id, o] of map) if (!live.has(id)) { o.dispose(); map.delete(id); } };
  const flat = (geo, color, op) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, side: THREE.DoubleSide, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.y = 0.04; scene.add(m); return { m, dispose() { scene.remove(m); geo.dispose(); m.material.dispose(); } }; };
  function draw(dt) {
    const P = st.pode, sp = Math.hypot(P.vx, P.vz); flip = Math.max(0, flip - dt); spin = Math.max(0, spin - dt); pode.visible(!(P.inv > 0 && st.phase !== 'won' && Math.floor(st.t * 14) % 2));
    const won = st.phase === 'won', dance = won ? Math.sin(st.t * 9) : 0; pode.set({ x: P.x, y: P.y + (won ? Math.abs(dance) * 0.35 : 0), z: P.z, face: P.face + (spin / 0.42) * Math.PI * 4 + (won ? st.t * 3 : 0), up: P.held || won || P.slam ? 1 : P.air ? 0.5 : 0, speed: P.air ? 0 : sp, flip: (flip / 0.5) * Math.PI * 2 + (P.slam ? 0.35 : 0), dt });
    let live = new Set(); for (const g of st.guys) { live.add(g.id); const o = upsert(guys, g.id, () => createGuy(scene, g)); o.set({ x: g.x, y: g.y, z: g.z, face: g.face, size: g.size, dt, state: g.state, moving: g.state === 'chase' && Math.hypot(g.vx, g.vz) > 0.5, spin: g.spin, open: g.state === 'wind' ? 1.2 : g.state === 'chase' ? 0.4 + Math.sin(st.t * 9 + g.id) * 0.2 : 0.2, fade: g.state === 'ko' ? Math.max(0.01, Math.min(1, g.t / 0.6)) : 1 }); } sweep(guys, live);
    live = new Set(); for (const t of st.tables) { live.add(t.id); const o = upsert(tables, t.id, () => createTable(scene, t.baby ? { tint, w: 0.6, h: 0.6, legs: true, face: true } : { tint, w: 1.05 })); if (o.hp !== t.hp) { o.hp = t.hp; o.crack(1 - t.hp / t.max); } o.set({ x: t.x, z: t.z, face: t.baby ? Math.atan2(P.x - t.x, P.z - t.z) : t.a, dt, moving: t.baby }); } sweep(tables, live);
    const b = st.boss; if (b && b.hp > 0) { if (!boss) boss = createTable(scene, { tint, w: 1.9, h: 2.1, legs: true, face: true }); const c = Math.ceil((1 - b.hp / b.max) * 6) / 6; if (boss.c !== c) { boss.c = c; boss.crack(c); } warnT = Math.max(0, warnT - dt); const f = b.state === 'charge' || (b.state === 'warn' && b.move === 'charge') ? Math.atan2(b.dx, b.dz) : Math.atan2(P.x - b.x, P.z - b.z); boss.set({ x: b.x, z: b.z, face: f, dt: dt * (b.state === 'charge' ? 2.4 : 1), moving: b.state === 'walk' || b.state === 'charge', dip: b.state === 'warn' ? 0.5 : b.state === 'rest' ? 0.25 : 0, hit: b.hit, glow: b.state === 'warn' ? 0x7a2010 : b.rage ? 0x3a0a08 : 0x000000 }); }
    live = new Set(); for (const r of st.rings) { if (r.r < 0.4) continue; live.add(r.id); const o = upsert(rings, r.id, () => flat(new THREE.RingGeometry(0.95, 1.05, 64), 0xff7a3a, 0.85)); o.m.position.set(r.x, 0.06, r.z); o.m.scale.setScalar(r.r); } sweep(rings, live);
    live = new Set(); for (const q of st.drops) { live.add(q.id); const o = upsert(drops, q.id, () => { const f = flat(new THREE.CircleGeometry(q.r, 32), 0xff4a3a, 0.3), sh = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.5, 4), new THREE.MeshPhysicalMaterial({ color: tint, transparent: true, opacity: 0.75, roughness: 0.05 })); sh.rotation.x = Math.PI; scene.add(sh); return { m: f.m, sh, dispose() { f.dispose(); scene.remove(sh); } }; }); o.m.position.set(q.x, 0.05, q.z); o.m.material.opacity = 0.25 + 0.35 * Math.max(0, 1 - q.t); o.sh.position.set(q.x, 0.7 + Math.max(0, q.t) * 9, q.z); } sweep(drops, live);
    // the ring under who he'd grab
    const near = !P.held && st.guys.filter((g) => !['ko', 'fly', 'held'].includes(g.state)).map((g) => ({ g, d: Math.hypot(g.x - P.x, g.z - P.z) })).sort((a, c) => a.d - c.d)[0]; aimRing.visible = !!(near && near.d < 3); if (aimRing.visible) { aimRing.position.set(near.g.x, 0.05, near.g.z); aimRing.scale.setScalar(near.g.size * (near.d < A.reach + 0.45 * (perks.arms || 0) ? 1.1 : 0.85)); aimRing.material.opacity = near.d < A.reach + 0.45 * (perks.arms || 0) ? 0.95 : 0.35; }
    if (place.lamp) place.lamp.position.set(P.x, 4, P.z);
    // the camera sits behind him and comes round as he turns
    const tall = camera.aspect < 1, dist = tall ? 10.5 : 9, h = tall ? 7.6 : 5.6, k = 1 - Math.exp(-dt * 5); let fx = P.x, fz = P.z; if (b && b.hp > 0) { fx += (b.x - P.x) * 0.25; fz += (b.z - P.z) * 0.25; }
    cam.x += (fx + Math.sin(yaw) * dist - cam.x) * k; cam.z += (fz + Math.cos(yaw) * dist - cam.z) * k; cam.y += (h + P.y * 0.4 - cam.y) * k; at.x += (fx - at.x) * k * 1.4; at.z += (fz - at.z) * k * 1.4; at.y += ((tall ? 0.2 : 1) + P.y * 0.5 - at.y) * k; shake = Math.max(0, shake - dt * 1.6); camera.position.copy(cam); camera.position.x += (Math.random() - 0.5) * shake * 0.5; camera.position.y += (Math.random() - 0.5) * shake * 0.5; camera.lookAt(at);
    bits.step(dt);
  }
  return {
    kind: 'arena', scene, camera, st, level: L, labels: { jump: 'JUMP', action: () => (st.pode.held ? 'THROW' : 'GRAB'), trick: 'SPIN' },
    turn(dx) { yaw -= dx * 0.006; },
    step(dt, i) {
      // the stick is as the camera sees it. walking sideways brings the camera slowly round
      const c = Math.cos(yaw), s = Math.sin(yaw), mx = i.x * c + i.y * s, mz = -i.x * s + i.y * c; if (st.phase !== 'won') yaw -= i.x * 0.75 * dt; else yaw += dt * 0.5;
      st.step(dt, { mx, mz, jump: i.jump, grab: i.action, trick: i.trick }); draw(dt); if (dark) listen(dt);
      if (st.phase === 'won' || st.phase === 'lost') { doneAt += dt; if (doneAt > (st.phase === 'won' ? 4 : 1.6)) { doneAt = -1e9; onDone({ won: st.phase === 'won', score: st.score, hearts: Math.max(0, st.hearts), hits: st.hits, bombs: st.bombs, secs: st.t, wave: st.wave }); } }
    },
    hud: () => ({ score: st.score, mult: `x${st.mult}`, hot: st.mult >= 3, hearts: st.hearts, wave: st.boss ? 'BOSS' : st.wave ? `floor ${st.wave}/${st.waves} · ${st.tables.length} table${st.tables.length === 1 ? '' : 's'} left` : '', boss: st.boss && st.boss.hp > 0 ? st.boss.hp / st.boss.max : null, bossName: L.boss.name }),
    resize(aspect) { camera.aspect = aspect; camera.fov = aspect >= 1.4 ? 46 : 58; camera.updateProjectionMatrix(); },
    dispose() { pode.dispose(); freeScene(scene); },
  };
}
