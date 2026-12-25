// the director: reads pode, picks and explains, never feeds back into him, and never shows his own name
import { readFileSync, readdirSync } from 'node:fs';
const D = await import('../api/_werner.js');
let n = 0, bad = 0;
const t = (name, ok) => { n++; if (!ok) bad++; console.log((ok ? 'ok ' : 'FAIL ') + name); };

// he stays out of pode's loop: nothing else reads his keys or imports him, except the job, the route and the X picker
const allowed = new Set(['_werner.js', 'practice.js', 'world.js', '_xpost.js']);
const readers = readdirSync(new URL('../api/', import.meta.url)).filter((f) => f.endsWith('.js') && !allowed.has(f))
  .filter((f) => /_werner|pode:werner/.test(readFileSync(new URL(`../api/${f}`, import.meta.url), 'utf8')));
t('no part of pode reads the director\'s keys or imports him', readers.length === 0);
const xs = readFileSync(new URL('../api/_xpost.js', import.meta.url), 'utf8');
const sysAt = xs.indexOf('export const SYSTEM'), sysEnd = xs.indexOf('`;', sysAt);
t('pode\'s X prompt says nothing of the director', !/director/i.test(xs.slice(sysAt, sysEnd)));
t('the director\'s verdict is never sent back into pode\'s draft prompt', !/director|pick\.why/.test(xs.slice(xs.indexOf('export async function writeDraft'), xs.indexOf('/* ------------------------------------------------------------ sending'))));

// his name is the keeper's only
const front = ['src/today.js', 'today/index.html', 'public/js/ticker.js', 'faq/index.html'].map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).join('\n');
t('his name is nowhere on the pages', !/werner/i.test(front));
t('anything he writes with his name in it is refused', D.problems('werner here: pode worked on his ankles').some((p) => /name/.test(p)));
t('price talk is refused', D.problems('pode built a pond and the price should climb').length > 0);
t('a plain line passes', D.problems('pode spent the mornin\' teachin\' his ankles to roll, so he can stand on uneven ground.').length === 0);

// one run, with a pretend model
const items = [
  { id: 'i1', src: 'body', text: 'v184: added ankle roll joints, 21 motors now. balance check passes on a 5 degree tilt.', at: Date.now() - 3600000 },
  { id: 'i2', src: 'world', text: 'i gave each piece of the lookout bench its plain note and placed nothing new.', at: Date.now() - 7200000 },
  { id: 'i3', src: 'grownself', text: 'i am patient with things that take a long time.' },
  { id: 'i4', src: 'grownself', text: 'patience with slow things is part of who i am.' },
];
const reply = JSON.stringify({ headline: 'pode taught his ankles to roll, y\'all', headlines: ['a bench with a view in pode abode', 'werner says hi'], intro: 'pode had himself a steady day.', picks: [{ id: 'i1', title: 'his ankles can roll now', plain: 'pode added joints so his robot body can keep its balance on a slope.' }, { id: 'i3', title: 'patience', plain: 'he reckons slow work is still work.' }, { id: 'i9', title: 'made up', plain: 'not real' }], aside: [{ id: 'i4', why: 'repeat' }, { id: 'i2', why: 'whatever' }] });
const d = await D.direct(items, { ask: async () => reply });
t('a good answer is used', d.ok);
t('picks keep his order and drop ids that don\'t exist', d.picks.map((p) => p.id).join() === 'i1,i3');
t('a headline with his name is dropped', !d.headlines.some((h) => /werner/i.test(h)) && d.headlines.length === 2);
t('a repeat is set aside, an unknown reason becomes inside baseball', d.aside.find((a) => a.id === 'i4')?.why === 'repeat' && d.aside.find((a) => a.id === 'i2')?.why === 'inside baseball');
let calls = 0;
const retry = await D.direct(items, { ask: async () => (++calls === 1 ? 'not json at all' : reply) });
t('a broken answer is retried once', retry.ok && calls === 2);
const bad2 = await D.direct(items, { ask: async () => JSON.stringify({ headline: 'the price is fixin\' to climb', picks: [] }) });
t('a digest that breaks the rules isn\'t used', !bad2.ok);
t('the prompt narrates in the third person and in the southern voice', /third person/.test(D.SYSTEM) && /american south/.test(D.SYSTEM) && !/werner/i.test(D.SYSTEM));

// choosing between pode's two X drafts: he only chooses
t('he picks draft 2', (await D.pickPost(['a', 'b'], { ask: async () => '{"pick":2,"why":"the second one makes sense on its own"}' })).pick === 1);
t('he can hold both', (await D.pickPost(['a', 'b'], { ask: async () => '{"pick":0,"why":"neither explains what a body lab is"}' })).pick === null);
t('if he can\'t answer, the first draft goes forward as if he weren\'t there', (await D.pickPost(['a', 'b'], { ask: async () => { throw new Error('down'); } })).pick === 0);

const long = 'one thing happened. ' + 'then another thing happened after that. '.repeat(30);
t('his words are cut at a sentence end, never mid-thought', D.sentences(long).endsWith('.') && D.sentences(long).length <= 600);
t('titles are lowercase like the rest of the site', d.picks[0].title === 'his ankles can roll now');
console.log(`\n${n - bad} passed, ${bad} failed`);
if (bad) process.exitCode = 1;
