// pode powerbomb: the drawn look. cartoon shading, black ink outlines, and pode built to match his art.
import * as THREE from 'three';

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

// pode's skin: speckled green, brown spots on the belly and down his sides
function podeSkin() {
  return canvasTex(1024, 512, (x, w, h) => {
    x.fillStyle = '#4d7f32'; x.fillRect(0, 0, w, h);
    const r = rnd(4242);
    for (let i = 0; i < 2600; i++) { x.fillStyle = r() < 0.6 ? 'rgba(38,70,24,0.35)' : 'rgba(140,175,80,0.28)'; x.fillRect(r() * w, r() * h, 2 + r() * 2, 2 + r() * 2); }
    // spots: mostly on the front (u around 0.25 is the front of a three.js sphere) and lower half
    const spot = (u, v, rad) => { x.fillStyle = '#5a3a14'; x.beginPath(); x.ellipse(u * w, v * h, rad, rad * 0.95, 0, 0, 7); x.fill(); x.fillStyle = 'rgba(30,18,6,0.35)'; x.beginPath(); x.ellipse(u * w + rad * 0.2, v * h + rad * 0.25, rad * 0.55, rad * 0.5, 0, 0, 7); x.fill(); };
    void spot; // the spots are placed on his surface in 3D instead (see addSpots)
  });
}

// the pear-shaped pode body: one blob for head and belly, widest at the bottom, a little flat on top
function podeBodyGeometry() {
  const g = new THREE.SphereGeometry(0.46, 48, 36);
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const y = v.y / 0.46;
    const belly = 1 + 0.2 * Math.max(0, Math.min(1, (0.25 - y) / 1.0)); // widen below the middle
    const top = y > 0.55 ? 1 - (y - 0.55) * 0.25 : 1;
    v.x *= 1.12 * belly; v.z *= 0.98 * belly;
    v.y = v.y * 1.02 * top - 0.02 * (1 - y * y);
    if (y > 0.4) v.x *= 1 + (y - 0.4) * 0.12; // a broad head
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

// round brown spots laid onto a mesh's surface, like the ones drawn on pode
const spotMat = toon(0x5b3a17, { polygonOffset: true, polygonOffsetFactor: -2 });
const spotGeo = new THREE.CircleGeometry(1, 18);
function addSpots(mesh, count, pick, seed, size = [0.022, 0.042]) {
  const r = rnd(seed), ray = new THREE.Raycaster(), placed = [];
  mesh.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(mesh.matrixWorld).invert();
  let tries = 0;
  while (placed.length < count && tries++ < count * 30) {
    const dir = pick(r); // a direction from the middle of the mesh
    const origin = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld).addScaledVector(dir, 3);
    ray.set(origin, dir.clone().negate());
    const hit = ray.intersectObject(mesh, false)[0];
    if (!hit) continue;
    const rad = size[0] + r() * (size[1] - size[0]);
    const local = hit.point.clone().applyMatrix4(inv);
    if (placed.some((q) => q.p.distanceTo(local) < (q.r + rad) * 1.25)) continue;
    const n = hit.face.normal.clone();
    const d = new THREE.Mesh(spotGeo, spotMat);
    d.position.copy(local).addScaledVector(n, 0.003);
    d.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    d.scale.set(rad, rad * (0.85 + r() * 0.2), 1);
    d.userData.noInk = true;
    mesh.add(d);
    placed.push({ p: local, r: rad });
  }
}

export function buildPodeToon(sceneIn) {
  // every top-level piece of pode is recorded, so a spin trick can turn all of him at once
  const rig = [];
  const scene = { add: (...objs) => { for (const o of objs) { rig.push(o); sceneIn.add(o); } }, remove: (...o) => sceneIn.remove(...o) };
  const skinTex = podeSkin();
  const skin = toon(0xffffff, { map: skinTex });
  const green = toon(0x4d7f32);
  const parts = {};
  const W = 0.026;

  // ---- body, eyes and face ----
  const torso = new THREE.Group();
  const inner = new THREE.Group(); inner.scale.setScalar(1.1); inner.position.y = -0.04; torso.add(inner);
  // jelly rides on 'inner'; it's anchored at his bottom so he squashes onto the floor, not into it
  const jelly = makeJelly({ k: 140, c: 3.6, squash: 0.03, sway: 0.024, max: 0.45 });
  const hJelly = [makeJelly({ k: 220, c: 5, squash: 0.02, sway: 0.01 }), makeJelly({ k: 230, c: 5, squash: 0.02, sway: 0.01 })];
  parts.jelly = jelly; // drawn a bit bigger and lower than his physics ball
  const body = new THREE.Mesh(podeBodyGeometry(), skin); body.castShadow = true; inner.add(body);
  // spots: thick on the belly, thinner up his sides, none on his face
  addSpots(body, 44, (r) => new THREE.Vector3((r() * 2 - 1) * 0.9, -0.85 + r() * 0.95, 0.35 + r() * 0.65).normalize(), 77);
  addSpots(body, 18, (r) => { const a = (r() * 2 - 1) * 2.2; return new THREE.Vector3(Math.sin(a) * 1.2, -0.6 + r() * 1.1, Math.cos(a) * 0.4 - 0.2).normalize(); }, 91, [0.018, 0.034]);
  const facing = new THREE.Group(); inner.add(facing); // the face turns a little toward where pode is going
  for (const s of [-1, 1]) {
    const bump = new THREE.Mesh(new THREE.SphereGeometry(0.155, 24, 18), green); bump.position.set(s * 0.215, 0.37, 0.12); bump.scale.set(1, 0.85, 1); bump.castShadow = true; inner.add(bump);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.122, 28, 20), toon(0xf4d21a)); eye.position.set(s * 0.215, 0.39, 0.215); eye.scale.set(1, 1, 0.75); facing.add(eye);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.024, 10, 40), toon(0x0c0c0c)); ring.position.set(s * 0.215, 0.39, 0.3); ring.userData.noInk = true; facing.add(ring);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), new THREE.MeshBasicMaterial({ color: 0x050505 })); pupil.position.set(s * 0.2, 0.395, 0.31); pupil.scale.set(1, 1, 0.5); pupil.userData.noInk = true; facing.add(pupil);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff })); shine.position.set(s * 0.2 + 0.022, 0.415, 0.335); shine.userData.noInk = true; facing.add(shine);
    const nos = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.03, 4, 6), new THREE.MeshBasicMaterial({ color: 0x14200c })); nos.position.set(s * 0.05, 0.25, 0.43); nos.rotation.z = Math.PI / 2 + s * 0.4; nos.userData.noInk = true; facing.add(nos);
  }
  // the wide smile, sitting on the body's surface, curling up at the corners
  {
    const ray = new THREE.Raycaster(); const pts = [];
    body.updateMatrixWorld(true);
    for (let i = 0; i <= 16; i++) {
      const t = i / 16 * 2 - 1;
      const x = t * 0.3, y = 0.13 - 0.05 * (1 - t * t) + 0.06 * Math.pow(Math.abs(t), 5);
      ray.set(new THREE.Vector3(x, y, 2), new THREE.Vector3(0, 0, -1));
      const hit = ray.intersectObject(body)[0];
      pts.push(new THREE.Vector3(x, y, hit ? hit.point.z + 0.006 : 0.4));
    }
    const smile = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.013, 6, false), new THREE.MeshBasicMaterial({ color: 0x0c0c0c }));
    smile.userData.noInk = true; facing.add(smile);
    // little creases at the corners of the mouth
    for (const s of [-1, 1]) {
      const c = new THREE.Mesh(new THREE.CapsuleGeometry(0.008, 0.05, 4, 6), new THREE.MeshBasicMaterial({ color: 0x0c0c0c }));
      const end = pts[s < 0 ? 0 : 16]; c.position.set(end.x + s * 0.012, end.y + 0.02, end.z - 0.01); c.rotation.z = s * 0.5; c.userData.noInk = true; facing.add(c);
    }
  }
  ink(torso, W);
  scene.add(torso); parts.torso = torso;

  // ---- big haunches and splayed feet ----
  for (const [k, z, s] of [['thighL', 0.08, -1], ['thighR', 0.08, 1]]) {
    const g = new THREE.Group();
    const haunch = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 18), skin); haunch.scale.set(0.95, 1.1, 1); haunch.position.y = -0.02; haunch.castShadow = true; g.add(haunch);
    addSpots(haunch, 6, (r) => new THREE.Vector3((r() * 2 - 1), (r() * 2 - 1) * 0.6, 0.6 + r() * 0.4).normalize(), 31 + s * 7, [0.02, 0.032]);
    ink(g, W); g.userData.z = z; g.userData.side = s; scene.add(g); parts[k] = g;
  }
  for (const [k, z, s] of [['shinL', 0.1, -1], ['shinR', 0.1, 1]]) {
    const g = new THREE.Group();
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.12, 8, 14), green); shin.position.y = 0.04; shin.castShadow = true; g.add(shin);
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 12), green); foot.scale.set(1.25, 0.32, 0.9); foot.position.set(0, -0.11, 0.02); foot.castShadow = true; g.add(foot);
    for (let i = -1; i <= 1; i++) {
      for (const dir of [-1, 1]) {
        const toe = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.07, 4, 8), green);
        toe.position.set(dir * (0.2 + Math.abs(i) * 0.01), -0.125, 0.02 + i * 0.06); toe.rotation.z = Math.PI / 2; toe.rotation.y = i * 0.45 * dir;
        g.add(toe);
        const tip = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), green); tip.position.set(dir * 0.25, -0.125, 0.02 + i * 0.08); g.add(tip);
      }
    }
    ink(g, W * 0.8); g.userData.z = z; g.userData.side = s; scene.add(g); parts[k] = g;
  }

  // ---- stubby arms that wrap down onto his belly; drawn from the shoulders to wherever his hands are ----
  const arm = (s) => {
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.058, 1, 14, 1, true), green);
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.052, 1, 14, 1, true), green);
    const elbowBall = new THREE.Mesh(new THREE.SphereGeometry(0.061, 14, 10), green);
    const hand = new THREE.Group();
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 10), green); palm.scale.set(1, 0.8, 0.7); hand.add(palm);
    for (let i = -1; i <= 1; i++) { const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.05, 4, 6), green); f.position.set(i * 0.035, -0.06, 0.01); f.rotation.z = i * 0.35; hand.add(f); }
    for (const m of [upper, lower, palm, elbowBall]) m.castShadow = true;
    ink(upper, W * 0.8); ink(lower, W * 0.8); ink(hand, W * 0.7); ink(elbowBall, W * 0.8);
    scene.add(upper, lower, hand, elbowBall);
    return { s, upper, lower, hand, elbowBall };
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
  parts.update = (P, angleOf, facingDir = 1, dtIn) => {
    const now = performance.now() / 1000, dt = dtIn ?? (lastT === null ? 0 : Math.min(0.05, now - lastT)); lastT = now;
    const a = angleOf(P.torso);
    jelly.step(dt, P.torso.position.x, P.torso.position.y);
    jelly.apply(inner, 1.1);
    inner.position.y = -0.04 - 0.46 * 1.1 * (1 - inner.scale.y / 1.1); // keep his bottom where it was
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
      if (k.startsWith('thigh')) { const hj = hJelly[side < 0 ? 0 : 1]; hj.step(dt, b.position.x, b.position.y); hj.apply(parts[k].children[0], 1); parts[k].children[0].scale.x *= 0.95; parts[k].children[0].scale.y *= 1.1; }
    }
    // hands follow the physics arms; shoulders ride on the body
    const ha = angleOf(P.arms), c = Math.cos(ha), sn = Math.sin(ha);
    const hx = P.arms.position.x + 0.27 * sn, hy = P.arms.position.y - 0.27 * c; // the hand point, 0.27 down the arm
    const ca = Math.cos(a), sa = Math.sin(a);
    for (const A of parts.armList) {
      const sx = 0.43 * A.s, sy = 0.06; // shoulder in body coords
      const shoulder = new THREE.Vector3(P.torso.position.x + sx * ca - sy * sa, P.torso.position.y + sx * sa + sy * ca, 0.18);
      // the two hands sit side by side across the arm direction
      const hand = new THREE.Vector3(hx + A.s * 0.2 * ca, hy + A.s * 0.2 * sa, 0.46); // each hand stays on its own side of his body
      // elbow bows outward, away from the body's middle
      const mid = shoulder.clone().add(hand).multiplyScalar(0.5);
      const out = new THREE.Vector3(mid.x - P.torso.position.x, mid.y - P.torso.position.y, 0);
      if (out.lengthSq() < 1e-4) out.set(A.s, 0, 0);
      out.normalize();
      const elbow = mid.clone().addScaledVector(out, 0.15); elbow.z = 0.4;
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
  j.step = (dt, x, y) => {
    if (dt <= 0) return;
    if (j.px === null) { j.px = x; j.py = y; }
    const vx = (x - j.px) / dt, vy = (y - j.py) / dt;
    const ax = Math.max(-80, Math.min(80, (vx - j.vx) / dt)), ay = Math.max(-80, Math.min(80, (vy - j.vy) / dt));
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
