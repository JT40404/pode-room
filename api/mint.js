// The 777 pode mint, from a Metaplex Core Candy Machine. Prices, limits and start time are read from the machine on chain.
// GET  ?wallet=X              -> { enabled, cluster, total, minted, start, limit, prices, mine }
// GET  ?wallet=X&held=1       -> same, plus held: [{ asset, name, image }] from this collection
// POST { step:'build', wallet, pay:'sol'|'pode', asset } -> { tx }   (v0 tx, signed by nobody; the wallet signs, then the page adds the asset key)
// POST { step:'send', tx }    -> { signature }
// POST { step:'done', signature, asset } -> { ok, name, image } | { pending } | { failed }
import { VersionedTransaction } from '@solana/web3.js';
import { createUmi } from '@metaplex-foundation/umi-bundle-defaults';
import { publicKey, some, createNoopSigner, transactionBuilder } from '@metaplex-foundation/umi';
import { mplCandyMachine, fetchCandyMachine, safeFetchCandyGuard, mintV1, findMintCounterPda, safeFetchMintCounter } from '@metaplex-foundation/mpl-core-candy-machine';
import { mplCore, fetchAsset, fetchAssetsByOwner } from '@metaplex-foundation/mpl-core';
import { setComputeUnitLimit, setComputeUnitPrice, findAssociatedTokenPda } from '@metaplex-foundation/mpl-toolbox';
import { rateLimit, clientIp, readJson } from './_lib.js';

const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const CLUSTER = process.env.MINT_CLUSTER === 'devnet' ? 'devnet' : 'mainnet';
const RPC = process.env.MINT_RPC_URL || (CLUSTER === 'devnet' ? 'https://api.devnet.solana.com' : process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com');
const CM = process.env.MINT_CANDY_MACHINE || '';
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;
const opt = (o) => (o && o.__option === 'Some' ? o.value : null);

let _umi = null;
const umi = () => (_umi ||= createUmi(RPC).use(mplCore()).use(mplCandyMachine()));

// machine + guard, cached briefly so a busy mint doesn't hammer the rpc
let cache = { at: 0, v: null };
async function machine() {
  if (cache.v && Date.now() - cache.at < 4000) return cache.v;
  const u = umi();
  const cm = await fetchCandyMachine(u, publicKey(CM));
  const guard = await safeFetchCandyGuard(u, cm.mintAuthority);
  if (!guard) throw new Error('candy guard not found');
  const groups = {};
  for (const g of guard.groups) groups[g.label] = g.guards;
  const sol = opt(groups.sol?.solPayment);
  const pode = opt(groups.pode?.token2022Payment);
  let decimals = 6;
  if (pode) { const m = await u.rpc.getAccount(pode.mint); if (m.exists) decimals = m.data[44]; }
  const v = {
    cm, guard,
    total: Number(cm.data.itemsAvailable), minted: Number(cm.itemsRedeemed),
    start: opt(guard.guards.startDate) ? Number(opt(guard.guards.startDate).date) * 1000 : null,
    limit: opt(guard.guards.mintLimit)?.limit ?? null, limitId: opt(guard.guards.mintLimit)?.id ?? null,
    sol: sol && { lamports: sol.lamports.basisPoints, destination: sol.destination },
    pode: pode && { amount: pode.amount, mint: pode.mint, destinationAta: pode.destinationAta, decimals },
  };
  cache = { at: Date.now(), v };
  return v;
}

// the podes a wallet holds from this collection, read straight from the chain (wallets are slow to show Core NFTs, devnet especially)
const metaCache = new Map();
async function meta(uri) {
  if (metaCache.has(uri)) return metaCache.get(uri);
  try {
    const r = await fetch(uri, { signal: AbortSignal.timeout(4000) });
    const j = await r.json();
    const v = { image: typeof j.image === 'string' && /^https:\/\//.test(j.image) ? j.image : null };
    if (metaCache.size > 2000) metaCache.clear();
    metaCache.set(uri, v); return v;
  } catch { return { image: null }; }
}
async function heldBy(m, wallet) {
  const col = String(m.cm.collectionMint);
  const all = await fetchAssetsByOwner(umi(), publicKey(wallet), { skipDerivePlugins: true });
  const mine = all.filter((a) => a.updateAuthority?.type === 'Collection' && String(a.updateAuthority.address) === col).slice(0, 50);
  const out = await Promise.all(mine.map(async (a) => ({ asset: String(a.publicKey), name: a.name, ...(await meta(a.uri)) })));
  return out.sort((x, y) => (parseInt(x.name.replace(/\D/g, ''), 10) || 0) - (parseInt(y.name.replace(/\D/g, ''), 10) || 0));
}

async function mintedBy(m, wallet) {
  if (m.limitId == null) return 0;
  const pda = findMintCounterPda(umi(), { id: m.limitId, user: publicKey(wallet), candyGuard: m.guard.publicKey, candyMachine: m.cm.publicKey });
  const c = await safeFetchMintCounter(umi(), pda);
  return c ? Number(c.count) : 0;
}

const prices = (m) => ({
  sol: m.sol ? { amount: Number(m.sol.lamports) / 1e9 } : null,
  pode: m.pode ? { amount: Number(m.pode.amount / 10n ** BigInt(m.pode.decimals)), mint: String(m.pode.mint) } : null,
});

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!CM || !B58.test(CM)) return res.status(200).json({ enabled: false });
  const ip = clientIp(req);
  try {
    if (req.method === 'GET') {
      if (!(await rateLimit('mint-get', ip, 120))) return res.status(429).json({ error: 'slow down' });
      const m = await machine();
      const w = String(req.query?.wallet || '');
      return res.status(200).json({
        enabled: true, cluster: CLUSTER, candyMachine: CM, collection: String(m.cm.collectionMint),
        total: m.total, minted: m.minted, start: m.start, limit: m.limit, prices: prices(m),
        mine: B58.test(w) ? await mintedBy(m, w) : null,
        ...(B58.test(w) && req.query?.held === '1' ? { held: await heldBy(m, w).catch(() => null) } : {}),
      });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
    const b = readJson(req);

    if (b.step === 'build') {
      if (!(await rateLimit('mint-build', ip, 20))) return res.status(429).json({ error: 'slow down' });
      const wallet = String(b.wallet || ''), asset = String(b.asset || ''), pay = b.pay;
      if (!B58.test(wallet) || !B58.test(asset) || !['sol', 'pode'].includes(pay)) return res.status(400).json({ error: 'bad request' });
      const m = await machine();
      if (m.minted >= m.total) return res.status(400).json({ error: 'minted out' });
      if (m.start && Date.now() < m.start) return res.status(400).json({ error: 'not open yet' });
      if (m.limit != null && (await mintedBy(m, wallet)) >= m.limit) return res.status(400).json({ error: `you've minted your ${m.limit}` });
      const u = umi();
      const signer = createNoopSigner(publicKey(wallet));
      const mintArgs = {};
      if (m.limitId != null) mintArgs.mintLimit = some({ id: m.limitId });
      if (pay === 'sol') {
        if (!m.sol) return res.status(400).json({ error: 'sol payment is off' });
        mintArgs.solPayment = some({ destination: m.sol.destination });
      } else {
        if (!m.pode) return res.status(400).json({ error: '$pode payment is off' });
        mintArgs.token2022Payment = some({ mint: m.pode.mint, destinationAta: m.pode.destinationAta });
        const src = findAssociatedTokenPda(u, { mint: m.pode.mint, owner: publicKey(wallet), tokenProgramId: publicKey(TOKEN_2022) })[0];
        const acc = await u.rpc.getAccount(src);
        const bal = acc.exists ? new DataView(acc.data.buffer, acc.data.byteOffset).getBigUint64(64, true) : 0n;
        if (bal < m.pode.amount) return res.status(400).json({ error: 'not enough $pode in this wallet' });
      }
      const builder = transactionBuilder()
        .add(setComputeUnitLimit(u, { units: 300_000 }))
        .add(setComputeUnitPrice(u, { microLamports: 50_000 }))
        .add(mintV1(u, {
          candyMachine: m.cm.publicKey, collection: m.cm.collectionMint, asset: createNoopSigner(publicKey(asset)),
          minter: signer, payer: signer, group: some(pay), mintArgs,
        }));
      const tx = await builder.setFeePayer(signer).buildWithLatestBlockhash(u);
      const bytes = u.transactions.serialize(tx);
      // dry run so a doomed mint never reaches the wallet
      const sim = await u.rpc.simulateTransaction(tx, { verifySignatures: false }).catch(() => null);
      if (sim?.err) {
        const logs = (sim.logs || []).join(' ');
        const why = /NotEnoughSOL|insufficient lamports/i.test(logs) ? 'not enough SOL in this wallet'
          : /NotEnoughTokens/i.test(logs) ? 'not enough $pode in this wallet'
            : /AllowedMintLimitReached/i.test(logs) ? 'mint limit reached for this wallet'
              : /MintNotLive/i.test(logs) ? 'not open yet' : /CandyMachineEmpty/i.test(logs) ? 'minted out' : 'the mint would fail right now';
        return res.status(400).json({ error: why });
      }
      return res.status(200).json({ tx: Buffer.from(bytes).toString('base64') });
    }

    if (b.step === 'send') {
      if (!(await rateLimit('mint-send', ip, 20))) return res.status(429).json({ error: 'slow down' });
      let tx;
      try { tx = VersionedTransaction.deserialize(Buffer.from(String(b.tx || ''), 'base64')); } catch { return res.status(400).json({ error: 'bad tx' }); }
      // only relay transactions that call this candy machine
      const keys = tx.message.staticAccountKeys.map(String);
      if (!keys.includes(CM)) return res.status(400).json({ error: 'not a pode mint' });
      const sig = await umi().rpc.sendTransaction(umi().transactions.deserialize(tx.serialize()), { skipPreflight: false });
      return res.status(200).json({ signature: (await import('bs58')).default.encode(sig) });
    }

    if (b.step === 'done') {
      const signature = String(b.signature || ''), asset = String(b.asset || '');
      if (!SIG_RE.test(signature) || !B58.test(asset)) return res.status(400).json({ error: 'bad request' });
      const bs58 = (await import('bs58')).default;
      const [st] = await umi().rpc.getSignatureStatuses([bs58.decode(signature)]);
      if (!st) return res.status(200).json({ pending: true });
      if (st.error) return res.status(200).json({ failed: true, error: 'the mint failed on chain' });
      if (st.commitment === 'processed') return res.status(200).json({ pending: true });
      cache.at = 0;
      const a = await fetchAsset(umi(), publicKey(asset));
      let image = null;
      try { image = (await (await fetch(a.uri)).json()).image || null; } catch { /* metadata gateway slow; the page shows the name */ }
      return res.status(200).json({ ok: true, name: a.name, image, asset, cluster: CLUSTER });
    }
    return res.status(400).json({ error: 'unknown step' });
  } catch (e) {
    console.error('mint', e);
    return res.status(500).json({ error: 'mint service error, try again' });
  }
}
