// pode's token lab: he watches $pode itself and learns it over time. observations, never forecasts or tips, no disclaimers
import * as T from '../api/_tokenlab.js';
import { digest, AREAS, SYSTEM as GROW_SYSTEM, clean } from '../api/_grow.js';
import { streamsFrom } from '../api/_mindmap.js';
const t = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
const m = { marketCapUsd: 48200, volume24hUsd: 9100, buys24h: 140, sells24h: 96, liquidityUsd: 15800, holders: 612, bigHolders: 88, top10Pct: 31.5, hold: { medianDays: 6.2 } };
const s0 = T.snapOf(m, 1000), L = T.snapLine(s0, 1000);
t('a reading keeps his coin\'s real numbers', /market cap \$48\.2k/.test(L) && /140 buys \/ 96 sells/.test(L) && /612 holders/.test(L) && /top 10 hold 31\.5%/.test(L) && /median hold 6\.2 days/.test(L));
let r = T.applySession({}, {
  thought: 'more buys than sells today and the holder count went up. the chart did its usual lap around the block.',
  noticed: ['holders went up by 30 while volume stayed about flat', 'it will hit 100k soon, send it', 'you should buy the dip', 'this is not financial advice but the buys outnumber the sells'],
  open: ['does the holder count keep rising on quiet days too?'],
}, 100);
t('real observations about the coin are kept, numbers and buys and sells included', r.notes.kept.length === 1 && /holders went up by 30/.test(r.notes.kept[0].text) && /buys than sells/.test(r.entry.thought));
t('calls, tips and disclaimers never get in', !JSON.stringify(r.notes).match(/100k soon|send it|buy the dip|financial advice/));
t('open questions are kept', /quiet days/.test(r.notes.open[0].text));
const id = r.notes.kept[0].id;
let r2 = T.applySession(r.notes, { held: [id] }, 200);
t('an observation the next readings back up gains weight', r2.notes.kept[0].held === 1 && r2.entry.held.includes(id));
let r3 = T.applySession(r2.notes, { missed: [id] }, 300); r3 = T.applySession(r3.notes, { missed: [id] }, 400);
t('one the numbers keep contradicting stays until it\'s missed more than it held', r3.notes.kept.length === 1);
r3 = T.applySession(r3.notes, { missed: [id] }, 500);
t('then it goes', r3.notes.kept.length === 0 && r3.entry.dropped.includes(id));
t('answered questions close', T.applySession(r.notes, { answered: ['does the holder count keep rising on quiet days too?'] }, 600).notes.open.length === 0);
const P = T.buildPrompt({ snaps: [s0], notes: r.notes, now: 1000 });
t('his prompt shows his readings and asks him to check his past observations', /your readings of \$pode/.test(P) && /612 holders/.test(P) && /did it hold up since/.test(P) && /held up 0x/.test(P));
t('no disclaimers asked for, and no forecasting', /no disclaimers/.test(T.SYSTEM) && /never guess where it goes next/.test(T.SYSTEM) && !/research for your/.test(T.SYSTEM));
t('his growth cycle can keep beliefs about his coin\'s numbers, but not calls or disclaimers', clean('more buys than sells came with more holders, three looks in a row') !== '' && clean('market cap went from $40k to $48k') !== '' && clean('it will moon tomorrow') === '' && clean('nfa but holders are up') === '');
t('the token is its own area of belief, apart from the body', AREAS.includes('token') && /what it actually does/.test(GROW_SYSTEM) && /no disclaimers/.test(GROW_SYSTEM));
const big = Array.from({ length: 60 }, (_, i) => ({ at: 10 + i, v: i, note: 'x'.repeat(150), likeness: { before: [50, 50] }, progress: { looks: 50, can: 2, gym: 100 } }));
const D = digest({ cad: big, token: [{ at: 50, thought: 'quiet day, holders held', seen: ['holders went up by 30'], held: ['o1'], missed: [] }] }, 0);
t('his growth cycle sees what he noticed about his coin even in a busy body sprint', /watching your coin since your last cycle/.test(D) && /holders went up by 30/.test(D) && /1 past observations held up/.test(D));
const S = streamsFrom({ token: { log: [r.entry], notes: r.notes } });
t('/mind shows what he\'s noticed about his coin', S.some((x) => x.k === 'token' && /holders went up/.test(x.t.join())));
const res = await T.runTokenLab({ force: true, deps: { look: async () => ({ text: '{}' }), market: async () => m, rounds: async () => [] } });
t('without redis it does nothing', res.ran === false);
