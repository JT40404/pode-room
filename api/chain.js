// GET -> pode's public on-chain state (wallet, balances, recent feeds,
// treasury ledger, on-chain diary, feed presets). Cached ~15s server-side.
import { chainState } from './_feeds.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'public, s-maxage=10, stale-while-revalidate=20');
  try {
    return res.status(200).json(await chainState());
  } catch (err) {
    console.error(err);
    return res.status(200).json({ enabled: false, error: 'chain unavailable' });
  }
}
