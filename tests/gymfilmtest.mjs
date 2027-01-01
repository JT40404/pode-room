// the filmed tests: the same results as the real ones, and frames the page can play
import { readFileSync } from 'node:fs';
import * as C from '../api/_cadlib.js'; import { withShape } from '../api/_podeshape.js'; import { gym } from '../api/_gym.js'; import { filmOf, frames, camera, jointOrder } from '../api/_gymfilm.js';
let ok = 0, bad = 0; const t = (n, c) => { c ? ok++ : bad++; console.log(`${c ? 'ok' : 'FAIL'} ${n}`); };
const S = C.cleanSpec(withShape(C.SEED)), g = await gym(S), f = await filmOf(S);
t('filming never changes a result', JSON.stringify(g.tests.map((x) => [x.name, x.level, x.text])) === JSON.stringify(f.tests.map((x) => [x.name, x.level, x.text])));
t('every main test is there, with 24 shoves for visitors', ['sit', 'push side', 'push front'].every((n) => f.clips.some((c) => c.test === n && c.n > 40)) && f.clips.filter((c) => c.test === 'shove').length === 24 && f.clips.filter((c) => c.test === 'joint').length >= 2);
t('every joint in the film is a part of his body', f.joints.length && jointOrder(S).every((id) => S.parts.some((p) => p.id === id && p.joint)));
const c = f.clips.find((q) => q.test === 'push front'), F = frames(c);
t('frames come back whole: place, turn, joints and motor load', F.length === c.n && F.every((r) => r.length === 7 + f.joints.length + 1 && r.every(Number.isInteger) && Math.abs(Math.hypot(...r.slice(3, 7)) - 1e4) < 5));
const cam = camera(); cam.start({ test: 'x' }); for (const v of [5, 7, 2]) cam.hopFrame({ qpos: [v / 1e5, 0] }); t('packing and unpacking agree', frames(cam.clips[0]).map((r) => r[0]).join() === '5,7,2');
t('small enough for a phone', JSON.stringify(f).length < 6e5);
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
t('only kept versions can be filmed, and the site rules stay as strict as before', /that version is not kept anymore/.test(src('api/_body.js')) && (() => { const H = JSON.parse(src('vercel.json')).headers.map((h) => [h.source, h.headers.find((x) => x.key === 'Content-Security-Policy')?.value]).filter((h) => h[1]), site = H.find((h) => h[0] === '/(.*)')[1];
  // never script eval anywhere. webassembly (and nothing else) is allowed on /os/, the page with the pc emulator, and only there
  return !/eval/.test(site) && H.every(([p, v]) => p === '/(.*)' || (['/os', '/os/'].includes(p) && v.replace(" 'wasm-unsafe-eval'", '') === site)); })());
t('the page says it is a simulation and nothing is built', /still a simulation/.test(src('gym/index.html')) && /nothing here is built yet/.test(src('gym/index.html')));
t('people can find it', ['src/cad.js', 'robopode/index.html', 'faq/index.html', 'public/podemap/index.html'].every((p) => /\/gym\//.test(src(p))));
{
  // a spring stronger than the motor can wind never counts, however many springs he splits it into
  const servo = (id, x) => ({ id, name: id, kind: 'actuator', shape: 'box', size: [40, 37, 20], at: [x, 90, 0], ref: 'test servo', mass_g: 60, torque_kgcm: 40, stall_current_a: 2.5, parent: 'base' }), parts = [];
  for (const [sd, x] of [['l', -50], ['r', 50]]) { parts.push(servo(`hm_${sd}`, x), servo(`km_${sd}`, x)); parts.push({ id: `th_${sd}`, name: 'thigh', kind: 'frame', shape: 'box', size: [20, 60, 20], at: [x, 80, 0], mass_g: 30, parent: 'base', joint: { type: 'revolute', name: 'hip_pitch', pivot: [x, 110, 0], axis: [1, 0, 0], range: [-60, 60], actuator: `hm_${sd}` } }, { id: `sh_${sd}`, name: 'shin', kind: 'frame', shape: 'box', size: [20, 60, 20], at: [x, 40, 0], mass_g: 30, parent: `th_${sd}`, joint: { type: 'revolute', name: 'knee', pivot: [x, 60, 0], axis: [1, 0, 0], range: [-60, 60], actuator: `km_${sd}` } });
    for (const p of ['th', 'sh']) parts.push({ id: `rel_${p}_${sd}`, name: 'release', kind: 'mechanism', shape: 'cylinder', size: [14, 14, 14], at: [x, 70, 0], mass_g: 12, release: true, parent: `${p}_${sd}` }); }
  const with_ = (n, nm) => C.cleanSpec({ ...S, parts: [...S.parts, ...parts, ...['l', 'r'].flatMap((sd) => [...Array(n).keys()].map((i) => ({ id: `sp${i}_${sd}`, name: 'knee spring', kind: 'mechanism', shape: 'cylinder', size: [18, 14, 18], at: [sd === 'l' ? -50 : 50, 60, 0], mass_g: 25, spring_nm: nm, parent: `th_${sd}` })))] });
  const hopOf = async (s) => (await gym(s)).tests.find((q) => q.name === 'hop'), one = await hopOf(with_(1, 2.6)), two = await hopOf(with_(2, 2.6));
  t(`two springs count only for what the motor can wind (${one?.mm} mm, ${two?.mm} mm)`, one && two && two.level === 'warn' && /more than his knee motor can wind/.test(two.text) && Math.abs(two.mm - one.mm) <= 3);
}
console.log(`${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
