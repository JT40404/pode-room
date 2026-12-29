// what the two extra levels share: pode standing in a real 3D place, the hungry guys (full, or baked into one mesh for crowds),
// glass tables, the boss table that walks, a floor with walls, and bursts of glass
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildPodeToon, toon, ink } from './toon.js';
import { buildEnemy } from './look.js';

const Z = new THREE.Vector3(0, 0, 1);
const body = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
const angleOf = (b) => 2 * Math.atan2(b.quaternion.z, b.quaternion.w);
const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

/** the same pode as everywhere, standing on a floor: put him somewhere, face him, raise his arms, walk his legs */
export function createPode(scene, look) {
  const root = new THREE.Group(), tilt = new THREE.Group(); scene.add(root); root.add(tilt); const hub = new THREE.Group(); tilt.add(hub);
  const mesh = buildPodeToon(hub, look), P = { torso: body(), thighL: body(), thighR: body(), shinL: body(), shinR: body(), arms: body(), held: false }; let walk = 0, arms = 0;
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  hub.position.y = -0.66; tilt.position.y = 0.66; // flips turn about his middle
  return {
    root, mesh,
    set({ x, y, z, face, up = 0, speed = 0, flip = 0, roll = 0, dt, scale = 1 }) {
      walk += dt * (4 + speed * 2.4) * (speed > 0.4 ? 1 : 0); arms += (up - arms) * Math.min(1, dt * 16); const s = speed > 0.4 ? Math.sin(walk) : 0, hop = speed > 0.4 ? Math.abs(Math.cos(walk)) * 0.07 : 0;
      root.position.set(x, y + hop, z); root.rotation.y = face; root.scale.setScalar(scale); tilt.rotation.set(flip, 0, roll + s * 0.09);
      P.torso.position.set(0, 0.86, 0); P.thighL.position.set(0, 0.48 + Math.max(0, s) * 0.1, 0); P.thighR.position.set(0, 0.48 + Math.max(0, -s) * 0.1, 0); P.shinL.position.set(0, 0.16 + Math.max(0, s) * 0.13, 0); P.shinR.position.set(0, 0.16 + Math.max(0, -s) * 0.13, 0);
      const ha = Math.PI * smooth(arms); P.arms.quaternion.setFromAxisAngle(Z, ha); const hy = 0.45 + smooth(arms) * 1.05; P.arms.position.set(-0.27 * Math.sin(ha), hy + 0.27 * Math.cos(ha), 0);
      mesh.update(P, angleOf, 0, dt, true);
    },
    visible(on) { root.visible = on; }, kick: (a, s) => mesh.jelly.kick(a, s), dispose() { mesh.dispose(); scene.remove(root); },
  };
}

/** a hungry guy with a face that chews: for up to a dozen at a time */
export function createGuy(scene, g) {
  const root = new THREE.Group(), mid = new THREE.Group(); scene.add(root); root.add(mid); const L = buildEnemy(mid, { look: g.look });
  L.torso.position.set(0, 0, 0); L.head.position.set(0, 0.78, 0.05); L.legs[0].position.set(-0.24, -0.62, 0); L.legs[1].position.set(0.24, -0.62, 0); for (const l of L.legs) l.rotation.y = -Math.PI / 2; mid.position.y = 0.87;
  let t = (g.look % 100) / 9;
  return {
    root, mid, L,
    set({ x, y = 0, z, face, size, dt, state, moving, spin = 0, open = 0.3, fade = 1 }) {
      t += dt * (moving ? 11 : 3); const s = Math.sin(t), down = state === 'ko', held = state === 'held'; root.position.set(x, y, z); root.rotation.y = face; root.scale.setScalar(size);
      mid.rotation.set(0, 0, down ? 1.5 : held ? Math.PI / 2 : state === 'fly' ? spin : moving ? s * 0.1 : 0); mid.position.y = down ? 0.62 : 0.87 + (moving ? Math.abs(Math.cos(t)) * 0.06 : 0);
      L.legs[0].rotation.x = moving ? s * 0.6 : 0; L.legs[1].rotation.x = moving ? -s * 0.6 : 0; const ko = down || state === 'fly' || state === 'stun';
      for (const e of L.eyes) { e.w.visible = e.p.visible = !ko; e.x1.visible = e.x2.visible = ko; } L.mouth.scale.set(1, 0.6 + open * 1.9, 1); if (fade < 1) { for (const m of L.mats) m.opacity = fade; L.fade(fade); }
    },
    dispose() { L.dispose(); scene.remove(root); },
  };
}

// a guy baked into one coloured mesh, so a whole crowd is cheap to draw. eight different ones, shared
const baked = new Map();
function bake(i) {
  if (baked.has(i)) return baked.get(i);
  const holder = new THREE.Group(), L = buildEnemy(holder, { look: 104729 * (i + 1) * 13 }), geos = []; L.torso.position.set(0, 0.87, 0); L.head.position.set(0, 1.65, 0.05); L.legs[0].position.set(-0.24, 0.25, 0); L.legs[1].position.set(0.24, 0.25, 0); for (const l of L.legs) l.rotation.y = -Math.PI / 2;
  holder.updateMatrixWorld(true);
  holder.traverse((o) => { if (!o.isMesh || !o.visible || o.material.side === THREE.BackSide || o.material.isMeshBasicMaterial) return; let q = o.geometry.clone(); if (q.index) q = q.toNonIndexed(); for (const n of Object.keys(q.attributes)) if (n !== 'position' && n !== 'normal') q.deleteAttribute(n); q.applyMatrix4(o.matrixWorld); const c = o.material.color, a = new Float32Array(q.attributes.position.count * 3); for (let k = 0; k < a.length; k += 3) { a[k] = c.r; a[k + 1] = c.g; a[k + 2] = c.b; } q.setAttribute('color', new THREE.BufferAttribute(a, 3)); geos.push(q); });
  const geo = mergeGeometries(geos); baked.set(i, geo); return geo;
}
const crowdMat = toon('#ffffff', { vertexColors: true }), crowdInk = new THREE.MeshBasicMaterial({ color: '#15110c', side: THREE.BackSide });
crowdInk.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position + normal * 0.045;'); };
export function createCrowdGuy(scene, look) {
  const geo = bake(Math.abs(look) % 8), root = new THREE.Group(), m = new THREE.Mesh(geo, crowdMat); m.castShadow = true; root.add(m, new THREE.Mesh(geo, crowdInk)); scene.add(root); let t = (look % 100) / 9;
  return { root, set({ x, z, face, size, dt, moving, lean = 0 }) { t += dt * 10; root.position.set(x, moving ? Math.abs(Math.sin(t)) * 0.09 * size : 0, z); root.rotation.set(0, face, moving ? Math.sin(t) * 0.13 : lean); root.scale.setScalar(size); }, dispose() { scene.remove(root); } };
}

const metal = () => toon('#9aa3ad');
const glassOf = (tint) => new THREE.MeshPhysicalMaterial({ color: tint, roughness: 0.05, transparent: true, opacity: 0.55, clearcoat: 1, side: THREE.DoubleSide });
/** a glass table. walking ones have knees */
export function createTable(scene, { tint = 0xbfeaf5, w = 1, h = 0.78, legs = false, face = false }) {
  const root = new THREE.Group(), top = new THREE.Group(); scene.add(root); root.add(top); top.position.y = h; const glass = glassOf(tint), M = metal(), slab = new THREE.Mesh(new THREE.BoxGeometry(w * 2, 0.1 * w, w * 1.5), glass); slab.castShadow = true; top.add(slab);
  slab.add(new THREE.LineSegments(new THREE.EdgesGeometry(slab.geometry), new THREE.LineBasicMaterial({ color: 0xf2feff })));
  const cracks = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x23424e })); cracks.position.y = 0.055 * w; top.add(cracks);
  const L = []; for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const hip = new THREE.Group(); hip.position.set(sx * w * 0.86, 0, sz * w * 0.62); const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.045 * w, 0.045 * w, h, 8), M); leg.position.y = -h / 2; leg.castShadow = true; ink(leg, 0.012 * w); hip.add(leg); if (legs) { const foot = new THREE.Mesh(new THREE.SphereGeometry(0.11 * w, 12, 8), toon('#222222')); foot.scale.set(1, 0.6, 1.5); foot.position.y = -h + 0.05 * w; hip.add(foot); } top.add(hip); L.push(hip); }
  const eyes = []; if (face) { for (const s of [-1, 1]) { const e = new THREE.Group(), ball = new THREE.Mesh(new THREE.SphereGeometry(0.2 * w, 18, 12), toon('#ffffff')), pu = new THREE.Mesh(new THREE.SphereGeometry(0.09 * w, 12, 8), toon('#111111')), lid = new THREE.Mesh(new THREE.BoxGeometry(0.44 * w, 0.07 * w, 0.12 * w), toon('#2b2b33')); ink(ball, 0.02 * w); pu.position.z = 0.15 * w; lid.position.set(0, 0.17 * w, 0.1 * w); lid.rotation.z = s * 0.4; e.add(ball, pu, lid); e.position.set(s * 0.36 * w, 0.2 * w, w * 0.62); top.add(e); eyes.push(e); }
    for (let i = -4; i <= 4; i++) { const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.06 * w, 0.2 * w, 4), glass); tooth.position.set(i * 0.16 * w, -0.13 * w, w * 0.74); tooth.rotation.x = Math.PI; top.add(tooth); } }
  let t = 0, seed = (Math.random() * 1e6) | 0;
  return {
    root, top,
    crack(k) { let s = seed || 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647), v = []; for (let i = 0; i < k * 18; i++) { let x = (r() - 0.5) * w * 1.4, z = (r() - 0.5) * w, a = r() * 6.3; for (let j = 0; j < 4; j++) { const nx = Math.max(-w, Math.min(w, x + Math.cos(a) * 0.2 * w)), nz = Math.max(-w * 0.75, Math.min(w * 0.75, z + Math.sin(a) * 0.2 * w)); v.push(x, 0, z, nx, 0, nz); x = nx; z = nz; a += r() - 0.5; } } cracks.geometry.dispose(); cracks.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); },
    set({ x, z, face: f = 0, dt = 0, moving = false, dip = 0, y = 0, hit = 0, glow = null }) { t += dt * 8; root.position.set(x, y, z); root.rotation.y = f; const s = moving ? Math.sin(t) : 0; top.position.y = h - dip + (moving ? Math.abs(Math.cos(t)) * 0.06 * w : 0); top.rotation.z = s * 0.05 + (hit > 0 ? Math.sin(hit * 80) * 0.09 : 0); if (legs) L.forEach((q, i) => { q.rotation.x = (i % 3 ? -s : s) * 0.4; q.rotation.z = dip ? (i < 2 ? -1 : 1) * dip * 0.5 : 0; }); if (glow != null) glass.emissive.set(glow); },
    dispose() { scene.remove(root); glass.dispose(); cracks.geometry.dispose(); },
  };
}

/** a room to fight in: checked floor, low walls (no roof), lights */
export function createPlace(scene, T, w, d, { dark = false, border = true } = {}) {
  scene.background = new THREE.Color(T.sky); scene.fog = new THREE.Fog(T.sky, dark ? 7 : 24, dark ? 16 : 62);
  const hemi = new THREE.HemisphereLight(0xfff6e6, 0x4a3a50, dark ? 0.25 : 1.25), sun = new THREE.DirectionalLight(0xfff0d8, dark ? 0.15 : 1.7); sun.position.set(6, 16, 7); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); const s = Math.max(w, d) / 2 + 2; Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 50 }); scene.add(hemi, sun, sun.target);
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); x.fillStyle = T.floor; x.fillRect(0, 0, 128, 128); x.fillStyle = T.floor2; x.fillRect(0, 0, 64, 64); x.fillRect(64, 64, 64, 64); const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(w / 4, d / 4); tex.anisotropy = 4;
  const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.6, d), [toon(T.wall), toon(T.wall), toon('#ffffff', { map: tex }), toon(T.wall), toon(T.wall), toon(T.wall)]); floor.position.y = -0.3; floor.receiveShadow = true; scene.add(floor);
  if (border) for (const [bx, bz, bw, bd] of [[0, -d / 2 - 0.2, w + 0.8, 0.4], [0, d / 2 + 0.2, w + 0.8, 0.4], [-w / 2 - 0.2, 0, 0.4, d], [w / 2 + 0.2, 0, 0.4, d]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.8, bd), toon(T.wall)); m.position.set(bx, 0.4, bz); ink(m, 0.03); scene.add(m); const g = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.07, bd * 1.05), new THREE.MeshBasicMaterial({ color: T.accent })); g.position.set(bx, 0.83, bz); scene.add(g); }
  // stars all round, and the hypercube's colours far below
  const n = 500, v = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, e = Math.random() * 1.3 - 0.3, r = 55; v.set([Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r], i * 3); } scene.add(new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(v, 3)), new THREE.PointsMaterial({ color: 0xffffff, size: 0.22, fog: false, transparent: true, opacity: 0.8 })));
  let lamp = null; if (dark) { lamp = new THREE.PointLight(0xfff0c8, 40, 13, 1.5); lamp.position.y = 4; scene.add(lamp); }
  return { floor, lamp, sun };
}

/** bits flying: glass, dust, crumbs */
export function createBits(scene) {
  const list = [], tri = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0.12, 0, -0.1, -0.08, 0, 0.1, -0.06, 0], 3));
  return {
    burst(x, y, z, n = 20, color = 0xdff8ff, v = 6, size = 1) { if (list.length > 160) return; const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }); for (let i = 0; i < n; i++) { const m = new THREE.Mesh(tri, mat); m.position.set(x, y, z); m.scale.setScalar(size * (0.6 + Math.random() * 1.2)); scene.add(m); const a = Math.random() * 6.283, s = Math.random() * v; list.push({ m, v: [Math.cos(a) * s, 2 + Math.random() * v, Math.sin(a) * s], w: Math.random() * 14 - 7, t: 0, life: 0.8 + Math.random() * 0.7 }); } },
    ring(x, z, r, color = 0xffffff, life = 0.45) { const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.05, z); m.scale.setScalar(0.1); scene.add(m); list.push({ m, ring: r, t: 0, life }); },
    step(dt) { for (let i = list.length - 1; i >= 0; i--) { const b = list[i]; b.t += dt; if (b.t > b.life) { scene.remove(b.m); if (b.ring) { b.m.geometry.dispose(); b.m.material.dispose(); } list.splice(i, 1); continue; } if (b.ring) { const u = b.t / b.life; b.m.scale.setScalar(b.ring * (0.15 + 0.85 * u)); b.m.material.opacity = 0.8 * (1 - u); continue; } b.v[1] -= 16 * dt; b.m.position.x += b.v[0] * dt; b.m.position.z += b.v[2] * dt; b.m.position.y = Math.max(0.04, b.m.position.y + b.v[1] * dt); if (b.m.position.y <= 0.05) { b.v[0] *= 0.8; b.v[2] *= 0.8; } b.m.rotation.x += b.w * dt; b.m.rotation.y += b.w * 0.7 * dt; } },
  };
}
export const freeScene = (scene) => scene.traverse((o) => { if (o.geometry && ![...baked.values()].includes(o.geometry)) o.geometry.dispose?.(); });
