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



// route fetch: redis (fake) or lean (canned, shaped like the real replies)
const redisFetch = globalThis.fetch;
const lean = { tool: {}, seen: [] };
globalThis.fetch = async (url, opts) => {
  if (!String(url).includes('leanclient.app')) return redisFetch(url, opts);
  const b = JSON.parse(opts.body); lean.seen.push({ url: String(url), name: b.params.name, args: b.params.arguments });
  const r = lean.tool[b.params.name];
  const out = typeof r === 'function' ? r(b.params.arguments) : r;
  const body = out?.__err ? { jsonrpc: '2.0', id: b.id, result: { isError: true, content: [{ type: 'text', text: out.__err }] } } : { jsonrpc: '2.0', id: b.id, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } };
  return { ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => JSON.stringify(body) };
};
process.env.PODE_PUBLIC_KEY = 'podeKHyg73wqVryPmuKAQ8Z6oxDRrY6miXciT8rvJTi';
const I = await import(root + '/api/_inspect.js');
const F = await import(root + '/api/_fairlaunch.js');
const S = await import(root + '/api/_solana.js');
const PODE = S.MINT.toBase58();
const res = () => { const o = {}; return Object.assign(o, { setHeader() {}, status(c) { o.code = c; return o; }, json(b) { o.body = b; return o; } }); };
const call = async (h, body, ip = '1.1.1.1') => { const x = res(); await h({ method: 'POST', headers: { 'x-forwarded-for': ip }, body }, x); return x; };

// ---- inspector
const clean = { mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', decimals: 5, token_program: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', mint_authority: null, freeze_authority: null, permanent_delegate: null, transfer_hook: null, pause_authority: null, fee_authority: null, transfer_fee: null, upcoming_fee: null, warnings: [], supply: '8799425106596736003', known_symbol: 'BONK', blocked: null };
let t = I.tokenReport(clean);
assert(t.verdict === 'ok' && t.symbol === 'BONK' && t.supply === 87994251065967 && t.items.every((i) => i.level === 'ok'), 'clean token: all ok');
t = I.tokenReport({ ...clean, mint_authority: 'Mint1111111111111111111111111111111111111111', freeze_authority: 'F', transfer_fee: { bps: 300 }, known_symbol: null });
assert(t.verdict === 'alert' && t.items.some((i) => /mint more/.test(i.what) && i.level === 'alert') && t.items.some((i) => /freeze/.test(i.what) && i.level === 'alert') && t.items.some((i) => /3%/.test(i.what)), 'risky token: mint + freeze = alert, fee = caution');
t = I.tokenReport({ ...clean, mint: PODE }, { podeMint: PODE });
assert(t.isPode, 'knows PODE when it sees it');
const review = { status: 'stop', policy_status: 'unmet', policy: [{ id: 'require_locked_lp', status: 'met' }, { id: 'require_wallet_cap', status: 'unmet' }, { id: 'require_revoked_authorities', status: 'met' }], presale: 'EdCubwtadDtK3aG6HKWrZHacqNhfNbsaxvFvBSBJAH8', phase: 'reclaimed', page: 'https://leanclient.app/presales/EdCubwtadDtK3aG6HKWrZHacqNhfNbsaxvFvBSBJAH8', launcher: 'EFoq', mint: 'c1e8', findings: [{ id: 'phase', severity: 'stop', detail: 'Cancelled by its creator: buyers take their money back.' }, { id: 'no_cap', severity: 'review', detail: 'There is no per-wallet limit on deposits.' }], release: { frozen: true, matched: true }, raise: { currency: 'SOL', raised: '0', minimum: '50', maximum: '250', wallet_cap_enforced: false }, window: { opens: 'a', closes: 'b' } };
const lr = I.launchReport(review);
assert(lr.verdict === 'alert' && lr.items.some((i) => /Cancelled/.test(i.what) && i.level === 'alert') && lr.items.some((i) => /per-wallet limit is enforced: NO/.test(i.what)) && lr.items.some((i) => /frozen, matches/.test(i.what) && i.level === 'ok'), 'fair launch: stop finding + unmet policy flagged, frozen program ok');
// endpoint: token first, falls back to fair launch, then "unknown"
lean.tool.get_token = (a) => (a.mint === clean.mint ? clean : { __err: 'Expected an initialized SPL or Token-2022 mint.' });
lean.tool.review_fair_launch = (a) => (a.presale === review.presale ? review : { __err: 'Not a Fair Launch account.' });
let x = await call(I.default, { address: clean.mint });
assert(x.code === 200 && x.body.kind === 'token' && x.body.symbol === 'BONK', 'endpoint: inspects a mint');
x = await call(I.default, { address: review.presale });
const rvCall = lean.seen.find((s) => s.name === 'review_fair_launch');
assert(x.body.kind === 'fairlaunch' && rvCall.args.require_wallet_cap === true && rvCall.url === 'https://leanclient.app/mcp', 'endpoint: falls back to a fair-launch review with all checks on');
x = await call(I.default, { address: 'podeKHyg73wqVryPmuKAQ8Z6oxDRrY6miXciT8rvJTi' });
assert(x.body.kind === 'unknown', 'a wallet is neither: says so');
x = await call(I.default, { address: 'nope' });
assert(x.code === 400, 'bad address rejected');
const before = lean.seen.length;
x = await call(I.default, { address: clean.mint });
assert(lean.seen.length === before && x.body.kind === 'token', 'repeat inspections come from the 10-minute cache');
assert(!lean.seen.some((s) => /^build_|^prepare_|^create_|^register_/.test(s.name)), 'only read tools were called');

// ---- fair launch planner
let v = F.validate({ name: 'Bean Boy', symbol: '$bean', supply: 1e9, minPode: 1e6, maxPode: 5e6, days: 3, capPct: 2, lpTo: 'pode' });
assert(v.ok && v.ok.symbol === 'BEAN' && v.ok.capBps === 200 && v.ok.lpTo === 'pode' && v.ok.opensNow, 'valid terms accepted and cleaned');
for (const [bad, why] of [[{ symbol: 'PODE' }, 'only one PODE'], [{ maxPode: 2e7 }, '17,500,000'], [{ maxPode: 5e5 }, 'more than the minimum'], [{ days: 31 }, '1 to 30'], [{ supply: 10 }, 'supply'], [{ minPode: 5 }, 'at least'], [{ name: 'x' }, 'name']])
  assert(F.validate({ name: 'Bean Boy', symbol: 'BEAN', supply: 1e9, minPode: 1e6, maxPode: 5e6, days: 3, capPct: 2, ...bad }).error?.includes(why), `rejects: ${why}`);
const args = F.planArgs(v.ok, { podeMint: PODE, pode: 'podeKHyg73wqVryPmuKAQ8Z6oxDRrY6miXciT8rvJTi' });
assert(args.quote_mint === PODE && args.min_quote === '1000000000000' && args.max_quote === '5000000000000' && args.venue === 'lean_amm_v2' && args.lp_to === 'podeKHyg73wqVryPmuKAQ8Z6oxDRrY6miXciT8rvJTi' && args.lp_locked === true && args.opens_immediately === true && args.stop_at_max === true, 'plan: raise in PODE base units, LP rights to pode, liquidity locked');
assert(F.planArgs({ ...v.ok, lpTo: 'launcher' }, { podeMint: PODE, pode: 'x' }).lp_to === 'launcher', 'or LP rights to the launcher');
const plan = { ok: true, problems: [], warnings: ['Lean AMM v2 is upgradeable.'], summary: ['Contributions use 8VWH6…pump.', 'minimum 1000000000000 SPL'], split: { fee_pct: 5, at_minimum: { fee_quote: '50000000000' }, at_maximum: { fee_quote: '250000000000' }, tokens_to_buyers: '512820512.8', tokens_to_pool: '487179487.1' }, wallet_cap_pct: '2', launch_program: 'CFwz', pool_program: 'E7t8', review_and_sign_link: 'https://leanclient.app/presales/new#draft=eyJ' };
let sh = F.shape(plan, v.ok);
assert(sh.ok && sh.link.startsWith('https://leanclient.app/presales/new#draft=') && sh.fee.atMinPode === 50000 && sh.fee.atMaxPode === 250000 && /PODE base units/.test(sh.summary[1]), 'plan shaped: fee in PODE, link kept');
sh = F.shape({ ...plan, review_and_sign_link: 'https://leanclient.app.evil.example/presales/new#draft=x' }, v.ok);
assert(!sh.link && sh.linkMissing, 'a link that isn\'t lean\'s own page is dropped');
sh = F.shape({ ...plan, review_and_sign_link: 'javascript:alert(1)' }, v.ok);
assert(!sh.link, 'script links dropped');
lean.tool.plan_presale = () => plan;
x = await call(F.default, { name: 'Bean Boy', symbol: 'BEAN', supply: 1e9, minPode: 1e6, maxPode: 5e6, days: 3, capPct: 2, lpTo: 'pode' }, '2.2.2.2');
assert(x.code === 200 && x.body.link && lean.seen.at(-1).name === 'plan_presale' && lean.seen.at(-1).args.quote_mint === PODE, 'endpoint: plans through lean and returns the sign link');
lean.tool.plan_presale = () => ({ __err: 'Amount exceeds the raise token base unit limit.' });
x = await call(F.default, { name: 'Bean Boy', symbol: 'BEAN', supply: 1e9, minPode: 1e6, maxPode: 5e6, days: 3, capPct: 2 }, '2.2.2.3');
assert(x.code === 400 && /base unit limit/.test(x.body.error), 'lean\'s objections come back readable');
x = await call(F.default, { name: 'Bean Boy', symbol: 'BEAN', supply: 1e9, minPode: 1e6, maxPode: 9e7, days: 3, capPct: 2 }, '2.2.2.4');
assert(x.code === 400 && !lean.seen.slice(-1)[0].args.max_quote?.startsWith('9'), 'bad terms never reach lean');

// the combined /api/laptop route dispatches both
const LAP = (await import(root + '/api/laptop.js')).default;
let y = await call(LAP, { step: 'inspect', address: clean.mint }, '3.3.3.3');
assert(y.code === 200 && y.body.kind === 'token', '/api/laptop inspect');
lean.tool.plan_presale = () => plan;
y = await call(LAP, { step: 'fairplan', name: 'Bean Boy', symbol: 'BEAN', supply: 1e9, minPode: 1e6, maxPode: 5e6, days: 3, capPct: 2 }, '3.3.3.4');
assert(y.code === 200 && y.body.link, '/api/laptop fairplan');
y = await call(LAP, { step: 'nope' }, '3.3.3.5');
assert(y.code === 400, '/api/laptop unknown step refused');
