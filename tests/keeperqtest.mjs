// keeper queue: a signed transaction is only accepted if it's exactly pode's plan
import crypto from 'node:crypto';
import { Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction, ComputeBudgetProgram, TransactionInstruction } from '@solana/web3.js';
import { checkSigned, ixToJson, ixFromJson } from '../api/_keeperq.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('ok  ', m); } else { fail++; console.log('FAIL', m); } };

const pode = Keypair.generate();
const other = Keypair.generate();
const dest = Keypair.generate().publicKey;
const MEMO = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const blockhash = Keypair.generate().publicKey.toBase58();
const plan = [
  SystemProgram.transfer({ fromPubkey: pode.publicKey, toPubkey: dest, lamports: 1000 }),
  new TransactionInstruction({ programId: MEMO, keys: [{ pubkey: pode.publicKey, isSigner: true, isWritable: false }], data: Buffer.from('pode: test') }),
];
const t = { ixs: plan.map(ixToJson) };
const sha = (u8) => crypto.createHash('sha256').update(Buffer.from(u8)).digest('hex');

function make(ixs, { payer = pode.publicKey, signers = [pode], bh = blockhash } = {}) {
  const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: bh, instructions: ixs }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  if (signers.length) tx.sign(signers);
  return { raw: Buffer.from(tx.serialize()), hash: sha(msg.serialize()) };
}
const built = { hash: make(plan).hash, blockhash, lastValid: 1 };

// round trip of the stored form
const rt = ixFromJson(ixToJson(plan[0]));
ok(rt.programId.equals(plan[0].programId) && Buffer.from(rt.data).equals(Buffer.from(plan[0].data)) && rt.keys.length === plan[0].keys.length, 'instruction survives storage');

let r = checkSigned(make(plan).raw, t, built, pode.publicKey);
ok(r.ok && r.exact, 'exact plan, signed by pode: accepted');

// the keeper's wallet adds a priority fee: allowed within the cap
r = checkSigned(make([ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 }), ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }), ...plan]).raw, t, built, pode.publicKey);
ok(r.ok && !r.exact, 'wallet-added priority fee within cap: accepted');
r = checkSigned(make([ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000_000 }), ...plan]).raw, t, built, pode.publicKey);
ok(!r.ok, 'priority fee above cap: rejected');

// anything else changed: rejected
const bigger = [SystemProgram.transfer({ fromPubkey: pode.publicKey, toPubkey: dest, lamports: 1001 }), plan[1]];
ok(!checkSigned(make(bigger).raw, t, built, pode.publicKey).ok, 'different amount: rejected');
const elsewhere = [SystemProgram.transfer({ fromPubkey: pode.publicKey, toPubkey: other.publicKey, lamports: 1000 }), plan[1]];
ok(!checkSigned(make(elsewhere).raw, t, built, pode.publicKey).ok, 'different recipient: rejected');
ok(!checkSigned(make([...plan, SystemProgram.transfer({ fromPubkey: pode.publicKey, toPubkey: other.publicKey, lamports: 5 })]).raw, t, built, pode.publicKey).ok, 'extra instruction: rejected');
ok(!checkSigned(make([plan[1], plan[0]]).raw, t, built, pode.publicKey).ok, 'reordered: rejected');
ok(!checkSigned(make([plan[0]]).raw, t, built, pode.publicKey).ok, 'missing instruction: rejected');

// signatures and payer
const otherPlan = [SystemProgram.transfer({ fromPubkey: other.publicKey, toPubkey: dest, lamports: 1000 })];
ok(!checkSigned(make(otherPlan, { payer: other.publicKey, signers: [other] }).raw, { ixs: otherPlan.map(ixToJson) }, built, pode.publicKey).ok, 'someone else as fee payer: rejected');
ok(!checkSigned(make(plan, { signers: [] }).raw, t, built, pode.publicKey).ok, 'unsigned: rejected');
// signed by the wrong key in pode's slot
const msg = new TransactionMessage({ payerKey: pode.publicKey, recentBlockhash: blockhash, instructions: plan }).compileToV0Message();
const forged = new VersionedTransaction(msg);
forged.signatures[0] = Uint8Array.from(Buffer.from(other.secretKey.slice(0, 64)));
ok(!checkSigned(Buffer.from(forged.serialize()), t, built, pode.publicKey).ok, 'forged signature: rejected');
// different blockhash with a fee change (exact match would already fail)
ok(!checkSigned(make([ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 10 }), ...plan], { bh: Keypair.generate().publicKey.toBase58() }).raw, t, built, pode.publicKey).ok, 'different blockhash: rejected');

console.log(`keeperqtest ${pass} ok, ${fail} failed`);
