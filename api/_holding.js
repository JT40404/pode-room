// Reads a wallet's history with pode's token and works out:
//  - holdingSince: when its current unbroken stretch of holding >= the minimum began
//  - minRaw:       the LOWEST balance it had during that stretch (what airdrops count,
//                  so topping up right before checking earns nothing extra)
//  - currentRaw:   balance now
// Only the wallet's main (associated) token account is read.
import { PublicKey } from '@solana/web3.js';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import { conn, MINT, mintInfo, podeAddress, toUi } from './_solana.js';

const SCAN_MAX = Math.min(Number(process.env.AIRDROP_SCAN_MAX_TX || 250), 1000);

function balanceAt(tx, ataStr, which) {
  const keys = tx.transaction.message.accountKeys.map((k) => k.pubkey.toBase58());
  const i = keys.indexOf(ataStr);
  if (i < 0) return null;
  const list = which === 'pre' ? tx.meta.preTokenBalances : tx.meta.postTokenBalances;
  const b = (list || []).find((x) => x.accountIndex === i && x.mint === MINT.toBase58());
  return b ? BigInt(b.uiTokenAmount.amount) : 0n; // missing entry = account didn't exist (yet / anymore)
}

export function excludedReason(owner) {
  const pk = new PublicKey(owner);
  if (!PublicKey.isOnCurve(pk.toBytes())) return 'program-owned account (pools and vaults are excluded)';
  if (podeAddress()?.equals(pk)) return 'that\'s pode\'s own wallet';
  const list = String(process.env.AIRDROP_EXCLUDE || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (list.includes(pk.toBase58())) return 'this wallet is excluded from airdrops';
  return null;
}

export async function scanHolding(owner, minHoldRaw) {
  const { programId, decimals } = await mintInfo();
  const c = conn();
  const ownerPk = new PublicKey(owner);
  const ata = getAssociatedTokenAddressSync(MINT, ownerPk, true, programId);
  const ataStr = ata.toBase58();
  const nowSec = Math.floor(Date.now() / 1000);

  let currentRaw = 0n;
  try {
    currentRaw = BigInt((await c.getTokenAccountBalance(ata)).value.amount);
  } catch {
    return { decimals, currentRaw: 0n, minRaw: 0n, holdingSince: null, truncated: false, txScanned: 0 };
  }
  if (currentRaw < minHoldRaw) {
    return { decimals, currentRaw, minRaw: currentRaw, holdingSince: null, truncated: false, txScanned: 0 };
  }

  let minRaw = currentRaw;
  let since = nowSec;
  let found = false;
  let scanned = 0;
  let before;
  let exhausted = false;

  while (!found && scanned < SCAN_MAX) {
    const want = Math.min(100, SCAN_MAX - scanned);
    const page = await c.getSignaturesForAddress(ata, { limit: want, before });
    if (!page.length) { exhausted = true; break; }
    before = page[page.length - 1].signature;
    const ok = page.filter((s) => !s.err);
    const txs = ok.length ? await c.getParsedTransactions(ok.map((s) => s.signature), { maxSupportedTransactionVersion: 1, commitment: 'confirmed' }) : [];
    scanned += page.length;
    // newest -> oldest. post = balance from this tx until the next newer one.
    for (const tx of txs) {
      if (!tx || tx.meta?.err) continue;
      const post = balanceAt(tx, ataStr, 'post');
      const pre = balanceAt(tx, ataStr, 'pre');
      if (post === null || pre === null) continue;
      if (post < minRaw) minRaw = post;
      since = tx.blockTime || since;
      if (pre < minHoldRaw) { found = true; break; } // the stretch started with this tx
      if (pre < minRaw) minRaw = pre;
    }
    if (page.length < want && !found) { exhausted = true; break; } // a short page = start of history
  }
  // ran out of history without finding the start: the account was created holding enough
  if (exhausted) found = true;

  return {
    decimals,
    currentRaw,
    minRaw,
    holdingSince: since * 1000,
    truncated: !found, // very active wallet: we only credit the time we could see
    txScanned: scanned,
    current: toUi(currentRaw, decimals),
    min: toUi(minRaw, decimals),
  };
}
