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
  PODE_SPEND_MODE: mode, PODE_KEEP_PCT_SUPPLY: '1', AIRDROP_MODE: 'percent', AIRDROP_MIN_HOLD: '1000000', GOV_ENABLED: 'on',
  GOV_EVERY_DAYS: '7', GOV_VOTE_LENGTH_HOURS: '48', GOV_ROUND_PCT: '2', GOV_POT: 'pct', GOV_SIGNED_VOTES: 'on', GOV_QUORUM_PCT: '5', GOV_LOCK_DAYS: '90', GOV_CLAIM_DAYS: '7', GOV_LOCK_VENUE: 'jupiter',
  // test-only pool settings (made up; the real ones live in vercel)
  GOV_LEAN_FEE_PCT: '3.3', GOV_LEAN_RANGE_MULT: '6', GOV_LP_FUNDING: 'sol', GOV_LP_FEE_PCT: '2.2', GOV_LP_LOCK: 'time', GOV_LP_LOCK_DAYS: '45', ...extra,
});
env('dryrun', { GOV_PACE_HOURS: '3', GOV_VOTE_LENGTH_HOURS: '3', GOV_SHORTEN: 'r2', GOV_RELEASE_HOLD: 'test1', GOV_TESTING: 'on' });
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
  if (cmd === 'LREM') { const l = store.get(a[0]) ?? []; const k = l.filter((x) => x !== a[2]); store.set(a[0], k); return l.length - k.length; }
  if (cmd === 'RENAME') { if (!store.has(a[0])) throw new Error('no such key'); store.set(a[1], store.get(a[0])); store.delete(a[0]); return 'OK'; }
  if (cmd === 'LTRIM') { store.set(a[0], (store.get(a[0]) ?? []).slice(a[1], a[2] + 1)); return 'OK'; }
  if (cmd === 'LRANGE') return (store.get(a[0]) ?? []).slice(a[1], a[2] + 1);
  if (cmd === 'LSET') { const l = store.get(a[0]) ?? []; l[a[1]] = a[2]; store.set(a[0], l); return 'OK'; }
  if (cmd === 'ZADD') { if (!(store.get(a[0]) instanceof Map)) store.set(a[0], new Map()); store.get(a[0]).set(a[2], Number(a[1])); return 1; }
  if (cmd === 'ZREVRANGE') { const z = store.get(a[0]); if (!(z instanceof Map)) return []; return [...z.entries()].sort((x, y) => y[1] - x[1]).map(([k]) => k).slice(Number(a[1]), Number(a[2]) + 1); }
  if (cmd === 'SADD') { if (!(store.get(a[0]) instanceof Set)) store.set(a[0], new Set()); const st = store.get(a[0]); const n0 = st.size; a.slice(1).forEach((x) => st.add(String(x))); return st.size - n0; }
  if (cmd === 'SCARD') return store.get(a[0]) instanceof Set ? store.get(a[0]).size : 0;
  if (cmd === 'SREM') { const st = store.get(a[0]); let n = 0; if (st instanceof Set) a.slice(1).forEach((x) => { if (st.delete(String(x))) n++; }); return n; }
  if (cmd === 'HKEYS') return [...hash(a[0]).keys()];
  if (cmd === 'HLEN') return hash(a[0]).size;
  if (cmd === 'HSET') { const h = hash(a[0]); for (let i = 1; i < a.length; i += 2) h.set(a[i], String(a[i + 1])); return 1; }
  if (cmd === 'HDEL') { const h = hash(a[0]); let n = 0; for (const k of a.slice(1)) n += h.delete(k) ? 1 : 0; return n; }
  if (cmd === 'HSETNX') { const h = hash(a[0]); if (h.has(a[1])) return 0; h.set(a[1], String(a[2])); return 1; }
  if (cmd === 'HGET') return store.get(a[0])?.get?.(a[1]) ?? null;
  if (cmd === 'HMGET') return a.slice(1).map((f) => store.get(a[0])?.get?.(f) ?? null);
  if (cmd === 'HGETALL') return [...(store.get(a[0]) || new Map())].flat();
  if (cmd === 'HINCRBY') { const h = hash(a[0]); const v = Number(h.get(a[1]) || 0) + Number(a[2]); h.set(a[1], String(v)); return v; }
  if (cmd === 'RPUSH') { const l = store.get(a[0]) ?? []; l.push(a[1]); store.set(a[0], l); return l.length; }
  if (cmd === 'LPOP') { const l = store.get(a[0]) ?? []; return l.shift() ?? null; }
  if (cmd === 'LINDEX') { const l = store.get(a[0]) ?? []; return l[a[1]] ?? null; }
  throw new Error('cmd ' + cmd); };
globalThis.fetch = async (url, opts) => { const b = JSON.parse(opts.body); const out = String(url).endsWith('/pipeline') ? b.map((c) => ({ result: run(c) })) : { result: run(b) }; return { ok: true, json: async () => out }; };


// --- the 3-hour test cadence
const G = await import(root + '/api/_gov.js');
const HOUR = 3600e3, now = 1_800_000_000_000;
assert(G.everyMs() === 3 * HOUR, 'GOV_PACE_HOURS=3: rounds open 3 hours apart');
assert(G.publicConfig().everyLabel === '3 hours' && G.publicConfig().voteHours === 3, 'the page says "every 3 hours" and voting lasts 3 hours');
assert(!('shorten' in G.publicConfig()) && !('releaseHold' in G.publicConfig()), 'the one-time switches stay off the public feed');

// an open round with a day and a half left gets cut down to 3 hours from now, once
run(['SET', 'pode:gov:current', JSON.stringify({ id: 'r2', n: 2, status: 'voting', openedAt: now - 36 * HOUR, endsAt: now + 36 * HOUR, choices: ['burn', 'lock'], budget: 1, totalWeight: 1 })]);
await G.advance(now).catch((e) => console.log('advance', e.message));
let cur = JSON.parse(run(['GET', 'pode:gov:current']));
assert(cur.endsAt === now + 3 * HOUR && cur.shortenedAt === now, 'the open round now ends 3 hours from the change');
await G.advance(now + HOUR).catch(() => {});
cur = JSON.parse(run(['GET', 'pode:gov:current']));
assert(cur.endsAt === now + 3 * HOUR, 'it is only cut once (later runs leave it alone)');

// the christmas hold is lifted once; a hold the keeper sets afterwards stays
run(['SET', 'pode:gov:current', JSON.stringify({ ...cur, status: 'closed', closedAt: now + 3 * HOUR })]);
run(['SET', 'pode:gov:hold:seeded', '1']);
run(['SET', 'pode:gov:hold', JSON.stringify({ note: 'christmas', since: now })]);
const out = await G.advance(now + 3 * HOUR + 60e3).catch((e) => ({ error: e.message }));
assert(!out.held && run(['GET', 'pode:gov:hold']) === null, 'the hold is released so the next round can open on schedule');
await G.setHold('keeper says wait', now + 4 * HOUR);
const out2 = await G.advance(now + 5 * HOUR).catch((e) => ({ error: e.message }));
assert(out2.held === true, 'a hold the keeper sets later still holds');

// --- snapshot test fire: one fresh snapshot, compared with the open round, changes nothing
{
  const { Keypair } = await import('@solana/web3.js');
  const [walletA, walletB, walletC] = [0, 1, 2].map(() => Keypair.generate().publicKey.toBase58());
  run(['SET', 'pode:gov:current', JSON.stringify({ id: 'r9', n: 9, status: 'voting', openedAt: now, endsAt: now + 3 * HOUR, holders: 2, totalWeight: 3 })]);
  run(['HSET', 'pode:gov:snap:r9', walletA, '2000000000000', walletB, '1000000000000']);
  const before = run(['GET', 'pode:gov:current']);
  const fresh = new Map([[walletA, 2000000000000n], [walletC, 5000000000000n]]);
  const r = await G.snapshotTest('t1', now, { snapshot: async () => fresh, decimals: 6 }).catch((e) => ({ error: e.message }));
  assert(r && r.ok, 'the test snapshot runs: ' + JSON.stringify(r).slice(0, 160));
  if (r?.ok) {
    assert(r.holders === 2 && r.belowMinimum === 0 && r.podeListed === false, 'counts the fresh holders, none under the minimum, pode not listed');
    assert(r.vsRound.round === 'r9' && r.vsRound.sameBalance === 1 && r.vsRound.newSince === 1 && r.vsRound.goneSince === 1, 'compares with the open round: 1 same, 1 new, 1 gone');
    assert(r.vsRound.storedMatchesRecord === true, 'the stored snapshot matches the round record');
    assert(!JSON.stringify(r).includes(walletA), 'the summary has no wallet addresses');
  }
  assert(run(['GET', 'pode:gov:current']) === before, 'the open round is untouched');
  assert((await G.snapshotTest('t1', now + 1, { snapshot: async () => fresh })) === null, 'each label runs only once');
}

// --- three options: "buyback and/or burn" is one spot on the ballot
{
  assert(G.groupedChoices(['burn', 'buyburn', 'drip', 'lock']).join() === 'burn,drip,lock', 'burn and buyback & burn show as one option');
  const t = { totals: { burn: 30n, buyburn: 25n, drip: 40n, lock: 0n }, counts: { burn: 1, buyburn: 2, drip: 3, lock: 0 }, voted: 95n };
  const g = G.groupTally(t);
  assert(g.totals.burn === 55n && g.counts.burn === 3 && g.totals.buyburn === undefined, 'votes for either part count for the group');
  const d = G.decide(t, { totalWeightRaw: '100', quorumPct: 5, choices: ['burn', 'buyburn', 'drip', 'lock'] });
  assert(d.winner === 'burn', 'the group wins with 55 against drip\'s 40, though neither part beat drip alone');
  // amounts: the weighted average, a blank counting as the whole pot
  run(['HSET', 'pode:gov:amt:rA', 'w1', '100', 'w2', '400']);
  const avg = await G.amountAverage({ id: 'rA' }, 'burn', { rows: [['w1', 'burn', 3n], ['w2', 'burn', 1n], ['w3', 'burn', 4n], ['w4', 'lock', 9n]] }, 1000n);
  assert(avg === (100n * 3n + 400n * 1n + 1000n * 4n) / 8n, `amounts are averaged by vote weight, a blank counting as the whole pot (got ${avg})`);
  const capped = await G.amountAverage({ id: 'rA' }, 'burn', { rows: [['w2', 'burn', 1n]] }, 300n);
  assert(capped === 300n, 'nobody can ask for more than the pot');
}
