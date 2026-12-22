// The council's round math, in raw units only (BigInt), so it works at any balance, price or market cap.
// Nothing here reads the chain or a price feed: callers pass in balances, and every result is capped by them.
//   pode amounts: raw token units (decimals from the mint)
//   SOL amounts:  lamports
export const LAMPORTS = 1_000_000_000n;

/** options whose amount is voted in SOL (they spend pode's SOL) */
export const SOL_CHOICES = new Set(['buyburn', 'buykeep']);
export const unitOf = (choice) => (SOL_CHOICES.has(choice) ? 'sol' : 'pode');

/** SOL pode can spend: everything above the fee reserve (never negative) */
export function solPot(lamports, reserveSol) {
  const reserve = toLamports(reserveSol);
  const have = BigInt(lamports || 0);
  return have > reserve ? have - reserve : 0n;
}

/** a decimal SOL figure -> lamports, without floating-point drift */
export function toLamports(sol) {
  const s = String(sol ?? 0).trim();
  const m = /^(\d+)(?:\.(\d{0,9})\d*)?$/.exec(s);
  if (!m) return 0n;
  return BigInt(m[1]) * LAMPORTS + BigInt((m[2] || '').padEnd(9, '0') || '0');
}
export const lamportsToSol = (l) => Number(BigInt(l || 0)) / 1e9;

/**
 * a typed amount for a choice: whole pode for pode options, SOL (up to 9 decimals, stored as lamports) for buybacks.
 * returns a string of the stored integer, null for "all of it", or undefined if it isn't usable.
 * accepts 1,000,000 / 2m / 1.5k for pode, and 0.5 / 1.25 for SOL.
 */
export function parseAmountFor(v, unit = 'pode', max = 1e12) {
  if (v == null || v === '') return null;
  const s = String(v).replace(/[,_\s]/g, '').toLowerCase();
  if (unit === 'sol') {
    const m = /^(\d+(?:\.\d{1,9})?)$/.exec(s.replace(/sol$/, ''));
    if (!m) return undefined;
    const l = toLamports(m[1]);
    return l > 0n && l <= BigInt(max) * LAMPORTS ? l.toString() : (l === 0n ? '0' : undefined);
  }
  const m = /^(\d+(?:\.\d+)?)([km]?)$/.exec(s);
  if (!m) return undefined;
  const n = Math.floor(Number(m[1]) * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1));
  return Number.isFinite(n) && n >= 0 && n <= max ? String(n) : undefined;
}

/**
 * one holder's share of a split airdrop: amount × (their counted balance / everyone's counted balance) × (their hold
 * multiplier / the top multiplier). every share is at most its balance's slice, so the shares can never add up to
 * more than the amount, whatever the price, market cap or number of claimers. what's not claimed stays with pode.
 */
export function splitShare({ budgetRaw, countedRaw, totalCountedRaw, mult = 1, maxMult = 1 }) {
  const budget = BigInt(budgetRaw || 0);
  const mine = BigInt(countedRaw || 0);
  const total = BigInt(totalCountedRaw || 0);
  if (budget <= 0n || mine <= 0n || total <= 0n) return 0n;
  const m = Math.max(0, Math.min(Number(mult) || 0, Number(maxMult) || 1));
  const scale = BigInt(Math.round((m / (Number(maxMult) || 1)) * 1_000_000)); // multiplier as parts per million
  const share = (budget * (mine > total ? total : mine) * scale) / (total * 1_000_000n);
  return share > budget ? budget : share;
}

/**
 * a two-sided deposit (pode + SOL, or pode + PUMP) that has to fit what pode actually holds. with a known ratio
 * (other units per 1 raw pode, as a [numerator, denominator] pair of BigInts), the pode side is scaled down until
 * the other side fits. without a ratio, the plan just carries both ceilings and the keeper lowers the pode until
 * the pool's own quote fits; the on-chain check then accepts anything up to the ceilings.
 */
export function fitTwoSided({ podeRaw, otherAvail, ratio = null }) {
  const pode = BigInt(podeRaw || 0);
  const avail = BigInt(otherAvail || 0);
  if (pode <= 0n) return { podeRaw: 0n, otherRaw: 0n, scaled: false, ceilings: true };
  if (!ratio || !(BigInt(ratio[1]) > 0n)) return { podeRaw: pode, otherRaw: avail, scaled: false, ceilings: true };
  const [num, den] = [BigInt(ratio[0]), BigInt(ratio[1])];
  const need = (pode * num) / den;
  if (need <= avail) return { podeRaw: pode, otherRaw: need, scaled: false, ceilings: false };
  if (num <= 0n) return { podeRaw: pode, otherRaw: 0n, scaled: false, ceilings: false };
  const fit = (avail * den) / num;
  return { podeRaw: fit, otherRaw: (fit * num) / den, scaled: true, ceilings: false };
}
