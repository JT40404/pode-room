// pode's heartbeat, run by Vercel Cron (see vercel.json), so he keeps living,
// noticing feeds and writing his on-chain diary even when nobody is watching.
import { chainState } from './_feeds.js';
import { sharedThought } from './_brain.js';
import { runCouncil } from './_judgment.js';
import { advance as advanceGov, flushMemos } from './_gov.js';
import { dailyMetrics } from './_metrics.js';
import { runApprentice } from './_apprentice.js';
import { preflight, TREASURY_PROGRAMS } from './_preflight.js';
import { redis, bearerOk } from './_lib.js';
import { log } from './_treasury.js';

export default async function handler(req, res) {
  if (!bearerOk(req, process.env.CRON_SECRET)) return res.status(401).json({ error: 'unauthorized' });
  const out = {};
  // every step's failure is recorded for his checkup and logged, so a broken step can't hide behind a 200
  const done = async (job) => { const c = await import('./_checkup.js'), why = c.stepErrors(out); if (why) console.error(`${job} step failed`, why.replace(/(https?|wss?):\/\/\S+/g, '(address)').slice(0, 600)); await c.recordRun(job, why ? { error: why } : { ran: true }).catch(() => {}); };
  // every 10 minutes (?job=gov): keep the council's clock moving between page visits, so short test rounds
  // open and close on time and pode makes his sealed call early in each round
  if (req.query?.job === 'gov') {
    try { out.gov = await advanceGov(); } catch (e) { out.govError = e.message; }
    if (process.env.GOV_SNAPTEST) try { out.snaptest = await (await import('./_gov.js')).snapshotTest(process.env.GOV_SNAPTEST.trim()); } catch (e) { out.snaptestError = e.message; }
    try { out.apprentice = await runApprentice(); } catch (e) { out.apprenticeError = e.message; }
    try { out.govMemos = await flushMemos(20); } catch (e) { out.govMemosError = e.message; }
    // read the dev and pode wallets for transactions that carry out a council result (read only)
    try { out.verify = await (await import('./_verify.js')).scan(); if (out.verify?.found) console.log('verify found', JSON.stringify(out.verify)); } catch (e) { out.verifyError = e.message; console.log('verify error', e.message); }
    try { out.inscribe = await (await import('./_inscribe.js')).packWork(); } catch (e) { out.inscribeError = e.message; }
    await done('gov');
    return res.status(200).json(out);
  }
  // the once-a-day steps go first (nothing else runs them), then what the 10-minute heartbeat also covers. each step gets its
  // own time limit, so one slow answer from the chain can't take the rest of the day's steps down with it
  const limit = (p, s = 25) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`no answer in ${s} s`)), s * 1000); })]).finally(() => clearTimeout(t)); };
  // daily: are the programs pode's treasury uses still the approved code? if not, pause until the keeper looks
  try {
    const pf = await limit(preflight(TREASURY_PROGRAMS), 20);
    out.preflight = pf.ok ? 'ok' : pf.results.filter((r) => r.status !== 'ok' && r.status !== 'baseline').map((r) => `${r.name || r.id}: ${r.status}`);
    if (!pf.ok && !(await redis(['GET', 'pode:paused']))) {
      const why = `pre-flight: ${pf.results.filter((r) => r.status === 'changed').map((r) => r.name || r.id).join(', ') || 'check failed'} changed`.slice(0, 80);
      if (pf.results.some((r) => r.status === 'changed')) { await redis(['SET', 'pode:paused', why]); await log({ type: 'pause', reason: why, ts: Date.now() }); }
    }
  } catch (e) { out.preflightError = e.message; }
  try { out.metrics = await limit(dailyMetrics(), 45); } catch (e) { out.metricsError = e.message; }
  // the /b/ archive: threads archived 90+ days ago keep only their thumbnails
  try { out.archive = await limit((await import('./_archive.js')).sweepArchive(), 10); } catch (e) { out.archiveError = e.message; }
  // ?job=daily: only the once-a-day steps (nothing on chain), to check them without a second heartbeat
  if (req.query?.job === 'daily') { await done('tick'); console.log('daily steps', JSON.stringify(out).slice(0, 900)); return res.status(200).json(out); }
  try { out.chain = (await limit(chainState({ force: true }), 10)).enabled; } catch (e) { out.chainError = e.message; }
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const mind = await limit(sharedThought({ activity: 'idle', energy: 70, hunger: 40 }, { force: true }), 25);
      out.thought = mind?.say;
      out.diarySig = mind?.diarySig || null;
    } catch (e) { out.thinkError = e.message; }
  }
  await done('tick'); // the day's own steps are over: recorded here too, in case what follows runs out of time
  try { out.council = await runCouncil(); } catch (e) { out.councilError = e.message; }
  try { out.gov = await advanceGov(); } catch (e) { out.govError = e.message; }
  try { out.apprentice = await runApprentice(); } catch (e) { out.apprenticeError = e.message; }
  try { out.govMemos = await flushMemos(20); } catch (e) { out.govMemosError = e.message; }
  await done('tick');
  return res.status(200).json(out);
}
