const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
import { createRequire } from 'node:module';
const req = createRequire(root + '/package.json');
const { Keypair, PublicKey } = req('@solana/web3.js');
const { MintLayout, MINT_SIZE, TOKEN_PROGRAM_ID } = req('@solana/spl-token');
const bs58 = req('bs58').default;
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const pode = Keypair.generate(); const mint = Keypair.generate().publicKey; const M = mint.toBase58();
Object.assign(process.env, { PODE_SECRET_KEY: bs58.encode(pode.secretKey), PODE_MINT: M, ADMIN_SECRET: 'a'.repeat(20),
  UPSTASH_REDIS_REST_URL: 'https://fake-redis', UPSTASH_REDIS_REST_TOKEN: 't', PODE_SPEND_MODE: 'dryrun', AIRDROP_MODE: 'percent',
  AIRDROP_PER_WALLET_MAX_USD: '50', AIRDROP_DAILY_PCT_OF_LIQUIDITY: '1.5', AIRDROP_ROUND_MAX_TOKENS: '5000000' });
const store = new Map();
const run = ([cmd, ...a]) => { cmd = cmd.toUpperCase();
  if (cmd === 'GET') return store.get(a[0]) ?? null;
  if (cmd === 'SET') { if (a.includes('NX') && store.has(a[0])) return null; store.set(a[0], String(a[1])); return 'OK'; }
  if (cmd === 'DEL') { store.delete(a[0]); return 1; }
  if (cmd === 'EXISTS') return store.has(a[0]) ? 1 : 0;
  if (['INCR', 'DECR', 'INCRBY', 'DECRBY'].includes(cmd)) { const d = cmd === 'INCR' ? 1n : cmd === 'DECR' ? -1n : BigInt(a[1]) * (cmd === 'DECRBY' ? -1n : 1n); const v = BigInt(store.get(a[0]) ?? 0) + d; store.set(a[0], v.toString()); return Number(v); }
  if (cmd === 'EXPIRE') return 1;
  if (cmd === 'LRANGE') return []; throw new Error(cmd); };
let jup = 0.001, dex = 0.00102, liq = 40000;
globalThis.fetch = async (url, opts) => {
  url = String(url);
  if (url.startsWith('https://fake-redis')) { const b = JSON.parse(opts.body); const out = url.endsWith('/pipeline') ? b.map((c) => ({ result: run(c) })) : { result: run(b) }; return { ok: true, json: async () => out }; }
  if (url.includes('api.jup.ag')) return { ok: jup !== null, status: 200, json: async () => ({ [M]: { usdPrice: jup } }) };
  if (url.includes('dexscreener')) return { ok: true, status: 200, json: async () => (dex === null ? [] : [{ chainId: 'solana', baseToken: { address: M }, priceUsd: String(dex), liquidity: { usd: liq }, volume: { h24: 90000 } }]) };
  throw new Error('fetch ' + url);
};
const S = await import(root + '/api/_solana.js');
const P = await import(root + '/api/_price.js');
const A = await import(root + '/api/_airdrop.js');
const c = S.conn();
const mintData = Buffer.alloc(MINT_SIZE);
MintLayout.encode({ mintAuthorityOption: 0, mintAuthority: PublicKey.default, supply: 10n ** 15n, decimals: 6, isInitialized: true, freezeAuthorityOption: 0, freezeAuthority: PublicKey.default }, mintData);
c.getAccountInfo = async (k) => (k.equals(mint) ? { owner: TOKEN_PROGRAM_ID, data: mintData, lamports: 1 } : null);
c.getBalance = async () => 1e9;
c.getTokenAccountBalance = async () => ({ value: { amount: String(10000000n * 1000000n) } });

const m = await P.getMarket({ fresh: true });
assert(Math.abs(m.priceUsd - 0.00101) < 1e-9 && Math.round(m.marketCapUsd) === 1010000, `price averaged from both sources ($${m.priceUsd}), mcap $${Math.round(m.marketCapUsd)}`);
assert(P.tierUsd(100000) === 0 && P.tierUsd(800000) === 2000 && P.tierUsd(3e6) === 5000 && P.tierUsd(1e8) === 15000, 'market-cap tiers pick the right dollar amount');

const r1 = await A.setRound({ id: 'usd-1', usd: 2000 });
assert(r1.budget === Math.floor(2000 / 0.00101) && r1.priceUsd === m.priceUsd, `$2,000 round = ${r1.budget.toLocaleString()} tokens at the locked price`);
assert(r1.perWalletMax === Math.floor(50 / 0.00101), `per-wallet cap from $50 = ${r1.perWalletMax.toLocaleString()} tokens`);
assert(r1.dailyMax === Math.floor((40000 * 0.015) / 0.00101), `daily cap = 1.5% of $40k liquidity = ${r1.dailyMax.toLocaleString()} tokens`);

const r2 = await A.setRound({ id: 'auto-1', auto: true });
assert(r2.usd === 5000 && r2.budget === 4950495, `auto: $1.01M mcap → $5,000 tier → ${r2.budget.toLocaleString()} tokens`);

jup = 0.0001; // someone dumps or a source glitches: 10x apart
let err = null; try { await P.getMarket({ fresh: true }); } catch (e) { err = e.message; }
assert(/disagree/.test(err || ''), `refuses when sources disagree (${err})`);
err = null; try { await A.setRound({ id: 'bad', usd: 2000 }); } catch (e) { err = e.message; }
assert(/disagree/.test(err || ''), 'no dollar round can open on a disputed price');

jup = 0.00000001; dex = 0.00000001; // price crashes 100,000x
const r3 = await A.setRound({ id: 'crash', usd: 2000 });
assert(r3.budget === 5000000 && r3.cappedBy.length > 0 && r3.usd < 2000, `price crash can't explode a round: capped at ${r3.budget.toLocaleString()} tokens (worth $${r3.usd})`);

jup = 0.001; dex = 0.001;
store.delete('pode:market');
err = null; try { await A.setRound({ id: 'tiny', auto: true, }); } catch (e) { err = e.message; }
const mm = await P.getMarket();
console.log('   at $' + Math.round(mm.marketCapUsd).toLocaleString() + ' mcap, auto tier ->', err || 'opened');
jup = 0.0001; dex = 0.0001; store.delete('pode:market');
err = null; try { await A.setRound({ id: 'tiny2', auto: true }); } catch (e) { err = e.message; }
assert(/tiers say no airdrop/.test(err || ''), `below $250k the default tiers skip airdrops (${err})`);
