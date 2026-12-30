// watch him being tested. his gym (api/_gym.js) is run once more with a camera on it: every test, the way the physics engine worked
// it out, written down 25 times a second as where his body is and how far each joint has turned. /gym/ plays it back on his 3D model.
// nothing here is animated by hand, and the filmed run gives the same results as the one he works from.
import { gym, RULES } from './_gym.js';
export { RULES };
import { toMjcf } from './_cadlib.js';

export const FPS = 25, HOP_FPS = 500;
const r = Math.round;
/** a camera for the gym: clips of whole numbers, each frame as the change from the one before (small numbers pack well) */
export function camera({ shoves = true } = {}) {
  const clips = []; let cur = null, was = null;
  const put = (row) => { if (!cur) return; if (was) for (let i = 0; i < row.length; i++) cur.d.push(row[i] - was[i]); else cur.d.push(...row); was = row; cur.n++; };
  return {
    every: 20, shoves, clips,
    start(meta) { cur = { ...meta, n: 0, d: [] }; was = null; clips.push(cur); },
    // root in tenths of a mm, its turn x10000, joints in hundredths of a radian (tenths of a mm for a slide), hardest motor in %
    frame(d, acts) { const q = d.qpos, row = []; for (let i = 0; i < 3; i++) row.push(r(q[i] * 1e4)); for (let i = 3; i < 7; i++) row.push(r(q[i] * 1e4)); for (let i = 7; i < q.length; i++) row.push(r(q[i] * 1000)); let w = 0; for (const a of acts) w = Math.max(w, Math.abs(d.actuator_force[a.i]) / (a.lim || 1)); row.push(r(w * 100)); put(row); },
    hopFrame(d) { put([r(d.qpos[0] * 1e5), r(d.qpos[1] * 1000)]); }, // body on its rail (hundredths of a mm), thigh angle
    end(res) { if (cur) Object.assign(cur, res); },
  };
}
/** which joint each number belongs to, in the order the physics model has them */
export const jointOrder = (spec) => { const esc = (s) => String(s).replace(/[^\w.-]/g, '_'), by = new Map(spec.parts.map((p) => [esc(p.id), p.id])); return [...toMjcf(spec).matchAll(/<joint name="j_([^"]+)"/g)].map((m) => by.get(m[1])); };
export async function filmOf(spec, deps = {}) {
  const cam = camera(deps), g = await gym(spec, { ...deps, film: cam });
  return { v: spec.v, ok: g.ok, engine: g.engine || '', error: g.error || '', tests: (g.tests || []).map(({ name, level, text }) => ({ name, level, text })), fps: FPS, hopFps: HOP_FPS, joints: jointOrder(spec), clips: cam.clips };
}
/** one clip's numbers back as frames */
export function frames(clip) { const w = clip.n ? clip.d.length / clip.n : 0, out = []; let was = null; for (let f = 0; f < clip.n; f++) { const row = clip.d.slice(f * w, (f + 1) * w); if (was) for (let i = 0; i < w; i++) row[i] += was[i]; out.push(row); was = row; } return out; }
