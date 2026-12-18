// Who's visiting: a random browser id (always), plus optionally a wallet,
// either verified (connect + sign a free message) or just pasted (unverified).
import { safeStorage } from './util.js';
import { chooseWallet, currentWallet, forgetWallet, disconnectWallet, signText } from './wallets.js';

const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;
// must match api/_session.js exactly
const signInMessage = (wallet, nonce) =>
  `pode's room wants to know it's you.\n\nsite: www.podechan.com\nwallet: ${wallet}\nnonce: ${nonce}\n\nthis only proves you own this wallet. it costs nothing and moves nothing. only sign this on www.podechan.com.`;

export function visitorId() {
  let id = safeStorage('pode:visitor');
  if (!id || !/^[a-z0-9-]{8,64}$/i.test(id)) {
    id = (crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);
    safeStorage('pode:visitor', id);
  }
  return id;
}

export class Identity {
  constructor({ brain, ui, agent }) {
    Object.assign(this, { brain, ui, agent });
    this.$ = (s) => document.querySelector(s);
    brain.visitor = visitorId();
    // restore a verified session (12h) or a pasted wallet
    try {
      const s = JSON.parse(safeStorage('pode:session') || 'null');
      if (s?.token && s.exp > Date.now()) {
        this.wallet = s.wallet;
        this.verified = true;
        this.isPode = !!s.pode;
        brain.session = s.token;
      }
    } catch { /* ignore */ }
    if (!this.verified) {
      const p = safeStorage('pode:pasted');
      if (p && B58.test(p)) { this.wallet = p; brain.pastedWallet = p; }
    }
    this.$('#id-connect').addEventListener('click', () => this.connect());
    this.$('#id-paste').addEventListener('click', () => this.togglePaste(true));
    this.$('#id-safe')?.addEventListener('click', () => window.podeFaq?.open('wallet'));
    this.$('#id-paste-form').addEventListener('submit', (e) => { e.preventDefault(); this.paste(this.$('#id-paste-input').value); });
    this.$('#id-cancel').addEventListener('click', () => this.togglePaste(false));
    this.$('#id-clear').addEventListener('click', () => this.clear());
    this.render();
  }

  render() {
    const st = this.$('#id-status');
    const has = !!this.wallet;
    st.textContent = has
      ? this.verified && this.isPode
        ? `pode knows you as his keeper (${short(this.wallet)}) ✓`
        : `pode knows you as ${short(this.wallet)}${this.verified ? ' ✓' : ' (pasted, unverified)'}`
      : 'pode remembers you by this browser';
    st.title = 'pode remembers conversations. say "forget me" anytime.';
    this.$('#id-connect').hidden = this.verified;
    if (this.$('#id-safe')) this.$('#id-safe').hidden = this.verified;
    this.$('#id-paste').hidden = has;
    this.$('#id-clear').hidden = !has;
    this.$('#id-clear').textContent = this.verified ? 'disconnect' : 'clear';
    this.$('#id-clear').title = this.verified ? 'disconnect your wallet from pode\'s room' : 'forget this pasted address';
  }

  togglePaste(on) {
    this.$('#id-paste-form').hidden = !on;
    this.$('#id-buttons').hidden = on;
    this.$('#idbar').classList.toggle('pasting', on);
    if (on) this.$('#id-paste-input').focus();
  }

  paste(raw) {
    const w = String(raw || '').trim();
    if (!B58.test(w)) {
      this.ui.toast('that doesn\'t look like a solana wallet address');
      return;
    }
    this.wallet = w;
    this.verified = false;
    this.brain.pastedWallet = w;
    this.brain.session = null;
    safeStorage('pode:pasted', w);
    this.togglePaste(false);
    this.render();
    const podeW = window.pode?.chain?.state?.pode;
    if (podeW && w === podeW) this.agent.onPodePasted?.();
    else this.agent.onIdentity('pasted', short(w));
  }

  /** the panel signed a wallet in: remember it here too (same session) */
  adopt({ wallet, session, pode }) {
    this.wallet = wallet;
    this.verified = true;
    this.isPode = !!pode;
    this.brain.session = session;
    this.brain.pastedWallet = null;
    safeStorage('pode:session', JSON.stringify({ token: session, wallet, pode: this.isPode, exp: Date.now() + 11.5 * 3600 * 1000 }));
    try { localStorage.removeItem('pode:pasted'); } catch { /* ignore */ }
    this.render();
  }

  /** disconnect (connected wallet) or clear (pasted address): the room forgets the wallet */
  clear() {
    const was = this.verified ? 'connected' : this.wallet ? 'pasted' : null;
    if (this.verified) disconnectWallet().catch(() => {});
    window.dispatchEvent(new CustomEvent('pode:disconnect'));
    if (was) this.agent?.onDisconnect?.(was);
    this.wallet = null;
    this.verified = false;
    this.isPode = false;
    this.brain.pastedWallet = null;
    this.brain.session = null;
    try { localStorage.removeItem('pode:pasted'); localStorage.removeItem('pode:session'); } catch { /* ignore */ }
    this.render();
  }

  /** the wallet this visit signed in with (phantom, solflare, jupiter, backpack, ...) */
  provider() {
    return currentWallet();
  }

  async connect() {
    // every click is a fresh try; an older attempt that's still hanging (a wallet popup left open) is ignored
    const attempt = (this.attempt = (this.attempt || 0) + 1);
    const stale = () => attempt !== this.attempt;
    const p = await chooseWallet();
    if (!p || stale()) return; // picker closed, or no wallet (the picker already said how to get one)
    try {
      // open the wallet straight from the click, before any network wait, so its window isn't blocked
      const r = await p.connect();
      if (stale()) return;
      const nr = await fetch('/api/auth');
      if (!nr.ok) { this.ui.toast('wallet sign-in isn\'t switched on yet. paste your address instead.'); return; }
      const { nonce } = await nr.json();
      const wallet = (r?.publicKey || p.publicKey).toString();
      const { signature: sig, signed } = await signText(p, signInMessage(wallet, nonce));
      const res = await fetch('/api/auth', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ wallet, nonce, signature: sig, signed }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'sign-in failed');
      this.wallet = wallet;
      this.verified = true;
      this.brain.session = j.session;
      this.brain.pastedWallet = null;
      this.isPode = !!j.pode;
      window.dispatchEvent(new CustomEvent('pode:signedin', { detail: { wallet, session: j.session, holder: j.holder, pode: !!j.pode, from: 'bar' } }));
      safeStorage('pode:session', JSON.stringify({ token: j.session, wallet, pode: this.isPode, exp: Date.now() + 11.5 * 3600 * 1000 }));
      try { localStorage.removeItem('pode:pasted'); } catch { /* ignore */ }
      this.render();
      if (j.pode) this.agent.onKeeper?.(short(wallet));
      else this.agent.onIdentity('verified', short(wallet), j.holder);
    } catch (e) {
      if (stale()) return;
      const m = String(e?.message || e);
      forgetWallet(); // next click shows the picker again, so they can retry or pick another wallet
      this.ui.toast(/reject|cancel|denied|closed/i.test(m) ? 'wallet sign-in cancelled. hit connect wallet to try again.' : `couldn't sign in with ${p.name}: ${m.slice(0, 80)}`);
    }
  }
}
