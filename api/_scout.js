// pode's scout book: a third SIMULATED paper book ($10,000 of pretend money, no trades are ever sent)
// where pode finds his own small Solana coins instead of trading a fixed list.
//
// every 4 hours:
//   1. CODE screens GeckoTerminal's free Solana data (trending pools, new pools, top-volume pools) down to a
//      short list. the screen is the safety net, not the AI: real liquidity, a lower market cap, real trading by
//      many different wallets, sellers as well as buyers (no one-way bot flow), at least a few hours old, SOL or
//      USDC pairs only, and no mint or freeze authority left on the token (read from chain).
//   2. pode reads the short list (volume spikes, momentum, buyers vs sellers, how new the pair is) and sets
//      target weights. code caps him: at most 6 coins, at most 12% each, a turnover limit per run.
//   3. trades are priced like the real thing: a swap fee plus price impact that grows with trade size against
//      the pool's liquidity. a pool that vanishes is marked to zero (a rug costs the book everything in it).
//   benchmark: just holding SOL.
//
// KEEPER ONLY for coin names. small coins are easy to pump, and a public "pode bought X" would read as a call
// (and invite people to game the screen). the public sees the book's value, the benchmark, how many coins it
// holds and how much is cash, never which coins. pode never mentions these coins in chat.
import crypto from 'node:crypto';
import { hasRedis, redis } from './_lib.js';
import { askModel } from './_brain.js';
import { conn } from './_solana.js';
import { APP, extractJson } from './_apprentice.js';

const GT = 'https://api.geckoterminal.com/api/v2';
const SOL_MINT = 'So11111111111111111111111111111111111111112';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qJ1qzXuKTbHkbQvoV3yRvAtyGv';
const PODE_MINT = '8VWH6ntFczuCzTgGeNVarnRDfi6utetSBn3JfTLxpump';
const HOUR = 3600_000;

export const SCOUT = {
  enabled: (process.env.PODE_SCOUT || 'on').toLowerCase() !== 'off',
  startUsd: 10_000,
  everyMs: 4 * HOUR - 5 * 60_000, // runs on a 4-hour cron; a little slack so a late cron still counts
  // the screen
  minLiquidity: 25_000,
  minMcap: 100_000,
  maxMcap: 25_000_000,
  minVolume24: 75_000,
  minTraders24: 300,
  minAgeH: 3,
  newPairH: 72,
  minSellerShare: 0.3, // unique sellers / unique buyers over 24h
  minSellShare1h: 0.15, // sells / buys over the last hour
  shortList: 15,
  // the book
  maxCoins: 6,
  maxWeight: 12, // % of the book per coin
  maxTurnover: 60, // % of the book that can change hands per run
  minTrade: 150, // dollars
  swapFeePct: 1, // fee + priority, per trade
  maxImpactPct: 25,
  deadLiquidity: 3_000, // below this a pool is treated as gone
};
export const scoutActive = () => SCOUT.enabled && hasRedis && !!process.env.ANTHROPIC_API_KEY;
const K = { state: 'pode:scout:state', log: 'pode:scout:log', busy: 'pode:scout:busy', lessons: 'pode:practice:lessons:scout' };
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const r2 = (x) => Math.round(x * 100) / 100;
const num = (v) => { if (v == null || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };

async function getJson(url, timeoutMs = 10000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'pode-room (podechan.org)' }, signal: ctl.signal });
    if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

/* ------------------------------------------------------------ 1. the screen (pure, tested) */

/** one GeckoTerminal pool, flattened to the numbers pode reads */
export function poolRow(p, tokens = {}, now = Date.now()) {
  const a = p?.attributes || {};
  const rel = p?.relationships || {};
  const baseId = rel.base_token?.data?.id || '';
  const quoteId = rel.quote_token?.data?.id || '';
  const mint = baseId.replace(/^solana_/, '');
  const quote = quoteId.replace(/^solana_/, '');
  const tx = a.transactions || {};
  const vol = a.volume_usd || {};
  const ch = a.price_change_percentage || {};
  const created = Date.parse(a.pool_created_at || '');
  const t = tokens[baseId] || {};
  return {
    pool: a.address, mint, quote,
    symbol: clip(t.symbol || String(a.name || '').split(' / ')[0], 16), name: clip(t.name, 40),
    price: num(a.base_token_price_usd),
    mcap: num(a.market_cap_usd) ?? num(a.fdv_usd),
    liquidity: num(a.reserve_in_usd),
    vol1h: num(vol.h1), vol6h: num(vol.h6), vol24: num(vol.h24),
    ch1h: num(ch.h1), ch6h: num(ch.h6), ch24: num(ch.h24),
    buys1h: num(tx.h1?.buys), sells1h: num(tx.h1?.sells),
    buyers24: num(tx.h24?.buyers), sellers24: num(tx.h24?.sellers), traders24: num(tx.h24?.unique_traders),
    ageH: Number.isFinite(created) ? r2((now - created) / HOUR) : null,
    dex: rel.dex?.data?.id || null,
  };
}

/** why a pool fails the screen, or null if it passes */
export function screenFail(r) {
  if (!r?.pool || !r.mint) return 'no data';
  if (r.mint === PODE_MINT) return 'is pode';
  if (r.quote !== SOL_MINT && r.quote !== USDC_MINT) return 'not a SOL or USDC pair';
  if (!(r.price > 0)) return 'no price';
  if (!(r.liquidity >= SCOUT.minLiquidity)) return 'thin liquidity';
  if (!(r.mcap >= SCOUT.minMcap)) return 'too small';
  if (!(r.mcap <= SCOUT.maxMcap)) return 'not a low cap';
  if (!(r.vol24 >= SCOUT.minVolume24)) return 'low volume';
  if (!(r.traders24 >= SCOUT.minTraders24)) return 'few traders';
  if (!(r.ageH >= SCOUT.minAgeH)) return 'too new';
  if (!(r.buyers24 > 0) || !(r.sellers24 / r.buyers24 >= SCOUT.minSellerShare)) return 'one-way flow (few sellers)';
  if (!(r.buys1h > 0) || !(r.sells1h / r.buys1h >= SCOUT.minSellShare1h)) return 'one-way flow this hour';
  return null;
}

/** the numbers that matter for a pick: how much busier the last hour is than the day's average, turnover vs pool */
export function signals(r) {
  const hourlyAvg = r.vol24 > 0 ? r.vol24 / 24 : 0;
  return {
    spike: hourlyAvg > 0 ? r2(r.vol1h / hourlyAvg) : null, // 3 = the last hour traded 3x its daily average
    turnover: r.liquidity > 0 ? r2(r.vol24 / r.liquidity) : null, // daily volume / liquidity
    buySell1h: r.sells1h > 0 ? r2(r.buys1h / r.sells1h) : null,
    isNew: r.ageH != null && r.ageH <= SCOUT.newPairH,
  };
}

/** screen a pile of pools into a short list: best pool per token, passing the screen, ranked by activity */
export function shortList(rows, { authorities = {} } = {}) {
  const best = new Map();
  for (const r of rows) {
    if (!r?.mint) continue;
    const have = best.get(r.mint);
    if (!have || (r.liquidity || 0) > (have.liquidity || 0)) best.set(r.mint, r);
  }
  const passed = []; const failed = {};
  for (const r of best.values()) {
    let why = screenFail(r);
    if (!why) { const au = authorities[r.mint]; if (!au) why = 'mint not readable'; else if (au.mint) why = 'mint authority still set'; else if (au.freeze) why = 'freeze authority set'; }
    if (why) { failed[why] = (failed[why] || 0) + 1; continue; }
    passed.push({ ...r, ...signals(r) });
  }
  const score = (r) => Math.log10(1 + (r.vol24 || 0)) + Math.min(4, r.spike || 0) * 0.6 + Math.min(3, r.turnover || 0) * 0.3 + (r.isNew ? 0.4 : 0);
  passed.sort((a, b) => score(b) - score(a));
  return { list: passed.slice(0, SCOUT.shortList), failed, screened: best.size };
}

/* ------------------------------------------------------------ 2. the book (pure, tested) */

export const valueOf = (book, px) => book.cash + Object.entries(book.pos).reduce((a, [id, u]) => a + u * (px[id]?.price ?? 0), 0);

/** a trade's cost in %: the swap fee plus price impact against the pool's liquidity */
export function costPct(usd, liquidity) {
  const impact = liquidity > 0 ? (100 * Math.abs(usd)) / (2 * liquidity) : SCOUT.maxImpactPct;
  return Math.min(SCOUT.swapFeePct + impact, SCOUT.swapFeePct + SCOUT.maxImpactPct);
}

/** clean pode's target weights: short-listed or held pools only, capped per coin, at most maxCoins, sum <= 100 */
export function cleanTargets(raw, allowed) {
  const w = Object.entries(raw || {}).map(([id, v]) => [id, Number(v)]).filter(([id, n]) => allowed.includes(id) && n > 0)
    .sort((a, b) => b[1] - a[1]).slice(0, SCOUT.maxCoins).map(([id, n]) => [id, Math.min(SCOUT.maxWeight, n)]);
  const out = Object.fromEntries(w);
  const sum = w.reduce((a, [, n]) => a + n, 0);
  if (sum > 100) for (const k of Object.keys(out)) out[k] = (out[k] * 100) / sum;
  return out;
}

/** move toward targets: sells first, then buys, within the turnover cap, paying fee + impact on each trade */
export function rebalanceScout(book, target, px) {
  const value = valueOf(book, px);
  const ids = new Set([...Object.keys(book.pos), ...Object.keys(target)]);
  const deltas = {};
  for (const id of ids) {
    const p = px[id]?.price;
    if (!(p > 0)) continue;
    deltas[id] = ((target[id] || 0) / 100) * value - (book.pos[id] || 0) * p;
  }
  const buys = Object.values(deltas).filter((d) => d > 0).reduce((a, d) => a + d, 0);
  const sells = -Object.values(deltas).filter((d) => d < 0).reduce((a, d) => a + d, 0);
  const limit = (SCOUT.maxTurnover / 100) * value;
  const scale = Math.max(buys, sells) > limit ? limit / Math.max(buys, sells) : 1;
  const pos = { ...book.pos }; let cash = book.cash; let traded = 0; let fees = 0;
  const trades = [];
  for (const id of Object.keys(deltas).sort((a, b) => deltas[a] - deltas[b])) {
    let d = deltas[id] * scale;
    const full = (target[id] || 0) === 0 && d < 0; // a full exit sells everything, however small
    if (!full && Math.abs(d) < SCOUT.minTrade) continue;
    const p = px[id].price;
    if (full) d = -(pos[id] || 0) * p;
    const c = costPct(d, px[id].liquidity) / 100;
    if (d > 0) d = Math.min(d, cash / (1 + c));
    if (Math.abs(d) < 0.01) continue;
    const fee = Math.abs(d) * c;
    pos[id] = (pos[id] || 0) + d / p;
    if (pos[id] * p < 0.01) delete pos[id];
    cash -= d + fee; traded += Math.abs(d); fees += fee;
    trades.push({ id, usd: r2(d), costPct: r2(c * 100) });
  }
  return { cash, pos, traded: r2(traded), fees: r2(fees), trades };
}

/* ------------------------------------------------------------ data */

async function fetchPools() {
  const urls = [
    `${GT}/networks/solana/trending_pools?include=base_token&page=1`,
    `${GT}/networks/solana/trending_pools?include=base_token&page=2`,
    `${GT}/networks/solana/new_pools?include=base_token&page=1`,
    `${GT}/networks/solana/new_pools?include=base_token&page=2`,
    `${GT}/networks/solana/pools?include=base_token&page=1&sort=h24_volume_usd_desc`,
  ];
  const errors = []; const rows = [];
  const now = Date.now();
  for (const u of urls) {
    try {
      const j = await getJson(u);
      const tokens = Object.fromEntries((j.included || []).map((t) => [t.id, t.attributes || {}]));
      for (const p of j.data || []) rows.push(poolRow(p, tokens, now));
    } catch (e) { errors.push(String(e.message || e).slice(0, 80)); }
  }
  return { rows, errors };
}

/** current price + liquidity for pools the book holds (up to 30 per call) */
async function heldPrices(pools) {
  const out = {};
  for (let i = 0; i < pools.length; i += 30) {
    const chunk = pools.slice(i, i + 30);
    try {
      const j = await getJson(`${GT}/networks/solana/pools/multi/${chunk.join(',')}`);
      for (const p of j.data || []) { const r = poolRow(p); if (r.pool) out[r.pool] = r; }
    } catch { /* missing pools are handled by the caller */ }
  }
  return out;
}

/** which tokens still have a mint or freeze authority (read from chain) */
async function authoritiesOf(mints, rpc = conn) {
  const out = {};
  if (!mints.length) return out;
  const { PublicKey } = await import('@solana/web3.js');
  const keys = mints.map((m) => { try { return new PublicKey(m); } catch { return null; } });
  const res = await rpc().getMultipleParsedAccounts(keys.filter(Boolean)).catch(() => null);
  const vals = res?.value || [];
  keys.filter(Boolean).forEach((k, i) => {
    const info = vals[i]?.data?.parsed?.info;
    if (info) out[k.toBase58()] = { mint: !!info.mintAuthority, freeze: !!info.freezeAuthority };
  });
  return out;
}

/* ------------------------------------------------------------ the run */

const VOICE = 'You are pode, practicing in a SIMULATION with pretend money: a "scout" paper book of small Solana coins. Nothing is ever traded for real and none of this is shown to the public by name or given as advice. Small new coins are mostly noise and many go to zero; your job is to learn which signals hold up, not to gamble. Cash is a position. Prefer coins where many different wallets trade both ways; distrust spikes with few sellers. You are scored against simply holding SOL. Write your own name lowercase: pode.';

export async function runScout(now = Date.now(), { ask = askModel, fetchPoolsImpl = fetchPools, heldImpl = heldPrices, authImpl = authoritiesOf, solPrice = null } = {}) {
  if (!scoutActive()) return { active: false };
  const got = await redis(['SET', K.busy, '1', 'NX', 'EX', 240]);
  if (got !== 'OK') return { busy: true };
  try {
    let s = parse(await redis(['GET', K.state]));
    if (s?.lastAt && now - s.lastAt < SCOUT.everyMs) return { notYet: true };
    const { rows, errors } = await fetchPoolsImpl();
    const sol = solPrice ?? await getJson('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd').then((j) => j?.solana?.usd).catch(() => null);
    if (!(sol > 0)) return { skipped: 'no SOL price', errors };
    const pre = rows.filter((r) => !screenFail(r));
    const auth = await authImpl([...new Set(pre.map((r) => r.mint))]).catch(() => ({}));
    const sl = shortList(rows, { authorities: auth });

    if (!s) s = { startedAt: now, runs: 0, book: { cash: SCOUT.startUsd, pos: {} }, bench: { sol: SCOUT.startUsd / sol }, meta: {} };
    const held = Object.keys(s.book.pos);
    const heldNow = held.length ? await heldImpl(held) : {};
    // prices: the short list, plus whatever the book holds. a held pool that vanished or drained is marked to zero
    const px = {};
    for (const r of sl.list) px[r.pool] = { price: r.price, liquidity: r.liquidity };
    for (const id of held) {
      const r = heldNow[id];
      px[id] = r && r.price > 0 && (r.liquidity || 0) >= SCOUT.deadLiquidity ? { price: r.price, liquidity: r.liquidity } : { price: 0, liquidity: 0, dead: true };
    }
    // anything dead is written off now (it can't be sold)
    const writtenOff = [];
    for (const id of held) if (px[id].dead) { writtenOff.push(s.meta[id]?.symbol || id); delete s.book.pos[id]; }

    const valueBefore = valueOf(s.book, px);
    const line = (r) => `${r.pool} ${r.symbol}: mcap $${Math.round(r.mcap / 1e3)}k, liq $${Math.round(r.liquidity / 1e3)}k, vol24 $${Math.round(r.vol24 / 1e3)}k, last hour ${r.spike}x its daily pace, 24h turnover ${r.turnover}x liquidity, ${r.ch1h}% 1h / ${r.ch6h}% 6h / ${r.ch24}% 24h, buys:sells 1h ${r.buySell1h}, ${r.traders24} traders 24h, ${r.isNew ? `NEW pair, ${r.ageH}h old` : `${Math.round(r.ageH / 24)}d old`}`;
    const holding = Object.entries(s.book.pos).map(([id, u]) => {
      const m = s.meta[id] || {}; const v = u * (px[id]?.price || 0);
      const now$ = heldNow[id] || {};
      return `${id} ${m.symbol || '?'}: $${r2(v)} (${r2((v / (valueBefore || 1)) * 100)}% of book), in since ${new Date(m.since || now).toISOString().slice(0, 16)}Z, cost basis $${r2(m.cost || 0)}${now$.ch1h != null ? `, now ${now$.ch1h}% 1h / ${now$.ch24}% 24h, liq $${Math.round((now$.liquidity || 0) / 1e3)}k` : ''}`;
    }).join('\n') || 'nothing (all cash)';
    const lessons = ((await redis(['LRANGE', K.lessons, 0, 9])) || []).map(parse).filter(Boolean).map((l) => `- ${l.text}`).join('\n') || '(none approved yet)';
    const log = ((await redis(['LRANGE', K.log, 0, 11])) || []).map(parse).filter(Boolean);
    const hist = log.slice(0, 6).map((e) => `${e.at ? new Date(e.at).toISOString().slice(5, 16) : '?'}: book $${e.v} vs SOL-hold $${e.bench}`).join('\n') || '(first run)';
    const prompt = `SCOUT BOOK, pretend money. Value $${r2(valueBefore)} (started $${SCOUT.startUsd}); holding SOL instead would be $${r2(s.bench.sol * sol)}.
${writtenOff.length ? `Written off since last run (pool drained or gone): ${writtenOff.join(', ')}.\n` : ''}Holding:
${holding}

Short list (code already removed thin pools, one-way bot flow, very new pairs, and tokens with a mint or freeze authority):
${sl.list.map(line).join('\n') || '(nothing passed the screen this run)'}

Rules: at most ${SCOUT.maxCoins} coins, at most ${SCOUT.maxWeight}% each, the rest stays cash. Every trade pays ${SCOUT.swapFeePct}% plus price impact (size vs liquidity). At most ${SCOUT.maxTurnover}% of the book changes hands per run. Anything you leave out is sold.
Recent runs (newest first):
${hist}
Approved scout lessons:
${lessons}

Set target weights by pool address (the long ids above). Reply with JSON only:
{"weights":{"poolAddress":pct},"why":"under 400 chars: what you saw and why, naming coins is fine (this stays private)","watch":"under 200 chars: what would make you sell"}`;
    const out = extractJson(await ask({ system: VOICE, messages: [{ role: 'user', content: prompt }], maxTokens: 900, model: APP.model }));
    const allowed = [...sl.list.map((r) => r.pool), ...Object.keys(s.book.pos)];
    const readable = !!(out && typeof out.weights === 'object');
    const target = readable ? cleanTargets(out.weights, allowed) : Object.fromEntries(Object.keys(s.book.pos).map((id) => [id, r2(((s.book.pos[id] * px[id].price) / (valueBefore || 1)) * 100)]));
    const res = rebalanceScout(s.book, target, px);
    // cost basis + names for what's held
    for (const t of res.trades) {
      const r = sl.list.find((x) => x.pool === t.id);
      const m = s.meta[t.id] || { symbol: r?.symbol || '?', mint: r?.mint || null, since: now, cost: 0 };
      if (r) { m.symbol = r.symbol; m.mint = r.mint; }
      m.cost = t.usd > 0 ? (m.cost || 0) + t.usd : (m.cost || 0) * Math.max(0, 1 - Math.abs(t.usd) / Math.max(1, (s.book.pos[t.id] || 0) * px[t.id].price));
      s.meta[t.id] = m;
    }
    s.book = { cash: res.cash, pos: res.pos };
    for (const id of Object.keys(s.meta)) if (!s.book.pos[id]) delete s.meta[id];
    s.runs += 1; s.lastAt = now;
    const v = r2(valueOf(s.book, px)); const bench = r2(s.bench.sol * sol);
    const weights = Object.fromEntries(Object.entries(s.book.pos).map(([id, u]) => [id, r2(((u * px[id].price) / (v || 1)) * 100)]));
    const entry = {
      at: now, v, bench, readable, cashPct: r2((s.book.cash / (v || 1)) * 100), coins: Object.keys(s.book.pos).length,
      traded: res.traded, fees: res.fees, writtenOff: writtenOff.length,
      // keeper-only detail
      weights, names: Object.fromEntries(Object.entries(s.meta).map(([id, m]) => [id, m.symbol])), mints: Object.fromEntries(Object.entries(s.meta).map(([id, m]) => [id, m.mint])),
      trades: res.trades.map((t) => ({ ...t, symbol: s.meta[t.id]?.symbol || sl.list.find((x) => x.pool === t.id)?.symbol || '?' })),
      why: clip(out?.why, 420), watch: clip(out?.watch, 220),
      screen: { screened: sl.screened, passed: sl.list.length, failed: sl.failed, errors },
      shortList: sl.list.slice(0, 10).map((r) => ({ symbol: r.symbol, mcap: Math.round(r.mcap), spike: r.spike, ch24: r.ch24, isNew: r.isNew })),
    };
    await redis(['SET', K.state, JSON.stringify(s)]);
    await redis(['LPUSH', K.log, JSON.stringify(entry)]);
    await redis(['LTRIM', K.log, 0, 179]);
    const result = { runs: s.runs, v, bench, coins: entry.coins, readable, passed: sl.list.length, errors };
    // a lesson once a week of runs (42 runs at 4 hours)
    if (s.runs >= 42 && s.runs % 42 === 0) {
      const week = [entry, ...log].slice(0, 42);
      try {
        const lo = extractJson(await ask({ system: VOICE, messages: [{ role: 'user', content: `Your scout book over the last week: $${week.at(-1).v} -> $${entry.v}; holding SOL: $${week.at(-1).bench} -> $${entry.bench}. Fees and impact paid: $${r2(week.reduce((a, e) => a + (e.fees || 0), 0))}. Written off: ${week.reduce((a, e) => a + (e.writtenOff || 0), 0)} coins. Your reasons, oldest first: ${week.slice().reverse().map((e) => e.why).filter(Boolean).slice(-12).join(' | ')}\nLessons you already have:\n${lessons}\nWrite ONE concrete, reusable lesson (under 220 chars) about which signals held up or failed, or null. Reply with JSON only: {"lesson":"..."}` }], maxTokens: 400, model: APP.model }));
        const t = clip(lo?.lesson, 240);
        if (t) {
          const id = `lesson-scout-${now.toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
          await redis(['HSET', 'pode:app:queue', id, JSON.stringify({ id, kind: 'lesson', role: 'scout', text: t, at: now })]);
          result.lesson = id;
        }
      } catch (e) { result.lessonError = e.message; }
    }
    return result;
  } finally {
    await redis(['DEL', K.busy]);
  }
}

/** the scout book for the council window. names, reasons and the short list only for the keeper */
export async function scoutView({ admin = false } = {}) {
  if (!scoutActive()) return { active: false };
  const s = parse(await redis(['GET', K.state]));
  const log = ((await redis(['LRANGE', K.log, 0, 11])) || []).map(parse).filter(Boolean);
  const pub = (e) => ({ at: e.at, v: e.v, bench: e.bench, cashPct: e.cashPct, coins: e.coins, traded: e.traded, fees: e.fees, writtenOff: e.writtenOff, readable: e.readable, screen: { screened: e.screen?.screened, passed: e.screen?.passed } });
  const lessons = ((await redis(['LRANGE', K.lessons, 0, 9])) || []).map(parse).filter(Boolean).map((l) => l.text);
  return {
    active: true, runs: s?.runs || 0, startedAt: s?.startedAt || null, startUsd: SCOUT.startUsd,
    rules: { maxCoins: SCOUT.maxCoins, maxWeight: SCOUT.maxWeight, minLiquidity: SCOUT.minLiquidity, minMcap: SCOUT.minMcap, maxMcap: SCOUT.maxMcap, everyHours: 4 },
    latest: log[0] ? (admin ? log[0] : pub(log[0])) : null,
    log: log.map((e) => (admin ? e : pub(e))),
    lessons: admin ? lessons : [],
  };
}
