// his lab bench: only real results reach it
import { bench } from '../api/_labroom.js';
import fs from 'node:fs';
let ok = 0, bad = 0; const t = (n, c) => { if (c) { ok++; console.log('ok', n); } else { bad++; console.log('FAIL', n); } };
const cad = { spec: { v: 516 }, summary: { parts: 85, motors: 23, mass_g: 3298.4, looks: 91 }, gym: { tests: [{ name: 'push front', level: 'ok', text: 'takes a shove from the front: rocks to 2°, settles at 0°' }, { name: 'push side', level: 'fail', text: 'a shove tips him' }] } };
const b = bench(cad, [{ missing: [] }, { missing: ['stiffer frame', 'left hip pitch too weak to jump 1546 mm like he does in powerbomb: needs 98 kg·cm, x gives 40', 'left knee too weak to jump 1546 mm like he does in powerbomb: needs 157.2 kg·cm, left knee joint gives 40'] }]);
t('the shove uses the simulation\'s own numbers', b.tests['push front'].ok && b.tests['push front'].tilt === 2 && !b.tests['push side'].ok);
t('the strength rig gets the real gap', b.weak.part === 'knee' && b.weak.to === 'jump' && b.weak.need === 157 && b.weak.have === 40);
t('nothing too weak, no strength test', bench(cad, []).weak === null && bench(null).enabled === false && b.grams === 3298);
const v = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url))), ag = fs.readFileSync(new URL('../src/agent.js', import.meta.url), 'utf8'); t('the page can read it, and he can use it', v.rewrites.some((r) => r.source === '/api/labroom') && /\*test\(a\)/.test(ag));
console.log(`${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
