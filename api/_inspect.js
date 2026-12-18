// Pode's inspection desk (public, read-only). POST { address }: a token mint or a Lean Fair Launch.
// Reports what the token or launch CAN do, from Lean's read-only tools. Facts, not advice.
import { PublicKey } from '@solana/web3.js';
import { rateLimit, clientIp, readJson, hasRedis, redis } from './_lib.js';
import { leanCall } from './_lean.js';
import { MINT, podeAddress } from './_solana.js';

const ALERT = 'alert', CAUTION = 'caution', OK = 'ok';

export function tokenReport(t, { podeMint } = {}) {
  const items = [];
  const add = (level, what) => items.push({ level, what });
  if (t.mint_authority) add(ALERT, `someone can still mint more of it (mint authority ${t.mint_authority.slice(0, 4)}…${t.mint_authority.slice(-4)})`);
  else add(OK, 'nobody can mint more');
  if (t.freeze_authority) add(ALERT, 'someone can freeze any holder\'s tokens');
  else add(OK, 'nobody can freeze holders');
  if (t.permanent_delegate) add(ALERT, 'a permanent delegate can move or burn anyone\'s tokens');
  if (t.pause_authority) add(ALERT, 'transfers can be paused');
  if (t.transfer_hook) add(CAUTION, 'custom code runs on every transfer (transfer hook)');
  if (t.transfer_fee) add(CAUTION, `there's a fee on every transfer${t.transfer_fee.bps != null ? ` (${t.transfer_fee.bps / 100}%)` : ''}`);
  if (t.upcoming_fee) add(CAUTION, 'a transfer fee change is scheduled');
  if (t.fee_authority) add(CAUTION, 'someone can change the transfer fee');
  if (t.blocked) add(ALERT, `lean blocks this token: ${String(t.blocked).slice(0, 120)}`);
  for (const w of (t.warnings || []).slice(0, 4)) add(CAUTION, String(w).slice(0, 160));
  if (!t.permanent_delegate && !t.pause_authority && !t.transfer_hook && !t.transfer_fee && !t.fee_authority) add(OK, 'no delegate, no transfer hook, no transfer fee');
  return {
    kind: 'token',
    mint: t.mint,
    symbol: t.known_symbol || null,
    isPode: !!podeMint && t.mint === podeMint,
    tokenProgram: t.token_program?.startsWith('TokenzQd') ? 'Token-2022' : 'SPL Token',
    decimals: t.decimals,
    supply: t.supply && t.decimals != null ? Number(BigInt(t.supply) / 10n ** BigInt(t.decimals)) : null,
    verdict: items.some((i) => i.level === ALERT) ? ALERT : items.some((i) => i.level === CAUTION) ? CAUTION : OK,
    items,
    link: `https://solscan.io/token/${t.mint}`,
  };
}

export function launchReport(r, { podeMint, pode } = {}) {
  const items = [];
  const sev = { stop: ALERT, review: CAUTION };
  for (const f of r.findings || []) items.push({ level: sev[f.severity] || CAUTION, what: String(f.detail || f.id).slice(0, 220) });
  const names = { require_locked_lp: 'initial liquidity locked for good', require_wallet_cap: 'a per-wallet limit is enforced', require_revoked_authorities: 'no mint, freeze, delegate, hook or fee powers on the token' };
  for (const p of r.policy || []) items.push({ level: p.status === 'met' ? OK : ALERT, what: `${names[p.id] || p.id}: ${p.status === 'met' ? 'yes' : 'NO'}` });
  if (r.release) items.push({ level: r.release.frozen && r.release.matched ? OK : CAUTION, what: `launch program ${r.release.frozen ? 'frozen' : 'upgradeable'}${r.release.matched ? ', matches its published build' : ', does NOT match its published build'}` });
  const raise = r.raise || {};
  const quote = raise.currency === 'SPL' && r.split?.quote_mint === podeMint ? 'PODE' : raise.currency;
  return {
    kind: 'fairlaunch',
    presale: r.presale,
    phase: r.phase,
    status: r.status, // lean's own overall call: stop / review / ...
    verdict: r.status === 'stop' || items.some((i) => i.level === ALERT) ? ALERT : items.some((i) => i.level === CAUTION) ? CAUTION : OK,
    mint: r.mint,
    launcher: r.launcher,
    launcherIsPode: !!pode && r.launcher === pode,
    raise: { currency: quote || null, raised: raise.raised ?? null, minimum: raise.minimum ?? null, maximum: raise.maximum ?? null, walletCap: raise.wallet_cap_enforced ?? null },
    window: r.window ? { opens: r.window.opens, closes: r.window.closes } : null,
    items: items.slice(0, 14),
    link: r.page || `https://leanclient.app/presales/${r.presale}`,
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const ip = clientIp(req);
  if (!(await rateLimit('inspect', ip, 20))) return res.status(429).json({ error: 'pode can only inspect so fast. give it a minute.' });
  let address;
  try { address = new PublicKey(String(readJson(req).address || '').trim()).toBase58(); } catch { return res.status(400).json({ error: 'that doesn\'t look like a solana address' }); }
  const cacheKey = `pode:inspect:${address}`;
  if (hasRedis) {
    const c = await redis(['GET', cacheKey]).catch(() => null);
    if (c) return res.status(200).json(JSON.parse(c));
  }
  const ctx = { podeMint: MINT?.toBase58?.() || null, pode: podeAddress()?.toBase58() || null };
  let out;
  try {
    out = tokenReport(await leanCall('get_token', { mint: address }), ctx);
  } catch (e) {
    if (!/mint/i.test(e.message)) return res.status(502).json({ error: 'lean didn\'t answer. try again in a minute.' });
    try {
      out = launchReport(await leanCall('review_fair_launch', { presale: address, require_locked_lp: true, require_wallet_cap: true, require_revoked_authorities: true }, { server: 'all', timeoutMs: 15000 }), ctx);
    } catch (e2) {
      out = { kind: 'unknown', address, error: 'that\'s not a token mint or a lean fair launch. wallets and pools aren\'t something pode inspects.' };
    }
  }
  out.at = Date.now();
  out.source = 'lean client, read-only';
  if (hasRedis) await redis(['SET', cacheKey, JSON.stringify(out), 'EX', 600]).catch(() => {});
  return res.status(200).json(out);
}
