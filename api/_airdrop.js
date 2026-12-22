// pode's airdrops. Amounts come from this formula only (never from the AI):
//
//   multiplier = 0 below AIRDROP_MIN_DAYS, then rising linearly from 1x to
//                AIRDROP_MAX_MULT x at AIRDROP_FULL_DAYS of unbroken holding
//   amount     = min(lowest balance in the stretch, AIRDROP_BALANCE_CAP)
//                × AIRDROP_RATE_PCT % × multiplier, capped at AIRDROP_PER_WALLET_MAX
//
// Why it's hard to game:
//  - counts the LOWEST balance during the holding stretch, so a last-minute buy adds nothing
//  - the stretch resets whenever the balance dips below AIRDROP_MIN_HOLD, so moving tokens
//    to fresh wallets (splitting / recycling) starts their clock at zero
//  - one claim per wallet per round; tokens only ever go to the wallet that was checked
//  - pools, vaults and other program-owned accounts, pode, and AIRDROP_EXCLUDE are excluded
//  - round budget, optional daily cap, the global pause switch, PODE_SPEND_MODE and the SOL
//    reserve all apply; every send is logged with an on-chain memo
import { hasRedis, redis, pipeline } from './_lib.js';
import { POLICY, spendingActive, execute, day } from './_treasury.js';
import { paused } from './_judgment.js';
import { mintInfo, toRaw, toUi, rewardIx, memoIx, podeAddress, short, podeBalances } from './_solana.js';
import { scanHolding, excludedReason } from './_holding.js';
import { getMarket, tierUsd, usdToTokens } from './_price.js';
import { dripIxs } from './_vest.js';
import { splitShare } from './_roundmath.js';

const num = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(Number(process.env[k])) ? Number(process.env[k]) : d);

/** "25000:5,50000:10,100000:25" -> [{ mcap: 25000, usd: 5 }, ...] smallest first */
export function parsePayTiers(spec) {
  return String(spec).split(',').map((p) => p.split(':').map((x) => Number(String(x).trim())))
    .filter(([m, u]) => m > 0 && u > 0).map(([mcap, usd]) => ({ mcap, usd })).sort((a, b) => a.mcap - b.mcap);
}
/** "1000000:1,5000000:1.5,20000000:2" -> [{ min, mult }] smallest first */
export function parseSizeBands(spec) {
  return String(spec).split(',').map((p) => p.split(':').map((x) => Number(String(x).trim())))
    .filter(([m, k]) => m > 0 && k > 0).map(([min, mult]) => ({ min, mult })).sort((a, b) => a.min - b.min);
}
const MODE = (process.env.AIRDROP_MODE || 'tiers').toLowerCase() === 'percent' ? 'percent' : 'tiers';
// market cap when the round opens -> dollars per eligible wallet
const PAY_TIERS = parsePayTiers(process.env.AIRDROP_MCAP_PAYOUT_TIERS || '25000:5,50000:10,100000:25,250000:50,500000:100,1000000:250');

export const AIRDROP = {
  // tiers   = the market cap when the round opens sets $ per wallet (AIRDROP_MCAP_PAYOUT_TIERS);
  //           wallets must hold AIRDROP_MIN_HOLD (lowest balance in their streak) to qualify
  // percent = AIRDROP_RATE_PCT % of your lowest balance (the earlier formula)
  mode: MODE,
  payTiers: PAY_TIERS,
  tierUseMultiplier: String(process.env.AIRDROP_TIER_USE_MULTIPLIER ?? 'true') !== 'false', // loyalty boost on top of tier $
  // holding-amount bands on top of the tier: lowest balance through the streak -> multiplier
  sizeBands: parseSizeBands(process.env.AIRDROP_SIZE_BANDS || '1000000:1,5000000:1.5,20000000:2'),
  minHold: num('AIRDROP_MIN_HOLD', MODE === 'tiers' ? 1_000_000 : 1000),
  minDays: num('AIRDROP_MIN_DAYS', 3),
  fullDays: Math.max(num('AIRDROP_FULL_DAYS', 60), num('AIRDROP_MIN_DAYS', 3) + 1),
  maxMult: Math.max(1, num('AIRDROP_MAX_MULT', 3)),
  ratePct: Math.min(num('AIRDROP_RATE_PCT', 1), 100),
  balanceCap: num('AIRDROP_BALANCE_CAP', 10_000_000),
  perWalletMax: num('AIRDROP_PER_WALLET_MAX', MODE === 'tiers' ? 0 : 100_000), // tokens. 0 = no extra cap (tiers already cap it)
  minPayout: num('AIRDROP_MIN_PAYOUT', 10),
  maxPerDay: num('AIRDROP_MAX_PER_DAY', 0), // 0 = only the round budget limits it
  // dollar settings (used when a round is opened in dollars)
  perWalletMaxUsd: num('AIRDROP_PER_WALLET_MAX_USD', 0), // 0 = use AIRDROP_PER_WALLET_MAX tokens
  dailyPctOfLiquidity: num('AIRDROP_DAILY_PCT_OF_LIQUIDITY', 1.5), // daily cap = this % of pool liquidity
  roundMaxTokens: num('AIRDROP_ROUND_MAX_TOKENS', 0), // optional extra ceiling per round. 0 = off
  // the hard cap that always applies: nothing beyond what's actually in pode's (airdrop) wallet
};

async function walletRaw() {
  return (await podeBalances()).tokenRaw;
}

const DAY = 86400000;

/* ---------------------------------------------------------------- rounds (set by the owner via /api/admin) */

export async function getRound() {
  if (!hasRedis) return null;
  const r = await redis(['GET', 'pode:airdrop:round']).then((s) => (s ? JSON.parse(s) : null)).catch(() => null);
  if (!r) return null;
  const spent = BigInt((await redis(['GET', `pode:ad:spent:${r.id}`])) || 0);
  const { decimals } = await mintInfo();
  const budgetRaw = toRaw(r.budget, decimals);
  let left = budgetRaw > spent ? budgetRaw - spent : 0n;
  const inWallet = await walletRaw().catch(() => null);
  if (inWallet !== null && inWallet < left) left = inWallet; // can never promise more than the wallet holds
  const now = Date.now();
  return {
    ...r,
    open: !r.closed && now >= (r.start || 0) && now < (r.end || Infinity),
    remaining: toUi(left, decimals),
    remainingUsd: r.priceUsd ? Math.round(toUi(left, decimals) * r.priceUsd) : null,
    claimed: Number((await redis(['GET', `pode:ad:count:${r.id}`])) || 0),
  };
}

/**
 * Open a round. Budget options:
 *   {}               -> everything currently in pode's wallet (the default)
 *   { usd }          -> that many dollars of tokens at the price locked now
 *   { auto: true }   -> dollars from AIRDROP_TIERS at today's market cap
 *   { budget }       -> that many tokens
 * Whatever is chosen is capped at the wallet's balance, now and again at every claim.
 * The price is always locked at opening (tier payouts are in dollars).
 */
export async function setRound({ id, budget, usd, auto, start, end, dripDays, split = null }) {
  if (!/^[a-z0-9-]{1,32}$/i.test(String(id || ''))) throw new Error('round id: letters, numbers, dashes');
  const r = { id: String(id), start: start ? Date.parse(start) : Date.now(), end: end ? Date.parse(end) : null, closed: false };
  if (r.end && !(r.end > r.start)) throw new Error('end must be after start');
  const { decimals } = await mintInfo();
  const walletTokens = toUi(await walletRaw(), decimals);
  if (!(walletTokens > 0)) throw new Error('pode\'s wallet holds no tokens to airdrop');

  // council rounds split a pode amount by the round's snapshot: no price or market cap needed
  const needPrice = !split && (MODE === 'tiers' || usd !== undefined || auto);
  const m = needPrice ? await getMarket({ fresh: true }) : null;
  if (!split && MODE === 'tiers' && !payTier(m.marketCapUsd)) {
    throw new Error(`market cap is $${Math.round(m.marketCapUsd).toLocaleString('en-US')}: below the first payout tier ($${AIRDROP.payTiers[0]?.mcap.toLocaleString('en-US')})`);
  }
  let tokens;
  let source;
  if (auto) {
    const target = tierUsd(m.marketCapUsd);
    if (!(target > 0)) throw new Error(`tiers say no airdrop at a $${Math.round(m.marketCapUsd).toLocaleString('en-US')} market cap`);
    tokens = usdToTokens(target, m.priceUsd);
    source = `auto ($${target})`;
  } else if (usd !== undefined) {
    if (!(Number(usd) > 0)) throw new Error('usd must be > 0');
    tokens = usdToTokens(Number(usd), m.priceUsd);
    source = `$${Number(usd)}`;
  } else if (budget !== undefined) {
    if (!(Number(budget) > 0)) throw new Error('budget must be > 0 (tokens)');
    tokens = Number(budget);
    source = 'tokens';
  } else {
    tokens = walletTokens;
    source = 'whole wallet';
  }
  const cappedBy = [];
  if (tokens > walletTokens) { tokens = walletTokens; cappedBy.push('wallet balance'); }
  if (AIRDROP.roundMaxTokens > 0 && tokens > AIRDROP.roundMaxTokens) { tokens = AIRDROP.roundMaxTokens; cappedBy.push('AIRDROP_ROUND_MAX_TOKENS'); }
  Object.assign(r, {
    budget: Math.floor(tokens),
    source,
    cappedBy,
    walletAtOpen: walletTokens,
    priceUsd: m?.priceUsd ?? null,
    marketCapUsd: m?.marketCapUsd ?? null,
    liquidityUsd: m?.liquidityUsd ?? null,
    usd: m ? Math.round(Math.floor(tokens) * m.priceUsd) : null,
    perWalletMax: m && AIRDROP.perWalletMaxUsd > 0 ? usdToTokens(AIRDROP.perWalletMaxUsd, m.priceUsd) : AIRDROP.perWalletMax,
    dailyMax: m?.liquidityUsd && AIRDROP.dailyPctOfLiquidity > 0 ? usdToTokens((m.liquidityUsd * AIRDROP.dailyPctOfLiquidity) / 100, m.priceUsd) : AIRDROP.maxPerDay,
    mode: split ? 'split' : MODE,
    split: split || undefined,
    payTier: !split && MODE === 'tiers' ? payTier(m.marketCapUsd) : null,
    // drip: each claim is paid out a slice per day over this many days instead of all at once
    dripDays: Number(dripDays) >= 2 ? Math.min(365, Math.floor(Number(dripDays))) : null,
  });
  await redis(['SET', 'pode:airdrop:round', JSON.stringify(r)]);
  return r;
}
export async function closeRound() {
  const r = await redis(['GET', 'pode:airdrop:round']).then((s) => (s ? JSON.parse(s) : null));
  if (r) await redis(['SET', 'pode:airdrop:round', JSON.stringify({ ...r, closed: true })]);
  return r;
}

/* ---------------------------------------------------------------- formula */

export function multiplier(days) {
  if (days < AIRDROP.minDays) return 0;
  const k = Math.min(1, (days - AIRDROP.minDays) / (AIRDROP.fullDays - AIRDROP.minDays));
  return 1 + (AIRDROP.maxMult - 1) * k;
}

/** holding-amount multiplier for the lowest balance held through the streak */
export function sizeBand(minBalance) {
  let b = null;
  for (const x of AIRDROP.sizeBands) if (minBalance >= x.min) b = x;
  return b;
}

export function payTier(marketCapUsd) {
  let t = null;
  for (const x of AIRDROP.payTiers) if (marketCapUsd >= x.mcap) t = x;
  return t;
}

/**
 * tiers mode:   $ = tier dollars (by market cap) × loyalty multiplier (hold time)
 *                    × size band (lowest balance held), tokens = $ / priceUsd
 * percent mode: tokens = lowest balance × AIRDROP_RATE_PCT % × multiplier
 * either way capped at perWalletMax tokens (when set)
 */
export function computeAmount(minBalance, days, perWalletMax = AIRDROP.perWalletMax, priceUsd = null, marketCapUsd = null) {
  const mult = multiplier(days);
  const counted = Math.min(minBalance, AIRDROP.balanceCap);
  let amount;
  let usd = null;
  let tierInfo = null;
  let band = null;
  if (AIRDROP.mode === 'tiers') {
    tierInfo = marketCapUsd ? payTier(marketCapUsd) : null;
    if (!tierInfo || mult <= 0 || counted < AIRDROP.minHold) return { mult: Math.round(mult * 100) / 100, counted, amount: 0, usd: 0, payTier: tierInfo, band: null };
    band = sizeBand(minBalance);
    usd = Math.round(tierInfo.usd * (AIRDROP.tierUseMultiplier ? mult : 1) * (band?.mult ?? 1) * 100) / 100;
    amount = priceUsd ? usdToTokens(usd, priceUsd) : 0;
  } else {
    amount = Math.floor(counted * (AIRDROP.ratePct / 100) * mult);
    if (amount < AIRDROP.minPayout) amount = 0;
    usd = priceUsd ? Math.round(amount * priceUsd * 100) / 100 : null;
  }
  if (perWalletMax > 0 && amount > perWalletMax) {
    amount = perWalletMax;
    if (priceUsd) usd = Math.round(amount * priceUsd * 100) / 100;
  }
  return { mult: Math.round(mult * 100) / 100, counted, amount, usd, payTier: tierInfo, band };
}

function tier(days) {
  if (days >= AIRDROP.fullDays) return 'og';
  if (days >= AIRDROP.minDays) return 'holder';
  return 'fresh';
}

/* ---------------------------------------------------------------- check */

async function cachedScan(wallet, maxAgeMs) {
  const key = `pode:hold:${wallet}`;
  if (hasRedis && maxAgeMs > 0) {
    const c = await redis(['GET', key]).catch(() => null);
    if (c) {
      const j = JSON.parse(c);
      if (Date.now() - j.at < maxAgeMs) return { ...j, minRaw: BigInt(j.minRaw), currentRaw: BigInt(j.currentRaw) };
    }
  }
  const { decimals } = await mintInfo();
  const s = await scanHolding(wallet, toRaw(AIRDROP.minHold, decimals));
  const j = { ...s, minRaw: s.minRaw.toString(), currentRaw: s.currentRaw.toString(), at: Date.now() };
  if (hasRedis) await redis(['SET', key, JSON.stringify(j), 'EX', 900]).catch(() => {});
  return { ...j, minRaw: s.minRaw, currentRaw: s.currentRaw };
}

export async function checkWallet(wallet, { maxAgeMs = 10 * 60 * 1000 } = {}) {
  const round = await getRound();
  const base = { wallet, round: round ? { id: round.id, open: round.open, remaining: round.remaining, end: round.end, claimed: round.claimed, usd: round.usd, priceUsd: round.priceUsd } : null, params: AIRDROP };
  const ex = excludedReason(wallet);
  if (ex) return { ...base, eligible: false, reason: ex };

  const s = await cachedScan(wallet, maxAgeMs);
  const { decimals } = await mintInfo();
  const current = toUi(s.currentRaw, decimals);
  const min = toUi(s.minRaw, decimals);
  if (current < AIRDROP.minHold || !s.holdingSince) {
    return { ...base, eligible: false, current, reason: `hold at least ${AIRDROP.minHold.toLocaleString('en-US')} to qualify`, tier: 'none' };
  }
  const days = Math.floor(((Date.now() - s.holdingSince) / DAY) * 10) / 10;
  if (round?.mode === 'split' && round.split) {
    // a council split: your slice of the amount by your balance in the round's snapshot (and your lowest balance
    // since, so selling doesn't keep the old share), scaled by how long you've held
    const snapRaw = await redis(['HGET', `pode:gov:snap:${round.split.snapshot}`, wallet]).catch(() => null);
    const already = hasRedis ? (await redis(['EXISTS', `pode:ad:${round.id}:${wallet}`])) === 1 : false;
    const mult = multiplier(days);
    const capRaw = toRaw(AIRDROP.balanceCap, decimals);
    let counted = snapRaw ? BigInt(snapRaw) : 0n;
    if (s.minRaw < counted) counted = BigInt(s.minRaw);
    if (capRaw > 0n && counted > capRaw) counted = capRaw;
    const raw = splitShare({ budgetRaw: toRaw(round.budget, decimals), countedRaw: counted, totalCountedRaw: round.split.totalCountedRaw, mult, maxMult: AIRDROP.maxMult });
    const amount = toUi(raw, decimals);
    const result = { ...base, current, minBalance: min, counted: toUi(counted, decimals), holdingSince: s.holdingSince, days, truncated: s.truncated,
      multiplier: Math.round(mult * 100) / 100, tier: tier(days), amount, alreadyClaimed: already, split: true, estimate: false };
    if (!snapRaw) return { ...result, eligible: false, reason: `this wallet wasn't in council ${round.split.snapshot}'s snapshot, so it has no share of this airdrop` };
    if (days < AIRDROP.minDays) return { ...result, eligible: false, reason: `held ${days} days. need ${AIRDROP.minDays}. come back in ${Math.ceil(AIRDROP.minDays - days)} days.` };
    if (amount <= 0) return { ...result, eligible: false, reason: 'your share rounds to nothing' };
    return { ...result, eligible: true };
  }
  // price + market cap: the round's locked values; with no round, today's (estimate only)
  const live = round?.priceUsd ? null : await getMarket().catch(() => null);
  const priceUsd = round?.priceUsd ?? live?.priceUsd ?? null;
  const marketCapUsd = round?.marketCapUsd ?? live?.marketCapUsd ?? null;
  const { mult, counted, amount, usd, payTier: pt, band } = computeAmount(min, days, round?.perWalletMax ?? AIRDROP.perWalletMax, priceUsd, marketCapUsd);
  const already = round && hasRedis ? (await redis(['EXISTS', `pode:ad:${round.id}:${wallet}`])) === 1 : false;
  const result = {
    ...base,
    current, minBalance: min, counted, holdingSince: s.holdingSince, days, truncated: s.truncated,
    multiplier: mult, tier: tier(days), amount, alreadyClaimed: already, sizeBand: band,
    amountUsd: usd,
    payTier: pt,
    marketCapUsd,
    nextTier: AIRDROP.mode === 'tiers' && marketCapUsd ? AIRDROP.payTiers.find((x) => x.mcap > marketCapUsd) || null : null,
    estimate: !round?.priceUsd,
  };
  if (days < AIRDROP.minDays) return { ...result, eligible: false, reason: `held ${days} days. need ${AIRDROP.minDays}. come back in ${Math.ceil(AIRDROP.minDays - days)} days.` };
  if (AIRDROP.mode === 'tiers' && min < AIRDROP.minHold) return { ...result, eligible: false, reason: `lowest balance while holding was ${Math.floor(min).toLocaleString('en-US')}. you need ${AIRDROP.minHold.toLocaleString('en-US')} the whole time.` };
  if (AIRDROP.mode === 'tiers' && !pt) return { ...result, eligible: false, reason: marketCapUsd ? `no airdrops below a $${AIRDROP.payTiers[0]?.mcap.toLocaleString('en-US')} market cap` : 'price unavailable right now; try again soon' };
  if (amount <= 0) return { ...result, eligible: false, reason: priceUsd ? 'amount too small to send' : 'price unavailable right now; try again soon' };
  return { ...result, eligible: true };
}

/* ---------------------------------------------------------------- claim */

export async function claim(wallet) {
  const round = await getRound();
  if (!round?.open) return { ok: false, reason: 'no airdrop round is open right now' };
  if (!spendingActive()) return { ok: false, reason: 'pode\'s wallet is not set to send right now' };
  const p = await paused();
  if (p) return { ok: false, reason: `pode's spending is paused (${p})` };

  // fresh scan (≤ 2 min old) so selling after checking doesn't keep the old amount
  const chk = await checkWallet(wallet, { maxAgeMs: 2 * 60 * 1000 });
  if (!chk.eligible) return { ok: false, reason: chk.reason, check: chk };
  if (chk.alreadyClaimed) return { ok: false, reason: 'this wallet already got this round\'s airdrop', check: chk };

  const { decimals } = await mintInfo();
  let raw = toRaw(chk.amount, decimals);

  // one claim per wallet per round
  const lockKey = `pode:ad:${round.id}:${wallet}`;
  if ((await redis(['SET', lockKey, '1', 'NX', 'EX', 60 * 60 * 24 * 365])) !== 'OK') return { ok: false, reason: 'this wallet already got this round\'s airdrop' };

  // round budget (take what's left if the last claim would overflow it)
  const budgetRaw = toRaw(round.budget, decimals);
  const spentKey = `pode:ad:spent:${round.id}`;
  const spent = BigInt(await redis(['INCRBY', spentKey, raw.toString()]));
  if (spent > budgetRaw) {
    const over = spent - budgetRaw;
    await redis(['DECRBY', spentKey, over.toString()]);
    raw -= over;
  }
  // daily cap (from pool liquidity for dollar rounds, or AIRDROP_MAX_PER_DAY)
  const dailyMax = round.dailyMax ?? AIRDROP.maxPerDay;
  let dayKey = null;
  let dailyHit = false;
  if (raw > 0n && dailyMax > 0) {
    dayKey = `pode:ad:day:${day()}`;
    const [d] = await pipeline([['INCRBY', dayKey, raw.toString()], ['EXPIRE', dayKey, 172800]]);
    if (BigInt(d) > toRaw(dailyMax, decimals)) {
      await redis(['DECRBY', dayKey, raw.toString()]);
      await redis(['DECRBY', spentKey, raw.toString()]); // give the round budget back too
      dayKey = null;
      dailyHit = true;
      raw = 0n;
    }
  }
  const undo = async () => {
    await redis(['DEL', lockKey]);
    if (raw > 0n) await redis(['DECRBY', spentKey, raw.toString()]);
    if (dayKey && raw > 0n) await redis(['DECRBY', dayKey, raw.toString()]);
  };
  if (raw <= 0n) {
    await undo();
    return { ok: false, reason: dailyHit ? 'today\'s airdrop allowance is used up. try tomorrow.' : 'this round\'s airdrop budget is used up' };
  }

  // hard cap: never more than pode's wallet actually holds right now
  const inWallet = await walletRaw().catch(() => 0n);
  if (inWallet < raw) {
    const short_ = raw - inWallet;
    await redis(['DECRBY', spentKey, short_.toString()]);
    if (dayKey) await redis(['DECRBY', dayKey, short_.toString()]);
    raw = inWallet;
    if (raw <= 0n) {
      raw = 0n;
      await redis(['DEL', lockKey]);
      return { ok: false, reason: 'the airdrop wallet is empty' };
    }
  }

  try {
    const amount = toUi(raw, decimals);
    if (round.dripDays) {
      // drip: a schedule that pays this wallet a slice a day; nobody can cancel or redirect it
      const d = await dripIxs(wallet, raw, round.dripDays);
      const r = await execute('airdrop', [...d.ixs, memoIx(`pode drip ${round.id}: ${amount} beans to ${short(wallet)} over ${round.dripDays} days. held ${chk.days} days. real one.`, podeAddress())],
        { amount, to: wallet, reason: `drip ${round.dripDays}d · ${chk.tier} · ${chk.days} days · ${chk.multiplier}x`, extraSigners: [d.base], extra: { escrow: d.escrow, dripDays: round.dripDays } });
      await redis(['INCR', `pode:ad:count:${round.id}`]);
      return { ok: true, amount, drip: { days: round.dripDays, perDay: toUi(d.schedule.perPeriod, decimals) }, sig: r.sig || null, dryrun: !!r.dryrun, check: chk };
    }
    const ix = await rewardIx(wallet, raw);
    if (!ix) { await undo(); return { ok: false, reason: 'no token account found for this wallet' }; }
    const r = await execute('airdrop', [ix, memoIx(`pode airdrop ${round.id}: ${amount} beans to ${short(wallet)}. held ${chk.days} days. real one.`, podeAddress())],
      { amount, to: wallet, reason: `${chk.tier} · ${chk.days} days · ${chk.multiplier}x` });
    await redis(['INCR', `pode:ad:count:${round.id}`]);
    return { ok: true, amount, sig: r.sig || null, dryrun: !!r.dryrun, check: chk };
  } catch (e) {
    await undo();
    console.error('airdrop failed', e.message);
    return { ok: false, reason: 'solana hiccup. nothing was sent; try again in a minute.' };
  }
}

export async function publicAirdrop() {
  try {
    const r = await getRound();
    if (!r) return null;
    return {
      id: r.id, open: r.open, remaining: r.remaining, remainingUsd: r.remainingUsd, budget: r.budget, end: r.end, claimed: r.claimed,
      usd: r.usd ?? null, priceUsd: r.priceUsd ?? null, marketCapUsd: r.marketCapUsd ?? null,
      perWalletMax: r.perWalletMax, dailyMax: r.dailyMax,
      mode: spendingActive() ? POLICY.mode : 'off', params: AIRDROP,
    };
  } catch {
    return null;
  }
}
