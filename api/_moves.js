// how pode moves in powerbomb, from the games people play: what his robot body needs to be able to do.
// POST /api/moves { summary }  -> stored anonymously (no player, no address kept), the last 300 games
// GET  /api/moves              -> the roll-up: jumps, flips, landings, hip and knee range and speed, carrying, throwing
// the CAD job reads the roll-up and scales it from game units to his real size.
import { hasRedis, redis, pipeline, clientIp, rateLimit } from './_lib.js';

const K = { list: 'pode:moves:games', agg: 'pode:moves:agg', count: 'pode:moves:count' };
export const KEEP = 300;
export const GAME_HEIGHT = 1.31; // pode's game body, floor to head top, in game units
const n = (v, lo, hi) => { const x = Number(v); return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : null; };
const arr = (a, max, f) => (Array.isArray(a) ? a.slice(0, max).map(f).filter((v) => v != null) : []);

/** a game's summary from the browser -> a clean one, or null. anything out of range is dropped */
export function cleanSummary(b) {
  if (!b || typeof b !== 'object' || b.v !== 1) return null;
  const secs = n(b.secs, 0, 4 * 3600); if (!secs || secs < 10) return null;
  const pair = (p, lim) => (Array.isArray(p) && p.length === 2 ? [n(p[0], -lim, lim), n(p[1], -lim, lim)] : null);
  const jumps = arr(b.jumps, 80, (j) => { if (!j) return null; const air = n(j.air, 0.1, 8), h = n(j.h, 0, 30), flips = n(j.flips, 0, 20); if (air == null || h == null || flips == null) return null; return { air, h, flips, vUp: n(j.vUp, 0, 60) || 0, vLand: n(j.vLand, 0, 80) || 0 }; });
  return {
    secs, jumps,
    hip: pair(b.hip, 180), knee: pair(b.knee, 180),
    hipVel: n(b.hipVel, 0, 20000) || 0, kneeVel: n(b.kneeVel, 0, 20000) || 0, spinVel: n(b.spinVel, 0, 50000) || 0,
    carry: n(b.carry, 0, 1) || 0, grabs: n(b.grabs, 0, 10000) || 0,
    throws: arr(b.throws, 60, (v) => n(v, 0, 100)), bombs: arr(b.bombs, 60, (v) => n(v, 0, 100)),
    slings: n(b.slings, 0, 10000) || 0, superSlings: n(b.superSlings, 0, 10000) || 0,
    play: cleanPlay(b.play),
  };
}

// how the game went (for his game lab): counts only, nothing about the player
export const STAGE_NAMES = ['hyper', 'mars', 'jupiter', 'uranus'];
export function cleanPlay(p) {
  if (!p || typeof p !== 'object') return null;
  const c = (k, hi) => n(p[k], 0, hi) || 0;
  return {
    secs: c('secs', 4 * 3600), score: c('score', 1e9), cycle: c('cycle', 99), wave: c('wave', 999), how: ['eaten', 'shredded', 'quit'].includes(p.how) ? p.how : 'eaten',
    chomps: c('chomps', 999), hits: c('hits', 999), combos: c('combos', 9999), comboBest: c('comboBest', 9999), juggles: c('juggles', 9999), jugMax: c('jugMax', 999),
    ricochets: c('ricochets', 9999), perfects: c('perfects', 9999), tables: c('tables', 9999), bosses: c('bosses', 99), qteHit: c('qteHit', 999), qteMiss: c('qteMiss', 999), flyOuts: c('flyOuts', 99),
    stages: (Array.isArray(p.stages) ? p.stages : []).filter((x) => STAGE_NAMES.includes(x)).slice(0, 12),
  };
}
/** how people play: how long, how far they get, what gets them, which moves they use */
export function playStats(games) {
  const G = games.map((g) => g.play).filter(Boolean);
  if (!G.length) return null;
  const share = (f) => r2(G.filter(f).length / G.length), avg = (f) => r2(G.reduce((a, g) => a + f(g), 0) / G.length);
  const qa = G.reduce((a, g) => a + g.qteHit + g.qteMiss, 0), slings = games.reduce((a, g) => a + (g.slings || 0), 0);
  const warps = G.reduce((a, g) => a + g.stages.filter((x) => x !== 'hyper').length * 2, 0);
  return {
    games: G.length,
    minutes: { p50: r2(pct(G.map((g) => g.secs / 60), 0.5)), p90: r2(pct(G.map((g) => g.secs / 60), 0.9)) },
    ended: { eaten: share((g) => g.how === 'eaten'), shredded: share((g) => g.how === 'shredded'), quit: share((g) => g.how === 'quit') },
    reached: Object.fromEntries(STAGE_NAMES.map((st) => [st, share((g) => g.stages.includes(st))])),
    score: { p50: pct(G.map((g) => g.score), 0.5), p90: pct(G.map((g) => g.score), 0.9) },
    bitesPerMin: r2(pct(G.map((g) => g.chomps / Math.max(1, g.secs / 60)), 0.5)),
    spaceHitsPerGame: avg((g) => g.hits),
    comboBest: { p50: pct(G.map((g) => g.comboBest), 0.5), p90: pct(G.map((g) => g.comboBest), 0.9) },
    juggleUse: share((g) => g.juggles > 0), jugglesPerGame: avg((g) => g.juggles), jugMaxP90: pct(G.map((g) => g.jugMax), 0.9),
    ricochetsPerGame: avg((g) => g.ricochets), perfectShare: slings ? r2(G.reduce((a, g) => a + g.perfects, 0) / slings) : null,
    wormholeHitRate: qa ? r2(G.reduce((a, g) => a + g.qteHit, 0) / qa) : null, flyOutsPerWarp: warps ? r2(G.reduce((a, g) => a + g.flyOuts, 0) / warps) : null,
    tablesPerGame: avg((g) => g.tables), bossesPerGame: avg((g) => g.bosses),
  };
}
const pct = (xs, p) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const r2 = (v) => (v == null ? null : Math.round(v * 100) / 100);
/** the roll-up of many games */
export function aggregate(games) {
  const J = games.flatMap((g) => g.jumps), secs = games.reduce((a, g) => a + g.secs, 0);
  const lows = (k) => games.map((g) => g[k] && g[k][0]).filter((v) => v != null), highs = (k) => games.map((g) => g[k] && g[k][1]).filter((v) => v != null);
  return {
    games: games.length, minutes: Math.round(secs / 60), jumps: J.length,
    air: { p50: r2(pct(J.map((j) => j.air), 0.5)), p90: r2(pct(J.map((j) => j.air), 0.9)) },
    height: { p50: r2(pct(J.map((j) => j.h), 0.5)), p90: r2(pct(J.map((j) => j.h), 0.9)) },
    flips: { p90: r2(pct(J.map((j) => j.flips), 0.9)), max: r2(Math.max(0, ...J.map((j) => j.flips))), share: J.length ? r2(J.filter((j) => j.flips >= 0.75).length / J.length) : 0 },
    landing: { p50: r2(pct(J.map((j) => j.vLand), 0.5)), p90: r2(pct(J.map((j) => j.vLand), 0.9)) },
    takeoff: { p90: r2(pct(J.map((j) => j.vUp), 0.9)) },
    hip: lows('hip').length ? [pct(lows('hip'), 0.05), pct(highs('hip'), 0.95)] : null,
    knee: lows('knee').length ? [pct(lows('knee'), 0.05), pct(highs('knee'), 0.95)] : null,
    hipVel: pct(games.map((g) => g.hipVel), 0.9), kneeVel: pct(games.map((g) => g.kneeVel), 0.9), spinVel: pct(games.map((g) => g.spinVel), 0.9),
    carry: r2(secs ? games.reduce((a, g) => a + g.carry * g.secs, 0) / secs : 0),
    throws: games.reduce((a, g) => a + g.throws.length, 0), powerbombs: games.reduce((a, g) => a + g.bombs.length, 0),
    superSlings: games.reduce((a, g) => a + g.superSlings, 0), play: playStats(games), at: Date.now(),
  };
}

/** the roll-up in his real size: game units scaled so his game body matches his CAD model's height */
export function realScale(agg, heightMm) {
  if (!agg || !agg.jumps) return null;
  const k = heightMm / GAME_HEIGHT / 1000, g = 9.81; // metres per game unit
  const hm = (agg.height.p90 || 0) * k, v = Math.sqrt(2 * g * hm), air = (2 * v) / g;
  return {
    games: agg.games, jumps: agg.jumps,
    jumpMm: Math.round(hm * 1000), jumpTypicalMm: Math.round((agg.height.p50 || 0) * k * 1000), takeoff: r2(v), airtime: r2(air),
    flips: agg.flips.p90, flipsMax: agg.flips.max, flipShare: agg.flips.share,
    flipRate: air > 0 ? r2((agg.flips.p90 || 0) / air) : null, // turns a second he'd need, in real gravity
    landing: r2(Math.sqrt(2 * g * hm)), // falling back from that height
    hip: agg.hip, knee: agg.knee, hipVel: agg.hipVel, kneeVel: agg.kneeVel,
    carry: agg.carry, throws: agg.throws, powerbombs: agg.powerbombs,
  };
}

export async function readAgg() {
  if (!hasRedis) return null;
  try { return JSON.parse((await redis(['GET', K.agg])) || 'null'); } catch { return null; }
}
export async function record(summary, now = Date.now()) {
  const s = cleanSummary(summary);
  if (!s) return { ok: false, error: 'nothing to learn from' };
  const [, , count] = await pipeline([['LPUSH', K.list, JSON.stringify(s)], ['LTRIM', K.list, 0, KEEP - 1], ['INCR', K.count]]);
  // re-roll at most once a minute (and always for the first games)
  const old = await readAgg();
  if (!old || now - (old.at || 0) > 60000 || Number(count) <= 20) {
    const games = ((await redis(['LRANGE', K.list, 0, KEEP - 1])) || []).map((x) => { try { return JSON.parse(x); } catch { return null; } }).filter(Boolean);
    const agg = { ...aggregate(games), total: Number(count) || games.length, at: now };
    await redis(['SET', K.agg, JSON.stringify(agg)]);
  }
  return { ok: true };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!hasRedis) return res.status(200).json({ off: true });
    if (req.method === 'GET') return res.status(200).json({ agg: await readAgg() });
    if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST' });
    if (!(await rateLimit('pbmoves', clientIp(req), 10))) return res.status(429).json({ error: 'slow down' });
    const r = await record(req.body);
    return res.status(r.ok ? 200 : 400).json(r);
  } catch (e) {
    console.error('moves', e);
    return res.status(500).json({ error: 'moves trouble' });
  }
}
