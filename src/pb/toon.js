// pode powerbomb: the drawn look. cartoon shading, black ink outlines, and pode built to match his art.
import * as THREE from 'three';
import { piece, bindPiece, podeMats, eyeObject, partObject, CANON_LOOK } from '../podelook.js';
import { MM_PER_UNIT } from '../../api/_podeshape.js';

// three flat tones of light, like a drawing
const ramp = new THREE.DataTexture(new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat);
ramp.minFilter = ramp.magFilter = THREE.NearestFilter; ramp.needsUpdate = true;
export const toon = (color, o = {}) => new THREE.MeshToonMaterial({ color, gradientMap: ramp, ...o });

// ink outline: the same shape pushed out along its normals, drawn black from the inside
const inkMats = new Map();
function inkMat(width) {
  if (!inkMats.has(width)) {
    inkMats.set(width, new THREE.ShaderMaterial({
      uniforms: { w: { value: width } },
      vertexShader: 'uniform float w; void main(){ vec3 p = position + normalize(normal) * w; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
      fragmentShader: 'void main(){ gl_FragColor = vec4(0.04, 0.035, 0.03, 1.0); }',
      side: THREE.BackSide,
    }));
  }
  return inkMats.get(width);
}
export function ink(obj, width = 0.022) {
  const list = [];
  obj.traverse((m) => { if (m.isMesh && !m.userData.noInk && !m.userData.isInk) list.push(m); });
  for (const m of list) {
    const o = new THREE.Mesh(m.geometry, inkMat(width / Math.max(m.scale.x, m.scale.y, m.scale.z, 0.001)));
    o.userData.isInk = true; o.castShadow = false; o.renderOrder = -1;
    m.add(o);
  }
  return obj;
}
// an ink outline that fades with its mesh (for the hungry guys going away)
export function inkFade(obj, width = 0.022) {
  const mats = [];
  obj.traverse((m) => {
    if (!m.isMesh || m.userData.noInk || m.userData.isInk) return;
    const mat = new THREE.ShaderMaterial({
      uniforms: { w: { value: width / Math.max(m.scale.x, m.scale.y, m.scale.z, 0.001) }, a: { value: 1 } },
      vertexShader: 'uniform float w; void main(){ vec3 p = position + normalize(normal) * w; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
      fragmentShader: 'uniform float a; void main(){ gl_FragColor = vec4(0.04, 0.035, 0.03, a); }',
      side: THREE.BackSide, transparent: true,
    });
    const o = new THREE.Mesh(m.geometry, mat); o.userData.isInk = true; o.renderOrder = -1; m.add(o); mats.push(mat);
  });
  return (a) => { for (const m of mats) m.uniforms.a.value = a; };
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const rnd = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

export function buildPodeToon(sceneIn, look) {
  // every top-level piece of pode is recorded, so a spin trick can turn all of him at once
  const rig = [];
  const scene = { add: (...objs) => { for (const o of objs) { rig.push(o); sceneIn.add(o); } }, remove: (...o) => sceneIn.remove(...o) };
  const parts = {};

  // ---- pode, from his shared shape (api/_podeshape.js): the same pode as his room and his robopode CAD model ----
  // the shape is in millimetres with the floor at 0; here 1 unit = 250 mm, and his body is anchored at its bottom
  const L = look || CANON_LOOK, k = 1 / MM_PER_UNIT, V = (a) => new THREE.Vector3(a[0] * k, a[1] * k, a[2] * k), M = podeMats(L, k, 1.42);
  const BOTTOM = 0.86; // the physics ball's centre sits this far above his bottom when he stands
  const torso = new THREE.Group();
  const facing = new THREE.Group(); torso.add(facing); // he turns a little toward where he's going
  const inner = new THREE.Group(); inner.position.y = -BOTTOM; facing.add(inner);
  // jelly rides on 'inner', which is anchored at his bottom, so he squashes onto the floor, not into it
  const jelly = makeJelly({ k: 140, c: 3.6, squash: 0.03, sway: 0.024, max: 0.45 });
  const hJelly = [makeJelly({ k: 220, c: 5, squash: 0.02, sway: 0.01 }), makeJelly({ k: 230, c: 5, squash: 0.02, sway: 0.01 })];
  parts.jelly = jelly;
  inner.add(piece(L, 'torso', k, M));
  const eyes = L.eyes.map((e) => { const o = eyeObject(e, k, M); inner.add(o.base); return o; });
  for (const part of L.skin.extras) inner.add(partObject(part, k, toon(new THREE.Color(part.color || '#57943d'))));
  scene.add(torso); parts.torso = torso;
  const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
  const skins = []; // the bending pieces: they follow their bones
  // ---- his legs: one sculpted piece each, bending between the two physics parts (haunch and foot) ----
  // each sits where it does on the shared shape when he stands at rest (thigh ball at 0.48 up, 0.3 out; shin at 0.16 up, 0.32 out)
  const rest = { thigh: [0.3, 0.48], shin: [0.32, 0.16] };
  for (const [n, sd, s] of [['leg_l', 'L', -1], ['leg_r', 'R', 1]]) {
    const th = new THREE.Group(), sh = new THREE.Group(), wob = new THREE.Group(), leg = L.legs.find((q) => (q.part.at[0] < 0 ? -1 : 1) === s);
    th.position.set(s * rest.thigh[0], rest.thigh[1], 0); sh.position.set(s * rest.shin[0], rest.shin[1], 0);
    if (leg) wob.position.copy(V(leg.part.at)).sub(th.position); th.add(wob);
    for (const g of [th, sh]) { g.userData.z = 0; g.userData.side = s; scene.add(g); }
    parts['thigh' + sd] = th; parts['shin' + sd] = sh;
    const g = piece(L, n, k, M, { rig: { weights: (x, y) => { const w = smooth((y - 14) / 34); return [[0, w], [1, 1 - w]]; } } });
    sceneIn.add(g); bindPiece(g, [wob, sh]); skins.push(g);
  }
  // ---- his arms: one sculpted piece each, bending at the elbow and the wrist ----
  const tmp = { x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3(), m: new THREE.Matrix4() };
  function bone(o, from, to) {
    o.position.copy(from).add(to).multiplyScalar(0.5);
    tmp.y.copy(to).sub(from); const len = tmp.y.length(); tmp.y.multiplyScalar(1 / Math.max(1e-5, len));
    tmp.x.set(0, 0, 1).cross(tmp.y); if (tmp.x.lengthSq() < 1e-4) tmp.x.set(1, 0, 0); tmp.x.normalize(); tmp.z.copy(tmp.x).cross(tmp.y);
    o.quaternion.setFromRotationMatrix(tmp.m.makeBasis(tmp.x, tmp.y, tmp.z)); o.scale.set(1, Math.max(0.01, len), 1);
  }
  const handTurn = (hand, elbow) => Math.atan2(hand.y - elbow.y, hand.x - elbow.x) + Math.PI / 2;
  const arm = (s) => {
    const A = L.arms.find((a) => (a.shoulder[0] < 0 ? -1 : 1) === s) || { shoulder: [s * 92, 196, 22], hand: [s * 88, 112, 98] };
    const S = A.shoulder, H = A.hand, E = A.elbow || S.map((v, i) => (v + H[i]) / 2), upper = new THREE.Group(), lower = new THREE.Group(), hand = new THREE.Group();
    bone(upper, V(S), V(E)); bone(lower, V(E), V(H)); hand.position.copy(V(H)); hand.rotation.z = handTurn(V(H), V(E)); scene.add(upper, lower, hand);
    const dir = (a, b) => { const d = b.map((v, i) => v - a[i]), l = Math.hypot(...d) || 1; return d.map((v) => v / l); }, u = dir(S, E), f = dir(E, H), m = dir([0, 0, 0], u.map((v, i) => v + f[i])), dot = (d, o, x, y, z) => d[0] * (x - o[0]) + d[1] * (y - o[1]) + d[2] * (z - o[2]);
    const g = piece(L, s < 0 ? 'arm_l' : 'arm_r', k, M, { rig: { weights: (x, y, z) => { const low = smooth(dot(m, E, x, y, z) / 36 + 0.5), h = smooth((dot(f, H, x, y, z) + 14) / 16); return [[0, 1 - low], [1, low * (1 - h)], [2, low * h]]; } } });
    sceneIn.add(g); bindPiece(g, [upper, lower, hand]); skins.push(g);
    return { s, upper, lower, hand, sh: [S[0] * k, S[1] * k - BOTTOM, S[2] * k], hd: [H[0] * k, H[1] * k - BOTTOM, H[2] * k], bow: A.elbow ? new THREE.Vector3(...E.map((v, i) => v - (S[i] + H[i]) / 2)).length() * k : 0.1 };
  };
  parts.armList = [arm(-1), arm(1)];
  parts.arms = new THREE.Group(); // kept so older code that moves "arms" has something to move
  scene.add(parts.arms);

  // put the drawn pode where the physics pode is
  let lastT = null;
  // flying: in space and on the planets he's steered directly (no physics easing it), so his wobble is kept gentle and his
  // haunches don't wobble on their own (they'd stretch away from his body)
  parts.update = (P, angleOf, facingDir = 1, dtIn, flying = false) => {
    const now = performance.now() / 1000, dt = dtIn ?? (lastT === null ? 0 : Math.min(0.05, now - lastT)); lastT = now;
    const a = angleOf(P.torso);
    jelly.step(dt, P.torso.position.x, P.torso.position.y, flying ? 0.12 : 1);
    jelly.apply(inner, 1); // anchored at his bottom, so he squashes onto the floor
    // straining under a held guy: a nervous little shake
    if (P.held) inner.rotation.z += Math.sin(now * 38) * 0.025;
    torso.position.set(P.torso.position.x, P.torso.position.y, 0);
    torso.rotation.set(0, 0, a);
    facing.rotation.y += ((facingDir * 0.1) - facing.rotation.y) * 0.08;
    for (const e of eyes) e.gaze.rotation.y += ((facingDir * 0.3) - e.gaze.rotation.y) * 0.08;
    // the physics legs share one plane; drawn, they sit out to pode's left and right like his haunches
    const ca0 = Math.cos(a), sa0 = Math.sin(a);
    for (const k of ['thighL', 'thighR', 'shinL', 'shinR']) {
      const b = P[k], side = parts[k].userData.side, off = k.startsWith('thigh') ? 0.3 : 0.32;
      parts[k].position.set(b.position.x + side * off * ca0, b.position.y + side * off * sa0, parts[k].userData.z);
      parts[k].rotation.set(0, 0, angleOf(b));
      if (k.startsWith('thigh')) { const hj = hJelly[side < 0 ? 0 : 1]; hj.step(dt, b.position.x, b.position.y, flying ? 0 : 1); if (parts[k].children[0]) hj.apply(parts[k].children[0], 1); }
    }
    // hands follow the physics arms; shoulders ride on the body
    const ha = angleOf(P.arms), c = Math.cos(ha), sn = Math.sin(ha);
    const hx = P.arms.position.x + 0.27 * sn, hy = P.arms.position.y - 0.27 * c; // the hand point, 0.27 down the arm
    const ca = Math.cos(a), sa = Math.sin(a);
    for (const A of parts.armList) {
      const [sx, sy, sz] = A.sh; // shoulder in body coords, from his shape
      const shoulder = new THREE.Vector3(P.torso.position.x + sx * ca - sy * sa, P.torso.position.y + sx * sa + sy * ca, sz);
      // the two hands sit side by side across the arm direction
      const hand = new THREE.Vector3(hx + A.hd[0] * ca, hy + A.hd[0] * sa, A.hd[2]); // each hand stays on its own side of his body, where his shape rests it
      // elbow bows outward, away from the body's middle
      const mid = shoulder.clone().add(hand).multiplyScalar(0.5);
      const out = new THREE.Vector3(mid.x - P.torso.position.x, mid.y - P.torso.position.y, 0);
      if (out.lengthSq() < 1e-4) out.set(A.s, 0, 0);
      out.normalize();
      const elbow = mid.clone().addScaledVector(out, A.bow); elbow.z = (shoulder.z + hand.z) / 2 - 0.02;
      bone(A.upper, shoulder, elbow); bone(A.lower, elbow, hand);
      A.hand.position.copy(hand);
      A.hand.rotation.set(0, 0, handTurn(hand, elbow));
    }
  };
  // a spin trick: turn every piece of pode around the vertical axis through his body
  const yq = new THREE.Quaternion(), yAxis = new THREE.Vector3(0, 1, 0);
  parts.setTwist = (theta, cx, cy) => {
    if (!theta) return;
    const c = Math.cos(theta), s = Math.sin(theta);
    yq.setFromAxisAngle(yAxis, theta);
    for (const o of rig) {
      const dx = o.position.x - cx, dz = o.position.z;
      o.position.x = cx + dx * c + dz * s;
      o.position.z = -dx * s + dz * c;
      o.quaternion.premultiply(yq);
    }
  };
  parts.setVisible = (on) => { torso.visible = on; for (const g of skins) g.visible = on; };
  parts.dispose = () => {
    for (const k of ['torso', 'thighL', 'thighR', 'shinL', 'shinR', 'arms']) scene.remove(parts[k]);
    for (const A of parts.armList) scene.remove(A.upper, A.lower, A.hand);
    for (const g of skins) { sceneIn.remove(g); g.traverse((o) => { o.geometry?.dispose?.(); o.skeleton?.dispose?.(); }); }
  };
  return parts;
}

// jelly: a springy squash and wobble on top of the physics, so bodies jiggle like pudding.
// fed with how fast the body's speed changes; kick() adds a hit (a landing, a slam, a bite)
export function makeJelly({ k = 170, c = 5.5, squash = 0.016, sway = 0.012, max = 0.42 } = {}) {
  const j = { s: 0, vs: 0, r: 0, vr: 0, px: null, py: null, vx: 0, vy: 0 };
  j.kick = (amt, side = 0) => { j.vs -= amt; j.vr += side * amt * 0.6; };
  // gain: how much of the body's own speeding up feeds the wobble (1 = all of it, 0 = it only settles back)
  j.step = (dt, x, y, gain = 1) => {
    if (dt <= 0) return;
    if (j.px === null) { j.px = x; j.py = y; }
    const vx = (x - j.px) / dt, vy = (y - j.py) / dt;
    const ax = gain * Math.max(-80, Math.min(80, (vx - j.vx) / dt)), ay = gain * Math.max(-80, Math.min(80, (vy - j.vy) / dt));
    j.px = x; j.py = y; j.vx = vx; j.vy = vy;
    // a few small steps keep the spring steady even when frames are slow
    const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n;
    for (let i = 0; i < n; i++) {
      j.vs += (-k * j.s - c * j.vs + ay * squash * k * 0.06) * h; j.s += j.vs * h;
      j.vr += (-k * 0.8 * j.r - c * j.vr - ax * sway * k * 0.06) * h; j.r += j.vr * h;
    }
    j.s = Math.max(-max, Math.min(max, j.s)); j.r = Math.max(-0.5, Math.min(0.5, j.r));
  };
  // stretch up when s > 0, squash wide when s < 0, keeping the volume about the same
  j.apply = (obj, base = 1) => {
    const sy = 1 + j.s, sxz = 1 / Math.sqrt(Math.max(0.3, sy));
    obj.scale.set(base * sxz, base * sy, base * sxz);
    obj.rotation.z = j.r;
  };
  return j;
}
