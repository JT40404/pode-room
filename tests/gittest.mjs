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
  GOV_EVERY_DAYS: '7', GOV_VOTE_HOURS: '48', GOV_ROUND_PCT: '2', GOV_QUORUM_PCT: '5', GOV_LOCK_DAYS: '90', GOV_CLAIM_DAYS: '7', ANTHROPIC_API_KEY: 'test', PODE_ADMIN_WALLETS: 'ADMINwa11et1111111111111111111111111111111', ...extra,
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
  if (cmd === 'RPOP') { const l = store.get(a[0]) ?? []; return l.pop() ?? null; }
  if (cmd === 'LINDEX') { const l = store.get(a[0]) ?? []; return l[a[1]] ?? null; }
  throw new Error('cmd ' + cmd); };
globalThis.fetch = async (url, opts) => { const b = JSON.parse(opts.body); const out = String(url).endsWith('/pipeline') ? b.map((c) => ({ result: run(c) })) : { result: run(b) }; return { ok: true, json: async () => out }; };

const KP0=1;
const { Keypair: KPx } = req('@solana/web3.js'); const W = { a: KPx.generate().publicKey };



const G = await import(root + '/api/_leangit.js');
const P = await import(root + '/api/_practice.js');
const MIN = 60000;
// a fake github org that we change between checks
const org = {
  repos: [
    { name: 'lean-Solana-client', description: 'validator', pushed_at: '2026-12-13T10:00:00Z', stargazers_count: 28, archived: false, default_branch: 'main', html_url: 'https://github.com/Lean-Client/lean-Solana-client' },
    { name: 'lean-amm', description: 'swaps', pushed_at: '2026-12-13T09:00:00Z', stargazers_count: 3, archived: false, default_branch: 'main', html_url: 'https://github.com/Lean-Client/lean-amm' },
    { name: 'lean-Solana-client-archive', description: 'old', pushed_at: '2026-11-30T00:00:00Z', stargazers_count: 0, archived: false, default_branch: 'main', html_url: 'x' },
  ],
  commits: { 'lean-amm': [{ sha: 'a'.repeat(40), commit: { message: 'v2 pools\n\nbody', author: { date: '2026-12-13T09:00:00Z' } }, html_url: 'c1' }], 'lean-Solana-client': [{ sha: 'b'.repeat(40), commit: { message: 'vote', author: { date: '2026-12-13T10:00:00Z' } }, html_url: 'c2' }] },
  releases: { 'lean-Solana-client': [{ tag_name: 'v0.19.0', name: 'v0.19.0', body: 'voting', html_url: 'r1' }] },
  tags: { 'lean-Solana-client': [{ name: 'v0.19.0' }] },
};
const hits = [];
const get = async (path) => {
  hits.push(path);
  if (path.startsWith('/orgs/')) return org.repos;
  const m = path.match(/\/repos\/Lean-Client\/([^/]+)\/(commits|releases|tags)/);
  return (org[m[2]][m[1]] || []);
};
const T0 = Date.UTC(2026, 11, 18, 6);

// 1. first run = baseline, no flood
let r = await G.checkLeanGit({ now: T0, get, program: { sha256: 'p1', frozen: false } });
assert(r.baseline && r.events.length === 0 && r.checked === 3, 'first check records a baseline without "new" noise');
// 2. throttle
r = await G.checkLeanGit({ now: T0 + 10 * MIN, get });
assert(r.skipped === 'checked recently', 'at most every 30 minutes');
// 3. things change
org.repos[1] = { ...org.repos[1], pushed_at: '2026-12-18T05:00:00Z' };
org.commits['lean-amm'] = [{ sha: 'c'.repeat(40), commit: { message: 'raise wallet cap to 3%', author: { date: '2026-12-18T05:00:00Z' } }, html_url: 'c3' }, ...org.commits['lean-amm']];
org.repos[0] = { ...org.repos[0], pushed_at: '2026-12-18T04:00:00Z' };
org.releases['lean-Solana-client'] = [{ tag_name: 'v0.20.0', name: 'leader slots', body: 'block production', html_url: 'r2' }, ...org.releases['lean-Solana-client']];
org.tags['lean-Solana-client'] = [{ name: 'v0.20.0' }, { name: 'v0.19.1-hotfix' }, { name: 'v0.19.0' }];
org.repos[2] = { ...org.repos[2], archived: true };
org.repos.push({ name: 'lean-mcp', description: 'agent server', pushed_at: '2026-12-18T05:30:00Z', stargazers_count: 0, archived: false, default_branch: 'main', html_url: 'https://github.com/Lean-Client/lean-mcp' });
r = await G.checkLeanGit({ now: T0 + 31 * MIN, get, program: { sha256: 'p2', frozen: false } });
const types = r.events.map((e) => e.type).sort();
assert(r.events.some((e) => e.type === 'commit' && e.repo === 'lean-amm' && e.title === 'raise wallet cap to 3%' && e.sha === 'ccccccc'), 'new commit seen (first line only)');
assert(!r.events.some((e) => e.type === 'commit' && e.title === 'v2 pools'), 'old commits aren\'t repeated');
assert(r.events.some((e) => e.type === 'release' && e.title.includes('v0.20.0') && e.title.includes('leader slots')), 'new release seen');
assert(r.events.some((e) => e.type === 'tag' && e.title.includes('v0.19.1-hotfix')) && !r.events.some((e) => e.type === 'tag' && e.title.includes('v0.20.0')), 'new tag seen, not doubled with its release');
assert(r.events.some((e) => e.type === 'repo_archived') && r.events.some((e) => e.type === 'repo_new' && e.repo === 'lean-mcp'), 'archived + new repo seen');
const up = r.events.find((e) => e.type === 'program_upgraded');
assert(up && up.important && /p1.*p2/.test(up.title), 'on-chain program upgrade flagged as important');
// 4. nothing changes -> nothing new, and repos that didn't move aren't re-read
hits.length = 0;
r = await G.checkLeanGit({ now: T0 + 62 * MIN, get, program: { sha256: 'p2', frozen: false } });
assert(r.events.length === 0 && hits.length === 1, `quiet check: no events, one request (${hits.length})`);
// 5. too many moved repos: a few per run, the rest next time
for (let i = 0; i < 5; i++) org.repos.push({ name: `extra-${i}`, description: 'd', pushed_at: '2026-12-18T06:00:00Z', stargazers_count: 0, archived: false, default_branch: 'main', html_url: 'x' });
r = await G.checkLeanGit({ now: T0 + 93 * MIN, get, maxRepos: 4 });
const st = JSON.parse(store.get('pode:leangit:state'));
const pending = Object.values(st.repos).filter((x) => x.name.startsWith('extra-') && x.pushedAt === null).length;
assert(r.events.filter((e) => e.type === 'repo_new').length === 5 && pending === 1, `5 new repos announced; 1 left to read next run (${pending})`);
r = await G.checkLeanGit({ now: T0 + 124 * MIN, get, maxRepos: 4 });
assert(!r.events.some((e) => e.type === 'repo_new'), 'no repeat announcements next run');
// 6. text for prompts
const txt = await G.leanGitText(10);
assert(txt.includes('lean-amm') && txt.includes('raise wallet cap to 3%') && txt.includes('(archived)') && txt.includes('[v0.20.0]'), 'prompt text has repos, tags and changes');
// 7. digest + lesson, once per batch
const asks = [];
const ask = async ({ messages }) => { asks.push(messages[0].content); return JSON.stringify({ digest: 'lean shipped leader slots and raised the wallet cap; their AMM program was upgraded, so old proofs may not apply.', watch: ['recheck proofs vs new build'], lesson: 'when a program you study upgrades, recheck its proof hash before trusting old claims' }); };
const queued = [];
const d1 = await G.digestIfNew({ ask, model: 'm', lessonQueue: async (role, t) => { queued.push([role, t]); return 'id'; }, now: T0 + 130 * MIN });
assert(d1.digest >= 8 && queued[0][0] === 'dev' && asks[0].includes('[IMPORTANT]') && !asks[0].toLowerCase().includes('buy'), 'digest written from new events; lesson queued for the keeper');
const d2 = await G.digestIfNew({ ask, model: 'm', lessonQueue: async () => 'id', now: T0 + 140 * MIN });
assert(d2.skipped === 'nothing new' && asks.length === 1, 'no second digest without new events');
// 8. ETag: unchanged answers come from cache (304)
let calls = 0; const sent = [];
const fakeFetch = async (url, o) => { calls++; sent.push(o.headers['if-none-match'] || null); return calls === 1 ? { ok: true, status: 200, headers: { get: (h) => (h === 'etag' ? 'W/"e1"' : null) }, json: async () => [{ name: 'x' }] } : { ok: false, status: 304, headers: { get: () => null }, json: async () => null }; };
const a1 = await G.gh('/orgs/Lean-Client/repos', { fetchImpl: fakeFetch });
const a2 = await G.gh('/orgs/Lean-Client/repos', { fetchImpl: fakeFetch });
assert(a1[0].name === 'x' && a2[0].name === 'x' && sent[1] === 'W/"e1"', 'conditional request: 304 served from cache');
let rl = ''; try { await G.gh('/orgs/Lean-Client/x', { fetchImpl: async () => ({ ok: false, status: 403, headers: { get: () => null } }) }); } catch (e) { rl = e.message; }
assert(/GITHUB_TOKEN/.test(rl), 'rate limit says how to raise it');
// 8b. a big first run (more repos than one run reads) must not flood "new" history on the next run
for (const k of [...store.keys()]) if (k.startsWith('pode:leangit')) store.delete(k);
const big = { repos: Array.from({ length: 7 }, (_, i) => ({ name: `r${i}`, description: 'd', pushed_at: '2026-12-18T0' + i + ':00:00Z', stargazers_count: 0, archived: false, default_branch: 'main', html_url: 'x' })) };
const many = Array.from({ length: 15 }, (_, i) => ({ sha: String(i).padStart(40, '0'), commit: { message: `old commit ${i}`, author: { date: '2026-12-10T00:00:00Z' } }, html_url: 'u' }));
const getBig = async (path) => (path.startsWith('/orgs/') ? big.repos : path.includes('/commits') ? many : []);
let b1 = await G.checkLeanGit({ now: T0, get: getBig, maxRepos: 4 });
let b2 = await G.checkLeanGit({ now: T0 + 31 * MIN, get: getBig, maxRepos: 4 });
let b3 = await G.checkLeanGit({ now: T0 + 62 * MIN, get: getBig, maxRepos: 4 });
assert(b1.baseline && b2.events.length === 0 && b3.events.length === 0, `big first run: no false history (${b2.events.length}, ${b3.events.length})`);
big.repos[6] = { ...big.repos[6], pushed_at: '2026-12-18T09:00:00Z' };
const many2 = [{ sha: 'f'.repeat(40), commit: { message: 'real new commit', author: { date: '2026-12-18T09:00:00Z' } }, html_url: 'u' }, ...many];
const b4 = await G.checkLeanGit({ now: T0 + 93 * MIN, get: async (path) => (path.startsWith('/orgs/') ? big.repos : path.includes('/commits') ? many2 : []), maxRepos: 4 });
assert(b4.events.length === 1 && b4.events[0].title === 'real new commit', 'after the baseline, real news still comes through');

// 9. the daily practice run checks github and digests
P.setLeanReader(async () => ({ program: { sha256: 'p2', frozen: false }, pools: { count: 0 }, route: { routes: 0 }, token: {}, proofs: null, errors: [] }));
let forced = null, digested = 0;
P.setGitPieces({ check: async (o) => { forced = o; return { events: [{}, {}] }; }, digest: async () => { digested++; return { digest: 2 }; }, text: async () => 'lean github: test' });
const out = await P.runPractice(T0 + 200 * MIN, { ask: async () => JSON.stringify({ trader: { pct: 10, why: 'w' }, mm: { pct: 10, why: 'w' } }), market: async () => ({ priceUsd: 0.000016, liquidityUsd: 20000, volume24hUsd: 30000 }), metrics: async () => ({ holders: 1 }) });
assert(forced?.force === true && forced.program?.sha256 === 'p2' && out.git.events === 2 && digested === 1, 'daily practice: forced github check with the program hash, then a digest');
