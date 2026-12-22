// december in pode's room: the plant dressed as a christmas tree, a santa hat on the one peeking over
// the hill, a starry night with snow falling outside (never inside), and santa's sleigh flying past the
// peeker's head now and then. the room stays warm.
// everything here only exists in december; on january 1 the room is back to normal.
import * as THREE from 'three';
import { mulberry32 } from './util.js';

export function isDecember(now = new Date()) { return now.getMonth() === 11; }

const SNOW_N = 3400;
const SNOW_BOX = { x: 44, y: 26, z: 44 };
const ROOM_KEEP_OUT = 3.6; // no flakes inside the room's walls

function dotTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.45, 'rgba(255,255,255,0.85)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** the board's santa hat, drawn sharp onto a canvas so it stays crisp when scaled up */
function hatTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 448;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const img = new Image();
  img.onload = () => { c.getContext('2d').drawImage(img, 0, 0, 512, 448); t.needsUpdate = true; };
  img.src = '/xmashat.svg';
  return t;
}

function starShape(r1, r2, n = 5) {
  const s = new THREE.Shape();
  for (let i = 0; i <= n * 2; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / n; const r = i % 2 ? r2 : r1;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    i ? s.lineTo(x, y) : s.moveTo(x, y);
  }
  return s;
}

export class XmasRoom {
  constructor(scene, room, outside) {
    this.room = room; this.outside = outside;
    this.time = 0;
    this._winterSky(scene);
    this._snow(scene);
    this._dressPlant();
    this._hat(outside);
    this._sleigh(outside);
  }

  /* a starry december night: deep blue sky, stars, a moon, the snowy hills in moonlight. the room stays warm */
  _winterSky(scene) {
    const u = this.outside.sky?.material?.uniforms;
    if (u) { u.top.value.set(0x03071a); u.mid.value.set(0x0a1638); u.low.value.set(0x24345f); }
    if (scene.fog) { scene.fog.color.set(0x0c1532); scene.fog.near = 80; scene.fog.far = 680; }
    if (this.outside.clouds) this.outside.clouds.visible = false;
    // the hills: fresh snow, lit blue by the moon (a little of the old colour shows through as texture)
    this.outside.group.traverse((o) => {
      const c = o.isMesh && o.material?.vertexColors && o.geometry?.attributes?.color;
      if (!c) return;
      for (let i = 0; i < c.count; i++) { const l = (c.getX(i) + c.getY(i) + c.getZ(i)) / 3; const k = 0.75 + 0.35 * l; c.setXYZ(i, 0.15 * k, 0.19 * k, 0.33 * k); }
      c.needsUpdate = true;
    });
    if (this.outside.over?.material) this.outside.over.material.color.setScalar(0.82); // the peeker, in moonlight
    // stars: a fine field plus a few bright ones that twinkle
    const r = mulberry32(2412);
    const field = (n, size) => {
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        let x, y, z; do { x = r() * 2 - 1; y = r(); z = r() * 2 - 1; } while (x * x + y * y + z * z > 1 || y < 0.06);
        const l = Math.hypot(x, y, z); pos.set([(x / l) * 1350, (y / l) * 1350, (z / l) * 1350], i * 3);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const m = new THREE.PointsMaterial({ size, sizeAttenuation: false, map: dotTexture(), transparent: true, depthWrite: false, fog: false, color: 0xffffff });
      const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = -9; return p;
    };
    this.stars = field(1600, 2.2); this.bright = field(140, 4.4);
    this.outside.group.add(this.stars, this.bright);
    // the moon
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    const glow = g.createRadialGradient(128, 128, 30, 128, 128, 128); glow.addColorStop(0, 'rgba(255,250,225,0.55)'); glow.addColorStop(1, 'rgba(255,250,225,0)');
    g.fillStyle = glow; g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#fff8dc'; g.beginPath(); g.arc(128, 128, 42, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(200,190,160,0.35)'; [[112, 118, 9], [140, 140, 7], [126, 146, 5], [146, 112, 6]].forEach(([x, y, rr]) => { g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.fill(); });
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, fog: false, depthWrite: false, transparent: true }));
    moon.position.set(520, 560, -1050); moon.scale.set(260, 260, 1); moon.renderOrder = -8;
    this.outside.group.add(moon);
  }

  /* flakes drifting down all around the room, never inside it */
  _snow(scene) {
    const r = mulberry32(1225);
    const pos = new Float32Array(SNOW_N * 3);
    this.flakes = [];
    for (let i = 0; i < SNOW_N; i++) {
      const f = { x: 0, y: r() * SNOW_BOX.y, z: 0, sp: 0.9 + r() * 1.1, ph: r() * 10, sw: 0.3 + r() * 0.6 };
      this._place(f, r);
      this.flakes.push(f);
    }
    this.snowGeo = new THREE.BufferGeometry();
    this.snowGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ size: 0.32, map: dotTexture(), transparent: true, depthWrite: false, color: 0xffffff, sizeAttenuation: true, fog: true, opacity: 0.95 });
    this.snow = new THREE.Points(this.snowGeo, mat);
    this.snow.frustumCulled = false;
    this.snow.name = 'snow';
    scene.add(this.snow);
    this._rnd = r;
  }
  _place(f, r) {
    do { f.x = (r() - 0.5) * SNOW_BOX.x; f.z = (r() - 0.5) * SNOW_BOX.z; }
    while (Math.abs(f.x) < ROOM_KEEP_OUT && Math.abs(f.z) < ROOM_KEEP_OUT);
  }

  /* ornaments, little lights and a star on a stake: the plant as a christmas tree */
  _dressPlant() {
    const plant = this.room.plant; if (!plant) return;
    const r = mulberry32(2512);
    const orn = [0xd8262c, 0xffc83d, 0x2a7de1, 0xe8e8f0, 0xb03ab8].map((c) => new THREE.MeshToonMaterial({ color: c, emissive: c, emissiveIntensity: 0.18 }));
    const orb = new THREE.SphereGeometry(0.055, 14, 10);
    const bulb = new THREE.SphereGeometry(0.018, 8, 6);
    this.lights = [0xffd27a, 0xff5a5a, 0x7ad0ff, 0x9dff8a].map((c) => ({ mat: new THREE.MeshBasicMaterial({ color: c }), base: new THREE.Color(c) }));
    const point = new THREE.Vector3();
    for (const [li, l] of (this.room.leaves || []).entries()) {
      const leaf = l.holder.children[0]; const p = leaf?.geometry?.attributes?.position; if (!p) continue;
      // rows of the leaf (two vertices each), sorted from base to tip by height
      const rowsArr = [];
      for (let k = 0; k < p.count / 2; k++) rowsArr.push([(p.getX(2 * k) + p.getX(2 * k + 1)) / 2, (p.getY(2 * k) + p.getY(2 * k + 1)) / 2, (p.getZ(2 * k) + p.getZ(2 * k + 1)) / 2]);
      rowsArr.sort((a, b) => a[1] - b[1]);
      const at = (t) => { const v = rowsArr[Math.min(rowsArr.length - 1, Math.round(t * (rowsArr.length - 1)))]; point.set(v[0], v[1], v[2]); return point; };
      // one or two ornaments hanging on each leaf
      for (const t of li % 2 ? [0.6] : [0.35, 0.8]) {
        const m = new THREE.Mesh(orb, orn[Math.floor(r() * orn.length)]);
        m.position.copy(at(t)); m.position.y -= 0.05; m.position.z += 0.02;
        l.holder.add(m);
      }
      // a short run of lights along each leaf
      for (let i = 0; i < 4; i++) {
        const b = new THREE.Mesh(bulb, this.lights[(li + i) % this.lights.length].mat);
        b.position.copy(at(0.25 + i * 0.22)); b.position.z += 0.015;
        l.holder.add(b);
      }
    }
    // the star, held up by a plant stake in the middle of the pot
    const top = 1.95;
    const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, top - 0.6, 6), new THREE.MeshToonMaterial({ color: 0x8a5a2a }));
    stake.position.set(0, 0.6 + (top - 0.6) / 2, 0);
    const star = new THREE.Mesh(new THREE.ExtrudeGeometry(starShape(0.14, 0.06), { depth: 0.03, bevelEnabled: false }), new THREE.MeshBasicMaterial({ color: 0xffd54a }));
    star.geometry.center();
    star.position.set(0, top + 0.06, 0);
    this.star = star;
    plant.add(stake, star);
    // a warm glow from the tree, so the corner feels cozy
    const glow = new THREE.PointLight(0xffb45a, 1.6, 3.2, 2);
    glow.position.set(0.35, 1.2, 0.35);
    this.glow = glow;
    plant.add(glow);
  }

  /* the board's santa hat, on the one peeking over the hill */
  _hat(outside) {
    if (!outside.over) return;
    const peekH = outside.over.scale.y, peekW = outside.over.scale.x;
    const w = peekW * 0.92, h = w * (448 / 512);
    this.hat = new THREE.Sprite(new THREE.SpriteMaterial({ map: hatTexture(), transparent: true, alphaTest: 0.04, fog: false }));
    this.hat.scale.set(w, h, 1);
    this.hat.visible = false;
    this.hatOff = { up: peekH / 2 - peekH * 0.17 + h * 0.4, side: peekW * 0.04 };
    outside.group.add(this.hat);
  }


  /* santa's sleigh and four reindeer, strung with lights, flying past just over the peeker's head now and then */
  _sleigh(outside) {
    const toon = (c) => new THREE.MeshToonMaterial({ color: c, emissive: c, emissiveIntensity: 0.25 });
    const RED = toon(0xc41a22), GOLD = toon(0xd9a63a), WHITE = toon(0xf4f1ea), SKIN = toon(0xf0c4a0), BROWN = toon(0x7a4a26), DARK = toon(0x3a2414), ANT = toon(0xd8c39a), BLACK = toon(0x1a1a1a), SACK = toon(0x8a6236);
    const g = new THREE.Group(); g.name = 'sleigh';
    const mesh = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m; };
    // sleigh (faces +x)
    mesh(new THREE.BoxGeometry(2.2, 0.7, 1.3), RED, 0, 0.55, 0);
    mesh(new THREE.BoxGeometry(0.35, 1.1, 1.3), RED, -1.05, 0.95, 0);          // seat back
    mesh(new THREE.BoxGeometry(0.5, 0.45, 1.3), RED, 1.0, 0.95, 0, 0, 0, -0.5); // curled front
    mesh(new THREE.BoxGeometry(2.3, 0.08, 1.36), GOLD, 0, 0.92, 0);            // gold trim
    for (const z of [-0.6, 0.6]) {
      mesh(new THREE.BoxGeometry(2.8, 0.08, 0.08), GOLD, 0.1, 0.02, z);        // runner
      mesh(new THREE.TorusGeometry(0.3, 0.05, 6, 12, Math.PI), GOLD, 1.5, 0.3, z, 0, 0, -Math.PI / 2); // curl
      for (const x of [-0.7, 0.6]) mesh(new THREE.BoxGeometry(0.07, 0.35, 0.07), GOLD, x, 0.2, z);
    }
    // the sack of presents and santa
    mesh(new THREE.SphereGeometry(0.55, 12, 10), SACK, -0.55, 1.25, -0.3);
    mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.8, 12), RED, 0.05, 1.3, 0.15);
    mesh(new THREE.CylinderGeometry(0.43, 0.43, 0.12, 12), BLACK, 0.05, 1.15, 0.15);
    mesh(new THREE.SphereGeometry(0.26, 14, 12), SKIN, 0.1, 1.9, 0.15);
    mesh(new THREE.ConeGeometry(0.26, 0.45, 12), WHITE, 0.2, 1.68, 0.15, 0, 0, Math.PI * 1.05); // beard
    mesh(new THREE.ConeGeometry(0.27, 0.55, 12), RED, 0.02, 2.25, 0.15, 0, 0, 0.35);              // hat
    mesh(new THREE.TorusGeometry(0.25, 0.06, 6, 14), WHITE, 0.08, 2.03, 0.15, Math.PI / 2, 0, 0);
    mesh(new THREE.SphereGeometry(0.09, 8, 8), WHITE, -0.13, 2.48, 0.15);
    mesh(new THREE.CapsuleGeometry(0.1, 0.5, 4, 8), RED, 0.4, 1.5, 0.15, 0, 0, -1.1);            // arm on the reins
    // four reindeer in two pairs
    this.legs = [];
    const deer = (x, z, ph) => {
      const d = new THREE.Group(); d.position.set(x, 0.9, z);
      const add = (geo, mat, px, py, pz, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.rotation.set(rx, ry, rz); d.add(m); return m; };
      add(new THREE.CapsuleGeometry(0.28, 0.8, 4, 10), BROWN, 0, 0, 0, 0, 0, Math.PI / 2);   // body
      add(new THREE.CapsuleGeometry(0.11, 0.35, 4, 8), BROWN, 0.55, 0.3, 0, 0, 0, -0.6);    // neck
      const head = add(new THREE.CapsuleGeometry(0.13, 0.22, 4, 8), BROWN, 0.78, 0.5, 0, 0, 0, Math.PI / 2.4);
      add(new THREE.SphereGeometry(0.06, 8, 8), DARK, 0.95, 0.44, 0);                          // nose
      for (const s2 of [-1, 1]) {
        add(new THREE.CylinderGeometry(0.025, 0.03, 0.4, 5), ANT, 0.7, 0.78, 0.08 * s2, 0.35 * s2, 0, 0.2);
        add(new THREE.CylinderGeometry(0.02, 0.025, 0.2, 5), ANT, 0.78, 0.88, 0.14 * s2, 0.9 * s2, 0, -0.5);
      }
      add(new THREE.SphereGeometry(0.1, 8, 8), WHITE, -0.6, 0.12, 0); // tail
      for (const [lx, lz, k] of [[0.35, 0.15, 0], [0.35, -0.15, 1], [-0.35, 0.15, 1], [-0.35, -0.15, 0]]) {
        const pivot = new THREE.Group(); pivot.position.set(lx, -0.15, lz);
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.6, 6), BROWN); leg.position.y = -0.3; pivot.add(leg);
        d.add(pivot); this.legs.push({ pivot, ph: ph + k * Math.PI });
      }
      g.add(d); return d;
    };
    this.deer = [deer(3.4, 0.45, 0), deer(3.4, -0.45, 0.6), deer(5.3, 0.45, 1.3), deer(5.3, -0.45, 1.9)];
    // reins, with christmas lights along them and around the sleigh
    const lightMats = [0xff3b3b, 0x3bff6a, 0xffd23b, 0x3bb4ff, 0xff7af0].map((c) => ({ mat: new THREE.MeshBasicMaterial({ color: c }), base: new THREE.Color(c) }));
    this.sleighLights = lightMats;
    const bulb = new THREE.SphereGeometry(0.14, 8, 6);
    const pts = [];
    for (const z of [-0.45, 0.45]) {
      const a = new THREE.Vector3(1.1, 1.0, z * 0.6), b = new THREE.Vector3(5.6, 1.05, z);
      const rein = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, a.distanceTo(b), 4), DARK);
      rein.position.copy(a).add(b).multiplyScalar(0.5); rein.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); g.add(rein);
      for (let i = 0; i <= 10; i++) pts.push(a.clone().lerp(b, i / 10).add(new THREE.Vector3(0, -0.04 * Math.sin((i / 10) * Math.PI), 0)));
    }
    for (let i = 0; i <= 12; i++) { const x = -1.1 + (2.2 * i) / 12; pts.push(new THREE.Vector3(x, 0.96, 0.7), new THREE.Vector3(x, 0.96, -0.7)); }
    pts.forEach((p, i) => { const m = new THREE.Mesh(bulb, lightMats[i % lightMats.length].mat); m.position.copy(p); g.add(m); });
    g.scale.setScalar(3.2);
    g.visible = false;
    outside.group.add(g);
    this.sleigh = g;
    this.flight = { period: 34, dur: 13, span: 260, phase: 22, lastHead: null };
  }

  update(dt, camera) {
    this.time += dt;
    const t = this.time;
    // snow: fall, sway, wrap around a box that follows the camera loosely
    if (this.snow) {
      const a = this.snowGeo.attributes.position; const arr = a.array;
      for (let i = 0; i < this.flakes.length; i++) {
        const f = this.flakes[i];
        f.y -= f.sp * dt;
        if (f.y < -0.5) { f.y = SNOW_BOX.y; this._place(f, this._rnd); }
        const x = f.x + Math.sin(t * 0.7 + f.ph) * f.sw, z = f.z + Math.cos(t * 0.5 + f.ph) * f.sw * 0.6;
        arr[i * 3] = x; arr[i * 3 + 1] = f.y; arr[i * 3 + 2] = z;
      }
      a.needsUpdate = true;
    }
    // lights twinkle in four groups, out of step with each other
    if (this.lights) this.lights.forEach((l, i) => { const k = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * 2.1 + i * 1.7)); l.mat.color.copy(l.base).multiplyScalar(k); });
    if (this.glow) this.glow.intensity = 1.4 + Math.sin(t * 1.3) * 0.25;
    if (this.star) this.star.rotation.y = Math.sin(t * 0.6) * 0.5;
    if (this.bright) this.bright.material.opacity = 0.65 + 0.35 * Math.sin(t * 1.7);
    // the sleigh: every ~34 seconds it crosses the sky left to right, passing just over the peeker's head
    if (this.sleigh) {
      const o = this.outside.over; const F = this.flight;
      if (o?.visible) F.lastHead = { x: o.position.x, y: o.position.y + o.scale.y / 2, z: o.position.z };
      const head = F.lastHead || { x: -42, y: 40, z: -345 };
      const u = ((t + F.phase) % F.period) / F.dur;
      if (u >= 0 && u <= 1) {
        const g = this.sleigh; g.visible = true;
        const x = head.x - F.span / 2 + F.span * u;
        const dip = (u - 0.5) * (u - 0.5) * 40; // comes in high, swoops down past his face mid-pass
        g.position.set(x, head.y - 10 + dip + Math.sin(t * 3) * 0.6, head.z + 22);
        g.rotation.z = Math.sin(t * 3 + 1) * 0.04 - (u - 0.5) * 0.35;
        for (const l of this.legs) l.pivot.rotation.z = Math.sin(t * 11 + l.ph) * 0.6;
        this.deer.forEach((d, i) => { d.position.y = 0.9 + Math.sin(t * 6 + i) * 0.08; });
        this.sleighLights.forEach((l, i) => { const k = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 4 + i * 1.3)); l.mat.color.copy(l.base).multiplyScalar(k); });
        // sleigh bells: shaken in time with the gallop, fading in and out with the pass, panned with the sleigh
        if (this.onJingle && t >= (F.nextJingle || 0)) {
          F.nextJingle = t + 0.11 + Math.random() * 0.09 + (Math.random() < 0.12 ? 0.25 : 0);
          this.onJingle(Math.pow(Math.sin(Math.PI * u), 1.5), (u - 0.5) * 1.6);
        }
      } else this.sleigh.visible = false;
    }
    // the hat rides with the peeker (whose spot outside.update set this frame), nudged toward you
    if (this.hat) {
      const o = this.outside.over;
      this.hat.visible = o.visible;
      if (o.visible) {
        this.hat.position.copy(o.position);
        this.hat.position.y += this.hatOff.up;
        const toCam = new THREE.Vector3().subVectors(camera.position, o.position).setY(0).normalize();
        this.hat.position.addScaledVector(toCam, 0.6);
        const right = new THREE.Vector3(toCam.z, 0, -toCam.x);
        this.hat.position.addScaledVector(right, this.hatOff.side);
      }
    }
  }
}
