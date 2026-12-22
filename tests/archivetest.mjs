// the /b/ archive: threads that fall off the board are kept read-only; images shrink to thumbnails after 90 days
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
  if (cmd === 'ZCARD') return store.get(a[0])?.size || 0;
  if (cmd === 'ZREVRANGE') return [...(store.get(a[0]) || new Map())].sort((x, y) => y[1] - x[1]).map(([m]) => m).slice(Number(a[1]), Number(a[2]) + 1);
  if (cmd === 'ZRANGEBYSCORE') return [...(store.get(a[0]) || new Map())].filter(([, s]) => s >= Number(a[1]) && s <= Number(a[2])).sort((x, y) => x[1] - y[1]).map(([m]) => m);
  if (cmd === 'SADD') { const s = sets(a[0]); const had = s.has(a[1]); s.add(a[1]); return had ? 0 : 1; }
  if (cmd === 'SCARD') return store.get(a[0])?.size || 0;
  if (cmd === 'DEL') { store.delete(a[0]); return 1; }
  if (cmd === 'SET') { if (a.includes('NX') && store.has(a[0])) return null; store.set(a[0], String(a[1])); return 'OK'; }
  throw new Error('fake redis: ' + cmd);
};
Object.assign(process.env, { UPSTASH_REDIS_REST_URL: 'https://fake-redis', UPSTASH_REDIS_REST_TOKEN: 't', SESSION_SECRET: 's'.repeat(32) });
globalThis.fetch = async (url, opts) => { const b = JSON.parse(opts.body); const out = String(url).endsWith('/pipeline') ? b.map((c) => ({ result: run(c) })) : { result: run(b) }; return { ok: true, json: async () => out }; };
const A = await import(root + '/api/_archive.js');
const blobs = new Map(); const dels = [];
const deps = { put: async (path, body) => { const url = `https://blob.example/${path}`; blobs.set(url, JSON.parse(body)); return { url }; }, del: async (urls) => { for (const u of urls) { dels.push(u); blobs.delete(u); } }, get: async (url) => structuredClone(blobs.get(url)) };
const DAY = 86400e3, t0 = 1_800_000_000_000;
const img = (n) => ({ url: `https://blob.example/b/${n}.webp`, thumb: `https://blob.example/b/${n}s.webp`, w: 1000, h: 1000, tw: 250, th: 250, kb: 120 });
const posts = [
  { no: 40, tid: 40, at: t0 - DAY, id: 'aaa', op: true, subject: 'old thread', text: 'gm', img: img(40) },
  { no: 41, tid: 40, at: t0 - DAY + 60e3, id: 'bbb', op: false, subject: '', text: 'gm back', img: img(41) },
  { no: 42, tid: 40, at: t0 - DAY + 120e3, id: 'ccc', op: false, subject: '', text: 'words only', img: null },
];
const sum = await A.archiveThread(40, posts, { created: t0 - DAY, bump: t0 - DAY + 120e3 }, t0, deps);
assert(sum.replies === 2 && sum.thumb === img(40).thumb && !JSON.stringify([...blobs.values()]).includes('wallet'), 'a thread is archived with its images, and nothing about who posted');
const ls = await A.listArchive();
assert(ls.total === 1 && ls.threads[0].tid === 40 && !ls.threads[0].url, 'the archive list shows it (without the file\'s address)');
let t = await A.archivedThread(40, {}, deps);
assert(t.archived && t.posts.length === 3 && t.posts[1].img.url === img(41).url && t.imgs === 'full', 'the archived thread reads back in full');
// image reports work: three different people hide an image, the words stay
for (const who of ['a', 'b', 'c']) await A.archiveReport(40, 41, who, deps);
t = await A.archivedThread(40, {}, deps);
assert(!t.posts[1].img && t.posts[1].text === 'gm back', 'three image reports hide the image; the words stay up');
assert((await A.archivedThread(40, { admin: true }, deps)).posts[1].img, 'the keeper still sees it');
assert(!(await A.archiveReport(40, 42, 'a', deps)).ok, 'words can\'t be reported');
assert((await A.archiveMod(40, 41, 'unhide', deps)).ok && (await A.archivedThread(40, {}, deps)).posts[1].img, 'the keeper can unhide it');
assert((await A.archiveMod(40, 42, 'delete', deps)).ok && (await A.archivedThread(40, {}, deps)).posts[2].deleted, 'the keeper can delete an archived post');
// 90 days later: only thumbnails
assert((await A.sweepArchive(t0 + 89 * DAY, deps)).shrunk === 0, 'before 90 days nothing changes');
const r = await A.sweepArchive(t0 + 91 * DAY, deps);
t = await A.archivedThread(40, {}, deps);
assert(r.shrunk === 1 && t.imgs === 'thumbs' && t.posts[0].img.url === img(40).thumb && dels.includes(img(40).url) && !dels.includes(img(40).thumb), 'after 90 days the full images go and the thumbnails stay');
assert((await A.sweepArchive(t0 + 92 * DAY, deps)).shrunk === 0, 'a thread is only shrunk once');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
