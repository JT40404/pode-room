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
  GOV_EVERY_DAYS: '7', GOV_VOTE_LENGTH_HOURS: '48', GOV_ROUND_PCT: '2', GOV_POT: 'pct', GOV_SIGNED_VOTES: 'on', GOV_QUORUM_PCT: '5', GOV_LOCK_DAYS: '90', GOV_CLAIM_DAYS: '7', ANTHROPIC_API_KEY: 'test', PODE_ADMIN_WALLETS: 'ADMINwa11et1111111111111111111111111111111', ...extra,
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


const P = await import(root + '/api/_practice.js');
const AP = await import(root + '/api/_apprentice.js');
const Sess = await import(root + '/api/_session.js');
const govApi = (await import(root + '/api/gov.js')).default;
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e * Math.max(1, Math.abs(b));
const DAY = 86400000;

// ---- math
assert(near(P.swapCost(100, 10000), 100 * (0.01 + 0.01)), 'swap cost = fee + size/liquidity');
assert(P.swapCost(0, 1) === 0 && near(P.swapCost(-100, 10000), P.swapCost(100, 10000)), 'swap cost is symmetric, zero for no trade');
let b = P.rebalanceTrader({ cash: 1000, tokens: 0 }, 50, 0.01, 20000);
assert(near(b.cash, 500) && near(b.tokens * 0.01, 500 - b.costPaid), 'buying half: cash 500, tokens worth 500 minus costs');
const b2 = P.rebalanceTrader({ cash: b.cash, tokens: b.tokens }, 0, 0.01, 20000);
assert(b2.tokens < 1e-9 && b2.cash < 1000 && b2.cash > 950, 'round trip loses only the costs');
const k = P.lpL(1000, 1);
assert(near(P.lpValue(k, 1), 1000), 'LP worth what went in at the same price');
assert(near(P.lpValue(k, 4), 2000), 'price x4: LP x2 (hold 50/50 would be x2.5): impermanent loss');
let mm = P.mmDay({ cash: 1000, k: 0, fees: 0 }, { price: 1, liquidityUsd: 10000, volume24hUsd: 50000 }, 100);
assert(mm.feeToday === 0 && mm.k > 0 && near(P.lpValue(mm.k, 1) + mm.cash, 1000 - mm.costPaid), 'day one: deposit, no fees yet');
const mm2 = P.mmDay(mm, { price: 1, liquidityUsd: 10000, volume24hUsd: 50000 }, 100);
assert(near(mm2.feeToday, 50000 * 0.002 * (P.lpValue(mm.k, 1) / 10000)), 'fees = volume x LP fee x pool share');

// ---- 10 simulated days
const prices = [0.000016, 0.000017, 0.0000155, 0.000015, 0.000018, 0.000019, 0.0000175, 0.000016, 0.0000165, 0.000017, 0.000018];
let day = 0; const prompts = [];
const ask = async ({ messages, system }) => {
  const p = messages[0].content; prompts.push({ p, system });
  if (p.includes('Decide for the next 24 hours')) return day === 3 ? 'i dunno' : JSON.stringify({ trader: { pct: day === 0 ? 100 : 30, confidence: 55, why: 'thin pool, small size' }, mm: { pct: 60, why: 'volume is high relative to liquidity' } });
  if (p.includes('ONE concrete, reusable lesson')) return JSON.stringify({ lesson: p.includes('market maker') ? 'when volume/liquidity is above 2x, fees beat impermanent loss; stay in the pool' : 'in a thin pool, rebalancing costs eat small edges; move less often' });
  if (p.includes('apprentice developer')) return JSON.stringify({ spec: { summary: 'add a $10k tier', changes: ['AIRDROP_MCAP_PAYOUT_TIERS gains 10000:2'], settings: ['AIRDROP_LOW_TIER_USD=2: small, safe'], edgeCases: ['mcap flickers around 10k'], tests: ['tier picks $2 at $12k'], rollout: 'dryrun one round first', rollback: 'remove the tier' }, review: 'the $10k tier can be checked: share of rounds where airdrop could pay.', lesson: 'say which env var changes and its safe default' });
  return '{}';
};
const market = async () => ({ priceUsd: prices[day], liquidityUsd: 20000, volume24hUsd: 30000, buys24h: 100, sells24h: 90 });
const metrics = async () => ({ holders: 131, top10Pct: 26.6, hold: { medianDays: 12 }, marketCapUsd: 16000 });
// an approved idea so the developer has something to spec
store.set('pode:app:ideas', [JSON.stringify({ title: 'add a $10k airdrop tier', area: 'governance', problem: 'p', proposal: 'q', tradeoff: 't', measure: 'm' })]);
const t0 = Date.UTC(2026, 11, 19, 4, 43);
let r = await P.runPractice(t0, { ask, market, metrics });
assert(r.day && r.trader === 50, `day one: trader capped at +50 points (asked 100, got ${r.trader})`);
r = await P.runPractice(t0 + 3600e3, { ask, market, metrics });
assert(r.already, 'only once per day');
const outs = [];
for (day = 1; day <= 9; day++) outs.push(await P.runPractice(t0 + day * DAY, { ask, market, metrics }));
const log = store.get('pode:practice:log').map((x) => JSON.parse(x));
const d3 = log.find((e) => e.day === '2026-12-22');
assert(d3 && !d3.readable && d3.traderPct === log.find((e) => e.day === '2026-12-21').traderPct, 'unreadable answer: he keeps yesterday\'s positions');
assert(log[0].feeToday > 0 && log[0].v.mmFees > 0, 'market maker earns fees from real volume');
assert(Object.values(log[0].v).every((x) => Number.isFinite(x)), 'all valuations are numbers');
const q = Object.values(Object.fromEntries([...(store.get('pode:app:queue') || new Map())])).map((x) => JSON.parse(x));
const roles = q.map((x) => x.role).sort();
assert(JSON.stringify(roles) === JSON.stringify(['dev', 'mm', 'trader']), `days 7-9: one trader, one market-maker, one developer lesson queued (${roles})`);
const spec = JSON.parse(store.get('pode:practice:specs')[0]);
assert(spec.idea === 'add a $10k airdrop tier' && spec.tests.length === 1, 'developer wrote a spec for the approved idea');
assert(prompts.every((x) => !/real trade|buy now|financial advice/i.test(x.p)) && prompts.some((x) => /SIMULATION/.test(x.system || '')), 'prompts say it is a simulation');

// ---- review routes role lessons to that role only
const tl = q.find((x) => x.role === 'trader');
await AP.review(tl.id, 'approve');
assert(store.get('pode:practice:lessons:trader')?.length === 1 && !(store.get('pode:app:lessons') || []).length, 'approved trader lesson feeds the trader only');
await P.runPractice(t0 + 10 * DAY, { ask, market: async () => ({ priceUsd: 0.000018, liquidityUsd: 20000, volume24hUsd: 30000 }), metrics });
const last = prompts.filter((x) => x.p.includes('Decide for the next 24 hours')).pop().p;
assert(last.includes('rebalancing costs eat small edges'), 'next decision uses the approved trader lesson');

// ---- private: only the keeper gets the desk
store.set('pode:gov:current', JSON.stringify({ id: 'r1', n: 1, status: 'voting', openedAt: t0, endsAt: t0 + 2 * DAY, budget: 1, totalWeight: 1, quorumPct: 5 }));
const res = () => { const o = { code: 0, body: null }; return Object.assign(o, { setHeader() {}, status(c) { o.code = c; return o; }, json(b) { o.body = b; return o; } }); };
const G = await import(root + '/api/_gov.js');
const S = await import(root + '/api/_solana.js');
const cn = S.conn();
const mintData = Buffer.alloc(MINT_SIZE);
MintLayout.encode({ mintAuthorityOption: 0, mintAuthority: PublicKey.default, supply: 10n ** 15n, decimals: 6, isInitialized: true, freezeAuthorityOption: 0, freezeAuthority: PublicKey.default }, mintData);
cn.getAccountInfo = async (k) => (k.equals(mint) ? { owner: TOKEN_2022_PROGRAM_ID, data: mintData, lamports: 1, executable: false } : null);
cn.getAccountInfoAndContext = async (k) => ({ context: { slot: 1 }, value: await cn.getAccountInfo(k) });
G.setMemoWriter(async () => 'sig');
let rs = res();
const origTally = G.tally;
await govApi({ method: 'GET', headers: {}, query: {} }, rs).catch(() => {});
assert(rs.body?.practice?.active && !rs.body.preflight && !rs.body.admin, 'visitors can open the practice desk (simulated books), but keeper settings stay private');
rs = res();
await govApi({ method: 'GET', headers: { 'x-pode-session': Sess.makeSession({ w: 'ADMINwa11et1111111111111111111111111111111' }) }, query: {} }, rs).catch(() => {});
assert(rs.body?.practice?.active && rs.body.practice.days === 11, 'keeper sees the desk');
const line = await AP.apprenticeLine();
assert(!/trad|market mak|paper/i.test(line), 'pode\'s chat context says nothing about the practice desk');
