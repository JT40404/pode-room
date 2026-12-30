// the first hop: the rig is real physics, motors alone are too slow, springs do it, and the road asks for what the rig needs
import { hop, windable } from '../api/_hop.js';
import * as C from '../api/_cadlib.js';
import * as D from '../api/_cad.js';
let f = 0; const t = (n, ok) => { console.log(ok ? 'ok  ' : 'FAIL', n); if (!ok) f++; };
const bare = await hop({ massKg: 3 });
t(`motors alone barely leave the floor (${bare.hopMm} mm)`, bare.ok && bare.hopMm < 10);
for (const kg of [2.4, 3, 3.5]) { const h = await hop({ massKg: kg, springNm: C.hopSpring(kg), free: true }); t(`the spring the road asks for at ${kg} kg really hops ${C.HOP_MM} mm (${h.hopMm})`, h.hopMm >= C.HOP_MM && h.hopMm < 80); }
t('and his knee motor can wind it', C.hopSpring(3.5) < windable(40));
const heavy = await hop({ massKg: 3.5, springNm: 2.4, free: true }), light = await hop({ massKg: 2.4, springNm: 2.4, free: true }); t('a lighter body hops higher', light.hopMm > heavy.hopMm);
const fall = 9.81 * light.airS ** 2 / 8 * 1000; t('time in the air fits the height (real gravity)', Math.abs(fall - light.hopMm) < light.hopMm * 0.35);
const leg = (sd, x, chain) => [['hip_pitch', [x, 72, -45], 'belly'], ['knee', [x, 58, 12], chain ? `${sd}_hip_pitch` : 'belly'], ['ankle_pitch', [x, 25, -38], chain ? `${sd}_knee` : 'belly']].map(([n, at, parent]) => ({ id: `${sd}_${n}`, name: `${sd} ${n}`, kind: 'actuator', shape: 'box', size: [20, 20, 20], at, parent, mass_g: 60, torque_kgcm: 40, stall_current_a: 4, joint: { type: 'revolute', name: n, pivot: at, axis: [1, 0, 0], range: [-10, 140], actuator: `${sd}_${n}` } }));
const body = (chain, spring) => C.cleanSpec({ v: 1, parts: [{ id: 'belly', name: 'body', kind: 'shell', shape: 'sphere', size: [250, 250, 250], at: [0, 125, 0], mass_g: 2600, color: '#57943d' }, ...leg('l', -100, chain), ...leg('r', 100, chain), ...(spring ? [-100, 100].map((x) => ({ id: x < 0 ? 'spr_l' : 'spr_r', name: 'knee spring', kind: 'mechanism', shape: 'cylinder', size: [18, 14, 18], at: [x, 58, 12], spring_nm: spring, mass_g: 25 })) : [])] });
const hopOf = (s) => C.abilities(s).find((a) => a.id === 'hop').missing.join(' | ');
t('legs whose joints only turn themselves are called out', /l_knee has to hang from l_hip_pitch/.test(hopOf(body(false, 2))));
t('a real chain with springs clears the leg gaps', !/in one chain|thigh|shin|ankle pivot|spring:|knee spring pulls/.test(hopOf(body(true, 2.4))));
t('no spring, a weak one and one too strong to wind are each named', /left knee spring: a torsion/.test(hopOf(body(true, 0))) && /needs/.test(hopOf(body(true, 0.5))) && /too strong/.test(hopOf(body(true, 3.5))));
t('the hop comes before the big jump', C.abilities(body(true, 2)).map((a) => a.id).join().includes('grab,hop,flip,powerbomb'));
t('and it becomes his job', D.jobNow([{ done: false, missing: hopOf(body(false, 0)).split(' | ') }], []).id === 'hop_legs');
const e = (gaps, road) => ({ progress: { looks: 91, can: 9, gaps, warn: 7, road } });
t('a new step on the road does not look like lost ground', D.stalled([e(20, 2), e(12), e(12)]).n === 0);
process.exit(f ? 1 : 0);
