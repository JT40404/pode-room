// putting /b/ posts on solana. posters only ASK (none, fingerprint, or fingerprint + thumbnail); nothing goes on chain
// until the keeper approves it, and the keeper picks fingerprint or fingerprint + thumbnail at that point, whatever
// was asked. archived threads can be approved the same way. approved work is packed into memo transactions and
// waits in the keeper queue: the keeper signs batches in their own wallet (pode's key is never on the server).
//
// fingerprint: one memo line per post, "No.<n> t<thread> <time> p:<sha256 of the post> i:<sha256 of its image>".
//   the post hash covers number, thread, time, poster id, name, subject and text, as canonical json (postHash below),
//   so anyone can recompute it from the board or the archive and check nothing was changed.
// thumbnail: a small webp (128px) made from the post's image, base64 in numbered memo chunks. it only goes on chain
//   once the post is 3 days old and its image was never reported, hidden or deleted: nothing on chain can be removed.
import crypto from 'node:crypto';
import { hasRedis, redis } from './_lib.js';

export const INS = {
  thumbWaitMs: 3 * 24 * 3600e3,
  thumbPx: 128,
  thumbQuality: 50,
  memoMax: 850, // characters per memo: fits one transaction with room for a priority fee
  chunk: 780, // base64 characters of thumbnail per memo (plus a ~55-character header)
  fpPerRun: 40,
  thumbsPerRun: 5,
};
const K = {
  rec: 'pode:ins:rec', // hash post no -> json record
  req: 'pode:ins:req', // zset post no -> asked at (waiting for the keeper)
  fp: 'pode:ins:fp', // zset post no -> approved at (fingerprints to pack)
  th: 'pode:ins:th', // zset post no -> ready at (thumbnails waiting for day 3)
  worthy: 'pode:ins:worthy', // zset post no -> how many people think it's worth putting on chain
  voters: (no) => `pode:ins:wv:${no}`, // set of anonymous voter keys, one vote each
};
const WANTS = ['fp', 'thumb'];
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

/** the post's fingerprint: canonical json of what the post says, in a fixed key order */
export function postHash(p) {
  const c = { v: 1, no: Number(p.no), tid: Number(p.tid), at: Number(p.at), id: p.id || '', name: p.name || '', subject: p.subject || '', text: p.text || '' };
  return sha(JSON.stringify(c));
}

/** the memo text for a batch of fingerprint lines (pure, tested) */
export function fpLine(p, imgSha) {
  return `No.${p.no} t${p.tid} ${new Date(Number(p.at)).toISOString().slice(0, 19)}Z p:${postHash(p)} i:${imgSha || '-'}`;
}
export function packLines(lines, head = 'pode /b/ fingerprints v1', max = INS.memoMax) {
  const memos = [];
  let cur = [];
  for (const l of lines) {
    const next = [head, ...cur, l].join('\n');
    if (cur.length && next.length > max) { memos.push(cur); cur = []; }
    cur.push(l);
  }
  if (cur.length) memos.push(cur);
  return memos.map((ls) => [head, ...ls].join('\n'));
}
export function thumbMemos(no, bytes, chunk = INS.chunk) {
  const b64 = Buffer.from(bytes).toString('base64');
  const h = sha(bytes).slice(0, 16);
  const parts = Math.max(1, Math.ceil(b64.length / chunk));
  const out = [];
  for (let i = 0; i < parts; i++) out.push(`pode /b/ No.${no} thumb webp ${i + 1}/${parts} sha256:${h}\n${b64.slice(i * chunk, (i + 1) * chunk)}`);
  return out;
}

async function getRec(no) { return parse(await redis(['HGET', K.rec, String(no)])); }
async function putRec(r) { await redis(['HSET', K.rec, String(r.no), JSON.stringify(r)]); }

/* ------------------------------------------------------------ posters ask */

export async function request(p, want, now = Date.now()) {
  if (!hasRedis || !WANTS.includes(want)) return null;
  const w = want === 'thumb' && !p.img ? 'fp' : want;
  const r = { no: p.no, tid: p.tid, want: w, asked: now, state: 'asked' };
  await putRec(r);
  await redis(['ZADD', K.req, String(now), String(p.no)]);
  return r;
}

/** the post as it is now: live on the board, or in the archive */
async function currentPost(no, tid, deps = {}) {
  if (deps.findPost) return deps.findPost(no, tid);
  const B = await import('./_board.js');
  const live = await B.findPost(no);
  if (live) return live.p; // .reports is set on the post when it's reported (the keeper's unhide clears it)
  const A = await import('./_archive.js');
  const t = await A.archivedThread(Number(tid), { admin: true }).catch(() => null);
  const p = t?.posts?.find((x) => x.no === Number(no));
  return p ? { ...p, archived: true } : null;
}

/* ------------------------------------------------------------ readers vote: "this one's worth archiving" */

export async function vote(no, tid, voter, deps = {}) {
  if (!hasRedis || !voter) return { ok: false, reason: 'can\'t vote right now' };
  const p = await currentPost(Number(no), Number(tid), deps).catch(() => null);
  if (!p || p.deleted) return { ok: false, reason: 'that post is gone' };
  const added = Number(await redis(['SADD', K.voters(no), voter])) === 1;
  let votes;
  if (added) votes = Number(await redis(['ZINCRBY', K.worthy, '1', String(no)]));
  else votes = Number(await redis(['ZSCORE', K.worthy, String(no)])) || 0;
  if (added) {
    const r = await getRec(no);
    if (!r) await putRec({ no: Number(no), tid: Number(p.tid), want: null, asked: null, state: 'voted', firstVote: Date.now() });
  }
  return { ok: true, no: Number(no), votes, already: !added };
}

/* ------------------------------------------------------------ the keeper decides */

export async function requests(n = 50, deps = {}) {
  const asked = (await redis(['ZRANGE', K.req, 0, 499])) || [];
  const voted = (await redis(['ZREVRANGE', K.worthy, 0, 499])) || [];
  const nos = [...new Set([...asked, ...voted])];
  const out = [];
  for (const no of nos) {
    const r = await getRec(no);
    if (!r || !['asked', 'voted'].includes(r.state)) continue; // approved or skipped already
    const votes = Number(await redis(['ZSCORE', K.worthy, String(no)])) || 0;
    const p = await currentPost(no, r.tid, deps).catch(() => null);
    const wallet = (await redis(['HGET', 'pode:b:prize', String(no)])) || null; // private: this list is keeper only
    out.push({ no: r.no, tid: r.tid, want: r.want || null, asked: r.asked || null, votes, wallet, gone: !p, deleted: !!p?.deleted, hidden: !!p?.hidden, reports: p?.reports || 0, hasImage: !!p?.img, archived: !!p?.archived, text: String(p?.text || '').slice(0, 80) });
  }
  // most votes first; ties go to whoever asked first, then the oldest post
  out.sort((a, b) => b.votes - a.votes || (a.asked || Infinity) - (b.asked || Infinity) || a.no - b.no);
  return out.slice(0, n);
}

/** mode: 'fp', 'thumb' or 'skip' */
export async function approve(no, mode, now = Date.now(), deps = {}) {
  if (!['fp', 'thumb', 'skip'].includes(mode)) return { ok: false, reason: 'pick fingerprint, fingerprint + thumbnail, or skip' };
  let r = await getRec(no);
  const p = await currentPost(no, r?.tid, deps);
  if (!p && !r) return { ok: false, reason: `No.${no} isn't on the board or in the archive` };
  r = r || { no: Number(no), tid: p.tid, want: null, asked: null };
  await redis(['ZREM', K.req, String(no)]);
  if (mode === 'skip') { await putRec({ ...r, state: 'skipped', decidedAt: now }); return { ok: true, no: r.no, state: 'skipped' }; }
  if (r.fp?.status === 'done' || r.fp?.status === 'queued') mode = mode === 'thumb' ? 'thumb' : 'fp';
  const thumb = mode === 'thumb' && !!p?.img && !p?.deleted;
  const rec = { ...r, state: 'approved', mode: thumb ? 'thumb' : 'fp', decidedAt: now };
  if (!rec.fp) { rec.fp = { status: 'waiting' }; await redis(['ZADD', K.fp, String(now), String(no)]); }
  if (thumb && !rec.th) {
    const ready = Math.max(now, Number(p.at) + INS.thumbWaitMs);
    rec.th = { status: 'waiting', readyAt: ready };
    await redis(['ZADD', K.th, String(ready), String(no)]);
  }
  await putRec(rec);
  return { ok: true, no: rec.no, state: 'approved', mode: rec.mode, thumbReadyAt: rec.th?.readyAt || null };
}

/** every post in a thread (live or archived) that isn't on chain or decided yet */
export async function approveThread(tid, mode, now = Date.now(), deps = {}) {
  if (!['fp', 'thumb'].includes(mode)) return { ok: false, reason: 'pick fingerprints or fingerprints + thumbnails' };
  let posts = deps.posts;
  if (!posts) {
    const B = await import('./_board.js');
    const live = await B.thread(Number(tid), { admin: true }).catch(() => null);
    posts = live?.posts;
    if (!posts) posts = (await (await import('./_archive.js')).archivedThread(Number(tid), { admin: true }).catch(() => null))?.posts;
  }
  if (!posts?.length) return { ok: false, reason: `thread ${tid} isn't on the board or in the archive` };
  let done = 0;
  for (const p of posts) {
    const r = await getRec(p.no);
    if (r?.state === 'skipped' || (r?.fp && (mode === 'fp' || r?.th))) continue;
    const a = await approve(p.no, mode, now, deps);
    if (a.ok) done++;
  }
  return { ok: true, tid: Number(tid), approved: done };
}

/* ------------------------------------------------------------ packing approved work for the keeper to sign */

async function fetchBytes(url, deps) {
  if (deps.fetchBytes) return deps.fetchBytes(url);
  if (!/^https:\/\//.test(String(url))) return null;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`image fetch ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

/** run from the 10-minute job */
export async function packWork(now = Date.now(), deps = {}) {
  if (!hasRedis) return null;
  const { memoIx, podeAddress } = deps.solana || (await import('./_solana.js'));
  const enqueue = deps.enqueue || (await import('./_keeperq.js')).enqueue;
  const pode = podeAddress();
  if (!pode) return { skipped: 'pode\'s wallet isn\'t set' };
  const out = { fingerprints: 0, fpMemos: 0, thumbs: 0, thumbMemos: 0, skipped: [] };

  // fingerprints
  const nos = (await redis(['ZRANGE', K.fp, 0, INS.fpPerRun - 1])) || [];
  const lines = [];
  const lineNos = [];
  const recs = {};
  for (const no of nos) {
    const r = await getRec(no);
    const p = r && (await currentPost(no, r.tid, deps).catch(() => null));
    await redis(['ZREM', K.fp, String(no)]);
    if (!r || !p || p.deleted) { if (r) { r.fp = { status: 'skipped', why: p ? 'deleted' : 'gone' }; await putRec(r); } out.skipped.push(Number(no)); continue; }
    let imgSha = null;
    const url = p.img?.url;
    if (url && !p.hidden) imgSha = await fetchBytes(url, deps).then((b) => (b ? sha(b) : null)).catch(() => null);
    r.fp = { ...r.fp, status: 'queued', postSha: postHash(p), imgSha };
    recs[no] = r;
    lines.push(fpLine(p, imgSha));
    lineNos.push(Number(no));
  }
  let li = 0;
  for (const text of packLines(lines)) {
    const n = text.split('\n').length - 1;
    const batch = lineNos.slice(li, li + n);
    li += n;
    const item = await enqueue('memo', [memoIx(text, pode)], { reason: `board fingerprints No.${batch[0]}${batch.length > 1 ? `–No.${batch[batch.length - 1]}` : ''}`, extra: { insFp: batch } });
    for (const no of batch) { recs[no].fp.item = item.id; await putRec(recs[no]); }
    out.fpMemos++;
    out.fingerprints += batch.length;
  }

  // thumbnails, once they're 3 days old and still clean
  const due = (await redis(['ZRANGEBYSCORE', K.th, '-inf', String(now), 'LIMIT', '0', String(INS.thumbsPerRun)])) || [];
  for (const no of due) {
    await redis(['ZREM', K.th, String(no)]);
    const r = await getRec(no);
    if (!r) continue;
    const p = await currentPost(no, r.tid, deps).catch(() => null);
    const why = !p ? 'gone' : p.deleted ? 'deleted' : p.hidden ? 'hidden' : (p.reports || 0) > 0 ? 'reported' : !p.img ? 'no image' : null;
    if (why) { r.th = { ...r.th, status: 'skipped', why }; await putRec(r); out.skipped.push(Number(no)); continue; }
    try {
      const src = await fetchBytes(p.img.thumb || p.img.url, deps);
      const sharp = deps.sharp || (await import('sharp')).default;
      const small = await sharp(src).resize(INS.thumbPx, INS.thumbPx, { fit: 'inside', withoutEnlargement: true }).webp({ quality: INS.thumbQuality, effort: 6 }).toBuffer();
      const memos = thumbMemos(no, small);
      const items = [];
      for (let i = 0; i < memos.length; i++) {
        const it = await enqueue('memo', [memoIx(memos[i], pode)], { reason: `board thumbnail No.${no} part ${i + 1}/${memos.length}`, extra: { insTh: { no: Number(no), part: i + 1, parts: memos.length } } });
        items.push(it.id);
      }
      r.th = { ...r.th, status: 'queued', sha: sha(small), bytes: small.length, parts: memos.length, items, sigs: {} };
      await putRec(r);
      out.thumbs++;
      out.thumbMemos += memos.length;
    } catch (e) {
      r.th = { ...r.th, status: 'waiting', error: String(e.message || e).slice(0, 120) };
      await putRec(r);
      await redis(['ZADD', K.th, String(now + 3600e3), String(no)]); // try again in an hour
    }
  }
  return out;
}

/** called when a keeper-signed memo lands */
export async function onSigned(t) {
  if (t.extra?.insFp) {
    for (const no of t.extra.insFp) {
      const r = await getRec(no);
      if (r?.fp) { r.fp = { ...r.fp, status: 'done', sig: t.sig, at: Date.now() }; await putRec(r); }
    }
  }
  if (t.extra?.insTh) {
    const { no, part, parts } = t.extra.insTh;
    const r = await getRec(no);
    if (r?.th) {
      r.th.sigs = { ...(r.th.sigs || {}), [part]: t.sig };
      if (Object.keys(r.th.sigs).length >= parts) { r.th.status = 'done'; r.th.at = Date.now(); r.th.sig = r.th.sigs[1]; }
      await putRec(r);
    }
  }
}

/* ------------------------------------------------------------ what readers see on each post */

export async function chainFor(nos) {
  if (!hasRedis || !nos.length) return {};
  const vals = (await redis(['HMGET', K.rec, ...nos.map(String)])) || [];
  const scores = (await redis(['ZMSCORE', K.worthy, ...nos.map(String)])) || [];
  const out = {};
  nos.forEach((no, i) => {
    const r = parse(vals[i]);
    const c = {};
    if (Number(scores[i]) > 0) c.votes = Number(scores[i]);
    if (!r) { if (c.votes) out[no] = c; return; }
    if (r.state === 'asked') c.asked = r.want;
    if (r.fp?.status === 'done') c.fp = r.fp.sig;
    else if (r.state === 'approved' && r.fp && r.fp.status !== 'skipped') c.fpPending = true;
    if (r.th?.status === 'done') c.thumb = r.th.sig;
    else if (r.th && (r.th.status === 'waiting' || r.th.status === 'queued')) c.thumbPending = r.th.readyAt || true;
    if (Object.keys(c).length) out[no] = c;
  });
  return out;
}

/** adds .chain to every post in a board/archive response */
export async function withChain(obj) {
  try {
    const posts = [];
    const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') { if (Number.isFinite(x.no) && Number.isFinite(x.tid)) posts.push(x); for (const k of ['posts', 'threads', 'op', 'last', 'replies']) if (x[k] && typeof x[k] === 'object') walk(x[k]); } };
    walk(obj);
    const map = await chainFor([...new Set(posts.map((p) => p.no))]);
    for (const p of posts) if (map[p.no]) p.chain = map[p.no];
  } catch { /* the board still works without it */ }
  return obj;
}

/** public: the most-voted posts, with where each stands. no wallets, nothing private */
export async function topWorthy(n = 30, deps = {}) {
  if (!hasRedis) return [];
  const nos = (await redis(['ZREVRANGE', K.worthy, 0, n - 1])) || [];
  if (!nos.length) return [];
  const scores = (await redis(['ZMSCORE', K.worthy, ...nos])) || [];
  const recs = (await redis(['HMGET', K.rec, ...nos])) || [];
  const out = [];
  for (let i = 0; i < nos.length; i++) {
    const r = parse(recs[i]);
    const p = await currentPost(nos[i], r?.tid, deps).catch(() => null);
    if (!p || p.deleted) continue;
    const status = r?.fp?.status === 'done' ? 'on solana' : r?.state === 'approved' ? 'approved' : r?.state === 'skipped' ? 'passed over' : 'waiting for the keeper';
    out.push({ no: Number(nos[i]), tid: Number(p.tid), votes: Number(scores[i]) || 0, archived: !!p.archived, status, sig: r?.fp?.sig || null, text: String(p.text || p.subject || '').replace(/\s+/g, ' ').slice(0, 70), thumb: p.hidden ? null : p.img?.thumb || null });
  }
  return out.sort((a, b) => b.votes - a.votes || a.no - b.no);
}

export async function counts() {
  if (!hasRedis) return {};
  const [req, fp, th] = await Promise.all([redis(['ZCARD', K.req]), redis(['ZCARD', K.fp]), redis(['ZCARD', K.th])]);
  return { requests: Number(req) || 0, fingerprintsWaiting: Number(fp) || 0, thumbnailsWaiting: Number(th) || 0 };
}
