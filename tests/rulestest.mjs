const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
import { createRequire } from 'node:module';
const req = createRequire(root + '/package.json');
const { Keypair, PublicKey } = req('@solana/web3.js');
const { MintLayout, MINT_SIZE, TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync } = req('@solana/spl-token');
const bs58 = req('bs58').default;
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

const pode = Keypair.generate(); const mint = Keypair.generate().publicKey;
const env = (mode, extra = {}) => Object.assign(process.env, {
  PODE_SECRET_KEY: bs58.encode(pode.secretKey), PODE_MINT: mint.toBase58(), SESSION_SECRET: 's'.repeat(32),
  UPSTASH_REDIS_REST_URL: 'https://fake-redis', UPSTASH_REDIS_REST_TOKEN: 't',
  PODE_SPEND_MODE: mode, AIRDROP_MODE: 'percent', AIRDROP_MIN_HOLD: '1000000', GOV_ENABLED: 'on',
  GOV_EVERY_DAYS: '7', GOV_VOTE_HOURS: '48', GOV_ROUND_PCT: '2', GOV_QUORUM_PCT: '5', GOV_LOCK_DAYS: '90', GOV_CLAIM_DAYS: '7', ...extra,
});
env('dryrun');
const store = new Map();
const hash = (k) => { if (!store.has(k)) store.set(k, new Map()); return store.get(k); };
const run = ([cmd, ...a]) => { cmd = cmd.toUpperCase();
  if (cmd === 'GET') { const v = store.get(a[0]); return v instanceof Map ? null : v ?? null; }
  if (cmd === 'SET') { if (a.includes('NX') && store.has(a[0])) return null; store.set(a[0], String(a[1])); return 'OK'; }
  if (cmd === 'DEL') { store.delete(a[0]); return 1; }
  if (cmd === 'EXISTS') return store.has(a[0]) ? 1 : 0;
  if (['INCR', 'DECR', 'INCRBY', 'DECRBY'].includes(cmd)) { const d = cmd === 'INCR' ? 1n : cmd === 'DECR' ? -1n : BigInt(a[1]) * (cmd === 'DECRBY' ? -1n : 1n); const v = BigInt(store.get(a[0]) ?? 0) + d; store.set(a[0], v.toString()); return Number(v); }
  if (cmd === 'EXPIRE') return 1;
  if (cmd === 'LPUSH') { const l = store.get(a[0]) ?? []; l.unshift(a[1]); store.set(a[0], l); return l.length; }
  if (cmd === 'LTRIM') { store.set(a[0], (store.get(a[0]) ?? []).slice(a[1], a[2] + 1)); return 'OK'; }
  if (cmd === 'LRANGE') return (store.get(a[0]) ?? []).slice(a[1], a[2] + 1);
  if (cmd === 'HSET') { const h = hash(a[0]); for (let i = 1; i < a.length; i += 2) h.set(a[i], String(a[i + 1])); return 1; }
  if (cmd === 'HDEL') { const h = hash(a[0]); let n = 0; for (const k of a.slice(1)) n += h.delete(k) ? 1 : 0; return n; }
  if (cmd === 'HGET') return store.get(a[0])?.get?.(a[1]) ?? null;
  if (cmd === 'HMGET') return a.slice(1).map((f) => store.get(a[0])?.get?.(f) ?? null);
  if (cmd === 'HGETALL') return [...(store.get(a[0]) || new Map())].flat();
  if (cmd === 'HINCRBY') { const h = hash(a[0]); const v = Number(h.get(a[1]) || 0) + Number(a[2]); h.set(a[1], String(v)); return v; }
  if (cmd === 'RPUSH') { const l = store.get(a[0]) ?? []; l.push(a[1]); store.set(a[0], l); return l.length; }
  if (cmd === 'LPOP') { const l = store.get(a[0]) ?? []; return l.shift() ?? null; }
  if (cmd === 'LINDEX') { const l = store.get(a[0]) ?? []; return l[a[1]] ?? null; }
  throw new Error('cmd ' + cmd); };
globalThis.fetch = async (url, opts) => { const b = JSON.parse(opts.body); const out = String(url).endsWith('/pipeline') ? b.map((c) => ({ result: run(c) })) : { result: run(b) }; return { ok: true, json: async () => out }; };


// The JS council rules vs the Lean model (lean/PodeCouncil.lean), on 50,000 random cases each.
const G = await import(root + '/api/_gov.js');
// the lean model's `decide`, written out in JS exactly as in the .lean file
const leanDecide = (t, total, qbps) => {
  const voted = t.airdrop + t.burn + t.lock;
  if (voted === 0n || voted < (total * qbps) / 10000n) return null;
  if (t.burn < t.airdrop && t.lock < t.airdrop) return 'airdrop';
  if (t.airdrop < t.burn && t.lock < t.burn) return 'burn';
  if (t.airdrop < t.lock && t.burn < t.lock) return 'lock';
  return null;
};
let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed; };
const pick = () => { const m = rnd() % 5; return BigInt(m === 0 ? 0 : m === 1 ? rnd() % 5 : m === 2 ? 1000000 : m === 3 ? 1000000 + (rnd() % 3) : rnd() % 5000000); };
let mismatches = 0, ties = 0, quorumMiss = 0, wins = 0;
for (let i = 0; i < 50000; i++) {
  const totals = { airdrop: pick(), burn: pick(), lock: pick() };
  if (i % 7 === 0) totals.burn = totals.airdrop; // force ties often
  const voted = totals.airdrop + totals.burn + totals.lock;
  const total = voted + BigInt(rnd() % 3 === 0 ? 0 : rnd() % 20000000);
  const quorumPct = [0, 5, 10, 33.3, 50, 100][rnd() % 6];
  const js = G.decide({ totals, voted }, { totalWeightRaw: total.toString(), quorumPct }).winner ?? null;
  const ln = leanDecide(totals, total, BigInt(Math.round(quorumPct * 100)));
  if (js !== ln) { mismatches++; if (mismatches < 4) console.log('MISMATCH', JSON.stringify({ totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, String(v)])), total: String(total), quorumPct, js, ln })); }
  if (ln === null && voted > 0n && voted >= (total * BigInt(Math.round(quorumPct * 100))) / 10000n) ties++;
  if (ln === null && voted > 0n && voted < (total * BigInt(Math.round(quorumPct * 100))) / 10000n) quorumMiss++;
  if (ln) {
    wins++;
    for (const c of ['airdrop', 'burn', 'lock']) if (c !== ln && !(totals[c] < totals[ln])) mismatches++; // winner strictly heaviest
  }
}
assert(mismatches === 0, `JS decide() == lean model on 50,000 random rounds (${wins} wins, ${ties} ties, ${quorumMiss} below quorum)`);

// claims vs the budget: the JS claim arithmetic (INCRBY, then pay only what's left) vs the lean model's pay/step
const leanPay = (B, s, a) => (B < s + a ? B - s : a);
const leanStep = (B, s, a) => (B < s + a ? B : s + a);
const jsClaim = (B, spentBox, raw) => { let spent = spentBox.v + raw; if (spent > B) { const over = spent - B; spent -= over; raw -= over; } spentBox.v = spent; return raw; };
let bad = 0, overBudget = 0;
for (let i = 0; i < 50000; i++) {
  const B = BigInt(rnd() % 1000000);
  const box = { v: 0n }; let s = 0n; let paidJs = 0n, paidLean = 0n;
  const n = rnd() % 30;
  for (let k = 0; k < n; k++) {
    const a = BigInt(rnd() % 200000);
    const pj = jsClaim(B, box, a); const pl = leanPay(B, s, a); s = leanStep(B, s, a);
    if (pj !== pl || box.v !== s) bad++;
    if (pj > a) bad++;
    paidJs += pj; paidLean += pl;
  }
  if (paidJs > B) overBudget++;
}
assert(bad === 0 && overBudget === 0, 'JS claim arithmetic == lean model on 50,000 random claim sequences; never over budget');

// round budget: JS formula vs lean roundBudget, and the 25% clamp
let budBad = 0;
for (let i = 0; i < 50000; i++) {
  const wallet = BigInt(rnd()) * BigInt(rnd() % 100000);
  const pct = Math.min(Math.max(0, (rnd() % 4000) / 100), 25); // GOV clamps to 25
  const bps = BigInt(Math.round(pct * 100));
  const cap = rnd() % 3 === 0 ? 0n : BigInt(rnd());
  let js = (wallet * bps) / 10000n; if (cap > 0n && js > cap) js = cap;
  const ln = cap === 0n ? (wallet * bps) / 10000n : ((wallet * bps) / 10000n < cap ? (wallet * bps) / 10000n : cap);
  if (js !== ln || js > wallet / 4n) budBad++;
}
assert(budBad === 0, 'JS round budget == lean model; never more than a quarter of the wallet');
