// the council's round math: raw units only, works at any balance, price or market cap
import { solPot, toLamports, parseAmountFor, splitShare, fitTwoSided, unitOf, lamportsToSol } from '../api/_roundmath.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('ok  ', m); } else { fail++; console.log('FAIL', m); } };

ok(toLamports('0.05') === 50_000_000n && toLamports('1') === 1_000_000_000n && toLamports('0.000000001') === 1n && toLamports('x') === 0n, 'SOL -> lamports with no float drift');
ok(solPot(837_692_625n, 0.05) === 787_692_625n && solPot(10_000_000n, 0.05) === 0n && solPot(0, 0.05) === 0n, 'SOL pot: everything above the fee reserve, never negative');
ok(unitOf('buyburn') === 'sol' && unitOf('buykeep') === 'sol' && unitOf('burn') === 'pode' && unitOf('airdrop') === 'pode', 'buybacks are voted in SOL, everything else in pode');
ok(parseAmountFor('2m') === '2000000' && parseAmountFor('1,500,000') === '1500000' && parseAmountFor('') === null && parseAmountFor('-3') === undefined, 'pode amounts: whole tokens, 2m / 1,500,000, blank = all of it');
ok(parseAmountFor('0.5', 'sol') === '500000000' && parseAmountFor('1.25sol', 'sol') === '1250000000' && parseAmountFor('2m', 'sol') === undefined && parseAmountFor('', 'sol') === null, 'SOL amounts: decimals to lamports, blank = all of it');

// split airdrop: never more than the amount, whatever happens
const U = 1_000_000n;
const budget = 1_000_000n * U;
const balances = [50_000_000n, 10_000_000n, 1_000_000n, 3_000_000n].map((b) => b * U);
const total = balances.reduce((a, b) => a + b, 0n);
const full = balances.map((b) => splitShare({ budgetRaw: budget, countedRaw: b, totalCountedRaw: total, mult: 3, maxMult: 3 }));
ok(full.reduce((a, b) => a + b, 0n) <= budget && full[0] > full[1] && full[1] > full[3], 'split: shares follow balances and never add up past the amount');
const fresh = splitShare({ budgetRaw: budget, countedRaw: balances[1], totalCountedRaw: total, mult: 1, maxMult: 3 });
ok(fresh * 3n <= full[1] + 3n && fresh > 0n, 'split: a newer holder (1x of 3x) gets a third of their slice; the rest stays with pode');
ok(splitShare({ budgetRaw: budget, countedRaw: 0n, totalCountedRaw: total }) === 0n && splitShare({ budgetRaw: 0n, countedRaw: 5n, totalCountedRaw: total }) === 0n && splitShare({ budgetRaw: budget, countedRaw: total * 2n, totalCountedRaw: total, mult: 3, maxMult: 3 }) === budget, 'split: zero in, zero out; one holder can never take more than the whole amount');
let worst = 0n;
for (let i = 0; i < 2000; i++) {
  const n = 1 + (i % 40);
  const bs = Array.from({ length: n }, (_, k) => BigInt(((i * 7919 + k * 104729) % 50_000_000) + 1) * U);
  const t = bs.reduce((a, b) => a + b, 0n);
  const bud = BigInt((i * 31337) % 20_000_000 + 1) * U;
  const sum = bs.reduce((a, b, k) => a + splitShare({ budgetRaw: bud, countedRaw: b, totalCountedRaw: t, mult: 1 + ((i + k) % 3), maxMult: 3 }), 0n);
  if (sum > bud && sum - bud > worst) worst = sum - bud;
}
ok(worst === 0n, 'split: 2,000 random rounds, the shares never add up past the amount');

// two-sided deposits fit what pode holds
const exact = fitTwoSided({ podeRaw: 1000n, otherAvail: 5000n, ratio: [2n, 1n] });
ok(exact.podeRaw === 1000n && exact.otherRaw === 2000n && !exact.scaled, 'pool: enough of the other side, nothing changes');
const short = fitTwoSided({ podeRaw: 1000n, otherAvail: 500n, ratio: [2n, 1n] });
ok(short.podeRaw === 250n && short.otherRaw === 500n && short.scaled, 'pool: the other side is short, the pode side scales down to fit');
const blind = fitTwoSided({ podeRaw: 1000n, otherAvail: 777n });
ok(blind.ceilings && blind.podeRaw === 1000n && blind.otherRaw === 777n, 'pool: no price at all, the plan carries both ceilings for the keeper');
ok(lamportsToSol(1_500_000_000n) === 1.5, 'lamports back to SOL for display');
console.log(`roundmathtest ${pass} ok, ${fail} failed`);
