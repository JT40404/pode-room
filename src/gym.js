// /gym/: people watch pode's robot body take its tests. the server films the real physics run of a version (api/_gymfilm.js) and
// this plays the film back on his 3D model: where his body is and how far every joint has turned, 25 times a second. a new
// version of his body starts being tested here by itself. nothing on this page is animated by hand
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { cleanSpec } from '../api/_cadlib.js';
import { frames, RULES } from '../api/_gymfilm.js';
import { bodyRig, setJoint } from './bodyrig.js';

const $ = (id) => document.getElementById(id), MARK = { ok: '✓', warn: '⚠', fail: '✗' }, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
/* ---------- the stage ---------- */
let R = null, scene, cam, ctl, world, stand, arrow, ring;
function stage() {
  const cv = $('g'); try { R = new THREE.WebGLRenderer({ canvas: cv, antialias: true }); } catch { R = null; return; }
  R.setPixelRatio(Math.min(2, devicePixelRatio || 1)); R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
  scene = new THREE.Scene(); scene.background = new THREE.Color('#fffdf3'); scene.fog = new THREE.Fog('#fffdf3', 1500, 3600);
  cam = new THREE.PerspectiveCamera(32, 1, 5, 6000); cam.position.set(560, 330, 900);
  ctl = new OrbitControls(cam, cv); ctl.enableDamping = true; ctl.enablePan = false; ctl.enableZoom = false; ctl.maxPolarAngle = 1.54; ctl.target.set(0, 150, 0);
  scene.add(new THREE.HemisphereLight('#fff8e6', '#8a7455', 1.7)); const sun = new THREE.DirectionalLight('#ffffff', 1.9); sun.position.set(380, 800, 460); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -700, right: 700, top: 700, bottom: -700, near: 100, far: 2200 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 2; scene.add(sun);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(2600, 48), new THREE.ShadowMaterial({ opacity: 0.2 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const grid = new THREE.GridHelper(4000, 80, '#d3bd93', '#eadfc6'); grid.position.y = -0.6; scene.add(grid);
  world = new THREE.Group(); scene.add(world);
  // the push: an arrow that shows up for as long as the push lasts
  arrow = new THREE.Group(); const red = new THREE.MeshStandardMaterial({ color: '#cc1105', roughness: 0.6 }); const shaft = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 120, 16), red), head = new THREE.Mesh(new THREE.ConeGeometry(26, 52, 20), red); shaft.position.y = -112; head.position.y = -26; arrow.add(shaft, head); arrow.visible = false; scene.add(arrow);
  // the joint being tested wears a ring
  ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.09, 10, 40), new THREE.MeshBasicMaterial({ color: '#cc1105', depthTest: false, transparent: true, opacity: 0.9 })); ring.renderOrder = 9; ring.visible = false;
  stand = hopStand(); stand.g.visible = false; scene.add(stand.g);
}
/** the hop stand: a weight on a rail, two folding legs and a line to clear. drawn as what it is, a test stand, ten times nothing hidden */
function hopStand() {
  const g = new THREE.Group(), steel = new THREE.MeshStandardMaterial({ color: '#8d8f96', roughness: 0.4, metalness: 0.5 }), yel = new THREE.MeshStandardMaterial({ color: '#ffd81c', roughness: 0.6 }), dark = new THREE.MeshStandardMaterial({ color: '#4a3a2a', roughness: 0.6 });
  const add = (geo, mat, p = g) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; p.add(m); return m; };
  for (const x of [-95, 95]) add(new THREE.CylinderGeometry(5, 5, 330, 16), steel).position.set(x, 165, 0); add(new THREE.BoxGeometry(210, 10, 20), steel).position.set(0, 332, 0);
  const body = new THREE.Group(); g.add(body); add(new THREE.BoxGeometry(100, 80, 100), yel, body).position.y = 50; add(new THREE.BoxGeometry(210, 12, 18), steel, body).position.y = 60;
  const legs = [-50, 50].map((x) => { const hip = new THREE.Group(); hip.position.set(x, 0, 0); body.add(hip); const bar = (p, L, r) => { const m = add(new THREE.CapsuleGeometry(r, L, 6, 14), dark, p); m.position.y = -L / 2; }; bar(hip, 60, 8); const knee = new THREE.Group(); knee.position.y = -60; hip.add(knee); add(new THREE.SphereGeometry(12, 18, 12), yel, knee); bar(knee, 60, 7); add(new THREE.SphereGeometry(9, 16, 12), dark, knee).position.y = -60; return { hip, knee }; });
  // how far his feet have to leave the floor
  const goal = add(new THREE.BoxGeometry(260, 1.2, 3), new THREE.MeshBasicMaterial({ color: '#117743' })); goal.position.set(0, 20, 70); goal.castShadow = false;
  return { g, set(rail, thigh) { body.position.y = 2 * 60 * Math.cos((65 * Math.PI) / 180) + 8 + rail; for (const l of legs) { l.hip.rotation.x = -thigh; l.knee.rotation.x = 2 * thigh; } } };
}
/* ---------- one version of his body and its film ---------- */
let rig = null, holder = null, film = null, cur = null, clip = null, t = 0, playing = !calm, slow = false, xray = false, list = [], auto = true, hold = 0, force = 0.3, busy = 0;
const FRAMES = new WeakMap(), rows = (c) => { if (!FRAMES.has(c)) FRAMES.set(c, frames(c)); return FRAMES.get(c); };
function setXray(on) { xray = on; $('xray').setAttribute('aria-pressed', on); if (!rig) return; for (const k of rig.inks) k.visible = !on; for (const m of rig.shellMats) { m.transparent = on; m.opacity = on ? 0.16 : 1; m.depthWrite = !on; m.needsUpdate = true; } }
function putBody(spec) {
  if (!R) return; if (holder) { world.remove(holder); holder.traverse((o) => { o.geometry?.dispose?.(); for (const m of [].concat(o.material || [])) m.dispose?.(); }); }
  rig = bodyRig(spec); holder = new THREE.Group(); holder.add(rig.root); world.add(holder); rig.bind(); rig.by = new Map(rig.joints.map((j) => [j.p.id, j]));
  holder.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } }); setXray(xray);
}
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), v3 = new THREE.Vector3();
/** a frame of the film on the body. the physics is in metres with z up; the model is in millimetres with y up */
function pose(c, at) {
  const F = rows(c), hop = c.test === 'hop', x = Math.max(0, Math.min(F.length - 1, at * (hop ? film.hopFps : film.fps))), i = Math.floor(x), k = x - i, a = F[i], b = F[Math.min(F.length - 1, i + 1)], mix = (n) => a[n] + (b[n] - a[n]) * k;
  if (hop) { stand?.set(mix(0) / 100, mix(1) / 1000); return { mm: Math.max(0, feetUp(mix(0) / 100, mix(1) / 1000)) }; }
  qa.set(a[4], a[6], -a[5], a[3]).normalize(); qb.set(b[4], b[6], -b[5], b[3]).normalize(); qa.slerp(qb, k);
  if (rig) { holder.position.set(mix(0) / 10, mix(2) / 10, -mix(1) / 10); holder.quaternion.copy(qa); film.joints.forEach((id, n) => { const j = rig.by.get(id); if (!j) return; const q = mix(7 + n) / 1000; setJoint(j, j.p.joint.type === 'revolute' ? (q * 180) / Math.PI : q * 1000); }); }
  return { lean: Math.round((v3.copy(UP).applyQuaternion(qa).angleTo(UP) * 180) / Math.PI), load: Math.round(mix(a.length - 1)) };
}
// how high his feet are on the stand: the rail minus what straightening the legs already gives
const feetUp = (rail, th) => 2 * 60 * Math.cos((65 * Math.PI) / 180) + rail - 2 * 60 * Math.cos(th);
const secs = (c) => (c.n - 1) / (c.test === 'hop' ? film.hopFps : film.fps), rate = (c) => (c.test === 'hop' ? 0.12 : 1) * (slow ? 0.3 : 1);
const plainName = (s) => String(s || '').replace(/\s*\([^)]*\)/g, '').replace(/\b(joint|servo|motor)\b/g, '').replace(/\s+/g, ' ').trim();
const SIDE = ['his left', 'the back left', 'behind', 'the back right', 'his right', 'the front right', 'the front', 'the front left'], HARD = { 0.3: 'as hard as his test', 0.6: 'twice as hard', 1: 'with his whole weight' };
const from = (c) => SIDE[(c.dir + 4) % 8];
/* what each clip is, in plain words, and how it came out */
function about(c) {
  const T = film.tests.find((q) => q.name === c.test);
  if (c.test === 'sit') return { name: 'sitting still', line: 'two seconds of doing nothing, with gravity on. harder than it looks.', r: T?.level, say: T?.level === 'ok' ? 'steady' : 'slumped' };
  if (c.test === 'push side') return { name: 'a shove from the side', line: 'pushed with 30% of his own weight for a quarter of a second.', r: T?.level, say: T?.level === 'fail' ? 'knocked over' : T?.level === 'warn' ? 'wobbled' : 'stayed up' };
  if (c.test === 'push front') return { name: 'a shove from the front', line: 'the same push, right in the belly.', r: T?.level, say: T?.level === 'fail' ? 'knocked over' : T?.level === 'warn' ? 'wobbled' : 'stayed up' };
  if (c.test === 'hop') { const mm = Number(/(\d+) mm/.exec(T?.text || '')?.[1] || 0); return { name: 'the hop stand', line: 'just his weight, his leg motors and his knee springs on a rail, in slow motion. his feet have to clear the green line, 20 mm up.', r: T?.level, say: `${/hops (\d+) mm/.exec(T?.text || '')?.[1] || mm} mm` }; }
  if (c.test === 'shove') { const over = c.end > 45; return { name: `your shove, from ${from(c)}`, line: `${HARD[c.force]}, for a quarter of a second.`, r: over ? 'fail' : c.tilt > 25 ? 'warn' : 'ok', say: over ? 'over he goes' : c.tilt > 60 ? 'went over, rolled back up' : c.tilt > 3 ? `rocked ${c.tilt}°` : "didn't budge" }; }
  const tip = c.tilt > 30, short = c.got < 75; return { name: `${plainName(c.name)} to ${c.goal}${c.unit}`, line: 'one joint moves, everything else holds still. does it get there, and does he stay up?', r: tip || short ? 'warn' : 'ok', say: tip ? 'tipped him over' : short ? `got ${c.got}% of the way` : 'got there' };
}
function start(c, { mine = false } = {}) {
  clip = c; t = 0; hold = 0; auto = !mine; $('stamp').hidden = true; const A = about(c); $('name').textContent = A.name; $('line').textContent = A.line; const hop = c.test === 'hop';
  if (R) { world.visible = !hop; stand.g.visible = hop; ring.parent?.remove(ring); ring.visible = false; const j = c.test === 'joint' && rig?.by.get(c.part); if (j) { const s = Math.min(46, Math.max(16, Math.max(...j.p.size) * 0.5)); ring.scale.setScalar(s); ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...j.p.joint.axis).normalize()); ring.position.set(0, 0, 0); j.g.add(ring); ring.visible = true; } }
  $('read').hidden = false; $('loadw').hidden = hop; for (const b of document.querySelectorAll('[data-c]')) b.classList.toggle('on', Number(b.dataset.c) === film.clips.indexOf(c));
}
const following = () => { const i = list.indexOf(clip); return list[(i + 1) % list.length]; };
function done() { const A = about(clip), s = $('stamp'); s.textContent = A.say; s.className = `g-stamp ${A.r || 'ok'}`; s.hidden = false; if (clip.test === 'shove') $('shoved').textContent = `${HARD[clip.force]}, from ${from(clip)}: ${A.say}.`; }

let last = 0;
function loop(now) {
  requestAnimationFrame(loop); const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now;
  if (clip && film) {
    const S = secs(clip); if (playing) { if (t < S) { t = Math.min(S, t + dt * rate(clip)); if (t >= S) done(); } else { hold += dt; if (hold > (clip.test === 'joint' && about(clip).r === 'ok' ? 0.5 : 2.2) && auto) start(following()); } }
    const P = pose(clip, t); $('lean').parentNode.firstChild.textContent = clip.test === 'hop' ? 'feet off the floor ' : 'leaning '; $('lean').textContent = clip.test === 'hop' ? `${P.mm.toFixed(1)} mm` : `${P.lean}°`; if (P.load != null) $('load').textContent = `${P.load}%`;
    if (R) { const on = clip.push && t >= clip.at && t < clip.at + 0.25; arrow.visible = Boolean(on || (clip.push && t < clip.at)); if (clip.push) { const d = v3.set(clip.push[0], 0, -clip.push[1]).normalize(), gap = on ? 95 : 150; arrow.quaternion.setFromUnitVectors(UP, d); arrow.position.copy(holder?.position || UP).setY(150).addScaledVector(d, -gap); arrow.scale.setScalar(0.75 + clip.force * 0.5); } }
  }
  if (!R) return; const cv = $('g'), w = cv.clientWidth, h = cv.clientHeight; if (cv.width !== Math.round(w * R.getPixelRatio()) || cv.height !== Math.round(h * R.getPixelRatio())) { R.setSize(w, h, false); cam.aspect = w / h; cam.fov = w < h * 0.95 ? 42 : 32; cam.updateProjectionMatrix(); }
  ctl.update(); R.render(scene, cam);
}
/* ---------- the lists under the stage ---------- */
function lists() {
  const box = $('tests'); box.textContent = ''; const find = (n) => film.clips.find((c) => c.test === n), joints = film.clips.filter((c) => c.test === 'joint'), lvl = (n) => film.tests.find((q) => q.name === n);
  const row = (c, name, T) => { if (!c || !T) return; const b = el('button', null, T.level); b.type = 'button'; b.dataset.c = film.clips.indexOf(c); b.append(el('i', MARK[T.level]), el('span', name), el('small', T.text)); b.onclick = () => { playing = true; label(); start(c); up(); }; box.append(b); };
  row(find('sit'), 'sitting still', lvl('sit')); row(find('push side'), 'a shove from the side', lvl('push side')); row(find('push front'), 'a shove from the front', lvl('push front'));
  const tipped = joints.filter((c) => c.tilt > 30), rest = joints.filter((c) => c.tilt <= 30), mv = lvl('moving'), re = lvl('reach');
  if (joints.length) { row(tipped[0] || joints[0], 'moving every joint', { level: [mv, re].some((q) => q?.level === 'fail') ? 'fail' : [mv, re].some((q) => q?.level === 'warn') ? 'warn' : 'ok', text: [re?.text, mv?.text].filter(Boolean).join('. ') }); const J = el('div', null, 'g-joints'); for (const c of [...tipped, ...rest]) { const b = el('button', `${plainName(c.name)} ${c.goal}${c.unit}`, c.tilt > 30 ? 'tip' : ''); b.type = 'button'; b.dataset.c = film.clips.indexOf(c); b.onclick = () => { playing = true; label(); start(c); up(); }; J.append(b); } if (rest.length > 6) { const D = el('details'); D.append(el('summary', `all ${joints.length} joint tests`)); D.append(J); D.style.paddingLeft = '1.6em'; D.style.fontSize = '14px'; box.append(D); } else box.append(J); }
  row(find('hop'), 'the hop stand', lvl('hop'));
  // what plays by itself: every main test, with the joints that gave him trouble and a handful of the others
  list = [find('sit'), find('push side'), find('push front'), ...tipped, ...rest.filter((c) => Math.abs(c.goal) > 20).filter((_, i, a) => i % Math.ceil(a.length / 6) === 0), find('hop')].filter(Boolean);
}
const up = () => { const r = $('stage').getBoundingClientRect(); if (r.top < 0 || r.top > innerHeight * 0.4) $('stage').scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' }); };
const label = () => { $('play').textContent = playing ? 'pause' : 'play'; };
function pads() {
  const P = $('pad'); P.textContent = ''; // seen from above, facing you: his front is at the bottom
  for (const [d, a] of [[3, '↖'], [2, '↑'], [1, '↗'], [4, '←'], [null, 'pode'], [0, '→'], [5, '↙'], [6, '↓'], [7, '↘']]) { if (d == null) { P.append(el('span', a)); continue; } const src = (d + 4) % 8, b = el('button', { '↖': '↘', '↑': '↓', '↗': '↙', '←': '→', '→': '←', '↙': '↗', '↓': '↑', '↘': '↖' }[a]); b.type = 'button'; b.setAttribute('aria-label', `push him from ${SIDE[d]}`); b.onclick = () => { const c = film?.clips.find((q) => q.test === 'shove' && q.dir === src && q.force === force); if (!c) return; playing = true; label(); start(c, { mine: true }); up(); }; P.append(b); }
  const F = $('force'); F.textContent = ''; for (const f of [0.3, 0.6, 1]) { const b = el('button', { 0.3: 'his test', 0.6: 'twice that', 1: 'his whole weight' }[f]); b.type = 'button'; b.setAttribute('aria-pressed', f === force); b.onclick = () => { force = f; for (const q of F.children) q.setAttribute('aria-pressed', q === b); }; F.append(b); }
}
/* ---------- his versions ---------- */
let cad = null;
async function show(v, { fresh = false } = {}) {
  const me = ++busy, spec = cad.all.find((s) => s.v === v); if (!spec) return; cur = v; clip = null; $('stamp').hidden = true; $('read').hidden = true; if (R) arrow.visible = false;
  for (const b of $('vers').children) b.classList.toggle('on', Number(b.dataset.v) === v);
  $('ver').textContent = `version ${v}${v === cad.now ? ', the newest' : ''}`; $('name').textContent = `running version ${v} through his tests…`; $('line').textContent = 'the first time takes a few seconds.'; story(v);
  if (R) { world.visible = true; stand.g.visible = false; ring.parent?.remove(ring); putBody(cleanSpec(spec)); }
  const f = await fetch(`/api/body?film=${v}&r=${RULES}`).then((r) => (r.ok ? r.json() : null)).catch(() => null); if (me !== busy) return;
  if (!f?.ok || !f.clips?.length) { film = null; $('name').textContent = "couldn't run his tests just now"; $('line').textContent = f?.error || 'try again in a minute.'; $('tests').textContent = ''; return; }
  film = f; $('engine').textContent = f.engine || 'MuJoCo'; lists(); start(list[0]); if (fresh) { const n = $('fresh'); n.textContent = `pode just finished version ${v}. testing it now.`; n.hidden = false; setTimeout(() => { n.hidden = true; }, 6000); }
  if (calm) { t = secs(clip); done(); }
}
function story(v) {
  const W = $('work'), e = cad.log.find((x) => x.v === v && !x.error); W.textContent = ''; if (!e) { W.append(el('p', 'no notes for this version.')); return; }
  if (e.note) W.append(el('p', `“${e.note}”`)); if (e.changes?.length) { const u = el('ul'); for (const c of e.changes.slice(0, 6)) u.append(el('li', c.text)); W.append(u); if (e.changes.length > 6) W.append(el('p', `and ${e.changes.length - 6} more.`, 'g-small')); } if (e.next) W.append(el('p', `next: ${e.next}`, 'g-small'));
}
async function getCad() { const j = await fetch('/api/body?cad=1', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null); if (!j?.enabled || !j.spec) return null; const all = [j.spec, ...(j.versions || []).filter((s) => s.v !== j.spec.v)].filter((s, i, a) => a.findIndex((q) => q.v === s.v) === i); return { now: j.spec.v, all, log: j.log || [] }; }
function versions() { const V = $('vers'); V.textContent = ''; for (const s of cad.all) { const b = el('button', `v${s.v}`); b.type = 'button'; b.dataset.v = s.v; b.classList.toggle('on', s.v === cur); b.onclick = () => { show(s.v); up(); }; V.append(b); } }
async function poll() { if (document.hidden || !cad) return; const c = await getCad(); if (!c || c.now === cad.now) return; const was = cad.now; cad = c; versions(); if (cur === was) show(c.now, { fresh: true }); else if (!cad.all.some((s) => s.v === cur)) show(c.now); }

$('play').onclick = () => { if (clip && !playing && t >= secs(clip)) start(clip, { mine: !auto }); playing = !playing; label(); };
$('next').onclick = () => { if (!film) return; playing = true; label(); start(following()); };
$('slow').onclick = () => { slow = !slow; $('slow').setAttribute('aria-pressed', slow); };
$('xray').onclick = () => setXray(!xray);
stage(); pads(); label(); requestAnimationFrame(loop); if (!R) $('stage').append(el('p', "this browser can't show 3D, so here are his results without the pictures.", 'g-flat'));
getCad().then((c) => { if (!c) { $('name').textContent = "can't reach his workshop right now"; $('line').textContent = 'try again in a minute.'; return; } cad = c; versions(); show(c.now); setInterval(poll, 60000); });
if (new URLSearchParams(location.search).has('still')) window.__gym = { at: (n, s) => { playing = false; const c = film.clips[n]; start(c); t = s; if (s >= secs(c)) done(); }, film: () => film, cam };
