// Every Solana wallet in one place: Phantom, Solflare, Jupiter, Backpack and anything else
// that registers through the Wallet Standard. The rest of the room talks to `chooseWallet()`
// and gets back one adapter with the same shape whichever wallet the visitor picked:
//   name, icon, publicKey, connect(), signMessage(bytes), signText(text),
//   signTransaction(tx), signAllTransactions(txs), signAndSendTransaction(tx)
import { getWallets } from '@wallet-standard/app';
import bs58 from 'bs58';

const CHAIN = 'solana:mainnet';
const PICK_KEY = 'pode:walletName';
let selected = null;

const enc = (s) => encodeURIComponent(s);
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => x === b[i]);
const isVersioned = (tx) => tx && 'version' in tx;
const mobile = () => /android|iphone|ipad|ipod/i.test(navigator.userAgent);

/* ------------------------------------------------------------ old-style injected providers */
// phantom, solflare and backpack still inject their own objects; those paths are well-worn, so use them first

function legacy(name, p) {
  if (!p) return null;
  return {
    name,
    icon: null, // filled from the wallet's own wallet-standard icon when it has one
    get publicKey() { return p.publicKey || null; },
    async connect() {
      const r = await p.connect();
      return { publicKey: r?.publicKey || p.publicKey };
    },
    async signMessage(bytes) {
      const r = await p.signMessage(bytes, 'utf8');
      return { signature: r?.signature || r, signed: null };
    },
    disconnect: async () => { try { await p.disconnect?.(); } catch { /* already gone */ } },
    signTransaction: (tx) => p.signTransaction(tx),
    signAllTransactions: p.signAllTransactions ? (txs) => p.signAllTransactions(txs) : null,
    signAndSendTransaction: p.signAndSendTransaction
      ? async (tx) => {
        const r = await p.signAndSendTransaction(tx);
        let s = r?.signature ?? r;
        if (typeof s !== 'string') s = bs58.encode(s);
        return { signature: s };
      }
      : null,
  };
}

function legacyWallets() {
  const w = window;
  return [
    w.phantom?.solana?.isPhantom && legacy('Phantom', w.phantom.solana),
    w.solflare?.isSolflare && legacy('Solflare', w.solflare),
    // backpack's solana provider is window.backpack.solana (older builds put it on window.backpack)
    w.backpack?.solana ? legacy('Backpack', w.backpack.solana) : w.backpack?.isBackpack && legacy('Backpack', w.backpack),
  ].filter(Boolean);
}

/** solflare without the extension: solflare's own sdk opens its web wallet (or the app on a phone) */
let solflareSdk = null;
const loadSolflare = () => (solflareSdk ||= import('@solflare-wallet/sdk').then((m) => m.default || m.Solflare));
function solflareWeb() {
  let inner = null;
  const need = () => { if (!inner) throw new Error('connect solflare first'); return inner; };
  return {
    name: 'Solflare',
    web: true,
    icon: null,
    get publicKey() { return inner?.publicKey || null; },
    async connect() {
      const Solflare = await loadSolflare();
      const sf = new Solflare({ network: 'mainnet-beta' });
      await sf.connect();
      if (!sf.publicKey) throw new Error('solflare connection cancelled');
      inner = legacy('Solflare', sf);
      return { publicKey: sf.publicKey };
    },
    disconnect: async () => { try { await inner?.disconnect?.(); } catch { /* ignore */ } inner = null; },
    signMessage: (b) => need().signMessage(b),
    signTransaction: (tx) => need().signTransaction(tx),
    signAllTransactions: (txs) => need().signAllTransactions(txs),
    signAndSendTransaction: (tx) => need().signAndSendTransaction(tx),
  };
}

/* ------------------------------------------------------------ wallet standard (jupiter and the rest) */

function standard(wallet) {
  const f = wallet.features;
  let account = null;
  const pk = () => (account ? { toString: () => account.address, toBase58: () => account.address } : null);
  const ser = (tx) => (isVersioned(tx) ? tx.serialize() : tx.serialize({ requireAllSignatures: false, verifySignatures: false }));
  async function back(bytes, like) {
    const { Transaction, VersionedTransaction } = await import('@solana/web3.js');
    return isVersioned(like) ? VersionedTransaction.deserialize(bytes) : Transaction.from(bytes);
  }
  const signOne = async (tx) => {
    const [out] = await f['solana:signTransaction'].signTransaction({ account, transaction: ser(tx), chain: CHAIN });
    return back(out.signedTransaction, tx);
  };
  return {
    name: wallet.name,
    icon: wallet.icon,
    get publicKey() { return pk(); },
    async connect() {
      const r = await f['standard:connect'].connect();
      account = (r?.accounts || wallet.accounts).find((a) => a.chains?.some((c) => c.startsWith('solana:'))) || (r?.accounts || wallet.accounts)[0];
      if (!account) throw new Error(`${wallet.name} didn't share an account`);
      return { publicKey: pk() };
    },
    async disconnect() {
      try { await f['standard:disconnect']?.disconnect(); } catch { /* ignore */ }
      account = null;
    },
    async signMessage(bytes) {
      if (!f['solana:signMessage']) throw new Error(`${wallet.name} can't sign messages`);
      const [out] = await f['solana:signMessage'].signMessage({ account, message: bytes });
      // some wallets sign an off-chain message envelope instead of the raw bytes; pass those along
      return { signature: out.signature, signed: same(out.signedMessage, bytes) ? null : out.signedMessage };
    },
    signTransaction: f['solana:signTransaction'] ? signOne : null,
    signAllTransactions: f['solana:signTransaction']
      ? async (txs) => {
        const outs = await f['solana:signTransaction'].signTransaction(...txs.map((tx) => ({ account, transaction: ser(tx), chain: CHAIN })));
        return Promise.all(outs.map((o, i) => back(o.signedTransaction, txs[i])));
      }
      : null,
    signAndSendTransaction: f['solana:signAndSendTransaction']
      ? async (tx) => {
        const [out] = await f['solana:signAndSendTransaction'].signAndSendTransaction({ account, transaction: ser(tx), chain: CHAIN });
        return { signature: bs58.encode(out.signature) };
      }
      : null,
  };
}

function standardWallets() {
  try {
    return getWallets().get().filter((w) => w.chains?.some((c) => c.startsWith('solana:')) && w.features?.['standard:connect']
      && (w.features['solana:signMessage'] || w.features['solana:signTransaction']));
  } catch {
    return [];
  }
}

/** every wallet the browser has, deduped by name (old-style first) */
export function detectWallets() {
  const out = legacyWallets();
  const names = new Set(out.map((w) => w.name.toLowerCase()));
  for (const w of standardWallets()) {
    const n = w.name.toLowerCase();
    const twin = out.find((x) => { const m = x.name.toLowerCase(); return n.includes(m) || m.includes(n); });
    if (twin) { twin.icon ||= w.icon; continue; }
    names.add(n);
    out.push(standard(w));
  }
  // solflare is always on the list: the extension if it's there, otherwise its web wallet
  if (!out.some((w) => /solflare/i.test(w.name))) out.push(solflareWeb());
  return out;
}

/** after a cancel or an error, forget the pick so the next click shows the picker again */
function guard(w) {
  if (w.guarded) return w;
  const g = Object.create(w);
  const wrap = (fn) => async (...a) => {
    g.pending = true;
    try { return await fn(...a); } catch (e) { forgetWallet(); throw e; } finally { g.pending = false; }
  };
  return Object.assign(g, { guarded: true, pending: false, connect: wrap(w.connect.bind(w)), signMessage: wrap(w.signMessage.bind(w)) });
}

/* ------------------------------------------------------------ helpers the room uses */

/** sign plain text; returns { signature (base58), signed (base64, only when the wallet wrapped it) } */
export async function signText(wallet, text) {
  const r = await wallet.signMessage(new TextEncoder().encode(text));
  return { signature: bs58.encode(r.signature), signed: r.signed ? b64(r.signed) : undefined };
}

export const currentWallet = () => selected;

/** disconnect for real: tell the wallet app, and forget which one was picked */
export async function disconnectWallet() {
  const w = selected;
  forgetWallet();
  await w?.disconnect?.();
}
export function forgetWallet() {
  selected = null;
  try { localStorage.removeItem(PICK_KEY); } catch { /* ignore */ }
}

/**
 * The wallet to use. Reuses this visit's pick; otherwise picks the only one installed or the
 * one picked last time, else asks. Resolves to null if the visitor closes the picker.
 */
export async function chooseWallet({ ask = false } = {}) {
  // a wallet window still waiting from an earlier click: start over with the picker
  const stuck = !!selected?.pending;
  if (stuck) forgetWallet();
  if (selected && !ask) return selected;
  // wallet-standard wallets can register a beat after the page loads
  let list = detectWallets();
  if (!list.length) { await new Promise((r) => setTimeout(r, 400)); list = detectWallets(); }
  let last = null;
  try { last = localStorage.getItem(PICK_KEY); } catch { /* ignore */ }
  if (!ask && !stuck) {
    const prior = last && list.find((w) => w.name === last);
    if (prior) return (selected = guard(prior));
  }
  if (list.some((w) => w.web)) loadSolflare().catch(() => {}); // warm it up so its window opens right after the click
  const pick = await picker(list);
  if (pick) {
    selected = guard(pick);
    try { localStorage.setItem(PICK_KEY, pick.name); } catch { /* ignore */ }
  }
  return selected && pick ? selected : null;
}

/* ------------------------------------------------------------ the picker */

/** what connecting does, shown before anyone picks a wallet */
export function safetyNote() {
  return el('div', { className: 'wl-safe' },
    el('b', { textContent: 'what connecting does' }),
    el('ul', {},
      el('li', { textContent: 'your wallet signs a short text message to prove the wallet is yours. that\'s it.' }),
      el('li', { textContent: 'it is not a transaction. it costs nothing, approves nothing and can\'t move your tokens.' }),
      el('li', { textContent: 'the message starts with "pode\'s room wants to know it\'s you." if your wallet shows a transaction or asks to approve spending instead, reject it.' }),
      el('li', { textContent: 'nobody here will ever ask for your secret phrase or private key.' })),
    el('p', { className: 'wl-dim', textContent: 'you don\'t need to connect to vote: council votes are sent from your own wallet app. checking and claiming airdrops just needs your address pasted.' }));
}

function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  for (const k of kids) if (k != null) e.append(k);
  return e;
}

let closeOpenPicker = null;
/** the wallets pode's room names everywhere. missing ones still show, with a way to get them */
const KNOWN = [
  { name: 'Phantom', re: /phantom/i, get: 'https://phantom.com/download', open: (u) => `https://phantom.app/ul/browse/${enc(u)}?ref=${enc(location.origin)}` },
  { name: 'Solflare', re: /solflare/i, get: 'https://solflare.com/download', open: (u) => `https://solflare.com/ul/v1/browse/${enc(u)}?ref=${enc(location.origin)}` },
  { name: 'Jupiter', re: /jupiter/i, get: 'https://chromewebstore.google.com/detail/jupiter-wallet/iledlaeogohbilgbfhmbgkgmpplbfboh', open: null },
  { name: 'Backpack', re: /backpack/i, get: 'https://backpack.app', open: (u) => `https://backpack.app/ul/browse/${enc(u)}?ref=${enc(location.origin)}` },
  { name: 'MetaMask', re: /metamask/i, get: 'https://metamask.io/download/', open: (u) => `https://metamask.app.link/dapp/${u.replace(/^https?:\/\//, '')}` },
];

function picker(list) {
  closeOpenPicker?.(null);
  return new Promise((resolve) => {
    document.getElementById('wallets')?.remove();
    const done = (v) => { closeOpenPicker = null; wrap.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    closeOpenPicker = done;
    const onKey = (e) => { if (e.key === 'Escape') done(null); };
    const here = location.href;
    const phone = mobile();
    const card = el('div', { className: 'pd-card wl-card', role: 'dialog' },
      el('button', { className: 'wl-close', type: 'button', ariaLabel: 'close', textContent: '×', onclick: () => done(null) }),
      el('h2', { textContent: 'pick a wallet' }),
      safetyNote());

    // installed (and solflare's web wallet): one click to connect
    const ul = el('div', { className: 'wl-list' });
    for (const w of list) {
      const b = el('button', { type: 'button', className: 'wl-item', onclick: () => done(w) });
      if (w.icon) b.append(el('img', { src: w.icon, alt: '', width: 28, height: 28, onerror() { this.remove(); } }));
      b.append(el('span', { textContent: w.web ? 'Solflare (web wallet)' : w.name }));
      ul.append(b);
    }
    card.append(ul);

    // the rest of the named wallets, not installed here
    const missing = KNOWN.filter((k) => !list.some((w) => !w.web && k.re.test(w.name)) && !(k.name === 'Solflare' && list.some((w) => w.web)));
    if (missing.length) {
      card.append(el('p', { className: 'wl-sub', textContent: phone ? 'not on this browser? open this page in your wallet app:' : 'not installed in this browser:' }));
      const ml = el('div', { className: 'wl-list' });
      for (const k of missing) {
        if (phone && k.open) ml.append(el('a', { className: 'wl-item wl-get', href: k.open(here), textContent: `open in ${k.name}` }));
        else if (phone) ml.append(el('p', { className: 'pd-small wl-hint', textContent: `${k.name}: open the app's browser and go to ${location.host}${location.pathname}` }));
        else ml.append(el('a', { className: 'wl-item wl-get', href: k.get, target: '_blank', rel: 'noopener' }, el('span', { textContent: k.name }), el('span', { className: 'wl-tag', textContent: 'get it ↗' })));
      }
      card.append(ml);
      if (!phone) card.append(el('p', { className: 'pd-small wl-hint', textContent: 'installed one just now? reload the page and it shows up above.' }));
    }
    const wrap = el('div', { id: 'wallets', onclick: (e) => { if (e.target === wrap) done(null); } }, card);
    document.body.append(wrap);
    document.addEventListener('keydown', onKey);
    card.querySelector('.wl-item')?.focus();
  });
}
