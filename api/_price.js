// Market data for dollar-denominated budgets.
// Two independent sources (Jupiter + DexScreener). If both answer and they disagree
// by more than PODE_PRICE_MAX_DEVIATION_PCT, nothing is priced: that's either a glitch
// or someone pushing the price, and pode won't size payouts off it.
import { hasRedis, redis } from './_lib.js';
import { MINT, mintInfo, toUi } from './_solana.js';

const MAX_DEV = Number(process.env.PODE_PRICE_MAX_DEVIATION_PCT || 15);
const REQUIRE_BOTH = String(process.env.PODE_PRICE_REQUIRE_BOTH || 'false') === 'true';
const TTL = 60;

async function getJson(url, headers = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(url, { headers, signal: ctl.signal });
    if (!r.ok) throw new Error(`${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

async function jupiter(mint) {
  const key = process.env.JUPITER_API_KEY;
  const j = await getJson(`https://api.jup.ag/price/v3?ids=${mint}`, key ? { 'x-api-key': key } : {});
  const p = Number(j?.[mint]?.usdPrice);
  return p > 0 ? p : null;
}

async function dexscreener(mint) {
  let pairs = await getJson(`https://api.dexscreener.com/tokens/v1/solana/${mint}`).catch(() => null);
  if (!Array.isArray(pairs)) pairs = (await getJson(`https://api.dexscreener.com/latest/dex/tokens/${mint}`))?.pairs || [];
  const mine = pairs.filter((p) => p?.chainId === 'solana' && p?.baseToken?.address === mint && Number(p.priceUsd) > 0);
  if (!mine.length) return null;
  mine.sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0));
  return {
    price: Number(mine[0].priceUsd),
    // SOL per pode from the deepest pode/SOL pair (for weighing SOL against pode)
    solPerPode: (() => { const s = mine.find((p) => p?.quoteToken?.symbol === 'SOL' && Number(p.priceNative) > 0); return s ? Number(s.priceNative) : null; })(),
    liquidityUsd: mine.reduce((s, p) => s + (Number(p.liquidity?.usd) || 0), 0),
    volume24h: mine.reduce((s, p) => s + (Number(p.volume?.h24) || 0), 0),
    buys24h: mine.reduce((s, p) => s + (Number(p.txns?.h24?.buys) || 0), 0),
    sells24h: mine.reduce((s, p) => s + (Number(p.txns?.h24?.sells) || 0), 0),
    // from the deepest pair: price change and its address (for the live chart)
    change1hPct: Number.isFinite(Number(mine[0].priceChange?.h1)) ? Number(mine[0].priceChange.h1) : null,
    change24hPct: Number.isFinite(Number(mine[0].priceChange?.h24)) ? Number(mine[0].priceChange.h24) : null,
    pairAddress: mine[0].pairAddress || null,
    dex: mine[0].dexId || null,
  };
}

/** { priceUsd, marketCapUsd, liquidityUsd, volume24hUsd, sources, at } */
export async function getMarket({ fresh = false } = {}) {
  if (hasRedis && !fresh) {
    const c = await redis(['GET', 'pode:market']).catch(() => null);
    if (c) return JSON.parse(c);
  }
  const mint = MINT.toBase58();
  const [jp, ds] = await Promise.all([jupiter(mint).catch(() => null), dexscreener(mint).catch(() => null)]);
  const prices = [jp, ds?.price].filter((x) => x > 0);
  if (!prices.length) throw new Error('no price source answered');
  if (REQUIRE_BOTH && prices.length < 2) throw new Error('only one price source answered');
  if (prices.length === 2) {
    const dev = (Math.abs(prices[0] - prices[1]) / Math.min(...prices)) * 100;
    if (dev > MAX_DEV) throw new Error(`price sources disagree by ${dev.toFixed(1)}%`);
  }
  const priceUsd = prices.reduce((a, b) => a + b, 0) / prices.length;
  const { supplyRaw, decimals } = await mintInfo();
  const m = {
    priceUsd,
    marketCapUsd: priceUsd * toUi(supplyRaw, decimals),
    liquidityUsd: ds?.liquidityUsd ?? null,
    volume24hUsd: ds?.volume24h ?? null,
    buys24h: ds?.buys24h ?? null,
    sells24h: ds?.sells24h ?? null,
    solPerPode: ds?.solPerPode ?? null,
    change1hPct: ds?.change1hPct ?? null,
    change24hPct: ds?.change24hPct ?? null,
    pairAddress: ds?.pairAddress ?? null,
    dex: ds?.dex ?? null,
    sources: { jupiter: jp, dexscreener: ds?.price ?? null },
    at: Date.now(),
  };
  if (hasRedis) await redis(['SET', 'pode:market', JSON.stringify(m), 'EX', TTL]).catch(() => {});
  return m;
}

/** "250000:0,1000000:2000,*:15000" -> dollars for a round at this market cap */
export function tierUsd(marketCapUsd, spec = process.env.AIRDROP_TIERS || '250000:0,1000000:2000,5000000:5000,20000000:10000,*:15000') {
  for (const part of spec.split(',')) {
    const [cap, usd] = part.split(':').map((s) => s.trim());
    if (cap === '*' || marketCapUsd < Number(cap)) return Number(usd) || 0;
  }
  return 0;
}

export const usdToTokens = (usd, priceUsd) => Math.floor(usd / priceUsd);
