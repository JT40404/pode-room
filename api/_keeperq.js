// The keeper queue: pode plans, the keeper signs.
//
// With PODE_SPEND_MODE=keeper the site never holds pode's private key. Every action the
// rules or the council decide (burn, reward, airdrop payout, lock, ...) is written here as
// an unsigned plan: the exact instructions, amounts and recipients, fixed by code.
// The keeper opens the keeper desk, reviews it, and signs it in their own wallet.
// Before broadcasting, the server checks the signed transaction is the plan it wrote:
// same fee payer, same instructions in the same order. The only thing a wallet may
// add is a compute-budget instruction (priority fee), within a cap.
import crypto from 'node:crypto';
import {
  PublicKey, TransactionInstruction, TransactionMessage, VersionedTransaction, Keypair, ComputeBudgetProgram,
} from '@solana/web3.js';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import { hasRedis, redis, pipeline } from './_lib.js';
import { conn, podeAddress, podeBalances, short, PRIORITY_MICROLAMPORTS } from './_solana.js';

const K = {
  item: (id) => `pode:kq:item:${id}`,
  order: 'pode:kq:order', // zset of ids by created time
  built: (id) => `pode:kq:built:${id}`, // what we handed the keeper to sign, short-lived
  lock: (id) => `pode:kq:lock:${id}`,
};
const BUILD_TTL = 150; // seconds: a blockhash is good for ~60-90s, plus time to click
const CB = ComputeBudgetProgram.programId.toBase58();
const MAX_CU_PRICE = 2_000_000n; // micro-lamports per CU a wallet may set (~0.0028 SOL at 1.4M CU)
const MAX_CU_LIMIT = 1_400_000;
export const KEEPER_MAX_BATCH = 8;

const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const b64 = (u8) => Buffer.from(u8).toString('base64');
const sha = (u8) => crypto.createHash('sha256').update(Buffer.from(u8)).digest('hex');

export const ixToJson = (ix) => ({
  p: ix.programId.toBase58(),
  k: ix.keys.map((k) => [k.pubkey.toBase58(), k.isSigner ? 1 : 0, k.isWritable ? 1 : 0]),
  d: Buffer.from(ix.data || []).toString('base64'),
});
export const ixFromJson = (j) => new TransactionInstruction({
  programId: new PublicKey(j.p),
  keys: j.k.map(([a, s, w]) => ({ pubkey: new PublicKey(a), isSigner: !!s, isWritable: !!w })),
  data: Buffer.from(j.d, 'base64'),
});
const sameIx = (a, b) => a.p === b.p && a.d === b.d && a.k.length === b.k.length && a.k.every((x, i) => x[0] === b.k[i][0] && x[1] === b.k[i][1] && x[2] === b.k[i][2]);

/** queue one planned action. extraSigners: one-time keypairs some programs need (e.g. a lock's escrow seed) */
export async function enqueue(kind, ixs, meta = {}, extraSigners = []) {
  if (!hasRedis) throw new Error('keeper queue needs redis');
  const id = `${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`;
  const item = {
    id, kind, status: 'pending', createdAt: Date.now(),
    amount: meta.amount ?? null, to: meta.to ?? null, reason: meta.reason ?? null, feedSig: meta.feedSig ?? null,
    extra: meta.extra || {}, ixs: ixs.filter(Boolean).map(ixToJson),
    extra_signers: extraSigners.map((k) => bs58.encode(k.secretKey)),
  };
  await pipeline([['SET', K.item(id), JSON.stringify(item)], ['ZADD', K.order, String(item.createdAt), id]]);
  return item;
}

export async function getItem(id) {
  if (!/^[a-z0-9]{8,40}$/.test(String(id))) return null;
  return parse(await redis(['GET', K.item(id)]));
}
const save = (item) => redis(['SET', K.item(item.id), JSON.stringify(item)]);

export async function listItems(n = 40) {
  if (!hasRedis) return [];
  const ids = (await redis(['ZREVRANGE', K.order, '0', String(n - 1)])) || [];
  const items = await Promise.all(ids.map((id) => getItem(id)));
  return items.filter(Boolean);
}

/** pode already planned but not yet confirmed (waiting or sent), so new plans can't stack past pode's floor */
export async function plannedRaw(decimals = 6) {
  const items = await listItems(200);
  let t = 0n;
  for (const it of items) if ((it.status === 'pending' || it.status === 'sent') && Number(it.amount) > 0) t += BigInt(Math.round(Number(it.amount) * 10 ** decimals));
  return t;
}

/** what the keeper sees: no instruction bytes, no one-time keys */
export const publicItem = (t) => ({
  id: t.id, kind: t.kind, status: t.status, createdAt: t.createdAt, amount: t.amount, to: t.to, reason: t.reason,
  sig: t.sig || null, error: t.error || null, programs: [...new Set(t.ixs.map((i) => i.p))],
});

/** if a signed copy was sent but never confirmed, find out what happened before allowing a new one */
async function settleInFlight(t) {
  if (t.status !== 'sent' || !t.sig) return t;
  const st = (await conn().getSignatureStatuses([t.sig], { searchTransactionHistory: true })).value[0];
  if (st && !st.err && (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized')) {
    t.status = 'done'; t.doneAt = Date.now(); await save(t); await onDone(t);
  } else if (st?.err) {
    t.status = 'pending'; t.error = `last attempt failed on-chain: ${JSON.stringify(st.err).slice(0, 120)}`; delete t.sig; await save(t);
  } else {
    const height = await conn().getBlockHeight('confirmed');
    if (t.lastValid && height > t.lastValid) { t.status = 'pending'; t.error = 'last attempt expired before it landed'; delete t.sig; await save(t); }
  }
  return t;
}

/** build an unsigned transaction for the keeper to sign: fresh blockhash, pode pays, one-time keys pre-signed */
export async function buildFor(id, { checks } = {}) {
  let t = await getItem(id);
  if (!t) throw new Error('no such action');
  t = await settleInFlight(t);
  if (t.status === 'done') throw new Error('already done');
  if (t.status === 'sent') throw new Error('a signed copy is still in flight. wait a minute and try again.');
  if (t.status === 'rejected') throw new Error('you rejected this one');
  const pode = podeAddress();
  if (!pode) throw new Error('pode\'s wallet isn\'t set (PODE_PUBLIC_KEY)');
  const ixs = t.ixs.map(ixFromJson);
  if (checks) await checks(ixs, t); // pre-flight, pause, reserves: the caller decides
  const { blockhash, lastValidBlockHeight } = await conn().getLatestBlockhash('confirmed');
  const head = PRIORITY_MICROLAMPORTS > 0 ? [ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_MICROLAMPORTS })] : [];
  const msg = new TransactionMessage({ payerKey: pode, recentBlockhash: blockhash, instructions: [...head, ...ixs] }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  const extra = t.extra_signers.map((s) => Keypair.fromSecretKey(bs58.decode(s)));
  if (extra.length) tx.sign(extra);
  const sim = await conn().simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: false }).catch((e) => ({ value: { err: e.message, logs: [] } }));
  await redis(['SET', K.built(id), JSON.stringify({ hash: sha(msg.serialize()), lastValid: lastValidBlockHeight, blockhash }), 'EX', String(BUILD_TTL)]);
  return {
    id, tx: b64(tx.serialize()), lastValid: lastValidBlockHeight,
    simulation: { ok: !sim.value?.err, err: sim.value?.err ? JSON.stringify(sim.value.err).slice(0, 200) : null, logs: (sim.value?.logs || []).slice(-6) },
    item: publicItem(t),
  };
}

/**
 * check a signed transaction is exactly the plan, then broadcast it.
 * allowed differences: compute-budget instructions (priority fee / CU limit, capped). nothing else.
 */
export function checkSigned(raw, t, built, pode) {
  const tx = VersionedTransaction.deserialize(raw);
  const msg = tx.message;
  if (msg.addressTableLookups?.length) return { ok: false, reason: 'the signed transaction uses lookup tables the plan didn\'t' };
  const keys = msg.staticAccountKeys;
  if (!keys[0]?.equals(pode)) return { ok: false, reason: 'the fee payer isn\'t pode\'s wallet. sign with pode\'s wallet.' };
  const exact = sha(msg.serialize()) === built.hash;
  if (!exact) {
    // a wallet added or changed a priority fee: allow that, nothing else
    const dec = TransactionMessage.decompile(msg);
    const mine = dec.instructions.filter((ix) => ix.programId.toBase58() !== CB).map(ixToJson);
    // pack the plan the same way, so account flags compare like for like
    const want = TransactionMessage.decompile(new TransactionMessage({ payerKey: pode, recentBlockhash: msg.recentBlockhash, instructions: t.ixs.map(ixFromJson) }).compileToV0Message())
      .instructions.filter((ix) => ix.programId.toBase58() !== CB).map(ixToJson);
    if (mine.length !== want.length || !mine.every((ix, i) => sameIx(ix, want[i]))) return { ok: false, reason: 'the signed transaction isn\'t the plan pode wrote. nothing was sent.' };
    if (msg.recentBlockhash !== built.blockhash) return { ok: false, reason: 'the signed transaction has a different blockhash. press sign again.' };
    for (const ix of dec.instructions.filter((x) => x.programId.toBase58() === CB)) {
      const d = Buffer.from(ix.data);
      if (d[0] === 3 && d.readBigUInt64LE(1) > MAX_CU_PRICE) return { ok: false, reason: 'your wallet set a priority fee above pode\'s cap. turn it down and sign again.' };
      if (d[0] === 2 && d.readUInt32LE(1) > MAX_CU_LIMIT) return { ok: false, reason: 'compute limit too high' };
      if (d[0] !== 2 && d[0] !== 3) return { ok: false, reason: 'unexpected compute-budget instruction' };
    }
  }
  // every required signature must be present and valid
  const bytes = msg.serialize();
  const n = msg.header.numRequiredSignatures;
  for (let i = 0; i < n; i++) {
    if (!tx.signatures[i] || !nacl.sign.detached.verify(bytes, tx.signatures[i], keys[i].toBytes())) return { ok: false, reason: i === 0 ? 'pode\'s signature is missing or wrong' : 'a required signature is missing' };
  }
  return { ok: true, tx, exact, sig: bs58.encode(tx.signatures[0]) };
}

let onDone = async () => {};
/** what to do once an action is confirmed on-chain (the ledger entry) */
export const setOnDone = (fn) => { onDone = fn; };

export async function submit(id, b64tx) {
  const t = await getItem(id);
  if (!t) return { ok: false, reason: 'no such action' };
  if (t.status === 'done') return { ok: true, already: true, sig: t.sig };
  if (t.status !== 'pending') return { ok: false, reason: `this action is ${t.status}` };
  const built = parse(await redis(['GET', K.built(id)]));
  if (!built) return { ok: false, reason: 'that signing window expired. press sign again.' };
  const pode = podeAddress();
  let raw;
  try { raw = Buffer.from(String(b64tx || ''), 'base64'); } catch { return { ok: false, reason: 'unreadable transaction' }; }
  let chk;
  try { chk = checkSigned(raw, t, built, pode); } catch (e) { return { ok: false, reason: `unreadable transaction: ${e.message}` }; }
  if (!chk.ok) return chk;
  // one submission at a time per action
  const got = await redis(['SET', K.lock(id), '1', 'NX', 'EX', '120']);
  if (got !== 'OK') return { ok: false, reason: 'already being sent' };
  try {
    const bal = await podeBalances();
    if (bal.sol < 0.002) return { ok: false, reason: 'pode\'s wallet needs a little SOL for the fee' };
    await conn().sendRawTransaction(raw, { maxRetries: 3, skipPreflight: false });
    t.status = 'sent'; t.sig = chk.sig; t.lastValid = built.lastValid; t.sentAt = Date.now(); delete t.error;
    await save(t);
    await redis(['DEL', K.built(id)]);
    const conf = await Promise.race([
      conn().confirmTransaction({ signature: chk.sig, blockhash: built.blockhash, lastValidBlockHeight: built.lastValid }, 'confirmed').then((r) => (r.value?.err ? 'failed' : 'ok')).catch(() => 'unknown'),
      new Promise((r) => setTimeout(() => r('unknown'), 9000)),
    ]);
    if (conf === 'ok') { t.status = 'done'; t.doneAt = Date.now(); await save(t); await onDone(t); }
    else if (conf === 'failed') { t.status = 'pending'; t.error = 'failed on-chain'; delete t.sig; await save(t); return { ok: false, reason: 'the transaction failed on-chain. nothing moved. check the simulation and try again.' }; }
    return { ok: true, sig: chk.sig, confirmed: conf === 'ok', exact: chk.exact };
  } catch (e) {
    return { ok: false, reason: `couldn't send: ${String(e.message || e).slice(0, 160)}` };
  } finally {
    await redis(['DEL', K.lock(id)]);
  }
}

export async function reject(id, note = '') {
  const t = await getItem(id);
  if (!t) return { ok: false, reason: 'no such action' };
  if (t.status === 'done' || t.status === 'sent') return { ok: false, reason: `can't reject: it's ${t.status}` };
  t.status = 'rejected'; t.rejectedAt = Date.now(); t.note = String(note).slice(0, 200);
  t.extra_signers = []; // drop one-time keys
  await save(t);
  return { ok: true };
}

/** the keeper desk: what's waiting, and the record */
export async function keeperDesk() {
  const items = await listItems(40);
  const waiting = items.filter((t) => t.status === 'pending' || t.status === 'sent');
  const blocks = [{ t: 'p', tone: 'note', text: 'pode writes each action from the rules and the council\'s votes. you sign it in pode\'s wallet (jupiter wallet). before anything is broadcast, pode checks the signed transaction is exactly his plan: same instructions, same amounts, same recipients. the site never holds the key.' }];
  if (!waiting.length) blocks.push({ t: 'p', tone: 'dim', text: 'nothing waiting on you.' });
  for (const t of waiting) {
    const what = `${t.kind}${t.amount != null ? ` · ${Number(t.amount).toLocaleString('en-US')} pode` : ''}${t.to ? ` → ${short(t.to)}` : ''}`;
    blocks.push({ t: 'sign', id: t.id, label: what, reason: t.reason || '', age: t.createdAt, status: t.status, error: t.error || null });
  }
  if (waiting.length > 1) blocks.push({ t: 'signall', ids: waiting.filter((t) => t.status === 'pending').slice(0, KEEPER_MAX_BATCH).map((t) => t.id), label: `sign the next ${Math.min(waiting.length, KEEPER_MAX_BATCH)} together` });
  const done = items.filter((t) => t.status === 'done' || t.status === 'rejected').slice(0, 12);
  if (done.length) blocks.push({ t: 'table', head: ['when', 'what', 'pode', 'to', 'result'], rows: done.map((t) => [new Date(t.doneAt || t.rejectedAt || t.createdAt).toISOString().slice(5, 16).replace('T', ' '), t.kind, t.amount != null ? Number(t.amount).toLocaleString('en-US') : '—', t.to ? short(t.to) : '—', t.status === 'done' ? `${t.sig.slice(0, 8)}…` : 'rejected']) });
  // pode's diary: saved on the site; any entry can go on-chain as a memo if you sign it
  const diary = await unsignedDiary(5).catch(() => []);
  if (diary.length) {
    blocks.push({ t: 'h', text: 'diary entries saved on the site (not on-chain)' });
    blocks.push({ t: 'p', tone: 'dim', text: 'optional: press one to add it to the queue above as a memo from pode\'s wallet, then sign it like any other action.' });
    for (const e of diary) {
      blocks.push({ t: 'p', text: `"${String(e.text).slice(0, 200)}${String(e.text).length > 200 ? '…' : ''}" · ${new Date(e.ts).toISOString().slice(5, 16).replace('T', ' ')}` });
      blocks.push({ t: 'button', action: 'diarysign', label: 'sign this one on-chain', fields: { ts: e.ts } });
    }
  }
  return { id: 'keeperq', title: `pode's actions (you sign)${waiting.length ? ` · ${waiting.length} waiting` : ''}`, blocks, count: waiting.length };
}

/* ------------------------------------------------------------ diary entries the keeper can sign on-chain by hand */
const DIARY = 'pode:chaindiary';

/** the newest diary entries saved on the site but not on-chain yet */
export async function unsignedDiary(n = 5) {
  if (!hasRedis) return [];
  const all = ((await redis(['LRANGE', DIARY, 0, 19])) || []).map((x) => { try { return JSON.parse(x); } catch { return null; } }).filter(Boolean);
  return all.filter((e) => !e.sig && !e.queued).slice(0, n);
}

/** put one diary entry in the signing queue as a memo from pode's wallet (the keeper signs it like any other action) */
export async function queueDiaryMemo(ts) {
  const { memoIx } = await import('./_solana.js');
  const list = (await redis(['LRANGE', DIARY, 0, 49])) || [];
  const i = list.findIndex((x) => { try { return JSON.parse(x).ts === Number(ts); } catch { return false; } });
  if (i < 0) return { ok: false, reason: 'that diary entry isn\'t there anymore' };
  const e = JSON.parse(list[i]);
  if (e.sig) return { ok: false, reason: 'that entry is already on-chain' };
  if (e.queued) return { ok: true, already: true, queued: e.queued };
  const pode = podeAddress();
  if (!pode) return { ok: false, reason: 'pode\'s wallet isn\'t set' };
  const q = await enqueue('memo', [memoIx(String(e.text).slice(0, 560), pode)], { reason: 'diary entry', extra: { diaryTs: e.ts } });
  await redis(['LSET', DIARY, i, JSON.stringify({ ...e, queued: q.id })]);
  return { ok: true, queued: q.id };
}

/** once a queued diary memo lands, the entry links to its transaction */
export async function markDiarySigned(ts, sig) {
  const list = (await redis(['LRANGE', DIARY, 0, 49])) || [];
  const i = list.findIndex((x) => { try { return JSON.parse(x).ts === Number(ts); } catch { return false; } });
  if (i < 0) return false;
  const e = JSON.parse(list[i]);
  await redis(['LSET', DIARY, i, JSON.stringify({ ...e, sig, offchain: false, queued: undefined })]);
  return true;
}
