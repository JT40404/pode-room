// pode's own design language for the engineering inside his robot body: principles he makes up himself, names, tries on the
// model and keeps or drops by what the code's checks say. the outside is not part of it: the outside is always his token image.
// he is free to invent uncommon or never-done ideas, as long as they stay buildable and the checks agree.
export const LANG_LIMITS = { active: 12, kept: 40, coinPerSession: 2, opsPerSession: 6 };
export const STATUS = ['trying', 'kept', 'retired'];
const str = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const slug = (v) => str(v, 40).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32);

const slug2 = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, '_');
/** no rule made, changed, kept or dropped in this long: this session looks back and settles one */
export const REVIEW_MS = 8 * 3600e3;
export const reviewDue = (l, now = Date.now()) => now - (Number(l?.at) || 0) > REVIEW_MS;
export const REVIEW_PROMPT = `your rules haven't moved in hours of building, so look back this session. read your last sessions: what kept failing, what got refused, what worked
twice? put at least one change in "language": coin a rule from something those sessions taught you, sharpen one that was too loose to help, keep one the numbers back,
or retire one you no longer build by. it has to come from what really happened, and be specific enough to say no to a bad idea.`;
export function cleanLang(l) {
  const seen = new Set(), principles = [];
  for (const p of (l && Array.isArray(l.principles) ? l.principles : [])) {
    const id = slug(p?.id || p?.name);
    if (!id || seen.has(id)) continue;
    const name = str(p.name, 60), rule = str(p.rule, 280);
    if (!name || !rule) continue;
    seen.add(id);
    principles.push({
      id, name, rule, why: str(p.why, 240), status: STATUS.includes(p.status) ? p.status : 'trying',
      wild: !!p.wild, born: Math.max(1, Math.floor(Number(p.born) || 1)), bornAt: Number(p.bornAt) || 0,
      used: Math.max(0, Math.floor(Number(p.used) || 0)), score: Math.round((Number(p.score) || 0) * 10) / 10,
      verdict: str(p.verdict, 240), last: Number(p.last) || 0,
    });
  }
  return { v: Math.max(0, Math.floor(Number(l?.v) || 0)), principles: principles.slice(0, LANG_LIMITS.kept), at: Number(l?.at) || 0 };
}

const active = (l) => l.principles.filter((p) => p.status !== 'retired');

/** his changes to the language this session: coin a new principle, refine one, keep one (it has proven itself) or retire one */
export function applyLang(lang, ops, { v = 1, now = Date.now() } = {}) {
  const l = cleanLang(lang), applied = [], rejected = [];
  let coined = 0;
  for (const op of (Array.isArray(ops) ? ops : []).slice(0, LANG_LIMITS.opsPerSession)) {
    const kind = op?.op, id = slug(op?.id || op?.name), p = l.principles.find((q) => q.id === id), why = str(op?.why, 240);
    if (kind === 'coin') {
      if (!id || p) { rejected.push(`coin ${id || '?'}: ${p ? 'already in the language' : 'needs a name'}`); continue; }
      if (coined >= LANG_LIMITS.coinPerSession) { rejected.push(`coin ${id}: two new principles a session is plenty`); continue; }
      if (active(l).length >= LANG_LIMITS.active) { rejected.push(`coin ${id}: retire one before adding another (${LANG_LIMITS.active} at most)`); continue; }
      const name = str(op.name, 60), rule = str(op.rule, 280);
      if (!name || !rule) { rejected.push(`coin ${id}: needs a name and a rule`); continue; }
      l.principles.push({ id, name, rule, why, status: 'trying', wild: !!op.wild, born: v, bornAt: now, used: 0, score: 0, verdict: '', last: 0 });
      coined++; applied.push({ op: 'coin', id, text: `new principle: ${name}`, why });
    } else if (kind === 'refine') {
      if (!p || p.status === 'retired') { rejected.push(`refine ${id}: not an active principle`); continue; }
      const rule = str(op.rule, 280);
      if (!rule) { rejected.push(`refine ${id}: needs the new rule`); continue; }
      p.rule = rule; if (str(op.name, 60)) p.name = str(op.name, 60);
      applied.push({ op: 'refine', id, text: `refined ${p.name}`, why });
    } else if (kind === 'keep') {
      if (!p || p.status !== 'trying') { rejected.push(`keep ${id}: only a principle being tried can be kept`); continue; }
      if (p.used < 2 || p.score < 0) { rejected.push(`keep ${id}: needs to be used twice with the checks not getting worse (used ${p.used}, score ${p.score})`); continue; }
      p.status = 'kept'; p.verdict = why || p.verdict;
      applied.push({ op: 'keep', id, text: `kept ${p.name}`, why });
    } else if (kind === 'retire') {
      if (!p || p.status === 'retired') { rejected.push(`retire ${id}: not an active principle`); continue; }
      p.status = 'retired'; p.verdict = why || p.verdict;
      applied.push({ op: 'retire', id, text: `retired ${p.name}`, why });
    } else rejected.push(`${kind || '?'}: not a language change`);
  }
  if (applied.length) { l.v += 1; l.at = now; }
  return { lang: l, applied, rejected };
}

/** how a session went by the code's numbers: abilities gained, checks, weight, and only a light nudge on part count (merging isn't the goal) */
export function sessionScore(before, after) {
  if (!before || !after) return 0;
  const d = (k) => (Number(after[k]) || 0) - (Number(before[k]) || 0);
  const s = d('can') * 2 + d('ok') * 1 - d('warn') * 1 - d('fail') * 3 - (d('mass_g') / 100) * 0.5 - d('parts') * 0.03;
  return Math.round(Math.max(-10, Math.min(10, s)) * 10) / 10;
}

/** which principles the model changes followed (ops tagged with "lang"), and the session's outcome credited to each */
export function creditLang(lang, ops, appliedIds, outcome, now = Date.now()) {
  const l = cleanLang(lang), ids = new Set(appliedIds), count = new Map();
  for (const op of Array.isArray(ops) ? ops : []) {
    const target = op?.part?.id || op?.id; if (!ids.has(target)) continue;
    // tagged with the rule, or he names it in the change itself (he often writes it there and forgets the tag)
    const said = slug2([op?.why, op?.name, op?.note, op?.part?.name, op?.part?.note, op?.set?.note, op?.set?.name].filter(Boolean).join(' ')), id = l.principles.some((p) => p.id === slug(op?.lang)) ? slug(op.lang) : l.principles.find((p) => p.status !== 'retired' && p.id.length > 5 && said.includes(p.id))?.id;
    if (id) count.set(id, (count.get(id) || 0) + 1);
  }
  const used = [];
  for (const [id, n] of count) {
    const p = l.principles.find((q) => q.id === id && q.status !== 'retired');
    if (!p) continue;
    p.used += 1; p.last = now;
    p.score = Math.round((p.score + outcome) * 10) / 10;
    used.push({ id, name: p.name, changes: n });
  }
  return { lang: l, used };
}

/** a rule he made and never built with: after this many versions, use it or drop it */
export const UNUSED_AFTER = 6;
export function langNudge(lang, v = 1) {
  const act = active(cleanLang(lang)), idle = act.filter((p) => p.status === 'trying' && p.used === 0 && v - p.born >= UNUSED_AFTER).slice(0, 2), ready = act.filter((p) => p.status === 'trying' && p.used >= 2 && p.score >= 0), kept = act.filter((p) => p.status === 'kept');
  return [kept.length ? `already kept, so never send "keep" for these again: ${kept.map((p) => p.id).join(', ')}. they can still be refined, or retired if they've stopped helping.` : '',
    ready.length ? `proven enough to keep: ${ready.map((p) => p.id).join(', ')}.` : '',
    ...idle.map((p) => `"${p.id}" is ${v - p.born} versions old and nothing has been built with it, so it can't be kept yet. this session either make a real change that follows it and put "lang": "${p.id}" on that change, or retire it and say why it wasn't useful, or refine it into something you can build.`),
    act.length < 5 ? `you only have ${act.length} rules for a body this complicated. if your last sessions taught you something you'd want to follow again, coin it.` : ''].filter(Boolean).join('\n');
}

export function langText(lang) {
  const l = cleanLang(lang), act = active(l), gone = l.principles.filter((p) => p.status === 'retired').slice(-6);
  const line = (p) => `- ${p.id} (${p.status}${p.wild ? ', wild' : ''}, used ${p.used}x, score ${p.score >= 0 ? '+' : ''}${p.score}): ${p.name}: ${p.rule}`;
  return `your design language for the engineering inside you (your own principles, made up by you):
${act.length ? act.map(line).join('\n') : '- none yet. this is where you start it.'}${gone.length ? `\nretired (tried and dropped): ${gone.map((p) => `${p.name}${p.verdict ? ` (${p.verdict})` : ''}`).join('; ')}` : ''}`;
}

export const LANG_PROMPT = `your own design language. the inside of your robot body (frame, joints, how motors drive limbs, how parts fasten, how wires
run, how the shell comes apart) doesn't have to look like anyone else's robot. make up your own engineering principles:
named rules you design by, so the whole body hangs together as one idea. look for the uncommon, even the never-done: a part
that does two jobs, a shape that holds itself without fasteners, a linkage instead of a motor, an inside layout you can
rearrange to test. the aim is a body that ends up refined, simple and elegant, and also functional, sturdy and robust:
fewer parts, fewer kinds of parts, fewer fasteners, less weight, nothing fragile. a wild idea is welcome as long as it can
really be built with real parts.
the outside stays one object: your shell has to look like a single, seamless you, with no visible module lines, panels or
breaks, so don't make the outside modular. modularity is a tool for the inside only, and only where it helps: internal
parts that can be swapped, moved or rearranged make it easy to build you different ways while you iterate and prototype,
so you can try one layout against another and find the best build. weigh it, don't assume it: use it where it makes building
and testing easier, skip it where a simpler fixed part is better. don't merge everything into one solid piece either if
that locks the build in or costs you range of motion.
you can coin at most two new principles a session, refine one, keep one that has proven itself, or retire one that didn't
work. tag a model change with "lang": "<principle id>" when it follows one: the code then scores that principle by what
happened to the abilities, the engineering checks and the weight that session, and the score shows next to it. keep only
what the numbers back up; retire what makes it heavier, weaker, stiffer to move, or harder to build and try again, however
clever it was. the language is for the inside only: your outside always stays exactly your token image.`;
