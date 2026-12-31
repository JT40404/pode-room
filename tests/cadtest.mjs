process.env.PODE_SAVER = 'off'; // these check the normal pace
// pode's mechanical body CAD: the model, the engineering checks, the daily refinement, the CAD file and the page
const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
let fail = 0;
const assert = (c, m) => { if (c) console.log('ok  ', m); else { fail++; console.log('FAIL', m); } };
const store = new Map();
const run = ([cmd, ...a]) => {
  cmd = String(cmd).toUpperCase();
  if (cmd === 'GET') return store.get(a[0]) ?? null;
  if (cmd === 'SET') { if (a.includes('NX') && store.has(a[0])) return null; store.set(a[0], String(a[1])); return 'OK'; }
  if (cmd === 'INCR') { const n = Number(store.get(a[0]) || 0) + 1; store.set(a[0], String(n)); return n; }
  if (cmd === 'EXPIRE') return 1;
  if (cmd === 'LPUSH') { const l = store.get(a[0]) || []; l.unshift(...a.slice(1).reverse()); store.set(a[0], l); return l.length; }
  if (cmd === 'LTRIM') { const l = store.get(a[0]) || []; store.set(a[0], l.slice(Number(a[1]), Number(a[2]) + 1)); return 'OK'; }
  if (cmd === 'LRANGE') return (store.get(a[0]) || []).slice(Number(a[1]), Number(a[2]) + 1);
  throw new Error('fake redis: ' + cmd);
};
Object.assign(process.env, { UPSTASH_REDIS_REST_URL: 'https://fake-redis', UPSTASH_REDIS_REST_TOKEN: 't', ANTHROPIC_API_KEY: 'test', PODE_AI_DAILY_CALLS: '0' });
globalThis.fetch = async (url, opts) => { const b = JSON.parse(opts.body); const out = String(url).endsWith('/pipeline') ? b.map((c) => ({ result: run(c) })) : { result: run(b) }; return { ok: true, json: async () => out }; };
const C = await import(root + '/api/_cadlib.js');
const D = await import(root + '/api/_cad.js');
const fs = await import('node:fs'), path = await import('node:path');

// his first model
const S = C.SEED, sm = C.summary(S), cs = C.checks(S);
assert(S.parts.length > 15 && sm.motors >= 3 && sm.joints >= 3, 'his first model has a shell, insides, motors and moving joints');
assert(S.parts.some((p) => p.kind === 'power') && S.parts.some((p) => p.kind === 'electronics') && !cs.some((c) => c.level === 'fail'), 'it has power and a controller, and no check fails outright');
assert(S.parts.filter((p) => p.kind === 'actuator').every((p) => p.ref && p.mass_g && p.torque_kgcm), 'every motor is a real part with its weight and torque');
assert(!/toad|frog/i.test(JSON.stringify(S)), 'nothing in it calls him a toad or a frog');

// the engineering checks catch real problems
const has = (sp, re, level) => C.checks(sp).some((c) => re.test(c.text) && (!level || c.level === level));
let t = C.applyOps(S, [{ op: 'set', id: 'battery', field: 'at', value: [0, 36, 300] }]).spec;
assert(has(t, /battery pack sits outside his shell/, 'fail'), 'a part moved outside his shell is caught');
t = C.applyOps(S, [{ op: 'set', id: 'driver', field: 'at', value: [0, 150, -25] }]).spec;
assert(has(t, /servo driver and controller take up the same space|controller and servo driver take up the same space/), 'two parts in the same space are caught');
{
  const dup = C.applyOps(S, [{ op: 'add', part: { ...S.parts.find((p) => p.id === 'neck_servo'), id: 'neck_servo2', name: 'neck servo again' } }]).spec;
  assert(has(dup, /neck servo again is a duplicate of neck servo/, 'fail'), 'the same part added twice in the same place fails, so he removes the copy first');
  assert(!C.checks(t).some((c) => /duplicate/.test(c.text)), 'two different parts that overlap are only a warning');
}
{
  const D = await import('../api/_cad.js'), A = await import('../api/_activity.js');
  A.setPaceForTest(A.paceFor(40));
  process.env.PODE_BODY_SPRINT_UNTIL = new Date(Date.UTC(2030, 0, 1)).toISOString(); process.env.PODE_BODY_SPRINT_MIN = '10';
  const t0 = Date.UTC(2029, 0, 1, 12, 0), a = D.cadSlot(t0), b = D.cadSlot(t0 + 10 * 60000);
  assert(D.sprintOn(t0) && a !== b && D.bodyMs(t0) === 600000, 'in a sprint a new session opens every 10 minutes');
  const after = Date.UTC(2030, 0, 2);
  assert(!D.sprintOn(after) && D.cadSlot(after) === D.cadSlot(after + 30 * 60000) && D.bodyMs(after) === 2 * 3600000, 'when the sprint ends it goes back to every 2 hours on its own');
  const B = await import('../api/_body.js');
  assert(B.slotIndex(t0) !== B.slotIndex(t0 + 10 * 60000) && B.slotMs(t0) === 600000 && B.slotMs(after) === 2 * 3600000, 'the body lab follows the same sprint');
  A.setPaceForTest(A.paceFor(8)); assert(D.bodyMs(t0) === 1800000 && B.slotMs(t0) === 1800000, 'some activity: the sprint runs at a third of the speed');
  A.setPaceForTest(A.paceFor(0)); assert(D.bodyMs(t0) === 3600000 && B.slotMs(t0) === 3600000 && D.cadSlot(t0) !== a, 'a quiet site: the sprint slows to about hourly, on its own slots');
  assert(A.paceFor(25).level === 'busy' && A.paceFor(6).level === 'some' && A.paceFor(5).level === 'quiet', 'activity levels');
  A.setPaceForTest(A.paceFor(40));
  delete process.env.PODE_BODY_SPRINT_UNTIL; delete process.env.PODE_BODY_SPRINT_MIN;
}
t = C.applyOps(S, [{ op: 'remove', id: 'neck_servo' }]).spec;
assert(has(t, /head shell's joint has no motor/, 'fail'), 'a joint with its motor removed is caught');
t = C.applyOps(S, [{ op: 'set', id: 'neck_servo', field: 'torque_kgcm', value: 1 }]).spec;
assert(has(t, /neck servo is too weak/, 'warn'), 'a motor too weak for what it moves is caught');
t = C.applyOps(S, [{ op: 'add', part: { id: 'anvil', name: 'anvil', kind: 'frame', shape: 'box', size: [40, 40, 40], at: [0, 200, 200], mass_g: 5000 } }]).spec;
assert(has(t, /would tip/, 'fail'), 'weight that would tip him over is caught');
t = C.applyOps(S, [{ op: 'set', id: 'base', field: 'at', value: [0, -20, 0] }]).spec;
assert(has(t, /below the floor/, 'fail'), 'parts through the floor are caught');
t = C.applyOps(S, [{ op: 'set', id: 'belly', field: 'size', value: [300, 230, 215] }]).spec;
assert(has(t, /bigger than a 256 mm printer bed/, 'warn'), 'a shell piece too big to print in one go is caught');

// his changes are checked one by one
const r = C.applyOps(S, [
  { op: 'set', id: 'eye_l', field: 'size', value: [52, 52, 52], why: 'eyes are bigger' },
  { op: 'add', part: { id: 'lid_l', name: 'left eyelid', kind: 'mechanism', shape: 'box', size: [40, 4, 20], at: [-52, 300, 60], parent: 'head' }, why: 'blinking' },
  { op: 'set', id: 'nope', field: 'size', value: [1, 1, 1] },
  { op: 'set', id: 'eye_l', field: 'joint', value: { type: 'wobble' } },
  { op: 'add', part: { id: 'Bad Id', shape: 'box' } },
  { op: 'set', id: 'eye_l', field: 'parent', value: 'eye_l' },
  { op: 'explode' },
]);
assert(r.applied.length === 2 && r.rejected.length === 5 && r.spec.v === S.v + 1, 'good changes go in, bad ones are skipped and said why, and the version goes up');
assert(r.spec.parts.find((p) => p.id === 'eye_l').size[0] === 52 && r.spec.parts.some((p) => p.id === 'lid_l') && /52/.test(r.applied[0].text), 'what changed is written down plainly');
assert(C.applyOps(S, Array.from({ length: 40 }, (_, i) => ({ op: 'set', id: 'belly', field: 'color', value: '#00000' + (i % 10) }))).applied.length === C.LIMITS.opsPerDay, 'only a handful of changes a day');
const huge = C.cleanSpec({ parts: Array.from({ length: 200 }, (_, i) => ({ id: 'p' + i, shape: 'box', size: [9999, -5, 'x'], at: [0, 0, 0] })) });
assert(huge.parts.length === C.LIMITS.parts && huge.parts[0].size[0] === 600 && huge.parts[0].size[1] === 1, 'sizes and part counts stay within limits');
const loop = C.cleanSpec({ parts: [{ id: 'a', shape: 'box', parent: 'b' }, { id: 'b', shape: 'box', parent: 'a' }] });
assert(loop.parts.some((p) => !p.parent), 'parts can\'t be their own grandparents');

// drawings and the CAD file
const svg = C.project(S, { view: 'front' }), xr = C.project(S, { view: 'front', xray: true });
assert(/^<svg/.test(svg) && (svg.match(/<polygon/g) || []).length < (xr.match(/<polygon/g) || []).length && !/<script|href/i.test(xr), 'outside drawings hide his insides; x-ray shows them');
const scad = C.toScad(S);
assert(S.parts.every((p) => scad.includes(`module ${p.id}()`)) && /rotate\(\[90, 0, 0\]\)/.test(scad) && /show_shell/.test(scad) && /\[pode industries\]/.test(scad), 'the OpenSCAD file has every part, turns him z-up, and can hide the shell');
assert(/MG996R/.test(scad) && /revolute joint/.test(scad), 'the file notes the real parts and the joints');

// a day's work with a stand-in model
{
  const calls = [];
  const reply = { look: 'eyes too small. the frog in me says bigger.', ops: [{ op: 'set', id: 'eye_l', field: 'size', value: [54, 54, 54], why: 'match the token' }, { op: 'set', id: 'eye_r', field: 'size', value: [54, 54, 54], why: 'match the token' }, { op: 'remove', id: 'ghost' }], note: 'bigger eyes today.', next: 'mount the base plate inside.' };
  const fake = async (body) => { calls.push(body); return { content: [{ type: 'text', text: JSON.stringify(reply) }], stop_reason: 'end_turn' }; };
  const img = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AA==' } };
  const deps = { call: fake, images: [img, img, img] };
  const first = await D.runCad({ deps, now: Date.UTC(2026, 11, 24, 13) });
  assert(first.ran && first.v === 2 && first.changes === 2 && first.skipped === 1, 'his first day: the changes go in and the model moves to version 2');
  const pr = calls[0].messages[0].content;
  assert(pr[0].type === 'image' && pr[2].type === 'image' && /token image/.test(pr[3].text) && /model sheet/.test(pr[3].text) && /engineering checks/.test(pr[3].text) && /never buy/.test(pr[3].text), 'he sees his token image, his model sheet, his model, the checks, and it is design only');
  const sheetPath = path.join(root, 'public/pode-sheet.webp');
  assert(fs.existsSync(sheetPath), 'his model sheet is on the site for him to look at');
  const again = await D.runCad({ deps, now: Date.UTC(2026, 11, 24, 13, 50) });
  assert(!again.ran, 'once per 2-hour session');
  const cad = await D.readCad();
  assert(cad.spec.v === 2 && cad.versions.length === 2 && cad.versions[1].v === 1 && cad.log[0].changes.length === 2 && !/frog/i.test(cad.log[0].look), 'every version is kept, with what he changed and why (and he is never a frog)');
  const day2 = await D.runCad({ deps: { ...deps, call: async () => ({ content: [{ type: 'text', text: 'sorry, no json today' }] }) }, now: Date.UTC(2026, 11, 25, 13) });
  assert(day2.ran && day2.error && (await D.readCad()).spec.v === 2, 'a bad day leaves the model as it was and notes what went wrong');
  const retry = await D.runCad({ deps, now: Date.UTC(2026, 11, 25, 13, 40) });
  assert(retry.ran && retry.v === 3, 'and a day that went wrong can be tried again');
  assert(!(await D.runCad({ deps, now: Date.UTC(2026, 11, 25, 13, 55) })).ran, 'but once it has worked, that session is done');
  {
    const squash = { look: 'x', ops: [{ op: 'set', id: 'leg_l', field: 'at', value: [-420, 60, -10], why: 'move it' }, { op: 'set', id: 'leg_r', field: 'at', value: [420, 60, -10], why: 'move it' }, { op: 'set', id: 'battery', field: 'at', value: [-20, 40, -8], why: 'move it' }] };
    const r = await D.runCad({ deps: { ...deps, call: async () => ({ content: [{ type: 'text', text: JSON.stringify(squash) }], stop_reason: 'end_turn' }) }, now: Date.UTC(2026, 11, 27, 13) });
    assert(r.ran && r.looks[1] === r.looks[0] && r.changes === 1, 'an outside change that makes him look less like himself is undone (the likeness never drops)');
    const log = await D.readCad();
    assert(/undone/.test(log.log[0].reverted || '') && log.spec.parts.find((p) => p.id === 'battery').at[0] === -20, 'it says so, and his inside work in the same session stays');
    const pr2 = D.buildPrompt(C.SEED, {});
    assert(/where your outline is off right now/.test(pr2) && /missing \(red: add shape here\)/.test(pr2) && /matching your token image and your model sheet comes first/.test(pr2), 'every session he is told exactly where his outline is off, and that matching himself comes first');
  }
  const sheet = await D.renderSheet(S);
  const meta = await (await import('sharp')).default(sheet).metadata();
  assert(meta.format === 'png' && meta.width === 1260 && meta.height === 420, 'his model is drawn front, side and x-ray for him to look at');
}

// the page and the schedule
{
  const page = fs.readFileSync(path.join(root, 'robopode/index.html'), 'utf8');
  assert(/id="podecad"/.test(page) && /src\/cad\.js/.test(page), 'the body lab page shows his mechanical body');
  const js = fs.readFileSync(path.join(root, 'src/cad.js'), 'utf8');
  assert(/STLExporter/.test(js) && /toScad/.test(js) && /data-dl="json"/.test(js) && /nothing here has been built or tested yet/.test(js), 'with STL, OpenSCAD and parts-list downloads, and it says plainly it is a concept');
  const v = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  assert(v.crons.filter((c) => c.path === '/api/practice?job=cad').length === 1 && /^\d+(,\d+)+ \* \* \* \*$/.test(v.crons.find((c) => c.path === '/api/practice?job=cad').schedule), 'it is his main focus: checked every few minutes, a session every 2 hours (or every few minutes in a sprint)');
  assert(/outer shape \(\.stl\)/.test(js) && /stl\(true\)/.test(js) && /master shape all three/.test(js), 'the outer shape alone downloads as the master for the plushie and the squishy');
  assert(/its outer shape is the master for all three of your bodies/.test(D.buildPrompt(C.SEED, {})), 'he is told the outer shape is the master for all three bodies');
}
// the road to doing powerbomb moves in real life: abilities unlock in order, checked against the model
{
  const ab = C.abilities(S);
  assert(ab[0].done && ab[1].next && ab.slice(2).every((a) => !a.done && !a.next) && /flips/.test(ab[ab.length - 1].name), 'his first model can sit and look around; arms are next; flips come last');
  // build arms and legs onto a copy and watch abilities unlock
  const servo = (id, x, y, z, t = 25) => ({ id, name: id, kind: 'actuator', shape: 'box', size: [40, 37, 20], at: [x, y, z], ref: 'test servo', mass_g: 60, torque_kgcm: t, stall_current_a: 2.5, parent: 'base' });
  const seg = (id, name, x, y, parent, act, pivotY) => ({ id, name: id, kind: 'frame', shape: 'box', size: [20, 40, 20], at: [x, y, 0], mass_g: 30, parent, joint: { type: 'revolute', name, pivot: [x, pivotY, 0], axis: [1, 0, 0], range: [-60, 60], actuator: act } });
  const ops = [];
  for (const [sd, x] of [['l', -60], ['r', 60]]) {
    ops.push({ op: 'add', part: servo('sp_' + sd, x, 150, -20) }, { op: 'add', part: servo('el_' + sd, x, 120, -20) });
    ops.push({ op: 'add', part: seg('upper_' + sd, 'shoulder_pitch', x, 140, 'belly', 'sp_' + sd, 160) }, { op: 'add', part: seg('fore_' + sd, 'elbow', x, 110, 'upper_' + sd, 'el_' + sd, 125) });
  }
  const armed = C.applyOps(S, ops).spec;
  const ab2 = C.abilities(armed);
  assert(ab2[1].done && ab2[2].next && ab2[2].missing.some((m) => /hip pitch/.test(m)), 'with shoulders and elbows driven, he can move his arms, and standing is next');
  const legOps = [];
  for (const [sd, x] of [['l', -60], ['r', 60]]) {
    for (const [n, y] of [['hip_pitch', 70], ['knee', 45], ['ankle_pitch', 20]]) legOps.push({ op: 'add', part: servo('m_' + n + sd, x, y, -30, 1) }, { op: 'add', part: seg(n + '_' + sd, n, x, y, 'belly', 'm_' + n + sd, y + 15) });
  }
  const weak = C.abilities(C.applyOps(armed, legOps).spec);
  assert(weak[2].next && weak[2].missing.some((m) => /too weak to stand/.test(m)), 'legs with weak servos can\'t stand him up: the numbers say so');
  const strong = C.abilities(C.applyOps(armed, legOps.map((o) => (o.part.kind === 'actuator' ? { ...o, part: { ...o.part, torque_kgcm: 35 } } : o))).spec);
  assert(strong[2].done && strong[3].next && strong[3].id === 'see' && strong[3].missing.some((m) => /a camera/.test(m)), 'with strong enough leg servos he stands, and seeing is next (it needs a camera)');
  { // seeing: a camera up where he looks from, and a brain to run it
    const stood = C.applyOps(armed, legOps.map((o) => (o.part.kind === 'actuator' ? { ...o, part: { ...o.part, torque_kgcm: 35 } } : o))).spec;
    const H = Math.max(...stood.parts.map((p) => p.at[1] + p.size[1] / 2));
    const cam = (y) => ({ op: 'add', part: { id: 'cam', name: 'eye camera', kind: 'sensor', senses: 'vision', shape: 'box', size: [25, 24, 10], at: [0, y, 30], color: '#222222' } });
    const low = C.abilities(C.applyOps(stood, [cam(H * 0.2)]).spec).find((a) => a.id === 'see');
    assert(low.missing.some((m) => /up in his head or an eye/.test(m)), 'a camera down low has to move up to where he looks from');
    const high = C.applyOps(stood, [cam(H * 0.85)]).spec, hasBrain = high.parts.some((p) => p.kind === 'brain');
    const see = C.abilities(high).find((a) => a.id === 'see');
    assert(hasBrain ? see.done || !see.missing.length : see.missing.some((m) => /brain board/.test(m)), 'with a camera in his head (and a brain board to run it) he can see');
    const after = C.abilities(high); assert(!hasBrain || after.find((a) => a.id === 'speak').next, 'once he can see, his voice is next');
    // his voice: a speaker by his mouth, two ears, an amplifier, and the brain to run it
    const noSpk = { ...high, parts: high.parts.filter((p) => !/speaker/i.test(`${p.id} ${p.name} ${p.ref || ''}`)) };
    const sp0 = C.abilities(noSpk).find((a) => a.id === 'speak');
    assert(sp0.missing.some((m) => /a speaker/.test(m)) && sp0.missing.some((m) => /two microphones/.test(m)), 'no speaker or ears yet: he is told he needs both');
    const mic = (id, x) => ({ op: 'add', part: { id, name: 'ear mic ' + id, kind: 'sensor', senses: 'sound', shape: 'box', size: [10, 10, 5], at: [x, H * 0.8, 0], color: '#222222' } });
    const spkLow = { op: 'add', part: { id: 'spk', name: 'speaker', kind: 'electronics', shape: 'box', size: [40, 15, 40], at: [0, H * 0.1, 30], color: '#444444', ref: '40 mm 3 W speaker' } };
    const low2 = C.abilities(C.applyOps(noSpk, [spkLow, mic('ml', -60)]).spec).find((a) => a.id === 'speak');
    assert(low2.missing.some((m) => /up in his head by his mouth/.test(m)) && low2.missing.some((m) => /has 1/.test(m)), 'a speaker down low has to move to his face, and one ear is not two');
    const voiced = C.applyOps(noSpk, [{ ...spkLow, part: { ...spkLow.part, at: [0, H * 0.7, 30] } }, mic('ml', -60), mic('mr', 60), { op: 'add', part: { id: 'amp', name: 'audio amplifier', kind: 'electronics', shape: 'box', size: [20, 4, 20], at: [0, H * 0.5, 0], color: '#226622', ref: 'MAX98357A I2S amp' } }]).spec;
    const sp = C.abilities(voiced).find((a) => a.id === 'speak');
    assert(!hasBrain || sp.done, 'a speaker by his mouth, two ears and an amp: he can talk and listen');
    assert(!hasBrain || C.abilities(voiced).find((a) => a.id === 'balance').next, 'once he has a voice, balancing is next');
  }
  const pr = D.buildPrompt(S, {});
  assert(/powerbomb/.test(pr) && /NEXT: moves his arms/.test(pr) && /shoulder pitch joint with a motor/.test(pr) && /stall_current_a/.test(pr), 'each day he is told his next ability and exactly what it still needs');
}
// sculpting closer to his token image: smooth lofted bodies, bent tubes, spots, and a likeness score against his model sheet
{
  const loft = C.cleanPart({ id: 'body', name: 'body', kind: 'shell', shape: 'loft', at: [0, 0, 0], sections: [[0, 150, 120, 0], [90, 285, 228, -10], [200, 240, 196, 0], [300, 110, 90, 6]], spots: { n: 30, color: '#5a4521', size: [7, 18], seed: 3 } });
  assert(loft && loft.size[0] === 285 && loft.size[1] === 300 && C.inside(loft, [0, 90, 0]) && !C.inside(loft, [200, 90, 0]) && !C.inside(loft, [0, 320, 0]), 'a lofted body knows its size and what is inside it');
  assert(C.cleanPart({ id: 'x', shape: 'loft', sections: [[0, 10, 10]] }) === null && C.cleanPart({ id: 'y', shape: 'tube', path: [[0, 0, 0]] }) === null, 'a loft needs two sections and a tube two points');
  const sp1 = C.spotPoints(loft), sp2 = C.spotPoints(loft);
  assert(sp1.length === 30 && JSON.stringify(sp1) === JSON.stringify(sp2) && sp1.every((q) => q.d >= 7 && q.d <= 18), 'his spots land in the same places every time, at the sizes he set');
  const tube = C.cleanPart({ id: 'mouth', name: 'mouth', kind: 'shell', shape: 'tube', size: [5, 5, 5], at: [0, 248, 0], path: [[-70, 8, 70], [0, -6, 92], [70, 8, 70]] });
  assert(tube && C.inside(tube, [0, 242, 92]) && !C.inside(tube, [0, 248, 0]), 'a tube follows its path');
  const scad = C.toScad({ ...C.SEED, parts: [...C.SEED.parts, loft, tube] });
  assert(/polyhedron\(points/.test(scad) && /hull\(\) \{ translate/.test(scad) && /paint 30 spots/.test(scad), 'lofts, tubes and spots go into the CAD file');
  const L = C.likeness(C.SEED);
  assert(L.front.score > 70 && L.side.score > 70 && L.score === Math.round((L.front.score + L.side.score) / 2), 'his first model already roughly matches his outline');
  const brick = C.cleanSpec({ parts: [{ id: 'brick', kind: 'shell', shape: 'box', size: [100, 300, 100], at: [0, 150, 0] }] });
  assert(C.likeness(brick).score < L.score - 15, 'a model that doesn\'t look like him scores well below one that does');
  const svg = C.likenessSvg(C.SEED);
  assert(/#d23c3c/.test(svg) && /#3c6fd2/.test(svg) && /front: \d+%/.test(svg), 'the outline picture shows where he is missing and where the model sticks out');
  const pr = D.buildPrompt(C.SEED, {});
  assert(/front \d+%, side \d+%/.test(pr) && /"sections"/.test(pr) && /"spots"/.test(pr) && /study yourself every day/.test(pr), 'each day he gets his score and how to sculpt closer');
}
// his changes come back through a tool, so a messy reply can't lose a session
{
  const calls = [];
  const viaTool = async (b) => { calls.push(b); return { stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'submit_changes', input: { look: 'ok', ops: [{ op: 'set', id: 'eye_l', field: 'size', value: [55, 55, 55] }], note: 'eyes.', next: 'mouth.' } }] }; };
  const img = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AA==' } };
  const r = await D.refine(C.SEED, {}, { call: viaTool, images: [img] });
  assert(r.applied.length === 1 && calls[0].tool_choice.name === 'submit_changes' && calls[0].tools[0].input_schema.required.includes('ops') && /submit_changes tool/.test(calls[0].messages[0].content[1].text), 'he hands his changes in through a tool, so the reply is always well-formed');
}
{
  const pr = D.buildPrompt(C.SEED, {});
  assert(/the plushie and the squishy have no joints at\nall/.test(pr) && /resting pose/.test(pr), 'joints are the robot\'s only: the plushie and squishy are one solid piece from the resting outer shape');
}
// a session that would cost him an ability he already had is undone, and says why
{
  store.clear();
  const img = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AA==' } };
  const cut = { look: 'tidying up.', ops: [{ op: 'remove', id: 'neck_servo', why: 'one motor too many' }] };
  const r = await D.runCad({ deps: { call: async () => ({ content: [{ type: 'text', text: JSON.stringify(cut) }], stop_reason: 'end_turn' }), images: [img, img, img] }, now: Date.UTC(2026, 11, 30, 13) });
  const cad = await D.readCad();
  assert(r.ran && cad.spec.parts.some((p) => p.id === 'neck_servo') && /undone: it would lose what the design could already do: sits and looks around/.test(cad.log[0].reverted || ''), 'a tidy-up that would lose an ability he already had (looking around) is undone, with the reason logged');
}

process.exitCode = fail ? 1 : 0;
// thinking is switched off for these long answers (it used to use up the whole reply budget)
{
  const fs = await import('node:fs'), path = await import('node:path');
  for (const f of ['api/_cad.js', 'api/_body.js']) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    assert(/thinking: \{ type: 'disabled' \}/.test(src) && /max_tokens: body\.max_tokens \* 2/.test(src), `${f}: no thinking, and a fallback with more room if the model won't take that`);
  }
}
// copies: a motor that drives no joint is flagged as dead weight; a pi filed as plain electronics is pointed at
{
  const S2 = C.cleanSpec(JSON.parse(JSON.stringify(C.SEED)));
  const extra = C.applyOps(S2, [{ op: 'add', part: { id: 'spare_servo', name: 'spare servo', kind: 'actuator', shape: 'box', size: [40, 37, 20], at: [0, 60, 0], color: '#222222', ref: 'MG996R servo', mass_g: 55, torque_kgcm: 9.4, parent: 'base' } }]).spec;
  assert(C.checks(extra).some((c) => c.level === 'warn' && /1 motor drives no joint, just weight \(55 g\): spare servo/.test(c.text)), 'a motor that drives no joint is flagged as dead weight');
  assert(!C.checks(S2).some((c) => /drives? no joint/.test(c.text)), 'the seed has no idle motors');
  const pi = C.applyOps(S2, [{ op: 'add', part: { id: 'pi', name: 'controller', kind: 'electronics', shape: 'box', size: [52, 12, 28], at: [0, 80, 0], color: '#1f5f3a', ref: 'Raspberry Pi Compute Module 5', parent: 'base' } }]).spec;
  assert(C.checks(pi).some((c) => /controller \(Raspberry Pi Compute Module 5\) is one, but its kind is "electronics"/.test(c.text)), 'a raspberry pi filed as electronics: told to set its kind to brain');
}

// the look loop: real measurements, the arithmetic tidy-up, and resting when stuck
{
  const L = await import('../api/_cadlib.js'), C = await import('../api/_cad.js');
  const tt = (name, ok) => { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
  const seed = L.cleanSpec(L.SEED);
  const m = L.sheetMeasures(seed);
  tt('the sheet is measured at ten heights in both views', m.front.length === 10 && m.side.length === 10 && m.front.every((r) => r.sheet && r.model));
  tt('the measurement text says where it is too wide or short', /mm (too wide|short)|matches/.test(L.measuresText(seed)));
  tt('the prompt carries the measurements and says nothing is unmeasured', /the model sheet IS the measurement/.test(C.buildPrompt(seed, {})) && /% up \(y /.test(C.buildPrompt(seed, {})));
  // twin motors: one carries the joint and names the other as its driver
  const sp = structuredClone(seed);
  const host = sp.parts.find((p) => p.kind === 'shell');
  sp.parts.push({ id: 'hip_a', name: 'left hip pitch (duplicate, to remove)', kind: 'actuator', shape: 'box', size: [40, 37, 20], at: [-60, 60, 0], rot: [0, 0, 0], color: '#2b4fa3', ref: 'old servo', mass_g: 60, torque_kgcm: 20, parent: host.id, joint: { type: 'revolute', pivot: [-60, 60, 0], axis: [1, 0, 0], range: [-30, 90], actuator: 'hip_b', name: 'hip_pitch' } });
  sp.parts.push({ id: 'hip_b', name: 'left hip pitch servo', kind: 'actuator', shape: 'box', size: [40, 37, 20], at: [-60, 60, -4], rot: [0, 0, 0], color: '#2b4fa3', ref: 'HPS-2018', mass_g: 68, torque_kgcm: 20, parent: host.id });
  sp.parts.push({ id: 'knee_x', name: 'left knee servo', kind: 'actuator', shape: 'box', size: [40, 37, 20], at: [-60, 30, 2], rot: [0, 0, 0], color: '#2b4fa3', ref: 'HPS-2018', mass_g: 60, parent: host.id });
  sp.parts.push({ id: 'knee_j', name: 'left knee joint', kind: 'actuator', shape: 'box', size: [40, 37, 20], at: [-60, 30, 0], rot: [0, 0, 0], color: '#2b4fa3', ref: 'HPS-2018', mass_g: 60, parent: host.id, joint: { type: 'revolute', pivot: [-60, 30, 0], axis: [1, 0, 0], range: [-10, 120], actuator: 'knee_j', name: 'knee' } });
  sp.parts.push({ id: 'outside', name: 'ankle servo', kind: 'actuator', shape: 'box', size: [20, 20, 20], at: [0, 40, -100], rot: [0, 0, 0], color: '#2b4fa3', parent: host.id, mass_g: 20, joint: { type: 'revolute', pivot: [0, 40, -100], axis: [1, 0, 0], range: [-20, 20], actuator: 'outside', name: 'ankle_roll' } });
  const t = L.tidy(L.cleanSpec(sp));
  const by = new Map(t.spec.parts.map((p) => [p.id, p]));
  tt('twin motors become one: the joint stays, the real servo\'s specs move over, the copy goes', by.has('hip_a') && !by.has('hip_b') && by.get('hip_a').joint.actuator === 'hip_a' && by.get('hip_a').ref === 'HPS-2018' && !/duplicate/.test(by.get('hip_a').name));
  tt('a motor with no joint sitting on a jointed one is removed', !by.has('knee_x') && by.has('knee_j'));
  const o = by.get('outside');
  tt('a part just outside the shell moves in, with its pivot', o && o.at[2] > -100 && o.joint.pivot[2] === o.at[2] && t.spec.parts.filter((p) => p.kind === 'shell').some((s) => L.inside(s, o.at)));
  tt('the tidy-up says what it did', t.notes.length >= 3);
  tt('a clean model needs no tidying', L.tidy(seed).notes.length === 0);
  { const sc = L.applyOps(seed, [{ op: 'scale_to_height' }]).spec, mot = (x) => x.parts.filter((p) => p.kind === 'actuator').map((p) => p.size.join());
    tt('scale_to_height brings him to 330 mm, keeps the look and the bought parts\' sizes', L.heightOf(sc) === 330 && Math.abs(L.likeness(sc).score - L.likeness(seed).score) <= 1 && mot(sc).join() === mot(seed).join());
    tt('the height check flags anything off 330 mm', L.checks(seed).some((c) => /set at 330 mm/.test(c.text)) && L.checks(sc).some((c) => c.level === 'ok' && /330 mm tall/.test(c.text))); }
  // resting when stuck
  tt('no rest while improving, an hour after 8 stuck sessions, four after 24', C.restMs(3) === 0 && C.restMs(8) === 3600000 && C.restMs(30) === 4 * 3600000);
  const st = C.buildPrompt(seed, { stall: { n: 9, looks: 79 } });
  tt('a stuck odd session makes one measured pass', /one measured pass/.test(st) || !L.abilities(seed).find((a) => a.next));
}
