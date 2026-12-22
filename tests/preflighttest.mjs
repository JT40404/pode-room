const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
import { createRequire } from 'node:module';
const req = createRequire(root + '/package.json');
const { Keypair, PublicKey } = req('@solana/web3.js');
const { MintLayout, MINT_SIZE, TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync } = req('@solana/spl-token');
const bs58 = req('bs58').default;
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

const pode = Keypair.generate(); const mint = Keypair.generate().publicKey;
const env = (mode, extra = {}) => Object.assign(process.env, {
  PODE_SECRET_KEY: bs58.encode(pode.secretKey), PODE_MINT: mint.toBase58(), SESSION_SECRET: 's'.repeat(32),
  UPSTASH_REDIS_REST_URL: 'https://fake-redis', UPSTASH_REDIS_REST_TOKEN: 't',
  PODE_SPEND_MODE: mode, AIRDROP_MODE: 'percent', AIRDROP_MIN_HOLD: '1000000', GOV_ENABLED: 'on',
  GOV_EVERY_DAYS: '7', GOV_VOTE_HOURS: '48', GOV_ROUND_PCT: '2', GOV_POT: 'pct', GOV_SIGNED_VOTES: 'on', GOV_QUORUM_PCT: '5', GOV_LOCK_DAYS: '90', GOV_CLAIM_DAYS: '7', ...extra,
});
env('dryrun');
const store = new Map();
const hash = (k) => { if (!store.has(k)) store.set(k, new Map()); return store.get(k); };
const run = ([cmd, ...a]) => { cmd = cmd.toUpperCase();
  if (cmd === 'GET') { const v = store.get(a[0]); return v instanceof Map ? null : v ?? null; }
  if (cmd === 'SET') { if (a.includes('NX') && store.has(a[0])) return null; store.set(a[0], String(a[1])); return 'OK'; }
  if (cmd === 'DEL') { store.delete(a[0]); return 1; }
  if (cmd === 'EXISTS') return store.has(a[0]) ? 1 : 0;
  if (['INCR', 'DECR', 'INCRBY', 'DECRBY'].includes(cmd)) { const d = cmd === 'INCR' ? 1n : cmd === 'DECR' ? -1n : BigInt(a[1]) * (cmd === 'DECRBY' ? -1n : 1n); const v = BigInt(store.get(a[0]) ?? 0) + d; store.set(a[0], v.toString()); return Number(v); }
  if (cmd === 'EXPIRE') return 1;
  if (cmd === 'LPUSH') { const l = store.get(a[0]) ?? []; l.unshift(a[1]); store.set(a[0], l); return l.length; }
  if (cmd === 'LTRIM') { store.set(a[0], (store.get(a[0]) ?? []).slice(a[1], a[2] + 1)); return 'OK'; }
  if (cmd === 'LRANGE') return (store.get(a[0]) ?? []).slice(a[1], a[2] + 1);
  if (cmd === 'HSET') { const h = hash(a[0]); for (let i = 1; i < a.length; i += 2) h.set(a[i], String(a[i + 1])); return 1; }
  if (cmd === 'HDEL') { const h = hash(a[0]); let n = 0; for (const k of a.slice(1)) n += h.delete(k) ? 1 : 0; return n; }
  if (cmd === 'HGET') return store.get(a[0])?.get?.(a[1]) ?? null;
  if (cmd === 'HMGET') return a.slice(1).map((f) => store.get(a[0])?.get?.(f) ?? null);
  if (cmd === 'HGETALL') return [...(store.get(a[0]) || new Map())].flat();
  if (cmd === 'HINCRBY') { const h = hash(a[0]); const v = Number(h.get(a[1]) || 0) + Number(a[2]); h.set(a[1], String(v)); return v; }
  if (cmd === 'RPUSH') { const l = store.get(a[0]) ?? []; l.push(a[1]); store.set(a[0], l); return l.length; }
  if (cmd === 'LPOP') { const l = store.get(a[0]) ?? []; return l.shift() ?? null; }
  if (cmd === 'LINDEX') { const l = store.get(a[0]) ?? []; return l[a[1]] ?? null; }
  throw new Error('cmd ' + cmd); };
globalThis.fetch = async (url, opts) => { const b = JSON.parse(opts.body); const out = String(url).endsWith('/pipeline') ? b.map((c) => ({ result: run(c) })) : { result: run(b) }; return { ok: true, json: async () => out }; };


const S = await import(root + '/api/_solana.js');
const PF = await import(root + '/api/_preflight.js');
const T = await import(root + '/api/_treasury.js');
const c = S.conn();
const U = PublicKey;
// a fake chain: upgradeable programs with programdata, an immutable one, and built-ins
const acc = new Map();
function upgradeable(id, code, slot, authority) {
  const pd = Keypair.generate().publicKey;
  const prog = Buffer.alloc(36); prog.writeUInt32LE(2, 0); pd.toBuffer().copy(prog, 4);
  acc.set(id, { executable: true, owner: new U(PF.LOADERS.upgradeable), data: prog, lamports: 1 });
  const h = Buffer.alloc(45); h.writeUInt32LE(3, 0); h.writeBigUInt64LE(BigInt(slot), 4);
  if (authority) { h[12] = 1; new U(authority).toBuffer().copy(h, 13); }
  acc.set(pd.toBase58(), { executable: false, owner: new U(PF.LOADERS.upgradeable), data: Buffer.concat([h, Buffer.from(code)]), lamports: 1 });
}
const AUTH = Keypair.generate().publicKey.toBase58();
upgradeable('LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn', 'jupiter lock v1', 100, AUTH);
upgradeable('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', 'token-2022 v1', 90, AUTH);
upgradeable('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL', 'ata', 80, null); // frozen
upgradeable('E7t84KhzNoYonT5UmzYKPVvW3WJKazj2Q34A1fhiCDJs', 'v2', 480486410, AUTH);
acc.set('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', { executable: true, owner: new U(PF.LOADERS.v2), data: Buffer.from('memo code'), lamports: 1 });
acc.set('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', { executable: true, owner: new U(PF.LOADERS.native), data: Buffer.alloc(0), lamports: 1 });
c.getAccountInfo = async (k) => acc.get(k.toBase58()) ?? null;

let r = await PF.readProgram('LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn');
assert(r.kind === 'upgradeable' && !r.frozen && r.authority === AUTH && r.deploySlot === 100 && /^[0-9a-f]{64}$/.test(r.sha256), 'reads an upgradeable program: slot, authority, code hash');
r = await PF.readProgram('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
assert(r.frozen && r.authority === null, 'upgradeable with no authority = frozen');
r = await PF.readProgram('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
assert(r.kind === 'immutable' && r.frozen, 'old-loader program = immutable');
assert((await PF.readProgram('11111111111111111111111111111111')).kind === 'builtin', 'system program skipped');

// first check = baseline; second = ok
let pf = await PF.preflight(PF.TREASURY_PROGRAMS);
assert(pf.ok && pf.results.filter((x) => x.status === 'baseline').length === 5, 'first check records baselines');
pf = await PF.preflight(PF.TREASURY_PROGRAMS);
assert(pf.ok && pf.results.every((x) => x.status === 'ok'), 'unchanged programs pass');

// the treasury path: a lock whose program gets upgraded
const lockIx = { programId: new U('LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn'), keys: [], data: Buffer.alloc(0) };
let out = await T.execute('lock', [lockIx], { amount: 1, reason: 'test' });
assert(out.dryrun && !out.preflight, 'test mode, programs unchanged: recorded normally');
upgradeable('LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn', 'jupiter lock v2 (sneaky)', 200, AUTH);
pf = await PF.preflight(['LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn']);
assert(!pf.ok && pf.results[0].status === 'changed' && pf.results[0].approved.deploySlot === 100, 'upgrade detected (new code, new deploy slot)');
out = await T.execute('lock', [lockIx], { amount: 1, reason: 'test' });
assert(out.dryrun && /Jupiter Lock.*changed/.test(out.preflight), 'test mode: records that live would have been blocked');
// live: blocked + paused, nothing sent
T.POLICY.mode = 'live';
let sent = 0; const origSend = c.sendRawTransaction; c.sendRawTransaction = async () => { sent++; return 'sig'; };
let err = ''; try { await T.execute('lock', [lockIx], { amount: 1, reason: 'test' }); } catch (e) { err = e.message; }
assert(/pre-flight/.test(err) && sent === 0 && /pre-flight/.test(store.get('pode:paused')), 'live: blocked, nothing sent, spending paused');
// an rpc failure fails closed
const realGet = c.getAccountInfo; c.getAccountInfo = async () => { throw new Error('rpc down'); };
store.delete('pode:paused');
err = ''; try { await T.execute('burn', [{ programId: new U('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'), keys: [], data: Buffer.alloc(0) }], { amount: 1, reason: 't' }); } catch (e) { err = e.message; }
assert(/pre-flight/.test(err) && sent === 0, 'rpc failure: fails closed, nothing sent');
c.getAccountInfo = realGet;
T.POLICY.mode = 'dryrun';
// keeper approves the new code
const a = await PF.approveProgram('LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn');
pf = await PF.preflight(PF.TREASURY_PROGRAMS);
assert(a.ok && pf.ok, 'after the keeper approves, it passes again');
// authority change alone also counts
upgradeable('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', 'token-2022 v1', 90, Keypair.generate().publicKey.toBase58());
pf = await PF.preflight(PF.TREASURY_PROGRAMS);
assert(!pf.ok && pf.results.find((x) => x.status === 'changed').name.startsWith('Token-2022'), 'a new upgrade authority alone is flagged');
// the keeper endpoint: admin only, lifts a pre-flight pause once all clear
process.env.PODE_ADMIN_WALLETS = 'ADMINwa11et1111111111111111111111111111111';
const Sess = await import(root + '/api/_session.js');
const gov = (await import(root + '/api/gov.js')).default;
const res = () => { const o = {}; return Object.assign(o, { setHeader() {}, status(c) { o.code = c; return o; }, json(b) { o.body = b; return o; } }); };
store.set('pode:paused', 'pre-flight: Token-2022 changed');
let x = res(); await gov({ method: 'POST', headers: { 'content-type': 'application/json', 'x-pode-session': Sess.makeSession({ w: Keypair.generate().publicKey.toBase58() }) }, body: { step: 'preflight-approve', id: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb' }, query: {} }, x);
assert(x.code === 403, 'only the keeper can approve program code');
x = res(); await gov({ method: 'POST', headers: { 'content-type': 'application/json', 'x-pode-session': Sess.makeSession({ w: 'ADMINwa11et1111111111111111111111111111111' }) }, body: { step: 'preflight-approve', id: 'Hack111111111111111111111111111111111111111' }, query: {} }, x);
assert(x.code === 400, 'can\'t approve a program that isn\'t one of pode\'s');
x = res(); await gov({ method: 'POST', headers: { 'content-type': 'application/json', 'x-pode-session': Sess.makeSession({ w: 'ADMINwa11et1111111111111111111111111111111' }) }, body: { step: 'preflight-approve', id: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb' }, query: {} }, x);
assert(x.code === 200 && x.body.preflight.ok && !store.get('pode:paused'), 'keeper approval clears the pre-flight pause');
store.set('pode:paused', 'circuit breaker: balance fell');
x = res(); await gov({ method: 'POST', headers: { 'content-type': 'application/json', 'x-pode-session': Sess.makeSession({ w: 'ADMINwa11et1111111111111111111111111111111' }) }, body: { step: 'preflight-check' }, query: {} }, x);
assert(store.get('pode:paused') === 'circuit breaker: balance fell', 'other kinds of pause are left alone');
