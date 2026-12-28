// the body lab page: pode's mechanical body, the CAD model he refines every day. a 3D view (turn it, see inside, watch the
// joints move), every version he has made, what he changed and why, the engineering checks, and the files to build from.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { withShape, lookOf } from '../api/_podeshape.js';
import { GROUPS, sort as sortParts, partField, printPieces, pieceMesh, printChecks, stl } from '../api/_skin.js';
import { piece, bindPiece, podeMats, eyeObject } from './podelook.js';
import { SEED, cleanSpec, checks, summary, abilities, likeness, likenessSvg, loftRings, project, toScad, toMjcf } from '../api/_cadlib.js';

const host = document.getElementById('podecad');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const day = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const svgSrc = (svg) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
const mark = { ok: '✓', warn: '⚠', fail: '✗' };

let data = null, spec = null, shown = 0, view = null, viewer = null;

function save(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ---------- the 3D view ----------
function loftGeometry(p) {
  const R = loftRings(p, 48, 8), n = 48, pos = [], idx = [];
  for (const ring of R) for (const q of ring) pos.push(...q);
  for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + ((j + 1) % n); idx.push(a, a + n, b, b, a + n, b + n); }
  // close the bottom and top with a centre point each
  for (const [ri, flip] of [[0, true], [R.length - 1, false]]) {
    const c = pos.length / 3, ring = R[ri], m = ring.reduce((acc, q) => [acc[0] + q[0] / n, acc[1] + q[1] / n, acc[2] + q[2] / n], [0, 0, 0]);
    pos.push(...m);
    for (let j = 0; j < n; j++) { const a = ri * n + j, b = ri * n + ((j + 1) % n); if (flip) idx.push(c, b, a); else idx.push(c, a, b); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// a tube is round bars between its path points, with round joints (the same as the CAD file's hull chain)
function tubeObject(p, mat) {
  const g = new THREE.Group(), r = p.size[0] / 2;
  p.path.forEach((a, i) => {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 10), mat); ball.position.set(...a); g.add(ball);
    const b = p.path[i + 1]; if (!b) return;
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), len = A.distanceTo(B);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 16), mat);
    bar.position.copy(A).add(B).multiplyScalar(0.5); bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()); g.add(bar);
  });
  return g;
}
function geometry(p) {
  const [x, y, z] = p.size;
  if (p.shape === 'loft') return loftGeometry(p);
  if (p.shape === 'box') return new THREE.BoxGeometry(x, y, z);
  if (p.shape === 'sphere') return new THREE.SphereGeometry(x / 2, 40, 24);
  if (p.shape === 'ellipsoid') { const g = new THREE.SphereGeometry(1, 48, 28); g.scale(x / 2, y / 2, z / 2); return g; }
  if (p.shape === 'cylinder') { const g = new THREE.CylinderGeometry(z / 2, z / 2, y, 40); g.scale(x / z, 1, 1); return g; }
  const r = Math.min(x, z) / 2; return new THREE.CapsuleGeometry(r, Math.max(0.1, y - 2 * r), 10, 24);
}
function makeViewer(canvas) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true }); } catch (e) { return null; }
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#fffdf3');
  const cam = new THREE.PerspectiveCamera(35, 1, 5, 5000);
  const controls = new OrbitControls(cam, canvas); controls.enableDamping = true;
  scene.add(new THREE.HemisphereLight('#fff8e6', '#6b5a40', 1.6));
  const sun = new THREE.DirectionalLight('#ffffff', 1.6); sun.position.set(300, 600, 500); scene.add(sun);
  const grid = new THREE.GridHelper(600, 24, '#c9b28a', '#e6d8b8'); scene.add(grid);
  let spec = null, root = null, joints = [], xray = false, moving = false, t = 0, alive = true;
  const shellMats = [], inks = [];
  function build(s) {
    if (root) { scene.remove(root); root.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); }
    root = new THREE.Group(); joints = []; shellMats.length = 0; inks.length = 0; spec = s;
    const by = new Map(s.parts.map((p) => [p.id, p]));
    const jointOf = (p) => { for (let q = p; q; q = q.parent ? by.get(q.parent) : null) if (q.joint) return q; return null; };
    // a group per joint, nested like the parts are, so moving a joint carries everything attached to it
    const groups = new Map();
    const groupFor = (jp) => {
      if (!jp) return root;
      if (groups.has(jp.id)) return groups.get(jp.id).g;
      const parentJ = jp.parent ? jointOf(by.get(jp.parent)) : null, pg = groupFor(parentJ);
      const g = new THREE.Group(), base = parentJ ? parentJ.joint.pivot : [0, 0, 0];
      g.position.set(jp.joint.pivot[0] - base[0], jp.joint.pivot[1] - base[1], jp.joint.pivot[2] - base[2]);
      pg.add(g); groups.set(jp.id, { g, p: jp }); joints.push({ g, p: jp, home: g.position.clone() });
      return g;
    };
    // his outside, the same sculpted skin as everywhere else: every point follows the parts it's nearest, so it bends at his joints
    const L = lookOf(s), M = podeMats(L, 1, 0.95); shellMats.push(M.skin, M.spot, M.line);
    const S0 = sortParts(s), bind = [];
    for (const name of GROUPS) {
      const own = S0.G[name]; if (!own.length) continue;
      const bones = own.map((p) => groupFor(jointOf(p))), F = own.map((p) => partField(p));
      const g = piece(L, name, 1, M, { rig: { weights: (x, y, z) => { const d = F.map((f, i) => [i, f(x, y, z)]).sort((a, b) => a[1] - b[1]).slice(0, 3), w = d.map((q) => Math.exp((d[0][1] - q[1]) / 7)), t = w.reduce((a, b) => a + b, 0); return d.map((q, i) => [q[0], w[i] / t]); } } });
      g.traverse((o) => { o.userData.kind = 'skin'; }); inks.push(g.userData.ink); root.add(g); bind.push([g, bones]);
    }
    for (const e of L.eyes) { const src = s.parts.find((p) => p.kind === 'eye' && !/pupil/.test(p.id) && Math.sign(p.at[0]) === Math.sign(e.at[0])), jp = jointOf(src), g = groupFor(jp), o = eyeObject(e, 1, M); if (jp) o.base.position.sub(new THREE.Vector3(...jp.joint.pivot)); o.base.traverse((q) => { q.userData.kind = 'skin'; }); g.add(o.base); }
    for (const p of s.parts) {
      if (p.kind === 'eye' || (p.kind === 'shell' && !L.skin.extras.some((q) => q.id === p.id))) continue;
      const jp = jointOf(p), g = groupFor(jp), off = jp ? jp.joint.pivot : [0, 0, 0];
      const shell = p.kind === 'shell';
      const mat = new THREE.MeshStandardMaterial({ color: p.color, roughness: shell ? 0.75 : 0.45, metalness: p.kind === 'frame' ? 0.6 : 0.05, transparent: shell, opacity: 1 });
      if (shell) shellMats.push(mat);
      const m = p.shape === 'tube' ? tubeObject(p, mat) : new THREE.Mesh(geometry(p), mat);
      m.position.set(p.at[0] - off[0], p.at[1] - off[1], p.at[2] - off[2]);
      m.rotation.set(...p.rot.map((d) => (d * Math.PI) / 180), 'XYZ');
      m.name = p.id; m.userData.kind = p.kind; m.traverse((o) => { o.userData.kind = p.kind; }); g.add(m);
    }
    scene.add(root);
    for (const [g, bones] of bind) bindPiece(g, bones);
    setXray(xray);
    const box = new THREE.Box3().setFromObject(root), c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length();
    controls.target.copy(c);
    if (!view) { cam.position.set(c.x + r * 0.9, c.y + r * 0.35, c.z + r * 1.25); view = true; }
  }
  function setXray(on) {
    xray = on;
    for (const k of inks) k.visible = !on;
    for (const m of shellMats) { m.transparent = on; m.opacity = on ? 0.16 : 1; m.depthWrite = !on; m.needsUpdate = true; }
  }
  function aim(where) {
    const c = controls.target, d = cam.position.distanceTo(c);
    const v = where === 'front' ? [0, 0.1, 1] : where === 'side' ? [1, 0.1, 0] : where === 'top' ? [0, 1, 0.001] : [0.6, 0.25, 0.85];
    const n = new THREE.Vector3(...v).normalize().multiplyScalar(d);
    cam.position.copy(c).add(n);
  }
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) { renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
  }
  let last = performance.now();
  (function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (moving) t += dt;
    for (const j of joints) {
      const { type, axis, range } = j.p.joint, ph = Math.sin(t * 1.6 + j.p.id.length);
      const amt = moving ? range[0] + (range[1] - range[0]) * (ph * 0.5 + 0.5) : 0;
      const ax = new THREE.Vector3(...axis).normalize();
      if (type === 'revolute') { j.g.quaternion.setFromAxisAngle(ax, (amt * Math.PI) / 180); j.g.position.copy(j.home); }
      else { j.g.quaternion.identity(); j.g.position.copy(j.home).addScaledVector(ax, amt); }
    }
    if (!alive) return;
    resize(); controls.update(); renderer.render(scene, cam);
    requestAnimationFrame(loop);
  })(last);
  return {
    build, setXray, aim, setMoving: (on) => { moving = on; },
    dispose: () => { alive = false; controls.dispose(); renderer.dispose(); },
    // the mesh is exported at rest, turned z-up the way slicers and CAD programs expect, as binary STL
    // outer: just his outside as one solid (no mechanism, no paint): the master shape for the plushie and the squishy
    stl: (outer = false) => {
      if (outer) { const S0 = sortParts(spec), fs = GROUPS.map((g) => S0.F[g]).filter(Boolean), eyes = S0.P.filter((p) => p.kind === 'eye').map(partField), all = [...fs.map((q) => q.f), ...eyes], lo = [0, 1, 2].map((i) => Math.min(...fs.map((q) => q.box.lo[i]))), hi = [0, 1, 2].map((i) => Math.max(...fs.map((q) => q.box.hi[i]))); return stl(pieceMesh({ f: (x, y, z) => { let d = 1e9; for (const f of all) d = Math.min(d, f(x, y, z)); return d; }, box: { lo, hi } }, 2)); }
      for (const j of joints) { j.g.quaternion.identity(); j.g.position.copy(j.home); }
      for (const k of inks) k.parent?.remove(k);
      root.rotation.x = Math.PI / 2; root.updateMatrixWorld(true);
      const out = new STLExporter().parse(root, { binary: true });
      root.rotation.x = 0; build(spec);
      return out;
    },
    // one printed shell piece, standing the way it goes on the bed
    print: (id) => { const p = printPieces(spec).find((q) => q.id === id); return p && stl(pieceMesh(p, id.startsWith('body') ? 1.5 : 1.3)); },
  };
}

// ---------- the page ----------
function render() {
  const s = spec, sm = summary(s), cs = checks(s), ab = abilities(s, data.moves), lk = likeness(s);
  const latest = data.log?.find((e) => !e.error);
  const vers = (data.versions || []).slice().reverse();
  let h = '<h2 class="cad-h">his 3D model <span class="bl-n">CAD model · version ' + s.v + ' · his main focus</span></h2>' +
    '<p class="bl-intro">this is the master shape all three of his bodies come from: the robot is built inside it, the plushie\'s pattern and the squishy\'s mould are made from it. every couple of hours pode compares it with his token image and model sheet, reads the engineering checks, and makes a few changes: closer to how he looks first, then closer to a body that can really be built and really move. when it\'s time to build, this is the blueprint. it\'s a concept model he is still refining: nothing here has been built or tested yet.</p>' +
    '<div class="cad-stage"><canvas id="cadCanvas"></canvas><div class="cad-fallback" hidden></div>' +
    '<div class="cad-tools"><button data-aim="front">front</button><button data-aim="side">side</button><button data-aim="top">top</button><button data-aim="three">3/4</button>' +
    '<label><input type="checkbox" id="cadXray"> see inside</label><label><input type="checkbox" id="cadMove"> move joints</label></div></div>' +
    '<div class="cad-stats">' + [['version', s.v], ['looks like him', lk.score + '%'], ['can do', sm.can + ' of ' + ab.length], ['parts', sm.parts], ['motors', sm.motors], ['joints', sm.joints], ['weight', (sm.mass_g / 1000).toFixed(2) + ' kg'], ['size (mm)', sm.size.join(' × ')]].map(([k, v]) => '<div><b>' + esc(v) + '</b><span>' + k + '</span></div>').join('') + '</div>' +
    '<div class="cad-files">files: <button data-dl="outer">outer shape (.stl)</button> <button data-dl="scad">OpenSCAD (.scad)</button> <button data-dl="mjcf">MuJoCo physics (.xml)</button> <button data-dl="stl">everything (.stl)</button> <button data-dl="json">parts list (.json)</button>' +
    '<span class="bl-small">the outer shape is the master: what a squishy factory makes its mould from and what a plushie pattern is cut from, in his resting pose with no joints (the joints and everything inside are the robot\'s only). the .scad opens in OpenSCAD or FreeCAD, which can export STEP for other CAD programs.</span></div>' +
    '<div class="cad-files">3D print his shell: ' + [['body-lower', 'body, lower half'], ['body-upper', 'body, upper half and head'], ['arm-left', 'left arm'], ['arm-right', 'right arm'], ['leg-left', 'left leg'], ['leg-right', 'right leg'], ['eye', 'eye (print two)']].map(([id, n]) => '<button data-print="' + id + '">' + n + '</button>').join(' ') +
    '<span class="bl-small">real size, hollow with 3 mm walls, each one already standing the way it goes on the printer. the two body halves join at his widest point with six 3 mm pins, the eyes push into their sockets, and his mouth and spots are pressed in so there is an edge to paint up to. the bottom half and the limbs need support material. an arm or leg here is the resting pose, for a display shell: the joints and motor openings of the robot are still being designed.</span></div>';
  if (shown !== 0) h += '<p class="cad-old">you\'re looking at an older version. <button data-ver="0">back to the newest</button></p>';
  // how close he is to his model sheet, view by view, and how that has gone version to version
  const trend = vers.map((v) => ({ v: v.v, score: likeness(cleanSpec(v)).score }));
  h += '<h3 class="bl-h">how much it looks like him</h3><p class="bl-small">his model\'s outline laid over his outline from the model sheet. grey: matches. <span style="color:#d23c3c">red</span>: he\'s there on the sheet, the model isn\'t. <span style="color:#3c6fd2">blue</span>: the model sticks out where he doesn\'t. scored by how much the two overlap.</p>' +
    '<div class="cad-like"><img src="' + svgSrc(likenessSvg(s)) + '" alt="model outline against his model sheet"><div><b>front ' + lk.front.score + '% · side ' + lk.side.score + '%</b>' +
    '<p class="bl-small">width to height: front ' + lk.front.ratio + ' (sheet ' + lk.front.refRatio + '), side ' + lk.side.ratio + ' (sheet ' + lk.side.refRatio + ')</p>' +
    (trend.length > 1 ? '<p class="bl-small">by version: ' + trend.map((t) => 'v' + t.v + ' ' + t.score + '%').join(' → ') + '</p>' : '') + '</div></div>';
  // the roadmap: what the body can do, in order, up to the moves he does in powerbomb
  h += '<h3 class="bl-h">what his body can do</h3><p class="bl-small">he builds it up one ability at a time, working toward doing in real life what he does in powerbomb. each one is checked by code against the model: the joints are there, the motors are strong enough for his weight, the battery can keep up.</p><ol class="cad-road">' +
    ab.map((a) => '<li class="' + (a.done ? 'done' : a.next ? 'next' : 'later') + '"><b>' + (a.done ? '✓ ' : a.next ? '→ ' : '') + esc(a.name) + '</b>' + (a.next && a.missing.length ? '<ul>' + a.missing.map((m) => '<li>needs ' + esc(m) + '</li>').join('') + '</ul>' : '') + '</li>').join('') + '</ol>';
  // how he really moves, from the games people play: what the robot body has to match
  const mv = data.moves;
  h += '<h3 class="bl-h">how he moves (from powerbomb)</h3>';
  if (!mv) h += '<p class="bl-small">every game of powerbomb people play, pode studies how his body moves: how high and long he jumps, how far he flips, how hard he lands, how his hips and knees swing. the robot body has to be able to move like that (the plushie and squishy don\'t move). nothing to learn from yet.</p>';
  else h += '<p class="bl-small">from ' + mv.games + ' games people played (' + mv.jumps + ' jumps), scaled to his real size. the robot body has to be able to move like this; the plushie and squishy don\'t move. anonymous: only the moves are kept.</p><div class="cad-stats">' +
    [['big jump', mv.jumpMm + ' mm'], ['push-off', mv.takeoff + ' m/s'], ['air', mv.airtime + ' s'], ['flips', (mv.flips || 0) + ' turns'], ['hip swing', mv.hip ? (mv.hip[1] - mv.hip[0]) + '°' : '?'], ['knee swing', mv.knee ? (mv.knee[1] - mv.knee[0]) + '°' : '?'], ['carrying', Math.round((mv.carry || 0) * 100) + '%']].map(([k, v]) => '<div><b>' + esc(v) + '</b><span>' + k + '</span></div>').join('') + '</div>';
  {
    const L = (data && data.lang && data.lang.principles) || [], act = L.filter((p) => p.status !== 'retired'), gone = L.filter((p) => p.status === 'retired');
    h += '<h3 class="bl-h">his design language</h3><p class="bl-small">the inside of his robot body doesn\'t have to look like anyone else\'s robot. pode makes up his own engineering principles, names them and designs by them, looking for the uncommon and even the never-done, aiming for a body that is simple and elegant but also strong and hard to break. each time a change follows one, code scores it by what happened to the checks, the abilities, the weight and the part count. he keeps what the numbers back up and retires the rest. his outside always stays his token image.</p>';
    if (!act.length) h += '<p class="bl-wait">no principles yet. he starts his language in his next session.</p>';
    else h += '<ul class="cad-lang">' + act.map((p) => '<li class="' + p.status + '"><div class="cad-lang-h"><b>' + esc(p.name) + '</b><span class="cad-tag ' + p.status + '">' + (p.status === 'kept' ? 'kept' : 'trying') + '</span>' + (p.wild ? '<span class="cad-tag wild">uncommon</span>' : '') + '</div><div>' + esc(p.rule) + '</div><div class="bl-small">since v' + p.born + ' · used ' + p.used + (p.used === 1 ? ' time' : ' times') + ' · score <b class="' + (p.score > 0 ? 'up' : p.score < 0 ? 'down' : '') + '">' + (p.score > 0 ? '+' : '') + p.score + '</b>' + (p.why ? ' · ' + esc(p.why) : '') + '</div>' + (p.verdict ? '<div class="bl-small">' + esc(p.verdict) + '</div>' : '') + '</li>').join('') + '</ul>';
    if (gone.length) h += '<details class="bl-sub"><summary>retired (' + gone.length + ')</summary><ul class="bl-list">' + gone.map((p) => '<li><b>' + esc(p.name) + ':</b> ' + esc(p.rule) + (p.verdict ? ' <span class="bl-small">(' + esc(p.verdict) + ')</span>' : '') + '</li>').join('') + '</ul></details>';
  }
  {
    const G = data && data.gym;
    if (G && shown === 0) {
      h += '<h3 class="bl-h">physics test</h3><p class="bl-small">every version of his body goes into MuJoCo, the open-source physics engine (from DeepMind) that robot-learning gyms run on: real gravity, real motor limits. he has to sit still, take a shove, hold his pose without maxing out a motor, and move each joint through its range without tipping over. a simulation is a first check, not a real robot.</p>';
      if (!G.ok) h += '<p class="bl-wait">the physics test could not run on this version: ' + esc(G.error || '') + '</p>';
      else h += '<ul class="cad-checks">' + G.tests.map((t) => '<li class="' + t.level + '"><b>' + mark[t.level] + '</b> ' + esc(t.text) + '</li>').join('') + '</ul><p class="bl-small">' + esc(G.engine || 'MuJoCo') + ' · version ' + G.v + ' · download the physics model under files to run it yourself</p>';
    }
  }
  {
    const R = (data && data.reading) || [];
    if (R.length) h += '<h3 class="bl-h">what he\'s read</h3><p class="bl-small">papers the dev gave him. he keeps only the lessons that apply to building his body, and his CAD sessions design with them.</p>' +
      R.map((r) => '<details class="bl-sub"><summary><a href="' + esc(r.url) + '" target="_blank" rel="noopener">' + esc(r.title) + ' ↗</a> <span class="bl-small">' + esc(r.who) + '</span></summary><p class="bl-small">' + esc(r.about) + '</p><ul class="bl-list">' + r.lessons.map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul></details>').join('');
  }
  h += '<h3 class="bl-h">print checks</h3><ul class="cad-checks">' + printChecks(s).map((c) => '<li class="' + c.level + '"><b>' + mark[c.level] + '</b> ' + esc(c.text) + '</li>').join('') + '</ul>';
  h += '<h3 class="bl-h">engineering checks</h3><ul class="cad-checks">' + cs.map((c) => '<li class="' + c.level + '"><b>' + mark[c.level] + '</b> ' + esc(c.text) + '</li>').join('') + '</ul>';
  if (latest) {
    h += '<h3 class="bl-h">latest work · ' + day(latest.at) + ' · v' + latest.from + ' → v' + latest.v + '</h3>';
    if (latest.note) h += '<p class="bl-note">“' + esc(latest.note) + '”</p>';
    if (latest.look) h += '<p class="bl-small">next to his token image: ' + esc(latest.look) + '</p>';
    if (latest.likeness) h += '<p class="bl-small">looks like him: front ' + latest.likeness.before[0] + '% → ' + latest.likeness.after[0] + '%, side ' + latest.likeness.before[1] + '% → ' + latest.likeness.after[1] + '%</p>';
    if ((latest.changes || []).length) h += '<ul class="bl-list">' + latest.changes.map((c) => '<li>' + esc(c.text) + (c.why ? ' <span class="bl-small">(' + esc(c.why) + ')</span>' : '') + '</li>').join('') + '</ul>';
    if ((latest.skipped || []).length) h += '<p class="bl-small">skipped (they didn\'t check out, so he\'ll fix and retry them): ' + latest.skipped.map(esc).join(' · ') + '</p>';
    if (latest.lang && ((latest.lang.changes || []).length || (latest.lang.used || []).length)) h += '<p class="bl-small">design language: ' + [...(latest.lang.used || []).map((u) => 'followed ' + esc(u.name) + ' (' + u.changes + ')'), ...(latest.lang.changes || []).map((c) => esc(c.text))].join(' · ') + ' · session score ' + (latest.lang.score > 0 ? '+' : '') + latest.lang.score + '</p>';
    if (latest.next) h += '<p class="bl-small">next time: ' + esc(latest.next) + '</p>';
  } else h += '<p class="bl-wait">this is his first rough model. his first day of work on it is coming up.</p>';
  if (vers.length > 1) {
    h += '<h3 class="bl-h">every version</h3><div class="cad-vers">' + vers.map((v, i) => {
      const idx = vers.length - 1 - i;
      return '<button data-ver="' + idx + '" class="' + (idx === shown ? 'on' : '') + '"><img src="' + svgSrc(project(cleanSpec(v), { view: 'front', size: 120, label: false })) + '" alt="version ' + v.v + '" width="72" height="72"><span>v' + v.v + '</span></button>';
    }).join('') + '</div>';
  }
  const older = (data.log || []).slice(1).filter((e) => !e.error);
  if (older.length) h += '<details class="bl-sub"><summary>earlier days (' + older.length + ')</summary>' + older.map((e) => '<div class="cad-day"><b>' + day(e.at) + ' · v' + e.from + ' → v' + e.v + '</b> ' + esc(e.note) + '<ul class="bl-list">' + (e.changes || []).map((c) => '<li>' + esc(c.text) + '</li>').join('') + '</ul></div>').join('') + '</details>';
  h += '<details class="bl-sub"><summary>all ' + s.parts.length + ' parts</summary><div class="cad-scroll"><table class="bl-cmp cad-parts"><tr><th>part</th><th>what</th><th>real part / material</th><th>size (mm)</th><th>g</th></tr>' +
    s.parts.map((p) => '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.kind) + (p.joint ? ' · ' + p.joint.type + ' joint' : '') + '</td><td>' + esc(p.ref || p.material || '') + '</td><td class="cad-n">' + p.size.map((v) => Math.round(v)).join(' × ') + '</td><td class="cad-n">' + (p.mass_g != null ? p.mass_g : '~') + '</td></tr>').join('') + '</table></div></details>';
  host.innerHTML = h;

  const canvas = host.querySelector('#cadCanvas');
  view = null;
  if (viewer) viewer.dispose();
  const v = viewer = makeViewer(canvas);
  if (!v) {
    canvas.hidden = true;
    const fb = host.querySelector('.cad-fallback'); fb.hidden = false;
    fb.innerHTML = ['front', 'side'].map((w) => '<img src="' + svgSrc(project(s, { view: w, size: 360 })) + '" alt="' + w + '">').join('') + '<img src="' + svgSrc(project(s, { view: 'front', xray: true, size: 360 })) + '" alt="x-ray">';
    host.querySelector('.cad-tools').hidden = true;
  } else v.build(s);
  host.querySelectorAll('[data-aim]').forEach((b) => b.addEventListener('click', () => v && v.aim(b.dataset.aim)));
  host.querySelector('#cadXray').addEventListener('change', (e) => v && v.setXray(e.target.checked));
  host.querySelector('#cadMove').addEventListener('change', (e) => v && v.setMoving(e.target.checked));
  host.querySelectorAll('[data-ver]').forEach((b) => b.addEventListener('click', () => {
    shown = Number(b.dataset.ver);
    spec = shown === 0 ? data.spec : cleanSpec(data.versions[shown]);
    render();
  }));
  host.querySelectorAll('[data-dl]').forEach((b) => b.addEventListener('click', () => {
    const name = 'pode-body-v' + s.v;
    if (b.dataset.dl === 'scad') save(name + '.scad', toScad(s), 'text/plain');
    if (b.dataset.dl === 'mjcf') save(name + '-mujoco.xml', toMjcf(s), 'application/xml');
    if (b.dataset.dl === 'json') save(name + '.json', JSON.stringify(s, null, 2), 'application/json');
    if (b.dataset.dl === 'stl' && v) save(name + '.stl', v.stl(), 'application/octet-stream');
    if (b.dataset.dl === 'outer' && v) save(name + '-outer-shape.stl', v.stl(true), 'application/octet-stream');
  }));
  host.querySelectorAll('[data-print]').forEach((b) => b.addEventListener('click', () => {
    if (!viewer) return; const t = b.textContent; b.textContent = 'cutting it out…'; b.disabled = true;
    setTimeout(() => { try { const f = viewer.print(b.dataset.print); if (f) save('pode-shell-v' + (spec.v || 1) + '-' + b.dataset.print + '.stl', f, 'application/octet-stream'); } finally { b.textContent = t; b.disabled = false; } }, 30);
  }));
}

async function load(given) {
  if (given) data = given;
  else try {
    const r = await fetch('/api/body?cad=1', { cache: 'no-store' });
    data = r.ok ? await r.json() : null;
  } catch (e) { data = null; }
  if (!data || !data.enabled) data = { spec: withShape(SEED), versions: [], log: [] };
  data.spec = cleanSpec(data.spec);
  if (!data.versions.length) data.versions = [data.spec];
  // versions newest first; make sure the newest is the current model
  if (data.versions[0].v !== data.spec.v) data.versions.unshift(data.spec);
  spec = data.spec; shown = 0;
  render();
}
// live: a new version shows up on its own (checked every minute; only redrawn when the version changes and you're looking at the newest)
async function poll() {
  if (document.hidden || !data) return;
  try {
    const r = await fetch('/api/body?cad=1', { cache: 'no-store' }); if (!r.ok) return;
    const j = await r.json(); if (!j.enabled || !j.spec || j.spec.v === data.spec.v) return;
    if (shown !== 0) { data = { ...data, pending: j }; return; }
    const y = window.scrollY, xray = host.querySelector('#cadXray')?.checked, moving = host.querySelector('#cadMove')?.checked;
    await load(j);
    window.scrollTo(0, y);
    const xr = host.querySelector('#cadXray'); if (xr && xray) { xr.checked = true; xr.dispatchEvent(new Event('change')); }
    const mv = host.querySelector('#cadMove'); if (mv && moving) { mv.checked = true; mv.dispatchEvent(new Event('change')); }
    const h = host.querySelector('h2'); if (h) { const n = document.createElement('span'); n.className = 'bl-small'; n.textContent = ' · just updated'; h.appendChild(n); }
  } catch {}
}
if (host) { load(); setInterval(poll, 60000); document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); }); }
