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

export function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  return (Array.isArray(fwd) ? fwd[0] : fwd || '').split(',')[0].trim() || req.socket?.remoteAddress || 'anon';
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
  if (req.body && typeof req.body === 'object') return req.body;
  try {
    return JSON.parse(req.body || '{}');
  } catch {
    return {};
  }
}
