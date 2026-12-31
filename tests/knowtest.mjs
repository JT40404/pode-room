// he knows his own site when he answers people on X
import { ENTRIES, byWords, route, facts, locksLine, roundLine, uses, SELF, HOWTO } from '../api/_know.js';
import { GUIDE, LOCKS } from '../api/_guide.js';
import { DODGE } from '../api/_brief.js';
import * as R from '../api/_xreply.js';
import { readFileSync } from 'node:fs';
const t = (n, ok) => console.log(ok ? 'ok' : 'FAIL', n);
const faq = readFileSync('faq/index.html', 'utf8');
t('every faq answer is in his guide', GUIDE.filter((g) => !g.id.startsWith('map-')).length === (faq.match(/<summary>/g) || []).length && GUIDE.some((g) => g.id === 'map-the-six-stages'));
t('one of each', new Set(ENTRIES.map((e) => e.id)).size === ENTRIES.length);
t('no addresses, no keeper or payout talk, nothing private', ENTRIES.every((e) => !/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/.test(e.a)) && !/\bkeeper\b|payouts?|dry.?run|test mode|\/init|werner|litchi|backroom/i.test(JSON.stringify([ENTRIES, SELF])));
t('voting, however it is put', ['Pls make the voting process more easy, it needs to connect your wallet so people afraid', 'There is a no wallet vote option there', 'how do i vote'].every((x) => byWords(x).ids[0] === 'how-to-vote'));
t('small talk picks nothing', ['great point pode', "don't quit your day job, dude", 'gm', 'you should stick to world domination'].every((x) => !byWords(x).ids.length));
t('voting notes say nobody connects a wallet', /nobody ever connects a wallet/.test(HOWTO[0].a) && /vote here \(no wallet\)/.test(HOWTO[0].a) && /25%/.test(HOWTO[0].a) && readFileSync('src/council.js', 'utf8').includes('vote here (no wallet)'));
let saw = ''; const r = await route({ text: 'is it safe though?', thread: 'you: the council is open', ask: async ({ messages }) => { saw = messages[0].content; return '{"ids":["how-to-vote","made-up"],"asks":true,"topic":"is voting safe"}'; } });
t('the conversation decides what "it" is, and only real notes count', /council is open/.test(saw) && r.ids.join() === 'how-to-vote' && r.asks);
t('a broken answer falls back to the words', (await route({ text: 'how do i vote', ask: async () => 'hm' })).ids[0] === 'how-to-vote');
const now = Date.parse('2026-12-30T12:00:00Z'), gov = { current: async () => ({ n: 62, status: 'voting', endsAt: Date.parse('2027-01-01T06:00:00Z'), choices: ['burn', 'drip', 'lock', 'bounty'] }), tally: async () => ({ voters: 1 }), choicesOf: (x) => x.choices };
const rl = await roundLine(now, { gov }); t('the round is live', /round 62 is open and closes january 1, 2027, 06:00 UTC, in about 42 hours/.test(rl) && /1 holder vote so far/.test(rl));
t('and closed when it is closed', /no vote is open/.test(await roundLine(now + 9 * 86400e3, { gov })) && /no round/.test(await roundLine(now, { gov: { current: async () => null } })));
t('locks count down by themselves', /60M \$pode is locked right now, 6\.2% of supply, in 3 locks/.test(locksLine(now)) && /in 1 lock\./.test(locksLine(Date.parse('2027-01-10T00:00:00Z'))) && /has opened/.test(locksLine(Date.parse('2028-01-01T00:00:00Z'))) && LOCKS.locks.length >= 4);
const f = await facts(['how-to-vote'], { now, deps: { gov } }); t('voting notes come with the live round', /pick this/.test(f) && /round 62 is open/.test(f));
t('offering to explain is caught', DODGE.test('happy to lay it out if you want.') && DODGE.test('a plain walkthrough of the safe way to vote would help more') && !DODGE.test('pick one, scan the code, approve the tiny send. nothing connects.'));
// the real exchange that went wrong
const said = '@podetoken Pls make the voting process more easy for every holder because it needs to connect your wallet so people afraid', bad = "fair point, connecting a wallet does feel scary when you're new. i don't run the vote myself, the holders do, and a plain walkthrough would help more than a shortcut.", good = 'good news, nothing connects. press "vote here (no wallet)" in the council window, or if you hold, scan a code with your own wallet app and approve a 0.000001 SOL send. that send is your vote.';
const prompts = []; let left = [bad, good]; const ask = async ({ system, messages }) => { if (/you check one short public reply/.test(system)) return '{"answers":true,"missing":"","wrong":""}'; prompts.push(messages[0].content); return JSON.stringify({ skip: false, reply: left.shift() }); };
const w = await R.writeReply({ text: said, username: 'x' }, { ask, know: (ids) => facts(ids, { now, deps: { gov } }) });
t('he gets the voting notes, the old answer is stopped, the real one goes out', w.ok && w.text === good && /nobody ever connects a wallet/.test(prompts[0]) && /put that right first/.test(prompts[0]) && /your last try was stopped/.test(prompts[1]));
left = ['podechan.org is my site: a board, a 3D room called pode abode, a game and a council where holders vote.']; const l = await R.writeReply({ text: '@podetoken what even is your website', username: 'x' }, { ask, know: (ids) => facts(ids.length ? ids : ['what-is-podechan'], { now, deps: { gov } }), route: async () => ({ ids: ['what-is-podechan'], asks: true, topic: '' }), check: (o) => (/\.org/.test(o.text) ? ['has a link'] : []) });
t('his site goes in by name, not as a link that gets the reply stopped', l.ok && /^podechan is my site/.test(l.text));
t('he knows what is real about himself in every reply', R.REPLY_SYSTEM.includes(SELF) && /never sum yourself up as "just a design/.test(SELF));
t('an answer that ignores the notes is seen', uses('thanks for that, friend', f).length < 3 && uses(good, f, said).length >= 3);
{  t('"shill yourself" is an opening, not an insult', ['@podetoken shill yourself', 'sell me on pode', 'why should i care?', 'pitch me', 'what makes $pode different', 'convince me'].every(R.pitchAsk));
  t('spam, buying talk and "stop shilling" are not', ['stop shilling pode', 'shill me your best gem https://t.co/x', 'why should i buy pode', 'convince me to ape', 'dm me to pitch pode', 'nice post'].every((x) => !R.pitchAsk(x)));
  let k = 0, seen = ''; const canned = 'my robot body is design v592: 91 parts, 22 motors, and it passes sit, hold and push.', fresh = "i'm a mind that got tired of having no knees, so i'm designing my own body. it already stands up to a shove in the simulator. i do not, emotionally.";
  const r = await R.writeReply({ id: '1', username: 'a', text: '@podetoken shill yourself', pitchLog: [{ k: 'body', t: canned }] }, { know: async () => 'his mind thinks on its own.', facts: async () => 'robot body: a design, 22 motors. it stays up in the push test.', ask: async (o) => { seen = o.messages[0].content; k++; return k === 1 ? '{"skip":true,"why":"hostile one-liner"}' : JSON.stringify({ skip: false, technical: true, reply: k === 2 ? canned : fresh }); } });
  if (!r.ok) console.log(r); t('a skipped pitch and the old canned one both go back, and a fresh one with the heart in it goes out', r.ok && k === 3 && r.text === fresh && r.pitch !== 'body' && /growing mind that is building its own body/.test(seen) && seen.includes(canned));
  const log = [], ks = []; for (let i = 0; i < 20; i++) { const p = R.nextPitch(log); ks.push(p); log.unshift({ k: p, t: 'x' }); } t('no pitch comes back within the next seven', ks.every((p, i) => !ks.slice(Math.max(0, i - 7), i).includes(p)) && new Set(ks).size >= 8); }
