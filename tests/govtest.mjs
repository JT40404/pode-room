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
  GOV_EVERY_DAYS: '7', GOV_VOTE_HOURS: '48', GOV_ROUND_PCT: '2', GOV_QUORUM_PCT: '5', GOV_LOCK_DAYS: '90', GOV_CLAIM_DAYS: '7', GOV_LOCK_VENUE: 'jupiter',
  // test-only pool settings (made up; the real ones live in vercel)
  GOV_LEAN_FEE_PCT: '3.3', GOV_LEAN_RANGE_MULT: '6', GOV_LP_FUNDING: 'sol', GOV_LP_FEE_PCT: '2.2', GOV_LP_LOCK: 'time', GOV_LP_LOCK_DAYS: '45', ...extra,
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
  if (cmd === 'LREM') { const l = store.get(a[0]) ?? []; const k = l.filter((x) => x !== a[2]); store.set(a[0], k); return l.length - k.length; }
  if (cmd === 'RENAME') { if (!store.has(a[0])) throw new Error('no such key'); store.set(a[1], store.get(a[0])); store.delete(a[0]); return 'OK'; }
  if (cmd === 'LTRIM') { store.set(a[0], (store.get(a[0]) ?? []).slice(a[1], a[2] + 1)); return 'OK'; }
  if (cmd === 'LRANGE') return (store.get(a[0]) ?? []).slice(a[1], a[2] + 1);
  if (cmd === 'HKEYS') return [...hash(a[0]).keys()];
  if (cmd === 'HLEN') return hash(a[0]).size;
  if (cmd === 'HSET') { const h = hash(a[0]); for (let i = 1; i < a.length; i += 2) h.set(a[i], String(a[i + 1])); return 1; }
  if (cmd === 'HDEL') { const h = hash(a[0]); let n = 0; for (const k of a.slice(1)) n += h.delete(k) ? 1 : 0; return n; }
  if (cmd === 'HSETNX') { const h = hash(a[0]); if (h.has(a[1])) return 0; h.set(a[1], String(a[2])); return 1; }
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
const redis_set_cur = async (r) => run(['SET', 'pode:gov:current', JSON.stringify(r)]);
const G = await import(root + '/api/_gov.js');
const A = await import(root + '/api/_airdrop.js');
const T = await import(root + '/api/_treasury.js');
const Sess = await import(root + '/api/_session.js');
const govApi = (await import(root + '/api/gov.js')).default;
const c = S.conn();
const U = 1000000n;
const mintData = Buffer.alloc(MINT_SIZE);
MintLayout.encode({ mintAuthorityOption: 0, mintAuthority: PublicKey.default, supply: 10n ** 15n, decimals: 6, isInitialized: true, freezeAuthorityOption: 0, freezeAuthority: PublicKey.default }, mintData);
let podeTokens = 100_000_000n * U;
c.getAccountInfo = async (k) => (k.equals(mint) ? { owner: TOKEN_2022_PROGRAM_ID, data: mintData, lamports: 1, executable: false } : null);
c.getAccountInfoAndContext = async (k) => ({ context: { slot: 1 }, value: await c.getAccountInfo(k) });
c.getBalance = async () => 1e9;
c.getTokenAccountBalance = async () => ({ value: { amount: podeTokens.toString(), decimals: 6 } });
c.getLatestBlockhash = async () => ({ blockhash: '11111111111111111111111111111111', lastValidBlockHeight: 1 });

const KP = { a: Keypair.generate(), b: Keypair.generate(), small: Keypair.generate(), late: Keypair.generate(), empty: Keypair.generate() };
const W = Object.fromEntries(Object.entries(KP).map(([k, v]) => [k, v.publicKey]));
const nacl = req('tweetnacl');
const sign = (who, round, choice) => bs58.encode(nacl.sign.detached(new TextEncoder().encode(G.voteMessage(round, W[who].toBase58(), choice)), KP[who].secretKey));
const memos = [];
let memoFail = false;
G.setMemoWriter(async (text) => { if (memoFail) throw new Error('rpc down'); memos.push(text); return `sig${memos.length}`; });
const vote = async (who, choice, t) => { const r = await G.current(); return G.castVote(W[who].toBase58(), choice, t, { signature: sign(who, r, choice) }); };
const pool = PublicKey.findProgramAddressSync([Buffer.from('pool')], PublicKey.default)[0];
const acct = (owner, raw) => { const d = Buffer.alloc(40); owner.toBuffer().copy(d, 0); d.writeBigUInt64LE(raw, 32); return { pubkey: Keypair.generate().publicKey, account: { data: d } }; };
let holdersOnChain = [acct(W.a, 5_000_000n * U), acct(W.b, 15_000_000n * U), acct(W.b, 10_000_000n * U), acct(W.small, 500_000n * U), acct(pool, 100_000_000n * U), acct(pode.publicKey, 100_000_000n * U)];
let gpaArgs = null;
c.getProgramAccounts = async (prog, cfg) => { gpaArgs = { prog, cfg }; return holdersOnChain; };

// --- snapshot
const snap = await G.snapshotHolders();
assert(snap.size === 2 && snap.get(W.a.toBase58()) === 5_000_000n * U && snap.get(W.b.toBase58()) === 25_000_000n * U, 'snapshot: holders >= 1M, multiple token accounts summed per wallet');
assert(!snap.has(W.small.toBase58()) && !snap.has(pool.toBase58()) && !snap.has(pode.publicKey.toBase58()), 'snapshot: below-minimum, pools/vaults and pode himself are left out');
assert(gpaArgs.prog.equals(TOKEN_2022_PROGRAM_ID) && gpaArgs.cfg.filters[0].memcmp.bytes === mint.toBase58(), 'snapshot reads only this mint\'s token accounts (token-2022 aware)');

// --- open
const t0 = Date.UTC(2027, 0, 4, 12);
store.set('pode:gov:hold:seeded', '1');
store.set('pode:gov:anyholder:seeded', '1'); // open-door voting is tested on its own further down // the council is already running (the hold is tested at round 2)
let r = await G.advance(t0);
const round = r.opened;
assert(round && round.status === 'voting' && round.budget === 2_000_000, 'pode opens a round on his own: budget = 2% of his 100M = 2M');
assert(round.holders === 2 && round.totalWeight === 30_000_000 && round.endsAt === t0 + 48 * 3600e3, 'round has a 2-holder snapshot (30M weight) and a 48h vote');
r = await G.advance(t0 + 3600e3);
assert(r.voting === round.id, 'mid-vote: nothing new opens');

// --- vote
const v1 = await vote('a', 'burn', t0 + 1);
const v2 = await vote('b', 'airdrop', t0 + 2);
const v3 = await vote('small', 'burn', t0 + 3);
const v4 = await G.castVote(W.a.toBase58(), 'rug', t0 + 4);
assert(v1.ok && v1.weight === 5_000_000 && v2.ok, 'snapshot holders can vote, weighted by snapshot balance');
assert(!v3.ok && /wasn't holding/.test(v3.reason), 'a wallet below the minimum at snapshot can\'t vote');
assert(!v4.ok, 'only airdrop / burn / lock are valid choices');
// moving tokens after the snapshot: the new wallet still can't vote
holdersOnChain.push(acct(W.late, 20_000_000n * U));
const v5 = await vote('late', 'burn', t0 + 5);
assert(!v5.ok, 'tokens moved into a new wallet after the snapshot add no votes');
const v6 = await vote('b', 'lock', t0 + 6);
assert(v6.ok && v6.changed === 'airdrop', 'a holder can change their vote until close');
// --- the vote is the voter's own: unsigned or someone else's signature is refused
const cur1 = await G.current();
const unsigned = await G.castVote(W.a.toBase58(), 'lock', t0 + 7, {});
const forged = await G.castVote(W.a.toBase58(), 'lock', t0 + 8, { signature: sign('b', cur1, 'lock') });
assert(!unsigned.ok && unsigned.needsSignature && !forged.ok, 'a vote needs that wallet\'s own signature (unsigned or someone else\'s is refused)');
const again = await vote('b', 'lock', t0 + 9);
assert(again.ok && again.same, 'voting the same thing again changes nothing (and writes no extra memo)');
const t = await G.tally(await G.current());
assert(t.totals.lock === 25_000_000n * U && t.totals.burn === 5_000_000n * U && t.voters === 2, 'tally sums snapshot weight per choice');

// --- decide rules
const fakeRound = { totalWeightRaw: (1000n * U).toString(), quorumPct: 5 };
assert(G.decide({ totals: { airdrop: 10n * U, burn: 10n * U, lock: 0n }, voted: 20n * U }, { ...fakeRound, totalWeightRaw: (100n * U).toString() }).why === 'tie', 'a tie does nothing');
assert(G.decide({ totals: { airdrop: 40n * U, burn: 0n, lock: 0n }, voted: 40n * U }, fakeRound).why === 'no quorum', 'below 5% turnout does nothing');
assert(G.decide({ totals: { airdrop: 60n * U, burn: 0n, lock: 0n }, voted: 60n * U }, fakeRound).winner === 'airdrop', 'with quorum the heaviest choice wins');

// --- vote closes late? no: castVote after end is refused
const late = await vote('a', 'lock', round.endsAt + 1);
assert(!late.ok, 'votes after the deadline are refused');

// --- on-chain: open memo + one memo per vote, with the voter's signature
let f = await G.flushMemos(20);
assert(f.written === 4 && /council r1 open\. 2000000 PODE on the table\. 2 wallets can vote, weight 30000000\. snapshot sha256 [0-9a-f]{64}/.test(memos[0]), 'pode signs an on-chain memo when the round opens (budget, voters, snapshot fingerprint)');
const vmemo = memos.find((m) => m.includes(W.b.toBase58()) && m.includes('changed airdrop -> lock'));
assert(vmemo && vmemo.includes(sign('b', cur1, 'lock')) && memos.filter((m) => m.includes('vote:')).length === 3, 'every vote (and vote change) goes on-chain with the voter\'s own signature');
const me = await G.myVote(W.b.toBase58());
assert(me.memo && me.memo.startsWith('sig'), 'the voter can find their vote\'s transaction');
// a failed memo is retried, not lost
memoFail = true;
await vote('a', 'lock', t0 + 10);
f = await G.flushMemos(20);
assert(f.written === 0 && (store.get('pode:gov:memoq') || []).length === 1, 'if solana is down the memo stays queued');
memoFail = false;
f = await G.flushMemos(20);
assert(f.written === 1 && memos.at(-1).includes(`${W.a.toBase58()} changed burn -> lock`), '...and is written on the next try');

// --- close: lock wins (dryrun)
r = await G.advance(round.endsAt + 1000);
const closed = r.closed;
assert(closed?.result?.winner === 'lock' && closed.result.outcome.done && closed.result.outcome.dryrun, 'at the deadline the vote closes and the winner (lock) is carried out (dry run)');
assert(closed.result.outcome.amount === 2_000_000 && closed.result.outcome.escrow && closed.result.outcome.unlockAt === round.endsAt + 1000 + 90 * 86400e3, 'lock: the 2M budget, a Jupiter Lock escrow, unlocking in 90 days');
await G.flushMemos(20);
const closeMemo = memos.at(-1);
assert(/council r1 closed\. airdrop 0 \/ burn 0 \/ lock 30000000 \/ liquidity 0 \/ keep 0 \/ bean back 0 \/ deepen the pool 0 \/ drip 0 \/ bounty 0 from 2 wallets\. winner: lock \(test mode, nothing sent\)\. votes sha256 [0-9a-f]{64}\. snapshot sha256 [0-9a-f]{64}/.test(closeMemo), 'pode signs an on-chain memo with the result, tallies and fingerprints');
// anyone can recompute the fingerprints from the public record
const rec = await G.roundRecord('r1');
const crypto = await import('node:crypto');
const shaOf = (lines) => crypto.createHash('sha256').update(lines.join('\n')).digest('hex');
const snapH = shaOf(rec.snapshot.map((x) => `${x.wallet}:${x.rawWeight}`));
const votesH = shaOf(rec.votes.map((x) => `${x.wallet}:${x.choice}:${x.voterSignature}`));
assert(closeMemo.includes(`votes sha256 ${votesH}`) && closeMemo.includes(`snapshot sha256 ${snapH}`) && memos[0].includes(snapH), 'the published record recomputes to exactly the fingerprints on-chain');
const verified = rec.votes.every((v) => nacl.sign.detached.verify(new TextEncoder().encode(G.voteMessage({ n: 1, id: 'r1' }, v.wallet, v.choice)), bs58.decode(v.voterSignature), new PublicKey(v.wallet).toBytes()));
assert(verified && rec.memos.open && rec.memos.close, 'every vote in the record verifies against its wallet; open/close memo signatures are listed');
const led = await T.ledger(5);
assert(led.some((e) => e.type === 'lock' && e.dryrun && e.amount === 2_000_000) && led.some((e) => e.type === 'gov_result' && e.winner === 'lock'), 'ledger records the result and the (dry-run) lock');

// --- lock instruction shape: pode -> escrow, recipient pode, no cancel / no redirect
const LOCK = req('@meteora-ag/met-lock-sdk');
const lc = new LOCK.LockClient(c, 'confirmed');
const base = Keypair.generate();
const tx = await lc.createVestingEscrowV2({ base: base.publicKey, sender: pode.publicKey, isSenderMultiSig: false, payer: pode.publicKey, tokenMint: mint, vestingStartTime: new (req('bn.js'))(2e9), cliffTime: new (req('bn.js'))(2e9), frequency: new (req('bn.js'))(1), cliffUnlockAmount: new (req('bn.js'))(5), amountPerPeriod: new (req('bn.js'))(0), numberOfPeriod: new (req('bn.js'))(0), recipient: pode.publicKey, updateRecipientMode: 0, cancelMode: 0, tokenProgram: TOKEN_2022_PROGRAM_ID });
const lockIx = tx.instructions.find((i) => i.programId.equals(LOCK.LOCK_PROGRAM_ID));
assert(lockIx && lockIx.keys.some((k) => k.pubkey.equals(base.publicKey) && k.isSigner), 'lock tx goes to the Jupiter Lock program and needs the one-time escrow key to sign');

// --- next round only after 7 days
r = await G.advance(round.endsAt + 2000);
assert(r.next === t0 + 7 * 86400e3, 'next round waits until 7 days after the last one opened');

// --- round 2: burn wins
podeTokens = 50_000_000n * U;
// --- the hold: the first time it runs, the council puts itself on hold with the christmas reminder
store.delete('pode:gov:hold:seeded');
r = await G.advance(t0 + 7 * 86400e3);
assert(r.held && /christmas/.test(r.hold.note) && !(await G.current()).status.startsWith('voting'), 'held: round 2 does not open on its own, and the reminder about the christmas unlock is kept');
r = await G.advance(t0 + 9 * 86400e3);
assert(r.held, 'still held days later, until the keeper starts it');
const pubHeld = await G.publicGov();
assert(pubHeld.held === true && pubHeld.nextOpen === null, 'the room says the next round is on hold (no date), without showing the note');
let rh = { setHeader() {}, status(c) { rh.code = c; return rh; }, json(j) { rh.out = j; return rh; } };
await govApi({ method: 'POST', headers: { 'x-forwarded-for': '1.1.1.2', 'x-pode-session': Sess.makeSession({ w: W.a.toBase58() }) }, body: { step: 'round-start' } }, rh);
assert(rh.code === 403, 'only the keeper can start a held round');
r = await G.startNow(t0 + 7 * 86400e3);
const r2 = r.opened;
assert(r2 && !(await G.getHold()), 'keeper presses start: the hold lifts and round 2 opens right away');
assert(r2 && r2.budget === 1_000_000 && r2.holders === 3, 'round 2 opens on schedule: 2% of 50M = 1M; new holder now in the snapshot');
await vote('late', 'burn');
r = await G.advance(r2.endsAt);
assert(r.closed.result.winner === 'burn' && r.closed.result.outcome.type === 'burn' && r.closed.result.outcome.amount === 1_000_000, 'burn wins -> pode burns the round budget (dry run)');

// --- round 3: airdrop wins -> airdrop round opens for 7 days
r = await G.advance(t0 + 14 * 86400e3);
const r3 = r.opened;
await vote('b', 'airdrop');
r = await G.advance(r3.endsAt);
const ad = await A.getRound();
assert(r.closed.result.winner === 'airdrop' && ad?.id === `council-${r3.n}` && ad.budget === 1_000_000 && ad.end === r3.endsAt + 7 * 86400e3, 'airdrop wins -> an airdrop round with that budget opens for 7 days of claims');

// --- round 4: nobody votes -> nothing happens
r = await G.advance(t0 + 21 * 86400e3);
r = await G.advance(r.opened.endsAt);
assert(r.closed.result.winner === null && r.closed.result.why === 'no quorum' && !r.closed.result.outcome.done, 'nobody votes -> no quorum, tokens stay put');

// --- the wallet is the hard cap
podeTokens = 300_000n * U;
const capped = await G.carryOut({ n: 99, budgetRaw: (1_000_000n * U).toString(), lockDays: 90, claimDays: 7 }, 'burn');
assert(capped.amount === 300_000, 'never spends more than the wallet holds, whatever the round budget says');

// --- spending switched off -> result recorded, nothing sent
T.POLICY.mode = 'off';
const offOut = await G.carryOut({ n: 100, budgetRaw: '1', lockDays: 90, claimDays: 7 }, 'burn');
assert(!offOut.done && /switched off/.test(offOut.why), 'with spending off, a winning vote sends nothing');
T.POLICY.mode = 'dryrun';

// --- one caller at a time
store.set('pode:gov:busy', '1');
r = await G.advance(t0 + 99 * 86400e3);
assert(r.busy, 'a second simultaneous call does nothing (no double burns/locks)');
store.delete('pode:gov:busy');

// --- API: voting needs a connected wallet
const res = () => { const x = { setHeader() {}, status(c) { x.code = c; return x; }, json(j) { x.out = j; return x; } }; return x; };
let rr = res(); await govApi({ method: 'POST', headers: { 'x-forwarded-for': '1.1.1.1' }, body: { step: 'vote', choice: 'burn' } }, rr);
assert(rr.code === 401 && rr.out.needsConnect, 'API: voting without a connected wallet is refused');
r = await G.advance(t0 + 28 * 86400e3);
const cur5 = await G.current();
rr = res(); await govApi({ method: 'POST', headers: { 'x-forwarded-for': '1.1.1.1', 'x-pode-session': Sess.makeSession({ w: W.a.toBase58() }) }, body: { step: 'vote', choice: 'lock', signature: sign('a', cur5, 'lock') } }, rr);
assert(rr.code === 200 && rr.out.ok && rr.out.choice === 'lock', 'API: a connected holder can vote');

// --- open-door test round: any holder, any amount, any holding time
{
  const balances = { [W.small.toBase58()]: 500_000n * U, [W.empty.toBase58()]: 0n };
  c.getParsedTokenAccountsByOwner = async (owner) => ({ value: [{ account: { data: { parsed: { info: { tokenAmount: { amount: String(balances[owner.toBase58()] ?? 0n) } } } } } }] });
  const cur = await G.current();
  let v = await vote('small', 'airdrop', t0 + 28 * 86400e3 + 10);
  assert(!v.ok, 'normally a wallet below the minimum at snapshot time cannot vote');
  store.delete('pode:gov:anyholder:seeded');
  assert(await G.anyHolder(cur), 'the round voting when this shipped is switched to open door, once, automatically');
  const me = await G.myVote(W.small.toBase58());
  assert(me.eligible && me.weightAtVote && me.openDoor, 'open door: a small holder is told they can vote, weight set when they vote');
  v = await vote('small', 'airdrop', t0 + 28 * 86400e3 + 20);
  assert(v.ok && v.weight === 500_000, 'open door: 500k PODE (below the 1M minimum, held for no time) votes with its balance as weight');
  balances[W.small.toBase58()] = 90_000_000n * U;
  v = await vote('small', 'burn', t0 + 28 * 86400e3 + 30);
  assert(v.ok && v.weight === 500_000, 'weight is fixed at the first vote: buying more after voting changes nothing');
  v = await vote('empty', 'burn', t0 + 28 * 86400e3 + 40);
  assert(!v.ok && /any PODE/.test(v.reason), 'open door still needs some PODE in the wallet');
  const t = await G.tally(cur);
  assert(t.voters === 2 && t.totals.burn === 500_000n * U, 'the tally counts the open-door vote at its fixed weight');
  const rec = await G.roundRecord(cur.id);
  assert(rec.lateWeights.length === 1 && rec.lateWeights[0].rawWeight === String(500_000n * U) && rec.snapshot.every((x) => x.wallet !== W.small.toBase58()), 'the record lists open-door weights separately; the snapshot is untouched');
  // moving PODE to a second wallet mid-round doesn't let it vote twice: at close each voter counts
  // for the smaller of their fixed weight and what they hold right then
  {
    const twin = Keypair.generate().publicKey.toBase58();
    balances[twin] = 0n;
    const before = await G.tally(cur);
    // small (500k fixed) "sends" everything to twin, who votes with it too
    balances[twin] = 90_000_000n * U; balances[W.small.toBase58()] = 0n;
    store.get(`pode:gov:late:${cur.id}`).set(twin, String(90_000_000n * U));
    const vv = store.get(`pode:gov:votes:${cur.id}`); vv.set(twin, 'burn');
    const live = await G.tally(cur);
    assert(live.totals.burn === before.totals.burn + 90_000_000n * U, 'while voting, the live tally still shows fixed weights');
    let threw = false;
    try { await G.closeWeights(cur, { balance: async () => { throw new Error('rpc down'); } }); } catch { threw = true; }
    assert(threw && !(await G.tally(cur)).balanceChecked, 'if balances can\'t be read, closing waits instead of guessing');
    const cw = await G.closeWeights(cur, { balance: async (w) => balances[w] ?? 0n });
    const fin = await G.tally(cur);
    assert(cw.done && fin.totals.burn === before.totals.burn - 500_000n * U + 90_000_000n * U, 'at close the emptied wallet counts 0 and the tokens count once, in the wallet holding them');
    const snapW = [...(store.get(`pode:gov:snap:${cur.id}`) || new Map()).keys()][0];
    if (snapW) assert(BigInt((await G.roundRecord(cur.id)).closeWeights.find((x) => x.wallet === snapW)?.rawWeight ?? 0) <= BigInt(store.get(`pode:gov:snap:${cur.id}`).get(snapW)), 'snapshot voters are capped by their balance at close too');
    assert((await G.roundRecord(cur.id)).closeWeights.length === vv.size, 'the public record lists every voter\'s weight at close');
    // undo for the rest of the test
    vv.delete(twin); store.get(`pode:gov:late:${cur.id}`).delete(twin); store.delete(`pode:gov:final:${cur.id}`); store.delete(`pode:gov:final:${cur.id}:done`);
    balances[W.small.toBase58()] = 90_000_000n * U;
  }
  const off = await G.setAnyHolder(false);
  balances[W.empty.toBase58()] = 3_000_000n * U;
  v = await vote('empty', 'burn', t0 + 28 * 86400e3 + 50);
  assert(off.ok && !v.ok, 'with the door closed again, wallets outside the snapshot are refused');
}


// --- lean locks: from round 2 on, a lock is planned for Lean AMM and signed by the keeper
{
  podeTokens = 100_000_000n * U;
  const lr = { id: 'r42', n: 42, budgetRaw: (2_000_000n * U).toString(), lockDays: 90, claimDays: 7, lockVenue: 'lean' };
  const tNow = Date.UTC(2027, 0, 2);
  const out = await G.carryOut(lr, 'lock', tNow);
  assert(out.done && out.venue === 'lean' && out.pending && out.amount === 2_000_000 && out.unlockAt === tNow + 90 * 86400e3, 'a lean lock win writes a plan for the keeper: 2M PODE, unlocking in 90 days');
  const plans = await G.leanLocks();
  assert(plans[0]?.status === 'awaiting keeper' && plans[0].program === G.LEAN_V2_PROGRAM && /PODE only/.test(plans[0].funding), 'the plan names Lean AMM v2, PODE only, and waits on the keeper');
  const steps = G.leanLockSteps(plans[0]);
  assert(steps.some((x) => /2,000,000 PODE/.test(x)) && steps.some((x) => /time lock/.test(x) && /no permanent lock/.test(x)), 'the keeper steps spell out the amount and a time lock (never permanent)');
  const desk = await G.leanLockDesk();
  assert(desk?.id === 'leanlock' && /1 waiting/.test(desk.title) && desk.blocks.some((b) => b.t === 'form' && b.action === 'verify'), 'the keeper desk shows the waiting lock with a form to check it');
  // a fake confirmed transaction, as the RPC would return it
  const pk = pode.publicKey.toBase58();
  const fakeTx = ({ signer = pk, program = G.LEAN_V2_PROGRAM, movedRaw = 2_000_000n * U, err = null } = {}) => ({
    blockTime: Math.floor(tNow / 1000) + 600,
    meta: {
      err,
      preTokenBalances: [{ mint: mint.toBase58(), owner: pk, uiTokenAmount: { amount: (100_000_000n * U).toString() } }],
      postTokenBalances: [{ mint: mint.toBase58(), owner: pk, uiTokenAmount: { amount: (100_000_000n * U - movedRaw).toString() } }],
      innerInstructions: [],
    },
    transaction: { message: { accountKeys: [{ pubkey: { toBase58: () => signer }, signer: true }], instructions: [{ programId: { toBase58: () => program } }] } },
  });
  const sigA = '5'.repeat(88);
  const chk = async (sig, tx) => G.verifyLeanLock('r42', sig, { getTx: async () => tx });
  let v = await chk(sigA, fakeTx({ signer: Keypair.generate().publicKey.toBase58() }));
  assert(!v.ok && /didn't sign/.test(v.reason), 'a transaction pode\'s wallet didn\'t sign is rejected');
  v = await chk(sigA, fakeTx({ program: Keypair.generate().publicKey.toBase58() }));
  assert(!v.ok && /Lean AMM v2/.test(v.reason), 'a transaction that never calls Lean AMM v2 is rejected');
  v = await chk(sigA, fakeTx({ movedRaw: 500_000n * U }));
  assert(!v.ok && /500,000/.test(v.reason), 'the wrong amount is rejected (it says how much actually moved)');
  v = await chk(sigA, fakeTx({ err: { InstructionError: [0, 'x'] } }));
  assert(!v.ok && /failed/.test(v.reason), 'a failed transaction is rejected');
  v = await chk('not-a-sig', fakeTx());
  assert(!v.ok, 'junk signatures are rejected');
  v = await chk(sigA, fakeTx());
  assert(v.ok && v.lock.status === 'locked' && v.lock.signature === sigA, 'the right transaction is checked on-chain and recorded as locked');
  assert((await G.leanLocks())[0].status === 'locked' && !/waiting on you/.test((await G.leanLockDesk()).title), 'once recorded, nothing is waiting on the keeper');
  v = await chk(sigA, fakeTx());
  assert(v.ok && v.already, 'checking it again is harmless');
  await G.carryOut({ ...lr, id: 'r43', n: 43 }, 'lock', tNow);
  v = await G.verifyLeanLock('r43', sigA, { getTx: async () => fakeTx() });
  assert(!v.ok && /another council action/.test(v.reason), 'one transaction can\'t be used for two locks');
  const old = await G.carryOut({ ...lr, id: 'r44', n: 44, lockVenue: undefined }, 'lock', tNow);
  assert(old.done && old.venue !== 'lean' && old.escrow, 'rounds opened before the switch (no venue) still lock in Jupiter Lock');
  // the API: keeper only
  const res2 = () => { const x = { setHeader() {}, status(c) { x.code = c; return x; }, json(j) { x.out = j; return x; } }; return x; };
  let rr2 = res2(); await govApi({ method: 'POST', headers: { 'x-real-ip': '2.2.2.2' }, body: { step: 'desk', desk: 'leanlock', action: 'verify', fields: { round: 'r43', signature: sigA } } }, rr2);
  assert(rr2.code === 403, 'API: only the keeper can record a lean lock');
  // adding liquidity to a round that's already voting
  {
    const cur = await G.current();
    if (cur?.status === 'voting') {
      const before = cur.choices;
      await redis_set_cur({ ...cur, choices: undefined });
      G.GOV.lpToOpenRound = true;
      await G.advance(cur.openedAt + 1000);
      const after = await G.current();
      assert(G.choicesOf(after).join() === G.ballot().join() && after.optionsAddedAt && after.lockVenue === G.GOV.lockVenue, 'an open round can take the whole ballot (and the current lock venue), on the record');
      await G.advance(cur.openedAt + 2000);
      assert(G.choicesOf(await G.current()).filter((x) => x === 'lp').length === 1 && G.choicesOf(await G.current()).length === G.ballot().length, 'each option is only added once');
      G.GOV.lpToOpenRound = false;
      await redis_set_cur({ ...(await G.current()), choices: before });
    }
  }
  // keeper reset of a test round: votes cleared, same close time, any holder can vote
  {
    const cur = await G.current();
    if (cur?.status === 'voting') {
      run(['HSET', `pode:gov:votes:${cur.id}`, 'someWallet', 'burn']);
      G.GOV.resetVotes = cur.id;
      await G.advance(cur.openedAt + 3000);
      const after = await G.current();
      const t0v = await G.tally(after);
      assert(t0v.voters === 0 && after.endsAt === cur.endsAt && after.votesResetAt && await G.anyHolder(after), 'reset clears every vote, keeps the closing time, and opens the vote to any holder');
      run(['HSET', `pode:gov:votes:${cur.id}`, 'someWallet', 'burn']);
      await G.advance(cur.openedAt + 4000);
      assert((await G.tally(await G.current())).voters === 1, 'the reset only happens once (new votes after it stay)');
      G.GOV.resetVotes = '';
      run(['DEL', `pode:gov:votes:${cur.id}`]);
    }
  }
  // liquidity: a new option from round 2
  const lpOut = await G.carryOut({ ...lr, id: 'r45', n: 45 }, 'lp', tNow);
  const lpPlan = (await G.leanLocks()).find((x) => x.round === 'r45');
  assert(lpOut.done && lpOut.type === 'lp' && lpOut.pending && lpPlan?.kind === 'lp' && lpPlan.unlockAt === tNow + 45 * 86400e3 && /time lock/.test(lpPlan.lock) && lpPlan.range.full && lpPlan.feePct === 2.2, 'liquidity wins -> a keeper plan built from the keeper\'s settings (here: PODE + SOL, full range, 45-day lock)');
  assert(G.leanLockSteps(lpPlan).some((x) => /2,000,000 PODE/.test(x)) && /add 2,000,000 PODE as liquidity/.test(JSON.stringify((await G.leanLockDesk()).blocks)), 'the keeper desk shows the liquidity plan');
  const lpTx = { ...fakeTx(), meta: { ...fakeTx().meta } };
  v = await G.verifyLeanLock('r45', '6'.repeat(88), { getTx: async () => lpTx });
  assert(v.ok && v.lock.status === 'done' && v.lock.kind === 'lp', 'the signed liquidity transaction is checked on-chain and recorded');
  assert(G.choicesOf({}).join() === 'airdrop,burn,lock' && G.choicesOf({ choices: G.CHOICES }).includes('lp'), 'old rounds keep three options; new rounds get liquidity too');
  // with a setting missing, the vote is recorded but no plan is written until the keeper sets it
  const keep = G.LEAN_SET.lp.feePct; G.LEAN_SET.lp.feePct = null;
  const miss = await G.carryOut({ ...lr, id: 'r46', n: 46 }, 'lp', tNow);
  const held = (await G.leanLocks()).find((x) => x.round === 'r46');
  assert(!miss.done && held?.status === 'needs settings' && held.missing.includes('GOV_LP_FEE_PCT'), 'a missing keeper setting holds the plan and names what to set');
  assert(/GOV_LP_FEE_PCT/.test(JSON.stringify((await G.leanLockDesk()).blocks)), 'the keeper desk says which setting is missing');
  assert(!(await G.leanLockAct('replan', { round: 'r46' })).ok, 'it won\'t write the plan while the setting is still missing');
  G.LEAN_SET.lp.feePct = keep;
  const rp = await G.leanLockAct('replan', { round: 'r46' });
  assert(rp.ok && (await G.leanLocks()).find((x) => x.round === 'r46')?.status === 'awaiting keeper', 'once set, one button writes the plan');
  const pc = G.publicConfig();
  assert(pc.lockVenue && pc.lp === true && !('leanFeePct' in pc) && !('leanRangeMult' in pc) && !JSON.stringify(pc).includes('rangeMult') && !JSON.stringify(pc).includes('funding'), 'the public feed says where locks go, not the lock\'s fee or range');
}


// --- the newer options: keep, bean back, deepen the pool, drip (bounty is in boardtest)
{
  podeTokens = 100_000_000n * U;
  const tNow2 = Date.UTC(2027, 1, 1);
  const base = { budgetRaw: (2_000_000n * U).toString(), lockDays: 90, claimDays: 7 };
  // keep: nothing moves, the budget rolls into the next round
  run(['DEL', 'pode:gov:carry']);
  const kept = await G.carryOut({ ...base, id: 'r60', n: 60 }, 'keep', tNow2);
  assert(kept.done && kept.type === 'keep' && kept.amount === 2_000_000 && store.get('pode:gov:carry') === String(2_000_000n * U), 'keep: nothing moves and 2M PODE waits for the next round');
  const savedTokens = podeTokens;
  const opened = await G.openRound(tNow2 + 1000, { snapshot: async () => new Map([[W.a.toBase58(), 5_000_000n * U]]) });
  // the wallet is 100M: 2% = 2M, plus 2M carried = 4M (well under a quarter of the wallet)
  assert(opened.opened?.budget === 4_000_000 && opened.opened.carriedIn === 2_000_000 && !store.get('pode:gov:carry') || store.get('pode:gov:carry') === '0', 'the next round opens with the carried PODE added to its budget');
  run(['INCRBY', 'pode:gov:carry', (60_000_000n * U).toString()]);
  const capped2 = await G.openRound(tNow2 + 2000, { snapshot: async () => new Map([[W.a.toBase58(), 5_000_000n * U]]) });
  assert(capped2.opened?.budget === 25_000_000 && BigInt(store.get('pode:gov:carry')) === (60_000_000n - 23_000_000n) * U, 'carry never lifts a budget past a quarter of the wallet; the rest keeps waiting');
  run(['DEL', 'pode:gov:carry']); podeTokens = savedTokens;
  run(['SET', 'pode:gov:current', JSON.stringify({ ...(await G.current()), status: 'closed' })]);

  // bean back: split by what each wallet fed since the last close
  G.MORE_SET.beanbackMax = 40; // made-up test setting
  await G.recordFeed({ from: W.a.toBase58(), kind: 'token', amountRaw: (300_000n * U).toString() });
  await G.recordFeed({ from: W.b.toBase58(), kind: 'token', amountRaw: (100_000n * U).toString() });
  await G.recordFeed({ from: W.small.toBase58(), kind: 'sol', amountRaw: String(1_000_000_000) }); // 1 SOL
  run(['RENAME', 'pode:gov:fed:tok', 'pode:gov:fed:tok:r61']); run(['RENAME', 'pode:gov:fed:sol', 'pode:gov:fed:sol:r61']);
  const fl = await G.feeders('r61', { solPerPode: 0.00001, decimals: 6 }); // 1 SOL = 100,000 PODE
  assert(fl.length === 3 && fl[0][0] === W.a.toBase58() && fl.find(([w]) => w === W.small.toBase58())[1] === 100_000n * U, 'feeders: token feeds as-is, SOL feeds counted at the PODE/SOL price, biggest first');
  const split = G.prorata(2_000_000n * U, fl);
  assert(split.reduce((a, [, v]) => a + v, 0n) === 2_000_000n * U && split[0][1] === 1_200_000n * U, 'bean back splits the whole budget by share fed (300k of 500k fed -> 1.2M of 2M)');
  run(['RENAME', 'pode:gov:fed:tok:r61', 'pode:gov:fed:tok:r62']); run(['RENAME', 'pode:gov:fed:sol:r61', 'pode:gov:fed:sol:r62']);
  const bb = await G.carryOut({ ...base, id: 'r62', n: 62 }, 'beanback', tNow2);
  const q = store.get('pode:gov:payq') || [];
  assert(bb.done && bb.wallets >= 2 && q.length === bb.wallets && JSON.parse(q[0]).why === 'bean back', 'bean back queues one payout per feeder');
  run(['DEL', 'pode:gov:carry']);
  await G.flushPayouts(10);
  // in this fake chain no wallet has a PODE token account, so every payout rolls over instead of failing
  assert(!(store.get('pode:gov:payq') || []).length && BigInt(store.get('pode:gov:carry')) === 2_000_000n * U, 'the payout queue empties; anything that can\'t be paid (no PODE account) rolls into the next round');
  run(['DEL', 'pode:gov:carry']);
  const nobody = await G.carryOut({ ...base, id: 'r63', n: 63 }, 'beanback', tNow2);
  assert(nobody.done && nobody.wallets === 0 && BigInt(store.get('pode:gov:carry')) === 2_000_000n * U, 'bean back with no feeders rolls the budget into the next round');
  run(['DEL', 'pode:gov:carry']);

  // drip: an airdrop round whose claims pay out daily
  G.MORE_SET.dripDays = 21; // made-up test setting
  const dr = await G.carryOut({ ...base, id: 'r64', n: 64 }, 'drip', tNow2);
  const adr = await A.getRound();
  assert(dr.done && dr.type === 'drip' && adr?.dripDays === 21 && adr.id === 'council-64', 'drip opens an airdrop round whose claims pay out daily');
  const V = await import(root + '/api/_vest.js');
  const sc = V.dripSchedule(1_000_000n * U + 7n, 30);
  assert(sc.perPeriod * 30n + sc.upfront === 1_000_000n * U + 7n && sc.upfront < 30n, 'a drip pays equal daily slices; only the rounding dust comes up front');
  // a setting missing: the budget rolls over instead of guessing
  G.MORE_SET.dripDays = null;
  const miss2 = await G.carryOut({ ...base, id: 'r65', n: 65 }, 'drip', tNow2);
  assert(!miss2.done && /GOV_DRIP_DAYS/.test(miss2.why) && BigInt(store.get('pode:gov:carry')) === 2_000_000n * U, 'with a setting missing, nothing guesses: the budget rolls into the next round');
  G.MORE_SET.dripDays = 21; run(['DEL', 'pode:gov:carry']);

  // deepen the pool: a keeper plan for PODE's main pool on PumpSwap, checked on-chain
  const mp = await G.carryOut({ ...base, id: 'r66', n: 66 }, 'mainpool', tNow2);
  const mplan = (await G.leanLocks()).find((x) => x.round === 'r66');
  assert(mp.done && mp.pending && mplan?.program === G.PUMP_AMM_PROGRAM && G.leanLockSteps(mplan).some((x) => /PumpSwap/.test(x)), 'deepen the pool writes a keeper plan for PODE\'s main pool');
  const pk2 = pode.publicKey.toBase58();
  const mtx = (program) => ({ blockTime: 1, meta: { err: null, preTokenBalances: [{ mint: mint.toBase58(), owner: pk2, uiTokenAmount: { amount: (100_000_000n * U).toString() } }], postTokenBalances: [{ mint: mint.toBase58(), owner: pk2, uiTokenAmount: { amount: (98_000_000n * U).toString() } }], innerInstructions: [] }, transaction: { message: { accountKeys: [{ pubkey: { toBase58: () => pk2 }, signer: true }], instructions: [{ programId: { toBase58: () => program } }] } } });
  let mv = await G.verifyLeanLock('r66', '7'.repeat(88), { getTx: async () => mtx(G.LEAN_V2_PROGRAM) });
  assert(!mv.ok && /PumpSwap/.test(mv.reason), 'a main-pool plan only accepts a PumpSwap transaction');
  mv = await G.verifyLeanLock('r66', '8'.repeat(88), { getTx: async () => mtx(G.PUMP_AMM_PROGRAM) });
  assert(mv.ok && mv.lock.status === 'done', 'the right PumpSwap deposit is checked on-chain and recorded');

  // the ballot and the public feed
  assert(G.ballot().length === 9 && G.ballot().includes('bounty'), 'new rounds offer all nine options');
  const pc2 = G.publicConfig();
  assert(pc2.ballot?.length === 9 && !JSON.stringify(pc2).match(/dripDays|bountyDays|bountySplit|beanbackMax/), 'the public feed lists the ballot but none of the keeper settings');
}

// --- airdrop sizing: holding-amount bands on the lowest balance
process.env.AIRDROP_MODE = 'tiers';
const A2 = await import(root + '/api/_airdrop.js?tiers');
const sz = (minBal) => A2.computeAmount(minBal, 60, 0, 0.0001, 60000);
const one = sz(2_000_000), mid = sz(6_000_000), big = sz(25_000_000);
assert(one.band.mult === 1 && mid.band.mult === 1.5 && big.band.mult === 2, 'size bands: 1M+ = 1x, 5M+ = 1.5x, 20M+ = 2x');
assert(mid.usd === one.usd * 1.5 && big.usd === one.usd * 2, 'band multiplies the market-cap tier $ (x hold-time boost)');
