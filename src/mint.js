// the pode mint page: reads the candy machine through /api/mint, the visitor's wallet signs, /api/mint sends.
import { chooseWallet } from './wallets.js';

const $ = (id) => document.getElementById(id);
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmt = (n) => Number(n).toLocaleString('en-US');
let cfg = null, wallet = null, busy = false;

// rotating sample podes, in a fresh random order every visit; images load one ahead so the page stays light
(function gallery() {
  const g = $('gallery');
  const order = [...Array(40)].map((_, i) => i + 1);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const imgs = order.map(() => Object.assign(document.createElement('img'), { alt: '' }));
  const load = (k) => { if (!imgs[k].src) imgs[k].src = `/mint/samples/s${order[k]}.webp`; };
  imgs.forEach((i) => g.append(i));
  let k = 0; load(0); load(1); imgs[0].classList.add('on');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  setInterval(() => { imgs[k].classList.remove('on'); k = (k + 1) % imgs.length; load(k); load((k + 1) % imgs.length); imgs[k].classList.add('on'); }, 5000);
})();

async function api(body) {
  const r = await fetch('/api/mint', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || `error ${r.status}`);
  return j;
}

function say(text, err = false) { const s = $('status'); s.textContent = text; s.className = 'mt-status' + (err ? ' err' : ''); }

function paint() {
  if (!cfg) return;
  if (!cfg.enabled) {
    $('when').textContent = 'devnet test mint concluded. the real mint isn\'t open yet. check back soon.';
    $('paySol').hidden = $('payPode').hidden = true;
    $('showMine').hidden = true;
    document.querySelector('.mt-count').hidden = document.querySelector('.mt-bar').hidden = true; // no "– / 777" while it's closed
    return;
  }
  document.querySelector('.mt-count').hidden = document.querySelector('.mt-bar').hidden = false;
  $('showMine').hidden = false;
  $('cluster').hidden = cfg.cluster !== 'devnet';
  $('minted').textContent = fmt(cfg.minted); $('total').textContent = fmt(cfg.total);
  $('bar').style.width = `${(100 * cfg.minted) / cfg.total}%`;
  const sold = cfg.minted >= cfg.total;
  const wait = cfg.start && Date.now() < cfg.start;
  if (sold) $('when').textContent = 'minted out. thank you.';
  else if (wait) {
    const s = Math.max(0, Math.round((cfg.start - Date.now()) / 1000));
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    $('when').textContent = `opens in ${d ? d + 'd ' : ''}${h}h ${m}m ${s % 60}s · ${new Date(cfg.start).toLocaleString()}`;
  } else $('when').textContent = 'minting is open';
  const sol = cfg.prices?.sol, pode = cfg.prices?.pode;
  $('paySol').hidden = !sol; $('payPode').hidden = !pode;
  if (sol) $('paySol').textContent = `mint for ${sol.amount} SOL`;
  if (pode) $('payPode').textContent = `mint for ${fmt(pode.amount)} $pode`;
  const full = cfg.limit != null && cfg.mine != null && cfg.mine >= cfg.limit;
  $('paySol').disabled = $('payPode').disabled = busy || sold || wait || full;
  $('limit').textContent = cfg.limit != null ? `up to ${cfg.limit} per wallet.` : '';
  $('mine').textContent = cfg.mine != null ? `this wallet has minted ${cfg.mine}${cfg.limit != null ? ' of ' + cfg.limit : ''}.` : '';
}

async function refresh() {
  try {
    const q = wallet ? `?wallet=${wallet}` : '';
    cfg = await (await fetch('/api/mint' + q)).json();
  } catch { /* keep the last numbers */ }
  paint();
}

async function mint(pay) {
  if (busy) return;
  busy = true; paint(); $('result').hidden = true;
  try {
    const p = await chooseWallet();
    if (!p) throw new Error('no wallet picked. phantom, solflare, jupiter or backpack all work.');
    if (!p.signTransaction) throw new Error(`${p.name} can't sign transactions here. try phantom, solflare or jupiter.`);
    say('connecting your wallet…');
    const r = await p.connect();
    wallet = (r?.publicKey || p.publicKey).toString();
    await refresh();

    say('preparing your mint…');
    const { Keypair, VersionedTransaction } = await import('@solana/web3.js');
    const asset = Keypair.generate(); // the new pode's address; it co-signs its own creation
    const built = await api({ step: 'build', wallet, pay, asset: asset.publicKey.toBase58() });
    const tx = VersionedTransaction.deserialize(unb64(built.tx));

    say('approve the mint in your wallet…');
    const signed = await p.signTransaction(tx);
    signed.sign([asset]);

    say('minting…');
    const { signature } = await api({ step: 'send', tx: b64(signed.serialize()) });
    let done = null;
    for (let i = 0; i < 45 && !done; i++) {
      await sleep(2000);
      const j = await api({ step: 'done', signature, asset: asset.publicKey.toBase58() }).catch(() => ({ pending: true }));
      if (j.ok) done = j; else if (j.failed) throw new Error(j.error || 'the mint failed on chain');
    }
    if (!done) throw new Error('still confirming. check your wallet in a minute.');
    say(`you got ${done.name}!`);
    const res = $('result');
    res.replaceChildren();
    if (done.image) res.append(Object.assign(document.createElement('img'), { src: done.image, alt: done.name }));
    const link = Object.assign(document.createElement('a'), {
      href: `https://explorer.solana.com/address/${done.asset}${done.cluster === 'devnet' ? '?cluster=devnet' : ''}`,
      target: '_blank', rel: 'noopener', textContent: `see ${done.name} on solana explorer`,
    });
    res.append(link); res.hidden = false;
  } catch (e) {
    const msg = String(e?.message || e);
    say(/reject|cancel|denied|declin/i.test(msg) ? 'you cancelled the mint. nothing was charged.' : msg, true);
  } finally {
    busy = false;
    await refresh();
  }
}

// the podes this wallet holds, read from the chain by /api/mint (wallet apps can be slow to show them)
async function showHeld() {
  const box = $('held');
  try {
    if (!wallet) {
      const p = await chooseWallet();
      if (!p) return;
      const r = await p.connect();
      wallet = (r?.publicKey || p.publicKey).toString();
    }
    box.hidden = false; box.textContent = 'looking…';
    const j = await (await fetch(`/api/mint?wallet=${wallet}&held=1`)).json();
    box.replaceChildren();
    if (!j.held) { box.textContent = 'couldn\'t read your wallet right now. try again in a moment.'; return; }
    if (!j.held.length) { box.textContent = 'no podes in this wallet yet.'; return; }
    const h = document.createElement('p'); h.className = 'mt-small'; h.textContent = `this wallet holds ${j.held.length} pode${j.held.length > 1 ? 's' : ''}:`;
    const grid = document.createElement('div'); grid.className = 'mt-held-grid';
    for (const a of j.held) {
      const link = Object.assign(document.createElement('a'), {
        href: `https://explorer.solana.com/address/${a.asset}${j.cluster === 'devnet' ? '?cluster=devnet' : ''}`, target: '_blank', rel: 'noopener', title: a.name,
      });
      if (a.image) link.append(Object.assign(document.createElement('img'), { src: a.image, alt: a.name, loading: 'lazy' }));
      link.append(Object.assign(document.createElement('span'), { textContent: a.name }));
      grid.append(link);
    }
    box.append(h, grid);
  } catch (e) {
    box.hidden = false;
    box.textContent = /reject|cancel|denied|declin/i.test(String(e?.message || e)) ? 'you cancelled. nothing happened.' : 'couldn\'t read your wallet right now.';
  }
}

$('showMine').addEventListener('click', showHeld);
$('paySol').addEventListener('click', () => mint('sol'));
$('payPode').addEventListener('click', () => mint('pode'));
refresh();
setInterval(paint, 1000);
setInterval(refresh, 15000);
