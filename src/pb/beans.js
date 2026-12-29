// THE GOOD BEAN: the holiest of grails. it drops when the story's last level is cleared (after Uranus), pode eats it, and the
// player picks two skills to carry into new game plus. a skill can be taken twice, and everything picked so far is kept.
// perks = how many times each skill was taken. every kind of level reads them (src/pb/physics.js, space.js, api/_arena.js,
// api/_siege.js), so a skill does something wherever pode goes
export const ROUNDS = 4, PICKS = 2, MAX_LV = 2;
export const SKILLS = [
  { id: 'heart', name: 'BIG HEART', icon: '♥', what: 'one more heart' },
  { id: 'shield', name: 'BEAN SKIN', icon: '◆', what: 'the first hit in every stage does nothing' },
  { id: 'legs', name: 'SPRING LEGS', icon: '▲', what: 'jump higher, run and fly faster' },
  { id: 'arms', name: 'LONG ARMS', icon: '↔', what: 'grab hungry guys from further away' },
  { id: 'bomb', name: 'BOOM BEAN', icon: '✹', what: 'powerbombs hit harder and go nuclear sooner' },
  { id: 'sling', name: 'HEAVY DUDE', icon: '●', what: 'the fat dude smashes harder in space, and the perfect sling is easier' },
  { id: 'mode', name: 'SLOW BURN', icon: '✦', what: 'pode mode and space combos last longer' },
  { id: 'crumbs', name: 'SIDE OF BEANS', icon: '▣', what: 'towers cost less and you start with more crumbs' },
];
export const noPerks = () => Object.fromEntries(SKILLS.map((s) => [s.id, 0]));
export const roundOf = (cycle) => (cycle % ROUNDS) + 1;
export const plusOf = (cycle) => Math.floor(cycle / ROUNDS);
/** the story's last level is the one after round 4 */
export const isFinale = (cycle) => cycle % ROUNDS === ROUNDS - 1;
export const maxHearts = (perks) => 3 + (perks?.heart || 0);
export const roundLabel = (cycle) => [cycle % ROUNDS ? `round ${roundOf(cycle)}` : '', plusOf(cycle) ? `NG+${plusOf(cycle)}` : ''].filter(Boolean).join(' · ');
/** the space stage's tuning with his skills on top */
export const spaceTune = (tune, perks = {}) => ({ ...tune, perfectWindow: (tune.perfectWindow || 0.45) + 0.12 * (perks.sling || 0), comboWindow: (tune.comboWindow || 2.6) + 0.9 * (perks.mode || 0) });
export const openSkills = (perks) => SKILLS.filter((s) => (perks[s.id] || 0) < MAX_LV);

/** the screen. $: the stage's elements. it only knows about picking; the game says what the bean does */
export function createBean({ box, sfx, flash }) {
  const el = (q) => box.querySelector(q), list = el('.bean-list'), go = el('.bean-go'), left = el('.bean-left');
  const o = { open: false, phase: '' }; let t = 0, sel = 0, picked = [], perks = null, done = null, need = PICKS;
  const cards = () => [...list.children];
  function draw() {
    cards().forEach((c, i) => { const on = picked.includes(c.dataset.id); c.classList.toggle('on', on); c.classList.toggle('sel', i === sel); c.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    go.classList.toggle('sel', sel >= cards().length); go.disabled = picked.length < need; const n = need - picked.length;
    left.textContent = n > 0 ? `pick ${n}${picked.length ? ' more' : ''}` : 'good picks';
  }
  function toggle(i) {
    const c = cards()[i]; if (!c) return; sel = i; const id = c.dataset.id;
    if (picked.includes(id)) { picked = picked.filter((x) => x !== id); sfx.whiff(); }
    else { if (picked.length >= need) picked.shift(); picked.push(id); sfx.trick(2 + picked.length); }
    if (picked.length === need) sel = cards().length; // straight to the button, so one more press eats it
    draw();
  }
  function eat() { if (picked.length < need) return; o.open = false; o.phase = ''; box.hidden = true; const p = { ...perks }; for (const id of picked) p[id] = Math.min(MAX_LV, (p[id] || 0) + 1); const f = done; done = null; f(p, [...picked]); }
  function toPick() { if (o.phase !== 'got') return; o.phase = 'pick'; box.classList.add('pick'); sel = 0; draw(); sfx.wave(); }
  o.show = (have, cb) => {
    perks = { ...noPerks(), ...have }; done = cb; picked = []; t = 0; sel = 0; const can = openSkills(perks); need = Math.min(PICKS, can.length);
    list.replaceChildren(...can.map((s, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.id = s.id; b.className = 'bean-card';
      const ic = document.createElement('i'), n = document.createElement('b'), w = document.createElement('span'); ic.textContent = s.icon; n.textContent = s.name + (perks[s.id] ? ' II' : ''); w.textContent = s.what; b.append(ic, n, w);
      b.addEventListener('click', () => { b.blur(); toggle(i); }); return b;
    }));
    el('.bean-none').hidden = need > 0; o.open = true; o.phase = 'got'; box.classList.remove('pick'); box.hidden = false; draw(); sfx.nuke(); flash('#fff3b0', 1500);
  };
  o.hide = () => { o.open = false; o.phase = ''; box.hidden = true; done = null; };
  /** the reveal holds for a moment on its own, then moves on by itself */
  o.step = (dt) => { if (!o.open) return; t += dt; if (o.phase === 'got' && t > 5.5) toPick(); };
  const next = () => { if (o.phase === 'got' && t > 1.3) toPick(); };
  const cols = () => { const c = cards(); if (c.length < 2) return 1; const y = c[0].offsetTop; return Math.max(1, c.filter((x) => x.offsetTop === y).length); };
  const move = (dx, dy) => { const n = cards().length, k = cols(); if (sel >= n) { if (dy < 0 || dx < 0) sel = n - 1; } else if (dy > 0 && sel + k >= n) sel = n; else sel = Math.max(0, Math.min(n, sel + dx + dy * k)); (cards()[sel] || go).scrollIntoView?.({ block: 'nearest' }); draw(); };
  const press = () => { if (o.phase === 'got') { next(); return; } if (sel >= cards().length) eat(); else toggle(sel); };
  o.key = (e) => {
    const c = e.code; if (c === 'Enter' || c === 'Space' || c === 'KeyE' || c === 'KeyJ') press();
    else if (o.phase === 'pick') { if (c === 'ArrowLeft' || c === 'KeyA') move(-1, 0); else if (c === 'ArrowRight' || c === 'KeyD') move(1, 0); else if (c === 'ArrowUp' || c === 'KeyW') move(0, -1); else if (c === 'ArrowDown' || c === 'KeyS') move(0, 1); else return; }
    else return; e.preventDefault();
  };
  o.pad = (p) => { if (p.a || p.start || p.x) press(); else if (o.phase === 'pick') { if (p.left) move(-1, 0); if (p.right) move(1, 0); if (p.up) move(0, -1); if (p.down) move(0, 1); } };
  el('.bean-got').addEventListener('click', next); go.addEventListener('click', () => { go.blur(); if (o.phase === 'pick') eat(); });
  return o;
}
