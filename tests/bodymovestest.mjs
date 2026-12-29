// his robot body has to do powerbomb for real: grab, jump and flip with it overhead, slam it, land balanced
import * as C from '../api/_cadlib.js';
import * as D from '../api/_cad.js';
const t = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
const by = (spec, m) => Object.fromEntries(C.abilities(spec, m).map((a) => [a.id, a.missing.join(' | ')]));
const S = C.SEED, A = by(S);
const ids = C.abilities(S).map((a) => a.id);
t('the road goes lift, grab, a small hop, flip, then powerbomb last', ids.join(' ').endsWith('lift grab hop flip powerbomb'));
t('grip is a joint name he can use', C.JOINT_NAMES.includes('grip'));
t('grabbing needs a driven grip joint each side and touch sensors in the hands', /left grip joint with a motor/.test(A.grab) && /touch sensors in both hands/.test(A.grab));
t('flipping needs shock absorbers in both legs, with how hard landings hit', /shock absorbers in both legs/.test(A.flip) && /\d+ g/.test(A.flip));
t('landing gs come from how he really lands in powerbomb', /about 46 g/.test(by(S, { landing: 5.23 }).flip));
const add = (spec, parts) => C.applyOps(spec, parts.map((p) => ({ op: 'add', part: { rot: [0, 0, 0], color: '#888888', shape: 'box', size: [20, 20, 20], mass_g: 10, ...p } }))).spec;
const sprung = add(S, [{ id: 'spring_l', name: 'left leg spring', kind: 'mechanism', at: [-40, 40, 0], parent: 'base' }, { id: 'spring_r', name: 'right leg spring', kind: 'mechanism', at: [40, 40, 0], parent: 'base' }]);
t('springs in both legs clear it', !/shock absorbers/.test(by(sprung).flip));
const plastic = C.applyOps(S, [{ op: 'set', id: 'spine', field: 'material', value: 'PLA print' }]).spec;
t('a frame that isn\'t metal or carbon is flagged: it has to carry the landing past the shell', /a stiff frame from feet to shoulders/.test(by(plastic).flip) && !/a stiff frame/.test(A.flip));
const hands = add(S, [{ id: 'palm_l', name: 'left palm pad', kind: 'electronics', senses: 'touch', at: [-60, 120, 60], parent: 'base' }, { id: 'palm_r', name: 'right palm pad', kind: 'electronics', senses: 'touch', at: [60, 120, 60], parent: 'base' }]);
t('touch pads in both hands clear the touch need', !/touch sensors in both hands/.test(by(hands).grab));
t('powerbombing needs a low centre of mass when it sits high', /a lower centre of mass/.test(by(add(S, [{ id: 'lump', name: 'test weight', kind: 'other', at: [0, 290, 0], mass_g: 6000, parent: 'head' }])).powerbomb));
const pr = D.buildPrompt(S, {});
t('the CAD sessions are told the insides must survive jumps, flips and landings', /springs or dampers in the\nlegs/.test(pr) && /load path/.test(pr));
t('and that the arms need powerbomb tech: grip, hold it overhead through a jump and flip, slam, stay balanced', /hands that grip/.test(pr) && /low centre of mass/.test(pr) && /slams it down/.test(pr));
{
  const B = await import('../api/_body.js');
  const t2 = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
  const diy = { track: 'squishy', name: 'painting and sealing a foam squishy with flexible paint', what: '', fit: 5, difficulty: 1, sources: [{}, {}] };
  const oem = { track: 'squishy', name: 'OEM squishy factory sample run', what: 'a factory moulds it from his design', fit: 3, difficulty: 3, sources: [{}] };
  t2('a squishy or plushie the dev would have to make himself drops to the bottom and is never his pick', B.score(diy) <= 1 && B.picks([diy, oem]).squishy === B.optionId ? true : B.picks([{ ...diy, id: 'a', score: B.score(diy) }, { ...oem, id: 'b', score: B.score(oem) }]).squishy === 'b');
  t2('a robot kit the dev assembles himself still counts', !B.ruledOutForDev({ track: 'robot', name: 'DIY servo kit', what: 'printed parts you assemble' }));
  t2('a commissioned plushie counts, a sew-it-yourself one does not', !B.ruledOutForDev({ track: 'plush', name: 'Custom minky plushie commissioned from a plush maker' }) && B.ruledOutForDev({ track: 'plush', name: 'sew it yourself from a pattern', what: 'hand-sewn at home', diy: true }));
  t2('every session is told who makes that body', /dev can't make a plushie/.test(B.WHO_MAKES.plush) && /assemble your robot body himself/.test(B.WHO_MAKES.robot) && /factory/.test(B.WHO_MAKES.squishy));
}
