import * as THREE from 'three';

const $ = (sel) => document.querySelector(sel);

export class UI {
  constructor() {
    this.bubble = $('#bubble');
    this.bubbleText = $('#bubble-text');
    this.emoteEl = $('#emote');
    this.status = $('#status');
    this.stats = $('#stats');
    this.form = $('#chat');
    this.input = $('#chat-input');
    this.hint = $('#hint');
    this.bubbleUntil = 0;
    this.emoteUntil = 0;
    this.typing = null;
    this._v = new THREE.Vector3();
  }

  say(text, seconds = 4, thought = false, signed = false, announce = false) {
    clearInterval(this.typing);
    this.bubble.classList.toggle('announce', !!announce);
    this.bubble.classList.toggle('thought', !!thought);
    this.bubble.classList.toggle('signed', !!signed);
    this.bubble.classList.add('show');
    this.bubbleText.textContent = '';
    let i = 0;
    const chars = [...text];
    this.typing = setInterval(() => {
      i += 1;
      this.bubbleText.textContent = chars.slice(0, i).join('');
      if (i >= chars.length) clearInterval(this.typing);
    }, 28);
    this.bubbleUntil = performance.now() + seconds * 1000 + chars.length * 28;
  }

  emote(sym, seconds = 2) {
    if (!sym) {
      this.emoteEl.classList.remove('show');
      this.emoteUntil = 0;
      return;
    }
    this.emoteEl.textContent = sym;
    this.emoteEl.classList.add('show');
    this.emoteEl.classList.toggle('zzz', sym.startsWith('z'));
    this.emoteUntil = seconds === Infinity ? Infinity : performance.now() + seconds * 1000;
  }

  setStatus(text) {
    this.status.textContent = `pode is ${text}`;
  }

  setStats(s) {
    if (!s) return;
    this.stats.hidden = false;
    this.stats.textContent = `beans eaten (all time): ${Number(s.bean || 0).toLocaleString()} · pokes: ${Number(s.poke || 0).toLocaleString()}`;
  }

  hideHint() {
    if (!this.hint) return;
    this.hint?.classList.add('gone');
  }

  setThinking(on) {
    this.form.classList.toggle('busy', on);
    this.input.disabled = on;
    if (on) this.emote('…', Infinity);
    else this.emote(null);
  }

  /* ------------------------------------------------------------ on-chain panel */

  initChain(chain, state) {
    this.chain = chain;
    const box = $('#chainbox');
    box.hidden = false;
    if (window.matchMedia('(max-width: 600px)').matches) box.open = false;
    $('#btn-wallet').addEventListener('click', () => {
      const btn = $('#btn-wallet');
      if (!chain.wallet) return chain.connect();
      if (btn.dataset.confirm) { delete btn.dataset.confirm; return window.podeDisconnect?.(); }
      btn.dataset.confirm = '1';
      btn.dataset.label = btn.textContent;
      btn.textContent = 'disconnect? click again';
      setTimeout(() => { if (btn.dataset.confirm) { delete btn.dataset.confirm; btn.textContent = btn.dataset.label; } }, 3500);
    });
    const row = $('#feed-row');
    row.replaceChildren();
    const add = (kind, amount) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = `${amount.toLocaleString('en-US')} ${kind === 'sol' ? 'SOL' : state.symbol}`;
      btn.addEventListener('click', () => chain.feed(kind, amount));
      row.append(btn);
    };
    state.presets.token.forEach((a) => add('token', a));
    state.presets.sol.forEach((a) => add('sol', a));
    const addr = $('#pode-addr');
    addr.textContent = `${state.pode.slice(0, 4)}…${state.pode.slice(-4)}`;
    addr.href = `https://solscan.io/account/${state.pode}`;
    $('#diary-link').href = `https://solscan.io/account/${state.pode}`;
    $('#copy-addr').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(state.pode); this.toast('pode\'s address copied. any wallet can feed him directly.'); } catch { /* blocked */ }
    });
    this.renderChain(state);
  }

  renderChain(s) {
    const n = (v, d = 0) => Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: d });
    const dev = s.dev;
    const dr = $('#dev-row');
    if (dr && dev?.wallet) {
      dr.hidden = false;
      const a = document.createElement('a');
      a.href = `https://solscan.io/account/${dev.wallet}`; a.target = '_blank'; a.rel = 'noopener';
      a.textContent = `${dev.wallet.slice(0, 4)}…${dev.wallet.slice(-4)}`;
      const parts = [document.createTextNode('dev wallet '), a];
      if (dev.token != null) parts.push(document.createTextNode(` · ${n(dev.token)} ${s.symbol}${dev.sol != null ? ` · ${n(dev.sol, 3)} SOL` : ''}`));
      for (const p of dev.pools || []) {
        const pl = document.createElement('a');
        pl.href = `https://solscan.io/account/${p.pool}`; pl.target = '_blank'; pl.rel = 'noopener';
        pl.textContent = `lean pool ${p.pool.slice(0, 4)}…${p.pool.slice(-4)}`;
        parts.push(document.createTextNode(' · '), pl);
        if (p.podeReserve != null) parts.push(document.createTextNode(` (${n(p.podeReserve)} ${s.symbol}${p.otherReserve != null ? ` + ${n(p.otherReserve, 3)} ${p.otherToken}` : ''})`));
      }
      dr.replaceChildren(...parts);
    }
    $('#chain-bal').textContent = `${n(s.balances.sol, 3)} SOL · ${n(s.balances.token)} ${s.symbol}`;
    $('#chain-act').textContent = s.activity ? `pond: ${s.activity.level} (${s.activity.txLast10m} tx / 10 min)` : 'pond: ?';
    const dl = $('#diary-last');
    const when = (t) => new Date(t).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const j = s.journal?.[0];
    const d = s.diary?.[0];
    if (j) {
      // pode's daily diary: what he learned, ideas, thoughts. click for the last week
      dl.hidden = false;
      dl.dataset.label = `pode's diary · ${when(j.at)}`;
      dl.textContent = j.text;
      dl.title = 'read the last week';
      dl.removeAttribute('href');
      dl.removeAttribute('target');
      dl.setAttribute('role', 'button');
      dl.tabIndex = 0;
      this.journal = s.journal;
      if (!dl.dataset.bound) {
        dl.dataset.bound = '1';
        const open = (e) => { if (!this.journal?.length) return; e.preventDefault(); this.openJournal(); };
        dl.addEventListener('click', open);
        dl.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') open(e); });
      }
    } else if (d) {
      dl.hidden = false;
      dl.dataset.label = `last diary entry${d.ts ? ` · ${when(d.ts)}` : ''}`;
      dl.textContent = d.text;
      dl.title = 'read it on solscan';
      dl.href = `https://solscan.io/tx/${d.sig}`;
    }
    const pol = s.policy;
    if (pol?.style === 'judgment' && pol.mode !== 'off') {
      $('#chain-policy').textContent = `pode decides at his bean council${pol.mode === 'dryrun' ? ' (test mode)' : ''}: he may give a little back to feeders or burn some. never more than you gave.`;
      return;
    }
    $('#chain-policy').textContent = pol?.mode && pol.mode !== 'off'
      ? `box rules${pol.mode === 'dryrun' ? ' (test mode)' : ''}: ${pol.burnPctOfFeed ? `burns ${pol.burnPctOfFeed}% of token beans` : ''}${pol.burnPctOfFeed && pol.rewardOneIn ? ' · ' : ''}${pol.rewardOneIn ? `1 in ${pol.rewardOneIn} feeders gets beans back` : ''}`
      : '';
  }

  resetWallet() {
    const btn = $('#btn-wallet');
    delete btn.dataset.confirm;
    btn.textContent = 'connect wallet';
    btn.classList.remove('holder');
    btn.title = '';
  }

  setWallet(addr, info) {
    const btn = $('#btn-wallet');
    btn.title = 'click to disconnect';
    btn.textContent = `${addr.slice(0, 4)}…${addr.slice(-4)}${info?.holder ? ' · bean friend ✓' : ''}`;
    btn.classList.toggle('holder', !!info?.holder);
  }

  /** the last week of pode's diary */
  openJournal() {
    document.getElementById('journal')?.remove();
    const when = (t) => new Date(t).toLocaleString(undefined, { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const wrap = document.createElement('div');
    wrap.id = 'journal';
    const card = document.createElement('div');
    card.className = 'pd-card jr-card';
    card.setAttribute('role', 'dialog');
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'wl-close'; x.textContent = '×'; x.setAttribute('aria-label', 'close');
    const close = () => { wrap.remove(); document.removeEventListener('keydown', esc); };
    const esc = (e) => { if (e.key === 'Escape') close(); };
    x.addEventListener('click', close);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    document.addEventListener('keydown', esc);
    const h = document.createElement('h2'); h.textContent = 'pode\'s diary';
    const sub = document.createElement('p'); sub.className = 'pd-small'; sub.textContent = 'he writes one entry a day: what he learned, ideas that got approved, and whatever\'s on his mind.';
    card.append(x, h, sub);
    for (const e of this.journal) {
      const item = document.createElement('div'); item.className = 'jr-item';
      const t = document.createElement('div'); t.className = 'jr-when'; t.textContent = when(e.at);
      const p = document.createElement('p'); p.textContent = e.text;
      item.append(t, p);
      if (e.learned?.length) { const ul = document.createElement('ul'); for (const l of e.learned) { const li = document.createElement('li'); li.textContent = l; ul.append(li); } const lb = document.createElement('div'); lb.className = 'jr-lab'; lb.textContent = 'learned'; item.append(lb, ul); }
      if (e.ideas?.length) { const lb = document.createElement('div'); lb.className = 'jr-lab'; lb.textContent = `approved idea${e.ideas.length > 1 ? 's' : ''}: ${e.ideas.join('; ')}`; item.append(lb); }
      card.append(item);
    }
    wrap.append(card);
    document.body.append(wrap);
    x.focus();
  }

  toast(text, href = null) {
    const wrap = $('#toasts');
    const el = document.createElement(href ? 'a' : 'div');
    el.className = 'toast';
    el.textContent = text;
    if (href) {
      el.href = href;
      el.target = '_blank';
      el.rel = 'noopener';
    }
    wrap.prepend(el);
    while (wrap.children.length > 4) wrap.lastChild.remove();
    setTimeout(() => el.classList.add('out'), 6500);
    setTimeout(() => el.remove(), 7200);
  }

  update(camera, headWorld, w, h) {
    const now = performance.now();
    if (now > this.bubbleUntil) this.bubble.classList.remove('show');
    if (now > this.emoteUntil) this.emoteEl.classList.remove('show');
    const v = this._v.copy(headWorld).project(camera);
    const x = (v.x * 0.5 + 0.5) * w;
    const y = (-v.y * 0.5 + 0.5) * h;
    this.bubble.style.transform = `translate(${Math.round(x)}px, ${Math.round(y - 18)}px)`;
    this.emoteEl.style.transform = `translate(${Math.round(x + 46)}px, ${Math.round(y - 4)}px)`;
  }
}
