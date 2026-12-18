// Lean Client (leanclient.app), READ-ONLY. Pode reads Lean's public agent server (Lean MCP) for:
//   - PODE's token controls as Lean sees them (mint/freeze authority, delegate, hooks, fees)
//   - whether any PODE pool exists on Lean's AMM, and real route quotes once one does
//   - the Lean AMM v2 program's status (frozen or upgradeable) and its published proof claims
// Only read tools are ever called: never build_*, prepare_*, create_*, register_* or anything that
// acts or returns a transaction. No keys, no wallet. Results are cached; the practice desk uses them.
import { hasRedis, redis } from './_lib.js';
import { MINT } from './_solana.js';

const SERVERS = { all: 'https://leanclient.app/mcp', amm: 'https://amm.leanclient.app/mcp' };
// read and plan tools only. plan_presale returns a plan and a pre-filled link to lean's own page; it builds nothing.
export const READ_ONLY = new Set(['get_token', 'list_v2_pools', 'get_v2_pool', 'quote_route', 'quote_v2_swap', 'list_new_pairs', 'get_amm_proofs', 'about', 'amm_about',
  'review_fair_launch', 'check_presale', 'list_presales', 'plan_presale']);
const SOL = 'So11111111111111111111111111111111111111112';
const CACHE = 'pode:lean:snap';
let id = 0;

/** one read-only tool call. throws on anything not in READ_ONLY */
export async function leanCall(name, args = {}, { server = 'amm', timeoutMs = 9000, fetchImpl = fetch } = {}) {
  if (!READ_ONLY.has(name)) throw new Error(`pode only reads from lean: ${name} is not allowed`);
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(SERVERS[server], {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }),
      signal: ctl.signal,
    });
    let txt = await r.text();
    if ((r.headers.get?.('content-type') || '').includes('event-stream')) txt = (txt.split('\n').filter((l) => l.startsWith('data:')).pop() || '').slice(5);
    const body = JSON.parse(txt);
    if (body.error) throw new Error(`lean: ${body.error.message || 'error'}`);
    const res = body.result || {};
    const out = res.structuredContent ?? (res.content || []).map((c) => c.text).join('\n');
    if (res.isError) throw new Error(`lean ${name}: ${String(out).slice(0, 160)}`);
    if (typeof out !== 'string') return out;
    try { return JSON.parse(out); } catch { return out; }
  } finally {
    clearTimeout(t);
  }
}

/**
 * a daily read of everything pode cares about on lean. never throws: missing pieces are null.
 * `usd` = rough SOL price, to size the test quote (about $25 of SOL -> PODE)
 */
export async function leanSnapshot({ fresh = false, solUsd = null, call = leanCall } = {}) {
  if (hasRedis && !fresh) {
    const c = await redis(['GET', CACHE]).catch(() => null);
    if (c) return JSON.parse(c);
  }
  const mint = MINT?.toBase58?.() || String(MINT || '');
  const safe = (p) => p.catch((e) => ({ __error: String(e.message || e).slice(0, 160) }));
  const lamports = String(Math.round(((solUsd ? 25 / solUsd : 0.1)) * 1e9));
  const [tok, pools, quote, proofs] = await Promise.all([
    safe(call('get_token', { mint })),
    safe(call('list_v2_pools', { mint })),
    safe(call('quote_route', { input_mint: SOL, output_mint: mint, amount_in: lamports, slippage_bps: 100 })),
    safe(call('get_amm_proofs', {}, { server: 'all' })),
  ]);
  const ok = (x) => x && !x.__error;
  const snap = {
    at: Date.now(),
    program: ok(tok) ? { id: tok.program, frozen: tok.program_frozen, upgradeAuthority: tok.upgrade_authority || null, sha256: tok.program_sha256, deployedSlot: tok.deployment_slot } : null,
    token: ok(tok) ? {
      mintAuthority: tok.mint_authority ?? null, freezeAuthority: tok.freeze_authority ?? null, permanentDelegate: tok.permanent_delegate ?? null,
      transferHook: tok.transfer_hook ?? null, transferFee: tok.transfer_fee ?? null, pauseAuthority: tok.pause_authority ?? null,
      warnings: tok.warnings || [], blocked: tok.blocked ?? null, tokenProgram: tok.token_program,
    } : null,
    pools: ok(pools) ? { count: pools.count ?? (pools.pools || []).length, list: (pools.pools || []).slice(0, 5).map((p) => ({ pool: p.pool, mintA: p.mint_a, mintB: p.mint_b })) } : null,
    route: ok(quote) ? {
      inLamports: lamports,
      routes: (quote.routes || []).length,
      jupiter: quote.jupiter ?? null,
      best: (quote.routes || [])[0] ? { venue: quote.routes[0].venue || quote.routes[0].kind || null, amountOut: quote.routes[0].amount_out ?? null, priceImpactBps: quote.routes[0].price_impact_bps ?? null } : null,
    } : null,
    proofs: ok(proofs) ? {
      sha256: proofs.sha256, matchesProgram: ok(tok) ? proofs.sha256 === tok.program_sha256 : null,
      claims: (proofs.claims || []).map((c) => ({ id: c.id, kind: c.kind, title: c.title, statement: String(c.statement || '').slice(0, 400) })),
      limitations: (proofs.limitations || []).map((l) => String(l).slice(0, 500)),
    } : null,
    errors: [tok, pools, quote, proofs].filter((x) => x?.__error).map((x) => x.__error),
  };
  if (hasRedis) await redis(['SET', CACHE, JSON.stringify(snap), 'EX', 20 * 3600]).catch(() => {});
  return snap;
}

/** a few plain lines for pode's practice prompts and the keeper's desk */
export function leanSummary(s) {
  if (!s) return 'lean: no data.';
  const t = s.token;
  const clean = t && !t.mintAuthority && !t.freezeAuthority && !t.permanentDelegate && !t.transferHook && !t.transferFee && !t.pauseAuthority;
  return [
    t ? `PODE token controls (as lean reads them): ${clean ? 'clean: no mint or freeze authority, no permanent delegate, no transfer hook or fee' : `check: ${['mintAuthority', 'freezeAuthority', 'permanentDelegate', 'transferHook', 'transferFee', 'pauseAuthority'].filter((k) => t[k]).join(', ') || 'warnings ' + t.warnings.join('; ')}`}.` : null,
    s.pools ? `PODE pools on lean: ${s.pools.count}.` : null,
    s.route ? (s.route.routes ? `lean route quote SOL→PODE: ${s.route.routes} route(s)${s.route.best?.priceImpactBps != null ? `, best price impact ${(s.route.best.priceImpactBps / 100).toFixed(2)}%` : ''}.` : `lean route quote SOL→PODE: none (jupiter via lean: ${s.route.jupiter || 'n/a'}), so the practice cost model stays.`) : null,
    s.program ? `lean AMM v2 program: ${s.program.frozen ? 'frozen' : 'UPGRADEABLE (not frozen)'}${s.proofs ? `, ${s.proofs.claims.length} published proof claims${s.proofs.matchesProgram === false ? ', but the proofs are for a DIFFERENT build than what is on-chain now' : s.proofs.matchesProgram ? ', proofs match the on-chain build hash' : ''}` : ''}.` : null,
  ].filter(Boolean).join(' ');
}
