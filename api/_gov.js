// pode's council: holders vote on what each round does with a slice of pode's wallet.
//
//   every GOV_EVERY_DAYS pode opens a round on his own:
//     budget  = GOV_ROUND_PCT % of the pode in his wallet (capped by GOV_ROUND_MAX_TOKENS)
//     snapshot of every holder with >= the minimum (AIRDROP_MIN_HOLD, default 1M)
//   for GOV_VOTE_HOURS holders vote: airdrop, burn, lock, or liquidity (lp, from round 2 on)
//     weight = balance in the snapshot, so moving tokens to another wallet mid-vote adds nothing
//     holders vote from their own wallet app: a tiny send with the vote in the memo (no connecting to the site); one vote per wallet, changeable until close
//   at close:
//     no quorum (GOV_QUORUM_PCT % of snapshot weight) or a tie -> nothing happens, tokens stay
//     airdrop -> an airdrop round with that budget opens for GOV_CLAIM_DAYS (claims sized by
//                market cap tier x hold time x holding band, see _airdrop.js)
//     burn    -> pode burns the budget
//     lp      -> pode adds the budget as liquidity (keeper signs, pode verifies; see below)
//     lock    -> rounds opened with GOV_LOCK_VENUE=lean (the default from round 2 on): code plans a
//                pode-only position, time-locked for GOV_LOCK_DAYS; the keeper signs it on
//                 with pode's wallet, then pode checks the transaction on-chain and records it.
//                older rounds (no lockVenue): Jupiter Lock for GOV_LOCK_DAYS, unlocking back to pode's
//                wallet; nobody (pode included) can cancel it or change the recipient
//
// The AI decides none of this. The schedule, the budget, the tally and every amount come from
// these settings and the votes; PODE_SPEND_MODE (off / dryrun / live) still gates every send.
import { Keypair, PublicKey } from '@solana/web3.js';
import BN from 'bn.js';
import { hasRedis, redis, pipeline } from './_lib.js';
import { POLICY, execute, log, spendableRaw, floorRaw } from './_treasury.js';
import { solPot, unitOf, parseAmountFor, splitShare, fitTwoSided, lamportsToSol, SOL_CHOICES } from './_roundmath.js';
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
/** options that share one spot on the ballot. a vote for any member counts for the group; if the group wins,
 * each member that got votes is carried out with the weighted average of the amounts its voters asked for */
export const GROUPS = { burn: ['burn', 'buyburn'] };
export const GROUP_WORD = { burn: 'buyback and/or burn' };
const groupOf = (c) => Object.keys(GROUPS).find((g) => GROUPS[g].includes(c)) || c;
/** the ballot as people see it: grouped options count as one */
export function groupedChoices(list) {
  const out = [];
  for (const c of list) { const g = groupOf(c); if (!out.includes(g)) out.push(g); }
  return out;
}
/** a tally with each group's members added together under the group's name */
export function groupTally(t) {
  const totals = {}, counts = {};
  for (const [c, v] of Object.entries(t.totals || {})) { const g = groupOf(c); totals[g] = (totals[g] || 0n) + BigInt(v); }
  for (const [c, v] of Object.entries(t.counts || {})) { const g = groupOf(c); counts[g] = (counts[g] || 0) + Number(v); }
  return { ...t, totals, counts };
}
export function groupPoll(poll) {
  if (!poll) return poll;
  const counts = {};
  for (const [c, v] of Object.entries(poll.counts || {})) { const g = groupOf(c); counts[g] = (counts[g] || 0) + Number(v); }
  return { ...poll, counts };
}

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

export const CHOICES = ['airdrop', 'burn', 'lock', 'lp', 'keep', 'beanback', 'mainpool', 'drip', 'bounty', 'buyburn', 'buykeep', 'podepick'];
const OLD_CHOICES = ['airdrop', 'burn', 'lock']; // rounds opened before liquidity was an option
export const CHOICE_WORD = { airdrop: 'airdrop', burn: 'burn', lock: 'lock', lp: 'liquidity', keep: 'keep', beanback: 'bean back', mainpool: 'deepen the pool', drip: 'airdrop / drip', bounty: 'bounty', buyburn: 'buyback & burn', buykeep: 'buyback & keep', podepick: "pode's pick" };
const choiceWords = (round) => choicesOf(round).map((c) => CHOICE_WORD[c]).join(', ').replace(/, ([^,]*)$/, ' or $1');
/** the options a round was opened with (fixed at open, so a running vote never changes) */
export const choicesOf = (round) => (Array.isArray(round?.choices) && round.choices.length ? [...new Set(round.choices.filter((c) => CHOICES.includes(c)))] : OLD_CHOICES);
export const GOV = {
  enabled: (process.env.GOV_ENABLED || 'off').toLowerCase() === 'on',
  everyDays: Math.max(1, num('GOV_EVERY_DAYS', 7)),
  // test cadence: GOV_EVERY_HOURS opens a round that many hours after the last one opened (overrides GOV_EVERY_DAYS)
  everyHours: process.env.GOV_EVERY_HOURS ? Math.min(Math.max(1, num('GOV_EVERY_HOURS', 168)), 24 * 30) : null,
  // one-time test switches: GOV_SHORTEN=r2 cuts that open round down to GOV_VOTE_HOURS from when it's applied;
  // GOV_RELEASE_HOLD=<any label> lifts the hold once (a hold the keeper sets later stays)
  shorten: (process.env.GOV_SHORTEN || '').trim() || null,
  releaseHold: (process.env.GOV_RELEASE_HOLD || '').trim() || null,
  voteHours: Math.min(Math.max(1, num('GOV_VOTE_HOURS', 48)), 24 * 14),
  roundPct: Math.min(Math.max(0, num('GOV_ROUND_PCT', 2)), 25), // never more than a quarter of the wallet per round
  roundMaxTokens: num('GOV_ROUND_MAX_TOKENS', 0), // 0 = only the % applies
  // pot = 'abovefloor': the round's pot is everything pode holds above his floor (PODE_KEEP_PCT_SUPPLY of supply),
  // times GOV_POT_PCT. pot = 'pct': the older rule, GOV_ROUND_PCT of what he holds.
  pot: (process.env.GOV_POT || 'abovefloor').toLowerCase() === 'pct' ? 'pct' : 'abovefloor',
  potPct: Math.min(Math.max(0, num('GOV_POT_PCT', 100)), 100),
  quorumPct: Math.min(Math.max(0, num('GOV_QUORUM_PCT', 5)), 100),
  lockDays: Math.max(1, num('GOV_LOCK_DAYS', 90)), // the default lock when voters don't pick an unlock date
  // lock voters can pick their own unlock date; the winning side's middle date (by weight) is used, within these bounds
  lockMinDays: Math.max(1, num('GOV_LOCK_MIN_DAYS', 7)),
  lockMaxDays: Math.max(1, num('GOV_LOCK_MAX_DAYS', 365)),
  lockVenue: (process.env.GOV_LOCK_VENUE || 'lean').toLowerCase() === 'jupiter' ? 'jupiter' : 'lean',
  lp: (process.env.GOV_LP || 'on').toLowerCase() !== 'off', // offer 'add liquidity' in new rounds
  // wallet rounds vote only by a transaction from the holder's own wallet app (memo vote). the older connect-and-sign
  // path stays off unless GOV_SIGNED_VOTES=on
  // a test restart: GOV_RESTART=<round id> cancels that round once (no result, nothing moves) and opens a fresh one.
  // GOV_TESTING=on labels new rounds "(testing)" everywhere
  restart: String(process.env.GOV_RESTART || '').trim(),
  // SOL pode always keeps for fees; everything above it is the round's SOL pot (buybacks, the SOL side of liquidity)
  solReserve: Math.max(0, Number(process.env.GOV_SOL_RESERVE || 0.05)),
  testing: String(process.env.GOV_TESTING || '').toLowerCase() === 'on',
  // GOV_ADD_OPTIONS=<round id>: add any ballot options that round is missing, once, while it's open. votes cast stay as they are
  addOptions: String(process.env.GOV_ADD_OPTIONS || '').trim(),
  // GOV_TRIM_OPTIONS=<round id>: cut that open round down to the current ballot, once, only while nobody has voted in it
  trimOptions: String(process.env.GOV_TRIM_OPTIONS || '').trim(),
  // the site poll (anyone, no wallet) counts for 1/3 as much as all holders together: 75% holders, 25% poll.
  // the poll never counts toward quorum, and with no poll votes the holders decide alone. GOV_POLL_SHARE overrides (0..0.5)
  pollShare: Math.min(Math.max(0, num('GOV_POLL_SHARE', 0.25)), 0.5),
  signedVotes: String(process.env.GOV_SIGNED_VOTES || '').toLowerCase() === 'on',
  // add the full ballot to the round that's voting now (once, on the record): GOV_ADD_TO_OPEN=on (GOV_LP_ADD_TO_OPEN=on still works)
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
 * Memos go through a queue: a slow or failed write is retried, never lost. They move no pode.
 */
export const voteMessage = (round, wallet, choice, amount = null) => `pode council round ${round.n} (${round.id}): I vote ${choice}${amount != null ? ` with ${amount} pode` : ''}. wallet ${wallet}`;
// how many pode each voter wants committed to their choice (whole pode). none given = all of the pot
const AMT = (id) => `pode:gov:amt:${id}`;
const UNLOCK = (id) => `pode:gov:unlock:${id}`; // wallet -> the unlock date (ms, midnight UTC) a lock voter picked

/** an unlock date like 2027-03-25: midnight UTC, between GOV.lockMinDays and GOV.lockMaxDays after the vote closes.
 * null = no date given (the default lock), undefined = not a usable date */
export function parseUnlock(v, round) {
  if (v == null || v === '') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v).trim());
  if (!m) return undefined;
  const at = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (!Number.isFinite(at) || new Date(at).getUTCDate() !== Number(m[3])) return undefined;
  const { min, max } = unlockBounds(round);
  return at >= min && at <= max ? at : undefined;
}
export function unlockBounds(round) {
  const base = Number(round?.endsAt) || Date.now();
  const day0 = Date.UTC(new Date(base).getUTCFullYear(), new Date(base).getUTCMonth(), new Date(base).getUTCDate());
  return { min: day0 + GOV.lockMinDays * DAY, max: day0 + GOV.lockMaxDays * DAY, def: day0 + (round?.lockDays || GOV.lockDays) * DAY };
}
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

/** the lock length the lock voters picked: the middle unlock date by vote weight (no date = the default) */
export async function lockDaysVoted(round, t, now = Date.now()) {
  const mine = t.rows.filter(([, c]) => c === 'lock');
  if (!mine.length) return null;
  const { def, min, max } = unlockBounds(round);
  const dates = await redis(['HMGET', UNLOCK(round.id), ...mine.map(([k]) => k)]);
  const at = weightedMedian(mine.map(([, , w], i) => [BigInt(dates?.[i] ? Number(dates[i]) : def), w]));
  if (at == null) return null;
  const pick = Math.min(Math.max(Number(at), min), max);
  return { unlockAt: pick, days: Math.max(1, Math.ceil((pick - now) / DAY)), date: isoDay(pick) };
}
export const MAX_AMOUNT = 1e12;
/** a typed amount -> whole pode (number), null for "all of it", or undefined if it isn't a usable number */
export function parseAmount(v) {
  if (v == null || v === '') return null;
  const s = String(v).replace(/[,_\s]/g, '').toLowerCase();
  const m = /^(\d+(?:\.\d+)?)([km]?)$/.exec(s);
  if (!m) return undefined;
  const n = Math.floor(Number(m[1]) * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1));
  return Number.isFinite(n) && n >= 0 && n <= MAX_AMOUNT ? n : undefined;
}
/** the amount the winning side asked for: the weighted middle of their numbers. a voter who gave none counts as "all of it" */
export function weightedMedian(rows) {
  const r = rows.filter(([, w]) => w > 0n).sort((a, b) => (a[0] === null ? 1 : b[0] === null ? -1 : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const total = r.reduce((a, [, w]) => a + w, 0n);
  if (!total) return null;
  let run = 0n;
  for (const [amt, w] of r) { run += w; if (run * 2n >= total) return amt; }
  return null;
}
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
  await enqueueMemo({ kind: 'open', round: round.id, text: `council ${round.id} open. ${Math.floor(round.budget)} pode on the table. ${sh.count} wallets can vote, weight ${Math.floor(round.totalWeight)}. snapshot sha256 ${sh.hash}. closes ${new Date(round.endsAt).toISOString().slice(0, 16)}Z. ${choicesOf(round).map((c) => CHOICE_WORD[c]).join(' / ')}.` });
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

/* ------------------------------------------------------------ snapshot test fire
 * GOV_SNAPTEST=<label> runs this once (from the 10-minute council job): a fresh holder snapshot that opens no round
 * and changes nothing, compared with the open round's stored snapshot. the summary has counts only, no wallets.
 */
export async function snapshotTest(label, now = Date.now(), { snapshot = snapshotHolders, decimals: dec } = {}) {
  if (!label || !hasRedis) return null;
  if ((await redis(['SET', `pode:gov:snaptest:ran:${label}`, String(now), 'NX'])) !== 'OK') return null;
  const t0 = Date.now();
  let fresh;
  try { fresh = await snapshot(); } catch (e) {
    const out = { label, at: now, ok: false, error: String(e.message || e).slice(0, 200) };
    await redis(['SET', 'pode:gov:snaptest', JSON.stringify(out)]);
    return out;
  }
  const ms = Date.now() - t0;
  const decimals = dec ?? (await mintInfo()).decimals;
  const toTok = (raw) => Number(raw) / 10 ** decimals;
  let total = 0n, top = 0n;
  for (const raw of fresh.values()) { total += raw; if (raw > top) top = raw; }
  const minRaw = toRaw(GOV.minVote, decimals);
  const out = {
    label, at: now, ok: true, ms,
    holders: fresh.size,
    totalWeight: toTok(total),
    belowMinimum: [...fresh.values()].filter((r) => r < minRaw).length, // must be 0
    excludedListed: [...fresh.keys()].filter((w) => excludedReason(w)).length, // must be 0 (pools, pode himself)
    podeListed: fresh.has(String(process.env.PODE_PUBLIC_KEY || '')), // must be false
    topSharePct: total ? Math.round((Number(top) / Number(total)) * 1000) / 10 : 0,
  };
  const round = parse(await redis(['GET', K.cur]));
  if (round?.id) {
    const flat = (await redis(['HGETALL', K.snap(round.id)])) || [];
    const stored = new Map();
    for (let i = 0; i < flat.length; i += 2) stored.set(flat[i], BigInt(flat[i + 1]));
    let same = 0, changed = 0;
    for (const [w, raw] of fresh) if (stored.has(w)) (stored.get(w) === raw ? same++ : changed++);
    const sh = await snapshotHash(round.id);
    out.vsRound = {
      round: round.id, openedAt: round.openedAt, storedHolders: stored.size, roundHolders: round.holders,
      inBoth: same + changed, sameBalance: same, balanceChanged: changed,
      newSince: [...fresh.keys()].filter((w) => !stored.has(w)).length,
      goneSince: [...stored.keys()].filter((w) => !fresh.has(w)).length,
      storedMatchesRecord: sh.count === round.holders,
    };
  }
  await redis(['SET', 'pode:gov:snaptest', JSON.stringify(out)]);
  await log({ type: 'gov_snaptest', ...out });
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
 * in an open-door round, any wallet holding any pode can vote too: its weight is its balance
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
  if (round.testing) return true; // testing rounds: any wallet holding pode can vote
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
 * time stays the same, and any wallet holding pode can vote (weight fixed at its first vote).
 * the votes already written on-chain stay there; a memo marks the reset so the record adds up.
 */
/* ------------------------------------------------------------ question rounds */
// one vote per person: no wallet, no weights. a voter answers pode's question; each browser votes once,
// and one connection can only bring a few browsers per round. the answer lives only as a sha256 in env.
export async function liveBalanceRaw(wallet, { connection = conn() } = {}) {
  const r = await withBackoff(() => connection.getParsedTokenAccountsByOwner(new PublicKey(wallet), { mint: MINT }, 'confirmed'));
  return (r?.value || []).reduce((a, x) => a + BigInt(x.account?.data?.parsed?.info?.tokenAmount?.amount || 0), 0n);
}

/**
 * Open-door rounds only. Weights are fixed when someone votes, so pode moved to another wallet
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
  const rows = []; // [voter, choice, weight] for the amount vote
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
      rows.push([pairs[i][0], choice, BigInt(weights[i])]);
    });
  }
  const voted = Object.values(totals).reduce((a, b) => a + b, 0n);
  return { totals, counts, voted, voters: pairs.length, rows };
}

/** what the voters for `choice` want committed, in whole pode (null = all of the pot) */
export async function amountVoted(round, choice, t = null) {
  t = t || await tally(round);
  const mine = t.rows.filter(([, c]) => c === choice);
  if (!mine.length) return null;
  const amts = await redis(['HMGET', AMT(round.id), ...mine.map(([k]) => k)]);
  return weightedMedian(mine.map(([, , w], i) => [amts?.[i] != null && amts[i] !== '' ? BigInt(amts[i]) : null, w]));
}

/** the weighted average of what `choice`'s voters asked for (a blank counts as the whole pot `allRaw`) */
export async function amountAverage(round, choice, t, allRaw) {
  const mine = t.rows.filter(([, c]) => c === choice);
  if (!mine.length) return null;
  const amts = await redis(['HMGET', AMT(round.id), ...mine.map(([k]) => k)]);
  let num = 0n, den = 0n;
  mine.forEach(([, , w], i) => { const a = amts?.[i] != null && amts[i] !== '' ? BigInt(amts[i]) : allRaw; const v = a < allRaw ? a : allRaw; num += v * w; den += w; });
  return den > 0n ? num / den : null;
}

/* ------------------------------------------------------------ open */

/** rolled-over pode that joins a round's budget, never taking it past a quarter of the wallet (lean: `carried`) */
export function carriedRaw(budget, carry, wallet) {
  if (carry <= 0n) return 0n;
  const q = wallet / 4n;
  if (q < budget + carry) return budget < q ? q - budget : 0n;
  return carry;
}

export async function openRound(now = Date.now(), { snapshot = snapshotHolders } = {}) {
  const { decimals } = await mintInfo();
  const bal = await podeBalances();
  let budgetRaw = GOV.pot === 'abovefloor' ? budgetFrom(null, bal, decimals) : (bal.tokenRaw * BigInt(Math.round(GOV.roundPct * 100))) / 10000n;
  if (GOV.pot === 'pct' && GOV.roundMaxTokens > 0) {
    const cap = toRaw(GOV.roundMaxTokens, decimals);
    if (budgetRaw > cap) budgetRaw = cap;
  }
  // whatever earlier rounds rolled over (keep, unclaimed prizes) joins this budget, never past a quarter of the wallet
  // (with the above-the-floor pot, everything pode holds is already in it, so nothing is carried)
  const carry = GOV.pot === 'abovefloor' ? 0n : BigInt((await redis(['GET', MK.carry])) || 0);
  const carried = carriedRaw(budgetRaw, carry, bal.tokenRaw);
  budgetRaw += carried;
  const roomRaw = spendableRaw(bal);
  if (budgetRaw > roomRaw) budgetRaw = roomRaw; // pode's floor comes first
  if (budgetRaw <= 0n) return { skipped: `pode only holds his floor (${POLICY.keepPctSupply}% of supply), nothing to put into a round` };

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
    walletAddr: podeAddress()?.toBase58(),
    holders: holders.size,
    totalWeight: toUi(total, decimals),
    totalWeightRaw: total.toString(),
    quorumPct: GOV.quorumPct,
    lockDays: GOV.lockDays,
    lockVenue: GOV.lockVenue, // fixed when the round opens, so voters always know where a lock goes
    carriedIn: carried > 0n ? toUi(carried, decimals) : undefined,
    ...(await (async () => { // pode proposes the ballot after each round; the keeper's list applies if he didn't or it was vetoed
      const b = await import('./_duties.js').then((d) => d.ballotForOpen(now)).catch(() => ({ choices: ballot(), by: 'keeper' }));
      return { choices: b.choices, ballotBy: b.by, ...(b.why ? { ballotWhy: b.why } : {}) };
    })()),
    claimDays: GOV.claimDays,
    testing: GOV.testing || undefined,
  };
  await redis(['SET', K.cur, JSON.stringify(round)]);
  if (carried > 0n) await redis(['DECRBY', MK.carry, carried.toString()]);
  await log({ type: 'gov_open', round: id, amount: round.budget, holders: round.holders, lp: round.choices.includes('lp') || undefined, options: round.choices.length });
  await memoOpen(round);
  round.openMemoQueued = true;
  await redis(['SET', K.cur, JSON.stringify(round)]);
  return { opened: round };
}

/* ------------------------------------------------------------ vote */

export async function castVote(wallet, choice, now = Date.now(), { signature, signed, amount, unlock = null, viaTx = null } = {}) {
  const round = await current();
  if (!round || round.status !== 'voting') return { ok: false, reason: 'no vote is open right now' };
  if (!choicesOf(round).includes(choice)) return { ok: false, reason: `pick ${choiceWords(round)}` };
  if (now >= round.endsAt) return { ok: false, reason: 'voting for this round just closed' };
  if (!viaTx && !GOV.signedVotes) return { ok: false, reason: 'votes are sent from your own wallet app now, no connecting: open the council and scan the QR.' };
  const unit = unitOf(choice);
  const amtS = parseAmountFor(amount, unit);
  if (amtS === undefined) return { ok: false, reason: unit === 'sol' ? 'for a buyback the amount is in SOL (like 0.5), or blank for all of it.' : 'the amount has to be a whole number of pode (like 500000 or 2m), or blank for all of it.' };
  const amt = amtS === null ? null : Number(amtS); // pode: whole tokens. buybacks: lamports
  const unl = choice === 'lock' ? parseUnlock(unlock, round) : null;
  if (unl === undefined) { const b = unlockBounds(round); return { ok: false, reason: `the unlock date has to be a day between ${isoDay(b.min)} and ${isoDay(b.max)} (like ${isoDay(b.def)}), or blank for the default ${round.lockDays || GOV.lockDays} days.` }; }
  let w = await redis(['HGET', K.snap(round.id), wallet]);
  if (!w && (await anyHolder(round))) {
    w = await redis(['HGET', LATE(round.id), wallet]);
    if (!w) {
      if (excludedReason(wallet)) return { ok: false, reason: `this wallet can't vote: ${excludedReason(wallet)}` };
      const bal = await liveBalanceRaw(wallet);
      if (bal <= 0n) return { ok: false, reason: 'this wallet doesn\'t hold any pode right now, so it can\'t vote' };
      w = bal.toString(); // fixed at first vote; set for real once the signature checks out below
    }
  }
  if (!w) return { ok: false, reason: `this wallet wasn't holding ${GOV.minVote.toLocaleString('en-US')}+ pode when round ${round.n} opened, so it can't vote this round` };
  // the voter signs their own vote; that signature goes on-chain with it
  // a vote sent as a transaction from the wallet (memo vote) is already signed by it: the transaction is the proof
  if (viaTx) signature = `tx:${viaTx}`;
  else if (GOV.onchain) {
    const ok = verifyWalletSig(voteMessage(round, wallet, choice, amt), wallet, signature, signed);
    if (!ok) return { ok: false, reason: 'your wallet needs to sign the vote (free, nothing is sent)', needsSignature: true, message: voteMessage(round, wallet, choice, amt) };
  }
  const [prev, prevAmt] = await Promise.all([redis(['HGET', K.votes(round.id), wallet]), redis(['HGET', AMT(round.id), wallet])]);
  const prevUnl = await redis(['HGET', UNLOCK(round.id), wallet]);
  if (prev === choice && (prevAmt || '') === (amt === null ? '' : String(amt)) && (prevUnl || '') === (unl === null ? '' : String(unl))) return { ok: true, round: round.id, choice, changed: null, same: true, weight: toUi(BigInt(w), (await mintInfo()).decimals) };
  if (prev) {
    const n = Number(await redis(['HINCRBY', `pode:gov:changes:${round.id}`, wallet, 1]));
    if (n > GOV.maxVoteChanges) return { ok: false, reason: `you've changed your vote ${GOV.maxVoteChanges} times this round. it's locked in.` };
  }
  if (!(await redis(['HGET', K.snap(round.id), wallet]))) await redis(['HSETNX', LATE(round.id), wallet, w]); // open-door voter: weight fixed now
  await pipeline([['HSET', K.votes(round.id), wallet, choice], ['HSET', `pode:gov:vsig:${round.id}`, wallet, String(signature || '')], ['EXPIRE', `pode:gov:vsig:${round.id}`, Math.ceil((round.endsAt - now) / 1000) + 86400 * 400],
    // wallets that sign an off-chain message envelope: keep the exact bytes so anyone can re-check it
    signed ? ['HSET', `pode:gov:venv:${round.id}`, wallet, String(signed)] : ['HDEL', `pode:gov:venv:${round.id}`, wallet],
    amt === null ? ['HDEL', AMT(round.id), wallet] : ['HSET', AMT(round.id), wallet, String(amt)], ['EXPIRE', AMT(round.id), Math.ceil((round.endsAt - now) / 1000) + 86400 * 400],
    unl === null ? ['HDEL', UNLOCK(round.id), wallet] : ['HSET', UNLOCK(round.id), wallet, String(unl)], ['EXPIRE', UNLOCK(round.id), Math.ceil((round.endsAt - now) / 1000) + 86400 * 400],
    ['EXPIRE', `pode:gov:venv:${round.id}`, Math.ceil((round.endsAt - now) / 1000) + 86400 * 400]]);
  const { decimals } = await mintInfo();
  const weight = toUi(BigInt(w), decimals);
  await enqueueMemo({ kind: 'vote', round: round.id, wallet, text: `council ${round.id} vote: ${wallet} ${prev ? `changed ${prev} -> ` : ''}${choice}${amt != null ? ` with ${amt} pode` : ''}${unl != null ? `, unlock ${isoDay(unl)}` : ''}, weight ${Math.floor(weight)}. voter sig ${signature}` });
  return { ok: true, round: round.id, choice, amount: amt, ...(unl != null ? { unlock: isoDay(unl) } : {}), changed: prev && prev !== choice ? prev : null, weight };
}

export async function myVote(wallet) {
  const round = await current();
  if (!round) return null;
  const [s, l, v, m, a, vs] = await Promise.all([redis(['HGET', K.snap(round.id), wallet]), redis(['HGET', LATE(round.id), wallet]), redis(['HGET', K.votes(round.id), wallet]), redis(['HGET', `pode:gov:vmemo:${round.id}`, wallet]), redis(['HGET', AMT(round.id), wallet]), redis(['HGET', `pode:gov:vsig:${round.id}`, wallet])]);
  const { decimals } = await mintInfo();
  const open = round.status === 'voting' && !s && (await anyHolder(round));
  const w = s || l;
  // open door and not voted yet: weight is whatever the wallet holds when it votes
  return { round: round.id, eligible: !!w || (open && !excludedReason(wallet)), weight: w ? toUi(BigInt(w), decimals) : null, weightAtVote: !w && open, openDoor: open || !!l, choice: v || null, amount: a ? Number(a) : null, unlock: await redis(['HGET', UNLOCK(round.id), wallet]).then((u) => (u ? isoDay(Number(u)) : null)).catch(() => null), memo: m || (String(vs || '').startsWith('tx:') ? vs.slice(3) : null) };
}

/* ------------------------------------------------------------ close + carry out */

export function decide(t, round, poll = null) {
  const total = BigInt(round.totalWeightRaw);
  const need = (total * BigInt(Math.round(round.quorumPct * 100))) / 10000n;
  if (t.voted === 0n || t.voted < need) return { winner: null, why: 'no quorum' }; // quorum: holders only
  const ballotG = groupedChoices(choicesOf(round));
  t = groupTally(t); poll = groupPoll(poll);
  if (!poll?.voters || !GOV.pollShare) return topOf(ballotG, t.totals);
  const sc = blended(t, poll, ballotG);
  return topOf(ballotG, Object.fromEntries(Object.entries(sc).map(([k, v]) => [k, BigInt(Math.round(v * 1e6))])));
}

/** each option's share of the result (0..100): holders' share of their weight, blended with the site poll's share of its votes */
export function blended(t, poll, ballot, share = GOV.pollShare) {
  const hv = Number(t.voted) || 0;
  const pv = Number(poll?.voters) || 0;
  const w = pv > 0 ? share : 0;
  return Object.fromEntries(ballot.map((c) => {
    const h = hv > 0 ? Number((BigInt(t.totals[c] ?? 0n) * 1000000n) / BigInt(t.voted)) / 1e6 : 0;
    const p = pv > 0 ? (Number(poll.counts?.[c]) || 0) / pv : 0;
    return [c, Math.round(((1 - w) * h + w * p) * 10000) / 100];
  }));
}
/** the option on the ballot with strictly the most; a shared top (or an empty ballot) is a tie (lean: `outcome`) */
function topOf(ballot, totals) {
  const sorted = ballot.map((c) => [c, totals[c] ?? 0n]).sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0));
  if (!sorted.length || (sorted.length > 1 && sorted[0][1] === sorted[1][1])) return { winner: null, why: 'tie' };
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
 * Two council options land:
 *   lock -> a time-locked position nobody can pull early (replaces Jupiter Lock from round 2 on)
 *   lp   -> pode adds the budget as liquidity in a pool and earns its trading fees
 * pode's Lean access is read-only: code writes the exact plan from keeper settings (fee, range,
 * funding, lock), the keeper signs it with pode's wallet, and pode checks the
 * signed transaction on-chain before recording it. The settings are keeper-only: never in the
 * public feed, the public text or the memos. Nothing here signs or sends a Lean transaction.
 */
export const LEAN_V2_PROGRAM = 'E7t84KhzNoYonT5UmzYKPVvW3WJKazj2Q34A1fhiCDJs';
const LK = { plan: (id) => `pode:gov:leanlock:${id}`, list: 'pode:gov:leanlocks', sig: (s) => `pode:gov:leanlock:sig:${s}` };
const FUNDING = { one: 'pode only (no SOL from pode\'s wallet)', sol: 'pode + SOL (pode\'s wallet adds matching SOL)' };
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
      funding: 'pode + the matching PUMP (the main pool is pode/PUMP and takes both sides)',
      solNeeded: solPerPode ? amount * solPerPode : null,
      lock: 'no lock: it\'s a share of pode\'s main pool, held by pode\'s wallet', owner: podeAddress()?.toBase58() || null,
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
  if (SOL_CHOICES.has(t.kind)) {
    return [
      'open jupiter with pode\'s wallet',
      `swap exactly ${t.sol} SOL for pode (8VWH…pump). nothing else in the same transaction`,
      'paste the transaction signature below. pode checks it on-chain: his SOL went down by the plan and his pode went up',
      t.then === 'burn' ? 'pode then queues a burn of exactly the pode received, for you to sign' : 'the pode bought stays in pode\'s wallet',
    ];
  }
  if (t.kind === 'mainpool') {
    return [
      'open pump.fun, go to pode\'s main pool (pode / PUMP on PumpSwap) and connect pode\'s wallet',
      `add liquidity: up to ${Math.floor(t.amount).toLocaleString('en-US')} pode, plus the PUMP the pool asks for. if pode's wallet doesn't hold enough PUMP, lower the pode until it fits`,
      'check the program is PumpSwap (pAMMB…fXEA) before signing, then sign',
      'paste the transaction signature below. pode checks it on-chain and records it',
    ];
  }
  return [
    'open  and connect pode\'s wallet (the position NFT has to land in pode\'s wallet)',
    t.fundingKey === 'sol'
      ? `create a v2 pool: pode / SOL, full range, with up to ${Math.floor(t.amount).toLocaleString('en-US')} pode and the matching SOL from pode's wallet${t.solMax != null ? `, at most ${t.solMax} SOL. if the pool asks for more SOL than that, lower the pode until it fits` : ''}`
      : `create a v2 pool: pode / SOL, funded with pode only, exactly ${Math.floor(t.amount).toLocaleString('en-US')} pode`,
    ...(t.range?.full ? [] : [`range: from today's price up to ${t.range.toMult}× today's price${t.range.topUsd ? ` (about $${t.range.topUsd.toPrecision(3)} per pode at plan time)` : ''}`]),
    `swap fee: ${t.feePct}% fixed`,
    t.unlockAt ? `lock: time lock (vesting) with one cliff on ${new Date(t.unlockAt).toISOString().slice(0, 10)} releasing everything; no permanent lock` : 'lock: none (keeps the pool adjustable). no permanent lock',
    'check the program is (E7t84…CDJs) before signing, then sign',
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
  // two-sided: never ask for more SOL than pode has above his fee reserve. with a price, the pode side is scaled to
  // fit; without one, the plan carries both ceilings and the keeper lowers the pode until the pool's quote fits
  if (kind === 'lp' && t.fundingKey === 'sol') {
    const bal = await podeBalances();
    const { decimals } = await mintInfo();
    const solMax = solPot(BigInt(Math.round((Number(bal.sol) || 0) * 1e9)), Math.max(GOV.solReserve, POLICY.solReserve));
    if (solMax <= 0n) return { done: false, type: kind, why: `liquidity needs SOL next to the pode, and pode has none above the ${Math.max(GOV.solReserve, POLICY.solReserve)} SOL fee reserve. nothing moves.` };
    const ratio = mk?.solPerPode ? [BigInt(Math.round(mk.solPerPode * 1e9 * 1e6)), 10n ** BigInt(decimals) * 1_000_000n] : null;
    const fit = fitTwoSided({ podeRaw: raw, otherAvail: solMax, ratio });
    t.solMaxLamports = solMax.toString();
    t.solMax = lamportsToSol(solMax);
    if (fit.scaled) { t.scaledFrom = amount; t.amountRaw = fit.podeRaw.toString(); t.amount = toUi(fit.podeRaw, decimals); amount = t.amount; }
  }
  if (kind === 'mainpool') t.quoteNote = 'if pode\'s wallet doesn\'t hold enough PUMP for the full amount, lower the pode until the PUMP side fits. the check accepts any amount up to the plan.';
  if (POLICY.mode === 'dryrun') t.dryrun = true;
  await pipeline([['SET', LK.plan(round.id), JSON.stringify(t)], ['LREM', LK.list, 0, round.id], ['LPUSH', LK.list, round.id], ['LTRIM', LK.list, 0, 19]]);
  const tag = `council round ${round.n}`;
  if (kind === 'mainpool') {
    await log({ type: 'mainpool', pending: true, amount, reason: `${tag}: holders voted deepen the pool`, dryrun: t.dryrun });
    await enqueueMemo({ kind: 'mainpool', round: round.id, text: `council ${round.id} voted deepen the pool: ${Math.floor(amount)} pode goes into pode's main pool. pode records the transaction when it lands.${t.dryrun ? ' (test mode)' : ''}` });
    return { done: true, type: kind, venue: 'pump', pending: 'keeper signs on pump.fun', amount, dryrun: t.dryrun };
  }
  if (kind === 'lock') {
    await log({ type: 'lock', venue: 'lean', pending: true, amount, unlockAt: t.unlockAt, reason: `${tag}: holders voted lock`, dryrun: t.dryrun });
    await enqueueMemo({ kind: 'leanlock', round: round.id, text: `council ${round.id} voted lock: ${Math.floor(amount)} pode gets locked until ${new Date(t.unlockAt).toISOString().slice(0, 10)}. pode records the transaction when it lands.${t.dryrun ? ' (test mode)' : ''}` });
  } else {
    await log({ type: 'lp', venue: 'lean', pending: true, amount, reason: `${tag}: holders voted liquidity`, dryrun: t.dryrun });
    await enqueueMemo({ kind: 'leanlp', round: round.id, text: `council ${round.id} voted liquidity: ${Math.floor(amount)} pode goes into a liquidity pool. pode records the transaction when it lands.${t.dryrun ? ' (test mode)' : ''}` });
  }
  return { done: true, type: kind, venue: 'lean', pending: 'keeper signs', amount, unlockAt: t.unlockAt, dryrun: t.dryrun };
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
 * confirmed without error, signed by pode's wallet, calls v2, and pode's pode balance
 * dropped by the planned amount (within 1%). the lock and fee terms are set in Lean's form;
 * the keeper confirms those.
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
  if (SOL_CHOICES.has(t.kind)) { const r = await verifyBuyback(t, signature, tx); if (!r.ok) await undo(); return r; }
  const progs = new Set([
    ...tx.transaction.message.instructions.map((i) => i.programId?.toBase58?.() || String(i.programId)),
    ...(tx.meta?.innerInstructions || []).flatMap((g) => g.instructions.map((i) => i.programId?.toBase58?.() || String(i.programId))),
  ]);
  const want0 = t.program || LEAN_V2_PROGRAM;
  if (!progs.has(want0)) { await undo(); return { ok: false, reason: `that transaction doesn't call ${want0 === PUMP_AMM_PROGRAM ? 'PumpSwap' : 'v2'}` }; }
  const mint = MINT.toBase58();
  const bal = (arr) => (arr || []).filter((b) => b.mint === mint && b.owner === pode).reduce((s, b) => s + BigInt(b.uiTokenAmount.amount), 0n);
  const moved = bal(tx.meta?.preTokenBalances) - bal(tx.meta?.postTokenBalances);
  const want = BigInt(t.amountRaw);
  // two-sided deposits may be scaled down to fit the other side (any amount up to the plan); single-sided ones are exact
  const twoSided = t.kind === 'mainpool' || t.fundingKey === 'sol';
  if (twoSided && t.solMaxLamports) {
    const i = keys.findIndex((k) => k.key === pode);
    const spent = i >= 0 && tx.meta?.preBalances && tx.meta?.postBalances ? BigInt(tx.meta.preBalances[i] - tx.meta.postBalances[i]) : 0n;
    if (spent > BigInt(t.solMaxLamports) + 20_000_000n) { await undo(); return { ok: false, reason: `pode's wallet put in ${lamportsToSol(spent)} SOL; the most this plan allows is ${lamportsToSol(t.solMaxLamports)} SOL` }; }
  }
  if (twoSided ? (moved <= 0n || moved * 100n > want * 101n) : (moved * 100n < want * 99n || moved * 100n > want * 101n)) {
    await undo();
    const { decimals } = await mintInfo();
    return { ok: false, reason: `pode's wallet sent ${toUi(moved > 0n ? moved : 0n, decimals).toLocaleString('en-US')} pode in that transaction; the plan is ${twoSided ? 'up to ' : ''}${Math.floor(t.amount).toLocaleString('en-US')}` };
  }
  const { decimals: dec0 } = await mintInfo();
  const done = { ...t, status: t.kind === 'lock' ? 'locked' : 'done', signature: String(signature), lockedAt: (tx.blockTime || 0) * 1000 || Date.now(), movedRaw: moved.toString(), moved: toUi(moved, dec0) };
  t.amount = done.moved; // what actually went in (two-sided deposits can be scaled down)
  await redis(['SET', LK.plan(t.round), JSON.stringify(done)]);
  if (t.kind === 'mainpool') {
    await log({ type: 'mainpool', amount: t.amount, sig: String(signature), reason: `council round ${t.n}: main pool deposit recorded`, dryrun: t.dryrun });
    await enqueueMemo({ kind: 'mainpool-done', round: t.round, text: `council ${t.round} deepen the pool done: ${Math.floor(t.amount)} pode added to pode's main pool. tx ${signature}` });
  } else if (t.kind === 'lock') {
    await log({ type: 'lock', venue: 'lean', amount: t.amount, unlockAt: t.unlockAt, sig: String(signature), reason: `council round ${t.n}: lean lock recorded`, dryrun: t.dryrun });
    await enqueueMemo({ kind: 'leanlock-done', round: t.round, text: `council ${t.round} lock done: ${Math.floor(t.amount)} pode locked until ${new Date(t.unlockAt).toISOString().slice(0, 10)}. tx ${signature}` });
  } else {
    await log({ type: 'lp', venue: 'lean', amount: t.amount, sig: String(signature), reason: `council round ${t.n}: lean liquidity recorded`, dryrun: t.dryrun });
    await enqueueMemo({ kind: 'leanlp-done', round: t.round, text: `council ${t.round} liquidity done: ${Math.floor(t.amount)} pode added to a liquidity pool. tx ${signature}` });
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
  const isDone = (t) => t.status === 'locked' || t.status === 'done' || t.status === 'burn queued' || t.status === 'bought, burning';
  const pending = all.filter((t) => !isDone(t));
  const warn = await settingsWarnings();
  if (!all.length) return warn.length ? { id: 'leanlock', title: 'council (keeper signs) · settings needed', blocks: warn } : null;
  const blocks = [...(await settingsWarnings())];
  blocks.push({ t: 'p', tone: 'note', text: 'council locks and liquidity go (the main pool option goes to PumpSwap). pode plans each one from your settings (only you see them); you sign it with pode\'s wallet; pode checks the transaction on-chain and records it. pode never signs these himself.' });
  for (const t of pending.filter((x) => x.status === 'needs settings')) {
    blocks.push({ t: 'p', tone: 'warn', text: `round ${t.n} voted ${t.kind === 'lp' ? 'liquidity' : 'lock'} (${Math.floor(t.amount).toLocaleString('en-US')} pode), but these settings aren't set in vercel: ${t.missing.join(', ')}. set them and redeploy, then press the button.` });
    blocks.push({ t: 'button', action: 'replan', label: `write round ${t.n}'s plan now`, fields: { round: t.round } });
  }
  for (const t of pending.filter((x) => x.status !== 'needs settings')) {
    const what = SOL_CHOICES.has(t.kind) ? `swap ${t.sol} SOL for pode${t.then === 'burn' ? ', then burn it' : ''}` : t.kind === 'mainpool' ? `add ${Math.floor(t.amount).toLocaleString('en-US')} pode to pode's main pool` : t.kind === 'lp' ? `add ${Math.floor(t.amount).toLocaleString('en-US')} pode as liquidity` : `lock ${Math.floor(t.amount).toLocaleString('en-US')} pode until ${new Date(t.unlockAt).toISOString().slice(0, 10)}`;
    blocks.push({ t: 'h', text: `round ${t.n}: ${what}${t.dryrun ? ' (test mode: the vote result is real, but you don\'t have to sign anything yet)' : ''}` });
    blocks.push({ t: 'list', items: leanLockSteps(t) });
    blocks.push(SOL_CHOICES.has(t.kind) ? { t: 'link', href: `https://jup.ag/swap/SOL-${MINT.toBase58()}`, text: 'open the SOL → pode swap on jupiter ↗' } : t.kind === 'mainpool' ? { t: 'link', href: `https://pump.fun/coin/${MINT.toBase58()}`, text: 'open pode on pump.fun ↗' } : { t: 'link', href: '', text: 'open  ↗' });
    blocks.push({ t: 'form', action: 'verify', submit: 'check it on-chain', fields: [{ name: 'round', label: 'round', type: 'text', value: t.round }, { name: 'signature', label: 'transaction signature', type: 'text', placeholder: 'paste it from your wallet or solscan' }] });
  }
  const done = all.filter(isDone);
  if (done.length) blocks.push({ t: 'table', head: ['round', 'what', 'pode', 'unlocks', 'tx'], rows: done.map((t) => [t.n, { lp: 'liquidity', mainpool: 'main pool', lock: 'lock', buyburn: `buyback & burn (${t.sol} SOL${t.status === 'burn queued' ? ', burn waiting on you' : ''})`, buykeep: `buyback & keep (${t.sol} SOL)` }[t.kind] || t.kind, Math.floor(t.received ?? t.moved ?? t.amount ?? 0).toLocaleString('en-US'), t.unlockAt ? new Date(t.unlockAt).toISOString().slice(0, 10) : '—', `${t.signature.slice(0, 8)}…`]) });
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
 *              closed, in proportion to what they fed (SOL feeds counted at the pode/SOL price)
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

/** who fed since the last close, as pode-raw weights (largest first) */
export async function feeders(roundId, { solPerPode = null, decimals = 6 } = {}) {
  const flat = (arr) => { const o = {}; for (let i = 0; i < (arr || []).length; i += 2) o[arr[i]] = BigInt(arr[i + 1]); return o; };
  const tok = flat(await redis(['HGETALL', `${MK.fedTok}:${roundId}`]));
  const sol = flat(await redis(['HGETALL', `${MK.fedSol}:${roundId}`]));
  const w = { ...tok };
  if (solPerPode > 0) {
    const per = BigInt(Math.round((10 ** decimals) / solPerPode)); // pode-raw per SOL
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
      if (!ix) { await addCarry(raw, `council ${p.round} ${p.why}: ${short(p.wallet)} has no pode account, rolled over`); continue; }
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
  const theme = await import('./_duties.js').then((d) => d.themeFor(round.id)).catch(() => null); // pode picked it while the vote was open
  const tid = await b.systemThread({
    subject: `council bounty: ${Math.floor(amount).toLocaleString('en-US')} pode${theme ? ` · ${theme}` : ''}`,
    text: `the council voted bounty. ${Math.floor(amount).toLocaleString('en-US')} pode goes to the best entries in this thread.${theme ? `\n>theme (pode picked it): ${theme}` : ''}\n>post your entry as a reply (art, memes, anything pode)\n>holders vote with the [vote] link on each entry. one vote per wallet\n>closes ${new Date(endsAt).toISOString().slice(0, 16).replace('T', ' ')} UTC\n>prizes: ${places} of the pot. unclaimed places roll into the next round\nwinners are paid to the wallet that posted the entry, so winning shows your wallet on-chain.`,
    contest: round.id, until: endsAt,
  }, now);
  const rec = { round: round.id, n: round.n, tid, potRaw: raw.toString(), pot: amount, split, startsAt: now, endsAt, settled: false, ...(theme ? { theme } : {}) };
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

/** the entries of a contest, ranked: worthy votes (anyone, one per person), then holder votes, then the earlier post */
export async function bountyRanking(rec) {
  const b = await import('./_board.js');
  const raw = await b.threadPosts(Number(rec.tid)).catch(() => []); // straight from storage (not thread(), which shows this ranking)
  const counts = await bountyTally(rec.round);
  const entries = (raw || []).filter((p) => !p.op && p.at >= rec.startsAt && p.at < rec.endsAt && !p.deleted && !p.hidden);
  const scores = entries.length ? ((await redis(['ZMSCORE', 'pode:ins:worthy', ...entries.map((p) => String(p.no))])) || []) : [];
  const out = [];
  for (let i = 0; i < entries.length; i++) {
    const p = entries[i];
    const author = await b.authorOf(p.no);
    out.push({ no: p.no, at: p.at, worthy: Number(scores[i]) || 0, holder: counts[p.no] || 0, prizeWallet: await b.prizeWalletOf(p.no), banned: author ? await b.isBanned(author) : false, text: String(p.text || '').slice(0, 80) });
  }
  out.sort((x, y) => y.worthy - x.worthy || y.holder - x.holder || x.at - y.at);
  return out;
}

/** close finished contests. nothing is paid automatically: the ranking waits for the keeper to approve each place */
export async function settleBounties(now = Date.now()) {
  const ids = (await redis(['LRANGE', MK.bounties, 0, 19])) || [];
  const b = await import('./_board.js');
  const out = [];
  for (const id of ids) {
    const rec = parse(await redis(['GET', MK.bounty(id)]));
    if (!rec || rec.settled || rec.pending || now < rec.endsAt) continue;
    if ((await redis(['SET', `pode:gov:bounty:settling:${id}`, '1', 'NX', 'EX', 300])) !== 'OK') continue;
    const ranked = await bountyRanking(rec); // votes are frozen here: later votes don't change the order
    const pend = { ...rec, pending: { closedAt: now, ranked, places: [] } };
    await redis(['SET', MK.bounty(id), JSON.stringify(pend)]);
    await b.endContest(rec.tid, now).catch(() => {});
    await log({ type: 'bounty_closed', round: id, entries: ranked.length });
    out.push(id);
  }
  return out;
}

/** for the keeper: closed contests waiting for places to be approved */
export async function bountiesToApprove() {
  const ids = (await redis(['LRANGE', MK.bounties, 0, 19])) || [];
  const out = [];
  for (const id of ids) {
    const rec = parse(await redis(['GET', MK.bounty(id)]));
    if (!rec?.pending || rec.settled) continue;
    const pot = BigInt(rec.potRaw);
    out.push({
      round: id, tid: rec.tid, pot: rec.pot, split: rec.split, closedAt: rec.pending.closedAt,
      place: rec.pending.places.length + 1, places: rec.pending.places,
      ranked: rec.pending.ranked.map((e) => ({ ...e, hasWallet: !!e.prizeWallet, taken: rec.pending.places.some((p) => p.no === e.no) })), // keeper only: full wallet so you can check it
      prizes: rec.split.map((pct) => Number((pot * BigInt(Math.round(pct * 100))) / 10000n)),
    });
  }
  return out;
}

/** keeper: give the next open place to an entry (no = null leaves that place empty). amounts come from the split */
export async function bountyAward(id, no, now = Date.now()) {
  const rec = parse(await redis(['GET', MK.bounty(id)]));
  if (!rec?.pending || rec.settled) return { ok: false, reason: 'that contest isn\'t waiting for approval' };
  const place = rec.pending.places.length + 1;
  if (place > rec.split.length) return { ok: false, reason: 'every place is decided' };
  if (no != null) {
    const e = rec.pending.ranked.find((x) => x.no === Number(no));
    if (!e) return { ok: false, reason: `No.${no} isn't an entry in this contest` };
    if (rec.pending.places.some((p) => p.no === e.no)) return { ok: false, reason: `No.${no} already has a place` };
    if (!e.prizeWallet) return { ok: false, reason: `No.${no} didn't leave a prize wallet, so it can't be paid` };
    if (e.banned) return { ok: false, reason: `No.${no}'s poster is banned` };
    rec.pending.places.push({ place, no: e.no, wallet: e.prizeWallet, worthy: e.worthy, holder: e.holder, at: now });
  } else rec.pending.places.push({ place, no: null, at: now });
  if (rec.pending.places.length < rec.split.length) {
    await redis(['SET', MK.bounty(id), JSON.stringify(rec)]);
    return { ok: true, place, next: rec.pending.places.length + 1 };
  }
  // every place decided: queue the prizes, return what's left to pode's pot
  const pot = BigInt(rec.potRaw);
  const winners = rec.pending.places.filter((p) => p.no != null);
  const pays = winners.map((w) => [w.wallet, (pot * BigInt(Math.round(rec.split[w.place - 1] * 100))) / 10000n]);
  const paid = pays.reduce((a, [, v]) => a + v, 0n);
  await queuePayouts(pays.filter(([, v]) => v > 0n), { id, n: rec.n }, 'bounty prize');
  if (pot > paid) await addCarry(pot - paid, `council ${id} bounty: places left empty`);
  const done = { ...rec, settled: true, settledAt: now, pending: undefined, winners: winners.map((w) => ({ no: w.no, place: w.place, pct: rec.split[w.place - 1], votes: w.worthy + w.holder, worthy: w.worthy, holder: w.holder })) };
  await redis(['SET', MK.bounty(id), JSON.stringify(done)]);
  await log({ type: 'bounty_done', round: id, winners: winners.length, amountRaw: paid.toString(), approvedBy: 'keeper' });
  await enqueueMemo({ kind: 'bounty-done', round: id, text: `council ${id} bounty: ${winners.length ? winners.map((w) => `#${w.place} No.${w.no} (${w.worthy} worthy, ${w.holder} holder votes)`).join(', ') : 'no places awarded'}. approved by the keeper; prizes queued, anything unawarded returns to pode's pot.` });
  return { ok: true, place, done: true, winners: winners.length };
}

/** carry out the winning choice. returns what happened (or would have, in dryrun) */
export async function carryOut(round, winner, now = Date.now()) {
  if (winner === 'keep') {
    // moves nothing, so it doesn't depend on spending being on. the amount is what pode holds now, not at open
    const bal = await podeBalances().catch(() => null);
    const raw = bal ? budgetFrom(round, bal, (await mintInfo()).decimals) : BigInt(round.budgetRaw);
    const total = GOV.pot === 'abovefloor' ? 0n : await addCarry(raw, `council round ${round.n}: holders voted keep`); // above-the-floor pots already hold it
    const { decimals } = await mintInfo();
    await enqueueMemo({ kind: 'keep', round: round.id, text: `council ${round.id} voted keep: nothing moves. ${Math.floor(toUi(raw, decimals))} pode rolls into the next round.` });
    return { done: true, type: 'keep', amount: toUi(raw, decimals), carried: toUi(total, decimals) };
  }
  if (POLICY.mode === 'off') return { done: false, why: 'pode\'s spending is switched off (PODE_SPEND_MODE=off). result recorded, nothing sent.' };
  if (await paused()) return { done: false, why: 'pode\'s spending is paused. result recorded, nothing sent.' };
  if (POLICY.mode === 'live' && !canSign()) return { done: false, why: 'pode can\'t sign (no PODE_SECRET_KEY). nothing sent.' };
  if (POLICY.mode === 'keeper' && !podeAddress()) return { done: false, why: 'pode\'s wallet isn\'t set (PODE_PUBLIC_KEY). nothing queued.' };
  const { decimals } = await mintInfo();
  // the amount is worked out from what pode holds right now, and never takes him under his floor
  const bal = await podeBalances();
  if (SOL_CHOICES.has(winner)) return planBuyback(round, winner, bal, now);
  let raw = budgetFrom(round, bal, decimals);
  // the voters asked for less than the whole pot: that's what gets committed (never more than the pot)
  if (round.amountVoted != null) { const want = toRaw(round.amountVoted, decimals); if (want < raw) raw = want; }
  if (round.sizePct != null) raw = (raw * BigInt(Math.round(Math.min(100, Math.max(0, round.sizePct)) * 100))) / 10000n; // pode's pick: his trust level sets the share
  if (raw <= 0n) return { done: false, why: `pode only holds his floor (${POLICY.keepPctSupply}% of supply). nothing moves.` };
  const amount = toUi(raw, decimals);
  const tag = `council round ${round.n}`;

  if (winner === 'burn') {
    const r = await execute('burn', [await burnIx(raw), memoIx(`pode: ${tag} voted burn. burning ${Math.floor(amount)} pode.`, podeAddress())], { amount, reason: `${tag}: holders voted burn` });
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
    await enqueueMemo({ kind: 'beanback', round: round.id, text: `council ${round.id} voted bean back: ${Math.floor(amount)} pode split among ${pays.length} wallets that fed pode, by how much they fed.${POLICY.mode === 'dryrun' ? ' (test mode)' : ''}` });
    return { done: true, type: 'beanback', amount, wallets: pays.length, dryrun: POLICY.mode === 'dryrun' || undefined };
  }
  if (winner === 'drip') {
    try {
      const r = await setRound({ id: `council-${round.n}`, budget: Math.floor(amount), end: new Date(now + round.claimDays * DAY).toISOString(), dripDays: MORE_SET.dripDays, split: await splitBasis(round) });
      await log({ type: 'airdrop_open', amount: r.budget, reason: `${tag}: holders voted drip`, round: r.id, drip: true, dryrun: POLICY.mode === 'dryrun' || undefined });
      return { done: true, type: 'drip', airdropRound: r.id, amount: r.budget, claimUntil: now + round.claimDays * DAY, dryrun: POLICY.mode === 'dryrun' || undefined };
    } catch (e) {
      return { done: false, why: `drip couldn't open: ${String(e.message || e)}` };
    }
  }
  if (winner === 'bounty') {
    const rec = await startBounty(round, raw, amount, now);
    await log({ type: 'bounty_open', round: round.id, amount, endsAt: rec.endsAt, tid: rec.tid, dryrun: POLICY.mode === 'dryrun' || undefined });
    await enqueueMemo({ kind: 'bounty', round: round.id, text: `council ${round.id} voted bounty: a ${Math.floor(amount)} pode contest is open on /b/ (thread ${rec.tid}) until ${new Date(rec.endsAt).toISOString().slice(0, 16)}Z. holders vote the entries.` });
    return { done: true, type: 'bounty', amount, tid: rec.tid, endsAt: rec.endsAt, dryrun: POLICY.mode === 'dryrun' || undefined };
  }
  if (winner === 'lp') return planLean(round, raw, amount, now, 'lp');
  if (winner === 'lock') {
    const unlockAt = now + round.lockDays * DAY;
    const l = await lockIxs(raw, unlockAt);
    const r = await execute('lock', [...l.ixs, memoIx(`pode: ${tag} voted lock. ${Math.floor(amount)} pode locked until ${new Date(unlockAt).toISOString().slice(0, 10)}.`, podeAddress())], {
      amount, reason: `${tag}: holders voted lock`, extraSigners: [l.base], extra: { escrow: l.escrow, unlockAt },
    });
    return { done: true, ...r };
  }
  if (winner === 'airdrop') {
    try {
      const r = await setRound({ id: `council-${round.n}`, budget: Math.floor(amount), end: new Date(now + round.claimDays * DAY).toISOString(), split: await splitBasis(round) });
      await log({ type: 'airdrop_open', amount: r.budget, reason: `${tag}: holders voted airdrop`, round: r.id, dryrun: POLICY.mode === 'dryrun' || undefined });
      return { done: true, type: 'airdrop', airdropRound: r.id, amount: r.budget, claimUntil: now + round.claimDays * DAY, dryrun: POLICY.mode === 'dryrun' || undefined };
    } catch (e) {
      return { done: false, why: `airdrop couldn't open: ${String(e.message || e)}` };
    }
  }
  return { done: false, why: 'unknown choice' };
}

/** pode's pick: his sealed call for this round, and the share of the pot his trust level allows. code, not the model, sets the size */
export async function podePick(round) {
  const AP = await import('./_apprentice.js');
  const rec = parse(await redis(['GET', `pode:app:call:${round.id}`]));
  let call = null;
  try { call = rec?.sealed ? JSON.parse(rec.sealed).call : null; } catch { call = null; }
  const trust = await AP.trustLevel();
  if (!call) return { call: null, why: 'pode made no sealed call this round', level: trust.level, pct: 0 };
  if (call === 'podepick' || !choicesOf(round).includes(call)) return { call: null, why: `his sealed call (${call}) isn't on this ballot`, level: trust.level, pct: 0 };
  return { call, level: trust.level, name: trust.name, pct: trust.pct, sealedSha256: rec.hash };
}

export async function closeRound(round, now = Date.now()) {
  // bean back counts feeds since the last close: this round's ledger is frozen under its id
  const check = await closeWeights(round);
  for (const k of [MK.fedTok, MK.fedSol]) { if (await redis(['EXISTS', k])) await redis(['RENAME', k, `${k}:${round.id}`]); }
  const t = await tally(round);
  const poll0 = await pollTally(round).catch(() => null);
  const d = decide(t, round, poll0);
  const { decimals } = await mintInfo();
  const fmt = (v) => toUi(v, decimals);
  const result = {
    winner: d.winner, why: d.why || null,
    totals: Object.fromEntries(Object.entries(t.totals).map(([k, v]) => [k, fmt(v)])),
    counts: t.counts, voters: t.voters, voted: fmt(t.voted),
    ...(check.done && !check.skipped ? { balanceChecked: true } : {}),
    poll: poll0, // the site poll: counts for GOV_POLL_SHARE of the result (never toward quorum)
    pollShare: poll0?.voters ? GOV.pollShare : 0,
    blended: blended(groupTally(t), groupPoll(poll0), groupedChoices(choicesOf(round))),
  };
  let actOn = d.winner;
  if (d.winner === 'podepick') {
    // holders handed the decision to pode: his call, sealed (and fingerprinted on-chain) before voting opened, is
    // what happens. the code sets the size from his scored trust level; amounts typed by voters don't apply.
    const pick = await podePick(round).catch((e) => ({ call: null, why: String(e.message || e).slice(0, 120) }));
    result.podePick = pick;
    actOn = pick.call;
    if (!actOn) result.why = `pode's pick: ${pick.why || 'no sealed call'}, so nothing moves`;
    else if (actOn !== 'keep') round = { ...round, sizePct: pick.pct };
  }
  if (actOn === 'lock' && d.winner === 'lock') {
    const lk = await lockDaysVoted(round, t, now).catch(() => null);
    if (lk) { round = { ...round, lockDays: lk.days }; result.lockVoted = { date: lk.date, days: lk.days }; }
  }
  if (actOn && GROUPS[actOn] && d.winner === actOn) {
    // a grouped option won: each part that got votes happens, sized by the average its voters asked for
    const parts = [];
    for (const c of GROUPS[actOn]) {
      if (!(t.counts?.[c] > 0)) continue;
      // amounts are stored in whole pode (or lamports for SOL options), the same units as a voter typed them
      const all = SOL_CHOICES.has(c) ? BigInt(Math.round((Number(round.solBudget) || 0) * 1e9)) : BigInt(Math.floor(Number(round.budget) || 0));
      const avg = await amountAverage(round, c, t, all).catch(() => null);
      const rr = avg == null ? round : SOL_CHOICES.has(c) ? { ...round, amountVotedLamports: avg.toString() } : { ...round, amountVoted: Number(avg) };
      const out = await carryOut(rr, c, now).catch((e) => ({ done: false, why: `failed: ${String(e.message || e).slice(0, 160)}` }));
      parts.push({ choice: c, averaged: avg == null ? 'all' : SOL_CHOICES.has(c) ? { sol: lamportsToSol(avg) } : Number(avg), outcome: out });
    }
    if (!parts.length) parts.push({ choice: GROUPS[actOn][0], averaged: 'all', outcome: await carryOut(round, GROUPS[actOn][0], now).catch((e) => ({ done: false, why: String(e.message || e).slice(0, 160) })) });
    result.parts = parts;
    const plist = parts.map((p) => ({ choice: p.choice, averaged: p.averaged, ...p.outcome }));
    result.outcome = parts.length === 1 ? { ...parts[0].outcome, parts: plist } : { done: parts.some((p) => p.outcome?.done), type: actOn, parts: plist, dryrun: parts.some((p) => p.outcome?.dryrun) || undefined };
    actOn = null; // already carried out
  }
  if (actOn && actOn !== 'keep' && d.winner !== 'podepick') {
    const asked = await amountVoted(round, d.winner, t).catch(() => null);
    result.amountVoted = asked == null ? 'all' : SOL_CHOICES.has(d.winner) ? { sol: lamportsToSol(asked) } : Number(asked);
    if (asked != null) round = SOL_CHOICES.has(d.winner) ? { ...round, amountVotedLamports: asked.toString() } : { ...round, amountVoted: Number(asked) };
  }
  if (!result.outcome) result.outcome = actOn ? await carryOut(round, actOn, now).catch((e) => ({ done: false, why: `failed: ${String(e.message || e).slice(0, 160)}` })) : { done: false, why: result.why || d.why };
  const closed = { ...round, status: 'closed', closedAt: now, result };
  const vh = await votesHash(round.id);
  const sh = await snapshotHash(round.id);
  closed.result.votesSha256 = vh.hash;
  closed.result.snapshotSha256 = sh.hash;
  await pipeline([['SET', K.cur, JSON.stringify(closed)], ['LPUSH', K.hist, JSON.stringify(closed)], ['LTRIM', K.hist, 0, 49]]);
  await log({ type: 'gov_result', round: round.id, winner: d.winner, why: result.why, amount: round.budget });
  const t2 = result.totals;
  const o = result.outcome || {};
  await enqueueMemo({ kind: 'close', round: round.id, text: `council ${round.id} closed. ${choicesOf(round).map((c) => `${CHOICE_WORD[c]} ${Math.floor(t2[c] || 0)}`).join(' / ')} from ${t.voters} wallets. ${d.winner ? `winner: ${d.winner}${result.podePick ? ` (pode chose ${result.podePick.call ? CHOICE_WORD[result.podePick.call] : 'nothing'}${result.podePick.call && result.podePick.call !== 'keep' ? ` at ${result.podePick.pct}% of the pot, trust level ${result.podePick.level}` : ''})` : ''}${o.dryrun ? ' (test mode, nothing sent)' : o.done ? '' : ' (not carried out)'}` : `nothing happens: ${d.why}`}. votes sha256 ${vh.hash}. snapshot sha256 ${sh.hash}.` });
  return closed;
}

/* ------------------------------------------------------------ the clock */

/* ------------------------------------------------------------ hold
 * The keeper can hold the council: the current vote still runs and closes, but no new round
 * opens until the keeper starts one from the desk. The first hold is put in place automatically,
 * with the reminder about Christmas, and after a start the weekly schedule carries on from there.
 */
/** time between round openings */
export const everyMs = () => (GOV.everyHours ? GOV.everyHours * HOUR : GOV.everyDays * DAY);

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
/** the round's budget, worked out from what pode holds right now: GOV_ROUND_PCT of his pode (plus anything carried in),
 * capped by GOV_ROUND_MAX_TOKENS, and never taking him under his floor (PODE_KEEP_PCT_SUPPLY of supply). */
export function budgetFrom(round, bal, decimals) {
  if (GOV.pot === 'abovefloor') {
    // pode keeps his floor; what's above it is what the holders vote on
    let raw = (spendableRaw(bal) * BigInt(Math.round(GOV.potPct * 100))) / 10000n;
    if (GOV.roundMaxTokens > 0) { const cap = toRaw(GOV.roundMaxTokens, decimals); if (raw > cap) raw = cap; }
    return raw;
  }
  let raw = (BigInt(bal.tokenRaw) * BigInt(Math.round(GOV.roundPct * 100))) / 10000n;
  if (GOV.roundMaxTokens > 0) { const cap = toRaw(GOV.roundMaxTokens, decimals); if (raw > cap) raw = cap; }
  if (round?.carriedIn) raw += toRaw(round.carriedIn, decimals);
  const room = spendableRaw(bal);
  return raw > room ? room : raw;
}

/** while voting, the budget follows pode's wallet (checked at most every few minutes). votes stay as cast. */
export async function refreshBudget(round, now = Date.now(), { balances = podeBalances, every = 5 * 60 * 1000 } = {}) {
  const addr = podeAddress()?.toBase58();
  if (!addr || round?.status !== 'voting') return { refreshed: false };
  if (round.walletAddr === addr && round.budgetAt && now - round.budgetAt < every) return { refreshed: false };
  const bal = await balances();
  if (bal?.tokenRaw == null) return { refreshed: false };
  const { decimals } = await mintInfo();
  const raw = budgetFrom(round, bal, decimals);
  const solLamports = BigInt(Math.round((Number(bal.sol) || 0) * 1e9));
  const solPotL = solPot(solLamports, GOV.solReserve);
  const next = { ...round, budget: toUi(raw, decimals), budgetRaw: raw.toString(), walletNow: toUi(bal.tokenRaw, decimals), walletAddr: addr, budgetAt: now,
    solBudget: lamportsToSol(solPotL), solNow: lamportsToSol(solLamports), solReserve: GOV.solReserve,
    floor: toUi(floorRaw(bal.supplyRaw), decimals) };
  await redis(['SET', K.cur, JSON.stringify(next)]);
  if (round.walletAddr !== addr) await log({ type: 'gov_rebudget', round: round.id, amount: next.budget, was: round.budget, wallet: addr });
  return { refreshed: true, round: next };
}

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
    if (round?.status === 'voting') {
      const r = await refreshBudget(round, now).catch((e) => (console.error('budget', e.message), {}));
      if (r.refreshed) round = r.round;
    }
    await settleBounties(now).catch((e) => console.error('bounties', e.message));
    await flushPayouts(4).catch((e) => console.error('payouts', e.message));
    if (GOV.restart) await publishClosedEarly(GOV.restart).catch((e) => console.error('publish closed early', e.message));
    if (round?.status === 'voting' && GOV.restart && round.id === GOV.restart && !(await redis(['GET', `pode:gov:restarted:${round.id}`]))) {
      // a test restart: this round ends with no result (nothing moves, it's left out of the history) and a fresh round
      // replaces it. it's only marked done once the new round exists, so a cut-off attempt just runs again
      const out = await openRound(now, opts);
      if (out.opened) {
        await redis(['SET', `pode:gov:restarted:${round.id}`, String(now)]);
        await log({ type: 'gov_cancel', round: round.id, why: 'restarted for testing', next: out.opened.id });
      }
      return out;
    }
    if (round?.status === 'voting' && GOV.shorten === round.id && round.endsAt > now + GOV.voteHours * HOUR
      && (await redis(['SET', `pode:gov:shortened:${round.id}`, String(now), 'NX'])) === 'OK') {
      round = { ...round, endsAt: now + GOV.voteHours * HOUR, shortenedAt: now };
      await redis(['SET', K.cur, JSON.stringify(round)]);
      await log({ type: 'gov_shorten', round: round.id, endsAt: round.endsAt });
    }
    if (round?.status === 'voting' && now >= round.endsAt) return { closed: await closeRound(round, now) };
    if (round?.status === 'voting' && GOV.addOptions === round.id) {
      const missing = ballot().filter((c) => !choicesOf(round).includes(c));
      if (missing.length && (await redis(['SET', `pode:gov:added:${round.id}:${missing.join(',')}`, String(now), 'NX'])) === 'OK') {
        round = { ...round, choices: [...choicesOf(round), ...missing], optionsAddedAt: now };
        await redis(['SET', K.cur, JSON.stringify(round)]);
        await log({ type: 'gov_option', round: round.id, option: missing.join(','), options: missing.map((c) => CHOICE_WORD[c]) });
        await enqueueMemo({ kind: 'option', round: round.id, text: `council ${round.id}: added while voting is open: ${missing.map((c) => CHOICE_WORD[c]).join(', ')}. votes already cast stay as they are.` });
      }
    }
    if (round?.status === 'voting' && GOV.trimOptions === round.id) {
      const keep = choicesOf(round).filter((c) => ballot().includes(c));
      const t = keep.length >= 2 && keep.length < choicesOf(round).length ? await tally(round).catch(() => null) : null;
      const poll = t ? await pollTally(round).catch(() => null) : null;
      if (t && !t.voters && !poll?.voters && (await redis(['SET', `pode:gov:trimmed:${round.id}`, String(now), 'NX'])) === 'OK') {
        round = { ...round, choices: keep, optionsTrimmedAt: now };
        await redis(['SET', K.cur, JSON.stringify(round)]);
        await log({ type: 'gov_trim', round: round.id, options: keep });
        await enqueueMemo({ kind: 'option', round: round.id, text: `council ${round.id}: options cut down before any votes: ${groupedChoices(keep).map((c) => GROUP_WORD[c] || CHOICE_WORD[c]).join(', ')}.` });
      }
    }
    if (round?.status === 'voting') return { voting: round.id };
    if (GOV.releaseHold && (await redis(['SET', `pode:gov:holdreleased:${GOV.releaseHold}`, String(now), 'NX'])) === 'OK') {
      await redis(['SET', HOLD_SEEDED, '1']);
      await redis(['DEL', HOLD]);
      await log({ type: 'gov_hold', released: true, why: 'test cadence' });
    }
    if (!opts.force) {
      const hold = await getHold(now);
      if (hold) return { held: true, hold };
    }
    const last = round?.openedAt || 0;
    if (opts.force || now - last >= everyMs()) return await openRound(now, opts);
    return { next: last + everyMs() };
  } finally {
    await redis(['DEL', K.busy]);
  }
}

/** everything needed to re-check a round yourself: snapshot, votes with voter signatures, memo signatures */
export async function roundRecord(id) {
  if (!/^r\d+$/.test(String(id))) return null;
  const [snap, votes, sigs, vmemo, openSig, closeSig, venv, late, fin, amts] = await Promise.all([
    redis(['HGETALL', `pode:gov:snap:${id}`]), redis(['HGETALL', `pode:gov:votes:${id}`]), redis(['HGETALL', `pode:gov:vsig:${id}`]),
    redis(['HGETALL', `pode:gov:vmemo:${id}`]), redis(['GET', `pode:gov:memo:${id}:open`]), redis(['GET', `pode:gov:memo:${id}:close`]),
    redis(['HGETALL', `pode:gov:venv:${id}`]), redis(['HGETALL', LATE(id)]), redis(['HGETALL', FINAL(id)]), redis(['HGETALL', AMT(id)]),
  ]);
  const obj = (f) => { const o = {}; for (let i = 0; i < (f || []).length; i += 2) o[f[i]] = f[i + 1]; return o; };
  const s = obj(snap); const v = obj(votes); const g = obj(sigs); const m = obj(vmemo); const e = obj(venv); const a = obj(amts);
  return {
    round: id,
    howToVerify: 'votes sent as a transaction show voterSignature "tx:<signature>": that transaction, signed by the wallet and sent to pode\'s wallet, carries a memo "pode vote <round> <choice> [amount]". question rounds: one vote per person, no wallet. each voter is listed as q:<tag>, a one-way hash of their browser id, with no signature; votes sha256 is the same sorted "voter:choice:" lines. wallet rounds: snapshot sha256 = sha256 of "wallet:rawweight" lines sorted by wallet, joined by \\n. votes sha256 = sha256 of "wallet:choice:voterSignature" lines sorted by wallet. each voterSignature is an ed25519 signature by the wallet over the message in voteMessage, or, where signedEnvelope is given, over those bytes (a solana off-chain message whose text is that vote message).',
    voteMessageTemplate: 'pode council round <n> (<id>): I vote <choice>[ with <amount> pode]. wallet <wallet>',
    amountRule: 'each voter may name how many whole pode go to their pick (none = all of the pot). at close, the winning side\'s amounts are sorted, "all" last, and the one where half the winning side\'s vote weight is reached is used, capped at the pot.',
    memos: { open: openSig || null, close: closeSig || null },
    snapshot: Object.entries(s).map(([wallet, rawWeight]) => ({ wallet, rawWeight })).sort((a, b) => (a.wallet < b.wallet ? -1 : 1)),
    // open-door rounds only: wallets outside the snapshot that voted, weighted by their balance when they first voted
    lateWeights: Object.entries(obj(late)).map(([wallet, rawWeight]) => ({ wallet, rawWeight })).sort((a, b) => (a.wallet < b.wallet ? -1 : 1)),
    // open-door rounds: each voter's weight at close = the smaller of their fixed weight and their balance then
    closeWeights: Object.entries(obj(fin)).map(([wallet, rawWeight]) => ({ wallet, rawWeight })).sort((a, b) => (a.wallet < b.wallet ? -1 : 1)),
    votes: Object.entries(v).map(([wallet, choice]) => ({ wallet, choice, amount: a[wallet] != null ? Number(a[wallet]) : 'all', voterSignature: g[wallet] || null, ...(e[wallet] ? { signedEnvelope: e[wallet] } : {}), memo: m[wallet] || null })).sort((a, b) => (a.wallet < b.wallet ? -1 : 1)),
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
    const fmt = (v) => toUi(v, decimals);
    const poll = await pollTally(round).catch(() => null);
    live = { totals: Object.fromEntries(Object.entries(t.totals).map(([k, v]) => [k, fmt(v)])), counts: t.counts, voters: t.voters, voted: fmt(t.voted), poll,
      blended: blended(groupTally(t), groupPoll(poll), groupedChoices(choicesOf(round))), pollShare: poll?.voters ? GOV.pollShare : 0,
      // grouped options: the members added together, as the ballot shows them
      groups: Object.fromEntries(Object.keys(GROUPS).filter((g) => choicesOf(round).includes(GROUPS[g][0])).map((g) => [g, { label: GROUP_WORD[g], members: GROUPS[g].filter((c) => choicesOf(round).includes(c)), total: fmt(groupTally(t).totals[g] || 0n), count: groupTally(t).counts[g] || 0 }])) };
    // what each side is asking to commit so far (the middle of their numbers; 'all' = the whole pot)
    const amap = await redis(['HGETALL', AMT(round.id)]).catch(() => null) || [];
    const am = new Map(); for (let i = 0; i < amap.length; i += 2) am.set(amap[i], amap[i + 1]);
    live.amounts = {};
    for (const c of choicesOf(round)) {
      const mine = t.rows.filter(([, ch]) => ch === c);
      if (!mine.length || c === 'keep') continue;
      const m = weightedMedian(mine.map(([k, , w]) => [am.has(k) ? BigInt(am.get(k)) : null, w]));
      live.amounts[c] = m == null ? 'all' : SOL_CHOICES.has(c) ? { sol: Math.min(lamportsToSol(m), Number(round.solBudget ?? Infinity)) } : Math.min(Number(m), Number(round.budget));
    }
    // the lock length lock voters are picking so far, and the dates they can pick from
    const lk = choicesOf(round).includes('lock') ? await lockDaysVoted(round, t, round.endsAt).catch(() => null) : null;
    const b = unlockBounds(round);
    live.lock = { date: lk?.date || null, days: lk?.days || null, min: isoDay(b.min), max: isoDay(b.max), def: isoDay(b.def) };
  }
  const { budgetRaw, totalWeightRaw, ...pub } = round;
  const [openMemo, closeMemo] = await Promise.all([redis(['GET', `pode:gov:memo:${round.id}:open`]), redis(['GET', `pode:gov:memo:${round.id}:close`])]);
  const held = !!(await getHold());
  const openDoor = round.status === 'voting' ? await anyHolder(round) : !!(await redis(['GET', ANY(round.id)]));
  return {
    active: govActive(), config: publicConfig(), voteTo: podeAddress()?.toBase58() || null, txVoteLamports: TXVOTE_LAMPORTS, round: { ...pub, live, quorumWeight: round.totalWeight * (round.quorumPct / 100), memos: { open: openMemo, close: closeMemo } },
    held, openDoor,
    nextOpen: round.status === 'closed' && !held ? round.openedAt + everyMs() : null,
    history: (await history(5)).map(({ budgetRaw: _b, totalWeightRaw: _t, ...h }) => h),
  };
}

export function publicConfig() {
  // the lean lock's fee and range are keeper settings, kept off the public feed
  const { leanFeePct: _f, leanRangeMult: _r, restart: _rs, addOptions: _ao, shorten: _sh, releaseHold: _rh, ...pub } = GOV;
  pub.ballot = ballot();
  pub.everyLabel = GOV.everyHours ? `${GOV.everyHours} hours` : `${GOV.everyDays} days`;
  return { ...pub, spendMode: POLICY.mode, keepPctSupply: POLICY.keepPctSupply, sizeBands: AIRDROP.sizeBands, payTiers: AIRDROP.payTiers, minDays: AIRDROP.minDays, fullDays: AIRDROP.fullDays, maxMult: AIRDROP.maxMult };
}


/* ------------------------------------------------------------ votes sent as a transaction (no wallet connection) */
// the holder sends pode's wallet a tiny transaction from their own wallet app with a memo like
//   pode vote r2 burn 500000      (amount optional: blank = all of the pot)
// the fee payer signed it, so it proves the wallet; its pode counts like any wallet vote.
const MEMO_VOTE_RE = /^\s*pode\s+vote\s+(r\d+)\s+([a-z]+)(?:\s+([\d.,_]+[km]?))?(?:\s+(\d{4}-\d{2}-\d{2}))?\s*$/i; // lock votes may end with an unlock date
export const TXVOTE_LAMPORTS = 1000; // 0.000001 SOL, what the Solana Pay link sends
const MEMO_BOUNTY_RE = /^\s*pode\s+vote\s+no\.?\s*(\d+)\s*$/i;
export function parseMemoVote(text) {
  const t = String(text || '').replace(/^\[\d+\]\s*/, '');
  const b = MEMO_BOUNTY_RE.exec(t);
  if (b) return { bounty: Number(b[1]) };
  const m = MEMO_VOTE_RE.exec(t);
  if (!m) return null;
  return { round: m[1].toLowerCase(), choice: m[2].toLowerCase(), amount: m[3] ?? null, unlock: m[4] ?? null };
}
const TXSEEN = (sig) => `pode:gov:tx:${sig}`;
const TXAT = (id) => `pode:gov:txat:${id}`;

/** count one transaction as a vote, if it is one. safe to call more than once per signature */
export async function txVote(sig, { getTx = (x) => conn().getParsedTransaction(x, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' }) } = {}) {
  sig = String(sig || '').trim().replace(/^.*\/tx\//, '').replace(/[?#].*$/, '');
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(sig)) return { ok: false, reason: 'that doesn\'t look like a transaction signature or link' };
  const done = await redis(['GET', TXSEEN(sig)]);
  if (done) return JSON.parse(done);
  const tx = await getTx(sig);
  if (!tx) return { ok: false, pending: true, reason: 'that transaction isn\'t confirmed yet. give it a few seconds.' };
  const finish = async (r) => { await redis(['SET', TXSEEN(sig), JSON.stringify(r), 'EX', 86400 * 30]); return r; };
  if (tx.meta?.err) return finish({ ok: false, reason: 'that transaction failed on-chain, so it doesn\'t count' });
  const keys = tx.transaction.message.accountKeys.map((k) => ({ key: (k.pubkey?.toBase58?.() || String(k.pubkey || k)), signer: !!k.signer }));
  // sent to pode's wallet (found automatically) or to the voter's own wallet (nothing leaves it): either way the
  // fee payer signed it, which is what proves the vote
  const pode = podeAddress()?.toBase58();
  const voter = keys[0]?.signer ? keys[0].key : null;
  if (!voter || voter === pode) return finish({ ok: false, reason: 'no voter wallet in that transaction' });
  let memo = null;
  for (const ix of tx.transaction.message.instructions) if (ix.program === 'spl-memo' && typeof ix.parsed === 'string') memo = ix.parsed;
  const v = parseMemoVote(memo);
  if (!v) return finish({ ok: false, reason: 'that transaction has no vote memo (it should read like "pode vote r2 burn")' });
  if (v.bounty) {
    // a /b/ contest vote: same proof (the wallet signed the transaction), newest per wallet wins
    const at = (tx.blockTime || Math.floor(Date.now() / 1000)) * 1000;
    const slot = Number(tx.slot || 0);
    const last = Number((await redis(['HGET', TXAT('bounty'), voter])) || 0);
    if (slot && last && slot <= last) return finish({ ok: false, reason: 'a newer vote from this wallet already counts' });
    const r = await bountyVote(voter, v.bounty, at);
    if (r.ok) await redis(['HSET', TXAT('bounty'), voter, String(slot)]);
    return finish({ ...r, wallet: voter, viaTx: true, bounty: true });
  }
  const round = await current();
  if (!round || round.status !== 'voting' || round.id !== v.round) return finish({ ok: false, reason: `that vote is for ${v.round}, which isn't the round that's open` });
  const at = (tx.blockTime || Math.floor(Date.now() / 1000)) * 1000;
  if (at < round.openedAt) return finish({ ok: false, reason: 'that transaction was sent before this round opened' });
  // votes can arrive out of order: only a newer transaction replaces a wallet's earlier one
  const slot = Number(tx.slot || 0);
  const last = Number((await redis(['HGET', TXAT(round.id), voter])) || 0);
  if (slot && last && slot <= last) return finish({ ok: false, reason: 'a newer vote from this wallet already counts' });
  const r = await castVote(voter, v.choice, at, { viaTx: sig, amount: v.amount, unlock: v.unlock });
  if (r.ok) await pipeline([['HSET', TXAT(round.id), voter, String(slot)], ['EXPIRE', TXAT(round.id), Math.ceil((round.endsAt - Date.now()) / 1000) + 86400 * 30]]);
  return finish({ ...r, wallet: voter, viaTx: true });
}

/** "i sent my vote to myself": look through that wallet's own recent transactions for a vote memo */
export async function scanWalletVotes(wallet, { list = null } = {}) {
  let pk;
  try { pk = new PublicKey(String(wallet || '').trim()); } catch { return { ok: false, reason: 'that isn\'t a wallet address' }; }
  const infos = list || (await conn().getSignaturesForAddress(pk, { limit: 15 }));
  const hits = infos.filter((i) => !i.err && i.memo && /pode\s+vote/i.test(i.memo)).reverse(); // oldest first: the newest ends up counting
  if (!hits.length) return { ok: false, reason: 'no vote memo in that wallet\'s last 15 transactions yet. if you just sent it, give it a few seconds.' };
  let last = null;
  for (const i of hits) { const r = await txVote(i.signature).catch((e) => ({ ok: false, reason: e.message })); if (r.ok || !last) last = r; }
  return last;
}

/** look through pode's recent transactions for vote memos (cheap: the memo comes with the signature list) */
export async function scanTxVotes({ list = null, force = false } = {}) {
  if (!force && (await redis(['SET', 'pode:gov:txscan', '1', 'NX', 'EX', 15])) !== 'OK') return { skipped: true };
  const { recentPodeSignatures } = await import('./_solana.js');
  const infos = list || (await recentPodeSignatures(40));
  const hits = infos.filter((i) => i.memo && /pode\s+vote/i.test(i.memo));
  const out = [];
  for (const i of hits.slice(0, 10)) out.push(await txVote(i.signature).catch((e) => ({ ok: false, reason: e.message })));
  return { found: hits.length, counted: out.filter((x) => x.ok).length };
}


/* ------------------------------------------------------------ the site poll (no wallet; counts for a quarter of the result)
 * anyone can vote on the site without a wallet: one vote per browser (a few per connection), after answering
 * pode's question (the same one /b/ asks before posting). these votes are shown next to the result as a
 * community poll. they never decide anything: only holder votes sent from a wallet app do. */
const POLL = (id) => `pode:gov:poll:${id}`;
const POLLIP = (id, ip) => `pode:gov:pollip:${id}:${crypto.createHash('sha256').update(`${id}:${ip}`).digest('hex').slice(0, 24)}`;
const VISITOR_RE = /^[a-z0-9-]{8,64}$/i;
export const POLL_PER_IP = Math.max(1, Math.floor(Number(process.env.GOV_VOTES_PER_IP || 3)));
const pollKey = (visitor) => `s:${crypto.createHash('sha256').update(`pode-poll:${visitor}`).digest('hex').slice(0, 24)}`;

export async function castSiteVote({ visitor, ip, choice, answer, remove = false }, now = Date.now(), { answerOk = null } = {}) {
  const round = await current();
  if (!round || round.status !== 'voting') return { ok: false, reason: 'no vote is open right now' };
  if (now >= round.endsAt) return { ok: false, reason: 'voting for this round just closed' };
  if (!remove && !choicesOf(round).includes(choice)) return { ok: false, reason: `pick ${choiceWords(round)}` };
  if (!VISITOR_RE.test(String(visitor || ''))) return { ok: false, reason: 'reload the page and try again' };
  const check = answerOk || (await import('./_board.js')).boardAnswerOk;
  const good = await check(answer);
  if (good === null) return { ok: false, reason: 'site voting isn\'t set up yet. check back soon.' };
  if (!good) return { ok: false, wrong: true, reason: 'that\'s not it. what was pode born in?' };
  const key = pollKey(visitor);
  const prev = await redis(['HGET', POLL(round.id), key]);
  // taking a site vote back: the browser's vote comes off the poll
  if (remove) {
    if (prev) await redis(['HDEL', POLL(round.id), key]);
    return { ok: true, round: round.id, removed: prev || null, poll: true };
  }
  if (prev === choice) return { ok: true, round: round.id, choice, same: true, poll: true };
  // a browser can change its site vote as often as it likes; the endpoint's rate limit keeps that sane
  if (!prev) {
    const k = POLLIP(round.id, ip || 'none');
    await redis(['SADD', k, key]);
    if (Number(await redis(['SCARD', k])) > POLL_PER_IP) {
      await redis(['SREM', k, key]);
      return { ok: false, reason: `this connection has already cast ${POLL_PER_IP} site votes this round.` };
    }
    await redis(['EXPIRE', k, Math.ceil((round.endsAt - now) / 1000) + 86400]);
  }
  await pipeline([['HSET', POLL(round.id), key, choice], ['EXPIRE', POLL(round.id), Math.ceil((round.endsAt - now) / 1000) + 86400 * 400]]);
  return { ok: true, round: round.id, choice, changed: prev && prev !== choice ? prev : null, poll: true };
}

export async function mySiteVote(visitor) {
  const round = await current();
  if (!round || !VISITOR_RE.test(String(visitor || ''))) return null;
  return { round: round.id, choice: (await redis(['HGET', POLL(round.id), pollKey(visitor)])) || null };
}

/** the poll's counts: one per browser. together they count for GOV.pollShare of the result */
export async function pollTally(round) {
  const all = (await redis(['HGETALL', POLL(round.id)])) || [];
  const counts = {};
  for (let i = 1; i < all.length; i += 2) if (CHOICES.includes(all[i])) counts[all[i]] = (counts[all[i]] || 0) + 1;
  return { counts, voters: all.length / 2 };
}


/* ------------------------------------------------------------ publishing a round that was closed early
 * a test restart replaces the open round without closing it. its votes are still stored, so it's published to the
 * history as "closed early": the real tally, no winner, nothing carried out. round 1's details are the ones it showed
 * publicly while it was open (a one-vote-per-person round: anyone who answered pode's question could vote). */
const CLOSED_EARLY_META = {
  r1: { id: 'r1', n: 1, openedAt: 1797556465461, endsAt: 1797729265461, budget: 14556434.5646, walletAtOpen: 24163522.341811,
    holders: 49, quorumPct: 5, lockDays: 90, claimDays: 7, lockVenue: 'lean', choices: CHOICES, mode: 'question', quorumVoters: 10 },
};
export async function publishClosedEarly(id = GOV.restart, { meta = CLOSED_EARLY_META[id] } = {}) {
  if (!id || !meta) return { published: false };
  const at = Number(await redis(['GET', `pode:gov:restarted:${id}`])) || 0;
  if (!at) return { published: false, why: 'not restarted yet' };
  if ((await redis(['SET', `pode:gov:published:${id}`, String(Date.now()), 'NX'])) !== 'OK') return { published: false, why: 'already published' };
  const flat = (await redis(['HGETALL', K.votes(id)])) || [];
  const amtFlat = (await redis(['HGETALL', AMT(id)])) || [];
  const amt = new Map(); for (let i = 0; i < amtFlat.length; i += 2) amt.set(amtFlat[i], amtFlat[i + 1]);
  const totals = Object.fromEntries(meta.choices.map((c) => [c, 0]));
  const rows = [];
  for (let i = 0; i < flat.length; i += 2) if (flat[i + 1] in totals) { totals[flat[i + 1]] += 1; rows.push([flat[i], flat[i + 1]]); }
  const voters = rows.length;
  const amounts = {};
  for (const c of meta.choices) {
    const mine = rows.filter(([, ch]) => ch === c);
    if (!mine.length || c === 'keep') continue;
    const m = weightedMedian(mine.map(([k]) => [amt.has(k) ? BigInt(amt.get(k)) : null, 1n]));
    amounts[c] = m == null ? 'all' : Number(m);
  }
  const [lead] = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  const vh = await votesHash(id);
  const sh = await snapshotHash(id);
  const record = { ...meta, status: 'closed', closedEarly: true, closedAt: at,
    result: { winner: null, why: `closed early for a testing restart (${voters} of the ${meta.quorumVoters} voters needed)`, leading: lead && lead[1] > 0 ? lead[0] : null,
      totals, counts: totals, voters, voted: voters, mode: meta.mode, quorumVoters: meta.quorumVoters, amounts,
      outcome: { done: false, why: 'closed early: nothing carried out' }, votesSha256: vh.hash, snapshotSha256: sh.hash } };
  // newest first: it goes below any round that closed after it
  const hist = await history(50);
  if (hist.some((h) => h?.id === id)) return { published: false, why: 'already in the history' };
  await redis(['RPUSH', K.hist, JSON.stringify(record)]);
  await log({ type: 'gov_result', round: id, winner: null, why: record.result.why, closedEarly: true });
  await enqueueMemo({ kind: 'close', round: id, text: `council ${id} closed early for a testing restart. ${meta.choices.filter((c) => totals[c]).map((c) => `${CHOICE_WORD[c]} ${totals[c]}`).join(' / ') || 'no votes'} from ${voters} voters, one vote each. no result (${meta.quorumVoters} voters needed), nothing moves. votes sha256 ${vh.hash}.` });
  return { published: true, record };
}


/* ------------------------------------------------------------ split airdrops: no price, no market cap
 * a council airdrop (or drip) splits the voted pode across the wallets in the round's snapshot, by balance (capped
 * per wallet like every airdrop) and how long they've held. see splitShare in _roundmath.js: the shares can never
 * add up to more than the amount. */
export async function splitBasis(round) {
  const { AIRDROP } = await import('./_airdrop.js');
  const { decimals } = await mintInfo();
  const cap = toRaw(AIRDROP.balanceCap, decimals);
  const flat = (await redis(['HGETALL', K.snap(round.id)])) || [];
  let total = 0n;
  for (let i = 0; i < flat.length; i += 2) {
    if (excludedReason(flat[i])) continue;
    const b = BigInt(flat[i + 1] || 0);
    total += cap > 0n && b > cap ? cap : b;
  }
  return { snapshot: round.id, totalCountedRaw: total.toString() };
}

/* ------------------------------------------------------------ buybacks: spend SOL above the fee reserve
 * the keeper swaps exactly the planned SOL for pode from pode's wallet (jupiter), then pastes the transaction.
 * pode checks it on-chain and records the pode received. buyback & burn then queues a burn of exactly that pode. */
async function planBuyback(round, winner, bal, now) {
  const have = BigInt(Math.round((Number(bal.sol) || 0) * 1e9));
  const pot = solPot(have, Math.max(GOV.solReserve, POLICY.solReserve));
  let lamports = pot;
  if (round.amountVotedLamports != null) { const want = BigInt(round.amountVotedLamports); if (want < lamports) lamports = want; }
  if (round.sizePct != null) lamports = (lamports * BigInt(Math.round(Math.min(100, Math.max(0, round.sizePct)) * 100))) / 10000n;
  if (lamports <= 0n) return { done: false, type: winner, why: `pode's wallet has no SOL above the ${Math.max(GOV.solReserve, POLICY.solReserve)} SOL fee reserve. nothing moves.` };
  const sol = lamportsToSol(lamports);
  const then = winner === 'buyburn' ? 'burn' : 'keep';
  const t = { kind: winner, round: round.id, n: round.n, status: 'awaiting keeper', venue: 'jupiter', lamports: lamports.toString(), sol, then, plannedAt: now,
    owner: podeAddress()?.toBase58() || null, dryrun: POLICY.mode === 'dryrun' || undefined };
  await pipeline([['SET', LK.plan(round.id), JSON.stringify(t)], ['LREM', LK.list, 0, round.id], ['LPUSH', LK.list, round.id], ['LTRIM', LK.list, 0, 19]]);
  await log({ type: winner, pending: true, sol, reason: `council round ${round.n}: holders voted ${CHOICE_WORD[winner]}`, dryrun: t.dryrun });
  await enqueueMemo({ kind: winner, round: round.id, text: `council ${round.id} voted ${CHOICE_WORD[winner]}: ${sol} SOL from pode's wallet buys pode${then === 'burn' ? ', and every pode bought is burned' : ', which stays in pode\'s wallet'}. pode records the swap when it lands.${t.dryrun ? ' (test mode)' : ''}` });
  return { done: true, type: winner, sol, then, pending: 'keeper swaps on jupiter', dryrun: t.dryrun };
}

/** check the keeper's swap: pode signed it, pode's SOL went down by about the plan (never more), pode's pode went up */
async function verifyBuyback(t, signature, tx) {
  const pode = podeAddress()?.toBase58();
  const keys = tx.transaction.message.accountKeys.map((k) => k.pubkey?.toBase58?.() || String(k.pubkey || k));
  const i = keys.indexOf(pode);
  const spent = i >= 0 && tx.meta?.preBalances && tx.meta?.postBalances ? BigInt(tx.meta.preBalances[i] - tx.meta.postBalances[i]) : 0n;
  const plan = BigInt(t.lamports);
  const feeRoom = 20_000_000n; // up to 0.02 SOL of network/priority fees and token-account rent on top
  if (spent > plan + feeRoom) return { ok: false, reason: `pode's wallet spent ${lamportsToSol(spent)} SOL; the plan is ${t.sol} SOL` };
  if (spent * 100n < plan * 90n) return { ok: false, reason: `pode's wallet only spent ${lamportsToSol(spent)} SOL; the plan is ${t.sol} SOL` };
  const mint = MINT.toBase58();
  const bal = (arr) => (arr || []).filter((b) => b.mint === mint && b.owner === pode).reduce((a, b) => a + BigInt(b.uiTokenAmount.amount), 0n);
  const got = bal(tx.meta?.postTokenBalances) - bal(tx.meta?.preTokenBalances);
  if (got <= 0n) return { ok: false, reason: 'pode\'s wallet didn\'t receive any pode in that transaction' };
  const { decimals } = await mintInfo();
  const received = toUi(got, decimals);
  const done = { ...t, status: t.then === 'burn' ? 'bought, burning' : 'done', signature: String(signature), boughtAt: (tx.blockTime || 0) * 1000 || Date.now(), spentLamports: spent.toString(), receivedRaw: got.toString(), received };
  await redis(['SET', LK.plan(t.round), JSON.stringify(done)]);
  await log({ type: t.kind, sol: lamportsToSol(spent), amount: received, sig: String(signature), reason: `council round ${t.n}: buyback recorded`, dryrun: t.dryrun });
  if (t.then === 'burn') {
    const r = await execute('burn', [await burnIx(got), memoIx(`pode: council round ${t.n} buyback & burn. burning the ${Math.floor(received)} pode bought with ${t.sol} SOL.`, podeAddress())], { amount: received, reason: `council round ${t.n}: buyback & burn` });
    const fin = { ...done, status: r.sig ? 'done' : 'burn queued', burn: { queued: r.queued || null, sig: r.sig || null, dryrun: r.dryrun || undefined } };
    await redis(['SET', LK.plan(t.round), JSON.stringify(fin)]);
    return { ok: true, lock: fin };
  }
  await enqueueMemo({ kind: 'buykeep-done', round: t.round, text: `council ${t.round} buyback done: ${t.sol} SOL bought ${Math.floor(received)} pode for pode's wallet. tx ${signature}` });
  return { ok: true, lock: done };
}
