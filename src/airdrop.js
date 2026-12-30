// Airdrop window: paste any wallet (or use the connected one), see how long it has
// held and what pode's formula gives it, then claim.
import { short, solscanTx } from './chain.js';

const $ = (s) => document.querySelector(s);
const n = (v, d = 0) => Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: d });
const usd = (v) => (v >= 1 ? `$${n(v, v < 100 ? 2 : 0)}` : `$${Number(v).toPrecision(3)}`);
const big = (v) => (v >= 1e6 ? `$${n(v / 1e6, 2)}M` : v >= 1e3 ? `$${n(v / 1e3, 1)}k` : usd(v));

async function post(body, session) {
  const r = await fetch('/api/airdrop', { method: 'POST', headers: { 'content-type': 'application/json', ...(session ? { 'x-pode-session': session } : {}) }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `request failed (${r.status})`);
  return j;
}

export class Airdrop {
  constructor({ chain, ui, agent, identity, brain }) {
    Object.assign(this, { chain, ui, agent, identity, brain });
    this.last = null;
    this.el = $('#airdrop');
    $('#btn-airdrop').addEventListener('click', () => this.open());
    $('#pd-close').addEventListener('click', () => this.close());
    this.el.addEventListener('click', (e) => { if (e.target === this.el) this.close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !this.el.hidden) this.close(); });
    $('#pd-form').addEventListener('submit', (e) => { e.preventDefault(); this.check(); });
    $('#pd-use-wallet').addEventListener('click', () => this.useConnected());
    $('#pd-use-wallet').hidden = !this.identity?.wallet;
    $('#pd-claim').addEventListener('click', () => this.claim());
  }

  open() {
    $('#pd-use-wallet').hidden = !this.identity?.wallet;
    const s = this.chain.state;
    const a = s?.airdrop;
    const p = a?.params;
    const priced = a?.priceUsd ? ` · price locked at ${usd(a.priceUsd)} (${big(a.marketCapUsd)} mcap)` : '';
    $('#pd-round').textContent = a?.open
      ? `round "${a.id}" is open · ${n(a.remaining)} ${s.symbol} left${a.remainingUsd ? ` (≈ ${usd(a.remainingUsd)})` : ''}${priced}${a.end ? ` · ends ${new Date(a.end).toLocaleString()}` : ''}${a.mode === 'dryrun' ? ' · nothing is sent yet' : ''}`
      : 'no round is open right now. you can still check what a wallet would get.';
    if (p?.mode === 'tiers') {
      const ladder = p.payTiers.map((t) => `${big(t.mcap)} mcap → ${usd(t.usd)}`).join(' · ');
      $('#pd-rules').textContent = `every eligible wallet gets a dollar amount set by the market cap when the round opens: ${ladder}. to qualify, hold at least ${n(p.minHold)} ${s.symbol} for ${p.minDays}+ days without dipping below that${p.tierUseMultiplier ? `, and the longer you hold the more it grows: 1x at ${p.minDays} days up to ${p.maxMult}x at ${p.fullDays} days` : ''}${p.sizeBands?.length ? `. how much you hold counts too, by your lowest balance in that time: ${p.sizeBands.map((b) => `${n(b.min)}+ = ${b.mult}x`).join(', ')}` : ''}. paid in ${s.symbol} at the price locked when the round opened. buying more right before checking adds nothing. moving tokens to a new wallet restarts its clock. the round can never pay out more than pode's airdrop wallet holds.`;
    } else if (p) {
      $('#pd-rules').textContent = `hold at least ${n(p.minHold)} ${s.symbol} for ${p.minDays}+ days without dipping below that. you get ${p.ratePct}% of your LOWEST balance during that time, times 1x → ${p.maxMult}x as you approach ${p.fullDays} days (max ${n(a?.perWalletMax ?? p.perWalletMax)} per wallet${a?.priceUsd && p.perWalletMaxUsd ? `, about ${usd(p.perWalletMaxUsd)}` : ''}). buying more right before checking adds nothing. moving tokens to a new wallet restarts its clock.`;
    }
    const known = this.identity?.wallet;
    if (known && !$('#pd-wallet').value) $('#pd-wallet').value = known;
    this.el.hidden = false;
    $('#pd-wallet').focus();
  }
  close() { this.el.hidden = true; }

  async useConnected() {
    if (!this.identity?.wallet) return;
    $('#pd-wallet').value = this.identity.wallet;
    this.check();
  }

  setBusy(on, label) {
    $('#pd-check').disabled = on;
    $('#pd-claim').disabled = on;
    $('#pd-status').textContent = on ? label : '';
  }

  async check() {
    const wallet = $('#pd-wallet').value.trim();
    if (!wallet) return;
    this.setBusy(true, 'pode is reading the chain…');
    $('#pd-result').hidden = true;
    $('#pd-claim').hidden = true;
    try {
      const r = await post({ step: 'check', wallet });
      this.last = r;
      this.render(r);
      this.agent.onAirdropCheck(r, short(r.wallet));
    } catch (e) {
      $('#pd-status').textContent = e.message;
      return;
    } finally {
      $('#pd-check').disabled = false;
      $('#pd-claim').disabled = false;
    }
    $('#pd-status').textContent = '';
  }

  render(r) {
    const sym = this.chain.state?.symbol || 'pode';
    const rows = [
      ['wallet', short(r.wallet)],
      ['holds now', r.current !== undefined ? `${n(r.current)} ${sym}` : '—'],
    ];
    if (r.holdingSince) {
      rows.push(['holding since', `${new Date(r.holdingSince).toLocaleDateString()} (${n(r.days, 1)} days)`]);
      rows.push(['lowest balance in that time', `${n(r.minBalance)} ${sym}`]);
      if (r.payTier) rows.push(['share tier', `${big(r.marketCapUsd)} mcap → ${usd(r.payTier.usd)}`]);
      rows.push(['loyalty multiplier', `${r.multiplier}x`]);
      if (r.sizeBand) rows.push(['holding band', `${n(r.sizeBand.min)}+ → ${r.sizeBand.mult}x`]);
      rows.push(['rank', { og: 'OG', holder: 'holder', fresh: 'fresh' }[r.tier] || '—']);
    }
    const t = $('#pd-table');
    t.replaceChildren(...rows.map(([k, v]) => {
      const tr = document.createElement('tr');
      const a = document.createElement('th');
      const b = document.createElement('td');
      a.textContent = k;
      b.textContent = v;
      tr.append(a, b);
      return tr;
    }));
    const amt = $('#pd-amount');
    amt.textContent = r.eligible ? `${r.amountUsd ? `${usd(r.amountUsd)} · ` : ''}${n(r.amount)} ${sym}` : 'not eligible';
    amt.classList.toggle('no', !r.eligible);
    const notes = [];
    if (!r.eligible && r.reason) notes.push(r.reason);
    if (r.nextTier) notes.push(`at ${big(r.nextTier.mcap)} market cap, each share becomes ${usd(r.nextTier.usd)}.`);
    if (r.estimate && r.eligible) notes.push('estimate at today\'s price. a round locks its own price when it opens.');
    if (r.truncated) notes.push('very active wallet: pode only counted the history he could see, so your real holding time may be longer.');
    if (r.alreadyClaimed) notes.push('this wallet already got this round\'s airdrop.');
    $('#pd-note').textContent = notes.join(' ');
    $('#pd-result').hidden = false;
    const canClaim = r.eligible && !r.alreadyClaimed && r.round?.open;
    $('#pd-claim').hidden = !canClaim;
    $('#pd-claim').textContent = `claim ${n(r.amount)} ${sym} to ${short(r.wallet)}`;
  }

  async claim() {
    const r0 = this.last;
    if (!r0) return;
    // no wallet connection needed: pode sends straight to the wallet that qualified
    this.setBusy(true, 'pode is sending…');
    try {
      const r = await post({ step: 'claim', wallet: r0.wallet }, this.brain?.session);
      if (r.ok) {
        const sym = this.chain.state?.symbol || 'pode';
        $('#pd-claim').hidden = true;
        $('#pd-status').textContent = r.dryrun ? `nothing was sent this time. your share would be ${n(r.amount)} ${sym}.` : `sent ${n(r.amount)} ${sym}.`;
        if (r.sig) this.ui.toast(`pode airdropped ${n(r.amount)} ${sym} to ${short(r0.wallet)}`, solscanTx(r.sig));
        this.agent.onAirdropClaim(r, short(r0.wallet));
      } else {
        $('#pd-status').textContent = r.reason || 'couldn\'t claim';
      }
    } catch (e) {
      $('#pd-status').textContent = e.message;
    } finally {
      $('#pd-check').disabled = false;
      $('#pd-claim').disabled = false;
    }
  }
}
