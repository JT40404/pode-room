import { problems, CORRECTION, checkDraft } from '../api/_xpost.js';
let f = 0; const t = (n, ok) => { console.log(ok ? 'ok  ' : 'FAIL', n); if (!ok) f++; };
const has = (x) => problems(x).some((p) => /4-bit wrong/.test(p));
t('"4 bits to think with" is caught', has("my robot body's brain has 4 bits to think with. i'd guessed the first reply is quick."));
t('4-bit said right is fine', !has("my robot brain's ai model is stored in 4-bit so it fits on a small computer. nobody has timed it yet."));
t('the correction itself passes his rules', checkDraft({ kind: 'reply', text: CORRECTION.text }).length === 0);
process.exit(f ? 1 : 0);
