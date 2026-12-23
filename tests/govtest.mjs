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
  PODE_SPEND_MODE: mode, PODE_KEEP_PCT_SUPPLY: '1', AIRDROP_MODE: 'percent', AIRDROP_MIN_HOLD: '1000000', GOV_ENABLED: 'on',
  GOV_EVERY_DAYS: '7', GOV_VOTE_HOURS: '48', GOV_ROUND_PCT: '2', GOV_POT: 'pct', GOV_SIGNED_VOTES: 'on', GOV_QUORUM_PCT: '5', GOV_LOCK_DAYS: '90', GOV_CLAIM_DAYS: '7', GOV_LOCK_VENUE: 'jupiter',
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
  if (cmd === 'LSET') { const l = store.get(a[0]) ?? []; l[a[1]] = a[2]; store.set(a[0], l); return 'OK'; }
  if (cmd === 'ZADD') { if (!(store.get(a[0]) instanceof Map)) store.set(a[0], new Map()); store.get(a[0]).set(a[2], Number(a[1])); return 1; }
  if (cmd === 'ZREVRANGE') { const z = store.get(a[0]); if (!(z instanceof Map)) return []; return [...z.entries()].sort((x, y) => y[1] - x[1]).map(([k]) => k).slice(Number(a[1]), Number(a[2]) + 1); }
  if (cmd === 'SADD') { if (!(store.get(a[0]) instanceof Set)) store.set(a[0], new Set()); const st = store.get(a[0]); const n0 = st.size; a.slice(1).forEach((x) => st.add(String(x))); return st.size - n0; }
  if (cmd === 'SCARD') return store.get(a[0]) instanceof Set ? store.get(a[0]).size : 0;
  if (cmd === 'SREM') { const st = store.get(a[0]); let n = 0; if (st instanceof Set) a.slice(1).forEach((x) => { if (st.delete(String(x))) n++; }); return n; }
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
const sign = (who, round, choice, amount = null) => bs58.encode(nacl.sign.detached(new TextEncoder().encode(G.voteMessage(round, W[who].toBase58(), choice, amount)), KP[who].secretKey));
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
{
  // the site poll: all non-holders together count for 1/3 as much as all holders (75/25), never toward quorum
  const fr = { ...fakeRound, choices: ['airdrop', 'burn', 'lock'] };
  const t = { totals: { airdrop: 60n * U, burn: 40n * U, lock: 0n }, voted: 100n * U };
  const poll = { voters: 10, counts: { burn: 10 } };
  const b = G.blended(t, poll, ['airdrop', 'burn', 'lock'], 0.25);
  assert(b.airdrop === 45 && b.burn === 55, `holders 60/40 for airdrop, poll all burn: 75/25 blend gives burn 55% (${JSON.stringify(b)})`);
  assert(G.decide(t, fr, poll).winner === 'burn' && G.decide(t, fr).winner === 'airdrop', 'the poll can tip a close vote, and without it holders decide alone');
  const big = { totals: { airdrop: 90n * U, burn: 10n * U, lock: 0n }, voted: 100n * U };
  assert(G.decide(big, fr, { voters: 100000, counts: { burn: 100000 } }).winner === 'airdrop', 'any number of poll votes can only ever be 25%: a clear holder majority still wins');
  assert(G.decide({ totals: { airdrop: 1n, burn: 0n, lock: 0n }, voted: 1n }, fr, { voters: 500, counts: { burn: 500 } }).why === 'no quorum', 'poll votes never count toward quorum');
}

// --- vote closes late? no: castVote after end is refused
const late = await vote('a', 'lock', round.endsAt + 1);
assert(!late.ok, 'votes after the deadline are refused');

// --- on-chain: open memo + one memo per vote, with the voter's signature
let f = await G.flushMemos(20);
assert(f.written === 4 && /council r1 open\. 2000000 pode on the table\. 2 wallets can vote, weight 30000000\. snapshot sha256 [0-9a-f]{64}/.test(memos[0]), 'pode signs an on-chain memo when the round opens (budget, voters, snapshot fingerprint)');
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
assert(/council r1 closed\. airdrop 0 \/ burn 0 \/ lock 30000000 \/ liquidity 0 \/ keep 0 \/ bean back 0 \/ deepen the pool 0 \/ airdrop \/ drip 0 \/ bounty 0 \/ buyback & burn 0 \/ buyback & keep 0 \/ pode's pick 0 from 2 wallets\. winner: lock \(test mode, nothing sent\)\. votes sha256 [0-9a-f]{64}\. snapshot sha256 [0-9a-f]{64}/.test(closeMemo), 'pode signs an on-chain memo with the result, tallies and fingerprints');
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
await govApi({ method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '1.1.1.2', 'x-pode-session': Sess.makeSession({ w: W.a.toBase58() }) }, body: { step: 'round-start' } }, rh);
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
// --- the amount follows what pode holds when the round closes, and he always keeps 1% of supply (supply 1B here: 10M)
podeTokens = 10_300_000n * U;
const capped = await G.carryOut({ n: 99, budgetRaw: (1_000_000n * U).toString(), lockDays: 90, claimDays: 7 }, 'burn');
assert(capped.amount === 206_000, 'the amount is 2% of what pode holds at close (10.3M -> 206k), not the figure stored at open');
podeTokens = 10_100_000n * U;
const floored = await G.carryOut({ n: 98, budgetRaw: (1_000_000n * U).toString(), lockDays: 90, claimDays: 7 }, 'burn');
assert(floored.amount === 100_000, 'near the floor the amount is cut so pode keeps 10M (1% of supply)');
podeTokens = 9_000_000n * U;
const none = await G.carryOut({ n: 97, budgetRaw: (1_000_000n * U).toString(), lockDays: 90, claimDays: 7 }, 'burn');
assert(!none.done && /floor/.test(none.why), 'under the floor: nothing moves');
podeTokens = 10_300_000n * U;
const asked = await G.carryOut({ n: 96, budgetRaw: '0', lockDays: 90, claimDays: 7, amountVoted: 50_000 }, 'burn');
assert(asked.amount === 50_000, 'the voters asked for 50k: 50k is burned, not the whole pot');
const tooMuch = await G.carryOut({ n: 95, budgetRaw: '0', lockDays: 90, claimDays: 7, amountVoted: 5_000_000 }, 'burn');
assert(tooMuch.amount === 206_000, 'asking for more than the pot: capped at the pot');
const pick = await G.carryOut({ n: 94, budgetRaw: '0', lockDays: 90, claimDays: 7, sizePct: 25 }, 'burn');
assert(pick.amount === 51_500, "pode's pick at trust level 1: 25% of the pot (206k -> 51.5k)");
{
  // pode's pick reads his sealed call; the size comes from his scored record, never from the model
  const r = { id: 'r93', n: 93, choices: G.ballot() };
  assert((await G.podePick(r)).call === null, 'no sealed call: nothing to carry out');
  store.set('pode:app:call:r93', JSON.stringify({ round: 'r93', hash: 'h', sealed: JSON.stringify({ call: 'burn' }) }));
  const pk = await G.podePick(r);
  assert(pk.call === 'burn' && pk.level === 0 && pk.pct === 10, 'his sealed call, at the new-apprentice size (10%)');
  store.set('pode:app:call:r93', JSON.stringify({ round: 'r93', hash: 'h', sealed: JSON.stringify({ call: 'rug' }) }));
  assert((await G.podePick(r)).call === null, 'a sealed call that isn\'t on the ballot is never carried out');
  store.delete('pode:app:call:r93');
}
// --- the above-the-floor pot: pode keeps 1% of supply (10M here) and everything above it is voted on
{
  const was = G.GOV.pot;
  G.GOV.pot = 'abovefloor';
  const sup = 1_000_000_000n * U;
  const b1 = G.budgetFrom(null, { tokenRaw: 24_000_000n * U, supplyRaw: sup }, 6);
  assert(b1 === 14_000_000n * U, 'above-the-floor pot: 24M held, 10M kept, 14M up for the vote');
  assert(G.budgetFrom({ carriedIn: 5_000_000 }, { tokenRaw: 24_000_000n * U, supplyRaw: sup }, 6) === 14_000_000n * U, 'nothing carried on top: the pot already holds everything above the floor');
  assert(G.budgetFrom(null, { tokenRaw: 9_000_000n * U, supplyRaw: sup }, 6) === 0n, 'at or under the floor: the pot is empty');
  G.GOV.potPct = 50;
  assert(G.budgetFrom(null, { tokenRaw: 24_000_000n * U, supplyRaw: sup }, 6) === 7_000_000n * U, 'GOV_POT_PCT 50: half of what is above the floor');
  G.GOV.potPct = 100; G.GOV.pot = was;
}
podeTokens = 10_300_000n * U;
{
  const T = await import(root + '/api/_treasury.js');
  podeTokens = 10_050_000n * U;
  const d = await T.execute('burn', [], { amount: 100_000, reason: 'test' });
  assert(d.dryrun && /floor/.test(d.floor || ''), 'any spend that would go under the floor is flagged (dry run) / refused (live, keeper)');
  const ok2 = await T.execute('burn', [], { amount: 40_000, reason: 'test' });
  assert(ok2.dryrun && !ok2.floor, 'a spend that leaves pode above his floor goes through');
  podeTokens = 10_300_000n * U;
}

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
let rr = res(); await govApi({ method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '1.1.1.1' }, body: { step: 'vote', choice: 'burn' } }, rr);
assert(rr.code === 401 && rr.out.needsConnect, 'API: voting without a connected wallet is refused');
r = await G.advance(t0 + 28 * 86400e3);
const cur5 = await G.current();
rr = res(); await govApi({ method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '1.1.1.1', 'x-pode-session': Sess.makeSession({ w: W.a.toBase58() }) }, body: { step: 'vote', choice: 'lock', signature: sign('a', cur5, 'lock') } }, rr);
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
  assert(v.ok && v.weight === 500_000, 'open door: 500k pode (below the 1M minimum, held for no time) votes with its balance as weight');
  balances[W.small.toBase58()] = 90_000_000n * U;
  v = await vote('small', 'burn', t0 + 28 * 86400e3 + 30);
  assert(v.ok && v.weight === 500_000, 'weight is fixed at the first vote: buying more after voting changes nothing');
  v = await vote('empty', 'burn', t0 + 28 * 86400e3 + 40);
  assert(!v.ok && /any pode/.test(v.reason), 'open door still needs some pode in the wallet');
  const t = await G.tally(cur);
  assert(t.voters === 2 && t.totals.burn === 500_000n * U, 'the tally counts the open-door vote at its fixed weight');
  const rec = await G.roundRecord(cur.id);
  assert(rec.lateWeights.length === 1 && rec.lateWeights[0].rawWeight === String(500_000n * U) && rec.snapshot.every((x) => x.wallet !== W.small.toBase58()), 'the record lists open-door weights separately; the snapshot is untouched');
  // moving pode to a second wallet mid-round doesn't let it vote twice: at close each voter counts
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
  // --- the site poll: anyone, no wallet, pode's question first. shown next to the result, never binding
  {
    const { createHash } = await import('node:crypto');
    const ans = async (a) => (process.env.TEST_POLL_ANS ? createHash('sha256').update(String(a).toLowerCase().trim()).digest('hex') === process.env.TEST_POLL_ANS : null);
    const sv = (visitor, ip, choice, answer, at = t0 + 8000) => G.castSiteVote({ visitor, ip, choice, answer }, at, { answerOk: ans });
    process.env.TEST_POLL_ANS = '';
    assert(!(await sv('browser-aaaa1111', '1.1.1.1', 'burn', 'a shoebox')).ok, 'no answer set up: nobody can vote in the poll');
    process.env.TEST_POLL_ANS = createHash('sha256').update('a shoebox').digest('hex'); // made-up test answer
    const wrong = await sv('browser-aaaa1111', '1.1.1.1', 'burn', 'a toaster');
    assert(!wrong.ok && wrong.wrong && /born in/.test(wrong.reason), 'a wrong answer doesn\'t vote, and pode asks again');
    const a1 = await sv('browser-aaaa1111', '1.1.1.1', 'burn', 'a shoebox');
    assert(a1.ok && a1.poll, 'the right answer casts a site vote, no wallet needed');
    assert((await sv('browser-aaaa1111', '1.1.1.1', 'lock', 'a shoebox')).changed === 'burn', 'the same browser can change its site vote');
    let flips = true;
    for (let i = 0; i < 8; i++) flips = flips && (await sv('browser-aaaa1111', '1.1.1.1', i % 2 ? 'lock' : 'burn', 'a shoebox')).ok;
    assert(flips && (await G.mySiteVote('browser-aaaa1111')).choice === 'lock', 'a site vote never locks in: it can change as many times as you like');
    const back = await G.castSiteVote({ visitor: 'browser-aaaa1111', ip: '1.1.1.1', choice: '', answer: 'a shoebox', remove: true }, t0 + 8000, { answerOk: ans });
    assert(back.ok && back.removed === 'lock' && (await G.mySiteVote('browser-aaaa1111')).choice === null, 'a browser can take its site vote back');
    assert((await sv('browser-aaaa1111', '1.1.1.1', 'lock', 'a shoebox')).ok, 'and vote again after taking it back');
    for (const v of ['browser-bbbb2222', 'browser-cccc3333']) assert((await sv(v, '1.1.1.1', 'burn', 'a shoebox')).ok, 'more browsers on one connection, up to the cap');
    assert(!(await sv('browser-dddd4444', '1.1.1.1', 'burn', 'a shoebox')).ok, 'one connection can only cast 3 site votes a round');
    assert(!(await sv('bad id!', '3.3.3.3', 'burn', 'a shoebox')).ok && !(await sv('browser-eeee5555', '3.3.3.3', 'rug', 'a shoebox')).ok, 'bad browser ids and choices are refused');
    const pt = await G.pollTally(await G.current());
    assert(pt.voters === 3 && pt.counts.burn === 2 && pt.counts.lock === 1, 'the poll counts one per browser');
    const before = await G.tally(await G.current());
    assert(!before.rows.some(([k]) => String(k).startsWith('s:')), 'site votes never enter the binding tally');
    assert((await G.mySiteVote('browser-aaaa1111')).choice === 'lock', 'a browser can see its own site vote');
    const pub = await G.publicGov();
    assert(pub.round.live.poll.counts.burn === 2 && !JSON.stringify(pub).includes('browser-'), 'the room shows the poll, never browser ids');
    assert(G.weightedMedian([[100n, 1n], [null, 1n], [50n, 1n]]) === 100n && G.weightedMedian([[5n, 1n], [7n, 1n], [100n, 10n]]) === 100n && G.weightedMedian([[1n, 1n], [null, 1n]]) === 1n, 'amounts: the weighted middle wins, "all" sorts last, an even split takes the smaller');
    run(['DEL', `pode:gov:poll:${cur.id}`]);
  }
  const off = await G.setAnyHolder(false);
  balances[W.empty.toBase58()] = 3_000_000n * U;
  v = await vote('empty', 'burn', t0 + 28 * 86400e3 + 50);
  assert(off.ok && !v.ok, 'with the door closed again, wallets outside the snapshot are refused');
  {
    // wallet rounds: the amount is part of the message the wallet signs
    const r0 = await G.current();
    const bad = await G.castVote(W.a.toBase58(), 'burn', t0 + 28 * 86400e3 + 60, { signature: sign('a', r0, 'burn'), amount: '300000' });
    assert(!bad.ok && bad.needsSignature && /with 300000 pode/.test(bad.message), 'a wallet vote with an amount needs the amount in the signed message');
    const good = await G.castVote(W.a.toBase58(), 'burn', t0 + 28 * 86400e3 + 61, { signature: sign('a', r0, 'burn', 300000), amount: '300000' });
    assert(good.ok && good.amount === 300_000 && (await G.myVote(W.a.toBase58())).amount === 300_000, 'signed with the amount: the vote counts with it');
  }
  {
    // votes sent as a transaction from a wallet app: no connection, the transaction is the proof
    const r0 = await G.current();
    const sec = Math.floor((r0.openedAt + 60_000) / 1000);
    const mk = (who, memo, { slot = 100, to = pode.publicKey, err = null, at = sec } = {}) => ({ slot, blockTime: at, meta: { err },
      transaction: { message: { accountKeys: [{ pubkey: W[who], signer: true }, { pubkey: to, signer: false }], instructions: memo == null ? [] : [{ program: 'spl-memo', parsed: memo }] } } });
    const sig = (n) => String(n).replace(/0/g, 'z') + '5'.repeat(84);
    const tv = (n, tx) => G.txVote(sig(n), { getTx: async () => tx });
    assert(G.parseMemoVote('pode vote no.123')?.bounty === 123 && G.parseMemoVote('[16] pode vote No. 77')?.bounty === 77, 'contest votes read as "pode vote no.<post>"');
    {
      // lock votes can carry an unlock date
      const m1 = G.parseMemoVote(`pode vote ${r0.id} lock 2m 2027-06-01`);
      const m2 = G.parseMemoVote(`pode vote ${r0.id} lock 2027-06-01`);
      assert(m1.amount === '2m' && m1.unlock === '2027-06-01' && m2.amount === null && m2.unlock === '2027-06-01', 'memo: "lock [amount] [unlock date]"');
      const b = G.unlockBounds(r0);
      const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
      assert(G.parseUnlock(iso(b.min), r0) === b.min && G.parseUnlock(iso(b.max), r0) === b.max && G.parseUnlock(null, r0) === null, 'dates inside the window are taken, blank = the default lock');
      assert(G.parseUnlock(iso(b.min - 86400e3), r0) === undefined && G.parseUnlock(iso(b.max + 86400e3), r0) === undefined && G.parseUnlock('2027-02-30', r0) === undefined && G.parseUnlock('soon', r0) === undefined, 'too soon, too far, not a real day or not a date: refused');
      const d1 = b.min + 30 * 86400e3, d2 = b.min + 200 * 86400e3;
      store.set(`pode:gov:unlock:${r0.id}`, new Map([['wa', String(d1)], ['wb', String(d2)]]));
      const lk = await G.lockDaysVoted(r0, { rows: [['wa', 'lock', 10n], ['wb', 'lock', 30n], ['wc', 'burn', 99n]] }, r0.endsAt);
      assert(lk.unlockAt === d2 && lk.days >= 200, `the lock voters' middle date by weight wins (${lk.date})`);
      const lk2 = await G.lockDaysVoted(r0, { rows: [['wa', 'lock', 10n], ['wz', 'lock', 30n]] }, r0.endsAt);
      assert(lk2.unlockAt === b.def, 'a lock voter with no date counts as the default lock length');
      store.delete(`pode:gov:unlock:${r0.id}`);
    }
    assert(G.parseMemoVote(`pode vote ${r0.id} burn 2m`)?.amount === '2m' && G.parseMemoVote('[24] pode vote r9 lock')?.choice === 'lock' && !G.parseMemoVote('gm pode'), 'memo votes are read from "pode vote <round> <pick> [amount]"');
    const v1 = await tv(201, mk('b', `pode vote ${r0.id} burn 400000`));
    assert(v1.ok && v1.viaTx && v1.wallet === W.b.toBase58() && v1.choice === 'burn' && v1.amount === 400_000, 'a memo vote counts for the wallet that signed it, with its amount');
    const rec = await G.roundRecord(r0.id);
    assert(rec.votes.find((x) => x.wallet === W.b.toBase58())?.voterSignature === `tx:${sig(201)}`, 'the public record points to the transaction as the proof');
    assert((await tv(201, null)).ok, 'the same transaction again: same answer, counted once');
    assert(!(await tv(202, mk('b', `pode vote ${r0.id} lock`, { slot: 50 }))).ok, 'an older transaction can\'t replace a newer vote');
    const v3 = await tv(203, mk('b', `pode vote ${r0.id} lock`, { slot: 150 }));
    assert(v3.ok && v3.choice === 'lock' && v3.changed === 'burn', 'a newer transaction changes the vote');
    const self = await tv(204, mk('a', `pode vote ${r0.id} burn 1000`, { to: W.a }));
    assert(self.ok && self.wallet === W.a.toBase58() && self.amount === 1000, 'a vote sent to your own wallet counts too (nothing leaves it)');
    const sw = await G.scanWalletVotes(W.a.toBase58(), { list: [{ signature: sig(204), memo: `[30] pode vote ${r0.id} burn 1000` }, { signature: sig(299), memo: 'gm' }] });
    assert(sw.ok && sw.wallet === W.a.toBase58(), '"i sent it to myself": the wallet\'s own recent transactions are checked');
    assert(!(await G.scanWalletVotes('nope')).ok, 'a bad address is refused');
    assert(!(await tv(205, mk('a', 'pode vote r999 burn'))).ok, 'a vote for another round is refused');
    assert(!(await tv(206, mk('a', `pode vote ${r0.id} rug`))).ok, 'a pick that isn\'t on the ballot is refused');
    assert(!(await tv(207, mk('a', `pode vote ${r0.id} burn`, { err: { x: 1 } }))).ok, 'a failed transaction doesn\'t count');
    assert(!(await tv(208, mk('a', 'thanks pode'))).ok, 'no vote memo, no vote');
    assert(!(await tv(209, mk('a', `pode vote ${r0.id} burn`, { at: Math.floor(r0.openedAt / 1000) - 60 }))).ok, 'sent before the round opened: doesn\'t count');
    G.GOV.signedVotes = false;
    const off2 = await G.castVote(W.a.toBase58(), 'burn', sec * 1000 + 5, { signature: sign('a', r0, 'burn') });
    assert(!off2.ok && /wallet app/.test(off2.reason), 'with signed votes off (production), a connect-and-sign vote is refused');
    assert((await tv(211, mk('a', `pode vote ${r0.id} lock`, { slot: 400 }))).ok, '...and a wallet-app vote still counts');
    G.GOV.signedVotes = true;
    const pend = await G.txVote(sig(210), { getTx: async () => null });
    assert(!pend.ok && pend.pending, 'not confirmed yet: try again later (not stored as a failure)');
    assert(!(await G.txVote('not a sig')).ok, 'garbage is refused');
    const sc = await G.scanTxVotes({ force: true, list: [{ signature: sig(201), memo: `[20] pode vote ${r0.id} burn 400000` }, { signature: sig(300), memo: 'gm' }] });
    assert(sc.found === 1, 'the scan only looks at transactions whose memo is a vote');
  }
}


// --- lean locks: from round 2 on, a lock is planned for and signed by the keeper
{
  podeTokens = 100_000_000n * U;
  const lr = { id: 'r42', n: 42, budgetRaw: (2_000_000n * U).toString(), lockDays: 90, claimDays: 7, lockVenue: 'lean' };
  const tNow = Date.UTC(2027, 0, 2);
  const out = await G.carryOut(lr, 'lock', tNow);
  assert(out.done && out.venue === 'lean' && out.pending && out.amount === 2_000_000 && out.unlockAt === tNow + 90 * 86400e3, 'a lean lock win writes a plan for the keeper: 2M pode, unlocking in 90 days');
  const plans = await G.leanLocks();
  assert(plans[0]?.status === 'awaiting keeper' && plans[0].program === G.LEAN_V2_PROGRAM && /pode only/.test(plans[0].funding), 'the plan names v2, pode only, and waits on the keeper');
  const steps = G.leanLockSteps(plans[0]);
  assert(steps.some((x) => /2,000,000 pode/.test(x)) && steps.some((x) => /time lock/.test(x) && /no permanent lock/.test(x)), 'the keeper steps spell out the amount and a time lock (never permanent)');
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
  assert(!v.ok && /v2/.test(v.reason), 'a transaction that never calls is rejected');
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
  let rr2 = res2(); await govApi({ method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': '2.2.2.2' }, body: { step: 'desk', desk: 'leanlock', action: 'verify', fields: { round: 'r43', signature: sigA } } }, rr2);
  assert(rr2.code === 403, 'API: only the keeper can record a lean lock');
  // adding options to an open round, once (GOV_ADD_OPTIONS)
  {
    const cur = await G.current();
    if (cur?.status === 'voting') {
      const saved = store.get('pode:gov:current');
      store.set('pode:gov:current', JSON.stringify({ ...cur, choices: ['airdrop', 'burn', 'lock'] }));
      G.GOV.addOptions = cur.id;
      await G.advance(cur.openedAt + 2500);
      const after = await G.current();
      assert(G.choicesOf(after).includes('buyburn') && G.choicesOf(after).includes('buykeep') && G.choicesOf(after).length === G.ballot().length && after.optionsAddedAt, 'an open round can take the missing options, once, on the record');
      store.set('pode:gov:current', JSON.stringify({ ...after, choices: ['airdrop', 'burn', 'lock'] }));
      await G.advance(cur.openedAt + 2600);
      assert(G.choicesOf(await G.current()).length === 3, 'it only happens once');
      G.GOV.addOptions = ''; store.set('pode:gov:current', saved); run(['DEL', `pode:gov:added:${cur.id}`]);
    }
  }
  // cutting an unvoted open round down to the current ballot, once (GOV_TRIM_OPTIONS)
  {
    const cur = await G.current();
    if (cur?.status === 'voting') {
      const saved = store.get('pode:gov:current');
      process.env.GOV_CHOICES = 'burn,buyburn,drip,lock';
      store.set('pode:gov:current', JSON.stringify({ ...cur, id: 'rTrim', choices: ['airdrop', 'burn', 'lock', 'keep', 'drip', 'buyburn', 'podepick'] }));
      G.GOV.trimOptions = 'rTrim';
      await G.advance(cur.openedAt + 2700);
      const after = await G.current();
      assert(G.choicesOf(after).join() === 'burn,lock,drip,buyburn' && after.optionsTrimmedAt, `an unvoted round is cut down to the new ballot (got ${G.choicesOf(after)})`);
      // a round someone voted in keeps its options
      store.set('pode:gov:current', JSON.stringify({ ...cur, choices: ['airdrop', 'burn', 'lock', 'keep', 'drip', 'buyburn'] }));
      G.GOV.trimOptions = cur.id;
      const t = await G.tally(await G.current());
      await G.advance(cur.openedAt + 2800);
      if (t.voters) assert(G.choicesOf(await G.current()).length === 6, 'a round with votes in it is never cut down');
      G.GOV.trimOptions = ''; delete process.env.GOV_CHOICES; store.set('pode:gov:current', saved); run(['DEL', 'pode:gov:trimmed:rTrim']); run(['DEL', `pode:gov:trimmed:${cur.id}`]);
    }
  }
  // restart for testing: the named round ends with no result and a fresh round opens, labelled testing
  {
    const cur = await G.current();
    if (cur?.status === 'voting') {
      const saved = store.get('pode:gov:current');
      G.GOV.restart = cur.id; G.GOV.testing = true;
      const out = await G.advance(cur.openedAt + 3000, { snapshot: async () => new Map([[W.a.toBase58(), 5_000_000n * U]]) });
      const fresh = await G.current();
      assert(out.opened && fresh.id !== cur.id && fresh.n === cur.n + 1 && fresh.testing === true && fresh.status === 'voting', 'restart: a fresh round opens right away, marked as testing');
      assert(await G.anyHolder(fresh), 'testing rounds let any wallet holding pode vote');
      assert(!(await G.history(50)).some((h) => h.id === cur.id), 'the cancelled round stays out of the history');
      const again = await G.advance(cur.openedAt + 4000);
      assert(!again.opened && (await G.current()).id === fresh.id, 'the restart only happens once');
      G.GOV.restart = ''; G.GOV.testing = false;
      store.set('pode:gov:current', saved); run(['DEL', `pode:gov:restarted:${cur.id}`]);
    }
  }
  // a round replaced by a test restart is published as closed early, with its real tally
  {
    const meta = { id: 'r90', n: 90, openedAt: 1, endsAt: 2, budget: 100, holders: 3, quorumPct: 5, lockDays: 90, claimDays: 7, lockVenue: 'lean', choices: G.CHOICES, mode: 'question', quorumVoters: 10 };
    for (const [k, c] of [['q:a', 'lock'], ['q:b', 'lock'], ['q:c', 'keep']]) run(['HSET', 'pode:gov:votes:r90', k, c]);
    run(['HSET', 'pode:gov:amt:r90', 'q:a', '5000']);
    assert(!(await G.publishClosedEarly('r90', { meta })).published, 'nothing is published before the restart has happened');
    run(['SET', 'pode:gov:restarted:r90', '12345']);
    const pubd = await G.publishClosedEarly('r90', { meta });
    const h = (await G.history(50)).find((x) => x.id === 'r90');
    assert(pubd.published && h?.closedEarly && h.result.winner === null && h.result.totals.lock === 2 && h.result.totals.keep === 1 && h.result.voters === 3 && h.result.leading === 'lock' && h.closedAt === 12345, 'closed early: the real tally is published, no winner, nothing carried out');
    assert(h.result.amounts.lock === 5000 && /3 of the 10 voters/.test(h.result.why) && h.result.votesSha256, 'its amounts and vote fingerprint are on the record');
    assert(!(await G.publishClosedEarly('r90', { meta })).published, 'published only once');
    store.set('pode:gov:history', (store.get('pode:gov:history') || []).filter((x) => !x.includes('"r90"')));
  }
  // buybacks: spend SOL above the fee reserve (test wallet: 1 SOL, reserve 0.05 -> 0.95 SOL pot)
  {
    const bb = { id: 'r46', n: 46, budgetRaw: '0', lockDays: 90, claimDays: 7 };
    const full = await G.carryOut(bb, 'buyburn', tNow);
    assert(full.done && full.type === 'buyburn' && full.sol === 0.95 && full.then === 'burn', 'buyback & burn with no amount voted: the whole SOL pot above the fee reserve (0.95 of 1 SOL)');
    const asked = await G.carryOut({ ...bb, id: 'r47', n: 47, amountVotedLamports: '250000000' }, 'buykeep', tNow);
    assert(asked.done && asked.sol === 0.25 && asked.then === 'keep', 'buyback & keep: the voters asked for 0.25 SOL, 0.25 SOL it is');
    const big = await G.carryOut({ ...bb, id: 'r48', n: 48, amountVotedLamports: '5000000000' }, 'buyburn', tNow);
    assert(big.sol === 0.95, 'asking for more SOL than the pot: capped at the pot');
    const plan = (await G.leanLocks(10)).find((x) => x.round === 'r46');
    assert(plan?.kind === 'buyburn' && plan.lamports === '950000000' && G.leanLockSteps(plan).some((x) => /swap exactly 0.95 SOL/.test(x)), 'the keeper gets a plan: swap exactly 0.95 SOL for pode on jupiter');
    const swapTx = (spentL, gotRaw) => ({ blockTime: Math.floor(tNow / 1000) + 60, meta: { err: null, preBalances: [1_000_000_000], postBalances: [1_000_000_000 - spentL],
      preTokenBalances: [{ mint: mint.toBase58(), owner: pk, uiTokenAmount: { amount: (100_000_000n * U).toString() } }],
      postTokenBalances: [{ mint: mint.toBase58(), owner: pk, uiTokenAmount: { amount: (100_000_000n * U + gotRaw).toString() } }], innerInstructions: [] },
      transaction: { message: { accountKeys: [{ pubkey: { toBase58: () => pk }, signer: true }], instructions: [{ programId: { toBase58: () => 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4' } }] } } });
    assert(!(await G.verifyLeanLock('r46', '7'.repeat(88), { getTx: async () => swapTx(990_000_000, 5_000n * U) })).ok, 'a swap that spent more SOL than planned (plus fees) is refused');
    assert(!(await G.verifyLeanLock('r46', '8'.repeat(88), { getTx: async () => swapTx(950_005_000, 0n) })).ok, 'a swap where pode got no pode is refused');
    const okb = await G.verifyLeanLock('r46', '9'.repeat(88), { getTx: async () => swapTx(950_005_000, 3_210_000n * U) });
    assert(okb.ok && okb.lock.received === 3_210_000 && /burn/.test(okb.lock.status) && okb.lock.burn, 'the swap checks out: 3.21M pode received, and a burn of exactly that is queued');
    const led = (store.get('pode:ledger') || []).map((x) => JSON.parse(x));
    assert(led.some((l) => l.type === 'burn' && l.amount === 3_210_000), 'the burn is for exactly the pode bought');
  }
  // split airdrops: the basis is the round's snapshot, counted with the per-wallet cap
  {
    run(['HSET', 'pode:gov:snap:r49', W.a.toBase58(), (5_000_000n * U).toString()]);
    run(['HSET', 'pode:gov:snap:r49', W.b.toBase58(), (50_000_000n * U).toString()]);
    const basis = await G.splitBasis({ id: 'r49' });
    assert(basis.snapshot === 'r49' && BigInt(basis.totalCountedRaw) === (5_000_000n + 10_000_000n) * U, 'split airdrop basis: snapshot balances, each capped at the per-wallet cap (50M counts as 10M)');
  }
  // liquidity: a new option from round 2
  const lpOut = await G.carryOut({ ...lr, id: 'r45', n: 45 }, 'lp', tNow);
  const lpPlan = (await G.leanLocks()).find((x) => x.round === 'r45');
  assert(lpPlan?.solMax === 0.95 && /at most 0.95 SOL/.test(G.leanLockSteps(lpPlan).join(' ')), 'liquidity paired with SOL never asks for more than the SOL above the fee reserve');
  assert(lpOut.done && lpOut.type === 'lp' && lpOut.pending && lpPlan?.kind === 'lp' && lpPlan.unlockAt === tNow + 45 * 86400e3 && /time lock/.test(lpPlan.lock) && lpPlan.range.full && lpPlan.feePct === 2.2, 'liquidity wins -> a keeper plan built from the keeper\'s settings (here: pode + SOL, full range, 45-day lock)');
  assert(G.leanLockSteps(lpPlan).some((x) => /2,000,000 pode/.test(x)) && /add 2,000,000 pode as liquidity/.test(JSON.stringify((await G.leanLockDesk()).blocks)), 'the keeper desk shows the liquidity plan');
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
  assert(kept.done && kept.type === 'keep' && kept.amount === 2_000_000 && store.get('pode:gov:carry') === String(2_000_000n * U), 'keep: nothing moves and 2M pode waits for the next round');
  const savedTokens = podeTokens;
  const opened = await G.openRound(tNow2 + 1000, { snapshot: async () => new Map([[W.a.toBase58(), 5_000_000n * U]]) });
  // the wallet is 100M: 2% = 2M, plus 2M carried = 4M (well under a quarter of the wallet)
  assert(opened.opened?.budget === 4_000_000 && opened.opened.carriedIn === 2_000_000 && !store.get('pode:gov:carry') || store.get('pode:gov:carry') === '0', 'the next round opens with the carried pode added to its budget');
  run(['INCRBY', 'pode:gov:carry', (60_000_000n * U).toString()]);
  const capped2 = await G.openRound(tNow2 + 2000, { snapshot: async () => new Map([[W.a.toBase58(), 5_000_000n * U]]) });
  assert(capped2.opened?.budget === 25_000_000 && BigInt(store.get('pode:gov:carry')) === (60_000_000n - 23_000_000n) * U, 'carry never lifts a budget past a quarter of the wallet; the rest keeps waiting');
  run(['DEL', 'pode:gov:carry']); podeTokens = savedTokens;
  // the budget follows pode's wallet while voting, and never takes him under 1% of supply
  {
    const cur = await G.current();
    const sup = 1_000_000_000n * U; // made-up supply: floor = 10M
    run(['SET', 'pode:gov:current', JSON.stringify({ ...cur, status: 'voting', walletAddr: 'oldwallet1111111111111111111111111111111111', carriedIn: undefined })]);
    const rb = await G.refreshBudget(await G.current(), tNow2 + 3000, { balances: async () => ({ tokenRaw: 24_000_000n * U, supplyRaw: sup }) });
    assert(rb.refreshed && rb.round.budget === 480_000 && rb.round.walletNow === 24_000_000 && rb.round.floor === 10_000_000, 'new wallet: budget is 2% of what pode holds now (24M -> 480k)');
    const soon = await G.refreshBudget(await G.current(), tNow2 + 4000, { balances: async () => ({ tokenRaw: 30_000_000n * U, supplyRaw: sup }) });
    assert(!soon.refreshed, 'not re-read more than every few minutes');
    const later = await G.refreshBudget(await G.current(), tNow2 + 10 * 60_000, { balances: async () => ({ tokenRaw: 30_000_000n * U, supplyRaw: sup }) });
    assert(later.refreshed && later.round.budget === 600_000, 'wallet grew: budget grows with it (30M -> 600k)');
    const near = await G.refreshBudget(later.round, tNow2 + 20 * 60_000, { balances: async () => ({ tokenRaw: 10_200_000n * U, supplyRaw: sup }) });
    assert(near.refreshed && near.round.budget === 200_000, 'near the floor: the budget is cut so pode keeps 10M (2% of 10.2M would be 204k)');
    const under = await G.refreshBudget(near.round, tNow2 + 30 * 60_000, { balances: async () => ({ tokenRaw: 9_000_000n * U, supplyRaw: sup }) });
    assert(under.refreshed && under.round.budget === 0, 'under the floor: nothing to spend');
    run(['SET', 'pode:gov:current', JSON.stringify({ ...(await G.current()), status: 'closed' })]);
  }
  run(['SET', 'pode:gov:current', JSON.stringify({ ...(await G.current()), status: 'closed' })]);

  // bean back: split by what each wallet fed since the last close
  G.MORE_SET.beanbackMax = 40; // made-up test setting
  await G.recordFeed({ from: W.a.toBase58(), kind: 'token', amountRaw: (300_000n * U).toString() });
  await G.recordFeed({ from: W.b.toBase58(), kind: 'token', amountRaw: (100_000n * U).toString() });
  await G.recordFeed({ from: W.small.toBase58(), kind: 'sol', amountRaw: String(1_000_000_000) }); // 1 SOL
  run(['RENAME', 'pode:gov:fed:tok', 'pode:gov:fed:tok:r61']); run(['RENAME', 'pode:gov:fed:sol', 'pode:gov:fed:sol:r61']);
  const fl = await G.feeders('r61', { solPerPode: 0.00001, decimals: 6 }); // 1 SOL = 100,000 pode
  assert(fl.length === 3 && fl[0][0] === W.a.toBase58() && fl.find(([w]) => w === W.small.toBase58())[1] === 100_000n * U, 'feeders: token feeds as-is, SOL feeds counted at the pode/SOL price, biggest first');
  const split = G.prorata(2_000_000n * U, fl);
  assert(split.reduce((a, [, v]) => a + v, 0n) === 2_000_000n * U && split[0][1] === 1_200_000n * U, 'bean back splits the whole budget by share fed (300k of 500k fed -> 1.2M of 2M)');
  run(['RENAME', 'pode:gov:fed:tok:r61', 'pode:gov:fed:tok:r62']); run(['RENAME', 'pode:gov:fed:sol:r61', 'pode:gov:fed:sol:r62']);
  const bb = await G.carryOut({ ...base, id: 'r62', n: 62 }, 'beanback', tNow2);
  const q = store.get('pode:gov:payq') || [];
  assert(bb.done && bb.wallets >= 2 && q.length === bb.wallets && JSON.parse(q[0]).why === 'bean back', 'bean back queues one payout per feeder');
  run(['DEL', 'pode:gov:carry']);
  await G.flushPayouts(10);
  // in this fake chain no wallet has a pode token account, so every payout rolls over instead of failing
  assert(!(store.get('pode:gov:payq') || []).length && BigInt(store.get('pode:gov:carry')) === 2_000_000n * U, 'the payout queue empties; anything that can\'t be paid (no pode account) rolls into the next round');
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

  // deepen the pool: a keeper plan for pode's main pool on PumpSwap, checked on-chain
  const mp = await G.carryOut({ ...base, id: 'r66', n: 66 }, 'mainpool', tNow2);
  const mplan = (await G.leanLocks()).find((x) => x.round === 'r66');
  assert(mp.done && mp.pending && mplan?.program === G.PUMP_AMM_PROGRAM && G.leanLockSteps(mplan).some((x) => /PumpSwap/.test(x)), 'deepen the pool writes a keeper plan for pode\'s main pool');
  const pk2 = pode.publicKey.toBase58();
  const mtx = (program) => ({ blockTime: 1, meta: { err: null, preTokenBalances: [{ mint: mint.toBase58(), owner: pk2, uiTokenAmount: { amount: (100_000_000n * U).toString() } }], postTokenBalances: [{ mint: mint.toBase58(), owner: pk2, uiTokenAmount: { amount: (98_000_000n * U).toString() } }], innerInstructions: [] }, transaction: { message: { accountKeys: [{ pubkey: { toBase58: () => pk2 }, signer: true }], instructions: [{ programId: { toBase58: () => program } }] } } });
  let mv = await G.verifyLeanLock('r66', '7'.repeat(88), { getTx: async () => mtx(G.LEAN_V2_PROGRAM) });
  assert(!mv.ok && /PumpSwap/.test(mv.reason), 'a main-pool plan only accepts a PumpSwap transaction');
  mv = await G.verifyLeanLock('r66', '8'.repeat(88), { getTx: async () => mtx(G.PUMP_AMM_PROGRAM) });
  assert(mv.ok && mv.lock.status === 'done', 'the right PumpSwap deposit is checked on-chain and recorded');

  // the ballot and the public feed
  assert(G.ballot().length === 12 && G.ballot().includes('podepick') && G.ballot().includes('bounty') && G.ballot().includes('buyburn') && G.ballot().includes('buykeep'), 'new rounds offer all twelve options, buybacks and pode\'s pick included');
  const pc2 = G.publicConfig();
  assert(pc2.ballot?.length === 12 && !JSON.stringify(pc2).match(/dripDays|bountyDays|bountySplit|beanbackMax/), 'the public feed lists the ballot but none of the keeper settings');
}

// --- airdrop sizing: holding-amount bands on the lowest balance
process.env.AIRDROP_MODE = 'tiers';
const A2 = await import(root + '/api/_airdrop.js?tiers');
const sz = (minBal) => A2.computeAmount(minBal, 60, 0, 0.0001, 60000);
const one = sz(2_000_000), mid = sz(6_000_000), big = sz(25_000_000);
assert(one.band.mult === 1 && mid.band.mult === 1.5 && big.band.mult === 2, 'size bands: 1M+ = 1x, 5M+ = 1.5x, 20M+ = 2x');
assert(mid.usd === one.usd * 1.5 && big.usd === one.usd * 2, 'band multiplies the market-cap tier $ (x hold-time boost)');

// pode's diary: saved on the site, and the keeper can put any entry in the signing queue as a memo
{
  const KQ = await import(root + '/api/_keeperq.js');
  store.set('pode:chaindiary', [JSON.stringify({ text: 'mm. quiet in the room.', sig: null, ts: 111, offchain: true }), JSON.stringify({ text: 'old one', sig: 'abc', ts: 100 })]);
  const un = await KQ.unsignedDiary();
  assert(un.length === 1 && un[0].ts === 111, 'only entries that aren\'t on-chain yet are offered for signing');
  const q = await KQ.queueDiaryMemo(111);
  const item = await KQ.getItem(q.queued);
  assert(q.ok && item?.kind === 'memo' && item.extra.diaryTs === 111 && item.ixs.length === 1, 'pressing it queues one memo from pode\'s wallet for the keeper to sign');
  assert((await KQ.queueDiaryMemo(111)).already && !(await KQ.unsignedDiary()).length, 'pressing it twice doesn\'t queue it twice');
  assert(await KQ.markDiarySigned(111, 'sigXYZ') && JSON.parse(store.get('pode:chaindiary')[0]).sig === 'sigXYZ', 'once signed, the entry links to its transaction');
  const desk = await KQ.keeperDesk();
  assert(desk && !desk.blocks.some((b) => b.action === 'diarysign'), 'signed entries leave the keeper desk');
}
