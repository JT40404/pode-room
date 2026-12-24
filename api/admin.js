// Owner controls. Authorization: Bearer <ADMIN_SECRET>
// GET                       -> status (paused?, budgets, mode)
// POST { pause: "reason" }  -> pause all of pode's spending
// POST { resume: true }     -> resume
// POST { council: true }    -> run the bean council now (still fully validated)
// POST { airdropRound: { id, usd | auto: true | budget, start?, end? } } -> open an airdrop round
//      usd = dollar budget (price locked now), auto = dollars from AIRDROP_TIERS by market cap, budget = tokens
// GET  also returns his learning loop (lessons and recent passes)
// GET  also returns the live market (price, market cap, liquidity) and what the tiers say right now
// POST { notebookRemove: "<exact note>" } | { notebookWipe: true } | { forgetKey: "w:<wallet>" | "p:<wallet>" | "b:<browser id>" }
// POST { airdropClose: true } -> close the current round
import crypto from 'node:crypto';
import { readJson, hasRedis, redis, rateLimit, clientIp } from './_lib.js';
import { POLICY, spendingActive, ledger, day } from './_treasury.js';
import { BRAIN, paused, setPaused, runCouncil } from './_judgment.js';
import { setRound, closeRound, getRound, AIRDROP } from './_airdrop.js';
import { getMarket, tierUsd } from './_price.js';
import { memoryStats, notebookRemove, notebookWipe, forgetKey } from './_memory.js';

function authorized(req) {
  const secret = process.env.ADMIN_SECRET || '';
  const got = String(req.headers.authorization || '');
  const want = `Bearer ${secret}`;
  return secret.length >= 16 && got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!(await rateLimit('admin', clientIp(req), 30))) return res.status(429).json({ error: 'slow down' });
  if (!authorized(req)) return res.status(401).json({ error: 'unauthorized' });
  if (!hasRedis) return res.status(503).json({ error: 'redis required' });

  if (req.method === 'POST') {
    const b = readJson(req);
    if (b.pause) await setPaused(typeof b.pause === 'string' ? b.pause : 'paused by owner');
    if (b.resume) await setPaused(null);
    if (b.council) return res.status(200).json({ council: await runCouncil({ force: true }) });
    try {
      if (b.airdropRound) await setRound(b.airdropRound);
      if (b.airdropClose) await closeRound();
      if (b.notebookRemove) await notebookRemove(b.notebookRemove);
      if (b.notebookWipe) await notebookWipe();
      if (b.forgetKey) await forgetKey(b.forgetKey);
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }
  }
  return res.status(200).json({
    mode: POLICY.mode,
    style: POLICY.style,
    active: spendingActive(),
    paused: await paused(),
    brain: BRAIN,
    spentToday: { brain: (await redis(['GET', `pode:spent:brain:${day()}`])) || '0' },
    memory: await memoryStats().catch(() => ({ enabled: false })),
    airdrop: { round: await getRound().catch(() => null), params: AIRDROP },
    market: await getMarket().then((m) => ({ ...m, tierUsdNow: tierUsd(m.marketCapUsd) })).catch((e) => ({ error: e.message })),
    ledger: await ledger(20),
    grow: await import('./_grow.js').then((m) => m.readGrowth()).catch(() => ({ enabled: false })), // his mind growing on its own: beliefs + recent cycles
    loop: await import('./_loop.js').then((m) => m.readLoop()).catch(() => ({ enabled: false })), // his learning loop: lessons + recent passes (keeper only)
  });
}
