// pode's council (holder governance).
// GET  [?wallet=]                    -> current vote, live tally, history (+ that wallet's weight/vote)
// GET  ?record=r1                    -> the full public record of a round (snapshot, votes + voter signatures, memo signatures)
// POST { step:'vote', choice, signature } -> needs a sign-in session (x-pode-session) for the voting wallet,
//                                        and the wallet's signature over the vote message
import { PublicKey } from '@solana/web3.js';
import { rateLimit, clientIp, readJson, onceEvery } from './_lib.js';
import { readSession } from './_session.js';
import { waitUntil } from '@vercel/functions';
import { GOV, govActive, advance, publicGov, castVote, myVote, flushMemos, roundRecord, getHold, setHold, startNow, setAnyHolder, keeperSignDesk, keeperSignAct, txVote, scanTxVotes, castSiteVote, mySiteVote, scanWalletVotes } from './_gov.js';
import { runApprentice, apprenticePublic, isAdmin, review, dropLesson } from './_apprentice.js';
import { redis } from './_lib.js';
import { practiceAdmin } from './_practice.js';
import { ecoAdmin } from './_eco.js';
import { scoutView } from './_scout.js';
import { approveProgram, preflight, preflightStatus, TREASURY_PROGRAMS } from './_preflight.js';
import { marketMetrics } from './_metrics.js';
import { AIRDROP } from './_airdrop.js';
import { POLICY, spendableRaw, log as ledgerLog } from './_treasury.js';
import { keeperDesk, buildFor, submit as kqSubmit, reject as kqReject, setOnDone, KEEPER_MAX_BATCH } from './_keeperq.js';
import { podeBalances } from './_solana.js';
import { programsOf } from './_preflight.js';

// once the keeper's signed copy is confirmed on-chain, it goes in pode's ledger like any action
setOnDone(async (t) => {
  if (t.extra?.diaryTs) await import('./_keeperq.js').then((m) => m.markDiarySigned(t.extra.diaryTs, t.sig)).catch(() => {});
  if (t.extra?.insFp || t.extra?.insTh) await import('./_inscribe.js').then((m) => m.onSigned(t)).catch(() => {});
  return ledgerLog({ type: t.kind, amount: t.amount, to: t.to, feedSig: t.feedSig, reason: t.reason, sig: t.sig, keeper: true, ts: Date.now(), ...(t.extra || {}) });
});

/** before the keeper is handed anything to sign: not paused, programs still approved, fees covered */
async function keeperChecks(ixs, item = {}) {
  const p = await redis(['GET', 'pode:paused']);
  if (p) throw new Error(`pode is paused: ${p}`);
  const pf = await preflight(programsOf(ixs)).catch((e) => ({ ok: false, results: [{ status: 'error', detail: e.message }] }));
  if (!pf.ok) {
    const bad = pf.results.filter((r) => r.status !== 'ok' && r.status !== 'baseline');
    const why = `pre-flight: ${bad.map((b) => `${b.name || (b.id ? b.id.slice(0, 6) + '…' : 'program')} ${b.status}`).join(', ')}`.slice(0, 80);
    await redis(['SET', 'pode:paused', why]);
    throw new Error(why);
  }
  const bal = await podeBalances();
  if (bal.sol < POLICY.solReserve) throw new Error(`pode's wallet has ${bal.sol.toFixed(4)} SOL, under the ${POLICY.solReserve} SOL reserve. top it up first.`);
  if (Number(item.amount) > 0 && ['burn', 'reward', 'airdrop', 'lock'].includes(item.kind)) {
    const { mintInfo, toRaw } = await import('./_solana.js');
    const { decimals } = await mintInfo();
    if (toRaw(item.amount, decimals) > spendableRaw(bal)) throw new Error(`this would take pode under his floor (${POLICY.keepPctSupply}% of supply). not built.`);
  }
}

const walletOf = (v) => { try { return new PublicKey(String(v || '').trim()).toBase58(); } catch { return null; } };

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!govActive()) return res.status(200).json({ active: false });
  const ip = clientIp(req);
  try {
    if (req.method === 'GET') {
      if (!(await rateLimit('gov-read', ip, 60))) return res.status(429).json({ error: 'slow down' });
      // nudge the clock so votes close on time even between cron runs
      // the clock step keeps running after the reply if it's slow (opening a round snapshots every holder)
      const adv = advance().catch((e) => console.error('gov advance', e));
      waitUntil(adv);
      await Promise.race([adv, new Promise((r) => setTimeout(r, 6000))]);
      // votes sent as a transaction from a wallet app (no connection): pick up new ones, at most every 15s
      await Promise.race([scanTxVotes().catch((e) => console.error('tx votes', e.message)), new Promise((r) => setTimeout(r, 3000))]);
      // pode's practice call / reveal / scoring / ideas, then write whatever memos are queued
      // background chores run at most once a minute site-wide, however many people load the page
      if (await onceEvery('gov-chores', 60)) {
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
      out.market = { marketCapUsd: mk?.marketCapUsd ?? null, firstTierMcap: first, airdropCanPay: true }; // council airdrops split the voted pode by the snapshot: they pay at any market cap
      const sess = readSession(req.headers['x-pode-session']);
      const admin = isAdmin(sess?.w);
      out.apprentice = await apprenticePublic({ admin }).catch((e) => ({ active: false, error: e.message }));
      out.snaptest = await redis(['GET', 'pode:gov:snaptest']).then((v) => (v ? JSON.parse(v) : null)).catch(() => null);
      out.duties = await import('./_duties.js').then((d) => d.dutiesPublic(out.round, { admin })).catch(() => null);
      // pode's practice and ecosystem desks: simulated books, shown to anyone who opens them (no real trades, ever)
      out.practice = await practiceAdmin().catch((e) => ({ active: false, error: admin ? e.message : undefined }));
      out.eco = await ecoAdmin().catch((e) => ({ active: false, error: admin ? e.message : undefined }));
      // the scout book: coin names only for the keeper
      out.scout = await scoutView({ admin }).catch((e) => ({ active: false, error: admin ? e.message : undefined }));
      { // pode is always lowercase on screen, including older saved desk notes
        const { lc } = await import('./_selfnotes.js');
        const deep = (v) => (Array.isArray(v) ? v.map(deep) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : lc(v));
        out.practice = deep(out.practice);
        out.eco = deep(out.eco);
      }
      if (!admin) {
        if (out.eco?.snapshot) out.eco.snapshot = { ...out.eco.snapshot, errors: undefined, xConnected: undefined };
      }
      if (admin) {
        out.admin = true;
        out.preflight = await preflightStatus().catch(() => null);
        out.paused = await redis(['GET', 'pode:paused']).catch(() => null);
        out.hold = await getHold().catch(() => null); // the reminder note is keeper-only
        // optional private keeper desks (not part of the public repo)
        out.desks = await import('./_private/desks.js').then((d) => d.desks()).catch(() => null);
        const ks = await keeperSignDesk().catch((e) => { console.error('keeper sign desk', e.message); return null; });
        if (ks) out.desks = [ks, ...(Array.isArray(out.desks) ? out.desks : [])];
        const xd = await import('./_xpost.js').then((x) => x.xDesk()).catch((e) => { console.error('x desk', e.message); return null; });
        if (xd) out.desks = [xd, ...(Array.isArray(out.desks) ? out.desks : [])];
        const md = await import('./_market.js').then((x) => x.marketDesk()).catch((e) => { console.error('market desk', e.message); return null; });
        if (md) out.desks = [...(Array.isArray(out.desks) ? out.desks : []), md];
        const kq0 = await keeperDesk().catch((e) => { console.error('keeper desk', e.message); return null; });
        // in keeper mode always; otherwise only when there's something for you (a queued action or an unsigned diary entry)
        const kq = POLICY.mode === 'keeper' || kq0?.count || kq0?.blocks?.some((x) => x.action === 'diarysign') ? kq0 : null;
        if (kq) out.desks = [kq, ...(Array.isArray(out.desks) ? out.desks : [])];
      }
      if (req.query?.v) out.meq = await mySiteVote(String(req.query.v));
      const w = walletOf(req.query?.wallet);
      if (w) out.me = await myVote(w);
      return res.status(200).json(out);
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST' });
    const b = readJson(req);
    // the site poll: no wallet, pode's question first (wrong answers count against a slow limit). counts for a quarter of the result, never toward quorum
    if (b.step === 'sitevote') {
      if (!(await rateLimit('gov-sitevote', ip, 12, 600))) return res.status(429).json({ ok: false, reason: 'too many tries. wait a few minutes.' });
      return res.status(200).json(await castSiteVote({ visitor: String(b.visitor || ''), ip, choice: String(b.choice || ''), answer: String(b.answer || '').slice(0, 200), remove: b.remove === true }));
    }
    if (b.step === 'txvote') {
      // "i sent my vote, here's the transaction": check that one now instead of waiting for the scan
      if (!(await rateLimit('gov-txvote', ip, 20))) return res.status(429).json({ ok: false, reason: 'slow down' });
      if (b.wallet) return res.status(200).json(await scanWalletVotes(String(b.wallet).slice(0, 60)));
      return res.status(200).json(await txVote(String(b.sig || '').slice(0, 200)));
    }
    if (b.step === 'vote') {
      if (!(await rateLimit('gov-vote', ip, 20))) return res.status(429).json({ error: 'slow down' });
      const s = readSession(req.headers['x-pode-session']);
      if (!GOV.signedVotes) return res.status(200).json({ ok: false, reason: 'votes are sent from your own wallet app now, no connecting: open the council and scan the QR.' });
      if (!s?.w) return res.status(401).json({ error: 'connect your wallet to vote. pasting only checks it.', needsConnect: true });
      const out = await castVote(s.w, String(b.choice || ''), Date.now(), { signature: b.signature, signed: b.signed, amount: b.amount });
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
      if (String(b.desk) === 'keeperq' && String(b.action) === 'diarysign') {
        const { queueDiaryMemo } = await import('./_keeperq.js');
        const r = await queueDiaryMemo(Number(b.fields?.ts));
        return res.status(200).json(r.ok ? { ok: true, toast: r.already ? 'already in the queue' : 'added to the queue: sign it above', refresh: true } : r);
      }
      if (String(b.desk) === 'xposts') { try { return res.status(200).json(await (await import('./_xpost.js')).xAct(String(b.action || ''), b.fields && typeof b.fields === 'object' ? b.fields : {})); } catch (e) { return res.status(200).json({ ok: false, reason: e.message }); } }
      if (String(b.desk) === 'keepersign') { try { return res.status(200).json(await keeperSignAct(String(b.action || ''), b.fields && typeof b.fields === 'object' ? b.fields : {})); } catch (e) { return res.status(200).json({ ok: false, reason: e.message }); } }
      const d = await import('./_private/desks.js').catch(() => null);
      if (!d) return res.status(404).json({ error: 'no such desk' });
      try { return res.status(200).json(await d.act(String(b.desk || ''), String(b.action || ''), b.fields && typeof b.fields === 'object' ? b.fields : {})); } catch (e) { return res.status(200).json({ ok: false, reason: e.message }); }
    }
    if (b.step === 'kq') {
      // keeper only: build pode's planned actions for the keeper's wallet to sign, then check and send what comes back
      const s = readSession(req.headers['x-pode-session']);
      if (!isAdmin(s?.w)) return res.status(403).json({ error: 'admin only' });
      if (!(await rateLimit('gov-kq', ip, 40))) return res.status(429).json({ error: 'slow down' });
      const a = String(b.action || '');
      try {
        if (a === 'build') return res.status(200).json({ ok: true, built: [await buildFor(String(b.id || ''), { checks: keeperChecks })] });
        if (a === 'buildmany') {
          const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).slice(0, KEEPER_MAX_BATCH);
          const built = [];
          for (const id of ids) built.push(await buildFor(id, { checks: keeperChecks }));
          return res.status(200).json({ ok: true, built });
        }
        if (a === 'submit') {
          const list = (Array.isArray(b.signed) ? b.signed : []).slice(0, KEEPER_MAX_BATCH);
          const results = [];
          for (const x of list) results.push({ id: String(x.id || ''), ...(await kqSubmit(String(x.id || ''), String(x.tx || ''))) });
          return res.status(200).json({ ok: results.every((r) => r.ok), results });
        }
        if (a === 'reject') return res.status(200).json(await kqReject(String(b.id || ''), String(b.note || '')));
        return res.status(400).json({ error: 'unknown action' });
      } catch (e) { return res.status(200).json({ ok: false, reason: e.message }); }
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
    if (b.step === 'ballotveto') {
      const s = readSession(req.headers['x-pode-session']);
      if (!isAdmin(s?.w)) return res.status(403).json({ error: 'admin only' });
      if (!(await rateLimit('gov-admin', ip, 60))) return res.status(429).json({ error: 'slow down' });
      return res.status(200).json(await (await import('./_duties.js')).vetoBallot(String(b.note || '')));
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
