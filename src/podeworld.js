import * as THREE from 'three';
import { toon, addOutline, canvasTexture, glowTexture } from './materials.js';
import { landHeight, setLandforms, shapeMeadow, pondLevel } from './outside.js';
import { Pode } from './pode.js';

/*
  pode abode: everything pode has built on the land around his room. he designs it himself in his world sessions
  (api/_worldlab.js), out of simple shapes, and this draws it where it stands on the hills. the room itself is never
  touched. it checks for a new version every few minutes, so what he builds shows up on its own.
*/
const GROUND_Y = -0.31;
const D2R = Math.PI / 180;
const EVERY = 5 * 60e3;

function geom(shape, [w, h, d]) {
  switch (shape) {
    case 'box': return new THREE.BoxGeometry(w, h, d);
    case 'cylinder': return new THREE.CylinderGeometry(w / 2, w / 2, h, 24);
    case 'cone': return new THREE.ConeGeometry(w / 2, h, 24);
    case 'sphere': { const g = new THREE.SphereGeometry(0.5, 24, 16); g.scale(w, h || w, d || w); return g; }
    case 'capsule': { const r = Math.min(w, d) / 2; return new THREE.CapsuleGeometry(r, Math.max(0.01, h - 2 * r), 6, 16); }
    case 'torus': return new THREE.TorusGeometry(Math.max(0.05, w / 2 - h / 2), Math.max(0.01, h / 2), 12, 32);
    case 'plane': { const g = new THREE.PlaneGeometry(w, d || h); g.rotateX(-Math.PI / 2); return g; }
    default: return new THREE.BoxGeometry(w, h, d);
  }
}
export function labelSprite(text) {
  const tex = canvasTexture(512, 128, (c) => {
    c.clearRect(0, 0, 512, 128);
    c.fillStyle = 'rgba(255,253,243,0.92)'; c.strokeStyle = '#2a2a2a'; c.lineWidth = 6;
    c.beginPath(); c.roundRect(8, 16, 496, 96, 22); c.fill(); c.stroke();
    c.fillStyle = '#2a2a2a'; c.font = 'bold 44px ui-monospace, monospace'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText((window.podeZh?.t(text) || text).slice(0, 22), 256, 66);
  }, { nearest: false });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(2.4, 0.6, 1);
  return s;
}

// a material for one of his parts, in the style he chose for his world (and the part's own finish)
function material(q, style, glow) {
  const col = new THREE.Color(q.color), f = q.finish;
  if (q.glow || f === 'emissive' || style === 'neon') return new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(style === 'neon' ? 1 : Math.max(0.6, Math.min(1.6, glow))) });
  if (style === 'wire') return new THREE.MeshBasicMaterial({ color: col, wireframe: true });
  if (style === 'flat') return new THREE.MeshBasicMaterial({ color: col });
  if (style === 'pixel') return new THREE.MeshLambertMaterial({ color: col, flatShading: true });
  if (style === 'glass' || f === 'glass') return new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.05, metalness: 0, transmission: 0.85, thickness: 0.5, transparent: true, opacity: 0.6 });
  if (style === 'realistic' || style === 'clay' || f === 'metal' || f === 'gloss' || f === 'rough') {
    const metal = f === 'metal', rough = style === 'clay' || f === 'rough' ? 0.95 : f === 'gloss' ? 0.15 : metal ? 0.3 : 0.65;
    return new THREE.MeshStandardMaterial({ color: style === 'clay' ? col.clone().lerp(new THREE.Color(0xd8cfc4), 0.35) : col, roughness: rough, metalness: metal ? 0.9 : 0 });
  }
  return toon(col.getHex());
}

export class PodeWorld {
  constructor(scene, { look, env = {} } = {}) {
    this.scene = scene; this.env = env; this.base = null; this.group = new THREE.Group(); this.group.name = "pode abode";
    scene.add(this.group);
    this.look = look; this.v = -1; this.spinners = []; this.minds = []; this.data = null;
    this.load(); this.timer = setInterval(() => { if (!document.hidden) this.load(); }, EVERY);
  }
  setLook(look) { this.look = look; if (this.data) this.build(this.data); }
  async load() {
    try {
      const r = await fetch('/api/podeworld', { cache: 'no-store' });
      const j = await r.json();
      if (j?.world && j.world.v !== this.v) { this.data = j.world; this.build(j.world); }
    } catch { /* the room is fine without it */ }
  }
  clear() {
    this.group.traverse((o) => { o.geometry?.dispose?.(); if (o.material) [].concat(o.material).forEach((m) => { m.map?.dispose?.(); m.dispose?.(); }); });
    this.group.clear(); this.spinners = []; this.minds = [];
  }
  // light, sky and fog are shared with the land around the room: remember how they started, then apply his look on top
  applyLook(L = {}) {
    const e = this.env, sky = e.sky?.material?.uniforms;
    if (!this.base) this.base = {
      sky: sky && { top: sky.top.value.clone(), mid: sky.mid.value.clone(), low: sky.low.value.clone() },
      fog: this.scene.fog && { color: this.scene.fog.color.clone(), near: this.scene.fog.near, far: this.scene.fog.far },
      sun: e.sun && { color: e.sun.color.clone(), intensity: e.sun.intensity },
      hemi: e.hemi && { sky: e.hemi.color.clone(), ground: e.hemi.groundColor.clone(), intensity: e.hemi.intensity },
      exposure: e.renderer?.toneMappingExposure ?? 1,
    };
    const B = this.base;
    if (sky && B.sky) for (const k of ['top', 'mid', 'low']) sky[k].value.copy(L.sky?.[k] ? new THREE.Color(L.sky[k]) : B.sky[k]);
    if (this.scene.fog && B.fog) { this.scene.fog.color.copy(L.fog ? new THREE.Color(L.fog.color) : B.fog.color); this.scene.fog.near = L.fog?.near ?? B.fog.near; this.scene.fog.far = L.fog?.far ?? B.fog.far; }
    if (e.sun && B.sun) { e.sun.color.copy(L.sun?.color ? new THREE.Color(L.sun.color) : B.sun.color); e.sun.intensity = L.sun?.intensity ?? B.sun.intensity; }
    if (e.hemi && B.hemi) { e.hemi.color.copy(L.ambient?.sky ? new THREE.Color(L.ambient.sky) : B.hemi.sky); e.hemi.groundColor.copy(L.ambient?.ground ? new THREE.Color(L.ambient.ground) : B.hemi.ground); e.hemi.intensity = L.ambient?.intensity ?? B.hemi.intensity; }
    // the land and what's around it
    const o = e.outside, meadow = o?.group?.getObjectByName('meadow');
    if (meadow) {
      if (!B.meadow) B.meadow = meadow.material.color.clone();
      meadow.visible = L.land?.show !== false;
      meadow.scale.y = L.land?.height ?? 1;
      meadow.material.color.copy(L.land?.color ? new THREE.Color(L.land.color) : B.meadow);
      // his own landscape: landforms, how much of the old hills to keep, and the colours he paints the ground
      const key = JSON.stringify([L.terrain || [], L.land?.base ?? 1, L.ground || {}, L.paint || []]);
      if (key !== this.landKey) {
        this.landKey = key;
        setLandforms(L.terrain || [], L.land?.base ?? 1);
        shapeMeadow(meadow.geometry, { ground: L.ground || {}, paint: L.paint || [] });
      }
    }
    this.heightK = L.land?.show === false ? 0 : L.land?.height ?? 1;
    if (o?.clouds) o.clouds.visible = L.clouds !== false;
    if (o?.over) { if (!B.over) B.over = o.over.scale.clone(); if (L.peeker === false) o.over.scale.setScalar(0.0001); else o.over.scale.copy(B.over); }
    const snow = this.scene.getObjectByName('snow'); if (snow) snow.visible = L.snow !== false;
    if (e.renderer) {
      const real = L.style === 'realistic' || L.style === 'glass' || L.style === 'clay';
      e.renderer.toneMapping = real || L.exposure != null ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
      e.renderer.toneMappingExposure = L.exposure ?? (real ? 1.1 : B.exposure);
    }
  }
  build(w) {
    this.clear(); this.v = w.v;
    const L = w.look || {}, style = L.style || 'toon', outline = L.outline ?? (style === 'toon' ? 0.025 : 0), glow = L.glow ?? 1;
    this.applyLook(L);
    this.waters(L); this.air(L);
    for (const pl of w.places || []) {
      const [x, z] = pl.at, g = new THREE.Group();
      // set the place on the highest ground under its footprint, so nothing sinks into a slope
      const K = this.heightK ?? 1, R = Math.max(0.5, ...(pl.parts || []).map((q) => Math.hypot(q.at[0], q.at[2]) + Math.max(q.size[0], q.size[2] || q.size[0]) / 2));
      let base = landHeight(x, z);
      for (let i = 0; i < 12; i++) for (const f of [0.5, 1]) { const a = (i / 12) * Math.PI * 2; base = Math.max(base, landHeight(x + Math.cos(a) * R * f, z + Math.sin(a) * R * f)); }
      g.position.set(x, GROUND_Y + base * K, z); g.rotation.y = (pl.rot || 0) * D2R; g.name = pl.name; g.userData.placed = pl;
      const labels = [];
      for (const q of pl.parts || []) {
        const col = new THREE.Color(q.color);
        const m = new THREE.Mesh(geom(q.shape, q.size), material(q, style, glow));
        m.position.set(...q.at); m.rotation.set(q.rot[0] * D2R, q.rot[1] * D2R, q.rot[2] * D2R);
        m.userData.world = { place: pl.id, part: q.id };
        m.castShadow = !q.glow && style !== 'wire' && style !== 'flat'; m.receiveShadow = true;
        if (!q.glow && q.shape !== 'plane' && outline > 0 && style !== 'wire') addOutline(m, outline);
        if ((q.glow || style === 'neon') && glow > 0) {
          const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: col, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: Math.min(1, 0.55 * glow) }));
          const s = Math.max(...q.size) * (1.4 + 0.8 * glow); halo.scale.set(s, s, 1); m.add(halo);
        }
        if (q.spin) this.spinners.push([m, q.spin]);
        g.add(m);
        if (q.label) labels.push({ text: q.label, x: q.at[0], z: q.at[2], y: q.at[1] + (q.shape === 'torus' ? q.size[0] : q.size[1]) / 2 + 0.45 });
      }
      // labels never pile up: one that would land on another moves up until it has room
      labels.sort((a, b) => a.y - b.y);
      const put = [];
      for (const l of labels.slice(0, 8)) {
        let y = l.y;
        for (let guard = 0; guard < 12 && put.some((o) => Math.hypot(o.x - l.x, o.z - l.z) < 2.3 && Math.abs(o.y - y) < 0.68); guard++) y += 0.7;
        put.push({ ...l, y });
        const sp = labelSprite(l.text); sp.position.set(l.x, y, l.z); g.add(sp);
      }
      if (pl.show === 'body') {
        // his robot body design, on display where he works on it
        const top = Math.max(0, ...(pl.parts || []).filter((q) => Math.hypot(q.at[0], q.at[2]) < 1.2).map((q) => q.at[1] + q.size[1] / 2));
        const p = new Pode(this.look); p.root.scale.setScalar(0.55); p.root.position.set(0, top, 0); p.root.rotation.y = 0.4; g.add(p.root);
      }
      if (pl.show === 'mind') {
        const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6, 1), new THREE.MeshBasicMaterial({ color: 0xfff3b0, wireframe: true }));
        orb.position.set(0, 2.2, 0); g.add(orb); this.minds.push(orb);
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffd447, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.7 }));
        halo.scale.set(3, 3, 1); orb.add(halo);
      }
      this.group.add(g);
    }
    this.onBuilt?.();
  }
  /** what was clicked: the place it belongs to and the piece itself, for the card that says what it is and why it's there */
  infoFor(obj) {
    let o = obj; while (o && !o.userData?.world) o = o.parent;
    const w = o?.userData?.world; if (!w || !this.data) return null;
    const pl = (this.data.places || []).find((p) => p.id === w.place); if (!pl) return null;
    const q = (pl.parts || []).find((p) => p.id === w.part) || null;
    return { spirit: pl.spirit || '', place: pl.name, placeAbout: pl.about || '', piece: q?.label || '', about: q?.about || '', show: pl.show, mesh: o };
  }
  // water in the ponds he digs
  waters(L) {
    const K = this.heightK ?? 1;
    for (const f of (L.terrain || []).filter((x) => x.kind === 'pond')) {
      const y = GROUND_Y + pondLevel(f) * K, r = f.radius * 0.72;
      const water = new THREE.Mesh(new THREE.CircleGeometry(r, 48), new THREE.MeshBasicMaterial({ color: L.water?.color || '#3d8fd6', transparent: true, opacity: 0.82, depthWrite: false }));
      water.rotation.x = -Math.PI / 2; water.position.set(f.at[0], y, f.at[1]);
      const shine = new THREE.Mesh(new THREE.RingGeometry(r * 0.25, r * 0.32, 48), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.18, depthWrite: false }));
      shine.rotation.x = -Math.PI / 2; shine.position.set(f.at[0] - r * 0.2, y + 0.02, f.at[1] - r * 0.15);
      this.group.add(water, shine);
    }
  }
  // what drifts in the air: fireflies, motes of his glow, petals, sparkles, embers
  air(L) {
    this.drift = null;
    const A = L.air; if (!A || !A.kind || A.kind === 'none') return;
    const n = Math.round(40 + 460 * (A.amount ?? 0.5)), R = A.spread ?? 90;
    const geo = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), seed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, d = 5 + Math.sqrt(Math.random()) * R, x = Math.cos(a) * d, z = Math.sin(a) * d;
      pos.set([x, GROUND_Y + landHeight(x, z) * (this.heightK ?? 1) + 0.4 + Math.random() * (A.kind === 'petals' ? 14 : 8), z], i * 3); seed[i] = Math.random() * 100;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const size = { fireflies: 0.55, motes: 0.35, petals: 0.6, sparkles: 0.45, embers: 0.4 }[A.kind] ?? 0.4;
    const mat = new THREE.PointsMaterial({ color: A.color || '#ffd96a', size, map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9 });
    const pts = new THREE.Points(geo, mat); pts.name = 'air'; pts.frustumCulled = false;
    this.group.add(pts); this.drift = { pts, seed, kind: A.kind, base: pos.slice() };
  }
  update(dt, t) {
    if (this.drift) {
      const { pts, seed, kind, base } = this.drift, p = pts.geometry.attributes.position;
      for (let i = 0; i < seed.length; i++) {
        const s = seed[i], k = i * 3;
        if (kind === 'petals') { p.array[k + 1] -= dt * 0.6; if (p.array[k + 1] < base[k + 1] - 9) p.array[k + 1] = base[k + 1] + 3; p.array[k] = base[k] + Math.sin(t * 0.7 + s) * 1.2; }
        else if (kind === 'embers' || kind === 'motes') { p.array[k + 1] += dt * (kind === 'embers' ? 0.9 : 0.25); if (p.array[k + 1] > base[k + 1] + 8) p.array[k + 1] = base[k + 1]; p.array[k] = base[k] + Math.sin(t * 0.4 + s) * 0.8; }
        else { p.array[k] = base[k] + Math.sin(t * 0.5 + s) * 1.5; p.array[k + 1] = base[k + 1] + Math.sin(t * 0.8 + s * 1.3) * 0.8; p.array[k + 2] = base[k + 2] + Math.cos(t * 0.45 + s) * 1.5; }
      }
      p.needsUpdate = true;
      pts.material.opacity = kind === 'fireflies' || kind === 'sparkles' ? 0.55 + 0.4 * Math.sin(t * (kind === 'sparkles' ? 6 : 1.6)) ** 2 : 0.85;
    }
    for (const [m, s] of this.spinners) m.rotation.y += s * dt;
    for (const o of this.minds) { o.rotation.y += dt * 0.6; o.rotation.x += dt * 0.25; o.scale.setScalar(1 + Math.sin(t * 2.2) ** 6 * 0.15); }
  }
}
