// The launch engine: talks to /api/launch and the visitor's wallet.
// No UI here; helpdesk.js is the part with pode's attitude.

export const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;

import { chooseWallet } from './wallets.js';

/** the visitor's wallet: phantom, solflare, jupiter, backpack, or any wallet-standard wallet */
export const providerOf = () => chooseWallet();

export async function api(body) {
  const r = await fetch('/api/launch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  let j = {};
  try { j = await r.json(); } catch { /* ignore */ }
  if (!r.ok && r.status !== 202) {
    const e = new Error(j.error || `the launch server said no (${r.status})`);
    e.needsSetup = !!j.needsSetup;
    throw e;
  }
  return { status: r.status, ...j };
}

let cfgP = null;
export function getConfig() {
  cfgP ||= fetch('/api/launch').then((r) => r.json()).catch(() => ({ enabled: false, ready: {} }));
  return cfgP;
}

const b64 = (bytes) => { let s = ''; for (const x of bytes) s += String.fromCharCode(x); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** shrink the picture in the browser so uploads stay small */
export async function imageToDataUrl(file) {
  if (!file) throw new Error('no picture');
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error('picture must be png, jpg, webp or gif');
  if (file.type === 'image/gif' && file.size < 1_500_000) {
    return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(file); });
  }
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 512 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const webp = c.toDataURL('image/webp', 0.9);
  return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/png');
}

async function waitSig(signature, tries = 45) {
  for (let i = 0; i < tries; i++) {
    const j = await api({ step: 'status', signature }).catch(() => ({}));
    if (j.err) throw new Error('that transaction failed on chain');
    if (j.confirmed) return true;
    await sleep(2000);
  }
  throw new Error(`still confirming. check solscan for ${short(signature)} in a minute.`);
}

/**
 * Run a launch. `v` = { name, symbol, description, feeMode, twitter, telegram, website, buyPode }.
 * `step(name, info)` is called as it goes: connect, upload, build, sign, send, confirm, buy, done.
 */
export async function runLaunch(v, file, step = () => {}) {
  const p = await providerOf();
  if (!p) throw new Error('no wallet picked. phantom, solflare, jupiter or backpack all work.');
  if (!p.signTransaction) throw new Error(`${p.name} can't sign transactions here. try phantom, solflare or jupiter.`);
  step('connect');
  const r = await p.connect();
  const wallet = (r?.publicKey || p.publicKey).toString();

  step('upload');
  const image = await imageToDataUrl(file);
  const { uri } = await api({ step: 'meta', ...v, image });

  step('build');
  const { Keypair, VersionedTransaction } = await import('@solana/web3.js');
  const mint = Keypair.generate();
  const built = await api({ step: 'build', ...v, uri, wallet, mint: mint.publicKey.toBase58() });
  const txs = built.txs.map((t) => VersionedTransaction.deserialize(unb64(t)));

  step('sign', { count: txs.length, fees: built.summary.fees });
  const signed = txs.length > 1 && p.signAllTransactions ? await p.signAllTransactions(txs) : [await p.signTransaction(txs[0]), ...(txs[1] ? [await p.signTransaction(txs[1])] : [])];
  signed[0].sign([mint]); // the new coin's mint co-signs the create, after the wallet

  step('send');
  const { signature } = await api({ step: 'send', tx: b64(signed[0].serialize()) });

  step('confirm', { signature });
  let done = null;
  for (let i = 0; i < 45 && !done; i++) {
    const j = await api({ step: 'done', signature, mint: mint.publicKey.toBase58(), feeMode: v.feeMode, wallet, name: v.name, symbol: v.symbol }).catch(() => ({ pending: true }));
    if (j.ok) done = j;
    else if (j.failed || j.error) throw new Error(j.error || 'launch failed on chain');
    else await sleep(2000);
  }
  if (!done) throw new Error(`still confirming. check solscan for ${short(signature)} in a minute.`);
  done.signature = signature;

  if (signed[1]) {
    step('buy');
    try {
      const { signature: s2 } = await api({ step: 'send', tx: b64(signed[1].serialize()) });
      await waitSig(s2);
      done.buySignature = s2;
    } catch (e) {
      done.buyFailed = String(e?.message || e);
    }
  }
  step('done', done);
  return done;
}

/** one-time: create the lookup table pode's launches use. `step(name, info)` reports progress */
export async function runAltSetup(step = () => {}) {
  const p = await providerOf();
  if (!p) throw new Error('no wallet picked');
  step('connect');
  const r = await p.connect();
  const authority = (r?.publicKey || p.publicKey).toString();
  step('build');
  const { VersionedTransaction } = await import('@solana/web3.js');
  const plan = await api({ step: 'alt-build', authority });
  const txs = plan.txs.map((t) => VersionedTransaction.deserialize(unb64(t)));
  for (let i = 0; i < txs.length; i++) {
    step('sign', { i: i + 1, n: txs.length });
    if (!p.signAndSendTransaction) throw new Error('this wallet can\'t send setup transactions. use phantom, solflare or jupiter.');
    const sig = (await p.signAndSendTransaction(txs[i])).signature;
    await waitSig(sig);
  }
  step('done', { table: plan.table, count: plan.count });
  return plan.table;
}
