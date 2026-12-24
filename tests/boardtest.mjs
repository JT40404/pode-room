// /b/: the holder gate, anonymous IDs, image screening, reports, keeper tools, pruning
const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
const { createRequire } = await import('node:module');
const req = createRequire(root + '/package.json');
const sharp = req('sharp');
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

const { Keypair } = req('@solana/web3.js');
const ADMIN = Keypair.generate().publicKey.toBase58();
Object.assign(process.env, { UPSTASH_REDIS_REST_URL: 'https://fake-redis', UPSTASH_REDIS_REST_TOKEN: 't', SESSION_SECRET: 's'.repeat(32), PODE_ADMIN_WALLETS: ADMIN, BOARD_MAX_THREADS: '3', BOARD_KEEP_THREADS: 'none', ANTHROPIC_API_KEY: 'test' });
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
  if (cmd === 'INCRBY') { const v = Number(store.get(a[0]) || 0) + Number(a[1]); store.set(a[0], String(v)); return v; }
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
  if (cmd === 'ZMSCORE') return a.slice(1).map((m) => { const v = store.get(a[0])?.get?.(String(m)); return v == null ? null : String(v); });
  if (cmd === 'HMGET') return a.slice(1).map((f) => store.get(a[0])?.get?.(f) ?? null);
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
assert(!r.ok, 'a post with no poster at all is refused');
const anon = B.anonKey('5.5.5.5');
assert(/^anon:[0-9a-f]{20}$/.test(anon) && anon === B.anonKey('5.5.5.5') && anon !== B.anonKey('5.5.5.6') && !anon.includes('5.5.5.5'), 'anonymous posters: a stable one-way tag per connection, never the IP itself');
assert((await B.canPost(anon)).ok, 'anonymous posting is open, no wallet needed');
{
  const { createHash } = await import('node:crypto');
  const was = process.env.BOARD_ANSWER_SHA256;
  process.env.BOARD_ANSWER_SHA256 = '';
  assert((await B.boardAnswerOk('anything')) === null, 'no answer set up: posting is closed (fails closed)');
  process.env.BOARD_ANSWER_SHA256 = createHash('sha256').update('a shoebox').digest('hex'); // made-up test answer
  assert(await B.boardAnswerOk('A Shoebox!') && await B.boardAnswerOk('pode was born in a shoebox') && await B.boardAnswerOk('  in a   shoebox '), 'the answer is accepted however it\'s written');
  assert(!(await B.boardAnswerOk('a shoe')) && !(await B.boardAnswerOk('')), 'wrong answers aren\'t');
  assert(B.boardQuestion() === 'what was pode born in?', 'pode asks what he was born in');
  const route = B.default;
  const res = () => { const o = { setHeader() {}, status(c) { o.code = c; return o; }, json(j) { o.body = j; return o; } }; return o; };
  const o1 = res(); await route({ method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': '7.7.7.7' }, query: {}, body: { step: 'post', text: 'hi', answer: 'a toaster' } }, o1);
  assert(o1.body?.wrong && !o1.body.ok && /born in/.test(o1.body.reason), 'a post with the wrong answer is refused, and pode asks again');
  const o2 = res(); await route({ method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': '7.7.7.7' }, query: {}, body: { step: 'post', text: 'hi' } }, o2);
  assert(o2.body?.wrong, 'no answer, no post');
  process.env.BOARD_ANSWER_SHA256 = was || '';
}
r = await B.post(small, { subject: 'x', text: 'hi', image: png }, 1000, deps);
assert(!r.ok && /1,000,000 pode/.test(r.reason) && /400,000/.test(r.reason), 'a wallet under 1M pode is told how much it holds and needs');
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

// --- words are never taken down: reports are only for images
const replyNo = th.posts[1].no;
const opNo = th.posts[0].no;
r = await B.report(replyNo, 'ip-1');
assert(!r.ok && /only images/.test(r.reason), 'a post\'s words can\'t be reported');
assert(th.posts[0].img, '(the OP has an image)');
r = await B.report(opNo, 'ip-1');
assert(r.ok && !r.hidden, 'one report alone doesn\'t hide an image');
r = await B.report(opNo, 'ip-1');
assert(r.already, 'the same person reporting twice counts once');
r = await B.report(opNo, 'ip-2');
assert(r.ok && !r.hidden, 'two reports still don\'t hide it (reports are anonymous, so it takes three)');
r = await B.report(opNo, 'ip-3');
let pub = await B.thread(t1);
assert(r.hidden && pub.posts[0].hidden && !pub.posts[0].img && pub.posts[0].text === th.posts[0].text, 'a third reporter hides the image only: the words stay up');
const adm = await B.thread(t1, { admin: true });
assert(adm.posts[0].img && adm.posts[0].reports === 3, 'the keeper still sees the hidden image and its report count');
const q = await B.reviewQueue();
assert(q.reported.some((p) => p.no === opNo) && q.screened.length >= 3 && q.screened.every((s) => !s.wallet || s.wallet.includes('…')), 'the review list shows reported images and recent screening results (wallets shortened)');

// --- keeper tools
r = await B.moderate('unhide', opNo);
pub = await B.thread(t1);
assert(r.ok && !pub.posts[0].hidden && pub.posts[0].img, 'the keeper can unhide an image');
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
assert(store.get('pode:b:archmeta')?.size >= 1 && puts.some((x) => x.startsWith('archive/')), 'a thread that falls off goes to the archive instead of being deleted');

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
  const ent = async (w, at, text) => { store.delete(`pode:b:last:reply:${w}`); return (await B.post(w, { thread: rec.tid, text, prizeWallet: w }, at, deps)).no; };
  const n1 = await ent(e1, t0b + 1000, 'entry one');
  const n2 = await ent(e2, t0b + 2000, 'entry two');
  const n3 = await ent(e3, t0b + 3000, 'entry three');
  const ix3 = await B.index();
  assert(ix3.threads[0].tid === rec.tid, 'replies don\'t knock the contest off the top (it stays pinned)');
  const gate = (w) => B.canPost(w, deps);
  let v = await G.bountyVote(e1, n1, t0b + 4000, { gate });
  assert(!v.ok && /own entry/.test(v.reason), 'nobody can vote for their own entry');
  v = await G.bountyVote(small, n1, t0b + 4000, { gate });
  assert(!v.ok && /voting takes what posting takes/.test(v.reason), 'voting takes what posting takes (1M pode)');
  await G.bountyVote(e1, n2, t0b + 4000, { gate }); await G.bountyVote(e3, n2, t0b + 4000, { gate }); await G.bountyVote(e2, n3, t0b + 4000, { gate }); await G.bountyVote(holder, n1, t0b + 4000, { gate });
  v = await G.bountyVote(holder, n3, t0b + 4500, { gate });
  const th = await B.thread(rec.tid);
  assert(v.ok && th.contest?.pot === 1_000_000 && th.posts.find((p) => p.no === n2).votes === 2 && th.posts.find((p) => p.no === n3).votes === 2 && th.posts.find((p) => p.no === n1).votes === 0, 'votes are one per wallet and can be changed; the thread shows them');
  v = await G.bountyVote(e1, n2, rec.endsAt + 1, { gate });
  assert(!v.ok && /closed/.test(v.reason), 'no votes after the contest closes');
  await G.settleBounties(rec.endsAt + 10);
  let pend = (await G.bountiesToApprove()).find((b) => b.round === 'r9');
  const pub = await B.thread(rec.tid);
  assert(pub.contest.standings?.length === 3 && pub.contest.standings[0].no === n2 && !JSON.stringify(pub).includes(e2), 'the public thread shows the same ranking the keeper sees, without wallets');
  // nothing is paid at the close: the entries wait for the keeper, ranked (worthy votes, then holder votes, then the earlier post)
  assert(pend && !(store.get('pode:gov:payq') || []).length && pend.ranked.map((e) => e.no).join() === [n2, n3, n1].join() && pend.ranked[0].holder === 2 && pend.ranked.every((e) => e.hasWallet), 'at the close nothing is paid: the ranked entries wait for the keeper');
  assert(pend.ranked.find((e) => e.no === n2).prizeWallet === e2 && !JSON.stringify(await B.thread(rec.tid)).includes(e2), 'the keeper sees the prize wallet; the public thread never does');
  let aw = await G.bountyAward('r9', n2, rec.endsAt + 20);
  assert(aw.ok && aw.next === 2, 'the keeper gives 1st place');
  aw = await G.bountyAward('r9', n2, rec.endsAt + 21);
  assert(!aw.ok, 'an entry can only take one place');
  await G.bountyAward('r9', n3, rec.endsAt + 22);
  aw = await G.bountyAward('r9', null, rec.endsAt + 23);
  const done = await G.bountyFor(rec.tid);
  const q = (store.get('pode:gov:payq') || []).map((x) => JSON.parse(x));
  assert(aw.done && done.settled && done.winners.map((w) => w.no).join() === [n2, n3].join() && q.length === 2 && q[0].wallet === e2 && BigInt(q[0].raw) === 600_000n * 1_000_000n && BigInt(q[1].raw) === 250_000n * 1_000_000n, 'once every place is decided the prizes are queued to the prize wallets, by the split');
  assert(BigInt(store.get('pode:gov:carry')) === 150_000n * 1_000_000n, 'a place left empty rolls into the next round');
  assert(!done.winners.some((w) => w.wallet) && !(await B.thread(rec.tid)).posts.some((p) => p.wallet), 'winners\' wallets never show on the board or in the public record');
  const ix4 = await B.index();
  assert(!ix4.threads.find((t) => t.tid === rec.tid)?.contest?.open, 'after the close the thread is no longer pinned');
  // a contest with no entries rolls the whole pot over
  const empty = await G.startBounty({ id: 'r10', n: 10 }, 7n, 0.000007, t0b);
  store.delete('pode:gov:carry');
  await G.settleBounties(empty.endsAt + 1);
  for (let i = 0; i < 3; i++) await G.bountyAward('r10', null, empty.endsAt + 2 + i);
  assert(store.get('pode:gov:carry') === '7', 'a contest with no entries rolls its whole pot into the next round');
}

// --- the keeper posts as pode, on a get
assert(B.isGet(11) && B.isGet(100) && B.isGet(77) && !B.isGet(12) && !B.isGet(0), 'dubs: …11 to …99 and …00');
assert(B.isGet(111, 'trips') && B.isGet(1000, 'trips') && !B.isGet(110, 'trips') && B.isGet(1777, '777') && !B.isGet(1776, '777'), 'trips and 777');
assert(B.nextGet(8) === 11 && B.nextGet(99) === 100 && B.nextGet(8, 'trips') === 111 && B.nextGet(800, '777') === 1777 && B.nextGet(5, '777') === 777, 'the next get after any number');
{
  const tg = (await B.index()).threads[0].tid;
  const kt = Number(store.get('pode:b:no')) || 0;
  const k1 = await B.post(ADMIN, { thread: tg, text: 'gm' }, 4_000_000, deps);
  assert(k1.ok && B.isGet(k1.no) && k1.no > kt && k1.post.name === 'pode', `keeper reply lands on dubs (No.${k1.no}) and is signed pode`);
  const k2 = await B.post(ADMIN, { thread: tg, text: 'gm', get: 'trips' }, 4_000_100, deps);
  assert(k2.ok && B.isGet(k2.no, 'trips'), `trips when asked (No.${k2.no})`);
  const k3 = await B.post(ADMIN, { thread: tg, text: 'gm', get: '777' }, 4_000_200, deps);
  assert(k3.ok && k3.no % 1000 === 777, `777 when asked (No.${k3.no})`);
  store.delete(`pode:b:last:reply:${holder}`);
  const h1 = await B.post(holder, { thread: tg, text: 'nice', get: '777' }, 4_000_300, deps);
  assert(h1.ok && h1.no === k3.no + 1 && !h1.post.name, 'everyone else gets the next plain number, and can\'t ask for a get');
}

// --- no links: one warning, then a permanent ban (the keeper can post them)
{
  for (const t of ['https://x.com/a', 'go to www.scam.io', 'pump.fun/coin/abc', 'join t.me/abc', 'claim at drainer [.] com', 'podechan.org', 'visit evil(dot)xyz', 'discord.gg/abc']) assert(B.hasLink(t), `link caught: ${t}`);
  for (const t of ['>be me', 'up 3.5% today', 'e.g. this', 'gm. pode is pode.', 'v1.0 is out', 'wait...what']) assert(!B.hasLink(t), `not a link: ${t}`);
  const tg = (await B.index()).threads[0].tid;
  const who = 'anon:linktester00000000';
  const w1 = await B.post(who, { thread: tg, text: 'free money at https://scam.example.com' }, 5_000_000, deps);
  assert(!w1.ok && w1.warned && /one warning/.test(w1.reason), 'first link: refused with one warning');
  assert((await B.canPost(who)).ok, 'a warning isn\'t a ban');
  const w2 = await B.post(who, { thread: tg, text: 'ok then: scam.xyz' }, 5_000_100, deps);
  assert(!w2.ok && w2.banned && (await B.canPost(who)).banned, 'second link: banned for good');
  const q = await B.reviewQueue();
  const row = q.banList.find((b) => b.key === who);
  assert(row && row.by === 'links' && row.at === 5_000_100, 'the keeper\'s ban list shows who, why and when');
  assert((await B.unbanKey(who)).ok && (await B.canPost(who)).ok, 'the keeper can unban from the list');
  const k = await B.post(ADMIN, { thread: tg, text: 'the site: podechan.org' }, 5_000_200, deps);
  assert(k.ok, 'the keeper can still post links');
}

// --- the board's first threads are kept forever; threads lock when full
{
  assert(B.toPrune(['1', '2', '5', '6', '10', '11', '12'], [1, 2, 5, 6], 2).join() === '10', 'kept threads never fall off and don\'t use up the 100 places');
  assert(B.toPrune(['1', '2', '5', '6'], [1, 2, 5, 6], 0).length === 0, 'even with no room left, kept threads stay');
  const def = (await import(root + '/api/_board.js?keepdefaults')).BOARD;
  delete process.env.BOARD_KEEP_THREADS;
  const def2 = (await import(root + '/api/_board.js?keepdefaults2')).BOARD;
  assert(def2.keep.join() === '1,2,5,6' && def2.maxReplies === 500 && def.maxThreads === 3, 'by default threads No.1, 2, 5 and 6 are kept, and threads lock at 500 replies');
}
{
  process.env.BOARD_MAX_REPLIES = '2';
  const B2 = await import(root + '/api/_board.js?cap');
  const tg = (await B2.index()).threads.find((t) => !t.locked)?.tid;
  let n = (await B2.thread(tg)).posts.length - 1, r;
  while (n < 2) { r = await B2.post(ADMIN, { thread: tg, text: 'filling' }, 6_000_000 + n, deps); n++; }
  const t = await B2.thread(tg);
  r = await B2.post(ADMIN, { thread: tg, text: 'one more' }, 6_100_000, deps);
  assert(!r.ok && (t.locked || /locked|full/.test(r.reason)), `a full thread locks and takes no more replies (${r.reason})`);
  delete process.env.BOARD_MAX_REPLIES;
}

// --- newfags can't triforce
{
  const tri = ' ▲\n▲ ▲';
  assert(B.cleanText(tri, 100) === '▲\n▲ ▲', 'leading spaces are dropped, so a plain-space triforce falls apart');
  assert(B.cleanText('a     b\n\t\tc\n\u00a0\u00a0d', 100) === 'a b\nc\nd', 'runs of spaces are squashed; tabs and no-break spaces count too');
  assert(B.cleanText('\u2003▲\n▲ ▲', 100) === '\u2003▲\n▲ ▲', 'the old trick still works: an em space isn\'t touched');
  assert(B.cleanText('>be me\n>  greentext', 100) === '>be me\n> greentext', 'greentext and normal posts are unaffected apart from extra spaces');
}

// --- the pinned thread sits on top of page 0
{
  const { BOARD } = B;
  assert(BOARD.pinned.includes(1), 'thread 1 (the first post) is pinned by default');
}
{ // pode's question can be paused for posting
  const B = await import('../api/_board.js');
  const tq = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
  delete process.env.BOARD_QUESTION_PAUSED; const on = B.questionPaused();
  process.env.BOARD_QUESTION_PAUSED = '1'; const off = B.questionPaused(); delete process.env.BOARD_QUESTION_PAUSED;
  tq('the post question is asked unless it is paused', on === false && off === true);
}
