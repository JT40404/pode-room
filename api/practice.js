// Pode's practice desk, run daily by Vercel Cron (see vercel.json). Simulated only: no trades are sent.
import { runPractice } from './_practice.js';
import { runEco } from './_eco.js';
import { writeDiary } from './_diary.js';

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'unauthorized' });
  try {
    // ?job=eco: the ecosystem desk (market read + two paper books), on its own cron so each run stays short
    if (req.query?.job === 'eco') return res.status(200).json(await runEco());
    // ?job=diary: pode's public end-of-day diary entry
    if (req.query?.job === 'diary') return res.status(200).json(await writeDiary());
    return res.status(200).json(await runPractice());
  } catch (e) {
    console.error('practice', e);
    return res.status(500).json({ error: e.message });
  }
}
