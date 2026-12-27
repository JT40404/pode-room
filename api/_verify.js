// verifying council results on-chain. the keeper carries a result out from the dev wallet (or pode's wallet), outside this
// site, with no key here. this watcher reads both wallets' recent transactions, works out what each one did with $pode
// (burned it, locked it, shared it out, bought it back, moved it), and pins the ones that match a closed round's result
// to that round, with links anyone can check. it only reads the chain: it never signs or sends anything.
import { PublicKey, LAMPORTS_PER_SOL } from '@solana/web3.js';
import { hasRedis, redis } from './_lib.js';

const K = { seen: 'pode:verify:seen', events: 'pode:verify:events', at: 'pode:verify:at' };
const parse = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch { return null; } };
// lock programs pode's results could go through
export const LOCK_PROGRAMS = new Set(['LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn', 'strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m']);
// which kinds of on-chain action carry out which council choice
export const CARRIES = { burn: ['burn'], lock: ['lock'], airdrop: ['airdrop'], drip: ['airdrop'], beanback: ['airdrop'], bounty: ['airdrop', 'transfer'],
  buyburn: ['buyback', 'burn'], buyback: ['buyback'], buylock: ['buyback', 'lock'], mainpool: ['transfer', 'liquidity'], lp: ['liquidity', 'transfer'] };

export function watched() {
  const out = [];
  for (const v of [process.env.PODE_DEV_WALLET, process.env.PODE_PUBLIC_KEY]) {
    try { const k = String(v || '').trim(); if (k) out.push(new PublicKey(k).toBase58()); } catch { /* not an address */ }
  }
  return [...new Set(out)];
}

/** what one parsed transaction did with $pode from a watched wallet: { kind, amount, sol, recipients } or null */
export function classify(tx, wallet, mint) {
  if (!tx || tx.meta?.err) return null;
  const keys = tx.transaction.message.accountKeys.map((k) => (k.pubkey?.toBase58 ? k.pubkey.toBase58() : String(k.pubkey || k)));
  const ixs = [...(tx.transaction.message.instructions || []), ...(tx.meta?.innerInstructions || []).flatMap((x) => x.instructions || [])];
  const progs = new Set(ixs.map((i) => (i.programId?.toBase58 ? i.programId.toBase58() : String(i.programId || ''))));
  const bal = (arr) => (arr || []).filter((b) => b.owner === wallet && b.mint === mint).reduce((s, b) => s + Number(b.uiTokenAmount?.uiAmount || 0), 0);
  const podeDelta = bal(tx.meta?.postTokenBalances) - bal(tx.meta?.preTokenBalances);
  const wi = keys.indexOf(wallet);
  const solDelta = wi >= 0 ? (tx.meta.postBalances[wi] - tx.meta.preBalances[wi]) / LAMPORTS_PER_SOL : 0;
  let burned = 0; const to = new Map();
  for (const i of ixs) {
    const p = i.parsed; if (!p || typeof p !== 'object') continue;
    const info = p.info || {};
    if ((p.type === 'burn' || p.type === 'burnChecked') && (info.mint === mint || !info.mint) && (info.authority === wallet || info.multisigAuthority === wallet)) burned += Number(info.tokenAmount?.uiAmount ?? info.amount ?? 0) / (info.tokenAmount ? 1 : 1);
    if ((p.type === 'transfer' || p.type === 'transferChecked') && info.authority === wallet && (!info.mint || info.mint === mint)) {
      const amt = Number(info.tokenAmount?.uiAmount ?? 0);
      if (info.destination) to.set(info.destination, (to.get(info.destination) || 0) + amt);
    }
  }
  if (burned > 0 || (podeDelta < 0 && [...progs].some((x) => x === 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' || x === 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb') && ixs.some((i) => /burn/i.test(i.parsed?.type || '')))) {
    return { kind: 'burn', amount: burned || -podeDelta };
  }
  if (podeDelta < 0 && [...progs].some((x) => LOCK_PROGRAMS.has(x))) return { kind: 'lock', amount: -podeDelta };
  if (podeDelta > 0 && solDelta < 0) return { kind: 'buyback', amount: podeDelta, sol: -solDelta };
  if (podeDelta < 0 && to.size >= 3) return { kind: 'airdrop', amount: -podeDelta, recipients: to.size };
  if (podeDelta < 0) return { kind: 'transfer', amount: -podeDelta, recipients: to.size || 1 };
  return null;
}

/** read new transactions from the watched wallets and remember the ones that did something with $pode */
export async function scan({ now = Date.now(), conn = null, limit = 25 } = {}) {
  if (!hasRedis) return { scanned: 0 };
  const S = await import('./_solana.js');
  if (!S.MINT) return { scanned: 0 };
  const c = conn || S.scanConn();
  const mint = S.MINT.toBase58();
  const seen = new Set((await redis(['LRANGE', K.seen, 0, 499])) || []);
  const events = (parse(await redis(['GET', K.events])) || []);
  let scanned = 0, found = 0;
  for (const w of watched()) {
    const pk = new PublicKey(w);
    const atas = await c.getParsedTokenAccountsByOwner(pk, { mint: S.MINT }).then((r) => r.value.map((a) => a.pubkey)).catch(() => []);
    const sigs = (await Promise.all([pk, ...atas].map((a) => c.getSignaturesForAddress(a, { limit }).catch(() => [])))).flat();
    for (const s of [...new Map(sigs.map((x) => [x.signature, x])).values()].sort((a, b) => (a.blockTime || 0) - (b.blockTime || 0))) {
      if (seen.has(s.signature) || s.err) continue;
      const tx = await c.getParsedTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' }).catch(() => undefined);
      if (tx === undefined) continue; // not readable yet: try again next time
      await redis(['LPUSH', K.seen, s.signature]); scanned++;
      const what = classify(tx, w, mint);
      if (what) { events.unshift({ sig: s.signature, wallet: w, at: (s.blockTime || Math.floor(now / 1000)) * 1000, ...what }); found++; }
    }
  }
  await redis(['LTRIM', K.seen, 0, 499]);
  await redis(['SET', K.events, JSON.stringify(events.slice(0, 200))]);
  await redis(['SET', K.at, String(now)]);
  return { scanned, found };
}

/** the events that carry out a closed round: matching kind, after the round closed, not already pinned to another round */
export function matchRound(round, events, taken = new Set()) {
  const want = CARRIES[round.result?.winner ?? round.winner] || [];
  const after = round.closedAt || round.endsAt || 0;
  return events.filter((e) => want.includes(e.kind) && e.at >= after - 60e3 && !taken.has(e.sig)).sort((a, b) => a.at - b.at);
}

export async function verifiedFor(rounds) {
  const events = (parse(await redis(['GET', K.events]).catch(() => null)) || []);
  const taken = new Set(), out = {};
  for (const r of [...rounds].filter((x) => (x.result?.winner ?? x.winner) && (x.closedAt || x.endsAt)).sort((a, b) => (a.closedAt || a.endsAt) - (b.closedAt || b.endsAt))) {
    const m = matchRound(r, events, taken);
    m.forEach((e) => taken.add(e.sig));
    if (m.length) out[r.id] = m.map((e) => ({ sig: e.sig, kind: e.kind, amount: Math.round(e.amount || 0), ...(e.sol ? { sol: +e.sol.toFixed(4) } : {}), ...(e.recipients ? { recipients: e.recipients } : {}), at: e.at, url: `https://solscan.io/tx/${e.sig}` }));
  }
  return out;
}
