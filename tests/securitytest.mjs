// hardening: trusted ip, constant-time secrets, word guard, signed chat history, sign-in text,
// per-browser pasted memory, wallet-only reports, keeper session length, daily model cap, headers
const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
const { createRequire } = await import('node:module');
const req = createRequire(root + '/package.json');
const D = (b) => Buffer.from(b, 'base64').toString(); // test words are encoded so the repo doesn't spell them out
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const { Keypair } = req('@solana/web3.js');
const nacl = req('tweetnacl');
const bs58 = req('bs58').default || req('bs58');
const ADMIN = Keypair.generate();
Object.assign(process.env, { UPSTASH_REDIS_REST_URL: 'https://fake-redis', UPSTASH_REDIS_REST_TOKEN: 't', SESSION_SECRET: 's'.repeat(32), PODE_ADMIN_WALLETS: ADMIN.publicKey.toBase58(), PODE_AI_DAILY_CALLS: '3', PODE_PUBLIC_KEY: ADMIN.publicKey.toBase58(), ANTHROPIC_API_KEY: 'test' });
const store = new Map();
const run = ([cmd, ...a]) => { cmd = cmd.toUpperCase();
  if (cmd === 'GET') return store.get(a[0]) ?? null;
  if (cmd === 'SET') { if (a.includes('NX') && store.has(a[0])) return null; store.set(a[0], String(a[1])); return 'OK'; }
  if (cmd === 'INCR') { const v = Number(store.get(a[0]) || 0) + 1; store.set(a[0], String(v)); return v; }
  if (cmd === 'EXPIRE' || cmd === 'DEL') return 1;
  return null; };
let anthropicCalls = 0;
globalThis.fetch = async (url, o = {}) => {
  const u = String(url);
  if (u.startsWith('https://fake-redis')) { const body = JSON.parse(o.body); const out = u.endsWith('/pipeline') ? body.map((c) => ({ result: run(c) })) : { result: run(body) }; return new Response(JSON.stringify(out)); }
  if (u.includes('anthropic')) { anthropicCalls++; return new Response(JSON.stringify({ content: [{ type: 'text', text: '{"say":"aight","action":"none","emotion":"neutral"}' }], stop_reason: 'end_turn' })); }
  throw new Error('no network in tests: ' + u);
};
const imp = (p) => import(new URL(`file://${root}/${p}`).href);
const lib = await imp('api/_lib.js');
const brain = await imp('api/_brain.js');
const sess = await imp('api/_session.js');
const mem = await imp('api/_memory.js');

// 1. ip: vercel's own header wins over a forged x-forwarded-for
assert(lib.clientIp({ headers: { 'x-forwarded-for': '6.6.6.6', 'x-real-ip': '1.2.3.4' } }) === '1.2.3.4', 'client ip comes from x-real-ip, not a forged x-forwarded-for');
// 2. secrets
const r = (h) => ({ headers: { authorization: h } });
assert(lib.bearerOk(r('Bearer ' + 'k'.repeat(20)), 'k'.repeat(20)), 'right cron secret passes');
assert(!lib.bearerOk(r('Bearer ' + 'k'.repeat(19) + 'x'), 'k'.repeat(20)), 'wrong cron secret fails');
assert(!lib.bearerOk(r('Bearer '), ''), 'missing cron secret never passes');
// 3. word guard
for (const [i, bad] of [D('eW91IGEgcmVhbCBuaWdnYSBmcg=='), D('bjFnZzQ='), D('bi5pLmcuZy5lLnI='), D('ZmFnZ290'), D('cmV0YXJkcw==')].entries()) assert(brain.saysNever(bad), `guard catches test word ${i + 1}`);
for (const ok of ['bean gang', 'that\'s bigger than me', 'trigger warning', 'lesson in that.']) assert(!brain.saysNever(ok), `guard leaves "${ok}" alone`);
assert(!brain.saysNever(brain.parseReply(`{"say":"${D('cmVhbCBuaWdnYXMgb25seQ==')}","action":"none"}`).say), 'a slur from the model never reaches pode\'s reply');
assert(!brain.parseReply(`{"say":"ok","action":"launch_coin","launch":{"name":"${D('ZmFnZ290IGNvaW4=')}","symbol":"X","description":"x"}}`).launch, 'a slur in a launch name drops the launch');
const sol = await imp('api/_solana.js');
let threw = false; try { sol.memoIx(D('cmVhbCBuaWdnYSBob3Vycw=='), sol.podeAddress() || Keypair.generate().publicKey); } catch { threw = true; }
assert(threw, 'pode\'s wallet refuses to write a slur on-chain');
// 4. signed history
const t = brain.tagLine('pode said this');
assert(t && brain.lineTagOk('pode said this', t), 'pode\'s real line keeps its tag');
assert(!brain.lineTagOk('pode said something else', t), 'an edited line loses its tag');
assert(!brain.lineTagOk('anything', undefined), 'an untagged line is not pode\'s');
// 5. sign-in names the site; old text still works until the cutover
const w = ADMIN.publicKey.toBase58();
const nonce = sess.makeNonce();
const sign = (txt) => bs58.encode(nacl.sign.detached(Buffer.from(txt), ADMIN.secretKey));
assert(sess.signInMessage(w, nonce).includes('site: www.podechan.com'), 'sign-in text names the site');
assert(sess.verifySignIn({ wallet: w, nonce, signature: sign(sess.signInMessage(w, nonce)) }), 'new sign-in text verifies');
assert(!sess.verifySignIn({ wallet: w, nonce: nonce.replace(/.$/, (c) => (c === 'a' ? 'b' : 'a')), signature: sign(sess.signInMessage(w, nonce)) }), 'tampered nonce fails');
// 6. keeper sessions are short
const kept = sess.readSession(sess.makeSession({ w }, 2 * 3600e3));
assert(kept && kept.exp - Date.now() <= 2 * 3600e3 + 1000, 'keeper session lasts 2 hours at most');
assert(sess.readSession(sess.makeSession({ w }, 99 * 3600e3)).exp - Date.now() <= 12 * 3600e3 + 1000, 'no session can ask for more than 12 hours');
// 7. pasted wallets: memory is per browser
const a = mem.identify({ pasted: w, visitor: 'browser-aaaa-1111' });
const b2 = mem.identify({ pasted: w, visitor: 'browser-bbbb-2222' });
assert(a && b2 && a.key !== b2.key, 'two people pasting the same wallet don\'t share pode\'s memory of it');
assert(mem.identify({ pasted: w }) === null, 'a pasted wallet with no browser id gets no memory');
// 8. daily model cap
for (let i = 0; i < 3; i++) await brain.askModel({ system: 's', messages: [{ role: 'user', content: 'hi' }] });
let capped = false; try { await brain.askModel({ system: 's', messages: [{ role: 'user', content: 'hi' }] }); } catch (e) { capped = !!e.budget; }
assert(capped && anthropicCalls === 3, 'model calls stop at the daily cap');
// 9. reports need a wallet
const board = (await imp('api/_board.js')).default;
const resp = () => { const o = { code: 0, body: null, setHeader() {}, status(c) { o.code = c; return o; }, json(j) { o.body = j; return o; } }; return o; };
const out = resp();
await board({ method: 'POST', headers: { 'x-real-ip': '9.9.9.9' }, query: {}, body: { step: 'report', no: 1 } }, out);
assert(out.body?.needsConnect && !out.body.ok, 'an anonymous report is refused');
// 10. headers
const v = JSON.parse((await import('node:fs')).readFileSync(root + '/vercel.json', 'utf8'));
const all = v.headers.find((h) => h.source === '/(.*)')?.headers || [];
const csp = all.find((h) => h.key === 'Content-Security-Policy')?.value || '';
assert(/script-src 'self'(;|$)/.test(csp) && !/script-src[^;]*unsafe/.test(csp), 'pages may only run the site\'s own scripts');
assert(/frame-ancestors 'none'/.test(csp) && all.some((h) => h.key === 'X-Frame-Options'), 'the site can\'t be framed (no clickjacking)');
assert(all.some((h) => h.key === 'Strict-Transport-Security'), 'https is enforced');
const fs = await import('node:fs');
for (const f of ['index.html', 'room/index.html', 'b/index.html', 'public/podemap/index.html']) {
  const html = fs.readFileSync(`${root}/${f}`, 'utf8');
  assert(!/<script>(?!\s*<\/script>)/.test(html) && !/\son[a-z]+="/.test(html), `${f} has no inline scripts or handlers`);
}
