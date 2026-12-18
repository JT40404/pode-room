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
    $('#chain-bal').textContent = `${n(s.balances.sol, 3)} SOL · ${n(s.balances.token)} ${s.symbol}`;
    $('#chain-act').textContent = s.activity ? `pond: ${s.activity.level} (${s.activity.txLast10m} tx / 10 min)` : 'pond: ?';
    const d = s.diary?.[0];
    const dl = $('#diary-last');
    if (d) {
      dl.hidden = false;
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
