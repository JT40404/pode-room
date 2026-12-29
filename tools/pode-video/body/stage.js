// the stage for his body clips: moves him by keyframes, and brings in the hungry guys and the glass table from powerbomb
import * as THREE from 'three';
import { buildEnemy, buildTable } from '../../../src/pb/look.js';
import { GAME, FIELDS, BASE, sample } from '../../../api/_clips.js';
const LOOKS = [0, 19946, 39892, 69811, 89757, 109703]; // different guys, so no two videos (or pairs) look the same
const D = Math.PI / 180, STEP = 260, U = 250; // a step to the side, and one game unit, in millimetres
export function createStage(scene, tipG) {
  // where he is, then turning about his middle, then his body as it always was
  const place = new THREE.Group(), turn = new THREE.Group(), inner = new THREE.Group(); scene.add(place); place.add(turn); turn.add(inner); inner.add(tipG);
  let HT = 330, on = false; const guys = [], tables = {}, tmp = new THREE.Vector3(), q = new THREE.Quaternion();
  const guy = (n) => {
    const i = n % LOOKS.length; if (guys[i]) return guys[i];
    const g = new THREE.Group(); g.scale.setScalar(U * 0.86); scene.add(g); const mid = new THREE.Group(); g.add(mid);
    const L = buildEnemy(mid, { look: LOOKS[i], big: false }); L.torso.position.set(0, 0, 0); L.head.position.set(0, 0.78, 0.05); L.legs[0].position.set(-0.24, -0.62, 0); L.legs[1].position.set(0.24, -0.62, 0);
    return (guys[i] = { g, mid, L });
  };
  const table = (x) => {
    const key = x.toFixed(2); if (tables[key]) return tables[key];
    const g = new THREE.Group(); g.scale.setScalar(U); g.position.set(x * STEP, -8, 0); scene.add(g);
    const T = buildTable(g, { tableX: 0, tableW: 0.9, tableH: 0.78, sectors: 6 }, (i) => -0.9 + 0.15 * (2 * i + 1), 0.15);
    const mat = new THREE.MeshBasicMaterial({ color: '#dff8ff', transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }), bits = []; let s = 11; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 70; i++) { const a = 0.05 + r() * 0.13, m = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, a, 0, -a, -a * r(), 0, a * r(), -a, 0], 3)), mat); m.visible = false; g.add(m); bits.push({ m, p: [(r() - 0.5) * 1.8, 0.78, (r() - 0.5) * 0.9], v: [(r() - 0.5) * 7, 2 + r() * 6, (r() - 0.3) * 5], w: [r() * 20 - 10, r() * 20 - 10] }); }
    return (tables[key] = { g, T, bits });
  };
  const rest = (h) => { HT = h; turn.position.y = h * 0.5; inner.position.y = -h * 0.5; };
  /** hide the props and put him back where he sits */
  const clear = () => { if (!on) return; on = false; place.position.set(0, 0, 0); place.scale.set(1, 1, 1); turn.rotation.set(0, 0, 0); for (const G of guys) if (G) G.g.visible = false; for (const T of Object.values(tables)) T.g.visible = false; };
  const pose = (clip, u) => { const p = sample(clip.keys, u, FIELDS, BASE), wide = 1 / Math.sqrt(p.squash); place.position.set(p.x * STEP, p.up * HT, 0); place.scale.set(wide, p.squash, wide); turn.rotation.set(p.flip * D, p.turn * D, -p.roll * D, 'YXZ'); return p; };
  // over his head: straight up from his middle, whichever way up he is
  const overhead = (out) => { inner.updateWorldMatrix(true, false); out.set(0, HT * 1.0 + 78, 40); return inner.localToWorld(out); };
  const setGuy = (G, keys, clip, u, t) => {
    const s = sample(keys, u, ['x', 'up', 'roll', 'orbit']), a = s.a, held = a.held && (s.b.held || s.b === a || s.w < 0.001);
    G.g.visible = true; const hip = 0.88 * U * 0.86; let x = s.x, y = s.up * HT, roll = s.roll, z = 0, lift = hip;
    if (held) { overhead(tmp); turn.getWorldQuaternion(q); G.g.position.copy(tmp); G.g.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)); }
    else if (a.orbit != null && s.b.orbit != null) { const o = s.orbit * D, R = 480; G.g.position.set(Math.cos(o) * R, HT * 0.55 + Math.sin(o * 0.5) * 40, Math.sin(o) * R * 0.8 + 60); G.g.rotation.set(0, 0, -Math.PI / 2 * Math.sign(Math.cos(o) || 1)); }
    else {
      if (a.held || a.orbit != null) { // just let go: from where he was held to his next key
        if (a.held) { const keep = clip.keys; pose(clip, a.at); overhead(tmp); pose({ keys: keep }, u); } else tmp.set(Math.cos(a.orbit * D) * 480, HT * 0.55, 60);
        x = tmp.x / STEP + ((s.b.x || 0) - tmp.x / STEP) * s.w; y = (tmp.y - hip) + ((s.b.up || 0) * HT - (tmp.y - hip)) * s.w * s.w; roll = 90 + ((s.b.roll || 0) - 90) * s.w; z = tmp.z * (1 - s.w); y = Math.max(0, y);
      }
      // lying down he rests on his side, not on where his feet would be
      lift = hip - Math.abs(Math.sin(roll * D)) * 0.3 * U; const walk = !a.ko && !s.b.ko && Math.abs((s.b.x || 0) - (a.x || 0)) > 0.1; if (walk) { y += Math.abs(Math.sin(t * 11)) * 18; roll += Math.sin(t * 11) * 7; }
      G.g.position.set(x * STEP, y + lift - 8, z); G.g.rotation.set(0, a.ko ? 0 : Math.atan2((place.position.x - x * STEP) * 0.5, 500), -roll * D);
      G.L.legs[0].rotation.z = walk ? Math.sin(t * 11) * 0.5 : 0; G.L.legs[1].rotation.z = walk ? -Math.sin(t * 11) * 0.5 : 0;
    }
    const ko = !!(a.ko || (s.b.ko && s.w > 0.6)); for (const e of G.L.eyes) { e.w.visible = e.p.visible = !ko; e.x1.visible = e.x2.visible = ko; }
    G.L.mouth.scale.set(1, ko ? 0.9 : 1.1 + Math.abs(Math.sin(t * 8)) * 0.8, 1);
  };
  /** play a clip at u (0 to 1), t0 seconds in. returns the pose and how much room the camera has to give it */
  function play(clip, u, sec, t, n = 0) {
    clear(); on = true; const p = pose(clip, u);
    if (clip.guy) setGuy(guy(n), clip.guy, clip, u, t); if (clip.guy2) setGuy(guy(n + 1), clip.guy2, clip, u, t + 0.4);
    pose(clip, u);
    if (clip.table) {
      const B = table(clip.table.x), since = clip.table.smash != null ? (u - clip.table.smash) * sec : -1; B.g.visible = true;
      for (const s of B.T.sectors) s.mesh.visible = since < 0;
      for (const b of B.bits) { b.m.visible = since >= 0; if (since < 0) continue; const y = b.p[1] + b.v[1] * since - 9 * since * since; const land = y < 0.03, tt = land ? (b.v[1] + Math.sqrt(b.v[1] ** 2 + 36 * b.p[1])) / 18 : since; b.m.position.set(b.p[0] + b.v[0] * tt, Math.max(0.03, y), b.p[2] + b.v[2] * tt); b.m.rotation.set(land ? -Math.PI / 2 : b.w[0] * since, land ? 0 : b.w[1] * since, b.w[0] * tt); }
    }
    return { p, smash: clip.table?.smash != null ? (u - clip.table.smash) * sec : -9 };
  }
  /** what the camera has to fit for a whole clip: half the width and the height, in millimetres (things thrown away don't count) */
  const room = (clip) => { let half = 230, top = HT; const see = (x, up, wide) => { half = Math.max(half, Math.min(1.75, Math.abs(x)) * STEP + wide); top = Math.max(top, Math.min(up, 1.6) * HT + HT * 1.05); }; for (const q0 of clip.keys) see(q0.x || 0, q0.up || 0, 190); for (const g of [clip.guy, clip.guy2]) for (const q0 of g || []) { if (q0.held) top = Math.max(top, HT * 2.1); else if (q0.orbit != null) half = Math.max(half, 640); else see(q0.x || 0, (q0.up || 0) + 0.4, 170); } if (clip.table) see(clip.table.x, 0, 235); return { half, top }; };
  return { rest, play, clear, room, find: (m, anims) => (GAME[m] ? GAME[m] : /^own:\d+$/.test(m) ? anims[Number(m.slice(4))] : null) };
}
