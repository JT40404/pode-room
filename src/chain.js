// Client side of pode-on-solana: feeding by QR (no connecting),
// verifying pode's signatures, and watching his wallet for on-chain beans.
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import { rand } from './util.js';

export const short = (a) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : '');
const fmt = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: n < 1 ? 4 : 0 });
export const solscanTx = (sig) => `https://solscan.io/tx/${sig}`;

const REPLY_PREFIX = 'pode-signed-reply-v1\n';

export class Chain {
  constructor({ ui, agent, room, sound, brain }) {
    Object.assign(this, { ui, agent, room, sound, brain });
    this.state = null;
    this.seen = new Set();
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
    const sym = this.state?.symbol || 'pode';
    if (l.type === 'council') return `${l.dryrun ? '[test mode] ' : ''}bean council: "${l.reason}"`;
    if (l.type === 'pause') return 'pode\'s spending is paused for safety';
    if (l.type === 'gov_open') return `council round ${String(l.round).replace(/^r/, '')} is open: ${fmt(l.amount)} ${sym} on the table. holders vote ${l.options ? `on ${l.options} options` : l.lp ? 'airdrop, burn, lock or liquidity' : 'airdrop, burn or lock'}.`;
    if (l.type === 'gov_result') return l.winner ? `council round ${String(l.round).replace(/^r/, '')}: ${l.winner} won` : `council round ${String(l.round).replace(/^r/, '')}: nothing happens (${l.why})`;
    if (l.type === 'gov_carry') return `council: ${fmt(Number(l.amountRaw) / 1e6)} ${sym} rolled into the next round`;
    if (l.type === 'beanback') return `${l.dryrun ? '[test mode] ' : ''}council bean back: ${fmt(l.amount)} ${sym} to ${l.wallets} wallets that fed pode`;
    if (l.type === 'bounty_open') return `${l.dryrun ? '[test mode] ' : ''}council bounty: a ${fmt(l.amount)} ${sym} contest is open on /b/`;
    if (l.type === 'bounty_done') return `council bounty closed: ${l.winners} winner${l.winners === 1 ? '' : 's'}`;
    if (l.type === 'mainpool') return `${l.dryrun ? '[test mode] ' : ''}council: ${fmt(l.amount)} ${sym} ${l.pending ? 'going into' : 'added to'} pode's main pool`;
    if (l.type === 'gov_reset') return `council round ${String(l.round).replace(/^r/, '')}: votes reset for the test. any holder can vote; same closing time`;
    if (l.type === 'gov_option') return `council round ${String(l.round).replace(/^r/, '')}: new on the ballot: ${(l.options || ['liquidity']).join(', ') || 'lock on lean'}`;
    if (l.type === 'lp') return `${l.dryrun ? '[test mode] ' : ''}council liquidity: ${fmt(l.amount)} ${sym} ${l.pending ? 'going into' : 'added to'} a pool`;
    if (l.type === 'lock' && l.venue === 'lean' && l.pending) return `${l.dryrun ? '[test mode] ' : ''}council lock: ${fmt(l.amount)} ${sym} going into a Lean lock until ${l.unlockAt ? new Date(l.unlockAt).toLocaleDateString() : '—'}`;
    if (l.type === 'lock') return `${l.dryrun ? '[test mode] ' : ''}pode locked ${fmt(l.amount)} ${sym}${l.venue === 'lean' ? '' : ''} until ${l.unlockAt ? new Date(l.unlockAt).toLocaleDateString() : '—'}`;
    if (l.type === 'airdrop_open') return `${l.dryrun ? '[test mode] ' : ''}airdrop open: ${fmt(l.amount)} ${sym}. check your wallet.`;
    if (l.type === 'airdrop') return `${l.dryrun ? '[test mode] ' : ''}pode airdropped ${fmt(l.amount)} ${sym} to ${short(l.to)} (${l.reason})`;
    const what = l.type === 'burn' ? `pode burned ${fmt(l.amount)} ${sym}` : `pode gave ${fmt(l.amount)} ${sym} back to ${short(l.to)}`;
    return l.dryrun ? `[test mode] ${what}` : what;
  }

  /** feed pode from the visitor's own wallet app: a Solana Pay request (QR / wallet link). nothing connects to the site,
   * and the site never hands the wallet a transaction: the wallet builds the send itself. */
  feedQR(kind, amount) {
    const st = this.state;
    if (!st?.pode) return;
    document.getElementById('feedqr')?.remove();
    const sym = kind === 'sol' ? 'SOL' : st.symbol;
    const url = `solana:${st.pode}?amount=${amount}${kind === 'sol' ? '' : `&spl-token=${st.mint}`}&memo=${encodeURIComponent('pode:bean')}&label=${encodeURIComponent('pode')}&message=${encodeURIComponent(`feed pode ${amount} ${sym}`)}`;
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const wrap = mk('div'); wrap.id = 'feedqr';
    const card = mk('div', 'pd-card fq-card'); card.setAttribute('role', 'dialog');
    const x = mk('button', 'wl-close', '×'); x.type = 'button'; x.setAttribute('aria-label', 'close');
    const close = () => { wrap.remove(); document.removeEventListener('keydown', esc); };
    const esc = (e) => { if (e.key === 'Escape') close(); };
    x.addEventListener('click', close);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    document.addEventListener('keydown', esc);
    const qr = mk('div', 'cn-qr');
    import('qrcode-generator').then(({ default: qrcode }) => { const q = qrcode(0, 'M'); q.addData(url); q.make(); qr.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }).catch(() => {});
    const mock = mk('div', 'cn-wallet-mock');
    mock.append(mk('p', 'cn-mock-h', 'your wallet should show exactly this:'), mk('p', 'cn-mock-big', `send ${fmt(amount)} ${sym}`),
      mk('p', '', `to ${st.pode.slice(0, 8)}…${st.pode.slice(-5)} (pode)`), mk('p', 'cn-mock-memo', 'memo: pode:bean'), mk('p', 'ap-dim', 'plus the normal network fee.'));
    const row = mk('div', 'cn-txv-row'); row.append(qr, mock);
    const open = mk('a', 'cn-btn', 'open in my wallet app'); open.href = url;
    const copy = mk('button', 'cn-btn cn-quiet', 'copy pode\'s address'); copy.type = 'button';
    copy.addEventListener('click', () => navigator.clipboard?.writeText(st.pode).then(() => this.ui.toast('pode\'s address copied'), () => {}));
    const btns = mk('div'); btns.append(open, ' ', copy);
    card.append(x, mk('h2', '', `feed pode ${fmt(amount)} ${sym}`),
      mk('p', 'pd-small', 'scan with your wallet app (phantom, solflare, jupiter mobile...), or tap the button on your phone. you don\'t type anything, and nothing connects to this site: your wallet builds the send itself.'),
      row,
      mk('p', 'cn-warn', 'if your wallet shows anything else (a different token or amount, an "approve" or "sign" request, or a different address), reject it. that isn\'t us.'),
      btns,
      mk('p', 'pd-small ap-dim', `pode's only wallet: ${st.pode}. once it lands, pode catches the bean within a minute.`));
    wrap.append(card);
    document.body.append(wrap);
  }

  handleFeed(f, mine) {
    if (this.seen.has(f.sig)) return;
    this.seen.add(f.sig);
    const sym = f.kind === 'sol' ? 'SOL' : this.state?.symbol || 'pode';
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
