// pode's council duties: things he now does on his own.
//   1. announces each round when it opens, and explains the result when it closes
//   2. proposes the next round's ballot (applied when the next round opens, unless the keeper vetoes it)
//   3. sets the theme for a /b/ contest, if "bounty" is on the ballot
// None of these move money. Code checks everything he writes: the ballot can only use options the keeper allows
// (and always keeps "keep" and "pode's pick"), and public text goes through the same filter as his diary.
import { hasRedis, redis } from './_lib.js';
import { askModel, DIALECT } from './_brain.js';
import { current, history, choicesOf, ballot, CHOICE_WORD } from './_gov.js';
import { FORBIDDEN } from './_diary.js';
import { lc } from './_selfnotes.js';

export const DK = {
  note: (id) => `pode:app:note:${id}`, // { open: {text, at}, close: {text, at} }
  next: 'pode:app:nextballot', // { after, choices, why, at, vetoed }
  theme: (id) => `pode:app:theme:${id}`, // { text, at }
  lock: (id, kind) => `pode:app:duty:${id}:${kind}`,
};
export const BALLOT_WAIT_HOURS = 24; // the keeper has this long to veto a proposed ballot
const MIN_OPTIONS = 5;
const OPEN_V = 'open3'; // bump to have pode rewrite the current round's announcement
const ALWAYS = ['keep', 'podepick'];
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const VOICE_BASE = 'You are pode. Calm, dry, a little warm, lowercase. You run the council for your token\'s holders. Never mention prices, market caps in dollars, trading, financial advice, or anything about what the token will do. Never tell people how to vote. Never claim to be any kind of animal or thing: pode is just pode. Always write your own name and your token as "pode" (and $pode), lowercase, even at the start of a sentence.';
const VOICE = `${VOICE_BASE}\n\n${DIALECT}`;
const extractJson = (t) => { const m = /\{[\s\S]*\}/.exec(String(t || '')); try { return m ? JSON.parse(m[0]) : null; } catch { return null; } };

/** public text he wrote: kept only if it passes the filter, has no links and isn't empty */
export function safeText(s, n) {
  const t = clip(s, n).replace(/\bPode\b|(?<![_A-Za-z0-9])PODE(?![_A-Za-z0-9])/g, 'pode');
  if (!t || FORBIDDEN.test(t) || /https?:|www\.|\.com\b|\.org\b/i.test(t)) return null;
  return t;
}

/** his proposed ballot, cleaned by code */
export function cleanBallot(list, allowed = ballot()) {
  const want = [...new Set((Array.isArray(list) ? list : []).map((x) => String(x).toLowerCase()).filter((c) => allowed.includes(c)))];
  for (const c of ALWAYS) if (allowed.includes(c) && !want.includes(c)) want.push(c);
  if (want.length < Math.min(MIN_OPTIONS, allowed.length)) return null;
  return allowed.filter((c) => want.includes(c)); // the keeper's order
}

async function once(id, kind) {
  return (await redis(['SET', DK.lock(id, kind), String(Date.now()), 'NX', 'EX', 86400 * 30])) === 'OK';
}
const words = (cs) => cs.map((c) => CHOICE_WORD[c] || c).join(', ');

/** 1a. announce a round that just opened */
export async function announceOpen(round, { ask = askModel, trust = null } = {}) {
  if (!(await once(round.id, OPEN_V))) return null;
  const past = (await history(3)).filter((h) => h.status === 'closed').map((h) => `${h.id}: ${h.result?.winner ? CHOICE_WORD[h.result.winner] || h.result.winner : `nothing (${h.result?.why || 'no result'})`}`).join('; ') || 'none yet';
  const prompt = `A new council round just opened. Write a short public announcement for the council window (under 380 characters).
Facts you may use: round ${round.id}${round.testing ? ' (testing)' : ''}. options: ${words(choicesOf(round))}. the pot is everything you hold above your floor; it moves with your wallet, so never state a number for it (the council window shows the live pot). voting closes ${new Date(round.endsAt).toISOString().slice(0, 16).replace('T', ' ')} UTC. ${round.holders ?? round.eligible ?? '?'} wallets can vote. past rounds: ${past}.${trust ? ` your trust level: ${trust.level} (${trust.name}), so "pode's pick" would move ${trust.pct}% of the pot.` : ''}
Say what's on the ballot and how to take part (the council button, "pick this", then scan with a wallet app). Don't favour any option. Reply with JSON only: {"text":"..."}`;
  const text = safeText(extractJson(await ask({ system: VOICE, messages: [{ role: 'user', content: prompt }], maxTokens: 300 }))?.text, 420);
  if (!text) return null;
  const note = parse(await redis(['GET', DK.note(round.id)])) || {};
  note.open = { text, at: Date.now() };
  await redis(['SET', DK.note(round.id), JSON.stringify(note)]);
  return text;
}

/** 1b. explain a closed round, next to his revealed call */
export async function explainClose(round, { ask = askModel, call = null } = {}) {
  if (!(await once(round.id, 'close'))) return null;
  const r = round.result || {};
  const totals = Object.entries(r.totals || {}).filter(([, v]) => Number(v) > 0).map(([k, v]) => `${CHOICE_WORD[k] || k} ${Math.floor(v).toLocaleString('en-US')}`).join(', ') || 'no votes';
  const pick = r.podePick ? ` holders chose "pode's pick", so your call happened: ${r.podePick.call ? `${CHOICE_WORD[r.podePick.call]} at ${r.podePick.pct}% of the pot` : `nothing (${r.podePick.why})`}.` : '';
  const prompt = `Council round ${round.id} just closed. Explain the result to holders in the council window (under 460 characters).
Facts: ${r.voters ?? 0} wallets voted. vote weight by option: ${totals}. result: ${r.winner ? CHOICE_WORD[r.winner] : `nothing happens (${r.why || 'no result'})`}.${pick} what was done: ${r.outcome?.dryrun ? 'test mode, nothing was actually sent' : r.outcome?.done ? 'carried out' : r.outcome?.why || 'nothing'}.${r.poll?.voters ? ` the site poll (25% of the result) had ${r.poll.voters} votes.` : ''}${call ? ` your own sealed call was ${call.call}; you predicted holders would pick ${call.prediction?.winner || '?'}.` : ''}
Say plainly what happened and what it means for the next round. If your prediction was wrong, say so in a few words. Reply with JSON only: {"text":"..."}`;
  const text = safeText(extractJson(await ask({ system: VOICE, messages: [{ role: 'user', content: prompt }], maxTokens: 350 }))?.text, 500);
  if (!text) return null;
  const note = parse(await redis(['GET', DK.note(round.id)])) || {};
  note.close = { text, at: Date.now() };
  await redis(['SET', DK.note(round.id), JSON.stringify(note)]);
  return text;
}

/** 2. propose the next ballot from how the past rounds went */
export async function proposeBallot(round, { ask = askModel } = {}) {
  if (!(await once(round.id, 'ballot'))) return null;
  const allowed = ballot();
  const rounds = (await history(5)).filter((h) => h.status === 'closed');
  const lines = rounds.map((h) => {
    const t = h.result?.totals || {};
    return `${h.id}: options ${words(choicesOf(h))}. weight ${Object.entries(t).filter(([, v]) => Number(v) > 0).map(([k, v]) => `${CHOICE_WORD[k] || k} ${Math.floor(v)}`).join(', ') || 'none'}. site poll ${Object.entries(h.result?.poll?.counts || {}).map(([k, v]) => `${CHOICE_WORD[k] || k} ${v}`).join(', ') || 'none'}. result ${h.result?.winner || 'nothing'}.`;
  }).join('\n') || 'no closed rounds yet';
  const prompt = `Choose the options for the next council round. Allowed options (the keeper's list): ${allowed.join(', ')}.
Past rounds:
${lines}
A shorter ballot is easier to vote on, but drop an option only if holders keep ignoring it. "keep" and "podepick" always stay. Keep at least ${MIN_OPTIONS}.
Reply with JSON only: {"choices":["..."],"why":"under 240 characters, public"}`;
  const out = extractJson(await ask({ system: VOICE, messages: [{ role: 'user', content: prompt }], maxTokens: 300 }));
  const choices = cleanBallot(out?.choices, allowed);
  if (!choices) return null;
  const rec = { after: round.id, choices, why: safeText(out?.why, 260) || '', at: Date.now(), vetoed: false };
  await redis(['SET', DK.next, JSON.stringify(rec)]);
  return rec;
}

/** the ballot a new round opens with: his proposal once the keeper has had a day to veto it, otherwise the keeper's list */
export async function ballotForOpen(now = Date.now()) {
  const allowed = ballot();
  if (!hasRedis) return { choices: allowed, by: 'keeper' };
  const p = parse(await redis(['GET', DK.next]));
  if (!p || p.vetoed || p.used || now - p.at < BALLOT_WAIT_HOURS * 3600_000) return { choices: allowed, by: 'keeper' };
  const choices = cleanBallot(p.choices, allowed); // the keeper's list may have changed since
  if (!choices) return { choices: allowed, by: 'keeper' };
  await redis(['SET', DK.next, JSON.stringify({ ...p, used: now })]);
  return { choices, by: 'pode', why: p.why };
}

export async function vetoBallot(note = '') {
  const p = parse(await redis(['GET', DK.next]));
  if (!p || p.used) return { ok: false, reason: 'no proposed ballot waiting' };
  await redis(['SET', DK.next, JSON.stringify({ ...p, vetoed: true, note: clip(note, 200) })]);
  return { ok: true };
}

/** 3. a theme for the /b/ contest, set while the vote is open (used only if bounty wins) */
export async function pickTheme(round, { ask = askModel } = {}) {
  if (!choicesOf(round).includes('bounty') || !(await once(round.id, 'theme'))) return null;
  const old = [];
  for (const h of await history(6)) { const t = parse(await redis(['GET', DK.theme(h.id)])); if (t?.text) old.push(t.text); }
  const prompt = `If holders vote "bounty" this round, there's a contest on /b/ (the board). Pick its theme: something people can make art, memes or writing about, to do with you, your room or the board. Keep it friendly and open to everyone.${old.length ? ` Don't repeat: ${old.join('; ')}.` : ''}
Reply with JSON only: {"theme":"under 90 characters"}`;
  const text = safeText(extractJson(await ask({ system: VOICE, messages: [{ role: 'user', content: prompt }], maxTokens: 150 }))?.theme, 100);
  if (!text) return null;
  await redis(['SET', DK.theme(round.id), JSON.stringify({ text, at: Date.now() })]);
  return text;
}

export async function themeFor(roundId) {
  return hasRedis ? parse(await redis(['GET', DK.theme(roundId)]))?.text || null : null;
}

/** what the room shows: his notes on the current round and the last closed one, and the proposed ballot */
export async function dutiesPublic(round, { admin = false } = {}) {
  if (!hasRedis) return null;
  const last = (await history(1))[0];
  const ids = [...new Set([round?.id, last?.id].filter(Boolean))];
  const notes = {};
  for (const id of ids) { const n = parse(await redis(['GET', DK.note(id)])); if (n) notes[id] = Object.fromEntries(Object.entries(n).map(([k, v]) => [k, { ...v, text: lc(v.text) }])); }
  const p = parse(await redis(['GET', DK.next]));
  const next = p && !p.used ? { choices: p.choices, why: p.why, at: p.at, vetoed: !!p.vetoed, appliesAfter: p.at + BALLOT_WAIT_HOURS * 3600_000, ...(admin ? { note: p.note || null } : {}) } : null;
  return { notes, next, theme: round?.status === 'voting' && choicesOf(round).includes('bounty') ? await themeFor(round.id) : null };
}

/** one duty per run, in order of what matters most right now */
export async function runDuties(deps = {}) {
  const round = await current();
  const AP = await import('./_apprentice.js');
  if (round?.status === 'voting') {
    if (!(await redis(['EXISTS', DK.lock(round.id, OPEN_V)]))) return { announced: await announceOpen(round, { ...deps, trust: await AP.trustLevel().catch(() => null) }) };
    if (choicesOf(round).includes('bounty') && !(await redis(['EXISTS', DK.lock(round.id, 'theme')]))) return { theme: await pickTheme(round, deps) };
    return {};
  }
  const closed = round?.status === 'closed' ? round : (await history(1))[0];
  if (!closed || closed.status !== 'closed') return {};
  if (!(await redis(['EXISTS', DK.lock(closed.id, 'close')]))) {
    const rec = parse(await redis(['GET', `pode:app:call:${closed.id}`]));
    let call = null;
    if (rec?.revealed) call = { call: rec.call, prediction: rec.prediction };
    return { explained: await explainClose(closed, { ...deps, call }) };
  }
  if (!(await redis(['EXISTS', DK.lock(closed.id, 'ballot')]))) return { ballot: await proposeBallot(closed, deps) };
  return {};
}
