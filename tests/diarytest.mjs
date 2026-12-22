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
  GOV_EVERY_DAYS: '7', GOV_VOTE_HOURS: '48', GOV_ROUND_PCT: '2', GOV_POT: 'pct', GOV_SIGNED_VOTES: 'on', GOV_QUORUM_PCT: '5', GOV_LOCK_DAYS: '90', GOV_CLAIM_DAYS: '7', ANTHROPIC_API_KEY: 'test', PODE_ADMIN_WALLETS: 'ADMINwa11et1111111111111111111111111111111', ...extra,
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
  if (cmd === 'LREM') { const l = store.get(a[0]) ?? []; const i = l.indexOf(a[2]); if (i >= 0) l.splice(i, 1); return i >= 0 ? 1 : 0; }
  if (cmd === 'LINDEX') { const l = store.get(a[0]) ?? []; return l[a[1]] ?? null; }
  throw new Error('cmd ' + cmd); };
globalThis.fetch = async (url, opts) => { const b = JSON.parse(opts.body); const out = String(url).endsWith('/pipeline') ? b.map((c) => ({ result: run(c) })) : { result: run(b) }; return { ok: true, json: async () => out }; };

const KP0=1;
const { Keypair: KPx } = req('@solana/web3.js'); const W = { a: KPx.generate().publicKey };



const D = await import(root + '/api/_diary.js');
const DAY = 86400000;
const now = Date.UTC(2027, 0, 10, 5, 43);
const J = (o) => JSON.stringify(o);
// what happened in the last day
store.set('pode:app:lessons', [J({ text: 'quorum is the real hurdle; airdrop can\'t pay below the first tier', reviewedAt: now - 3600e3 }), J({ text: 'old lesson', reviewedAt: now - 5 * DAY })]);
store.set('pode:practice:lessons:dev', [J({ text: 'a proof covers one build; check the hash', reviewedAt: now - 7200e3 })]);
store.set('pode:practice:lessons:majors', [J({ text: 'SECRET TRADING LESSON stay near SOL', reviewedAt: now - 3600e3 })]);
store.set('pode:practice:lessons:memes', [J({ text: 'SECRET MEME LESSON', reviewedAt: now - 3600e3 })]);
store.set('pode:app:ideas', [J({ title: 'add a $10k airdrop tier', reviewedAt: now - 3600e3 })]);
store.set('pode:app:queue', new Map([['x', J({ kind: 'idea', title: 'UNAPPROVED IDEA' })]]));
store.set('pode:practice:proofreviews', [J({ at: now - 3600e3, reviews: [{ id: 'source-solvent', title: 'A ledger model preserves vault backing' }] })]);
store.set('pode:practice:delegation', [J({ at: now - 3600e3, title: 'SECRET DESIGN TITLE' })]);
store.set('pode:leangit:digests', [J({ at: now - 3600e3, digest: 'lean shipped a v0.2.0 kit release.' })]);
store.set('pode:app:calls', ['r2', 'r1']);
store.set('pode:app:call:r2', J({ round: 'r2', revealed: false, sealed: '{"call":"burn"}', hash: 'h' }));
store.set('pode:app:call:r1', J({ round: 'r1', revealed: true, revealedAt: now - 3600e3, call: 'lock', result: 'lock', score: { matched: true } }));
store.set('pode:eco:read', J({ at: now, text: 'SECRET MARKET READ extreme fear' }));
store.set('pode:gov:current', J({ id: 'r2', n: 2, status: 'voting', endsAt: now + DAY }));
const rounds = async () => [{ id: 'r1', n: 1, closedAt: now - 3600e3, result: { winner: 'lock', voters: 6 } }];

const m = await D.material(now, { rounds });
const ms = J(m);
assert(m.learned.length === 2 && m.learned.some((l) => /quorum/.test(l)) && m.learned.some((l) => /proof covers/.test(l)) && !ms.includes('old lesson'), 'learned: today\'s approved council + developer lessons only');
assert(!ms.includes('SECRET') && !ms.includes('UNAPPROVED'), 'never sees trading lessons, market reads, unapproved ideas, or design details');
assert(m.ideas[0] === 'add a $10k airdrop tier' && m.studied.some((x) => /vault backing/.test(x)) && m.studied.some((x) => /delegate their council vote/.test(x)), 'approved idea, proof study and design topic included');
assert(m.council.sealedNow === true && !ms.includes('burn') && m.council.revealed[0].call === 'lock' && m.council.revealed[0].matched === true && m.council.closed[0].winner === 'lock', 'council: revealed call yes, sealed call never (only that one is sealed)');

// writing
const prompts = [];
let drafts = ['{"entry":"holders picked lock. pode called lock too, sealed and everything. studied how lean proves vaults stay backed. the plant is fine.","learned":["proofs cover one build"]}'];
const ask = async ({ messages }) => { prompts.push(messages[0].content); return drafts.shift() || '{"entry":"ok."}'; };
let r = await D.writeDiary(now, { ask, mat: async () => m });
const j = await D.journal(7);
assert(r.wrote && j[0].text.includes('holders picked lock') && j[0].learned[0] === 'proofs cover one build' && j[0].ideas[0] === 'add a $10k airdrop tier' && j[0].at === now, 'writes the entry with learned items, ideas and a timestamp');
assert(!prompts[0].includes('"burn"') && /NEVER hint which way/.test(prompts[0]), 'the prompt never contains a sealed call');
r = await D.writeDiary(now + 3600e3, { ask, mat: async () => m });
assert(r.skipped === 'already wrote today', 'once a day');
// a draft that talks price is rejected and retried; two bad drafts -> safe fallback
drafts = ['{"entry":"pode price looking good, might buy more."}', '{"entry":"holders chose lock. pode studied proofs."}'];
r = await D.writeDiary(now + DAY, { ask, mat: async () => m });
assert((await D.journal(1))[0].text === 'holders chose lock. pode studied proofs.' && /broke a rule/.test(prompts.at(-1)), 'a draft with price talk is thrown out and rewritten');
drafts = ['{"entry":"bullish on everything"}', '{"entry":"$5 by friday"}'];
r = await D.writeDiary(now + 2 * DAY, { ask, mat: async () => m });
assert(r.fallback && !D.FORBIDDEN.test((await D.journal(1))[0].text), 'two bad drafts: a plain safe fallback is posted instead');
for (const bad of ['the price is up', 'i would buy', 'selling soon', 'feeling bullish', 'fear & greed is 10', 'my portfolio', 'paper trading went well', 'not financial advice', ' is great', 'to the moon'])
  assert(D.FORBIDDEN.test(bad), `blocked: "${bad}"`);
for (const ok of ['holders chose lock', 'studied lean proofs', 'the plant understands the light', 'beans on the floor again'])
  assert(!D.FORBIDDEN.test(ok), `allowed: "${ok}"`);
drafts = ['{"entry":"the keeper approved my idea: add a $10k airdrop tier. good."}'];
const r9 = await D.writeDiary(now + 3 * DAY, { ask, mat: async () => m });
assert(!r9.fallback && (await D.journal(1))[0].text.includes('add a $10k airdrop tier'), 'an approved idea\'s exact title is allowed even with a dollar tier in it');
drafts = ['{"entry":"pode hits $10k market cap soon"}', '{"entry":"pode to $1"}'];
const r10 = await D.writeDiary(now + 4 * DAY, { ask, mat: async () => m });
assert(r10.fallback, 'other dollar talk is still blocked');
