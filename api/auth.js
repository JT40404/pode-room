// Sign in with a Solana wallet (signature only, no transaction).
// GET  -> { nonce }
// POST { wallet, nonce, signature } -> { session, wallet, holder, balance }
import { PublicKey } from '@solana/web3.js';
import { rateLimit, clientIp, readJson, hasRedis, redis } from './_lib.js';
import { authEnabled, makeNonce, verifySignIn, makeSession } from './_session.js';
import { chainEnabled, walletTokenBalance, podeAddress } from './_solana.js';
import { isAdmin } from './_apprentice.js';

const HOLDER_MIN = Number(process.env.PODE_HOLDER_MIN || 1);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!authEnabled()) return res.status(503).json({ error: 'wallet sign-in not configured' });
  if (!(await rateLimit('auth', clientIp(req), 12))) return res.status(429).json({ error: 'slow down' });

  if (req.method === 'GET') return res.status(200).json({ nonce: makeNonce() });
  if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST' });

  const { wallet, nonce, signature, signed } = readJson(req);
  try { new PublicKey(String(wallet)); } catch { return res.status(400).json({ error: 'bad wallet' }); }
  if (!verifySignIn({ wallet, nonce, signature, signed })) return res.status(401).json({ error: 'signature did not check out' });
  if (hasRedis) {
    const fresh = await redis(['SET', `pode:nonce:${nonce}`, '1', 'NX', 'EX', 600]);
    if (fresh !== 'OK') return res.status(401).json({ error: 'nonce already used' });
  }

  // holder check only when the on-chain side is set up; sign-in itself needs no solana
  let balance = 0;
  if (chainEnabled()) {
    try { balance = await walletTokenBalance(wallet); } catch (e) { console.error('balance', e.message); }
  }
  const holder = chainEnabled() && balance >= HOLDER_MIN;
  // signed in with pode's own wallet: that's his keeper
  const pode = podeAddress()?.toBase58() === wallet;
  // keeper sessions are short: a stolen keeper token stops working within 2 hours
  const admin = isAdmin(wallet);
  return res.status(200).json({ session: makeSession({ w: wallet, holder }, admin ? 2 * 60 * 60 * 1000 : undefined), wallet, holder, balance, pode, admin });
}
