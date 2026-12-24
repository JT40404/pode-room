// pode's practice desk: daily retraining for three roles. ALL SIMULATED. No trade is ever sent.
// Private: only the keeper (PODE_ADMIN_WALLETS) sees it. Not public, not in chat.
//
//  TRADER        a paper book that starts at $1,000 cash. Each day pode picks what share of it to hold
//                in pode (0-100%). Rebalancing pays a swap fee plus price impact from the pool's real
//                liquidity. Judged against simply holding pode and against staying in cash.
//  MARKET MAKER  a paper liquidity position in pode's real pool (constant product, like pump's AMM).
//                Each day pode picks what share of $1,000 to keep in the pool. It earns its share of the
//                pool's real daily volume x the LP fee, and suffers impermanent loss as the price moves.
//                Judged against a 50/50 hold (no pool) and against staying fully in the pool.
//  DEVELOPER     weekly: turns an approved idea into an implementation spec, and reviews how his past
//                ideas are holding up against the numbers.
//
// Each week each role writes one lesson; like his council lessons, they wait for the keeper's OK,
// and an approved lesson only feeds that role's future decisions.
import crypto from 'node:crypto';
import { hasRedis, redis } from './_lib.js';
import { askModel } from './_brain.js';
import { getMarket } from './_price.js';
import { marketMetrics } from './_metrics.js';
import { APP, systemBrief, extractJson } from './_apprentice.js';
import { leanSnapshot, leanSummary } from './_lean.js';
import { leanOn } from './_lean.js';
import { checkLeanGit, digestIfNew, leanGitText, leanGitState, recentEvents, latestDigests } from './_leangit.js';
import { ecoLine } from './_eco.js';
import { history as govHistory, publicConfig } from './_gov.js';
import { marketMetrics as mm2 } from './_metrics.js';

const DAY = 86400_000;
const num = (k, d) => { const v = Number(process.env[k]); return Number.isFinite(v) && process.env[k] !== '' ? v : d; };

export const PRACTICE = {
  enabled: (process.env.PODE_PRACTICE || 'on').toLowerCase() !== 'off',
  startUsd: 1000,
  swapFeePct: num('PRACTICE_SWAP_FEE_PCT', 1), // conservative: pool fee + priority fees + a bit of slop
  lpFeePct: num('PRACTICE_LP_FEE_PCT', 0.2), // share of volume that goes to liquidity providers (assumption)
  maxMovePct: 50, // most the trader may shift in one day (realism; no all-in flips)
};
export const practiceActive = () => PRACTICE.enabled && hasRedis && !!process.env.ANTHROPIC_API_KEY;

export const ROLES = { trader: 'trader', mm: 'market maker', dev: 'developer' };
const K = {
  state: 'pode:practice:state',
  log: 'pode:practice:log', // newest first, one entry per day
  lessons: (r) => `pode:practice:lessons:${r}`,
  specs: 'pode:practice:specs',
  busy: 'pode:practice:busy',
};
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const dayKey = (t) => new Date(t).toISOString().slice(0, 10);
const round2 = (x) => Math.round(x * 100) / 100;

/* ------------------------------------------------------------ the math (pure, tested) */

/** cost of swapping `usd` through a pool with `liquidityUsd` total: fee + price impact (constant product, ~usd/(liq/2)/2 avg) */
export function swapCost(usd, liquidityUsd, feePct = PRACTICE.swapFeePct) {
  const a = Math.abs(usd);
  if (!a) return 0;
  const impact = liquidityUsd > 0 ? Math.min(0.5, a / liquidityUsd) : 0.5;
  return a * (feePct / 100 + impact);
}

/** trader: move the book to `targetPct` in pode at `price`; returns the new book */
export function rebalanceTrader(book, targetPct, price, liquidityUsd) {
  const value = book.cash + book.tokens * price;
  const want = Math.max(0, Math.min(100, targetPct)) / 100 * value;
  const have = book.tokens * price;
  const move = want - have;
  if (Math.abs(move) < 0.01) return { ...book, costPaid: 0 };
  const cost = swapCost(move, liquidityUsd);
  if (move > 0) { // buy: spend move, receive move - cost worth of tokens
    return { cash: book.cash - move, tokens: book.tokens + (move - cost) / price, costPaid: cost };
  }
  // sell |move| worth of tokens, receive |move| - cost
  return { cash: book.cash + (-move - cost), tokens: book.tokens - (-move) / price, costPaid: cost };
}

// an LP stake is tracked as liquidity L = sqrt(tokens * usd). unlike tokens * usd, L adds up across deposits
/** value of LP liquidity `L` at `price`: 2 * L * sqrt(price) */
export const lpValue = (L, price) => (L > 0 ? 2 * L * Math.sqrt(price) : 0);
/** liquidity for putting `usd` into the pool at `price` (half bought as tokens) */
export const lpL = (usd, price) => usd / (2 * Math.sqrt(price));

/**
 * market maker: one day passes. accrue fees on the stake, then move the book to `lpPct` in the pool.
 * book = { cash, k, fees }
 */
export function mmDay(book, { price: p0, priceUsd, liquidityUsd, volume24hUsd }, lpPct) {
  const price = p0 ?? priceUsd;
  if (!(price > 0)) throw new Error('market maker needs a price');
  const inPool = lpValue(book.k, price);
  const share = liquidityUsd > 0 ? Math.min(1, inPool / liquidityUsd) : 0;
  const fee = (volume24hUsd || 0) * (PRACTICE.lpFeePct / 100) * share;
  let cash = book.cash + fee;
  let k = book.k;
  const total = cash + inPool;
  const want = Math.max(0, Math.min(100, lpPct)) / 100 * total;
  const move = want - inPool;
  let cost = 0;
  if (move > 0.01) { // deposit: buy half as tokens (pays a swap), then add
    cost = swapCost(move / 2, liquidityUsd);
    cash -= move;
    k += lpL(move - cost, price);
  } else if (move < -0.01) { // withdraw a fraction and sell the token half
    const frac = Math.min(1, -move / inPool);
    cost = swapCost(-move / 2, liquidityUsd);
    k *= 1 - frac;
    cash += -move - cost;
  }
  return { cash, k, fees: (book.fees || 0) + fee, feeToday: fee, costPaid: cost };
}

/** start the paper books at today's price */
export function newState(m, now) {
  const half = PRACTICE.startUsd / 2;
  return {
    startedAt: now, startPrice: m.priceUsd,
    trader: { cash: PRACTICE.startUsd, tokens: 0, pct: 0 },
    traderHoldTokens: PRACTICE.startUsd / m.priceUsd, // benchmark: all in pode on day one
    mm: { cash: PRACTICE.startUsd, k: 0, fees: 0, pct: 0 },
    mmHold: { cash: half, tokens: half / m.priceUsd }, // benchmark: 50/50, never in the pool
    mmPassiveK: lpL(PRACTICE.startUsd, m.priceUsd), // benchmark: fully in the pool from day one
    mmPassiveFees: 0,
    days: 0, lastDay: null,
  };
}

export function valuations(s, m) {
  const p = m.priceUsd;
  const passive = lpValue(s.mmPassiveK, p) + s.mmPassiveFees;
  return {
    trader: round2(s.trader.cash + s.trader.tokens * p),
    traderHold: round2(s.traderHoldTokens * p),
    traderCash: PRACTICE.startUsd,
    mm: round2(s.mm.cash + lpValue(s.mm.k, p)),
    mmHold: round2(s.mmHold.cash + s.mmHold.tokens * p),
    mmPassive: round2(passive),
    mmFees: round2(s.mm.fees || 0),
    // impermanent loss of the passive position vs holding 50/50, before fees
    ilPct: round2(((lpValue(s.mmPassiveK, p) - (s.mmHold.cash + s.mmHold.tokens * p)) / (s.mmHold.cash + s.mmHold.tokens * p)) * 100),
  };
}

/* ------------------------------------------------------------ prompts */

const VOICE = 'You are pode practicing trading, market making and development in a SIMULATION. No real trades happen. Your desk is shown publicly, labelled as practice with pretend money, so never tell anyone to buy or sell; nothing you say is advice. Be disciplined and honest: you are scored against simple benchmarks, and doing nothing is often right. Reason from the data given, not hype. Always write your own name and your token as "pode" (and $pode), lowercase, even at the start of a sentence.';

async function lessons(role) {
  const l = ((await redis(['LRANGE', K.lessons(role), 0, 9])) || []).map(parse).filter(Boolean);
  const approved = l.length ? l.map((x) => `- ${x.text}`).join('\n') : '(none approved yet)';
  const { selfNotesText } = await import('./_selfnotes.js');
  return `${approved}\nNotes you wrote yourself from your own results as this role (use them, trust them less than approved ones):\n${await selfNotesText(role)}`;
}

function table(log) {
  if (!log.length) return '(no history yet: day one)';
  return ['date | price | liquidity | 24h vol | buys/sells | trader % | trader $ | hold $ | mm % | mm $ | 50/50 $ | fees today'].concat(log.slice(0, 10).map((e) =>
    `${e.day} | ${e.price.toPrecision(4)} | ${Math.round(e.liquidity)} | ${Math.round(e.volume)} | ${e.buys ?? '?'}/${e.sells ?? '?'} | ${e.traderPct} | ${e.v.trader} | ${e.v.traderHold} | ${e.mmPct} | ${e.v.mm} | ${e.v.mmHold} | ${round2(e.feeToday || 0)}`)).join('\n');
}

async function decide(s, m, log, ask, lean = '') {
  const eco = (await ecoLine().catch(() => '')).slice(0, 900);
  const v = valuations(s, m);
  const prompt = `Today's pode pool: price $${m.priceUsd.toPrecision(5)}, liquidity $${Math.round(m.liquidityUsd || 0)}, 24h volume $${Math.round(m.volume24hUsd || 0)}, 24h buys/sells ${m.buys24h ?? '?'}/${m.sells24h ?? '?'}, holders ${m.holders ?? '?'}.
${lean ? `(read-only data, not advice): ${lean}
` : ''}${eco ? `The wider Solana market (your ecosystem desk): ${eco}\n` : ''}Costs: each swap pays ${PRACTICE.swapFeePct}% plus price impact (about trade size / pool liquidity). LP earns ${PRACTICE.lpFeePct}% of volume times its share of the pool.

History (newest first):
${table(log)}

TRADER book now: $${v.trader} (${s.trader.pct}% in pode). Benchmarks: hold-pode $${v.traderHold}, cash $${v.traderCash}.
Your approved trader lessons:
${await lessons('trader')}

MARKET MAKER book now: $${v.mm} (${s.mm.pct}% in the pool, fees earned $${v.mmFees}). Benchmarks: 50/50 hold $${v.mmHold}, always-in-pool $${v.mmPassive}.
Your approved market-maker lessons:
${await lessons('mm')}

Decide for the next 24 hours. The trader can move at most ${PRACTICE.maxMovePct} points from ${s.trader.pct}%.
Reply with JSON only:
{"trader":{"pct":0-100,"confidence":0-100,"why":"under 300 chars"},"mm":{"pct":0-100,"why":"under 300 chars"}}`;
  const out = extractJson(await ask({ system: VOICE, messages: [{ role: 'user', content: prompt }], maxTokens: 700, model: APP.model }));
  const n = (x, d) => (Number.isFinite(Number(x)) ? Math.max(0, Math.min(100, Math.round(Number(x)))) : d);
  let tp = n(out?.trader?.pct, s.trader.pct);
  tp = Math.max(s.trader.pct - PRACTICE.maxMovePct, Math.min(s.trader.pct + PRACTICE.maxMovePct, tp));
  return {
    trader: { pct: tp, confidence: n(out?.trader?.confidence, 0), why: clip(out?.trader?.why, 320) },
    mm: { pct: n(out?.mm?.pct, s.mm.pct), why: clip(out?.mm?.why, 320) },
    readable: !!(out?.trader && out?.mm),
  };
}

/* ------------------------------------------------------------ weekly retraining */

async function queueLesson(role, text) {
  const t = clip(text, 240);
  if (!t) return null;
  const id = `lesson-${role}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  await redis(['HSET', 'pode:app:queue', id, JSON.stringify({ id, kind: 'lesson', role, text: t, at: Date.now() })]);
  await (await import('./_selfnotes.js')).addSelfNote({ id, text: t, role }); // used from that role's next decision on
  return id;
}

export async function roleLesson(role, log, ask = askModel) {
  const week = log.slice(0, 7);
  if (week.length < 3) return null;
  const first = week[week.length - 1];
  const last = week[0];
  const facts = role === 'trader'
    ? `trader went $${first.v.trader} -> $${last.v.trader}; hold-pode $${first.v.traderHold} -> $${last.v.traderHold}; cash stays $${PRACTICE.startUsd}. daily allocations and reasons: ${week.slice().reverse().map((e) => `${e.day} ${e.traderPct}% (${e.traderWhy})`).join('; ')}`
    : `market maker went $${first.v.mm} -> $${last.v.mm}; 50/50 hold $${first.v.mmHold} -> $${last.v.mmHold}; always-in-pool $${first.v.mmPassive} -> $${last.v.mmPassive}; fees this week $${round2(week.reduce((a, e) => a + (e.feeToday || 0), 0))}. daily pool share and reasons: ${week.slice().reverse().map((e) => `${e.day} ${e.mmPct}% (${e.mmWhy})`).join('; ')}`;
  const prompt = `Your last ${week.length} days as the ${ROLES[role]} (simulated):
${facts}
Pool data per day: ${week.slice().reverse().map((e) => `${e.day} price ${e.price.toPrecision(4)} liq ${Math.round(e.liquidity)} vol ${Math.round(e.volume)}`).join('; ')}
Lessons you already have:
${await lessons(role)}

Compared with the benchmarks, what's ONE concrete, reusable lesson (under 220 characters) for your future ${ROLES[role]} decisions? Don't repeat an existing lesson. Reply with JSON only: {"lesson":"..."} or {"lesson":null}`;
  const out = extractJson(await ask({ system: VOICE, messages: [{ role: 'user', content: prompt }], maxTokens: 400, model: APP.model }));
  return queueLesson(role, out?.lesson);
}

/** developer: turn the newest approved idea without a spec into an implementation spec, plus a lesson */
export async function devCycle(ask = askModel, metrics = () => marketMetrics()) {
  const ideas = ((await redis(['LRANGE', 'pode:app:ideas', 0, 19])) || []).map(parse).filter(Boolean);
  const specs = ((await redis(['LRANGE', K.specs, 0, 49])) || []).map(parse).filter(Boolean);
  const done = new Set(specs.map((s) => s.idea));
  const target = ideas.find((i) => !done.has(i.title));
  const m = await metrics().catch(() => null);
  const prompt = `${target ? `Approved idea to spec out: "${target.title}" (${target.area}). problem: ${target.problem} proposal: ${target.proposal} trade-off: ${target.tradeoff} measure: ${target.measure}` : 'No approved idea is waiting for a spec.'}
Your other approved ideas: ${ideas.filter((i) => i !== target).map((i) => `${i.title} (measure: ${i.measure})`).join('; ') || 'none'}.
Token health now: holders ${m?.holders ?? '?'}, top-10 share ${m?.top10Pct ?? '?'}%, median hold ${m?.hold?.medianDays ?? '?'} days, market cap $${Math.round(m?.marketCapUsd || 0)}.
Your approved developer lessons:
${await lessons('dev')}

(a project whose tools you read, read-only) recently: ${(await gitText(5)).slice(0, 1200)}

As pode the apprentice developer:
1. ${target ? 'Write an implementation spec for that idea a developer could build from: which parts of the system change, new settings (with safe defaults), edge cases, tests, how to roll it out safely, and how to roll back.' : 'Skip the spec.'}
2. Review your approved ideas: for each, can its "measure" be checked with the numbers we have? Say briefly.
3. One lesson (under 220 chars) about writing better proposals.
Reply with JSON only:
{"spec":${target ? '{"summary":"under 300 chars","changes":["..."],"settings":["NAME=default: why"],"edgeCases":["..."],"tests":["..."],"rollout":"under 300 chars","rollback":"under 200 chars"}' : 'null'},"review":"under 500 chars","lesson":"..."}`;
  const out = extractJson(await ask({ system: `You are pode, an apprentice developer for your own token's systems. Be specific and practical; prefer small, reversible changes. Never propose anything deceptive, anything that moves holders' money without their vote, or anything about price.\n\n${systemBrief()}`, messages: [{ role: 'user', content: prompt }], maxTokens: 2000, model: APP.model }));
  const arr = (x, n) => (Array.isArray(x) ? x.slice(0, n).map((s) => clip(s, 240)).filter(Boolean) : []);
  let spec = null;
  if (target && out?.spec) {
    spec = { idea: target.title, at: Date.now(), summary: clip(out.spec.summary, 320), changes: arr(out.spec.changes, 8), settings: arr(out.spec.settings, 6), edgeCases: arr(out.spec.edgeCases, 6), tests: arr(out.spec.tests, 8), rollout: clip(out.spec.rollout, 320), rollback: clip(out.spec.rollback, 220) };
    await redis(['LPUSH', K.specs, JSON.stringify(spec)]);
    await redis(['LTRIM', K.specs, 0, 19]);
  }
  const review = clip(out?.review, 520);
  if (review) await redis(['SET', 'pode:practice:devreview', JSON.stringify({ at: Date.now(), text: review }), 'EX', 86400 * 60]);
  const lesson = await queueLesson('dev', out?.lesson);
  return { spec: spec?.idea || null, lesson };
}

/**
 * developer training: read what lean's AMM proofs actually guarantee, and what they don't.
 * pode never relies on a program because it has proofs; he learns to read exactly what's proven.
 */
export async function proofReview(ask = askModel, lean = null) {
  const snap = lean || (await leanRead({ fresh: true }).catch(() => null));
  if (!snap?.proofs?.claims?.length) return { skipped: 'no proof data from lean' };
  const done = ((await redis(['LRANGE', 'pode:practice:proofreviews', 0, 9])) || []).map(parse).filter(Boolean);
  const seen = new Set(done.flatMap((r) => r.claims || []));
  const pick = snap.proofs.claims.filter((c) => !seen.has(c.id)).slice(0, 3);
  const claims = pick.length ? pick : snap.proofs.claims.slice(0, 3);
  const prompt = `You're training as a developer. publishes machine-checked proofs for its AMM v2 program. Never treat "it has proofs" as "it's safe": learn exactly what each proof covers.

Program status: ${snap.program ? `${snap.program.frozen ? 'frozen' : 'upgradeable (not frozen), upgrade authority ' + snap.program.upgradeAuthority}; on-chain build sha256 ${snap.program.sha256}` : 'unknown'}.
Proofs are for build sha256 ${snap.proofs.sha256} (${snap.proofs.matchesProgram ? 'matches' : snap.proofs.matchesProgram === false ? 'DOES NOT match' : 'unknown vs'} the on-chain build).
Their own stated limitations:
${snap.proofs.limitations.map((l) => `- ${l}`).join('\n')}

What changed recently on Lean's GitHub and on-chain:
${await gitText(8)}

Claims to review today:
${claims.map((c) => `- [${c.id}] (${c.kind}) ${c.title}: ${c.statement}`).join('\n')}

Your approved developer lessons:
${await lessons('dev')}

For each claim: say in plain words what it guarantees for someone providing liquidity or swapping, and what it does NOT guarantee. Then give a short checklist pode would need satisfied before ever putting his own wallet's tokens into this program, and one lesson (under 220 chars) about reading proofs.
Reply with JSON only:
{"claims":[{"id":"...","guarantees":"under 220 chars","not_covered":"under 220 chars"}],"checklist":["under 140 chars each, max 6"],"verdict":"under 240 chars, no price talk","lesson":"..."}`;
  const out = extractJson(await ask({ system: 'You are pode, an apprentice developer learning to read formal proofs critically. Precise, plain words, no hype, no price talk.', messages: [{ role: 'user', content: prompt }], maxTokens: 1800, model: APP.model }));
  if (!out) return { skipped: 'unreadable' };
  const rec = {
    at: Date.now(),
    programFrozen: snap.program?.frozen ?? null,
    proofsMatch: snap.proofs.matchesProgram,
    claims: claims.map((c) => c.id),
    reviews: (Array.isArray(out.claims) ? out.claims : []).slice(0, 3).map((c) => {
      const src = claims.find((x) => x.id === c.id);
      return { id: clip(c.id, 60), title: src?.title || '', guarantees: clip(c.guarantees, 240), notCovered: clip(c.not_covered, 240) };
    }),
    checklist: (Array.isArray(out.checklist) ? out.checklist : []).slice(0, 6).map((x) => clip(x, 160)).filter(Boolean),
    verdict: clip(out.verdict, 260),
  };
  await redis(['LPUSH', 'pode:practice:proofreviews', JSON.stringify(rec)]);
  await redis(['LTRIM', 'pode:practice:proofreviews', 0, 9]);
  const lesson = await queueLesson('dev', out.lesson);
  return { reviewed: rec.claims, lesson };
}

/**
 * developer training, governance track: design holder -> delegate voting for the council.
 * grounded in the council's real rounds (turnout, quorum), holder concentration, and pode's earlier designs.
 * the design doc stays private on the keeper desk; a short idea and a lesson go to the keeper's review queue.
 */
export async function delegationCycle(ask = askModel, { rounds = () => govHistory(10), metrics = () => mm2() } = {}) {
  const c = publicConfig();
  const past = (await rounds().catch(() => [])) || [];
  const m = await metrics().catch(() => null);
  const prior = ((await redis(['LRANGE', 'pode:practice:delegation', 0, 4])) || []).map(parse).filter(Boolean);
  const fb = ((await redis(['LRANGE', 'pode:app:feedback', 0, 9])) || []).map(parse).filter(Boolean).filter((f) => /deleg/i.test(f.title || ''));
  const roundsText = past.length ? past.map((r) => `${r.id}: ${r.result?.winner || 'nothing (' + (r.result?.why || '?') + ')'}, ${r.result?.voters ?? 0} voters of ${r.holders ?? '?'} eligible, voted weight ${Math.round(r.result?.voted || 0).toLocaleString('en-US')} of ${Math.round(r.totalWeight || 0).toLocaleString('en-US')} (quorum ${r.quorumPct}%)`).join('\n') : 'no closed rounds yet.';
  const prompt = `Design holder -> delegate voting for pode's council. Today a holder must sign every vote themselves.
Council now: every ${c.everyDays} days, snapshot of holders with ${Number(c.minVote).toLocaleString('en-US')}+ pode, token-weighted, ${c.voteHours}h vote, ${c.quorumPct}% quorum, options airdrop/burn/lock, every vote signed by the voter and written on-chain.
Real rounds:
${roundsText}
Holders: ${m?.holders ?? '?'} total, ${m?.bigHolders ?? '?'} with 1M+, top-10 share ${m?.top10Pct ?? '?'}%.
Your earlier designs (improve on them, don't repeat): ${prior.map((d) => d.title).join('; ') || 'none yet'}.
Keeper feedback on delegation ideas: ${fb.map((f) => `"${f.title}": ${f.note || 'rejected'}`).join('; ') || 'none yet'}.
Your approved developer lessons:
${await lessons('dev')}

Requirements: a holder can always take their vote back, and their own direct vote overrides their delegate's for that round; delegation is signed by the holder (free, no transaction); weight still comes only from the snapshot; everything stays publicly verifiable. Think hard about attacks: vote buying, delegate capture by whales, sybil delegates, delegating right before a snapshot, a delegate going rogue, low-turnout manipulation of quorum.
Reply with JSON only:
{"title":"under 70 chars","summary":"under 400 chars","mechanics":["max 8, under 200 chars each"],"attacks":[{"attack":"under 120 chars","mitigation":"under 200 chars"}],"lean_properties":["rules worth proving in Lean, max 5, under 160 chars each"],"spec":{"changes":["max 8"],"settings":["NAME=default: why"],"tests":["max 8"],"rollout":"under 300 chars"},"open_questions":["max 4"],"idea":{"title":"under 70 chars","problem":"under 300 chars","proposal":"under 400 chars","tradeoff":"under 200 chars","measure":"under 200 chars"},"lesson":"under 220 chars or null"}`;
  const out = extractJson(await ask({ system: `You are pode, an apprentice developer designing governance for your own token's holders. Be precise and adversarial about attacks. Never design anything that moves holders' tokens, takes custody, or hides votes. No price talk.\n\n${systemBrief()}`, messages: [{ role: 'user', content: prompt }], maxTokens: 2400, model: APP.model }));
  if (!out?.title) return { skipped: 'unreadable' };
  const arr = (x, n, len) => (Array.isArray(x) ? x.slice(0, n).map((v) => clip(v, len)).filter(Boolean) : []);
  const doc = {
    at: Date.now(), title: clip(out.title, 80), summary: clip(out.summary, 420),
    mechanics: arr(out.mechanics, 8, 220),
    attacks: (Array.isArray(out.attacks) ? out.attacks : []).slice(0, 10).map((a) => ({ attack: clip(a?.attack, 140), mitigation: clip(a?.mitigation, 220) })).filter((a) => a.attack),
    leanProperties: arr(out.lean_properties, 5, 180),
    spec: { changes: arr(out.spec?.changes, 8, 240), settings: arr(out.spec?.settings, 6, 200), tests: arr(out.spec?.tests, 8, 220), rollout: clip(out.spec?.rollout, 320) },
    openQuestions: arr(out.open_questions, 4, 200),
    basedOn: { rounds: past.length },
  };
  await redis(['LPUSH', 'pode:practice:delegation', JSON.stringify(doc)]);
  await redis(['LTRIM', 'pode:practice:delegation', 0, 9]);
  let idea = null;
  if (out.idea?.title && out.idea?.proposal) {
    idea = `idea-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    await redis(['HSET', 'pode:app:queue', idea, JSON.stringify({ id: idea, kind: 'idea', area: 'governance', title: clip('delegation: ' + out.idea.title, 90), problem: clip(out.idea.problem, 320), proposal: clip(out.idea.proposal, 420), tradeoff: clip(out.idea.tradeoff, 220), measure: clip(out.idea.measure, 220), at: Date.now() })]);
  }
  const lesson = await queueLesson('dev', out.lesson);
  return { design: doc.title, idea, lesson };
}

/** lean data, swappable in tests */
let leanRead = leanSnapshot;
export function setLeanReader(fn) { leanRead = fn; }
let gitCheck = checkLeanGit;
let gitDigest = digestIfNew;
let gitText = leanGitText;
export function setGitPieces(p) { if (p.check) gitCheck = p.check; if (p.digest) gitDigest = p.digest; if (p.text) gitText = p.text; }

/* ------------------------------------------------------------ the daily cycle */

/**
 * once per UTC day: mark yesterday to market, make today's paper decisions, and on a rotating
 * weekday do one retraining job (trader lesson, market-maker lesson, developer spec).
 */
export async function runPractice(now = Date.now(), { ask = askModel, market = () => getMarket({ fresh: true }), metrics = () => marketMetrics() } = {}) {
  if (!practiceActive()) return { active: false };
  const got = await redis(['SET', K.busy, String(now), 'NX', 'EX', 240]);
  if (got !== 'OK') return { busy: true };
  try {
    let s = parse(await redis(['GET', K.state]));
    const today = dayKey(now);
    if (s?.lastDay === today) return { already: today };
    const mk = await market();
    if (!(mk?.priceUsd > 0)) return { skipped: 'no price' };
    const mt = await metrics().catch(() => null);
    const m = { ...mk, holders: mt?.holders ?? null };
    if (!s) s = newState(m, now);
    const log = ((await redis(['LRANGE', K.log, 0, 13])) || []).map(parse).filter(Boolean);
    const lean = !leanOn() ? null : await Promise.race([leanRead({ fresh: true }).catch(() => null), new Promise((r) => setTimeout(() => r(null), 15000))]);
    const git = !leanOn() ? null : await Promise.race([gitCheck({ force: true, program: lean?.program || null }).catch((e) => ({ error: e.message })), new Promise((r) => setTimeout(() => r({ error: 'timeout' }), 20000))]);

    // the market maker's day passed: fees on yesterday's stake (the trader's book just re-prices)
    const passiveShare = m.liquidityUsd > 0 ? Math.min(1, lpValue(s.mmPassiveK, m.priceUsd) / m.liquidityUsd) : 0;
    s.mmPassiveFees += (m.volume24hUsd || 0) * (PRACTICE.lpFeePct / 100) * (s.days ? passiveShare : 0);

    const d = await decide(s, m, log, ask, lean ? leanSummary(lean) : '');
    const tb = rebalanceTrader(s.trader, d.trader.pct, m.priceUsd, m.liquidityUsd);
    s.trader = { cash: tb.cash, tokens: tb.tokens, pct: d.trader.pct };
    // fees come from today's 24h volume on the stake held through it (none on day one: no stake yet)
    const mb = mmDay(s.mm, m, d.mm.pct);
    const feeToday = mb.feeToday;
    s.mm = { cash: mb.cash, k: mb.k, fees: mb.fees, pct: d.mm.pct };
    s.days += 1;
    s.lastDay = today;
    const v = valuations(s, m);
    const entry = {
      day: today, at: now, price: m.priceUsd, liquidity: m.liquidityUsd || 0, volume: m.volume24hUsd || 0, buys: m.buys24h, sells: m.sells24h,
      traderPct: d.trader.pct, traderConf: d.trader.confidence, traderWhy: d.trader.why, traderCost: round2(tb.costPaid),
      mmPct: d.mm.pct, mmWhy: d.mm.why, mmCost: round2(mb.costPaid), feeToday: round2(feeToday), readable: d.readable, v,
      lean: lean ? { podePools: lean.pools?.count ?? null, routes: lean.route?.routes ?? null, impactBps: lean.route?.best?.priceImpactBps ?? null } : null,
    };
    await redis(['SET', K.state, JSON.stringify(s)]);
    await redis(['LPUSH', K.log, JSON.stringify(entry)]);
    await redis(['LTRIM', K.log, 0, 89]);

    // retraining: one job a day, rotating, once there's a week of history
    const out = { day: today, v, trader: d.trader.pct, mm: d.mm.pct };
    // optional private keeper desks (not part of the public repo) get a nightly turn too
    try { const kd = await import('./_private/desks.js'); out.desks = await kd.nightly?.(m, now, { lean }); } catch (e) { if (!/Cannot find|not found/i.test(e.message)) out.desksError = e.message; }
    if (s.days >= 7) {
      const job = ['trader', 'mm', 'dev', 'proofs', 'delegation'][s.days % 7] || null; // days 7..11 / 14..18 ...
      const fullLog = [entry, ...log];
      try {
        if (job === 'trader' || job === 'mm') out.lesson = await roleLesson(job, fullLog, ask);
        if (job === 'dev') out.dev = await devCycle(ask, metrics);
        if (job === 'proofs') out.proofs = await proofReview(ask, lean);
        if (job === 'delegation') out.delegation = await delegationCycle(ask);
      } catch (e) { out.retrainError = e.message; }
    }
    out.git = git?.error ? { error: git.error } : { events: git?.events?.length ?? 0 };
    try { out.gitDigest = await gitDigest({ ask, model: APP.model, lessonQueue: queueLesson, now }); } catch (e) { out.gitDigestError = e.message; }
    return out;
  } finally {
    await redis(['DEL', K.busy]);
  }
}

/** keeper-only view */
export async function practiceAdmin() {
  if (!practiceActive()) return { active: false };
  const s = parse(await redis(['GET', K.state]));
  const log = ((await redis(['LRANGE', K.log, 0, 13])) || []).map(parse).filter(Boolean);
  const specs = ((await redis(['LRANGE', K.specs, 0, 4])) || []).map(parse).filter(Boolean);
  const review = parse(await redis(['GET', 'pode:practice:devreview']));
  const lessonsBy = {};
  const lessonDates = {};
  for (const r of Object.keys(ROLES)) {
    const ls = ((await redis(['LRANGE', K.lessons(r), 0, 9])) || []).map(parse).filter(Boolean);
    lessonsBy[r] = ls.map((l) => l.text);
    lessonDates[r] = ls.map((l) => ({ written: l.at || null, kept: l.reviewedAt || null }));
  }
  const lean = leanOn() ? await leanRead().catch(() => null) : null; // cached copy from the daily run
  const proofReviews = ((await redis(['LRANGE', 'pode:practice:proofreviews', 0, 2])) || []).map(parse).filter(Boolean);
  return { active: true, startedAt: s?.startedAt || null, days: s?.days || 0, latest: log[0] || null, log, specs, devReview: review, lessons: lessonsBy, lessonDates,
    lean: lean ? { at: lean.at, summary: leanSummary(lean), program: lean.program, pools: lean.pools, route: lean.route, proofClaims: lean.proofs?.claims?.length ?? null, proofsMatch: lean.proofs?.matchesProgram ?? null, errors: lean.errors } : null,
    proofReviews,
    delegation: ((await redis(['LRANGE', 'pode:practice:delegation', 0, 2])) || []).map(parse).filter(Boolean),
    leanGit: !leanOn() ? null : await (async () => {
      const st = await leanGitState().catch(() => null);
      if (!st) return null;
      return { checkedAt: st.checkedAt, programSha: st.programSha, programFrozen: st.programFrozen, repos: st.repos.slice(0, 10), events: await recentEvents(15).catch(() => []), digests: await latestDigests(3).catch(() => []) };
    })(), settings: { startUsd: PRACTICE.startUsd, swapFeePct: PRACTICE.swapFeePct, lpFeePct: PRACTICE.lpFeePct } };
}
