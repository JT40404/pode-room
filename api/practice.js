// Pode's practice desk, run daily by Vercel Cron (see vercel.json). Simulated only: no trades are sent.
import { runPractice } from './_practice.js';

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'unauthorized' });
  try {
    return res.status(200).json(await runPractice());
  } catch (e) {
    console.error('practice', e);
    return res.status(500).json({ error: e.message });
  }
}
