import crypto from 'node:crypto';

// Shared helpers for the serverless functions. Files starting with "_" are
// not exposed as routes by Vercel.

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
export const hasRedis = Boolean(REDIS_URL && REDIS_TOKEN);

/** run one redis command over Upstash's REST API, e.g. redis(['INCR', 'k']) */
export async function redis(cmd) {
  if (!hasRedis) return null;
  const r = await fetch(REDIS_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  if (!r.ok) throw new Error(`redis ${r.status}`);
  return (await r.json()).result;
}

export async function pipeline(cmds) {
  if (!hasRedis) return null;
  const r = await fetch(`${REDIS_URL}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds),
  });
  if (!r.ok) throw new Error(`redis ${r.status}`);
  return (await r.json()).map((x) => x.result);
}

/** the caller's ip. vercel sets x-real-ip / x-vercel-forwarded-for itself, so those can't be faked by the client */
export function clientIp(req) {
  const h = req.headers || {};
  const first = (v) => (Array.isArray(v) ? v[0] : v || '').split(',')[0].trim();
  return first(h['x-real-ip']) || first(h['x-vercel-forwarded-for']) || first(h['x-forwarded-for']) || req.socket?.remoteAddress || 'anon';
}

/** constant-time check of an "Authorization: Bearer <secret>" header */
export function bearerOk(req, secret) {
  const s = String(secret || '');
  if (s.length < 16) return false;
  const got = Buffer.from(String(req.headers?.authorization || ''));
  const want = Buffer.from(`Bearer ${s}`);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

/** one shared lock: true for the first caller in `sec` seconds, false for everyone else */
export async function onceEvery(key, sec) {
  if (!hasRedis) return true;
  try { return (await redis(['SET', `pode:once:${key}`, '1', 'NX', 'EX', sec])) === 'OK'; } catch { return false; }
}

// per-instance fallback when no redis is configured
const memory = new Map();

/** fixed-window rate limit. returns true if the request is allowed */
export async function rateLimit(bucket, ip, limit, windowSec = 60) {
  const win = Math.floor(Date.now() / 1000 / windowSec);
  const key = `pode:rl:${bucket}:${ip}:${win}`;
  if (hasRedis) {
    try {
      const [count] = await pipeline([['INCR', key], ['EXPIRE', key, windowSec + 5]]);
      return count <= limit;
    } catch {
      // fall through to memory if redis hiccups
    }
  }
  const n = (memory.get(key) || 0) + 1;
  memory.set(key, n);
  if (memory.size > 5000) memory.clear();
  return n <= limit;
}

export function readJson(req) {
  // only a request that says it's JSON counts. a browser can only send that from another website after a CORS
  // check this site never passes, so a stranger's page can't make visitors post, vote or report as themselves.
  const ct = String(req.headers?.['content-type'] || '').toLowerCase();
  if (req.method && req.method !== 'GET' && req.headers && !ct.startsWith('application/json')) return {};
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  try {
    return JSON.parse(req.body || '{}');
  } catch {
    return {};
  }
}
