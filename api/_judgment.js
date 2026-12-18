// Pode's "bean council": he decides on his own whether to reward kind feeders,
// burn some beans, or hold. The model is free to choose; code is what makes it safe.
//
// Safeguards (all enforced here, never by the prompt):
//  1. No visitor text reaches the decision. The model sees only numbers and
//     opaque ids (c1, c2...). Chat, memo notes and wallet addresses are left out,
//     so there is nothing to prompt-inject.
//  2. Fixed action menu: reward a verified feeder, burn from pode's own wallet,
//     or hold. No swaps, no arbitrary addresses: a reward's recipient is looked up
//     from the verified feed id, not taken from the model.
//  3. No profit from farming: a wallet can receive at most
//     PODE_BRAIN_REWARD_MAX_PCT_OF_GIFT % (max 90) of the tokens it gave today, so
//     feeding pode to farm him always loses money, even with many wallets.
//  4. Budgets: per action (PODE_SPEND_MAX_PER_TX), per day (the smaller of
//     PODE_BRAIN_MAX_PER_DAY and PODE_BRAIN_MAX_PCT_BALANCE % of his balance),
//     per wallet per day, and at most PODE_BRAIN_MAX_ACTIONS actions per council.
//  5. Each feed can be rewarded once, ever (redis lock).
//  6. Circuit breaker: if his token balance falls PODE_BRAIN_MAX_DRAWDOWN_PCT
//     below today's starting balance, spending pauses until you resume it.
//  7. Kill switch: /api/admin (ADMIN_SECRET) pauses/resumes. Master switch
//     PODE_SPEND_MODE=off stops everything. dryrun logs decisions without sending.
//  8. Everything is logged publicly with pode's reason, and every live action
//     carries an on-chain memo.
import crypto from 'node:crypto';
import { hasRedis, redis, pipeline } from './_lib.js';
import { POLICY, spendingActive, reserve, execute, log, day } from './_treasury.js';
import { podeBalances, mintInfo, toRaw, toUi, rewardIx, burnIx, memoIx, podeAddress } from './_solana.js';
import { askModel } from './_brain.js';
import { signReply } from './_session.js';
import { getMarket, usdToTokens } from './_price.js';

const num = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(Number(process.env[k])) ? Number(process.env[k]) : d);
export const BRAIN = {
  everyMin: num('PODE_BRAIN_EVERY_MIN', 30),
  maxPerDay: num('PODE_BRAIN_MAX_PER_DAY', 0), // tokens, rewards + burns together
  maxPctBalance: Math.min(num('PODE_BRAIN_MAX_PCT_BALANCE', 2), 25), // % of balance per day, hard ceiling 25
  maxActions: Math.min(num('PODE_BRAIN_MAX_ACTIONS', 3), 5),
  rewardMaxPctOfGift: Math.min(num('PODE_BRAIN_REWARD_MAX_PCT_OF_GIFT', 50), 90), // never 100: farming must lose
  minGift: num('PODE_BRAIN_MIN_GIFT_TOKENS', 1000),
  maxDrawdownPct: num('PODE_BRAIN_MAX_DRAWDOWN_PCT', 10),
  model: process.env.PODE_DECISION_MODEL || 'claude-sonnet-5-5',
  maxPerDayUsd: num('PODE_BRAIN_MAX_PER_DAY_USD', 0), // optional dollar caps (smaller of token / dollar wins)
  maxPerTxUsd: num('PODE_SPEND_MAX_PER_TX_USD', 0),
};

const COUNCIL_SYSTEM = `You are pode's inner "bean council": the careful part of pode (a kind, glowing pode on solana) that decides what to do with his beans (his tokens).

You receive ONLY structured numbers. Choose any of:
- reward a candidate gift: give some beans back to the wallet behind it, as thanks
- burn some of pode's own beans (they disappear forever)
- hold (do nothing). holding is always fine.

How pode thinks: calm, stern boss of the box who looks after his real ones. be sensible. small, occasional thank-yous mean more than big ones. never empty the jar. it's fine to reward nobody. burning a little now and then is pode's way of saying the beans are precious. spread kindness instead of giving one wallet everything.

Hard limits are enforced after you answer; anything over a limit is cut down or dropped, so stay within maxReward and budgetRemaining.

Reply with ONLY JSON:
{"actions":[{"type":"reward","id":"c1","amount":123},{"type":"burn","amount":456}],"reason":"<one short sentence in pode's voice: calm, stern, lowercase, no addresses>","say":"<pode's announcement in his room. must start with exactly: listen to me, bean gang. then one stern lowercase sentence about the decision>"}
Use "actions": [] to hold.`;

const fmt = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/[A-HJ-NP-Za-km-z1-9]{32,44}/g, '…').trim().slice(0, n);

export async function paused() {
  if (!hasRedis) return 'no redis';
  return (await redis(['GET', 'pode:paused'])) || null;
}
export async function setPaused(reason) {
  if (reason) await redis(['SET', 'pode:paused', String(reason).slice(0, 80)]);
  else await redis(['DEL', 'pode:paused']);
}

/** everything the council is allowed to know, plus the private lookups validation needs */
export async function gather() {
  const { decimals } = await mintInfo();
  const bal = await podeBalances();
  const today = day();

  // circuit breaker baseline: first balance seen today
  await redis(['SET', `pode:bal0:${today}`, bal.tokenRaw.toString(), 'NX', 'EX', 172800]);
  const bal0 = BigInt((await redis(['GET', `pode:bal0:${today}`])) || bal.tokenRaw.toString());

  const pctCap = (bal.tokenRaw * BigInt(Math.round(BRAIN.maxPctBalance * 100))) / 10000n;
  let fixedCap = toRaw(BRAIN.maxPerDay, decimals);
  let perTx = toRaw(POLICY.maxPerTx, decimals);
  // dollar caps: converted at the current (cross-checked) price. if price is unavailable, the
  // dollar cap can't be checked, so the council spends nothing.
  if (BRAIN.maxPerDayUsd > 0 || BRAIN.maxPerTxUsd > 0) {
    let m = null;
    try { m = await getMarket(); } catch { m = null; }
    const usdCap = (usd) => (m ? toRaw(usdToTokens(usd, m.priceUsd), decimals) : 0n);
    if (BRAIN.maxPerDayUsd > 0) { const c = usdCap(BRAIN.maxPerDayUsd); fixedCap = fixedCap > 0n && fixedCap < c ? fixedCap : c; }
    if (BRAIN.maxPerTxUsd > 0) { const c = usdCap(BRAIN.maxPerTxUsd); perTx = perTx > 0n && perTx < c ? perTx : c; }
  }
  const dailyCap = fixedCap < pctCap ? fixedCap : pctCap;
  const spent = BigInt((await redis(['GET', `pode:spent:brain:${today}`])) || 0);
  const remaining = dailyCap > spent ? dailyCap - spent : 0n;

  const since = Date.now() - 24 * 3600 * 1000;
  const feeds = ((await redis(['LRANGE', 'pode:feeds', 0, 29])) || []).map((s) => JSON.parse(s))
    .filter((f) => f.kind === 'token' && f.ts >= since && f.amount >= BRAIN.minGift);
  const rewarded = feeds.length ? await pipeline(feeds.map((f) => ['EXISTS', `pode:rewarded:${f.sig}`])) : [];
  const fresh = feeds.filter((_, i) => rewarded[i] !== 1).slice(0, 10);

  const wallets = [...new Set(fresh.map((f) => f.from))];
  const wstats = {};
  if (wallets.length) {
    const vals = await pipeline(wallets.flatMap((w) => [
      ['GET', `pode:given:${w}:${today}`], ['GET', `pode:rwamt:${w}:${today}`], ['GET', `pode:rw:${w}:${today}`],
    ]));
    wallets.forEach((w, i) => {
      wstats[w] = { given: BigInt(vals[i * 3] || 0), received: BigInt(vals[i * 3 + 1] || 0), count: Number(vals[i * 3 + 2] || 0) };
    });
  }

  const candidates = fresh.map((f, i) => {
    const w = wstats[f.from];
    const pct = BigInt(Math.round(BRAIN.rewardMaxPctOfGift * 100));
    const ofGift = (BigInt(f.amountRaw) * pct) / 10000n;
    const walletRoom = (w.given * pct) / 10000n - w.received;
    let max = ofGift < walletRoom ? ofGift : walletRoom;
    if (max > perTx) max = perTx;
    if (w.count >= POLICY.rewardMaxPerWalletPerDay) max = 0n;
    if (max < 0n) max = 0n;
    return {
      id: `c${i + 1}`,
      // private: never shown to the model
      _feed: f,
      _maxRaw: max,
      _walletRoom: walletRoom > 0n ? walletRoom : 0n,
      _walletCountLeft: Math.max(0, POLICY.rewardMaxPerWalletPerDay - w.count),
      // public to the model: numbers only
      gift: f.amount,
      minutesAgo: Math.round((Date.now() - f.ts) / 60000),
      walletGaveToday: toUi(w.given, decimals),
      walletGotBackToday: toUi(w.received, decimals),
      maxReward: toUi(max, decimals),
    };
  }).filter((c) => c._maxRaw > 0n);

  return {
    decimals, bal, bal0, dailyCap, remaining, perTx, candidates,
    view: {
      podeBeans: Math.floor(bal.token),
      budgetRemaining: toUi(remaining < perTx * BigInt(BRAIN.maxActions) ? remaining : perTx * BigInt(BRAIN.maxActions), decimals),
      maxPerAction: toUi(perTx, decimals),
      maxActions: BRAIN.maxActions,
      candidates: candidates.map(({ id, gift, minutesAgo, walletGaveToday, walletGotBackToday, maxReward }) => ({ id, gift, minutesAgo, walletGaveToday, walletGotBackToday, maxReward })),
    },
  };
}

export function parsePlan(text) {
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) return { actions: [], reason: '', say: '' };
  try {
    const j = JSON.parse(m[0]);
    return {
      actions: Array.isArray(j.actions) ? j.actions.slice(0, 10) : [],
      reason: clean(j.reason, 140),
      say: clean(j.say, 160),
    };
  } catch {
    return { actions: [], reason: '', say: '' };
  }
}

/** turns the model's wishes into a safe list of actions. everything is checked again at execution */
export function validate(plan, ctx) {
  const out = [];
  let left = ctx.remaining;
  const used = new Set();
  const perWallet = new Map(); // wallet -> { room, countLeft } shared across that wallet's gifts
  for (const a of plan.actions) {
    if (out.length >= BRAIN.maxActions) break;
    const amount = Number(a?.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    let raw = toRaw(amount, ctx.decimals);
    if (raw > ctx.perTx) raw = ctx.perTx;
    if (a.type === 'reward') {
      const c = ctx.candidates.find((x) => x.id === a.id);
      if (!c || used.has(c.id)) continue;
      const wl = perWallet.get(c._feed.from) || { room: c._walletRoom, countLeft: c._walletCountLeft };
      if (wl.countLeft <= 0) continue;
      if (raw > c._maxRaw) raw = c._maxRaw;
      if (raw > wl.room) raw = wl.room;
      if (raw > left) raw = left;
      if (raw <= 0n) continue;
      used.add(c.id);
      perWallet.set(c._feed.from, { room: wl.room - raw, countLeft: wl.countLeft - 1 });
      out.push({ type: 'reward', raw, feed: c._feed });
      left -= raw;
    } else if (a.type === 'burn') {
      if (raw > left) raw = left;
      if (raw > ctx.bal.tokenRaw) raw = ctx.bal.tokenRaw;
      if (raw <= 0n) continue;
      out.push({ type: 'burn', raw });
      left -= raw;
    }
  }
  return out;
}

async function act(a, ctx, reason) {
  const amount = toUi(a.raw, ctx.decimals);
  const today = day();
  const release = await reserve('brain', a.raw, ctx.dailyCap);
  if (!release) return null;
  if (a.type === 'burn') {
    try {
      return await execute('burn', [await burnIx(a.raw), memoIx(`pode (bean council): burned ${fmt(amount)} beans. ${reason}`.slice(0, 300), podeAddress())], { amount, reason });
    } catch (e) {
      await release();
      throw e;
    }
  }
  const f = a.feed;
  const lock = await redis(['SET', `pode:rewarded:${f.sig}`, '1', 'NX', 'EX', 60 * 60 * 24 * 7]);
  if (lock !== 'OK') { await release(); return null; }
  const wk = (k) => `pode:${k}:${f.from}:${today}`;
  const [rwamt, , count] = await pipeline([['INCRBY', wk('rwamt'), a.raw.toString()], ['EXPIRE', wk('rwamt'), 172800], ['INCR', wk('rw')], ['EXPIRE', wk('rw'), 172800]]);
  const undo = async () => {
    await release();
    await pipeline([['DEL', `pode:rewarded:${f.sig}`], ['DECRBY', wk('rwamt'), a.raw.toString()], ['DECR', wk('rw')]]);
  };
  // re-check against the live counters (protects against two councils racing)
  const given = BigInt((await redis(['GET', wk('given')])) || 0);
  const ceiling = (given * BigInt(Math.round(BRAIN.rewardMaxPctOfGift * 100))) / 10000n;
  if (count > POLICY.rewardMaxPerWalletPerDay || BigInt(rwamt) > ceiling) { await undo(); return null; }
  try {
    const ix = await rewardIx(f.from, a.raw);
    if (!ix) { await undo(); return null; }
    return await execute('reward', [ix, memoIx(`pode (bean council): thank you ♪ ${reason}`.slice(0, 300), podeAddress())], { amount, to: f.from, feedSig: f.sig, reason });
  } catch (e) {
    await undo();
    throw e;
  }
}

/** runs at most once every PODE_BRAIN_EVERY_MIN minutes (unless forced by the owner) */
export async function runCouncil({ force = false } = {}) {
  if (!spendingActive() || POLICY.style !== 'judgment') return { skipped: 'judgment spending is off' };
  if (!process.env.ANTHROPIC_API_KEY) return { skipped: 'no brain' };
  const p = await paused();
  if (p) return { skipped: `paused (${p})` };
  if (!force) {
    const gate = await redis(['SET', 'pode:council:gate', '1', 'NX', 'EX', Math.max(60, BRAIN.everyMin * 60)]);
    if (gate !== 'OK') return { skipped: 'too soon' };
  }
  const lock = await redis(['SET', 'pode:council:lock', '1', 'NX', 'EX', 120]);
  if (lock !== 'OK') return { skipped: 'council already running' };
  try {
    const ctx = await gather();

    // circuit breaker
    if (BRAIN.maxDrawdownPct > 0 && ctx.bal0 > 0n) {
      const floor = (ctx.bal0 * BigInt(Math.round((100 - BRAIN.maxDrawdownPct) * 100))) / 10000n;
      if (ctx.bal.tokenRaw < floor) {
        await setPaused(`circuit breaker: balance fell over ${BRAIN.maxDrawdownPct}% today`);
        await log({ type: 'pause', reason: 'circuit breaker tripped' });
        return { skipped: 'circuit breaker tripped' };
      }
    }
    if (ctx.remaining <= 0n || ctx.perTx <= 0n) return { skipped: 'no budget left today' };

    const text = await askModel({
      system: COUNCIL_SYSTEM,
      model: BRAIN.model,
      maxTokens: 400,
      messages: [{ role: 'user', content: `bean council data (numbers only):\n${JSON.stringify(ctx.view)}` }],
    });
    const plan = parsePlan(text);
    const actions = validate(plan, ctx);
    const reason = plan.reason || 'pode thought about it.';
    const done = [];
    for (const a of actions) {
      try {
        const r = await act(a, ctx, reason);
        if (r) done.push(r);
      } catch (e) {
        console.error('council action failed', e.message);
      }
    }
    await log({ type: 'council', reason, actions: done.length, asked: plan.actions.length, dryrun: POLICY.mode === 'dryrun' });

    // pode says something about it in his room (shared mind, signed)
    if (plan.say) {
      const say = /^listen to me, bean gang\./i.test(plan.say) ? plan.say : `listen to me, bean gang. ${plan.say}`;
      const mind = { id: crypto.randomUUID(), say: say.slice(0, 200), action: done.length ? 'power_up' : 'look_at_visitor', emotion: 'neutral', announce: true, ts: Date.now() };
      mind.signed = signReply({ kind: 'thought', say: mind.say, ts: mind.ts, id: mind.id });
      await redis(['SET', 'pode:mind', JSON.stringify(mind), 'EX', 86400]);
    }
    return { reason, say: plan.say, done };
  } finally {
    await redis(['DEL', 'pode:council:lock']);
  }
}
