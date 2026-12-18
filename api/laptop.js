// Pode's laptop (public). One route for the help desk's two Lean-backed tools:
//   POST { step: 'inspect', address }      -> what a token or Lean Fair Launch can do (read-only)
//   POST { step: 'fairplan', ...terms }    -> Lean plans a Fair Launch raising PODE; returns a link to sign on leanclient.app
import { readJson } from './_lib.js';
import inspect from './_inspect.js';
import fairplan from './_fairlaunch.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const step = readJson(req).step;
  if (step === 'inspect') return inspect(req, res);
  if (step === 'fairplan') return fairplan(req, res);
  return res.status(400).json({ error: 'unknown step' });
}
