// one pode everywhere: his room, the game and the robopode CAD model all draw him from the same shared shape
const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
let fail = 0;
const assert = (c, m) => { if (c) console.log('ok  ', m); else { fail++; console.log('FAIL', m); } };
const store = new Map();
const run = ([cmd, ...a]) => {
  cmd = String(cmd).toUpperCase();
  if (cmd === 'GET') return store.get(a[0]) ?? null;
  if (cmd === 'SET') { if (a.includes('NX') && store.has(a[0])) return null; store.set(a[0], String(a[1])); return 'OK'; }
  if (cmd === 'INCR') { const v = Number(store.get(a[0]) || 0) + 1; store.set(a[0], String(v)); return v; }
  if (cmd === 'EXPIRE') return 1;
  if (cmd === 'LPUSH') { const l = store.get(a[0]) || []; l.unshift(...a.slice(1).reverse()); store.set(a[0], l); return l.length; }
  if (cmd === 'LTRIM') { const l = store.get(a[0]) || []; store.set(a[0], l.slice(Number(a[1]), Number(a[2]) + 1)); return 'OK'; }
  if (cmd === 'LRANGE' || cmd === 'LINDEX') return cmd === 'LINDEX' ? (store.get(a[0]) || [])[Number(a[1])] ?? null : (store.get(a[0]) || []).slice(Number(a[1]), Number(a[2]) + 1);
  throw new Error('fake redis: ' + cmd);
};
Object.assign(process.env, { UPSTASH_REDIS_REST_URL: 'https://fake-redis', UPSTASH_REDIS_REST_TOKEN: 't', ANTHROPIC_API_KEY: 'test', PODE_AI_DAILY_CALLS: '0' });
globalThis.fetch = async (url, opts) => { const b = JSON.parse(opts.body); const out = String(url).endsWith('/pipeline') ? b.map((c) => ({ result: run(c) })) : { result: run(b) }; return { ok: true, json: async () => out }; };
const S = await import(root + '/api/_podeshape.js');
const C = await import(root + '/api/_cadlib.js');
const D = await import(root + '/api/_cad.js');
const fs = await import('node:fs'), path = await import('node:path');

const L = S.lookOf({ parts: S.SHAPE_PARTS });
assert(L.body.length > 10 && L.eyes.length === 2 && L.bumps.length === 2 && L.legs.length === 2 && L.toes.length === 12 && L.arms.length === 2 && L.arms.every((a) => a.elbow) && L.fingers.length === 8 && L.lines.some((l) => l.mouth) && L.lines.some((l) => l.id === 'chin') && L.lines.filter((l) => /nostril/.test(l.id)).length === 2 && L.extras.length === 0, 'the shared shape has his body, eyes, bumps, haunches, toes, arms, fingers, smile, chin, nostrils');
assert(L.spots && L.spots.list.length >= 60 && Math.abs(C.heightOf({ parts: S.SHAPE_PARTS }) - 330) <= 4 && C.likeness({ parts: S.SHAPE_PARTS }).score >= 90, 'his spots read off the sheet, 330 mm tall, and a close match to the sheet')
assert(S.SHAPE_PARTS.every((p) => C.cleanPart(p)), 'every part of it is a valid CAD part');
const merged = C.cleanSpec(S.withShape(C.SEED));
assert(merged.parts.some((p) => p.id === 'battery') && merged.parts.some((p) => p.id === 'mouth') && merged.parts.filter((p) => p.id === 'foot_l').length === 1 && merged.parts.every((p) => !p.parent || merged.parts.some((q) => q.id === p.parent)), 'putting the shared shape on a model keeps its insides and every part still has a real parent');
assert(!C.checks(merged).some((c) => c.level === 'fail'), 'and it passes the engineering checks (nothing below the floor, nothing outside)');

// normalizing a model from before: once, as its own version; the approved shape only moves if it doesn't look less like him
{
  const old = { ...C.SEED, v: 3 };
  const n = D.normalize(C.cleanSpec(old));
  assert(n && n.v === 4 && n.shape === 1 && D.normalize(n) === null, 'an old model is normalized once, as a new version');
  const a1 = D.approve(null, n);
  assert(a1 && a1.parts.length === S.SHAPE_PARTS.length && a1.looks === C.likeness(n).score, 'the first approved shape is the shared one');
  const worse = C.applyOps(n, [{ op: 'set', id: 'belly', field: 'sections', value: [[0, 100, 100, 0], [300, 100, 100, 0]] }]).spec;
  assert(D.approve(a1, worse) === null && D.approve(a1, n) !== null, 'a design that looks less like him is not handed to the room and the game');
  store.set('pode:cad:spec', JSON.stringify(old));
  const fake = async () => ({ content: [{ type: 'tool_use', name: 'submit_changes', input: { look: 'ok', ops: [{ op: 'set', id: 'eye_l', field: 'size', value: [64, 64, 64] }], note: 'eyes', next: 'x' } }] });
  const img = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AA==' } };
  const r = await D.runCad({ deps: { call: fake, images: [img], movesAgg: null }, now: Date.UTC(2026, 11, 27, 13) });
  const spec = JSON.parse(store.get('pode:cad:spec')), shape = JSON.parse(store.get('pode:cad:shape'));
  assert(spec.shape === 1 && spec.parts.some((p) => p.id === 'mouth') && spec.v === 5 && r.ran, 'his live model gets the shared outside, then his session carries on from it');
  assert(shape && shape.parts.some((p) => p.id === 'belly' && p.spots), 'the approved shape is stored for his room and the game');
  const log = store.get('pode:cad:log').map((x) => JSON.parse(x));
  assert(log.some((e) => /same shape as the pode in his room and in powerbomb/.test(e.note || '')), 'the change is written in his CAD log');
  await D.runCad({ deps: { call: fake, images: [img], movesAgg: null }, now: Date.UTC(2026, 11, 27, 15) });
  assert(JSON.parse(store.get('pode:cad:spec')).parts.filter((p) => p.id === 'mouth').length === 1 && !store.get('pode:cad:log').map((x) => JSON.parse(x)).filter((e) => /same shape as the pode/.test(e.note || '')).slice(1).length, 'and it only happens once');
}

// the room and the game build him from the shared shape
{
  const room = fs.readFileSync(path.join(root, 'src/pode.js'), 'utf8'), game = fs.readFileSync(path.join(root, 'src/pb/toon.js'), 'utf8'), main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8'), g2 = fs.readFileSync(path.join(root, 'src/pb/game.js'), 'utf8');
  assert(/from '\.\/podelook\.js'/.test(room) && !/LatheGeometry/.test(room) && /rebuild\(look\)/.test(room), 'the room draws him from the shared shape (no separate body of its own)');
  assert(/from '\.\.\/podelook\.js'/.test(game) && !/podeBodyGeometry/.test(game) && /buildPodeToon\(sceneIn, look\)/.test(game), 'the game draws him from the shared shape too');
  assert(/fetchLook\(\)\.then/.test(main) && /fetchLook\(\)\.then/.test(g2), 'both pick up his approved design when it loads');
  const body = fs.readFileSync(path.join(root, 'api/_body.js'), 'utf8');
  assert(/req\.query\?\.shape/.test(body) && /readShape\(\)/.test(body), 'the approved shape is served on its own, light, for them');
  assert(/your outside is also the pode people see in your room and in powerbomb \(and in your videos on X\)/.test(D.buildPrompt(C.cleanSpec(S.withShape(C.SEED)), {})), 'pode knows his CAD outside is the pode in his room and the game');
}
{
  // one form everywhere, and it has to stay him: the approved shape only moves to a design that keeps his pupils showing,
  // adds no rings and keeps his spots
  const base = C.cleanSpec(S.withShape(C.SEED)), shape = D.approve(null, base);
  const buried = structuredClone(base); for (const p of buried.parts) if (/pupil/.test(p.id)) p.at[2] -= 12;
  assert(!D.approve(shape, buried), 'a design with buried pupils is not handed to the room, game and videos');
  const bare = structuredClone(base); for (const p of bare.parts) delete p.spots;
  assert(!D.approve(shape, bare), 'a design that loses his spots is not handed on');
  const ringed = structuredClone(base); const b = ringed.parts.find((p) => p.id === 'belly'); const mid = Math.floor(b.sections.length / 2); b.sections[mid][1] += 60;
  assert(!D.approve(shape, ringed), 'a design with a new ring round his body is not handed on');
  assert(/withShape\(cad\.spec, shape\.parts\)/.test((await import('node:fs')).readFileSync(root + '/api/_xpost.js', 'utf8')), 'his videos draw the same approved shape as his room and the game');
}
{
  // the shape he approved himself (scattered spots on two shells, body and head lofts that overlap) has to look right in the
  // room and the game, not only the built-in one
  const own = structuredClone(C.cleanSpec(S.withShape(C.SEED))), b = own.parts.find((p) => p.id === 'belly'), h = own.parts.find((p) => p.id === 'head');
  b.sections = [[0, 60, 40, 15], [23, 153, 197, 30], [67, 220, 241, 17], [108, 257, 253, 11], [157, 253, 240, 11], [175, 245, 225, 11], [205, 235, 194, 11], [225, 202, 215, 27]];
  h.sections = [[-15, 268, 188, 1], [5, 247, 189, 13], [34, 219, 190, 30], [48, 200, 186, 37], [62, 171, 168, 44], [78, 122, 125, 54], [100, 2, 2, 0]];
  b.spots = { n: 45, color: '#5a3d1e', size: [7, 12], from: 0.2, to: 0.9, seed: 17 }; h.spots = { n: 12, color: '#5a3d1e', size: [6, 10], from: 0.3, to: 0.9, seed: 4 };
  const k = S.lookOf({ parts: S.outerParts(own) });
  assert(k.spots?.list.length === 57 && k.spots.list.every((q) => q.length === 7 && q.every(Number.isFinite)), 'the room and the game draw his scattered spots, body and head');
  assert(!C.ripples({ sections: k.body }).some((r) => r.y > 170 && r.y < 235 && Math.abs(r.dev) > 14), 'his body and head join smoothly at the neck in the room and the game');
}
{
  const { streamsFrom } = await import(root + '/api/_mindmap.js');
  const T = (log) => streamsFrom({ token: { log, notes: { kept: [], open: [] } } }).find((x) => x.k === 'token')?.t || [];
  assert(T([{ thought: 'market cap sits at $19k. holders went from 150 to 155.' }])[0] === 'holders went from 150 to 155.', 'a token thought that names the price keeps its other sentences on his mind page');
  assert(T([{ thought: 'market cap is $19k', seen: [] }, { thought: 'market cap climbed to $21k', seen: ['the locks have not moved in a week'] }])[0] === 'the locks have not moved in a week', 'his token ring keeps moving when every thought names the price, and the price itself never shows');
}
{
  // one sculpted skin, the same surface everywhere, and shells a printer can make
  const K = await import(root + '/api/_skin.js'), parts = S.SHAPE_PARTS, sk = K.skinOf({ parts });
  assert(K.GROUPS.every((g) => sk.groups[g]?.skin.idx.length > 3000) && sk.groups.torso.spots.idx.length && sk.groups.torso.lines.idx.length, 'his skin has all five pieces, with spots and face lines on it');
  const T = K.sort({ parts }).F.torso.f, m = sk.groups.torso.skin; let off = 0; for (let i = 0; i < m.pos.length; i += 3) off = Math.max(off, Math.abs(T(m.pos[i], m.pos[i + 1], m.pos[i + 2]))); assert(off < 1.5, `every point sits on the surface (furthest ${off.toFixed(2)} mm off)`);
  assert(K.printChecks({ parts }).every((c) => c.level === 'ok'), 'his outside passes every print check');
  const pcs = K.printPieces({ parts }); assert(pcs.length === 7 && pcs.map((p) => p.id).join() === 'body-lower,body-upper,arm-left,arm-right,leg-left,leg-right,eye', 'it is cut into seven printable pieces');
  const ms = pcs.map((p) => K.pieceMesh(p, 3)); assert(ms.every((q) => q.open === 0 && q.size.every((v) => v <= 256)), 'each piece is a sealed solid that fits the printer bed'); assert(K.stl(ms[6]).length === 84 + (ms[6].idx.length / 3) * 50, 'and saves as a valid STL');
  const thin = parts.map((p) => (/^finger_l1$/.test(p.id) ? { ...p, size: [4, 4, 4] } : p)); assert(K.printChecks({ parts: thin }).some((c) => c.level === 'fail' && /snap off/.test(c.text)), 'a finger too thin to print is caught');
  assert(D.approve({ parts, looks: 0 }, C.cleanSpec({ v: 9, parts: thin })) === null, 'and a shape that can\'t be printed is never the one people see');
  // the new outside keeps what was inside
  const old = C.cleanSpec({ v: 5, parts: [{ id: 'belly', kind: 'shell', shape: 'sphere', size: [200, 200, 200], at: [0, 100, 0], color: '#57943d' }, { id: 'shin_l', name: 'left shin', kind: 'shell', shape: 'capsule', size: [30, 60, 30], at: [-90, 40, 0], color: '#57943d', parent: 'knee_m', joint: { type: 'revolute', name: 'knee', pivot: [-90, 70, 0], axis: [1, 0, 0], range: [0, 60], actuator: 'knee_m' } }, { id: 'knee_m', kind: 'actuator', shape: 'box', size: [20, 20, 20], at: [-90, 70, 0], parent: 'belly', torque_kgcm: 30 }, { id: 'imu', kind: 'sensor', shape: 'box', size: [10, 5, 10], at: [-90, 40, 0], parent: 'shin_l' }] });
  const nb = C.cleanSpec(S.rebase(old)); assert(nb.base === S.SHAPE_BASE && nb.parts.find((p) => p.id === 'ankle_l').joint?.name === 'knee' && nb.parts.find((p) => p.id === 'imu').parent === 'ankle_l' && nb.parts.some((p) => p.id === 'knee_m'), 'moving onto the new outside keeps his motors, joints and what was mounted where');
}
{
  const K = await import(root + '/api/_skin.js'), P = S.SHAPE_PARTS, base = { v: 1, parts: P, looks: 0 };
  const f = C.fitOutline(C.cleanSpec({ v: 2, parts: P })).spec, at = (q, id) => q.parts.find((p) => p.id === id).at, d = (id) => at(f, id).map((v, i) => +(v - at({ parts: P }, id)[i]).toFixed(1)).join();
  assert(d('foot_l') === d('toe_l1') && d('foot_l') === d('leg_l') && d('fore_l') === d('arm_l') && d('hand_l') === d('finger_l1'), 'the outline fitter moves a whole leg or arm, never just some of it');
  assert(K.printChecks(f).every((c) => c.level !== 'fail'), 'and never makes him too big for the printer or lifts his feet');
  const wide = C.cleanSpec({ v: 3, parts: P.map((p) => (p.id === 'belly' ? { ...p, sections: p.sections.map((x) => [x[0], x[1] * 1.08, x[2], x[3]]) } : p)) }), toes = C.cleanSpec({ v: 3, parts: P.map((p) => (/^toe_/.test(p.id) ? { ...p, at: [p.at[0], p.at[1] + 16, p.at[2]] } : p)) });
  assert(/printer bed/.test(D.approveWhy({ ...base, looks: 0 }, wide) || '') || /less like/.test(D.approveWhy(base, wide) || ''), 'a refused outside says why'); assert(K.printChecks(toes).some((c) => c.level === 'fail' && /off the floor/.test(c.text)), 'floating toes are caught');
  const m = D.mend(toes); assert(K.printChecks(m).every((c) => c.level !== 'fail') && m.v === 4, 'and put right');
  const { gym } = await import(root + '/api/_gym.js'); const g = await gym(D.mend(C.cleanSpec(S.withShape(C.SEED)))); assert(g.tests.find((t) => t.name === 'push front').level === 'ok', 'his seat keeps him up when shoved from the front');
}
{ const ab = [{ done: true, missing: [] }, { done: false, next: true, missing: ['a battery that can give 23.5 A to walk (now 23 A, 0.5 A short)'] }, { done: false, missing: ['left shoulder roll joint with a motor', 'right shoulder roll joint with a motor'] }, { done: false, missing: ['a battery that can give 47 A to jump and slam at once (now 23 A, 24 A short)'] }];
  const j = D.jobNow(ab, []); assert(j.id === 'battery' && j.gaps.length === 2, 'his session gets one job toward the powerbomb, with every gap it closes');
  assert(D.jobNow(ab, [{ job: 'battery' }, { job: 'battery' }]).id === 'shoulder_roll' && D.jobNow([{ done: true, missing: [] }], []) === null, 'a job that beat him twice lets the next one go first'); }
{ const a = C.applyOps(C.cleanSpec(C.SEED), [{ op: 'fit', id: 'battery', part: 'pack_3s_2200' }, { op: 'fit', id: 'battery', part: 'servo_30' }]); const b = a.spec.parts.find((p) => p.id === 'battery');
  assert(b.max_current_a === 110 && b.mass_g === 172 && a.applied.length === 1 && a.rejected.length === 1, 'fitting a shelf part brings all its real numbers, and never the wrong kind of part');
  assert(Object.values(C.SHELF).every((x) => /^https:/.test(x.source)), 'every shelf part has the page its numbers came from'); }
process.exitCode = fail ? 1 : 0;
