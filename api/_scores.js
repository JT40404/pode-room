// powerbomb high scores: three letters, like an old arcade cabinet. the top 100 are kept, the top 10 shown.
// GET /api/scores -> { top: [{ rank, name, score, wave, cycle, at }] }
// POST /api/scores { op: 'start' } -> { run }  (a signed ticket for one game, asked for when a game starts)
// POST /api/scores { op: 'submit', run, name, score, wave, cycle, powerbombs, nukes } -> { ok, rank, top }
// scores come from the player's browser, so this can't be cheat-proof. it does turn away the easy fakes: every score needs
// a ticket from a real game start, each ticket is good once, the game has to have lasted long enough for that score,
// and there's a per-address rate limit. names are three letters or digits, nothing else.
import { noteActivity } from './_activity.js';
import crypto from 'node:crypto';
import { hasRedis, redis, pipeline, clientIp, rateLimit } from './_lib.js';

const K = { board: 'pode:pb:scores', used: 'pode:pb:used:' };
export const KEEP = 100, SHOW = 10;
export const MIN_MS = 15000;             // no score from a game shorter than this
export const PTS_PER_SEC = 25000;        // far more than anyone scores per second, even deep into new game plus
export const MAX_SCORE = 500_000_000;
const TICKET_MS = 6 * 3600000;           // a ticket is good for six hours of play
const secret = () => process.env.SESSION_SECRET || '';
const sign = (s) => crypto.createHmac('sha256', 'pb-scores:' + secret()).update(s).digest('base64url').slice(0, 32);

export const cleanName = (n) => { const s = String(n || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return s.length === 3 ? s : null; };

export function makeTicket(now = Date.now()) {
  const id = crypto.randomBytes(9).toString('base64url'), body = `${id}.${now}`;
  return `${body}.${sign(body)}`;
}
export function readTicket(t, now = Date.now()) {
  const m = /^([A-Za-z0-9_-]{12})\.(\d{13})\.([A-Za-z0-9_-]{32})$/.exec(String(t || ''));
  if (!m) return null;
  const body = `${m[1]}.${m[2]}`, want = sign(body);
  if (!crypto.timingSafeEqual(Buffer.from(want), Buffer.from(m[3]))) return null;
  const t0 = Number(m[2]);
  if (now - t0 > TICKET_MS || t0 > now + 5000) return null;
  return { id: m[1], t0 };
}
/** is this score possible for a game that ran this long? */
export function plausible(score, ms) {
  if (!Number.isInteger(score) || score <= 0 || score > MAX_SCORE) return false;
  if (ms < MIN_MS) return false;
  return score <= (ms / 1000) * PTS_PER_SEC;
}

const num = (v, hi) => Math.max(0, Math.min(hi, Math.floor(Number(v) || 0)));
export async function top(n = SHOW) {
  if (!hasRedis) return [];
  const raw = await redis(['ZREVRANGE', K.board, 0, n - 1]);
  return (raw || []).map((m, i) => { try { const e = JSON.parse(m); return { rank: i + 1, name: e.n, score: e.s, wave: e.w, cycle: e.c, at: e.at }; } catch { return null; } }).filter(Boolean);
}

export async function submit(body, ip, now = Date.now()) {
  const tk = readTicket(body.run, now);
  if (!tk) return { ok: false, error: 'that game ticket is no good' };
  const name = cleanName(body.name);
  if (!name) return { ok: false, error: 'three letters' };
  const score = Number(body.score);
  if (!plausible(score, now - tk.t0)) return { ok: false, error: 'that score doesn\'t add up' };
  const fresh = await redis(['SET', K.used + tk.id, '1', 'NX', 'EX', Math.ceil(TICKET_MS / 1000) + 60]);
  if (!fresh) return { ok: false, error: 'that game\'s score is already in' };
  // ties: whoever got there first stays ahead (a tiny time-based fraction breaks the tie)
  const entry = { n: name, s: score, w: num(body.wave, 9999), c: num(body.cycle, 999), pb: num(body.powerbombs, 1e6), nk: num(body.nukes, 1e6), at: now, id: tk.id };
  const rankScore = score + (1 - (now % 1e10) / 1e10) * 0.5;
  await pipeline([['ZADD', K.board, rankScore, JSON.stringify(entry)], ['ZREMRANGEBYRANK', K.board, 0, -(KEEP + 1)]]);
  const list = await top(KEEP);
  const at = list.findIndex((e) => e.at === now && e.name === name && e.score === score);
  await noteActivity('game', now);
  return { ok: true, rank: at >= 0 ? at + 1 : null, top: list.slice(0, SHOW) };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!hasRedis) return res.status(200).json({ top: [], off: true });
    if (req.method === 'GET') return res.status(200).json({ top: await top(SHOW) });
    if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST' });
    const ip = clientIp(req), b = req.body || {};
    if (b.op === 'start') {
      if (!(await rateLimit('pbstart', ip, 30))) return res.status(429).json({ error: 'slow down' });
      return res.status(200).json({ run: makeTicket() });
    }
    if (b.op === 'submit') {
      if (!(await rateLimit('pbsubmit', ip, 6))) return res.status(429).json({ error: 'slow down' });
      const r = await submit(b, ip);
      return res.status(r.ok ? 200 : 400).json(r);
    }
    return res.status(400).json({ error: 'start or submit' });
  } catch (e) {
    console.error('scores', e);
    return res.status(500).json({ error: 'high score trouble' });
  }
}
