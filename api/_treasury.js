// pode's spending rules. The AI never decides anything here: amounts,
// recipients and limits are all fixed by these env settings and enforced in code.
//
// PODE_SPEND_MODE   off (default) | dryrun (log what would happen) | keeper (queue it; the keeper signs
//                   each action in their own wallet, the site never holds the key) | live (site signs)
// Everything below defaults to 0 = never.
import { hasRedis, redis, pipeline } from './_lib.js';
import {
  canSign, podeAddress, podeBalances, sendFromPode, burnIx, rewardIx, memoIx,
  mintInfo, toRaw, toUi, short,
} from './_solana.js';
import crypto from 'node:crypto';

const num = (k, d = 0) => (Number.isFinite(Number(process.env[k])) && process.env[k] !== '' ? Number(process.env[k]) : d);

export const POLICY = {
  mode: ['dryrun', 'keeper', 'live'].includes((process.env.PODE_SPEND_MODE || '').toLowerCase()) ? process.env.PODE_SPEND_MODE.toLowerCase() : 'off',
  // rules = fixed per-feed rules below. judgment = pode decides at his bean council (api/_judgment.js)
  style: (process.env.PODE_SPEND_STYLE || 'rules').toLowerCase() === 'judgment' ? 'judgment' : 'rules',
  burnPctOfFeed: Math.min(num('PODE_BURN_PCT_OF_FEED'), 100), // % of each token feed pode burns
  burnMaxPerDay: num('PODE_BURN_MAX_PER_DAY'), // tokens
  rewardOneIn: num('PODE_REWARD_ONE_IN'), // 1 in N feeds gets a reward. 0 = never
  rewardAmount: num('PODE_REWARD_AMOUNT'), // tokens per reward
  rewardMaxPerDay: num('PODE_REWARD_MAX_PER_DAY'), // tokens per day, all wallets
  rewardMaxPerWalletPerDay: num('PODE_REWARD_MAX_PER_WALLET_PER_DAY', 1), // rewards per wallet per day
  maxPerTx: num('PODE_SPEND_MAX_PER_TX'), // hard cap for any single burn/reward, tokens
  solReserve: num('PODE_SOL_RESERVE', 0.02), // never spend if pode's SOL for fees is below this
  keepPctSupply: Math.min(Math.max(0, num('PODE_KEEP_PCT_SUPPLY', 0.33)), 100), // pode always keeps at least this % of total supply (0.33%)
};

/** the pode pode must never go under: PODE_KEEP_PCT_SUPPLY of total supply (raw units) */
export const floorRaw = (supplyRaw) => (BigInt(supplyRaw || 0) * BigInt(Math.round(POLICY.keepPctSupply * 100))) / 10000n;

/** how much pode pode can still move without going under his floor (raw units) */
export function spendableRaw(bal, alreadyPlannedRaw = 0n) {
  const left = BigInt(bal.tokenRaw) - floorRaw(bal.supplyRaw) - alreadyPlannedRaw;
  return left > 0n ? left : 0n;
}

const MOVES_PODE = new Set(['burn', 'reward', 'airdrop', 'lock', 'lp', 'mainpool', 'drip', 'bounty', 'beanback']);

/** spending only ever runs with shared counters (redis) and a signing key */
export const spendingActive = () => POLICY.mode !== 'off' && hasRedis && (POLICY.mode === 'keeper' ? !!podeAddress() : canSign());

export const day = () => new Date().toISOString().slice(0, 10);

/** atomically reserve `raw` against a daily cap; returns a release fn or null if over cap */
export async function reserve(bucket, raw, capRaw) {
  if (capRaw <= 0n || raw <= 0n) return null;
  const key = `pode:spent:${bucket}:${day()}`;
  const [total] = await pipeline([['INCRBY', key, raw.toString()], ['EXPIRE', key, 172800]]);
  if (BigInt(total) > capRaw) {
    await redis(['DECRBY', key, raw.toString()]);
    return null;
  }
  return () => redis(['DECRBY', key, raw.toString()]);
}

export async function log(entry) {
  const e = JSON.stringify({ ts: Date.now(), ...entry });
  await pipeline([['LPUSH', 'pode:ledger', e], ['LTRIM', 'pode:ledger', 0, 49]]);
}

export async function ledger(n = 10) {
  if (!hasRedis) return [];
  try {
    return ((await redis(['LRANGE', 'pode:ledger', 0, n - 1])) || []).map((s) => JSON.parse(s));
  } catch {
    return [];
  }
}

export async function execute(kind, ixs, { amount, to, feedSig, reason, extraSigners = [], extra = {} }) {
  const ts = Date.now();
  // pre-flight: every program this transaction calls must still be the code that was approved
  const { preflight, programsOf } = await import('./_preflight.js');
  const pf = await preflight(programsOf(ixs || [])).catch((e) => ({ ok: false, results: [{ status: 'error', detail: e.message }] }));
  if (!pf.ok) {
    const bad = pf.results.filter((r) => r.status !== 'ok' && r.status !== 'baseline');
    const why = `pre-flight: ${bad.map((b) => `${b.name || (b.id ? b.id.slice(0, 6) + '…' : 'program')} ${b.status}`).join(', ')}`.slice(0, 80);
    if (POLICY.mode !== 'dryrun') {
      await redis(['SET', 'pode:paused', why]); // fail closed: nothing moves until the keeper looks
      await log({ type: 'pause', reason: why, ts });
      throw new Error(why);
    }
    extra = { ...extra, preflight: why }; // test mode: record that live would have been blocked
  }
  // the floor: pode never goes under PODE_KEEP_PCT_SUPPLY of total supply, whatever asked for this
  if (MOVES_PODE.has(kind) && Number(amount) > 0) {
    const bal = await podeBalances().catch((e) => { if (POLICY.mode !== 'dryrun') throw new Error(`couldn't read pode's wallet to check his floor: ${e.message}`); return null; });
    if (!bal) extra = { ...extra, floor: 'unchecked (wallet unreadable)' };
    else {
    const { decimals } = await mintInfo();
    const planned = POLICY.mode === 'keeper' ? await import('./_keeperq.js').then((m) => m.plannedRaw(decimals)).catch(() => 0n) : 0n;
    if (toRaw(amount, decimals) > spendableRaw(bal, planned)) {
      const why = `floor: pode keeps at least ${POLICY.keepPctSupply}% of supply (${Math.floor(toUi(floorRaw(bal.supplyRaw), decimals)).toLocaleString('en-US')} pode). this would go under it.`;
      if (POLICY.mode !== 'dryrun') { await log({ type: 'floor_block', kind, amount, to, reason, ts }); throw new Error(why); }
      extra = { ...extra, floor: why }; // test mode: record that live would have been blocked
    }
    }
  }
  if (POLICY.mode === 'dryrun') {
    await log({ type: kind, amount, to, feedSig, reason, dryrun: true, ts, ...extra });
    return { type: kind, amount, to, reason, dryrun: true, ts, ...extra };
  }
  if (POLICY.mode === 'keeper') {
    // pode never signs: the plan waits for the keeper, who signs it in their own wallet
    const { enqueue } = await import('./_keeperq.js');
    const q = await enqueue(kind, ixs, { amount, to, feedSig, reason, extra }, extraSigners);
    await log({ type: kind, amount, to, feedSig, reason, queued: q.id, ts, ...extra });
    return { type: kind, amount, to, reason, queued: q.id, ts, ...extra };
  }
  const bal = await podeBalances();
  if (bal.sol < POLICY.solReserve) throw new Error('sol reserve too low');
  const sig = await sendFromPode(ixs, { extraSigners });
  await log({ type: kind, amount, to, feedSig, reason, sig, ts, ...extra });
  return { type: kind, amount, to, reason, sig, ts, ...extra };
}

/** called once per verified feed (deduped upstream). returns actions taken */
export async function onFeed(feed) {
  if (!spendingActive() || POLICY.style !== 'rules') return [];
  const actions = [];
  const { decimals } = await mintInfo();
  const capTx = toRaw(POLICY.maxPerTx, decimals);
  if (capTx <= 0n) return [];

  // burn part of what pode was fed
  if (feed.kind === 'token' && POLICY.burnPctOfFeed > 0) {
    let raw = (BigInt(feed.amountRaw) * BigInt(Math.round(POLICY.burnPctOfFeed * 100))) / 10000n;
    if (raw > capTx) raw = capTx;
    const release = await reserve('burn', raw, toRaw(POLICY.burnMaxPerDay, decimals));
    if (release) {
      try {
        const amount = toUi(raw, decimals);
        actions.push(await execute('burn', [await burnIx(raw), memoIx(`pode: burned ${amount} beans from ${short(feed.from)}'s gift`, podeAddress())], { amount, feedSig: feed.sig }));
      } catch (e) {
        await release();
        console.error('burn failed', e.message);
      }
    }
  }

  // reward: deterministic from the feed's signature, so anyone can check fairness
  if (POLICY.rewardOneIn > 0 && POLICY.rewardAmount > 0) {
    const roll = parseInt(crypto.createHash('sha256').update(feed.sig).digest('hex').slice(0, 8), 16) % POLICY.rewardOneIn;
    if (roll === 0) {
      let raw = toRaw(POLICY.rewardAmount, decimals);
      if (raw > capTx) raw = capTx;
      const wkey = `pode:rw:${feed.from}:${day()}`;
      const [count] = await pipeline([['INCR', wkey], ['EXPIRE', wkey, 172800]]);
      if (count <= POLICY.rewardMaxPerWalletPerDay) {
        const release = await reserve('reward', raw, toRaw(POLICY.rewardMaxPerDay, decimals));
        if (release) {
          try {
            const ix = await rewardIx(feed.from, raw);
            if (!ix) throw new Error('recipient has no token account');
            const amount = toUi(raw, decimals);
            actions.push(await execute('reward', [ix, memoIx(`pode: thank you ${short(feed.from)} ♪`, podeAddress())], { amount, to: feed.from, feedSig: feed.sig }));
          } catch (e) {
            await release();
            await redis(['DECR', wkey]);
            console.error('reward failed', e.message);
          }
        } else {
          await redis(['DECR', wkey]);
        }
      } else {
        await redis(['DECR', wkey]);
      }
    }
  }
  return actions;
}

export function publicPolicy() {
  return {
    mode: spendingActive() ? POLICY.mode : 'off',
    style: POLICY.style,
    burnPctOfFeed: POLICY.style === 'rules' ? POLICY.burnPctOfFeed : 0,
    rewardOneIn: POLICY.style === 'rules' ? POLICY.rewardOneIn : 0,
    rewardAmount: POLICY.rewardAmount,
  };
}

// future treasury actions (buybacks, airdrops, ...) belong here, behind the same caps.
