// pode's body animations for his videos, as keyframes: the moves from powerbomb, ready made, and the format he writes his own
// in. pure data and checks, so his writing (api/_xpost.js) and the renderer (tools/pode-video/body/render.js) share it.
//   a clip: { sec, keys: [pose...], guy: [...], guy2: [...], table: { x, smash } }
//   a pose: at (0 to 1 through the clip), x (steps to the side, + is screen right), up (body heights off the floor), turn (spin
//   round, degrees), flip (+ is a front flip, degrees), roll (cartwheel, + is clockwise), squash (under 1 flat, over 1 stretched),
//   arm_l arm_r (0 resting, 1 straight up), out (arms out to the sides), leg_l leg_r (0 folded, 1 kicked out), nod, look, tilt, eyes (-1 to 1)
export const POSE = { x: [-3, 3, 0], up: [0, 4, 0], turn: [-1440, 1440, 0], flip: [-1080, 1080, 0], roll: [-1080, 1080, 0], squash: [0.45, 1.5, 1], arm_l: [0, 1.2, 0], arm_r: [0, 1.2, 0], out: [0, 1, 0], leg_l: [0, 1, 0], leg_r: [0, 1, 0], nod: [-1, 1, 0], look: [-1, 1, 0], tilt: [-1, 1, 0], eyes: [-1, 1, 0] };
export const FIELDS = Object.keys(POSE);
const k = (at, o = {}) => ({ at, ...o }), up2 = { arm_l: 1, arm_r: 1 };
/** a guy's keys: x and up like pode's, roll in degrees, held (carried over pode's head), ko (crosses for eyes) */
export const GAME = {
  walk: { sec: 1.8, help: 'waddles across like in the game', keys: [k(0, { x: -1.6 }), ...[1, 2, 3, 4, 5, 6, 7].map((i) => k(i / 8, { x: -1.6 + i * 0.2, tilt: i % 2 ? 0.8 : -0.8, roll: i % 2 ? 9 : -9, up: i % 2 ? 0.05 : 0, leg_l: i % 2 ? 0.4 : 0, leg_r: i % 2 ? 0 : 0.4 })), k(1)] },
  jump: { sec: 1.4, help: 'crouches, powers up and jumps', keys: [k(0), k(0.25, { squash: 0.62 }), k(0.35, { squash: 1.2, up: 0.2, ...up2 }), k(0.55, { up: 1.1, squash: 1.05, ...up2, leg_l: 0.4, leg_r: 0.4 }), k(0.78, { squash: 0.7 }), k(0.88, { squash: 1.08 }), k(1)] },
  backflip: { sec: 1.6, help: 'a backflip', keys: [k(0), k(0.22, { squash: 0.65 }), k(0.32, { squash: 1.15, up: 0.25, flip: -20, ...up2 }), k(0.55, { up: 1.05, flip: -200, leg_l: 0.7, leg_r: 0.7 }), k(0.76, { up: 0.1, flip: -345 }), k(0.82, { squash: 0.7, flip: -360 }), k(1, { flip: -360 })] },
  frontflip: { sec: 1.6, help: 'a front flip at the camera', keys: [k(0), k(0.22, { squash: 0.65 }), k(0.32, { squash: 1.15, up: 0.25, flip: 15, ...up2 }), k(0.55, { up: 1.05, flip: 200, leg_l: 0.7, leg_r: 0.7 }), k(0.76, { up: 0.1, flip: 345 }), k(0.82, { squash: 0.7, flip: 360 }), k(1, { flip: 360 })] },
  spin_jump: { sec: 1.6, help: 'jumps and spins twice round like a top', keys: [k(0), k(0.2, { squash: 0.65 }), k(0.32, { squash: 1.15, up: 0.3, turn: 60, out: 1 }), k(0.55, { up: 1.1, turn: 420, out: 1 }), k(0.8, { squash: 0.7, turn: 720 }), k(1, { turn: 720 })] },
  powerbomb: { sec: 3.2, help: 'his signature: lifts a hungry guy, flips with him overhead and slams him through the glass table', keys: [k(0, { x: -0.5, ...up2, squash: 0.96 }), k(0.18, { x: -0.5, ...up2, squash: 0.72 }), k(0.26, { x: -0.4, ...up2, up: 0.4, squash: 1.15 }), k(0.42, { x: 0.2, ...up2, up: 1.5, flip: 150 }), k(0.54, { x: 0.7, ...up2, up: 1.2, flip: 360 }), k(0.62, { x: 0.8, arm_l: 0.35, arm_r: 0.35, up: 0.25, flip: 360, squash: 0.85 }), k(0.68, { x: 0.8, up: 0.3, flip: 360, squash: 0.8 }), k(0.82, { x: 0.3, up: 0.35, flip: 360, ...up2, squash: 1.1 }), k(0.9, { flip: 360, ...up2, squash: 0.8 }), k(1, { flip: 360 })],
    guy: [k(0, { held: true }), k(0.55, { held: true }), k(0.62, { x: 1.5, up: 0.12, roll: 95, ko: true }), k(1, { x: 1.6, up: 0.02, roll: 90, ko: true })], table: { x: 1.5, smash: 0.61 } },
  lift: { sec: 2.2, help: 'grabs a hungry guy and heaves him up over his head', keys: [k(0), k(0.3, { arm_l: 0.3, arm_r: 0.3, look: 0.7, squash: 0.85 }), k(0.55, { ...up2, squash: 1.08 }), k(0.75, { ...up2, squash: 0.94, roll: -4 }), k(0.9, { ...up2, roll: 4 }), k(1)], guy: [k(0, { x: 2.6 }), k(0.3, { x: 1.15 }), k(0.5, { held: true }), k(1, { held: true })] },
  throw_guy: { sec: 1.8, help: 'throws a hungry guy clean out of the picture', keys: [k(0, up2), k(0.25, { ...up2, squash: 0.85, roll: -14 }), k(0.42, { arm_l: 0.4, arm_r: 0.5, squash: 1.1, roll: 16, look: 0.6 }), k(0.7, { roll: 4, look: 0.8 }), k(1)], guy: [k(0, { held: true }), k(0.38, { held: true }), k(0.6, { x: 2.4, up: 1.5, roll: 300, ko: true }), k(1, { x: 6.5, up: 0.4, roll: 900, ko: true })] },
  bonk: { sec: 2.2, help: 'throws one hungry guy into another and both go down', keys: [k(0, { ...up2, x: -1.4 }), k(0.2, { ...up2, x: -1.4, roll: -12, squash: 0.88 }), k(0.33, { x: -1.4, arm_l: 0.4, arm_r: 0.5, roll: 14 }), k(0.6, { x: -1.4, ...up2, up: 0.2 }), k(0.75, { x: -1.4, ...up2 }), k(1)], guy: [k(0, { held: true }), k(0.3, { held: true }), k(0.48, { x: 0.5, up: 0.5, roll: 200, ko: true }), k(0.7, { x: 0.4, up: 0, roll: 270, ko: true }), k(1, { x: 0.4, roll: 270, ko: true })], guy2: [k(0, { x: 1.9 }), k(0.47, { x: 1.4 }), k(0.62, { x: 1.8, up: 0.6, roll: 120, ko: true }), k(0.8, { x: 1.9, roll: 90, ko: true }), k(1, { x: 1.9, roll: 90, ko: true })] },
  sling: { sec: 2.6, help: 'super sling: whirls a hungry guy round and round and lets go', keys: [k(0, { out: 1 }), k(0.75, { out: 1, turn: 1080, squash: 1.05 }), k(0.85, { out: 1, turn: 1110, squash: 0.9 }), k(1, { turn: 1080 })], guy: [k(0, { orbit: 0 }), k(0.75, { orbit: 1080 }), k(0.77, { x: 1.5, up: 0.4, roll: 60, ko: true }), k(1, { x: 7, up: 1.6, roll: 700, ko: true })] },
  launch: { sec: 2.4, help: 'the launch gauge is full: blasts off through the ceiling and drops back down', keys: [k(0), k(0.25, { squash: 0.5 }), k(0.32, { squash: 1.4, up: 0.4, ...up2 }), k(0.45, { up: 4, squash: 1.3, ...up2 }), k(0.68, { up: 4, ...up2 }), k(0.8, { up: 0, squash: 0.5, out: 1 }), k(0.88, { squash: 1.15 }), k(1)] },
  chased: { sec: 2.4, help: 'runs for it with two hungry guys right behind him', keys: [k(0, { x: 1.3, look: 0.6 }), ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => k(i * 0.1, { x: 1.3 - i * 0.27, up: i % 2 ? 0.16 : 0, roll: i % 2 ? 10 : -10, ...up2, look: 0.6 })), k(1, { x: 0 })], guy: [k(0, { x: 2.9 }), k(0.9, { x: 0.2 }), k(1, { x: 1.15 })], guy2: [k(0, { x: 4.3 }), k(0.9, { x: 1.5 }), k(1, { x: 2.2 })] },
  belly_bounce: { sec: 1.8, help: 'a hungry guy runs at him and bounces off his belly', keys: [k(0, { look: 0.6 }), k(0.38, { squash: 0.95, look: 0.6 }), k(0.46, { squash: 0.75, x: -0.12 }), k(0.58, { squash: 1.15 }), k(0.75, { ...up2 }), k(1)], guy: [k(0, { x: 3.2 }), k(0.42, { x: 1.1 }), k(0.6, { x: 2.6, up: 0.9, roll: 200, ko: true }), k(0.85, { x: 4.2, up: 0, roll: 450, ko: true }), k(1, { x: 4.2, roll: 450, ko: true })] },
  ragdoll: { sec: 2, help: 'bails: trips, tumbles head over heels and lies there with his legs up', keys: [k(0), k(0.15, { roll: 25, ...up2 }), k(0.32, { up: 0.5, roll: 130, flip: -60, out: 1, leg_l: 1 }), k(0.48, { up: 0.05, roll: 180, squash: 0.8, leg_l: 1, leg_r: 1, out: 1 }), k(0.56, { up: 0.12, roll: 184, leg_l: 0.6, leg_r: 1, out: 1 }), k(0.8, { roll: 180, leg_l: 1, leg_r: 0.5, out: 0.8 }), k(0.92, { up: 0.3, roll: 330, ...up2 }), k(1, { roll: 360 })] },
  breakdance: { sec: 2.2, help: 'drops on his back and spins', keys: [k(0), k(0.18, { roll: 180, up: 0.1, squash: 0.9 }), k(0.8, { roll: 180, turn: 1080, leg_l: 1, leg_r: 1, out: 1 }), k(0.92, { roll: 360, turn: 1080, up: 0.3 }), k(1, { roll: 360, turn: 1080 })] },
  dance: { sec: 1.8, help: 'the victory dance', keys: [k(0), ...[1, 2, 3, 4, 5, 6, 7].map((i) => k(i / 8, { x: i % 2 ? 0.25 : -0.25, up: i % 2 ? 0.12 : 0, roll: i % 2 ? 10 : -10, squash: i % 2 ? 1.06 : 0.9, arm_l: i % 2 ? 1 : 0.2, arm_r: i % 2 ? 0.2 : 1, tilt: i % 2 ? 0.6 : -0.6 })), k(1)] },
};
export const GAME_MOVES = Object.keys(GAME);
export const GAME_HELP = GAME_MOVES.map((m) => `${m} (${GAME[m].help})`).join(', ');
const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : null; };
/** a clip he wrote himself, made safe to play: in range, in order, starting and ending back where he sits (null: nothing usable) */
export function cleanClip(raw) {
  const at = (a) => num(a, 0, 1), keys = (Array.isArray(raw?.keys) ? raw.keys : []).slice(0, 16).map((q) => {
    const t = at(q?.at); if (t == null) return null; const o = { at: t };
    for (const f of FIELDS) if (q[f] != null) { const v = num(q[f], POSE[f][0], POSE[f][1]); if (v != null) o[f] = v; }
    return o;
  }).filter(Boolean).sort((a, b) => a.at - b.at);
  if (keys.filter((q) => Object.keys(q).length > 1).length < 2) return null;
  // carry a field on until he changes it, so a turn he gave once isn't unwound by the next key
  for (let i = 1; i < keys.length; i++) for (const f of ['turn', 'flip', 'roll', 'x', 'up']) if (keys[i][f] == null && keys[i - 1][f] != null) keys[i][f] = keys[i - 1][f];
  if (keys[0].at > 0.02) keys.unshift({ at: 0 }); const last = keys[keys.length - 1], full = (d) => Math.round((d || 0) / 360) * 360;
  if (last.at > 0.97) keys.pop(); keys.push({ at: 1, turn: full(last.turn), flip: full(last.flip), roll: full(last.roll) });
  const out = { sec: num(raw.sec, 0.8, 5) ?? 2, keys };
  for (const g of ['guy', 'guy2']) {
    const G = (Array.isArray(raw[g]) ? raw[g] : []).slice(0, 8).map((q) => { const t = at(q?.at); if (t == null) return null; const o = { at: t }; for (const [f, lo, hi] of [['x', -7, 7], ['up', 0, 4], ['roll', -1440, 1440], ['orbit', -1440, 1440]]) if (q[f] != null) { const v = num(q[f], lo, hi); if (v != null) o[f] = v; } if (q.held && g === 'guy') o.held = true; if (q.ko) o.ko = true; return o; }).filter(Boolean).sort((a, b) => a.at - b.at);
    if (G.length) out[g] = G;
  }
  if (raw.table && num(raw.table.x, -3, 3) != null) { const s = at(raw.table.smash); out.table = { x: num(raw.table.x, -3, 3), ...(s != null ? { smash: s } : {}) }; }
  return out;
}
const smooth = (u) => u * u * (3 - 2 * u);
/** a track of keys at time u: every field eased from one key to the next */
export function sample(keys, u, fields, base = {}) {
  let i = 0; while (i < keys.length - 1 && keys[i + 1].at <= u) i++;
  const a = keys[i], b = keys[Math.min(keys.length - 1, i + 1)], w = b.at > a.at ? Math.max(0, Math.min(1, (u - a.at) / (b.at - a.at))) : 0, out = { a, b, w };
  for (const f of fields) { const va = a[f] ?? base[f] ?? 0, vb = b[f] ?? base[f] ?? 0; out[f] = va + (vb - va) * (f === 'x' || f === 'turn' || f === 'flip' || f === 'roll' || f === 'orbit' ? w : smooth(w)); }
  return out;
}
export const BASE = Object.fromEntries(FIELDS.map((f) => [f, POSE[f][2]]));
/** the sounds a clip makes, at their place in it: a smash through glass, a slam when he comes down hard */
export function clipSounds(c) {
  const S = []; if (c.table?.smash != null) S.push({ at: c.table.smash, kind: 'smash' });
  for (let i = 1; i < c.keys.length; i++) { const a = c.keys[i - 1], b = c.keys[i]; if ((a.up || 0) >= 0.7 && (b.up || 0) < 0.25 && !(c.table?.smash != null && Math.abs(b.at - c.table.smash) < 0.15)) S.push({ at: b.at, kind: 'boom' }); if (!(a.up > 0.1) && (b.up || 0) >= 0.2 && (a.squash || 1) < 0.8) S.push({ at: a.at, kind: 'whoosh' }); }
  for (const g of [c.guy, c.guy2]) if (g) { const i = g.findIndex((q) => q.ko); if (i > 0 && c.table?.smash == null) S.push({ at: g[i - 1].at, kind: 'boom' }); }
  return S.slice(0, 5);
}
