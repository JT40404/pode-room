// pode's parts book: robotics research turned into a cross-reference of the real parts he'd build himself from.
// every parts session takes a few roles in his robot body (a leg motor, his balance sensor, the springs in his legs, his
// brain computer...), says what his CAD model uses there now and what that role needs (worked out by code from his model
// and how he moves in powerbomb), then searches for real parts that could fill it and compares their real specs.
// only parts with a source the search really returned are kept. the book feeds his CAD sessions, so when he adds or
// changes a part he uses a real one with its real numbers. research only: he never buys, orders or asks for a quote.
import { abilities, summary } from './_cadlib.js';

const str = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n * 100) / 100 : null; };

// the roles in his robot body, and how to find what's in each one now
export const ROLES = [
  { id: 'leg_motor', name: 'leg motors (hips, knees, ankles)', find: (p) => p.kind === 'actuator' && /hip|knee|ankle|leg/.test(p.id + p.name), ability: 'stand' },
  { id: 'arm_motor', name: 'arm motors (shoulders, elbows)', find: (p) => p.kind === 'actuator' && /shoulder|elbow|arm/.test(p.id + p.name), ability: 'arms' },
  { id: 'grip', name: 'hand grippers', find: (p) => p.kind === 'actuator' && /grip|hand|finger|claw/.test(p.id + p.name), ability: 'grab' },
  { id: 'head_motor', name: 'neck and eye motors', find: (p) => p.kind === 'actuator' && /neck|eye/.test(p.id + p.name), ability: 'look' },
  { id: 'imu', name: 'balance sensor (IMU)', find: (p) => p.senses === 'balance', ability: 'balance' },
  { id: 'touch', name: 'touch sensors (feet and hands)', find: (p) => p.senses === 'touch', ability: 'walk' },
  { id: 'springs', name: 'springs or dampers for landing', find: (p) => /spring|damper|shock|elastic/.test(`${p.id} ${p.name} ${p.ref || ''}`.toLowerCase()), ability: 'flip' },
  { id: 'battery', name: 'battery pack', find: (p) => p.kind === 'power' && !/buck|regulat/.test(p.id + p.name), ability: 'flip' },
  { id: 'power', name: 'voltage regulator / power board', find: (p) => /buck|regulat|power board/.test((p.id + ' ' + p.name).toLowerCase()), ability: null },
  { id: 'driver', name: 'motor / servo driver board', find: (p) => /driver|pca9685|servo board/.test((p.id + ' ' + p.name + ' ' + (p.ref || '')).toLowerCase()), ability: null },
  { id: 'controller', name: 'reflex controller (real-time board)', find: (p) => p.id === 'brain' || /esp32|stm32|controller/.test((p.ref || '').toLowerCase()), ability: null },
  { id: 'brain', name: 'brain computer (raspberry pi class)', find: (p) => p.kind === 'brain' || /raspberry|jetson|pi 5|compute module/.test((p.ref || '').toLowerCase()), ability: null },
  { id: 'frame', name: 'frame material and stock', find: (p) => p.kind === 'frame', ability: 'flip' },
  { id: 'filament', name: '3D printing filament for the shell and frame (price per kg)', find: (p) => p.kind === 'shell' || p.kind === 'frame', ability: null },
];
export const PER_SESSION = 3;

/** what each role holds now and what it needs, from his model (no model calls) */
export function roleSheet(spec, moves = null) {
  const ab = abilities(spec, moves), byId = Object.fromEntries(ab.map((a) => [a.id, a])), s = summary(spec);
  return ROLES.map((r) => {
    const now = spec.parts.filter(r.find).map((p) => `${p.name}${p.ref ? ` = ${p.ref}` : ''}${p.torque_kgcm ? `, ${p.torque_kgcm} kg·cm` : ''}${p.mass_g ? `, ${p.mass_g} g` : ''}`);
    const a = r.ability && byId[r.ability];
    const need = a ? a.missing.filter((m) => !/joint with a motor/.test(m) || r.id !== 'controller').slice(0, 3) : [];
    return { id: r.id, name: r.name, now: [...new Set(now)].slice(0, 4), need: need.map((m) => str(m, 160)), weight_g: s.mass_g };
  });
}
/** which roles a session works on: what his model needs most first, then round the rest in turn */
export function focusRoles(sheet, book, session = 0) {
  const seen = new Set(Object.keys(book?.roles || {}).filter((k) => (book.roles[k].candidates || []).length >= 2));
  const urgent = sheet.filter((r) => r.need.length && !seen.has(r.id));
  const rest = sheet.filter((r) => !urgent.includes(r));
  const turn = rest.length ? rest.map((_, i) => rest[(i + session) % rest.length]) : [];
  return [...urgent, ...turn].slice(0, PER_SESSION);
}

export function partsPrompt(focus, book, unpricedRoles = []) {
  const have = (id) => (book?.roles?.[id]?.candidates || []).map((c) => c.name).slice(0, 6);
  return `today you're cross-referencing real parts to build yourself with. robotics research, research only: you never buy, order,
add to a cart, ask for a quote or sign up. for each role below, search for real parts that could fill it (hobby and robotics suppliers,
maker datasheets, robot projects that used them) and compare their real specs against what the role needs. use the numbers the
source gives; if a source doesn't give a number, leave it out rather than guess.
${focus.map((r) => `- ${r.name}: in your model now: ${r.now.length ? r.now.join('; ') : 'nothing yet'}. ${r.need.length ? `what it still needs (worked out by code): ${r.need.join('; ')}.` : 'nothing failing here: look for a better or lighter part.'}${have(r.id).length ? ` already in your book: ${have(r.id).join(', ')} (add new ones or update these).` : ''}`).join('\n')}
your body weighs about ${focus[0]?.weight_g || '?'} g right now.
${unpricedRoles.length ? `your robot's rough cost is worked out by code from the prices your sources list. these still have no sourced price, so when a supplier page lists one, put it in "price" exactly as written (USD where you can; filament per kg): ${unpricedRoles.join('; ')}.` : ''}`;
}
export const PARTS_JSON = `,
  "parts": [  // one entry per role you worked on today
    { "role": "the role's id: ${ROLES.map((r) => r.id).join(' | ')}",
      "candidates": [ { "name": "the real part's name and model", "maker": "who makes it", "specs": { "torque_kgcm": 0, "speed_s60": 0, "mass_g": 0, "size_mm": "LxWxH", "voltage_v": "range", "stall_a": 0, "capacity_mah": 0, "max_current_a": 0, "interface": "PWM / I2C / CAN / USB ...", "price": "in the source's words" },
          "source": "https://... the page with these specs", "fits": "yes | no | maybe", "why": "one sentence: how it compares with what the role needs" } ],  // 1 to 4
      "pick": "the candidate you'd use for this role right now, or null",
      "pickWhy": "one sentence" }
  ]`;

const SPEC_KEYS = { torque_kgcm: [0, 500], speed_s60: [0, 5], mass_g: [0, 20000], stall_a: [0, 200], capacity_mah: [0, 100000], max_current_a: [0, 500] };
/** keep only parts with a real source the search returned, and only numbers in sane ranges */
export function cleanPartsOut(out, real) {
  const ids = new Set(ROLES.map((r) => r.id));
  return (Array.isArray(out) ? out : []).slice(0, 5).map((e) => {
    if (!e || !ids.has(e.role)) return null;
    const candidates = (Array.isArray(e.candidates) ? e.candidates : []).slice(0, 5).map((c) => {
      const source = real(c && c.source); if (!source || !c.name) return null;
      const specs = {};
      for (const [k, [lo, hi]] of Object.entries(SPEC_KEYS)) { const v = num(c.specs?.[k], lo, hi); if (v) specs[k] = v; }
      for (const k of ['size_mm', 'voltage_v', 'interface', 'price']) if (c.specs?.[k]) specs[k] = str(String(c.specs[k]), 80);
      return { name: str(c.name, 90), maker: str(c.maker, 60), specs, source, fits: ['yes', 'no', 'maybe'].includes(c.fits) ? c.fits : 'maybe', why: str(c.why, 240) };
    }).filter(Boolean);
    if (!candidates.length) return null;
    const pick = candidates.find((c) => c.name === e.pick)?.name || null;
    return { role: e.role, candidates, pick, pickWhy: pick ? str(e.pickWhy, 240) : '' };
  }).filter(Boolean);
}
/** merge a session into the book: candidates by name (newest specs win), the latest pick per role */
export function mergeParts(book, add, now = Date.now()) {
  const b = book ? structuredClone(book) : { roles: {}, sessions: 0 };
  for (const e of add || []) {
    const r = b.roles[e.role] || { candidates: [], pick: null };
    const by = new Map(r.candidates.map((c) => [c.name.toLowerCase(), c]));
    for (const c of e.candidates) by.set(c.name.toLowerCase(), { ...(by.get(c.name.toLowerCase()) || {}), ...c, at: now });
    r.candidates = [...by.values()].sort((x, y) => (y.fits === 'yes') - (x.fits === 'yes') || (y.at || 0) - (x.at || 0)).slice(0, 8);
    if (e.pick) { r.pick = e.pick; r.pickWhy = e.pickWhy; r.pickedAt = now; }
    r.updated = now; b.roles[e.role] = r;
  }
  b.sessions = (b.sessions || 0) + 1; b.updated = now;
  return b;
}
/** a few lines for his CAD sessions: the real parts he's picked, with their real numbers */
export function partsForCad(book) {
  const lines = Object.entries(book?.roles || {}).map(([id, r]) => {
    const p = r.candidates.find((c) => c.name === r.pick) || r.candidates.find((c) => c.fits === 'yes');
    if (!p) return null;
    const sp = Object.entries(p.specs).map(([k, v]) => `${k.replace(/_/g, ' ')} ${v}`).join(', ');
    return `${ROLES.find((x) => x.id === id)?.name || id}: ${p.name}${p.maker ? ` (${p.maker})` : ''}${sp ? `: ${sp}` : ''}`;
  }).filter(Boolean);
  return lines.length ? `real parts you've cross-referenced in your body lab (specs from their sources). when you add or change a part in one of these roles, use these, with these real numbers (torque_kgcm, mass_g, stall_current_a, max_current_a, size): ${lines.join(' / ')}` : '';
}
