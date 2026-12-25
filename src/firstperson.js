import * as THREE from 'three';
import { landHeight } from './outside.js';

/*
  walk as pode: first person through the world he is building, at his own eye height.
  computer: click to look with the mouse, WASD or arrows to walk, shift to run, space to hop, click a thing to see what it is.
  phone: drag on the left to walk, drag on the right to look, tap a thing to see what it is.
  he stands on what he built (and on the room's floor), steps up small ledges, and can't walk through walls or buildings.
*/
const GROUND_Y = -0.31;
const R = 0.28, STEP = 0.45, WALK = 2.3, RUN = 5.2, JUMP = 4.4, G = 13, FAR = 170;

export class FirstPerson {
  /**
   * @param {object} o
   * @param {THREE.PerspectiveCamera} o.camera
   * @param {HTMLElement} o.dom the canvas
   * @param {() => THREE.Object3D[]} o.solids what he can stand on and bump into
   * @param {() => number} o.landK how tall the hills are (his world's look can flatten or hide them)
   * @param {(ev:{x:number,y:number}) => void} o.onPick a click or tap on something
   * @param {(on:boolean) => void} o.onChange
   */
  constructor({ camera, dom, solids, landK, onPick, onChange, eye = 0.8, keepOut }) {
    Object.assign(this, { camera, dom, solids, landK, onPick, onChange, eye, keepOut });
    this.on = false; this.pos = new THREE.Vector3(); this.vy = 0; this.yaw = 0; this.pitch = 0; this.grounded = true;
    this.keys = new Set(); this.ray = new THREE.Raycaster(); this.bob = 0;
    this.stick = null; this.look = null; this.list = [];
    this.touch = matchMedia('(pointer: coarse)').matches;
    this._hud();
    addEventListener('keydown', (e) => {
      if (!this.on || /input|textarea/i.test(document.activeElement?.tagName || '')) return;
      const k = e.key.toLowerCase();
      if (k === 'escape') { if (document.pointerLockElement !== this.dom) this.exit(); return; }
      this.keys.add(k);
      if (k === ' ' && this.grounded) { this.vy = JUMP; this.grounded = false; }
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => this.keys.clear());
    document.addEventListener('pointerlockchange', () => this._hint());
    document.addEventListener('mousemove', (e) => {
      if (!this.on || document.pointerLockElement !== this.dom) return;
      this.turn(e.movementX * 0.0022, e.movementY * 0.0022);
    });
    // mouse: the first click locks the pointer to look around; after that a click asks what's in the middle of the view
    dom.addEventListener('click', (e) => {
      if (!this.on || this.touch) return;
      if (document.pointerLockElement !== dom) { dom.requestPointerLock?.()?.catch?.(() => {}); return; }
      const r = dom.getBoundingClientRect(); this.onPick({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    });
    // fingers: left half is a stick to walk, right half drags to look, a quick tap anywhere asks what's there
    dom.addEventListener('pointerdown', (e) => {
      if (!this.on || e.pointerType === 'mouse') return;
      const r = dom.getBoundingClientRect(), left = e.clientX - r.left < r.width * 0.42;
      const t = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, at: performance.now() };
      if (left && !this.stick) { this.stick = t; this._knob(true, t); } else if (!this.look) this.look = t;
    });
    dom.addEventListener('pointermove', (e) => {
      if (!this.on) return;
      if (this.stick?.id === e.pointerId) { this.stick.x = e.clientX; this.stick.y = e.clientY; this._knob(true, this.stick); }
      if (this.look?.id === e.pointerId) { this.turn((e.clientX - this.look.x) * 0.0052, (e.clientY - this.look.y) * 0.0052); this.look.x = e.clientX; this.look.y = e.clientY; }
    });
    const up = (e) => {
      for (const k of ['stick', 'look']) {
        const t = this[k]; if (t?.id !== e.pointerId) continue;
        if (Math.hypot(e.clientX - t.x0, e.clientY - t.y0) < 8 && performance.now() - t.at < 350 && e.type === 'pointerup') this.onPick({ x: e.clientX, y: e.clientY });
        this[k] = null; if (k === 'stick') this._knob(false);
      }
    };
    dom.addEventListener('pointerup', up); dom.addEventListener('pointercancel', up);
  }
  turn(dx, dy) { this.yaw -= dx; this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch - dy)); }
  /** step into his body where he stands, facing where he faces */
  enter(at, facing) {
    if (this.on) return;
    this.saved = { fov: this.camera.fov, near: this.camera.near, p: this.camera.position.clone(), q: this.camera.quaternion.clone() };
    this.on = true; this.pos.copy(at); this.vy = 0; this.yaw = facing; this.pitch = -0.06;
    this.camera.fov = 70; this.camera.near = 0.05; this.camera.updateProjectionMatrix();
    this.refresh(); this.pos.y = this.groundAt(this.pos.x, this.pos.z, this.pos.y + 1);
    this.hud.style.display = 'block'; this._hint(); this.onChange?.(true);
  }
  exit() {
    if (!this.on) return;
    this.on = false; this.keys.clear(); this.stick = this.look = null; this._knob(false);
    if (document.pointerLockElement === this.dom) document.exitPointerLock();
    this.camera.fov = this.saved.fov; this.camera.near = this.saved.near; this.camera.updateProjectionMatrix();
    this.hud.style.display = 'none'; this.onChange?.(false);
  }
  /** what's solid: gathered on entering and whenever his world is rebuilt */
  refresh() {
    this.list = [];
    for (const root of this.solids()) root?.traverse?.((o) => { if (o.isMesh && o.visible !== false && !o.material?.transparent) this.list.push(o); });
  }
  /** the highest thing under his feet that he can step onto, or the land */
  groundAt(x, z, feet) {
    let g = GROUND_Y + landHeight(x, z) * (this.landK?.() ?? 1);
    this.ray.set(new THREE.Vector3(x, feet + STEP + 0.05, z), new THREE.Vector3(0, -1, 0)); this.ray.far = 60;
    for (const h of this.ray.intersectObjects(this.list, false)) { if (h.point.y > g) g = h.point.y; break; }
    return g;
  }
  /** is the way blocked over this little step, at knee and head height */
  blocked(from, dx, dz) {
    const len = Math.hypot(dx, dz); if (!len) return false;
    const dir = new THREE.Vector3(dx / len, 0, dz / len);
    this.ray.far = len + R;
    for (const y of [STEP + 0.04, this.eye * 0.6, this.eye]) {
      this.ray.set(new THREE.Vector3(from.x, from.y + y, from.z), dir);
      if (this.ray.intersectObjects(this.list, false).length) return true;
    }
    const nx = from.x + dx, nz = from.z + dz;
    return Math.hypot(nx, nz) > FAR || !!this.keepOut?.(nx, nz, from.y);
  }
  update(dt) {
    if (!this.on) return;
    const k = (a, b) => (this.keys.has(a) || this.keys.has(b) ? 1 : 0);
    let f = k('w', 'arrowup') - k('s', 'arrowdown'), s = k('d', 'arrowright') - k('a', 'arrowleft'), speed = this.keys.has('shift') ? RUN : WALK;
    if (this.stick) {
      const dx = this.stick.x - this.stick.x0, dy = this.stick.y - this.stick.y0, m = Math.min(1, Math.hypot(dx, dy) / 60);
      if (m > 0.12) { const a = Math.atan2(dx, -dy); f = Math.cos(a) * m; s = Math.sin(a) * m; speed = m > 0.92 ? RUN * 0.8 : WALK; }
    }
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    let mx = (fx * f - fz * s) * speed * dt, mz = (fz * f + fx * s) * speed * dt;
    const n = Math.hypot(f, s); if (n > 1) { mx /= n; mz /= n; }
    // slide along walls: try the whole step, then each half of it
    if (!this.blocked(this.pos, mx, mz)) { this.pos.x += mx; this.pos.z += mz; }
    else if (!this.blocked(this.pos, mx, 0)) this.pos.x += mx;
    else if (!this.blocked(this.pos, 0, mz)) this.pos.z += mz;
    // standing, falling, hopping
    const g = this.groundAt(this.pos.x, this.pos.z, this.pos.y);
    this.vy -= G * dt; this.pos.y += this.vy * dt;
    if (this.pos.y <= g) { this.pos.y = g; this.vy = 0; this.grounded = true; } else if (this.pos.y > g + 0.02) this.grounded = false;
    // a little waddle when he walks
    const moving = this.grounded && Math.hypot(mx, mz) > 1e-4;
    this.bob = moving ? this.bob + dt * (speed > WALK ? 13 : 9) : this.bob * 0.9;
    const c = this.camera;
    c.position.set(this.pos.x, this.pos.y + this.eye + (moving ? Math.abs(Math.sin(this.bob)) * 0.035 : 0), this.pos.z);
    c.rotation.set(this.pitch, this.yaw, moving ? Math.sin(this.bob) * 0.012 : 0, 'YXZ');
  }
  /** a spot just in front of his eyes, low in the view: his thoughts show up there */
  thoughtSpot(v) { return v.set(0, -0.32, -1.6).applyQuaternion(this.camera.quaternion).add(this.camera.position); }
  _hud() {
    const h = document.createElement('div'); h.id = 'fp-hud';
    h.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:30;display:none';
    h.innerHTML = '<div class="dot" style="position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px;border-radius:50%;background:#fff3b0;box-shadow:0 0 0 1.5px rgba(0,0,0,.55)"></div>'
      + '<div class="hint" style="position:absolute;left:50%;top:calc(96px + env(safe-area-inset-top));transform:translateX(-50%);transition:opacity .6s;max-width:calc(100vw - 24px);background:rgba(8,14,18,.82);color:#dfe9ec;border:1px solid #2d4a3c;border-radius:10px;padding:7px 12px;font:12.5px/1.4 ui-monospace,Menlo,monospace;text-align:center"></div>'
      + '<div class="ring" style="position:absolute;width:110px;height:110px;margin:-55px;border-radius:50%;border:2px solid rgba(255,243,176,.45);display:none"><div class="knob" style="position:absolute;left:50%;top:50%;width:44px;height:44px;margin:-22px;border-radius:50%;background:rgba(255,243,176,.5)"></div></div>'
      + '<button class="leave" style="position:absolute;right:12px;bottom:calc(14px + env(safe-area-inset-bottom));pointer-events:auto;background:rgba(8,14,18,.88);color:#fff3b0;border:1px solid #6a6030;border-radius:9px;padding:8px 12px;font:13px ui-monospace,Menlo,monospace;cursor:pointer">stop walking</button>';
    document.body.appendChild(h); this.hud = h;
    h.querySelector('.leave').addEventListener('click', () => this.exit());
    h.querySelector('.dot').style.display = this.touch ? 'none' : 'block';
    if (this.touch) h.querySelector('.hint').style.top = 'calc(170px + env(safe-area-inset-top))';
  }
  _hint() {
    const t = this.hud.querySelector('.hint');
    t.style.opacity = '1'; clearTimeout(this.hintT); this.hintT = setTimeout(() => { t.style.opacity = '0'; }, 9000);
    t.textContent = this.touch ? "you're pode. left thumb walks, right thumb looks, tap anything he built to see what it is"
      : document.pointerLockElement === this.dom ? "you're pode. WASD to walk, shift to run, space to hop, click what's in the middle to see what it is, Esc to let go of the mouse"
        : "you're pode. click to look around with the mouse, WASD or arrows to walk, Esc to stop walking";
  }
  _knob(show, t) {
    const ring = this.hud.querySelector('.ring'); ring.style.display = show ? 'block' : 'none'; if (!show) return;
    ring.style.left = t.x0 + 'px'; ring.style.top = t.y0 + 'px';
    const dx = t.x - t.x0, dy = t.y - t.y0, m = Math.hypot(dx, dy), c = m > 44 ? 44 / m : 1;
    ring.querySelector('.knob').style.transform = `translate(${dx * c}px, ${dy * c}px)`;
  }
}
