// pode's apprenticeship. He practices governance and development without controlling anything.
//
//  1. ROUND CALLS. Once per council round, while voting is open, pode makes his own call
//     (airdrop / burn / lock) with a confidence, his reasoning, and a 7-day forecast of three
//     token-health numbers. The call is SEALED: only its sha256 is published (on-chain memo), so
//     it can't sway voters and he can't change it after seeing the result. When the round closes
//     it's revealed. It never affects the outcome; holders and code decide everything.
//  2. SCORING. At reveal: did he read the room (call vs the holders' result)? Seven days after
//     close: were his forecasts right (holders, top-10 share, median hold time)?
//  3. LESSONS. After scoring he writes one lesson. It waits for the admin's OK before he uses it.
//  4. IDEAS (developer practice). About weekly he proposes up to 3 improvements or long-term
//     sustainability strategies, grounded in the numbers. They go to the admin's private queue;
//     approved ones are shown publicly, rejected ones come back to him as feedback.
//
// No price talk: forecasts cover holder health only, and nothing here is advice.
import crypto from 'node:crypto';
import { hasRedis, redis } from './_lib.js';
import { askModel } from './_brain.js';
import { marketMetrics } from './_metrics.js';
import { GOV, current, history, enqueueMemo, publicConfig, choicesOf, CHOICE_WORD, CHOICES, GROUPS, groupedChoices } from './_gov.js';
import { addSelfNote, dropSelfNote, selfNotesText, lc } from './_selfnotes.js';
import { AIRDROP } from './_airdrop.js';

const DAY = 86400_000;
const num = (k, d) => { const v = Number(process.env[k]); return Number.isFinite(v) && process.env[k] !== '' ? v : d; };

export const APP = {
  enabled: (process.env.PODE_APPRENTICE || 'on').toLowerCase() !== 'off',
  model: process.env.PODE_APPRENTICE_MODEL || 'claude-sonnet-5-5',
  scoreAfterDays: num('PODE_APPRENTICE_SCORE_DAYS', 7),
  ideasEveryDays: num('PODE_IDEAS_EVERY_DAYS', 7),
  minHoursLeft: 2, // don't make a call in the last couple of hours of a vote
  admins: String(process.env.PODE_ADMIN_WALLETS || '').split(/[\s,]+/).filter(Boolean),
};
export const appActive = () => APP.enabled && hasRedis && !!process.env.ANTHROPIC_API_KEY;
export const isAdmin = (wallet) => !!wallet && APP.admins.includes(wallet);

const K = {
  call: (id) => `pode:app:call:${id}`,
  calls: 'pode:app:calls', // list of round ids, newest first
  lessons: 'pode:app:lessons', // approved lessons (json list, newest first)
  ideas: 'pode:app:ideas', // approved ideas
  feedback: 'pode:app:feedback', // admin notes on rejected ideas/lessons
  queue: 'pode:app:queue', // hash id -> pending item
  ideasAt: 'pode:app:ideasAt',
  busy: 'pode:app:busy',
};
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const DIRS = ['up', 'down', 'flat'];
const FORECAST = { holders: 'holder count', top10Pct: 'top-10 wallets\' share of supply', medianHold: 'median hold time of 1M+ holders' };

/** pull the first {...} JSON object out of a model reply */
export function extractJson(text) {
  const s = String(text || '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  return parse(s.slice(a, b + 1));
}
const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/* ------------------------------------------------------------ what pode knows */

function metricsLine(m) {
  if (!m) return 'market numbers unavailable right now.';
  const f = (v, d = 0) => (v == null ? 'n/a' : Number(v).toLocaleString('en-US', { maximumFractionDigits: d }));
  return [
    `market cap $${f(m.marketCapUsd)}`, `liquidity $${f(m.liquidityUsd)}`, `24h volume $${f(m.volume24hUsd)}`,
    `24h buys/sells ${f(m.buys24h)}/${f(m.sells24h)}`, `holders ${f(m.holders)}`, `holders with 1M+ ${f(m.bigHolders)}`,
    `top-10 share ${f(m.top10Pct, 2)}%`, `median hold (1M+) ${m.hold ? f(m.hold.medianDays, 1) + ' days' : 'n/a'}`,
    m.sinceYesterday?.holders != null ? `holders since yesterday ${m.sinceYesterday.holders >= 0 ? '+' : ''}${m.sinceYesterday.holders}` : null,
  ].filter(Boolean).join(', ');
}

/** a plain description of the whole system, so his developer ideas are concrete */
export function systemBrief() {
  const c = publicConfig();
  const W = { burn: 'burn (pode he holds)', buyburn: 'buyback & burn (SOL buys pode, then burns it)', drip: 'airdrop / drip (paid daily)', lock: 'lock', bounty: 'bounty for /b/ posts', airdrop: 'airdrop', lp: 'liquidity', keep: 'keep', beanback: 'bean back', mainpool: 'deepen the pool', buykeep: 'buyback & keep', podepick: "pode's pick" };
  const ballot = (c.ballot || []).map((k) => W[k] || k).join(', ');
  return `HOW pode'S SYSTEM WORKS (current settings, as of 2026-12-21)
- pode is a Solana Token-2022 memecoin (pump.fun). pode has a public wallet holding pode and some SOL for fees. [pode industries] is the organization behind pode and podechan.
- THE BOARD (podechan.org): a 4chan / futaba style anonymous imageboard (/b/). only images are moderated (pode checks them; people can report an image); words are never taken down. no links (one warning, then a ban). threads that fall off go to a read-only archive (/archive). anyone can mark a post [worthy?]; the most-voted are ranked for the keeper.
- ON CHAIN POSTS: a poster can ask for a fingerprint (sha256 of the post) or fingerprint + thumbnail (128px webp written in memo chunks, only 3 days after posting and only if never reported). the keeper approves each and signs the batches himself from pode's wallet; the private key is never on the server. this is a second archive no server can lose.
- pode's room (web, 3D): visitors chat with pode (an AI character with memory), drop "beans" (fed from wallet apps by QR, no connection), check airdrop eligibility by pasted address, and vote from wallet apps by QR memo (no connection). other pages: the podemap (pode's road from apprentice to independent steward) and pode paint.
- COUNCIL: a round every ${c.everyLabel || c.everyDays + ' days'}, each vote ${c.voteHours}h. no new round opens while the next one is on hold. pot: ${c.pot === 'abovefloor' ? `everything pode holds above his floor (${c.keepPctSupply}% of supply), counted at close, plus SOL above a ${c.solReserve} SOL reserve for buybacks` : `${c.roundPct}% of pode's pode`}. testing rounds let any holder vote; normal rounds need ${Number(c.minVote).toLocaleString('en-US')}+ pode at the snapshot. votes weighted by tokens; site poll ${Math.round((c.pollShare || 0.25) * 100)}% of the result (never counts toward quorum); quorum ${c.quorumPct}% of snapshot weight; up to ${c.maxVoteChanges} vote changes. ballot now: ${ballot}. "burn" and "buyback & burn" are ONE option on the ballot ("buyback and/or burn"): their votes add up, and if it wins each part that got votes happens. three main options plus one swappable slot, kept short on purpose. voters no longer type amounts or dates: the winning choice uses the whole pot (an amount typed into a memo by hand is still averaged by weight, capped at the pot), and a lock lasts the default days. lock: on Jupiter Lock, middle unlock date by vote weight (default ${c.lockDays} days). bounty: a contest thread on /b/; worthy votes + holder votes rank entries; ranking frozen at close; the keeper approves each paid place in order; prize wallets are private; unfilled places go back to the pot. every open, vote and close is an on-chain memo signed by pode.
- WHY THE COUNCIL RUNS FAST NOW: to stress-test the system, to train pode on every round (his sealed call and vote prediction are scored by code), and to learn which features holders care about most. after the christmas unlock it returns to slower rounds.
- TRADING TRAINING (pretend money, never real trades): practice desk on $pode (trader + market-maker books), ecosystem desk (daily market read; majors book vs holding SOL, memes book vs an equal-weight basket), and the scout book (as of 2026-12-21): every 4 hours code screens trending/new solana pairs ($25k+ liquidity, $100k-$25M mcap, 300+ traders both ways, 3h+ old, no mint/freeze authority) and pode picks up to 6 coins at 12% each, paying fees + price impact; dead coins count as zero; benchmark holding SOL. scout coin names are keeper-only and never mentioned publicly. weekly lessons need the keeper's approval.
- AIRDROP sizing: market-cap tiers set dollars per wallet (${JSON.stringify(AIRDROP.payTiers)}); below the lowest tier no airdrop can pay. Hold-time multiplier from ${c.minDays} days (x1) up to x${c.maxMult} at ${c.fullDays} days; holding-size bands ${JSON.stringify(AIRDROP.sizeBands)}. Minimum hold ${Number(AIRDROP.minHold).toLocaleString('en-US')} pode. Claims stay open ${c.claimDays} days.
- SAFETY: the AI never chooses amounts or recipients; fixed code (and the keeper's approval) does. Spending mode is "${c.spendMode}" (dryrun = nothing is actually sent yet). Market data from DexScreener; holder stats from chain. Never mention payouts, test modes or the keeper in anything public.
- Stack: Vite + three.js front end, Vercel serverless API, Upstash Redis, a cron every 10 minutes.`;
}

async function pastCallsText(n = 6) {
  const ids = (await redis(['LRANGE', K.calls, 0, n - 1])) || [];
  const calls = (await Promise.all(ids.map((id) => redis(['GET', K.call(id)])))).map(parse).filter((c) => c?.revealed);
  if (!calls.length) return 'no past calls yet. this is early in your apprenticeship.';
  const sh = (o) => Object.entries(o || {}).filter(([, v]) => Number(v) > 0).map(([k, v]) => `${CHOICE_WORD[k] || k} ${v}%`).join(' / ') || 'no votes';
  return calls.map((c) => {
    const p = c.prediction, a = c.actual, s = c.score?.prediction;
    const guess = p ? `; you predicted holders would pick ${p.winner} (${sh(p.shares)}, turnout ${p.turnoutPct}%), actually ${a?.winner || 'none'} (${sh(a?.shares)}${a?.turnoutPct != null ? `, turnout ${a.turnoutPct}%` : ''})${s ? `: winner ${s.winnerRight ? 'right' : 'wrong'}${s.shareMiss != null ? `, shares off by ${s.shareMiss} pts on average` : ''}${s.turnoutMiss != null ? `, turnout off by ${s.turnoutMiss} pts` : ''}` : ''}` : '';
    return `${c.round}: you called ${c.call} (${c.confidence}%); holders chose ${c.result || 'nothing (' + (c.why || 'no result') + ')'}${guess}${c.score?.forecast ? `; forecasts right ${c.score.forecast.right}/${c.score.forecast.of}` : ''}`;
  }).join('\n');
}

/* ------------------------------------------------------------ trust levels
 * how much of the pot "pode's pick" may move. earned only from his scored record (his vote predictions and his
 * 7-day forecasts, checked by code against what really happened), over his last 8 revealed rounds. it goes down
 * as easily as it goes up. the model never sets it.
 */
export const TRUST = [
  { level: 0, name: 'new', pct: 10, rounds: 0, acc: 0 },
  { level: 1, name: 'learning', pct: 25, rounds: 3, acc: 0.5 },
  { level: 2, name: 'steady', pct: 50, rounds: 5, acc: 0.65 },
  { level: 3, name: 'trusted', pct: 100, rounds: 8, acc: 0.8 },
];

/** one round's accuracy, 0..1: the predicted winner, shares within 10 pts, turnout within 10 pts, each forecast */
export function roundAccuracy(c) {
  const p = c?.score?.prediction, f = c?.score?.forecast;
  const checks = [];
  if (p) {
    checks.push(p.winnerRight ? 1 : 0);
    if (p.shareMiss != null) checks.push(p.shareMiss <= 10 ? 1 : 0);
    if (p.turnoutMiss != null) checks.push(p.turnoutMiss <= 10 ? 1 : 0);
  }
  if (f?.of) checks.push(f.right / f.of);
  return checks.length ? checks.reduce((a, b) => a + b, 0) / checks.length : null;
}

/** the level his record earns (pure, so it's easy to check) */
export function trustFrom(calls) {
  const scored = calls.map(roundAccuracy).filter((x) => x != null).slice(0, 8);
  const acc = scored.length ? scored.reduce((a, b) => a + b, 0) / scored.length : 0;
  let t = TRUST[0];
  for (const lv of TRUST) if (scored.length >= lv.rounds && acc >= lv.acc) t = lv;
  const next = TRUST[t.level + 1] || null;
  return { level: t.level, name: t.name, pct: t.pct, rounds: scored.length, accuracy: Math.round(acc * 1000) / 10,
    next: next ? { level: next.level, name: next.name, pct: next.pct, needRounds: next.rounds, needAccuracy: next.acc * 100 } : null };
}

export async function trustLevel(n = 12) {
  const ids = (await redis(['LRANGE', K.calls, 0, n - 1])) || [];
  const calls = (await Promise.all(ids.map((id) => redis(['GET', K.call(id)])))).map(parse).filter((c) => c?.revealed);
  return trustFrom(calls);
}

/** pode's track record, worked out by code from every revealed call: what he tends to get right and wrong */
export async function trackRecord(n = 20) {
  const ids = (await redis(['LRANGE', K.calls, 0, n - 1])) || [];
  const calls = (await Promise.all(ids.map((id) => redis(['GET', K.call(id)])))).map(parse).filter((c) => c?.revealed);
  if (!calls.length) return { calls: 0, text: 'no record yet.' };
  const judged = calls.filter((c) => c.score?.matched != null);
  const matched = judged.filter((c) => c.score.matched).length;
  const preds = calls.filter((c) => c.score?.prediction);
  const winnersRight = preds.filter((c) => c.score.prediction.winnerRight).length;
  const misses = preds.map((c) => c.score.prediction.shareMiss).filter((x) => x != null);
  const bias = preds.filter((c) => c.prediction?.turnoutPct != null && c.actual?.turnoutPct != null).map((c) => c.prediction.turnoutPct - c.actual.turnoutPct);
  const avg = (a) => (a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : null);
  const conf = avg(calls.map((c) => Number(c.confidence) || 0));
  const parts = [
    `${calls.length} calls revealed.`,
    judged.length ? `your own pick matched the holders ${matched} of ${judged.length} times${conf != null ? ` (your average confidence: ${conf}%)` : ''}.` : 'none of your picks could be judged yet (no round had a winner).',
    preds.length ? `your vote predictions got the winner right ${winnersRight} of ${preds.length} times${avg(misses) != null ? `, and were off by ${avg(misses)} pts per option on average` : ''}.` : '',
    bias.length ? `you ${avg(bias) > 0 ? 'overestimate' : 'underestimate'} turnout by ${Math.abs(avg(bias))} pts on average.` : '',
  ].filter(Boolean);
  return { calls: calls.length, matched, judged: judged.length, winnersRight, predictions: preds.length, shareMiss: avg(misses), turnoutBias: avg(bias), text: parts.join(' ') };
}

async function lessonsText() {
  const l = ((await redis(['LRANGE', K.lessons, 0, 14])) || []).map(parse).filter(Boolean);
  const approved = l.length ? l.map((x) => `- ${x.text}`).join('\n') : '(none approved yet)';
  return `${approved}\nNotes you wrote yourself from your own results (use them, but trust them less than the approved lessons above):\n${await selfNotesText()}`;
}

async function feedbackText() {
  const f = ((await redis(['LRANGE', K.feedback, 0, 9])) || []).map(parse).filter(Boolean);
  return f.length ? f.map((x) => `- on "${x.title}": ${x.note || 'rejected, no note'}`).join('\n') : '(none yet)';
}

const VOICE = 'You are pode, an apprentice steward of the pode token, practicing governance so you can earn more responsibility later. Be concrete and evidence-based. Never predict or discuss price, never give financial advice, never suggest anything deceptive, manipulative, or that would mislead holders. Keep pode\'s calm, dry voice, but clarity comes first. Always write your own name and your token as "pode" (and $pode), lowercase, even at the start of a sentence.';

/* ------------------------------------------------------------ the vote prediction
 * besides his own call (what he thinks is best), pode guesses how holders will actually vote:
 * the winner (or no result), each option's share of the vote, and turnout. it's sealed with the call
 * and scored against the real tally when voting closes.
 */
const OPTS3 = ['airdrop', 'burn', 'lock']; // the options before liquidity was added (round 1)
const ALL_OPTS = ['airdrop', 'burn', 'lock', 'lp'];

/** what actually happened in a closed round, in the same shape as a prediction */
export function actualVote(round) {
  const r = round?.result || {};
  const t = r.totals || {};
  // grouped like the ballot: "burn" is the whole "buyback and/or burn" option
  const OPTS = groupedChoices(choicesOf(round));
  const tot = (k) => (GROUPS[k] || [k]).reduce((a, m) => a + (Number(t[m]) || 0), 0);
  const voted = Number(r.voted) || OPTS.reduce((a, k) => a + tot(k), 0);
  const shares = Object.fromEntries(OPTS.map((k) => [k, voted > 0 ? Math.round((tot(k) / voted) * 1000) / 10 : 0]));
  const turnoutPct = round?.totalWeight ? Math.round((voted / round.totalWeight) * 1000) / 10 : null;
  return { winner: r.winner || 'none', why: r.winner ? null : r.why || null, shares, turnoutPct, voters: r.voters ?? null };
}

/** past rounds, as plain lines for the prompt: how holders really voted */
export async function pastVotesText(n = 8) {
  const rounds = (await history(n)).filter((h) => h?.status === 'closed');
  if (!rounds.length) return 'none yet. this is the first round with a full result, so lean on the rules: no quorum is a real possibility in a quiet market.';
  return rounds.map((h) => {
    const a = actualVote(h);
    const poll = h.result?.poll?.voters ? ` site poll (anyone, 25% of the result, ${h.result.poll.voters} votes): ${Object.entries(h.result.poll.counts || {}).map(([k, v]) => `${CHOICE_WORD[k] || k} ${v}`).join(' / ')}.` : '';
    return `${h.id}${h.closedEarly ? ' (closed early)' : ''}: budget ${Math.floor(h.budget || 0).toLocaleString('en-US')} pode, ${h.holders ?? '?'} eligible wallets, ${a.voters ?? 0} voted, turnout ${a.turnoutPct ?? '?'}% of weight (quorum ${h.quorumPct ?? GOV.quorumPct}%). shares ${Object.entries(a.shares).map(([k, v]) => `${CHOICE_WORD[k] || k} ${v}%`).join(' / ')}. result: ${a.winner === 'none' ? `nothing (${a.why || 'no result'})` : a.winner}.${poll}`;
  }).join('\n');
}

export function cleanPrediction(p, OPTS = OPTS3) {
  if (!p || typeof p !== 'object') return null;
  const winner = [...OPTS, 'none'].includes(p.winner) ? p.winner : null;
  if (!winner) return null;
  const raw = Object.fromEntries(OPTS.map((k) => [k, Math.max(0, Number(p.shares?.[k]) || 0)]));
  const sum = OPTS.reduce((a, k) => a + raw[k], 0);
  const shares = Object.fromEntries(OPTS.map((k) => [k, sum > 0 ? Math.round((raw[k] / sum) * 100) : Math.round(100 / OPTS.length)]));
  const turnoutPct = Math.max(0, Math.min(100, Math.round((Number(p.turnoutPct) || 0) * 10) / 10));
  return { winner, shares, turnoutPct, reasoning: clip(p.reasoning, 320) };
}

/** how close the guess was: winner right or wrong, average share miss, turnout miss (in points) */
export function scorePrediction(pred, actual) {
  if (!pred || !actual) return null;
  const OPTS = Object.keys(actual.shares);
  const anyVotes = OPTS.some((k) => actual.shares[k] > 0);
  const shareMiss = anyVotes ? Math.round((OPTS.reduce((a, k) => a + Math.abs((Number(pred.shares?.[k]) || 0) - actual.shares[k]), 0) / OPTS.length) * 10) / 10 : null;
  const turnoutMiss = actual.turnoutPct == null ? null : Math.round(Math.abs(pred.turnoutPct - actual.turnoutPct) * 10) / 10;
  return { winnerRight: pred.winner === actual.winner, shareMiss, turnoutMiss };
}

/* ------------------------------------------------------------ 1. the sealed call */

export async function makeCall(round, now = Date.now(), { ask = askModel, metrics = () => marketMetrics() } = {}) {
  const m = await metrics().catch(() => null);
  const VOTE_OPTS = groupedChoices(choicesOf(round)); // what holders can vote for, as the ballot shows it ("burn" = buyback and/or burn)
  const OPTS = VOTE_OPTS.filter((k) => k !== 'podepick'); // his own call is a real action
  const bar = OPTS.join('|');
  const vbar = VOTE_OPTS.join('|');
  const trust = await trustLevel().catch(() => trustFrom([]));
  const DESC = { lp: 'lp (add the budget as liquidity)', keep: 'keep (nothing moves; the budget rolls into the next round)', beanback: 'beanback (split among wallets that fed pode since the last round)', mainpool: 'mainpool (add to pode\'s main pode/PUMP pool with the matching PUMP)', drip: 'drip (an airdrop paid out daily)', bounty: 'bounty (a /b/ contest; holders vote entries)' };
  const words = OPTS.map((k) => DESC[k] || k).join(', ');
  const system = `${VOICE}\n\n${systemBrief()}`;
  const prompt = `Council round ${round.id} is open. Budget: ${Math.floor(round.budget).toLocaleString('en-US')} pode. ${round.eligible ?? '?'} wallets can vote.
Token health now: ${metricsLine(m)}.

The wider Solana market (context only; your call is about pode's long-term health, not price): ${(await (await import('./_eco.js')).ecoLine().catch(() => '')).slice(0, 900) || 'no ecosystem data yet.'}

Your past calls:
${await pastCallsText()}

Your track record (worked out by code; correct for your own biases):
${(await trackRecord()).text}

Your journal this week:
${(await import('./_diary.js').then((d) => d.journal(7)).catch(() => [])).map((j) => `- ${new Date(j.at).toISOString().slice(0, 10)}: ${String(j.text).slice(0, 220)}`).join('\n') || '(nothing yet)'}

Lessons you've been cleared to use:
${await lessonsText()}

How holders voted in past rounds:
${await pastVotesText()}
${VOTE_OPTS.includes('podepick') ? `Holders can also vote "pode's pick": if that wins, your call below is carried out, at ${trust.pct}% of the pot (your trust level ${trust.level}, "${trust.name}", earned from how accurate your predictions and forecasts have been). So make your call one you'd stand behind if it really happens.\n` : ''}This round: ${round.holders ?? round.eligible ?? '?'} eligible wallets, quorum ${round.quorumPct ?? GOV.quorumPct}% of snapshot weight. If quorum isn't reached, or there's a tie, nothing happens ("none").

Two separate things, and keep them separate:
1. Your own call: what you think is best.
2. Your prediction of what holders will actually do, which may differ from your call. Use the past rounds, how many wallets can vote, how quiet or busy the market is, and what holders tend to want in markets like this.

Make your own call for this round, independent of how holders vote (you can't see the votes). Which option best serves the token's long-term health right now: ${words}? Consider whether an airdrop can even pay at this market cap.
Also forecast, for the 7 days after this round closes, whether each moves up, down or flat: holders, top10Pct, medianHold.

${VOTE_OPTS.includes('burn') && choicesOf(round).includes('buyburn') ? 'note: on this ballot "burn" means just a burn of pode he holds (votes cast for buyback & burn earlier count toward it, and no buyback happens).' : ''}

Reply with JSON only:
{"call":"${bar}","confidence":0-100,"reasoning":"under 500 characters, plain words","forecast":{"holders":"up|down|flat","top10Pct":"up|down|flat","medianHold":"up|down|flat"},
 "prediction":{"winner":"${vbar}|none","shares":{${VOTE_OPTS.map((k) => `"${k}":0-100`).join(',')}},"turnoutPct":0-100,"reasoning":"under 300 characters about holders' behaviour. it will be public: no prices, no market numbers, no sentiment readings"}}`;
  const out = extractJson(await ask({ system, messages: [{ role: 'user', content: prompt }], maxTokens: 900, model: APP.model }));
  if (!out || !OPTS.includes(out.call)) throw new Error('pode\'s call came back unreadable');
  const forecast = {};
  for (const k of Object.keys(FORECAST)) forecast[k] = DIRS.includes(out.forecast?.[k]) ? out.forecast[k] : 'flat';
  const salt = crypto.randomBytes(16).toString('hex');
  const prediction = cleanPrediction(out.prediction, VOTE_OPTS);
  const sealed = JSON.stringify({ round: round.id, call: out.call, confidence: Math.max(0, Math.min(100, Math.round(Number(out.confidence) || 0))), reasoning: clip(out.reasoning, 600), forecast, prediction, salt });
  const hash = sha(sealed);
  const rec = { round: round.id, n: round.n, madeAt: now, hash, sealed, metricsAt: m ? { holders: m.holders, top10Pct: m.top10Pct, medianHold: m.hold?.medianDays ?? null, at: m.at } : null, revealed: false };
  const ok = await redis(['SET', K.call(round.id), JSON.stringify(rec), 'NX']);
  if (ok !== 'OK') return parse(await redis(['GET', K.call(round.id)]));
  await redis(['LPUSH', K.calls, round.id]);
  await enqueueMemo({ kind: 'callseal', round: round.id, text: `apprentice call for council ${round.id} sealed. sha256 ${hash}. practice only: it does not affect the vote. revealed when voting closes.` });
  return rec;
}

/* ------------------------------------------------------------ 2. reveal + scoring */

export async function revealCall(round) {
  const rec = parse(await redis(['GET', K.call(round.id)]));
  if (!rec || rec.revealed) return rec;
  const s = JSON.parse(rec.sealed);
  const winner = round.result?.winner || null;
  const out = {
    ...rec, revealed: true, revealedAt: round.closedAt || Date.now(), closedAt: round.closedAt || Date.now(),
    call: s.call, confidence: s.confidence, reasoning: s.reasoning, forecast: s.forecast,
    result: winner, why: winner ? null : round.result?.why || null,
    prediction: s.prediction || null, actual: actualVote(round),
    score: { matched: winner ? s.call === winner : null },
  };
  if (out.prediction) out.score.prediction = scorePrediction(out.prediction, out.actual);
  await redis(['SET', K.call(round.id), JSON.stringify(out)]);
  const pr = out.prediction;
  const guess = pr ? ` predicted the vote: ${pr.winner} (a ${pr.shares.airdrop} / b ${pr.shares.burn} / l ${pr.shares.lock}, turnout ${pr.turnoutPct}%)${out.score.prediction.winnerRight ? ', right' : ', wrong'}.` : '';
  await enqueueMemo({ kind: 'callreveal', round: round.id, text: `apprentice call for council ${round.id}: ${s.call} (${s.confidence}% sure).${guess} holders chose ${winner || `nothing (${round.result?.why || 'no result'})`}. check: sha256 of the sealed text in /api/gov?record=${round.id} = ${rec.hash}.` });
  return out;
}

/** which way did a number move, with a dead zone so noise counts as flat */
export function direction(key, before, after) {
  if (before == null || after == null) return null;
  const d = after - before;
  const band = key === 'holders' ? Math.max(1, Math.abs(before) * 0.02) : key === 'top10Pct' ? 0.5 : Math.max(0.5, Math.abs(before) * 0.05);
  return d > band ? 'up' : d < -band ? 'down' : 'flat';
}

export async function scoreForecast(rec, now = Date.now(), { metrics = () => marketMetrics({ fresh: true }) } = {}) {
  const m = await metrics();
  const after = { holders: m?.holders ?? null, top10Pct: m?.top10Pct ?? null, medianHold: m?.hold?.medianDays ?? null, at: now };
  const items = {};
  let right = 0;
  let of = 0;
  for (const k of Object.keys(FORECAST)) {
    const actual = direction(k, rec.metricsAt?.[k], after[k]);
    items[k] = { said: rec.forecast?.[k], actual };
    if (actual) { of += 1; if (actual === rec.forecast?.[k]) right += 1; }
  }
  const out = { ...rec, metricsAfter: after, score: { ...rec.score, forecast: { right, of, items, at: now } } };
  await redis(['SET', K.call(rec.round), JSON.stringify(out)]);
  return out;
}

/* ------------------------------------------------------------ 3. lessons + 4. ideas (into the admin queue) */

async function queueItem(item) {
  const id = `${item.kind}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  await redis(['HSET', K.queue, id, JSON.stringify({ ...item, id, at: Date.now() })]);
  return id;
}

export async function reflect(rec, { ask = askModel } = {}) {
  const f = rec.score?.forecast;
  const prompt = `Round ${rec.round}. You called ${rec.call} (${rec.confidence}% sure) because: "${rec.reasoning}".
Holders chose: ${rec.result || 'nothing (' + (rec.why || 'no result') + ')'}.
${rec.prediction ? `You predicted holders would pick ${rec.prediction.winner} (${Object.entries(rec.prediction.shares || {}).map(([k, v]) => `${k} ${v}`).join(' / ')}, turnout ${rec.prediction.turnoutPct}%) because "${rec.prediction.reasoning}". Actual: ${rec.actual?.winner} (${Object.entries(rec.actual?.shares || {}).map(([k, v]) => `${k} ${v}`).join(' / ')}, turnout ${rec.actual?.turnoutPct ?? 'n/a'}%).` : ''}
Your track record so far: ${(await trackRecord()).text}
Your 7-day forecasts vs what happened: ${Object.entries(f?.items || {}).map(([k, v]) => `${FORECAST[k]} said ${v.said}, actual ${v.actual ?? 'unknown'}`).join('; ')}.
Numbers then: ${JSON.stringify(rec.metricsAt)}; numbers now: ${JSON.stringify(rec.metricsAfter)}.
Lessons you already have:
${await lessonsText()}

Write ONE short, reusable lesson (under 220 characters) that would make your next call or forecast better. Don't repeat an existing lesson. If there's nothing worth learning, say so.
Reply with JSON only: {"lesson":"..."} or {"lesson":null}`;
  const out = extractJson(await ask({ system: VOICE, messages: [{ role: 'user', content: prompt }], maxTokens: 400, model: APP.model }));
  const text = clip(out?.lesson, 240);
  if (!text) return null;
  const id = await queueItem({ kind: 'lesson', round: rec.round, text });
  await addSelfNote({ id, text, round: rec.round }); // used from his next decision on; the keeper can approve or drop it
  return id;
}

export async function proposeIdeas(now = Date.now(), { ask = askModel, metrics = () => marketMetrics() } = {}) {
  const m = await metrics().catch(() => null);
  const approved = ((await redis(['LRANGE', K.ideas, 0, 19])) || []).map(parse).filter(Boolean);
  const pending = Object.values(await queueAll()).filter((x) => x.kind === 'idea');
  const recent = (await history(5)).map((r) => `${r.id}: ${r.result?.winner || 'no result (' + (r.result?.why || '?') + ')'}, ${r.result?.voters ?? 0} voters`).join('; ') || 'none closed yet';
  const prompt = `Token health now: ${metricsLine(m)}.
Recent council rounds: ${recent}.
Your call record:
${await pastCallsText()}
Ideas already approved (don't repeat): ${approved.map((i) => i.title).join('; ') || 'none'}.
Ideas waiting for review (don't repeat): ${pending.map((i) => i.title).join('; ') || 'none'}.
Feedback on your past ideas (learn from it):
${await feedbackText()}

Act as pode the apprentice developer. Propose up to 3 concrete improvements or strategies for the token's long-term sustainability: governance rules, holder incentives, the room's features, fairness, transparency, or safety. Ground each in the numbers or the settings above. Prefer small changes that can be tested and measured. Nothing about price, hype, paid promotion, or anything misleading.

Reply with JSON only:
{"ideas":[{"title":"under 70 chars","area":"governance|feature|sustainability|safety|transparency","problem":"what's wrong, with evidence (under 300 chars)","proposal":"the change (under 400 chars)","tradeoff":"risks or costs (under 200 chars)","measure":"how we'd know it worked (under 200 chars)"}]}`;
  const out = extractJson(await ask({ system: `${VOICE}\n\n${systemBrief()}`, messages: [{ role: 'user', content: prompt }], maxTokens: 1800, model: APP.model }));
  const areas = ['governance', 'feature', 'sustainability', 'safety', 'transparency'];
  const ideas = (Array.isArray(out?.ideas) ? out.ideas : []).slice(0, 3).map((i) => ({
    kind: 'idea', title: clip(i.title, 80), area: areas.includes(i.area) ? i.area : 'sustainability',
    problem: clip(i.problem, 320), proposal: clip(i.proposal, 420), tradeoff: clip(i.tradeoff, 220), measure: clip(i.measure, 220),
  })).filter((i) => i.title && i.proposal);
  for (const i of ideas) await queueItem(i);
  await redis(['SET', K.ideasAt, String(now)]);
  return ideas;
}

async function queueAll() {
  const flat = (await redis(['HGETALL', K.queue])) || [];
  const o = {};
  for (let i = 0; i < flat.length; i += 2) o[flat[i]] = parse(flat[i + 1]);
  return o;
}

/** admin: approve or reject a queued lesson or idea. a rejection note becomes feedback pode learns from */
export async function review(id, action, note = '') {
  const item = parse(await redis(['HGET', K.queue, String(id)]));
  if (!item) return { ok: false, reason: 'nothing waiting with that id' };
  if (!['approve', 'reject'].includes(action)) return { ok: false, reason: 'approve or reject' };
  await redis(['HDEL', K.queue, item.id]);
  if (item.kind === 'lesson') await dropSelfNote(item.id, item.role || null);
  const done = { ...item, reviewedAt: Date.now(), note: clip(note, 300) || null };
  if (action === 'approve') {
    // practice-desk lessons (trader / market maker / developer) only feed that role
    const key = item.kind === 'lesson' && item.role ? `pode:practice:lessons:${item.role}` : item.kind === 'lesson' ? K.lessons : K.ideas;
    await redis(['LPUSH', key, JSON.stringify(done)]);
    await redis(['LTRIM', key, 0, item.kind === 'lesson' ? (item.role ? 9 : 14) : 49]);
  } else {
    await redis(['LPUSH', K.feedback, JSON.stringify({ title: item.title || item.text, kind: item.kind, note: done.note })]);
    await redis(['LTRIM', K.feedback, 0, 29]);
  }
  return { ok: true, id: item.id, action };
}

/** admin: retire an approved lesson */
export async function dropLesson(text) {
  const all = (await redis(['LRANGE', K.lessons, 0, -1])) || [];
  const hit = all.find((s) => parse(s)?.text === text);
  if (!hit) return { ok: false };
  await redis(['LREM', K.lessons, 1, hit]);
  return { ok: true };
}

/* ------------------------------------------------------------ the clock */

/**
 * move the apprenticeship along. safe to call often; one runner at a time.
 * `light` (page loads): only reveal calls for closed rounds, no model calls.
 */
export async function runApprentice(now = Date.now(), deps = {}, { light = false } = {}) {
  if (!appActive()) return { active: false };
  const got = await redis(['SET', K.busy, String(now), 'NX', 'EX', 180]);
  if (got !== 'OK') return { busy: true };
  const out = {};
  try {
    const round = await current();
    // no call late in a vote: the last couple of hours, or the last 40% of a short (testing) round, whichever is less.
    // a fixed 2h cutoff meant 2h test rounds never got a call at all
    const span = round?.openedAt && round?.endsAt ? round.endsAt - round.openedAt : Infinity;
    const needLeft = Math.min(APP.minHoursLeft * 3600_000, span * 0.4);
    if (!light && round?.status === 'voting' && round.endsAt - now > needLeft && !(await redis(['EXISTS', K.call(round.id)]))) {
      try { out.call = (await makeCall(round, now, deps)).hash; } catch (e) { out.callError = e.message; }
    }
    // reveal any call whose round has closed
    const past = await history(5);
    for (const r of [round, ...past].filter((x) => x?.status === 'closed')) {
      const rec = parse(await redis(['GET', K.call(r.id)]));
      if (rec && !rec.revealed) { await revealCall(r); out.revealed = r.id; }
    }
    // a round that was cancelled (a test restart) never closes: once it's neither open nor in the history, its call is revealed
    const known = new Set([round?.id, ...past.map((h) => h.id)].filter(Boolean));
    for (const id of ((await redis(['LRANGE', K.calls, 0, 9])) || [])) {
      if (known.has(id)) continue;
      const rec = parse(await redis(['GET', K.call(id)]));
      if (rec && !rec.revealed) {
        await revealCall({ id, n: Number(String(id).slice(1)) || null, status: 'cancelled', closedAt: now, choices: rec.choices || CHOICES, result: { winner: null, why: 'cancelled: restarted for testing' } });
        out.revealed = id;
      }
    }
    // his council duties: announce, explain, propose the next ballot, pick a contest theme (one per run)
    try {
      const d = await (await import('./_duties.js')).runDuties(deps);
      if (Object.keys(d).length) out.duty = d;
    } catch (e) { out.dutyError = e.message; }
    if (light) return out;
    // score forecasts that are due, then reflect
    const ids = (await redis(['LRANGE', K.calls, 0, 9])) || [];
    for (const id of ids) {
      const rec = parse(await redis(['GET', K.call(id)]));
      if (rec?.revealed && !rec.score?.forecast && now - rec.closedAt >= APP.scoreAfterDays * DAY) {
        try {
          const scored = await scoreForecast(rec, now, deps);
          out.scored = id;
          out.lesson = await reflect(scored, deps);
        } catch (e) { out.scoreError = e.message; }
        break; // one per run is plenty
      }
    }
    // at most one big model job per run (the daily job has a time limit): ideas wait a day if a call or lesson was just made
    const last = Number(await redis(['GET', K.ideasAt])) || 0;
    if (!out.call && !out.scored && now - last >= APP.ideasEveryDays * DAY) {
      try { out.ideas = (await proposeIdeas(now, deps)).length; } catch (e) { out.ideasError = e.message; }
    }
  } finally {
    await redis(['DEL', K.busy]);
  }
  return out;
}

/* ------------------------------------------------------------ what the room shows */

function publicCall(rec, sealMemo, revealMemo) {
  if (!rec) return null;
  const base = { round: rec.round, hash: rec.hash, madeAt: rec.madeAt, memos: { sealed: sealMemo || null, revealed: revealMemo || null } };
  if (!rec.revealed) return { ...base, sealed: true };
  return { ...base, sealed: false, sealedText: rec.sealed, call: rec.call, confidence: rec.confidence, reasoning: lc(rec.reasoning), forecast: rec.forecast, prediction: rec.prediction ? { ...rec.prediction, reasoning: lc(rec.prediction.reasoning) } : null, actual: rec.actual || null, result: rec.result, why: rec.why, score: rec.score };
}

export async function apprenticePublic({ admin = false } = {}) {
  if (!appActive()) return { active: false };
  const ids = (await redis(['LRANGE', K.calls, 0, 9])) || [];
  const recs = (await Promise.all(ids.map((id) => redis(['GET', K.call(id)])))).map(parse).filter(Boolean);
  const memo = async (id, kind) => redis(['GET', `pode:gov:memo:${id}:${kind}`]);
  const calls = await Promise.all(recs.slice(0, 5).map(async (r) => publicCall(r, await memo(r.round, 'callseal'), await memo(r.round, 'callreveal'))));
  const revealed = recs.filter((r) => r.revealed);
  const judged = revealed.filter((r) => r.score?.matched != null);
  const fc = revealed.filter((r) => r.score?.forecast);
  const pd = revealed.filter((r) => r.score?.prediction);
  const out = {
    active: true,
    calls,
    scorecard: {
      calls: revealed.length,
      matched: judged.filter((r) => r.score.matched).length,
      judged: judged.length,
      forecastsRight: fc.reduce((s, r) => s + r.score.forecast.right, 0),
      forecasts: fc.reduce((s, r) => s + r.score.forecast.of, 0),
      predictionsRight: pd.filter((r) => r.score.prediction.winnerRight).length,
      predictions: pd.length,
    },
    trust: trustFrom(revealed),
    lessons: ((await redis(['LRANGE', K.lessons, 0, 14])) || []).map(parse).filter(Boolean).map((l) => ({ text: lc(l.text), round: l.round || null, at: l.at || null, reviewedAt: l.reviewedAt || null })),
    ideas: ((await redis(['LRANGE', K.ideas, 0, 9])) || []).map(parse).filter(Boolean).map(({ id, kind, ...i }) => Object.fromEntries(Object.entries(i).map(([k, v]) => [k, lc(v)]))),
  };
  if (admin) out.queue = Object.values(await queueAll()).filter(Boolean).sort((a, b) => a.at - b.at);
  return out;
}

/** a short line for pode's chat context. never reveals a sealed call */
export async function apprenticeLine() {
  if (!appActive()) return '';
  const p = await apprenticePublic().catch(() => null);
  if (!p?.active) return '';
  const c = p.calls[0];
  const s = p.scorecard;
  const parts = ['you are an apprentice: you make a practice call each council round (sealed until voting closes, it changes nothing) and propose ideas for the token\'s long-term health that your admin reviews.'];
  if (c?.sealed) parts.push(`your call and your prediction of the vote for ${c.round} are sealed. never say or hint which way you called, or how you think holders will vote, before they're revealed.`);
  else if (c) parts.push(`your last revealed call (${c.round}): ${c.call}; holders chose ${c.result || 'nothing'}.`);
  if (s.calls) parts.push(`record: matched holders ${s.matched}/${s.judged}, forecasts right ${s.forecastsRight}/${s.forecasts}.`);
  if (p.ideas.length) parts.push(`approved ideas of yours: ${p.ideas.slice(0, 3).map((i) => i.title).join('; ')}.`);
  return parts.join(' ');
}
