// Feeding pode on-chain.
// POST { step: 'build', wallet, kind: 'token' | 'sol', amount, note? } -> { tx } unsigned, base64
// POST { step: 'confirm', signature } -> { feed } | { pending: true }
// The visitor's wallet signs and sends; this server never sees their keys.
import { PublicKey } from '@solana/web3.js';
import { rateLimit, clientIp, readJson } from './_lib.js';
import { chainEnabled, buildFeedTx } from './_solana.js';
import { processFeed, feedPresets } from './_feeds.js';

const MAX_SOL = Number(process.env.PODE_MAX_FEED_SOL || 1);
const MAX_TOKENS = Number(process.env.PODE_MAX_FEED_TOKENS || 10_000_000);
const SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!chainEnabled()) return res.status(503).json({ error: 'chain not configured' });
  if (!(await rateLimit('feed', clientIp(req), 20))) return res.status(429).json({ error: 'slow down' });

  const body = readJson(req);
  try {
    if (body.step === 'build') {
      let wallet;
      try { wallet = new PublicKey(String(body.wallet)).toBase58(); } catch { return res.status(400).json({ error: 'bad wallet' }); }
      const kind = body.kind === 'sol' ? 'sol' : 'token';
      const amount = Number(body.amount);
      const p = feedPresets();
      const [min, max] = kind === 'sol' ? [p.minSol, MAX_SOL] : [p.minTokens, MAX_TOKENS];
      if (!Number.isFinite(amount) || amount < min || amount > max) return res.status(400).json({ error: `amount must be between ${min} and ${max}` });
      const tx = await buildFeedTx({ wallet, kind, amount, note: body.note });
      return res.status(200).json({ tx });
    }

    if (body.step === 'confirm') {
      const sig = String(body.signature || '');
      if (!SIG_RE.test(sig)) return res.status(400).json({ error: 'bad signature' });
      const started = Date.now();
      while (Date.now() - started < 8000) {
        const feed = await processFeed(sig).catch(() => undefined);
        if (feed === undefined) { await new Promise((r) => setTimeout(r, 1500)); continue; }
        if (feed?.duplicate) return res.status(200).json({ duplicate: true });
        if (!feed) return res.status(200).json({ feed: null, reason: 'not a feed (too small, failed, or not sent to pode)' });
        return res.status(200).json({ feed });
      }
      // not confirmed yet; the background chain scan will still pick it up
      return res.status(200).json({ pending: true });
    }
    return res.status(400).json({ error: 'unknown step' });
  } catch (err) {
    console.error(err);
    return res.status(502).json({ error: 'solana hiccup' });
  }
}
