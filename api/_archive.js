// the /b/ archive: threads that fall off the board are kept here, read-only, instead of being deleted.
//   - each archived thread is one JSON file in Vercel Blob (unguessable name; only this API hands it out, with hidden
//     images masked). a small index lives in redis so the archive list is quick.
//   - images stay full size for ARCHIVE_FULL_DAYS (90), then only the thumbnails are kept.
//   - image reports and keeper deletes still work on archived posts. words are never taken down by reports.
import crypto from 'node:crypto';
import { hasRedis, redis } from './_lib.js';

const num = (k, d) => { const v = Number(process.env[k]); return Number.isFinite(v) && process.env[k] !== '' ? v : d; };
export const ARCH = {
  fullDays: num('ARCHIVE_FULL_DAYS', 90),
  perPage: 20,
  hideAfterReports: 3,
  sweepPerRun: 20,
};
const AK = {
  list: 'pode:b:arch', // zset tid -> archivedAt
  meta: 'pode:b:archmeta', // hash tid -> json summary (and where the file is)
  reps: (no) => `pode:b:arep:${no}`, // set of reporter fingerprints for an archived post
};
const DAY = 86400e3;
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const secret = () => process.env.SESSION_SECRET || 'pode-dev-secret';

const blobPut = async (path, body, deps) => (deps.put || (await import('@vercel/blob')).put)(path, body, { access: 'public', contentType: 'application/json', addRandomSuffix: false });
const blobDel = async (urls, deps) => { if (urls.length) await (deps.del || (await import('@vercel/blob')).del)(urls); };
const blobGet = async (url, deps) => (deps.get ? deps.get(url) : (await fetch(url, { cache: 'no-store' })).json());

/** only what an archived post needs (never who posted it) */
const keep = (p) => ({ no: p.no, tid: p.tid, at: p.at, id: p.id, op: !!p.op, subject: p.subject || '', text: p.deleted ? '' : p.text, img: p.deleted ? null : p.img || null,
  ...(p.name ? { name: p.name } : {}), ...(p.system ? { system: true } : {}), ...(p.deleted ? { deleted: true } : {}), ...(p.hidden ? { hidden: true, reports: p.reports || 0 } : {}) });

async function save(rec, deps, oldUrl = null) {
  const path = `archive/t${rec.tid}-${crypto.randomBytes(9).toString('hex')}.json`;
  const out = await blobPut(path, JSON.stringify(rec), deps);
  const op = rec.posts.find((p) => p.op) || rec.posts[0] || {};
  const summary = { tid: rec.tid, subject: op.subject || '', text: String(op.text || '').slice(0, 160), thumb: op.hidden || op.deleted ? null : op.img?.thumb || null,
    created: rec.created, archivedAt: rec.archivedAt, replies: Math.max(0, rec.posts.length - 1), imgs: rec.imgs, url: out.url };
  await redis(['HSET', AK.meta, String(rec.tid), JSON.stringify(summary)]);
  await redis(['ZADD', AK.list, rec.archivedAt, String(rec.tid)]);
  if (oldUrl && oldUrl !== out.url) await blobDel([oldUrl], deps).catch(() => {});
  return summary;
}

/** move a thread into the archive (called by the board when it prunes). its images are kept */
export async function archiveThread(tid, posts, meta, now = Date.now(), deps = {}) {
  const rec = { tid: Number(tid), created: meta?.created || posts[0]?.at || now, archivedAt: now, lastBump: meta?.bump || null, imgs: 'full', posts: posts.map(keep) };
  return save(rec, deps);
}

/** one change at a time per archived thread, so two reports at once can't overwrite each other */
async function locked(tid, fn) {
  const k = `pode:b:archlock:${Number(tid)}`;
  for (let i = 0; i < 12; i++) {
    if ((await redis(['SET', k, '1', 'NX', 'EX', 20])) === 'OK') {
      try { return await fn(); } finally { await redis(['DEL', k]).catch(() => {}); }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return { ok: false, reason: 'busy, try again in a moment' };
}

async function load(tid, deps) {
  const m = parse(await redis(['HGET', AK.meta, String(Number(tid))]));
  if (!m?.url) return null;
  const rec = await blobGet(m.url, deps).catch(() => null);
  return rec ? { m, rec } : null;
}

/** what a reader gets: hidden images masked (the keeper still sees them) */
const show = (p, admin) => (p.hidden && !admin ? { ...p, img: null, reports: undefined } : admin ? p : { ...p, reports: undefined });

export async function listArchive({ page = 0 } = {}) {
  if (!hasRedis) return { threads: [], page: 0, pages: 0, total: 0 };
  const total = Number(await redis(['ZCARD', AK.list])) || 0;
  const pages = Math.max(1, Math.ceil(total / ARCH.perPage));
  const p = Math.min(Math.max(0, page), pages - 1);
  const tids = (await redis(['ZREVRANGE', AK.list, p * ARCH.perPage, p * ARCH.perPage + ARCH.perPage - 1])) || [];
  const metas = tids.length ? (await redis(['HMGET', AK.meta, ...tids])) || [] : [];
  return { threads: metas.map(parse).filter(Boolean).map(({ url, ...m }) => m), page: p, pages, total };
}

export async function archivedThread(tid, { admin = false } = {}, deps = {}) {
  const got = await load(tid, deps);
  if (!got) return null;
  const { rec } = got;
  return { tid: rec.tid, created: rec.created, archivedAt: rec.archivedAt, imgs: rec.imgs, archived: true, posts: rec.posts.map((p) => show(p, admin)) };
}

/** image reports work in the archive too: three different reporters hide an image; the words stay */
export async function archiveReport(tid, no, reporter, deps = {}) {
  return locked(tid, () => archiveReport0(tid, no, reporter, deps));
}
async function archiveReport0(tid, no, reporter, deps) {
  const got = await load(tid, deps);
  const p = got?.rec.posts.find((x) => x.no === Number(no));
  if (!p || p.deleted) return { ok: false, reason: 'no such post' };
  if (!p.img) return { ok: false, reason: 'only images can be reported. words are never taken down.' };
  const fp = crypto.createHmac('sha256', secret()).update(`rep:${reporter}`).digest('hex').slice(0, 16);
  if (!Number(await redis(['SADD', AK.reps(p.no), fp]))) return { ok: true, already: true };
  const n = Number(await redis(['SCARD', AK.reps(p.no)])) || 1;
  p.reports = n;
  if (n >= ARCH.hideAfterReports) p.hidden = true;
  await save(got.rec, deps, got.m.url);
  return { ok: true, hidden: !!p.hidden };
}

/** keeper: delete a post (its images too), or show a hidden image again */
export async function archiveMod(tid, no, action, deps = {}) {
  return locked(tid, () => archiveMod0(tid, no, action, deps));
}
async function archiveMod0(tid, no, action, deps) {
  const got = await load(tid, deps);
  const p = got?.rec.posts.find((x) => x.no === Number(no));
  if (!p) return { ok: false, reason: 'no such post' };
  if (action === 'delete') {
    const urls = p.img ? [p.img.url, p.img.thumb].filter((u, i, a) => u && a.indexOf(u) === i && /^https:/.test(u)) : [];
    await blobDel(urls, deps).catch(() => {});
    Object.assign(p, { deleted: true, text: '', img: null, subject: '' });
    delete p.hidden;
  } else if (action === 'unhide') {
    delete p.hidden; p.reports = 0;
    await redis(['DEL', AK.reps(p.no)]);
  } else return { ok: false, reason: 'delete or unhide' };
  await save(got.rec, deps, got.m.url);
  return { ok: true };
}

/** daily: threads archived more than ARCH.fullDays ago keep only their thumbnails */
export async function sweepArchive(now = Date.now(), deps = {}) {
  if (!hasRedis) return { shrunk: 0 };
  const due = (await redis(['ZRANGEBYSCORE', AK.list, 0, now - ARCH.fullDays * DAY])) || [];
  let shrunk = 0;
  for (const tid of due) {
    if (shrunk >= ARCH.sweepPerRun) break;
    const m = parse(await redis(['HGET', AK.meta, String(tid)]));
    if (!m || m.imgs !== 'full') continue;
    const done = await locked(tid, async () => {
    const got = await load(tid, deps);
    if (!got) return false;
    const fulls = [];
    for (const p of got.rec.posts) {
      if (p.img && p.img.url && p.img.thumb && p.img.url !== p.img.thumb && /^https:/.test(p.img.url)) {
        fulls.push(p.img.url);
        p.img = { ...p.img, url: p.img.thumb, w: p.img.tw, h: p.img.th, kb: null, thumbOnly: true };
      }
    }
    got.rec.imgs = 'thumbs';
    await save(got.rec, deps, got.m.url);
    await blobDel(fulls, deps).catch(() => {});
    return true;
    });
    if (done === true) shrunk++;
  }
  return { shrunk };
}
