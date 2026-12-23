// the "what should the dev be doing?" suggestion box: anyone can send, only the keeper reads and clears
const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
const { createRequire } = await import('node:module');
const req = createRequire(root + '/package.json');
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const { Keypair } = req('@solana/web3.js');
const ADMIN = Keypair.generate().publicKey.toBase58();
const RANDO = Keypair.generate().publicKey.toBase58();
const { createHash } = await import('node:crypto');
Object.assign(process.env, { UPSTASH_REDIS_REST_URL: 'https://fake-redis', UPSTASH_REDIS_REST_TOKEN: 't', SESSION_SECRET: 's'.repeat(32), PODE_ADMIN_WALLETS: ADMIN,
  BOARD_ANSWER_SHA256: createHash('sha256').update('a shoebox').digest('hex') }); // made-up test answer
const A = 'a shoebox';
const store = new Map();
const M = (k) => { if (!store.has(k)) store.set(k, new Map()); return store.get(k); };
const zs = (k) => [...(store.get(k) || new Map())].sort((a, b) => a[1] - b[1]).map(([m]) => m);
const run = ([cmd, ...a]) => { cmd = cmd.toUpperCase();
  if (cmd === 'GET') { const v = store.get(a[0]); return typeof v === 'string' ? v : null; }
  if (cmd === 'INCR') { const v = Number(store.get(a[0]) || 0) + 1; store.set(a[0], String(v)); return v; }
  if (cmd === 'EXPIRE') return 1;
  if (cmd === 'HSET') { M(a[0]).set(a[1], String(a[2])); return 1; }
  if (cmd === 'HDEL') { let n = 0; for (const f of a.slice(1)) if (store.get(a[0])?.delete(f)) n++; return n; }
  if (cmd === 'HMGET') return a.slice(1).map((f) => store.get(a[0])?.get(f) ?? null);
  if (cmd === 'ZADD') { M(a[0]).set(String(a[2]), Number(a[1])); return 1; }
  if (cmd === 'ZREM') { let n = 0; for (const m of a.slice(1)) if (store.get(a[0])?.delete(String(m))) n++; return n; }
  if (cmd === 'ZCARD') return (store.get(a[0]) || new Map()).size;
  if (cmd === 'ZRANGE') return zs(a[0]).slice(a[1], a[2] + 1);
  if (cmd === 'ZREVRANGE') return zs(a[0]).reverse().slice(a[1], a[2] + 1);
  throw new Error('cmd ' + cmd); };
globalThis.fetch = async (url, opts) => { const b = JSON.parse(opts.body); const out = String(url).endsWith('/pipeline') ? b.map((c) => ({ result: run(c) })) : { result: run(b) }; return { ok: true, json: async () => out }; };

const { makeSession } = await import(root + '/api/_session.js');
const world = (await import(root + '/api/world.js')).default;
async function call(method, { body, ip = '1.1.1.1', session } = {}) {
  let status = 0, json = null;
  const res = { setHeader() {}, status(s) { status = s; return this; }, json(j) { json = j; return this; } };
  await world({ method, query: { mod: 'ideas' }, headers: { 'x-real-ip': ip, 'content-type': 'application/json', ...(session ? { 'x-pode-session': session } : {}) }, body }, res);
  return { status, json };
}
const keeper = makeSession({ w: ADMIN });
const rando = makeSession({ w: RANDO });

let r = await call('GET');
assert(r.json.question && /born/.test(r.json.question), 'the box hands visitors the same question the board asks');
r = await call('POST', { body: { text: 'add a leaderboard to powerbomb', page: 'board' } });
assert(r.json.ok === false && r.json.wrong && r.json.question, 'no answer, no suggestion: the question comes back');
r = await call('POST', { body: { text: 'add a leaderboard to powerbomb', page: 'board', answer: 'a toaster' } });
assert(r.json.ok === false && r.json.wrong, 'a wrong answer is turned away');
let guesses = false;
for (let i = 0; i < 10; i++) { const g = await call('POST', { body: { text: 'guessing ' + i, answer: 'guess ' + i }, ip: '5.5.5.5' }); if (g.status === 429) guesses = true; }
assert(guesses, 'guessing the answer over and over gets slowed down');
r = await call('POST', { body: { text: 'add a leaderboard to powerbomb', page: 'board', answer: A } });
assert(r.status === 200 && r.json.ok && r.json.count === 1, 'anyone can send a suggestion, no wallet needed');
r = await call('POST', { body: { text: 'make pode dance\n\n\n\nplease', page: 'room', answer: 'Pode was born in A SHOEBOX!' }, ip: '2.2.2.2' });
assert(r.json.ok && r.json.count === 2, 'a second suggestion from the room counts up');
r = await call('POST', { body: { text: 'hi', answer: A } });
assert(r.status === 400, 'too short is turned away');
r = await call('POST', { body: { text: 'x'.repeat(601), answer: A } });
assert(r.status === 400, 'over 600 characters is turned away');
r = await call('GET');
assert(r.json.count === 2 && !r.json.items && !r.json.keeper, 'visitors only see the count, never the suggestions');
r = await call('GET', { session: rando });
assert(!r.json.items, 'a signed-in wallet that is not the keeper still cannot read them');
r = await call('GET', { session: keeper });
assert(r.json.keeper && r.json.items.length === 2 && r.json.items[0].text.startsWith('make pode dance') && r.json.items[1].page === 'board', 'the keeper sees every suggestion, newest first, with where it came from');
assert(!r.json.items[0].text.includes('\n\n\n'), 'runs of blank lines get squashed');
assert(!JSON.stringify(r.json.items).includes('1.1.1.1') && !JSON.stringify(r.json.items).includes('2.2.2.2'), 'ip addresses are never stored, only a short code');
const id = r.json.items[1].id;
r = await call('POST', { body: { remove: id } });
assert(r.status === 401, 'a visitor cannot remove suggestions');
r = await call('POST', { body: { remove: id }, session: keeper });
assert(r.json.ok && r.json.items.length === 1, 'the keeper can clear a suggestion once it is done');
let limited = false;
for (let i = 0; i < 5; i++) { r = await call('POST', { body: { text: 'spam spam spam ' + i, answer: A }, ip: '9.9.9.9' }); if (r.status === 429) limited = true; }
assert(limited, 'one person can only send a few a minute');
r = await call('POST', { body: { text: 'keeper note to self' }, session: keeper, ip: '3.3.3.3' });
assert(r.json.ok, 'the keeper can drop a note in without answering');
process.env.BOARD_ANSWER_SHA256 = '';
r = await call('POST', { body: { text: 'no question set up', answer: A }, ip: '4.4.4.4' });
assert(r.json.ok === false && /set up/.test(r.json.reason), 'with no answer configured, the box stays shut instead of letting everything through');
