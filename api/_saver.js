// saving credits for a while (the keeper, dec 31). his posts, his replies on X, the chat in his room, the board and the council keep their
// pace: those are for people. what he does on his own in the background runs less often. PODE_SAVER=off puts everything back to normal.
import { hasRedis, redis } from './_lib.js';
export const saverOn = () => String(process.env.PODE_SAVER || 'on').trim().toLowerCase() !== 'off';
/** hours between two runs of each background job while saving */
export const EVERY = { cad: 8, loop: 8, body: 12, grow: 12, world: 12, token: 12, checkup: 12, scout: 12, memes: 24, level: 24, os: 12, game: 24, director: 24, market: 48, scholar: 48 };
const key = (job) => `pode:saver:${job}`;
/** is it this job's turn? claims the turn when it is. a store that doesn't answer lets it run */
export async function turn(job, deps = {}) {
  const r = deps.redis || redis; if (!saverOn() || !EVERY[job] || !(deps.redis || hasRedis)) return true;
  return (await r(['SET', key(job), String(Date.now()), 'NX', 'EX', String(Math.round(EVERY[job] * 3600 - 1500))]).catch(() => 'OK')) === 'OK';
}
/** it was its turn, but it had nothing to do: the turn stays open */
export const giveBack = (job, deps = {}) => (saverOn() && EVERY[job] ? (deps.redis || redis)(['DEL', key(job)]).catch(() => {}) : null);

/** what the models are asked for, by day and model, so the keeper can see where credits go: calls, tokens in and out, web searches */
export async function meter(model, usage) {
  if (!hasRedis || !usage) return; const k = `pode:ai:use:${new Date().toISOString().slice(0, 10)}`, m = String(model || '?').replace(/^claude-/, '');
  const add = [['calls', 1], ['in', usage.input_tokens], ['cached', usage.cache_read_input_tokens], ['out', usage.output_tokens], ['search', usage.server_tool_use?.web_search_requests]].filter(([, n]) => n > 0);
  await Promise.all([...add.map(([w, n]) => redis(['HINCRBY', k, `${m}:${w}`, String(n)])), redis(['EXPIRE', k, '1209600'])]).catch(() => {});
}
