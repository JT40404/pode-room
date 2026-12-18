// Pode's apprenticeship. He practices governance and development without controlling anything.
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
import { GOV, current, history, enqueueMemo, publicConfig, choicesOf, CHOICE_WORD } from './_gov.js';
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
  return `HOW PODE'S SYSTEM WORKS (current settings)
- PODE is a Solana Token-2022 memecoin (pump.fun). pode has a public wallet holding PODE and some SOL for fees.
- pode's room (web, 3D): visitors chat with pode (an AI character with memory), drop "beans", connect wallets (phantom, solflare, jupiter, backpack, metamask), check airdrop eligibility, vote, and can launch new pump.fun coins PAIRED to PODE from pode's laptop, with creator fees going 100% to pode, 50/50 pode/launcher (locked config), or 100% to PODE holders.
- COUNCIL: every ${c.everyDays} days a round opens with ${c.roundPct}% of pode's PODE as the budget. Wallets holding ${Number(c.minVote).toLocaleString('en-US')}+ PODE at the snapshot vote, weighted by tokens. Vote lasts ${c.voteHours}h, quorum ${c.quorumPct}% of snapshot weight, up to ${c.maxVoteChanges} vote changes. Options: AIRDROP (budget paid to eligible holders), BURN (budget destroyed), LOCK (budget locked ${c.lockDays} days ${c.lockVenue === 'lean' ? 'on Lean AMM' : 'via Jupiter Lock'})${c.lp ? ', LP (budget added as liquidity on Lean AMM, pode earns the pool\'s trading fees; round 1 had no LP option)' : ''}. Every open, vote (with the voter's own signature) and close is an on-chain memo signed by pode.
- AIRDROP sizing: market-cap tiers set dollars per wallet (${JSON.stringify(AIRDROP.payTiers)}); below the lowest tier no airdrop can pay. Hold-time multiplier from ${c.minDays} days (x1) up to x${c.maxMult} at ${c.fullDays} days; holding-size bands ${JSON.stringify(AIRDROP.sizeBands)}. Minimum hold ${Number(AIRDROP.minHold).toLocaleString('en-US')} PODE. Claims stay open ${c.claimDays} days.
- SAFETY: the AI never chooses amounts or recipients; fixed code does. Spending mode is "${c.spendMode}" (dryrun = nothing is actually sent yet). Market data from DexScreener; holder stats from chain.
- Stack: Vite + three.js front end, Vercel serverless API, Upstash Redis, daily cron.`;
}

async function pastCallsText(n = 6) {
  const ids = (await redis(['LRANGE', K.calls, 0, n - 1])) || [];
  const calls = (await Promise.all(ids.map((id) => redis(['GET', K.call(id)])))).map(parse).filter((c) => c?.revealed);
  if (!calls.length) return 'no past calls yet. this is early in your apprenticeship.';
  return calls.map((c) => `${c.round}: you called ${c.call} (${c.confidence}%); holders chose ${c.result || 'nothing (' + (c.why || 'no result') + ')'}${c.score?.forecast ? `; forecasts right ${c.score.forecast.right}/${c.score.forecast.of}` : ''}`).join('\n');
}

async function lessonsText() {
  const l = ((await redis(['LRANGE', K.lessons, 0, 14])) || []).map(parse).filter(Boolean);
  return l.length ? l.map((x) => `- ${x.text}`).join('\n') : '(none approved yet)';
}

async function feedbackText() {
  const f = ((await redis(['LRANGE', K.feedback, 0, 9])) || []).map(parse).filter(Boolean);
  return f.length ? f.map((x) => `- on "${x.title}": ${x.note || 'rejected, no note'}`).join('\n') : '(none yet)';
}

const VOICE = 'You are pode, an apprentice steward of the PODE token, practicing governance so you can earn more responsibility later. Be concrete and evidence-based. Never predict or discuss price, never give financial advice, never suggest anything deceptive, manipulative, or that would mislead holders. Keep pode\'s calm, dry voice, but clarity comes first.';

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
  const OPTS = choicesOf(round);
  const voted = Number(r.voted) || OPTS.reduce((a, k) => a + (Number(t[k]) || 0), 0);
  const shares = Object.fromEntries(OPTS.map((k) => [k, voted > 0 ? Math.round(((Number(t[k]) || 0) / voted) * 1000) / 10 : 0]));
  const turnoutPct = round?.totalWeight ? Math.round((voted / round.totalWeight) * 1000) / 10 : null;
  return { winner: r.winner || 'none', why: r.winner ? null : r.why || null, shares, turnoutPct, voters: r.voters ?? null };
}

/** past rounds, as plain lines for the prompt: how holders really voted */
export async function pastVotesText(n = 8) {
  const rounds = (await history(n)).filter((h) => h?.status === 'closed');
  if (!rounds.length) return 'none yet. this is the first round with a full result, so lean on the rules: no quorum is a real possibility in a quiet market.';
  return rounds.map((h) => {
    const a = actualVote(h);
    return `${h.id}: budget ${Math.floor(h.budget || 0).toLocaleString('en-US')} PODE, ${h.holders ?? '?'} eligible wallets, ${a.voters ?? 0} voted, turnout ${a.turnoutPct ?? '?'}% of weight (quorum ${h.quorumPct ?? GOV.quorumPct}%). shares ${Object.entries(a.shares).map(([k, v]) => `${CHOICE_WORD[k] || k} ${v}%`).join(' / ')}. result: ${a.winner === 'none' ? `nothing (${a.why || 'no result'})` : a.winner}.`;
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
  const OPTS = choicesOf(round);
  const bar = OPTS.join('|');
  const DESC = { lp: 'lp (add the budget as liquidity on Lean AMM)', keep: 'keep (nothing moves; the budget rolls into the next round)', beanback: 'beanback (split among wallets that fed pode since the last round)', mainpool: 'mainpool (add to PODE\'s main pool with matching SOL)', drip: 'drip (an airdrop paid out daily)', bounty: 'bounty (a /b/ contest; holders vote entries)' };
  const words = OPTS.map((k) => DESC[k] || (k === 'lock' && round.lockVenue === 'lean' ? 'lock (locked on Lean AMM for a while)' : k)).join(', ');
  const system = `${VOICE}\n\n${systemBrief()}`;
  const prompt = `Council round ${round.id} is open. Budget: ${Math.floor(round.budget).toLocaleString('en-US')} PODE. ${round.eligible ?? '?'} wallets can vote.
Token health now: ${metricsLine(m)}.

The wider Solana market (context only; your call is about PODE's long-term health, not price): ${(await (await import('./_eco.js')).ecoLine().catch(() => '')).slice(0, 900) || 'no ecosystem data yet.'}

Your past calls:
${await pastCallsText()}

Lessons you've been cleared to use:
${await lessonsText()}

How holders voted in past rounds:
${await pastVotesText()}
This round: ${round.holders ?? round.eligible ?? '?'} eligible wallets, quorum ${round.quorumPct ?? GOV.quorumPct}% of snapshot weight. If quorum isn't reached, or there's a tie, nothing happens ("none").

Two separate things, and keep them separate:
1. Your own call: what you think is best.
2. Your prediction of what holders will actually do, which may differ from your call. Use the past rounds, how many wallets can vote, how quiet or busy the market is, and what holders tend to want in markets like this.

Make your own call for this round, independent of how holders vote (you can't see the votes). Which option best serves the token's long-term health right now: ${words}? Consider whether an airdrop can even pay at this market cap.
Also forecast, for the 7 days after this round closes, whether each moves up, down or flat: holders, top10Pct, medianHold.

Reply with JSON only:
{"call":"${bar}","confidence":0-100,"reasoning":"under 500 characters, plain words","forecast":{"holders":"up|down|flat","top10Pct":"up|down|flat","medianHold":"up|down|flat"},
 "prediction":{"winner":"${bar}|none","shares":{${OPTS.map((k) => `"${k}":0-100`).join(',')}},"turnoutPct":0-100,"reasoning":"under 300 characters about holders' behaviour. it will be public: no prices, no market numbers, no sentiment readings"}}`;
  const out = extractJson(await ask({ system, messages: [{ role: 'user', content: prompt }], maxTokens: 900, model: APP.model }));
  if (!out || !OPTS.includes(out.call)) throw new Error('pode\'s call came back unreadable');
  const forecast = {};
  for (const k of Object.keys(FORECAST)) forecast[k] = DIRS.includes(out.forecast?.[k]) ? out.forecast[k] : 'flat';
  const salt = crypto.randomBytes(16).toString('hex');
  const prediction = cleanPrediction(out.prediction, OPTS);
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
${rec.prediction ? `You predicted holders would pick ${rec.prediction.winner} (shares airdrop ${rec.prediction.shares.airdrop} / burn ${rec.prediction.shares.burn} / lock ${rec.prediction.shares.lock}, turnout ${rec.prediction.turnoutPct}%) because "${rec.prediction.reasoning}". Actual: ${rec.actual?.winner} (airdrop ${rec.actual?.shares?.airdrop} / burn ${rec.actual?.shares?.burn} / lock ${rec.actual?.shares?.lock}, turnout ${rec.actual?.turnoutPct}%).` : ''}
Your 7-day forecasts vs what happened: ${Object.entries(f?.items || {}).map(([k, v]) => `${FORECAST[k]} said ${v.said}, actual ${v.actual ?? 'unknown'}`).join('; ')}.
Numbers then: ${JSON.stringify(rec.metricsAt)}; numbers now: ${JSON.stringify(rec.metricsAfter)}.
Lessons you already have:
${await lessonsText()}

Write ONE short, reusable lesson (under 220 characters) that would make your next call or forecast better. Don't repeat an existing lesson. If there's nothing worth learning, say so.
Reply with JSON only: {"lesson":"..."} or {"lesson":null}`;
  const out = extractJson(await ask({ system: VOICE, messages: [{ role: 'user', content: prompt }], maxTokens: 400, model: APP.model }));
  const text = clip(out?.lesson, 240);
  if (!text) return null;
  return queueItem({ kind: 'lesson', round: rec.round, text });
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
    if (!light && round?.status === 'voting' && round.endsAt - now > APP.minHoursLeft * 3600_000 && !(await redis(['EXISTS', K.call(round.id)]))) {
      try { out.call = (await makeCall(round, now, deps)).hash; } catch (e) { out.callError = e.message; }
    }
    // reveal any call whose round has closed
    for (const r of [round, ...(await history(5))].filter((x) => x?.status === 'closed')) {
      const rec = parse(await redis(['GET', K.call(r.id)]));
      if (rec && !rec.revealed) { await revealCall(r); out.revealed = r.id; }
    }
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
  return { ...base, sealed: false, sealedText: rec.sealed, call: rec.call, confidence: rec.confidence, reasoning: rec.reasoning, forecast: rec.forecast, prediction: rec.prediction || null, actual: rec.actual || null, result: rec.result, why: rec.why, score: rec.score };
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
    lessons: ((await redis(['LRANGE', K.lessons, 0, 14])) || []).map(parse).filter(Boolean).map((l) => ({ text: l.text, round: l.round || null })),
    ideas: ((await redis(['LRANGE', K.ideas, 0, 9])) || []).map(parse).filter(Boolean).map(({ id, kind, ...i }) => i),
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
