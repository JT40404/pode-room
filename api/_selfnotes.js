// pode's notes to himself: the lessons he writes from his own results, used right away.
// The keeper still has the last word: approving one promotes it to a trusted lesson, rejecting one removes it.
// They only ever come from pode reflecting on his own scored record (code-computed facts), never from visitors.
import { hasRedis, redis } from './_lib.js';

export const SELF_MAX = 10;
/** pode (the name and the token) is always lowercase when shown. stored text is left as it was (sealed calls must keep their fingerprint) */
export const lc = (s) => (typeof s === 'string' ? s.replace(/\bPode\b|(?<![_A-Za-z0-9])PODE(?![_A-Za-z0-9])/g, 'pode') : s);
export const selfKey = (role = null) => (role ? `pode:practice:selfnotes:${role}` : 'pode:app:selfnotes');
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

/** add a note pode wrote from his own results (newest first, capped) */
export async function addSelfNote({ id, text, role = null, round = null }) {
  if (!hasRedis || !text) return;
  await redis(['LPUSH', selfKey(role), JSON.stringify({ id, text, round, at: Date.now() })]);
  await redis(['LTRIM', selfKey(role), 0, SELF_MAX - 1]);
}

export async function selfNotes(role = null, n = SELF_MAX) {
  if (!hasRedis) return [];
  return ((await redis(['LRANGE', selfKey(role), 0, n - 1])) || []).map(parse).filter(Boolean);
}

/** the keeper reviewed it: either way it leaves the self-notes (approved ones move to the trusted lessons) */
export async function dropSelfNote(id, role = null) {
  if (!hasRedis || !id) return;
  const all = (await redis(['LRANGE', selfKey(role), 0, 99])) || [];
  for (const s of all) if (parse(s)?.id === id) await redis(['LREM', selfKey(role), 1, s]);
}

export async function selfNotesText(role = null) {
  const l = await selfNotes(role);
  return l.length ? l.map((x) => `- ${x.text}`).join('\n') : '(none yet)';
}
