// What pode keeps tabs on: market + holder numbers, read out sparingly in chat.
// Numbers only: nothing here (or in how pode uses it) predicts, advises or tells anyone to trade.
//
//   marketMetrics()  live-ish (cached 10 min): price, market cap, liquidity, 24h volume, buys/sells,
//                    holder counts, top-10 share, and change since yesterday's snapshot
//   dailyMetrics()   run by the daily cron: hold-time stats from a sample of 1M+ holders
//                    (reading every holder's history is too slow to do live) + today's snapshot
import { PublicKey } from '@solana/web3.js';
import { hasRedis, redis } from './_lib.js';
import { conn, MINT, mintInfo, toUi, toRaw, podeAddress } from './_solana.js';
import { getMarket } from './_price.js';
import { scanHolding, excludedReason } from './_holding.js';

const DAY = 86400_000;
const day = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
const num = (k, d) => (Number.isFinite(Number(process.env[k])) && process.env[k] !== '' && process.env[k] !== undefined ? Number(process.env[k]) : d);
const MIN_BIG = num('GOV_MIN_VOTE', num('AIRDROP_MIN_HOLD', 1_000_000));

/** every wallet's total balance (wallets only: pools/vaults/pode are left out of the counts) */
async function holderStats() {
  const { programId, decimals, supplyRaw } = await mintInfo();
  const filters = [{ memcmp: { offset: 0, bytes: MINT.toBase58() } }];
  if (programId.toBase58() === 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') filters.push({ dataSize: 165 });
  const accts = await conn().getProgramAccounts(programId, { filters, dataSlice: { offset: 32, length: 40 }, commitment: 'confirmed' });
  const by = new Map();
  for (const a of accts) {
    const d = a.account.data;
    if (!d || d.length < 40) continue;
    const amt = d.readBigUInt64LE(32);
    if (amt === 0n) continue;
    const owner = new PublicKey(d.subarray(0, 32)).toBase58();
    by.set(owner, (by.get(owner) || 0n) + amt);
  }
  const bigRaw = toRaw(MIN_BIG, decimals);
  // what's left out, counted so the gap to explorers' holder counts can be explained
  const left = { programOwned: 0, pode: 0, excludeList: 0 };
  for (const [o] of by) { const r = excludedReason(o); if (!r) continue; if (/program-owned/.test(r)) left.programOwned++; else if (/pode's own/.test(r)) left.pode++; else left.excludeList++; }
  // which programs own the program-owned accounts (pools, locks, escrows...), so the left-out count can be explained
  try {
    const po = [...by].filter(([o]) => /program-owned/.test(excludedReason(o) || ''));
    const infos = [];
    for (let i = 0; i < po.length; i += 100) infos.push(...(await conn().getMultipleAccountsInfo(po.slice(i, i + 100).map(([o]) => new PublicKey(o)))));
    const progs = {};
    po.forEach(([o, v], i) => { const k = infos[i]?.owner?.toBase58() || 'no account'; const g = (progs[k] ||= { n: 0, raw: 0n }); g.n++; g.raw += v; });
    left.programs = Object.fromEntries(Object.entries(progs).sort((x, y) => y[1].n - x[1].n).map(([k, g]) => [k, { n: g.n, pctSupply: supplyRaw > 0n ? Number((g.raw * 10000n) / supplyRaw) / 100 : null }]));
  } catch { /* the counts are enough */ }
  const wallets = [...by].filter(([o]) => !excludedReason(o)).sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0));
  const top10 = wallets.slice(0, 10).reduce((s, [, v]) => s + v, 0n);
  return {
    holders: wallets.length,
    allHolders: by.size, tokenAccounts: accts.length, left,
    bigHolders: wallets.filter(([, v]) => v >= bigRaw).length,
    top10Pct: supplyRaw > 0n ? Number((top10 * 10000n) / supplyRaw) / 100 : null,
    bigList: wallets.filter(([, v]) => v >= bigRaw).map(([o]) => o),
  };
}

export async function marketMetrics({ fresh = false } = {}) {
  if (hasRedis && !fresh) {
    const c = await redis(['GET', 'pode:metrics']).catch(() => null);
    if (c) return JSON.parse(c);
  }
  let holdersError = null;
  let [m, h] = await Promise.all([getMarket().catch(() => null), holderStats().catch((e) => { holdersError = String(e?.message || e).slice(0, 200); return null; })]);
  // a failed holder read (a busy RPC) keeps the last good count rather than blanking the ticker
  if (hasRedis) {
    if (h) await redis(['SET', 'pode:metrics:holders:last', JSON.stringify({ ...h, bigList: undefined, at: Date.now() }), 'EX', 3 * 86400]).catch(() => {});
    else h = JSON.parse((await redis(['GET', 'pode:metrics:holders:last']).catch(() => null)) || 'null');
  }
  const hold = hasRedis ? JSON.parse((await redis(['GET', 'pode:metrics:hold']).catch(() => null)) || 'null') : null;
  const prev = hasRedis ? JSON.parse((await redis(['GET', `pode:metrics:day:${day(Date.now() - DAY)}`]).catch(() => null)) || 'null') : null;
  const out = {
    at: Date.now(),
    priceUsd: m?.priceUsd ?? null,
    marketCapUsd: m?.marketCapUsd ?? null,
    liquidityUsd: m?.liquidityUsd ?? null,
    volume24hUsd: m?.volume24hUsd ?? null,
    buys24h: m?.buys24h ?? null,
    sells24h: m?.sells24h ?? null,
    holders: h?.holders ?? null,
    allHolders: h?.allHolders ?? null, // every owner with a balance, pools, locks and pode included (what explorers count)
    holdersLeftOut: h?.left ?? null,
    ...(holdersError ? { holdersError, holdersAt: h?.at ?? null } : {}),
    bigHolders: h?.bigHolders ?? null,
    top10Pct: h?.top10Pct ?? null,
    hold: hold ? { medianDays: hold.medianDays, avgDays: hold.avgDays, sample: hold.sample, at: hold.at } : null,
    sinceYesterday: prev ? {
      holders: h && prev.holders != null ? h.holders - prev.holders : null,
      marketCapPct: m?.marketCapUsd && prev.marketCapUsd ? Math.round(((m.marketCapUsd - prev.marketCapUsd) / prev.marketCapUsd) * 1000) / 10 : null,
    } : null,
  };
  if (hasRedis) await redis(['SET', 'pode:metrics', JSON.stringify(out), 'EX', 600]).catch(() => {});
  return out;
}

/** daily: hold-time stats from a sample of 1M+ holders, and keep today's numbers for tomorrow's "since yesterday" */
export async function dailyMetrics({ sample = num('PODE_HOLD_SAMPLE', 30), budgetMs = 35000 } = {}) {
  const t0 = Date.now();
  if (!hasRedis) return { skipped: 'no redis' };
  const h = await holderStats();
  const m = await getMarket({ fresh: true }).catch(() => null);
  await redis(['SET', `pode:metrics:day:${day()}`, JSON.stringify({ holders: h.holders, bigHolders: h.bigHolders, marketCapUsd: m?.marketCapUsd ?? null }), 'EX', 8 * 86400]);
  const { decimals } = await mintInfo();
  const pick = [...h.bigList].sort(() => Math.random() - 0.5).slice(0, sample);
  const days = [];
  // three wallets at a time, and no new ones once the time is up: a busy chain gives a smaller sample, not a run that never ends
  const slow = (w) => { let t; return Promise.race([scanHolding(w, toRaw(MIN_BIG, decimals)).catch(() => null), new Promise((ok) => { t = setTimeout(() => ok(null), 9000); })]).finally(() => clearTimeout(t)); };
  for (let i = 0; i < pick.length && Date.now() - t0 < budgetMs - 9000; i += 3) {
    const batch = await Promise.all(pick.slice(i, i + 3).map(slow));
    for (const s of batch) if (s?.holdingSince) days.push((Date.now() - s.holdingSince) / DAY);
  }
  if (days.length < Math.min(5, pick.length)) return { holders: h.holders, hold: null };
  days.sort((a, b) => a - b);
  const hold = {
    medianDays: Math.round(days[Math.floor(days.length / 2)] * 10) / 10,
    avgDays: Math.round((days.reduce((a, b) => a + b, 0) / days.length) * 10) / 10,
    sample: days.length,
    at: Date.now(),
  };
  await redis(['SET', 'pode:metrics:hold', JSON.stringify(hold)]);
  await redis(['DEL', 'pode:metrics']);
  return { holders: h.holders, hold };
}

const usd = (v) => (v == null ? null : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}k` : `$${Math.round(v)}`);

/** compact line for pode's prompt */
export function metricsLine(x) {
  if (!x) return '';
  const parts = [
    x.marketCapUsd != null ? `market cap ${usd(x.marketCapUsd)}` : null,
    x.volume24hUsd != null ? `24h volume ${usd(x.volume24hUsd)}` : null,
    x.buys24h != null && x.sells24h != null ? `24h trades ${x.buys24h} buys / ${x.sells24h} sells` : null,
    x.liquidityUsd != null ? `liquidity ${usd(x.liquidityUsd)}` : null,
    x.holders != null ? `${x.holders.toLocaleString('en-US')} holders` : null,
    x.bigHolders != null ? `${x.bigHolders} holding ${(MIN_BIG / 1e6).toLocaleString('en-US')}M+` : null,
    x.top10Pct != null ? `top 10 wallets hold ${x.top10Pct}%` : null,
    x.hold ? `1M+ holders have held a median ${x.hold.medianDays} days (sample of ${x.hold.sample})` : null,
    x.sinceYesterday?.holders != null ? `holders ${x.sinceYesterday.holders >= 0 ? '+' : ''}${x.sinceYesterday.holders} since yesterday` : null,
    x.sinceYesterday?.marketCapPct != null ? `market cap ${x.sinceYesterday.marketCapPct >= 0 ? '+' : ''}${x.sinceYesterday.marketCapPct}% since yesterday` : null,
  ].filter(Boolean);
  return parts.join(', ');
}
