// his parts book: roles from his model, real sources only, merged by name, fed to his CAD
import * as P from '../api/_partslab.js';
import * as C from '../api/_cadlib.js';
import * as B from '../api/_body.js';
const t = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
const S = C.SEED, sheet = P.roleSheet(S);
t('every role in his robot body gets a sheet: what is there now and what it still needs', sheet.length === P.ROLES.length && sheet.find((r) => r.id === 'head_motor').now.length > 0 && sheet.find((r) => r.id === 'imu').now.length === 0);
t('what a role needs comes from his abilities (code, not guesses)', sheet.find((r) => r.id === 'arm_motor').need.some((n) => /shoulder pitch joint with a motor/.test(n)));
const f = P.focusRoles(sheet, null, 0);
t('a session works on a few roles, the ones his model needs most first', f.length === P.PER_SESSION && f.every((r) => r.need.length));
const pr = P.partsPrompt(f, null);
t('he is told this is research only and to use the numbers the source gives', /never buy, order/.test(pr) && /leave it out rather than guess/.test(pr) && /worked out by code/.test(pr));
const real = (u) => (u === 'https://servo.example/ds' ? { url: u, title: 'datasheet' } : null);
const out = P.cleanPartsOut([{ role: 'arm_motor', candidates: [{ name: 'DS3218 servo', maker: 'DSServo', specs: { torque_kgcm: 21.5, mass_g: 60, stall_a: 3, price: '$15', torque_bad: 9 }, source: 'https://servo.example/ds', fits: 'yes', why: 'strong enough for the shoulders' }, { name: 'made up servo', specs: { torque_kgcm: 99 }, source: 'https://nowhere.example', fits: 'yes' }], pick: 'DS3218 servo', pickWhy: 'it fits' }, { role: 'not_a_role', candidates: [] }], real);
t('only parts with a source the search really returned are kept, with sane numbers', out.length === 1 && out[0].candidates.length === 1 && out[0].candidates[0].specs.torque_kgcm === 21.5 && !('torque_bad' in out[0].candidates[0].specs) && out[0].pick === 'DS3218 servo');
let book = P.mergeParts(null, out, 1);
book = P.mergeParts(book, [{ role: 'arm_motor', candidates: [{ name: 'ds3218 SERVO', specs: { torque_kgcm: 20 }, source: { url: 'https://servo.example/ds' }, fits: 'yes', why: 'x' }], pick: null }], 2);
t('candidates merge by name, newest specs win, the pick stays', book.roles.arm_motor.candidates.length === 1 && book.roles.arm_motor.candidates[0].specs.torque_kgcm === 20 && book.roles.arm_motor.pick === 'DS3218 servo' && book.sessions === 2);
const cad = P.partsForCad(P.mergeParts(null, out, 1));
t('his CAD sessions get the picked real parts with their real numbers', /arm motors \(shoulders, elbows\): DS3218 servo \(DSServo\): torque kgcm 21.5/.test(cad) && /use these, with these real numbers/.test(cad));
t('with a role covered, the next session moves on to others', !P.focusRoles(sheet, { roles: { arm_motor: { candidates: [{}, {}] } } }, 0).some((r) => r.id === 'arm_motor'));
t('robotics gets the most sessions after his 3D model', B.ROTATION.filter((x) => x === 'parts').length + B.ROTATION.filter((x) => x === 'robot').length >= 5 && B.ROTATION.filter((x) => x === 'digital').length >= B.ROTATION.length / 3 && B.TRACKS.parts.parts === true);
{
  const K = await import('../api/_costs.js');
  const t4 = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
  t4('prices are read from the source\'s own words, ranges too, and nothing is made up', JSON.stringify(K.usd('$14.99')) === '[14.99,14.99]' && JSON.stringify(K.usd('US$551-572 EXW')) === '[551,572]' && JSON.stringify(K.usd('USD 3,500–4,000')) === '[3500,4000]' && K.usd('not listed') === null);
  const book = { roles: { leg_motor: { pick: 'HPS-2018', candidates: [{ name: 'HPS-2018', fits: 'yes', specs: { price: '$14.99' }, source: 'https://x' }] } } };
  const r = K.robotCost(C.SEED, book), legs = r.lines.find((l) => l.role === 'leg_motor');
  t4('the robot counts the leg motors standing up still needs, times the sourced price', legs.qty === 6 && legs.total[0] === 89.94);
  t4('anything without a sourced price is listed as missing, not guessed', r.missing.length > 0 && !r.complete && r.lines.filter((l) => !l.total).every((l) => l.unit === null));
  const sq = K.squishyCost({ facts: [{ fact: 'mould costs from US$1,000 and typical MOQs from 300 pcs', source: { url: 'https://e' } }, { fact: 'US$0.51-0.53 per piece EXW', source: { url: 'https://s' } }] });
  t4('the squishy is a first factory run: mould plus the minimum order', sq.total[0] === 1000 + 0.51 * 300 && sq.complete);
  const pl = K.fromOptions('plush', [{ track: 'plush', name: 'maker A', cost: '$150-300', sources: [{ url: 'https://m' }] }, { track: 'plush', name: 'sew it', cost: '$20', devOnly: true }], 'plushie', '');
  t4('the plushie uses a maker\'s listed price, never a make-it-yourself one', pl.total[0] === 150 && pl.total[1] === 300);
  t4('parts sessions are told which roles still need a price', /still have no sourced price/.test(P.partsPrompt(P.focusRoles(P.roleSheet(C.SEED), null, 0), null, ['battery pack'])));
}
