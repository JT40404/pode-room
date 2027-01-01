const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
import { createRequire } from 'node:module';
const req = createRequire(root + '/package.json');
const { Keypair, PublicKey } = req('@solana/web3.js');
const { MintLayout, MINT_SIZE, TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync } = req('@solana/spl-token');
const bs58 = req('bs58').default;
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

const pode = Keypair.generate(); const mint = Keypair.generate().publicKey;
const env = (mode, extra = {}) => Object.assign(process.env, {
  PODE_SECRET_KEY: bs58.encode(pode.secretKey), PODE_MINT: mint.toBase58(), SESSION_SECRET: 's'.repeat(32),
  UPSTASH_REDIS_REST_URL: 'https://fake-redis', UPSTASH_REDIS_REST_TOKEN: 't',
  PODE_SPEND_MODE: mode, AIRDROP_MODE: 'percent', AIRDROP_MIN_HOLD: '1000000', GOV_ENABLED: 'on',
  GOV_EVERY_DAYS: '7', GOV_VOTE_LENGTH_HOURS: '48', GOV_ROUND_PCT: '2', GOV_POT: 'pct', GOV_SIGNED_VOTES: 'on', GOV_QUORUM_PCT: '5', GOV_LOCK_DAYS: '90', GOV_CLAIM_DAYS: '7', ANTHROPIC_API_KEY: 'test', PODE_ADMIN_WALLETS: 'ADMINwa11et1111111111111111111111111111111', ...extra,
});
env('dryrun');
const store = new Map();
const hash = (k) => { if (!store.has(k)) store.set(k, new Map()); return store.get(k); };
const run = ([cmd, ...a]) => { cmd = cmd.toUpperCase();
  if (cmd === 'GET') { const v = store.get(a[0]); return v instanceof Map ? null : v ?? null; }
  if (cmd === 'SET') { if (a.includes('NX') && store.has(a[0])) return null; store.set(a[0], String(a[1])); return 'OK'; }
  if (cmd === 'DEL') { store.delete(a[0]); return 1; }
  if (cmd === 'EXISTS') return store.has(a[0]) ? 1 : 0;
  if (['INCR', 'DECR', 'INCRBY', 'DECRBY'].includes(cmd)) { const d = cmd === 'INCR' ? 1n : cmd === 'DECR' ? -1n : BigInt(a[1]) * (cmd === 'DECRBY' ? -1n : 1n); const v = BigInt(store.get(a[0]) ?? 0) + d; store.set(a[0], v.toString()); return Number(v); }
  if (cmd === 'EXPIRE') return 1;
  if (cmd === 'LPUSH') { const l = store.get(a[0]) ?? []; l.unshift(a[1]); store.set(a[0], l); return l.length; }
  if (cmd === 'LTRIM') { store.set(a[0], (store.get(a[0]) ?? []).slice(a[1], a[2] + 1)); return 'OK'; }
  if (cmd === 'LRANGE') return (store.get(a[0]) ?? []).slice(a[1], a[2] + 1);
  if (cmd === 'HSET') { const h = hash(a[0]); for (let i = 1; i < a.length; i += 2) h.set(a[i], String(a[i + 1])); return 1; }
  if (cmd === 'HDEL') { const h = hash(a[0]); let n = 0; for (const k of a.slice(1)) n += h.delete(k) ? 1 : 0; return n; }
  if (cmd === 'HGET') return store.get(a[0])?.get?.(a[1]) ?? null;
  if (cmd === 'HMGET') return a.slice(1).map((f) => store.get(a[0])?.get?.(f) ?? null);
  if (cmd === 'HGETALL') return [...(store.get(a[0]) || new Map())].flat();
  if (cmd === 'HINCRBY') { const h = hash(a[0]); const v = Number(h.get(a[1]) || 0) + Number(a[2]); h.set(a[1], String(v)); return v; }
  if (cmd === 'RPUSH') { const l = store.get(a[0]) ?? []; l.push(a[1]); store.set(a[0], l); return l.length; }
  if (cmd === 'LPOP') { const l = store.get(a[0]) ?? []; return l.shift() ?? null; }
  if (cmd === 'LREM') { const l = store.get(a[0]) ?? []; const i = l.indexOf(a[2]); if (i >= 0) l.splice(i, 1); return i >= 0 ? 1 : 0; }
  if (cmd === 'LINDEX') { const l = store.get(a[0]) ?? []; return l[a[1]] ?? null; }
  throw new Error('cmd ' + cmd); };
globalThis.fetch = async (url, opts) => { const b = JSON.parse(opts.body); const out = String(url).endsWith('/pipeline') ? b.map((c) => ({ result: run(c) })) : { result: run(b) }; return { ok: true, json: async () => out }; };

const KP0=1;
const { Keypair: KPx } = req('@solana/web3.js'); const W = { a: KPx.generate().publicKey };

const crypto = await import('node:crypto');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const AP = await import(root + '/api/_apprentice.js');
const Sess = await import(root + '/api/_session.js');
const govApi = (await import(root + '/api/gov.js')).default;
const DAY = 86400000;
const now0 = Date.UTC(2026, 11, 18, 15);
const round = { id: 'r1', n: 1, status: 'voting', openedAt: now0 - DAY, endsAt: now0 + DAY, budget: 408599.98, eligible: 49, openMemoQueued: true };
store.set('pode:gov:current', JSON.stringify(round));
const M0 = { at: now0, marketCapUsd: 16000, holders: 131, bigHolders: 51, top10Pct: 26.65, hold: { medianDays: 12.2 } };
const calls = [];
const ask = async ({ messages, model }) => {
  const p = messages[0].content; calls.push({ model, p });
  if (p.includes('Make your own call')) return 'sure:\n```json\n{"call":"lock","confidence":64,"reasoning":"market cap is under the first airdrop tier, so an airdrop could not pay. locking shows commitment without shrinking float.","forecast":{"holders":"up","top10Pct":"flat","medianHold":"up"},"prediction":{"winner":"lock","shares":{"airdrop":20,"burn":20,"lock":60},"turnoutPct":30,"reasoning":"holders here have leaned toward commitment over handouts in quiet weeks."}}\n```';
  if (p.includes('ONE short, reusable lesson')) return '{"lesson":"when market cap sits below the lowest tier, airdrop is not a real option; weigh only burn vs lock."}';
  if (p.includes('apprentice developer')) return JSON.stringify({ ideas: [
    { title: 'add a $10k airdrop tier', area: 'governance', problem: 'mcap $16k is below the $25k first tier, so airdrops cannot pay', proposal: 'add a $10k tier paying a small amount', tradeoff: 'smaller payouts', measure: 'share of rounds where airdrop is payable' },
    { title: 'show quorum progress', area: 'transparency', problem: 'p', proposal: 'q', tradeoff: 't', measure: 'm' },
    { title: 'x', area: 'weird', problem: 'p', proposal: 'q' },
    { title: 'too many', area: 'feature', problem: 'p', proposal: 'q' },
  ] });
  return '{}';
};
const deps = { ask, metrics: async () => M0 };
let pub;

// 1. the call is made once and sealed
let r = await AP.runApprentice(now0, deps);
assert(r.call && /^[0-9a-f]{64}$/.test(r.call), 'pode makes a sealed call while voting is open');
assert(calls[0].model === 'claude-sonnet-5-5', 'calls use the stronger model');
assert(calls[0].p.includes('$16,000') && calls[0].p.includes('131'), 'the call sees the token health numbers');
const rec = JSON.parse(store.get('pode:app:call:r1'));
assert(sha(rec.sealed) === rec.hash, 'published hash = sha256 of the sealed text');
assert(JSON.parse(rec.sealed).prediction?.winner === 'lock' && JSON.parse(rec.sealed).prediction.turnoutPct === 30, 'his prediction of the vote is sealed inside the same fingerprint');
assert(calls[0].p.includes('How holders voted in past rounds') && calls[0].p.includes('prediction'), 'the call prompt gives him past vote data and asks for a prediction');
assert((store.get('pode:gov:memoq') || []).some((m) => JSON.parse(m).kind === 'callseal' && JSON.parse(m).text.includes(rec.hash)), 'sealed fingerprint queued as an on-chain memo');
assert(!r.ideas, 'no ideas in the same run as a call (time limit)');
r = await AP.runApprentice(now0 + 3600e3, deps);
assert(!r.call && calls.filter((c) => c.p.includes('Make your own call')).length === 1, 'only one call per round');
pub = await AP.apprenticePublic();
const pubStr = JSON.stringify(pub);
assert(pub.calls[0].sealed && !pubStr.includes('lock') && !pubStr.includes('reasoning') && !pubStr.includes('sealedText'), 'nothing about the sealed call leaks before close');
const line = await AP.apprenticeLine();
assert(/sealed/.test(line) && /never say/.test(line) && !/lock/.test(line) && /how you think holders will vote/.test(line), 'chat context keeps the call and the prediction secret');
assert(r.ideas === 3, 'ideas come on the next run after the call');

// 2. close + reveal (page-load "light" run, no model calls)
const before = calls.length;
store.set('pode:gov:current', JSON.stringify({ ...round, status: 'closed', closedAt: now0 + DAY, result: { winner: 'lock', totals: { airdrop: 2000, burn: 1000, lock: 7000 }, voted: 10000, voters: 5 }, totalWeight: 30000 }));
r = await AP.runApprentice(now0 + DAY + 60e3, {}, { light: true });
assert(r.revealed === 'r1' && calls.length === before, 'light run reveals without calling the model');
pub = await AP.apprenticePublic();
const c1 = pub.calls[0];
assert(!c1.sealed && c1.call === 'lock' && c1.confidence === 64 && c1.score.matched === true, 'revealed call is scored against the holders (matched)');
assert(sha(c1.sealedText) === c1.hash, 'anyone can verify the reveal against the sealed fingerprint');
assert(c1.prediction.winner === 'lock' && c1.actual.shares.lock === 70 && c1.actual.turnoutPct === 33.3, 'the prediction is revealed next to the real tally (shares and turnout)');
assert(c1.score.prediction.winnerRight === true && c1.score.prediction.shareMiss === 6.7 && c1.score.prediction.turnoutMiss === 3.3, 'the prediction is scored: winner right, 6.7 points off on shares, 3.3 on turnout');
assert(pub.scorecard.predictions === 1 && pub.scorecard.predictionsRight === 1, 'his record counts predicted votes');
assert((store.get('pode:gov:memoq') || []).some((m) => JSON.parse(m).kind === 'callreveal' && /predicted the vote: lock/.test(JSON.parse(m).text)), 'the on-chain reveal includes the prediction');
assert((store.get('pode:gov:memoq') || []).some((m) => JSON.parse(m).kind === 'callreveal'), 'reveal queued as an on-chain memo');

// 3. a week later: forecasts scored, lesson goes to the queue (not straight into use)
const M7 = { at: now0 + 8 * DAY, holders: 150, top10Pct: 26.9, hold: { medianDays: 15 } };
r = await AP.runApprentice(now0 + 8 * DAY + 3600e3, { ask, metrics: async () => M7 });
const sc = JSON.parse(store.get('pode:app:call:r1')).score.forecast;
assert(sc.right === 3 && sc.of === 3, `forecasts scored (holders up, top-10 flat within 0.5pt, hold up): ${sc.right}/${sc.of}`);
assert(r.lesson && (await AP.apprenticePublic()).lessons.length === 0, 'the lesson waits for approval');
{
  const notes = (store.get('pode:app:selfnotes') || []).map((x) => JSON.parse(x));
  assert(notes.length === 1 && notes[0].id === r.lesson, 'his own lesson is used right away as a note to self (the keeper still reviews it)');
  const tr = await AP.trackRecord();
  assert(tr.calls === 1 && tr.predictions === 1 && tr.winnersRight === 1 && tr.shareMiss === 6.7 && /underestimate turnout by 3.3/.test(tr.text), 'his track record is worked out by code, including his turnout bias');
}
{
  const good = { score: { prediction: { winnerRight: true, shareMiss: 4, turnoutMiss: 2 }, forecast: { right: 3, of: 3 } } };
  const bad = { score: { prediction: { winnerRight: false, shareMiss: 30, turnoutMiss: 20 }, forecast: { right: 0, of: 3 } } };
  assert(AP.trustFrom([]).level === 0 && AP.trustFrom([]).pct === 10, 'no record: level 0, 10% of the pot');
  assert(AP.trustFrom([good, good]).level === 0, 'two great rounds aren\'t enough yet');
  assert(AP.trustFrom(Array(3).fill(good)).level === 1 && AP.trustFrom(Array(5).fill(good)).level === 2 && AP.trustFrom(Array(8).fill(good)).pct === 100, 'levels rise with enough accurate rounds');
  assert(AP.trustFrom([...Array(4).fill(bad), ...Array(4).fill(good)]).level === 1, 'a bad streak pulls him back down');
  assert(AP.trustFrom(Array(8).fill(bad)).level === 0, 'all wrong: back to the start');
}
assert(AP.direction('holders', 131, 132) === 'flat' && AP.direction('top10Pct', 26, 27) === 'up' && AP.direction('medianHold', 10, 9) === 'down', 'noise counts as flat');

// 4. ideas: capped at 3, cleaned, queued privately
const ideasRun = await AP.runApprentice(now0 + 9 * DAY, { ask, metrics: async () => M7 });
const all = await AP.apprenticePublic({ admin: true });
const ideas = all.queue.filter((q) => q.kind === 'idea').slice(-3);
assert(ideasRun.ideas === 3 && all.queue.filter((q) => q.kind === 'idea').length === 6, 'at most 3 ideas per batch (two weekly batches queued)');
assert(ideas.find((i) => i.title === 'x').area === 'sustainability', 'unknown idea areas get cleaned up');
assert(!(await AP.apprenticePublic()).queue, 'the review queue is admin-only');
assert(calls.some((c) => c.p.includes('apprentice developer')) && calls.find((c) => c.p.includes('apprentice developer')).p.length > 0, 'ideas prompt built');
const ideasSys = calls.find((c) => c.p.includes('apprentice developer'));
{ const lastIdeas = calls.filter((c) => c.p.includes('apprentice developer')).at(-1).p;
assert(/you predicted holders would pick lock/.test(lastIdeas) && /winner right, shares off by 6.7 pts/.test(lastIdeas), 'his past calls show his vote prediction and how far off it was'); }
r = await AP.runApprentice(now0 + 10 * DAY, { ask, metrics: async () => M7 });
assert(!r.ideas, 'ideas only about weekly');

// 5. review
const lesson = all.queue.find((q) => q.kind === 'lesson');
assert((await AP.review(lesson.id, 'approve')).ok && (await AP.apprenticePublic()).lessons.length === 1, 'approved lesson goes live');
assert(!(store.get('pode:app:selfnotes') || []).length, 'once the keeper approves it, the note moves to the trusted lessons (no duplicate)');
const tier = ideas.find((i) => i.title.includes('$10k'));
await AP.review(tier.id, 'approve');
const other = ideas.find((i) => i.title === 'show quorum progress');
await AP.review(other.id, 'reject', 'already shown in the council window');
pub = await AP.apprenticePublic();
assert(pub.ideas.length === 1 && pub.ideas[0].title.includes('$10k'), 'approved idea shows publicly');
assert(JSON.parse(store.get('pode:app:feedback')[0]).note.includes('already shown'), 'rejection note saved as feedback');
assert(!(await AP.review('nope', 'approve')).ok && !(await AP.review(ideas[2].id, 'delete')).ok, 'bad review requests refused');
// the next prompts include the approved lesson and the feedback
store.set('pode:gov:current', JSON.stringify({ ...round, id: 'r2', n: 2, openedAt: now0 + 14 * DAY, endsAt: now0 + 16 * DAY }));
await AP.runApprentice(now0 + 14 * DAY + 3600e3, deps);
const call2 = calls.filter((c) => c.p.includes('Make your own call')).pop().p;
assert(call2.includes('lowest tier') && call2.includes('r1: you called lock'), 'next call uses the approved lesson and its record');
store.set('pode:app:ideasAt', '0');
store.set('pode:app:call:r2', JSON.stringify({ round: 'r2', revealed: false, hash: 'h', sealed: '{}' }));
await AP.runApprentice(now0 + 15 * DAY, deps);
const idea2 = calls.filter((c) => c.p.includes('apprentice developer')).pop().p;
assert(idea2.includes('already shown in the council window') && idea2.includes('$10k'), 'next ideas see your feedback and what was already approved');

// 6. bad model output does nothing
store.set('pode:gov:current', JSON.stringify({ ...round, id: 'r3', n: 3, openedAt: now0 + 21 * DAY, endsAt: now0 + 23 * DAY }));
r = await AP.runApprentice(now0 + 21 * DAY + 3600e3, { ask: async () => '{"call":"moon"}', metrics: async () => M0 });
assert(r.callError && !store.has('pode:app:call:r3'), 'an unreadable call is dropped, nothing recorded');
assert(AP.extractJson('no json here') === null, 'no JSON → null');

// 7. the API: admin-only review, queue only for the admin
const res = () => { const o = { code: 0, body: null, headers: {} }; return Object.assign(o, { setHeader: (k, v) => { o.headers[k] = v; }, status(c) { o.code = c; return o; }, json(b) { o.body = b; return o; } }); };
const admin = Sess.makeSession({ w: 'ADMINwa11et1111111111111111111111111111111' });
const rando = Sess.makeSession({ w: W.a.toBase58() });
let rs = res();
await govApi({ method: 'POST', headers: { 'content-type': 'application/json', 'x-pode-session': rando }, body: { step: 'review', id: ideas[2].id, action: 'approve' }, query: {} }, rs);
assert(rs.code === 403, 'non-admin can\'t review');
rs = res();
await govApi({ method: 'POST', headers: { 'content-type': 'application/json', 'x-pode-session': admin }, body: { step: 'review', id: ideas[2].id, action: 'reject', note: 'too vague' }, query: {} }, rs);
assert(rs.code === 200 && rs.body.ok, 'admin can review through the API');
assert(AP.isAdmin('ADMINwa11et1111111111111111111111111111111') && !AP.isAdmin(W.a.toBase58()) && !AP.isAdmin(''), 'admin = wallets in PODE_ADMIN_WALLETS only');

// a cancelled round (test restart) never closes: its sealed call is revealed once it's neither open nor in the history
{
  const sealedOnly = { ...JSON.parse(store.get('pode:app:call:r1')) };
  for (const k of ['revealed', 'revealedAt', 'closedAt', 'call', 'confidence', 'reasoning', 'forecast', 'result', 'why', 'prediction', 'actual', 'score', 'metricsAfter']) delete sealedOnly[k];
  store.set('pode:app:call:r7', JSON.stringify({ ...sealedOnly, round: 'r7' }));
  run(['RPUSH', 'pode:app:calls', 'r7']);
  store.set('pode:gov:current', JSON.stringify({ ...round, id: 'r8', n: 8, status: 'voting', endsAt: Date.now() + DAY }));
  const rv = await AP.runApprentice(Date.now(), {}, { light: true });
  const r7 = JSON.parse(store.get('pode:app:call:r7'));
  assert(rv.revealed === 'r7' && r7.revealed && r7.result === null && /cancelled/.test(r7.why) && r7.score.matched === null, 'a cancelled round\'s call is revealed, with no result to score against');
  assert(sha(r7.sealed) === r7.hash, 'the reveal still matches the sealed fingerprint');
}

// pode's council duties: announce, explain, propose the ballot, pick a contest theme. code checks all of it
{
  const D = await import(root + '/api/_duties.js');
  const G = await import(root + '/api/_gov.js');
  const all = G.ballot();
  assert(D.cleanBallot(['burn', 'lock', 'airdrop', 'rug'], all).join() === ['airdrop', 'burn', 'lock', 'keep', 'podepick'].filter((c) => all.includes(c)).join(), 'his ballot: unknown options dropped, keep and pode\'s pick always added, keeper\'s order');
  assert(D.cleanBallot(['burn'], all) === null, 'too short a ballot is ignored');
  assert(D.safeText('buy now, price going up', 200) === null && D.safeText('see www.x.com', 200) === null && D.safeText('round 9 is open. the council button is top left.', 200), 'public text goes through the diary filter, no links');
  let said = [];
  const ask = async ({ messages }) => {
    const p = messages[0].content; said.push(p);
    if (p.includes('new council round just opened')) return '{"text":"round r20 is open. options are on the ballot. press council, then pick this, then scan."}';
    if (p.includes('Pick its theme')) return '{"theme":"pode\'s room at night"}';
    if (p.includes('just closed')) return '{"text":"r20 closed. holders chose burn. i guessed lock. noted."}';
    if (p.includes('Choose the options')) return '{"choices":["burn","lock","drip","buyburn"],"why":"holders keep coming back to these"}';
    return '{}';
  };
  store.set('pode:gov:current', JSON.stringify({ id: 'r20', n: 20, status: 'voting', endsAt: Date.now() + DAY, budget: 1000, choices: G.ballot() }));
  const a1 = await D.runDuties({ ask });
  assert(/round r20 is open/.test(a1.announced) && /trust level/.test(said.at(-1)), 'a new round: he announces it (and knows his trust level)');
  assert(!(await D.announceOpen(JSON.parse(store.get('pode:gov:current')), { ask })), 'only once per round');
  const a2 = await D.runDuties({ ask });
  assert(a2.theme === 'pode\'s room at night' && (await D.themeFor('r20')) === a2.theme, 'bounty on the ballot: he picks the contest theme');
  assert(Object.keys(await D.runDuties({ ask })).length === 0, 'nothing more to do while voting');
  store.set('pode:gov:current', JSON.stringify({ id: 'r20', n: 20, status: 'closed', endsAt: Date.now() - 1, choices: G.ballot(), result: { winner: 'burn', voters: 3, totals: { burn: 500, lock: 200 }, outcome: { dryrun: true } } }));
  const c1 = await D.runDuties({ ask });
  assert(/holders chose burn/.test(c1.explained), 'a closed round: he explains the result');
  const b1 = await D.runDuties({ ask });
  assert(b1.ballot && b1.ballot.choices.includes('keep') && b1.ballot.choices.includes('podepick') && b1.ballot.choices.length === 5, 'then he proposes the next ballot (cleaned by code)');
  const early = await D.ballotForOpen(Date.now());
  assert(early.by === 'keeper', 'for the first day the keeper\'s list still applies (time to veto)');
  const late = await D.ballotForOpen(Date.now() + 25 * 3600e3);
  assert(late.by === 'pode' && late.choices.length === 5, 'after a day, the next round opens with his ballot');
  assert((await D.ballotForOpen(Date.now() + 26 * 3600e3)).by === 'keeper', 'his ballot is used once');
  await D.proposeBallot({ id: 'r21' }, { ask });
  assert((await D.vetoBallot()).ok && (await D.ballotForOpen(Date.now() + 30 * 3600e3)).by === 'keeper', 'a keeper veto keeps the keeper\'s list');
  const pub = await D.dutiesPublic(JSON.parse(store.get('pode:gov:current')));
  assert(pub.notes.r20.open && pub.notes.r20.close && pub.next.vetoed, 'the room shows his notes and the proposed ballot');
}

// short testing rounds (2h votes) still get a sealed call early on, just not late in the vote
{
  const t0 = Date.UTC(2027, 0, 20, 12);
  store.set('pode:gov:current', JSON.stringify({ id: 'r90', n: 90, status: 'voting', openedAt: t0, endsAt: t0 + 2 * 3600e3, budget: 1000, eligible: 50, openMemoQueued: true }));
  const r1 = await AP.runApprentice(t0 + 10 * 60e3, deps);
  assert(r1.call && store.get('pode:app:call:r90'), 'a 2-hour test round gets pode\'s sealed call 10 minutes in');
  store.set('pode:gov:current', JSON.stringify({ id: 'r91', n: 91, status: 'voting', openedAt: t0, endsAt: t0 + 2 * 3600e3, budget: 1000, eligible: 50, openMemoQueued: true }));
  const r2 = await AP.runApprentice(t0 + 90 * 60e3, deps);
  assert(!r2.call && !store.get('pode:app:call:r91'), 'but no call in the last 40% of a short round');
}
