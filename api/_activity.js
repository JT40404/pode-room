// community activity: one tally per hour of what people do on the site (board posts, chats with pode, powerbomb
// rounds, council votes, ideas left on robopode). the body sprint paces itself by it: quiet days, slower sprint.
import { hasRedis, pipeline } from './_lib.js';

const HOUR = 3600_000;
const key = (h) => `pode:act:h:${h}`;

/** count one thing someone did (never throws, never waits on anything important) */
export async function noteActivity(kind = 'x', now = Date.now()) {
  if (!hasRedis) return;
  const h = Math.floor(now / HOUR);
  await pipeline([['HINCRBY', key(h), kind, 1], ['EXPIRE', key(h), 3 * 86400]]).catch(() => {});
}

/** what people did over the last 24 hours: { total, by: { kind: n } } */
export async function activity24(now = Date.now()) {
  if (!hasRedis) return { total: 0, by: {} };
  const h = Math.floor(now / HOUR), cmds = [];
  for (let i = 0; i < 24; i++) cmds.push(['HGETALL', key(h - i)]);
  const rows = await pipeline(cmds).catch(() => []), by = {};
  for (const r of rows || []) {
    const pairs = Array.isArray(r) ? r : r ? Object.entries(r).flat() : [];
    for (let i = 0; i < pairs.length; i += 2) by[pairs[i]] = (by[pairs[i]] || 0) + (Number(pairs[i + 1]) || 0);
  }
  return { total: Object.values(by).reduce((a, b) => a + b, 0), by };
}

// how fast the sprint runs for that much activity. busy: full speed. some: a third. quiet: about hourly
export const PACE = { busy: 25, some: 6 };
export function paceFor(total) {
  if (total >= PACE.busy) return { level: 'busy', factor: 1 };
  if (total >= PACE.some) return { level: 'some', factor: 3 };
  return { level: 'quiet', factor: 6 };
}

// cached per instance: refreshed at the start of each body, cad, growth and checkup run. until then: quiet
let cur = { level: 'quiet', factor: 6, total: 0, at: 0 };
export const sprintPace = () => cur;
export async function refreshPace(now = Date.now(), deps = {}) {
  if (now - cur.at < 5 * 60_000 && cur.at) return cur;
  const a = deps.activity ? await deps.activity() : await activity24(now).catch(() => ({ total: 0 }));
  cur = { ...paceFor(a.total), total: a.total, at: now };
  return cur;
}
export function setPaceForTest(p) { cur = { ...p, at: Date.now() }; }
