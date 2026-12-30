// the spirits of pode abode: every loop of pode's mind has a ghost of him at its own shrine. same body as his (made from his real model, never
// drawn separately), see-through, in the loop's colour. walk up or tap one to read what that loop is thinking and say which thoughts matter.
// what people say counts: api/_spirits.js puts it into what his loops read. the shrines are places in his land, so he keeps rebuilding them.
import * as THREE from 'three';
import { Pode } from './pode.js';
import { labelSprite } from './podeworld.js';
import { landHeight } from './outside.js';
import { glowTexture } from './materials.js';

const GROUND_Y = -0.31, SCALE = 0.8, T = (s) => window.podeZh?.t(s) || s;

/** his whole body as one piece, coloured in light and dark only, so a ghost costs one draw */
function ghostGeometry(look) {
  const p = new Pode(look); p.update?.(0.016, 0, new THREE.PerspectiveCamera()); p.root.updateMatrixWorld(true);
  const pos = [], nor = [], col = [], c = new THREE.Color(), v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
  p.root.traverse((o) => {
    if (!o.isMesh || o.name === 'outline' || !o.geometry?.attributes?.position || !o.material || [].concat(o.material)[0].side === THREE.BackSide || o === p.tongue || o === p.mouthOpen) return;
    for (let q = o; q; q = q.parent) if (!q.visible) return;
    const m = [].concat(o.material)[0]; if (m.blending === THREE.AdditiveBlending || (m.transparent && m.opacity < 0.6)) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color; nm.getNormalMatrix(o.matrixWorld);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); pos.push(v.x, v.y, v.z);
      if (N) n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); else n.set(0, 1, 0); nor.push(n.x, n.y, n.z);
      c.copy(m.color || c.set('#fff')); if (C) { c.r *= C.getX(i); c.g *= C.getY(i); c.b *= C.getZ(i); }
      // 1 = lit (eyes), 0.55 = skin, 0 = ink, pupils and spots
      const yellow = c.r > 0.6 && c.g > 0.4 && c.b < 0.35, l = c.r * 0.3 + c.g * 0.6 + c.b * 0.1; col.push(yellow ? 1 : l < 0.035 ? 0 : l < 0.14 ? 0.3 : 0.55);
    }
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('lum', new THREE.Float32BufferAttribute(col, 1));
  g.computeBoundingBox(); return g;
}
const material = (tint, h, seed) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: true, uniforms: { t: { value: 0 }, tint: { value: new THREE.Color(tint) }, h: { value: h }, seed: { value: seed }, on: { value: 0 } },
  vertexShader: `attribute float lum; varying float vL; varying vec3 vN; varying vec3 vE; varying float vY; uniform float t; uniform float h; uniform float seed;
    void main(){ vL = lum; vec3 p = position; vY = p.y / h; float k = 1.0 - smoothstep(0.0, 0.5, vY); p.x += sin(p.y * 9.0 + t * 2.1 + seed) * 0.045 * k; p.z += cos(p.y * 8.0 + t * 1.7 + seed) * 0.04 * k;
      vec4 mv = modelViewMatrix * vec4(p, 1.0); vN = normalize(normalMatrix * normal); vE = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying float vL; varying vec3 vN; varying vec3 vE; varying float vY; uniform vec3 tint; uniform float on; uniform float t; uniform float seed;
    void main(){ float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vE))), 1.7); float eye = step(0.9, vL), dark = 1.0 - smoothstep(0.0, 0.5, vL);
      vec3 body = mix(vec3(0.80, 0.95, 0.92), tint, 0.45) * (0.72 + 0.28 * smoothstep(-0.2, 0.9, vN.y)); vec3 c = mix(body, tint * 0.22, dark * 0.85); c = mix(c, vec3(1.0, 0.9, 0.35), eye); c += mix(tint, vec3(1.0), 0.35) * rim * (0.55 + on * 0.35);
      float a = mix(0.46, 0.9, max(eye, dark * 0.75)) + rim * 0.38 + on * 0.1; a *= smoothstep(0.02, 0.36, vY + 0.03 * sin(t * 2.0 + seed)); gl_FragColor = vec4(c, clamp(a, 0.0, 0.96)); }`,
});

export class Spirits {
  constructor({ scene, camera, world, look, visit, sound }) {
    Object.assign(this, { camera, world, look, visit, sound }); this.group = new THREE.Group(); this.group.name = 'spirits'; scene.add(this.group); this.list = []; this.data = []; this.you = {}; this.at = null; this.need = 2; this.busy = false;
    this.panel(); document.getElementById('btn-spirits')?.addEventListener('click', (e) => { e.currentTarget.blur(); if (this.at) this.close(); else this.open(this.last || this.order()[0]); });
    this.load();
  }
  setLook(look) { this.look = look; this.geo?.dispose(); this.geo = null; this.place(); }
  async load() {
    try { const j = await (await fetch('/api/world?mod=spirits', { cache: 'no-store' })).json(); if (Array.isArray(j?.spirits)) { this.data = j.spirits; this.you = j.you || {}; this.need = j.rule?.people || 2; this.off = j.enabled === false; } } catch { this.off = true; }
    this.place(); if (this.at) this.draw();
  }
  of(k) { return this.data.find((s) => s.k === k); }
  /** left to right across his land, so next and back walk you through them */
  order() { const p = this.list.slice().sort((a, b) => a.home.x - b.home.x).map((s) => s.k); return p.length ? p : this.data.map((s) => s.k); }
  /** a ghost beside every shrine standing in his land right now */
  place() {
    const spots = this.world.group.children.filter((g) => g.userData.placed?.spirit); if (!spots.length || !this.data.length) return;
    this.geo ||= ghostGeometry(this.look); const h = this.geo.boundingBox.max.y || 1.4;
    for (const s of this.list) { s.mesh.material.dispose(); s.label.material.map.dispose(); s.label.material.dispose(); s.halo.material.dispose(); } this.group.clear(); this.list = [];
    for (const g of spots) {
      const k = g.userData.placed.spirit, d = this.of(k); if (!d) continue; const seed = this.list.length * 1.7;
      const root = new THREE.Group(), a = g.rotation.y, lx = 1.5, lz = 0.5, x = g.position.x + Math.cos(a) * lx + Math.sin(a) * lz, z = g.position.z - Math.sin(a) * lx + Math.cos(a) * lz;
      root.position.set(x, Math.max(GROUND_Y + landHeight(x, z) * (this.world.heightK ?? 1), g.position.y) + 0.16, z);
      const mesh = new THREE.Mesh(this.geo, material(d.tint, h, seed)); mesh.scale.setScalar(SCALE); mesh.userData.spirit = k; mesh.renderOrder = 2; root.add(mesh);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: d.tint, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.3 })); halo.scale.set(2.8, 2.8, 1); halo.position.y = h * SCALE * 0.5; halo.raycast = () => {}; root.add(halo);
      const label = labelSprite(d.tag || d.label); label.position.y = h * SCALE + 0.5; label.scale.set(1.5, 0.375, 1); label.raycast = () => {}; root.add(label);
      this.group.add(root); this.list.push({ k, root, mesh, halo, label, seed, y0: root.position.y, home: new THREE.Vector3(g.position.x, g.position.y, g.position.z), on: 0, hop: 0 });
    }
  }
  update(dt, t) {
    const c = this.camera.position;
    for (const s of this.list) {
      const d = Math.hypot(c.x - s.root.position.x, c.z - s.root.position.z); s.root.visible = d < 170; if (!s.root.visible) continue;
      s.hop = Math.max(0, s.hop - dt * 1.4); s.root.position.y = s.y0 + Math.sin(t * 1.3 + s.seed) * 0.07 + Math.sin(s.hop * Math.PI) * 0.35;
      const want = d < 26 ? Math.atan2(c.x - s.root.position.x, c.z - s.root.position.z) : 0; let e = want - s.mesh.rotation.y; e = Math.atan2(Math.sin(e), Math.cos(e)); s.mesh.rotation.y += e * Math.min(1, dt * 2.2);
      s.on += ((this.at === s.k ? 1 : 0) - s.on) * Math.min(1, dt * 4); const u = s.mesh.material.uniforms; u.t.value = t; u.on.value = s.on; s.halo.material.opacity = 0.24 + 0.06 * Math.sin(t * 1.1 + s.seed) + s.on * 0.22; s.label.visible = d < 24 && this.at !== s.k;
    }
  }
  panel() {
    const el = this.el = document.createElement('section'); el.id = 'spirit'; el.hidden = true; el.setAttribute('role', 'dialog'); el.setAttribute('aria-labelledby', 'spirit-h');
    el.innerHTML = '<button class="x" type="button" aria-label="close">×</button><header><h2 id="spirit-h"></h2><p class="hi"></p></header><div class="ask"></div><ul></ul><footer><button class="nav" data-d="-1" type="button" aria-label="previous spirit">‹</button><div class="dots"></div><button class="nav" data-d="1" type="button" aria-label="next spirit">›</button></footer>';
    document.body.append(el); el.querySelector('.x').addEventListener('click', () => this.close());
    el.querySelectorAll('.nav').forEach((b) => b.addEventListener('click', () => { const o = this.order(), i = o.indexOf(this.at); this.open(o[(i + Number(b.dataset.d) + o.length) % o.length]); }));
    el.addEventListener('pointerdown', (e) => e.stopPropagation()); el.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.at) { this.close(); e.stopImmediatePropagation(); } }, true);
  }
  open(k) {
    if (!this.of(k)) { if (!this.data.length) this.load(); return; } const fresh = this.at !== k; this.at = this.last = k; this.el.hidden = false; document.body.classList.add('at-spirit'); this.sound?.(); this.draw(); this.el.querySelector('ul').scrollTop = 0;
    const s = this.list.find((x) => x.k === k); if (s) { s.hop = 1; if (fresh) this.visit(s.home); }
    if (Date.now() - (this.got || 0) > 30e3) { this.got = Date.now(); this.load(); }
  }
  close() { if (!this.at) return; this.at = null; this.el.hidden = true; document.body.classList.remove('at-spirit'); }
  draw() {
    const s = this.of(this.at), el = this.el, $ = (q) => el.querySelector(q), mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }; if (!s) return;
    el.style.setProperty('--tint', s.tint); $('h2').textContent = s.label; $('.hi').textContent = s.hi;
    $('.ask').textContent = this.off ? 'the spirits are quiet right now. try again in a minute.' : s.t.length ? 'what this loop is thinking. which of these should he keep chasing?' : 'nothing on its mind right now. come back in a while.';
    const row = (t) => {
      const li = mk('li', t.is || ''); li.append(mk('p', '', t.text)); const mine = this.you[t.id] || 0;
      for (const [v, word, n] of [[1, 'this matters', t.up], [-1, 'let it go', t.down]]) { const b = mk('button', 'v', `${v > 0 ? '▲' : '▽'} ${T(word)}${n ? ` ${n}` : ''}`); b.type = 'button'; b.setAttribute('aria-pressed', String(mine === v)); b.disabled = this.busy; b.addEventListener('click', () => this.vote(s, t, mine === v ? 0 : v)); li.append(b); }
      const net = t.up - t.down, st = t.is === 'lifted' ? 'his loops look here first' : t.is === 'gone' ? 'let go: his loops skip it' : net < 0 ? `${this.need + net} more to let it go` : ''; if (st) li.append(mk('span', 'st', st)); return li;
    };
    $('ul').replaceChildren(...[...s.t, ...s.gone].map(row));
    $('.dots').replaceChildren(...this.order().map((k) => { const o = this.of(k), b = mk('button'); b.type = 'button'; b.style.background = o.tint; b.title = o.label; b.setAttribute('aria-label', o.label); b.setAttribute('aria-current', String(k === this.at)); b.addEventListener('click', () => this.open(k)); return b; }));
  }
  async vote(s, t, v) {
    if (this.busy) return; this.busy = true; let r = null;
    try { r = await (await fetch('/api/world?mod=spirits', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ k: s.k, id: t.id, v }) })).json(); } catch { /* said below */ }
    this.busy = false;
    if (r?.ok) {
      Object.assign(t, { up: r.up, down: r.down, is: r.is }); this.you[t.id] = r.you; this.sound?.(); const g = this.list.find((x) => x.k === s.k); if (g && v) g.hop = 1;
      if (r.is === 'gone' && s.t.includes(t)) { s.t.splice(s.t.indexOf(t), 1); s.gone.unshift(t); } else if (r.is !== 'gone' && s.gone.includes(t)) { s.gone.splice(s.gone.indexOf(t), 1); s.t.push(t); }
    }
    if (this.at !== s.k) return; this.draw(); if (!r?.ok) this.el.querySelector('.ask').textContent = r?.why || "that didn't reach him. try again.";
  }
}
