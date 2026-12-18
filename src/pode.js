import * as THREE from 'three';
import { toon, addOutline, starTexture, glowTexture } from './materials.js';
import { mulberry32, damp, clamp, angleDiff, lerp } from './util.js';

export const PALETTE = {
  green: 0x57943d,
  spot: 0x5b3d1e,
  eye: 0xffd81c,
  aura: 0xf0b81e,
  pupil: 0x111111,
  mouth: 0x4a2516,
  tongue: 0xe8737f,
};

// eye index 0 = viewer's left when pode faces the camera
const EXPRESSIONS = {
  neutral: { lidU: [0.6, 0.6], lidL: [0.92, 0.92], mouth: 0, scratch: 0, aura: 1, hover: 0 }, // heavy-lidded: calm, unimpressed
  happy: { lidU: [0.6, 0.6], lidL: [0.62, 0.62], mouth: 1, scratch: 0, aura: 1.3, hover: 0 },
  confused: { lidU: [0.52, 1], lidL: [0.82, 1], mouth: 0, scratch: 1, aura: 1, hover: 0 },
  sleepy: { lidU: [0.4, 0.4], lidL: [1, 1], mouth: 0, scratch: 0, aura: 0.75, hover: 0 },
  asleep: { lidU: [0.06, 0.06], lidL: [1, 1], mouth: 0, scratch: 0, aura: 0.6, hover: 0 },
  surprised: { lidU: [1, 1], lidL: [1, 1], mouth: 0.45, scratch: 0, aura: 1.4, hover: 0 },
  powered_up: { lidU: [1, 1], lidL: [1, 1], mouth: 0, scratch: 0, aura: 2.8, hover: 1 },
};
export const EXPRESSION_NAMES = Object.keys(EXPRESSIONS);

const UP = new THREE.Vector3(0, 1, 0);

function limb(a, b, r, mat) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.001, len), 6, 12), mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(UP, dir.normalize());
  return m;
}

export class Pode {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'pode';
    this.pivot = new THREE.Group(); // squash / stretch / hover
    this.root.add(this.pivot);
    this.ray = new THREE.Raycaster();
    this.mat = {
      green: toon(PALETTE.green),
      lid: toon(PALETTE.green, { side: THREE.DoubleSide }),
      spot: toon(PALETTE.spot, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      eye: toon(PALETTE.eye),
      pupil: new THREE.MeshBasicMaterial({ color: PALETTE.pupil }),
      line: new THREE.MeshBasicMaterial({ color: 0x15110c }),
      mouth: toon(PALETTE.mouth),
      tongue: toon(PALETTE.tongue),
    };

    // animation state
    this.s = {
      lidU: [1, 1], lidL: [1, 1], mouth: 0, scratch: 0, aura: 1, hover: 0,
      hold: 0, wave: 0, squash: 0, jump: 0,
    };
    this.target = { ...EXPRESSIONS.neutral, hold: 0, wave: 0 };
    this.expression = 'neutral';
    this.blinkT = 2;
    this.blink = 1;
    this.hopPhase = 0;
    this.walking = false;
    this.lookTarget = null; // THREE.Vector3 in world space, or null
    this.watchTarget = null; // where his eyes drift when nothing else has his attention (usually you)
    this.noBlink = false; // stares don't blink
    this.idleGaze = new THREE.Vector2();
    this.idleGazeT = 0;
    this.yaw = 0;
    this.sleepBreath = 0;
    this.jiggleT = 0;

    this._build();
  }

  /* ------------------------------------------------------------------ build */

  _hit(origin, dir, targets) {
    this.ray.set(origin, dir.clone().normalize());
    const h = this.ray.intersectObjects(targets, false)[0];
    if (!h) return null;
    const n = h.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(h.object.matrixWorld)).normalize();
    return { point: h.point.clone(), normal: n, object: h.object };
  }
  _front(x, y, targets = [this.body]) {
    return this._hit(new THREE.Vector3(x, y, 4), new THREE.Vector3(0, 0, -1), targets);
  }
  _radial(theta, y, targets = [this.body]) {
    const o = new THREE.Vector3(Math.sin(theta) * 4, y, Math.cos(theta) * 4);
    return this._hit(o, new THREE.Vector3(0, y, 0).sub(o), targets);
  }

  _build() {
    const P = this.pivot;
    const M = this.mat;

    // chubby pear-shaped body (head and body are one blob)
    const prof = [
      [0, 0], [0.42, 0.015], [0.61, 0.1], [0.7, 0.28], [0.71, 0.48],
      [0.67, 0.66], [0.58, 0.85], [0.47, 0.98], [0.3, 1.06], [0.0, 1.09],
    ].map(([x, y]) => new THREE.Vector3(x, y * 1.1, 0)); // a bit taller than wide, like the sheet
    const pts = new THREE.CatmullRomCurve3(prof).getPoints(48).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
    pts[0].x = 0;
    pts[pts.length - 1].x = 0;
    this.body = new THREE.Mesh(new THREE.LatheGeometry(pts, 64), M.green);
    this.body.scale.set(1, 1, 0.86);
    this.body.castShadow = true;
    P.add(this.body);
    addOutline(this.body, 0.024);

    // legs: big haunches + splayed feet
    this.thighs = [];
    for (const s of [-1, 1]) {
      const thigh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), M.green);
      thigh.scale.set(0.3, 0.25, 0.4);
      thigh.position.set(s * 0.58, 0.21, -0.04);
      thigh.rotation.y = s * 0.35;
      thigh.castShadow = true;
      P.add(thigh);
      addOutline(thigh, 0.02);
      this.thighs.push(thigh);

      const foot = new THREE.Group();
      foot.position.set(s * 0.66, 0.035, 0.3);
      foot.rotation.y = s * 0.55;
      P.add(foot);
      for (let k = -1; k <= 1; k++) {
        const toe = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), M.green);
        toe.scale.set(0.05, 0.035, 0.13);
        toe.position.set(k * 0.075, 0, 0.08);
        toe.rotation.y = k * 0.35;
        toe.castShadow = true;
        foot.add(toe);
        addOutline(toe, 0.014);
      }
    }
    this.root.updateMatrixWorld(true);

    // eyes on bumps on top of the head
    this.eyes = [];
    for (const s of [-1, 1]) {
      const h = this._front(0.28 * s, 1.12);
      const bump = new THREE.Mesh(new THREE.SphereGeometry(0.165, 28, 18), M.green);
      bump.position.copy(h.point).addScaledVector(h.normal, -0.02).add(new THREE.Vector3(0, 0.03, 0));
      bump.castShadow = true;
      P.add(bump);
      addOutline(bump, 0.02);

      const base = new THREE.Group();
      // eyes face forward (slightly apart) and sit in the front of their bumps, like the sheet
      const fwd = new THREE.Vector3(s * 0.22, 0.12, 1).normalize();
      base.position.copy(bump.position).addScaledVector(fwd, 0.085);
      base.lookAt(base.position.clone().add(fwd));
      P.add(base);
      const gaze = new THREE.Group();
      base.add(gaze);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.125, 28, 18), M.eye);
      gaze.add(ball);
      addOutline(ball, 0.016);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 12), M.pupil);
      pupil.scale.z = 0.3;
      pupil.position.z = 0.116;
      gaze.add(pupil);
      const lidU = new THREE.Mesh(new THREE.SphereGeometry(0.136, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), M.lid);
      const lidL = new THREE.Mesh(new THREE.SphereGeometry(0.135, 28, 14, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), M.lid);
      gaze.add(lidU, lidL);
      this.eyes.push({ base, gaze, lidU, lidL });
    }

    // face: smile, chin crease, nostrils
    const curve = (fn, n = 20) => {
      const arr = [];
      for (let i = 0; i <= n; i++) {
        const t = (i / n) * 2 - 1;
        const [x, y] = fn(t);
        const h = this._front(x, y);
        arr.push(h.point.addScaledVector(h.normal, 0.004));
      }
      return new THREE.CatmullRomCurve3(arr);
    };
    const smile = new THREE.Mesh(new THREE.TubeGeometry(curve((t) => [t * 0.41, 0.85 + 0.1 * Math.pow(Math.abs(t), 2.4)]), 40, 0.013, 6), M.line);
    const chin = new THREE.Mesh(new THREE.TubeGeometry(curve((t) => [t * 0.16, 0.745 + 0.025 * t * t], 10), 20, 0.009, 6), M.line);
    P.add(smile, chin);
    for (const s of [-1, 1]) {
      const h = this._front(s * 0.065, 0.99);
      const n = new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 6), M.line);
      n.position.copy(h.point);
      P.add(n);
    }
    // open mouth (happy / surprised)
    {
      const h = this._front(0, 0.82);
      this.mouthOpen = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), M.mouth);
      this.mouthOpen.position.copy(h.point).addScaledVector(h.normal, -0.01);
      this.mouthOpen.lookAt(this.mouthOpen.position.clone().add(h.normal));
      this.mouthOpen.scale.set(0.2, 0.001, 0.05);
      P.add(this.mouthOpen);
      this.mouthPoint = h.point.clone().addScaledVector(h.normal, 0.03);
    }

    // arms resting on the belly. each arm is a group pivoting at the shoulder
    this.arms = [];
    for (const s of [-1, 1]) {
      const sh = this._radial(s * 1.12, 0.7);
      const hd = this._front(s * 0.34, 0.45);
      const shoulder = sh.point.clone().addScaledVector(sh.normal, -0.04);
      const hand = hd.point.clone().addScaledVector(hd.normal, 0.05);
      const g = new THREE.Group();
      g.position.copy(shoulder);
      P.add(g);
      const local = hand.clone().sub(shoulder);
      const upper = limb(new THREE.Vector3(), local, 0.068, M.green);
      upper.castShadow = true;
      g.add(upper);
      addOutline(upper, 0.016);
      const handG = new THREE.Group();
      handG.position.copy(local);
      g.add(handG);
      for (let k = -1; k <= 1; k++) {
        const dir = new THREE.Vector3(-s * 0.35 + k * 0.32, -1, 0.25).normalize();
        const f = limb(new THREE.Vector3(), dir.multiplyScalar(0.085), 0.03, M.green);
        handG.add(f);
        addOutline(f, 0.012);
      }
      const grip = new THREE.Group(); // where held things go
      handG.add(grip);
      this.arms.push({ group: g, hand: handG, grip, side: s });
    }

    // spots: seeded so pode always looks like pode
    const rnd = mulberry32(1190777);
    const placed = [];
    const center = new THREE.Vector3(0, 0.6, 0);
    const targets = [this.body, ...this.thighs];
    for (let i = 0; i < 900 && placed.length < 95; i++) {
      const dir = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1);
      if (dir.lengthSq() > 1 || dir.lengthSq() < 0.01) continue;
      dir.normalize();
      const h = this._hit(center.clone().addScaledVector(dir, 4), dir.clone().negate(), targets);
      if (!h) continue;
      const p = h.point;
      if (p.y < 0.07) continue;
      if (p.z > 0.15 && p.y > 0.7 && Math.abs(p.x) < 0.5) continue; // keep the face clean
      if (p.y > 0.98 && Math.abs(Math.abs(p.x) - 0.28) < 0.2 && p.z > 0) continue; // eye bumps
      if (placed.some((q) => q.distanceTo(p) < 0.12)) continue;
      placed.push(p.clone());
      const r = 0.022 + rnd() * 0.032 + (p.z < 0 ? 0.012 : 0); // bigger spots on the back, like the sheet
      const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 14), M.spot);
      disc.position.copy(p).addScaledVector(h.normal, 0.004);
      disc.lookAt(disc.position.clone().add(h.normal));
      disc.scale.set(1, 0.8 + rnd() * 0.35, 1);
      P.add(disc);
    }

    // tongue (child of root so lookAt is clean)
    this.tongue = new THREE.Group();
    this.tongue.position.copy(this.mouthPoint);
    const tg = new THREE.CapsuleGeometry(0.038, 1, 4, 8);
    tg.rotateX(Math.PI / 2);
    tg.translate(0, 0, 0.5);
    this.tongueMesh = new THREE.Mesh(tg, M.tongue);
    this.tongue.add(this.tongueMesh);
    this.tongue.visible = false;
    this.root.add(this.tongue);

    this._buildAura();
  }

  _buildAura() {
    const aura = new THREE.Group();
    aura.position.y = 0.66;
    this.pivot.add(aura);
    this.auraUniforms = [];
    const shell = (sx, sy, sz, power, wobble, strength) => {
      const u = {
        time: { value: 0 },
        intensity: { value: 1 },
        color: { value: new THREE.Color(PALETTE.aura) },
        power: { value: power },
        wobble: { value: wobble },
        strength: { value: strength },
      };
      const m = new THREE.ShaderMaterial({
        uniforms: u,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          uniform float time; uniform float wobble;
          varying vec3 vN; varying vec3 vV;
          void main() {
            float a = atan(position.x, position.z);
            float w = sin(position.y * 9.0 + time * 3.1) * 0.5 + sin(a * 6.0 - time * 2.3) * 0.5;
            vec3 p = position + normal * w * wobble;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            vN = normalize(normalMatrix * normal);
            vV = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 color; uniform float intensity; uniform float power; uniform float strength;
          varying vec3 vN; varying vec3 vV;
          void main() {
            float f = pow(1.0 - abs(dot(vN, vV)), power);
            gl_FragColor = vec4(color, f * intensity * strength);
          }`,
      });
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), m);
      mesh.scale.set(sx, sy, sz);
      mesh.raycast = () => {};
      aura.add(mesh);
      this.auraUniforms.push(u);
    };
    shell(0.86, 0.8, 0.74, 2.6, 0.02, 0.45);
    shell(1.02, 0.96, 0.9, 3.2, 0.045, 0.4);

    // sparkles
    const N = 46;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 3);
    const seed = new Float32Array(N);
    const rnd = mulberry32(42);
    for (let i = 0; i < N; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 0.7 + rnd() * 0.55;
      pos[i * 3] = Math.sin(a) * r;
      pos[i * 3 + 1] = rnd() * 1.7 - 0.1;
      pos[i * 3 + 2] = Math.cos(a) * r * 0.8;
      seed[i] = rnd();
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    this.sparkU = {
      time: { value: 0 },
      intensity: { value: 1 },
      speed: { value: 1 },
      pr: { value: 1 },
      tex: { value: starTexture() },
    };
    const sm = new THREE.ShaderMaterial({
      uniforms: this.sparkU,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float time; uniform float intensity; uniform float speed; uniform float pr;
        attribute float seed; varying float vA;
        void main() {
          vec3 p = position;
          p.y = mod(p.y + time * (0.12 + seed * 0.2) * speed, 1.8) - 0.1;
          p.x += sin(time * 1.3 + seed * 20.0) * 0.05;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float tw = 0.5 + 0.5 * sin(time * (2.0 + seed * 4.0) + seed * 40.0);
          vA = tw * clamp(intensity, 0.0, 2.5) * smoothstep(1.7, 1.2, p.y) * smoothstep(-0.1, 0.15, p.y);
          gl_PointSize = (14.0 + seed * 16.0) * tw * pr * (6.0 / -mv.z) * (0.6 + 0.4 * intensity);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tex; varying float vA;
        void main() {
          vec4 c = texture2D(tex, gl_PointCoord);
          gl_FragColor = vec4(c.rgb * vec3(1.0, 0.93, 0.6), c.a * vA);
        }`,
    });
    this.sparkles = new THREE.Points(g, sm);
    this.sparkles.raycast = () => {};
    this.root.add(this.sparkles);

    // floor glow
    this.floorGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 3.2),
      new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5 }),
    );
    this.floorGlow.rotation.x = -Math.PI / 2;
    this.floorGlow.raycast = () => {};
    this.root.add(this.floorGlow);

    this.light = new THREE.PointLight(0xffcc4a, 3, 4.5, 1.6);
    this.light.position.set(0, 1.3, 1.4);
    this.root.add(this.light);
  }

  /* ------------------------------------------------------------ controls */

  setExpression(name) {
    const e = EXPRESSIONS[name] || EXPRESSIONS.neutral;
    this.expression = EXPRESSIONS[name] ? name : 'neutral';
    Object.assign(this.target, { lidU: [...e.lidU], lidL: [...e.lidL], mouth: e.mouth, scratch: e.scratch, aura: e.aura, hover: e.hover });
  }
  setHold(v) { this.target.hold = v; }
  setWave(v) { this.target.wave = v; }

  get position() { return this.root.position; }

  headWorld(out = new THREE.Vector3()) {
    return this.pivot.localToWorld(out.set(0, 1.55, 0));
  }

  /** rotate toward a world-space yaw. returns true when facing it */
  turnTo(angle, dt, rate = 6) {
    const d = angleDiff(this.yaw, angle);
    this.yaw += d * (1 - Math.exp(-rate * dt));
    this.root.rotation.y = this.yaw;
    return Math.abs(d) < 0.06;
  }
  angleTo(p) {
    return Math.atan2(p.x - this.root.position.x, p.z - this.root.position.z);
  }

  /** hop toward a floor point. returns true on arrival */
  walkTo(target, dt, speed = 1.05) {
    const p = this.root.position;
    const dx = target.x - p.x;
    const dz = target.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return true;
    this.turnTo(Math.atan2(dx, dz), dt, 7);
    const err = Math.abs(angleDiff(this.yaw, Math.atan2(dx, dz)));
    const step = Math.min(d, speed * dt * (err < 0.7 ? 1 : 0.15));
    p.x += (dx / d) * step;
    p.z += (dz / d) * step;
    this.walking = true;
    this.hopPhase += dt * 9.5;
    return false;
  }
  stopWalk() { this.walking = false; }

  jiggle() { this.jiggleT = 0.5; }

  /** extends the tongue to a world point. k in [0,1] */
  setTongue(worldPoint, k) {
    if (!worldPoint || k <= 0.001) {
      this.tongue.visible = false;
      return;
    }
    this.tongue.visible = true;
    this.tongue.lookAt(worldPoint);
    const start = this.tongue.getWorldPosition(new THREE.Vector3());
    this.tongueMesh.scale.set(1, 1, Math.max(0.01, start.distanceTo(worldPoint) * k));
  }

  setPixelRatio(pr) { this.sparkU.pr.value = pr; }

  /* -------------------------------------------------------------- update */

  update(dt, time, camera) {
    const s = this.s;
    const t = this.target;
    for (let i = 0; i < 2; i++) {
      s.lidU[i] = damp(s.lidU[i], t.lidU[i], 12, dt);
      s.lidL[i] = damp(s.lidL[i], t.lidL[i], 12, dt);
    }
    s.mouth = damp(s.mouth, t.mouth, 12, dt);
    s.scratch = damp(s.scratch, t.scratch, 7, dt);
    s.aura = damp(s.aura, t.aura, 3, dt);
    s.hover = damp(s.hover, t.hover, 3, dt);
    s.hold = damp(s.hold, t.hold, 8, dt);
    s.wave = damp(s.wave, t.wave, 6, dt);

    // blinking
    this.blinkT -= dt;
    if (this.noBlink) this.blinkT = Math.max(this.blinkT, 0.4);
    if (this.blinkT <= 0) {
      this.blinkT = 2 + Math.random() * 4;
      this.blinkStart = time;
    }
    const bt = this.blinkStart != null ? (time - this.blinkStart) / 0.16 : 2;
    this.blink = bt < 1 ? Math.abs(bt * 2 - 1) : 1;

    // eyes
    const gazeTarget = this.lookTarget || this.watchTarget;
    this.idleGazeT -= dt;
    if (this.idleGazeT <= 0) {
      this.idleGazeT = 1 + Math.random() * 2.5;
      this.idleGaze.set((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.3);
    }
    this.eyes.forEach((e, i) => {
      const openU = Math.min(s.lidU[i], this.blink);
      e.lidU.rotation.x = lerp(Math.PI / 2, -Math.PI / 2, openU);
      e.lidL.rotation.x = lerp(-Math.PI / 2, Math.PI / 2, s.lidL[i]);
      let yaw = this.idleGaze.x;
      let pitch = this.idleGaze.y;
      if (gazeTarget) {
        const l = e.base.worldToLocal(gazeTarget.clone());
        yaw = Math.atan2(l.x, l.z);
        pitch = -Math.atan2(l.y, Math.hypot(l.x, l.z));
      }
      e.gaze.rotation.y = damp(e.gaze.rotation.y, clamp(yaw, -0.55, 0.55), 10, dt);
      e.gaze.rotation.x = damp(e.gaze.rotation.x, clamp(pitch, -0.4, 0.4), 10, dt);
    });

    // mouth
    this.mouthOpen.scale.y = 0.001 + 0.085 * s.mouth;

    // arms: [0] scratches head when confused, [1] holds things / waves
    const a0 = this.arms[0].group;
    const scratchWiggle = Math.sin(time * 14) * 0.12 * s.scratch;
    a0.rotation.set(-0.45 * s.scratch, 0, 1.9 * s.scratch + scratchWiggle + Math.sin(time * 1.7) * 0.03);
    const a1 = this.arms[1].group;
    const waveA = Math.sin(time * 9) * 0.35 * s.wave;
    a1.rotation.set(-0.9 * s.hold - 0.2 * s.wave, 0, -1.25 * s.hold - 2.0 * s.wave + waveA - Math.sin(time * 1.7 + 1) * 0.03);
    // keep anything held pointing up-and-out instead of following the arm
    const grip = this.arms[1].grip;
    grip.rotation.order = 'ZYX';
    grip.rotation.set(1.25 * s.hold, 0, 1.1 * s.hold);

    // body: breathing, hopping squash, hover
    const asleep = this.expression === 'asleep';
    const breath = Math.sin(time * (asleep ? 1.3 : 2.2)) * (asleep ? 0.03 : 0.014);
    if (!this.walking) this.hopPhase = 0;
    const hopY = this.walking ? Math.abs(Math.sin(this.hopPhase)) * 0.13 : 0;
    const landing = this.walking ? Math.max(0, 0.06 - hopY) * 1.6 : 0;
    this.jiggleT = Math.max(0, this.jiggleT - dt);
    const jig = Math.sin(this.jiggleT * 40) * this.jiggleT * 0.25;
    const sq = breath - landing + jig + s.jump * 0.0;
    this.pivot.scale.set(1 - sq * 0.5, 1 + sq, 1 - sq * 0.5);
    const hoverY = s.hover * (0.28 + Math.sin(time * 2.6) * 0.05);
    this.root.position.y = damp(this.root.position.y, hopY + s.jump, 30, dt);
    this.pivot.position.y = hoverY;
    this.pivot.rotation.z = this.walking ? Math.sin(this.hopPhase) * 0.05 : damp(this.pivot.rotation.z, 0, 6, dt);

    // aura
    const auraI = s.aura * (0.9 + Math.sin(time * 2) * 0.1);
    for (const u of this.auraUniforms) {
      u.time.value = time;
      u.intensity.value = auraI;
    }
    this.sparkU.time.value = time;
    this.sparkU.intensity.value = s.aura;
    this.sparkU.speed.value = 0.7 + s.aura * 0.5;
    this.light.intensity = 0.35 + s.aura * 0.55;
    this.floorGlow.position.y = 0.012 - this.root.position.y;
    this.floorGlow.material.opacity = 0.32 + s.aura * 0.17;
    this.floorGlow.scale.setScalar(0.85 + s.aura * 0.15);
  }
}
