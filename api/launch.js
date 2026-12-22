// Launch a pump.fun coin paired to pode.
// GET                          -> { enabled, pair, podeWallet, modes, maxBuyPode }
// POST { step:'meta', ... }    -> { uri }                 (image + details to pump.fun's ipfs)
// POST { step:'build', ... }   -> { tx, summary }         (unsigned v0 tx, already dry-run on chain)
// POST { step:'send', tx }     -> { signature }           (fully signed tx relayed to solana)
// POST { step:'done', ... }    -> { ok, url }             (checks the coin on chain, records it)
import { PublicKey, VersionedTransaction } from '@solana/web3.js';
import { WALLETS_OFF } from './_solana.js';
import { rateLimit, clientIp, readJson, hasRedis, pipeline, redis } from './_lib.js';
import {
  launchEnabled, cleanLaunch, cleanUri, uploadMetadata, buildLaunch, simulate, explainFailure,
  verifyLaunch, connection, PODE_WALLET, PODE_MINT, FEE_MODES, PUMP_PROGRAM_ID,
  altConfigured, NeedsSetupError, buildAltSetup, staticLaunchAccounts,
} from './_launch.js';

const isPreview = process.env.VERCEL_ENV === 'preview';
const pk = (v) => { try { return new PublicKey(String(v)); } catch { return null; } };
const SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;

// preview deployments only: pick a real pode holder so a dry run can be tested without anyone's wallet
async function probeWallet() {
  const conn = connection();
  const big = await conn.getTokenLargestAccounts(PODE_MINT);
  for (const a of big.value.slice(0, 15)) {
    const info = await conn.getParsedAccountInfo(a.address);
    const owner = info.value?.data?.parsed?.info?.owner;
    if (!owner || !PublicKey.isOnCurve(new PublicKey(owner).toBytes())) continue;
    if ((await conn.getBalance(new PublicKey(owner))) > 0.1e9) return owner;
  }
  throw new Error('no funded pode holder found for the probe');
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const ip = clientIp(req);
  if (req.method === 'GET') {
    return res.status(200).json({
      enabled: launchEnabled(), pair: PODE_MINT.toBase58(), podeWallet: WALLETS_OFF ? null : PODE_WALLET.toBase58(),
      modes: FEE_MODES, maxBuyPode: Number(process.env.PODE_LAUNCH_MAX_BUY || 50_000_000),
      // without the lookup table only 100% pode / 100% holders launches with no first buy fit in a transaction
      ready: { split: altConfigured(), firstBuy: altConfigured() },
    });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST' });
  if (!launchEnabled()) return res.status(503).json({ error: 'launching is switched off right now' });
  const b = readJson(req);

  try {
    if (b.step === 'meta') {
      if (!(await rateLimit('launch-meta', ip, 6, 600))) return res.status(429).json({ error: 'too many uploads. give it a few minutes.' });
      const c = cleanLaunch(b);
      if (!c.ok) return res.status(400).json({ error: c.errors.join(' · ') });
      const uri = await uploadMetadata(c.value, b.image);
      return res.status(200).json({ uri });
    }

    if (b.step === 'build') {
      if (!(await rateLimit('launch-build', ip, 20, 600))) return res.status(429).json({ error: 'slow down a little.' });
      const c = cleanLaunch(b);
      if (!c.ok) return res.status(400).json({ error: c.errors.join(' · ') });
      const uri = cleanUri(b.uri);
      if (!uri) return res.status(400).json({ error: 'missing metadata, upload the image again' });
      let wallet = String(b.wallet || '');
      const probing = isPreview && wallet === 'probe';
      if (probing) wallet = await probeWallet();
      if (!pk(wallet) || !pk(b.mint)) return res.status(400).json({ error: 'bad wallet or mint address' });

      let built = await buildLaunch({ wallet, mint: b.mint, uri, meta: c.value });
      let sim = await simulate(built.txs[0]);
      if (!sim.ok && c.value.feeMode === 'split' && /shareholder|Mismatch|0x17/i.test(`${sim.err} ${sim.logs.join(' ')}`)) {
        const alt = await buildLaunch({ wallet, mint: b.mint, uri, meta: c.value, firstShares: 'none' });
        const altSim = await simulate(alt.txs[0]);
        if (altSim.ok || probing) { built = alt; sim = altSim; }
      }
      const summary = {
        pair: 'pode', feeMode: built.feeMode, creator: built.creator, tokensOut: built.tokensOut,
        fees: { pode: 'all creator fees go to pode', split: '50% pode / 50% you, locked forever', holders: 'all creator fees go to holders' }[built.feeMode],
      };
      if (probing) return res.status(200).json({ probe: wallet, sim, summary });
      if (!sim.ok) {
        console.error('launch sim failed', sim.err, sim.logs.join(' | '));
        return res.status(422).json({ error: explainFailure(sim), detail: sim.err });
      }
      return res.status(200).json({ txs: built.txs.map((t) => Buffer.from(t.serialize()).toString('base64')), summary, units: sim.units });
    }

    if (b.step === 'status') {
      if (!(await rateLimit('launch-status', ip, 120, 600))) return res.status(429).json({ error: 'slow down a little.' });
      if (!SIG_RE.test(String(b.signature || ''))) return res.status(400).json({ error: 'bad signature' });
      const st = await connection().getSignatureStatus(String(b.signature || ''), { searchTransactionHistory: true });
      const s = st.value;
      return res.status(200).json({ err: s?.err ? JSON.stringify(s.err) : null, confirmed: !!s && !s.err && ['confirmed', 'finalized'].includes(s.confirmationStatus) });
    }

    if (b.step === 'alt-plan') {
      if (!(await rateLimit('launch-alt', ip, 4, 600))) return res.status(429).json({ error: 'slow down a little.' });
      return res.status(200).json({ addresses: await staticLaunchAccounts() });
    }

    if (b.step === 'alt-build') {
      if (!(await rateLimit('launch-alt', ip, 4, 600))) return res.status(429).json({ error: 'slow down a little.' });
      if (!pk(b.authority)) return res.status(400).json({ error: 'bad wallet' });
      const r = await buildAltSetup({ authority: b.authority });
      return res.status(200).json({ table: r.table, count: r.count, txs: r.txs.map((t) => Buffer.from(t.serialize()).toString('base64')) });
    }

    if (b.step === 'send') {
      if (!(await rateLimit('launch-send', ip, 6, 600))) return res.status(429).json({ error: 'slow down a little.' });
      let tx;
      try { tx = VersionedTransaction.deserialize(Buffer.from(String(b.tx || ''), 'base64')); } catch { return res.status(400).json({ error: 'bad transaction' }); }
      // only relay pump.fun launches, not arbitrary transactions
      const keys = tx.message.staticAccountKeys;
      const touchesPump = tx.message.compiledInstructions.some((ix) => keys[ix.programIdIndex]?.equals(PUMP_PROGRAM_ID));
      if (!touchesPump || tx.signatures.some((s) => s.every((x) => x === 0))) return res.status(400).json({ error: 'not a fully signed launch' });
      const signature = await connection().sendRawTransaction(tx.serialize(), { skipPreflight: false, maxRetries: 5 });
      return res.status(200).json({ signature });
    }

    if (b.step === 'done') {
      if (!(await rateLimit('launch-done', ip, 30, 600))) return res.status(429).json({ error: 'slow down a little.' });
      const mint = pk(b.mint);
      if (!mint || !FEE_MODES.includes(b.feeMode) || !SIG_RE.test(String(b.signature || ''))) return res.status(400).json({ error: 'bad request' });
      const st = await connection().getSignatureStatus(String(b.signature || ''), { searchTransactionHistory: true });
      const s = st.value;
      if (s?.err) return res.status(200).json({ ok: false, failed: true, error: 'the launch transaction failed on chain. nothing was created.' });
      if (!s || !['confirmed', 'finalized'].includes(s.confirmationStatus)) return res.status(202).json({ ok: false, pending: true });
      const v = await verifyLaunch({ mint, feeMode: b.feeMode, launcher: String(b.wallet || '') });
      if (!v.ok) return res.status(200).json({ ok: false, error: `launched, but the check failed: ${v.why}` });
      const rec = { mint: mint.toBase58(), name: String(b.name || '').replace(/[\u0000-\u001f\u007f<>]/g, '').slice(0, 32), symbol: String(b.symbol || '').replace(/[\u0000-\u001f\u007f<>]/g, '').slice(0, 10), feeMode: b.feeMode, at: Date.now() };
      if (hasRedis) {
        const fresh = await redis(['SET', `pode:launched:${rec.mint}`, '1', 'NX', 'EX', 86400 * 30]);
        if (fresh === 'OK') await pipeline([['LPUSH', 'pode:launches', JSON.stringify(rec)], ['LTRIM', 'pode:launches', 0, 199]]);
      }
      return res.status(200).json({ ok: true, url: `https://pump.fun/coin/${rec.mint}`, ...rec });
    }

    return res.status(400).json({ error: 'unknown step' });
  } catch (e) {
    if (e instanceof NeedsSetupError) return res.status(409).json({ error: e.message, needsSetup: true });
    console.error('launch', b.step, e);
    const m = String(e?.message || e);
    return res.status(502).json({ error: /metadata|image/i.test(m) ? m.slice(0, 160) : 'pode couldn\'t reach pump.fun or solana. try again in a minute.' });
  }
}
