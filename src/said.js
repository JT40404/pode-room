// what's been said in his room this visit, on both sides, so nobody has to catch his bubble in time. it lives in this tab only
// (sessionStorage): closing the tab clears it, and nothing here is sent anywhere.
const KEY = 'pode:said', MAX = 200;
const time = (at) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export class Said {
  constructor() {
    try { this.list = JSON.parse(sessionStorage.getItem(KEY) || '[]').filter((x) => x && typeof x.t === 'string').slice(-MAX); } catch { this.list = []; }
    const b = this.btn = document.createElement('button'); b.type = 'button'; b.id = 'btn-said'; b.title = 'chat history: everything pode said this visit'; b.setAttribute('aria-label', b.title); b.setAttribute('aria-expanded', 'false');
    b.innerHTML = '<img class="sb-ico" src="/icons/sb-chat.svg" alt="" width="22" height="22"><span class="n" data-nozh hidden></span>';
    const p = this.el = document.createElement('section'); p.id = 'said'; p.hidden = true; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'chat history');
    p.innerHTML = '<header><h2>chat history</h2><button class="x" type="button" aria-label="close">×</button></header><p class="none">nothing yet. say something to pode.</p><ol data-nozh></ol><footer>kept in this tab only. it clears when you close it.</footer>';
    this.ol = p.querySelector('ol'); this.new = 0;
    const side = document.getElementById('sidecol'); if (side) side.prepend(b); else document.body.append(b);
    document.body.append(p);
    b.addEventListener('click', () => { b.blur(); this.open(p.hidden); }); p.querySelector('.x').addEventListener('click', () => { this.open(false); b.focus(); });
    p.addEventListener('keydown', (e) => { if (e.key === 'Escape') { this.open(false); b.focus(); } e.stopPropagation(); }); p.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    this.draw();
  }
  row(x) {
    const li = document.createElement('li'); li.className = x.who + (x.th ? ' th' : '');
    const w = document.createElement('b'), s = document.createElement('span'), tm = document.createElement('time'); w.textContent = x.who === 'you' ? (window.podeZh?.on ? '你' : 'you') : 'pode'; tm.textContent = time(x.at); s.textContent = x.t;
    if (x.who === 'pode' && window.podeZh?.on) window.podeZh.wait(x.t).then((t) => { s.textContent = t; }).catch(() => {});
    li.append(w, tm, s); return li;
  }
  draw() { this.ol.replaceChildren(...this.list.map((x) => this.row(x))); this.el.querySelector('.none').hidden = !!this.list.length; }
  open(on) { this.el.hidden = !on; this.btn.setAttribute('aria-expanded', String(!!on)); if (on) { this.new = 0; this.badge(); this.ol.scrollTop = this.ol.scrollHeight; } }
  badge() { const n = this.btn.querySelector('.n'); n.hidden = !this.new; n.textContent = this.new > 9 ? '9+' : String(this.new); }
  /** one line: who said it, and whether it was only a thought. `answer`: he was talking to you, so the button shows it's there */
  add(who, text, { thought = false, answer = false } = {}) {
    const t = String(text || '').trim(), last = this.list.at(-1); if (!t || t === '…' || (last?.who === who && last.t === t)) return;
    const x = { who, t, at: Date.now(), ...(thought ? { th: 1 } : {}) }, low = this.ol.scrollHeight - this.ol.scrollTop - this.ol.clientHeight < 60;
    this.list.push(x); this.ol.append(this.row(x)); while (this.list.length > MAX) { this.list.shift(); this.ol.firstChild?.remove(); }
    this.el.querySelector('.none').hidden = true; if (low) this.ol.scrollTop = this.ol.scrollHeight;
    if (answer && this.el.hidden) { this.new++; this.badge(); }
    try { sessionStorage.setItem(KEY, JSON.stringify(this.list)); } catch { /* private window: it still works until the page closes */ }
  }
}
/** long enough to read, whatever asked for it: answers to you stay up longer than his own mumbling. seconds, after it's typed out */
export const readTime = (text, answer) => { const n = [...String(text)].reduce((a, c) => a + (c > '\u2e7f' ? 2.4 : 1), 0); return answer ? Math.min(45, 6 + n / 11) : Math.min(25, 3 + n / 15); };
/** keep a bubble open while the mouse is on it, or after a tap on it (a tap anywhere else lets go) */
export function holdable(el) {
  const h = { on: false, pin: false, get held() { return this.on || this.pin; } };
  el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') h.on = true; }); el.addEventListener('pointerleave', () => { h.on = false; });
  addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') h.pin = el.contains(e.target); }, true);
  return h;
}
