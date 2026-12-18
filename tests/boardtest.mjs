// /b/: the holder gate, anonymous IDs, image screening, reports, keeper tools, pruning
const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
const { createRequire } = await import('node:module');
const req = createRequire(root + '/package.json');
const sharp = req('sharp');
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

const { Keypair } = req('@solana/web3.js');
const ADMIN = Keypair.generate().publicKey.toBase58();
Object.assign(process.env, { UPSTASH_REDIS_REST_URL: 'https://fake-redis', UPSTASH_REDIS_REST_TOKEN: 't', SESSION_SECRET: 's'.repeat(32), PODE_ADMIN_WALLETS: ADMIN, BOARD_MAX_THREADS: '3', ANTHROPIC_API_KEY: 'test' });
const store = new Map();
const H = (k) => { if (!store.has(k)) store.set(k, new Map()); return store.get(k); };
const Z = (k) => { if (!store.has(k)) store.set(k, new Map()); return store.get(k); };
const zsorted = (k) => [...(store.get(k) || new Map())].sort((a, b) => a[1] - b[1]).map(([m]) => m);
const S = (k) => { if (!store.has(k)) store.set(k, new Set()); return store.get(k); };
const run = ([cmd, ...a]) => { cmd = cmd.toUpperCase();
  if (cmd === 'GET') { const v = store.get(a[0]); return typeof v === 'string' ? v : null; }
  if (cmd === 'SET') { if (a.includes('NX') && store.has(a[0])) return null; store.set(a[0], String(a[1])); return 'OK'; }
  if (cmd === 'DEL') { store.delete(a[0]); return 1; }
  if (cmd === 'INCR') { const v = Number(store.get(a[0]) || 0) + 1; store.set(a[0], String(v)); return v; }
  if (cmd === 'EXPIRE') return 1;
  if (cmd === 'RPUSH') { const l = store.get(a[0]) ?? []; l.push(a[1]); store.set(a[0], l); return l.length; }
  if (cmd === 'LPUSH') { const l = store.get(a[0]) ?? []; l.unshift(a[1]); store.set(a[0], l); return l.length; }
  if (cmd === 'LTRIM') { store.set(a[0], (store.get(a[0]) ?? []).slice(a[1], a[2] + 1)); return 'OK'; }
  if (cmd === 'LRANGE') { const l = store.get(a[0]) ?? []; const s = a[1] < 0 ? l.length + a[1] : a[1]; const e = a[2] < 0 ? l.length + a[2] : a[2]; return l.slice(Math.max(0, s), e + 1); }
  if (cmd === 'LLEN') return (store.get(a[0]) ?? []).length;
  if (cmd === 'LSET') { const l = store.get(a[0]); l[a[1]] = a[2]; return 'OK'; }
  if (cmd === 'HSET') { H(a[0]).set(a[1], String(a[2])); return 1; }
  if (cmd === 'HGET') return store.get(a[0])?.get?.(a[1]) ?? null;
  if (cmd === 'HDEL') return store.get(a[0])?.delete?.(a[1]) ? 1 : 0;
  if (cmd === 'HGETALL') return [...(store.get(a[0]) || new Map())].flat();
  if (cmd === 'ZADD') { Z(a[0]).set(String(a[2]), Number(a[1])); return 1; }
  if (cmd === 'ZREM') return store.get(a[0])?.delete?.(String(a[1])) ? 1 : 0;
  if (cmd === 'ZCARD') return (store.get(a[0]) || new Map()).size;
  if (cmd === 'ZRANGE') return zsorted(a[0]).slice(a[1], a[2] + 1);
  if (cmd === 'ZREVRANGE') return zsorted(a[0]).reverse().slice(a[1], a[2] + 1);
  if (cmd === 'SADD') { const s = S(a[0]); if (s.has(a[1])) return 0; s.add(a[1]); return 1; }
  if (cmd === 'SCARD') return (store.get(a[0]) || new Set()).size;
  throw new Error('cmd ' + cmd); };
globalThis.fetch = async (url, opts) => { const b = JSON.parse(opts.body); const out = String(url).endsWith('/pipeline') ? b.map((c) => ({ result: run(c) })) : { result: run(b) }; return { ok: true, json: async () => out }; };

const B = await import(root + '/api/_board.js');
const holder = Keypair.generate().publicKey.toBase58();
const small = Keypair.generate().publicKey.toBase58();
const balances = { [holder]: 2_500_000, [small]: 400_000, [ADMIN]: 0 };
let verdict = '{"verdict":"allow","category":"meme","reason":"a frog","severe":false}';
const puts = []; const dels = [];
const deps = {
  balance: async (w) => balances[w] ?? 0,
  ask: async () => verdict,
  put: async (path, buf) => { puts.push(path); return { url: `https://blob.example/${path}` }; },
  del: async (urls) => { dels.push(...urls); },
};
const png = 'data:image/png;base64,' + (await sharp({ create: { width: 300, height: 200, channels: 3, background: { r: 60, g: 140, b: 60 } } }).png().withMetadata({ exif: { IFD0: { Copyright: 'secret gps place' } } }).toBuffer()).toString('base64');

// --- the holder gate
let r = await B.post(null, { text: 'hi' }, 1000, deps);
assert(!r.ok && r.needsConnect, 'reading is open, but posting needs a connected wallet');
r = await B.post(small, { subject: 'x', text: 'hi', image: png }, 1000, deps);
assert(!r.ok && /1,000,000 PODE/.test(r.reason) && /400,000/.test(r.reason), 'a wallet under 1M PODE is told how much it holds and needs');
r = await B.post(holder, { text: 'no image thread' }, 1000, deps);
assert(!r.ok && /needs an image/.test(r.reason), 'a new thread needs an image (futaba rule)');

// --- a thread with an image: re-encoded, screened, stored
r = await B.post(holder, { subject: 'pode general', text: '>be pode\n>born in these conditions', image: png }, 1000, deps);
assert(r.ok && r.tid === r.no && r.post.op && r.post.img.url.endsWith('.webp') && puts.length === 2, 'a holder starts a thread: image stored as webp plus a thumbnail');
const t1 = r.tid;
assert(r.post.id.length === 8 && !JSON.stringify(r.post).includes(holder), 'posts carry an 8-character ID, never the wallet');
const img = await B.processImage(png);
const meta = await sharp(img.full).metadata();
assert(!meta.exif && meta.format === 'webp', 'images are re-encoded and their metadata (like location) is stripped');

// --- replies, IDs, pacing
r = await B.post(holder, { thread: t1, text: 'same thread, same id?' }, 2000, deps);
const r2 = await B.post(holder, { thread: t1, text: 'and again' }, 3000, deps);
assert(r.ok && !r2.ok && /one reply every 20 seconds/.test(r2.reason), 'posting is paced per wallet');
store.delete(`pode:b:last:reply:${holder}`);
const th = await B.thread(t1);
assert(th.posts.length === 2 && th.posts[0].id === th.posts[1].id, 'the same wallet has the same ID within a thread');
assert(B.posterId(holder, t1) !== B.posterId(holder, t1 + 1), 'but a different ID in another thread, so threads can\'t be linked');

// --- screening blocks, fails closed, and bans on severe
store.delete(`pode:b:last:thread:${holder}`);
verdict = '{"verdict":"block","category":"nudity","reason":"nude figure","severe":false}';
r = await B.post(holder, { subject: 'x', text: 'x', image: png }, 700000, deps);
assert(!r.ok && r.blocked && puts.length === 2, 'a blocked image is refused and never stored');
store.delete(`pode:b:last:thread:${holder}`);
verdict = 'sure looks fine to me';
r = await B.post(holder, { subject: 'x', text: 'x', image: png }, 800000, deps);
assert(!r.ok && r.blocked, 'an unclear answer from the check counts as a no');
store.delete(`pode:b:last:thread:${holder}`);
r = await B.post(holder, { subject: 'x', text: 'x', image: png }, 900000, { ...deps, ask: async () => { throw new Error('api down'); } });
assert(!r.ok && /couldn't check/.test(r.reason), 'if the check can\'t run, the image isn\'t posted (fails closed)');
const bad = Keypair.generate().publicKey.toBase58();
balances[bad] = 5_000_000;
verdict = '{"verdict":"block","category":"minor","reason":"x","severe":true}';
r = await B.post(bad, { subject: 'x', text: 'x', image: png }, 900000, deps);
const again = await B.canPost(bad, deps);
assert(!r.ok && !again.ok && again.banned, 'a severe block bans the wallet on the spot');
verdict = '{"verdict":"allow","category":"meme","reason":"ok","severe":false}';

// --- reports hide at two different reporters
const replyNo = th.posts[1].no;
r = await B.report(replyNo, 'ip-1');
assert(r.ok && !r.hidden, 'one report alone doesn\'t hide a post');
r = await B.report(replyNo, 'ip-1');
assert(r.already, 'the same person reporting twice counts once');
r = await B.report(replyNo, 'ip-2');
let pub = await B.thread(t1);
assert(r.hidden && pub.posts[1].hidden && !pub.posts[1].text, 'a second reporter hides it for everyone');
const adm = await B.thread(t1, { admin: true });
assert(adm.posts[1].text && adm.posts[1].reports === 2, 'the keeper still sees the hidden post and its report count');
const q = await B.reviewQueue();
assert(q.reported.some((p) => p.no === replyNo) && q.screened.length >= 3 && q.screened.every((s) => !s.wallet || s.wallet.includes('…')), 'the review list shows reported posts and recent screening results (wallets shortened)');

// --- keeper tools
r = await B.moderate('unhide', replyNo);
pub = await B.thread(t1);
assert(r.ok && !pub.posts[1].hidden, 'the keeper can unhide a post');
r = await B.moderate('ban', replyNo);
assert(r.ok && (await B.canPost(holder, deps)).banned, 'the keeper can ban the wallet behind a post without ever seeing it');
await B.moderate('unban', replyNo);
assert((await B.canPost(holder, deps)).ok, 'and unban it');
r = await B.moderate('delete', t1, { del: deps.del });
pub = await B.thread(t1);
assert(r.ok && pub.posts[0].deleted && pub.locked && dels.length === 2, 'deleting a thread\'s first post removes its image and locks the thread');

// --- pruning: past the thread limit the oldest-bumped thread falls off
store.delete(`pode:b:last:thread:${holder}`);
const made = [];
for (let i = 0; i < 4; i++) { store.delete(`pode:b:last:thread:${holder}`); const x = await B.post(holder, { subject: `t${i}`, text: 'x', image: png }, 1_000_000 + i * 1000, deps); made.push(x.tid); }
const ix = await B.index();
assert(ix.total === 3 && !ix.threads.some((t) => t.tid === t1) && ix.threads[0].tid === made[3], 'only the 3 most recently bumped threads remain (limit set to 3 for the test)');

// --- the keeper can post without holding, and text is cleaned
r = await B.post(ADMIN, { thread: made[3], text: 'keeper here\u0000\n\n\n\n\nhi' }, 2_000_000, deps);
assert(r.ok && !r.post.text.includes('\u0000') && !r.post.text.includes('\n\n\n\n'), 'the keeper can post, and control characters and runs of blank lines are cleaned out');

// --- council bounty: a contest thread, holder votes on entries, prizes by split
{
  if (!run.patched) {
    const old = run;
    // INCRBY for the carry; everything else as before
    globalThis.fetch = async (url, opts) => { const b = JSON.parse(opts.body); const one = (c) => (String(c[0]).toUpperCase() === 'INCRBY' ? (() => { const v = BigInt(store.get(c[1]) ?? 0) + BigInt(c[2]); store.set(c[1], v.toString()); return Number(v); })() : old(c)); const out = String(url).endsWith('/pipeline') ? b.map((c) => ({ result: one(c) })) : { result: one(b) }; return { ok: true, json: async () => out }; };
  }
  const G = await import(root + '/api/_gov.js');
  G.MORE_SET.bountyDays = 5; G.MORE_SET.bountySplit = [60, 25, 15]; // made-up test settings
  const t0b = 5_000_000;
  const rec = await G.startBounty({ id: 'r9', n: 9 }, 1_000_000n * 1_000_000n, 1_000_000, t0b);
  const ix2 = await B.index();
  assert(ix2.threads[0].tid === rec.tid && ix2.threads[0].contest?.open && ix2.threads[0].op.system, 'a bounty opens a pode thread pinned to the top of /b/');
  const e1 = Keypair.generate().publicKey.toBase58(), e2 = Keypair.generate().publicKey.toBase58(), e3 = Keypair.generate().publicKey.toBase58();
  Object.assign(balances, { [e1]: 2_000_000, [e2]: 2_000_000, [e3]: 2_000_000 });
  const ent = async (w, at, text) => { store.delete(`pode:b:last:reply:${w}`); return (await B.post(w, { thread: rec.tid, text }, at, deps)).no; };
  const n1 = await ent(e1, t0b + 1000, 'entry one');
  const n2 = await ent(e2, t0b + 2000, 'entry two');
  const n3 = await ent(e3, t0b + 3000, 'entry three');
  const ix3 = await B.index();
  assert(ix3.threads[0].tid === rec.tid, 'replies don\'t knock the contest off the top (it stays pinned)');
  const gate = (w) => B.canPost(w, deps);
  let v = await G.bountyVote(e1, n1, t0b + 4000, { gate });
  assert(!v.ok && /own entry/.test(v.reason), 'nobody can vote for their own entry');
  v = await G.bountyVote(small, n1, t0b + 4000, { gate });
  assert(!v.ok && /voting takes what posting takes/.test(v.reason), 'voting takes what posting takes (1M PODE)');
  await G.bountyVote(e1, n2, t0b + 4000, { gate }); await G.bountyVote(e3, n2, t0b + 4000, { gate }); await G.bountyVote(e2, n3, t0b + 4000, { gate }); await G.bountyVote(holder, n1, t0b + 4000, { gate });
  v = await G.bountyVote(holder, n3, t0b + 4500, { gate });
  const th = await B.thread(rec.tid);
  assert(v.ok && th.contest?.pot === 1_000_000 && th.posts.find((p) => p.no === n2).votes === 2 && th.posts.find((p) => p.no === n3).votes === 2 && th.posts.find((p) => p.no === n1).votes === 0, 'votes are one per wallet and can be changed; the thread shows them');
  v = await G.bountyVote(e1, n2, rec.endsAt + 1, { gate });
  assert(!v.ok && /closed/.test(v.reason), 'no votes after the contest closes');
  await G.settleBounties(rec.endsAt + 10);
  const done = await G.bountyFor(rec.tid);
  const q = (store.get('pode:gov:payq') || []).map((x) => JSON.parse(x));
  // n2 and n3 are tied on votes: the earlier post (n2) ranks first. n1 got no votes, so 3rd place goes unclaimed and rolls over
  assert(done.settled && done.winners.map((w) => w.no).join() === [n2, n3].join() && q.length === 2 && q[0].wallet === e2 && BigInt(q[0].raw) === 600_000n * 1_000_000n && BigInt(q[1].raw) === 250_000n * 1_000_000n, 'at the close entries with votes are ranked (ties to the earlier post) and paid by the split to the wallets that posted them');
  assert(BigInt(store.get('pode:gov:carry')) === 150_000n * 1_000_000n, 'the unclaimed 3rd place rolls into the next round');
  assert(!done.winners.some((w) => w.wallet) && !(await B.thread(rec.tid)).posts.some((p) => p.wallet), 'winners\' wallets never show on the board or in the public record');
  const ix4 = await B.index();
  assert(!ix4.threads.find((t) => t.tid === rec.tid)?.contest?.open, 'after the close the thread is no longer pinned');
  // a contest with no entries rolls the whole pot over
  const empty = await G.startBounty({ id: 'r10', n: 10 }, 7n, 0.000007, t0b);
  store.delete('pode:gov:carry');
  await G.settleBounties(empty.endsAt + 1);
  assert(store.get('pode:gov:carry') === '7', 'a contest with no entries rolls its whole pot into the next round');
}
