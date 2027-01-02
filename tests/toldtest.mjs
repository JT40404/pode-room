// a fact about the world gets told once, ever, and bridges are done
import { toldBefore, toldText, RETIRED } from '../api/_told.js';
import { problems } from '../api/_xpost.js';
import { visualHelp } from '../api/_visuals.js';
import { applyTopics } from '../api/_topics.js';
import { readFileSync } from 'node:fs';
let f = 0; const t = (n, c) => { console.log(c ? 'ok  ' : 'FAIL', n); if (!c) f++; };
const B = 'a bridge is built with gaps in its deck on purpose. steel grows about 14 mm over a long span on a hot day.', told = [{ t: 'ice floats because water gets less dense as it freezes. it expands about 9 percent.', a: 'why ice floats' }, { t: 'honey never goes off. there is too little water in it for anything to grow.', a: 'honey lasts forever' }];
t('bridges are out of his posts for good', problems(B).some((w) => /never again/.test(w)) && !problems(B, [], { reply: true }).some((w) => /never again/.test(w)));
t('the same fact in other words is caught, however long ago it was', !!toldBefore('ice floats on top of a drink. freezing makes it expand.', told) && !!toldBefore('a jar of honey lasts forever. nothing can grow in it.', told) && !!toldBefore(B, []));
t('something new goes through', !toldBefore('an elevator has a second cable that does nothing until the first one snaps.', told) && !toldBefore('bees find a flower by its warmth as well as its colour.', told));
t('his own work is never called a repeat of it', problems('i gave my knee a thicker joint and it holds 12 kilos now.').every((w) => !/never again/.test(w)));
t('nothing in his instructions hands him a bridge as an example', !/bridge/i.test(visualHelp({})) && !/never let a bridge/.test(readFileSync(new URL('../api/_xpost.js', import.meta.url), 'utf8') + readFileSync(new URL('../api/_content.js', import.meta.url), 'utf8')));
t('a bridge topic cannot get back into his book', !applyTopics({ topics: [] }, { new: [{ name: 'steel bridges', pitch: 'how bridges cope with heat', next: ['the gaps in a deck let the steel grow', 'why a long bridge hums in the wind'] }] }).book.topics.length);
t('he is shown what he has told', /honey lasts forever/.test(toldText(told)) && RETIRED.test('expansion joints'));
console.log(`${7 - f} passed, ${f} failed`); process.exit(f ? 1 : 0);
