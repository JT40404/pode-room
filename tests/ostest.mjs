// pode os, booted for real: the language, the crashes it catches, the plates, and the gate his own code has to pass
import { bootOs } from '../api/_osrun.js'; const O = await import('../api/_oslab.js');
let n = 0, bad = 0; const t = (name, ok) => { n++; if (!ok) bad++; console.log((ok ? 'ok ' : 'FAIL ') + name); };
const o = await bootOs(), say = async (s) => { const r = await o.say(s); return r.done ? r.said : 'NEVER'; };
t('it boots and reads a plate that was mostly eaten', /pode was born in these conditions/.test(o.hello));
t('it runs in ring 0', /= 0/.test(await say('ring()')));
t('maths, in the right order', /= 14/.test(await say('2 + 3 * 4')) && /= -7/.test(await say('-21 / 3')) && /= 1/.test(await say('(5 & 3) == 1 && 2 < 3')));
t('makers, recursion and loops', /= 6765/.test(await say('make fib(n) { if n < 2 { give n }\n give fib(n-1) + fib(n-2) }\nfib(20)')) && /= 55/.test(await say('bean t = 0\nhop i 1 to 10 { t = t + i }\nt')));
t('if, else if, else', /mid/.test(await say('bean q = 5\nif q > 9 { say "big" } else if q > 3 { say "mid" } else { say "low" }')));
t('bowls', /= 49/.test(await say('bowl b[10]\nhop i 0 to 9 { b[i] = i * i }\nb[7]')));
t('a crash is caught and it carries on', /divided by zero/.test(await say('1 / 0')) && /too deep/.test(await say('make down(n) { give down(n + 1) }\ndown(0)')) && /= 4/.test(await say('2 + 2')));
t('mistakes are told in plain words and leave nothing behind', /don't know nope/.test(await say('nope(1)')) && /takes 1/.test(await say('fib(1, 2)')) && /wanted/.test(await say('make bad(a b) { give a }')) && /don't know bad/.test(await say('bad(1)')));
t('a message survives being eaten', /still here/.test((await say('seed(3)\npress("still here")\nbite(85)\ndevelop()')).split('develop()')[1] || ''));
t('a program comes back out of a picture and runs', /= 0[\s\S]*= 55/.test(await say('freeze("fib")\nbite(50)\nmake fib(n) { give 0 }\nfib(10)\nthaw(1)\nfib(10)')));
t('nothing left, nothing read', /nothing comes back/.test(await say('press("gone")\nbite(100)\ndevelop()')));
{ // a whole picture: in through memory, out through memory
  const at = (k) => { const b = o.e.read_memory(0x6100 + k * 4, 4); return (b[0] | b[1] << 8 | b[2] << 16 | b[3] << 24) >>> 0; }, pic = new Uint8Array(786432); for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) { const i = (y * 512 + x) * 3, d = Math.hypot(x - 200, y - 280) < 120; pic[i] = d ? 70 : 220; pic[i + 1] = d ? 140 : 200 - (y >> 2); pic[i + 2] = d ? 50 : 90; }
  const off = () => { const r = o.e.read_memory(at(2), 786432); let e = 0; for (let i = 0; i < 786432; i++) e += Math.abs(r[i] - pic[i]); return e / 786432; };
  o.e.write_memory(pic, at(2)); o.e.write_memory(new TextEncoder().encode('512x512|a round one\0'), at(3)); const a = await o.say('picture()\ndevelop()', 60000), e0 = off(), b = await o.say('bite(50)\ndevelop()', 90000), e1 = off();
  t(`a picture goes into a plate and comes back (${e0.toFixed(1)} off a grey on average, ${e1.toFixed(1)} with half of it eaten)`, /a round one came back/.test(a.said) && e0 < 3 && /a round one came back/.test(b.said) && e1 < 16);
  const c = await o.say('bite(100)\ndevelop()', 60000); t('an empty plate says so', /nothing comes back/.test(c.said)); }
await o.off();
{ const { check, limitFor } = await import('../api/_plates.js'), rows = [{ n: 1, art: 'a'.repeat(64), file: 'b'.repeat(64), near: 0.07, sig: '00' }];
  t('the list only answers somebody who already has the fingerprint', check({ n: 1, f: 'a'.repeat(16) }, rows).ok && !check({ n: 1, f: 'c'.repeat(16) }, rows).ok && !check({ n: 2, f: 'a'.repeat(16) }, rows).ok && !check({ n: 1 }, rows).ok && !JSON.stringify(check({ n: 1, f: 'c'.repeat(16) }, rows)).includes('bbbb'));
  t('look-alike podes get a tighter limit', limitFor(0.0005) < limitFor(0.01) && limitFor(0.5) === 2000); }
const good = { name: 'powers', what: 'raises a number to a power.', source: 'make power(a, n) {\n  bean r = 1\n  hop i 1 to n { r = r * a }\n  give r\n}', tests: ['expect power(2, 10) is 1024', 'expect power(3, 0) is 1', 'expect power(5, 3) is 125'], demo: 'say power(2, 8)', learned: 'hop counts up.', wish: null };
t('a piece that is wrong goes back, and the fixed one goes in', await (async () => { let i = 0; const r = await O.runOs({ deps: { state: { lib: [], log: [], wishes: [], n: 0 }, ask: async () => JSON.stringify([{ ...good, source: good.source.replace('r * a', 'r + a') }, good][i++]) } }); return r.ok && r.tries.length === 1 && /wanted 1024/.test(r.tries[0]) && /256/.test(r.said); })());
t('names that are taken, missing checks and off limits words are refused', !O.cleanPiece({ ...good, source: 'make peek(a) { give a }' }).ok && !O.cleanPiece({ ...good, tests: [] }).ok && !O.cleanPiece({ ...good, what: 'a casino for your wallet' }).ok && O.cleanPiece(good).ok);
t('something older breaking keeps the new one out', !(await O.trial({ ...good, name: 'x', source: 'make other() { give 1 }', tests: ['expect other() is 1'], demo: 'other()' }, [{ ...good, tests: ['expect power(2, 2) is 5'] }])).ok);
console.log(`${n - bad} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
