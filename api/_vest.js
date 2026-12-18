// Vesting escrows (Jupiter Lock) for payouts that release over time instead of all at once.
// Used by "drip" airdrops: each claim becomes a schedule paying the claimant a slice per day.
// Nobody can cancel a schedule or change who it pays.
import { Keypair } from '@solana/web3.js';
import BN from 'bn.js';
import lockSdk from './_locksdk.cjs';
import { conn, MINT, mintInfo, podeAddress } from './_solana.js';

const { LockClient } = lockSdk;

/** split `raw` into `periods` equal slices; any remainder unlocks at the start */
export function dripSchedule(raw, periods) {
  const n = BigInt(Math.max(1, Math.floor(periods)));
  const per = raw / n;
  return { perPeriod: per, upfront: raw - per * n, periods: Number(n) };
}

/** instructions for a schedule paying `recipient` `raw` over `days` days, one slice a day, starting now */
export async function dripIxs(recipient, raw, days, now = Date.now(), { client = null } = {}) {
  const { programId } = await mintInfo();
  const pode = podeAddress();
  const base = Keypair.generate();
  const s = dripSchedule(raw, days);
  const start = new BN(Math.floor(now / 1000));
  const c = client || new LockClient(conn(), 'confirmed');
  const tx = await c.createVestingEscrowV2({
    base: base.publicKey,
    sender: pode,
    isSenderMultiSig: false,
    payer: pode,
    tokenMint: MINT,
    vestingStartTime: start,
    cliffTime: start,
    frequency: new BN(86400),
    cliffUnlockAmount: new BN(s.upfront.toString()),
    amountPerPeriod: new BN(s.perPeriod.toString()),
    numberOfPeriod: new BN(s.periods),
    recipient: new (await import('@solana/web3.js')).PublicKey(recipient),
    updateRecipientMode: 0, // nobody can redirect it
    cancelMode: 0, // nobody can cancel it
    tokenProgram: programId,
  });
  return { ixs: tx.instructions, base, escrow: lockSdk.deriveEscrow(base.publicKey).toBase58(), schedule: s };
}
