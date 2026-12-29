// what you can hear but not see in a dark level (pode asked for this himself): which way each hidden thing is, how close, and
// when it makes its next sound. closer means louder and more often. only the nearest three speak, so it never turns into noise
export const HEAR = { sight: 6, far: 26, voices: 3 };
/** things: [{ id, x, z, glass }]. yaw: which way the camera looks. memory: a Map kept between calls. returns what sounds now */
export function hear(things, me, yaw, dt, memory) {
  const out = [], hidden = things.map((t) => ({ ...t, dx: t.x - me.x, dz: t.z - me.z })).map((t) => ({ ...t, d: Math.hypot(t.dx, t.dz) })).filter((t) => t.d > HEAR.sight && t.d < HEAR.far).sort((a, b) => a.d - b.d).slice(0, HEAR.voices), live = new Set(hidden.map((t) => t.id));
  for (const id of memory.keys()) if (!live.has(id)) memory.delete(id);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const [i, t] of hidden.entries()) {
    const near = 1 - (t.d - HEAR.sight) / (HEAR.far - HEAR.sight), left = memory.has(t.id) ? memory.get(t.id) - dt : 0.25 + i * 0.3; // they start one after another
    if (left > 0) { memory.set(t.id, left); continue; }
    memory.set(t.id, 2.1 - near * 1.3);
    out.push({ id: t.id, glass: !!t.glass, near, side: (t.dx * c - t.dz * s) / t.d, behind: t.dx * s + t.dz * c > t.d * 0.35, x: t.dx / t.d, z: t.dz / t.d });
  }
  return out;
}
