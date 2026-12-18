// Fair Launch paired to PODE, planned with Lean (leanclient.app). POST the launch terms; Lean plans it and returns
// a pre-filled link to its own launch page, where the creator checks everything and signs with their own wallet.
// pode's server never builds, holds or sends a transaction for this.
import { PublicKey } from '@solana/web3.js';
import { rateLimit, clientIp, readJson } from './_lib.js';
import { leanCall } from './_lean.js';
import { MINT, podeAddress } from './_solana.js';

export const FAIR = {
  enabled: (process.env.PODE_FAIRLAUNCH || 'on').toLowerCase() !== 'off',
  maxRaisePode: 17_500_000, // lean's base-unit limit for a raise token sits just above this
  minRaisePode: 10_000,
};
const LINK_PREFIX = 'https://leanclient.app/presales/new#draft=';

export function validate(b) {
  const name = String(b.name || '').trim().replace(/\s+/g, ' ');
  const symbol = String(b.symbol || '').trim().replace(/^\$/, '').toUpperCase();
  const supply = Math.floor(Number(b.supply));
  const min = Math.floor(Number(b.minPode));
  const max = Math.floor(Number(b.maxPode));
  const days = Math.floor(Number(b.days));
  const capPct = Number(b.capPct);
  if (name.length < 2 || name.length > 32) return { error: 'name: 2 to 32 characters' };
  if (!/^[A-Z0-9]{2,10}$/.test(symbol)) return { error: 'ticker: 2 to 10 letters or numbers' };
  if (symbol === 'PODE') return { error: 'there is only one PODE' };
  if (!(supply >= 1_000_000 && supply <= 1_000_000_000_000)) return { error: 'supply: 1 million to 1 trillion tokens' };
  if (!(min >= FAIR.minRaisePode)) return { error: `minimum raise: at least ${FAIR.minRaisePode.toLocaleString('en-US')} PODE` };
  if (!(max > min && max <= FAIR.maxRaisePode)) return { error: `maximum raise: more than the minimum, up to ${FAIR.maxRaisePode.toLocaleString('en-US')} PODE` };
  if (!(days >= 1 && days <= 30)) return { error: 'sale length: 1 to 30 days' };
  if (!(capPct >= 0 && capPct <= 100)) return { error: 'wallet cap: 0 to 100%' };
  let wallet = null;
  if (b.wallet) { try { wallet = new PublicKey(String(b.wallet)).toBase58(); } catch { return { error: 'bad wallet' }; } }
  return { ok: { name, symbol, supply, min, max, days, capBps: Math.round(capPct * 100), opensNow: b.opensNow !== false, lpTo: b.lpTo === 'pode' ? 'pode' : 'launcher', wallet } };
}

export function planArgs(v, { podeMint, pode }) {
  const args = {
    venue: 'lean_amm_v2',
    quote_mint: podeMint,
    min_quote: String(BigInt(v.min) * 1_000_000n),
    max_quote: String(BigInt(v.max) * 1_000_000n),
    token: { name: v.name, symbol: v.symbol, supply: String(v.supply), decimals: 6 },
    duration_days: v.days,
    wallet_cap_bps: v.capBps,
    stop_at_max: true,
    lp_locked: true,
    lp_to: v.lpTo === 'pode' ? pode : 'launcher',
  };
  if (v.opensNow) args.opens_immediately = true;
  if (v.wallet) args.wallet = v.wallet;
  return args;
}

const pode6 = (units) => (units == null ? null : Number(BigInt(units) / 1_000_000n));

export function shape(plan, v) {
  const link = typeof plan.review_and_sign_link === 'string' && plan.review_and_sign_link.startsWith(LINK_PREFIX) ? plan.review_and_sign_link : null;
  return {
    ok: !!plan.ok && !(plan.problems || []).length,
    problems: (plan.problems || []).map((x) => String(x).slice(0, 240)),
    warnings: (plan.warnings || []).map((x) => String(x).slice(0, 300)),
    summary: (plan.summary || []).map((x) => String(x).replace(/\bSPL\b/g, 'PODE base units').slice(0, 300)),
    fee: { pct: plan.split?.fee_pct ?? 5, atMinPode: pode6(plan.split?.at_minimum?.fee_quote), atMaxPode: pode6(plan.split?.at_maximum?.fee_quote) },
    tokensToBuyers: plan.split?.tokens_to_buyers ?? null,
    tokensToPool: plan.split?.tokens_to_pool ?? null,
    walletCap: plan.wallet_cap_pct ?? null,
    lpTo: v.lpTo,
    programs: { launch: plan.launch_program || null, pool: plan.pool_program || null },
    link,
    linkMissing: !link,
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!FAIR.enabled) return res.status(503).json({ error: 'fair launches are switched off' });
  if (!(await rateLimit('fairplan', clientIp(req), 12))) return res.status(429).json({ error: 'slow down. pode types with two fingers.' });
  const v = validate(readJson(req));
  if (v.error) return res.status(400).json({ error: v.error });
  const ctx = { podeMint: MINT?.toBase58?.(), pode: podeAddress()?.toBase58() };
  try {
    const plan = await leanCall('plan_presale', planArgs(v.ok, ctx), { server: 'all', timeoutMs: 15000 });
    if (typeof plan !== 'object') return res.status(502).json({ error: `lean said: ${String(plan).slice(0, 200)}` });
    return res.status(200).json(shape(plan, v.ok));
  } catch (e) {
    return res.status(400).json({ error: `lean couldn't plan it: ${String(e.message).replace(/^lean plan_presale: /, '').slice(0, 200)}` });
  }
}
