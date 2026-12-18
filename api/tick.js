// Pode's heartbeat, run by Vercel Cron (see vercel.json), so he keeps living,
// noticing feeds and writing his on-chain diary even when nobody is watching.
import { chainState } from './_feeds.js';
import { sharedThought } from './_brain.js';
import { runCouncil } from './_judgment.js';
import { advance as advanceGov, flushMemos } from './_gov.js';
import { dailyMetrics } from './_metrics.js';
import { runApprentice } from './_apprentice.js';
import { preflight, TREASURY_PROGRAMS } from './_preflight.js';
import { redis } from './_lib.js';
import { log } from './_treasury.js';

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'unauthorized' });
  const out = {};
  try { out.chain = (await chainState({ force: true })).enabled; } catch (e) { out.chainError = e.message; }
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const mind = await sharedThought({ activity: 'idle', energy: 70, hunger: 40 }, { force: true });
      out.thought = mind?.say;
      out.diarySig = mind?.diarySig || null;
    } catch (e) { out.thinkError = e.message; }
  }
  try { out.council = await runCouncil(); } catch (e) { out.councilError = e.message; }
  try { out.gov = await advanceGov(); } catch (e) { out.govError = e.message; }
  try { out.apprentice = await runApprentice(); } catch (e) { out.apprenticeError = e.message; }
  try { out.govMemos = await flushMemos(20); } catch (e) { out.govMemosError = e.message; }
  // daily: are the programs pode's treasury uses still the approved code? if not, pause until the keeper looks
  try {
    const pf = await preflight(TREASURY_PROGRAMS);
    out.preflight = pf.ok ? 'ok' : pf.results.filter((r) => r.status !== 'ok' && r.status !== 'baseline').map((r) => `${r.name || r.id}: ${r.status}`);
    if (!pf.ok && !(await redis(['GET', 'pode:paused']))) {
      const why = `pre-flight: ${pf.results.filter((r) => r.status === 'changed').map((r) => r.name || r.id).join(', ') || 'check failed'} changed`.slice(0, 80);
      if (pf.results.some((r) => r.status === 'changed')) { await redis(['SET', 'pode:paused', why]); await log({ type: 'pause', reason: why, ts: Date.now() }); }
    }
  } catch (e) { out.preflightError = e.message; }
  try { out.metrics = await dailyMetrics(); } catch (e) { out.metricsError = e.message; }
  return res.status(200).json(out);
}
