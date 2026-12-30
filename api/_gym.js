// pode's gym: real physics on his body. every CAD version is exported to MuJoCo (DeepMind's open-source physics engine,
// the one most robot-learning gyms run on) and put through a few tests before it counts: does he sit steady, does he
// recover from a shove, are his motors maxed out just holding still, and can each joint really reach its range under
// gravity without tipping him over. the numbers come from the simulation, not from pode, and go back into his next
// CAD session. a simulation is not a real robot: it's a first check, the same way the robotics people use theirs.
import { toMjcf, SHELF, HOP_MM, releases } from './_cadlib.js';
import { hop, windable } from './_hop.js';

/** goes up when a test itself changes, so a saved result from the old rules is run again */
export const RULES = 2;
let mjP = null;
const loadMj = () => (mjP ||= import('@mujoco/mujoco').then((m) => m.default()));
const deg = (r) => Math.round((r * 180) / Math.PI);
// how far he leans: the angle between his root's up and the world's up, from the root quaternion
const tilt = (q) => { const [w, x, y] = [q[0], q[1], q[2]], z = q[3]; const up = 1 - 2 * (x * x + y * y); return Math.acos(Math.max(-1, Math.min(1, up))) * (180 / Math.PI) + 0 * z * w; };

/** film (optional, api/_gymfilm.js): gets every test as it happens, so people can watch the real run. it never changes a result */
export async function gym(spec, { mj: given, film = null } = {}) {
  const mj = given || (await loadMj());
  const xml = toMjcf(spec);
  let m;
  try { m = mj.MjModel.from_xml_string(xml); } catch (e) { return { ok: false, error: 'the physics model would not load: ' + String(e.message || e).slice(0, 160) }; }
  const d = new mj.MjData(m), dt = m.opt.timestep, steps = (s) => Math.round(s / dt);
  // the motors, in the order toMjcf wrote them (a depth-first walk of the parts tree)
  const by = new Map(spec.parts.map((p) => [p.id, p])), jointParts = [];
  { const kids = new Map(); for (const p of spec.parts) { const k = p.parent && by.has(p.parent) ? p.parent : '__root'; if (!kids.has(k)) kids.set(k, []); kids.get(k).push(p); }
    const walk = (p) => { if (p.joint && by.get(p.joint.actuator)?.kind === 'actuator') jointParts.push(p); for (const c of kids.get(p.id) || []) walk(c); };
    for (const p of kids.get('__root') || []) { if (p.joint) walk(p); else for (const c of kids.get(p.id) || []) walk(c); } }
  const nu = m.nu, weight = Array.from(m.body_mass).reduce((a, b) => a + b, 0) * 9.81;
  const acts = Array.from({ length: nu }, (_, i) => {
    const j = m.actuator_trnid[2 * i], adr = m.jnt_qposadr[j], lim = m.actuator_forcerange[2 * i + 1];
    const part = jointParts[i], slide = m.jnt_type[j] === 2;
    return { i, j, adr, lim, slide, name: part ? part.name : 'motor ' + i, lo: m.jnt_range[2 * j], hi: m.jnt_range[2 * j + 1] };
  });
  const reset = () => { mj.mj_resetData(m, d); for (const a of acts) d.ctrl[a.i] = 0; mj.mj_forward(m, d); };
  const run = (secs, each) => { let peak = 0, maxTilt = 0; for (let k = 0, n = steps(secs); k < n; k++) { each && each(k * dt); if (film && k % film.every === 0) film.frame(d, acts); mj.mj_step(m, d); maxTilt = Math.max(maxTilt, tilt(d.qpos.slice(3, 7))); for (const a of acts) peak = Math.max(peak, Math.abs(d.actuator_force[a.i]) / (a.lim || 1)); if (!Number.isFinite(d.qpos[2])) return { blew: true, peak, maxTilt }; } return { peak, maxTilt }; };
  const out = { ok: true, rules: RULES, engine: 'MuJoCo ' + (mj.mj_versionString ? mj.mj_versionString() : ''), tests: [] };
  const T = (name, level, text, data = {}) => out.tests.push({ name, level, text, ...data });

  // 1. sit still for 2 s with every motor holding its pose
  reset(); const z0 = d.qpos[2];
  film?.start({ test: 'sit' }); const sit = run(2);
  const satAll = acts.map((a) => ({ a, f: 0 })); reset();
  for (let k = 0, n = steps(2); k < n; k++) { mj.mj_step(m, d); for (const s of satAll) s.f = Math.max(s.f, Math.abs(d.actuator_force[s.a.i]) / (s.a.lim || 1)); }
  const lean = Math.round(tilt(d.qpos.slice(3, 7))), sink = Math.round((z0 - d.qpos[2]) * 1000);
  if (sit.blew) { T('sit', 'fail', 'the simulation blew up while he sat still: something in the model is broken'); return out; }
  T('sit', lean > 30 ? 'fail' : lean > 10 ? 'warn' : 'ok', lean > 30 ? `he falls over sitting still (leans ${lean}°)` : `sits still in physics: leans ${lean}°, settles ${Math.max(0, sink)} mm`, { lean, sink });
  const maxed = satAll.filter((s) => s.f > 0.95);
  if (nu) T('hold', maxed.length ? 'warn' : 'ok', maxed.length ? `${maxed.map((s) => s.a.name).join(', ')} ${maxed.length > 1 ? 'are' : 'is'} at full force just holding still` : `every motor holds his pose with force to spare (hardest works at ${Math.round(Math.max(0, ...satAll.map((s) => s.f)) * 100)}%)`, { load: Math.round(Math.max(0, ...satAll.map((s) => s.f)) * 100) });

  // 2. a shove: 30% of his weight for a quarter second, from the side and from the front
  for (const [dir, ix] of [['side', 0], ['front', 1]]) {
    reset(); film?.start({ test: 'push ' + dir, push: ix ? [0, 1] : [1, 0], force: 0.3, at: 0.5 }); run(0.5);
    const r = run(2.5, (t) => { d.xfrc_applied[6 + ix] = t < 0.25 ? 0.3 * weight : 0; });
    for (let i = 0; i < 6; i++) d.xfrc_applied[6 + i] = 0;
    const end = Math.round(tilt(d.qpos.slice(3, 7)));
    T('push ' + dir, end > 45 ? 'fail' : r.maxTilt > 25 ? 'warn' : 'ok', end > 45 ? dir === 'front' ? 'a shove from the front tips him over backward: what touches the floor has to reach further behind his weight (widen or move back the lowest sections of his lower body, the part he sits on)' : `a shove from the ${dir} knocks him over: what touches the floor has to reach wider than his weight on that side` : `takes a shove from the ${dir}: rocks to ${Math.round(r.maxTilt)}°, settles at ${end}°`, { rock: Math.round(r.maxTilt), end });
  }

  // for people watching only: the same shove from eight sides at three strengths (never counted, never part of a result)
  if (film?.shoves) for (const f of [0.3, 0.6, 1]) for (let q = 0; q < 8; q++) {
    const an = (q * Math.PI) / 4; reset(); film.start({ test: 'shove', dir: q, push: [Math.cos(an), Math.sin(an)], force: f, at: 0.2 }); run(0.2);
    const r = run(2.8, (t) => { for (const i of [0, 1]) d.xfrc_applied[6 + i] = t < 0.25 ? f * weight * (i ? Math.sin(an) : Math.cos(an)) : 0; });
    for (let i = 0; i < 6; i++) d.xfrc_applied[6 + i] = 0; film.end({ tilt: Math.round(r.maxTilt), end: Math.round(tilt(d.qpos.slice(3, 7))) });
  }

  // 3. each joint to 80% of each end of its range in 0.8 s, held 0.4 s: does it get there, and does he stay up
  const weak = [], tips = [];
  for (const a of acts) {
    for (const end of [a.lo, a.hi]) {
      if (!end) continue;
      const goal = 0.8 * end;
      reset(); film?.start({ test: 'joint', part: jointParts[a.i]?.id, name: a.name, goal: a.slide ? Math.round(goal * 1000) : deg(goal), unit: a.slide ? 'mm' : '°' }); run(0.3);
      const r = run(1.2, (t) => { d.ctrl[a.i] = goal * Math.min(1, t / 0.8); });
      const got = d.qpos[a.adr], miss = Math.abs(goal - got) / (Math.abs(goal) || 1);
      const u = (v) => (a.slide ? `${Math.round(v * 1000)} mm` : `${deg(v)}°`);
      if (miss > 0.25) weak.push(`${a.name} only gets ${Math.max(0, Math.round((1 - miss) * 100))}% of the way (${u(got)} of ${u(goal)})`);
      if (r.maxTilt > 30) tips.push(`moving ${a.name} to ${u(goal)} tips him ${Math.round(r.maxTilt)}°`);
      film?.end({ tilt: Math.round(r.maxTilt), got: Math.max(0, Math.round((1 - miss) * 100)) });
    }
  }
  if (nu) T('reach', weak.length ? 'warn' : 'ok', weak.length ? weak.slice(0, 3).join('; ') : `every joint reaches its range under gravity (${nu} motors)`, { weak: weak.length });
  if (nu) T('moving', tips.length ? 'warn' : 'ok', tips.length ? tips.slice(0, 3).join('; ') : 'moving any one joint never tips him over', { tips: tips.length });
  // 4. the hop rig: his weight, his knee motors and his knee springs on a test stand. only once he has both knees
  const knees = spec.parts.filter((p) => p.joint?.name === 'knee').map((p) => by.get(p.joint.actuator)).filter((a) => a?.torque_kgcm);
  if (knees.length >= 2) {
    const mo = knees.reduce((a, b) => (b.torque_kgcm < a.torque_kgcm ? b : a)), shelf = Object.values(SHELF).find((x) => x.torque_kgcm === mo.torque_kgcm), pull = (l) => spec.parts.filter((p) => p.spring_nm > 0 && (l ? p.at[0] < 0 : p.at[0] > 0)).reduce((n, p) => n + p.spring_nm, 0), spring = Math.min(pull(true), pull(false));
    // a spring only gives back what his motor could wind into it, however many he fits
    const most = windable(mo.torque_kgcm), over = spring > most + 0.005, used = Math.min(spring, most), pulls = +spring.toFixed(2);
    const free = releases(spec) === 4; // both hips and both knees let go of their motors for the push
    const h = await hop({ massKg: weight / 9.81, torqueKgcm: mo.torque_kgcm, rpm: shelf?.rpm || 45, springNm: used, free }, { mj, film }).catch(() => null);
    if (h?.ok) T('hop', h.hopMm >= HOP_MM && !over ? 'ok' : 'warn', over && free ? `his springs pull ${pulls} N·m at a knee, more than his knee motor can wind (${most} at most, all the springs on that knee together). wound as far as the motor can, he hops ${h.hopMm} mm on a simulated test stand` : spring && !free ? `on a simulated test stand he lifts ${h.hopMm} mm: his knee springs have the push, but every hip and knee is still geared to its motor, and spinning those gears up eats it. each needs a release that lets the leg swing free`
      : spring ? `on a simulated test stand (a guide rail holds him upright) he hops ${h.hopMm} mm with his knee springs, with a release at each hip and knee` : `on a simulated test stand his motors alone lift him ${h.hopMm} mm: strong enough, but too slow. springs across the knees store the push`, { mm: h.hopMm, spring });
  }
  out.score = out.tests.reduce((s, t) => s + (t.level === 'ok' ? 1 : t.level === 'warn' ? 0.4 : 0), 0) / (out.tests.length || 1);
  return out;
}

/** the results as lines for a CAD session */
export const gymForCad = (g) => !g ? '' : !g.ok ? `the physics test (MuJoCo) failed to run: ${g.error}` :
  'the physics test (your body exported to MuJoCo, the simulator robot gyms use; real physics, worked out by code):\n' + g.tests.map((t) => `- ${t.level}: ${t.text}`).join('\n');
