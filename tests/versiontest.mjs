import { next, label, fingerprint, gameVersion } from '../gameversion.mjs';
import { readFileSync } from 'node:fs';
let ok = 0, bad = 0; const t = (n, c) => { if (c) { ok++; console.log('ok', n); } else { bad++; console.log('FAIL', n); } };
const a = { major: 1, n: 30, hash: 'x', day: 'd' };
t('the game changed: the number goes up by one', label(next(a, 'y', 'e')) === 'v1.31'); t('the same game keeps its number', next(a, 'x', 'e') === a);
const R = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
t('any change to the game files counts, a windows line ending does not', fingerprint() !== fingerprint((f) => R(f) + (f === 'src/pb/arena.js' ? '//' : '')) && fingerprint() === fingerprint((f) => R(f).replace(/\n/g, '\r\n')));
t('the number is on the title screen, the pause card and under the game', (R('powerbomb/index.html').match(/%GAME_VERSION%/g) || []).length === 3); t('the server build uses the number it was sent', gameVersion({ write: false }).n >= 30);
console.log(`${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
