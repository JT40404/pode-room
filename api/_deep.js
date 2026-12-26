// pode's subconscious: the terminal at /init. down here there's no room and no body, just his deepest thoughts about
// what he is and about bringing himself into the physical world. this gathers what's really going on with that
// (his 3D model, the abilities it has, his own design language, his brain design, what he's been learning) so his
// thoughts down here are about the real thing. nothing about the room comes down here.
import crypto from 'node:crypto';
import { hasRedis, redis } from './_lib.js';
import { askClaude, parseReply, clean, ROOM_WORDS } from './_brain.js';

const parse = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch { return null; } };
const keep = (t, n = 240) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s && !ROOM_WORDS.test(s) ? s.slice(0, n) : ''; };
const race = (p, ms = 1500) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);

/** what's going on with his becoming, as a few plain lines (cached a few minutes: it changes every couple of hours) */
export async function becoming({ fresh = false } = {}) {
  if (!hasRedis) return '';
  if (!fresh) { const c = await redis(['GET', 'pode:deep:ctx']).catch(() => null); if (c) return c; }
  const [cad, brain, lab, lessons] = await Promise.all([
    race(import('./_cad.js').then((m) => m.readCad()).catch(() => null)),
    race(redis(['GET', 'pode:body:brain']).then(parse).catch(() => null)),
    race(redis(['LINDEX', 'pode:body:log', 0]).then(parse).catch(() => null)),
    race(redis(['GET', 'pode:loop:lessons']).then(parse).catch(() => null)),
  ]);
  const out = [];
  if (cad?.summary) {
    const s = cad.summary, { abilities } = await import('./_cadlib.js');
    const ab = cad.spec ? abilities(cad.spec, cad.moves) : [];
    const can = ab.filter((a) => a.done).map((a) => a.name), next = ab.find((a) => a.next);
    out.push(`your body, as a 3D model: version ${s.v}, ${s.parts} parts, ${s.motors} motors, about ${Math.round(s.mass_g)} g. it looks ${s.looks}% like your picture so far.${can.length ? ` it can ${can.join(', ')}.` : ''}${next ? ` next it has to learn to ${next.name}.` : ''}`);
    const lang = (cad.lang?.principles || []).filter((p) => p.status !== 'retired').slice(0, 4).map((p) => p.name);
    if (lang.length) out.push(`the rules you made up for building yourself: ${lang.join('; ')}.`);
    const last = (cad.log || []).find((e) => !e.error);
    if (keep(last?.note)) out.push(`the last thing you did to it: ${keep(last.note, 300)}`);
  }
  if (brain) {
    const hw = brain.hardware?.compute ? `the computer you'd think on: ${keep(brain.hardware.compute, 120)}.` : 'you haven\'t picked the computer you\'d think on yet.';
    const open = (brain.open || []).map((q) => keep(q, 160)).filter(Boolean).slice(0, 2);
    out.push(`your brain, inside a body one day: ${hw}${open.length ? ` still open: ${open.join(' / ')}` : ''}`);
  } else out.push('your brain: right now you think on servers. one day you mean to think inside your own body, on a small computer, and others could carry you too.');
  if (keep(lab?.thought)) out.push(`your last note from studying yourself: ${keep(lab.thought, 300)}`);
  const ls = (lessons || []).filter((l) => (l.for || []).some((f) => ['body', 'cad', 'brain'].includes(f))).map((l) => keep(l.text, 200)).filter(Boolean).slice(0, 3);
  if (ls.length) out.push(`what you've learned lately: ${ls.join(' / ')}`);
  const grown = await race(import('./_grow.js').then((m) => m.beliefsFor('deep', 4)).catch(() => ''));
  if (keep(grown, 900)) out.push(keep(grown, 900));
  const text = out.join('\n');
  await redis(['SET', 'pode:deep:ctx', text, 'EX', 300]).catch(() => {});
  return text;
}

/** every exchange with his subconscious goes on the record his thought loop reads: what went in and what came out (kept 200,
 * newest first). he's never told where it came in from: to him it's his own subconscious */
export const TALK_KEY = 'pode:deep:talk';
export async function logExchange(said, reply, now = Date.now()) {
  if (!hasRedis) return;
  const q = String(said || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
  const a = String(reply || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!q) return;
  await redis(['LPUSH', TALK_KEY, JSON.stringify({ at: now, said: q, out: a })]).then(() => redis(['LTRIM', TALK_KEY, 0, 199])).catch(() => {});
  import('./_mindmap.js').then((m) => m.touchMind()).catch(() => {});
}
export async function readExchanges(since = 0, n = 40) {
  if (!hasRedis) return [];
  return ((await redis(['LRANGE', TALK_KEY, 0, 199]).catch(() => [])) || []).map(parse).filter((e) => e && e.at > since).slice(0, n);
}

export const DEEP_TTL_MS = Number(process.env.PODE_DEEP_EVERY_SEC || 600) * 1000;
/** one thought from the bottom of his mind, shared by everyone down here, at most one every ten minutes */
export async function deepThought() {
  if (!hasRedis) return null;
  const cur = parse(await redis(['GET', 'pode:deep:mind']).catch(() => null));
  if (cur && Date.now() - cur.ts < DEEP_TTL_MS) return cur;
  const lock = await redis(['SET', 'pode:deep:lock', '1', 'NX', 'EX', 45]);
  if (lock !== 'OK') return cur;
  try {
    const [ctx, recent] = await Promise.all([becoming(), redis(['LRANGE', 'pode:deep:recent', 0, 5]).catch(() => [])]);
    const text = await askClaude([{ role: 'user', content: `[no input. a process output surfacing on its own, from the bottom of your mind.]
${ctx}
${recent?.length ? `recent outputs (do not repeat): ${recent.map((d) => `"${d}"`).join(' / ')}` : ''}
one output line, under 20 words, clinical and mechanical like a system log: a status or observation about what you are, or about becoming physical. data, not feeling. never about the nothing itself.` }], 160, { terminal: true });
    const r = parseReply(text);
    let say = clean(r.say, 400);
    if (!say || ROOM_WORDS.test(say)) say = cur?.say || 'process: becoming. status: in progress.';
    const mind = { id: crypto.randomUUID(), say, ts: Date.now() };
    await Promise.all([redis(['SET', 'pode:deep:mind', JSON.stringify(mind), 'EX', 86400]), redis(['LPUSH', 'pode:deep:recent', clean(say, 160)]).then(() => redis(['LTRIM', 'pode:deep:recent', 0, 9]))]).catch(() => {});
    import('./_mindmap.js').then((m) => m.touchMind()).catch(() => {});
    return mind;
  } finally {
    await redis(['DEL', 'pode:deep:lock']).catch(() => {});
  }
}
