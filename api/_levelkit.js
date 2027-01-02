// powerbomb levels as data: what a level can be made of, how one is checked, and the two built-in ones. pode designs levels in
// this format (api/_levels.js), bots playtest them, and the game (src/pb/arena.js, src/pb/siege.js) plays exactly the same data.
//   arena   the 3D level: run round a floor full of hungry guys, throw them through the glass tables, then the boss table
//   siege   the top-down level: hungry guys march down a path to eat pode, you build towers and fight beside them, then the boss
// in every level the guys are big and hungry, and the last thing standing is a glass table
export const THEMES = {
  showroom: { label: 'glass showroom', floor: '#c9b48a', floor2: '#b89f72', wall: '#6d4c8d', sky: '#1a1030', accent: '#ffd21c' },
  kitchen: { label: 'giant kitchen', floor: '#e9e2d0', floor2: '#8fb4a6', wall: '#b5533c', sky: '#2b1a14', accent: '#ff8a4a' },
  yard: { label: 'back yard', floor: '#6fa34a', floor2: '#5d8f3d', wall: '#7a5230', sky: '#152a3a', accent: '#ffe27a' },
  ice: { label: 'frozen lake', floor: '#cfeaf5', floor2: '#a9d3e6', wall: '#5b86b0', sky: '#0b1a2e', accent: '#9ff0f0' },
  lava: { label: 'hot rocks', floor: '#5a3430', floor2: '#48282a', wall: '#a8401e', sky: '#1c0806', accent: '#ff6a2a' },
  void: { label: 'hypercube floor', floor: '#3a2a66', floor2: '#2c2052', wall: '#7a4bd0', sky: '#07050f', accent: '#ff8fc0' },
};
export const TWISTS = {
  arena: { none: 'nothing special', ice: 'the floor is ice: pode slides', lowgrav: 'low gravity: huge floaty jumps', wind: 'a wind that pushes him about and keeps turning', dark: 'the lights are out: only what is near pode shows, and what is hiding is heard (a hiss for a guy, a chime for glass, from the side it is on)' },
  siege: { none: 'nothing special', rush: 'the guys walk faster but drop more crumbs', night: 'it is dark: every tower sees less far', ice: 'the path is icy: guys slide faster, slows work better', feast: 'more guys than usual, each a bit weaker' },
};
export const ABILITIES = { none: 'just hungry', charge: 'sprints at pode in bursts', splits: 'breaks into two small ones when he goes down', armored: 'shrugs off light hits: spins only shove him, beans do half', bouncy: 'springs back up once. a grabby plant (or anything that slows) catches him one time and holds him still for a moment, then he pulls loose and nothing slows him again' };
export const BOSS_MOVES = { arena: { stomp: 'a shockwave along the floor: jump it', rain: 'glass rains on marked circles', charge: 'rushes at pode, then has to catch its breath', babies: 'little walking tables' }, siege: { babies: 'drops little tables', shield: 'shuts out the bean cannons for a moment', stun: 'rattles the nearest tower so it stops', shards: 'throws glass shards: each spot flashes a red outline for a second before one lands. pode can step out of it; a tower it hits stops for a bit' } };
export const EFFECTS = { none: 'plain damage', slow: 'slows', splash: 'hits everyone close to the target', glass: 'triple damage to glass', stun: 'stops a guy for half a second now and then' };
export const KINDS = {
  eater: { id: 'eater', name: 'hungry guy', size: 1, speed: 1, hp: 1, ability: 'none' },
  runner: { id: 'runner', name: 'late for dinner', size: 0.78, speed: 1.65, hp: 0.6, ability: 'none' },
  big: { id: 'big', name: 'second helping', size: 1.45, speed: 0.68, hp: 2.6, ability: 'none' },
};
/** what you can build in a siege */
export const TOWERS = {
  beans: { id: 'beans', name: 'bean cannon', cost: 50, dmg: 5, rate: 0.55, range: 3.4, effect: 'none', color: '#d9a52e' },
  plant: { id: 'plant', name: 'grabby plant', cost: 60, dmg: 2, rate: 0.5, range: 2.6, effect: 'slow', color: '#3f9a45' },
  speaker: { id: 'speaker', name: 'loud speaker', cost: 90, dmg: 6, rate: 1.2, range: 2.5, effect: 'pulse', color: '#8a4ad9' },
  sling: { id: 'sling', name: 'guy sling', cost: 120, dmg: 20, rate: 2.1, range: 5, effect: 'glass', color: '#d94a3a' },
};
export const SIEGE = { w: 20, h: 12 };
/** looks that are all clearly different people, dealt out in turn so a crowd is never one man copied */
const LOOKS = [...'abcdefghijkl'].map((_, i) => ((i * 7 + 3) * 178956971 + i * 40503) % 2147480000);
export const lookFor = (n) => LOOKS[Math.abs(n) % LOOKS.length];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (v, lo, hi, d) => { const n = Number(v); return v != null && v !== '' && Number.isFinite(n) ? clamp(n, lo, hi) : d; };
const r2 = (v) => Math.round(v * 100) / 100;
// words that never belong on a public level: his body is never called an animal, nothing about money, nothing hidden
const NO = /\b(frogs?|toads?|amphibian|wallets?|token|price|bet|gambl\w*|casino|evil|shadow|annex|backrooms?|door|init|werner|persistent observer|kill\w*|suicid\w*|nazi\w*|fatt?y|fatties|slur)\b|https?:|\$/i;
export const okText = (s) => !NO.test(String(s || ''));
/** which word it was */
export const offWord = (s) => (String(s || '').match(NO) || [''])[0];
const text = (v, n, d = '') => { const s = typeof v === 'string' ? v.replace(/[<>{}`]/g, '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, n) : ''; return s && okText(s) ? s : d; };
const pick = (v, o, d) => (Object.prototype.hasOwnProperty.call(o, v) ? v : d);
export const rng = (seed) => { let s = (Math.floor(Math.abs(seed)) % 2147483646) + 1; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; };

function cleanKinds(raw) {
  const out = [];
  for (const k of (Array.isArray(raw) ? raw : []).slice(0, 3)) {
    const name = text(k?.name, 28); if (!name) continue;
    const id = `k${out.length}`, size = r2(num(k.size, 0.6, 1.8, 1));
    // big ones can't also be fast: speed and toughness share a budget
    out.push({ id, key: text(k.id, 20) || name, name, size, speed: r2(Math.min(num(k.speed, 0.5, 2, 1), 2.4 - size)), hp: r2(num(k.hp, 0.4, 5, 1)), ability: pick(k.ability, ABILITIES, 'none') });
  }
  return out;
}
const kindId = (v, kinds) => { const s = String(v || '').toLowerCase().trim(); return KINDS[s] ? s : kinds.find((k) => k.id === s || k.key === s || k.name === s)?.id || 'eater'; };
/** every kind a level uses, by id */
export const kindsOf = (L) => ({ ...KINDS, ...Object.fromEntries((L.kinds || []).map((k) => [k.id, k])) });
/** every tower a siege offers, by id */
export const towersOf = (L) => (L.special ? { ...TOWERS, special: L.special } : TOWERS);

/** what a patch of the path can be */
export const FLOORS = { slick: 'slick: guys slide over it much faster', rough: 'rough: guys wade through it slowly' };
export const GRIP = { slick: 1.5, rough: 0.62 };
/** how far a point is from the path */
export function pathDist(path, x, y) {
  let best = 1e9;
  for (let i = 1; i < path.length; i++) { const [ax, ay] = path[i - 1], [bx, by] = path[i], dx = bx - ax, dy = by - ay, u = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1); best = Math.min(best, Math.hypot(x - ax - dx * u, y - ay - dy * u)); }
  return best;
}
export function pathLen(path) { let l = 0; for (let i = 1; i < path.length; i++) l += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); return l; }

/** any level he (or anyone) wrote, made safe and playable, or null when there isn't a level in it */
export function cleanLevel(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const mode = raw.mode === 'siege' ? 'siege' : raw.mode === 'arena' ? 'arena' : null, name = text(raw.name, 34); if (!mode || !name) return null;
  const kinds = cleanKinds(raw.kinds), L = { mode, name, blurb: text(raw.blurb, 140), theme: pick(raw.theme, THEMES, mode === 'arena' ? 'showroom' : 'yard'), twist: pick(raw.twist, TWISTS[mode], 'none'), kinds };
  const b = raw.boss || {}, moves = [...new Set((Array.isArray(b.moves) ? b.moves : []).filter((m) => BOSS_MOVES[mode][m]))].slice(0, 4);
  L.boss = { name: text(b.name, 34, 'the glass table'), hp: 0, speed: r2(num(b.speed, 0.6, 1.6, 1)), moves: moves.length ? moves : Object.keys(BOSS_MOVES[mode]).slice(0, 2) };
  if (!/table|glass/.test(L.boss.name)) L.boss.name = `${L.boss.name.length > 28 ? L.boss.name.slice(0, 28).replace(/\s+\S*$/, '') : L.boss.name} table`; // the big bad is always a glass table
  const groups = (g, top) => (Array.isArray(g) ? g : []).slice(0, 4).map((q) => ({ k: kindId(q?.k ?? q?.kind, kinds), n: Math.round(num(q?.n, 1, top, 3)) }));
  if (mode === 'arena') {
    L.size = r2(num(raw.size, 9, 15, 12)); L.boss.hp = Math.round(num(b.hp, 8, 36, 16));
    L.blocks = (Array.isArray(raw.blocks) ? raw.blocks : []).slice(0, 8).map((q) => (Array.isArray(q) ? [r2(num(q[0], -L.size + 2, L.size - 2, 0)), r2(num(q[1], -L.size + 2, L.size - 2, 0)), r2(num(q[2], 0.8, 5, 1.5)), r2(num(q[3], 0.8, 5, 1.5))] : null)).filter((q) => q && Math.hypot(Math.max(0, Math.abs(q[0]) - q[2] / 2), Math.max(0, Math.abs(q[1]) - q[3] / 2)) > 2.2); // the middle, where he starts, stays clear
    L.waves = (Array.isArray(raw.waves) ? raw.waves : []).slice(0, 5).map((w) => { const g = groups(w?.guys, 6); let left = 9; return { tables: Math.round(num(w?.tables, 1, 6, 2)), hp: Math.round(num(w?.hp, 1, 4, 1)), guys: (g.length ? g : [{ k: 'eater', n: 3 }]).map((q) => { const n = Math.min(q.n, left); left -= n; return { k: q.k, n }; }).filter((q) => q.n > 0) }; });
    if (L.waves.length < 2) return null;
  } else {
    const path = (Array.isArray(raw.path) ? raw.path : []).slice(0, 12).filter((p) => Array.isArray(p) && Number.isFinite(+p[0]) && Number.isFinite(+p[1])).map((p) => [r2(clamp(+p[0], 0, SIEGE.w)), r2(clamp(+p[1], 1, SIEGE.h - 1))]).filter((p, i, a) => !i || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) >= 1);
    if (path.length < 3 || pathLen(path) < 18) return null;
    L.path = path; L.boss.hp = Math.round(num(b.hp, 200, 4000, 900)); L.crumbs = Math.round(num(raw.crumbs, 90, 320, 160)); L.bites = Math.round(num(raw.bites, 5, 15, 10));
    // where he can build: off the path but close enough to matter, and not on top of each other. short of six, more are found
    const spots = [], fit = (x, y) => x >= 0.8 && x <= SIEGE.w - 0.8 && y >= 0.8 && y <= SIEGE.h - 0.8 && pathDist(path, x, y) >= 1.15 && spots.every((s) => Math.hypot(s[0] - x, s[1] - y) >= 1.6) && Math.hypot(path.at(-1)[0] - x, path.at(-1)[1] - y) > 1.6;
    for (const s of (Array.isArray(raw.spots) ? raw.spots : []).slice(0, 12)) if (Array.isArray(s) && fit(+s[0], +s[1]) && pathDist(path, +s[0], +s[1]) < 4) spots.push([r2(+s[0]), r2(+s[1])]);
    for (let d = 1.4; spots.length < 8 && d < 3; d += 0.5) for (let i = 0; i < 60 && spots.length < 8; i++) { const x = r2(1 + ((i * 7.3) % 18)), y = r2(1 + ((i * 3.7) % 10)); const q = pathDist(path, x, y); if (q >= d - 0.25 && q <= d + 0.45 && fit(x, y)) spots.push([x, y]); }
    L.spots = spots; if (spots.length < 5) return null;
    L.waves = (Array.isArray(raw.waves) ? raw.waves : []).slice(0, 10).map((w) => { const g = groups(w?.guys, 24); return { guys: g.length ? g : [{ k: 'eater', n: 6 }], gap: r2(num(w?.gap, 0.35, 2, 0.9)) }; });
    if (L.waves.length < 4) return null;
    // patches of floor along the path, as shares of its length, each from a wave on. they never overlap, and never cover the last bit before pode
    L.floor = []; for (const q of (Array.isArray(raw.floor) ? raw.floor : []).slice(0, 5)) { const kind = FLOORS[q?.kind] ? q.kind : null, a = r2(num(q?.from, 0, 0.9, 0)), z = r2(num(q?.to, 0, 0.94, 0)); if (!kind || (z - a) * pathLen(path) < 1.2 || z - a > 0.4 || L.floor.some((o) => a < o.to && z > o.from)) continue; L.floor.push({ kind, from: a, to: z, wave: Math.round(num(q.wave, 1, L.waves.length, 1)) }); }
    if (!L.floor.length) delete L.floor;
    const sh = Math.round(num(raw.shards, 0, 3, 0)); if (sh) L.shards = sh;
    const s = raw.special, sn = text(s?.name, 26);
    if (sn) { // his own tower: what it costs follows from what it does, so none is a bargain or a dud
      const T = { id: 'special', name: sn, dmg: r2(num(s.dmg, 1, 30, 8)), rate: r2(num(s.rate, 0.4, 3, 1)), range: r2(num(s.range, 1.8, 5.5, 3)), effect: pick(s.effect, EFFECTS, 'none'), color: THEMES[L.theme].accent, note: text(s.note, 90) };
      const worth = (T.dmg / T.rate) * (0.55 + T.range / 7) * ({ none: 1, slow: 1.7, splash: 1.8, glass: 1.35, stun: 1.6 }[T.effect]); T.cost = Math.round(clamp(20 + worth * 5.2, 40, 220) / 5) * 5; L.special = T;
    }
  }
  return L;
}

export const DEFAULTS = [
  cleanLevel({ mode: 'arena', name: 'the glass showroom', blurb: 'a shop floor full of tables. the staff are hungry. the floor model has legs.', theme: 'showroom', size: 12, blocks: [[-6, -5, 3, 1.2], [6, -5, 3, 1.2], [-6, 5, 1.2, 3], [6, 5, 1.2, 3]],
    waves: [{ tables: 2, hp: 1, guys: [{ k: 'eater', n: 3 }] }, { tables: 3, hp: 2, guys: [{ k: 'eater', n: 3 }, { k: 'runner', n: 1 }] }, { tables: 4, hp: 2, guys: [{ k: 'eater', n: 3 }, { k: 'runner', n: 1 }, { k: 'big', n: 1 }] }], boss: { name: 'the floor model table', hp: 22, speed: 1, moves: ['stomp', 'rain', 'charge'] } }),
  cleanLevel({ mode: 'siege', name: 'dinner rush', blurb: 'they heard pode was home. build something before they get to him.', theme: 'yard', crumbs: 170, bites: 10, path: [[0, 3], [5, 3], [5, 8.5], [10.5, 8.5], [10.5, 3], [16, 3], [16, 8.5], [18.5, 8.5]], spots: [[3, 5], [7, 6.5], [7, 2], [8.5, 5], [12.5, 6], [12.5, 1.4], [14, 4.8], [8, 10.4], [13.7, 8.8], [17.8, 5.6]],
    waves: [{ guys: [{ k: 'eater', n: 6 }], gap: 1.2 }, { guys: [{ k: 'eater', n: 9 }], gap: 0.9 }, { guys: [{ k: 'runner', n: 9 }], gap: 0.6 }, { guys: [{ k: 'eater', n: 8 }, { k: 'big', n: 3 }], gap: 0.9 }, { guys: [{ k: 'runner', n: 10 }, { k: 'big', n: 4 }], gap: 0.7 }, { guys: [{ k: 'eater', n: 14 }, { k: 'big', n: 6 }], gap: 0.6 }], boss: { name: 'the dining table', hp: 1500, speed: 1, moves: ['babies', 'stun'] } }),
].map((L) => ({ ...L, id: `base-${L.mode}`, by: 'dev' }));
