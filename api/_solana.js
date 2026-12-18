// Everything that touches Solana on the server.
import {
  Connection, Keypair, PublicKey, Transaction, TransactionInstruction,
  SystemProgram, ComputeBudgetProgram, LAMPORTS_PER_SOL,
} from '@solana/web3.js';
import {
  getAssociatedTokenAddressSync, getMint, createTransferCheckedInstruction,
  createBurnCheckedInstruction, createAssociatedTokenAccountIdempotentInstruction,
  TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID,
} from '@solana/spl-token';
import bs58 from 'bs58';

export const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
export const SYMBOL = process.env.PODE_TOKEN_SYMBOL || 'PODE';
const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const PRIORITY_MICROLAMPORTS = Number(process.env.PODE_PRIORITY_FEE || 0);

export const MINT = (() => {
  try { return process.env.PODE_MINT ? new PublicKey(process.env.PODE_MINT.trim()) : null; } catch { return null; }
})();

let _conn;
export function conn() {
  if (!_conn) _conn = new Connection(RPC, 'confirmed');
  return _conn;
}

let _scan;
/** a connection for long read scans: it doesn't hammer the provider with its own retries; callers back off politely */
export function scanConn() {
  if (!_scan) _scan = new Connection(RPC, { commitment: 'confirmed', disableRetryOnRateLimit: true });
  return _scan;
}

let _kp;
/** Pode's own keypair (server only). null = read-only mode */
export function podeKeypair() {
  if (_kp !== undefined) return _kp;
  const s = (process.env.PODE_SECRET_KEY || '').trim();
  if (!s) return (_kp = null);
  try {
    const bytes = s.startsWith('[') ? Uint8Array.from(JSON.parse(s)) : bs58.decode(s);
    _kp = Keypair.fromSecretKey(bytes);
  } catch (e) {
    console.error('PODE_SECRET_KEY could not be read');
    _kp = null;
  }
  return _kp;
}

export function podeAddress() {
  const k = podeKeypair();
  if (k) return k.publicKey;
  try { return process.env.PODE_PUBLIC_KEY ? new PublicKey(process.env.PODE_PUBLIC_KEY.trim()) : null; } catch { return null; }
}

export const chainEnabled = () => Boolean(podeAddress() && MINT);
export const canSign = () => Boolean(podeKeypair());

export const short = (a) => (a ? `${String(a).slice(0, 4)}…${String(a).slice(-4)}` : '');

let _mint;
/** { programId, decimals, supplyRaw } — program detected so classic SPL and Token-2022 both work */
export async function mintInfo() {
  if (_mint && Date.now() - _mint.at < 60_000) return _mint;
  const acct = await conn().getAccountInfo(MINT);
  if (!acct) throw new Error('mint not found');
  const programId = acct.owner.equals(TOKEN_2022_PROGRAM_ID) ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  const m = await getMint(conn(), MINT, 'confirmed', programId);
  _mint = { programId, decimals: m.decimals, supplyRaw: m.supply, at: Date.now() };
  return _mint;
}

export async function podeAta() {
  const { programId } = await mintInfo();
  return getAssociatedTokenAddressSync(MINT, podeAddress(), true, programId);
}

export const toUi = (raw, decimals) => Number(BigInt(raw)) / 10 ** decimals;
export const toRaw = (ui, decimals) => BigInt(Math.round(Number(ui) * 10 ** Math.min(decimals, 9))) * 10n ** BigInt(Math.max(0, decimals - 9));

export async function podeBalances() {
  const pode = podeAddress();
  const [lamports, ata, mi] = await Promise.all([conn().getBalance(pode), podeAta(), mintInfo()]);
  let tokenRaw = 0n;
  try {
    const b = await conn().getTokenAccountBalance(ata);
    tokenRaw = BigInt(b.value.amount);
  } catch { /* no token account yet */ }
  return {
    sol: lamports / LAMPORTS_PER_SOL,
    tokenRaw,
    token: toUi(tokenRaw, mi.decimals),
    supply: toUi(mi.supplyRaw, mi.decimals),
  };
}

/** total of the mint held by any wallet (for holder perks) */
export async function walletTokenBalance(owner) {
  const mi = await mintInfo();
  const res = await conn().getParsedTokenAccountsByOwner(new PublicKey(owner), { mint: MINT });
  let raw = 0n;
  for (const a of res.value) raw += BigInt(a.account.data.parsed.info.tokenAmount.amount);
  return toUi(raw, mi.decimals);
}

// same list as the chat guard in _brain.js (kept here so this file has no brain import)
const NEVER_ONCHAIN = [
  /n[\W_]*[i1!|l][\W_]*[gq9][\W_]*[gq9][\W_]*(?:[e3][\W_]*r|[a@4]|u[h]?|[a@]h|[e3]tt?[e3]|[a@]z|[a@]s)/i,
  /\bf[a@4]gg?(?:[o0]t|[e3]t|y)?s?\b/i, /\bk[i1]k[e3]s?\b/i, /\bch[i1]nks?\b/i, /\bsp[i1]cks?\b/i, /\btr[a@]nn(?:y|[i1][e3]s?)\b/i, /\br[e3]t[a@]rds?\b/i,
];

export function memoIx(text, signer) {
  // anything pode's own wallet writes on-chain passes the never-say check first (it's permanent)
  if (signer && podeAddress()?.equals?.(signer) && NEVER_ONCHAIN.some((r) => r.test(String(text)))) throw new Error('memo refused by pode\'s word guard');
  return new TransactionInstruction({
    programId: MEMO_PROGRAM_ID,
    keys: signer ? [{ pubkey: signer, isSigner: true, isWritable: false }] : [],
    data: Buffer.from(text, 'utf8'),
  });
}

/** sign + send a transaction from pode's wallet. returns the signature */
export async function sendFromPode(instructions, { confirmMs = 9000, extraSigners = [] } = {}) {
  const kp = podeKeypair();
  if (!kp) throw new Error('pode cannot sign (no PODE_SECRET_KEY)');
  const c = conn();
  const tx = new Transaction();
  if (PRIORITY_MICROLAMPORTS > 0) tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_MICROLAMPORTS }));
  tx.add(...instructions);
  const { blockhash, lastValidBlockHeight } = await c.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash;
  tx.feePayer = kp.publicKey;
  tx.sign(kp, ...extraSigners);
  const sig = await c.sendRawTransaction(tx.serialize(), { maxRetries: 3 });
  await Promise.race([
    c.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed'),
    new Promise((r) => setTimeout(r, confirmMs)),
  ]);
  return sig;
}

/** pode writes a line in his on-chain diary (a memo signed by his wallet) */
export async function writeMemo(text) {
  const clean = String(text).replace(/\s+/g, ' ').trim();
  const bytes = Buffer.from(`pode: ${clean}`, 'utf8').subarray(0, 380); // memos are tiny on purpose
  return sendFromPode([memoIx(bytes.toString('utf8').replace(/\uFFFD$/, ''), podeAddress())]);
}

export async function burnIx(amountRaw) {
  const { programId, decimals } = await mintInfo();
  return createBurnCheckedInstruction(await podeAta(), MINT, podeAddress(), amountRaw, decimals, [], programId);
}

/** transfer ix from pode -> recipient. returns null if the recipient has no token account (pode won't pay rent) */
export async function rewardIx(recipient, amountRaw) {
  const { programId, decimals } = await mintInfo();
  const to = getAssociatedTokenAddressSync(MINT, new PublicKey(recipient), true, programId);
  const exists = await conn().getAccountInfo(to);
  if (!exists) return null;
  return createTransferCheckedInstruction(await podeAta(), MINT, to, podeAddress(), amountRaw, decimals, [], programId);
}

/**
 * Unsigned transaction for a visitor to feed pode. The visitor's own wallet
 * signs and sends it, so pode's server never touches their keys.
 */
export async function buildFeedTx({ wallet, kind, amount, note }) {
  const payer = new PublicKey(wallet);
  const pode = podeAddress();
  const c = conn();
  const ixs = [];
  if (kind === 'sol') {
    ixs.push(SystemProgram.transfer({ fromPubkey: payer, toPubkey: pode, lamports: Math.round(amount * LAMPORTS_PER_SOL) }));
  } else {
    const { programId, decimals } = await mintInfo();
    const src = getAssociatedTokenAddressSync(MINT, payer, true, programId);
    const dst = await podeAta();
    if (!(await c.getAccountInfo(dst))) ixs.push(createAssociatedTokenAccountIdempotentInstruction(payer, dst, pode, MINT, programId));
    ixs.push(createTransferCheckedInstruction(src, MINT, dst, payer, toRaw(amount, decimals), decimals, [], programId));
  }
  const memo = `pode:bean${note ? ' ' + String(note).replace(/\s+/g, ' ').slice(0, 60) : ''}`;
  ixs.push(memoIx(memo, payer));
  const tx = new Transaction().add(...ixs);
  tx.feePayer = payer;
  tx.recentBlockhash = (await c.getLatestBlockhash('confirmed')).blockhash;
  return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString('base64');
}

/**
 * Reads a confirmed transaction and works out whether it fed pode.
 * Uses balance changes, so it works for any wallet and any way of sending.
 * undefined = transaction not found yet, null = not a feed.
 */
export async function parseFeed(signature) {
  const tx = await conn().getParsedTransaction(signature, { maxSupportedTransactionVersion: 1, commitment: 'confirmed' });
  if (!tx) return undefined; // not confirmed (yet)
  if (tx.meta?.err) return null;
  const pode = podeAddress().toBase58();
  const keys = tx.transaction.message.accountKeys.map((k) => ({ key: k.pubkey.toBase58(), signer: k.signer }));
  if (keys.some((k) => k.key === pode && k.signer)) return null; // pode's own transaction
  const from = keys.find((k) => k.signer)?.key;
  if (!from) return null;

  const i = keys.findIndex((k) => k.key === pode);
  const lamports = i >= 0 ? tx.meta.postBalances[i] - tx.meta.preBalances[i] : 0;

  const mint = MINT.toBase58();
  const sum = (arr) => (arr || [])
    .filter((b) => b.owner === pode && b.mint === mint)
    .reduce((s, b) => s + BigInt(b.uiTokenAmount.amount), 0n);
  const tokenRaw = sum(tx.meta.postTokenBalances) - sum(tx.meta.preTokenBalances);

  let note = '';
  for (const ix of tx.transaction.message.instructions) {
    if (ix.program === 'spl-memo' && typeof ix.parsed === 'string') note = ix.parsed;
  }
  note = note.replace(/^pode:bean\s*/i, '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 80);

  const base = { sig: signature, from, note, ts: (tx.blockTime || Math.floor(Date.now() / 1000)) * 1000 };
  if (tokenRaw > 0n) {
    const { decimals } = await mintInfo();
    return { ...base, kind: 'token', amountRaw: tokenRaw.toString(), amount: toUi(tokenRaw, decimals) };
  }
  if (lamports > 0) return { ...base, kind: 'sol', amountRaw: String(lamports), amount: lamports / LAMPORTS_PER_SOL };
  return null;
}

/** newest signatures touching pode's wallet or his token account */
export async function recentPodeSignatures(limit = 20) {
  const c = conn();
  const [a, b] = await Promise.all([
    c.getSignaturesForAddress(podeAddress(), { limit }),
    podeAta().then((ata) => c.getSignaturesForAddress(ata, { limit })).catch(() => []),
  ]);
  const seen = new Set();
  return [...a, ...b]
    .filter((s) => !s.err && !seen.has(s.signature) && seen.add(s.signature))
    .sort((x, y) => (y.blockTime || 0) - (x.blockTime || 0));
}

/** how busy the token is: transactions touching the mint in the last 10 minutes */
export async function mintActivity() {
  const sigs = await conn().getSignaturesForAddress(MINT, { limit: 100 });
  const since = Date.now() / 1000 - 600;
  const n = sigs.filter((s) => (s.blockTime || 0) >= since).length;
  const level = n > 60 ? 'frenzy' : n > 15 ? 'busy' : n > 2 ? 'lively' : 'calm';
  return { txLast10m: n, level };
}
