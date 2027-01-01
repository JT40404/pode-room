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



const E = await import(root + '/api/_eco.js');
const P = await import(root + '/api/_practice.js');
const AP = await import(root + '/api/_apprentice.js');
const DAY = 86400000;
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e * Math.max(1, Math.abs(b));

// ---- weights
let w = E.cleanWeights({ solana: 60, jup: 30, 'not-in-universe': 10, bad: -5 }, ['solana', 'jup'], 40);
assert(w.solana === 40 && w.jup === 30 && !w['not-in-universe'] && !w.bad, 'weights: unknown ids dropped, per-asset cap applied');
w = E.cleanWeights({ a: 25, b: 25, c: 25, d: 25, e: 25 }, ['a', 'b', 'c', 'd', 'e'], 25);
assert(near(Object.values(w).reduce((x, y) => x + y, 0), 100), 'weights over 100% are scaled down to 100');

// ---- rebalance
const prices = { solana: 50, jup: 0.5, wif: 0.4 };
let b = E.rebalance({ cash: 10000, pos: {} }, { solana: 40, jup: 20 }, prices, { costPct: 0.3, maxTurnover: 50 });
const v1 = E.bookValue(b, prices);
assert(near(b.traded, 5000) && near(v1, 10000 - 5000 * 0.003) && b.cash > 0, 'turnover cap: 60% wanted, 50% traded, fees paid');
b = E.rebalance({ cash: 0, pos: { solana: 100 } }, { jup: 100 }, prices, { costPct: 1, maxTurnover: 100 });
assert(b.cash >= -1e-9 && (b.pos.jup || 0) > 0 && !b.pos.solana, 'sells first, then buys with the proceeds; never negative cash');
b = E.rebalance({ cash: 1000, pos: { gone: 5 } }, {}, { ...prices }, { costPct: 1, maxTurnover: 100 });
assert(b.pos.gone === 5, 'an asset with no price today is left alone, not dumped at zero');

// ---- universe
const mk = (id, symbol, price, volume, mcap, ch24 = 1, ch7d = 2) => ({ id, symbol, current_price: price, total_volume: volume, market_cap: mcap, price_change_percentage_24h_in_currency: ch24, price_change_percentage_7d_in_currency: ch7d });
const majorsRaw = [mk('solana', 'sol', 50, 2e9, 3e10), mk('jupiter-exchange-solana', 'jup', 0.5, 3.6e7, 6e8), mk('raydium', 'ray', 1.2, 2e7, 3e8), mk('pyth-network', 'pyth', 0.1, 1e7, 3e8), mk('pump-fun', 'pump', 0.003, 6.8e7, 9e8)];
const memesRaw = [mk('official-trump', 'trump', 3, 1e8, 2.6e8), mk('dogwifcoin', 'wif', 0.4, 4e7, 1.1e8), mk('fartcoin', 'fartcoin', 0.07, 2e7, 6.9e7), mk('tiny', 'tiny', 0.001, 5e5, 1e6), mk('bonk', 'bonk', 0.00001, 1.9e7, 9e8)];
const snap0 = { majors: majorsRaw.map((x) => ({ id: x.id, symbol: x.symbol.toUpperCase(), price: x.current_price, volume: x.total_volume, mcap: x.market_cap })), memes: memesRaw.map((x) => ({ id: x.id, symbol: x.symbol.toUpperCase(), price: x.current_price, volume: x.total_volume, mcap: x.market_cap })), sol: { price: 50 } };
const u = E.pickUniverse(snap0);
assert(u.majors[0] === 'pump-fun' || u.majors.includes('solana'), 'majors universe includes SOL');
assert(u.majors.includes('solana') && !u.majors.includes('official-trump') && u.memes.includes('official-trump') && !u.memes.includes('tiny'), 'memes need real volume and size; majors only from the native list');

// ---- collect (fake sources)
let calls = [];
const fakeGet = async (url, opts = {}) => {
  calls.push(url);
  if (url.includes('ids=')) return majorsRaw;
  if (url.includes('solana-meme-coins')) return memesRaw;
  if (url.includes('search/trending')) return { coins: [{ item: { symbol: 'sol', id: 'solana', data: { price_change_percentage_24h: { usd: -0.8 } } } }, { item: { symbol: 'mon', id: 'monad', data: {} } }] };
  if (url.includes('alternative.me')) return { data: [{ value: '10', value_classification: 'Extreme Fear' }, { value: '8', value_classification: 'Extreme Fear' }] };
  if (url.includes('token-boosts')) return [{ chainId: 'solana', totalAmount: 100, description: 'SOME OFFENSIVE NAME', tokenAddress: 'Bad1' }, { chainId: 'ethereum', totalAmount: 5 }];
  if (url.includes('api.x.com')) return { data: [{ tweet_count: 100 }, { tweet_count: 300 }] };
  throw new Error('unexpected ' + url);
};
const fakeRpc = () => ({ getRecentPerformanceSamples: async () => [{ numTransactions: 6000, samplePeriodSecs: 60 }], getRecentPrioritizationFees: async () => [{ prioritizationFee: 5 }, { prioritizationFee: 1000 }, { prioritizationFee: 50 }] });
let s1 = await E.collect({ get: fakeGet, rpc: fakeRpc });
const js = JSON.stringify(s1);
assert(s1.sol.price === 50 && s1.memes.length === 5 && s1.sentiment.fearGreed[0].value === 10 && s1.sentiment.paidBoosts.solana === 1 && s1.network.tps === 100, 'collects market, sector, sentiment and network data');
assert(!js.includes('OFFENSIVE') && !js.includes('Bad1'), 'paid boosts: only count and spend kept, never names or addresses');
assert(s1.sentiment.x === null && !calls.some((c) => c.includes('api.x.com')), 'no X key: X is skipped, nothing called');
process.env.X_BEARER_TOKEN = 'test-token';
s1 = await E.collect({ get: fakeGet, rpc: fakeRpc });
assert(s1.sentiment.x?.solana?.today === 300 && s1.sentiment.x?.solana?.prior === 100, 'with an X key: post counts today vs average');
delete process.env.X_BEARER_TOKEN;
const failing = await E.collect({ get: async (u) => { if (u.includes('alternative')) throw new Error('down'); return fakeGet(u); }, rpc: fakeRpc });
assert(failing.sentiment.fearGreed === null && failing.errors.some((e) => /fear/.test(e)) && failing.sol, 'one source down doesn\'t sink the rest');
const txt = E.snapshotText(s1);
assert(/SOL \$50/.test(txt) && /fear & greed 10 \(Extreme Fear\)/.test(txt) && /paid attention, not demand/.test(txt), 'snapshot text for prompts');

// ---- ten simulated days
let day = 0; const prompts = [];
const walk = (p, i, k) => p * (1 + 0.03 * Math.sin(i * (k + 1)));
const collectImpl = async ({ now }) => {
  const i = day;
  const m = majorsRaw.map((x, k) => ({ id: x.id, symbol: x.symbol.toUpperCase(), price: walk(x.current_price, i, k), volume: x.total_volume, mcap: x.market_cap, ch24: 1, ch7d: 2 }));
  const me = memesRaw.map((x, k) => ({ id: x.id, symbol: x.symbol.toUpperCase(), price: walk(x.current_price, i, k + 3), volume: x.total_volume, mcap: x.market_cap, ch24: 2, ch7d: -3 }));
  return { at: now, sol: m[0], majors: m, memes: me, sectors: { majors: {}, memes: {} }, sentiment: { fearGreed: [{ value: 10 + i, label: 'Extreme Fear' }], trending: [], paidBoosts: { solana: 1, spend: 100 }, x: null }, network: { tps: 100 }, errors: [] };
};
const ask = async ({ messages }) => {
  const p = messages[0].content; prompts.push(p);
  if (p.includes('Set target weights')) return day === 4 ? 'no idea' : JSON.stringify({ read: 'extreme fear, memes bleeding, majors holding up.', majors: { weights: { solana: 50, 'jupiter-exchange-solana': 20, 'official-trump': 30 }, why: 'mostly SOL in a fearful tape' }, memes: { weights: { 'official-trump': 25, dogwifcoin: 25 }, why: 'only the deepest memes' } });
  if (p.includes('paper book over')) return JSON.stringify({ lesson: p.includes('majors') ? 'in extreme fear, sitting closer to the SOL benchmark costs less than guessing' : 'thin memes eat 1% fees; trade less' });
  return '{}';
};
const t0 = Date.UTC(2027, 0, 1, 5, 13);
for (day = 0; day <= 9; day++) await E.runEco(t0 + day * DAY, { ask, collectImpl });
const r = await E.runEco(t0 + 9 * DAY + 3600e3, { ask, collectImpl });
assert(r.already, 'once per day');
const log = store.get('pode:eco:log').map((x) => JSON.parse(x));
const st = JSON.parse(store.get('pode:eco:state'));
assert(log.length === 10 && st.days === 10, 'ten days logged');
assert(!log[0].majors.weights['official-trump'], 'majors book can\'t buy a memecoin (not in its universe)');
assert(Object.values(log[0].memes.weights).every((x) => x <= 25.5), 'memes book respects the 25% per-asset cap');
const d4 = log.find((e) => e.day === '2027-01-05');
assert(d4 && !d4.readable, 'unreadable answer: positions held');
assert(log.every((e) => Number.isFinite(e.v.majors) && Number.isFinite(e.v.memesBench)), 'books and benchmarks valued every day');
assert(st.universe.refreshedAt === t0 + 7 * DAY, 'universe refreshed after a week');
const q = [...(store.get('pode:app:queue') || new Map()).values()].map((x) => JSON.parse(x));
assert(q.some((x) => x.role === 'majors') && q.some((x) => x.role === 'memes'), 'weekly lessons for each book wait for the keeper');
const ml = q.find((x) => x.role === 'majors');
await AP.review(ml.id, 'approve');
assert(store.get('pode:practice:lessons:majors')?.length === 1, 'an approved book lesson feeds that book');
day = 10; await E.runEco(t0 + 10 * DAY, { ask, collectImpl });
assert(prompts.filter((p) => p.includes('Set target weights')).pop().includes('closer to the SOL benchmark'), 'next decision uses it');
const line = await E.ecoLine();
assert(/SOL \$/.test(line) && /your own read: extreme fear/.test(line), 'ecosystem context line for council calls and the pode desk');
const adm = await E.ecoAdmin();
assert(adm.active && adm.latest && adm.read?.text && adm.snapshot?.xConnected === false, 'keeper view');

// ---- delegation track
const dprompts = [];
const dask = async ({ messages, system }) => { dprompts.push(messages[0].content + system); return JSON.stringify({ title: 'revocable snapshot delegation', summary: 's', mechanics: ['holder signs a delegation message', 'direct vote overrides'], attacks: [{ attack: 'delegating right before a snapshot', mitigation: 'delegations count only if signed 24h before the snapshot' }, { attack: 'vote buying', mitigation: 'votes stay public; delegates have caps' }], lean_properties: ['delegated weight is counted once', 'a direct vote overrides the delegate'], spec: { changes: ['c'], settings: ['GOV_DELEGATION=off: default off'], tests: ['t'], rollout: 'off by default; one round in test mode' }, open_questions: ['q'], idea: { title: 'let holders delegate their vote', problem: 'turnout is low', proposal: 'revocable delegation', tradeoff: 'delegate capture', measure: 'turnout' }, lesson: 'always give holders a direct-vote override' }); };
const out = await P.delegationCycle(dask, { rounds: async () => [{ id: 'r1', result: { winner: 'lock', voters: 6, voted: 40e6 }, holders: 49, totalWeight: 492e6, quorumPct: 5 }], metrics: async () => ({ holders: 131, bigHolders: 51, top10Pct: 26.6 }) });
const doc = JSON.parse(store.get('pode:practice:delegation')[0]);
assert(out.design === 'revocable snapshot delegation' && doc.attacks.length === 2 && doc.leanProperties.length === 2, 'delegation design stored with attacks and lean properties');
assert(dprompts[0].includes('6 voters of 49 eligible') && dprompts[0].includes('direct vote overrides') && dprompts[0].includes('delegating right before a snapshot'), 'design is grounded in real rounds and must handle the known attacks');
const q2 = [...store.get('pode:app:queue').values()].map((x) => JSON.parse(x));
assert(q2.some((x) => x.kind === 'idea' && x.area === 'governance' && x.title.startsWith('delegation:')) && q2.some((x) => x.role === 'dev' && /override/.test(x.text)), 'a short idea and a lesson go to the keeper queue');
const pa = await P.practiceAdmin();
assert(pa.delegation?.[0]?.title === 'revocable snapshot delegation', 'keeper desk shows the design');
