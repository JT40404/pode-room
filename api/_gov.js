// Pode's council: holders vote on what each round does with a slice of pode's wallet.
//
//   every GOV_EVERY_DAYS pode opens a round on his own:
//     budget  = GOV_ROUND_PCT % of the PODE in his wallet (capped by GOV_ROUND_MAX_TOKENS)
//     snapshot of every holder with >= the minimum (AIRDROP_MIN_HOLD, default 1M)
//   for GOV_VOTE_HOURS holders vote: airdrop, burn, lock, or liquidity (lp, from round 2 on)
//     weight = balance in the snapshot, so moving tokens to another wallet mid-vote adds nothing
//     voting needs a connected wallet (signed sign-in); one vote per wallet, changeable until close
//   at close:
//     no quorum (GOV_QUORUM_PCT % of snapshot weight) or a tie -> nothing happens, tokens stay
//     airdrop -> an airdrop round with that budget opens for GOV_CLAIM_DAYS (claims sized by
//                market cap tier x hold time x holding band, see _airdrop.js)
//     burn    -> pode burns the budget
//     lp      -> pode adds the budget as liquidity on Lean AMM v2 (keeper signs, pode verifies; see below)
//     lock    -> rounds opened with GOV_LOCK_VENUE=lean (the default from round 2 on): code plans a
//                PODE-only Lean AMM v2 position, time-locked for GOV_LOCK_DAYS; the keeper signs it on
//                leanclient.app with pode's wallet, then pode checks the transaction on-chain and records it.
//                older rounds (no lockVenue): Jupiter Lock for GOV_LOCK_DAYS, unlocking back to pode's
//                wallet; nobody (pode included) can cancel it or change the recipient
//
// The AI decides none of this. The schedule, the budget, the tally and every amount come from
// these settings and the votes; PODE_SPEND_MODE (off / dryrun / live) still gates every send.
import { Keypair, PublicKey } from '@solana/web3.js';
import BN from 'bn.js';
import { hasRedis, redis, pipeline } from './_lib.js';
import { POLICY, execute, log } from './_treasury.js';
import { paused } from './_judgment.js';
import {
  conn, MINT, mintInfo, podeAddress, podeBalances, burnIx, memoIx, rewardIx, short, toRaw, toUi, chainEnabled, canSign,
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

/** the options a new round opens with: GOV_CHOICES (comma list) if set, otherwise all of them */
export function ballot() {
  const want = String(process.env.GOV_CHOICES || '').split(/[\s,]+/).filter((c) => CHOICES.includes(c));
  const list = want.length ? want : CHOICES;
  return list.filter((c) => c !== 'lp' || GOV.lp);
}

/** a keeper setting from the environment: a number inside [lo, hi], or null when it isn't set */
function envNum(k, lo, hi) {
  const v = process.env[k];
  if (v == null || v === '' || !Number.isFinite(Number(v))) return null;
  return Math.min(Math.max(lo, Number(v)), hi);
}

export const CHOICES = ['airdrop', 'burn', 'lock', 'lp', 'keep', 'beanback', 'mainpool', 'drip', 'bounty'];
const OLD_CHOICES = ['airdrop', 'burn', 'lock']; // rounds opened before liquidity was an option
export const CHOICE_WORD = { airdrop: 'airdrop', burn: 'burn', lock: 'lock', lp: 'liquidity', keep: 'keep', beanback: 'bean back', mainpool: 'deepen the pool', drip: 'drip', bounty: 'bounty' };
const choiceWords = (round) => choicesOf(round).map((c) => CHOICE_WORD[c]).join(', ').replace(/, ([^,]*)$/, ' or $1');
/** the options a round was opened with (fixed at open, so a running vote never changes) */
export const choicesOf = (round) => (Array.isArray(round?.choices) && round.choices.length ? round.choices.filter((c) => CHOICES.includes(c)) : OLD_CHOICES);
export const GOV = {
  enabled: (process.env.GOV_ENABLED || 'off').toLowerCase() === 'on',
  everyDays: Math.max(1, num('GOV_EVERY_DAYS', 7)),
  voteHours: Math.min(Math.max(1, num('GOV_VOTE_HOURS', 48)), 24 * 14),
  roundPct: Math.min(Math.max(0, num('GOV_ROUND_PCT', 2)), 25), // never more than a quarter of the wallet per round
  roundMaxTokens: num('GOV_ROUND_MAX_TOKENS', 0), // 0 = only the % applies
  quorumPct: Math.min(Math.max(0, num('GOV_QUORUM_PCT', 5)), 100),
  lockDays: Math.max(1, num('GOV_LOCK_DAYS', 90)),
  lockVenue: (process.env.GOV_LOCK_VENUE || 'lean').toLowerCase() === 'jupiter' ? 'jupiter' : 'lean',
  lp: (process.env.GOV_LP || 'on').toLowerCase() !== 'off', // offer 'add liquidity on Lean AMM' in new rounds
  resetVotes: String(process.env.GOV_RESET_VOTES || '').trim(), // a round id: clear that round's votes once, same closing time, any holder can vote
  // add the full ballot to the round that's voting now (once, on the record): GOV_ADD_TO_OPEN=on (GOV_LP_ADD_TO_OPEN=on still works)
  lpToOpenRound: (process.env.GOV_ADD_TO_OPEN || process.env.GOV_LP_ADD_TO_OPEN || 'off').toLowerCase() === 'on',
  // the lean lock's pool settings live only in the environment (keeper-only, no defaults in code)
  leanFeePct: envNum('GOV_LEAN_FEE_PCT', 0.05, 89),
  leanRangeMult: envNum('GOV_LEAN_RANGE_MULT', 1.1, 1000),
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
  await enqueueMemo({ kind: 'open', round: round.id, text: `council ${round.id} open. ${Math.floor(round.budget)} PODE on the table. ${sh.count} wallets can vote, weight ${Math.floor(round.totalWeight)}. snapshot sha256 ${sh.hash}. closes ${new Date(round.endsAt).toISOString().slice(0, 16)}Z. ${choicesOf(round).map((c) => CHOICE_WORD[c]).join(' / ')}.` });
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
// open-door rounds: what each voter finally counts for, checked against their balance at close
const FINAL = (id) => `pode:gov:final:${id}`;
const FINAL_DONE = (id) => `pode:gov:final:${id}:done`;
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

/**
 * keeper reset of an open (test) round, at most once per round: every vote is cleared, the closing
 * time stays the same, and any wallet holding PODE can vote (weight fixed at its first vote).
 * the votes already written on-chain stay there; a memo marks the reset so the record adds up.
 */
export async function resetVotes(round, now = Date.now()) {
  if (!round || round.status !== 'voting') return { reset: false, why: 'no vote is open' };
  if ((await redis(['SET', `pode:gov:reset:${round.id}`, String(now), 'NX'])) !== 'OK') return { reset: false, why: 'already reset' };
  await pipeline([
    ['DEL', K.votes(round.id)], ['DEL', `pode:gov:vsig:${round.id}`], ['DEL', `pode:gov:venv:${round.id}`],
    ['DEL', `pode:gov:changes:${round.id}`], ['DEL', LATE(round.id)], ['DEL', FINAL(round.id)], ['DEL', FINAL_DONE(round.id)], ['DEL', `pode:gov:vmemo:${round.id}`],
    ['SET', ANY_SEEDED, '1'], ['SET', ANY(round.id), '1'],
  ]);
  const next = { ...round, votesResetAt: now };
  await redis(['SET', K.cur, JSON.stringify(next)]);
  await log({ type: 'gov_reset', round: round.id });
  await enqueueMemo({ kind: 'reset', round: round.id, text: `council ${round.id} (test round): every vote so far is cleared. voting reopens for any wallet holding PODE. closes at the same time, ${new Date(round.endsAt).toISOString().slice(0, 16)}Z. vote memos before this one no longer count.` });
  return { reset: true, round: round.id };
}

/** a wallet's PODE right now, across all its token accounts */
export async function liveBalanceRaw(wallet, { connection = conn() } = {}) {
  const r = await withBackoff(() => connection.getParsedTokenAccountsByOwner(new PublicKey(wallet), { mint: MINT }, 'confirmed'));
  return (r?.value || []).reduce((a, x) => a + BigInt(x.account?.data?.parsed?.info?.tokenAmount?.amount || 0), 0n);
}

/**
 * Open-door rounds only. Weights are fixed when someone votes, so PODE moved to another wallet
 * mid-round could vote twice. At close every voter counts for the smaller of their fixed weight and
 * what they hold right then: a token can only be in one wallet at that moment, so it counts once.
 * Works in chunks and remembers progress, so a big round finishes over a few runs. Throws if it
 * runs out of time or can't read a balance: the round then simply closes on the next run.
 */
export async function closeWeights(round, { balance = liveBalanceRaw, budgetMs = 40_000 } = {}) {
  if (await redis(['GET', FINAL_DONE(round.id)])) return { done: true };
  const lateN = Number(await redis(['HLEN', LATE(round.id)])) || 0;
  if (!lateN && !(await anyHolder(round))) return { skipped: true };
  const votes = (await redis(['HKEYS', K.votes(round.id)])) || [];
  const started = Date.now();
  let checked = 0;
  for (let i = 0; i < votes.length; i += 5) {
    if (Date.now() - started > budgetMs) throw new Error(`close check: ${i}/${votes.length} voters checked, continuing next run`);
    const chunk = votes.slice(i, i + 5);
    const have = await redis(['HMGET', FINAL(round.id), ...chunk]);
    const todo = chunk.filter((_, j) => have?.[j] == null);
    if (!todo.length) continue;
    const [snaps, lates] = await Promise.all([redis(['HMGET', K.snap(round.id), ...todo]), redis(['HMGET', LATE(round.id), ...todo])]);
    const lives = await Promise.all(todo.map((w) => balance(w)));
    const set = [];
    todo.forEach((w, j) => {
      const fixed = BigInt(snaps?.[j] || lates?.[j] || 0);
      const live = BigInt(lives[j] ?? 0);
      set.push(w, (fixed < live ? fixed : live).toString());
    });
    await pipeline([['HSET', FINAL(round.id), ...set], ['EXPIRE', FINAL(round.id), 86400 * 400]]);
    checked += todo.length;
  }
  await redis(['SET', FINAL_DONE(round.id), '1', 'EX', 86400 * 400]);
  return { done: true, checked };
}

/** sum of snapshot weight per choice (plus fixed late weights in an open-door round; balance-checked weights once it closes) */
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
    if (await redis(['GET', FINAL_DONE(round.id)])) {
      const fin = await redis(['HMGET', FINAL(round.id), ...pairs.map(([w]) => w)]);
      fin.forEach((x, i) => { weights[i] = x || null; });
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
  // whatever earlier rounds rolled over (keep, unclaimed prizes) joins this budget, never past a quarter of the wallet
  const carry = BigInt((await redis(['GET', MK.carry])) || 0);
  const carried = carry > 0n ? (budgetRaw + carry > bal.tokenRaw / 4n ? (bal.tokenRaw / 4n > budgetRaw ? bal.tokenRaw / 4n - budgetRaw : 0n) : carry) : 0n;
  budgetRaw += carried;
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
    lockVenue: GOV.lockVenue, // fixed when the round opens, so voters always know where a lock goes
    carriedIn: carried > 0n ? toUi(carried, decimals) : undefined,
    choices: ballot(),
    claimDays: GOV.claimDays,
  };
  await redis(['SET', K.cur, JSON.stringify(round)]);
  if (carried > 0n) await redis(['DECRBY', MK.carry, carried.toString()]);
  await log({ type: 'gov_open', round: id, amount: round.budget, holders: round.holders, lp: round.choices.includes('lp') || undefined });
  await memoOpen(round);
  round.openMemoQueued = true;
  await redis(['SET', K.cur, JSON.stringify(round)]);
  return { opened: round };
}

/* ------------------------------------------------------------ vote */

export async function castVote(wallet, choice, now = Date.now(), { signature, signed } = {}) {
  const round = await current();
  if (!round || round.status !== 'voting') return { ok: false, reason: 'no vote is open right now' };
  if (!choicesOf(round).includes(choice)) return { ok: false, reason: `pick ${choiceWords(round)}` };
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
  const sorted = choicesOf(round).map((c) => [c, t.totals[c]]).sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0));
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

/* ------------------------------------------------------------ lean: locks and liquidity
 * Two council options land on Lean AMM v2:
 *   lock -> a time-locked position nobody can pull early (replaces Jupiter Lock from round 2 on)
 *   lp   -> pode adds the budget as liquidity in a pool and earns its trading fees
 * Pode's Lean access is read-only: code writes the exact plan from keeper settings (fee, range,
 * funding, lock), the keeper signs it on leanclient.app with pode's wallet, and pode checks the
 * signed transaction on-chain before recording it. The settings are keeper-only: never in the
 * public feed, the public text or the memos. Nothing here signs or sends a Lean transaction.
 */
export const LEAN_V2_PROGRAM = 'E7t84KhzNoYonT5UmzYKPVvW3WJKazj2Q34A1fhiCDJs';
const LK = { plan: (id) => `pode:gov:leanlock:${id}`, list: 'pode:gov:leanlocks', sig: (s) => `pode:gov:leanlock:sig:${s}` };
const FUNDING = { one: 'PODE only (no SOL from pode\'s wallet)', sol: 'PODE + SOL (pode\'s wallet adds matching SOL)' };
// keeper settings for each kind, from env. kept out of publicConfig()
export const LEAN_SET = {
  lock: { funding: 'one', feePct: GOV.leanFeePct, rangeMult: GOV.leanRangeMult, lock: 'time' },
  lp: {
    funding: ['one', 'sol'].includes(process.env.GOV_LP_FUNDING) ? process.env.GOV_LP_FUNDING : null,
    feePct: envNum('GOV_LP_FEE_PCT', 0.05, 89),
    rangeMult: envNum('GOV_LP_RANGE_MULT', 1.1, 1000),
    lock: ['none', 'time'].includes(process.env.GOV_LP_LOCK) ? process.env.GOV_LP_LOCK : null,
    lockDays: envNum('GOV_LP_LOCK_DAYS', 1, 3650),
  },
};
// keeper settings for the other options (env only, kept out of publicConfig())
export const MORE_SET = {
  dripDays: envNum('GOV_DRIP_DAYS', 2, 365), // drip: days a claim is paid out over
  bountyDays: envNum('GOV_BOUNTY_DAYS', 1, 60), // bounty: how long the contest runs
  bountySplit: String(process.env.GOV_BOUNTY_SPLIT || '').split(/[\s,]+/).map(Number).filter((x) => x > 0), // bounty: % to 1st, 2nd, 3rd...
  beanbackMax: envNum('GOV_BEANBACK_MAX', 1, 500), // bean back: most wallets paid (largest feeders first)
};
export function settingsMissing(kind) {
  if (kind === 'lock' || kind === 'lp' || kind === 'mainpool') return leanMissing(kind);
  if (kind === 'drip') return MORE_SET.dripDays == null ? ['GOV_DRIP_DAYS'] : [];
  if (kind === 'bounty') return [MORE_SET.bountyDays == null && 'GOV_BOUNTY_DAYS', !MORE_SET.bountySplit.length && 'GOV_BOUNTY_SPLIT'].filter(Boolean);
  if (kind === 'beanback') return MORE_SET.beanbackMax == null ? ['GOV_BEANBACK_MAX'] : [];
  return [];
}

/** which keeper settings are missing for a kind (a plan can't be written until they're set) */
export function leanMissing(kind) {
  if (kind === 'mainpool') return [];
  const set = LEAN_SET[kind];
  const need = kind === 'lock'
    ? [['GOV_LEAN_FEE_PCT', set.feePct], ['GOV_LEAN_RANGE_MULT', set.rangeMult]]
    : [['GOV_LP_FUNDING', set.funding], ['GOV_LP_FEE_PCT', set.feePct], ['GOV_LP_LOCK', set.lock],
      ...(set.funding === 'one' ? [['GOV_LP_RANGE_MULT', set.rangeMult]] : []), ...(set.lock === 'time' ? [['GOV_LP_LOCK_DAYS', set.lockDays]] : [])];
  return need.filter(([, v]) => v == null).map(([k]) => k);
}

export const PUMP_AMM_PROGRAM = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
export function leanLockTerms(round, raw, amount, now, { priceUsd = null, kind = 'lock', solPerPode = null } = {}) {
  if (kind === 'mainpool') {
    return {
      kind, round: round.id, n: round.n, status: 'awaiting keeper',
      amount, amountRaw: raw.toString(), unlockAt: null, plannedAt: now,
      venue: 'pump', program: PUMP_AMM_PROGRAM, fundingKey: 'both',
      funding: 'PODE + the matching SOL (the main pool takes both sides)',
      solNeeded: solPerPode ? amount * solPerPode : null,
      lock: 'no lock: it\'s a share of PODE\'s main pool, held by pode\'s wallet', owner: podeAddress()?.toBase58() || null,
    };
  }
  const set = LEAN_SET[kind];
  const timeLocked = set.lock === 'time';
  const days = kind === 'lock' ? round.lockDays : set.lockDays;
  const unlockAt = timeLocked ? now + days * DAY : null;
  return {
    kind, round: round.id, n: round.n, status: 'awaiting keeper',
    amount, amountRaw: raw.toString(), unlockAt, plannedAt: now,
    venue: 'lean', program: LEAN_V2_PROGRAM,
    funding: FUNDING[set.funding], fundingKey: set.funding,
    range: set.funding === 'one'
      ? { from: 'today\'s price', toMult: set.rangeMult, priceUsdAtPlan: priceUsd, topUsd: priceUsd ? priceUsd * set.rangeMult : null }
      : { full: true },
    feePct: set.feePct,
    lock: timeLocked ? `time lock: the whole position unlocks at once on ${new Date(unlockAt).toISOString().slice(0, 10)} (cliff, no earlier release)` : 'no lock: the position stays adjustable and withdrawable by pode\'s wallet',
    owner: podeAddress()?.toBase58() || null,
  };
}

export function leanLockSteps(t) {
  if (t.kind === 'mainpool') {
    return [
      'open pump.fun, go to PODE\'s main pool (PODE / SOL on PumpSwap) and connect pode\'s wallet',
      `add liquidity: exactly ${Math.floor(t.amount).toLocaleString('en-US')} PODE, plus the SOL the pool asks for${t.solNeeded ? ` (about ${t.solNeeded.toFixed(3)} SOL at plan time; pode's wallet needs that much free)` : ''}`,
      'check the program is PumpSwap (pAMMB…fXEA) before signing, then sign',
      'paste the transaction signature below. pode checks it on-chain and records it',
    ];
  }
  return [
    'open leanclient.app and connect pode\'s wallet (the position NFT has to land in pode\'s wallet)',
    t.fundingKey === 'sol'
      ? `create a v2 pool: PODE / SOL, full range, with exactly ${Math.floor(t.amount).toLocaleString('en-US')} PODE and the matching SOL from pode's wallet`
      : `create a v2 pool: PODE / SOL, funded with PODE only, exactly ${Math.floor(t.amount).toLocaleString('en-US')} PODE`,
    ...(t.range?.full ? [] : [`range: from today's price up to ${t.range.toMult}× today's price${t.range.topUsd ? ` (about $${t.range.topUsd.toPrecision(3)} per PODE at plan time)` : ''}`]),
    `swap fee: ${t.feePct}% fixed`,
    t.unlockAt ? `lock: time lock (vesting) with one cliff on ${new Date(t.unlockAt).toISOString().slice(0, 10)} releasing everything; no permanent lock` : 'lock: none (keeps the pool adjustable). no permanent lock',
    'check the program is Lean AMM v2 (E7t84…CDJs) before signing, then sign',
    'paste the transaction signature below. pode checks it on-chain and records it',
  ];
}

async function planLean(round, raw, amount, now, kind) {
  const missing = settingsMissing(kind);
  if (missing.length) {
    const hold = { kind, round: round.id, n: round.n, lockDays: round.lockDays, status: 'needs settings', missing, amount, amountRaw: raw.toString(), plannedAt: now, venue: 'lean' };
    await pipeline([['SET', LK.plan(round.id), JSON.stringify(hold)], ['LREM', LK.list, 0, round.id], ['LPUSH', LK.list, round.id], ['LTRIM', LK.list, 0, 19]]);
    await log({ type: kind, venue: 'lean', pending: true, amount, reason: `council round ${round.n}: holders voted ${kind === 'lp' ? 'liquidity' : 'lock'} (waiting on keeper settings)` });
    return { done: false, type: kind, venue: 'lean', pending: 'keeper settings', amount, why: 'the keeper hasn\'t set this option\'s pool settings yet. the result is recorded; nothing moves until they do.' };
  }
  const mk = await import('./_price.js').then((p) => p.getMarket()).catch(() => null);
  const t = leanLockTerms(round, raw, amount, now, { priceUsd: mk?.priceUsd || null, solPerPode: mk?.solPerPode || null, kind });
  if (POLICY.mode === 'dryrun') t.dryrun = true;
  await pipeline([['SET', LK.plan(round.id), JSON.stringify(t)], ['LREM', LK.list, 0, round.id], ['LPUSH', LK.list, round.id], ['LTRIM', LK.list, 0, 19]]);
  const tag = `council round ${round.n}`;
  if (kind === 'mainpool') {
    await log({ type: 'mainpool', pending: true, amount, reason: `${tag}: holders voted deepen the pool`, dryrun: t.dryrun });
    await enqueueMemo({ kind: 'mainpool', round: round.id, text: `council ${round.id} voted deepen the pool: ${Math.floor(amount)} PODE goes into PODE's main pool. pode records the transaction when it lands.${t.dryrun ? ' (test mode)' : ''}` });
    return { done: true, type: kind, venue: 'pump', pending: 'keeper signs on pump.fun', amount, dryrun: t.dryrun };
  }
  if (kind === 'lock') {
    await log({ type: 'lock', venue: 'lean', pending: true, amount, unlockAt: t.unlockAt, reason: `${tag}: holders voted lock`, dryrun: t.dryrun });
    await enqueueMemo({ kind: 'leanlock', round: round.id, text: `council ${round.id} voted lock: ${Math.floor(amount)} PODE gets locked on Lean AMM until ${new Date(t.unlockAt).toISOString().slice(0, 10)}. pode records the transaction when it lands.${t.dryrun ? ' (test mode)' : ''}` });
  } else {
    await log({ type: 'lp', venue: 'lean', pending: true, amount, reason: `${tag}: holders voted liquidity`, dryrun: t.dryrun });
    await enqueueMemo({ kind: 'leanlp', round: round.id, text: `council ${round.id} voted liquidity: ${Math.floor(amount)} PODE goes into a Lean AMM pool. pode records the transaction when it lands.${t.dryrun ? ' (test mode)' : ''}` });
  }
  return { done: true, type: kind, venue: 'lean', pending: 'keeper signs on leanclient.app', amount, unlockAt: t.unlockAt, dryrun: t.dryrun };
}

/** the lean plans that are waiting on the keeper (and recent finished ones) */
export async function leanLocks(n = 5) {
  if (!hasRedis) return [];
  const ids = (await redis(['LRANGE', LK.list, 0, n - 1])) || [];
  const vals = ids.length ? await pipeline(ids.map((id) => ['GET', LK.plan(id)])) : [];
  return vals.map(parse).filter(Boolean).map((t) => ({ kind: 'lock', ...t }));
}

/**
 * check the keeper's signed Lean transaction against the plan, straight from the chain:
 * confirmed without error, signed by pode's wallet, calls Lean AMM v2, and pode's PODE balance
 * dropped by the planned amount (within 1%). the lock and fee terms are set in Lean's form;
 * the keeper confirms those on leanclient.app.
 */
export async function verifyLeanLock(roundId, signature, { getTx = (s) => conn().getParsedTransaction(s, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' }) } = {}) {
  const raw0 = parse(await redis(['GET', LK.plan(String(roundId))]));
  if (!raw0) return { ok: false, reason: 'nothing on lean is planned for that round' };
  const t = { kind: 'lock', ...raw0 };
  if (t.status === 'locked' || t.status === 'done') return { ok: true, already: true, lock: t };
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(String(signature || ''))) return { ok: false, reason: 'that doesn\'t look like a transaction signature' };
  if ((await redis(['SET', LK.sig(signature), String(roundId), 'NX', 'EX', 86400 * 400])) !== 'OK') {
    const used = await redis(['GET', LK.sig(signature)]);
    if (used !== String(roundId)) return { ok: false, reason: 'that transaction was already used for another council action' };
  }
  const undo = () => redis(['DEL', LK.sig(signature)]);
  const tx = await getTx(String(signature)).catch(() => null);
  if (!tx) { await undo(); return { ok: false, reason: 'pode can\'t find that transaction yet. give it a minute and try again.' }; }
  if (tx.meta?.err) { await undo(); return { ok: false, reason: 'that transaction failed on-chain. nothing happened.' }; }
  const pode = podeAddress()?.toBase58();
  const keys = tx.transaction.message.accountKeys.map((k) => ({ key: k.pubkey?.toBase58?.() || String(k.pubkey || k), signer: !!k.signer }));
  if (!keys.some((k) => k.key === pode && k.signer)) { await undo(); return { ok: false, reason: 'pode\'s wallet didn\'t sign that transaction' }; }
  const progs = new Set([
    ...tx.transaction.message.instructions.map((i) => i.programId?.toBase58?.() || String(i.programId)),
    ...(tx.meta?.innerInstructions || []).flatMap((g) => g.instructions.map((i) => i.programId?.toBase58?.() || String(i.programId))),
  ]);
  const want0 = t.program || LEAN_V2_PROGRAM;
  if (!progs.has(want0)) { await undo(); return { ok: false, reason: `that transaction doesn't call ${want0 === PUMP_AMM_PROGRAM ? 'PumpSwap' : 'Lean AMM v2'}` }; }
  const mint = MINT.toBase58();
  const bal = (arr) => (arr || []).filter((b) => b.mint === mint && b.owner === pode).reduce((s, b) => s + BigInt(b.uiTokenAmount.amount), 0n);
  const moved = bal(tx.meta?.preTokenBalances) - bal(tx.meta?.postTokenBalances);
  const want = BigInt(t.amountRaw);
  if (moved * 100n < want * 99n || moved * 100n > want * 101n) {
    await undo();
    const { decimals } = await mintInfo();
    return { ok: false, reason: `pode's wallet sent ${toUi(moved > 0n ? moved : 0n, decimals).toLocaleString('en-US')} PODE in that transaction; the plan is ${Math.floor(t.amount).toLocaleString('en-US')}` };
  }
  const done = { ...t, status: t.kind === 'lock' ? 'locked' : 'done', signature: String(signature), lockedAt: (tx.blockTime || 0) * 1000 || Date.now(), movedRaw: moved.toString() };
  await redis(['SET', LK.plan(t.round), JSON.stringify(done)]);
  if (t.kind === 'mainpool') {
    await log({ type: 'mainpool', amount: t.amount, sig: String(signature), reason: `council round ${t.n}: main pool deposit recorded`, dryrun: t.dryrun });
    await enqueueMemo({ kind: 'mainpool-done', round: t.round, text: `council ${t.round} deepen the pool done: ${Math.floor(t.amount)} PODE added to PODE's main pool. tx ${signature}` });
  } else if (t.kind === 'lock') {
    await log({ type: 'lock', venue: 'lean', amount: t.amount, unlockAt: t.unlockAt, sig: String(signature), reason: `council round ${t.n}: lean lock recorded`, dryrun: t.dryrun });
    await enqueueMemo({ kind: 'leanlock-done', round: t.round, text: `council ${t.round} lock done: ${Math.floor(t.amount)} PODE locked on Lean AMM until ${new Date(t.unlockAt).toISOString().slice(0, 10)}. tx ${signature}` });
  } else {
    await log({ type: 'lp', venue: 'lean', amount: t.amount, sig: String(signature), reason: `council round ${t.n}: lean liquidity recorded`, dryrun: t.dryrun });
    await enqueueMemo({ kind: 'leanlp-done', round: t.round, text: `council ${t.round} liquidity done: ${Math.floor(t.amount)} PODE added to a Lean AMM pool. tx ${signature}` });
  }
  return { ok: true, lock: done };
}

/** keeper: which options on the ballot can't run yet because a setting is missing */
async function settingsWarnings() {
  const out = [];
  for (const c of ballot()) {
    const miss = settingsMissing(c);
    if (miss.length) out.push({ t: 'p', tone: 'warn', text: `"${CHOICE_WORD[c]}" is on the ballot but not set up: ${miss.join(', ')} isn't set in vercel. if it wins before then, the budget rolls into the next round${['lock', 'lp'].includes(c) ? ' (lock and liquidity hold the plan instead)' : ''}.` });
  }
  return out;
}

/** keeper desk blocks for pending lean plans (drawn by the council panel's generic desk renderer) */
export async function leanLockDesk() {
  const all = await leanLocks(5);
  const isDone = (t) => t.status === 'locked' || t.status === 'done';
  const pending = all.filter((t) => !isDone(t));
  const warn = await settingsWarnings();
  if (!all.length) return warn.length ? { id: 'leanlock', title: 'council (keeper signs) · settings needed', blocks: warn } : null;
  const blocks = [...(await settingsWarnings())];
  blocks.push({ t: 'p', tone: 'note', text: 'council locks and liquidity go to Lean AMM (the main pool option goes to PumpSwap). pode plans each one from your settings (only you see them); you sign it on leanclient.app with pode\'s wallet; pode checks the transaction on-chain and records it. pode never signs these himself.' });
  for (const t of pending.filter((x) => x.status === 'needs settings')) {
    blocks.push({ t: 'p', tone: 'warn', text: `round ${t.n} voted ${t.kind === 'lp' ? 'liquidity' : 'lock'} (${Math.floor(t.amount).toLocaleString('en-US')} PODE), but these settings aren't set in vercel: ${t.missing.join(', ')}. set them and redeploy, then press the button.` });
    blocks.push({ t: 'button', action: 'replan', label: `write round ${t.n}'s plan now`, fields: { round: t.round } });
  }
  for (const t of pending.filter((x) => x.status !== 'needs settings')) {
    const what = t.kind === 'mainpool' ? `add ${Math.floor(t.amount).toLocaleString('en-US')} PODE to PODE's main pool` : t.kind === 'lp' ? `add ${Math.floor(t.amount).toLocaleString('en-US')} PODE as liquidity` : `lock ${Math.floor(t.amount).toLocaleString('en-US')} PODE until ${new Date(t.unlockAt).toISOString().slice(0, 10)}`;
    blocks.push({ t: 'h', text: `round ${t.n}: ${what}${t.dryrun ? ' (test mode: the vote result is real, but you don\'t have to sign anything yet)' : ''}` });
    blocks.push({ t: 'list', items: leanLockSteps(t) });
    blocks.push(t.kind === 'mainpool' ? { t: 'link', href: `https://pump.fun/coin/${MINT.toBase58()}`, text: 'open PODE on pump.fun ↗' } : { t: 'link', href: 'https://leanclient.app/', text: 'open leanclient.app ↗' });
    blocks.push({ t: 'form', action: 'verify', submit: 'check it on-chain', fields: [{ name: 'round', label: 'round', type: 'text', value: t.round }, { name: 'signature', label: 'transaction signature', type: 'text', placeholder: 'paste it from your wallet or solscan' }] });
  }
  const done = all.filter(isDone);
  if (done.length) blocks.push({ t: 'table', head: ['round', 'what', 'PODE', 'unlocks', 'tx'], rows: done.map((t) => [t.n, { lp: 'liquidity', mainpool: 'main pool', lock: 'lock' }[t.kind] || t.kind, Math.floor(t.amount).toLocaleString('en-US'), t.unlockAt ? new Date(t.unlockAt).toISOString().slice(0, 10) : '—', `${t.signature.slice(0, 8)}…`]) });
  return { id: 'leanlock', title: `council (keeper signs)${pending.length ? ` · ${pending.length} waiting on you` : ''}`, blocks };
}

export async function leanLockAct(action, f = {}) {
  if (action === 'replan') {
    const t = parse(await redis(['GET', LK.plan(String(f.round || ''))]));
    if (!t || t.status !== 'needs settings') return { ok: false, reason: 'nothing is waiting on settings for that round' };
    const missing = settingsMissing(t.kind);
    if (missing.length) return { ok: false, reason: `still not set: ${missing.join(', ')}` };
    await planLean({ id: t.round, n: t.n, lockDays: t.lockDays ?? GOV.lockDays }, BigInt(t.amountRaw), t.amount, Date.now(), t.kind);
    return { ok: true, toast: 'plan written', refresh: true };
  }
  if (action !== 'verify') return { ok: false, reason: 'unknown action' };
  const r = await verifyLeanLock(String(f.round || ''), String(f.signature || '').trim());
  return r.ok ? { ok: true, toast: r.already ? 'already recorded' : 'checked on-chain and recorded.', refresh: true } : { ok: false, reason: r.reason };
}

/* ------------------------------------------------------------ keep, bean back, drip, bounty
 * keep      -> nothing moves; the budget is added to the next round's
 * beanback  -> the budget is split among wallets that fed pode golden beans since the last round
 *              closed, in proportion to what they fed (SOL feeds counted at the PODE/SOL price)
 * drip      -> an airdrop round whose claims pay out a slice a day (see _vest.js)
 * bounty    -> a contest thread on /b/; holders vote entries; the top entries are paid by split
 * Payouts go through one queue, a few per run, each through the treasury executor (test mode logs).
 */
const MK = {
  carry: 'pode:gov:carry', payq: 'pode:gov:payq', payLock: 'pode:gov:paylock',
  fedTok: 'pode:gov:fed:tok', fedSol: 'pode:gov:fed:sol',
  bounty: (id) => `pode:gov:bounty:${id}`, bounties: 'pode:gov:bounties', bvotes: (id) => `pode:gov:bvotes:${id}`,
};

/** a feed came in: remember who fed and how much, for bean back */
export async function recordFeed(feed) {
  if (!hasRedis || !feed?.from) return;
  // only fresh feeds count: an old transaction submitted late can't be counted into this round
  if (feed.ts && Date.now() - Number(feed.ts) > 3 * 86400e3) return;
  const raw = feed.amountRaw ? String(feed.amountRaw) : String(Math.round(Number(feed.amount || 0) * (feed.kind === 'sol' ? 1e9 : 1)));
  await redis(['HINCRBY', feed.kind === 'sol' ? MK.fedSol : MK.fedTok, feed.from, raw]);
}

/** who fed since the last close, as PODE-raw weights (largest first) */
export async function feeders(roundId, { solPerPode = null, decimals = 6 } = {}) {
  const flat = (arr) => { const o = {}; for (let i = 0; i < (arr || []).length; i += 2) o[arr[i]] = BigInt(arr[i + 1]); return o; };
  const tok = flat(await redis(['HGETALL', `${MK.fedTok}:${roundId}`]));
  const sol = flat(await redis(['HGETALL', `${MK.fedSol}:${roundId}`]));
  const w = { ...tok };
  if (solPerPode > 0) {
    const per = BigInt(Math.round((10 ** decimals) / solPerPode)); // PODE-raw per SOL
    for (const [k, lamports] of Object.entries(sol)) w[k] = (w[k] || 0n) + (lamports * per) / 1_000_000_000n;
  }
  return Object.entries(w).filter(([, v]) => v > 0n).sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0));
}

/** split raw by weights; integer math, the dust goes to the first */
export function prorata(raw, entries) {
  const total = entries.reduce((a, [, v]) => a + v, 0n);
  if (total <= 0n) return [];
  const out = entries.map(([k, v]) => [k, (raw * v) / total]);
  const dust = raw - out.reduce((a, [, v]) => a + v, 0n);
  if (out.length) out[0][1] += dust;
  return out.filter(([, v]) => v > 0n);
}

async function addCarry(raw, why) {
  const v = BigInt((await redis(['INCRBY', MK.carry, raw.toString()])) || 0);
  await log({ type: 'gov_carry', amountRaw: raw.toString(), reason: why });
  return v;
}

/** queue payouts; they go out a few at a time from advance() */
async function queuePayouts(items, round, why) {
  if (!items.length) return 0;
  await pipeline(items.map(([wallet, raw]) => ['RPUSH', MK.payq, JSON.stringify({ wallet, raw: raw.toString(), round: round.id, n: round.n, why })]));
  return items.length;
}

/** pay up to `max` queued payouts. anything that can't be paid (no token account) rolls into the next round */
export async function flushPayouts(max = 4, { decimalsFn = mintInfo } = {}) {
  if (!hasRedis || POLICY.mode === 'off' || (await paused())) return { paid: 0 };
  if ((await redis(['SET', MK.payLock, '1', 'NX', 'EX', 90])) !== 'OK') return { busy: true };
  let paid = 0;
  try {
    const { decimals } = await decimalsFn();
    for (let i = 0; i < max; i++) {
      const s = await redis(['LPOP', MK.payq]);
      if (!s) break;
      const p = JSON.parse(s);
      const raw = BigInt(p.raw);
      const ix = await rewardIx(p.wallet, raw).catch(() => null);
      if (!ix) { await addCarry(raw, `council ${p.round} ${p.why}: ${short(p.wallet)} has no PODE account, rolled over`); continue; }
      const amount = toUi(raw, decimals);
      try {
        await execute('reward', [ix, memoIx(`pode: council ${p.round} ${p.why}. ${amount} beans to ${short(p.wallet)}.`, podeAddress())], { amount, to: p.wallet, reason: `council ${p.round}: ${p.why}` });
        paid++;
      } catch (e) {
        p.tries = (p.tries || 0) + 1;
        if (p.tries < 5) await redis(['RPUSH', MK.payq, JSON.stringify(p)]); else await addCarry(raw, `council ${p.round} ${p.why}: payout to ${short(p.wallet)} kept failing, rolled over`);
      }
    }
  } finally { await redis(['DEL', MK.payLock]); }
  return { paid };
}

/* ---------- bounty contests (a thread on /b/) */
export async function startBounty(round, raw, amount, now) {
  const b = await import('./_board.js');
  const endsAt = now + MORE_SET.bountyDays * DAY;
  const split = MORE_SET.bountySplit;
  const places = split.map((pct, i) => `${['1st', '2nd', '3rd', '4th', '5th'][i] || `#${i + 1}`} ${pct}%`).join(', ');
  const tid = await b.systemThread({
    subject: `council bounty: ${Math.floor(amount).toLocaleString('en-US')} PODE`,
    text: `the council voted bounty. ${Math.floor(amount).toLocaleString('en-US')} PODE goes to the best entries in this thread.\n>post your entry as a reply (art, memes, anything pode)\n>holders vote with the [vote] link on each entry. one vote per wallet\n>closes ${new Date(endsAt).toISOString().slice(0, 16).replace('T', ' ')} UTC\n>prizes: ${places} of the pot. unclaimed places roll into the next round\nwinners are paid to the wallet that posted the entry, so winning shows your wallet on-chain.`,
    contest: round.id, until: endsAt,
  }, now);
  const rec = { round: round.id, n: round.n, tid, potRaw: raw.toString(), pot: amount, split, startsAt: now, endsAt, settled: false };
  await pipeline([['SET', MK.bounty(round.id), JSON.stringify(rec)], ['LPUSH', MK.bounties, round.id], ['LTRIM', MK.bounties, 0, 19]]);
  return rec;
}

export async function bountyFor(tid) {
  const ids = (await redis(['LRANGE', MK.bounties, 0, 19])) || [];
  for (const id of ids) { const r = parse(await redis(['GET', MK.bounty(id)])); if (r && Number(r.tid) === Number(tid)) return r; }
  return null;
}

/** a holder votes for an entry (changeable until the contest ends) */
export async function bountyVote(wallet, no, now = Date.now(), { gate = null } = {}) {
  const b = await import('./_board.js');
  const f = await b.findPost(Number(no));
  if (!f || f.p.deleted || f.p.hidden || f.p.op) return { ok: false, reason: 'that\'s not an entry' };
  const rec = await bountyFor(f.tid);
  if (!rec) return { ok: false, reason: 'that post isn\'t in a bounty contest' };
  if (now >= rec.endsAt || rec.settled) return { ok: false, reason: 'this contest is closed' };
  if (f.p.at < rec.startsAt || f.p.at >= rec.endsAt) return { ok: false, reason: 'that post isn\'t an entry in this contest' };
  const author = await b.authorOf(Number(no));
  if (author === wallet) return { ok: false, reason: 'you can\'t vote for your own entry' };
  const g2 = gate ? await gate(wallet) : await b.canPost(wallet);
  if (!g2.ok) return { ok: false, reason: `voting takes what posting takes: ${g2.reason || 'a holder wallet'}` };
  await redis(['HSET', MK.bvotes(rec.round), wallet, String(no)]);
  return { ok: true, no: Number(no) };
}

export async function bountyTally(roundId) {
  const arr = (await redis(['HGETALL', MK.bvotes(roundId)])) || [];
  const counts = {};
  for (let i = 1; i < arr.length; i += 2) counts[arr[i]] = (counts[arr[i]] || 0) + 1;
  return counts;
}

/** close finished contests: rank entries by votes (earlier post wins a tie), queue the prizes */
export async function settleBounties(now = Date.now()) {
  const ids = (await redis(['LRANGE', MK.bounties, 0, 19])) || [];
  const b = await import('./_board.js');
  const out = [];
  for (const id of ids) {
    const rec = parse(await redis(['GET', MK.bounty(id)]));
    if (!rec || rec.settled || now < rec.endsAt) continue;
    if ((await redis(['SET', `pode:gov:bounty:settling:${id}`, '1', 'NX', 'EX', 300])) !== 'OK') continue;
    const counts = await bountyTally(id);
    const ranked = Object.entries(counts).map(([no, c]) => [Number(no), c]).sort((x, y) => y[1] - x[1] || x[0] - y[0]);
    const pot = BigInt(rec.potRaw);
    const winners = [];
    for (const [no] of ranked) {
      if (winners.length >= rec.split.length) break;
      const f = await b.findPost(no);
      const w = await b.authorOf(no);
      if (!f || f.p.deleted || f.p.hidden || !w || (await b.isBanned(w))) continue;
      winners.push({ no, wallet: w, votes: counts[no] });
    }
    const pays = winners.map((x, i) => [x.wallet, (pot * BigInt(Math.round(rec.split[i] * 100))) / 10000n]);
    const paid = pays.reduce((a, [, v]) => a + v, 0n);
    await queuePayouts(pays.filter(([, v]) => v > 0n), { id, n: rec.n }, 'bounty prize');
    if (pot > paid) await addCarry(pot - paid, `council ${id} bounty: unclaimed places`);
    const done = { ...rec, settled: true, settledAt: now, winners: winners.map((x, i) => ({ ...x, wallet: undefined, place: i + 1, pct: rec.split[i] })) };
    await redis(['SET', MK.bounty(id), JSON.stringify(done)]);
    await b.endContest(rec.tid, now).catch(() => {});
    await log({ type: 'bounty_done', round: id, winners: winners.length, amountRaw: paid.toString() });
    await enqueueMemo({ kind: 'bounty-done', round: id, text: `council ${id} bounty closed: ${winners.length ? winners.map((x, i) => `#${i + 1} No.${x.no} (${x.votes} votes)`).join(', ') : 'no entries'}. prizes queued; anything unclaimed rolls into the next round.` });
    out.push(id);
  }
  return out;
}

/** carry out the winning choice. returns what happened (or would have, in dryrun) */
export async function carryOut(round, winner, now = Date.now()) {
  if (winner === 'keep') {
    // moves nothing, so it doesn't depend on spending being on
    const raw = BigInt(round.budgetRaw);
    const total = await addCarry(raw, `council round ${round.n}: holders voted keep`);
    const { decimals } = await mintInfo();
    await enqueueMemo({ kind: 'keep', round: round.id, text: `council ${round.id} voted keep: nothing moves. ${Math.floor(toUi(raw, decimals))} PODE rolls into the next round.` });
    return { done: true, type: 'keep', amount: toUi(raw, decimals), carried: toUi(total, decimals) };
  }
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
  if (winner === 'lock' && round.lockVenue === 'lean') return planLean(round, raw, amount, now, 'lock');
  if (winner === 'mainpool') return planLean(round, raw, amount, now, 'mainpool');
  if (['beanback', 'drip', 'bounty'].includes(winner)) {
    const miss = settingsMissing(winner);
    if (miss.length) {
      await addCarry(raw, `council round ${round.n}: ${CHOICE_WORD[winner]} won but ${miss.join(', ')} isn't set`);
      return { done: false, type: winner, why: `the keeper hasn't set this option up yet (${miss.join(', ')}). the budget rolls into the next round.` };
    }
  }
  if (winner === 'beanback') {
    const mk = await import('./_price.js').then((p) => p.getMarket()).catch(() => null);
    const list = (await feeders(round.id, { solPerPode: mk?.solPerPode || null, decimals })).slice(0, MORE_SET.beanbackMax);
    if (!list.length) {
      await addCarry(raw, `council round ${round.n}: bean back won but nobody fed pode`);
      return { done: true, type: 'beanback', wallets: 0, amount, why: 'nobody fed pode a golden bean since the last round, so the budget rolls into the next one.' };
    }
    const pays = prorata(raw, list);
    await queuePayouts(pays, round, 'bean back');
    await log({ type: 'beanback', round: round.id, amount, wallets: pays.length, dryrun: POLICY.mode === 'dryrun' || undefined });
    await enqueueMemo({ kind: 'beanback', round: round.id, text: `council ${round.id} voted bean back: ${Math.floor(amount)} PODE split among ${pays.length} wallets that fed pode, by how much they fed.${POLICY.mode === 'dryrun' ? ' (test mode)' : ''}` });
    return { done: true, type: 'beanback', amount, wallets: pays.length, dryrun: POLICY.mode === 'dryrun' || undefined };
  }
  if (winner === 'drip') {
    try {
      const r = await setRound({ id: `council-${round.n}`, budget: Math.floor(amount), end: new Date(now + round.claimDays * DAY).toISOString(), dripDays: MORE_SET.dripDays });
      await log({ type: 'airdrop_open', amount: r.budget, reason: `${tag}: holders voted drip`, round: r.id, drip: true, dryrun: POLICY.mode === 'dryrun' || undefined });
      return { done: true, type: 'drip', airdropRound: r.id, amount: r.budget, claimUntil: now + round.claimDays * DAY, dryrun: POLICY.mode === 'dryrun' || undefined };
    } catch (e) {
      return { done: false, why: `drip couldn't open: ${String(e.message || e)}` };
    }
  }
  if (winner === 'bounty') {
    const rec = await startBounty(round, raw, amount, now);
    await log({ type: 'bounty_open', round: round.id, amount, endsAt: rec.endsAt, tid: rec.tid, dryrun: POLICY.mode === 'dryrun' || undefined });
    await enqueueMemo({ kind: 'bounty', round: round.id, text: `council ${round.id} voted bounty: a ${Math.floor(amount)} PODE contest is open on /b/ (thread ${rec.tid}) until ${new Date(rec.endsAt).toISOString().slice(0, 16)}Z. holders vote the entries.` });
    return { done: true, type: 'bounty', amount, tid: rec.tid, endsAt: rec.endsAt, dryrun: POLICY.mode === 'dryrun' || undefined };
  }
  if (winner === 'lp') return planLean(round, raw, amount, now, 'lp');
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
  // bean back counts feeds since the last close: this round's ledger is frozen under its id
  const check = await closeWeights(round);
  for (const k of [MK.fedTok, MK.fedSol]) { if (await redis(['EXISTS', k])) await redis(['RENAME', k, `${k}:${round.id}`]); }
  const t = await tally(round);
  const d = decide(t, round);
  const { decimals } = await mintInfo();
  const result = {
    winner: d.winner, why: d.why || null,
    totals: Object.fromEntries(Object.entries(t.totals).map(([k, v]) => [k, toUi(v, decimals)])),
    counts: t.counts, voters: t.voters, voted: toUi(t.voted, decimals),
    ...(check.done && !check.skipped ? { balanceChecked: true } : {}),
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
  await enqueueMemo({ kind: 'close', round: round.id, text: `council ${round.id} closed. ${choicesOf(round).map((c) => `${CHOICE_WORD[c]} ${Math.floor(t2[c] || 0)}`).join(' / ')} from ${t.voters} wallets. ${d.winner ? `winner: ${d.winner}${o.dryrun ? ' (test mode, nothing sent)' : o.done ? '' : ' (not carried out)'}` : `nothing happens: ${d.why}`}. votes sha256 ${vh.hash}. snapshot sha256 ${sh.hash}.` });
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
    await settleBounties(now).catch((e) => console.error('bounties', e.message));
    await flushPayouts(4).catch((e) => console.error('payouts', e.message));
    if (round?.status === 'voting' && now >= round.endsAt) return { closed: await closeRound(round, now) };
    if (round?.status === 'voting' && GOV.resetVotes === round.id) {
      const r = await resetVotes(round, now);
      if (r.reset) round = await current();
    }
    const missing = round?.status === 'voting' && GOV.lpToOpenRound ? ballot().filter((c) => !choicesOf(round).includes(c)) : [];
    const venueSwitch = round?.status === 'voting' && GOV.lpToOpenRound && GOV.lockVenue === 'lean' && round.lockVenue !== 'lean';
    if (missing.length || venueSwitch) {
      // the open vote shows the whole ballot; votes already cast stay exactly as they were
      round = { ...round, choices: [...choicesOf(round), ...missing], lockVenue: GOV.lockVenue, optionsAddedAt: now, lpAddedAt: round.lpAddedAt || (missing.includes('lp') ? now : undefined) };
      await redis(['SET', K.cur, JSON.stringify(round)]);
      await log({ type: 'gov_option', round: round.id, option: missing.join(',') || 'lock on lean', options: missing.map((c) => CHOICE_WORD[c]) });
      await enqueueMemo({ kind: 'option', round: round.id, text: `council ${round.id}: ${missing.length ? `added while voting is open: ${missing.map((c) => CHOICE_WORD[c]).join(', ')}. ` : ''}${venueSwitch ? 'lock now means a lock on Lean AMM. ' : ''}votes already cast stay as they are.` });
    }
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
  const [snap, votes, sigs, vmemo, openSig, closeSig, venv, late, fin] = await Promise.all([
    redis(['HGETALL', `pode:gov:snap:${id}`]), redis(['HGETALL', `pode:gov:votes:${id}`]), redis(['HGETALL', `pode:gov:vsig:${id}`]),
    redis(['HGETALL', `pode:gov:vmemo:${id}`]), redis(['GET', `pode:gov:memo:${id}:open`]), redis(['GET', `pode:gov:memo:${id}:close`]),
    redis(['HGETALL', `pode:gov:venv:${id}`]), redis(['HGETALL', LATE(id)]), redis(['HGETALL', FINAL(id)]),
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
    // open-door rounds: each voter's weight at close = the smaller of their fixed weight and their balance then
    closeWeights: Object.entries(obj(fin)).map(([wallet, rawWeight]) => ({ wallet, rawWeight })).sort((a, b) => (a.wallet < b.wallet ? -1 : 1)),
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
  // the lean lock's fee and range are keeper settings, kept off the public feed
  const { leanFeePct: _f, leanRangeMult: _r, resetVotes: _v, lpToOpenRound: _o, ...pub } = GOV;
  pub.ballot = ballot();
  return { ...pub, spendMode: POLICY.mode, sizeBands: AIRDROP.sizeBands, payTiers: AIRDROP.payTiers, minDays: AIRDROP.minDays, fullDays: AIRDROP.fullDays, maxMult: AIRDROP.maxMult };
}
