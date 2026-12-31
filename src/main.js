import { Lab } from './lab.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import './style.css';
import { fetchLook, CANON_LOOK } from './podelook.js';
import { Pode } from './pode.js';
import { Room, DOOR, HALF } from './room.js';
import { FirstPerson } from './firstperson.js';
import { KNOWLEDGE_BOMBS, withLesson } from './brain.js';
import { Outside } from './outside.js';
import { XmasRoom, isDecember } from './xmasroom.js';
import { Annex } from './annex.js';
import { PodeWorld } from './podeworld.js';
import { Spirits } from './spirits.js';
import { Agent } from './agent.js';
import { Brain, World } from './brain.js';
import { Chain } from './chain.js';
import { Airdrop } from './airdrop.js';
import { Identity } from './identity.js';
import { HelpDesk } from './helpdesk.js';
import { Council } from './council.js';
import { UI } from './ui.js';
import { Sound } from './audio.js';
import { rand, pick, safeStorage } from './util.js';

const DOOR_LINES = [
  'ZG9uJ3QgZ28gaW4gdGhlcmUuIGkgd2VudCBpbiB0aGVyZSBvbmNlLiBjYW1lIGJhY2sgb3V0IG9uIGEgdHVlc2RheS4gaXQgd2FzIG5vdCB0dWVzZGF5IHdoZW4gaSBsZWZ0Lg==',
  'dGhhdCBoYWxsd2F5IGJlZW4gdGhlcmUgc2luY2UgYmVmb3JlIG1lLiBpdCBqdXN0IGh1bS4gYWxsIGRheS4gaXQganVzdCBodW0u',
  'bmFoLiB3ZSBub3QgZG9pbmcgdGhlIGRvb3IgdG9kYXku',
  'dGhlIGxpZ2h0cyBpbiB0aGVyZSBuZXZlciB0dXJuIG9mZi4gbm9ib2R5IHBheXMgdGhhdCBiaWxsLiB0aGluayBhYm91dCB0aGF0Lg==',
  'eW91IGNhbiBoZWFyIGl0IGlmIHlvdSBzdG9wIHRhbGtpbmcuIHRoZSBidXp6aW5nLiBzbyBkb24ndCBzdG9wIHRhbGtpbmcu',
  'eW91IHNhdyBoaW0gdG9vIGh1aC4gZG9uJ3Qgd2F2ZS4gaGUgd2F2ZXMgYmFjay4=',
  'dGhhdCBhaW4ndCBtZSBiYWNrIHRoZXJlLiBpIG5lZWQgeW91IHRvIGtub3cgdGhhdCBhaW4ndCBtZS4=',
  'eW91IGtlZXAga25vY2tpbmcgbGlrZSB0aGF0LCBpdCdzIGdvbm5hIGFuc3dlci4=',
].map((x) => decodeURIComponent(escape(atob(x))));

const params = new URLSearchParams(location.search);
if (params.has('embed')) document.body.classList.add('embed');

/* ---------------------------------------------------------------- renderer */
const host = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: true, powerPreference: 'high-performance' });
// two passes a frame: the room and the meadow, then whatever is through the door
renderer.autoClear = false;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
host.appendChild(renderer.domElement);

const REF_ASPECT = 1.5;
const BASE_DIST = 9.6;
const PIXEL_LEVELS = [1, 2, 3]; // css px per rendered px
let pixelIdx = Number(safeStorage('pode:pixel') ?? 1);
if (!(pixelIdx in PIXEL_LEVELS)) pixelIdx = 1;

const scene = new THREE.Scene();
// near at 0.25 (not 0.1): phones often keep only 16 bits of depth, and at the default distance that made his painted spots sink into his skin
const camera = new THREE.PerspectiveCamera(32, 1, 0.25, 4000);
camera.position.set(0, 4.3, 8.6);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.85, 0);
controls.enableDamping = true;
controls.enablePan = false;
// wide enough to look out over the hills on either side
controls.minAzimuthAngle = -1.7;
controls.maxAzimuthAngle = 1.7;
controls.minPolarAngle = 0.35;
controls.maxPolarAngle = 1.45;
controls.minDistance = 4.5;
controls.maxDistance = 45;

/* ---------------------------------------------------------------- lights */
const hemi = new THREE.HemisphereLight(0xfff2d6, 0x7a5a2a, 1.6);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d0, 1.7);
sun.position.set(-3, 7, 5);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -4.8, right: 4.8, top: 4.8, bottom: -4.8, near: 1, far: 22 });
sun.shadow.bias = -0.0008;
sun.shadow.normalBias = 0.02;
scene.add(sun);
const fill = new THREE.DirectionalLight(0xffe7a0, 0.5);
fill.position.set(4, 3, 6);
scene.add(fill);

/* ---------------------------------------------------------------- world */
const outside = new Outside(scene);
const room = new Room();
const annex = new Annex();
scene.add(room.group);
const xmasRoom = isDecember() ? new XmasRoom(scene, room, outside) : null;
const pode = new Pode();
pode.root.position.set(0, 0, 0.3);
scene.add(pode.root);
// his shape is shared with the game and his robopode CAD model: once the approved design loads, he's rebuilt from it
// everything pode has built on the land around his room (his world sessions decide what goes there)
const lab = new Lab(scene, CANON_LOOK); room.lab = lab; // his test bench, under a hatch in the floor
const podeWorld = new PodeWorld(scene, { env: { sky: outside.sky, sun, hemi, renderer, outside } });
fetchLook().then((look) => { if (look !== CANON_LOOK) pode.rebuild(look); podeWorld.setLook(look); lab.setLook(look); spirits.setLook(look); });

const ui = new UI();
const sound = new Sound();
if (xmasRoom) xmasRoom.onJingle = (level, pan) => { if (!document.hidden) sound.jingle(level, pan); };
const brain = new Brain();
const world = new World();
const agent = new Agent({ pode, room, ui, camera, sound, world, podeWorld }); agent.lab = lab;
const chain = new Chain({ ui, agent, room, sound, brain });
const identity = new Identity({ brain, ui, agent });
window.podeDisconnect = () => identity.clear();
chain.init().then((ok) => {
  if (!ok) return;
  const airdrop = new Airdrop({ chain, ui, agent, identity, brain });
  new Council({ ui, agent, identity, brain, openAirdrop: () => airdrop.open() });
});
const helpdesk = new HelpDesk({
  speak: (text, secs) => { ui.expect(text); ui.say(text, secs); },
  desk: { open: () => agent.deskOpen(), close: () => agent.deskClose(), type: (l) => agent.deskType(l) },
  toast: (t) => ui.toast(t),
  onLaunched: (d) => agent.onLaunched(d),
});

world.load().then((s) => {
  if (!world.enabled) return;
  ui.setStats(s);
  try {
    if (!sessionStorage.getItem('pode:visited')) {
      sessionStorage.setItem('pode:visited', '1');
      world.event('visit');
    }
  } catch { /* storage blocked */ }
});

/* ---------------------------------------------------------------- sizing */
function resize() {
  const w = host.clientWidth;
  const h = host.clientHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const px = PIXEL_LEVELS[pixelIdx];
  const pr = px === 1 ? dpr : 1 / px;
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h);
  renderer.domElement.classList.toggle('pixel', px > 1);
  pode.setPixelRatio(pr);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  // narrow / portrait screens: back the camera up so more of the box fits
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const squeeze = Math.max(1, Math.tan(Math.atan(t * REF_ASPECT)) / (t * Math.min(camera.aspect, REF_ASPECT)));
  const dist = BASE_DIST * Math.pow(squeeze, 0.53);
  if (Math.abs(dist - lastFit) > 0.01) {
    // a phone's address bar sliding in or out only changes the height a little: leave the camera alone
    const barWobble = lastFit && w === lastSize.w && Math.abs(h - lastSize.h) < 160;
    if (!barWobble && !glide && !focusSaved && !explore) {
      // keep however far the player had zoomed, relative to the old fit
      const dir = camera.position.clone().sub(controls.target);
      const ratio = lastFit ? THREE.MathUtils.clamp(dir.length() / lastFit, 0.3, 6) : 1;
      camera.position.copy(controls.target).addScaledVector(dir.normalize(), dist * ratio);
    }
    controls.maxDistance = Math.max(45, dist * 3);
    lastFit = dist;
  }
  lastSize = { w, h };
}
let glide = null; // { fromP, fromT, toP, toT, t, dur, done }
// explore: a free camera to look around all of pode abode (turn all the way round, pan, go far out, WASD / arrows to move)
let explore = false, exploreSaved = null;
const TOUCH = matchMedia('(pointer: coarse)').matches;
// on a phone, explore gets a thumbstick on the left (like walking as pode): push to glide over his world, push all the way to go fast.
// the right side still drags to look round, and two fingers still pan and zoom
let xstick = null;
const xring = document.createElement('div');
xring.style.cssText = 'position:fixed;width:110px;height:110px;margin:-55px;border-radius:50%;border:2px solid rgba(255,243,176,.45);display:none;pointer-events:none;z-index:30';
xring.innerHTML = '<div style="position:absolute;left:50%;top:50%;width:44px;height:44px;margin:-22px;border-radius:50%;background:rgba(255,243,176,.55)"></div>';
document.body.appendChild(xring);
function xknob(show) {
  xring.style.display = show ? 'block' : 'none'; if (!show || !xstick) return;
  xring.style.left = xstick.x0 + 'px'; xring.style.top = xstick.y0 + 'px';
  const dx = xstick.x - xstick.x0, dy = xstick.y - xstick.y0, m = Math.hypot(dx, dy), c = m > 44 ? 44 / m : 1;
  xring.firstChild.style.transform = `translate(${dx * c}px, ${dy * c}px)`;
}
// caught before the orbit controls see it, so a thumb on the stick never also turns the view
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (!explore || e.pointerType === 'mouse' || xstick) return;
  const r = renderer.domElement.getBoundingClientRect();
  if (e.clientX - r.left > r.width * 0.42) return;
  e.stopImmediatePropagation(); e.preventDefault();
  xstick = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY }; xknob(true);
}, { capture: true });
addEventListener('pointermove', (e) => { if (xstick?.id === e.pointerId) { e.stopImmediatePropagation(); xstick.x = e.clientX; xstick.y = e.clientY; xknob(true); } }, { capture: true });
const xup = (e) => { if (xstick?.id === e.pointerId) { e.stopImmediatePropagation(); xstick = null; xknob(false); } };
addEventListener('pointerup', xup, { capture: true }); addEventListener('pointercancel', xup, { capture: true });
const keys = new Set();
// up and down: two buttons to hold on the right edge, there only while exploring (on a phone they're the only way to rise and sink)
const rise = { up: false, down: false }, liftBox = document.createElement('div'); liftBox.id = 'lift';
for (const [dir, sign] of [['up', '▲'], ['down', '▼']]) {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = sign; b.setAttribute('aria-label', `move ${dir}`); b.title = dir === 'up' ? 'hold to rise (E or space)' : 'hold to sink (Q or C)';
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); rise[dir] = true; try { b.setPointerCapture(e.pointerId); } catch { /* fine */ } });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, () => { rise[dir] = false; });
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  b.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); rise[dir] = true; } }); b.addEventListener('keyup', () => { rise[dir] = false; }); b.addEventListener('blur', () => { rise[dir] = false; });
  liftBox.appendChild(b);
}
document.body.appendChild(liftBox);
let liftV = 0; // eased, so he glides off and settles
const exploreBtn = document.getElementById('btn-explore');
function setExplore(on) {
  if (on === explore || glide || focusSaved) return;
  explore = on; rise.up = rise.down = false; liftV = 0;
  if (on) {
    exploreSaved = { p: camera.position.clone(), t: controls.target.clone(), minD: controls.minDistance, maxD: controls.maxDistance, minP: controls.minPolarAngle, maxP: controls.maxPolarAngle };
    try { ui.toast(matchMedia('(pointer: coarse)').matches ? 'left thumb moves, drag on the right to look, hold ▲ ▼ to go up and down, pinch to zoom' : 'drag to look, WASD to move, E and Q for up and down, scroll to zoom, F to find pode, Esc to come back'); } catch {}
    if (agent.outside) setTimeout(findPode, 30);
    Object.assign(controls, { minAzimuthAngle: -Infinity, maxAzimuthAngle: Infinity, minPolarAngle: 0.02, maxPolarAngle: 2.5, minDistance: 1.2, maxDistance: 320, enablePan: true, screenSpacePanning: false, panSpeed: TOUCH ? 2.4 : 1.6, zoomSpeed: 1.6, rotateSpeed: TOUCH ? 0.95 : 0.8 });
  } else {
    controls.enablePan = false; Object.assign(controls, { panSpeed: 1, zoomSpeed: 1, rotateSpeed: 1 }); xstick = null; xknob(false);
    Object.assign(controls, { minDistance: exploreSaved.minD, maxDistance: exploreSaved.maxD, minPolarAngle: exploreSaved.minP, maxPolarAngle: exploreSaved.maxP });
    glideTo(exploreSaved.p, exploreSaved.t, 1.1, () => { controls.enabled = true; });
  }
  if (exploreBtn) { exploreBtn.textContent = on ? (innerWidth < 520 ? "back" : "back to the room") : "explore"; exploreBtn.setAttribute('aria-pressed', String(on)); }
  document.body.classList.toggle('exploring', on);
}
exploreBtn?.addEventListener('click', () => { exploreBtn.blur(); setExplore(!explore); }); // blurred, so space rises instead of pressing it again
// in explore: fly to pode, wherever he is in his world
function findPode() {
  if (!explore || glide) return;
  const at = pode.position.clone().add(new THREE.Vector3(0, 0.9, 0));
  const from = camera.position.clone().sub(controls.target).setLength(7.5);
  if (from.y < 2.5) from.y = 2.5;
  glideTo(at.clone().add(from), at, 1.2, () => { controls.enabled = true; });
}
// walk as pode: first person through the world he's building, at his eye height
const walkBtn = document.getElementById('btn-walk');
const walkLabel = (on) => (on ? 'stop walking' : 'walk as pode');
if (walkBtn && matchMedia('(max-width: 520px)').matches) { walkBtn.classList.add('inhead'); document.getElementById('btn-faq')?.after(walkBtn); }
if (walkBtn) walkBtn.textContent = walkLabel(false);
const fpThought = new THREE.Vector3();
const fp = new FirstPerson({
  camera, dom: renderer.domElement,
  solids: () => [podeWorld.group, room.group],
  landK: () => podeWorld.heightK ?? 1,
  eye: (() => { const b = new THREE.Box3().setFromObject(pode.root); return Math.max(0.5, Math.min(1.2, (b.max.y - b.min.y) * 0.78 || 0.8)); })(),
  // the side wall with the doorway is a wall from both sides
  keepOut: (x, z) => x > -HALF - 0.45 && x < -HALF + 0.3 && z > -HALF - 0.45 && z < HALF + 0.45,
  onPick: ({ x, y }) => {
    const hit = pickAt({ clientX: x, clientY: y });
    if (hit?.kind === 'spirit') { worldCard.hide(); spirits.open(hit.k); } else if (hit?.kind === 'world') { spirits.close(); sound.boop(); worldCard.show(hit.info); } else worldCard.hide();
  },
  onChange: (on) => {
    pode.root.visible = !on;
    document.body.classList.toggle('walking', on);
    if (walkBtn) { walkBtn.textContent = walkLabel(on); walkBtn.setAttribute('aria-pressed', String(on)); }
    if (!on) { worldCard.hide(); camera.position.copy(fp.saved.p); camera.quaternion.copy(fp.saved.q); controls.enabled = true; controls.update(); }
  },
});
function walkAsPode() {
  if (fp.on) return fp.exit();
  if (glide || focusSaved) return;
  if (explore) {
    // leave explore without the glide back: the walk takes over the camera from here
    explore = false; controls.enablePan = false;
    Object.assign(controls, { minDistance: exploreSaved.minD, maxDistance: exploreSaved.maxD, minPolarAngle: exploreSaved.minP, maxPolarAngle: exploreSaved.maxP });
    controls.target.copy(exploreSaved.t); fp.savedExplore = exploreSaved;
    if (exploreBtn) { exploreBtn.textContent = 'explore'; exploreBtn.setAttribute('aria-pressed', 'false'); }
    document.body.classList.remove('exploring');
  }
  controls.enabled = false;
  const at = pode.root.getWorldPosition(new THREE.Vector3());
  fp.enter(at, pode.root.rotation.y + Math.PI);
  if (fp.savedExplore) { fp.saved.p.copy(fp.savedExplore.p); fp.savedExplore = null; camera.lookAt(controls.target); fp.saved.q.copy(camera.quaternion); }
}
walkBtn?.addEventListener('click', (e) => { e.currentTarget.blur(); walkAsPode(); });
podeWorld.onBuilt = () => { if (fp.on) fp.refresh(); spirits?.place(); };
// the spirits: a ghost of him for each loop of his mind, at the shrine that stands for it. visiting one brings you to it
const spirits = new Spirits({
  scene, camera, world: podeWorld, look: CANON_LOOK, sound: () => sound.boop(),
  visit: (at) => {
    worldCard.hide(); ui.hideHint();
    if (fp.on) { fp.pos.set(at.x + 0.2, at.y, at.z + 3.6); fp.pos.y = fp.groundAt(fp.pos.x, fp.pos.z, at.y + 3); fp.yaw = 0; fp.pitch = 0; return; }
    if (focusSaved || glide) return; if (!explore) setExplore(true); if (!explore) return;
    const wide = innerWidth > 760, t = at.clone().add(new THREE.Vector3(wide ? 1.5 : 0.8, wide ? 1.0 : -0.75, 0)); // on a phone the card has the lower half, so the shrine sits in the upper one
    glideTo(t.clone().add(new THREE.Vector3(wide ? 0.5 : 0.2, wide ? 1.3 : 2.5, wide ? 6.2 : 8.4)), t, 1.6, () => { controls.enabled = true; });
  },
});
window.addEventListener('pode:find', () => { if (!explore) setExplore(true); setTimeout(findPode, 50); });
addEventListener('keydown', (e) => {
  if (/input|textarea/i.test(document.activeElement?.tagName || '')) return;
  if (fp.on) return;
  if (e.key === 'Escape' && explore) return setExplore(false);
  if (explore && e.key.toLowerCase() === 'f') return findPode();
  if (explore) { keys.add(e.key.toLowerCase()); if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(e.key.toLowerCase())) e.preventDefault(); }
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => { keys.clear(); rise.up = rise.down = false; });
const fwd = new THREE.Vector3(), side = new THREE.Vector3(), step = new THREE.Vector3();
function stepExplore(dt) {
  if (!explore) return;
  const k = (a, b) => (keys.has(a) || keys.has(b) ? 1 : 0);
  let f = k('w', 'arrowup') - k('s', 'arrowdown'), r = k('d', 'arrowright') - k('a', 'arrowleft'), fast = keys.has('shift') ? 3 : 1;
  const want = Math.max(-1, Math.min(1, k('e', 'pageup') + k(' ', ' ') + (rise.up ? 1 : 0) - k('q', 'pagedown') - k('c', 'c') - (rise.down ? 1 : 0)));
  liftV += (want - liftV) * Math.min(1, dt * 9); if (!want && Math.abs(liftV) < 0.01) liftV = 0;
  const u = liftV;
  if (xstick) {
    const dx = xstick.x - xstick.x0, dy = xstick.y - xstick.y0, m = Math.min(1, Math.hypot(dx, dy) / 55);
    if (m > 0.1) { const a = Math.atan2(dx, -dy); f = Math.cos(a); r = Math.sin(a); fast = 0.35 + m * m * 1.65; }
  }
  if (f || r || u) {
    camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize(); side.crossVectors(fwd, camera.up).normalize();
    const speed = fast * Math.max(5, camera.position.distanceTo(controls.target) * 1.0);
    step.set(0, 0, 0).addScaledVector(fwd, f * speed * dt).addScaledVector(side, r * speed * dt); step.y = u * (keys.has('shift') ? 3 : 1) * Math.max(3.2, camera.position.distanceTo(controls.target) * 0.45) * dt;
    camera.position.add(step); controls.target.add(step);
  }
  // never off the edge of his world
  { const h = Math.hypot(controls.target.x, controls.target.z); if (h > 160) { const k = 160 / h, dx = controls.target.x * (k - 1), dz = controls.target.z * (k - 1); controls.target.x += dx; controls.target.z += dz; camera.position.x += dx; camera.position.z += dz; } }
  // never under the ground
  // sinking, only the point he looks at stops at the ground: the camera keeps coming down to it
  if (controls.target.y < 0.2) { const d = 0.2 - controls.target.y; controls.target.y += d; if (u >= 0) camera.position.y += d; }
  if (controls.target.y > 140) { const d = controls.target.y - 140; controls.target.y -= d; camera.position.y -= d; }
  if (camera.position.y < 0.4) camera.position.y = 0.4;
}
let focusSaved = null;
let lastFit = 0;
let lastSize = { w: 0, h: 0 };
window.addEventListener('resize', resize);
resize();

/* ---------------------------------------------------------------- input */
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let down = null;

function pickAt(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects([pode.root, room.plant, room.laptop, room.doorway, room.floor, podeWorld.group, lab.group, spirits.group], true);
  for (const h of hits) {
    let o = h.object;
    { let q = o; while (q && q !== lab.group) q = q.parent; if (q) return { kind: 'world', h, info: { ...lab.info(), mesh: lab.rig } }; }
    if (o.userData.spirit) return { kind: 'spirit', h, k: o.userData.spirit };
    const wi = podeWorld.infoFor(o); if (wi) return wi.spirit ? { kind: 'spirit', h, k: wi.spirit } : { kind: 'world', h, info: wi };
    while (o) {
      if (o === pode.root) return { kind: 'pode', h };
      if (o === room.plant) return { kind: 'plant', h };
      if (o === room.laptop) return { kind: 'laptop', h };
      if (o === room.doorway) return { kind: 'door', h };
      if (o === room.floor) return { kind: 'floor', h };
      o = o.parent;
    }
  }
  return null;
}

// fingers currently on the canvas; a gesture that ever had two (a pinch) is never a tap
const touching = new Set();
let multi = false;
renderer.domElement.addEventListener('pointerdown', (ev) => {
  if (fp.on) return;
  touching.add(ev.pointerId);
  if (touching.size > 1) { multi = true; down = null; return; }
  down = { x: ev.clientX, y: ev.clientY, t: performance.now() };
});
const lift = (ev) => { touching.delete(ev.pointerId); if (!touching.size) setTimeout(() => { if (!touching.size) multi = false; }, 0); };
renderer.domElement.addEventListener('pointercancel', (ev) => { lift(ev); down = null; });
renderer.domElement.addEventListener('pointerup', (ev) => {
  if (fp.on) { lift(ev); down = null; return; }
  const wasMulti = multi || touching.size > 1;
  lift(ev);
  if (!down || wasMulti) { down = null; return; }
  const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y);
  const quick = performance.now() - down.t < 450;
  down = null;
  if (moved > 6 || !quick) return;
  const hit = pickAt(ev);
  if (!hit) return;
  ui.hideHint();
  if (hit.kind !== 'world') worldCard.hide();
  if (hit.kind === 'spirit') { spirits.open(hit.k); return; }
  if (hit.kind === 'world') {
    spirits.close();
    sound.boop();
    worldCard.show(hit.info);
  } else if (hit.kind === 'pode') {
    agent.onPoke();
    pokeCount++;
  } else if (hit.kind === 'plant') {
    room.wigglePlant();
    agent.onPlant();
  } else if (hit.kind === 'laptop') {
    sound.boop();
    helpdesk.openFromLaptop();
  } else if (hit.kind === 'door') {
    const now = performance.now();
    if (now - lastDoorTap < 450) { lastDoorTap = 0; focusIn(); } else { lastDoorTap = now; ui.say(pick(DOOR_LINES), 4.5); }
  } else if (hit.kind === 'floor' && hit.h.point.y > -0.01) {
    const b = room.dropBean(hit.h.point);
    if (b) {
      sound.boop();
      agent.onBean(b);
    } else {
      ui.say('that\'s enough beans. pode is not a landfill.', 2.5, true);
    }
  }
});
// a card for the things pode built: what this is and why it's there, in his words
const worldCard = (() => {
  const el = document.createElement('div');
  el.id = 'worldcard'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-live', 'polite');
  el.style.cssText = 'position:fixed;left:50%;bottom:calc(104px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:40;max-width:min(440px,calc(100vw - 28px));background:rgba(8,14,18,.94);border:1px solid #2d4a3c;border-radius:12px;padding:12px 14px 12px;color:#dfe9ec;font:13px/1.45 ui-monospace,Menlo,monospace;box-shadow:0 8px 30px rgba(0,0,0,.5);display:none';
  el.innerHTML = '<button aria-label="close" style="position:absolute;top:6px;right:8px;background:none;border:0;color:#8aa;font:16px ui-monospace,monospace;cursor:pointer">×</button><div class="wp" style="color:#7ee0a0;font-size:12px;letter-spacing:.5px"></div><div class="wn" style="color:#fff3b0;font-size:15px;margin:2px 22px 6px 0"></div><div class="wa"></div><div class="wf" style="color:#7a8a8f;font-size:11.5px;margin-top:7px"></div>';
  document.body.appendChild(el);
  const $ = (c) => el.querySelector(c);
  let flash = null, timer = 0;
  const hide = () => { el.style.display = 'none'; if (flash) { flash.scale.copy(flash.userData.s0); flash = null; } };
  $('button').addEventListener('click', hide);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  return {
    hide,
    show(i) {
      if (flash) flash.scale.copy(flash.userData.s0);
      // pode writes in lowercase, always
      i = { ...i, place: String(i.place || '').toLowerCase(), placeAbout: String(i.placeAbout || '').toLowerCase(), piece: String(i.piece || '').toLowerCase(), about: String(i.about || '').toLowerCase() };
      $('.wp').textContent = `pode abode · ${i.place}`;
      $('.wn').textContent = i.piece || (i.about ? i.about.split(/[.:]/)[0].slice(0, 48) : i.place);
      $('.wa').textContent = i.about || i.placeAbout || 'pode built this and hasn\'t said what it is yet. he will.';
      $('.wf').textContent = i.about && i.placeAbout ? `the place: ${i.placeAbout}` : i.show === 'body' ? 'his robot body design is on display here.' : i.show === 'mind' ? 'a glowing piece of his mind lives here.' : '';
      el.style.display = 'block';
      // the piece gives a little bump so you know which one you got
      flash = i.mesh; flash.userData.s0 = flash.userData.s0 || flash.scale.clone(); flash.scale.copy(flash.userData.s0).multiplyScalar(1.08);
      clearTimeout(timer); timer = setTimeout(() => { if (flash) flash.scale.copy(flash.userData.s0); }, 260);
    },
  };
})();
// on a computer, the cursor says when something he built can be clicked
let hoverAt = 0;
window.addEventListener('pointermove', (ev) => {
  if (fp.on || ev.pointerType !== 'mouse' || performance.now() - hoverAt < 120) return; hoverAt = performance.now();
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1); raycaster.setFromCamera(ndc, camera);
  const h = raycaster.intersectObjects([podeWorld.group, spirits.group], true)[0];
  renderer.domElement.style.cursor = h && (h.object.userData.spirit || podeWorld.infoFor(h.object)) ? 'pointer' : '';
}, { passive: true });
// his eyes follow your cursor: a point along the ray from the camera through the mouse
const cursorWorld = new THREE.Vector3();
let cursorFresh = 0;
window.addEventListener('pointermove', (ev) => {
  agent.onInput();
  const r = renderer.domElement.getBoundingClientRect();
  const v = new THREE.Vector3(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1, 0.5).unproject(camera);
  cursorWorld.copy(camera.position).add(v.sub(camera.position).normalize().multiplyScalar(2.5));
  agent.cursorTarget = cursorWorld;
  cursorFresh = performance.now();
}, { passive: true });
window.addEventListener('keydown', () => agent.onInput(), { passive: true });
window.addEventListener('pointerdown', () => agent.onInput(), { passive: true });
setInterval(() => { if (performance.now() - cursorFresh > 4000) agent.cursorTarget = null; }, 1000);

let lastHover = 0;
renderer.domElement.addEventListener('pointermove', (ev) => {
  const now = performance.now();
  if (now - lastHover < 80 || ev.buttons) return;
  lastHover = now;
  const hit = pickAt(ev);
  renderer.domElement.style.cursor = hit && hit.kind !== 'floor' ? 'pointer' : hit ? 'cell' : 'grab';
});

// batch poke counts so we don't hammer the api
let pokeCount = 0;
setInterval(() => {
  if (pokeCount > 0) {
    pokeCount = 0;
    world.event('poke').then((s) => s && ui.setStats(s));
  }
}, 8000);

/* ---------------------------------------------------------------- chat */
let offlineNoted = false;
ui.form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const msg = ui.input.value.trim().slice(0, 500);
  if (!msg) return;
  ui.input.value = '';
  ui.hideHint(); ui.said.add('you', msg);
  if (helpdesk.wantsText) { helpdesk.answer(msg); ui.input.focus(); return; }
  const addr = msg.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/)?.[0];
  // (the token inspector is off for now)
  ui.setThinking(true);
  const reply = await brain.chat(msg, agent.snapshot());
  ui.setThinking(false);
  if (reply.offline && !offlineNoted) {
    offlineNoted = true;
    ui.toast('pode\'s brain is offline right now, so he\'s using his phrasebook. (site owner: add ANTHROPIC_API_KEY in vercel.)');
  }
  ui.expect(reply.say);
  if (reply.action === 'launch_coin') helpdesk.open(reply.launch || {}, reply.say);
  else agent.onReply(reply, chain.verify(reply.signed));
  nextThink = clock.elapsedTime + rand(30, 50);
  ui.input.focus();
});

/* ---------------------------------------------------------------- toggles */
const soundBtn = document.getElementById('btn-sound');
const pixelBtn = document.getElementById('btn-pixel');
const renderToggles = () => {
  soundBtn.textContent = `sound: ${sound.enabled ? 'on' : 'off'}`;
  pixelBtn.textContent = `pixels: ${['off', 'on', 'chunky'][pixelIdx]}`;
};
soundBtn.addEventListener('click', () => { sound.toggle(); renderToggles(); });
// a comfy click on buttons, menus and links (follows the sound switch)
document.addEventListener('pointerdown', (e) => {
  const t = e.target.closest?.('button, summary, a, [role="button"], label, input[type="checkbox"], input[type="radio"], select');
  if (t && t !== soundBtn && !t.disabled) sound.click();
}, { capture: true, passive: true });
pixelBtn.addEventListener('click', () => {
  pixelIdx = (pixelIdx + 1) % PIXEL_LEVELS.length;
  safeStorage('pode:pixel', String(pixelIdx));
  resize();
  renderToggles();
});
renderToggles();

/* ---------------------------------------------------------------- loop */
const clock = new THREE.Clock();
let nextThink = 12;
const head = new THREE.Vector3();

// is the annex focus point visible inside the doorway outline on screen? (drives the music mood)
const eyeP = new THREE.Vector3();
const doorCorners = [[DOOR.z0, 0], [DOOR.z1, 0], [DOOR.z1, DOOR.top], [DOOR.z0, DOOR.top]].map(([z, y]) => new THREE.Vector3(-HALF - 0.1, y, z));
const doorScr = doorCorners.map(() => new THREE.Vector3());
let alt = false;
let seenFor = 0;
let goneFor = 0;
function inFrame() {
  if (camera.position.x < -HALF) return false; // looking from outside, the doorway is a wall
  annex.focusPoint(eyeP).project(camera);
  if (eyeP.z > 1 || Math.abs(eyeP.x) > 1 || Math.abs(eyeP.y) > 1) return false;
  doorCorners.forEach((c, i) => doorScr[i].copy(c).project(camera));
  // inside the doorway's outline on screen (a convex quad): same side of all four edges
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = doorScr[i], b = doorScr[(i + 1) % 4];
    const cr = (b.x - a.x) * (eyeP.y - a.y) - (b.y - a.y) * (eyeP.x - a.x);
    if (sign === 0) sign = Math.sign(cr);
    else if (Math.sign(cr) !== sign) return false;
  }
  return true;
}
function watchFrame(dt) {
  if (inFrame()) { seenFor += dt; goneFor = 0; } else { goneFor += dt; seenFor = 0; }
  const next = alt ? goneFor < 1.2 : seenFor > 0.3;
  if (next !== alt) {
    alt = next;
    window.dispatchEvent(new CustomEvent('pode:mood', { detail: alt }));
  }
}

/* ---------------------------------------------------------------- camera focus moves */
let lastDoorTap = 0;
const glideTo = (toP, toT, dur, done) => {
  glide = { fromP: camera.position.clone(), fromT: controls.target.clone(), toP, toT, t: 0, dur, done };
  controls.enabled = false;
};
function focusIn() {
  if (explore) return;
  if (glide || focusSaved) return;
  const eye = annex.focusPoint(new THREE.Vector3());
  const at = new THREE.Vector3(-HALF - 0.1, 1.3, (DOOR.z0 + DOOR.z1) / 2);
  const toP = at.clone().addScaledVector(at.clone().sub(eye).normalize(), 6);
  focusSaved = { p: camera.position.clone(), t: controls.target.clone() };
  controls.maxPolarAngle = 1.75; // this view looks very slightly up, past the usual limit
  glideTo(toP, at, 1.3, () => { controls.enabled = true; });
}
function focusOut() {
  if (!focusSaved || glide) return;
  const s = focusSaved;
  focusSaved = null;
  glideTo(s.p, s.t, 0.9, () => { controls.enabled = true; controls.maxPolarAngle = 1.45; });
}
controls.addEventListener('start', () => focusOut());

function stepGlide(dt) {
  if (!glide) return;
  glide.t = Math.min(1, glide.t + dt / glide.dur);
  const k = glide.t * glide.t * (3 - 2 * glide.t);
  camera.position.lerpVectors(glide.fromP, glide.toP, k);
  controls.target.lerpVectors(glide.fromT, glide.toT, k);
  if (glide.t >= 1) { const d = glide.done; glide = null; d?.(); }
}

// up close, the camera can't swing past the side walls (it would end up staring at the outside of one).
// the further out you zoom, the wider it may swing, until the whole box is small enough to see from the side.
const SIDE_SWING = 1.7;
function keepInsideWalls() {
  if (explore) return;
  if (glide || focusSaved) { controls.minAzimuthAngle = -SIDE_SWING; controls.maxAzimuthAngle = SIDE_SWING; return; }
  const d = camera.position.distanceTo(controls.target);
  const across = d * Math.max(0.2, Math.sin(controls.getPolarAngle()));
  // fully zoomed in: stay between the side walls. at the normal view (and further out): the usual swing
  const close = Math.min(SIDE_SWING, Math.asin(Math.min(1, (HALF - 0.35) / across)));
  const t = THREE.MathUtils.clamp((d - controls.minDistance) / Math.max(0.5, (lastFit || BASE_DIST) - controls.minDistance), 0, 1);
  const swing = close + (SIDE_SWING - close) * t * t;
  controls.minAzimuthAngle = -swing;
  controls.maxAzimuthAngle = swing;
}

let bombBag = [];
function nextBomb() {
  if (!bombBag.length) bombBag = KNOWLEDGE_BOMBS.slice().sort(() => Math.random() - 0.5);
  return bombBag.pop();
}

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  agent.update(dt);
  pode.update(dt, t, camera);
  room.update(dt, t, () => {});
  if (fp.on) { pode.root.visible = false; fp.update(dt); } else {
    stepGlide(dt);
    stepExplore(dt);
    keepInsideWalls();
    controls.update();
    // the further out you pull, the more the view lifts off the room and onto the hills and sky
    const out = explore ? 0 : THREE.MathUtils.smoothstep(camera.position.distanceTo(controls.target), 11, 32);
    if (out > 0) camera.rotateX(out * 0.22);
  }
  outside.update(dt, camera);
  podeWorld.update(dt, t); spirits.update(dt, t); lab.update(dt);
  xmasRoom?.update(dt, camera);
  annex.update(dt, camera);
  watchFrame(dt);

  if (t > nextThink) {
    nextThink = t + rand(35, 60);
    if (document.visibilityState === 'visible' && agent.activity !== 'sleep' && agent.activity !== 'talk') {
      // now and then, a knowledge bomb instead of a fresh thought (no shuffle repeats until the list runs out)
      if (Math.random() < 0.3) agent.onThought({ say: withLesson(nextBomb()), action: 'none' }, false);
      else brain.think(agent.snapshot()).then((r) => r && agent.onThought(r, false)); // idle thoughts aren't signed on-chain any more, so no "signed by pode" label
    }
  }

  // screen shake
  let shook = null;
  if (room.shake > 0) {
    shook = camera.position.clone();
    const k = room.shake * room.shake * 0.12;
    camera.position.x += (Math.random() - 0.5) * k;
    camera.position.y += (Math.random() - 0.5) * k;
  }
  renderer.clear();
  renderer.render(scene, camera);
  renderer.render(annex.scene, camera);
  if (shook) camera.position.copy(shook);
  // walking as him, his thoughts come up just in front of your eyes
  ui.update(camera, fp.on ? fp.thoughtSpot(fpThought) : pode.headWorld(head), host.clientWidth, host.clientHeight);
}
renderer.setAnimationLoop(frame);

// handy for debugging from the console
window.pode = { spirits, lab, agent, pode, room, outside, podeWorld, annex, brain, chain, scene, camera, renderer, frame, helpdesk, fp };
