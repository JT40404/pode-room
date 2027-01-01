// Shared world counters (beans eaten, pokes, visits) across every visitor.
// Needs Upstash Redis / Vercel KV env vars; without them it reports enabled:false
// and the room simply hides the counter.
import { hasRedis, pipeline, rateLimit, clientIp, readJson } from './_lib.js';

const EVENTS = ['bean', 'poke', 'visit'];

const STATS = [...EVENTS, 'onchain_feed']; // onchain_feed is only counted by verified feeds

async function readStats() {
  const vals = await pipeline(STATS.map((e) => ['GET', `pode:stat:${e}`]));
  return Object.fromEntries(STATS.map((e, i) => [e, Number(vals[i] || 0)]));
}

export default async function handler(req, res) {
  // /api/board is rewritten here (the site is at its route limit): the image board lives in _board.js
  if (req.query?.mod === 'board') return (await import('./_board.js')).default(req, res);
  // /init/agent: somebody's own AI agent, talking with pode at the hidden terminal
  if (req.query?.mod === 'agent') return (await import('./_agent.js')).default(req, res);
  // /api/ideas: the "what should the dev be doing?" suggestion box
  // /api/world?mod=spirits: the ghosts at the shrines, one for each loop of his mind, and what people lift or let go
  if (req.query?.mod === 'spirits') return (await import('./_spirits.js')).default(req, res);
  // /api/world?mod=zh: the 中文 button's translator
  if (req.query?.mod === 'zh') return (await import('./_zh.js')).default(req, res);
  if (req.query?.mod === 'ideas') return (await import('./_ideas.js')).default(req, res);
  // /api/body: pode's body lab (he studies himself and researches how to get a body built)
  if (req.query?.mod === 'body') return (await import('./_body.js')).default(req, res);
  // /api/scores: powerbomb high scores (three letters, arcade style)
  if (req.query?.mod === 'scores') return (await import('./_scores.js')).default(req, res);
  // /api/moves: how pode moves when people play powerbomb (anonymous), for designing his robot body
  if (req.query?.mod === 'moves') return (await import('./_moves.js')).default(req, res);
  // pode's game lab: how people play powerbomb, his tuning proposals and gameplay ideas (keeper approves tuning)
  // /api/world?mod=mind: the same public picture /mind shows, readable with a plain GET (cached, nothing private)
  if (req.query?.mod === 'mind') { res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=60'); return res.status(200).json(await (await import('./_mindmap.js')).mindmap().catch(() => ({ v: 2, s: [] }))); }
  // /api/podeworld: what pode has built on the land around his room
  // /today/: the director's plain-words digest of pode's day, and the ticker's headline
  if (req.query?.mod === 'xauth') {
    const r = await (await import('./_xpost.js')).finishConnect(String(req.query.code || ''), String(req.query.state || '')).catch((e) => ({ ok: false, reason: e.message }));
    const esc = (x) => String(x).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
    res.setHeader('content-type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(`<!doctype html><meta name=viewport content="width=device-width"><body style="font:16px monospace;background:#010203;color:#e8fbff;padding:40px">${r.ok ? `<p>connected${r.username ? ` as @${esc(r.username)}` : ''}. pode can post videos now.</p><p style="color:#9aa7ad">permissions: ${esc(r.scope)}</p>` : `<p>that didn't work: ${esc(r.reason)}</p>`}<p><a style="color:#ffb000" href="/abode/">back to pode abode</a></p><p style="color:#ffb000">[pode industries]</p>`);
  }
  if (req.query?.mod === 'xportrait') { res.setHeader('Cache-Control', 'no-store'); return res.status(200).json(await (await import('./_xpost.js')).portraitJob().catch(() => ({}))); }
  if (req.query?.mod === 'xvideo') { res.setHeader('Cache-Control', 'no-store'); return res.status(200).json(await (await import('./_xpost.js')).videoJob().catch(() => ({}))); }
  if (req.query?.mod === 'today') { res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300'); return res.status(200).json(await (await import('./_werner.js')).today().catch(() => ({ enabled: false }))); }
  if (req.query?.mod === 'build') return (await import('./_worldlab.js')).default(req, res);
  if (req.query?.mod === 'labroom') { res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=300'); return res.status(200).json(await (await import('./_labroom.js')).readBench().catch(() => ({ enabled: false }))); }
  // /os/: pode's operating system, what he has written for it so far
  if (req.query?.mod === 'os') { res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=120'); return res.status(200).json(await (await import('./_oslab.js')).readOs().catch(() => ({ enabled: false, lib: [], log: [], wishes: [] }))); }
  // /api/world?mod=plate: is this companion plate (or art file) really one of the 777
  if (req.query?.mod === 'plate') return (await import('./_plates.js')).default(req, res);
  if (req.query?.mod === 'levels') return (await import('./_levels.js')).default(req, res);
  if (req.query?.mod === 'gamelab') return (await import('./_gamelab.js')).default(req, res);
  res.setHeader('Cache-Control', 'no-store');
  if (!hasRedis) return res.status(200).json({ enabled: false });
  try {
    if (req.method === 'GET') return res.status(200).json({ enabled: true, stats: await readStats() });
    if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST' });

    const { event } = readJson(req);
    if (!EVENTS.includes(event)) return res.status(400).json({ error: 'unknown event' });
    const ok = await rateLimit('world', clientIp(req), 40);
    if (ok) await pipeline([['INCR', `pode:stat:${event}`]]);
    return res.status(200).json({ enabled: true, stats: await readStats() });
  } catch (err) {
    console.error(err);
    return res.status(200).json({ enabled: false });
  }
}
