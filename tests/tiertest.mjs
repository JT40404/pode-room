const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
import { createRequire } from 'node:module';
const req = createRequire(root + '/package.json');
const { Keypair, PublicKey } = req('@solana/web3.js');
const { MintLayout, MINT_SIZE, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } = req('@solana/spl-token');
const bs58 = req('bs58').default;
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const pode = Keypair.generate(); const mint = Keypair.generate().publicKey; const M = mint.toBase58();
Object.assign(process.env, { PODE_SECRET_KEY: bs58.encode(pode.secretKey), PODE_MINT: M, ADMIN_SECRET: 'a'.repeat(20),
  UPSTASH_REDIS_REST_URL: 'https://fake-redis', UPSTASH_REDIS_REST_TOKEN: 't', PODE_SPEND_MODE: 'dryrun',
  AIRDROP_MIN_DAYS: '3', AIRDROP_FULL_DAYS: '60', AIRDROP_MAX_MULT: '3', AIRDROP_DAILY_PCT_OF_LIQUIDITY: '0' });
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
  throw new Error(cmd); };
let price = 0.0001; // $100k mcap
globalThis.fetch = async (url, opts) => { url = String(url);
  if (url.startsWith('https://fake-redis')) { const b = JSON.parse(opts.body); const out = url.endsWith('/pipeline') ? b.map((c) => ({ result: run(c) })) : { result: run(b) }; return { ok: true, json: async () => out }; }
  if (url.includes('api.jup.ag')) return { ok: true, json: async () => ({ [M]: { usdPrice: price } }) };
  if (url.includes('dexscreener')) return { ok: true, json: async () => [{ chainId: 'solana', baseToken: { address: M }, priceUsd: String(price), liquidity: { usd: 30000 } }] };
  throw new Error(url); };
const S = await import(root + '/api/_solana.js');
const A = await import(root + '/api/_airdrop.js');
const c = S.conn();
const mintData = Buffer.alloc(MINT_SIZE);
MintLayout.encode({ mintAuthorityOption: 0, mintAuthority: PublicKey.default, supply: 10n ** 15n, decimals: 6, isInitialized: true, freezeAuthorityOption: 0, freezeAuthority: PublicKey.default }, mintData);
const U = 1000000n; const now = Math.floor(Date.now() / 1000); const D = 86400;
let podeTokens = 400000n; // airdrop wallet holds 400k tokens = $40 at $0.0001
const W = {}; const byAta = {}; const txs = new Map();
function wallet(name, bal, daysAgo) { const kp = Keypair.generate(); const ata = getAssociatedTokenAddressSync(mint, kp.publicKey, true, TOKEN_PROGRAM_ID).toBase58();
  const w = { pk: kp.publicKey.toBase58(), ata, bal }; const sig = ata.slice(0, 12); txs.set(sig, { w, daysAgo });
  w.sigs = [{ signature: sig, err: null, blockTime: now - daysAgo * D }]; W[name] = w; byAta[ata] = w; }
wallet('w1m', 1200000, 10); wallet('w2m', 2000000, 70); wallet('under', 900000, 90); wallet('fresh', 5000000, 1);
c.getAccountInfo = async (k) => (k.equals(mint) ? { owner: TOKEN_PROGRAM_ID, data: mintData, lamports: 1 } : { owner: TOKEN_PROGRAM_ID, data: Buffer.alloc(0), lamports: 1 });
c.getTokenAccountBalance = async (ata) => { if (ata.equals(await S.podeAta())) return { value: { amount: String(podeTokens * U) } }; const w = byAta[ata.toBase58()]; if (!w) throw new Error('none'); return { value: { amount: String(BigInt(w.bal) * U) } }; };
c.getBalance = async () => 1e9;
c.getSignaturesForAddress = async (ata, { before }) => (before ? [] : byAta[ata.toBase58()]?.sigs || []);
c.getParsedTransactions = async (sigs) => sigs.map((s) => { const { w, daysAgo } = txs.get(s); return { blockTime: now - daysAgo * D, meta: { err: null, preTokenBalances: [],
  postTokenBalances: [{ accountIndex: 0, mint: M, uiTokenAmount: { amount: String(BigInt(w.bal) * U) } }] }, transaction: { message: { accountKeys: [{ pubkey: new PublicKey(w.ata) }] } } }; });
c.getLatestBlockhash = async () => ({ blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 1 });
const sc = S.scanConn(); // wallet scans use their own connection
for (const k of ['getAccountInfo', 'getTokenAccountBalance', 'getSignaturesForAddress', 'getParsedTransactions']) sc[k] = (...a) => c[k](...a);

assert(A.AIRDROP.minHold === 1000000, 'holding floor is 1,000,000 tokens');
assert(A.payTier(20000) === null && A.payTier(25000).usd === 5 && A.payTier(60000).usd === 10 && A.payTier(100000).usd === 25 && A.payTier(3e6).usd === 250, 'market-cap ladder: $25k→$5, $50k→$10, $100k→$25 ... $1M+→$250');
// $100k mcap (price 0.0001 × 1B supply)
const mult10 = 1 + 2 * 7 / 57;
const e1 = await A.checkWallet(W.w1m.pk);
assert(e1.eligible && e1.payTier.usd === 25 && Math.abs(e1.amountUsd - 25 * mult10) < 0.02, `1.2M holder, 10 days, $100k mcap: $25 × ${mult10.toFixed(2)} = $${e1.amountUsd} (estimate ${e1.estimate})`);
const e2 = await A.checkWallet(W.w2m.pk);
assert(e2.amountUsd === 75 && e2.amount === 750000, `2M holder, 70 days: $25 × 3 = $75 = ${e2.amount.toLocaleString()} tokens`);
assert(e1.payTier.usd === e2.payTier.usd, 'holding more than the floor does not change the tier (market cap does)');
const eu = await A.checkWallet(W.under.pk);
assert(!eu.eligible, `900k holder is under the floor: ${eu.reason}`);
const ef = await A.checkWallet(W.fresh.pk);
assert(!ef.eligible, `5M holder who bought yesterday not eligible yet: ${ef.reason}`);
price = 0.00002; store.delete('pode:market'); // $20k mcap
let err = null; try { await A.setRound({ id: 'low' }); } catch (e) { err = e.message; }
assert(/below the first payout tier/.test(err || ''), `no round below $25k mcap: ${err}`);
price = 0.0001; store.delete('pode:market');

const r = await A.setRound({ id: 'r1' });
assert(r.budget === 400000 && r.source === 'whole wallet' && r.usd === 40 && r.payTier.usd === 25, `round defaults to the whole wallet: ${r.budget.toLocaleString()} tokens ($${r.usd}), tier $25`);
const big = await A.setRound({ id: 'r2', usd: 1000000 });
assert(big.budget === 400000 && big.cappedBy.includes('wallet balance'), 'asking for $1M is capped at what the wallet holds');
await A.setRound({ id: 'r3' });
price = 0.001; store.delete('pode:market'); // pumps to $1M after opening: round keeps its locked mcap/price
const c1 = await A.claim(W.w1m.pk);
assert(c1.ok && c1.check.payTier.usd === 25 && c1.amount === Math.floor((Math.round(25 * mult10 * 100) / 100) / 0.0001), `claim uses the round's locked market cap and price: ${c1.amount.toLocaleString()} tokens`);
const c2 = await A.claim(W.w2m.pk);
const left = 400000 - c1.amount;
assert(c2.ok && c2.amount === Math.min(750000, left), `last claim gets only what's left: ${c2.amount.toLocaleString()} (wanted 750,000)`);
wallet('w3', 3000000, 40); // register a third holder
const c3 = await A.claim(W.w3.pk);
assert(!c3.ok && /used up|empty/.test(c3.reason), `then claims stop: "${c3.reason}"`);

podeTokens = 400000n; price = 0.0001; store.delete('pode:market');
await A.setRound({ id: 'r4' });
podeTokens = 1000n;
const c4 = await A.claim(W.w3.pk);
assert(c4.ok && c4.amount === 1000, `claim capped at the live wallet balance (${c4.amount})`);
podeTokens = 0n;
const c5 = await A.claim(W.w1m.pk);
assert(!c5.ok, `empty wallet: "${c5.reason}"`);
assert(Number(store.get('pode:ad:spent:r4')) / 1e6 === 1000, 'round accounting matches what was really sent');
