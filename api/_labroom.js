// what's on the test bench in his room: the newest results for his body design, small enough to load with the page
const line = (x, n = 200) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, n);
export function bench(cad, road = []) {
  if (!cad?.spec) return { enabled: false };
  const tests = Object.fromEntries((cad.gym?.tests || []).map((t) => [t.name, { ok: t.level !== 'fail', text: line(t.text), tilt: Number(String(t.text).match(/(?:rocks to|leans) (\d+)°/)?.[1]) || 0 }])), S = cad.summary || {};
  // the first thing his design is too weak for, with the numbers: that's the one he keeps trying on the strength rig
  let weak = null; for (const a of road) for (const m of a.missing || []) { const q = /^(.*?) too weak to ([^:]+): needs ([\d.]+) kg·cm, .*? gives ([\d.]+)/.exec(m); if (q && !weak) weak = { part: line(q[1].replace(/^(left|right) /, ''), 30), to: line(q[2], 40), need: Math.round(Number(q[3])), have: Math.round(Number(q[4])) }; }
  return { enabled: true, v: cad.spec.v, tests, parts: S.parts, motors: S.motors, grams: Math.round(S.mass_g || 0), looks: S.looks, weak };
}
export async function readBench() { const cad = await (await import('./_cad.js')).readCad(), { abilities } = await import('./_cadlib.js'); return bench(cad, cad?.spec ? abilities(cad.spec, cad.moves) : []); }
