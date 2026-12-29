// powerbomb high scores, arcade style: a top-ten table, and three letters for your initials when you make it.
// keyboard: type the letters, or ↑ ↓ to change one and ← → to move · enter to finish · backspace to go back
// controller: stick / d-pad up and down changes the letter, left and right moves · A next · B back · start done
// touch: tap ▲ ▼ on each letter, then OK
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createScores({ stage, sfx = {}, api = '/api/scores', fetchImpl = (...a) => fetch(...a) }) {
  const el = document.createElement('div');
  el.className = 'pb-hs'; el.hidden = true;
  stage.appendChild(el);
  let run = null, mode = null, name = 'AAA', slot = 0, pending = null, last = null, cached = [];
  try { const n = localStorage.getItem('pbName'); if (/^[A-Z0-9]{3}$/.test(n || '')) name = n; } catch {}
  const play = (k) => { try { sfx[k] && sfx[k](); } catch {} };

  async function call(body) {
    const r = await fetchImpl(api, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
    return r.json().catch(() => ({}));
  }
  async function fetchTop() { try { const d = await call(); cached = Array.isArray(d.top) ? d.top : []; } catch { /* keep what we had */ } return cached; }

  function table(list, mine) {
    if (!list.length) return '<p class="pb-hs-empty">NO SCORES YET. BE THE FIRST.</p>';
    return '<ol class="pb-hs-table">' + list.map((e) => '<li class="' + (mine && e.rank === mine ? 'me' : '') + '"><span class="r">' + String(e.rank).padStart(2, ' ') + '</span><span class="n">' + esc(e.name) + '</span><span class="s">' + Number(e.score).toLocaleString() + '</span><span class="w">' + (e.cycle >= 4 ? 'NG+' + Math.floor(e.cycle / 4) : e.cycle ? 'R' + (e.cycle + 1) : 'W' + e.wave) + '</span></li>').join('') + '</ol>';
  }
  function drawEntry() {
    el.innerHTML = '<div class="pb-hs-box"><div class="pb-hs-title">NEW HIGH SCORE!</div><div class="pb-hs-score">' + last.score.toLocaleString() + '</div>' +
      '<div class="pb-hs-sub">ENTER YOUR INITIALS</div><div class="pb-hs-slots">' +
      [0, 1, 2].map((i) => '<div class="pb-hs-slot' + (i === slot ? ' on' : '') + '"><button type="button" data-up="' + i + '" aria-label="next letter">▲</button><b>' + name[i] + '</b><button type="button" data-down="' + i + '" aria-label="previous letter">▼</button></div>').join('') +
      '</div><button type="button" class="pb-hs-ok">OK</button><div class="pb-hs-hint">type or ↑ ↓ ← → · enter or Ⓐ done</div></div>';
    el.querySelectorAll('[data-up]').forEach((b) => b.addEventListener('click', () => { slot = +b.dataset.up; turn(1); }));
    el.querySelectorAll('[data-down]').forEach((b) => b.addEventListener('click', () => { slot = +b.dataset.down; turn(-1); }));
    el.querySelector('.pb-hs-ok').addEventListener('click', () => finish());
  }
  function drawTable(list, mine, note) {
    el.innerHTML = '<div class="pb-hs-box"><div class="pb-hs-title">HIGH SCORES</div>' + table(list, mine) + (note ? '<p class="pb-hs-note">' + esc(note) + '</p>' : '') + '<div class="pb-hs-hint">press any button</div></div>';
  }
  const setChar = (c) => { name = name.slice(0, slot) + c + name.slice(slot + 1); };
  function turn(d) { const i = CHARS.indexOf(name[slot]); setChar(CHARS[(i + d + CHARS.length) % CHARS.length]); play('whiff'); drawEntry(); }
  function move(d) { slot = Math.max(0, Math.min(2, slot + d)); play('whiff'); drawEntry(); }
  async function finish() {
    if (mode !== 'entry') return;
    mode = 'sending';
    try { localStorage.setItem('pbName', name); } catch {}
    play('shatter');
    let r = null;
    try { r = await call({ op: 'submit', run, name, score: last.score, wave: last.wave, cycle: last.cycle, powerbombs: last.powerbombs, nukes: last.nukes }); } catch {}
    run = null;
    if (r && r.ok) { cached = r.top || cached; mode = 'table'; drawTable(cached, r.rank, r.rank ? 'YOU\'RE #' + r.rank : ''); }
    else { mode = 'table'; drawTable(await fetchTop(), null, (r && r.error) ? r.error.toUpperCase() : 'COULDN\'T SAVE IT. TRY AGAIN NEXT GAME.'); }
  }
  function close() { el.hidden = true; mode = null; const p = pending; pending = null; if (p) p(); }

  const o = {
    get active() { return !!mode; },
    top: () => cached,
    fetchTop,
    /** a game is starting: get its ticket so the score can be saved */
    start() { run = null; call({ op: 'start' }).then((d) => { run = d && d.run ? d.run : null; }).catch(() => {}); },
    /** the game is over: if the score makes the top ten, ask for initials. resolves when the player is done */
    async gameOver(d) {
      last = d;
      if (!run || !(d.score > 0)) return;
      const list = await fetchTop();
      if (list.length >= 10 && d.score <= list[9].score) return;
      slot = 0; mode = 'entry'; el.hidden = false; drawEntry(); play('shatter');
      return new Promise((res) => { pending = res; });
    },
    /** the title screen's HIGH SCORES */
    async show() { mode = 'table'; el.hidden = false; drawTable(cached); drawTable(await fetchTop()); return new Promise((res) => { pending = res; }); },
    tableHtml: (list = cached) => table(list),
    key(e) {
      if (mode === 'table') { close(); return; }
      if (mode !== 'entry') return;
      if (e.code === 'ArrowUp') return turn(1);
      if (e.code === 'ArrowDown') return turn(-1);
      if (e.code === 'ArrowLeft' || e.code === 'Backspace') return move(-1);
      if (e.code === 'ArrowRight') return move(1);
      if (e.code === 'Enter') return finish();
      const c = (e.key || '').toUpperCase();
      if (c.length === 1 && CHARS.includes(c)) { setChar(c); play('whiff'); if (slot < 2) slot++; drawEntry(); }
    },
    pad(p) {
      if (mode === 'table') { if (p.a || p.b || p.start || p.x || p.y) close(); return; }
      if (mode !== 'entry') return;
      if (p.up) turn(1); else if (p.down) turn(-1);
      if (p.left) move(-1); else if (p.right) move(1);
      if (p.b) move(-1);
      if (p.start || (p.a && slot === 2)) finish(); else if (p.a) move(1);
    },
    _state: () => ({ mode, name, slot, run }),
  };
  el.addEventListener('pointerdown', (e) => { if (mode === 'table') { e.preventDefault(); close(); } });
  return o;
}
