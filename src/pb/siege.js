// the top-down level, drawn: the path, the build spots, towers, the crowd, and pode in the middle of it, over the logic in
// api/_siege.js. tap (or click) the ground to send him somewhere, tap a build spot for the build menu
import * as THREE from 'three';
import { createSiege, upCost, D } from '../../api/_siege.js';
import { THEMES, TWISTS, SIEGE, EFFECTS } from '../../api/_levelkit.js';
import { createPode, createCrowdGuy, createTable, createPlace, createBits, freeScene } from './actors.js';
import { toon, ink } from './toon.js';

const W = SIEGE.w, H = SIEGE.h, X = (x) => x - W / 2, Y = (y) => y - H / 2;
const ABOUT = { beans: 'fast and cheap. bad against glass', plant: 'slows everyone near it', speaker: 'a loud ring that hits all around it', sling: 'slings a hungry guy a long way. triple damage to glass' };

export function createSiegeMode({ level: L, perks = {}, look, cycle, sfx, pop, flash, rumble, onDone, ui, tint = 0xbfeaf5 }) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.5, 160), T = THEMES[L.theme], bits = createBits(scene); createPlace(scene, T, W, H, { dark: false }); if (L.twist === 'night') scene.children.forEach((o) => { if (o.isLight) o.intensity *= 0.45; }); scene.fog = null;
  let tall = false, shake = 0, doneAt = 0, open = null, sel = 0, was = {}, lastBar = '';
  // the path: a wide band with a lighter edge, and arrows of crumbs along it
  const shape = (w, color, y) => { const m = toon(color); for (let i = 1; i < L.path.length; i++) { const [ax, ay] = L.path[i - 1], [bx, by] = L.path[i], l = Math.hypot(bx - ax, by - ay), q = new THREE.Mesh(new THREE.PlaneGeometry(l, w), m); q.rotation.set(-Math.PI / 2, 0, -Math.atan2(by - ay, bx - ax)); q.position.set(X((ax + bx) / 2), y, Y((ay + by) / 2)); q.receiveShadow = true; scene.add(q); } for (const [px, py] of L.path) { const c = new THREE.Mesh(new THREE.CircleGeometry(w / 2, 28), m); c.rotation.x = -Math.PI / 2; c.position.set(X(px), y + 0.001, Y(py)); c.receiveShadow = true; scene.add(c); } };
  shape(1.75, '#3b2c22', 0.012); shape(1.5, L.twist === 'ice' ? '#d8f2fb' : '#e2c48f', 0.02);
  const st = createSiege({ level: L, cycle, perks, seed: (Math.random() * 1e6) | 0, onEvent });
  const pode = createPode(scene, look), guys = new Map(), towers = new Map(), shots = new Map(); let boss = null, leap = 0;
  // his spot at the end of the path: a rug, and a table's worth of reasons to defend it
  { const rug = new THREE.Mesh(new THREE.CircleGeometry(1.25, 40), toon('#b5443c')); rug.rotation.x = -Math.PI / 2; rug.position.set(X(st.home.x), 0.03, Y(st.home.y)); scene.add(rug); const r2 = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 40), toon(T.accent)); r2.rotation.x = -Math.PI / 2; r2.position.set(X(st.home.x), 0.035, Y(st.home.y)); scene.add(r2); }
  const spots = L.spots.map(([x, y]) => { const g = new THREE.Group(); const m = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.7, 0.14, 24), toon('#cfc3ad')); m.position.y = 0.07; m.receiveShadow = true; ink(m, 0.025); const plus = new THREE.Group(); for (const r of [0, Math.PI / 2]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.03, 0.13), new THREE.MeshBasicMaterial({ color: '#6b5b45' })); b.rotation.y = r; plus.add(b); } plus.position.y = 0.16; g.add(m, plus); g.position.set(X(x), 0, Y(y)); scene.add(g); return { g, plus }; });
  const range = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 64), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false })); range.rotation.x = -Math.PI / 2; range.position.y = 0.06; range.visible = false; scene.add(range);
  const heroRing = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.74, 32), new THREE.MeshBasicMaterial({ color: T.accent, side: THREE.DoubleSide })); heroRing.rotation.x = -Math.PI / 2; heroRing.position.y = 0.05; scene.add(heroRing);

  function tower(q) {
    const t = st.T[q.type], g = new THREE.Group(), head = new THREE.Group(), base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 0.45, 18), toon('#6d6a78')); base.position.y = 0.36; base.castShadow = true; ink(base, 0.025); g.add(base, head); head.position.y = 0.72; const c = toon(t.color), add = (geo, m, x, y, z, rx = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.x = rx; o.castShadow = true; ink(o, 0.022); head.add(o); return o; };
    if (q.type === 'beans') { add(new THREE.SphereGeometry(0.34, 18, 12), c, 0, 0, 0); add(new THREE.CylinderGeometry(0.13, 0.17, 0.7, 12), toon('#4a4654'), 0, 0.05, 0.4, Math.PI / 2); }
    else if (q.type === 'plant') { add(new THREE.CylinderGeometry(0.34, 0.24, 0.35, 14), toon('#b8623a'), 0, -0.08, 0); for (let i = 0; i < 7; i++) { const l = add(new THREE.SphereGeometry(0.16, 10, 8), c, Math.sin(i * 0.9) * 0.26, 0.32 + (i % 2) * 0.14, Math.cos(i * 0.9) * 0.26); l.scale.set(0.6, 1.8, 0.6); l.rotation.set(Math.cos(i * 0.9) * 0.7, 0, -Math.sin(i * 0.9) * 0.7); } }
    else if (q.type === 'speaker') { add(new THREE.BoxGeometry(0.7, 0.85, 0.6), c, 0, 0.18, 0); const cone = add(new THREE.CylinderGeometry(0.24, 0.2, 0.08, 20), toon('#1d1d22'), 0, 0.08, 0.31, Math.PI / 2); cone.userData.cone = true; add(new THREE.CylinderGeometry(0.11, 0.1, 0.08, 16), toon('#1d1d22'), 0, 0.44, 0.31, Math.PI / 2); }
    else if (q.type === 'sling') { for (const s of [-1, 1]) { const a = add(new THREE.CylinderGeometry(0.07, 0.09, 0.85, 8), toon('#7a5230'), s * 0.26, 0.28, 0); a.rotation.z = -s * 0.3; } add(new THREE.BoxGeometry(0.7, 0.07, 0.07), c, 0, 0.6, -0.12); }
    else { add(new THREE.OctahedronGeometry(0.42), c, 0, 0.2, 0); add(new THREE.TorusGeometry(0.48, 0.05, 8, 28), toon('#ffffff'), 0, 0.2, 0, Math.PI / 2); }
    const lv = new THREE.Group(); g.add(lv); g.position.set(X(q.x), 0.05, Y(q.y)); scene.add(g);
    return { g, head, lv, n: 0, dispose() { scene.remove(g); } };
  }
  pop(L.name.toUpperCase(), 'nuke', 2600); if (L.by === 'pode') pop('a level pode built', 'small', 2600); pop(L.twist !== 'none' ? TWISTS.siege[L.twist] : 'they\'re coming to eat pode. tap a + to build', 'small', 4200);
  function onEvent(t, d) {
    switch (t) {
      case 'waveS': sfx.wave(); pop(`WAVE ${d.wave} / ${d.of}`, 'wave', 1700); break; case 'clearS': sfx.pode(); pop(d.boss ? 'wave cleared. something big is next' : `wave cleared  +${d.b} crumbs`, 'trick', 1700); break; case 'early': pop(`early  +${d.b} crumbs`, 'small', 1200); break;
      case 'built': sfx.thud(0.6); bits.burst(X(d.x), 0.3, Y(d.y), 8, 0xd8cbb0, 3); break; case 'upgraded': sfx.trick(d.lv); bits.ring(X(d.x), Y(d.y), 1.3, T.accent); break; case 'sold': sfx.whiff(); break;
      case 'shot': if (d.id === 'sling') sfx.whiff(); break; case 'pulse': bits.ring(X(d.x), Y(d.y), d.r, d.id === 'plant' ? 0x6fe07a : 0xc79aff, 0.35); break; case 'impact': if (d.id === 'sling') { sfx.thud(0.5); bits.burst(X(d.x), 0.5, Y(d.y), 8, 0xffffff, 4); } break;
      case 'downS': if (d.glass) { sfx.shatter(); bits.burst(X(d.x), 0.6, Y(d.y), 22); } else bits.burst(X(d.x), 0.6, Y(d.y), 6, 0xffe27a, 3); break;
      case 'leak': sfx.chomp(); flash('rgba(200,0,0,0.3)', 400); rumble(0.4, 150); pop(d.boss ? 'THE TABLE GOT THROUGH' : 'CHOMP', 'bad', 1100); break;
      case 'hurl': sfx.grab(); sfx.whiff(); pode.kick(1.8); bits.ring(X(d.x), Y(d.y), 0.9, 0xffffff, 0.25); if (!d.boss) pop('GET BACK THERE', 'trick', 800); break; case 'leapS': sfx.jump(); leap = 0.45; break; case 'bombS': sfx.thud(1.4); shake = 0.5; rumble(0.8, 240); bits.ring(X(d.x), Y(d.y), D.bombR); bits.burst(X(d.x), 0.2, Y(d.y), 18, 0xd8cbb0, 6); pop('POWERBOMB!', 'big', 1200); break;
      case 'bossS': sfx.nuke(); shake = 0.8; flash('rgba(255,60,20,0.4)', 800); pop(L.boss.name.toUpperCase(), 'nuke', 3200); pop('don\'t let it reach pode. guy slings hurt it most', 'small', 3400); break;
      case 'beanSkin': sfx.crack(); flash('rgba(255,214,90,0.4)', 400); pop('BEAN SKIN: that one bounced off', 'trick', 1500); break;
      case 'bossMoveS': sfx.whiff(); pop({ babies: 'it dropped more tables', shield: 'shielded: beans bounce off', stun: 'a tower got rattled' }[d.move], 'small', 1500); break;
      case 'bossDownS': sfx.nuke(); sfx.shatter(); flash('#fff', 1400); shake = 1; rumble(1, 900); bits.burst(X(d.x), 1.5, Y(d.y), 110, 0xdff8ff, 10, 1.8); pop('TABLE DESTROYED', 'nuke', 3000); if (boss) { boss.dispose(); boss = null; } break;
      case 'menu': if (d.spot >= 0) openMenu(d.spot); else sfx.whiff(); break; case 'lostS': sfx.bail(); break; default: break;
    }
  }
  // ---- the build menu: buttons to tap, or pick with ◀ ▶ and GRAB
  function options() { const has = st.towers.find((q) => q.spot === open); if (!has) return Object.values(st.T).map((t) => ({ label: t.name, cost: t.cost, note: ABOUT[t.id] || t.note || EFFECTS[t.effect], color: t.color, ok: st.crumbs >= t.cost, go: () => st.build(open, t.id) })); const t = st.T[has.type], c = has.lv < D.maxLv ? upCost(t, has.lv) : null; return [...(c ? [{ label: `upgrade to ${has.lv + 1}`, cost: c, note: 'hits about twice as hard', color: t.color, ok: st.crumbs >= c, go: () => st.upgrade(open) }] : []), { label: 'sell', cost: -Math.round(has.spent * 0.6), note: 'get some crumbs back', color: '#888888', ok: true, go: () => st.sell(open) }]; }
  function openMenu(i) { open = i; sel = 0; lastBar = ''; sfx.whiff(); }
  const closeMenu = () => { open = null; lastBar = ''; ui.replaceChildren(); ui.hidden = true; range.visible = false; };
  function choose(i) { const o = options()[i]; if (!o) return; if (!o.ok) { sfx.bail(); pop('not enough crumbs', 'bad', 900); return; } if (o.go()) closeMenu(); }
  function drawMenu() {
    if (open == null) return; const O = options(); sel = Math.max(0, Math.min(O.length - 1, sel)); const key = `${open}|${sel}|${O.map((o) => o.label + o.ok + o.cost).join()}`; const has = st.towers.find((q) => q.spot === open), t = has ? st.T[has.type] : Object.values(st.T)[sel]; range.visible = !!t; if (t) { range.position.set(X(L.spots[open][0]), 0.06, Y(L.spots[open][1])); range.scale.setScalar(st.range(t)); }
    if (key === lastBar) return; lastBar = key; ui.hidden = false; ui.replaceChildren(); ui.classList.toggle('two', O.length <= 4);
    O.forEach((o, i) => { const b = document.createElement('button'); b.type = 'button'; b.className = `pbs-opt${i === sel ? ' sel' : ''}${o.ok ? '' : ' no'}`; b.style.setProperty('--c', o.color); const n = document.createElement('b'), c = document.createElement('i'), s = document.createElement('span'); n.textContent = o.label; c.textContent = o.cost < 0 ? `+${-o.cost}` : `${o.cost} crumbs`; s.textContent = o.note; b.append(n, c, s); b.addEventListener('click', (e) => { e.currentTarget.blur(); choose(i); }); ui.appendChild(b); });
    const x = document.createElement('button'); x.type = 'button'; x.className = 'pbs-close'; x.textContent = '✕'; x.setAttribute('aria-label', 'close'); x.addEventListener('click', closeMenu); ui.appendChild(x);
  }
  const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitP = new THREE.Vector3();
  function draw(dt) {
    const P = st.pode; leap = Math.max(0, leap - dt); const u = leap > 0 ? 1 - leap / 0.45 : 0, won = st.phase === 'won'; pode.set({ x: X(P.x), y: leap > 0 ? Math.sin(u * Math.PI) * 1.8 : won ? Math.abs(Math.sin(st.t * 9 + doneAt * 9)) * 0.4 : 0, z: Y(P.y), face: P.face + (won ? doneAt * 5 : 0), up: leap > 0 || won ? 1 : st.hurlT > D.hurlCd - 0.25 ? 0.9 : 0, speed: P.moving ? 3 : 0, flip: leap > 0 ? u * Math.PI * 2 : 0, dt, scale: 0.95 }); heroRing.position.set(X(P.x), 0.05, Y(P.y)); heroRing.material.color.set(st.bombT <= 0 ? T.accent : '#8a8a8a');
    let live = new Set(); for (const g of st.guys) { const p = st.at(g.d), a = Math.atan2(p.dx, p.dy), x = X(p.x - p.dy * g.off * (g.boss ? 0 : 1)), z = Y(p.y + p.dx * g.off * (g.boss ? 0 : 1)); live.add(g.id); let o = guys.get(g.id); if (!o) { o = g.glass ? createTable(scene, { tint, w: g.boss ? 1.25 : 0.5, h: g.boss ? 1.5 : 0.55, legs: true, face: true }) : createCrowdGuy(scene, g.look); if (g.boss) boss = o; guys.set(g.id, o); const bar = new THREE.Group(), bg = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.14), new THREE.MeshBasicMaterial({ color: '#1a1010', depthTest: false })), fg = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.1), new THREE.MeshBasicMaterial({ color: g.glass ? '#7fe0ff' : '#7ade5a', depthTest: false })); bg.renderOrder = 5; fg.renderOrder = 6; bar.add(bg, fg); bar.visible = false; scene.add(bar); o.bar = bar; o.fg = fg; const d0 = o.dispose; o.dispose = () => { d0(); scene.remove(bar); }; }
      const mv = !(g.stun > 0); if (g.glass) { const c = Math.ceil((1 - g.hp / g.max) * 5) / 5; if (o.c !== c) { o.c = c; o.crack(c); } o.set({ x, z, face: a, dt, moving: mv, glow: g.shield > 0 ? 0x1a5a8a : 0x000000 }); } else o.set({ x, z, face: a, size: g.size * 0.62, dt, moving: mv });
      o.bar.visible = g.hp < g.max && !g.boss; if (o.bar.visible) { o.bar.position.set(x, 1.6 * g.size + 0.3, z); o.bar.quaternion.copy(camera.quaternion); o.fg.scale.x = Math.max(0.01, g.hp / g.max); o.fg.position.x = -(1 - o.fg.scale.x) / 2; } }
    for (const [id, o] of guys) if (!live.has(id)) { if (o !== boss) o.dispose(); else if (!st.boss) { o.dispose(); boss = null; } guys.delete(id); }
    live = new Set(); for (const q of st.towers) { live.add(q.id); let o = towers.get(q.id); if (!o) { o = tower(q); towers.set(q.id, o); } if (o.n !== q.lv) { o.n = q.lv; o.lv.clear(); for (let i = 0; i < q.lv; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshBasicMaterial({ color: T.accent })); s.position.set((i - (q.lv - 1) / 2) * 0.26, 0.3, 0.56); o.lv.add(s); } o.g.scale.setScalar(1 + (q.lv - 1) * 0.13); } if (q.aim) o.head.rotation.y += Math.atan2(Math.sin(q.aim - o.head.rotation.y), Math.cos(q.aim - o.head.rotation.y)) * Math.min(1, dt * 12); if (q.type === 'special') o.head.rotation.y += dt * 2; const f = q.fire / 0.18; o.head.scale.set(1 + f * 0.12, 1 - f * 0.12, 1 + f * 0.12); o.head.rotation.z = q.stun > 0 ? Math.sin(st.t * 50) * 0.12 : 0; } for (const [id, o] of towers) if (!live.has(id)) { o.dispose(); towers.delete(id); }
    spots.forEach((s, i) => { const has = st.towers.some((q) => q.spot === i); s.plus.visible = !has; s.plus.scale.setScalar(open === i ? 1.3 : 1 + Math.sin(st.t * 4 + i) * 0.06); });
    live = new Set(); for (const s of st.shots) { live.add(s.id); let o = shots.get(s.id); if (!o) { if (s.type === 'sling') o = createCrowdGuy(scene, s.id * 7); else { const m = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), toon(st.T[s.type].color)); ink(m, 0.02); scene.add(m); o = { root: m, dispose() { scene.remove(m); } }; } shots.set(s.id, o); } o.root.position.set(X(s.x), 0.9 + Math.sin(Math.min(1, s.u) * Math.PI) * (s.type === 'sling' ? 2 : 0.4), Y(s.y)); if (s.type === 'sling') { o.root.scale.setScalar(0.5); o.root.rotation.set(s.u * 12, 0, s.u * 9); } } for (const [id, o] of shots) if (!live.has(id)) { o.dispose(); shots.delete(id); }
    shake = Math.max(0, shake - dt * 1.6); const j = () => (Math.random() - 0.5) * shake * 0.5; camera.position.set(base.x + j(), base.y + j(), base.z + j()); bits.step(dt); drawMenu();
  }
  // seen from above with a little lean. on a tall screen the board is turned so the path runs up it
  const base = new THREE.Vector3();
  function resize(aspect) {
    camera.aspect = aspect; tall = aspect < 1; const w = (tall ? H : W) + 1.6, h = (tall ? W : H) + 1.6, th = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), room = tall ? 1.34 : 1.16, dist = Math.max((h * room) / 2 / th, w / 2 / (th * aspect)), a = 0.3; const low = tall ? 0.2 : 0.35;
    if (tall) { camera.up.set(1, 0, 0); base.set(-Math.sin(a) * dist - low, Math.cos(a) * dist, 0); camera.lookAt(0, 0, 0); camera.position.copy(base); camera.lookAt(-low, 0, 0); } else { camera.up.set(0, 0, -1); base.set(0, Math.cos(a) * dist, Math.sin(a) * dist + low); camera.position.copy(base); camera.lookAt(0, 0, low); } camera.updateProjectionMatrix();
  }
  resize(16 / 9);
  return {
    kind: 'siege', scene, camera, st, level: L, labels: { jump: 'NEXT WAVE', action: 'HURL', trick: 'SLAM' }, resize, closeMenu, openMenu,
    /** a tap at -1..1 screen coordinates: a build spot opens its menu, anywhere else sends pode there */
    tap(nx, ny) { ray.setFromCamera({ x: nx, y: ny }, camera); if (!ray.ray.intersectPlane(ground, hitP)) return; const x = hitP.x + W / 2, y = hitP.z + H / 2; let best = -1, bd = 1.05; L.spots.forEach((s, i) => { const d = Math.hypot(s[0] - x, s[1] - y); if (d < bd) { bd = d; best = i; } }); if (best >= 0) { openMenu(best); return; } if (open != null) { closeMenu(); return; } if (x > 0 && y > 0 && x < W && y < H) { st.pode.goal = { x, y }; bits.ring(X(x), Y(y), 0.5, T.accent, 0.35); } },
    step(dt, i) {
      const press = (n) => { const p = i[n] && !was[n]; was[n] = i[n]; return p; }, l = press('left'), r = press('right'), g = press('action'), k = press('trick'), J = press('jump'); let inp;
      if (open != null) { const n = options().length; if (l || r) { sel = (sel + (r ? 1 : -1) + n) % n; sfx.whiff(); } if (g) choose(sel); else if (k || J) closeMenu(); inp = { mx: 0, my: 0 }; } // the menu has the buttons while it's open
      else inp = { mx: tall ? -i.y : i.x, my: tall ? i.x : i.y, grab: i.action, trick: i.trick, jump: i.jump };
      st.step(dt, inp); draw(dt); if (st.phase === 'won' || st.phase === 'lost') { if (open != null) closeMenu(); doneAt += dt; if (doneAt > (st.phase === 'won' ? 4 : 1.8)) { doneAt = -1e9; onDone({ won: st.phase === 'won', score: st.score, hearts: null, hits: st.leaked, bombs: 0, secs: st.t, wave: st.wave }); } }
    },
    hud: () => ({ score: st.score, mult: `${Math.floor(st.crumbs)} crumbs`, hot: st.crumbs >= 120, bites: `${st.bites}/${st.maxBites} bites left`, wave: st.boss ? 'BOSS' : st.phase === 'rest' && st.wave <= st.waves ? `${st.wave >= st.waves ? 'the table' : `wave ${st.wave + 1}`} in ${Math.ceil(st.rest)}s` : `wave ${Math.min(st.wave, st.waves)}/${st.waves}`, boss: st.boss ? Math.max(0, st.boss.hp / st.boss.max) : null, bossName: L.boss.name }),
    dispose() { closeMenu(); pode.dispose(); freeScene(scene); },
  };
}
