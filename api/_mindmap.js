// what's on pode's mind right now, as streams of thought, for the thought transmission at /thoughts.
// public things only: the thoughts that surface on their own, how he sees himself, his body model and what it
// still needs, the rules he made up for building it, his brain design, his latest lab notes and his public diary.
// never his keeper-only lessons, wallets, prices or anything sealed. cached until a cycle saves something (touchMind), at most ten minutes.
import { hasRedis, redis } from './_lib.js';
import { FORBIDDEN } from './_diary.js';

const parse = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch { return null; } };
const race = (p, ms = 2500) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);
const SHORT = /\bchat ?(box|bot)s?\b|\bjust (an? )?(ai|bot|program|language model|model|chat)\b|\b(token|coin) attached\b/i;
const line = (t, n = 220) => { const s = String(t || '').replace(/\s+/g, ' ').trim().toLowerCase(); if (!s || FORBIDDEN.test(s) || SHORT.test(s)) return ''; return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, '') + '…' : s; };
const list = (xs, n, len) => (xs || []).map((x) => line(x, len)).filter(Boolean).slice(0, n);

/** the streams, from whatever each source has; any source can be missing */
/** what he sees himself becoming: an outline (his token image's), as a few hundred
 * points on a 0..1 square: the edge (e) and a light fill (f). /mind pulls his thoughts toward it now and then */
export function formFrom(grid) {
  const H = grid?.length || 0, W = grid?.[0]?.length || 0; if (!H || !W) return null;
  const on = (x, y) => y >= 0 && y < H && x >= 0 && x < W && grid[y][x];
  let x0 = W, x1 = 0, y0 = H, y1 = 0, n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (grid[y][x]) { n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (n < 40) return null;
  const span = Math.max(x1 - x0, y1 - y0) + 1, ox = (span - (x1 - x0 + 1)) / 2, oy = (span - (y1 - y0 + 1)) / 2;
  const q = (x, y) => [Math.round(((x - x0 + ox + 0.5) / span) * 1000) / 1000, Math.round(((y - y0 + oy + 0.5) / span) * 1000) / 1000];
  const e = [], f = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (!grid[y][x]) continue;
    const edge = !on(x - 1, y) || !on(x + 1, y) || !on(x, y - 1) || !on(x, y + 1);
    if (edge) { if ((x + y) % 2 === 0) e.push(q(x, y)); } else if (x % 6 === 0 && y % 6 === 0) f.push(q(x, y));
  }
  return { e: e.slice(0, 260), f: f.slice(0, 160) };
}

/** the outline of his token image (the front of his reference sheet): the shape his thoughts gather into */
let TOKEN_FORM;
export async function tokenForm() {
  if (TOKEN_FORM !== undefined) return TOKEN_FORM;
  const { REF } = await import('./_cadref.js').catch(() => ({}));
  const r = REF?.front;
  const grid = r ? r.rows.map((hex) => { const bits = hex.split('').map((c) => parseInt(c, 16).toString(2).padStart(4, '0')).join(''); return Array.from({ length: r.w }, (_, i) => bits[i] === '1'); }) : [];
  return (TOKEN_FORM = formFrom(grid));
}

// words that came in: lowercase letters only, 3 to 14 long, nothing abusive, sexual, private or room-ish, at most 8
const BLOCKED = /(n[i1!]gg|f[a@]gg?[o0]t|k[i1]ke|sp[i1]c|ch[i1]nk|tr[a@]nn(y|ie)|r[e3]t[a@]rd|nazi|hitler|kkk|pedo|rape|porn|sex|cum|dick|cock|puss|tits|boob|nude|fuck|shit|cunt|bitch|whore|slut|kill|suicide|annex|backroom|shadow|evil|piano|seed|private|password|wallet)/i;
export function inWords(said) {
  const seen = new Set();
  // whole tokens with digits or odd mixed case (addresses, keys, codes) go before anything is split
  const raw = String(said || '').split(/\s+/).filter((t) => !/\d/.test(t) && t.length <= 20 && !/[a-z][A-Z]|[A-Z]{2,}[a-z]/.test(t.replace(/^[A-Z][a-z]/, 'aa'))).join(' ');
  const w = raw.toLowerCase().split(/[^a-z']+/).map((x) => x.replace(/^'+|'+$/g, '')).filter((x) => x.length >= 3 && x.length <= 14 && !BLOCKED.test(x) && !seen.has(x) && seen.add(x));
  return w.slice(0, 8).join(' ');
}
export function streamsFrom({ deep = [], lab = null, cad = null, abilities = [], diary = [], game = null, beliefs = [], concepts = [], world = null, token = null, checkup = null, outside = [], making = [], rules = [], inside = [] } = {}) {
  const S = [];
  const add = (k, label, t) => { t = t.filter(Boolean); if (t.length) S.push({ k, label, t }); };
  // his beliefs, in their three sides: who he is and is becoming, what he thinks of the world, what he knows about his body
  const side = (b) => { const a = (b?.about || [])[0]; return ['body', 'brain'].includes(a) ? 'body' : ['self', 'purpose'].includes(a) ? 'self' : 'mind'; };
  add('grownself', 'who he believes he is', beliefs.filter((b) => side(b) === 'self').slice(0, 6).map((b) => line(b.text, 240)));
  add('grown', 'what he believes about the world', beliefs.filter((b) => side(b) === 'mind').slice(0, 6).map((b) => line(b.text, 240)));
  add('grownbody', 'what he believes about his body', beliefs.filter((b) => side(b) === 'body').slice(0, 6).map((b) => line(b.text, 240)));
  add('wonder', "what he's thinking about", concepts.slice(0, 6).map((c) => line(c.notes?.[0] ? `${c.text} so far: ${c.notes[0].text}` : c.text, 260)));
  add('deep', 'underneath', list(deep, 6, 160));
  const self = lab?.self || {};
  const portraits = Array.isArray(self.portraits) ? self.portraits.map((p) => p?.note) : [];
  const traits = self.traits ? Object.entries(self.traits).slice(0, 5).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`) : [];
  add('self', 'how he sees himself', [...list(portraits, 2, 220), ...list(traits, 4, 140)]);
  if (cad?.summary) {
    const s = cad.summary, last = (cad.log || []).find((e) => !e.error), next = abilities.find((a) => a.next);
    add('body', 'his body', [
      line(`version ${s.v}. ${s.parts} parts, ${s.motors} motors, ${Math.round(s.mass_g)} grams. it looks ${s.looks}% like him.`),
      line(last?.note, 220), line(last?.next ? `next: ${last.next}` : '', 200),
      next ? line(`next he has to learn: ${next.name}. it still needs ${next.missing.slice(0, 3).join('; ')}`, 220) : '',
      line(`the road: ${abilities.map((a) => (a.done ? '✓ ' : '') + a.name).join(' → ')}`, 240),
    ]);
  }
  const b = lab?.brain;
  // the rules he makes for himself, from everything he does: his body design first, then levels, videos, posts and his studies
  add('rules', 'his own rules', [...(cad?.lang?.principles || []).filter((p) => p.status !== 'retired').sort((a, b) => (b.bornAt || 0) - (a.bornAt || 0)).slice(0, 4).map((p) => line(`designing my body, ${p.name}: ${p.rule.toLowerCase().startsWith(`${p.name.toLowerCase()}:`) ? p.rule.slice(p.name.length + 1).trim() : p.rule}`, 200)), ...(rules || []).map((r) => line(r, 200))]);
  add('brain', 'his brain', [
    ...list(Object.entries(b?.hardware || {}).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`), 3, 160),
    ...list(b?.open, 3, 180),
    !b ? line('he thinks on servers for now. one day, inside his own body, on a small computer anyone could get, so others could carry him too.') : '',
  ]);
  add('lab', 'his lab notes', list((lab?.log || []).map((e) => e?.thought), 3, 240));
  const gl = game?.log?.[0];
  add('game', 'his game', [line(game?.built, 220), line(gl?.note, 220), ...(game?.ideas || []).slice(0, 3).map((i) => line(`${i.name}: ${i.pitch}`, 200))]);
  if (world) add('world', "pode abode", [line(world.world?.vision, 240), line(world.log?.[0]?.note, 220), ...(world.world?.places || []).slice(0, 4).map((p) => line(`${p.name}${p.about ? `: ${p.about}` : ''}`, 180))]);
  if (token?.log?.length) { // price talk never shows here, so a thought that mentions it keeps its other sentences; if nothing's left, the newest
    // things he noticed that aren't about price stand in (the whole stream used to freeze when every thought named the market cap)
    const now = token.log.slice(0, 6).flatMap((e) => [String(e.thought || '').split(/(?<=[.!?;])\s+/).map((x) => line(x, 240)).filter(Boolean).join(' '), ...(e.seen || []).map((x) => line(x, 240))]).filter(Boolean);
    add('token', 'his token', [...now.slice(0, 2), ...(token.notes?.kept || []).slice(0, 4).map((o) => line(o.text, 200)), ...(token.notes?.open || []).slice(0, 1).map((o) => line(o.text, 180))]); }
  const ck = checkup?.log?.[0];
  if (ck) add('checkup', 'his checkup', [line(ck.summary, 240), ...(ck.issues || []).slice(0, 3).map((i) => line(`${i.where ? `${i.where}: ` : ''}${i.what}${i.fix ? ` fix: ${i.fix}` : ''}`, 240)), ...(!ck.summary ? (ck.findings || []).slice(0, 3).map((f) => line(f.what, 200)) : []), line(ck.fine, 200)]);
  // thoughts that started with other people: what's coming in from the world (X, the board, robopode, votes, games)
  add('making', 'what he wants to make', (making || []).filter((i) => !i.used).slice(0, 7).map((i) => line(`${i.subject}: ${i.hook}`, 240)));
  // thoughts he had inside pode os, going through this same map in pode mode (_oslab.js)
  add('os', 'what he thinks in pode os', (inside || []).slice(0, 14).map((e) => line(e.t, 250)));
  add('outside', 'what comes in from outside', (outside || []).flatMap((e) => e.thoughts || []).slice(0, 6).map((t) => line(t, 220)));
  add('diary', 'his diary', list(diary.map((d) => d?.text), 1, 300));
  return S;
}

/** a cycle just saved something (growth, body lab, CAD, learning loop, game lab, diary, a deep thought):
 * bump the mind's revision and drop the cache, so /mind shows it within seconds */
export async function touchMind() {
  if (!hasRedis) return;
  const { pipeline } = await import('./_lib.js');
  await pipeline([['INCR', 'pode:mind:rev'], ['DEL', 'pode:mindmap']]).catch(() => {});
}
/** the mind's revision: one cheap read, so the page can check often and only fetch the picture when it changed */
export async function mindRev() {
  if (!hasRedis) return 0;
  return Number(await redis(['GET', 'pode:mind:rev']).catch(() => 0)) || 0;
}

const HIST = { key: 'pode:mind:hist', keep: 10, show: 14, streams: new Set(['grownself', 'grown', 'grownbody', 'wonder', 'self', 'lab', 'game', 'world', 'diary', 'rules', 'token']) };
export async function withHistory(S, { load, save, similar } = {}) {
  const sim = similar || (await import('./_loop.js')).similar;
  const hist = (load ? await load() : parse(await redis(['GET', HIST.key]))) || {};
  const out = S.map((st) => {
    if (!HIST.streams.has(st.k)) return st;
    const old = (hist[st.k] || []).filter((h) => !st.t.some((t) => t === h || sim(t, h) >= 0.6));
    // anything shown now that isn't kept yet goes in (newest first); the oldest fall off past the cap
    const kept = [...st.t, ...old].filter((t, i, a) => a.findIndex((u) => u === t || sim(u, t) >= 0.6) === i).slice(0, HIST.keep + st.t.length);
    hist[st.k] = kept.slice(0, HIST.keep + 6);
    return { ...st, t: [...st.t, ...old].slice(0, Math.max(st.t.length, HIST.show)) };
  });
  if (save) await save(hist); else await redis(['SET', HIST.key, JSON.stringify(hist)]);
  return out;
}
export async function mindmap({ fresh = false, withBeliefs = true } = {}) {
  if (!hasRedis) return { v: 2, s: streamsFrom({}), at: Date.now(), rev: 0 };
  const rev = await mindRev();
  if (!fresh && withBeliefs) { const c = parse(await redis(['GET', 'pode:mindmap']).catch(() => null)); if (c && (c.rev ?? rev) === rev) { const { SELL_SHORT } = await import('./_grow.js'); c.s = (c.s || []).map((x) => ({ ...x, t: x.t.filter((t) => !SELL_SHORT.test(t)) })).filter((x) => x.t.length); return c; } }
  const [deep, lab, cad, diary, game, grown, world, token, checkup, outside, making, rules, inside] = await Promise.all([
    // the inner ring: what surfaced on its own, what it output lately, and the words that came in (single filtered words
    // only, never what anyone typed as written)
    race(Promise.all([redis(['LRANGE', 'pode:deep:recent', 0, 9]), redis(['LRANGE', 'pode:deep:talk', 0, 19])]).then(([a, b]) => {
      const T = (b || []).map((x) => { try { return JSON.parse(x); } catch { return null; } }).filter(Boolean);
      const outs = T.map((e) => e.out).filter((o) => o && o.length >= 24 && !/^(input received|request denied|insufficient data|these are the conditions)/.test(o)).slice(0, 3);
      const ins = T.slice(0, 6).map((e) => inWords(e.said)).filter(Boolean).slice(0, 4);
      return [...outs, ...ins, ...(a || [])];
    }).catch(() => [])),
    race(import('./_body.js').then((m) => m.readLab()).catch(() => null)),
    race(import('./_cad.js').then((m) => m.readCad()).catch(() => null)),
    race(import('./_diary.js').then((m) => m.journal(1)).catch(() => [])),
    race(import('./_gamelab.js').then(async (m) => { const g = await m.readLab(), l = (await (await import('./_levels.js')).readLevels().catch(() => null))?.levels?.[0]; return l && g ? { ...g, built: `built a level called ${l.name}: ${l.blurb}` } : g; }).catch(() => null)),
    withBeliefs ? race(import('./_grow.js').then((m) => m.readGrowth()).catch(() => null)) : null,
    race(import('./_worldlab.js').then((m) => m.readWorld()).catch(() => null)),
    race(import('./_tokenlab.js').then((m) => m.readToken()).catch(() => null)),
    race(import('./_checkup.js').then((m) => m.readCheckup()).catch(() => null)),
    race(import('./_outside.js').then((m) => m.readOutside(2)).catch(() => [])),
    race(Promise.all([import('./_oslab.js').then((m) => m.readOs()).then((o) => o.lib.slice(-3).map((p) => ({ subject: `his operating system, ${p.name}`, hook: p.what }))).catch(() => []), import('./_memes.js').then((m) => m.readMemes()).then((m) => m.log.slice(0, 2).map((e) => ({ subject: `studying memes, ${e.title}`, hook: e.lesson }))).catch(() => []), import('./_scholar.js').then((m) => m.scholarLines()).then((l) => l.slice(0, 2).map((t) => ({ subject: 'studying', hook: t }))).catch(() => []), import('./_topics.js').then((m) => m.readTopics()).then((b) => b.topics.slice(0, 6).map((t) => ({ subject: `his own topic, ${t.name}`, hook: t.pitch }))).catch(() => []), import('./_content.js').then((m) => m.readBank()).catch(() => [])]).then((x) => x.flat())),
    race(import('./_myrules.js').then((m) => m.readRules()).catch(() => [])),
    race(import('./_oslab.js').then((m) => m.readInside()).catch(() => [])),
  ]);
  let abilities = [];
  if (cad?.spec) abilities = await import('./_cadlib.js').then((m) => m.abilities(cad.spec, cad.moves)).catch(() => []);
  const form = await tokenForm();
  const out = { rev, v: 2, ...(form ? { form } : {}), s: streamsFrom({ deep: deep || [], lab, cad, abilities, diary: diary || [], game, beliefs: grown?.beliefs || [], concepts: grown?.concepts || [], world, token, checkup, outside: outside || [], rules: rules || [], making: making || [], inside: inside || [] }), at: Date.now() };
  if (grown?.stats?.cycles) out.g = { cycles: grown.stats.cycles, refined: grown.stats.refined || 0, connected: grown.stats.connected || 0, wondered: grown.stats.wondered || 0, settled: grown.stats.settled || 0, concepts: (grown.concepts || []).length, beliefs: (grown.beliefs || []).length, growth: grown.log?.[0]?.growth || '', last: grown.log?.[0]?.at || 0, failed: grown.stats.failed || 0 };
  // a cycle that broke after his last good one: shown so a stuck loop is visible (just when and why, nothing private)
  if (out.g && grown.error?.at > out.g.last) out.g.broke = { at: grown.error.at, why: String(grown.error.why || '').slice(0, 80) };
  // his older thoughts stay on the web too: what each stream used to say (current first, then what came before), so the web
  // keeps growing as he does instead of only ever showing his latest few
  if (withBeliefs) out.s = await withHistory(out.s).catch(() => out.s);
  // thoughts people at the shrines let go leave the map
  if (withBeliefs) out.s = await import('./_spirits.js').then(async (m) => m.apply(out.s, await m.weighed(), { similar: (await import('./_loop.js')).similar })).catch(() => out.s);
  if (withBeliefs) await redis(['SET', 'pode:mindmap', JSON.stringify(out), 'EX', 600]).then(() => redis(['SET', 'pode:mind:last', JSON.stringify({ s: out.s, at: out.at }), 'EX', 259200])).catch(() => {});
  return out;
}
