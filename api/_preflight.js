// Pre-flight: before pode's wallet sends anything, check that every program the transaction calls is
// still the exact code that was approved. Read straight from the chain (pode's own RPC), not from Lean.
//
//  - upgradeable programs: the program points at a "programdata" account. Its header holds the slot the code
//    was last deployed at and the upgrade authority. Any upgrade changes the deploy slot. We also keep the
//    sha256 of the code itself.
//  - non-upgradeable programs (old loaders): frozen forever; we hash the code once.
//  - built-ins (system program, compute budget): part of the validator, skipped.
//
// The first check of a program records a baseline ("approved: first check"). After that, any change blocks
// money from moving, pauses spending, and waits for the keeper to look and approve the new code.
import crypto from 'node:crypto';
import { PublicKey } from '@solana/web3.js';
import { hasRedis, redis } from './_lib.js';
import { conn } from './_solana.js';

export const LOADERS = {
  upgradeable: 'BPFLoaderUpgradeab1e11111111111111111111111',
  v2: 'BPFLoader2111111111111111111111111111111111',
  v1: 'BPFLoader1111111111111111111111111111111111',
  native: 'NativeLoader1111111111111111111111111111111',
};
const BUILTINS = new Set(['11111111111111111111111111111111', 'ComputeBudget111111111111111111111111111111']);
export const KNOWN = {
  TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb: 'Token-2022 (PODE transfers and burns)',
  TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: 'SPL Token',
  ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL: 'Associated Token Account',
  LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn: 'Jupiter Lock (round 1 locks)',
  E7t84KhzNoYonT5UmzYKPVvW3WJKazj2Q34A1fhiCDJs: 'Lean AMM v2 (council locks)',
  MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr: 'Memo (on-chain records)',
};
/** the programs pode's treasury can touch; watched daily even when nothing is being sent */
export const TREASURY_PROGRAMS = Object.keys(KNOWN);
const K = { approved: 'pode:preflight:approved', last: 'pode:preflight:last' };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

/** what's on-chain right now for one program id */
export async function readProgram(id, { c = conn() } = {}) {
  if (BUILTINS.has(id)) return { id, kind: 'builtin', frozen: true };
  const acct = await c.getAccountInfo(new PublicKey(id));
  if (!acct) return { id, kind: 'missing' };
  if (!acct.executable) return { id, kind: 'not_executable' };
  const owner = acct.owner.toBase58();
  if (owner === LOADERS.native) return { id, kind: 'builtin', frozen: true };
  if (owner === LOADERS.upgradeable) {
    const pd = new PublicKey(acct.data.subarray(4, 36));
    const data = (await c.getAccountInfo(pd))?.data;
    if (!data || data.length < 45) return { id, kind: 'missing_programdata' };
    const slot = Number(data.readBigUInt64LE(4));
    const hasAuth = data[12] === 1;
    const authority = hasAuth ? new PublicKey(data.subarray(13, 45)).toBase58() : null;
    return { id, kind: 'upgradeable', frozen: !hasAuth, authority, deploySlot: slot, sha256: sha(data.subarray(45)), programData: pd.toBase58() };
  }
  if (owner === LOADERS.v2 || owner === LOADERS.v1) return { id, kind: 'immutable', frozen: true, authority: null, sha256: sha(acct.data) };
  return { id, kind: 'other_loader', loader: owner, frozen: null, sha256: sha(acct.data) };
}

const same = (a, b) => a.sha256 === b.sha256 && (a.authority ?? null) === (b.authority ?? null) && (a.deploySlot ?? null) === (b.deploySlot ?? null);

/**
 * check a list of program ids against the approved baselines.
 * returns { ok, results: [{ id, name, status: ok|baseline|changed|missing|error, ... }] }
 */
export async function preflight(ids, { read = readProgram, now = Date.now() } = {}) {
  const uniq = [...new Set(ids.map(String))];
  const approved = hasRedis ? parse(await redis(['GET', K.approved])) || {} : {};
  const results = [];
  let changedBaselines = false;
  for (const id of uniq) {
    const name = KNOWN[id] || null;
    let cur;
    try { cur = await read(id); } catch (e) { results.push({ id, name, status: 'error', detail: String(e.message || e).slice(0, 160) }); continue; }
    if (cur.kind === 'builtin') { results.push({ id, name: name || 'built-in', status: 'ok', kind: 'builtin' }); continue; }
    if (!cur.sha256) { results.push({ id, name, status: 'missing', kind: cur.kind }); continue; }
    const base = approved[id];
    if (!base) {
      approved[id] = { sha256: cur.sha256, authority: cur.authority ?? null, deploySlot: cur.deploySlot ?? null, frozen: cur.frozen, kind: cur.kind, approvedAt: now, approvedBy: 'first check' };
      changedBaselines = true;
      results.push({ id, name, status: 'baseline', ...cur });
    } else if (same(cur, base)) {
      results.push({ id, name, status: 'ok', ...cur });
    } else {
      results.push({ id, name, status: 'changed', ...cur, approved: base });
    }
  }
  if (changedBaselines && hasRedis) await redis(['SET', K.approved, JSON.stringify(approved)]);
  const ok = results.every((r) => r.status === 'ok' || r.status === 'baseline');
  const out = { ok, at: now, results };
  if (hasRedis) await redis(['SET', K.last, JSON.stringify(out)]).catch(() => {});
  return out;
}

/** the program ids a set of instructions would call */
export const programsOf = (ixs) => ixs.filter(Boolean).map((ix) => ix.programId?.toBase58?.() || String(ix.programId));

/** keeper: accept the code that's on-chain now for one program */
export async function approveProgram(id, { read = readProgram, now = Date.now() } = {}) {
  const cur = await read(String(id));
  if (!cur.sha256) return { ok: false, reason: `can't read that program (${cur.kind})` };
  const approved = parse(await redis(['GET', K.approved])) || {};
  approved[id] = { sha256: cur.sha256, authority: cur.authority ?? null, deploySlot: cur.deploySlot ?? null, frozen: cur.frozen, kind: cur.kind, approvedAt: now, approvedBy: 'keeper' };
  await redis(['SET', K.approved, JSON.stringify(approved)]);
  return { ok: true, id, sha256: cur.sha256 };
}

/** keeper desk: approved baselines + the last check */
export async function preflightStatus() {
  if (!hasRedis) return null;
  const approved = parse(await redis(['GET', K.approved])) || {};
  const last = parse(await redis(['GET', K.last]));
  return { approved: Object.entries(approved).map(([id, a]) => ({ id, name: KNOWN[id] || null, ...a })), last };
}
