// /b/: a futaba-style image board. Anyone can read. Posting takes a signed-in wallet holding
// BOARD_MIN_HOLD PODE (1M by default), checked live at post time.
// Posters are anonymous; each gets a short ID that stays the same within a thread only.
// Images are shrunk in the browser, re-encoded here (which strips metadata), screened by Claude,
// and only then stored in Vercel Blob. Screening fails closed: if it can't run, the image is refused.
// Reports hide a post once two different people report it; the keeper can delete, ban and unhide.
import crypto from 'node:crypto';
import { hasRedis, redis, pipeline, rateLimit, clientIp, readJson } from './_lib.js';
import { readSession } from './_session.js';
import { chainEnabled, walletTokenBalance } from './_solana.js';
import { isAdmin } from './_apprentice.js';
import { withBackoff, excludedReason } from './_holding.js';
import { askModel } from './_brain.js';

const num = (k, d) => { const v = Number(process.env[k]); return Number.isFinite(v) && process.env[k] !== '' ? v : d; };
export const BOARD = {
  minHold: num('BOARD_MIN_HOLD', 1_000_000),
  maxThreads: num('BOARD_MAX_THREADS', 100), // the oldest-bumped thread falls off past this
  bumpLimit: num('BOARD_BUMP_LIMIT', 300),
  maxText: 2000,
  maxSubject: 80,
  maxImageBytes: 3 * 1024 * 1024, // what the server accepts; the browser shrinks well below this
  hideAfterReports: 2,
  replyEverySec: 20,
  threadEverySec: 600,
  screenModel: process.env.BOARD_SCREEN_MODEL || 'claude-sonnet-5-5',
};
const K = {
  no: 'pode:b:no',
  threads: 'pode:b:threads', // zset tid -> last bump (ms)
  thread: (t) => `pode:b:t:${t}`, // thread meta json
  posts: (t) => `pode:b:p:${t}`, // list of post json, oldest first
  where: 'pode:b:where', // hash post no -> thread id
  who: 'pode:b:who', // hash post no -> wallet (private, never sent out)
  reps: (n) => `pode:b:rep:${n}`, // set of reporter fingerprints
  reports: 'pode:b:reports', // zset post no -> report count
  bans: 'pode:b:bans', // hash wallet -> json reason
  bal: (w) => `pode:b:bal:${w}`,
  last: (kind, w) => `pode:b:last:${kind}:${w}`,
  screenLog: 'pode:b:screenlog',
};
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const secret = () => process.env.SESSION_SECRET || 'dev';

/* ------------------------------------------------------------ small pure pieces (tested) */

/** a poster's ID inside one thread: stable there, unlinkable across threads */
export function posterId(wallet, tid) {
  return crypto.createHmac('sha256', secret()).update(`id:${tid}:${wallet}`).digest('base64url').slice(0, 8);
}

export function cleanText(s, max) {
  return String(s || '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\n{4,}/g, '\n\n\n').trim().slice(0, max);
}

/** what goes out to readers: never the wallet, and hidden/deleted posts are masked */
export function publicPost(p, { admin = false } = {}) {
  const out = { no: p.no, tid: p.tid, at: p.at, id: p.id, op: !!p.op, subject: p.subject || '', text: p.text, img: p.img || null };
  if (p.deleted) return { no: p.no, tid: p.tid, at: p.at, id: p.id, op: !!p.op, deleted: true };
  if (p.hidden) {
    if (!admin) return { no: p.no, tid: p.tid, at: p.at, id: p.id, op: !!p.op, hidden: true };
    out.hidden = true;
  }
  if (p.system) out.system = true;
  if (admin && p.reports) out.reports = p.reports;
  return out;
}

/** the screening verdict, read strictly: anything unclear is a no */
export function readVerdict(text) {
  const m = String(text || '').match(/\{[\s\S]*\}/);
  let j = null;
  try { j = m ? JSON.parse(m[0]) : null; } catch { j = null; }
  if (!j || !['allow', 'block'].includes(j.verdict)) return { verdict: 'block', category: 'unreadable', reason: 'the check came back unclear', severe: false };
  return { verdict: j.verdict, category: String(j.category || '').slice(0, 40), reason: String(j.reason || '').slice(0, 200), severe: !!j.severe };
}

/* ------------------------------------------------------------ images */

const SCREEN_PROMPT = `You review images before they appear on a public, all-ages-viewable crypto meme image board.
Block the image if it contains ANY of:
- sexual content or nudity of anyone (including drawn, AI-made or "artistic")
- any minor in a sexual, suggestive or exploitative context (mark this severe)
- graphic gore, real injuries, dead bodies, or real violence
- hate or extremist symbols or propaganda
- someone's private personal information (IDs, documents, addresses, private messages with names)
- instructions or ads for weapons, hard drugs, or other illegal goods
Allow everything else: memes, frogs and toads, art, screenshots, charts, photos of everyday things, jokes, crude humor without nudity.
Reply with JSON only: {"verdict":"allow"|"block","category":"short label","reason":"one short sentence","severe":true|false}`;

/** decode, re-encode (drops metadata, fixes rotation), make a thumbnail and a small copy for screening */
export async function processImage(dataUrl, { sharpImpl } = {}) {
  const m = String(dataUrl || '').match(/^data:(image\/(png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw Object.assign(new Error('images must be png, jpg, webp or gif'), { user: true });
  const buf = Buffer.from(m[3], 'base64');
  if (buf.length > BOARD.maxImageBytes) throw Object.assign(new Error('that image is too big (3MB max)'), { user: true });
  const sharp = sharpImpl || (await import('sharp')).default;
  const base = sharp(buf, { failOn: 'error', limitInputPixels: 40_000_000 }).rotate();
  const meta = await base.metadata();
  if (!meta.width || !meta.height) throw Object.assign(new Error('couldn\'t read that image'), { user: true });
  const full = await base.clone().resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true }).webp({ quality: 84 }).toBuffer({ resolveWithObject: true });
  const thumb = await sharp(full.data).resize({ width: 250, height: 250, fit: 'inside', withoutEnlargement: true }).webp({ quality: 78 }).toBuffer({ resolveWithObject: true });
  const look = await sharp(full.data).resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
  return {
    full: full.data, thumb: thumb.data, look,
    w: full.info.width, h: full.info.height, tw: thumb.info.width, th: thumb.info.height,
    origType: m[1], bytes: full.data.length,
  };
}

/** pode looks at the image first. throws (fails closed) if the check can't run */
export async function screenImage(jpegBuf, { ask = askModel } = {}) {
  const text = await ask({
    system: SCREEN_PROMPT,
    model: BOARD.screenModel,
    maxTokens: 300,
    messages: [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpegBuf.toString('base64') } },
      { type: 'text', text: 'Review this image. JSON only.' },
    ] }],
  });
  return readVerdict(text);
}

async function storeImages(no, img, { put } = {}) {
  const putImpl = put || (await import('@vercel/blob')).put;
  const key = crypto.randomBytes(6).toString('hex');
  const [full, thumb] = await Promise.all([
    putImpl(`b/${no}-${key}.webp`, img.full, { access: 'public', contentType: 'image/webp', addRandomSuffix: false }),
    putImpl(`b/${no}-${key}s.webp`, img.thumb, { access: 'public', contentType: 'image/webp', addRandomSuffix: false }),
  ]);
  return { url: full.url, thumb: thumb.url, w: img.w, h: img.h, tw: img.tw, th: img.th, kb: Math.round(img.bytes / 1024) };
}
export const imagesOn = () => !!process.env.BLOB_READ_WRITE_TOKEN;

/* ------------------------------------------------------------ holding check */

export async function holding(wallet, { balance = (w) => withBackoff(() => walletTokenBalance(w)) } = {}) {
  const c = await redis(['GET', K.bal(wallet)]);
  if (c != null) return Number(c);
  const b = await balance(wallet);
  await redis(['SET', K.bal(wallet), String(b), 'EX', 120]);
  return b;
}

/* ------------------------------------------------------------ reading */

async function threadPosts(tid) {
  return ((await redis(['LRANGE', K.posts(tid), 0, -1])) || []).map(parse).filter(Boolean);
}

export async function index({ page = 0, per = 10, admin = false } = {}) {
  const tids = (await redis(['ZREVRANGE', K.threads, page * per, page * per + per - 1])) || [];
  const total = Number(await redis(['ZCARD', K.threads])) || 0;
  const threads = [];
  for (const tid of tids) {
    const meta = parse(await redis(['GET', K.thread(tid)]));
    if (!meta) continue;
    const len = Number(await redis(['LLEN', K.posts(tid)])) || 0;
    const op = parse(((await redis(['LRANGE', K.posts(tid), 0, 0])) || [])[0]);
    const last = len > 1 ? ((await redis(['LRANGE', K.posts(tid), Math.max(1, len - 3), -1])) || []).map(parse).filter(Boolean) : [];
    threads.push({ tid: Number(tid), replies: len - 1, omitted: Math.max(0, len - 1 - last.length), bump: meta.bump, locked: !!meta.locked, contest: meta.contest ? { open: !!meta.sticky, until: meta.until } : null, op: op && publicPost(op, { admin }), last: last.map((p) => publicPost(p, { admin })) });
  }
  return { threads, page, pages: Math.max(1, Math.ceil(total / per)), total };
}

export async function thread(tid, { admin = false } = {}) {
  const meta = parse(await redis(['GET', K.thread(tid)]));
  if (!meta) return null;
  let posts = (await threadPosts(tid)).map((p) => publicPost(p, { admin }));
  let contest = null;
  if (meta.contest) {
    // a council bounty: entries are replies made while it's open; votes are counted per entry
    const g = await import('./_gov.js');
    const rec = await g.bountyFor(tid).catch(() => null);
    const counts = await g.bountyTally(meta.contest).catch(() => ({}));
    contest = rec ? { round: rec.round, pot: rec.pot, endsAt: rec.endsAt, startsAt: rec.startsAt, settled: !!rec.settled, winners: rec.winners || null } : { round: meta.contest };
    posts = posts.map((p) => (!p.op && rec && p.at >= rec.startsAt && p.at < rec.endsAt ? { ...p, entry: true, votes: counts[p.no] || 0 } : p));
  }
  return { tid: Number(tid), locked: !!meta.locked, bump: meta.bump, contest, posts };
}

/** who posted a post (private: only used to pay bounty winners and stop self-votes) */
export const authorOf = async (no) => (await redis(['HGET', K.who, String(no)])) || null;
export const isBanned = async (wallet) => !!(await redis(['HGET', K.bans, wallet]));

const STICKY = 9e15; // a contest thread sits on top while it runs
/** pode opens a thread himself (council bounties). no gate, no pacing; it's the council's thread */
export async function systemThread({ subject, text, contest = null, until = null }, now = Date.now()) {
  const no = Number(await redis(['INCR', K.no]));
  const p = { no, tid: no, at: now, id: 'pode', op: true, subject: cleanText(subject, BOARD.maxSubject), text: cleanText(text, BOARD.maxText), img: { url: '/pode.webp', thumb: '/icon-192.png', w: 1024, h: 1024, tw: 192, th: 192, kb: 88 }, system: true };
  const meta = { tid: no, created: now, bump: now, sticky: !!contest, contest, until };
  await pipeline([['RPUSH', K.posts(no), JSON.stringify(p)], ['HSET', K.where, String(no), String(no)], ['SET', K.thread(no), JSON.stringify(meta)], ['ZADD', K.threads, contest ? STICKY : now, String(no)]]);
  await prune();
  return no;
}

/** a contest is over: the thread stops being sticky and sorts like any other */
export async function endContest(tid, now = Date.now()) {
  const meta = parse(await redis(['GET', K.thread(tid)]));
  if (!meta) return;
  await pipeline([['SET', K.thread(tid), JSON.stringify({ ...meta, sticky: false, contestClosed: true })], ['ZADD', K.threads, now, String(tid)]]);
}

/* ------------------------------------------------------------ posting */

export async function canPost(wallet, opts = {}) {
  if (!wallet) return { ok: false, reason: 'connect your wallet to post (reading is open to everyone)', needsConnect: true };
  const ban = parse(await redis(['HGET', K.bans, wallet]));
  if (ban) return { ok: false, reason: 'this wallet is banned from posting', banned: true };
  let ex = null;
  try { ex = excludedReason(wallet); } catch { ex = 'not a valid wallet'; }
  if (ex && !isAdmin(wallet)) return { ok: false, reason: `this wallet can't post: ${ex}` };
  let bal = 0;
  try { bal = await holding(wallet, opts); } catch { return { ok: false, reason: 'couldn\'t read your PODE balance just now. try again in a minute.', busy: true }; }
  if (bal < BOARD.minHold && !isAdmin(wallet)) return { ok: false, reason: `posting takes ${BOARD.minHold.toLocaleString('en-US')} PODE. this wallet holds ${Math.floor(bal).toLocaleString('en-US')}.`, balance: bal };
  return { ok: true, balance: bal };
}

async function prune({ del } = {}) {
  const extra = (Number(await redis(['ZCARD', K.threads])) || 0) - BOARD.maxThreads;
  if (extra <= 0) return 0;
  const old = (await redis(['ZRANGE', K.threads, 0, extra - 1])) || [];
  for (const tid of old) {
    const posts = await threadPosts(tid);
    const urls = posts.flatMap((p) => (p.img ? [p.img.url, p.img.thumb] : []));
    if (urls.length) { try { await (del || (await import('@vercel/blob')).del)(urls); } catch { /* blobs can be swept later */ } }
    await pipeline([['ZREM', K.threads, tid], ['DEL', K.thread(tid)], ['DEL', K.posts(tid)], ...posts.map((p) => ['HDEL', K.where, String(p.no)]), ...posts.map((p) => ['HDEL', K.who, String(p.no)])]);
  }
  return old.length;
}

/**
 * one post. wallet comes from the signed session, never the body.
 * body: { thread?, subject?, text, image? (data url) }
 */
export async function post(wallet, body, now = Date.now(), deps = {}) {
  const gate = await canPost(wallet, deps);
  if (!gate.ok) return gate;
  const tid0 = body.thread ? Number(body.thread) : null;
  const text = cleanText(body.text, BOARD.maxText);
  const subject = tid0 ? '' : cleanText(body.subject, BOARD.maxSubject).replace(/\n/g, ' ');
  const hasImage = !!body.image;
  if (!tid0 && !hasImage) return { ok: false, reason: 'a new thread needs an image' };
  if (!text && !hasImage) return { ok: false, reason: 'write something or attach an image' };
  if (tid0) {
    const meta = parse(await redis(['GET', K.thread(tid0)]));
    if (!meta) return { ok: false, reason: 'that thread is gone' };
    if (meta.locked) return { ok: false, reason: 'that thread is locked' };
  }
  // pacing, per wallet
  const kind = tid0 ? 'reply' : 'thread';
  const wait = kind === 'reply' ? BOARD.replyEverySec : BOARD.threadEverySec;
  const ok = await redis(['SET', K.last(kind, wallet), String(now), 'NX', 'EX', wait]);
  if (ok !== 'OK' && !isAdmin(wallet)) return { ok: false, reason: kind === 'reply' ? `slow down: one reply every ${wait} seconds` : 'one new thread every 10 minutes' };

  let img = null;
  if (hasImage) {
    if (!imagesOn() && !deps.put) return { ok: false, reason: 'images aren\'t switched on yet. post text only for now.' };
    let processed;
    try { processed = await processImage(body.image, deps); } catch (e) { await redis(['DEL', K.last(kind, wallet)]); return { ok: false, reason: e.user ? e.message : 'couldn\'t read that image' }; }
    let v;
    try { v = await screenImage(processed.look, deps); } catch { await redis(['DEL', K.last(kind, wallet)]); return { ok: false, reason: 'pode couldn\'t check that image just now, so it wasn\'t posted. try again in a minute.' }; }
    await redis(['LPUSH', K.screenLog, JSON.stringify({ at: now, wallet, verdict: v.verdict, category: v.category, reason: v.reason, severe: v.severe })]);
    await redis(['LTRIM', K.screenLog, 0, 199]);
    if (v.verdict !== 'allow') {
      if (v.severe) await redis(['HSET', K.bans, wallet, JSON.stringify({ at: now, by: 'screening', reason: v.category })]);
      return { ok: false, reason: `pode didn't allow that image (${v.category || 'not allowed'}). it wasn't posted.`, blocked: true };
    }
    const no = Number(await redis(['INCR', K.no]));
    img = await storeImages(no, processed, deps);
    return finish(no);
  }
  return finish(Number(await redis(['INCR', K.no])));

  async function finish(no) {
    const tid = tid0 || no;
    const p = { no, tid, at: now, id: posterId(wallet, tid), op: !tid0, subject, text, img };
    const cmds = [['RPUSH', K.posts(tid), JSON.stringify(p)], ['HSET', K.where, String(no), String(tid)], ['HSET', K.who, String(no), wallet]];
    if (!tid0) {
      cmds.push(['SET', K.thread(tid), JSON.stringify({ tid, created: now, bump: now })], ['ZADD', K.threads, now, String(tid)]);
    } else {
      const meta = parse(await redis(['GET', K.thread(tid)]));
      const len = Number(await redis(['LLEN', K.posts(tid)])) || 0;
      if (len < BOARD.bumpLimit && !meta.sticky) { cmds.push(['ZADD', K.threads, now, String(tid)]); meta.bump = now; }
      cmds.push(['SET', K.thread(tid), JSON.stringify(meta)]);
    }
    await pipeline(cmds);
    if (!tid0) await prune(deps);
    return { ok: true, no, tid, post: publicPost(p) };
  }
}

/* ------------------------------------------------------------ reports + keeper tools */

export async function findPost(no) {
  const tid = await redis(['HGET', K.where, String(no)]);
  if (!tid) return null;
  const list = await threadPosts(tid);
  const i = list.findIndex((p) => p.no === Number(no));
  return i < 0 ? null : { tid, i, p: list[i] };
}
async function savePost(tid, i, p) { await redis(['LSET', K.posts(tid), i, JSON.stringify(p)]); }

export async function report(no, reporter) {
  const f = await findPost(no);
  if (!f || f.p.deleted) return { ok: false, reason: 'no such post' };
  const fp = crypto.createHmac('sha256', secret()).update(`rep:${reporter}`).digest('hex').slice(0, 16);
  const added = Number(await redis(['SADD', K.reps(no), fp]));
  if (!added) return { ok: true, already: true };
  const n = Number(await redis(['SCARD', K.reps(no)])) || 1;
  await redis(['ZADD', K.reports, n, String(no)]);
  const p = { ...f.p, reports: n };
  if (n >= BOARD.hideAfterReports) p.hidden = true;
  await savePost(f.tid, f.i, p);
  return { ok: true, hidden: !!p.hidden };
}

export async function moderate(action, no, { now = Date.now(), del } = {}) {
  const f = await findPost(no);
  if (!f) return { ok: false, reason: 'no such post' };
  const p = { ...f.p };
  if (action === 'delete') {
    if (p.img) { try { await (del || (await import('@vercel/blob')).del)([p.img.url, p.img.thumb]); } catch { /* sweep later */ } }
    Object.assign(p, { deleted: true, text: '', img: null, subject: '' });
    if (p.op) { const meta = parse(await redis(['GET', K.thread(f.tid)])); if (meta) await redis(['SET', K.thread(f.tid), JSON.stringify({ ...meta, locked: true })]); }
  } else if (action === 'unhide') { p.hidden = false; p.reports = 0; await redis(['DEL', K.reps(no)]); }
  else if (action === 'ban') {
    const w = await redis(['HGET', K.who, String(no)]);
    if (!w) return { ok: false, reason: 'no wallet on record for that post' };
    await redis(['HSET', K.bans, w, JSON.stringify({ at: now, by: 'keeper', post: Number(no) })]);
  } else if (action === 'unban') {
    const w = await redis(['HGET', K.who, String(no)]);
    if (w) await redis(['HDEL', K.bans, w]);
  } else if (action === 'deletethread') {
    if (!p.op) return { ok: false, reason: 'that post doesn\'t start a thread' };
    const posts = await threadPosts(f.tid);
    const urls = posts.flatMap((x) => (x.img ? [x.img.url, x.img.thumb] : []));
    if (urls.length) { try { await (del || (await import('@vercel/blob')).del)(urls); } catch { /* sweep later */ } }
    await pipeline([['ZREM', K.threads, String(f.tid)], ['DEL', K.thread(f.tid)], ['DEL', K.posts(f.tid)]]);
    return { ok: true };
  } else return { ok: false, reason: 'unknown action' };
  if (action !== 'ban' && action !== 'unban') await savePost(f.tid, f.i, p);
  if (action === 'delete' || action === 'unhide') await redis(['ZREM', K.reports, String(no)]);
  return { ok: true };
}

export async function reviewQueue() {
  const nos = (await redis(['ZREVRANGE', K.reports, 0, 49])) || [];
  const items = [];
  for (const no of nos) { const f = await findPost(no); if (f && !f.p.deleted) items.push(publicPost(f.p, { admin: true })); }
  const screened = ((await redis(['LRANGE', K.screenLog, 0, 19])) || []).map(parse).filter(Boolean).map(({ wallet, ...x }) => ({ ...x, wallet: wallet ? `${wallet.slice(0, 4)}…${wallet.slice(-4)}` : null }));
  const bans = Object.keys(Object.fromEntries(((await redis(['HGETALL', K.bans])) || []).reduce((a, v, i, arr) => (i % 2 ? a : [...a, [v, arr[i + 1]]]), []))).length;
  return { reported: items, screened, bans };
}

/* ------------------------------------------------------------ the route */

export default async function boardRoute(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!hasRedis) return res.status(503).json({ error: 'the board needs its database' });
  const sess = readSession(req.headers['x-pode-session']);
  const wallet = sess?.w || null;
  const admin = isAdmin(wallet);
  const ip = clientIp(req);
  try {
    if (req.method === 'GET') {
      const q = req.query || {};
      if (!(await rateLimit('b-read', ip, 120))) return res.status(429).json({ error: 'slow down' });
      if (q.view === 'thread') { const t = await thread(Number(q.t), { admin }); return t ? res.status(200).json(t) : res.status(404).json({ error: 'that thread is gone' }); }
      if (q.view === 'me') return res.status(200).json({ wallet, admin, images: imagesOn(), minHold: BOARD.minHold, chain: chainEnabled(), ...(wallet ? await canPost(wallet) : { ok: false, needsConnect: true }) });
      if (q.view === 'review') { if (!admin) return res.status(403).json({ error: 'keeper only' }); return res.status(200).json(await reviewQueue()); }
      return res.status(200).json({ ...(await index({ page: Math.max(0, Number(q.page) || 0), admin })), minHold: BOARD.minHold, images: imagesOn() });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST' });
    const b = readJson(req);
    if (b.step === 'post') {
      if (!(await rateLimit('b-post', ip, 12))) return res.status(429).json({ error: 'slow down' });
      return res.status(200).json(await post(wallet, b));
    }
    if (b.step === 'report') {
      if (!(await rateLimit('b-report', ip, 10))) return res.status(429).json({ error: 'slow down' });
      // reports hide posts, so each one has to come from a signed-in wallet (two IPs can't bury a post)
      if (!wallet) return res.status(200).json({ ok: false, reason: 'connect your wallet to report. reports hide posts, so they need a real wallet.', needsConnect: true });
      if (!(await rateLimit('b-report-w', wallet, 10, 3600))) return res.status(429).json({ error: 'that\'s a lot of reports. the keeper will look.' });
      return res.status(200).json(await report(Number(b.no), wallet));
    }
    if (b.step === 'cvote') {
      if (!(await rateLimit('b-cvote', ip, 20))) return res.status(429).json({ error: 'slow down' });
      if (!wallet) return res.status(200).json({ ok: false, reason: 'connect your wallet to vote', needsConnect: true });
      return res.status(200).json(await (await import('./_gov.js')).bountyVote(wallet, Number(b.no)));
    }
    if (b.step === 'mod') {
      if (!admin) return res.status(403).json({ error: 'keeper only' });
      return res.status(200).json(await moderate(String(b.action), Number(b.no)));
    }
    return res.status(400).json({ error: 'unknown step' });
  } catch (e) {
    console.error('board', e);
    return res.status(502).json({ error: 'the board hiccuped. try again in a minute.' });
  }
}
