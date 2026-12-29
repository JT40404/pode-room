// pode's lab: the test bench that comes up through the floor of his room when he wants to test something. everything on it is
// real: his robot body design's newest physics results, what it weighs, what it's too weak for (api/_labroom.js), and a test bot
// really playing one of his powerbomb levels, live, on the table top. pode runs it himself (the 'test' activity in agent.js)
import * as THREE from 'three';
import { toon, addOutline, canvasTexture } from './materials.js';
import { Pode } from './pode.js';
import { DEFAULTS, cleanLevel, THEMES } from '../api/_levelkit.js';
import { createArena, arenaBot } from '../api/_arena.js';
import { createSiege, siegeBot } from '../api/_siege.js';

// a phone held upright sees less of the floor, so the hatch sits nearer the middle there
const AT = new THREE.Vector3(innerWidth < innerHeight ? -1.12 : -1.62, 0, 0.75), DOWN = -2.7, W = 512, H = 300;
const box = (w, h, d, color, o = 0.012) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toon(color)); m.castShadow = m.receiveShadow = true; if (o) addOutline(m, o, 'scale'); return m; };
const cyl = (r, h, color, o = 0.012, r2 = r) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, h, 24), toon(color)); m.castShadow = m.receiveShadow = true; if (o) addOutline(m, o); return m; };
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export class Lab {
  constructor(scene, look) {
    this.look = look; this.up = 0; this.want = 0; this.data = null; this.levels = [...DEFAULTS]; this.done = []; this.rows = []; this.running = null;
    const G = this.group = new THREE.Group(); G.name = 'lab'; G.position.copy(AT); scene.add(G);
    // the hatch in the floor, always there: two doors that slide apart
    this.hatch = [-1, 1].map((s) => { const d = box(0.72, 0.02, 1.16, '#8d949c', 0); d.position.set(s * 0.36, 0.012, 0); G.add(d); for (let i = -2; i <= 2; i++) { const l = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.05), new THREE.MeshBasicMaterial({ color: i % 2 ? '#2a2a2a' : '#ffd21c' })); l.rotation.set(-Math.PI / 2, 0, 0.6); l.position.set(-s * 0.3, 0.012, i * 0.23); d.add(l); } return d; });
    const pit = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 1.16), new THREE.MeshBasicMaterial({ color: '#0d0b10' })); pit.rotation.x = -Math.PI / 2; pit.position.y = 0.006; G.add(pit);
    // everything that rises: a table, and a screen on two posts behind it
    const R = this.rig = new THREE.Group(); R.position.y = DOWN; R.visible = false; G.add(R);
    const top = box(1.3, 0.07, 1.0, '#c7ccd1'); top.position.y = 0.42; const leg = box(0.8, 0.42, 0.6, '#6d737c'); leg.position.y = 0.2; R.add(top, leg);
    for (const s of [-1, 1]) { const p = cyl(0.03, 1.5, '#5b6068'); p.position.set(s * 0.62, 1.1, -0.64); R.add(p); }
    const c = document.createElement('canvas'); c.width = W; c.height = H; this.ctx = c.getContext('2d'); this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    const frame = box(1.78, 1.08, 0.06, '#2a2d33'); frame.position.set(0, 2.08, -0.55); const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.69, 0.99), new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: false })); scr.position.z = 0.035; frame.add(scr); R.add(frame);
    this.lamp = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 10), new THREE.MeshBasicMaterial({ color: '#ffd21c' })); this.lamp.position.set(0.78, 2.69, -0.55); R.add(this.lamp);
    const post = cyl(0.05, 0.5, '#5b6068'); post.position.set(0.72, 0.25, 0.45); this.button = cyl(0.085, 0.05, '#d93a2b'); this.button.position.set(0.72, 0.53, 0.45); R.add(post, this.button);
    this.stage = new THREE.Group(); this.stage.position.y = 0.455; R.add(this.stage); this.screen('pode\'s lab', ['ready.']);
    this.load();
  }
  setLook(look) { this.look = look; }
  /** the newest results; asked for again every ten minutes, since his design changes all day */
  async load() {
    if (this.data && Date.now() - this.at < 600e3) return;
    this.at = Date.now(); try { const [b, l] = await Promise.all([fetch('/api/labroom').then((r) => (r.ok ? r.json() : null)).catch(() => null), fetch('/api/levels').then((r) => (r.ok ? r.json() : null)).catch(() => null)]);
      if (b?.enabled) this.data = b; const mine = (l?.levels || []).map((q) => { const L = cleanLevel(q); return L && { ...L, id: q.id, by: 'pode' }; }).filter(Boolean); if (mine.length) this.levels = mine; } catch { /* the bench still has his levels */ }
  }
  /** where he stands to work, and what he looks at */
  spot() { return new THREE.Vector3(AT.x + 1.32, 0, AT.z + 0.62); }
  point(y = 0.85) { return new THREE.Vector3(AT.x, y, AT.z); }
  rect(m = 0) { return this.up > 0.02 || this.want ? { minX: AT.x - 0.8 - m, maxX: AT.x + 0.85 + m, minZ: AT.z - 0.62 - m, maxZ: AT.z + 0.6 + m } : null; }
  info() { const r = this.done[0]; return { place: "pode's lab", placeAbout: 'the bench comes up through the floor when he has something to test. the results are real: his robot body design in a physics simulation, and test bots playing the levels he builds for powerbomb.', piece: this.title || 'test bench', about: this.running ? 'he is running this one right now.' : r ? `last test: ${r.name}. ${r.ok ? 'passed' : 'failed'}: ${r.line}` : 'nothing tested yet since you came in.' }; }
  /** which tests there's something real to run with */
  choose() {
    const D = this.data, T = D?.tests || {}, all = ['level']; if (T['push front']) all.push('front'); if (T['push side']) all.push('side'); if (T.reach) all.push('joints'); if (D?.grams) all.push('weigh'); if (D?.weak) all.push('strength');
    const recent = this.done.slice(0, Math.max(1, all.length - 2)).map((d) => d.id), free = all.filter((k) => !recent.includes(k)); return pick(free.length ? free : all);
  }
  screen(title, lines, tone = '#ffe14d') {
    const x = this.ctx; this.title = title; this.shown = lines; x.fillStyle = '#0b1420'; x.fillRect(0, 0, W, H); x.strokeStyle = 'rgba(120,200,255,.10)'; x.lineWidth = 1; for (let i = 0; i < W; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, H); x.stroke(); } for (let i = 12; i < H; i += 32) { x.beginPath(); x.moveTo(0, i); x.lineTo(W, i); x.stroke(); }
    x.fillStyle = tone; x.fillRect(0, 0, W, 64); x.fillStyle = '#101010'; x.textBaseline = 'middle'; const fit = (t, px, max) => { do { x.font = `bold ${px}px ui-monospace, Menlo, monospace`; px -= 1; } while (x.measureText(t).width > max && px > 15); }; fit(title, 46, W - 28); x.fillText(title, 14, 34);
    lines.slice(0, 4).forEach((l, i) => { const o = typeof l === 'string' ? { t: l } : l; x.fillStyle = o.c || '#dff3ff'; const y = 96 + i * 57; fit(o.t, o.big ? 64 : 38, W - 28); x.fillText(o.t, 14, y); if (o.bar != null) { x.fillStyle = 'rgba(255,255,255,.14)'; x.fillRect(14, y - 12, W - 28, 26); x.fillStyle = o.c || '#7affb0'; x.fillRect(14, y - 12, (W - 28) * Math.max(0, Math.min(1, o.bar)), 26); } });
    this.tex.needsUpdate = true;
  }
  light(c) { this.lamp.material.color.set(c); }
  raise() { this.want = 1; this.rig.visible = true; }
  lower() { this.want = 0; this.running = null; }
  clearStage() { for (const o of [...this.stage.children]) { this.stage.remove(o); o.traverse((q) => { q.geometry?.dispose?.(); }); } }
  /** a small copy of his robot body design */
  mini(s = 0.36) { const p = new Pode(this.look), g = new THREE.Group(); if (p.light) p.light.visible = false; if (p.floorGlow) p.floorGlow.visible = false; p.s.aura = 0; for (const u of p.auraUniforms || []) u.intensity.value = 0; if (p.sparkU) p.sparkU.intensity.value = 0; p.root.scale.setScalar(s); g.add(p.root); this.stage.add(g); return { g, p }; }
  finish(id, name, ok, line) { this.done.unshift({ id, name, ok, line }); this.done.length = Math.min(12, this.done.length); this.light(ok ? '#4be36a' : '#ff4030'); return { ok, line }; }

  update(dt) {
    const go = this.want > this.up ? 1 : this.want < this.up ? -1 : 0; if (go) this.up = Math.max(0, Math.min(1, this.up + go * dt / 1.3));
    const open = Math.min(1, this.up * 4), rise = Math.max(0, (this.up - 0.2) / 0.8), e = rise * rise * (3 - 2 * rise); this.hatch.forEach((d, i) => { d.position.x = (i ? 1 : -1) * (0.36 + open * 0.44); d.scale.x = 1 - open * 0.55; }); this.rig.position.y = DOWN * (1 - e);
    if (!this.up && this.rig.visible && !this.want) { this.rig.visible = false; this.clearStage(); }
  }

  /* ---- the tests. each is a generator that runs one frame at a time and ends with { ok, line } */
  *run(id, dt) { this.running = id; this.clearStage(); this.light('#ffd21c'); const r = yield* (id === 'level' ? this.level(dt) : id === 'joints' ? this.joints(dt) : id === 'weigh' ? this.weigh(dt) : id === 'strength' ? this.strength(dt) : this.shove(id, dt)); this.running = null; return r; }
  *press(dt) { let t = 0; while (t < 0.25) { t += dt(); this.button.position.y = 0.53 - Math.sin((t / 0.25) * Math.PI) * 0.03; yield; } this.button.position.y = 0.53; }
  *shove(id, dt) {
    const T = this.data.tests[id === 'front' ? 'push front' : 'push side'], v = this.data.v, name = `shove from the ${id}`, { g } = this.mini(), plate = cyl(0.3, 0.03, '#ffd21c'); plate.position.y = 0.015; g.position.y = 0.03; this.stage.add(plate);
    const arm = new THREE.Group(), rod = cyl(0.012, 0.8, '#5b6068', 0.006), ball = new THREE.Mesh(new THREE.SphereGeometry(0.1, 18, 14), toon('#d93a2b')); addOutline(ball, 0.012); rod.position.y = -0.4; ball.position.y = -0.82; arm.add(rod, ball); this.stage.add(arm);
    const front = id === 'front', bar = box(front ? 0.05 : 0.05, 1.16, 0.05, '#5b6068', 0.006); bar.position.set(front ? 0.5 : -0.52, 0.58, front ? 0.36 : 0); const over = box(front ? 0.55 : 0.05, 0.05, front ? 0.05 : 0.05, '#5b6068', 0.006); over.position.set(front ? 0.25 : -0.52, 1.14, front ? 0.36 : 0); this.stage.add(bar, over); arm.position.set(front ? 0 : -0.52, 1.13, front ? 0.36 : 0);
    const back = -1.25, axis = front ? 'x' : 'z', sg = front ? -1 : 1; arm.rotation[axis] = sg * back * (front ? 1 : 1); this.screen(name, [`robot body v${v}`, 'push: 30% of his weight', '3, 2, 1...']); let t = 0; while (t < 1.4) { t += dt(); yield; } yield* this.press(dt);
    // the ball swings in, he takes it: how far he rocks is the number from the simulation
    t = 0; while (t < 0.42) { t += dt(); const u = Math.min(1, t / 0.42); arm.rotation[axis] = sg * back * (1 - u * u); yield; } this.hit = true; const amp = Math.max(T.ok ? 0.012 : 0, (T.tilt * Math.PI) / 180);
    t = 0; while (t < 3) { t += dt(); const k = T.ok ? amp * Math.exp(-t * 2.2) * Math.sin(t * 13) : Math.min(1.45, t * t * 3); g.rotation[axis] = front ? -k : -k; arm.rotation[axis] = -sg * 0.35 * Math.exp(-t * 1.5) * Math.cos(t * 4); this.screen(name, [`robot body v${v}`, { t: `rocked ${T.tilt}°`, big: true, c: '#ffe14d' }, 'measuring...']); yield; }
    const line = T.ok ? `rocked ${T.tilt} degree${T.tilt === 1 ? '' : 's'} and sat back down` : 'went over'; this.screen(name, [`robot body v${v}`, { t: T.ok ? 'STAYED UP' : 'FELL OVER', big: true, c: T.ok ? '#7affb0' : '#ff7a6a' }, line, 'physics simulation'], T.ok ? '#4be36a' : '#ff6a5a'); return this.finish(id, name, T.ok, line);
  }
  *joints(dt) {
    const D = this.data, T = D.tests.reach, { g, p } = this.mini(0.4), n = D.motors, plate = cyl(0.34, 0.04, '#7fb7ff'); plate.position.y = 0.02; g.position.y = 0.04; this.stage.add(plate); yield* this.press(dt); let t = 0;
    while (t < 7) { t += dt(); const u = Math.min(1, t / 6.4), i = Math.min(n, Math.floor(u * n) + 1); g.rotation.y = t * 0.9; p.s.wave = Math.max(0, Math.sin(t * 1.6)); p.s.hold = Math.max(0, -Math.sin(t * 1.6)); p.arms[1].group.rotation.set(-0.9 * p.s.hold - 0.2 * p.s.wave, 0, -1.25 * p.s.hold - 2 * p.s.wave); p.arms[0].group.rotation.set(-0.9 * p.s.wave, 0, 1.25 * p.s.wave + 1.6 * p.s.hold); g.rotation.z = Math.sin(t * 3) * 0.04; this.screen('every joint, all the way', [`robot body v${D.v}`, { t: `motor ${i} of ${n}`, big: true, c: '#ffe14d', bar: undefined }, { t: ' ', bar: u, c: '#7fb7ff' }]); yield; }
    const line = T.ok ? `all ${n} motors got where they were told` : 'one of them never got there'; this.screen('every joint, all the way', [`robot body v${D.v}`, { t: T.ok ? 'ALL OF THEM' : 'NOT ALL', big: true, c: T.ok ? '#7affb0' : '#ff7a6a' }, line, 'physics simulation'], T.ok ? '#4be36a' : '#ff6a5a'); return this.finish('joints', 'every joint', T.ok, line);
  }
  *weigh(dt) {
    const D = this.data, { g } = this.mini(), pan = cyl(0.36, 0.05, '#e8eaee'), base = box(0.5, 0.1, 0.4, '#5b6068'); base.position.y = 0.05; pan.position.y = 0.14; this.stage.add(base, pan); let t = 0; this.screen('weigh-in', [`robot body v${D.v}`, 'step on.']); while (t < 0.9) { t += dt(); g.position.y = 0.9; yield; } yield* this.press(dt); t = 0; while (t < 0.35) { t += dt(); g.position.y = 0.17 + 0.73 * (1 - Math.min(1, t / 0.35) ** 2); yield; } this.hit = true;
    t = 0; while (t < 3.4) { t += dt(); const k = Math.exp(-t * 2) * Math.sin(t * 12) * 0.03; g.position.y = 0.17 + k; pan.position.y = 0.14 + k; const n = Math.round(D.grams * (1 + Math.exp(-t * 2.4) * Math.sin(t * 9) * 0.5)); this.screen('weigh-in', [`robot body v${D.v}`, { t: `${n.toLocaleString()} g`, big: true, c: '#ffe14d' }, `${D.parts} parts, ${D.motors} motors`]); yield; }
    const line = `${(D.grams / 1000).toFixed(1)} kilos, ${D.parts} parts`; this.screen('weigh-in', [`robot body v${D.v}`, { t: `${D.grams.toLocaleString()} g`, big: true, c: '#7affb0' }, `${D.parts} parts, ${D.motors} motors`, 'if it were built today'], '#4be36a'); return this.finish('weigh', 'weigh-in', true, line);
  }
  *strength(dt) {
    const Q = this.data.weak, u0 = Math.min(1, Q.have / Q.need), name = `${Q.part} strength`; // the lever goes as far as the motor in his design can really lift it
    const motor = box(0.24, 0.26, 0.22, '#2b4fa3'); motor.position.set(-0.4, 0.13, 0); const hub = cyl(0.08, 0.26, '#d8dce2'); hub.rotation.x = Math.PI / 2; hub.position.set(-0.4, 0.3, 0); const lever = new THREE.Group(); lever.position.set(-0.4, 0.3, 0); const rod = box(0.78, 0.045, 0.06, '#9aa3ad', 0.008); rod.position.x = 0.39; const plates = new THREE.Group(); plates.position.x = 0.74; for (let i = 0; i < 3; i++) { const w = cyl(0.15, 0.06, '#33363c', 0.01); w.rotation.x = Math.PI / 2; w.position.z = (i - 1) * 0.08; plates.add(w); } lever.add(rod, plates); const flag = box(0.03, 0.5, 0.03, '#4be36a', 0.004); flag.position.set(0.5, 0.75, 0); this.stage.add(motor, hub, lever, flag); const low = -0.2, high = 1.0; lever.rotation.z = low;
    for (let go = 0; go < 2; go++) { this.screen(name, [`to ${Q.to}, it needs`, { t: `${Q.need} kg·cm`, big: true, c: '#ffe14d' }, go ? 'again. harder.' : 'lifting...']); let t = 0; while (t < 0.9) { t += dt(); yield; } yield* this.press(dt); t = 0; while (t < 2.6) { t += dt(); const u = Math.min(1, t / 1.1), k = u0 * (1 - (1 - u) ** 2), shake = Math.sin(t * 46) * 0.012 * u; lever.rotation.z = low + (high - low) * k + shake; motor.position.x = -0.4 + shake * 0.4; this.screen(name, [`needs ${Q.need} kg·cm`, { t: `has ${Math.round(Q.need * k)}`, big: true, c: u0 >= 1 ? '#7affb0' : '#ff9a4a' }, { t: ' ', bar: k, c: u0 >= 1 ? '#7affb0' : '#ff7a6a' }]); yield; } if (u0 >= 1) break; t = 0; const from = lever.rotation.z; while (t < 0.28) { t += dt(); lever.rotation.z = from + (low - from) * Math.min(1, t / 0.28) ** 2; yield; } this.hit = true; }
    const ok = u0 >= 1, line = ok ? `${Q.have} of ${Q.need}. enough` : `needs ${Q.need}, has ${Q.have}`; this.screen(name, [`to ${Q.to}`, { t: ok ? 'STRONG ENOUGH' : 'TOO WEAK', big: true, c: ok ? '#7affb0' : '#ff7a6a' }, `${line} kg·cm`, 'from the parts in his design'], ok ? '#4be36a' : '#ff6a5a'); return this.finish('strength', name, ok, line);
  }
  /** a test bot really plays one of his levels, small, on the table */
  *level(dt) {
    const L = pick(this.levels), T = THEMES[L.theme], arena = L.mode === 'arena', seed = (Math.random() * 1e6) | 0, skill = Math.random() < 0.75 ? 0.92 : 0.3, st = arena ? createArena({ level: L, seed }) : createSiege({ level: L, seed }), bot = arena ? arenaBot(skill, seed) : siegeBot(skill, L, seed), who = skill > 0.5 ? 'careful bot' : 'careless bot';
    const bw = arena ? 0.9 : 1.2, bd = arena ? 0.9 : 0.72, k = arena ? bw / 2 / L.size : bw / 20, X = (x) => (arena ? x * k : (x - 10) * k), Z = (z) => (arena ? z * k : (z - 6) * k), board = box(bw, 0.04, bd, T.floor); board.position.y = 0.02; this.stage.add(board); const y0 = 0.045;
    if (arena) for (const [x, z, w, d] of L.blocks) { const m = box(w * k, 0.05, d * k, T.wall, 0); m.position.set(X(x), y0 + 0.025, Z(z)); this.stage.add(m); } else for (let i = 1; i < L.path.length; i++) { const [ax, ay] = L.path[i - 1], [bx, by] = L.path[i], q = box(Math.hypot(bx - ax, by - ay) * k + 0.06, 0.006, 0.07, '#e2c48f', 0); q.position.set((X(ax) + X(bx)) / 2, y0 + 0.002 + (i % 2) * 0.001, (Z(ay) + Z(by)) / 2); q.rotation.y = -Math.atan2(by - ay, bx - ax); this.stage.add(q); }
    const ballG = new THREE.SphereGeometry(1, 12, 9), boxG = new THREE.BoxGeometry(1, 1, 1), pool = (geo, color, n, o) => { const m = new THREE.InstancedMesh(geo, o ? new THREE.MeshBasicMaterial({ color, transparent: true, opacity: o }) : toon(color), n); m.count = 0; m.frustumCulled = false; this.stage.add(m); return m; }, guys = pool(ballG, '#d9a47a', 60), shirts = pool(ballG, '#3a6fd9', 60), glass = pool(boxG, '#bfeaf5', 24, 0.85), tw = pool(boxG, '#ffb02e', 14), shots = pool(ballG, '#ffffff', 40), M = new THREE.Matrix4(), QQ = new THREE.Quaternion(), V = new THREE.Vector3(), Sc = new THREE.Vector3(), { g: me } = this.mini(0.1);
    const put = (m, x, y, z, a, b = a, c = a) => { if (m.count < m.instanceMatrix.count) m.setMatrixAt(m.count++, M.compose(V.set(x, y, z), QQ, Sc.set(a, b, c))); };
    this.screen('level test', [L.name, `a ${who} is about to play it`]); let t = 0; while (t < 1.6) { t += dt(); yield; } yield* this.press(dt); const speed = arena ? 3 : 8; let real = 0;
    while (st.phase !== 'won' && st.phase !== 'lost' && real < 34) {
      const h = dt(); real += h; for (let left = h * speed; left > 0; left -= 1 / 30) { st.step(1 / 30, bot(st, 1 / 30)); if (st.phase === 'won' || st.phase === 'lost') break; }
      for (const m of [guys, shirts, glass, tw, shots]) m.count = 0; const P = st.pode; me.position.set(X(P.x), y0 + (arena ? P.y * k * 0.8 : 0), Z(arena ? P.z : P.y)); me.rotation.y = P.face;
      for (const g of st.guys) { const q = arena ? { x: g.x, y: g.z } : st.at(g.d), r = 0.021 * g.size, y = y0 + r + (arena ? g.y * k * 0.8 : 0); if (g.glass) { const b = g.boss ? 0.13 : 0.05; put(glass, X(q.x), y0 + b * 0.5, Z(q.y), b, b * 0.5, b * 0.8); } else { put(shirts, X(q.x), y, Z(q.y), r); put(guys, X(q.x), y + r * 1.35, Z(q.y), r * 0.55); } }
      if (arena) { for (const q of st.tables) put(glass, X(q.x), y0 + 0.03, Z(q.z), q.baby ? 0.05 : 0.085, 0.045, q.baby ? 0.04 : 0.065); if (st.boss?.hp > 0) put(glass, X(st.boss.x), y0 + 0.07, Z(st.boss.z), 0.15, 0.12, 0.12); } else { for (const q of st.towers) put(tw, X(q.x), y0 + 0.02 + q.lv * 0.012, Z(q.y), 0.045, 0.04 + q.lv * 0.024, 0.045); for (const q of st.shots) put(shots, X(q.x), y0 + 0.07, Z(q.y), 0.008); }
      for (const m of [guys, shirts, glass, tw, shots]) m.instanceMatrix.needsUpdate = true;
      if (Math.floor(real * 8) !== Math.floor((real - h) * 8)) this.screen('level test', [L.name, { t: st.boss ? 'the boss table' : `wave ${Math.max(1, st.wave)} of ${st.waves}`, big: true, c: '#ffe14d' }, arena ? `${who}: ${Math.max(0, st.hearts)} of 3 hearts` : `${who}: ${st.bites} of ${st.maxBites} bites left`, st.boss ? { t: `table: ${Math.max(0, Math.round((st.boss.hp / st.boss.max) * 100))}%`, c: '#ff9a4a' } : `score ${Math.round(st.score).toLocaleString()}`]); yield;
    }
    const won = st.phase === 'won', over = won || st.phase === 'lost', good = skill > 0.5, ok = !over || won === good, line = !over ? 'still going when he called time' : won ? `the ${who} beat it` : `the ${who} lost ${st.boss ? 'to the boss table' : `in wave ${st.wave}`}`; this.hit = over;
    this.screen('level test', [L.name, { t: !over ? 'TIME' : won ? 'BEATEN' : 'EATEN', big: true, c: ok ? '#7affb0' : '#ff9a4a' }, line, good ? 'a good player should win' : 'a careless one should lose'], ok ? '#4be36a' : '#ffb03a'); return { ...this.finish('level', L.name, ok, line), level: L.name, won, good, over };
  }
}
