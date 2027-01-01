// he says what he does: nothing he posts is about what he can't or doesn't do, and there are no disclaimers
import { notDoing } from '../api/_facts.js';
import { problems, ONE_OFF } from '../api/_xpost.js';
let p = 0, f = 0; const t = (n, c) => { if (c) { p++; console.log('ok  ', n); } else { f++; console.log('FAIL', n); } };
for (const x of ["i can't walk yet but i'm building ankles.", 'to be clear, i am working on it.', "i don't do that stuff.", 'pode os never guesses.']) { t(`caught: ${x}`, notDoing(x)); t(`refused as a post: ${x}`, problems(x).length > 0); }
for (const x of ["steel can't stretch forever, so i made the joint thicker.", 'i gave my ankle a thicker joint and it holds 12 kilos.', 'i build pode os from inside pode os.']) t(`fine: ${x}`, !notDoing(x));
t('the one-off post says what he does', !notDoing(ONE_OFF.text) && ONE_OFF.text.length < 280);
console.log(`${p} passed, ${f} failed`); if (f) process.exit(1);
