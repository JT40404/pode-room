// pode's hop rig: the first proof of concept on the way to his powerbomb jump. a simple test stand in real physics (MuJoCo): his
// real weight on a guide rail, two legs that fold at the knee, his real leg motors, and a spring across each knee. it answers one
// question: does he leave the floor, and by how much? the motors are modelled with their real top speed, because a servo that is
// strong enough can still be too slow to jump. a rail holds him upright: balancing a hop is the step after this one.
const NM = 0.0980665; // one kg.cm in newton metres
export const HOP = { leg: 60, crouch: 65, tall: 12, target: 20, useful: 0.8 }; // mm per leg segment, thigh angle from upright at the bottom and top of the push, hop to reach in mm, share of force that gets past gears and friction
const rad = (d) => (d * Math.PI) / 180;

// a joint still geared to its servo has to spin that motor too: the drag Open Duck Mini measured on its own STS3215s. with a release
// (a latch, a drop cam or a clutch) the leg swings free of the motor and only the release's own small drag is left
const GEARED = 'damping="0.002" armature="0.027" frictionloss="0.068"', FREE = 'damping="0.002" armature="0.0001" frictionloss="0.02"';
export function rigXml({ massKg, leg = HOP.leg, free = false }) {
  const feel = free ? FREE : GEARED;
  const L = leg / 1000, c = HOP.crouch, legs = 0.12, torso = Math.max(0.3, massKg - 2 * legs - 0.06), z = 2 * L * Math.cos(rad(c)) + 0.008;
  const side = (s, x) => `<body name="thigh_${s}" pos="${x} 0 0"><joint name="hip_${s}" type="hinge" axis="0 1 0" ${feel}/><geom type="capsule" size="0.008" fromto="0 0 0 0 0 ${-L}" mass="${legs / 2}" contype="0" conaffinity="0"/>
    <body name="shin_${s}" pos="0 0 ${-L}"><joint name="knee_${s}" type="hinge" axis="0 1 0" ${feel}/><geom type="capsule" size="0.007" fromto="0 0 0 0 0 ${-L}" mass="${legs / 2}" contype="0" conaffinity="0"/>
      <geom name="foot_${s}" type="sphere" size="0.008" pos="0 0 ${-L}" mass="0.03" friction="1 0.01 0.001" contype="1" conaffinity="1"/></body></body>`;
  return `<mujoco model="pode hop rig"><compiler angle="degree"/><option timestep="0.0005" gravity="0 0 -9.81"/><worldbody>
    <geom name="floor" type="plane" size="1 1 0.1" contype="1" conaffinity="1" friction="1 0.01 0.001"/>
    <body name="body" pos="0 0 ${z}"><joint name="rail" type="slide" axis="0 0 1" damping="0.3"/><geom type="box" size="0.05 0.05 0.04" pos="0 0 0.05" mass="${torso}" contype="0" conaffinity="0"/>${side('l', -0.05)}${side('r', 0.05)}</body>
  </worldbody><equality><joint joint1="knee_l" joint2="hip_l" polycoef="0 -2 0 0 0"/><joint joint1="knee_r" joint2="hip_r" polycoef="0 -2 0 0 0"/></equality></mujoco>`;
}
/** one hop. torqueKgcm and rpm are one motor's stall torque and top speed; springNm is each knee spring's pull at the bottom of the crouch.
 * free: hips and knees let go of their motors for the push, so only the springs push */
export async function hop({ massKg, torqueKgcm = 40, rpm = 85, springNm = 0, leg = HOP.leg, free = false }, { mj: given, film = null } = {}) {
  const mj = given || (await import('@mujoco/mujoco').then((m) => m.default()));
  const m = mj.MjModel.from_xml_string(rigXml({ massKg, leg, free })), d = new mj.MjData(m), c = rad(HOP.crouch), top = rad(HOP.tall), stall = torqueKgcm * NM, w0 = (rpm * 2 * Math.PI) / 60;
  // joints in order: rail, hip_l, knee_l, hip_r, knee_r
  const pose = () => { d.qpos[1] = c; d.qpos[2] = -2 * c; d.qpos[3] = c; d.qpos[4] = -2 * c; };
  mj.mj_resetData(m, d); pose(); mj.mj_forward(m, d);
  // his feet in the crouch, and how high they get. the motors push while he's folded, then stop at nearly straight
  const footId = [3, 5].map((b) => b), footZ = () => Math.min(...footId.map((b) => { const p = d.xpos.slice(3 * b, 3 * b + 3), q = d.xmat.slice(9 * b, 9 * b + 9); return p[2] - q[8] * (leg / 1000) - 0.008; }));
  let air = 0, t = 0, up = 0, v = 0, off = false;
  film?.start({ test: 'hop', goal: HOP.target, leg });
  for (let k = 0; k < 2400; k++) {
    if (film && k % 4 === 0) film.hopFrame(d);
    for (const h of [1, 3]) {
      const a = d.qpos[h], wh = -d.qvel[h], wk = d.qvel[h + 1], push = a > top;
      const motor = (w) => (push && !free ? stall * Math.max(0, Math.min(1, 1 - w / w0)) * HOP.useful : 0);
      const spring = push ? springNm * HOP.useful * Math.max(0, (a - top) / (c - top)) : 0;
      d.qfrc_applied[h] = push ? -motor(wh) : -(a - top) * 40 - d.qvel[h] * 0.3; // past straight the leg meets its stop
      d.qfrc_applied[h + 1] = push ? motor(wk) + spring : 0;
    }
    mj.mj_step(m, d); t += 0.0005;
    const f = footZ(); if (!Number.isFinite(f)) return { ok: false, hopMm: 0 };
    if (f > 0.001) { if (!off) { off = true; v = d.qvel[0]; } air = Math.max(air, f); up += 0.0005; } else if (off && t > 0.1) break;
  }
  return { ok: true, hopMm: Math.round(air * 1000), airS: +up.toFixed(3), takeoff: +v.toFixed(2) };
}
/** the most a knee spring may pull: the motor has to be able to fold the leg against it, with a third of its strength to spare */
export const windable = (torqueKgcm) => +(torqueKgcm * NM * 0.67).toFixed(2);
/** energy one knee spring holds at the bottom of the crouch, in joules */
export const springJ = (nm) => +(0.5 * nm * 2 * rad(HOP.crouch - HOP.tall)).toFixed(2);
