// "WHAT SHOULD THE DEV BE DOING?" — the suggestion box on the board and in pode's room.
// anyone can drop a suggestion. only the keeper (signed in) can read them or clear them.
// visitors only ever see how many have come in. ips are never stored, only a salted hash to spot a spammer.
import crypto from 'node:crypto';
import { hasRedis, redis, pipeline, rateLimit, clientIp, readJson } from './_lib.js';
import { readSession } from './_session.js';
import { boardQuestion, boardAnswerOk } from './_board.js';

const K = { item: 'pode:ideas:item', order: 'pode:ideas:order', count: 'pode:ideas:count' };
const MAX_LEN = 600, KEEP = 3000;
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
const who = (ip) => crypto.createHash('sha256').update('ideas:' + (process.env.SESSION_SECRET || 'pode') + ':' + ip).digest('hex').slice(0, 10);

async function keeper(req) {
  const s = readSession(req.headers['x-pode-session']);
  if (!s?.w) return false;
  const { isAdmin } = await import('./_apprentice.js');
  return isAdmin(s.w);
}

// a message for the dev that a visitor gave pode in his room ("tell the dev ..."): it goes in the same box, word for word.
// the room chat has its own limits; on top of those, a few relays an hour per address, and no repeats
export const RELAY = /\b(tell|let|pass|give|send|ask|show)\b[^.?!\n]{0,60}\b(the dev|dev|devs|developer|jt|giga(?:_jt)?|your (?:dev|creator|maker|keeper|boss|owner|guy|human)|the keeper|keeper|whoever (?:made|runs|built) you|the team)\b|\b(message|note|feedback|suggestion|request)\b[^.?!\n]{0,20}\bfor (the dev|dev|jt|giga|your (?:dev|creator|keeper))\b|\bpass (this|that|it) (on|along)\b/i;
export async function relayIdea(text, ip, now = Date.now()) {
  if (!hasRedis) return { ok: false };
  const t = String(text || '').replace(/\r/g, '').trim().slice(0, MAX_LEN);
  if (t.length < 3) return { ok: false };
  if (!(await rateLimit('relay', ip, 4, 3600)) || !(await rateLimit('ideasday', ip, 20, 86400))) return { ok: false, limited: true };
  const dupe = await redis(['SET', 'pode:ideas:relay:' + crypto.createHash('sha256').update(who(ip) + t.toLowerCase()).digest('hex').slice(0, 20), '1', 'NX', 'EX', 7 * 86400]);
  if (!dupe) return { ok: false, repeat: true };
  const id = now.toString(36) + crypto.randomBytes(3).toString('hex');
  const item = { id, ts: now, page: 'room', via: 'pode', text: t, from: who(ip) };
  await pipeline([['HSET', K.item, id, JSON.stringify(item)], ['ZADD', K.order, now, id], ['INCR', K.count]]);
  return { ok: true, id };
}

/** pode's own checkup files what it found for the dev here, once a week per problem at most (same wording, same week: once) */
export async function fileFromCheckup(text, now = Date.now()) {
  if (!hasRedis) return { ok: false };
  const t = String(text || '').replace(/\r/g, '').trim().slice(0, MAX_LEN);
  if (t.length < 3) return { ok: false };
  const fresh = await redis(['SET', 'pode:ideas:checkup:' + crypto.createHash('sha256').update(t.toLowerCase()).digest('hex').slice(0, 20), '1', 'NX', 'EX', 7 * 86400]);
  if (!fresh) return { ok: false, repeat: true };
  const id = now.toString(36) + crypto.randomBytes(3).toString('hex');
  await pipeline([['HSET', K.item, id, JSON.stringify({ id, ts: now, page: 'checkup', via: 'pode checkup', text: t, from: 'pode' })], ['ZADD', K.order, now, id], ['INCR', K.count]]);
  return { ok: true, id };
}

/** something pode himself wants from the dev (a feature for his game, say): in the box once, under his name */
export async function fileFromPode(text, page = 'pode', now = Date.now()) {
  if (!hasRedis) return { ok: false };
  const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, MAX_LEN); if (t.length < 3) return { ok: false };
  if (!(await redis(['SET', 'pode:ideas:self:' + crypto.createHash('sha256').update(t.toLowerCase()).digest('hex').slice(0, 20), '1', 'NX', 'EX', 90 * 86400]))) return { ok: false, repeat: true };
  const id = now.toString(36) + crypto.randomBytes(3).toString('hex');
  await pipeline([['HSET', K.item, id, JSON.stringify({ id, ts: now, page, via: 'pode himself', text: t, from: 'pode' })], ['ZADD', K.order, now, id], ['INCR', K.count]]);
  return { ok: true, id };
}

export async function listIdeas(limit = 300) {
  const ids = (await redis(['ZREVRANGE', K.order, 0, limit - 1])) || [];
  if (!ids.length) return [];
  const vals = (await redis(['HMGET', K.item, ...ids])) || [];
  return vals.map(parse).filter(Boolean);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!hasRedis) return res.status(200).json({ enabled: false });
  try {
    const admin = await keeper(req);
    if (req.method === 'GET') {
      const count = Number((await redis(['GET', K.count])) || 0);
      if (!admin) return res.status(200).json({ enabled: true, count, question: boardQuestion() });
      return res.status(200).json({ enabled: true, count, keeper: true, items: await listIdeas() });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST' });
    const b = readJson(req);
    if (b.remove !== undefined) {
      if (!admin) return res.status(401).json({ error: 'keeper only' });
      const ids = (Array.isArray(b.remove) ? b.remove : [b.remove]).map(String).slice(0, 100);
      if (ids.length) await pipeline([['ZREM', K.order, ...ids], ['HDEL', K.item, ...ids]]);
      return res.status(200).json({ ok: true, items: await listIdeas() });
    }
    const text = String(b.text || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
    if (text.length < 3) return res.status(400).json({ error: 'say a little more' });
    if (text.length > MAX_LEN) return res.status(400).json({ error: `keep it under ${MAX_LEN} characters` });
    const ip = clientIp(req);
    if (!admin) {
      // the board's question keeps bots out of the box too. wrong guesses share the board's slow limit
      const good = await boardAnswerOk(String(b.answer || '').slice(0, 200));
      if (good === null) return res.status(200).json({ ok: false, reason: "the box isn't set up yet. check back soon." });
      if (!good) {
        if (!(await rateLimit('b-answer', ip, 8, 600))) return res.status(429).json({ ok: false, error: 'too many wrong answers. wait a few minutes.' });
        return res.status(200).json({ ok: false, wrong: true, question: boardQuestion() });
      }
    }
    if (!(await rateLimit('ideas', ip, 3, 60))) return res.status(429).json({ error: 'easy, one at a time. try again in a minute' });
    if (!(await rateLimit('ideasday', ip, 20, 86400))) return res.status(429).json({ error: "that's a lot of ideas for one day. come back tomorrow" });
    const page = ['board', 'room'].includes(b.page) ? b.page : 'site';
    const ts = Date.now();
    const id = ts.toString(36) + crypto.randomBytes(3).toString('hex');
    const item = { id, ts, page, text, from: who(ip) };
    await pipeline([['HSET', K.item, id, JSON.stringify(item)], ['ZADD', K.order, ts, id], ['INCR', K.count]]);
    // keep the box from growing forever: drop the oldest past KEEP
    const n = Number(await redis(['ZCARD', K.order]));
    if (n > KEEP) {
      const old = (await redis(['ZRANGE', K.order, 0, n - KEEP - 1])) || [];
      if (old.length) await pipeline([['ZREM', K.order, ...old], ['HDEL', K.item, ...old]]);
    }
    return res.status(200).json({ ok: true, count: Number((await redis(['GET', K.count])) || 0) });
  } catch (err) {
    console.error('ideas', err);
    return res.status(500).json({ error: 'the box is stuck. try again in a bit' });
  }
}
