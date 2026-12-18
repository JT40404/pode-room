// Client side of pode-on-solana: wallet connect + sign-in, feeding,
// verifying pode's signatures, and watching his wallet for on-chain beans.
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import { rand } from './util.js';
import { chooseWallet, currentWallet, signText } from './wallets.js';

export const short = (a) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : '');
const fmt = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: n < 1 ? 4 : 0 });
export const solscanTx = (sig) => `https://solscan.io/tx/${sig}`;
export const solscanAccount = (a) => `https://solscan.io/account/${a}`;

// must match api/_session.js exactly
const signInMessage = (wallet, nonce) =>
  `pode's room wants to know it's you.\n\nsite: www.podechan.com\nwallet: ${wallet}\nnonce: ${nonce}\n\nthis only proves you own this wallet. it costs nothing and moves nothing. only sign this on www.podechan.com.`;
const REPLY_PREFIX = 'pode-signed-reply-v1\n';

async function post(url, body, headers = {}) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `request failed (${r.status})`);
  return j;
}

export class Chain {
  constructor({ ui, agent, room, sound, brain }) {
    Object.assign(this, { ui, agent, room, sound, brain });
    this.state = null;
    this.seen = new Set();
    this.wallet = null;
    this.provider = null;
  }

  get podeAddress() { return this.state?.pode || null; }

  /** true if a signed payload really came from pode's wallet */
  verify(signed) {
    if (!signed?.sig || !signed?.payload || !this.podeAddress || signed.signer !== this.podeAddress) return false;
    try {
      const text = new TextEncoder().encode(REPLY_PREFIX + signed.payload);
      const bytes = new Uint8Array(text.length + 1);
      bytes[0] = 0xff;
      bytes.set(text, 1);
      return nacl.sign.detached.verify(bytes, bs58.decode(signed.sig), bs58.decode(signed.signer));
    } catch {
      return false;
    }
  }

  async init() {
    try {
      this.state = await (await fetch('/api/chain')).json();
    } catch {
      this.state = { enabled: false };
    }
    if (!this.state?.enabled) return false;
    for (const f of this.state.feeds || []) this.seen.add(f.sig);
    for (const l of this.state.ledger || []) this.seen.add(`l:${l.ts}`);
    this.agent.chainLevel = this.state.activity?.level || 'calm';
    this.agent.chainOn = true;
    this.ui.initChain(this, this.state);
    setInterval(() => this.poll(), 20000);
    return true;
  }

  async poll() {
    if (document.visibilityState !== 'visible') return;
    let s;
    try { s = await (await fetch('/api/chain')).json(); } catch { return; }
    if (!s?.enabled) return;
    this.state = s;
    this.agent.chainLevel = s.activity?.level || 'calm';
    for (const f of [...(s.feeds || [])].reverse()) this.handleFeed(f, false);
    for (const l of [...(s.ledger || [])].reverse()) {
      if (this.seen.has(`l:${l.ts}`)) continue;
      this.seen.add(`l:${l.ts}`);
      this.agent.onLedger?.(l);
      this.ui.toast(this.ledgerText(l), l.sig ? solscanTx(l.sig) : null);
    }
    this.ui.renderChain(s);
  }

  ledgerText(l) {
    const sym = this.state?.symbol || 'PODE';
    if (l.type === 'council') return `${l.dryrun ? '[test mode] ' : ''}bean council: "${l.reason}"`;
    if (l.type === 'pause') return 'pode\'s spending is paused for safety';
    if (l.type === 'gov_open') return `council round ${String(l.round).replace(/^r/, '')} is open: ${fmt(l.amount)} ${sym} on the table. holders vote ${l.lp ? 'airdrop, burn, lock or liquidity' : 'airdrop, burn or lock'}.`;
    if (l.type === 'gov_result') return l.winner ? `council round ${String(l.round).replace(/^r/, '')}: ${l.winner} won` : `council round ${String(l.round).replace(/^r/, '')}: nothing happens (${l.why})`;
    if (l.type === 'gov_carry') return `council: ${fmt(Number(l.amountRaw) / 1e6)} ${sym} rolled into the next round`;
    if (l.type === 'beanback') return `${l.dryrun ? '[test mode] ' : ''}council bean back: ${fmt(l.amount)} ${sym} to ${l.wallets} wallets that fed pode`;
    if (l.type === 'bounty_open') return `${l.dryrun ? '[test mode] ' : ''}council bounty: a ${fmt(l.amount)} ${sym} contest is open on /b/`;
    if (l.type === 'bounty_done') return `council bounty closed: ${l.winners} winner${l.winners === 1 ? '' : 's'}`;
    if (l.type === 'mainpool') return `${l.dryrun ? '[test mode] ' : ''}council: ${fmt(l.amount)} ${sym} ${l.pending ? 'going into' : 'added to'} PODE's main pool`;
    if (l.type === 'gov_reset') return `council round ${String(l.round).replace(/^r/, '')}: votes reset for the test. any holder can vote; same closing time`;
    if (l.type === 'gov_option') return `council round ${String(l.round).replace(/^r/, '')}: new on the ballot: ${(l.options || ['liquidity']).join(', ') || 'lock on lean'}`;
    if (l.type === 'lp') return `${l.dryrun ? '[test mode] ' : ''}council liquidity: ${fmt(l.amount)} ${sym} ${l.pending ? 'going into' : 'added to'} a Lean AMM pool`;
    if (l.type === 'lock' && l.venue === 'lean' && l.pending) return `${l.dryrun ? '[test mode] ' : ''}council lock: ${fmt(l.amount)} ${sym} going into a Lean lock until ${l.unlockAt ? new Date(l.unlockAt).toLocaleDateString() : '—'}`;
    if (l.type === 'lock') return `${l.dryrun ? '[test mode] ' : ''}pode locked ${fmt(l.amount)} ${sym}${l.venue === 'lean' ? ' on Lean AMM' : ''} until ${l.unlockAt ? new Date(l.unlockAt).toLocaleDateString() : '—'}`;
    if (l.type === 'airdrop_open') return `${l.dryrun ? '[test mode] ' : ''}airdrop open: ${fmt(l.amount)} ${sym}. check your wallet.`;
    if (l.type === 'airdrop') return `${l.dryrun ? '[test mode] ' : ''}pode airdropped ${fmt(l.amount)} ${sym} to ${short(l.to)} (${l.reason})`;
    const what = l.type === 'burn' ? `pode burned ${fmt(l.amount)} ${sym}` : `pode gave ${fmt(l.amount)} ${sym} back to ${short(l.to)}`;
    return l.dryrun ? `[test mode] ${what}` : what;
  }

  /** the bar under the chat signed a wallet in: show it in the panel too */
  adopt({ wallet, holder }) {
    this.wallet = wallet;
    this.provider = currentWallet();
    this.ui.setWallet(wallet, { holder });
  }

  /** the room disconnected the wallet */
  reset() {
    this.wallet = null;
    this.provider = null;
    this.brain.session = null;
    this.ui.resetWallet?.();
  }

  async connect() {
    const p = await chooseWallet();
    if (!p) return false;
    try {
      const r = await p.connect();
      this.provider = p;
      this.wallet = (r?.publicKey || p.publicKey).toString();
    } catch {
      this.ui.toast('wallet connection cancelled. hit connect to try again.');
      return false;
    }
    this.ui.setWallet(this.wallet, null);
    try {
      await this.signIn();
    } catch (e) {
      this.ui.toast(`connected, but sign-in was skipped (${e.message})`);
    }
    return true;
  }

  async signIn() {
    const nr = await fetch('/api/auth');
    if (!nr.ok) return;
    const { nonce } = await nr.json();
    const { signature, signed } = await signText(this.provider, signInMessage(this.wallet, nonce));
    const j = await post('/api/auth', { wallet: this.wallet, nonce, signature, signed });
    this.brain.session = j.session;
    this.ui.setWallet(this.wallet, j);
    window.dispatchEvent(new CustomEvent('pode:signedin', { detail: { wallet: this.wallet, session: j.session, holder: j.holder, pode: !!j.pode, from: 'panel' } }));
    if (j.pode) this.agent.onKeeper?.(short(this.wallet));
    else this.agent.onWallet(short(this.wallet), j.holder);
  }

  async feed(kind, amount) {
    if (!this.wallet && !(await this.connect())) return;
    if (!this.provider) {
      // signed in on an earlier visit: reconnect to the wallet app before it can send anything
      const p = await chooseWallet();
      if (!p) return;
      try { await p.connect(); } catch { this.ui.toast('wallet connection cancelled. try again.'); return; }
      this.provider = p;
    }
    const sym = kind === 'sol' ? 'SOL' : this.state.symbol;
    this.ui.toast(`preparing a ${fmt(amount)} ${sym} bean…`);
    try {
      const { tx } = await post('/api/feed', { step: 'build', wallet: this.wallet, kind, amount });
      const { Transaction } = await import('@solana/web3.js');
      const t = Transaction.from(Uint8Array.from(atob(tx), (c) => c.charCodeAt(0)));
      if (!this.provider.signAndSendTransaction) throw new Error(`${this.provider.name} can't send transactions from here`);
      const res = await this.provider.signAndSendTransaction(t);
      let sig = res?.signature ?? res;
      if (typeof sig !== 'string') sig = bs58.encode(sig);
      this.ui.toast('bean sent! waiting for solana…', solscanTx(sig));
      for (let i = 0; i < 4; i++) {
        const c = await post('/api/feed', { step: 'confirm', signature: sig });
        if (c.feed) return this.handleFeed(c.feed, true);
        if (c.duplicate || c.feed === null) return;
      }
    } catch (e) {
      const m = String(e.message || e);
      this.ui.toast(/reject|cancel|denied/i.test(m) ? 'feeding cancelled' : `couldn't feed pode: ${m.slice(0, 90)}`);
    }
  }

  handleFeed(f, mine) {
    if (this.seen.has(f.sig)) return;
    this.seen.add(f.sig);
    const sym = f.kind === 'sol' ? 'SOL' : this.state?.symbol || 'PODE';
    const bean = this.room.spawnBean(rand(-1.6, 1.6), rand(-1.2, 1.8), 2.6, { golden: true });
    this.sound.boop();
    this.ui.toast(`${mine ? 'you' : short(f.from)} fed pode ${fmt(f.amount)} ${sym} ♪`, solscanTx(f.sig));
    this.agent.onChainFeed(f, bean, mine);
    for (const a of f.actions || []) {
      this.seen.add(`l:${a.ts}`);
      this.ui.toast(this.ledgerText(a), a.sig ? solscanTx(a.sig) : null);
    }
  }
}
