import { bearerOk } from './_lib.js';
// pode's practice desk, run daily by Vercel Cron (see vercel.json). Simulated only: no trades are sent.
import { runPractice } from './_practice.js';
import { runEco } from './_eco.js';
import { runScout } from './_scout.js';
import { writeDiary } from './_diary.js';

export default async function handler(req, res) {
  if (!bearerOk(req, process.env.CRON_SECRET)) return res.status(401).json({ error: 'unauthorized' });
  try {
    // ?job=eco: the ecosystem desk (market read + two paper books), on its own cron so each run stays short
    if (req.query?.job === 'eco') return res.status(200).json(await runEco());
    // ?job=scout: the scout book (small coins pode finds himself), every 4 hours
    if (req.query?.job === 'scout') return res.status(200).json(await runScout());
    // ?job=diary: pode's public end-of-day diary entry
    if (req.query?.job === 'diary') return res.status(200).json(await writeDiary());
    // ?job=body: pode's body-lab session (every 2 hours) (look at himself, research a body, sort the options)
    // force=1 (cron secret only): run now even if this 2-hour slot already ran; counts toward the keeper's daily limit
    const force = req.query?.force === '1';
    if (req.query?.job === 'body') return res.status(200).json(await (await import('./_body.js')).runSession({ force }));
    // ?job=cad: every 2 hours pode refines the CAD model of himself (his main focus: the master shape for all three bodies)
    // ?job=loop: his learning loop (board, trading activity, room, powerbomb): only spends a model call when something's new
    // ?job=game: his game lab (studies how powerbomb plays, proposes tuning, brainstorms gameplay): only when there's enough new to look at
    if (req.query?.job === 'game') return res.status(200).json(await (await import('./_gamelab.js')).runGameLab({ force }));
    if (req.query?.job === 'loop') return res.status(200).json(await (await import('./_loop.js')).runLoop({ force }));
    if (req.query?.job === 'cad') return res.status(200).json(await (await import('./_cad.js')).runCad({ force }));
    return res.status(200).json(await runPractice());
  } catch (e) {
    console.error('practice', e);
    return res.status(500).json({ error: e.message });
  }
}
