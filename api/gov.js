// Pode's council (holder governance).
// GET  [?wallet=]                    -> current vote, live tally, history (+ that wallet's weight/vote)
// GET  ?record=r1                    -> the full public record of a round (snapshot, votes + voter signatures, memo signatures)
// POST { step:'vote', choice, signature } -> needs a sign-in session (x-pode-session) for the voting wallet,
//                                        and the wallet's signature over the vote message
import { PublicKey } from '@solana/web3.js';
import { rateLimit, clientIp, readJson, onceEvery } from './_lib.js';
import { readSession } from './_session.js';
import { waitUntil } from '@vercel/functions';
import { govActive, advance, publicGov, castVote, myVote, flushMemos, roundRecord, getHold, setHold, startNow, setAnyHolder, leanLockDesk, leanLockAct } from './_gov.js';
import { runApprentice, apprenticePublic, isAdmin, review, dropLesson } from './_apprentice.js';
import { redis } from './_lib.js';
import { practiceAdmin } from './_practice.js';
import { ecoAdmin } from './_eco.js';
import { approveProgram, preflight, preflightStatus, TREASURY_PROGRAMS } from './_preflight.js';
import { checkLeanGit } from './_leangit.js';
import { leanSnapshot } from './_lean.js';
import { marketMetrics } from './_metrics.js';
import { AIRDROP } from './_airdrop.js';

const walletOf = (v) => { try { return new PublicKey(String(v || '').trim()).toBase58(); } catch { return null; } };

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!govActive()) return res.status(200).json({ active: false });
  const ip = clientIp(req);
  try {
    if (req.method === 'GET') {
      if (!(await rateLimit('gov-read', ip, 60))) return res.status(429).json({ error: 'slow down' });
      // nudge the clock so votes close on time even between cron runs
      await Promise.race([advance().catch((e) => console.error('gov advance', e)), new Promise((r) => setTimeout(r, 6000))]);
      // pode's practice call / reveal / scoring / ideas, then write whatever memos are queued
      // keep up with lean client's github (at most every 30 min; cheap when nothing changed)
      // background chores run at most once a minute site-wide, however many people load the page
      if (await onceEvery('gov-chores', 60)) {
        waitUntil(leanSnapshot().catch(() => null).then((l) => checkLeanGit({ program: l?.program || null })).catch((e) => console.error('leangit', e.message)));
        waitUntil(runApprentice(Date.now(), {}, { light: true }).catch((e) => console.error('apprentice', e.message)).then(() => flushMemos(4)).catch((e) => console.error('gov memos', e.message)));
      }
      if (req.query?.record) {
        const rec = await roundRecord(String(req.query.record));
        if (rec) {
          // pode's practice call, once revealed: anyone can sha256 sealedText and compare with the sealed memo
          const c = JSON.parse((await redis(['GET', `pode:app:call:${rec.round}`])) || 'null');
          if (c?.revealed) rec.apprenticeCall = { sha256: c.hash, sealedText: c.sealed, howToVerify: 'sha256(sealedText) must equal sha256, which pode published on-chain before voting closed' };
        }
        return rec ? res.status(200).json(rec) : res.status(404).json({ error: 'no such round' });
      }
      const out = await publicGov();
      // can an airdrop win actually pay at today's market cap? (voters need to know)
      const mk = await Promise.race([marketMetrics().catch(() => null), new Promise((r) => setTimeout(() => r(null), 3000))]);
      const first = AIRDROP.mode === 'tiers' ? AIRDROP.payTiers[0]?.mcap ?? null : null;
      out.market = { marketCapUsd: mk?.marketCapUsd ?? null, firstTierMcap: first, airdropCanPay: first == null || mk?.marketCapUsd == null ? null : mk.marketCapUsd >= first };
      const sess = readSession(req.headers['x-pode-session']);
      const admin = isAdmin(sess?.w);
      out.apprentice = await apprenticePublic({ admin }).catch((e) => ({ active: false, error: e.message }));
      if (admin) {
        out.admin = true;
        out.practice = await practiceAdmin().catch((e) => ({ active: false, error: e.message })); // keeper only, never public
        out.preflight = await preflightStatus().catch(() => null);
        out.eco = await ecoAdmin().catch((e) => ({ active: false, error: e.message })); // keeper only, never public
        out.paused = await redis(['GET', 'pode:paused']).catch(() => null);
        out.hold = await getHold().catch(() => null); // the reminder note is keeper-only
        // optional private keeper desks (not part of the public repo)
        out.desks = await import('./_private/desks.js').then((d) => d.desks()).catch(() => null);
        const ll = await leanLockDesk().catch((e) => { console.error('leanlock desk', e.message); return null; });
        if (ll) out.desks = [ll, ...(Array.isArray(out.desks) ? out.desks : [])];
      }
      const w = walletOf(req.query?.wallet);
      if (w) out.me = await myVote(w);
      return res.status(200).json(out);
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST' });
    const b = readJson(req);
    if (b.step === 'vote') {
      if (!(await rateLimit('gov-vote', ip, 20))) return res.status(429).json({ error: 'slow down' });
      const s = readSession(req.headers['x-pode-session']);
      if (!s?.w) return res.status(401).json({ error: 'connect your wallet to vote. pasting only checks it.', needsConnect: true });
      const out = await castVote(s.w, String(b.choice || ''), Date.now(), { signature: b.signature, signed: b.signed });
      if (out.ok && !out.same) waitUntil(flushMemos(4).catch((e) => console.error('gov memos', e.message)));
      return res.status(200).json(out);
    }
    if (b.step === 'preflight-approve' || b.step === 'preflight-check') {
      const s = readSession(req.headers['x-pode-session']);
      if (!isAdmin(s?.w)) return res.status(403).json({ error: 'admin only' });
      if (b.step === 'preflight-approve') {
        if (!TREASURY_PROGRAMS.includes(String(b.id))) return res.status(400).json({ error: 'not one of pode\'s treasury programs' });
        const a = await approveProgram(String(b.id));
        if (!a.ok) return res.status(200).json(a);
      }
      const pf = await preflight(TREASURY_PROGRAMS);
      // a pre-flight pause lifts once every program is approved again
      const p = await redis(['GET', 'pode:paused']);
      if (pf.ok && p && String(p).startsWith('pre-flight')) await redis(['DEL', 'pode:paused']);
      return res.status(200).json({ ok: true, preflight: pf, paused: pf.ok && p?.startsWith?.('pre-flight') ? null : p });
    }
    if (b.step === 'desk') {
      // keeper only: a private desk's form or button
      const s = readSession(req.headers['x-pode-session']);
      if (!isAdmin(s?.w)) return res.status(403).json({ error: 'admin only' });
      if (!(await rateLimit('gov-admin', ip, 60))) return res.status(429).json({ error: 'slow down' });
      if (String(b.desk) === 'leanlock') { try { return res.status(200).json(await leanLockAct(String(b.action || ''), b.fields && typeof b.fields === 'object' ? b.fields : {})); } catch (e) { return res.status(200).json({ ok: false, reason: e.message }); } }
      const d = await import('./_private/desks.js').catch(() => null);
      if (!d) return res.status(404).json({ error: 'no such desk' });
      try { return res.status(200).json(await d.act(String(b.desk || ''), String(b.action || ''), b.fields && typeof b.fields === 'object' ? b.fields : {})); } catch (e) { return res.status(200).json({ ok: false, reason: e.message }); }
    }
    if (b.step === 'anyholder') {
      // keeper only: open-door voting for the current round (testing)
      const s = readSession(req.headers['x-pode-session']);
      if (!isAdmin(s?.w)) return res.status(403).json({ error: 'admin only' });
      return res.status(200).json(await setAnyHolder(!!b.on));
    }
    if (b.step === 'round-start' || b.step === 'round-hold') {
      // keeper only: start the next council round now, or hold the next one until started
      const s = readSession(req.headers['x-pode-session']);
      if (!isAdmin(s?.w)) return res.status(403).json({ error: 'admin only' });
      if (!(await rateLimit('gov-admin', ip, 60))) return res.status(429).json({ error: 'slow down' });
      if (b.step === 'round-hold') return res.status(200).json({ ok: true, hold: await setHold(String(b.note || '')) });
      const out = await startNow();
      if (out.opened) waitUntil(flushMemos(4).catch((e) => console.error('gov memos', e.message)));
      const why = out.voting ? 'a round is still voting. it has to close first.' : out.busy ? 'the council is busy, try again in a minute.' : out.skipped || (out.active === false ? 'the council is switched off' : null);
      return res.status(200).json({ ok: !!out.opened, reason: why, ...out });
    }
    if (b.step === 'review' || b.step === 'droplesson') {
      // only the admin wallet(s) in PODE_ADMIN_WALLETS, signed in
      const s = readSession(req.headers['x-pode-session']);
      if (!isAdmin(s?.w)) return res.status(403).json({ error: 'admin only' });
      if (!(await rateLimit('gov-admin', ip, 60))) return res.status(429).json({ error: 'slow down' });
      const out = b.step === 'review' ? await review(String(b.id || ''), String(b.action || ''), String(b.note || '')) : await dropLesson(String(b.text || ''));
      return res.status(200).json(out);
    }
    return res.status(400).json({ error: 'unknown step' });
  } catch (e) {
    console.error('gov', e);
    return res.status(502).json({ error: 'pode couldn\'t reach the council right now. try again in a minute.' });
  }
}
