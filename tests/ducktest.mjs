// what the robot ducks taught him: motors carry the next one, geared joints can't be jumped through, and the job that fixes it
import * as C from '../api/_cadlib.js'; import * as D from '../api/_cad.js'; import { hop } from '../api/_hop.js'; import { READING } from '../api/_reading.js';
let f = 0; const t = (n, ok) => { console.log(ok ? 'ok  ' : 'FAIL', n); if (!ok) f++; };
const O = ['hip_yaw', 'hip_roll', 'hip_pitch', 'knee', 'ankle_pitch', 'ankle_roll'], Y = [90, 84, 72, 58, 25, 22];
const make = (chain, rel = false) => { const parts = [{ id: 'belly', name: 'body', kind: 'shell', shape: 'sphere', size: [250, 250, 250], at: [0, 125, 0], mass_g: 2300, color: '#57943d' }];
  for (const [d, x] of [['l', -100], ['r', 100]]) { O.forEach((n, i) => parts.push({ id: `${n}_${d}`, name: n, kind: 'actuator', shape: 'box', size: [40, 30, 20], at: [x, Y[i], 0], mass_g: 60, torque_kgcm: 40, color: '#888888', parent: chain && i ? `${O[i - 1]}_${d}` : 'belly', joint: { type: 'revolute', name: n, pivot: [x, Y[i], 0], axis: [1, 0, 0], range: [-20, 20], actuator: `${n}_${d}` } }));
    for (const [id, on] of [['leg', 'hip_pitch'], ['ankle', 'knee'], ['foot', 'ankle_roll']]) parts.push({ id: `${id}_${d}`, name: `${d === 'l' ? 'left' : 'right'} ${id}`, kind: 'shell', shape: 'sphere', size: [40, 40, 40], at: [x, 30, 0], color: '#57943d', parent: chain ? `${on}_${d}` : 'belly' });
    if (rel) for (const n of ['hip_pitch', 'knee']) parts.push({ id: `rel_${n}_${d}`, name: 'release', kind: 'mechanism', shape: 'sphere', size: [14, 14, 14], at: [x, 60, 0], mass_g: 12, release: true, color: '#888888', parent: `${n}_${d}` }); }
  return C.cleanSpec({ v: 1, parts }); };
const miss = (s, id) => C.abilities(s).find((a) => a.id === id).missing.join(' | ');
t('a leg whose motors carry nothing is called out', /hip_roll_l has to ride on hip_yaw_l/.test(miss(make(false), 'balance')) && /foot_l has to ride on ankle_roll_l/.test(miss(make(false), 'balance')));
t('a joined-up leg is not', !/ride on|tilt the foot/.test(miss(make(true), 'balance')));
t('joining the limbs up is his first job', D.jobNow([{ done: false, missing: miss(make(false), 'balance').split(' | ') }], []).id === 'chain');
t('releases are counted, and only at the joint they belong to', C.releases(make(true)) === 0 && C.releases(make(true, true)) === 4);
const g = await hop({ massKg: 2.9, springNm: 2.2 }), r = await hop({ massKg: 2.9, springNm: 2.2, free: true });
t(`a spring can't jump through geared motors (${g.hopMm} mm) but can once they let go (${r.hopMm} mm)`, g.hopMm < 5 && r.hopMm >= C.HOP_MM);
t('a big servo drags in his physics model, a tiny one hardly', /damping="0.56"/.test(C.toMjcf(make(true))));
t('the study is in his reading, for his body', READING.some((q) => q.id === 'robo-ducks' && q.for.includes('cad') && q.lessons.length > 8));
{ let n = 0; const ans = (input) => ({ content: [{ type: 'tool_use', name: 'submit_changes', input }] }), call = async () => (++n === 1 ? ans({}) : ans({ ops: [{ op: 'set', id: 'hip_roll_l', field: 'parent', value: 'hip_yaw_l' }], note: 'joined' }));
  const q = await D.refine(make(false), {}, { call, images: [] }); t('a blank answer is asked again, not logged as a session', n === 2 && q.applied.length === 1); }
{ const ids = (m) => D.jobsFor([{ id: 'hop', done: false, missing: [m] }]).map((j) => j.id);
  t('springs too strong: he is told to take some off, never to add another', ids('left knee spring pulls 10 N·m: too strong for the knee motor to wind, 2.63 at most for all the springs on that knee together (4 there now: a 2.6, b 2.6)').join() === 'hop_spring_less');
  t('no spring yet, or too weak: he is told to add one', ids('left knee spring: a torsion spring across the knee (kind mechanism, "spring_nm" 2 to 2.63)').join() === 'hop_spring' && ids('left knee spring pulls 1 N·m: a 20 mm hop at 2.9 kg needs 2.2').join() === 'hop_spring'); }
process.exit(f ? 1 : 0);
