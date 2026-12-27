// verifying council results on-chain: what a transaction did with $pode, and which round it carries out
import * as V from '../api/_verify.js';
let n = 0, bad = 0; const t = (name, ok) => { n++; if (!ok) { bad++; console.log('FAIL ' + name); } else console.log('ok ' + name); };
const W = 'Dev1111111111111111111111111111111111111111', M = 'Mint111111111111111111111111111111111111111';
const tok = (owner, amt) => ({ owner, mint: M, uiTokenAmount: { uiAmount: amt } });
const tx = (pre, post, ixs = [], sol = [0, 0]) => ({ meta: { err: null, preTokenBalances: [tok(W, pre)], postTokenBalances: [tok(W, post)], preBalances: [sol[0]], postBalances: [sol[1]], innerInstructions: [] },
  transaction: { message: { accountKeys: [{ pubkey: W }], instructions: ixs } } });
t('a burn from the wallet reads as a burn', V.classify(tx(1000, 400, [{ programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', parsed: { type: 'burnChecked', info: { mint: M, authority: W, tokenAmount: { uiAmount: 600 } } } }]), W, M)?.kind === 'burn');
t('pode sent into a lock program reads as a lock', V.classify(tx(1000, 0, [{ programId: 'LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn' }]), W, M)?.kind === 'lock');
t('pode to many wallets in one go reads as an airdrop', V.classify(tx(900, 0, ['a', 'b', 'c'].map((d) => ({ parsed: { type: 'transferChecked', info: { authority: W, mint: M, destination: d, tokenAmount: { uiAmount: 300 } } } }))), W, M)?.kind === 'airdrop');
t('sol out and pode in reads as a buyback', V.classify(tx(0, 5000, [], [5e9, 4e9]), W, M)?.kind === 'buyback');
t('nothing to do with pode is nothing', V.classify(tx(10, 10), W, M) === null);
const round = { id: 'r62', result: { winner: 'burn' }, closedAt: 100000 };
const ev = [{ sig: 'old', kind: 'burn', at: 10 }, { sig: 'b1', kind: 'burn', at: 150000 }, { sig: 'l1', kind: 'lock', at: 160000 }];
t('a round is carried out only by matching actions after it closed', V.matchRound(round, ev).map((e) => e.sig).join() === 'b1');
console.log(`${n - bad} passed, ${bad} failed`);
if (bad) process.exitCode = 1;
