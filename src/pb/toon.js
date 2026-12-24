// pode powerbomb: the drawn look. cartoon shading, black ink outlines, and pode built to match his art.
import * as THREE from 'three';
import { bodyGeometry, partObject, spotDiscs, CANON_LOOK } from '../podelook.js';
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

// round brown spots laid onto a mesh's surface, like the ones drawn on pode
const spotMat = toon(0x5b3a17, { polygonOffset: true, polygonOffsetFactor: -2 });
const spotGeo = new THREE.CircleGeometry(1, 18);
export function buildPodeToon(sceneIn, look) {
  // every top-level piece of pode is recorded, so a spin trick can turn all of him at once
  const rig = [];
  const scene = { add: (...objs) => { for (const o of objs) { rig.push(o); sceneIn.add(o); } }, remove: (...o) => sceneIn.remove(...o) };
  // the same greens as his shape (and his room)
  const skin = toon(new THREE.Color((look || CANON_LOOK).color));
  const green = skin;
  const parts = {};
  const W = 0.026;

  // ---- pode, from his shared shape (api/_podeshape.js): the same pode as his room and his robopode CAD model ----
  // the shape is in millimetres with the floor at 0; here 1 unit = 250 mm, and his body is anchored at its bottom
  const L = look || CANON_LOOK, k = 1 / MM_PER_UNIT, V = (a) => new THREE.Vector3(a[0] * k, a[1] * k, a[2] * k);
  const BOTTOM = 0.86; // the physics ball's centre sits this far above his bottom when he stands
  const torso = new THREE.Group();
  const inner = new THREE.Group(); inner.position.y = -BOTTOM; torso.add(inner);
  // jelly rides on 'inner', which is anchored at his bottom, so he squashes onto the floor, not into it
  const jelly = makeJelly({ k: 140, c: 3.6, squash: 0.03, sway: 0.024, max: 0.45 });
  const hJelly = [makeJelly({ k: 220, c: 5, squash: 0.02, sway: 0.01 }), makeJelly({ k: 230, c: 5, squash: 0.02, sway: 0.01 })];
  parts.jelly = jelly;
  const body = new THREE.Mesh(bodyGeometry(L.body, k), skin); body.castShadow = true; inner.add(body);
  const spotsOn = (mesh, list) => { for (const d of list) { const m = new THREE.Mesh(spotGeo, spotMat); m.position.copy(d.position).addScaledVector(d.normal, 0.004); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.normal); m.scale.set(d.radius, d.radius * 0.92, 1); m.userData.noInk = true; mesh.add(m); } };
  const discs = spotDiscs(L, k);
  const facing = new THREE.Group(); inner.add(facing); // the face turns a little toward where pode is going
  for (const b of L.bumps) { const bump = new THREE.Mesh(new THREE.SphereGeometry(b.r * k, 24, 18), green); bump.position.copy(V(b.at)); bump.castShadow = true; inner.add(bump); }
  for (const e of L.eyes) {
    const r = e.r * k, fwd = new THREE.Vector3(...e.fwd).normalize(), c = V(e.at);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 20), toon(new THREE.Color(e.color || '#ffd81c'))); eye.position.copy(c); facing.add(eye);
    const pr = e.pupil ? (e.pupil.size[0] / 2) * k : r * 0.34;
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(pr, 16, 12), new THREE.MeshBasicMaterial({ color: 0x050505 })); pupil.position.copy(c).addScaledVector(fwd, r * 0.93); pupil.lookAt(pupil.position.clone().add(fwd)); pupil.scale.set(1, 1, 0.4); pupil.userData.noInk = true; facing.add(pupil);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(pr * 0.3, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff })); shine.position.copy(pupil.position).add(new THREE.Vector3(pr * 0.5, pr * 0.5, r * 0.06)); shine.userData.noInk = true; facing.add(shine);
  }
  for (const ln of L.lines) { const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ln.path.map(V)), ln.path.length * 4, ln.r * k, 6), new THREE.MeshBasicMaterial({ color: 0x0c0c0c })); m.userData.noInk = true; facing.add(m); }
  for (const n of L.nostrils) { const m = new THREE.Mesh(new THREE.SphereGeometry(n.r * k, 8, 6), new THREE.MeshBasicMaterial({ color: 0x14200c })); m.position.copy(V(n.at)); m.userData.noInk = true; facing.add(m); }
  for (const part of L.extras) { const o = partObject(part, k, toon(new THREE.Color(part.color || '#57943d'))); inner.add(o); }
  // spots on the body (and the haunches get the ones that sit on them)
  const onHaunch = (d) => L.legs.some(({ part }) => Math.abs(d.position.x / k - part.at[0]) < part.size[0] / 2 && Math.abs(d.position.y / k - part.at[1]) < part.size[1] / 2 && Math.abs(d.position.z / k - part.at[2]) < part.size[2] / 2 + 5);
  spotsOn(body, discs.filter((d) => !onHaunch(d)));
  ink(torso, W);
  scene.add(torso); parts.torso = torso;
  // ---- big haunches and splayed toes, riding on the physics legs ----
  // each sits where it does on the shared shape when he stands at rest (thigh ball at 0.48 up, 0.3 out; shin at 0.16 up, 0.32 out)
  const rest = { thigh: [0.3, 0.48], shin: [0.32, 0.16] };
  for (const [key, s] of [['thighL', -1], ['thighR', 1]]) {
    const g = new THREE.Group();
    const leg = L.legs.find((q) => (q.part.at[0] < 0 ? -1 : 1) === s);
    if (leg) {
      const h = partObject(leg.part, k, skin); h.position.sub(new THREE.Vector3(s * rest.thigh[0], rest.thigh[1], 0)); h.castShadow = true; g.add(h);
      spotsOn(h, discs.filter(onHaunch).filter((d) => (d.position.x < 0 ? -1 : 1) === s).map((d) => ({ ...d, position: d.position.clone().sub(V(leg.part.at)) })));
    }
    ink(g, W); g.userData.z = 0; g.userData.side = s; scene.add(g); parts[key] = g;
  }
  for (const [key, s] of [['shinL', -1], ['shinR', 1]]) {
    const g = new THREE.Group();
    for (const { part } of L.toes.filter((q) => (q.part.at[0] < 0 ? -1 : 1) === s)) { const t = partObject(part, k, green); t.position.sub(new THREE.Vector3(s * rest.shin[0], rest.shin[1], 0)); t.castShadow = true; g.add(t); }
    ink(g, W * 0.8); g.userData.z = 0; g.userData.side = s; scene.add(g); parts[key] = g;
  }
  // ---- his arms: from the same shoulders as his shape, the same thickness, his three fingers on each hand ----
  const armOf = (s) => L.arms.find((a) => (a.shoulder[0] < 0 ? -1 : 1) === s);
  const arm = (s) => {
    const A = armOf(s), r = (A ? A.r : 17) * k;
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.95, 1, 14, 1, true), green);
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.95, r * 0.9, 1, 14, 1, true), green);
    const elbowBall = new THREE.Mesh(new THREE.SphereGeometry(r * 0.98, 14, 10), green);
    const hand = new THREE.Group();
    const palm = new THREE.Mesh(new THREE.SphereGeometry(r * 1.05, 14, 10), green); palm.scale.set(1, 0.85, 0.8); hand.add(palm);
    for (const f of L.fingers.filter((q) => (q.from[0] < 0 ? -1 : 1) === s)) {
      const d = V(f.to).sub(V(f.from)), len = d.length();
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(f.r * k, Math.max(0.001, len), 4, 6), green);
      m.position.copy(d).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); hand.add(m);
    }
    for (const m of [upper, lower, palm, elbowBall]) m.castShadow = true;
    ink(upper, W * 0.8); ink(lower, W * 0.8); ink(hand, W * 0.7); ink(elbowBall, W * 0.8);
    scene.add(upper, lower, hand, elbowBall);
    // shoulder and resting hand, in his body's own coordinates (relative to the physics ball's centre)
    const sh = A ? [A.shoulder[0] * k, A.shoulder[1] * k - BOTTOM, A.shoulder[2] * k] : [0.43 * s, 0.06, 0.18];
    const hd = A ? [A.hand[0] * k, A.hand[1] * k - BOTTOM, A.hand[2] * k] : [0.2 * s, -0.27, 0.46];
    return { s, upper, lower, hand, elbowBall, sh, hd };
  };
  parts.armList = [arm(-1), arm(1)];
  parts.arms = new THREE.Group(); // kept so older code that moves "arms" has something to move
  scene.add(parts.arms);

  const tmp = { a: new THREE.Vector3(), b: new THREE.Vector3(), m: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), q: new THREE.Quaternion() };
  function bone(mesh, from, to) {
    tmp.m.copy(from).add(to).multiplyScalar(0.5);
    const len = from.distanceTo(to);
    mesh.position.copy(tmp.m);
    tmp.a.copy(to).sub(from).normalize();
    mesh.quaternion.setFromUnitVectors(tmp.up, tmp.a);
    mesh.scale.set(1, Math.max(0.01, len), 1);
  }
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
    facing.rotation.y += ((facingDir * 0.18) - facing.rotation.y) * 0.08;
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
      const elbow = mid.clone().addScaledVector(out, 0.1); elbow.z = (shoulder.z + hand.z) / 2 + 0.05;
      bone(A.upper, shoulder, elbow); bone(A.lower, elbow, hand); A.elbowBall.position.copy(elbow);
      A.hand.position.copy(hand);
      A.hand.rotation.set(0, 0, Math.atan2(hand.y - elbow.y, hand.x - elbow.x) + Math.PI / 2);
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
  parts.dispose = () => {
    for (const k of ['torso', 'thighL', 'thighR', 'shinL', 'shinR', 'arms']) scene.remove(parts[k]);
    for (const A of parts.armList) scene.remove(A.upper, A.lower, A.hand, A.elbowBall);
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
