import { bearerOk } from './_lib.js';
// pode's practice desk, run daily by Vercel Cron (see vercel.json). Simulated only: no trades are sent.
import { runPractice } from './_practice.js';
import { runEco } from './_eco.js';
import { runScout } from './_scout.js';
import { writeDiary } from './_diary.js';

export default async function handler(req, res) {
  if (!bearerOk(req, process.env.CRON_SECRET)) return res.status(401).json({ error: 'unauthorized' });
  try {
    // the jobs that feed his mind (/mind): when one finishes, the page picks it up within seconds
    const MIND = ['diary', 'body', 'game', 'loop', 'cad', 'grow', 'world', 'token', 'checkup'];
    // every job's run is recorded for his checkup (when, whether it did anything, whether it worked, why not)
    const record = async (job, out) => { await import('./_checkup.js').then((c) => c.recordRun(job, out)).catch(() => {}); };
    const touch = async (out) => {
      const job = req.query?.job;
      if (job) { await record(job, out); if (job === 'loop' && out?.grow) await record('grow', out.grow); }
      if (MIND.includes(job) && out?.ran !== false) await import('./_mindmap.js').then((m) => m.touchMind()).catch(() => {});
      return out;
    };
    // ?job=eco: the ecosystem desk (market read + two paper books), on its own cron so each run stays short
    if (req.query?.job === 'eco') return res.status(200).json(await runEco());
    // ?job=scout: the scout book (small coins pode finds himself), every 4 hours
    if (req.query?.job === 'scout') return res.status(200).json(await runScout());
    // ?job=diary: pode's public end-of-day diary entry
    if (req.query?.job === 'diary') return res.status(200).json(await touch(await writeDiary()));
    // ?job=body: pode's body-lab session (every 2 hours) (look at himself, research a body, sort the options)
    // force=1 (cron secret only): run now even if this 2-hour slot already ran; counts toward the keeper's daily limit
    const force = req.query?.force === '1';
    if (req.query?.job === 'body') return res.status(200).json(await touch(await (await import('./_body.js')).runSession({ force })));
    // ?job=cad: every 2 hours pode refines the CAD model of himself (his main focus: the master shape for all three bodies)
    // ?job=loop: his learning loop (board, trading activity, room, powerbomb): only spends a model call when something's new
    // ?job=game: his game lab (studies how powerbomb plays, proposes tuning, brainstorms gameplay): only when there's enough new to look at
    if (req.query?.job === 'game') return res.status(200).json(await touch(await (await import('./_gamelab.js')).runGameLab({ force })));
    // the loop learns from what's new; then his mind grows from everything at once (each step skips itself when nothing changed)
    if (req.query?.job === 'loop') { const loop = await (await import('./_loop.js')).runLoop({ force }); const grow = await (await import('./_grow.js')).runGrowth({ force }).catch((e) => ({ error: e.message })); return res.status(200).json(await touch({ ...loop, grow })); }
    // ?job=world: pode builds on the land around his room (pode abode), every couple of hours
    if (req.query?.job === 'world') return res.status(200).json(await touch(await (await import('./_worldlab.js')).runWorld({ force })));
    // ?job=grow: his mind's growth cycle on its own clock (hourly while the body sprint runs; it skips when nothing is new)
    // ?job=token: his token lab: he watches $pode itself and learns it over time (every three hours)
    if (req.query?.job === 'token') return res.status(200).json(await touch(await (await import('./_tokenlab.js')).runTokenLab({ force })));
    // ?job=checkup: his checkup: he looks over his own systems for anything broken, stuck or stale (every six hours)
    if (req.query?.job === 'checkup') return res.status(200).json(await touch(await (await import('./_checkup.js')).runCheckup({ force })));
    // ?job=x: pode writes a post for his X account (it waits for the keeper unless X_POST_MODE=auto)
    if (req.query?.job === 'director') { const out = await (await import('./_werner.js')).runDirector({ force }).catch((e) => ({ ran: false, why: String(e?.message || e).slice(0, 200) })); console.log('director', JSON.stringify(out).slice(0, 400)); return res.status(200).json(await touch(out)); }
    if (req.query?.job === 'xr') { const r = await (await import('./_xpost.js')).runQuickReplies(); if (r.sent || r.queued) console.log('x quick', JSON.stringify(r).slice(0, 400)); return res.status(200).json(r); }
    if (req.query?.job === 'x') { const X = await import('./_xpost.js'); const fr = await X.keepFresh().catch((e) => e.message); if (fr && fr !== 'fresh') console.log('x token', fr); if (force) { const k = await X.checkKeys(); console.log('x keys', JSON.stringify(k)); if (req.query?.renew && !X.isOauth1()) { const rn = await X.refresh2().then((t) => ({ ok: true, until: new Date(t.exp).toISOString() })).catch((e) => ({ ok: false, reason: e.message })); console.log('x renew', JSON.stringify(rn)); return res.status(200).json({ renewed: rn.ok });  } } if (req.query?.intro) { const r = await X.introNow(); console.log('x intro', JSON.stringify(r)); return res.status(200).json(r); } if (req.query?.rescan) { const L = await import('./_lib.js'); console.log('x dropped', await X.dropUnsentReplies()); const ks = (await L.redis(['KEYS', 'pode:x:ruser:*'])) || []; await L.pipeline([['DEL', 'pode:x:mentions:since'], ['DEL', 'pode:x:mentions:seen'], ['LTRIM', 'pode:x:heard', 1, 0], ...ks.map((k) => ['DEL', k])]); const rr = await (await import('./_xreply.js')).runReplies({ X }); console.log('x rescan', JSON.stringify(rr)); return res.status(200).json(rr); } if (req.query?.vidtest) { const L = await import('./_lib.js'); if (req.query.vidtest === 'off') await L.redis(['DEL', 'pode:x:vidtest']); else await L.redis(['SET', 'pode:x:vidtest', JSON.stringify({ lines: ['listen to me.', 'this is a test of my video machine!', 'if you can hear this, the robots have won!', 'and by robots i mean me!'] }), 'EX', 7200]); return res.status(200).json({ ok: true }); } if (req.query?.mediatest) { const r = await X.uploadMedia({ id: 'test', url: `${X.VID.release}/vid-test.mp4`, type: 'video/mp4' }).then((id) => ({ ok: true, id })).catch((e) => ({ ok: false, why: e.message })); console.log('x mediatest', JSON.stringify(r)); return res.status(200).json(r); } if (req.query?.preview) { const r = await X.writeDraft({}).catch((e) => ({ ok: false, reason: e.message })); const jk = r.ok ? await X.writeJoke(r.text).catch((e) => ({ ok: false, reason: e.message })) : null; console.log('x preview', JSON.stringify({ post: r, joke: jk })); return res.status(200).json({ ok: true }); } if (req.query?.oneoff) { const r = await X.postOneOff(); console.log('x oneoff', JSON.stringify(r)); return res.status(200).json(r); } if (req.query?.pictest) { const R = await import('./_xreply.js'); const out = {}; for (const draw of [{ kind: 'self' }, { kind: 'doodle', svg: '<svg viewBox="0 0 600 600"><rect x="0" y="0" width="600" height="600" fill="#fff"/><circle cx="300" cy="300" r="120" fill="#5c3" stroke="#000" stroke-width="10"/><circle cx="260" cy="270" r="14"/><circle cx="340" cy="270" r="14"/><path d="M240 350 Q300 400 360 350" stroke="#000" stroke-width="10" fill="none"/><line x1="100" y1="520" x2="500" y2="520" stroke="#963" stroke-width="12"/></svg>' }]) { try { const p = await R.picture(draw); out[draw.kind] = p ? { bytes: p.buf.length, id: await X.uploadImage(p.buf, p.type) } : 'none'; } catch (e) { out[draw.kind] = e.message; } } console.log('x pictest', JSON.stringify(out)); return res.status(200).json(out); } if (req.query?.craft) { await X.readLanded({ now: Date.now() + 7 * 3600e3 }).catch(() => {}); const c = await X.runCraft({ force: true }).catch((e) => ({ error: e.message })); console.log('x craft', JSON.stringify(c).slice(0, 2500)); return res.status(200).json({ ok: !!c }); } if (req.query?.kicktest) { const ok = await X.kickRender().catch((e) => e.message); console.log('x kicktest', JSON.stringify({ ok, why: X.lastKick })); return res.status(200).json({ ok }); } if (req.query?.catchup) { const L = await import('./_lib.js'); const R = await import('./_xreply.js'); const since = await L.redis(['GET', 'pode:x:mentions:since']); await L.redis(['DEL', 'pode:x:mentions:since']); const ms = await R.readMentions({ xFetch: X.xFetch, max: 25 }).catch((e) => { console.log('x catchup read', e.message); return []; }); if (since) await L.redis(['SET', 'pode:x:mentions:since', since]); const done = new Set((await X.drafts()).filter((d) => d.kind === 'reply' && d.status === 'posted').map((d) => d.to?.id)); const todo = ms.filter((m) => !done.has(m.id)); for (const m of todo) { await L.redis(['LREM', 'pode:x:mentions:seen', 0, m.id]); await L.redis(['RPUSH', 'pode:x:mentions:todo', JSON.stringify({ ...m, must: true })]); } console.log('x catchup', JSON.stringify({ read: ms.length, unanswered: todo.map((m) => `@${m.username}: ${m.text.slice(0, 80)}`) })); return res.status(200).json({ unanswered: todo.length }); } if (req.query?.resetreplies) { const L = await import('./_lib.js'); const d = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }); const was = await L.redis(['GET', `pode:x:rday:${d}`]); await L.redis(['DEL', `pode:x:rday:${d}`]); console.log('x resetreplies', d, was); return res.status(200).json({ reset: true, was }); } if (req.query?.show) { const ds = (await X.drafts()).slice(0, 8).map((d) => ({ status: d.status, at: new Date(d.at).toISOString(), kind: d.kind || 'post', text: d.text, other: d.other || null, director: d.director || null, to: d.to?.text || null })); const heard = ((await (await import('./_lib.js')).redis(['LRANGE', 'pode:x:heard', 0, 9])) || []).map((x) => { try { return JSON.parse(x); } catch { return null; } }).filter(Boolean); console.log('x drafts', JSON.stringify(ds)); console.log('x heard', JSON.stringify(heard)); const L2 = await import('./_lib.js'); console.log('x learned', JSON.stringify({ craft: JSON.parse((await L2.redis(['GET', 'pode:x:craft'])) || 'null'), voice: JSON.parse((await L2.redis(['GET', 'pode:grow:voice'])) || 'null') }).slice(0, 6000)); return res.status(200).json({ drafts: ds.length }); } if (req.query?.revoke) { const n = await X.revokeApprovals(); console.log('x revoked', n); return res.status(200).json({ revoked: n }); } const xr = await X.runX({ force }); console.log(force ? 'x run' : 'x hourly', JSON.stringify({ ...xr, replies: X.lastReplies }).slice(0, 500)); return res.status(200).json(await touch(xr)); }
    if (req.query?.job === 'grow') return res.status(200).json(await touch(await (await import('./_grow.js')).runGrowth({ force })));
    if (req.query?.job === 'cad') return res.status(200).json(await touch(await (await import('./_cad.js')).runCad({ force })));
    return res.status(200).json(await runPractice());
  } catch (e) {
    console.error('practice', e);
    await import('./_checkup.js').then((c) => c.recordRun(req.query?.job || 'practice', { error: e.message })).catch(() => {});
    return res.status(500).json({ error: e.message });
  }
}
