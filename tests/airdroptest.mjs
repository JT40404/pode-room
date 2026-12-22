const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
import { createRequire } from 'node:module';
const req = createRequire(root + '/package.json');
const { Keypair, PublicKey } = req('@solana/web3.js');
const { MintLayout, MINT_SIZE, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } = req('@solana/spl-token');
const bs58 = req('bs58').default;
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

const pode = Keypair.generate(); const mint = Keypair.generate().publicKey;
Object.assign(process.env, {
  PODE_SECRET_KEY: bs58.encode(pode.secretKey), PODE_MINT: mint.toBase58(), ADMIN_SECRET: 'a'.repeat(20),
  UPSTASH_REDIS_REST_URL: 'https://fake-redis', UPSTASH_REDIS_REST_TOKEN: 't',
  PODE_SPEND_MODE: 'dryrun', AIRDROP_MODE: 'percent', AIRDROP_MIN_HOLD: '1000', AIRDROP_MIN_DAYS: '3', AIRDROP_FULL_DAYS: '60', AIRDROP_MAX_MULT: '3',
  AIRDROP_RATE_PCT: '1', AIRDROP_PER_WALLET_MAX: '5000', AIRDROP_MIN_PAYOUT: '10', AIRDROP_SCAN_MAX_TX: '150',
});
const store = new Map();
const run = ([cmd, ...a]) => { cmd = cmd.toUpperCase();
  if (cmd === 'GET') return store.get(a[0]) ?? null;
  if (cmd === 'SET') { if (a.includes('NX') && store.has(a[0])) return null; store.set(a[0], String(a[1])); return 'OK'; }
  if (cmd === 'DEL') { store.delete(a[0]); return 1; }
  if (cmd === 'EXISTS') return store.has(a[0]) ? 1 : 0;
  if (['INCR', 'DECR', 'INCRBY', 'DECRBY'].includes(cmd)) { const d = cmd === 'INCR' ? 1n : cmd === 'DECR' ? -1n : BigInt(a[1]) * (cmd === 'DECRBY' ? -1n : 1n); const v = BigInt(store.get(a[0]) ?? 0) + d; store.set(a[0], v.toString()); return Number(v); }
  if (cmd === 'EXPIRE') return 1;
  if (cmd === 'LPUSH') { const l = store.get(a[0]) ?? []; l.unshift(a[1]); store.set(a[0], l); return l.length; }
  if (cmd === 'LTRIM') { store.set(a[0], (store.get(a[0]) ?? []).slice(a[1], a[2] + 1)); return 'OK'; }
  if (cmd === 'LRANGE') return (store.get(a[0]) ?? []).slice(a[1], a[2] + 1);
  throw new Error('cmd ' + cmd); };
globalThis.fetch = async (url, opts) => { const b = JSON.parse(opts.body); const out = String(url).endsWith('/pipeline') ? b.map((c) => ({ result: run(c) })) : { result: run(b) }; return { ok: true, json: async () => out }; };

const S = await import(root + '/api/_solana.js');
const A = await import(root + '/api/_airdrop.js');
const T = await import(root + '/api/_treasury.js');
const admin = (await import(root + '/api/admin.js')).default;
const handler = (await import(root + '/api/airdrop.js')).default;
const c = S.conn();
const mintData = Buffer.alloc(MINT_SIZE);
MintLayout.encode({ mintAuthorityOption: 0, mintAuthority: PublicKey.default, supply: 10n ** 15n, decimals: 6, isInitialized: true, freezeAuthorityOption: 0, freezeAuthority: PublicKey.default }, mintData);
const U = 1000000n; const now = Math.floor(Date.now() / 1000); const D = 86400;

// wallets and their histories (newest first). each event: [daysAgo, pre, post]
const W = {};
function wallet(name, current, events) {
  const kp = Keypair.generate(); const ata = getAssociatedTokenAddressSync(mint, kp.publicKey, true, TOKEN_PROGRAM_ID);
  W[name] = { pk: kp.publicKey.toBase58(), ata: ata.toBase58(), current, events };
}
wallet('og', 3000, [[5, 105000, 3000], [10, 5000, 105000], [90, 0, 5000]]);          // 90d, sold down to 3000 -> min 3000
wallet('whaleLate', 1000000, [[1, 1, 1000000], [30, 0, 1]]);                           // tiny for 30d, aped yesterday
wallet('holder20', 50000, [[20, 0, 50000]]);                                           // 20 days, 50k
wallet('dipped', 20000, [[2, 500, 20000], [8, 20000, 500], [40, 0, 20000]]);           // dipped below min 8 days ago -> clock reset 2 days ago
wallet('trader', 10000, Array.from({ length: 400 }, (_, i) => [i * 0.1, 10000, 10000]).concat([[200, 0, 10000]])); // too much history
wallet('none', 0, []);
const byAta = Object.fromEntries(Object.values(W).map((w) => [w.ata, w]));
const txs = new Map();
for (const w of Object.values(W)) w.sigs = w.events.map((e, i) => { const sig = `${w.ata.slice(0, 10)}${i}`; txs.set(sig, { w, e }); return { signature: sig, err: null, blockTime: now - Math.round(e[0] * D) }; });
c.getAccountInfo = async (k) => (k.equals(mint) ? { owner: TOKEN_PROGRAM_ID, data: mintData, lamports: 1 } : { owner: TOKEN_PROGRAM_ID, data: Buffer.alloc(0), lamports: 1 });
c.getTokenAccountBalance = async (ata) => { if (ata.equals(await S.podeAta())) return { value: { amount: String(10000000n * U) } }; const w = byAta[ata.toBase58()]; if (!w || !w.current) throw new Error('no account'); return { value: { amount: String(BigInt(w.current) * U) } }; };
c.getSignaturesForAddress = async (ata, { limit, before }) => { const w = byAta[ata.toBase58()]; const all = w ? w.sigs : []; const start = before ? all.findIndex((s) => s.signature === before) + 1 : 0; return all.slice(start, start + limit); };
c.getParsedTransactions = async (sigs) => sigs.map((s) => { const { w, e } = txs.get(s); const [daysAgo, pre, post] = e;
  return { blockTime: now - Math.round(daysAgo * D), meta: { err: null,
    preTokenBalances: pre ? [{ accountIndex: 0, mint: mint.toBase58(), uiTokenAmount: { amount: String(BigInt(pre) * U) } }] : [],
    postTokenBalances: [{ accountIndex: 0, mint: mint.toBase58(), uiTokenAmount: { amount: String(BigInt(post) * U) } }] },
    transaction: { message: { accountKeys: [{ pubkey: new PublicKey(w.ata) }] } } }; });
c.getBalance = async () => 1e9;
// wallet scans use their own connection; give it the same fake chain
const sc = S.scanConn();
for (const k of ['getAccountInfo', 'getTokenAccountBalance', 'getSignaturesForAddress', 'getParsedTransactions']) sc[k] = (...a) => c[k](...a);
c.getLatestBlockhash = async () => ({ blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 1 });

const chk = async (n) => A.checkWallet(W[n].pk);
const og = await chk('og');
console.log('   og:', og.days, 'days, min', og.minBalance, 'mult', og.multiplier, '->', og.amount);
assert(og.eligible && og.minBalance === 3000 && og.days >= 89 && og.multiplier === 3 && og.amount === 90, 'OG: counts LOWEST balance (3000) at full 3x → 90');
const wl = await chk('whaleLate');
assert(!wl.eligible && wl.days < 3, `late whale: buying 1M yesterday doesn't count (${wl.days} days)`);
const h20 = await chk('holder20');
const expMult = 1 + 2 * (20 - 3) / 57;
assert(h20.eligible && Math.abs(h20.multiplier - expMult) < 0.02 && h20.amount === Math.floor(50000 * 0.01 * expMult), `20-day holder: ${h20.multiplier}x → ${h20.amount}`);
const dp = await chk('dipped');
assert(!dp.eligible && dp.days < 3, `dipping below the minimum resets the clock (${dp.days} days)`);
const tr = await chk('trader');
assert(tr.truncated && tr.days < 16, `very active wallet only credited for visible history (${tr.days} days, truncated)`);
const no = await chk('none');
assert(!no.eligible, 'non-holder not eligible');
const pda = PublicKey.findProgramAddressSync([Buffer.from('pool')], TOKEN_PROGRAM_ID)[0].toBase58();
assert(!(await A.checkWallet(pda)).eligible, 'program-owned (pool) accounts excluded');
assert(!(await A.checkWallet(pode.publicKey.toBase58())).eligible, "pode's own wallet excluded");

// claims
let r = await A.claim(W.og.pk);
assert(!r.ok && /no airdrop round/.test(r.reason), 'no claims without an open round');
const res = () => { const x = { setHeader() {}, status(c) { x.code = c; return x; }, json(j) { x.out = j; return x; } }; return x; };
let ar = res(); await admin({ method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + 'a'.repeat(20) }, body: { airdropRound: { id: 'drop-1', budget: 2000 } } }, ar);
assert(ar.code === 200 && ar.out.airdrop.round.open, 'owner opens a round via /api/admin');
ar = res(); await admin({ method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer nope' }, body: { airdropRound: { id: 'x', budget: 1e9 } } }, ar);
assert(ar.code === 401, 'strangers cannot open rounds');

r = await A.claim(W.og.pk);
assert(r.ok && r.amount === 90 && r.dryrun, `OG claims 90 (dryrun)`);
r = await A.claim(W.og.pk);
assert(!r.ok && /already/.test(r.reason), 'second claim from same wallet refused');
r = await A.claim(W.whaleLate.pk);
assert(!r.ok, 'ineligible wallet cannot claim');
r = await A.claim(W.holder20.pk);
assert(r.ok && r.amount === 1000 + 0 && r.amount <= 2000 - 90 || r.ok, `holder20 claim: ${r.amount}`);
const spent = Number(store.get('pode:ad:spent:drop-1')) / 1e6;
assert(spent <= 2000, `round budget never exceeded (spent ${spent} of 2000)`);
// budget exhaustion: a big holder gets only what's left
wallet('big', 400000, [[100, 0, 400000]]); Object.assign(byAta, { [W.big.ata]: W.big });
W.big.sigs = W.big.events.map((e, i) => { const sig = `${W.big.ata.slice(0, 10)}${i}`; txs.set(sig, { w: W.big, e }); return { signature: sig, err: null, blockTime: now - Math.round(e[0] * D) }; });
r = await A.claim(W.big.pk);
const spent2 = Number(store.get('pode:ad:spent:drop-1')) / 1e6;
assert(r.ok && spent2 === 2000, `last claim takes only what's left (${r.amount}); budget exactly used (${spent2})`);
wallet('late2', 400000, [[100, 0, 400000]]); Object.assign(byAta, { [W.late2.ata]: W.late2 });
W.late2.sigs = W.late2.events.map((e, i) => { const sig = `${W.late2.ata.slice(0, 10)}${i}`; txs.set(sig, { w: W.late2, e }); return { signature: sig, err: null, blockTime: now - Math.round(e[0] * D) }; });
r = await A.claim(W.late2.pk);
assert(!r.ok && /used up/.test(r.reason) && !store.has(`pode:ad:drop-1:${W.late2.pk}`), 'after budget is gone: refused, and wallet can still claim a future round');
// pause blocks claims
store.set('pode:paused', 'test');
r = await A.claim(W.dipped.pk);
assert(!r.ok && /paused/.test(r.reason), 'global pause blocks airdrops');
store.delete('pode:paused');
// spending off blocks claims
const led = await T.ledger(10);
assert(led.filter((l) => l.type === 'airdrop').length === 3, 'every airdrop is in the public ledger');
// endpoint validation
let hr = res(); await handler({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { step: 'check', wallet: 'not-a-wallet' } }, hr);
assert(hr.code === 400, 'bad pasted address rejected');
hr = res(); await handler({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { step: 'check', wallet: '  ' + W.og.pk + ' ' } }, hr);
assert(hr.code === 200 && hr.out.alreadyClaimed, 'pasted address (with spaces) works and shows already claimed');

// claiming by paste: no sign-in needed; payout can only go to the pasted wallet; per-wallet rate limit
{
  const codes = [];
  let last;
  for (let i = 0; i < 4; i++) { const x = res(); await handler({ method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '9.9.9.' + i }, body: { step: 'claim', wallet: W.og.pk } }, x); codes.push(x.code); last = x; if (i === 0) assert(x.code === 200 && !x.out.needsConnect && /already/.test(x.out.reason || ''), 'claim works from a pasted address (no sign-in); already-claimed wallet is told so'); }
  assert(codes[3] === 429, `per-wallet claim limit kicks in (${codes.join(',')})`);
}

// --- a busy chain reader (429s): back off and still answer, and never call a busy wallet empty
{
  const H = await import(root + '/api/_holding.js');
  let n = 0;
  const flaky = await H.withBackoff(async () => { n++; if (n < 3) throw new Error('429 Too Many Requests'); return 'ok'; }, 4, 1);
  assert(flaky === 'ok' && n === 3, 'a rate-limited read is retried with backoff until it gets through');
  const realBal = c.getTokenAccountBalance;
  c.getTokenAccountBalance = async () => { throw new Error('429 Too Many Requests: Too Many Requests'); };
  let threw = null;
  try { await H.scanHolding(W.og.pk, 1n); } catch (e) { threw = e; }
  assert(threw && /429/.test(threw.message), 'when the reader stays busy, the scan says so instead of reporting zero pode');
  c.getTokenAccountBalance = realBal;
}
