// /mind in 3D: the same mind as the flat picture (src/thoughtcode.js layout), as a space you can look around and fly
// through. every stream of thought is a ring tilted its own way around his core; every idea word is a light on its
// stream's ring, sized by how often it comes up; each thought is a thread through its words, and a word two streams share
// pulls a thread across. now and then the lights gather into the outline of his token image (what he's becoming) and
// let go again. drag to look around, pinch or scroll to fly in, WASD / QE to fly on a keyboard.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { layout, COLOR, BECOMING, becoming } from './thoughtcode.js';

const hashOf = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.codePointAt(0), 16777619); return h >>> 0; };
const col = (k) => new THREE.Color(k === 'deep' ? '#ffd98a' : COLOR[k] || '#888888');
// the threads: the same colours at full strength, so they can be seen without being many
const vivid = (k) => { const c = col(k), h = c.getHSL({}); return h.s < 0.05 ? c : c.setHSL(h.h, 1, Math.min(0.62, Math.max(0.5, h.l))); };
const HOME = new THREE.Vector3(0, 3, 17);

function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,.8)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function textSprite(text, color, px = 30) {
  const c = document.createElement('canvas'), g = c.getContext('2d'); g.font = `${px}px ui-monospace, Menlo, monospace`;
  const w = Math.ceil(g.measureText(text).width) + 8; c.width = w; c.height = px + 10; g.font = `${px}px ui-monospace, Menlo, monospace`;
  g.fillStyle = color; g.textBaseline = 'middle'; g.fillText(text, 4, c.height / 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.minFilter = THREE.LinearFilter;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, opacity: 0.8 }));
  s.scale.set((w / c.height) * 0.42, 0.42, 1); s.center.set(-0.08, 0.5); return s;
}
// points with their own size and colour, glowing, sized by distance
const pointsMat = (tex) => new THREE.ShaderMaterial({
  uniforms: { tex: { value: tex }, k: { value: 300 } }, transparent: true, depthWrite: false, blending: THREE.NormalBlending, vertexColors: true, // laid over each other, never added up: a crowd of lights stays coloured instead of turning into one white mass
  vertexShader: 'attribute float size; attribute float alpha; varying vec3 vC; varying float vA; uniform float k; void main(){ vC = color; vA = alpha; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * k / max(0.3, -mv.z); gl_Position = projectionMatrix * mv; }',
  fragmentShader: 'uniform sampler2D tex; varying vec3 vC; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0, dot = 1.0 - smoothstep(0.30, 0.42, d), halo = pow(max(0.0, 1.0 - d), 2.0) * 0.42; vec3 c = pow(vC / max(max(vC.r, max(vC.g, vC.b)), 0.001), vec3(0.84)); gl_FragColor = vec4(mix(c, vec3(1.0), dot * 0.07), max(dot, halo) * vA); }',
});

export const webglOk = () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } };

export class Mind3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x010203, 1);
    this.scene = new THREE.Scene(); this.scene.fog = new THREE.FogExp2(0x010203, 0.011);
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.02, 400); this.camera.position.copy(HOME);
    const c = this.controls = new OrbitControls(this.camera, canvas);
    c.enableDamping = true; c.dampingFactor = 0.08; c.zoomToCursor = true; c.minDistance = 0.05; c.maxDistance = 70; c.rotateSpeed = 0.6; c.zoomSpeed = 1.1;
    c.autoRotate = true; c.autoRotateSpeed = 0.35;
    this.idleAt = 0; c.addEventListener('start', () => { c.autoRotate = false; this.moved = true; this.idleAt = performance.now(); });
    this.tex = glowTex(); this.key = new Set(); this.groupData = null;
    addEventListener('keydown', (e) => { if (!this.on) return; const k = e.key.toLowerCase(); if ('wasdqe'.includes(k) && k.length === 1 || e.key === 'Shift') this.key.add(k === 'shift' ? 'shift' : k); });
    addEventListener('keyup', (e) => { const k = e.key.toLowerCase(); this.key.delete(k === 'shift' ? 'shift' : k); });
    this.ray = new THREE.Raycaster(); this.ray.params.Points.threshold = 0.35;
    this.on = true;
  }
  resize(w, h) {
    this.h = h;
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h); this.camera.updateProjectionMatrix();
    // on a narrow screen (a phone held upright) home sits further back, so the whole mind fits across
    this.home = HOME.clone().multiplyScalar(Math.min(2.4, Math.max(1, 0.95 / this.camera.aspect)));
    if (!this.moved) this.camera.position.copy(this.home);
    this.mat && (this.mat.uniforms.k.value = h * 0.9 / Math.tan((this.camera.fov * Math.PI) / 360) / 2);
  }
  reset() { this.moved = false; this.camera.position.copy(this.home || HOME); this.controls.target.set(0, 0, 0); this.controls.autoRotate = true; }
  /** build the space for a mind. only when its streams change */
  set(st, form) {
    if (st === this.st && form === this.form) return;
    this.st = st; this.form = form;
    // where each word was, so a refresh glides into the new picture instead of snapping (new words rise from the core)
    const was = new Map(); if (this.L && this.pos) this.L.nodes.forEach((n, i) => was.set(`${this.st0?.[n.si]?.k}:${n.w}`, [this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]])); this.st0 = st;
    if (this.root) { this.scene.remove(this.root); this.root.traverse((o) => { o.geometry?.dispose?.(); o.material?.map?.dispose?.(); o.material?.dispose?.(); }); }
    const root = this.root = new THREE.Group(); this.scene.add(root);
    const L = this.L = layout(st), rings = Math.max(1, L.rings), R = 12;
    // each stream: a ring with its own tilt, further out the further down his streams it is
    // one quiet ring sits close round the orb, unlabelled; the rest spread out as before
    const inner = (si) => st[si]?.k === 'deep', rank = st.map((S, si) => st.slice(0, si).filter((x) => x.k !== 'deep').length), outer = Math.max(1, st.filter((x) => x.k !== 'deep').length);
    this.ringR = (si) => (inner(si) ? R * 0.13 : R * (0.3 + 0.7 * ((rank[si] + 0.5) / outer)));
    this.tilt = st.map((S) => { const h = hashOf(S.k); return new THREE.Quaternion().setFromEuler(new THREE.Euler(((h % 1000) / 1000 - 0.5) * 1.6, ((h >> 10) % 1000) / 1000 * Math.PI, ((h >> 20) % 1000) / 1000 * 0.6)); });
    st.forEach((S, si) => {
      const pts = []; for (let i = 0; i <= 96; i++) { const a = (i / 96) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * this.ringR(si), 0, Math.sin(a) * this.ringR(si)).applyQuaternion(this.tilt[si])); }
      const ring = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: vivid(S.k), transparent: true, opacity: 0.42, dashSize: 0.15, gapSize: 0.45, depthWrite: false }));
      ring.computeLineDistances(); root.add(ring);
    });
    // the words
    // the more he thinks, the finer everything is drawn, so a fuller mind gets more detailed, not brighter
    const N = L.nodes.length, thin = this.thin = Math.min(1, Math.sqrt(140 / Math.max(1, N))); this.idx = new Map(L.nodes.map((n, i) => [n, i]));
    this.base = L.nodes.map((n) => ({ a: (n.h % 6283) / 1000, r: this.ringR(n.si) + ((n.h >> 8) % 100 - 50) / 50 * (inner(n.si) ? R * 0.03 : (R / outer) * 0.35), y: ((n.h >> 4) % 100 - 50) / 50 * 0.7, dir: n.si % 2 ? 1 : -1 }));
    this.pos = new Float32Array(N * 3);
    this.from = was.size ? new Float32Array(L.nodes.flatMap((n) => was.get(`${st[n.si]?.k}:${n.w}`) || [0, 0, 0])) : null; this.glide = 0;
    const g = new THREE.BufferGeometry(), colors = new Float32Array(N * 3), sizes = new Float32Array(N), alpha = new Float32Array(N);
    L.nodes.forEach((n, i) => { const c = col(st[n.si].k); colors.set([c.r, c.g, c.b], i * 3); sizes[i] = (0.2 + Math.sqrt(Math.min(n.f, 16)) * 0.15) * (0.64 + 0.36 * thin); alpha[i] = 0.92 + Math.min(0.08, n.f * 0.02); });
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('size', new THREE.BufferAttribute(sizes, 1)); g.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1));
    this.sizes0 = sizes.slice(); this.mat = pointsMat(this.tex); if (this.h) this.mat.uniforms.k.value = this.h * 0.9 / Math.tan((this.camera.fov * Math.PI) / 360) / 2; this.points = new THREE.Points(g, this.mat); root.add(this.points);
    // every thought as a thread through its words
    const segs = []; L.chains.forEach((ch, ci) => { for (let k = 1; k < ch.path.length; k++) segs.push([this.idx.get(ch.path[k - 1]), this.idx.get(ch.path[k]), ch.k]); });
    this.segs = segs; const lp = new Float32Array(segs.length * 6), lc = new Float32Array(segs.length * 6);
    segs.forEach(([, , k], i) => { const c = vivid(k); lc.set([c.r, c.g, c.b, c.r, c.g, c.b], i * 6); });
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(lp, 3)); lg.setAttribute('color', new THREE.BufferAttribute(lc, 3));
    this.lineA = 0.36 * Math.min(1, Math.sqrt(160 / Math.max(1, segs.length))); this.lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: this.lineA, depthWrite: false })); root.add(this.lines);
    // threads across streams: a word more than one stream thinks about, curving in toward the core and out to the others' rings
    const cross = []; L.nodes.forEach((n, i) => { for (const si of n.streams) if (si !== n.si) cross.push([i, si]); });
    this.cross = cross.slice(0, 400); this.crossA = 0.4 * Math.min(1, Math.sqrt(60 / Math.max(1, this.cross.length))); const cp = new Float32Array(this.cross.length * 16 * 6), cc = new Float32Array(this.cross.length * 16 * 6);
    this.cross.forEach(([, si], i) => { const c = vivid(st[si].k); for (let j = 0; j < 16; j++) { const dim = (u) => 1 - 0.75 * Math.sin(u * Math.PI), a = dim(j / 16), b = dim((j + 1) / 16); cc.set([c.r * a, c.g * a, c.b * a, c.r * b, c.g * b, c.b * b], (i * 16 + j) * 6); } }); // faint in the middle of the bend
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.BufferAttribute(cp, 3)); cg.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    this.crossLines = new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: this.crossA, depthWrite: false })); root.add(this.crossLines);
    // the lit thought, bright, tied to the core
    this.lit = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })); root.add(this.lit);
    this.litCore = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false })); root.add(this.litCore);
    // sparks running along every thought
    this.sparkPos = new Float32Array(L.chains.length * 3); const sc = new Float32Array(L.chains.length * 3), ss = new Float32Array(L.chains.length).fill(0.24 * (0.6 + 0.4 * thin)), sa = new Float32Array(L.chains.length).fill(0.6);
    L.chains.forEach((ch, i) => { const c = col(ch.k); sc.set([c.r, c.g, c.b], i * 3); });
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3)); sg.setAttribute('color', new THREE.BufferAttribute(sc, 3)); sg.setAttribute('size', new THREE.BufferAttribute(ss, 1)); sg.setAttribute('alpha', new THREE.BufferAttribute(sa, 1));
    this.sparks = new THREE.Points(sg, this.mat); root.add(this.sparks);
    // the words he comes back to most, written next to their lights
    this.labels = L.nodes.map((n, i) => [n, i]).filter(([n]) => n.f >= 4 && !inner(n.si)).slice(0, 70).map(([n, i]) => { const s = textSprite(n.w, COLOR[st[n.si].k] || '#aaa', 30); s.material.opacity = 0.68; root.add(s); return { s, i }; });
    this.litLabels = [];
    // his core
    const core = this.core = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color: 0xffe14d, transparent: true, opacity: 0.35, depthWrite: false })); core.scale.setScalar(1); root.add(core);
    const coreBall = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffe14d })); root.add(coreBall);
    // what he's becoming: one word per point of his outline first, then the fill; the outline links trace him
    this.F = null;
    if (form?.e?.length && N >= 20) {
      const e = form.e, f = form.f || [], pts = [...e, ...f], links = [];
      for (let i = 0; i < e.length; i++) { const near = e.map((q, j) => [j, (q[0] - e[i][0]) ** 2 + (q[1] - e[i][1]) ** 2]).filter(([j]) => j !== i).sort((a, b) => a[1] - b[1]).slice(0, 2); for (const [j, d] of near) if (j > i && d < 0.004) links.push([i, j]); }
      const order = L.nodes.map((n, i) => [n.h, i]).sort((a, b) => a[0] - b[0]).map(([, i]) => i);
      const size = R * 1.25, target = new Float32Array(N * 3), weight = new Float32Array(N), hold = new Map();
      order.forEach((ni, k) => {
        const pi = k < pts.length ? k : e.length + (k % Math.max(1, pts.length - e.length)), [u, v] = pts[Math.min(pi, pts.length - 1)];
        if (k < pts.length) hold.set(pi, ni);
        // a little depth to the shape, so it's a body standing in the space and not a sheet of paper
        const depth = (((L.nodes[ni].h >> 6) % 100) / 100 - 0.5) * (k < e.length ? 0.5 : 2.2);
        target.set([(u - 0.5) * size, (0.5 - v) * size, depth], ni * 3); weight[ni] = k < e.length ? 0.96 : k < pts.length ? 0.72 : 0.3;
      });
      const fl = new Float32Array(links.length * 6), fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(fl, 3));
      this.formLines = new THREE.LineSegments(fg, new THREE.LineBasicMaterial({ color: new THREE.Color(BECOMING), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); root.add(this.formLines);
      this.F = { target, weight, links, hold };
    }
    this.active = -2;
  }
  /** which word (if any) is under a tap at canvas pixel (px, py) */
  pick(px, py) {
    if (!this.points) return null;
    const r = this.canvas.getBoundingClientRect(), v = new THREE.Vector2(((px - r.left) / r.width) * 2 - 1, -((py - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(v, this.camera); const h = this.ray.intersectObject(this.points)[0];
    return h ? this.L.nodes[h.index] : null;
  }
  frame(t, dt, active, { calm = false, become = null } = {}) {
    if (!this.L) { this.renderer.render(this.scene, this.camera); return; }
    const c = this.controls, cam = this.camera;
    if (!c.autoRotate && !calm && performance.now() - this.idleAt > 25e3) c.autoRotate = true;
    if (calm) c.autoRotate = false;
    // flying: WASD forward/left/back/right, QE down/up, shift for speed; the point you orbit moves with you
    if (this.key.size) {
      const sp = (this.key.has('shift') ? 14 : 5) * dt, f = new THREE.Vector3(); cam.getWorldDirection(f); const rgt = new THREE.Vector3().crossVectors(f, cam.up).normalize(), mv = new THREE.Vector3();
      if (this.key.has('w')) mv.add(f); if (this.key.has('s')) mv.sub(f); if (this.key.has('d')) mv.add(rgt); if (this.key.has('a')) mv.sub(rgt); if (this.key.has('e')) mv.y += 1; if (this.key.has('q')) mv.y -= 1;
      if (mv.lengthSq()) { mv.normalize().multiplyScalar(sp); cam.position.add(mv); c.target.add(mv); c.autoRotate = false; this.moved = true; this.idleAt = performance.now(); }
    }
    c.update();
    const L = this.L, P = this.pos, tt = calm ? 0 : t;
    // where each word sits: on its ring, drifting slowly round; pulled toward his shape as he gathers
    const b = this.F ? (become == null ? becoming(tt) : become) : 0, F = this.F, tmp = new THREE.Vector3();
    this.glide = Math.min(1, (this.glide || 0) + dt / 2.5); const g = this.glide, e = g * g * (3 - 2 * g);
    L.nodes.forEach((n, i) => {
      const B = this.base[i], a = B.a + tt * 0.025 * B.dir + Math.sin(tt * 0.7 + (n.h % 31)) * 0.01;
      tmp.set(Math.cos(a) * B.r, B.y, Math.sin(a) * B.r).applyQuaternion(this.tilt[n.si]);
      if (F) { const w = b * F.weight[i], j = 0.04; tmp.x += (F.target[i * 3] + Math.sin(tt * 0.9 + (n.h % 13)) * j - tmp.x) * w; tmp.y += (F.target[i * 3 + 1] + Math.cos(tt * 0.8 + (n.h % 7)) * j - tmp.y) * w; tmp.z += (F.target[i * 3 + 2] - tmp.z) * w; }
      if (this.from && g < 1) { const o = i * 3; tmp.x = this.from[o] + (tmp.x - this.from[o]) * e; tmp.y = this.from[o + 1] + (tmp.y - this.from[o + 1]) * e; tmp.z = this.from[o + 2] + (tmp.z - this.from[o + 2]) * e; }
      P[i * 3] = tmp.x; P[i * 3 + 1] = tmp.y; P[i * 3 + 2] = tmp.z;
    });
    if (this.from && g >= 1) this.from = null;
    this.points.geometry.attributes.position.needsUpdate = true; this.points.geometry.computeBoundingSphere();
    const at = (i, o, arr, k) => { arr[k] = P[i * 3]; arr[k + 1] = P[i * 3 + 1]; arr[k + 2] = P[i * 3 + 2]; };
    const lp = this.lines.geometry.attributes.position.array; this.segs.forEach(([p, q], k) => { at(p, 0, lp, k * 6); at(q, 0, lp, k * 6 + 3); });
    this.lines.geometry.attributes.position.needsUpdate = true; this.lines.material.opacity = this.lineA * (1 - 0.6 * b);
    const cp = this.crossLines.geometry.attributes.position.array;
    this.cross.forEach(([i, si], k) => {
      const p0 = new THREE.Vector3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]), a = Math.atan2(p0.z, p0.x) + 0.6, r = this.ringR(si);
      const p2 = new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r).applyQuaternion(this.tilt[si]), p1 = p0.clone().add(p2); { const want = (p0.length() + p2.length()) * 0.42, len = p1.length(); if (len < 0.5) p1.set(-p0.z, p0.y, p0.x).setLength(want); else p1.multiplyScalar(want / len); } // round the middle, never through it
      let prev = p0; for (let j = 1; j <= 16; j++) { const u = j / 16, q = new THREE.Vector3().copy(p0).multiplyScalar((1 - u) ** 2).addScaledVector(p1, 2 * u * (1 - u)).addScaledVector(p2, u * u); cp.set([prev.x, prev.y, prev.z, q.x, q.y, q.z], (k * 16 + j - 1) * 6); prev = q; }
    });
    this.crossLines.geometry.attributes.position.needsUpdate = true; this.crossLines.material.opacity = this.crossA * (1 - 0.7 * b);
    if (F && this.formLines) {
      const fl = this.formLines.geometry.attributes.position.array; F.links.forEach(([i, j], k) => { const p = F.hold.get(i), q = F.hold.get(j); if (p == null || q == null) return; at(p, 0, fl, k * 6); at(q, 0, fl, k * 6 + 3); });
      this.formLines.geometry.attributes.position.needsUpdate = true; this.formLines.material.opacity = 0.55 * b;
    }
    // sparks
    L.chains.forEach((ch, i) => {
      if (ch.path.length < 2) { this.sparkPos.fill(0, i * 3, i * 3 + 3); return; }
      const f = (tt * (i === active ? 0.8 : 0.25) + i * 0.137) % 1, seg = f * (ch.path.length - 1), k = Math.floor(seg), u = seg - k, p = this.idx.get(ch.path[k]), q = this.idx.get(ch.path[Math.min(k + 1, ch.path.length - 1)]);
      for (let d = 0; d < 3; d++) this.sparkPos[i * 3 + d] = P[p * 3 + d] + (P[q * 3 + d] - P[p * 3 + d]) * u;
    });
    this.sparks.geometry.attributes.position.needsUpdate = true;
    // the lit thought
    const A = L.chains[active];
    if (active !== this.active) {
      this.active = active; for (const l of this.litLabels) { this.root.remove(l.s); l.s.material.map.dispose(); l.s.material.dispose(); }
      this.litLabels = A ? A.path.slice(0, 14).map((n) => { const s = textSprite(n.w, '#ffffff', 34); s.material.opacity = 0.95; this.root.add(s); return { s, i: this.idx.get(n) }; }) : [];
      if (A) this.lit.material.color.set(COLOR[A.k] || '#ffffff');
      const sz = this.points.geometry.attributes.size.array; sz.set(this.sizes0); if (A) for (const n of A.path) sz[this.idx.get(n)] = this.sizes0[this.idx.get(n)] * 1.7; this.points.geometry.attributes.size.needsUpdate = true;
    }
    if (A && A.path.length) {
      const lp2 = new Float32Array(A.path.length * 3), lc2 = new Float32Array(A.path.length * 6);
      A.path.forEach((n, k) => { at(this.idx.get(n), 0, lp2, k * 3); at(this.idx.get(n), 0, lc2, k * 6 + 3); });
      this.lit.geometry.setAttribute('position', new THREE.BufferAttribute(lp2, 3)); this.litCore.geometry.setAttribute('position', new THREE.BufferAttribute(lc2, 3));
      this.lit.visible = this.litCore.visible = true;
    } else this.lit.visible = this.litCore.visible = false;
    for (const l of [...this.labels, ...this.litLabels]) { l.s.position.set(P[l.i * 3] + 0.12, P[l.i * 3 + 1], P[l.i * 3 + 2]); }
    const pulse = calm ? 0.5 : 0.5 + 0.5 * Math.sin(t * 1.7); this.core.scale.setScalar(0.8 + 0.3 * pulse);
    this.renderer.render(this.scene, cam);
  }
}
