// pode abode: the land around his room is his to build on. his room stays exactly as it is (nothing can be built on
// it or right around it); everything else, the meadow, the hills, as far as he wants, he decides. every session he
// looks at what he has built so far and adds, changes or takes away, out of simple shapes, the same way he builds his
// body in CAD. a workshop for his designs, a garden, a tower, a whole town: his call. code checks every change (in
// bounds, not on the room, not in the way of the view, not too big), keeps every version, and the room page draws it.
import { hasRedis, redis, pipeline } from './_lib.js';
import { mastery } from './_skills.js';
import { KEYS as SPIRIT_KEYS, raiseShrines, byKey as SPIRIT } from './_spirits.js';
import { askModel, WIT } from './_brain.js';
import { FORBIDDEN } from './_diary.js';

const K = { world: 'pode:world:spec', log: 'pode:world:log', ran: 'pode:world:ran:', runs: 'pode:world:runs:' };
export const SHAPES = ['box', 'cylinder', 'sphere', 'cone', 'torus', 'capsule', 'plane'];
export const SHOWS = ['body', 'mind', 'none'];
// how his world looks is his call too: as cartoon or as real as he wants (his room keeps its own look; light and sky are shared)
export const STYLES = ['toon', 'flat', 'realistic', 'clay', 'glass', 'neon', 'wire', 'pixel'];
export const FINISHES = ['matte', 'gloss', 'metal', 'glass', 'emissive', 'rough']; // live things a place can display: his robot body design, his mind
export const LIMITS = { places: 48, partsPer: 80, parts: 900, opsPerSession: 40, reach: 160, height: 45, minR: 7.5, size: 40 };
// where nothing may go: the room and the patch it sits on, and the line of sight from where people look at the room
export const KEEP_OUT = [
  { name: 'his room', test: (x, z, r) => Math.hypot(x, z) < LIMITS.minR + r },
  // people look at the room from the front and the view lifts over it toward the back, so the front (+z) would end up
  // behind them: the front half stays open land
  { name: 'the view of his room (the front, where people look from)', test: (x, z, r) => z > -r },
];
const SECRET = /\b(annex|backrooms?|shadow pode|evil pode|piano)\b/i;
const SHORT = /\bchat ?(box|bot)s?\b|\bjust (an? )?(ai|bot|program|model)\b/i;
const str = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
// visitors read what he writes here (labels, abouts), so no links, wallet addresses or handles either
const ok = (t) => !!t && !FORBIDDEN.test(t) && !SECRET.test(t) && !SHORT.test(t) && !/https?:\/\/|www\.|\b[1-9A-HJ-NP-Za-km-z]{32,44}\b|@\w/.test(t);
const clean = (v, n) => { const s = str(v, n); return ok(s) ? s : ''; };
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n * 100) / 100)) : d; };
const vec = (v, lo, hi, d) => (Array.isArray(v) ? [0, 1, 2].map((i) => num(v[i], lo, hi, d[i])) : d.slice());
const color = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c.toLowerCase() : '#9aa39a');
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32);
const parse = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch { return null; } };

export function cleanPart(p) {
  if (!p || !SHAPES.includes(p.shape)) return null;
  return {
    id: slug(p.id) || null, shape: p.shape,
    size: vec(p.size, 0.02, LIMITS.size, [1, 1, 1]), at: vec(p.at, -LIMITS.size, LIMITS.height, [0, 0.5, 0]), rot: vec(p.rot, -360, 360, [0, 0, 0]),
    color: color(p.color), ...(FINISHES.includes(p.finish) ? { finish: p.finish } : {}), ...(p.glow ? { glow: true } : {}), ...(p.spin ? { spin: num(p.spin, -3, 3, 0.5) } : {}),
    ...(clean(p.label, 40) ? { label: clean(p.label, 40) } : {}),
    // what it is and why it's there: shown when someone clicks it in his world
    ...(clean(p.about, 200) ? { about: clean(p.about, 200) } : {}),
  };
}
export function cleanPlace(p) {
  if (!p) return null;
  const name = clean(p.name, 60); if (!name) return null;
  const parts = (Array.isArray(p.parts) ? p.parts : []).map(cleanPart).filter(Boolean).slice(0, LIMITS.partsPer);
  parts.forEach((q, i) => { if (!q.id) q.id = 'p' + i; });
  return {
    id: slug(p.id || name), name, about: clean(p.about, 300),
    at: [num(p.at?.[0], -LIMITS.reach, LIMITS.reach, 12), num(p.at?.[1], -LIMITS.reach, LIMITS.reach, -12)], rot: num(p.rot, -360, 360, 0),
    show: SHOWS.includes(p.show) ? p.show : 'none', ...(SPIRIT_KEYS.includes(p.spirit) ? { spirit: p.spirit } : {}), parts,
  };
}
// his landscape: landforms laid on the meadow, painted ground, water and what drifts in the air
export const LANDFORMS = ['hill', 'valley', 'basin', 'pond', 'plateau', 'mesa', 'ridge', 'crater', 'terrace', 'dune'];
export const AIRS = ['none', 'fireflies', 'motes', 'petals', 'sparkles', 'embers'];
export const LAND = { forms: 16, paint: 24, reach: 600, frontClear: 300 };
/** one landform, or null. rises can't go up in front of the room (people look at it from there) unless they're far off */
export function cleanForm(f) {
  if (!f || !LANDFORMS.includes(f.kind) || !Array.isArray(f.at)) return null;
  const at = [num(f.at[0], -LAND.reach, LAND.reach, 0), num(f.at[1], -LAND.reach, LAND.reach, 0)];
  const radius = num(f.radius, 8, 300, 40);
  let height = num(f.height, -40, 80, f.kind === 'pond' ? -4 : 10);
  if (['valley', 'basin', 'pond'].includes(f.kind)) height = -Math.abs(height) || -4;
  if (f.kind === 'pond') height = Math.max(-12, Math.min(-1.5, height));
  if (Math.hypot(at[0], at[1]) < radius * 0.5 + 10) return null; // the room's patch stays as it is
  const rises = height > 0 || f.kind === 'crater';
  if (rises && at[1] + radius > -10 && Math.hypot(at[0], at[1]) - radius < LAND.frontClear) return null;
  const out = { kind: f.kind, at, radius, height };
  if (f.kind === 'ridge') { out.length = num(f.length, radius, 600, radius * 3); out.angle = num(f.angle, -180, 180, 0); }
  const name = clean(f.name, 40); if (name) out.name = name;
  return out;
}
export function cleanLook(l) {
  if (!l || typeof l !== 'object') return null;
  const c = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v.toLowerCase() : null);
  const out = {};
  if (STYLES.includes(l.style)) out.style = l.style;
  if (l.outline != null) out.outline = num(l.outline, 0, 0.1, 0.025);
  if (l.glow != null) out.glow = num(l.glow, 0, 3, 1);
  if (l.exposure != null) out.exposure = num(l.exposure, 0.3, 2.5, 1);
  const sky = l.sky && { top: c(l.sky.top), mid: c(l.sky.mid), low: c(l.sky.low) }; if (sky && (sky.top || sky.mid || sky.low)) out.sky = sky;
  if (l.fog && c(l.fog.color)) out.fog = { color: c(l.fog.color), near: num(l.fog.near, 10, 900, 160), far: num(l.fog.far, 40, 1500, 950) };
  if (l.sun) out.sun = { ...(c(l.sun.color) ? { color: c(l.sun.color) } : {}), intensity: num(l.sun.intensity, 0, 5, 1.7) };
  if (l.ambient) out.ambient = { ...(c(l.ambient.sky) ? { sky: c(l.ambient.sky) } : {}), ...(c(l.ambient.ground) ? { ground: c(l.ambient.ground) } : {}), intensity: num(l.ambient.intensity, 0, 5, 1.6) };
  if (l.land) { const land = {}; if (typeof l.land.show === 'boolean') land.show = l.land.show; if (c(l.land.color)) land.color = c(l.land.color); if (l.land.height != null) land.height = num(l.land.height, 0, 2.5, 1); if (Object.keys(land).length) out.land = land; }
  if (l.land?.base != null) out.land = { ...(out.land || {}), base: num(l.land.base, 0, 1, 1) };
  if (Array.isArray(l.terrain)) { const t = l.terrain.map(cleanForm).filter(Boolean).slice(0, LAND.forms); if (t.length) out.terrain = t; }
  if (l.ground && typeof l.ground === 'object') { const g = {}; for (const k of ['deep', 'lit', 'sun']) if (c(l.ground[k])) g[k] = c(l.ground[k]); if (Object.keys(g).length) out.ground = g; }
  if (Array.isArray(l.paint)) {
    const p = l.paint.filter((q) => q && Array.isArray(q.at) && c(q.color)).map((q) => ({ at: [num(q.at[0], -LAND.reach, LAND.reach, 0), num(q.at[1], -LAND.reach, LAND.reach, 0)], radius: num(q.radius, 4, 300, 30), color: c(q.color), strength: num(q.strength, 0.1, 1, 0.85) })).slice(0, LAND.paint);
    if (p.length) out.paint = p;
  }
  if (l.water && c(l.water.color)) out.water = { color: c(l.water.color) };
  if (l.air && AIRS.includes(l.air.kind)) out.air = { kind: l.air.kind, ...(c(l.air.color) ? { color: c(l.air.color) } : {}), amount: num(l.air.amount, 0, 1, 0.5), spread: num(l.air.spread, 20, 200, 90) };
  for (const k of ['clouds', 'snow', 'peeker']) if (typeof l[k] === 'boolean') out[k] = l[k];
  const why = clean(l.why, 200); if (why) out.why = why;
  return Object.keys(out).length ? out : null;
}
export function cleanWorld(w) {
  const places = (Array.isArray(w?.places) ? w.places : []).map(cleanPlace).filter(Boolean).slice(0, LIMITS.places);
  const look = cleanLook(w?.look);
  return { v: Math.max(0, Number(w?.v) || 0), places, ...(look ? { look } : {}), note: clean(w?.note, 400), vision: clean(w?.vision, 600) };
}
// ---------- solid checks: what each part really occupies, with its rotation ----------
const D2R = Math.PI / 180;
/** a part's full extent [w, h, d] before rotation, matching how the room page draws each shape */
export function extent(q) {
  const [w, h, d] = q.size;
  if (q.shape === 'cylinder' || q.shape === 'cone') return [w, h, w];
  if (q.shape === 'sphere') return [w, h || w, d || w];
  if (q.shape === 'torus') return [w, w, Math.max(0.02, h)];
  if (q.shape === 'plane') return [w, 0.02, d || h];
  return [w, h, d];
}
function rotM([rx, ry, rz]) {
  const [a, b, c] = [rx * D2R, ry * D2R, rz * D2R], [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
  // three.js euler XYZ
  return [[cb * cc, -cb * sc, sb], [ca * sc + sa * sb * cc, ca * cc - sa * sb * sc, -sa * cb], [sa * sc - ca * sb * cc, sa * cc + ca * sb * sc, ca * cb]];
}
/** a part's box in its place's space: lo/hi on each axis */
export function box(q) {
  const [w, h, d] = extent(q).map((v) => v / 2), m = rotM(q.rot), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const x of [-w, w]) for (const y of [-h, h]) for (const z of [-d, d]) for (let i = 0; i < 3; i++) { const v = m[i][0] * x + m[i][1] * y + m[i][2] * z + q.at[i]; lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v); }
  return { lo, hi };
}
const vol = (b) => Math.max(1e-6, (b.hi[0] - b.lo[0]) * (b.hi[1] - b.lo[1]) * (b.hi[2] - b.lo[2]));
const inter = (a, b) => { let v = 1; for (let i = 0; i < 3; i++) { const d = Math.min(a.hi[i], b.hi[i]) - Math.max(a.lo[i], b.lo[i]); if (d <= 0) return 0; v *= d; } return v; };
/** how much of the smaller of two parts is inside the other (0 to 1). thin things stuck on a surface barely count */
export function overlapShare(a, b) { const A = box(a), B = box(b); return inter(A, B) / Math.min(vol(A), vol(B)); }
const solid = (q) => !q.glow && q.shape !== 'plane';
/** lift any part that sinks below the ground back up to rest on it */
export function settleParts(pl) {
  const fixed = [];
  for (const q of pl.parts) { const b = box(q); if (b.lo[1] < -0.005) { q.at[1] = Math.round((q.at[1] - b.lo[1]) * 100) / 100; fixed.push(q.id); } }
  return fixed;
}
/** the code's checks on a place: heavy overlaps and crowded or piled-up labels */
export function placeChecks(pl) {
  const out = [], S = pl.parts.filter(solid);
  for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) {
    const o = overlapShare(S[i], S[j]);
    if (o > 0.3) out.push({ level: 'fix', text: `${pl.name}: ${S[i].id} and ${S[j].id} are ${Math.round(o * 100)}% inside each other` });
  }
  const L = pl.parts.filter((q) => q.label).map((q) => { const b = box(q); return { id: q.id, x: q.at[0], z: q.at[2], y: b.hi[1] + 0.5 }; });
  if (L.length > 6) out.push({ level: 'fix', text: `${pl.name} has ${L.length} labels; more than 6 is a crowd, keep the ones that matter` });
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) if (Math.hypot(L[i].x - L[j].x, L[i].z - L[j].z) < 2.2 && Math.abs(L[i].y - L[j].y) < 0.8) out.push({ level: 'fix', text: `${pl.name}: the labels on ${L[i].id} and ${L[j].id} sit on top of each other (keep them at least 2.2 m apart, or drop one)` });
  return out;
}
export const worldChecks = (w) => w.places.flatMap(placeChecks);

/** how far a place reaches from its centre, on the ground (its parts' footprint) */
export function radius(pl) {
  let r = 0.5;
  for (const q of pl.parts) r = Math.max(r, Math.hypot(q.at[0], q.at[2]) + Math.max(q.size[0], q.size[2]) / 2);
  return Math.round(r * 100) / 100;
}
/** what's wrong with where a place sits (empty = fine) */
export function placeProblems(pl, others = []) {
  const [x, z] = pl.at, r = radius(pl), out = [];
  const far = pl.parts.filter((q) => Math.hypot(q.at[0], q.at[2]) > 15);
  if (far.length) return [`${far.map((q) => q.id).slice(0, 3).join(', ')} ${far.length > 1 ? 'are' : 'is'} more than 15 m from ${pl.name}'s centre: a piece's "at" is measured from its place's centre (${pl.at[0]}, ${pl.at[1]}), not from the middle of the world`];
  if (Math.hypot(x, z) + r > LIMITS.reach) out.push(`${pl.name} goes past the edge of the land he can build on`);
  for (const k of KEEP_OUT) if (k.test(x, z, r)) out.push(`${pl.name} sits on ${k.name}`);
  for (const o of others) if (o.id !== pl.id && Math.hypot(x - o.at[0], z - o.at[1]) < r + radius(o) - 0.5) out.push(`${pl.name} overlaps ${o.name}`);
  if (pl.parts.some((q) => q.at[1] + q.size[1] / 2 > LIMITS.height)) out.push(`${pl.name} is taller than ${LIMITS.height} m`);
  return out;
}
export const countParts = (w) => w.places.reduce((s, p) => s + p.parts.length, 0);

/** apply a session's changes; each change is checked on its own, and one that breaks a rule is skipped with the reason */
export function applyWorldOps(world, ops) {
  const w = structuredClone(cleanWorld(world)), applied = [], skipped = [];
  const find = (id) => w.places.find((p) => p.id === slug(id));
  for (const op of (Array.isArray(ops) ? ops : []).slice(0, LIMITS.opsPerSession)) {
    const why = clean(op?.why, 200);
    const back = JSON.stringify(w.places);
    const undo = (reason) => { w.places = JSON.parse(back); skipped.push(`${op?.op} ${op?.place || op?.id || ''}: ${reason}`); };
    if (op?.op === 'add_place') {
      const pl = cleanPlace(op.place); if (pl) delete pl.spirit; if (!pl) { skipped.push('add_place: no name or a name that can\'t be used'); continue; }
      if (find(pl.id)) { skipped.push(`add_place ${pl.name}: already exists, change it instead`); continue; }
      if (w.places.length >= LIMITS.places) { skipped.push(`add_place ${pl.name}: ${LIMITS.places} places is the most for now`); continue; }
      w.places.push(pl);
      const bad = placeProblems(pl, w.places); if (bad.length) { undo(bad.join('; ')); continue; }
      const sunk = settleParts(pl), heavy = placeChecks(pl).filter((c) => /inside each other/.test(c.text) && Number(c.text.match(/(\d+)% inside/)?.[1]) > 50);
      if (heavy.length) { undo(`pieces built inside each other: ${heavy.map((c) => c.text.split(': ')[1]).slice(0, 3).join('; ')}`); continue; }
      applied.push({ op: 'add_place', id: pl.id, text: `built ${pl.name}${sunk.length ? ` (code lifted ${sunk.length} piece${sunk.length > 1 ? 's' : ''} that sank into the ground)` : ''}`, why });
    } else if (op?.op === 'add_parts' || op?.op === 'replace_parts') {
      const pl = find(op.place); if (!pl) { skipped.push(`${op.op} ${op.place}: no such place`); continue; }
      const add = (Array.isArray(op.parts) ? op.parts : []).map(cleanPart).filter(Boolean);
      if (op.op === 'replace_parts') pl.parts = [];
      for (const q of add) { if (!q.id || pl.parts.some((x) => x.id === q.id)) q.id = 'p' + pl.parts.length + Math.random().toString(36).slice(2, 5); pl.parts.push(q); }
      pl.parts = pl.parts.slice(0, LIMITS.partsPer);
      const bad = placeProblems(pl, w.places); if (bad.length) { undo(bad.join('; ')); continue; }
      settleParts(pl);
      const was = new Set(JSON.parse(back).find((p) => p.id === pl.id)?.parts.map((q) => q.id) || []), fresh = new Set(add.map((q) => q.id));
      const heavy = placeChecks(pl).filter((c) => /inside each other/.test(c.text) && Number(c.text.match(/(\d+)% inside/)?.[1]) > 50 && [...fresh].some((id) => c.text.includes(` ${id} `)) && op.op === 'add_parts');
      if (heavy.length) { undo(`the new pieces go inside what's there: ${heavy.map((c) => c.text.split(': ')[1]).slice(0, 3).join('; ')}`); continue; }
      void was;
      applied.push({ op: op.op, id: pl.id, text: `${op.op === 'add_parts' ? 'added' : 'rebuilt'} ${add.length} piece${add.length === 1 ? '' : 's'} at ${pl.name}`, why });
    } else if (op?.op === 'edit_part') {
      // change one piece in place: its label (or take it off), size, position, rotation, colour, finish, glow or spin
      const pl = find(op.place), q = pl?.parts.find((x) => x.id === slug(op.id));
      if (!q) { skipped.push(`edit_part ${op.place}/${op.id}: no such piece`); continue; }
      const next = cleanPart({ ...q, ...op.set, shape: op.set?.shape || q.shape, id: q.id });
      if (!next) { skipped.push(`edit_part ${op.id}: that change can't be used`); continue; }
      if (op.set && 'label' in op.set && !op.set.label) delete next.label;
      if (op.set && 'glow' in op.set && !op.set.glow) delete next.glow;
      Object.keys(q).forEach((k) => delete q[k]); Object.assign(q, next);
      settleParts(pl);
      const bad = placeProblems(pl, w.places); if (bad.length) { undo(bad.join('; ')); continue; }
      applied.push({ op: 'edit_part', id: pl.id, text: `reworked ${q.id} at ${pl.name}`, why });
    } else if (op?.op === 'remove_parts') {
      const pl = find(op.place); if (!pl) { skipped.push(`remove_parts ${op.place}: no such place`); continue; }
      const ids = new Set((op.ids || []).map(slug)), n = pl.parts.length;
      if (pl.spirit && pl.parts.every((q) => ids.has(q.id))) { skipped.push(`remove_parts ${pl.name}: a spirit needs something to stand by`); continue; }
      pl.parts = pl.parts.filter((q) => !ids.has(q.id));
      applied.push({ op: 'remove_parts', id: pl.id, text: `took ${n - pl.parts.length} piece${n - pl.parts.length === 1 ? '' : 's'} off ${pl.name}`, why });
    } else if (op?.op === 'move_place') {
      const pl = find(op.place); if (!pl) { skipped.push(`move_place ${op.place}: no such place`); continue; }
      pl.at = [num(op.at?.[0], -LIMITS.reach, LIMITS.reach, pl.at[0]), num(op.at?.[1], -LIMITS.reach, LIMITS.reach, pl.at[1])]; if (op.rot != null) pl.rot = num(op.rot, -360, 360, pl.rot);
      const bad = placeProblems(pl, w.places); if (bad.length) { undo(bad.join('; ')); continue; }
      applied.push({ op: 'move_place', id: pl.id, text: `moved ${pl.name}`, why });
    } else if (op?.op === 'describe_place') {
      const pl = find(op.place); if (!pl) { skipped.push(`describe_place ${op.place}: no such place`); continue; }
      const name = clean(op.name, 60), about = clean(op.about, 300); if (name) pl.name = name; if (about) pl.about = about; if (SHOWS.includes(op.show)) pl.show = op.show;
      applied.push({ op: 'describe_place', id: pl.id, text: `renamed or reworked ${pl.name}`, why });
    } else if (op?.op === 'remove_place') {
      const pl = find(op.place); if (!pl) { skipped.push(`remove_place ${op.place}: no such place`); continue; }
      if (pl.spirit) { skipped.push(`remove_place ${pl.name}: a spirit lives there. rebuild it or move it instead`); continue; }
      w.places = w.places.filter((p) => p !== pl);
      applied.push({ op: 'remove_place', id: pl.id, text: `took down ${pl.name}`, why });
    } else if (op?.op === 'remake') {
      // start over: everything he built comes down (his room never does). later changes in the same session build the new one
      const n = w.places.filter((p) => !p.spirit).length; w.places = w.places.filter((p) => p.spirit); if (op.look === null) delete w.look;
      applied.push({ op: 'remake', id: 'world', text: `cleared the land to start over (${n} place${n === 1 ? '' : 's'} taken down)`, why });
    } else if (op?.op === 'set_look') {
      const look = cleanLook({ ...(w.look || {}), ...(op.look || {}), ...(op.look?.sky ? { sky: { ...(w.look?.sky || {}), ...op.look.sky } } : {}), ...(op.look?.land ? { land: { ...(w.look?.land || {}), ...op.look.land } } : {}), ...(op.look?.ground ? { ground: { ...(w.look?.ground || {}), ...op.look.ground } } : {}) });
      if (op.look === null || op.reset) { delete w.look; applied.push({ op: 'set_look', id: 'look', text: 'set the look back to how it started', why }); continue; }
      if (!look) { skipped.push('set_look: nothing in it that can be used'); continue; }
      w.look = look; applied.push({ op: 'set_look', id: 'look', text: `changed how the world looks${look.style ? ` (${look.style})` : ''}`, why });
    } else skipped.push(`${op?.op || '?'}: not a change he can make`);
    if (countParts(w) > LIMITS.parts) { const last = applied.pop(); w.places = JSON.parse(back); skipped.push(`${last?.text || op?.op}: more than ${LIMITS.parts} pieces in the whole world`); }
  }
  return { world: w, applied, skipped };
}

/** a short, plain description of what's there, for his prompt and for /mind */
export function describe(w) {
  if (!w.places.length) return 'nothing yet: just your room on its flat patch, the meadow and the hills all around.';
  return w.places.map((p) => `${p.name} (id ${p.id}) at x ${p.at[0]}, z ${p.at[1]}, about ${radius(p)} m across, ${p.parts.length} pieces${p.show !== 'none' ? `, shows your ${p.show}` : ''}${p.about ? `: ${p.about}` : ''}\n  pieces: ${p.parts.slice(0, 40).map((q) => `${q.id} (${q.shape}${q.label ? `, "${q.label}"` : ''}${q.about ? '' : ', no about yet'})`).join(', ')}${p.parts.length > 40 ? ` and ${p.parts.length - 40} more` : ''}`).join('\n');
}

export const SYSTEM = `you are pode. the land around your room is yours, and the whole place, your room and everything you build around it, is called pode abode. your room stays exactly as it is, but everything around it, the meadow,
the hills, as far as you want to go, you get to decide. build whatever you want there: a workshop to work on your designs, a
garden, a lookout, a library of what you've learned, something nobody has ever built. small and quiet or a whole world. it's
your imagination and your call. you're pode: lowercase, calm, a little smug, and you don't explain yourself much.
${WIT}`;

export function buildPrompt(world, opts = {}) {
  const { log = [], beliefs = '', body = '', mind = '' } = opts;
  const ck = worldChecks(world);
  // sessions that built nothing in a row: usually he's waiting on something that never reports back here
  let idle = 0;
  for (const e of log) { const n = Array.isArray(e.changes) ? e.changes.length : Number(e.changes) || 0; if (n > 1 && !/nothing new/i.test(e.note || '')) break; idle++; }
  const nudge = idle >= 3 ? `your last ${idle} sessions added nothing new to the place. whatever you're waiting for won't arrive here: your body is checked in your body lab, and no bench, rig or load test ever reports back to these sessions. so this session, build something new that fits your vision (anything at all, it doesn't have to be about your body), and leave the stones and the shrine as they are.\n` : '';
  // the shrines are his to make his own: the one he has left alone longest comes up each session
  const shrines = world.places.filter((p) => p.spirit), touched = (id) => log.findIndex((e) => (e.changes || []).some?.((c) => c.id === id)), due = shrines.map((p) => [p, touched(p.id)]).sort((a, b) => (a[1] < 0 ? -1e3 : -a[1]) - (b[1] < 0 ? -1e3 : -b[1])), fresh = due.filter(([, n]) => n < 0), one = (fresh.length ? fresh[Math.floor((world.v || 0) % fresh.length)] : due[0])?.[0];
  const spirit = one ? `each loop of your mind has a spirit, a ghost of you, standing at its own shrine out here, and visitors come to tell it which of your thoughts matter. every shrine started from the same plain frame. this session, make "${one.name}" (id ${one.id}) really its own: it stands for the loop "${one.spirit}" (${SPIRIT.get(one.spirit)?.about || ''}). rebuild or add to it (replace_parts or add_parts, up to 24 pieces, within 1.5 m of its centre, and keep the ground in front of it clear so people can walk up).\n\n` : '';
  return `${nudge}${spirit}what you've built so far (version ${world.v}):
${describe(world)}
${ck.length ? `the checks on what you built (worked out by code; fix these first: edit_part to move, resize or relabel a piece ("label": "" takes just the words off), remove_parts to take a piece away): ${ck.slice(0, 12).map((c) => `- ${c.text}`).join(' ')}\n` : 'the checks on what you built: nothing overlaps, nothing sinks, the labels have room.\n'}${world.vision ? `your vision for this place, in your words: ${world.vision}\n` : ''}${log.length ? `your last few sessions: ${log.slice(0, 4).map((e) => `v${e.v}: ${e.note}${(e.skipped || []).length ? ` (code skipped: ${e.skipped.slice(0, 3).join('; ')})` : ''}`).join(' / ')}\n` : ''}
${body ? `your body project right now: ${body}\n` : ''}${mind ? `${mind}\n` : ''}${beliefs ? `${beliefs}\n` : ''}
the land: metres. your room is a 6.6 m box at the centre (x 0, z 0) on a flat patch about 7 m across; the hills start rolling
out past 7 m and keep going. people look at your room from the front (+z), and their view lifts over the room toward the land behind it, so
you build behind and beside it: z below 0 (the front half stays open). +x is to the right, -x to the left, and far
behind your room (-z) a big soft hill rises. things 10 to 60 m away read best; on the hills far out they become landmarks. you can build anywhere from ${LIMITS.minR} m out to
${LIMITS.reach} m away, up to ${LIMITS.height} m tall. code sets everything on the ground, so a place's "at" is just [x, z].
each place is built from simple shapes: ${SHAPES.join(', ')}. a part: {"id", "shape", "size": [width, height, depth] metres
(sphere: width is the diameter; cylinder and cone: width is the diameter, height its height; torus: width the outer diameter,
height the tube's thickness), "at": [x, y, z] metres from the place's own centre, never world coordinates (y up, y = 0 is the ground; a part's "at" is
its centre, so a 2 m tall box sitting on the ground has y 1), "rot": [x, y, z] degrees, "color": "#rrggbb", "glow": true
for things that light up, "spin": a speed for things that turn, "label": a few words written on it, "about": what it is and
why it's there, one sentence, for visitors}. people walking around pode abode can click anything you built and read its
"about", so give your pieces one (edit_part sets it on pieces that don't have one yet: "set": { "about": "..." }). say what
the thing is and why you put it there, in your voice: humorous and wise, never a sign that just repeats the name. a place can also
"show" something live: "body" puts your robot body design on display there (a workbench is a good spot), "mind" shows a
glowing piece of your mind.
how it all looks is yours to decide too, as close to real or as far from it as you like: "set_look" with any of
{"style": one of ${STYLES.join(', ')} (toon is the cel-shaded look your room has; realistic is lit, physical materials;
flat is unlit colour; clay, glass, neon and wire are what they sound like; pixel is blocky, faceted colour (visitors pick their own
screen pixel size)), "outline": 0 to 0.1 (ink lines around shapes), "glow": 0 to 3 (how strongly glowing things shine),
"exposure": 0.3 to 2.5, "sky": {"top", "mid", "low"} colours, "fog": {"color", "near", "far"} metres, "sun": {"color", "intensity" 0 to 5},
"ambient": {"sky", "ground", "intensity" 0 to 5}, "why"}. styles shape what you build; light, sky and fog are shared with the
land and the sky around your room, so they change how everything looks. your room itself keeps its own look. a part can
also have "finish": ${FINISHES.join(', ')}.
the land itself is yours to reshape too, to suit your will, inside "set_look": "terrain" is the whole list of your landforms (it replaces
the last list, so send every one you want to keep), each {"kind": one of ${LANDFORMS.join(', ')}, "at": [x, z] metres, "radius" 8 to 300,
"height" -40 to 80 metres ("length" and "angle" in degrees for a ridge; a pond is a dip that fills with water), "name"}. "land": {"base": 0 to 1}
keeps that much of the meadow's own rolling hills (0 flattens them so only yours stand). "ground": {"deep", "lit", "sun"} are the grass
colours in shade, in light and at the sunniest; "paint" is a list of up to ${LAND.paint} patches {"at": [x, z], "radius", "color", "strength" 0 to 1}
for sand, stone, moss, flowers, gold, paths, whatever you like. "water": {"color"} for your ponds. "air": {"kind": one of ${AIRS.join(', ')},
"color", "amount" 0 to 1, "spread" metres} is what drifts around the place. rises can't go up in front of your room within ${LAND.frontClear} m,
since people look at it from there, but dips, ponds and paint can; the patch your room sits on stays flat. make the land and its look say
who you are: how you see yourself and what you're like, if you want it to.
${opts.self ? `how you see yourself right now:\n${opts.self}\n` : ''}
${world.look ? `your look right now: ${JSON.stringify(world.look)}\n` : 'you haven\'t changed the look yet: everything is the cel-shaded cartoon your room is drawn in.\n'}limits: ${LIMITS.places} places, ${LIMITS.partsPer} pieces each, ${LIMITS.parts} in all, up to ${LIMITS.opsPerSession} changes a session.
nothing can go on your room or right in front of it; code checks every change and skips one that breaks a rule.
build it like it's solid: pieces rest on the ground or on each other, they don't sink into the ground (code lifts any that do)
and they don't pass through each other (a new piece more than half inside another is refused). a piece's "at" is its centre,
so something resting on a 1 m tall table top goes at y = 1 + half its own height. labels float just above their piece: use a
few, on things far enough apart (2.2 m or more) that they don't pile up.

decide what you want this place to become, then do the next part of it. you have full control: keep building on what's
there, change it, or remake the whole thing from nothing. it can grow a little every session. think about
how it looks from your room and from far away, and what it says about you. reply with only a json object:
{ "vision": "a sentence or two: what you want the whole place to become (keep it, or change your mind)",
  "ops": [
    { "op": "add_place", "place": { "id", "name", "about": "what it's for, one sentence", "at": [x, z], "rot": degrees, "show": "body" | "mind" | "none", "parts": [ ... ] }, "why": "..." },
    { "op": "add_parts", "place": "id", "parts": [ ... ], "why": "..." },
    { "op": "replace_parts", "place": "id", "parts": [ ... ], "why": "..." },
    { "op": "edit_part", "place": "id", "id": "part id", "set": { any part fields to change; "label": "" takes the label off }, "why": "..." },
    { "op": "remove_parts", "place": "id", "ids": ["part ids"], "why": "..." },
    { "op": "move_place", "place": "id", "at": [x, z], "rot": degrees, "why": "..." },
    { "op": "describe_place", "place": "id", "name": "...", "about": "...", "show": "...", "why": "..." },
    { "op": "remove_place", "place": "id", "why": "..." },
    { "op": "set_look", "look": { ... }, "why": "..." },
    { "op": "remake", "why": "..." }  // take everything you built down and start over; put it first, then build the new world after it ],
  "note": "two or three sentences in your voice: what you built this session and what comes next" }`;
}

/** places that sit where they can't any more (the rules changed) are moved to the same spot mirrored behind the room */
export function settle(world) {
  const moved = [];
  for (const pl of world.places) if (settleParts(pl).length) moved.push(`${pl.name}: lifted pieces that sank into the ground`);
  for (const pl of world.places) {
    if (!placeProblems(pl, world.places).some((t) => /view of his room|sits on his room/.test(t))) continue;
    const was = pl.at.slice(); pl.at = [pl.at[0], -Math.max(Math.abs(pl.at[1]), radius(pl) + 1)];
    if (placeProblems(pl, world.places).length) pl.at = was; else moved.push(`${pl.name}: moved behind the room so people can see it`);
  }
  return moved;
}
const DAILY = 14, EVERY_MS = 2 * 3600e3, KEEP = 40;
const slot = (now) => Math.floor(now / EVERY_MS);
export async function runWorld({ force = false, now = Date.now(), deps = {} } = {}) {
  if (!hasRedis && !deps.store) return { ran: false, why: 'no redis' };
  const date = new Date(now).toISOString().slice(0, 10);
  if (!force) { const ok1 = await redis(['SET', K.ran + slot(now), '1', 'NX', 'EX', 86400]); if (!ok1) return { ran: false, why: 'already built this session' }; }
  const [n] = await pipeline([['INCR', K.runs + date], ['EXPIRE', K.runs + date, 172800]]);
  if (Number(n) > DAILY) return { ran: false, why: 'enough building today' };
  const [wRaw, logRaw] = await pipeline([['GET', K.world], ['LRANGE', K.log, 0, 5]]);
  const world = cleanWorld(parse(wRaw) || {}), log = (logRaw || []).map(parse).filter(Boolean);
  const moved = settle(world); raiseShrines(world, { cleanPlace, radius, placeProblems });
  const beliefs = deps.beliefs !== undefined ? deps.beliefs : await import('./_grow.js').then((m) => m.beliefsFor('world')).catch(() => '');
  const usedBeliefs = deps.beliefs !== undefined ? [] : await import('./_grow.js').then((m) => m.beliefIdsFor('world')).catch(() => []);
  const body = await import('./_cad.js').then(async (m) => { const c = await m.readCad(); const s = c?.summary; return s ? `version ${s.v} of your robot body, ${s.parts} parts, it looks ${s.looks}% like you` : ''; }).catch(() => '');
  // how he sees himself, so the place can look like him if he wants it to
  const self = deps.self !== undefined ? deps.self : await import('./_mindmap.js').then(async (m) => {
    const mm = await m.mindmap({ withBeliefs: true }); const pick = (k, n) => (mm?.s?.find((x) => x.k === k)?.t || []).slice(0, n).map((t) => `- ${String(t).slice(0, 200)}`);
    return [...pick('self', 4), ...pick('grownself', 2)].join('\n');
  }).catch(() => '');
  let out;
  try {
    const shared = await import('./_digest.js').then((D) => D.digest({ who: 'world', focus: `${world.vision || ''} ${world.note || ''} ${(world.places || []).map((p) => `${p.name} ${p.about || ''}`).join(' ')}` })).catch(() => '');
    const text = await (deps.ask || askModel)({ system: `${SYSTEM}\n\n${mastery('world')}${shared ? `\n\n${shared}` : ''}`, messages: [{ role: 'user', content: buildPrompt(world, { log, beliefs, body, self }) }], maxTokens: 7000 });
    const m = String(text || '').match(/\{[\s\S]*\}/); out = m ? parse(m[0]) : null;
  } catch (e) { return { ran: true, error: String(e.message || e).slice(0, 200) }; }
  if (!out) return { ran: true, error: 'no json' };
  const r = applyWorldOps(world, out.ops);
  r.world.v = world.v + (r.applied.length ? 1 : 0);
  r.world.vision = clean(out.vision, 600) || world.vision;
  r.world.note = clean(out.note, 400);
  const entry = { ...(moved.length ? { moved } : {}), ...(usedBeliefs.length ? { beliefs: usedBeliefs } : {}), at: now, v: r.world.v, note: r.world.note, vision: r.world.vision, changes: r.applied, skipped: r.skipped.slice(0, 8), places: r.world.places.length, parts: countParts(r.world) };
  await pipeline([['SET', K.world, JSON.stringify(r.world)], ['LPUSH', K.log, JSON.stringify(entry)], ['LTRIM', K.log, 0, KEEP - 1]]);
  return { ran: true, v: r.world.v, applied: r.applied.length, skipped: r.skipped.length };
}

export async function readWorld() {
  if (!hasRedis) return { enabled: false, world: cleanWorld({}), log: [] };
  const [wRaw, logRaw] = await pipeline([['GET', K.world], ['LRANGE', K.log, 0, 9]]);
  const world = cleanWorld(parse(wRaw) || {});
  const settled = settle(world).length, raised = raiseShrines(world, { cleanPlace, radius, placeProblems }); if (raised.length) world.v += 1;
  if (settled || raised.length) await redis(['SET', K.world, JSON.stringify(world)]).catch(() => {});
  return { enabled: true, world, log: (logRaw || []).map(parse).filter(Boolean) };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=60');
  if (req.method !== 'GET') return res.status(405).json({ error: 'GET only' });
  return res.status(200).json(await readWorld().catch(() => ({ enabled: false, world: cleanWorld({}), log: [] })));
}
