// Verified on-chain feeds + the cached public chain state every visitor polls.
import { hasRedis, redis, pipeline } from './_lib.js';
import {
  chainEnabled, podeAddress, MINT, SYMBOL, parseFeed, recentPodeSignatures,
  podeBalances, mintActivity, mintInfo, walletTokenBalance, conn } from './_solana.js';
import { onFeed, ledger, publicPolicy } from './_treasury.js';
import { publicAirdrop } from './_airdrop.js';

const MIN_SOL = Number(process.env.PODE_MIN_FEED_SOL || 0.001);
const MIN_TOKENS = Number(process.env.PODE_MIN_FEED_TOKENS || 1);
const STATE_TTL_MS = 15_000;
const memSeen = new Set();
let memState = null;

export function feedPresets() {
  const parse = (v, d) => String(v || d).split(',').map(Number).filter((n) => n > 0).slice(0, 4);
  return {
    token: parse(process.env.PODE_FEED_PRESETS_TOKENS, '1000,10000,100000'),
    sol: parse(process.env.PODE_FEED_PRESETS_SOL, '0.001,0.01'),
    minSol: MIN_SOL,
    minTokens: MIN_TOKENS,
  };
}

/** mark a signature as handled. true if this call claimed it first */
async function claim(sig) {
  if (hasRedis) {
    const r = await redis(['SET', `pode:seen:${sig}`, '1', 'NX', 'EX', 60 * 60 * 24 * 30]);
    return r === 'OK';
  }
  if (memSeen.has(sig)) return false;
  memSeen.add(sig);
  if (memSeen.size > 5000) memSeen.clear();
  return true;
}

async function isSeen(sigs) {
  if (!hasRedis) return sigs.map((s) => memSeen.has(s));
  const res = await pipeline(sigs.map((s) => ['EXISTS', `pode:seen:${s}`]));
  return res.map((x) => x === 1);
}

/**
 * verify + record one signature.
 * returns the feed (with any treasury actions), null if it isn't a feed,
 * undefined if the transaction isn't confirmed yet, or { duplicate: true }.
 */
export async function processFeed(sig) {
  if ((await isSeen([sig]))[0]) return { duplicate: true };
  const feed = await parseFeed(sig);
  if (feed === undefined) return undefined;
  if (!(await claim(sig))) return { duplicate: true }; // someone else got here first
  if (!feed) return null;
  if (feed.kind === 'sol' && feed.amount < MIN_SOL) return null;
  if (feed.kind === 'token' && feed.amount < MIN_TOKENS) return null;
  feed.actions = await onFeed(feed).catch((e) => (console.error(e), []));
  // bean back: the council remembers who fed and how much (dynamic import: no load-order cycle)
  await import('./_gov.js').then((g) => g.recordFeed(feed)).catch((e) => console.error('bean back ledger', e.message));
  if (hasRedis) {
    await pipeline([
      ['LPUSH', 'pode:feeds', JSON.stringify(feed)],
      ['LTRIM', 'pode:feeds', 0, 29],
      ['INCR', 'pode:stat:onchain_feed'],
      // what each wallet gave today; the bean council can never give back more than this
      ...(feed.kind === 'token' ? [
        ['INCRBY', `pode:given:${feed.from}:${new Date().toISOString().slice(0, 10)}`, feed.amountRaw],
        ['EXPIRE', `pode:given:${feed.from}:${new Date().toISOString().slice(0, 10)}`, 172800],
      ] : []),
    ]);
  } else {
    memFeeds.unshift(feed);
    memFeeds.length = Math.min(memFeeds.length, 30);
  }
  return feed;
}
const memFeeds = [];

async function recentFeeds() {
  if (!hasRedis) return memFeeds.slice(0, 12);
  return ((await redis(['LRANGE', 'pode:feeds', 0, 11])) || []).map((s) => JSON.parse(s));
}

export async function diaryEntries(n = 5) {
  if (!hasRedis) return [];
  return ((await redis(['LRANGE', 'pode:chaindiary', 0, n - 1])) || []).map((s) => JSON.parse(s));
}

/** look for anything new sent to pode (from our UI or straight from any wallet) */
async function scanIncoming() {
  const sigs = (await recentPodeSignatures(20)).map((s) => s.signature);
  if (!sigs.length) return;
  const seen = await isSeen(sigs);
  const fresh = sigs.filter((_, i) => !seen[i]).slice(0, 8);
  for (const s of fresh.reverse()) {
    try { await processFeed(s); } catch (e) { console.error('feed parse failed', s, e.message); }
  }
}

/** the dev's wallet, shown publicly: balances and any Lean pools the keeper marked as the dev's */
export const DEV_WALLET = (process.env.PODE_DEV_WALLET || '').trim() || null;
/** read a Lean pool (read-only Lean tool) and cache it the same way the keeper desk does */
async function readDevPool(pool) {
  if (hasRedis && (await redis(['SET', `pode:dev:poolread:${pool}`, '1', 'NX', 'EX', 120])) !== 'OK') return null;
  const { leanCall } = await import('./_lean.js');
  const raw = await leanCall('get_v2_pool', { pool }, { timeoutMs: 5000 });
  const readPool = await import('./_private/desks.js').then((d) => d.readPool).catch(() => null);
  const parsed = readPool ? readPool(raw, MINT.toBase58()) : null;
  const snap = { at: Date.now(), parsed, raw: JSON.stringify(raw).slice(0, 4000) };
  if (hasRedis) await redis(['SET', `pode:kd:lean:snap:${pool}`, JSON.stringify(snap)]);
  return snap;
}

async function devState() {
  if (!DEV_WALLET) return null;
  const { PublicKey } = await import('@solana/web3.js');
  const [sol, token] = await Promise.all([
    conn().getBalance(new PublicKey(DEV_WALLET)).then((l) => l / 1e9).catch(() => null),
    walletTokenBalance(DEV_WALLET).catch(() => null),
  ]);
  // pools listed from the keeper desk, plus any in PODE_DEV_POOLS (comma-separated addresses)
  const listed = {};
  for (const a of String(process.env.PODE_DEV_POOLS || '').split(/[\s,]+/).filter(Boolean)) listed[a] = { venue: 'lean', otherToken: 'SOL' };
  if (hasRedis) {
    const f = (await redis(['HGETALL', 'pode:dev:pools']).catch(() => [])) || [];
    for (let i = 0; i < f.length; i += 2) listed[f[i]] = JSON.parse(f[i + 1]);
  }
  const pools = [];
  for (const [pool, p] of Object.entries(listed)) {
    let snap = hasRedis ? JSON.parse((await redis(['GET', `pode:kd:lean:snap:${pool}`]).catch(() => null)) || 'null') : null;
    if (!snap || Date.now() - snap.at > 10 * 60 * 1000) snap = (await readDevPool(pool).catch(() => null)) || snap;
    pools.push({ pool, venue: p.venue || 'lean', addedAt: p.addedAt || null, podeReserve: snap?.parsed?.podeReserve ?? null, otherReserve: snap?.parsed?.otherReserve ?? null, otherToken: p.otherToken || 'SOL', readAt: snap?.at ?? null });
  }
  return { wallet: DEV_WALLET, sol, token, pools };
}

async function buildState() {
  const [bal, activity, mi] = await Promise.all([podeBalances(), mintActivity().catch(() => null), mintInfo()]);
  await scanIncoming().catch((e) => console.error('scan', e.message));
  return {
    enabled: true,
    pode: podeAddress().toBase58(),
    mint: MINT.toBase58(),
    symbol: SYMBOL,
    decimals: mi.decimals,
    balances: { sol: bal.sol, token: bal.token },
    supply: bal.supply,
    activity,
    feeds: await recentFeeds(),
    ledger: await ledger(8),
    diary: await diaryEntries(3),
    journal: await (await import('./_diary.js')).journal(7).catch(() => []),
    presets: feedPresets(),
    policy: publicPolicy(),
    airdrop: await publicAirdrop(),
    holderMin: Number(process.env.PODE_HOLDER_MIN || 1),
    dev: await devState().catch(() => null),
    updatedAt: Date.now(),
  };
}

/** cached chain state; only one instance refreshes at a time */
export async function chainState({ force = false } = {}) {
  if (!chainEnabled()) return { enabled: false };
  if (hasRedis) {
    const cached = await redis(['GET', 'pode:chainstate']).catch(() => null);
    const parsed = cached ? JSON.parse(cached) : null;
    if (!force && parsed && Date.now() - parsed.updatedAt < STATE_TTL_MS) return parsed;
    const lock = await redis(['SET', 'pode:chainlock', '1', 'NX', 'EX', 20]);
    if (lock !== 'OK' && parsed) return parsed;
    try {
      const s = await buildState();
      await redis(['SET', 'pode:chainstate', JSON.stringify(s), 'EX', 600]);
      return s;
    } finally {
      await redis(['DEL', 'pode:chainlock']);
    }
  }
  if (!force && memState && Date.now() - memState.updatedAt < STATE_TTL_MS) return memState;
  memState = await buildState();
  return memState;
}

/** one-line summary for pode's prompt */
export function chainSummary(s) {
  if (!s?.enabled) return '';
  const feeds = (s.feeds || []).slice(0, 3).map((f) => {
    const ago = Math.round((Date.now() - f.ts) / 60000);
    const who = `${f.from.slice(0, 4)}…${f.from.slice(-4)}`;
    return `${who} fed ${f.amount} ${f.kind === 'sol' ? 'SOL' : s.symbol} ${ago}m ago${f.note ? ` with a note: "${f.note}"` : ''}`;
  });
  return [
    `your wallet holds ${s.balances.sol.toFixed(4)} SOL and ${Math.round(s.balances.token).toLocaleString('en-US')} ${s.symbol} beans`,
    s.activity ? `the pond (your token's activity on solana) feels ${s.activity.level}` : null,
    feeds.length ? `recent on-chain feeds: ${feeds.join('; ')}` : 'no one has fed you on-chain recently',
  ].filter(Boolean).join('. ');
}
