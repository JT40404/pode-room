const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
import { createRequire } from 'node:module';
const req = createRequire(root + '/package.json');
const { Keypair, PublicKey } = req('@solana/web3.js');
const { MintLayout, MINT_SIZE, TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync } = req('@solana/spl-token');
const bs58 = req('bs58').default;
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

const pode = Keypair.generate(); const mint = Keypair.generate().publicKey;
const env = (mode, extra = {}) => Object.assign(process.env, {
  PODE_SECRET_KEY: bs58.encode(pode.secretKey), PODE_MINT: mint.toBase58(), SESSION_SECRET: 's'.repeat(32),
  UPSTASH_REDIS_REST_URL: 'https://fake-redis', UPSTASH_REDIS_REST_TOKEN: 't',
  PODE_SPEND_MODE: mode, AIRDROP_MODE: 'percent', AIRDROP_MIN_HOLD: '1000000', GOV_ENABLED: 'on',
  GOV_EVERY_DAYS: '7', GOV_VOTE_HOURS: '48', GOV_ROUND_PCT: '2', GOV_QUORUM_PCT: '5', GOV_LOCK_DAYS: '90', GOV_CLAIM_DAYS: '7', ANTHROPIC_API_KEY: 'test', PODE_ADMIN_WALLETS: 'ADMINwa11et1111111111111111111111111111111', ...extra,
});
env('dryrun');
const store = new Map();
const hash = (k) => { if (!store.has(k)) store.set(k, new Map()); return store.get(k); };
const run = ([cmd, ...a]) => { cmd = cmd.toUpperCase();
  if (cmd === 'GET') { const v = store.get(a[0]); return v instanceof Map ? null : v ?? null; }
  if (cmd === 'SET') { if (a.includes('NX') && store.has(a[0])) return null; store.set(a[0], String(a[1])); return 'OK'; }
  if (cmd === 'DEL') { store.delete(a[0]); return 1; }
  if (cmd === 'EXISTS') return store.has(a[0]) ? 1 : 0;
  if (['INCR', 'DECR', 'INCRBY', 'DECRBY'].includes(cmd)) { const d = cmd === 'INCR' ? 1n : cmd === 'DECR' ? -1n : BigInt(a[1]) * (cmd === 'DECRBY' ? -1n : 1n); const v = BigInt(store.get(a[0]) ?? 0) + d; store.set(a[0], v.toString()); return Number(v); }
  if (cmd === 'EXPIRE') return 1;
  if (cmd === 'LPUSH') { const l = store.get(a[0]) ?? []; l.unshift(a[1]); store.set(a[0], l); return l.length; }
  if (cmd === 'LTRIM') { store.set(a[0], (store.get(a[0]) ?? []).slice(a[1], a[2] + 1)); return 'OK'; }
  if (cmd === 'LRANGE') return (store.get(a[0]) ?? []).slice(a[1], a[2] + 1);
  if (cmd === 'HSET') { const h = hash(a[0]); for (let i = 1; i < a.length; i += 2) h.set(a[i], String(a[i + 1])); return 1; }
  if (cmd === 'HDEL') { const h = hash(a[0]); let n = 0; for (const k of a.slice(1)) n += h.delete(k) ? 1 : 0; return n; }
  if (cmd === 'HGET') return store.get(a[0])?.get?.(a[1]) ?? null;
  if (cmd === 'HMGET') return a.slice(1).map((f) => store.get(a[0])?.get?.(f) ?? null);
  if (cmd === 'HGETALL') return [...(store.get(a[0]) || new Map())].flat();
  if (cmd === 'HINCRBY') { const h = hash(a[0]); const v = Number(h.get(a[1]) || 0) + Number(a[2]); h.set(a[1], String(v)); return v; }
  if (cmd === 'RPUSH') { const l = store.get(a[0]) ?? []; l.push(a[1]); store.set(a[0], l); return l.length; }
  if (cmd === 'LPOP') { const l = store.get(a[0]) ?? []; return l.shift() ?? null; }
  if (cmd === 'LREM') { const l = store.get(a[0]) ?? []; const i = l.indexOf(a[2]); if (i >= 0) l.splice(i, 1); return i >= 0 ? 1 : 0; }
  if (cmd === 'LINDEX') { const l = store.get(a[0]) ?? []; return l[a[1]] ?? null; }
  throw new Error('cmd ' + cmd); };
globalThis.fetch = async (url, opts) => { const b = JSON.parse(opts.body); const out = String(url).endsWith('/pipeline') ? b.map((c) => ({ result: run(c) })) : { result: run(b) }; return { ok: true, json: async () => out }; };

const KP0=1;
const { Keypair: KPx } = req('@solana/web3.js'); const W = { a: KPx.generate().publicKey };



const L = await import(root + '/api/_lean.js');
const P = await import(root + '/api/_practice.js');
const DAY = 86400000;
const PROG = { program: 'E7t84KhzNoYonT5UmzYKPVvW3WJKazj2Q34A1fhiCDJs', program_sha256: 'abc', program_frozen: false, upgrade_authority: 'FPgQ' };
const replies = {
  get_token: { ...PROG, mint: 'x', decimals: 6, token_program: 'TokenzQd', mint_authority: null, freeze_authority: null, permanent_delegate: null, transfer_hook: null, pause_authority: null, fee_authority: null, transfer_fee: null, warnings: [], blocked: null },
  list_v2_pools: { ...PROG, pools: [], count: 0 },
  quote_route: { ...PROG, routes: [], compared: 0, jupiter: 'no_route' },
  get_amm_proofs: { program: PROG.program, sha256: 'abc', claims: [
    { id: 'source-solvent', kind: 'source', title: 'A ledger model preserves vault backing', statement: 'vaults cover reserves and fees' },
    { id: 'source-remove-step-ok', kind: 'source', title: 'Withdrawals round down', statement: 'payout is the proportional share rounded down' },
    { id: 'source-lp-rate-le', kind: 'source', title: 'The combined rate has a ceiling', statement: 'at most 89%' },
    { id: 'compiled-entry', kind: 'compiled', title: 'The entry code reaches the right branch', statement: 'dispatch' },
  ], limitations: ['Verify current on-chain bytes separately because the program can be upgraded.', 'General equivalence between the source and every compiled execution remains open.'] },
};
// a fake MCP server: answers like lean does (JSON text inside content)
const calls = [];
const fakeFetch = async (url, opts) => {
  const b = JSON.parse(opts.body); calls.push({ url, name: b.params.name, args: b.params.arguments });
  const r = replies[b.params.name];
  const body = r ? { jsonrpc: '2.0', id: b.id, result: { content: [{ type: 'text', text: JSON.stringify(r) }] } } : { jsonrpc: '2.0', id: b.id, result: { isError: true, content: [{ type: 'text', text: 'Only the listed arguments are accepted.' }] } };
  return { headers: { get: () => 'application/json' }, text: async () => JSON.stringify(body) };
};
const call = (n, a, o = {}) => L.leanCall(n, a, { ...o, fetchImpl: fakeFetch });

// ---- read-only guard
for (const bad of ['build_swap', 'build_route', 'prepare_guarded_swap', 'create_monitor', 'register_program', 'build_announce', 'reveal_submission']) {
  let threw = false; try { await call(bad, {}); } catch (e) { threw = /not allowed/.test(e.message); }
  assert(threw, `refuses ${bad}`);
}
assert(calls.length === 0, 'refused tools never reach the network');
const tok = await call('get_token', { mint: 'x' });
assert(tok.mint_authority === null && tok.program_frozen === false, 'parses lean replies');
replies.quote_route_bad = null;
let err = ''; try { await L.leanCall('quote_v2_swap', {}, { fetchImpl: fakeFetch }); } catch (e) { err = e.message; }
assert(/listed arguments/.test(err), 'lean errors come back as errors');
assert(calls.find((c) => c.name === 'get_token').url.includes('amm.leanclient.app'), 'pool reads go to lean-amm');

// ---- snapshot + summary
const snap = await L.leanSnapshot({ fresh: true, solUsd: 125, call });
assert(snap.token && snap.pools.count === 0 && snap.route.routes === 0 && snap.route.jupiter === 'no_route', 'snapshot: token, pools, route');
assert(snap.route.inLamports === String(Math.round(25 / 125 * 1e9)), 'test quote is about $25 of SOL');
assert(snap.program.frozen === false && snap.proofs.matchesProgram === true && snap.proofs.claims.length === 4, 'snapshot: program status and proof claims');
assert(calls.find((c) => c.name === 'get_amm_proofs').url === 'https://leanclient.app/mcp', 'proofs come from the main lean server');
const sum = L.leanSummary(snap);
assert(/clean/.test(sum) && /PODE pools on lean: 0/.test(sum) && /practice cost model stays/.test(sum) && /UPGRADEABLE/.test(sum) && /match the on-chain build/.test(sum), 'summary says it plainly');
const partial = await L.leanSnapshot({ fresh: true, call: async (n) => { if (n === 'get_amm_proofs') throw new Error('down'); return call(n, { mint: 'x', input_mint: 'a', output_mint: 'b', amount_in: '1', slippage_bps: 1 }); } });
assert(partial.proofs === null && partial.errors.length === 1 && partial.token, 'one failed read doesn\'t sink the rest');
const changed = await L.leanSnapshot({ fresh: true, call: async (n, a, o) => (n === 'get_amm_proofs' ? { ...replies.get_amm_proofs, sha256: 'zzz' } : call(n, a, o)) });
assert(/DIFFERENT build/.test(L.leanSummary(changed)), 'flags proofs that don\'t match the on-chain build');

// ---- practice desk uses it; proof review on the rotation
P.setLeanReader(async () => snap);
let day = 0; const prompts = [];
const ask = async ({ messages }) => {
  const p = messages[0].content; prompts.push(p);
  if (p.includes('Decide for the next 24 hours')) return JSON.stringify({ trader: { pct: 20, confidence: 50, why: 'w' }, mm: { pct: 50, why: 'w' } });
  if (p.includes('Claims to review today')) return JSON.stringify({ claims: [{ id: 'source-solvent', guarantees: 'vaults stay backed in the model', not_covered: 'the live program if upgraded' }], checklist: ['program frozen', 'proofs match on-chain bytes'], verdict: 'not yet: upgradeable', lesson: 'a proof covers one build; check the on-chain hash and upgrade authority first' });
  if (p.includes('reusable lesson') || p.includes('apprentice developer')) return '{"lesson":null}';
  return '{}';
};
const market = async () => ({ priceUsd: 0.000016 * (1 + day * 0.01), liquidityUsd: 20000, volume24hUsd: 30000 });
const metrics = async () => ({ holders: 131 });
const t0 = Date.UTC(2027, 0, 1, 4, 43);
for (day = 0; day <= 10; day++) await P.runPractice(t0 + day * DAY, { ask, market, metrics });
const dec = prompts.find((p) => p.includes('Decide for the next 24 hours'));
assert(dec.includes('Lean Client (read-only data, not advice)') && dec.includes('PODE pools on lean: 0'), 'daily decisions see the lean read');
const lg = store.get('pode:practice:log').map((x) => JSON.parse(x));
assert(lg[0].lean && lg[0].lean.podePools === 0, 'each practice day records what lean showed');
const rv = (store.get('pode:practice:proofreviews') || []).map((x) => JSON.parse(x));
assert(rv.length === 1 && rv[0].reviews[0].notCovered.includes('upgraded') && rv[0].checklist.length === 2 && rv[0].programFrozen === false, 'weekly proof review stored (day 10)');
const pr = prompts.find((p) => p.includes('Claims to review today'));
assert(pr.includes('upgradeable') && pr.includes('can be upgraded') && pr.includes('[source-solvent]'), 'proof review sees status, limitations and claims');
const q = [...(store.get('pode:app:queue') || new Map()).values()].map((x) => JSON.parse(x));
assert(q.some((x) => x.role === 'dev' && /on-chain hash/.test(x.text)), 'proof lesson waits for the keeper');
const r2 = await P.proofReview(ask, snap);
const second = prompts.filter((p) => p.includes('Claims to review today')).pop();
assert(second.includes('[compiled-entry]') && !second.includes('[source-solvent]'), 'next review moves on to claims not yet covered');
P.setLeanReader(async () => { throw new Error('lean down'); });
day = 11; const r3 = await P.runPractice(t0 + 11 * DAY, { ask, market, metrics });
assert(r3.day && !r3.error, 'practice day still runs when lean is down');
P.setLeanReader(async () => snap);
const adm = await P.practiceAdmin();
assert(adm.lean && /PODE pools on lean: 0/.test(adm.lean.summary) && adm.proofReviews.length >= 1, 'keeper desk shows lean + proof reviews');
