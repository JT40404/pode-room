// /b/ posts on solana: posters ask, the keeper approves fingerprint or fingerprint + thumbnail, the keeper signs batches
const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
let pass = 0, fail = 0;
const assert = (c, m) => { if (c) { pass++; console.log('ok  ', m); } else { fail++; console.log('FAIL', m); } };
const store = new Map();
const zs = (k) => { if (!store.has(k)) store.set(k, new Map()); return store.get(k); };
const hs = (k) => { if (!store.has(k)) store.set(k, new Map()); return store.get(k); };
const sets = (k) => { if (!store.has(k)) store.set(k, new Set()); return store.get(k); };
const run = ([cmd, ...a]) => {
  cmd = String(cmd).toUpperCase();
  if (cmd === 'HSET') { hs(a[0]).set(String(a[1]), String(a[2])); return 1; }
  if (cmd === 'HGET') return store.get(a[0])?.get?.(String(a[1])) ?? null;
  if (cmd === 'HMGET') return a.slice(1).map((f) => store.get(a[0])?.get?.(String(f)) ?? null);
  if (cmd === 'ZADD') { zs(a[0]).set(String(a[2]), Number(a[1])); return 1; }
  if (cmd === 'ZINCRBY') { const z = zs(a[0]); const v = (z.get(String(a[2])) || 0) + Number(a[1]); z.set(String(a[2]), v); return String(v); }
  if (cmd === 'ZSCORE') { const v = store.get(a[0])?.get?.(String(a[1])); return v == null ? null : String(v); }
  if (cmd === 'ZMSCORE') return a.slice(1).map((m) => { const v = store.get(a[0])?.get?.(String(m)); return v == null ? null : String(v); });
  if (cmd === 'ZREM') { return store.get(a[0])?.delete?.(String(a[1])) ? 1 : 0; }
  if (cmd === 'ZRANGE') return [...(store.get(a[0]) || new Map())].sort((x, y) => x[1] - y[1]).map(([m]) => m).slice(Number(a[1]), Number(a[2]) + 1);
  if (cmd === 'ZCARD') return store.get(a[0])?.size || 0;
  if (cmd === 'ZREVRANGE') return [...(store.get(a[0]) || new Map())].sort((x, y) => y[1] - x[1]).map(([m]) => m).slice(Number(a[1]), Number(a[2]) + 1);
  if (cmd === 'ZRANGEBYSCORE') return [...(store.get(a[0]) || new Map())].filter(([, s]) => s >= (a[1] === '-inf' ? -Infinity : Number(a[1])) && s <= Number(a[2])).sort((x, y) => x[1] - y[1]).map(([m]) => m);
  if (cmd === 'SADD') { const s = sets(a[0]); const had = s.has(a[1]); s.add(a[1]); return had ? 0 : 1; }
  if (cmd === 'SCARD') return store.get(a[0])?.size || 0;
  if (cmd === 'DEL') { store.delete(a[0]); return 1; }
  if (cmd === 'SET') { if (a.includes('NX') && store.has(a[0])) return null; store.set(a[0], String(a[1])); return 'OK'; }
  throw new Error('fake redis: ' + cmd);
};
Object.assign(process.env, { UPSTASH_REDIS_REST_URL: 'https://fake-redis', UPSTASH_REDIS_REST_TOKEN: 't', SESSION_SECRET: 's'.repeat(32) });
globalThis.fetch = async (url, opts) => { const b = JSON.parse(opts.body); const out = String(url).endsWith('/pipeline') ? b.map((c) => ({ result: run(c) })) : { result: run(b) }; return { ok: true, json: async () => out }; };

const I = await import(root + '/api/_inscribe.js');
const sharp = (await import('sharp')).default;
const DAY = 86400e3, t0 = 1_800_000_000_000;
const png = await sharp({ create: { width: 600, height: 400, channels: 3, background: { r: 30, g: 140, b: 60 } } }).png().toBuffer();
const posts = new Map();
const mk = (no, tid, extra = {}) => posts.set(no, { no, tid, at: t0, id: 'abc', op: no === tid, subject: '', text: `post ${no}`, img: { url: `https://blob.example/${no}.webp`, thumb: `https://blob.example/${no}s.webp` }, ...extra });
mk(100, 100); mk(101, 100); mk(102, 100, { img: null }); mk(103, 100);
const queued = [];
const deps = {
  findPost: async (no) => posts.get(Number(no)) || null,
  fetchBytes: async () => png,
  sharp,
  solana: { podeAddress: () => 'PODE', memoIx: (text) => ({ text }) },
  enqueue: async (kind, ixs, meta) => { const it = { id: `it${queued.length}`, kind, text: ixs[0].text, ...meta }; queued.push(it); return it; },
};

// pure pieces
const p0 = posts.get(100);
assert(I.postHash(p0) === I.postHash({ ...p0 }) && I.postHash(p0) !== I.postHash({ ...p0, text: 'post 100!' }), 'the post fingerprint is stable, and changes if one character changes');
const lines = Array.from({ length: 12 }, (_, i) => I.fpLine({ ...p0, no: 100 + i }, 'f'.repeat(64)));
const memos = I.packLines(lines);
assert(memos.every((m) => m.length <= I.INS.memoMax) && memos.reduce((n, m) => n + m.split('\n').length - 1, 0) === 12, `fingerprints pack ${memos[0].split('\n').length - 1} per transaction, every memo fits`);
const tm = I.thumbMemos(5, Buffer.alloc(3000, 7));
assert(tm.length === Math.ceil(Buffer.alloc(3000).toString('base64').length / I.INS.chunk) && tm.every((m) => m.length <= I.INS.memoMax), `a 3 KB thumbnail takes ${tm.length} memos, each fits`);
const back = Buffer.from(tm.map((m) => m.split('\n')[1]).join(''), 'base64');
assert(back.equals(Buffer.alloc(3000, 7)), 'the thumbnail can be rebuilt exactly from its memos');

// posters ask; nothing happens without the keeper
await I.request(posts.get(100), 'thumb', t0);
await I.request(posts.get(102), 'thumb', t0); // no image: becomes fingerprint
let reqs = await I.requests(50, deps);
assert(reqs.length === 2 && reqs.find((r) => r.no === 102).want === 'fp', 'requests wait for the keeper; a text-only post can only ask for a fingerprint');
let w = await I.packWork(t0 + 60e3, deps);
assert(w.fpMemos === 0 && w.thumbMemos === 0 && queued.length === 0, 'nothing is queued to sign before the keeper approves');

// the keeper picks the mode, whatever was asked
let a = await I.approve(100, 'thumb', t0 + DAY, deps);
assert(a.ok && a.mode === 'thumb' && a.thumbReadyAt === t0 + 3 * DAY, 'approved with thumbnail: it waits until 3 days after the post');
a = await I.approve(102, 'fp', t0 + DAY, deps);
await I.approve(101, 'fp', t0 + DAY, deps); // the keeper can approve a post nobody asked about
assert((await I.requests(50, deps)).length === 0, 'approved requests leave the list');
w = await I.packWork(t0 + DAY + 60e3, deps);
assert(w.fingerprints === 3 && w.fpMemos === 1 && queued[0].extra.insFp.length === 3 && queued[0].text.startsWith('pode /b/ fingerprints v1'), 'three fingerprints go into one memo for the keeper to sign');
assert(queued[0].text.includes(`p:${I.postHash(posts.get(100))}`) && queued[0].text.includes(' i:-'), 'each line has the post fingerprint, and "-" where there is no image');
assert(w.thumbs === 0, 'the thumbnail is not packed before day 3');

// signed: the post shows as on solana
await I.onSigned({ sig: 'SIGFP', extra: queued[0].extra });
let ch = await I.chainFor([100, 101, 102]);
assert(ch[100].fp === 'SIGFP' && ch[102].fp === 'SIGFP' && ch[100].thumbPending === t0 + 3 * DAY, 'after signing, posts link to the transaction; the thumbnail shows when it will go');

// day 3: a clean image gets a tiny thumbnail on chain
w = await I.packWork(t0 + 3 * DAY + 60e3, deps);
const thItems = queued.filter((q) => q.extra?.insTh?.no === 100);
assert(w.thumbs === 1 && thItems.length === w.thumbMemos && thItems.length >= 1, `on day 3 the thumbnail is packed into ${thItems.length} memo(s)`);
const rebuilt = Buffer.from(thItems.map((q) => q.text.split('\n')[1]).join(''), 'base64');
const meta = await sharp(rebuilt).metadata();
assert(meta.format === 'webp' && Math.max(meta.width, meta.height) === I.INS.thumbPx, `the memos rebuild a ${meta.width}x${meta.height} webp (${rebuilt.length} bytes)`);
for (const q of thItems) await I.onSigned({ sig: `SIGTH${q.extra.insTh.part}`, extra: q.extra });
ch = await I.chainFor([100]);
assert(ch[100].thumb === 'SIGTH1', 'once every part is signed, the thumbnail shows as on solana');

// a reported image never goes on chain
mk(103, 100, { reports: 1 });
await I.approve(103, 'thumb', t0, deps);
w = await I.packWork(t0 + 3 * DAY + 120e3, deps);
assert(w.thumbs === 0 && w.skipped.includes(103) && (await I.chainFor([103]))[103]?.thumb === undefined, 'a reported image is skipped for good (its fingerprint still goes)');

// skip, and a whole archived thread
mk(110, 110); mk(111, 110);
await I.request(posts.get(110), 'fp', t0);
assert((await I.approve(110, 'skip', t0, deps)).state === 'skipped', 'the keeper can skip a request');
const at = await I.approveThread(110, 'fp', t0, { ...deps, posts: [posts.get(110), posts.get(111)] });
assert(at.ok && at.approved === 1, 'approving a thread covers every post not already decided (the skipped one stays skipped)');

// what readers get
const view = await I.withChain({ threads: [{ tid: 100, op: { no: 100, tid: 100 }, last: [{ no: 101, tid: 100 }] }] });
assert(view.threads[0].op.chain?.fp === 'SIGFP' && view.threads[0].last[0].chain?.fp === 'SIGFP', 'board pages carry each post\'s on-chain status');

// --- readers vote "worth archiving"; the keeper sees the most-voted first
mk(200, 200); mk(201, 200); mk(202, 200);
await I.request(posts.get(200), 'fp', t0);            // asked, 1 vote
await I.vote(200, 200, 'v1', deps);
let v = await I.vote(201, 200, 'v1', deps);            // nobody asked, 3 votes
await I.vote(201, 200, 'v2', deps);
v = await I.vote(201, 200, 'v3', deps);
const again = await I.vote(201, 200, 'v3', deps);
assert(v.votes === 3 && again.already && again.votes === 3, 'one vote per person per post');
await I.vote(202, 200, 'v1', deps); await I.vote(202, 200, 'v2', deps);   // 2 votes
const list = (await I.requests(50, deps)).filter((r) => r.tid === 200);
assert(list.map((r) => r.no).join(',') === '201,202,200', 'the keeper list is ranked by votes: ' + list.map((r) => `No.${r.no}▲${r.votes}`).join(' '));
assert(list[0].want === null && list[2].want === 'fp', 'voted posts nobody asked about are listed too');
await I.approve(201, 'fp', t0, deps);
assert(!(await I.requests(50, deps)).some((r) => r.no === 201), 'once approved, a voted post leaves the list');
assert((await I.chainFor([202]))[202].votes === 2, 'posts show their vote count');
assert(!(await I.vote(999, 999, 'v1', deps)).ok, 'votes for a post that isn\'t there are refused');

const top = await I.topWorthy(10, deps);
assert(top[0].no === 201 && top[0].votes === 3 && top[0].status === 'approved' && !JSON.stringify(top).includes('wallet'), 'the public ranking lists the most-voted posts with where each stands, and no wallets');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
