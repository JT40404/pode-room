// Pode's council: holders vote on what each round does with a slice of pode's wallet.
//
//   every GOV_EVERY_DAYS pode opens a round on his own:
//     budget  = GOV_ROUND_PCT % of the PODE in his wallet (capped by GOV_ROUND_MAX_TOKENS)
//     snapshot of every holder with >= the minimum (AIRDROP_MIN_HOLD, default 1M)
//   for GOV_VOTE_HOURS holders vote: airdrop, burn or lock
//     weight = balance in the snapshot, so moving tokens to another wallet mid-vote adds nothing
//     voting needs a connected wallet (signed sign-in); one vote per wallet, changeable until close
//   at close:
//     no quorum (GOV_QUORUM_PCT % of snapshot weight) or a tie -> nothing happens, tokens stay
//     airdrop -> an airdrop round with that budget opens for GOV_CLAIM_DAYS (claims sized by
//                market cap tier x hold time x holding band, see _airdrop.js)
//     burn    -> pode burns the budget
//     lock    -> pode locks the budget in Jupiter Lock for GOV_LOCK_DAYS, unlocking back to
//                pode's wallet; nobody (pode included) can cancel it or change the recipient
//
// The AI decides none of this. The schedule, the budget, the tally and every amount come from
// these settings and the votes; PODE_SPEND_MODE (off / dryrun / live) still gates every send.
import { Keypair, PublicKey } from '@solana/web3.js';
import BN from 'bn.js';
import { hasRedis, redis, pipeline } from './_lib.js';
import { POLICY, execute, log } from './_treasury.js';
import { paused } from './_judgment.js';
import {
  conn, MINT, mintInfo, podeAddress, podeBalances, burnIx, memoIx, toRaw, toUi, chainEnabled, canSign,
} from './_solana.js';
import { excludedReason, withBackoff } from './_holding.js';
import { AIRDROP, setRound } from './_airdrop.js';
import lockSdk from './_locksdk.cjs';
import crypto from 'node:crypto';
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import { writeMemo } from './_solana.js';
import { verifyWalletSig } from './_sigcheck.js';

const { LockClient } = lockSdk;
const num = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(Number(process.env[k])) ? Number(process.env[k]) : d);
const HOUR = 3600_000;
const DAY = 24 * HOUR;

export const CHOICES = ['airdrop', 'burn', 'lock'];
export const GOV = {
  enabled: (process.env.GOV_ENABLED || 'off').toLowerCase() === 'on',
  everyDays: Math.max(1, num('GOV_EVERY_DAYS', 7)),
  voteHours: Math.min(Math.max(1, num('GOV_VOTE_HOURS', 48)), 24 * 14),
  roundPct: Math.min(Math.max(0, num('GOV_ROUND_PCT', 2)), 25), // never more than a quarter of the wallet per round
  roundMaxTokens: num('GOV_ROUND_MAX_TOKENS', 0), // 0 = only the % applies
  quorumPct: Math.min(Math.max(0, num('GOV_QUORUM_PCT', 5)), 100),
  lockDays: Math.max(1, num('GOV_LOCK_DAYS', 90)),
  claimDays: Math.max(1, num('GOV_CLAIM_DAYS', 7)),
  minVote: num('GOV_MIN_VOTE', AIRDROP.minHold), // tokens needed in the snapshot to vote
  onchain: (process.env.GOV_ONCHAIN || 'on').toLowerCase() !== 'off', // round opens, every vote and results as pode-signed memos
  maxVoteChanges: Math.max(1, num('GOV_MAX_VOTE_CHANGES', 5)), // per wallet per round (each change is a memo)
};

/* ------------------------------------------------------------ on-chain record
 * Every council event becomes a memo signed by pode's wallet:
 *   open   round, budget, snapshot size + weight, snapshot fingerprint, close time
 *   vote   wallet, choice, weight, and the VOTER's own signature over the vote message,
 *          so anyone can verify on solscan that that wallet really cast that vote
 *   close  tallies, winner, quorum, fingerprints of the full vote list and snapshot
 * Memos go through a queue: a slow or failed write is retried, never lost. They move no PODE.
 */
export const voteMessage = (round, wallet, choice) => `pode council round ${round.n} (${round.id}): I vote ${choice}. wallet ${wallet}`;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

let memoWriter = writeMemo; // swappable in tests
export function setMemoWriter(fn) { memoWriter = fn; }

export async function enqueueMemo(entry) {
  if (!GOV.onchain || !hasRedis) return;
  await redis(['RPUSH', 'pode:gov:memoq', JSON.stringify({ ...entry, at: Date.now() })]);
}

/** write up to `max` queued memos (oldest first). safe to call from many places; one writer at a time */
export async function flushMemos(max = 8) {
  if (!GOV.onchain || !hasRedis || !canSign()) return { written: 0 };
  const got = await redis(['SET', 'pode:gov:memolock', '1', 'NX', 'EX', 90]);
  if (got !== 'OK') return { busy: true };
  let written = 0;
  try {
    const bal = await podeBalances().catch(() => null);
    if (bal && bal.sol < POLICY.solReserve) return { written, why: 'pode is low on SOL for fees' };
    for (let i = 0; i < max; i++) {
      const raw = await redis(['LINDEX', 'pode:gov:memoq', 0]);
      if (!raw) break;
      const e = JSON.parse(raw);
      let sig;
      try { sig = await memoWriter(e.text); } catch (err) {
        e.tries = (e.tries || 0) + 1;
        console.error('council memo failed', e.kind, err.message);
        await redis(['LPOP', 'pode:gov:memoq']);
        if (e.tries < 6) await redis(['RPUSH', 'pode:gov:memoq', JSON.stringify(e)]);
        break;
      }
      await redis(['LPOP', 'pode:gov:memoq']);
      written += 1;
      if (e.kind === 'vote') await redis(['HSET', `pode:gov:vmemo:${e.round}`, e.wallet, sig]);
      else await redis(['SET', `pode:gov:memo:${e.round}:${e.kind}`, sig, 'EX', 86400 * 400]);
      if (e.kind !== 'vote') await log({ type: 'gov_memo', round: e.round, kind: e.kind, sig });
    }
  } finally {
    await redis(['DEL', 'pode:gov:memolock']);
  }
  return { written };
}

/** snapshot fingerprint: sha256 of "wallet:rawweight" lines, sorted by wallet */
async function snapshotHash(id) {
  const flat = (await redis(['HGETALL', `pode:gov:snap:${id}`])) || [];
  const lines = [];
  for (let i = 0; i < flat.length; i += 2) lines.push(`${flat[i]}:${flat[i + 1]}`);
  lines.sort();
  return { hash: sha(lines.join('\n')), count: lines.length };
}

/** votes fingerprint: sha256 of "wallet:choice:voterSignature" lines, sorted by wallet */
async function votesHash(id) {
  const [v, sg] = await Promise.all([redis(['HGETALL', `pode:gov:votes:${id}`]), redis(['HGETALL', `pode:gov:vsig:${id}`])]);
  const sigs = {};
  for (let i = 0; i < (sg || []).length; i += 2) sigs[sg[i]] = sg[i + 1];
  const lines = [];
  for (let i = 0; i < (v || []).length; i += 2) lines.push(`${v[i]}:${v[i + 1]}:${sigs[v[i]] || ''}`);
  lines.sort();
  return { hash: sha(lines.join('\n')), count: lines.length };
}

async function memoOpen(round) {
  const sh = await snapshotHash(round.id);
  await enqueueMemo({ kind: 'open', round: round.id, text: `council ${round.id} open. ${Math.floor(round.budget)} PODE on the table. ${sh.count} wallets can vote, weight ${Math.floor(round.totalWeight)}. snapshot sha256 ${sh.hash}. closes ${new Date(round.endsAt).toISOString().slice(0, 16)}Z. airdrop / burn / lock.` });
}

export const govActive = () => GOV.enabled && hasRedis && chainEnabled();

/* ------------------------------------------------------------ snapshot */

/** every wallet holding >= GOV.minVote right now: Map(owner -> raw balance) */
export async function snapshotHolders({ connection = conn(), mint = MINT } = {}) {
  const { programId, decimals } = await mintInfo();
  const minRaw = toRaw(GOV.minVote, decimals);
  const filters = [{ memcmp: { offset: 0, bytes: mint.toBase58() } }];
  if (programId.toBase58() === 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') filters.push({ dataSize: 165 });
  const accts = await connection.getProgramAccounts(programId, { filters, dataSlice: { offset: 32, length: 40 }, commitment: 'confirmed' });
  const byOwner = new Map();
  for (const a of accts) {
    const d = a.account.data;
    if (!d || d.length < 40) continue;
    const owner = new PublicKey(d.subarray(0, 32)).toBase58();
    const amt = d.readBigUInt64LE(32);
    if (amt === 0n) continue;
    byOwner.set(owner, (byOwner.get(owner) || 0n) + amt);
  }
  const out = new Map();
  for (const [owner, raw] of byOwner) {
    if (raw < minRaw) continue;
    if (excludedReason(owner)) continue; // pools, vaults, pode himself, AIRDROP_EXCLUDE
    out.set(owner, raw);
  }
  return out;
}

/* ------------------------------------------------------------ state */

const K = {
  cur: 'pode:gov:current',
  hist: 'pode:gov:history',
  snap: (id) => `pode:gov:snap:${id}`,
  votes: (id) => `pode:gov:votes:${id}`,
  busy: 'pode:gov:busy',
  n: 'pode:gov:n',
};
const parse = (s) => (s ? JSON.parse(s) : null);

export async function current() {
  if (!hasRedis) return null;
  return parse(await redis(['GET', K.cur]));
}

export async function history(n = 10) {
  if (!hasRedis) return [];
  return ((await redis(['LRANGE', K.hist, 0, n - 1])) || []).map(parse);
}

/* ------------------------------------------------------------ open-door rounds (testing)
 * normally only wallets in the snapshot (holding the minimum when the round opened) can vote.
 * in an open-door round, any wallet holding any PODE can vote too: its weight is its balance
 * at the moment it first votes, fixed after that. the snapshot itself is untouched, and these
 * late weights are listed separately in the round record so they can be checked.
 * the round that's voting when this shipped (the test round) is switched on once, automatically.
 */
const ANY = (id) => `pode:gov:anyholder:${id}`;
const LATE = (id) => `pode:gov:late:${id}`;
const ANY_SEEDED = 'pode:gov:anyholder:seeded';

export async function anyHolder(round) {
  if (!round) return false;
  if (!(await redis(['GET', ANY_SEEDED]))) {
    if (round.status === 'voting') await redis(['SET', ANY(round.id), '1']);
    await redis(['SET', ANY_SEEDED, '1']);
  }
  return (await redis(['GET', ANY(round.id)])) === '1';
}

export async function setAnyHolder(on) {
  const round = await current();
  if (!round || round.status !== 'voting') return { ok: false, reason: 'no vote is open right now' };
  await redis(['SET', ANY_SEEDED, '1']);
  if (on) await redis(['SET', ANY(round.id), '1']); else await redis(['DEL', ANY(round.id)]);
  return { ok: true, round: round.id, anyHolder: !!on };
}

/** a wallet's PODE right now, across all its token accounts */
export async function liveBalanceRaw(wallet, { connection = conn() } = {}) {
  const r = await withBackoff(() => connection.getParsedTokenAccountsByOwner(new PublicKey(wallet), { mint: MINT }, 'confirmed'));
  return (r?.value || []).reduce((a, x) => a + BigInt(x.account?.data?.parsed?.info?.tokenAmount?.amount || 0), 0n);
}

/** sum of snapshot weight per choice (plus fixed late weights in an open-door round) */
export async function tally(round) {
  const votes = (await redis(['HGETALL', K.votes(round.id)])) || [];
  const pairs = [];
  for (let i = 0; i < votes.length; i += 2) pairs.push([votes[i], votes[i + 1]]);
  const totals = Object.fromEntries(CHOICES.map((c) => [c, 0n]));
  const counts = Object.fromEntries(CHOICES.map((c) => [c, 0]));
  if (pairs.length) {
    const weights = await redis(['HMGET', K.snap(round.id), ...pairs.map(([w]) => w)]);
    if (weights.some((x) => !x)) {
      const late = await redis(['HMGET', LATE(round.id), ...pairs.map(([w]) => w)]);
      weights.forEach((x, i) => { if (!x && late?.[i]) weights[i] = late[i]; });
    }
    pairs.forEach(([, choice], i) => {
      if (!CHOICES.includes(choice) || !weights[i]) return;
      totals[choice] += BigInt(weights[i]);
      counts[choice] += 1;
    });
  }
  const voted = Object.values(totals).reduce((a, b) => a + b, 0n);
  return { totals, counts, voted, voters: pairs.length };
}

/* ------------------------------------------------------------ open */

export async function openRound(now = Date.now(), { snapshot = snapshotHolders } = {}) {
  const { decimals } = await mintInfo();
  const bal = await podeBalances();
  let budgetRaw = (bal.tokenRaw * BigInt(Math.round(GOV.roundPct * 100))) / 10000n;
  if (GOV.roundMaxTokens > 0) {
    const cap = toRaw(GOV.roundMaxTokens, decimals);
    if (budgetRaw > cap) budgetRaw = cap;
  }
  if (budgetRaw <= 0n) return { skipped: 'pode\'s wallet has no PODE to put into a round' };

  const holders = await snapshot();
  if (!holders.size) return { skipped: 'no holders above the minimum right now' };
  const n = Number(await redis(['INCR', K.n]));
  const id = `r${n}`;
  let total = 0n;
  const entries = [];
  for (const [w, raw] of holders) { total += raw; entries.push(w, raw.toString()); }
  for (let i = 0; i < entries.length; i += 1000) await redis(['HSET', K.snap(id), ...entries.slice(i, i + 1000)]);
  const ttl = Math.ceil((GOV.voteHours * HOUR + 60 * DAY) / 1000);
  await pipeline([['EXPIRE', K.snap(id), ttl], ['EXPIRE', K.votes(id), ttl]]);
  const round = {
    id, n,
    status: 'voting',
    openedAt: now,
    endsAt: now + GOV.voteHours * HOUR,
    budget: toUi(budgetRaw, decimals),
    budgetRaw: budgetRaw.toString(),
    walletAtOpen: toUi(bal.tokenRaw, decimals),
    holders: holders.size,
    totalWeight: toUi(total, decimals),
    totalWeightRaw: total.toString(),
    quorumPct: GOV.quorumPct,
    lockDays: GOV.lockDays,
    claimDays: GOV.claimDays,
  };
  await redis(['SET', K.cur, JSON.stringify(round)]);
  await log({ type: 'gov_open', round: id, amount: round.budget, holders: round.holders });
  await memoOpen(round);
  round.openMemoQueued = true;
  await redis(['SET', K.cur, JSON.stringify(round)]);
  return { opened: round };
}

/* ------------------------------------------------------------ vote */

export async function castVote(wallet, choice, now = Date.now(), { signature, signed } = {}) {
  if (!CHOICES.includes(choice)) return { ok: false, reason: 'pick airdrop, burn or lock' };
  const round = await current();
  if (!round || round.status !== 'voting') return { ok: false, reason: 'no vote is open right now' };
  if (now >= round.endsAt) return { ok: false, reason: 'voting for this round just closed' };
  let w = await redis(['HGET', K.snap(round.id), wallet]);
  if (!w && (await anyHolder(round))) {
    w = await redis(['HGET', LATE(round.id), wallet]);
    if (!w) {
      if (excludedReason(wallet)) return { ok: false, reason: `this wallet can't vote: ${excludedReason(wallet)}` };
      const bal = await liveBalanceRaw(wallet);
      if (bal <= 0n) return { ok: false, reason: 'this wallet doesn\'t hold any PODE right now, so it can\'t vote' };
      w = bal.toString(); // fixed at first vote; set for real once the signature checks out below
    }
  }
  if (!w) return { ok: false, reason: `this wallet wasn't holding ${GOV.minVote.toLocaleString('en-US')}+ PODE when round ${round.n} opened, so it can't vote this round` };
  // the voter signs their own vote; that signature goes on-chain with it
  if (GOV.onchain) {
    const ok = verifyWalletSig(voteMessage(round, wallet, choice), wallet, signature, signed);
    if (!ok) return { ok: false, reason: 'your wallet needs to sign the vote (free, nothing is sent)', needsSignature: true, message: voteMessage(round, wallet, choice) };
  }
  const prev = await redis(['HGET', K.votes(round.id), wallet]);
  if (prev === choice) return { ok: true, round: round.id, choice, changed: null, same: true, weight: toUi(BigInt(w), (await mintInfo()).decimals) };
  if (prev) {
    const n = Number(await redis(['HINCRBY', `pode:gov:changes:${round.id}`, wallet, 1]));
    if (n > GOV.maxVoteChanges) return { ok: false, reason: `you've changed your vote ${GOV.maxVoteChanges} times this round. it's locked in.` };
  }
  if (!(await redis(['HGET', K.snap(round.id), wallet]))) await redis(['HSETNX', LATE(round.id), wallet, w]); // open-door voter: weight fixed now
  await pipeline([['HSET', K.votes(round.id), wallet, choice], ['HSET', `pode:gov:vsig:${round.id}`, wallet, String(signature || '')], ['EXPIRE', `pode:gov:vsig:${round.id}`, Math.ceil((round.endsAt - now) / 1000) + 86400 * 400],
    // wallets that sign an off-chain message envelope: keep the exact bytes so anyone can re-check it
    signed ? ['HSET', `pode:gov:venv:${round.id}`, wallet, String(signed)] : ['HDEL', `pode:gov:venv:${round.id}`, wallet],
    ['EXPIRE', `pode:gov:venv:${round.id}`, Math.ceil((round.endsAt - now) / 1000) + 86400 * 400]]);
  const { decimals } = await mintInfo();
  const weight = toUi(BigInt(w), decimals);
  await enqueueMemo({ kind: 'vote', round: round.id, wallet, text: `council ${round.id} vote: ${wallet} ${prev ? `changed ${prev} -> ` : ''}${choice}, weight ${Math.floor(weight)}. voter sig ${signature}` });
  return { ok: true, round: round.id, choice, changed: prev && prev !== choice ? prev : null, weight };
}

export async function myVote(wallet) {
  const round = await current();
  if (!round) return null;
  const [s, l, v, m] = await Promise.all([redis(['HGET', K.snap(round.id), wallet]), redis(['HGET', LATE(round.id), wallet]), redis(['HGET', K.votes(round.id), wallet]), redis(['HGET', `pode:gov:vmemo:${round.id}`, wallet])]);
  const { decimals } = await mintInfo();
  const open = round.status === 'voting' && !s && (await anyHolder(round));
  const w = s || l;
  // open door and not voted yet: weight is whatever the wallet holds when it votes
  return { round: round.id, eligible: !!w || (open && !excludedReason(wallet)), weight: w ? toUi(BigInt(w), decimals) : null, weightAtVote: !w && open, openDoor: open || !!l, choice: v || null, memo: m || null };
}

/* ------------------------------------------------------------ close + carry out */

export function decide(t, round) {
  const total = BigInt(round.totalWeightRaw);
  const need = (total * BigInt(Math.round(round.quorumPct * 100))) / 10000n;
  if (t.voted === 0n || t.voted < need) return { winner: null, why: 'no quorum' };
  const sorted = CHOICES.map((c) => [c, t.totals[c]]).sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0));
  if (sorted[0][1] === sorted[1][1]) return { winner: null, why: 'tie' };
  return { winner: sorted[0][0] };
}

export async function lockIxs(amountRaw, unlockAt) {
  const { programId } = await mintInfo();
  const pode = podeAddress();
  const base = Keypair.generate();
  const client = new LockClient(conn(), 'confirmed');
  const cliff = new BN(Math.floor(unlockAt / 1000));
  const tx = await client.createVestingEscrowV2({
    base: base.publicKey,
    sender: pode,
    isSenderMultiSig: false,
    payer: pode,
    tokenMint: MINT,
    vestingStartTime: cliff,
    cliffTime: cliff,
    frequency: new BN(1),
    cliffUnlockAmount: new BN(amountRaw.toString()),
    amountPerPeriod: new BN(0),
    numberOfPeriod: new BN(0),
    recipient: pode, // unlocks back to pode's own wallet
    updateRecipientMode: 0, // NONE: nobody can redirect it
    cancelMode: 0, // NONE: nobody can cancel it
    tokenProgram: programId,
  });
  const escrow = lockSdk.deriveEscrow(base.publicKey);
  return { ixs: tx.instructions, base, escrow: escrow.toBase58() };
}

/** carry out the winning choice. returns what happened (or would have, in dryrun) */
export async function carryOut(round, winner, now = Date.now()) {
  if (POLICY.mode === 'off') return { done: false, why: 'pode\'s spending is switched off (PODE_SPEND_MODE=off). result recorded, nothing sent.' };
  if (await paused()) return { done: false, why: 'pode\'s spending is paused. result recorded, nothing sent.' };
  if (POLICY.mode === 'live' && !canSign()) return { done: false, why: 'pode can\'t sign (no PODE_SECRET_KEY). nothing sent.' };
  const { decimals } = await mintInfo();
  let raw = BigInt(round.budgetRaw);
  const bal = await podeBalances();
  if (bal.tokenRaw < raw) raw = bal.tokenRaw; // the wallet itself is always the hard cap
  if (raw <= 0n) return { done: false, why: 'pode\'s wallet is empty' };
  const amount = toUi(raw, decimals);
  const tag = `council round ${round.n}`;

  if (winner === 'burn') {
    const r = await execute('burn', [await burnIx(raw), memoIx(`pode: ${tag} voted burn. burning ${Math.floor(amount)} PODE.`, podeAddress())], { amount, reason: `${tag}: holders voted burn` });
    return { done: true, ...r };
  }
  if (winner === 'lock') {
    const unlockAt = now + round.lockDays * DAY;
    const l = await lockIxs(raw, unlockAt);
    const r = await execute('lock', [...l.ixs, memoIx(`pode: ${tag} voted lock. ${Math.floor(amount)} PODE locked until ${new Date(unlockAt).toISOString().slice(0, 10)}.`, podeAddress())], {
      amount, reason: `${tag}: holders voted lock`, extraSigners: [l.base], extra: { escrow: l.escrow, unlockAt },
    });
    return { done: true, ...r };
  }
  if (winner === 'airdrop') {
    try {
      const r = await setRound({ id: `council-${round.n}`, budget: Math.floor(amount), end: new Date(now + round.claimDays * DAY).toISOString() });
      await log({ type: 'airdrop_open', amount: r.budget, reason: `${tag}: holders voted airdrop`, round: r.id, dryrun: POLICY.mode === 'dryrun' || undefined });
      return { done: true, type: 'airdrop', airdropRound: r.id, amount: r.budget, claimUntil: now + round.claimDays * DAY, dryrun: POLICY.mode === 'dryrun' || undefined };
    } catch (e) {
      return { done: false, why: `airdrop couldn't open: ${String(e.message || e)}` };
    }
  }
  return { done: false, why: 'unknown choice' };
}

export async function closeRound(round, now = Date.now()) {
  const t = await tally(round);
  const d = decide(t, round);
  const { decimals } = await mintInfo();
  const result = {
    winner: d.winner, why: d.why || null,
    totals: Object.fromEntries(Object.entries(t.totals).map(([k, v]) => [k, toUi(v, decimals)])),
    counts: t.counts, voters: t.voters, voted: toUi(t.voted, decimals),
  };
  result.outcome = d.winner ? await carryOut(round, d.winner, now).catch((e) => ({ done: false, why: `failed: ${String(e.message || e).slice(0, 160)}` })) : { done: false, why: d.why };
  const closed = { ...round, status: 'closed', closedAt: now, result };
  const vh = await votesHash(round.id);
  const sh = await snapshotHash(round.id);
  closed.result.votesSha256 = vh.hash;
  closed.result.snapshotSha256 = sh.hash;
  await pipeline([['SET', K.cur, JSON.stringify(closed)], ['LPUSH', K.hist, JSON.stringify(closed)], ['LTRIM', K.hist, 0, 49]]);
  await log({ type: 'gov_result', round: round.id, winner: d.winner, why: result.why, amount: round.budget });
  const t2 = result.totals;
  const o = result.outcome || {};
  await enqueueMemo({ kind: 'close', round: round.id, text: `council ${round.id} closed. airdrop ${Math.floor(t2.airdrop)} / burn ${Math.floor(t2.burn)} / lock ${Math.floor(t2.lock)} from ${t.voters} wallets. ${d.winner ? `winner: ${d.winner}${o.dryrun ? ' (test mode, nothing sent)' : o.done ? '' : ' (not carried out)'}` : `nothing happens: ${d.why}`}. votes sha256 ${vh.hash}. snapshot sha256 ${sh.hash}.` });
  return closed;
}

/* ------------------------------------------------------------ the clock */

/* ------------------------------------------------------------ hold
 * The keeper can hold the council: the current vote still runs and closes, but no new round
 * opens until the keeper starts one from the desk. The first hold is put in place automatically,
 * with the reminder about Christmas, and after a start the weekly schedule carries on from there.
 */
const HOLD = 'pode:gov:hold';
const HOLD_SEEDED = 'pode:gov:hold:seeded';
export const FIRST_HOLD_NOTE = 'start round 2 after the christmas 3% unlock (dec 25), so the vote is on the bigger holdings.';

export async function getHold(now = Date.now()) {
  if (!(await redis(['GET', HOLD_SEEDED]))) {
    await redis(['SET', HOLD, JSON.stringify({ note: FIRST_HOLD_NOTE, since: now, by: 'set up' })]);
    await redis(['SET', HOLD_SEEDED, '1']);
  }
  const raw = await redis(['GET', HOLD]);
  try { return raw ? JSON.parse(raw) : null; } catch { return null; }
}

export async function setHold(note = '', now = Date.now()) {
  const hold = { note: String(note || '').slice(0, 300), since: now, by: 'keeper' };
  await redis(['SET', HOLD_SEEDED, '1']);
  await redis(['SET', HOLD, JSON.stringify(hold)]);
  return hold;
}

/** keeper pressed start: lift the hold and open the next round right away (if none is voting) */
export async function startNow(now = Date.now(), opts = {}) {
  await redis(['SET', HOLD_SEEDED, '1']);
  await redis(['DEL', HOLD]);
  return advance(now, { ...opts, force: true });
}

/**
 * Move the council along: close a vote that has ended, open the next one when it's due.
 * Safe to call often (cron, page loads); a short lock makes sure only one call acts.
 */
export async function advance(now = Date.now(), opts = {}) {
  if (!govActive()) return { active: false };
  const got = await redis(['SET', K.busy, String(now), 'NX', 'EX', 120]);
  if (got !== 'OK') return { busy: true };
  try {
    let round = await current();
    if (round && GOV.onchain && !round.openMemoQueued) {
      await memoOpen(round); // rounds opened before the on-chain record existed
      round = { ...round, openMemoQueued: true };
      await redis(['SET', K.cur, JSON.stringify(round)]);
    }
    if (round?.status === 'voting' && now >= round.endsAt) return { closed: await closeRound(round, now) };
    if (round?.status === 'voting') return { voting: round.id };
    if (!opts.force) {
      const hold = await getHold(now);
      if (hold) return { held: true, hold };
    }
    const last = round?.openedAt || 0;
    if (opts.force || now - last >= GOV.everyDays * DAY) return await openRound(now, opts);
    return { next: last + GOV.everyDays * DAY };
  } finally {
    await redis(['DEL', K.busy]);
  }
}

/** everything needed to re-check a round yourself: snapshot, votes with voter signatures, memo signatures */
export async function roundRecord(id) {
  if (!/^r\d+$/.test(String(id))) return null;
  const [snap, votes, sigs, vmemo, openSig, closeSig, venv, late] = await Promise.all([
    redis(['HGETALL', `pode:gov:snap:${id}`]), redis(['HGETALL', `pode:gov:votes:${id}`]), redis(['HGETALL', `pode:gov:vsig:${id}`]),
    redis(['HGETALL', `pode:gov:vmemo:${id}`]), redis(['GET', `pode:gov:memo:${id}:open`]), redis(['GET', `pode:gov:memo:${id}:close`]),
    redis(['HGETALL', `pode:gov:venv:${id}`]), redis(['HGETALL', LATE(id)]),
  ]);
  const obj = (f) => { const o = {}; for (let i = 0; i < (f || []).length; i += 2) o[f[i]] = f[i + 1]; return o; };
  const s = obj(snap); const v = obj(votes); const g = obj(sigs); const m = obj(vmemo); const e = obj(venv);
  return {
    round: id,
    howToVerify: 'snapshot sha256 = sha256 of "wallet:rawweight" lines sorted by wallet, joined by \\n. votes sha256 = sha256 of "wallet:choice:voterSignature" lines sorted by wallet. each voterSignature is an ed25519 signature by the wallet over the message in voteMessage, or, where signedEnvelope is given, over those bytes (a solana off-chain message whose text is that vote message).',
    voteMessageTemplate: 'pode council round <n> (<id>): I vote <choice>. wallet <wallet>',
    memos: { open: openSig || null, close: closeSig || null },
    snapshot: Object.entries(s).map(([wallet, rawWeight]) => ({ wallet, rawWeight })).sort((a, b) => (a.wallet < b.wallet ? -1 : 1)),
    // open-door rounds only: wallets outside the snapshot that voted, weighted by their balance when they first voted
    lateWeights: Object.entries(obj(late)).map(([wallet, rawWeight]) => ({ wallet, rawWeight })).sort((a, b) => (a.wallet < b.wallet ? -1 : 1)),
    votes: Object.entries(v).map(([wallet, choice]) => ({ wallet, choice, voterSignature: g[wallet] || null, ...(e[wallet] ? { signedEnvelope: e[wallet] } : {}), memo: m[wallet] || null })).sort((a, b) => (a.wallet < b.wallet ? -1 : 1)),
  };
}

/** what the room shows */
export async function publicGov() {
  const round = await current();
  if (!round) return { active: govActive(), config: publicConfig(), round: null, history: [] };
  const { decimals } = await mintInfo();
  let live = null;
  if (round.status === 'voting') {
    const t = await tally(round);
    live = { totals: Object.fromEntries(Object.entries(t.totals).map(([k, v]) => [k, toUi(v, decimals)])), counts: t.counts, voters: t.voters, voted: toUi(t.voted, decimals) };
  }
  const { budgetRaw, totalWeightRaw, ...pub } = round;
  const [openMemo, closeMemo] = await Promise.all([redis(['GET', `pode:gov:memo:${round.id}:open`]), redis(['GET', `pode:gov:memo:${round.id}:close`])]);
  const held = !!(await getHold());
  const openDoor = round.status === 'voting' ? await anyHolder(round) : !!(await redis(['GET', ANY(round.id)]));
  return {
    active: govActive(), config: publicConfig(), round: { ...pub, live, quorumWeight: round.totalWeight * (round.quorumPct / 100), memos: { open: openMemo, close: closeMemo } },
    held, openDoor,
    nextOpen: round.status === 'closed' && !held ? round.openedAt + GOV.everyDays * DAY : null,
    history: (await history(5)).map(({ budgetRaw: _b, totalWeightRaw: _t, ...h }) => h),
  };
}

export function publicConfig() {
  return { ...GOV, spendMode: POLICY.mode, sizeBands: AIRDROP.sizeBands, payTiers: AIRDROP.payTiers, minDays: AIRDROP.minDays, fullDays: AIRDROP.fullDays, maxMult: AIRDROP.maxMult };
}
