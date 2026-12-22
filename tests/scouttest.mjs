// the scout book: the screen, the costs and the keeper-only names
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
const root = process.argv[2] || '.';
const S = await import(pathToFileURL(join(root, 'api/_scout.js')).href);
let n = 0;
const assert = (c, m) => { n++; console.log(c ? `ok ${m}` : `FAIL ${m}`); };
const SOL = 'So11111111111111111111111111111111111111112';
const now = Date.parse('2026-12-21T12:00:00Z');
const pool = (o = {}) => ({
  attributes: { address: o.addr || 'P1', name: `${o.sym || 'AAA'} / SOL`, base_token_price_usd: String(o.price ?? 0.001), market_cap_usd: o.mcap === undefined ? '800000' : o.mcap, fdv_usd: '900000', reserve_in_usd: String(o.liq ?? 60000),
    pool_created_at: new Date(now - (o.ageH ?? 30) * 3600e3).toISOString(),
    price_change_percentage: { h1: '5', h6: '10', h24: '40' },
    transactions: { h1: { buys: o.b1 ?? 200, sells: o.s1 ?? 150 }, h24: { buyers: o.buyers ?? 1000, sellers: o.sellers ?? 800, unique_traders: o.traders ?? 1500 } },
    volume_usd: { h1: String(o.v1 ?? 40000), h6: '200000', h24: String(o.v24 ?? 480000) } },
  relationships: { base_token: { data: { id: `solana_${o.mint || 'MINT1'}` } }, quote_token: { data: { id: `solana_${o.quote || SOL}` } }, dex: { data: { id: 'pumpswap' } } },
});
const row = (o) => S.poolRow(pool(o), {}, now);

// the screen
assert(S.screenFail(row({})) === null, 'a healthy small coin passes the screen');
assert(S.screenFail(row({ liq: 10000 })) === 'thin liquidity', 'thin pools are dropped');
assert(S.screenFail(row({ mcap: '60000000' })) === 'not a low cap', 'big caps are left to the other books');
assert(S.screenFail(row({ ageH: 1 })) === 'too new', 'pairs under a few hours old are skipped');
assert(S.screenFail(row({ b1: 1063, s1: 70 })) === 'one-way flow this hour', 'bot-style one-way buying is dropped');
assert(S.screenFail(row({ buyers: 2000, sellers: 200 })) === 'one-way flow (few sellers)', 'few sellers over the day is dropped');
assert(S.screenFail(row({ quote: 'WBTCxxxx' })) === 'not a SOL or USDC pair', 'odd quote tokens are skipped');
assert(S.screenFail(row({ mint: '8VWH6ntFczuCzTgGeNVarnRDfi6utetSBn3JfTLxpump' })) === 'is pode', 'pode never trades his own token');
assert(S.screenFail(row({ mcap: null })) === null && row({ mcap: null }).mcap === 900000, 'market cap falls back to fdv');

// signals
const sig = S.signals(row({ v1: 60000, v24: 480000, liq: 60000 }));
assert(sig.spike === 3 && sig.turnover === 8, `volume spike and turnover (got ${sig.spike}x, ${sig.turnover}x)`);

// short list: authorities, best pool per token
const rows = [row({ addr: 'A', mint: 'M1', liq: 60000 }), row({ addr: 'B', mint: 'M1', liq: 90000 }), row({ addr: 'C', mint: 'M2' }), row({ addr: 'D', mint: 'M3' })];
const sl = S.shortList(rows, { authorities: { M1: { mint: false, freeze: false }, M2: { mint: true, freeze: false } } });
assert(sl.list.length === 1 && sl.list[0].pool === 'B', 'one pool per token (the deepest), and only tokens with no authorities');
assert(sl.failed['mint authority still set'] === 1 && sl.failed['mint not readable'] === 1, 'tokens with a mint authority or unreadable mints are screened out');

// costs and the book
assert(Math.abs(S.costPct(1000, 50000) - 2) < 1e-9, 'a $1k trade in a $50k pool costs 1% fee + 1% impact');
assert(S.costPct(100000, 1000) === 26, 'impact is capped');
const t = S.cleanTargets({ A: 30, B: 10, C: 10, D: 10, E: 10, F: 10, G: 10, X: 50 }, ['A', 'B', 'C', 'D', 'E', 'F', 'G']);
assert(Object.keys(t).length === 6 && t.A === 12 && !t.X, 'at most 6 coins, 12% each, only short-listed or held ids');
const px = { A: { price: 1, liquidity: 100000 }, B: { price: 2, liquidity: 100000 } };
const r1 = S.rebalanceScout({ cash: 10000, pos: {} }, { A: 12, B: 12 }, px);
assert(r1.trades.length === 2 && r1.cash < 7600 && r1.cash > 7500, `buying pays fee + impact (cash left $${r1.cash.toFixed(2)})`);
const r2 = S.rebalanceScout({ cash: r1.cash, pos: r1.pos }, { B: 12 }, px);
assert(!r2.pos.A && r2.pos.B, 'anything left out of the targets is sold in full');
const dead = { A: { price: 0, liquidity: 0, dead: true }, B: px.B };
assert(S.valueOf({ cash: 0, pos: { A: 100 } }, dead) === 0, 'a drained pool counts as zero');
const r3 = S.rebalanceScout({ cash: 10000, pos: {} }, { A: 12, B: 12 }, { A: { price: 1, liquidity: 100000 }, B: { price: 1, liquidity: 100000 } });
assert(r3.traded <= 6000 + 1e-6, 'turnover stays inside the per-run cap');
console.log(`${n} checks`);
