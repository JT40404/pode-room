const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
import { createRequire } from 'node:module';
const req = createRequire('' + root + '/package.json');
const { Keypair, PublicKey, Transaction } = req('@solana/web3.js');
const { MintLayout, MINT_SIZE, TOKEN_PROGRAM_ID } = req('@solana/spl-token');
const bs58 = req('bs58').default;
const nacl = req('tweetnacl');
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

const pode = Keypair.generate();
const visitor = Keypair.generate();
const mint = Keypair.generate().publicKey;
Object.assign(process.env, {
  PODE_SECRET_KEY: bs58.encode(pode.secretKey), PODE_MINT: mint.toBase58(), SESSION_SECRET: 'x'.repeat(32),
  UPSTASH_REDIS_REST_URL: 'https://fake-redis', UPSTASH_REDIS_REST_TOKEN: 't',
  PODE_SPEND_MODE: 'dryrun', PODE_BURN_PCT_OF_FEED: '10', PODE_BURN_MAX_PER_DAY: '150', PODE_SPEND_MAX_PER_TX: '100',
  PODE_REWARD_ONE_IN: '1', PODE_REWARD_AMOUNT: '5', PODE_REWARD_MAX_PER_DAY: '5', ANTHROPIC_API_KEY: 'k',
});

// --- fake redis over fetch
const store = new Map();
const run = ([cmd, ...a]) => {
  cmd = cmd.toUpperCase();
  if (cmd === 'GET') return store.get(a[0]) ?? null;
  if (cmd === 'SET') { if (a.includes('NX') && store.has(a[0])) return null; store.set(a[0], a[1]); return 'OK'; }
  if (cmd === 'DEL') { store.delete(a[0]); return 1; }
  if (cmd === 'EXISTS') return store.has(a[0]) ? 1 : 0;
  if (cmd === 'DECR') { const v = BigInt(store.get(a[0]) ?? 0) - 1n; store.set(a[0], v.toString()); return Number(v); }
  if (cmd === 'INCR' || cmd === 'INCRBY' || cmd === 'DECRBY') { const d = cmd === 'INCR' ? 1n : BigInt(a[1]) * (cmd === 'DECRBY' ? -1n : 1n); const v = BigInt(store.get(a[0]) ?? 0) + d; store.set(a[0], v.toString()); return Number(v); }
  if (cmd === 'EXPIRE') return 1;
  if (cmd === 'LPUSH') { const l = store.get(a[0]) ?? []; l.unshift(a[1]); store.set(a[0], l); return l.length; }
  if (cmd === 'LTRIM') { const l = store.get(a[0]) ?? []; store.set(a[0], l.slice(a[1], a[2] + 1)); return 'OK'; }
  if (cmd === 'LRANGE') return (store.get(a[0]) ?? []).slice(a[1], a[2] + 1);
  throw new Error('cmd ' + cmd);
};
globalThis.fetch = async (url, opts) => {
  if (String(url).startsWith('https://fake-redis')) {
    const body = JSON.parse(opts.body);
    const out = String(url).endsWith('/pipeline') ? body.map((c) => ({ result: run(c) })) : { result: run(body) };
    return { ok: true, json: async () => out };
  }
  if (String(url).includes('anthropic')) return { ok: true, json: async () => ({ content: [{ type: 'text', text: '{"say":"golden beans are the best ♪","action":"hop","emotion":"happy"}' }] }) };
  throw new Error('unexpected fetch ' + url);
};

const S = await import(root + '/api/_solana.js');
const sess = await import(root + '/api/_session.js');
const T = await import(root + '/api/_treasury.js');
const F = await import(root + '/api/_feeds.js');
const { Chain } = await import(root + '/src/chain.js');

// --- fake RPC
const c = S.conn();
const mintData = Buffer.alloc(MINT_SIZE);
MintLayout.encode({ mintAuthorityOption: 0, mintAuthority: PublicKey.default, supply: 1_000_000_000_000_000n, decimals: 6, isInitialized: true, freezeAuthorityOption: 0, freezeAuthority: PublicKey.default }, mintData);
c.getAccountInfo = async (k) => (k.equals(mint) ? { owner: TOKEN_PROGRAM_ID, data: mintData, lamports: 1, executable: false } : null);
c.getLatestBlockhash = async () => ({ blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 1 });

// 1. signed replies verify on the client, and tampering fails
const signed = sess.signReply({ kind: 'reply', say: 'hi ♪', ts: 1 });
const ch = new Chain({}); ch.state = { pode: pode.publicKey.toBase58() };
assert(ch.verify(signed), 'client verifies pode-signed reply');
assert(!ch.verify({ ...signed, payload: signed.payload.replace('hi', 'buy') }), 'tampered reply rejected');
const imposter = Keypair.generate();
assert(!ch.verify({ ...signed, signer: imposter.publicKey.toBase58() }), 'wrong signer rejected');

// 2. wallet sign-in
const nonce = sess.makeNonce();
const sig = nacl.sign.detached(new TextEncoder().encode(sess.signInMessage(visitor.publicKey.toBase58(), nonce)), visitor.secretKey);
assert(sess.verifySignIn({ wallet: visitor.publicKey.toBase58(), nonce, signature: bs58.encode(sig) }), 'sign-in signature accepted');
assert(!sess.verifySignIn({ wallet: imposter.publicKey.toBase58(), nonce, signature: bs58.encode(sig) }), 'sign-in for other wallet rejected');
assert(!sess.verifySignIn({ wallet: visitor.publicKey.toBase58(), nonce: nonce.replace(/.$/, 'x'), signature: bs58.encode(sig) }), 'forged nonce rejected');
const tok = sess.makeSession({ w: 'abc', holder: true });
assert(sess.readSession(tok)?.holder === true && sess.readSession(tok + 'x') === null, 'session round-trips and resists tampering');

// 3. build feed tx (token + sol)
for (const kind of ['token', 'sol']) {
  const b64 = await S.buildFeedTx({ wallet: visitor.publicKey.toBase58(), kind, amount: kind === 'sol' ? 0.01 : 1000, note: 'for pode' });
  const tx = Transaction.from(Buffer.from(b64, 'base64'));
  const progs = tx.instructions.map((i) => i.programId.toBase58());
  assert(tx.feePayer.equals(visitor.publicKey) && progs.includes(S.MEMO_PROGRAM_ID.toBase58()), `${kind} feed tx: visitor pays, memo attached (${progs.length} ixs)`);
}

// 4. parse feeds from balance changes
const ata = await S.podeAta();
const keys = (list) => list.map(([k, signer]) => ({ pubkey: new PublicKey(k), signer }));
const tokenTx = {
  blockTime: 1700000000, meta: { err: null, preBalances: [1, 1, 1], postBalances: [1, 1, 1],
    preTokenBalances: [{ owner: pode.publicKey.toBase58(), mint: mint.toBase58(), uiTokenAmount: { amount: '0' } }],
    postTokenBalances: [{ owner: pode.publicKey.toBase58(), mint: mint.toBase58(), uiTokenAmount: { amount: '1000000000' } }] },
  transaction: { message: { accountKeys: keys([[visitor.publicKey, true], [ata, false], [mint, false]]), instructions: [{ program: 'spl-memo', parsed: 'pode:bean hello' }] } },
};
const solTx = { blockTime: 1, meta: { err: null, preBalances: [5e9, 0], postBalances: [4.98e9, 2e7], preTokenBalances: [], postTokenBalances: [] },
  transaction: { message: { accountKeys: keys([[visitor.publicKey, true], [pode.publicKey, false]]), instructions: [] } } };
const ownTx = { ...solTx, transaction: { message: { accountKeys: keys([[pode.publicKey, true], [visitor.publicKey, false]]), instructions: [] } } };
const txs = { A: tokenTx, B: solTx, C: ownTx };
c.getParsedTransaction = async (s) => txs[s[0]] ?? null;
const fa = await S.parseFeed('A'.repeat(88)); const fb = await S.parseFeed('B'.repeat(88)); const fc = await S.parseFeed('C'.repeat(88)); const fx = await S.parseFeed('X'.repeat(88));
assert(fa?.kind === 'token' && fa.amount === 1000 && fa.note === 'hello', 'token feed detected: 1000 tokens with note');
assert(fb?.kind === 'sol' && Math.abs(fb.amount - 0.02) < 1e-9, 'SOL feed detected');
assert(fc === null, "pode's own transaction is not a feed");
assert(fx === undefined, 'unconfirmed tx reported as pending, not consumed');

// 5. process + treasury in dryrun: burn 10% capped at 100/tx & 150/day, reward needs recipient ATA
const r1 = await F.processFeed('A'.repeat(88));
const burn1 = r1.actions.find((a) => a.type === 'burn');
assert(burn1?.dryrun && burn1.amount === 100, `burn capped per tx: ${burn1?.amount}`);
assert(!r1.actions.some((a) => a.type === 'reward'), 'no reward when recipient has no token account');
const dup = await F.processFeed('A'.repeat(88));
assert(dup.duplicate, 'same signature never processed twice');
txs.D = tokenTx;
const r2 = await F.processFeed('D'.repeat(88));
const burn2 = r2.actions.find((a) => a.type === 'burn');
assert(!burn2, 'daily burn cap (150) blocks second 100 burn');
console.log('ledger:', JSON.stringify(await T.ledger()));
console.log('summary:', F.chainSummary({ enabled: true, symbol: 'PODE', balances: { sol: 0.5, token: 12345 }, activity: { level: 'busy' }, feeds: [r1] }));

// 6. spending off unless explicitly enabled
assert(T.spendingActive(), 'dryrun active with redis + key');
