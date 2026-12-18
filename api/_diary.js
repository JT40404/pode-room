// Pode's daily diary (PUBLIC). Once a day, at the end of the day, pode writes what he learned, any ideas
// that were approved, and his general thoughts. It's shown on the room's "pode on solana" card with its date.
//
// Public, so it only uses things that are already public or harmless:
//   council results + his REVEALED practice calls (never a sealed one), lessons and ideas the keeper APPROVED
//   (council + developer only), what he studied (proof claim titles, the topic of his governance design work),
//   and what changed on Lean Client's GitHub.
// Never: his paper trading, market reads, sentiment, prices, anything unapproved, any sealed call.
import { hasRedis, redis } from './_lib.js';
import { askModel } from './_brain.js';
import { APP, extractJson } from './_apprentice.js';
import { history } from './_gov.js';

const DAY = 86400_000;
const K = { list: 'pode:journal', busy: 'pode:journal:busy' };
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const since = (x, t) => (x?.reviewedAt || x?.at || 0) > t;

/** things that must never appear in a public diary entry */
export const FORBIDDEN = /\$\s?\d|\bprice|\bbuy\b|\bbuying\b|\bsell\b|\bselling\b|\bmoon|\bpump it|\bto the moon|financial advice|\bnfa\b|\bpaper (book|trad)|\bportfolio|\bposition(s)?\b|\bbullish|\bbearish|\bfear\s*&?\s*greed|\bLEAN token\b|\$LEAN\b/i;

/** gather the day's public-safe material */
export async function material(now = Date.now(), { rounds = () => history(3) } = {}) {
  const from = now - DAY - 3600_000; // the last day, with a little overlap
  const list = async (k, n = 20) => ((await redis(['LRANGE', k, 0, n - 1])) || []).map(parse).filter(Boolean);
  const [councilLessons, devLessons, ideas, digests, proofReviews, designs, calls] = await Promise.all([
    list('pode:app:lessons'), list('pode:practice:lessons:dev'), list('pode:app:ideas'),
    list('pode:leangit:digests', 5), list('pode:practice:proofreviews', 5), list('pode:practice:delegation', 3),
    redis(['LRANGE', 'pode:app:calls', 0, 2]).then((ids) => Promise.all((ids || []).map((id) => redis(['GET', `pode:app:call:${id}`]).then(parse)))),
  ]);
  const closed = ((await rounds().catch(() => [])) || []).filter((r) => r?.closedAt > from);
  const cur = parse(await redis(['GET', 'pode:gov:current']));
  return {
    council: {
      closed: closed.map((r) => ({ id: r.id, n: r.n, winner: r.result?.winner || null, why: r.result?.why || null, voters: r.result?.voters ?? 0 })),
      open: cur?.status === 'voting' ? { n: cur.n, endsAt: cur.endsAt } : null,
      revealed: (calls || []).filter((c) => c?.revealed && (c.revealedAt || 0) > from).map((c) => ({ round: c.round, call: c.call, matched: c.score?.matched ?? null, result: c.result || null })),
      sealedNow: (calls || []).some((c) => c && !c.revealed), // only "a call is sealed", never which
      forecastScored: (calls || []).filter((c) => (c?.score?.forecast?.at || 0) > from).map((c) => ({ round: c.round, right: c.score.forecast.right, of: c.score.forecast.of })),
    },
    learned: [...councilLessons, ...devLessons].filter((l) => since(l, from)).map((l) => clip(l.text, 220)),
    ideas: ideas.filter((i) => since(i, from)).map((i) => clip(i.title, 90)),
    studied: [
      ...proofReviews.filter((r) => since(r, from)).map((r) => `read lean proofs: ${r.reviews.map((x) => x.title || x.id).join('; ')}`),
      ...designs.filter((d) => since(d, from)).map(() => 'worked on a design for letting holders delegate their council vote'),
    ],
    leanNews: digests.filter((d) => since(d, from)).map((d) => clip(d.digest, 400)),
  };
}

const quiet = (m) => !m.council.closed.length && !m.council.revealed.length && !m.council.forecastScored.length && !m.learned.length && !m.ideas.length && !m.studied.length && !m.leanNews.length;

/** write today's entry (once per day) */
export async function writeDiary(now = Date.now(), { ask = askModel, mat = material } = {}) {
  if (!hasRedis || !process.env.ANTHROPIC_API_KEY) return { skipped: 'off' };
  const last = parse(await redis(['LINDEX', K.list, 0]));
  if (last && now - last.at < 20 * 3600_000) return { skipped: 'already wrote today' };
  const got = await redis(['SET', K.busy, '1', 'NX', 'EX', 180]);
  if (got !== 'OK') return { busy: true };
  try {
    const m = await mat(now);
    const facts = JSON.stringify(m);
    const prompt = `Write today's entry in your public diary. People visiting your room will read it.
What happened and what you took in today (public-safe facts; don't add any others):
${facts}
${quiet(m) ? 'Nothing much happened today. Keep it short: a few honest lines about your day in the room.' : ''}

Write it as pode: calm, stern, dry, a little light AAVE, lowercase. First person. 3 to 6 short lines, under 650 characters.
- say what you learned or studied, if anything, in plain words
- mention an approved idea if there is one, using its exact title
- council: say what holders chose; if a practice call was revealed say whether holders agreed with you. if a call is sealed, you can say a call is sealed but NEVER hint which way
- then a general thought (the room, the plant, beans, visitors, being in training)
Never: prices, numbers about the market, buying or selling, trading, portfolios, predictions, advice, hype, or promoting any token.
Reply with JSON only: {"entry":"...","learned":["up to 3 short items, only from the facts, or empty"]}`;
    let out = null;
    for (let tries = 0; tries < 2 && !out; tries++) {
      const o = extractJson(await ask({ system: 'You are pode, writing your own diary. Plain, honest, short. Public: no prices, no trading, no advice, never reveal a sealed call.', messages: [{ role: 'user', content: prompt + (tries ? '\nYour last draft broke a rule. Stick to learning, the council and your room.' : '') }], maxTokens: 700, model: APP.model }));
      const text = clip(o?.entry, 700);
      const learned = (Array.isArray(o?.learned) ? o.learned : []).slice(0, 3).map((x) => clip(x, 160)).filter(Boolean);
      // approved idea titles are allowed verbatim (one might contain a dollar tier, like "add a $10k airdrop tier")
      const scrub = (t) => m.ideas.reduce((x, i) => x.split(i).join(' '), t);
      if (text && !FORBIDDEN.test(scrub(text)) && !learned.some((x) => FORBIDDEN.test(scrub(x)))) out = { text, learned };
    }
    if (!out) out = { text: quiet(m) ? 'quiet day in the room. pode watched the plant. the plant watched back.' : 'long day. pode studied. pode will explain himself tomorrow.', learned: [], fallback: true };
    const entry = { at: now, ...out, ideas: m.ideas.slice(0, 3) };
    await redis(['LPUSH', K.list, JSON.stringify(entry)]);
    await redis(['LTRIM', K.list, 0, 59]);
    return { wrote: true, chars: entry.text.length, fallback: !!out.fallback };
  } finally {
    await redis(['DEL', K.busy]);
  }
}

export async function journal(n = 7) {
  if (!hasRedis) return [];
  return ((await redis(['LRANGE', K.list, 0, n - 1])) || []).map(parse).filter(Boolean);
}
