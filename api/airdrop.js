// POST { step: 'check', wallet }  -> holding report + airdrop amount (public data, anyone can check any wallet)
// POST { step: 'claim', wallet }  -> pode sends that wallet its airdrop. a pasted address is enough:
//                                    tokens only ever go to `wallet` itself (the wallet that qualified),
//                                    so pasting someone else's address can only deliver THEIR airdrop to them
import { PublicKey } from '@solana/web3.js';
import { rateLimit, clientIp, readJson } from './_lib.js';
import { chainEnabled } from './_solana.js';
import { checkWallet, claim } from './_airdrop.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!chainEnabled()) return res.status(503).json({ error: 'chain not configured' });
  const body = readJson(req);
  let wallet;
  try {
    wallet = new PublicKey(String(body.wallet || '').trim()).toBase58();
  } catch {
    return res.status(400).json({ error: 'that doesn\'t look like a solana wallet address' });
  }
  const ip = clientIp(req);
  try {
    if (body.step === 'claim') {
      if (!(await rateLimit('adclaim', ip, 4))) return res.status(429).json({ error: 'slow down' });
      // no sign-in needed: the payout can only ever go to the qualifying wallet itself
      if (!(await rateLimit('adclaim-w', wallet, 3))) return res.status(429).json({ error: 'slow down' });
      return res.status(200).json(await claim(wallet));
    }
    if (!(await rateLimit('adcheck', ip, 10))) return res.status(429).json({ error: 'slow down. pode is counting.' });
    return res.status(200).json(await checkWallet(wallet));
  } catch (err) {
    console.error(err);
    // say which kind of trouble it is: the chain reader being busy is not the same as being down
    if (/429|too many requests|rate.?limit/i.test(String(err?.message || err))) {
      return res.status(503).json({ error: 'pode\'s chain reader is getting a lot of requests right now. give it a minute and try again.', busy: true });
    }
    return res.status(502).json({ error: 'couldn\'t read the chain right now. try again in a minute.' });
  }
}
