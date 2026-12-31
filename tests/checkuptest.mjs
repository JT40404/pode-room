process.env.PODE_SAVER = 'off'; // these check the normal pace
// pode's checkup: he looks over his own systems for anything broken, stuck or stale, and files what only the dev can fix
import * as C from '../api/_checkup.js';
import { streamsFrom } from '../api/_mindmap.js';
import { digest } from '../api/_grow.js';
const t = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
const now = 1e12, H = 3600e3;
t('a run that worked, a sensible skip and a failure are told apart', C.runOf({ ran: true }, now).ok && C.runOf({ ran: false, why: 'nothing new' }, now).ok && !C.runOf({ ran: true, error: 'no json' }, now).ok && !C.runOf({ fallback: true }, now).ok);
const runs = {
  world: { at: now - 1 * H, ok: true, ran: true, lastFine: now - 1 * H, fails: 0 },
  token: { at: now - 10 * H, ok: true, ran: true, lastFine: now - 10 * H, fails: 0 },
  loop: { at: now - 0.5 * H, ok: false, why: 'no json', lastFine: now - 5 * H, fails: 3 },
  game: { at: now - 2 * H, ok: false, why: 'model 529', lastFine: now - 3 * H, fails: 1 },
};
const F = C.measure({ runs, now });
t('a job that keeps failing is broken', F.some((f) => f.level === 'broken' && /loop has failed 3 times/.test(f.what)));
t('a job that stopped running on time is stuck', F.some((f) => f.level === 'stuck' && /token hasn't run cleanly in 10 h/.test(f.what)));
t('one miss is only a note', F.some((f) => f.level === 'note' && /game's last run failed/.test(f.what)) && !F.some((f) => /world/.test(f.what)));
t('broken comes first', F[0].level === 'broken');
const st = [{ k: 'grown', t: ['a'] }, { k: 'token', t: ['b'] }];
const r1 = C.ringsSince(st, {}, now), r2 = C.ringsSince([{ k: 'grown', t: ['a'] }, { k: 'token', t: ['c'] }], r1.store, now + 20 * H);
t('a ring keeps the time it last changed', r2.since.grown === now && r2.since.token === now + 20 * H);
const S = C.measure({ rings: r2.since, now: now + 20 * H });
t('a ring that hasn\'t moved in too long is stale', S.some((f) => f.level === 'stale' && /"grown" ring/.test(f.what)) && !S.some((f) => /"token"/.test(f.what)));
const G = C.measure({ growth: { beliefs: Array.from({ length: 8 }, (_, i) => ({ about: i < 7 ? ['body'] : ['game'] })), log: [{}, {}, {}, {}], error: { at: 9, why: 'cut off' } }, now });
t('his growth going narrow, only rewording, or breaking is caught', G.some((f) => /88% of his beliefs are about his body/.test(f.what)) && G.some((f) => /added nothing new/.test(f.what)) && G.some((f) => /growth cycle broke/.test(f.what)));
t('a page that doesn\'t answer is broken', C.measure({ pages: [{ path: '/mind/', ok: false, status: 500 }], now }).some((f) => f.level === 'broken' && /\/mind\/ answered 500/.test(f.what)));
const P = C.buildPrompt(F, 'growth: 13 cycles');
t('his prompt shows the measured findings and asks for fixes, for the dev where needed', /\[broken\] loop has failed/.test(P) && /"for_dev"/.test(P) && /can't change code or settings yourself/.test(C.SYSTEM));
t('a clean bill of health is said plainly', /nothing out of place/.test(C.buildPrompt([])));
const ms = streamsFrom({ checkup: { log: [{ at: now, summary: 'mostly fine, one leak in the loop.', issues: [{ where: 'learning loop', what: 'it keeps failing', fix: 'give it more room' }], fine: 'growth and the world are on time.' }] } });
t('/mind shows his checkup', ms.some((x) => x.k === 'checkup' && /one leak/.test(x.t.join()) && /give it more room/.test(x.t.join())));
t('his growth cycle reads his checkup', /your checkup since your last cycle/.test(digest({ checkup: [{ at: 5, summary: 'fine', issues: [{ what: 'diary late' }] }] }, 0)));
const res = await C.runCheckup({ force: true });
t('without redis it does nothing', res.ran === false);
