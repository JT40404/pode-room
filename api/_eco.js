// pode's ecosystem desk (PRIVATE, keeper only; nothing here is shown publicly or said in chat).
//
//  1. ANALYTICS + SENTIMENT, daily, from free public data:
//     - SOL and Solana-native majors (CoinGecko), the Solana memecoin sector (CoinGecko category)
//     - Crypto Fear & Greed (alternative.me), CoinGecko trending searches
//     - DexScreener paid boosts on Solana (count and spend only: an "attention for sale" gauge; names are never stored)
//     - Solana network activity (TPS, priority fees) from pode's own RPC
//     - X (Twitter) post counts, only if X_BEARER_TOKEN is set (needs a paid X API plan); otherwise skipped
//     pode writes a short private "market read" from it.
//  2. TWO PAPER BOOKS, $10,000 each, SIMULATED (no trades are ever sent):
//     - majors: SOL + the top Solana-native majors by volume. benchmark: just holding SOL
//     - memes: the top Solana memecoins by volume. benchmark: an equal-weight basket of the same coins
//     Daily target weights with caps and a turnover limit; costs per trade; the universe refreshes weekly.
//  3. Weekly lessons per book, waiting for the keeper's OK like every other lesson.
import crypto from 'node:crypto';
import { hasRedis, redis } from './_lib.js';
import { askModel } from './_brain.js';
import { conn } from './_solana.js';
import { APP, extractJson } from './_apprentice.js';

const DAY = 86400_000;
const CG = 'https://api.coingecko.com/api/v3';
export const ECO = {
  enabled: (process.env.PODE_ECO || 'on').toLowerCase() !== 'off',
  startUsd: 10_000,
  // solana-native majors pode may trade (coingecko ids). stablecoins, wrapped and bridged assets are left out on purpose
  majorsList: ['solana', 'jupiter-exchange-solana', 'jito-governance-token', 'raydium', 'pyth-network', 'pump-fun', 'render-token', 'helium', 'drift-protocol', 'orca', 'kamino', 'wormhole', 'marinade', 'tensor', 'zeus-network', 'metaplex'],
  majorsN: 10,
  memesN: 10,
  memeMinVolume: 1_000_000,
  memeMinMcap: 10_000_000,
  maxWeight: { majors: 40, memes: 25 }, // % of a book per asset
  maxTurnover: 50, // % of a book that can change hands per day
  cost: { majors: 0.3, memes: 1.0 }, // % per trade
};
export const ecoActive = () => ECO.enabled && hasRedis && !!process.env.ANTHROPIC_API_KEY;
const K = { state: 'pode:eco:state', log: 'pode:eco:log', snap: 'pode:eco:snap', read: 'pode:eco:read', lessons: (b) => `pode:practice:lessons:${b}`, busy: 'pode:eco:busy' };
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const r2 = (x) => Math.round(x * 100) / 100;
const dayKey = (t) => new Date(t).toISOString().slice(0, 10);

/* ------------------------------------------------------------ 1. collect */

async function getJson(url, { fetchImpl = fetch, headers = {}, timeoutMs = 10000 } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(url, { headers: { accept: 'application/json', 'user-agent': 'pode-room (podechan.org)', ...headers }, signal: ctl.signal });
    if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

const row = (x) => ({ id: x.id, symbol: String(x.symbol || '').toUpperCase(), price: x.current_price, mcap: x.market_cap, volume: x.total_volume, ch24: x.price_change_percentage_24h_in_currency ?? x.price_change_percentage_24h ?? null, ch7d: x.price_change_percentage_7d_in_currency ?? null });

/** everything pode reads today. never throws; missing pieces are null with an error noted */
export async function collect({ held = [], get = getJson, now = Date.now(), rpc = conn } = {}) {
  const errors = [];
  const safe = async (name, p) => { try { return await p; } catch (e) { errors.push(`${name}: ${String(e.message || e).slice(0, 80)}`); return null; } };
  const ids = [...new Set([...ECO.majorsList, ...held])].join(',');
  const [majors, memes, trending, fng, boosts, network, x] = await Promise.all([
    safe('majors', get(`${CG}/coins/markets?vs_currency=usd&ids=${ids}&order=volume_desc&per_page=100&price_change_percentage=24h,7d`)),
    safe('memes', get(`${CG}/coins/markets?vs_currency=usd&category=solana-meme-coins&order=volume_desc&per_page=30&price_change_percentage=24h,7d`)),
    safe('trending', get(`${CG}/search/trending`)),
    safe('fear&greed', get('https://api.alternative.me/fng/?limit=7')),
    safe('boosts', get('https://api.dexscreener.com/token-boosts/top/v1')),
    safe('network', networkStats(rpc)),
    safe('x', xCounts(get)),
  ]);
  const memeRows = (Array.isArray(memes) ? memes : []).map(row);
  const majorRows = (Array.isArray(majors) ? majors : []).map(row);
  const sol = majorRows.find((r) => r.id === 'solana') || null;
  const sector = memeRows.slice(0, 20);
  const avg = (rows, k) => { const v = rows.map((r) => r[k]).filter((n) => Number.isFinite(n)); return v.length ? r2(v.reduce((a, b) => a + b, 0) / v.length) : null; };
  const solBoosts = (Array.isArray(boosts) ? boosts : []).filter((b) => b.chainId === 'solana');
  return {
    at: now,
    sol,
    majors: majorRows,
    memes: memeRows,
    sectors: {
      majors: { avg24h: avg(majorRows.filter((r) => r.id !== 'solana'), 'ch24'), avg7d: avg(majorRows.filter((r) => r.id !== 'solana'), 'ch7d') },
      memes: { avg24h: avg(sector, 'ch24'), avg7d: avg(sector, 'ch7d'), volume: sector.reduce((a, r) => a + (r.volume || 0), 0) },
    },
    sentiment: {
      fearGreed: Array.isArray(fng?.data) ? fng.data.map((d) => ({ value: Number(d.value), label: d.value_classification })) : null,
      trending: Array.isArray(trending?.coins) ? trending.coins.slice(0, 10).map((c) => ({ symbol: String(c.item?.symbol || '').toUpperCase(), ch24: c.item?.data?.price_change_percentage_24h?.usd ?? null, solana: memeRows.concat(majorRows).some((r) => r.id === c.item?.id) })) : null,
      paidBoosts: { solana: solBoosts.length, spend: solBoosts.reduce((a, b) => a + (Number(b.totalAmount) || 0), 0) }, // count + spend only, never names
      x,
    },
    network,
    errors,
  };
}

async function networkStats(rpc) {
  const c = rpc();
  const [perf, fees] = await Promise.all([c.getRecentPerformanceSamples(10), c.getRecentPrioritizationFees().catch(() => [])]);
  const tps = perf.length ? Math.round(perf.reduce((a, p) => a + p.numTransactions / p.samplePeriodSecs, 0) / perf.length) : null;
  const pf = fees.map((f) => f.prioritizationFee).sort((a, b) => a - b);
  return { tps, medianPriorityFee: pf.length ? pf[Math.floor(pf.length / 2)] : null };
}

/** X post counts for a few queries, only with X_BEARER_TOKEN (paid X API). null otherwise */
async function xCounts(get) {
  const token = process.env.X_BEARER_TOKEN;
  if (!token) return null;
  const queries = { solana: '(solana OR $SOL) -is:retweet', memecoins: '(memecoin OR memecoins) solana -is:retweet', pode: '($pode OR podechan) -is:retweet' };
  const out = {};
  for (const [k, q] of Object.entries(queries)) {
    const j = await get(`https://api.x.com/2/tweets/counts/recent?granularity=day&query=${encodeURIComponent(q)}`, { headers: { authorization: `Bearer ${token}` } });
    const days = (j?.data || []).map((d) => d.tweet_count);
    out[k] = { today: days.at(-1) ?? null, prior: days.length > 1 ? Math.round(days.slice(0, -1).reduce((a, b) => a + b, 0) / (days.length - 1)) : null };
  }
  return out;
}

/** a compact text version for prompts (pode's market read, his council calls, his pode desk) */
export function snapshotText(s) {
  if (!s) return 'no ecosystem data today.';
  const p = (v) => (v == null ? '?' : `${v > 0 ? '+' : ''}${Number(v).toFixed(1)}%`);
  const fg = s.sentiment?.fearGreed;
  return [
    s.sol ? `SOL $${s.sol.price} (${p(s.sol.ch24)} 24h, ${p(s.sol.ch7d)} 7d).` : null,
    `solana majors avg ${p(s.sectors?.majors?.avg24h)} 24h / ${p(s.sectors?.majors?.avg7d)} 7d. solana memecoins avg ${p(s.sectors?.memes?.avg24h)} 24h / ${p(s.sectors?.memes?.avg7d)} 7d, top-20 volume $${Math.round((s.sectors?.memes?.volume || 0) / 1e6)}M.`,
    fg?.length ? `fear & greed ${fg[0].value} (${fg[0].label}), a week ago ${fg.at(-1).value}.` : null,
    s.sentiment?.trending?.length ? `trending searches: ${s.sentiment.trending.slice(0, 7).map((t) => t.symbol + (t.solana ? '*' : '')).join(', ')} (* = solana).` : null,
    s.sentiment?.paidBoosts ? `paid dexscreener boosts on solana right now: ${s.sentiment.paidBoosts.solana} (paid attention, not demand).` : null,
    s.network?.tps ? `network: ~${s.network.tps} tps, median priority fee ${s.network.medianPriorityFee ?? '?'} micro-lamports.` : null,
    s.sentiment?.x ? `x posts today vs average: solana ${s.sentiment.x.solana?.today}/${s.sentiment.x.solana?.prior}, memecoins ${s.sentiment.x.memecoins?.today}/${s.sentiment.x.memecoins?.prior}, $pode ${s.sentiment.x.pode?.today}/${s.sentiment.x.pode?.prior}.` : 'x sentiment: not connected.',
  ].filter(Boolean).join(' ');
}

/* ------------------------------------------------------------ 2. paper books (pure math, tested) */

export const bookValue = (b, prices) => b.cash + Object.entries(b.pos).reduce((a, [id, u]) => a + u * (prices[id] ?? 0), 0);

/** clean the model's target weights: known ids only, per-asset cap, sum <= 100 */
export function cleanWeights(raw, universe, cap) {
  const w = {};
  for (const [id, v] of Object.entries(raw || {})) {
    const n = Number(v);
    if (!universe.includes(id) || !(n > 0)) continue;
    w[id] = Math.min(cap, n);
  }
  const sum = Object.values(w).reduce((a, b) => a + b, 0);
  if (sum > 100) for (const k of Object.keys(w)) w[k] = (w[k] * 100) / sum;
  return w;
}

/**
 * move a book toward target weights (% of book value), at most `maxTurnover`% of the book traded today,
 * paying `costPct` on traded notional. anything not in the target (or no longer priced) is sold toward 0.
 */
export function rebalance(book, target, prices, { costPct, maxTurnover }) {
  const value = bookValue(book, prices);
  const ids = new Set([...Object.keys(book.pos), ...Object.keys(target)]);
  const want = {};
  const deltas = {};
  for (const id of ids) {
    const p = prices[id];
    if (!(p > 0)) continue; // no price: can't trade it today
    const have = (book.pos[id] || 0) * p;
    want[id] = ((target[id] || 0) / 100) * value;
    deltas[id] = want[id] - have;
  }
  // turnover = the larger of total buys and total sells, so a swap (sell A, buy B) counts once
  const buys = Object.values(deltas).filter((d) => d > 0).reduce((x, d) => x + d, 0);
  const sells = -Object.values(deltas).filter((d) => d < 0).reduce((x, d) => x + d, 0);
  const turnover = Math.max(buys, sells);
  const limit = (maxTurnover / 100) * value;
  const scale = turnover > limit && turnover > 0 ? limit / turnover : 1;
  const pos = { ...book.pos };
  let cash = book.cash;
  let traded = 0;
  // sells first, so buys can be funded
  const order = Object.keys(deltas).sort((a, b) => deltas[a] - deltas[b]);
  for (const id of order) {
    let d = deltas[id] * scale;
    if (Math.abs(d) < 0.01) continue;
    const p = prices[id];
    if (d > 0) d = Math.min(d, cash / (1 + costPct / 100)); // can't spend cash we don't have
    if (Math.abs(d) < 0.01) continue;
    const fee = Math.abs(d) * (costPct / 100);
    pos[id] = (pos[id] || 0) + d / p;
    if (pos[id] < 1e-12) delete pos[id];
    cash -= d + fee;
    traded += Math.abs(d);
  }
  return { cash, pos, traded: r2(traded), fees: r2(traded * (costPct / 100)) };
}

export const weightsOf = (book, prices) => {
  const v = bookValue(book, prices);
  return Object.fromEntries(Object.entries(book.pos).map(([id, u]) => [id, v > 0 ? r2(((u * (prices[id] ?? 0)) / v) * 100) : 0]));
};

/** pick the books' universes from today's data */
export function pickUniverse(snap) {
  const majors = snap.majors.filter((r) => ECO.majorsList.includes(r.id) && r.price > 0).sort((a, b) => (b.volume || 0) - (a.volume || 0)).slice(0, ECO.majorsN).map((r) => r.id);
  if (!majors.includes('solana') && snap.sol) { majors.pop(); majors.unshift('solana'); }
  const memes = snap.memes.filter((r) => r.price > 0 && (r.volume || 0) >= ECO.memeMinVolume && (r.mcap || 0) >= ECO.memeMinMcap).slice(0, ECO.memesN).map((r) => r.id);
  return { majors, memes };
}

/* ------------------------------------------------------------ the daily run */

const VOICE = 'You are pode, practicing market analysis and portfolio management in a SIMULATION. What you write is shown publicly on your ecosystem desk, clearly labelled as practice with pretend money; it is never sent as a trade and never advice to anyone, so never tell anyone to buy or sell. Be disciplined: you are scored against simple benchmarks, and matching the benchmark is fine. Sentiment is context, not a signal by itself; paid boosts are paid attention, not demand. Always write your own name and your token as "pode" (and $pode), lowercase, even at the start of a sentence.';

async function lessons(b) {
  const l = ((await redis(['LRANGE', K.lessons(b), 0, 9])) || []).map(parse).filter(Boolean);
  return l.length ? l.map((x) => `- ${x.text}`).join('\n') : '(none approved yet)';
}

async function queueLesson(role, text) {
  const t = clip(text, 240);
  if (!t) return null;
  const id = `lesson-${role}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  await redis(['HSET', 'pode:app:queue', id, JSON.stringify({ id, kind: 'lesson', role, text: t, at: Date.now() })]);
  return id;
}

function priceMap(snap) {
  const m = {};
  for (const r of [...snap.majors, ...snap.memes]) if (r.price > 0) m[r.id] = r.price;
  return m;
}

export async function runEco(now = Date.now(), { ask = askModel, collectImpl = collect } = {}) {
  if (!ecoActive()) return { active: false };
  const got = await redis(['SET', K.busy, '1', 'NX', 'EX', 240]);
  if (got !== 'OK') return { busy: true };
  try {
    let s = parse(await redis(['GET', K.state]));
    const today = dayKey(now);
    if (s?.lastDay === today) return { already: today };
    const held = s ? [...new Set([...Object.keys(s.books.majors.pos), ...Object.keys(s.books.memes.pos), ...Object.keys(s.bench.memes.pos)])] : [];
    const snap = await collectImpl({ held, now });
    await redis(['SET', K.snap, JSON.stringify(snap), 'EX', 3 * 86400]);
    const prices = priceMap(snap);
    if (!(prices.solana > 0)) return { skipped: 'no SOL price today', errors: snap.errors };

    // start, and refresh the universes weekly
    if (!s) {
      const u = pickUniverse(snap);
      const memeBench = rebalance({ cash: ECO.startUsd, pos: {} }, Object.fromEntries(u.memes.map((id) => [id, 100 / u.memes.length])), prices, { costPct: ECO.cost.memes, maxTurnover: 100 });
      s = {
        startedAt: now, days: 0, lastDay: null, universe: { ...u, refreshedAt: now },
        books: { majors: { cash: ECO.startUsd, pos: {} }, memes: { cash: ECO.startUsd, pos: {} } },
        bench: { majors: { cash: 0, pos: { solana: ECO.startUsd / prices.solana } }, memes: memeBench },
      };
    } else if (now - s.universe.refreshedAt >= 7 * DAY) {
      const u = pickUniverse(snap);
      s.universe = { ...u, refreshedAt: now };
      // the meme benchmark re-balances into the new basket, paying the same costs
      const bm = rebalance(s.bench.memes, Object.fromEntries(u.memes.map((id) => [id, 100 / u.memes.length])), prices, { costPct: ECO.cost.memes, maxTurnover: 100 });
      s.bench.memes = { cash: bm.cash, pos: bm.pos };
    }

    const log = ((await redis(['LRANGE', K.log, 0, 13])) || []).map(parse).filter(Boolean);
    const nameOf = Object.fromEntries([...snap.majors, ...snap.memes].map((r) => [r.id, r.symbol]));
    const table = (book) => s.universe[book].map((id) => { const r = [...snap.majors, ...snap.memes].find((x) => x.id === id); return r ? `${id} (${r.symbol}) $${r.price} ${r.ch24?.toFixed?.(1)}% 24h ${r.ch7d?.toFixed?.(1)}% 7d vol $${Math.round((r.volume || 0) / 1e6)}M` : `${id}: no data`; }).join('\n');
    const hist = log.slice(0, 7).map((e) => `${e.day}: majors $${e.v.majors} (SOL-hold $${e.v.majorsBench}), memes $${e.v.memes} (basket $${e.v.memesBench})`).join('\n') || '(day one)';
    const prompt = `Today's Solana market:
${snapshotText(snap)}

MAJORS universe (book benchmark: holding SOL):
${table('majors')}
Current majors weights: ${JSON.stringify(weightsOf(s.books.majors, prices))} (rest is cash). Max ${ECO.maxWeight.majors}% per asset.
Approved majors lessons:
${await lessons('majors')}

MEMES universe (benchmark: equal-weight basket of these):
${table('memes')}
Current memes weights: ${JSON.stringify(weightsOf(s.books.memes, prices))} (rest is cash). Max ${ECO.maxWeight.memes}% per asset.
Approved memes lessons:
${await lessons('memes')}

History (newest first):
${hist}

Costs: majors ${ECO.cost.majors}% per trade, memes ${ECO.cost.memes}% per trade; at most ${ECO.maxTurnover}% of a book changes hands per day.
1. Write your private market read (what the data says about the Solana market and its sentiment today, plainly, under 600 chars).
2. Set target weights (percent of each book; cash is whatever's left) using the ids above.
Reply with JSON only:
{"read":"...","majors":{"weights":{"id":pct},"why":"under 300 chars"},"memes":{"weights":{"id":pct},"why":"under 300 chars"}}`;
    const out = extractJson(await ask({ system: VOICE, messages: [{ role: 'user', content: prompt }], maxTokens: 1400, model: APP.model }));
    const readable = !!(out?.majors && out?.memes);
    const tMaj = readable ? cleanWeights(out.majors.weights, s.universe.majors, ECO.maxWeight.majors) : weightsOf(s.books.majors, prices);
    const tMem = readable ? cleanWeights(out.memes.weights, s.universe.memes, ECO.maxWeight.memes) : weightsOf(s.books.memes, prices);
    const a = rebalance(s.books.majors, tMaj, prices, { costPct: ECO.cost.majors, maxTurnover: ECO.maxTurnover });
    const b = rebalance(s.books.memes, tMem, prices, { costPct: ECO.cost.memes, maxTurnover: ECO.maxTurnover });
    s.books.majors = { cash: a.cash, pos: a.pos };
    s.books.memes = { cash: b.cash, pos: b.pos };
    s.days += 1;
    s.lastDay = today;
    const v = {
      majors: r2(bookValue(s.books.majors, prices)), majorsBench: r2(bookValue(s.bench.majors, prices)),
      memes: r2(bookValue(s.books.memes, prices)), memesBench: r2(bookValue(s.bench.memes, prices)),
    };
    const entry = {
      day: today, at: now, v, readable,
      majors: { weights: weightsOf(s.books.majors, prices), why: clip(out?.majors?.why, 320), traded: a.traded, fees: a.fees },
      memes: { weights: weightsOf(s.books.memes, prices), why: clip(out?.memes?.why, 320), traded: b.traded, fees: b.fees },
      names: nameOf,
      fearGreed: snap.sentiment?.fearGreed?.[0] || null,
    };
    const read = clip(out?.read, 640);
    if (read) await redis(['SET', K.read, JSON.stringify({ at: now, text: read }), 'EX', 4 * 86400]);
    await redis(['SET', K.state, JSON.stringify(s)]);
    await redis(['LPUSH', K.log, JSON.stringify(entry)]);
    await redis(['LTRIM', K.log, 0, 89]);

    // weekly lesson per book, once there's a week of history
    const res = { day: today, v, readable, errors: snap.errors };
    if (s.days >= 7 && (s.days % 7 === 1 || s.days % 7 === 2)) {
      const book = s.days % 7 === 1 ? 'majors' : 'memes';
      const week = [entry, ...log].slice(0, 7);
      const first = week.at(-1);
      try {
        const lo = extractJson(await ask({ system: VOICE, messages: [{ role: 'user', content: `Your ${book} paper book over ${week.length} days: $${first.v[book]} -> $${entry.v[book]}; benchmark $${first.v[book + 'Bench']} -> $${entry.v[book + 'Bench']}. Daily reasons: ${week.slice().reverse().map((e) => `${e.day}: ${e[book].why}`).join('; ')}. Fees paid: $${r2(week.reduce((x, e) => x + (e[book].fees || 0), 0))}.\nLessons you already have:\n${await lessons(book)}\nWrite ONE concrete, reusable lesson (under 220 chars) for this book, or null. Reply with JSON only: {"lesson":"..."}` }], maxTokens: 400, model: APP.model }));
        res.lesson = await queueLesson(book, lo?.lesson);
      } catch (e) { res.lessonError = e.message; }
    }
    return res;
  } finally {
    await redis(['DEL', K.busy]);
  }
}

/** one line of ecosystem context for pode's other prompts (council calls, the pode desk) */
export async function ecoLine() {
  if (!hasRedis) return '';
  const [snap, read] = await Promise.all([redis(['GET', K.snap]).then(parse), redis(['GET', K.read]).then(parse)]);
  if (!snap) return '';
  return `${snapshotText(snap)}${read?.text ? ` your own read: ${read.text}` : ''}`;
}

/** keeper-only view */
export async function ecoAdmin() {
  if (!ecoActive()) return { active: false };
  const [s, snap, read] = await Promise.all([redis(['GET', K.state]).then(parse), redis(['GET', K.snap]).then(parse), redis(['GET', K.read]).then(parse)]);
  const log = ((await redis(['LRANGE', K.log, 0, 13])) || []).map(parse).filter(Boolean);
  const lessonsBy = {};
  for (const b of ['majors', 'memes']) lessonsBy[b] = ((await redis(['LRANGE', K.lessons(b), 0, 9])) || []).map(parse).filter(Boolean).map((l) => l.text);
  return {
    active: true, days: s?.days || 0, startedAt: s?.startedAt || null, universe: s?.universe || null,
    latest: log[0] || null, log, read, lessons: lessonsBy,
    snapshot: snap ? { at: snap.at, text: snapshotText(snap), fearGreed: snap.sentiment?.fearGreed?.[0] || null, xConnected: !!snap.sentiment?.x, paidBoosts: snap.sentiment?.paidBoosts || null, network: snap.network, errors: snap.errors } : null,
    settings: { startUsd: ECO.startUsd, cost: ECO.cost, maxWeight: ECO.maxWeight, maxTurnover: ECO.maxTurnover },
  };
}
