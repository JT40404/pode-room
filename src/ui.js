import * as THREE from 'three';
import { Said, readTime, holdable } from './said.js';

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
    this.said = new Said(); this.hold = holdable(this.bubbleText); this.answer = null; this.answering = false; this.next = null;
  }

  /** the next time he says this, it's his answer to the visitor: it stays up long enough to read, and his own mumbling waits for it */
  expect(text) { this.answer = text; }

  say(text, seconds = 4, thought = false, signed = false, announce = false) {
    const answer = !!text && text === this.answer; if (answer) this.answer = null;
    this.said.add('pode', text, { thought, answer });
    // somebody's reading: whatever he says next waits until they're done (only the latest is kept, the rest are in the history)
    if (!answer && this.bubble.classList.contains('show') && (this.hold.held || (this.answering && performance.now() < this.bubbleUntil))) { this.next = { at: performance.now(), args: [text, seconds, thought, signed, announce] }; return; }
    this.next = null; this.show(answer, text, seconds, thought, signed, announce);
  }

  show(answer, text, seconds, thought, signed, announce) {
    this.answering = answer;
    // reading in chinese: his line is translated whole before it's typed out
    const n = (this.saying = (this.saying || 0) + 1);
    if (window.podeZh?.on) { window.podeZh.wait(text).then((t) => { if (n === this.saying) this.type(t, seconds, thought, signed, announce); }); this.bubbleUntil = performance.now() + 3000; return; }
    this.type(text, seconds, thought, signed, announce);
  }

  type(text, seconds, thought, signed, announce) {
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
    this.bubbleUntil = performance.now() + Math.max(seconds, readTime(text, this.answering)) * 1000 + chars.length * 28;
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
    // phones: the side boxes are icons, and opening one closes the others so they never cover the room
    if (!this._sideAccordion) {
      this._sideAccordion = true;
      document.querySelectorAll('#sidecol > details').forEach((d) => d.addEventListener('toggle', () => {
        if (d.open && window.matchMedia('(max-width: 600px)').matches) {
          document.querySelectorAll('#sidecol > details[open]').forEach((o) => { if (o !== d) o.open = false; });
        }
      }));
    }
    const row = $('#feed-row');
    row.replaceChildren();
    const add = (kind, amount) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = `${amount.toLocaleString('en-US')} ${kind === 'sol' ? 'SOL' : state.symbol}`;
      btn.addEventListener('click', () => chain.feedQR(kind, amount));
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
      if (d.sig) { dl.title = 'read it on solscan'; dl.href = `https://solscan.io/tx/${d.sig}`; }
      else { dl.title = 'saved on the site (not on-chain)'; dl.removeAttribute('href'); }
    }
    const pol = s.policy;
    if (pol?.style === 'judgment' && pol.mode !== 'off') {
      $('#chain-policy').textContent = `pode decides at his bean council: he may give a little back to feeders or burn some. never more than you gave.`;
      return;
    }
    $('#chain-policy').textContent = pol?.mode && pol.mode !== 'off'
      ? `box rules: ${pol.burnPctOfFeed ? `burns ${pol.burnPctOfFeed}% of token beans` : ''}${pol.burnPctOfFeed && pol.rewardOneIn ? ' · ' : ''}${pol.rewardOneIn ? `1 in ${pol.rewardOneIn} feeders gets beans back` : ''}`
      : '';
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
    const act = typeof href === 'function';
    const el = document.createElement(act ? 'button' : href ? 'a' : 'div');
    el.className = 'toast';
    el.textContent = text;
    if (act) { el.type = 'button'; el.addEventListener('click', () => { href(); el.classList.add('out'); }); }
    else if (href) {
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
    // the mouse is on it (or it was tapped): it stays, and for a moment after, so it never vanishes under somebody's eyes
    const held = this.hold.held && this.bubble.classList.contains('show'); if (held) this.bubbleUntil = Math.max(this.bubbleUntil, now + 1500);
    if (now > this.bubbleUntil) {
      const n = this.next; this.next = null; this.answering = false;
      if (n && now - n.at < 20000) this.show(false, ...n.args); else this.bubble.classList.remove('show');
    }
    if (now > this.emoteUntil) this.emoteEl.classList.remove('show');
    const v = this._v.copy(headWorld).project(camera);
    const x = (v.x * 0.5 + 0.5) * w;
    const y = (-v.y * 0.5 + 0.5) * h;
    if (!held) this.bubble.style.transform = `translate(${Math.round(x)}px, ${Math.round(y - 18)}px)`; // and it holds still while it's being read
    this.emoteEl.style.transform = `translate(${Math.round(x + 46)}px, ${Math.round(y - 4)}px)`;
  }
}
