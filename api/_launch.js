// Launching a pump.fun coin paired to pode, from pode's room.
//
// The person launching pays and signs everything in their own wallet. pode's
// wallet never signs and no keys live here. The fee recipient is decided HERE,
// never by the browser or the AI:
//   pode     -> creator = pode's wallet (100% of creator fees to pode)
//   split    -> creator = launcher, then in the SAME transaction a pump.fun
//               fee-sharing config is created and its one-time
//               update_fee_shares_v2 sets 50% pode / 50% launcher. pump.fun
//               revokes the admin after that call, so the split is permanent.
//   holders  -> pump.fun holder-rewards coin: pump.fun makes the coin's
//               holder-rewards PDA the creator, permanently, and pays every
//               creator fee out to holders.
import {
  Connection, PublicKey, Keypair, TransactionMessage, VersionedTransaction, ComputeBudgetProgram, AddressLookupTableProgram,
} from '@solana/web3.js';
import BN from 'bn.js';
import { WALLETS_OFF } from './_solana.js';
import { getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction } from '@solana/spl-token';
import pumpSdk from './_pumpsdk.cjs';

const {
  OnlinePumpSdk, PUMP_SDK, PUMP_PROGRAM_ID, feeSharingConfigPda, holderRewardsPda, getBuyTokenAmountFromSolAmount, pumpIdl, creatorVaultPda,
} = pumpSdk;

export { PUMP_PROGRAM_ID };
export const PODE_WALLET = new PublicKey(process.env.PODE_LAUNCH_WALLET || process.env.PODE_PUBLIC_KEY || 'pode35eemnJQXR3V7h8CN1pc4mkS7QpbnnofoJ8reDt');
export const PODE_MINT = new PublicKey(process.env.PODE_MINT || '8VWH6ntFczuCzTgGeNVarnRDfi6utetSBn3JfTLxpump');
export const FEE_MODES = ['pode', 'split', 'holders'];
export const launchEnabled = () => !WALLETS_OFF && (process.env.PODE_LAUNCH || 'on') !== 'off';
const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
// optional custom creator fee in basis points (pump.fun allows 1..its max); unset = pump.fun default
const FEE_BPS = Number(process.env.PODE_LAUNCH_FEE_BPS || 0);
const MAX_BUY_PODE = Number(process.env.PODE_LAUNCH_MAX_BUY || 50_000_000); // sanity cap on the optional first buy

let _conn;
export const connection = () => (_conn ||= new Connection(RPC, 'confirmed'));

// ---------- input checks ----------
// keep this list to clear slurs/abuse; it is a floor, pode also refuses in chat
const BLOCK = /\b(n[i1!]gg|f[a@]gg?[o0]t|k[i1]ke|sp[i1]c|ch[i1]nk|tr[a@]nn(y|ie)|r[e3]t[a@]rd|nazi|hitler|kkk|cp|pedo|rape)/i;
const URLRE = /^https:\/\/[^\s<>"]{3,200}$/i;

export function cleanLaunch(input = {}) {
  const errors = [];
  const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const name = str(input.name, 32);
  const symbol = str(input.symbol, 10).replace(/^\$/, '').toUpperCase();
  const description = str(input.description, 500);
  const feeMode = FEE_MODES.includes(input.feeMode) ? input.feeMode : null;
  if (name.length < 2) errors.push('name needs at least 2 characters');
  if (!/^[A-Z0-9]{2,10}$/.test(symbol)) errors.push('ticker must be 2-10 letters or numbers');
  if (symbol === 'PODE' || /^pode$/i.test(name) || /official/i.test(name)) errors.push('that name or ticker would look like the real $PODE. pick your own.');
  if ([name, symbol, description].some((s) => BLOCK.test(s))) errors.push('pode is not launching that.');
  if (!feeMode) errors.push('pick where the creator fees go');
  const links = {};
  for (const k of ['twitter', 'telegram', 'website']) {
    const v = str(input[k], 200);
    if (!v) continue;
    if (!URLRE.test(v)) errors.push(`${k} must be a full https:// link`);
    else links[k] = v;
  }
  let buy = Number(input.buyPode || 0);
  if (!Number.isFinite(buy) || buy < 0) buy = 0;
  if (buy > MAX_BUY_PODE) errors.push(`first buy is capped at ${MAX_BUY_PODE.toLocaleString()} pode here`);
  return { ok: errors.length === 0, errors, value: { name, symbol, description, feeMode, links, buyPode: buy } };
}

export function cleanUri(uri) {
  const u = String(uri || '');
  return /^https:\/\/[a-z0-9.-]+\/ipfs\/[A-Za-z0-9]{40,80}$/.test(u) ? u : null;
}

// ---------- metadata (image + json) via pump.fun's public ipfs endpoint ----------
export async function uploadMetadata({ name, symbol, description, links }, imageDataUrl) {
  const m = /^data:(image\/(png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String(imageDataUrl || ''));
  if (!m) throw new Error('image must be a png, jpg, webp or gif');
  const bytes = Buffer.from(m[3], 'base64');
  if (bytes.length > 2_000_000) throw new Error('image too big (2 MB max)');
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: m[1] }), `coin.${m[2] === 'jpeg' ? 'jpg' : m[2]}`);
  form.append('name', name);
  form.append('symbol', symbol);
  form.append('description', description || '');
  for (const [k, v] of Object.entries(links || {})) form.append(k, v);
  form.append('showName', 'true');
  const r = await fetch('https://pump.fun/api/ipfs', { method: 'POST', body: form });
  if (!r.ok) throw new Error(`pump.fun metadata upload failed (${r.status})`);
  const j = await r.json();
  const uri = cleanUri(j.metadataUri);
  if (!uri) throw new Error('pump.fun returned an unexpected metadata link');
  return uri;
}

// ---------- transaction ----------
const CREATE_V2_DISC = Buffer.from(pumpIdl.instructions.find((i) => i.name === 'create_v2').discriminator);
const isCreate = (ix) => ix.programId.equals(PUMP_PROGRAM_ID) && Buffer.from(ix.data.subarray(0, 8)).equals(CREATE_V2_DISC);

/**
 * Build the launch transaction (unsigned). The browser signs it with the
 * launcher's wallet and the fresh mint keypair.
 */
// ---------- address lookup table ----------
// pump-coin pairs touch so many accounts that a 50/50 launch or a first buy does
// not fit in one Solana transaction without a lookup table. The owner creates it
// once (see 'alt-build') and sets PODE_LAUNCH_ALT.
const ALT_ADDR = process.env.PODE_LAUNCH_ALT || '';
let altCache = { at: 0, acct: null };
export async function loadAlt(conn = connection()) {
  if (!ALT_ADDR) return null;
  if (altCache.acct && Date.now() - altCache.at < 600_000) return altCache.acct;
  const r = await conn.getAddressLookupTable(new PublicKey(ALT_ADDR));
  altCache = { at: Date.now(), acct: r.value };
  return r.value;
}
export const altConfigured = () => Boolean(ALT_ADDR);

export class NeedsSetupError extends Error {}

/** compile + size-check; throws if it can't fit */
export function compileTx({ payer, blockhash, ixs, alt }) {
  const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message(alt ? [alt] : []);
  const tx = new VersionedTransaction(msg);
  let size = 0;
  try { size = tx.serialize().length; } catch { size = Infinity; }
  return { tx, size, fits: size <= 1232 };
}

export async function buildLaunch(args) {
  const conn = args.conn || connection();
  const { ixs, meta, buyStart, ...rest } = await buildLaunchInstructions(args);
  const alt = args.alt !== undefined ? args.alt : await loadAlt(conn).catch(() => null);
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
  const payer = new PublicKey(args.wallet);
  const c = compileTx({ payer, blockhash, ixs, alt });
  if (c.fits) return { txs: [c.tx], size: c.size, lastValidBlockHeight, ...rest };
  if (!alt) throw new NeedsSetupError(meta.feeMode === 'split' ? 'the 50/50 split needs pode\'s one-time lookup table setup first' : 'a first buy needs pode\'s one-time lookup table setup first. launch with 0 and buy right after.');
  // too big even with the table (50/50 + first buy): the coin and its locked fee split
  // go first, atomically; the launcher's own first buy follows in a second transaction.
  if (buyStart == null) throw new Error('that launch is too big for one solana transaction');
  const budget = ixs.slice(0, 2);
  const first = compileTx({ payer, blockhash, ixs: ixs.slice(0, buyStart), alt });
  const second = compileTx({ payer, blockhash, ixs: [...budget, ...ixs.slice(buyStart)], alt });
  if (!first.fits || !second.fits) throw new Error('that launch is too big for solana, even split in two');
  return { txs: [first.tx, second.tx], size: Math.max(first.size, second.size), lastValidBlockHeight, ...rest };
}

/** every address a launch touches that is the same for every launch: what the lookup table holds */
export async function staticLaunchAccounts({ sdk, conn } = {}) {
  const seen = (ixs) => {
    const set = new Set();
    for (const ix of ixs) { set.add(ix.programId.toBase58()); for (const k of ix.keys) if (!k.isSigner) set.add(k.pubkey.toBase58()); }
    return set;
  };
  const out = new Set();
  for (const feeMode of ['split', 'pode', 'holders']) {
    const meta = { name: 'x', symbol: 'XX', description: '', feeMode, links: {}, buyPode: 1 };
    const a = await buildLaunchInstructions({ wallet: Keypair.generate().publicKey.toBase58(), mint: Keypair.generate().publicKey.toBase58(), uri: 'u', meta, sdk, conn });
    const b = await buildLaunchInstructions({ wallet: Keypair.generate().publicKey.toBase58(), mint: Keypair.generate().publicKey.toBase58(), uri: 'u', meta, sdk, conn });
    const sb = seen(b.ixs);
    for (const k of seen(a.ixs)) if (sb.has(k)) out.add(k);
  }
  return [...out];
}

/** create + extend the table, signed by the owner's wallet in the browser */
export async function buildAltSetup({ authority, conn = connection() }) {
  const auth = new PublicKey(authority);
  const addrs = (await staticLaunchAccounts({ conn })).map((a) => new PublicKey(a));
  const slot = await conn.getSlot('finalized');
  const [createIx, table] = AddressLookupTableProgram.createLookupTable({ authority: auth, payer: auth, recentSlot: slot });
  const { blockhash } = await conn.getLatestBlockhash('confirmed');
  const txs = [];
  const chunks = [];
  for (let i = 0; i < addrs.length; i += 24) chunks.push(addrs.slice(i, i + 24));
  chunks.forEach((chunk, i) => {
    const ext = AddressLookupTableProgram.extendLookupTable({ lookupTable: table, authority: auth, payer: auth, addresses: chunk });
    const ixs = i === 0 ? [createIx, ext] : [ext];
    txs.push(new VersionedTransaction(new TransactionMessage({ payerKey: auth, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message()));
  });
  return { table: table.toBase58(), count: addrs.length, txs };
}

export async function buildLaunchInstructions({ wallet, mint, uri, meta, sdk: injected, conn: injectedConn, firstShares = 'creator', splitAtas = (process.env.PODE_SPLIT_ATAS || 'vault,user,pode') }) {
  const user = new PublicKey(wallet);
  const mintPk = new PublicKey(mint);
  if (user.equals(PODE_WALLET) && meta.feeMode === 'split') throw new Error('pode can\'t split fees with himself. pick 100% to pode.');
  const conn = injectedConn || connection();
  const sdk = injected || new OnlinePumpSdk(conn);

  const [global, quote] = await Promise.all([sdk.fetchGlobal(), sdk.resolveQuoteMint(PODE_MINT)]);
  if (!quote.pumpQuote) throw new Error('pode is not accepted as a pair right now');
  const { quoteTokenProgram, decimals } = quote;
  const pumpQuote = quote.pumpQuote.accounts;
  const holderReward = meta.feeMode === 'holders';
  const creatorFeeBps = FEE_BPS > 0 ? new BN(FEE_BPS) : undefined;
  // who the pump program records as creator at creation time
  const creator = meta.feeMode === 'split' ? user : PODE_WALLET;
  // who the buy pays creator fees to: after the fee-sharing setup that is the sharing config
  const sharing = feeSharingConfigPda(mintPk);
  const buyCreator = meta.feeMode === 'split' ? sharing : creator;

  const base = {
    mint: mintPk, name: meta.name, symbol: meta.symbol, uri, user,
    mayhemMode: false, quoteMint: PODE_MINT, quoteTokenProgram, creatorFeeBps, holderReward, pumpQuote,
  };
  const ixs = [ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 200_000 })];

  ixs.push(await PUMP_SDK.createV2Instruction({ ...base, creator }));

  if (meta.feeMode === 'split') {
    // the split's first step pays out anything owed in pode, so the pode token
    // accounts it touches must exist; create them (idempotent, launcher pays rent)
    const want = new Set(String(splitAtas).split(',').map((x) => x.trim()));
    const ata = (owner) => getAssociatedTokenAddressSync(PODE_MINT, owner, true, quoteTokenProgram);
    const owners = [];
    if (want.has('vault')) owners.push(creatorVaultPda(sharing));
    if (want.has('uservault')) owners.push(creatorVaultPda(user));
    if (want.has('user')) owners.push(user);
    if (want.has('pode')) owners.push(PODE_WALLET);
    for (const o of owners) ixs.push(createAssociatedTokenAccountIdempotentInstruction(user, ata(o), o, PODE_MINT, quoteTokenProgram));
    ixs.push(await PUMP_SDK.createFeeSharingConfig({ creator: user, mint: mintPk, pool: null }));
    ixs.push(await PUMP_SDK.updateFeeSharesV2({
      authority: user,
      mint: mintPk,
      // freshly created config: pump.fun seeds it with the creator at 100%; 'none' is the fallback layout
      currentShareholders: firstShares === 'none' ? [] : [user],
      newShareholders: [{ address: PODE_WALLET, shareBps: 5000 }, { address: user, shareBps: 5000 }],
      quoteMint: PODE_MINT,
      quoteTokenProgram,
      bondingCurveComplete: false,
    }));
  }

  let tokensOut = null;
  let buyStart = null;
  if (meta.buyPode > 0) {
    buyStart = ixs.length;
    const quoteAmount = new BN(Math.floor(meta.buyPode * 10 ** Math.min(decimals, 6))).mul(new BN(10).pow(new BN(Math.max(0, decimals - 6))));
    const feeConfig = await sdk.fetchFeeConfig().catch(() => null);
    tokensOut = getBuyTokenAmountFromSolAmount({
      global, feeConfig, mintSupply: null, bondingCurve: null, amount: quoteAmount,
      quoteMint: PODE_MINT, creatorFeeBps, pumpQuote: quote.pumpQuote.curve,
    });
    const both = await PUMP_SDK.createV2AndBuyV2Instructions({
      ...base, global, creator: buyCreator, amount: tokensOut, quoteAmount, slippage: 3,
    });
    ixs.push(...both.filter((ix) => !isCreate(ix)));
  }

  return { ixs, meta, buyStart, tokensOut: tokensOut?.toString() ?? null, creator: creator.toBase58(), feeMode: meta.feeMode };
}

/** dry-run on chain before anyone is asked to sign */
export async function simulate(tx, conn = connection()) {
  const sim = await conn.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed' });
  const err = sim.value.err;
  return { ok: !err, err: err ? JSON.stringify(err) : null, logs: (sim.value.logs || []).slice(-12), units: sim.value.unitsConsumed };
}

/** turn program logs into something a person can act on */
export function explainFailure(sim) {
  const t = `${sim.err} ${sim.logs.join(' ')}`;
  if (/insufficient lamports|0x1\b|InsufficientFunds|insufficient funds/i.test(t)) return 'your wallet needs a bit more SOL for fees and rent (keep ~0.05 SOL).';
  if (/AccountNotFound|could not find account/i.test(t)) return 'your wallet has no SOL yet.';
  if (/insufficient|0x1771|InsufficientBalance/i.test(t) || /transfer.*amount/i.test(t)) return 'not enough pode for that first buy. lower it or set it to 0.';
  if (/QuoteCurveAwaitingMigration/.test(t)) return 'pode is mid-migration on pump.fun. try again in a few minutes.';
  if (/Slippage|TooMuch/i.test(t)) return 'the pode price moved. try again.';
  return 'pump.fun rejected the launch in a dry run, so nothing was sent.';
}

/** after it lands: confirm the coin exists and fees go where we said */
export async function verifyLaunch({ mint, feeMode, launcher, sdk: injected }) {
  const sdk = injected || new OnlinePumpSdk(connection());
  const mintPk = new PublicKey(mint);
  const curve = await sdk.fetchBondingCurve(mintPk);
  const creator = new PublicKey(curve.creator);
  if (!new PublicKey(curve.quoteMint).equals(PODE_MINT)) return { ok: false, why: 'not paired to pode' };
  if (feeMode === 'split') {
    if (!creator.equals(feeSharingConfigPda(mintPk))) return { ok: false, why: 'fee sharing not set' };
  } else if (feeMode === 'holders') {
    if (!curve.isHolderReward || !creator.equals(holderRewardsPda(mintPk))) return { ok: false, why: 'not a holder-rewards coin' };
  } else if (!creator.equals(PODE_WALLET)) {
    return { ok: false, why: 'creator is not pode' };
  }
  return { ok: true, creator: creator.toBase58(), launcher };
}
