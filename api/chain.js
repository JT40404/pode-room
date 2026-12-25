// GET -> pode's public on-chain state (wallet, balances, recent feeds,
// treasury ledger, on-chain diary, feed presets). Cached ~15s server-side.
import { chainState } from './_feeds.js';
import { getMarket } from './_price.js';
import { hasRedis, redis } from './_lib.js';

/** ?market=1 -> live market numbers for the site's ticker (price cached 60s, holders from the 10-min metrics) */
async function market() {
  const m = await getMarket();
  const met = hasRedis ? JSON.parse((await redis(['GET', 'pode:metrics']).catch(() => null)) || 'null') : null;
  return {
    priceUsd: m.priceUsd, marketCapUsd: m.marketCapUsd, liquidityUsd: m.liquidityUsd, volume24hUsd: m.volume24hUsd,
    buys24h: m.buys24h, sells24h: m.sells24h, change1hPct: m.change1hPct ?? null, change24hPct: m.change24hPct ?? null,
    pairAddress: m.pairAddress ?? null, dex: m.dex ?? null, holders: met?.holders ?? null, allHolders: met?.allHolders ?? null, holdersLeftOut: met?.holdersLeftOut ?? null, holdersError: met?.holdersError ?? undefined, at: m.at,
  };
}

export default async function handler(req, res) {
  if (req.query?.market) {
    res.setHeader('Cache-Control', 'public, s-maxage=15, stale-while-revalidate=30');
    try { return res.status(200).json({ ok: true, ...(await market()) }); }
    catch (e) { return res.status(200).json({ ok: false, error: 'market data unavailable right now' }); }
  }
  res.setHeader('Cache-Control', 'public, s-maxage=10, stale-while-revalidate=20');
  try {
    return res.status(200).json(await chainState());
  } catch (err) {
    console.error(err);
    return res.status(200).json({ enabled: false, error: 'chain unavailable' });
  }
}
