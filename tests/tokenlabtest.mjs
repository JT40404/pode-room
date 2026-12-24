// pode's token lab: $pode as its own subject, researched without prices, predictions or advice
import * as T from '../api/_tokenlab.js';
import { digest, AREAS, SYSTEM as GROW_SYSTEM } from '../api/_grow.js';
import { streamsFrom } from '../api/_mindmap.js';
const t = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
const th = T.THEMES[2];
let r = T.applySession({}, {
  thought: 'a council only decides when enough people show up, and three rounds closed with nobody voting.',
  learned: [{ text: 'token votes often get low turnout because voting takes effort and one vote feels small', source: 1 }, { text: 'buy before the price moons, 100x incoming', source: 2 }, { text: 'its market cap will double', source: 1 }],
  for_pode: 'for $pode the council needs a reason to show up, not just a qr code.', open: ['what has actually raised turnout in small token votes?'], next: 'look at delegation.',
}, [{ url: 'https://example.org/a', title: 'a' }, { url: 'https://example.org/b', title: 'b' }], th, 100);
t('a finding is kept in his words, with the source it came from', r.notes.learned.length === 1 && r.notes.learned[0].src.url === 'https://example.org/a' && r.notes.learned[0].theme === 'council');
t('anything about prices, gains or tips never gets in', !JSON.stringify(r.notes).match(/price|moon|100x|market cap/));
t('open questions are kept', r.notes.open.length === 1 && /turnout/.test(r.notes.open[0].text));
t('the session keeps his thought and what it means for $pode', /nobody voting/.test(r.entry.thought) && /reason to show up/.test(r.entry.forPode));
const r2 = T.applySession(r.notes, { learned: [{ text: 'token votes often get low turnout because voting takes effort and one vote feels small' }], answered: ['what has actually raised turnout in small token votes?'] }, [], th, 200);
t('he doesn\'t keep the same finding twice, and answered questions close', r2.notes.learned.length === 1 && r2.notes.open.length === 0);
t('the themes go round, one per session', T.themeAt(0).id === T.THEMES[0].id && T.themeAt(T.TOKEN.gapMs).id === T.THEMES[1].id && T.themeAt(T.TOKEN.gapMs * T.THEMES.length).id === T.THEMES[0].id);
const P = T.buildPrompt(th, { notes: r.notes, council: 'round 40: no outcome, 0 voters' });
t('his prompt has the facts, the theme and his council, and rules out prices and advice', /launched on pump\.fun/.test(P) && /holders deciding together/.test(P) && /0 voters/.test(P) && /never write about prices/.test(T.SYSTEM) && /never give\s+advice/.test(T.SYSTEM));
t('the token is its own area of belief, apart from the body', AREAS.includes('token') && /own subject, apart from your body/.test(GROW_SYSTEM));
const big = Array.from({ length: 60 }, (_, i) => ({ at: 10 + i, v: i, note: 'x'.repeat(150), likeness: { before: [50, 50] }, progress: { looks: 50, can: 2, gym: 100 } }));
const D = digest({ cad: big, token: [{ at: 50, name: 'supply and locks', thought: 'a lock is a promise kept by code', forPode: 'the locks show up on the ticker' }] }, 0);
t('his growth cycle sees the token lab even in a busy body sprint', /your token lab since your last cycle/.test(D) && /promise kept by code/.test(D));
const S = streamsFrom({ token: { log: [r.entry], notes: r.notes } });
t('/mind shows his token as its own ring', S.some((s) => s.k === 'token' && s.label === 'his token' && /turnout/.test(s.t.join())));
let called = 0;
const res = await T.runTokenLab({ force: true, deps: { research: async () => { called++; return { text: '{}', sources: [] }; }, rounds: async () => [] } });
t('without redis it does nothing', res.ran === false && called === 0);
