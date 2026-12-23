// pode's council: holders vote on what each round does (airdrop / burn / lock / liquidity).
// Weight = pode held when the round opened. Holders vote from their own wallet app (a tiny send with the vote in the memo), never by connecting;
// a pasted wallet can see its weight but not vote.
import { visitorId } from './identity.js';
import { chooseWallet, currentWallet } from './wallets.js';

const $ = (s) => document.querySelector(s);
const n = (v, d = 0) => Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: d });
const short = (a) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : '');
const el = (tag, attrs = {}, ...kids) => {
  const x = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) x.addEventListener(ev, fn);
    else if (k in x) x[k] = v;
    else x.setAttribute(k, v);
  }
  x.append(...kids.filter((k) => k != null));
  return x;
};
const left = (ms) => {
  if (ms <= 0) return 'closing now';
  const h = Math.floor(ms / 3600e3);
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h left` : h >= 1 ? `${h}h ${Math.floor((ms % 3600e3) / 60e3)}m left` : `${Math.max(1, Math.floor(ms / 60e3))}m left`;
};

const CHOICES = {
  airdrop: { label: 'airdrop', what: (r) => `the pode is split among the wallets in this round's snapshot, by how much each holds and how long. works at any market cap.` },
  burn: { label: 'burn', what: () => 'pode burns the pode he is holding. burned pode is gone forever, so there are fewer left.' },
  lock: { label: 'lock', what: (r) => `pode locks it away for ${r.lockDays} days. nobody can touch it until then, not even pode.` },
  lp: { label: 'liquidity', what: (r) => `pode adds ${n(r.budget)} pode as liquidity. the pool's trading fees go to pode.` },
  keep: { label: 'keep', what: (r) => `nothing moves. the ${n(r.budget)} pode rolls into the next round, so that one's bigger.` },
  beanback: { label: 'bean back', what: (r) => `the ${n(r.budget)} pode goes back to everyone who fed pode a golden bean since the last round, split by how much they fed.` },
  mainpool: { label: 'deepen the pool', what: (r) => `pode adds ${n(r.budget)} pode to pode's main trading pool (pode/PUMP on PumpSwap), with the matching PUMP, so trades move the price less.` },
  drip: { label: 'airdrop / drip', what: () => 'pode shares it with holders, a little each day. the more pode you hold, the bigger your share.' },
  buyburn: { label: 'buyback & burn', unit: 'sol', what: () => 'pode uses his SOL to buy pode, then burns it.' },
  buykeep: { label: 'buyback & keep', unit: 'sol', what: (r) => `pode spends SOL (up to ${r.solBudget != null ? `${n(r.solBudget, 3)} SOL, everything above his fee reserve` : 'what he holds above his fee reserve'}) buying pode, and keeps it for later rounds.` },
  bounty: { label: 'bounty for /b/ posts', what: () => 'pode runs a contest on the board. people post, and the best posts win the prize.' },
  podepick: { label: "pode's pick", what: (r, tr) => `let pode decide. his own call for this round, sealed before you can see it, is what happens. the code sets the size from his earned trust level${tr ? `: right now level ${tr.level} (${tr.name}), so ${tr.pct}% of the pot` : ''}. amounts typed for this option don't apply.` },
};
// options that share one spot on the ballot (the server adds their votes together)
const GROUPS = { burn: { label: 'buyback and/or burn', members: ['burn', 'buyburn'], what: () => 'make pode rarer. pode can burn the pode he has, or use his SOL to buy more and burn that. pick either one.' } };
const SUB = { burn: 'burn what he has', buyburn: 'buy, then burn' };
const groupOf = (k) => Object.keys(GROUPS).find((g) => GROUPS[g].members.includes(k)) || k;
const grouped = (list) => { const out = []; for (const k of list) { const g = groupOf(k); if (!out.includes(g)) out.push(g); } return out; };
// rounds keep the options they opened with (round 1 had three)
const choicesOf = (r) => (Array.isArray(r?.choices) && r.choices.length ? r.choices.filter((k) => CHOICES[k]) : ['airdrop', 'burn', 'lock']);
const RESULT = {
  airdrop: (o) => `airdrop won · ${n(o.amount)} pode opened for claims`,
  burn: (o) => `burn won · ${n(o.amount)} pode burned`,
  keep: (o) => `keep won · ${n(o.amount)} pode rolled into the next round`,
  beanback: (o) => (o.wallets ? `bean back won · ${n(o.amount)} pode to ${n(o.wallets)} wallets that fed pode` : `bean back won · nobody fed pode, so it rolled into the next round`),
  mainpool: (o) => `deepen the pool won · ${n(o.amount)} pode added to pode's main pool`,
  drip: (o) => `drip won · ${n(o.amount)} pode opened for claims, paid out a little each day`,
  bounty: (o) => `bounty won · a ${n(o.amount)} pode contest on /b/${o.endsAt ? ` until ${new Date(o.endsAt).toLocaleDateString()}` : ''}`,
  lp: (o) => `liquidity won · ${n(o.amount)} pode added as liquidity`,
  buyburn: (o) => (o.sol != null ? `buyback & burn won · ${n(o.sol, 3)} SOL buys pode, then it's burned` : 'buyback & burn won'),
  buykeep: (o) => (o.sol != null ? `buyback & keep won · ${n(o.sol, 3)} SOL buys pode for pode's wallet` : 'buyback & keep won'),
  podepick: (o, res) => {
    const p = res?.podePick;
    if (!p?.call) return `pode's pick won · ${p?.why || 'he had no sealed call'}, so nothing moved`;
    const inner = RESULT[p.call] ? RESULT[p.call](o).replace(/^[^·]*won · /, '') : p.call;
    return `pode's pick won · he chose ${CHOICES[p.call]?.label || p.call}${p.call !== 'keep' ? ` at ${p.pct}% of the pot (trust level ${p.level})` : ''} · ${inner}`;
  },
  lock: (o) => (o.venue === 'lean' ? `lock won · ${n(o.amount)} pode locked until ${o.unlockAt ? new Date(o.unlockAt).toLocaleDateString() : '—'}` : `lock won · ${n(o.amount)} pode locked until ${o.unlockAt ? new Date(o.unlockAt).toLocaleDateString() : '—'}`),
};

async function api(path, opts = {}) {
  const r = await fetch(path, opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || `request failed (${r.status})`); e.needsConnect = j.needsConnect; throw e; }
  return j;
}

/** "round 2", or "round 2 (testing)" while we're still testing */
/** "dec 19, 2026 · 9:19 pm" in the viewer's time zone, for every idea and lesson */
const stamp = (ms) => (ms ? new Date(ms).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).toLowerCase() : null);
const stamps = (written, kept) => [written ? `written ${stamp(written)}` : '', kept ? `kept ${stamp(kept)}` : ''].filter(Boolean).join(' · ');
const roundName = (r) => `round ${r.n}${r.testing ? ' (testing)' : ''}`;

export class Council {
  constructor({ ui, agent, identity, brain, openAirdrop }) {
    Object.assign(this, { ui, agent, identity, brain, openAirdrop });
    this.el = $('#council');
    this.body = $('#cn-body');
    this.btn = $('#btn-council');
    $('#cn-close').addEventListener('click', () => this.close());
    this.el.addEventListener('click', (e) => { if (e.target === this.el) this.close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !this.el.hidden) this.close(); });
    this.btn.addEventListener('click', () => this.open());
    // the banner under "how it works": impossible to miss while a vote is open
    this.banner = $('#vote-banner');
    this.banner?.addEventListener('click', () => this.open());
    this.refresh().catch(() => {});
    setInterval(() => this.renderCallouts(), 60_000); // keep the countdown fresh
    setInterval(() => { if (this.el.hidden) this.refresh().catch(() => {}); }, 5 * 60_000); // catch rounds opening/closing
    // the 30s refresh skips while you're typing a review note, so it doesn't wipe it
    setInterval(() => { if (!this.el.hidden && ![...this.el.querySelectorAll('.ap-input, .cn-answer')].some((i) => i === document.activeElement || (i.classList.contains('ap-input') && i.value))) this.refresh().catch(() => {}); }, 30_000);
  }

  get wallet() { return this.identity?.wallet || null; }

  async refresh() {
    const qs = new URLSearchParams();
    if (this.wallet) qs.set('wallet', this.wallet);
    const vid = visitorId();
    if (vid) qs.set('v', vid);
    const q = qs.toString() ? `?${qs}` : '';
    this.state = await api(`/api/gov${q}`, this.brain?.session ? { headers: { 'x-pode-session': this.brain.session } } : {});
    this.btn.hidden = !this.state.active;
    this.renderCallouts();
    this.renderDesks();
    this.nudge();
    if (!this.el.hidden) this.render();
    return this.state;
  }

  /** the council button and the top banner, loud while a vote is open */
  renderCallouts() {
    const s = this.state;
    const r = s?.round;
    const voting = !!s?.active && r?.status === 'voting' && r.endsAt > Date.now();
    const mine = s?.me?.choice;
    this.btn.textContent = voting ? (mine ? `council: you voted ${mine} ✓` : `🗳 council: vote now (${left(r.endsAt - Date.now())})`) : 'council';
    this.btn.classList.toggle('cn-live', voting && !mine);
    if (!this.banner) return;
    this.banner.hidden = !voting;
    if (!voting) return;
    this.banner.classList.toggle('done', !!mine);
    const t = left(r.endsAt - Date.now());
    // a long line for big screens, a short one for phones (so it never runs under the "pode on solana" box)
    const long = mine ? `✓ you voted ${mine} in ${roundName(r)} · ${t}` : `🗳 council vote open · ${roundName(r)} · ${t} · vote here`;
    const short = mine ? `✓ voted · ${t}` : `🗳 vote open · ${t}`;
    this.banner.replaceChildren(el('span', { className: 'vb-long', textContent: long }), el('span', { className: 'vb-short', textContent: short }));
    this.banner.setAttribute('aria-label', long);
  }

  /** pode points visitors at the vote, once per visit per round. he never says how to vote */
  nudge() {
    const r = this.state?.round;
    if (!this.state?.active || r?.status !== 'voting' || this.state?.me?.choice || this.nudged) return;
    let seen = null;
    try { seen = sessionStorage.getItem('pode:nudged'); } catch { /* ignore */ }
    if (seen === r.id) return;
    this.nudged = true;
    try { sessionStorage.setItem('pode:nudged', r.id); } catch { /* ignore */ }
    setTimeout(() => {
      if (!this.el.hidden) return;
      this.agent?.start?.('talk', {
        say: [
          `council's in session. ${roundName(r)}. the yellow button up top. pode doesn't tell you how to vote. just that you can.`,
          `${roundName(r)} vote is open. hit the yellow button up top if you hold. pode's not picking for you.`,
          `holders: the council's open. yellow button, top left. ${choicesOf(r).map((k) => CHOICES[k].label).join(', ').replace(/, ([^,]*)$/, ' or $1')}. your call, not mine.`,
        ][Math.floor(Math.random() * 3)],
        emotion: 'neutral', then: 'look_at_visitor',
      });
    }, 9000);
  }

  async open() {
    this.el.hidden = false;
    this.body.replaceChildren(el('p', { className: 'pd-small', textContent: 'pode is pulling up the minutes…' }));
    try { await this.refresh(); } catch (e) { this.body.replaceChildren(el('p', { className: 'pd-small', textContent: e.message })); }
  }

  close() { this.el.hidden = true; }

  /** the "how it works" guide */
  openGuide() {
    this.close();
    document.getElementById('btn-faq')?.click();
  }

  render() {
    const s = this.state;
    const r = s.round;
    const kids = [];
    if (!s.active) { this.body.replaceChildren(el('p', { className: 'pd-small', textContent: 'the council isn\'t running right now.' })); return; }
    if (s.config?.spendMode !== 'live') kids.push(el('p', { className: 'cn-test', textContent: 'test mode: votes count, but pode doesn\'t really send anything yet.' }));

    if (!r) {
      kids.push(el('p', { className: 'pd-small', textContent: 'no round has opened yet. pode opens one on his own; check back soon.' }));
    } else if (r.status === 'voting') {
      const me = s.me;
      const lv = r.live || { totals: {}, counts: {}, voted: 0 };
      const turnout = r.totalWeight ? (lv.voted / r.totalWeight) * 100 : 0;
      kids.push(el('p', { className: 'cn-head' }, el('b', { textContent: roundName(r) }), ` · ${left(r.endsAt - Date.now())}`));
      kids.push(el('p', {}, `pode has about ${n(r.budget)} pode to use this round. holders decide what he does with it.`));
      kids.push(el('ol', { className: 'cn-steps' },
        el('li', { textContent: 'pick one of the choices below.' }),
        el('li', { textContent: 'scan the code with your wallet app, or tap "open in my wallet app" on your phone.' }),
        el('li', { textContent: 'approve the tiny send (0.000001 SOL). that\'s your vote.' })));
      kids.push(el('p', { className: 'pd-small', textContent: 'no wallet? tap "vote here" on a choice. those votes count too, just a little less.' }));
      const choices = el('div', { className: 'cn-choices' });
      const onBallot = choicesOf(r);
      for (const k of grouped(onBallot)) {
        const grp = GROUPS[k] && GROUPS[k].members.filter((m) => onBallot.includes(m)).length > 1 ? GROUPS[k] : null;
        const c = CHOICES[k];
        const members = grp ? grp.members.filter((m) => onBallot.includes(m)) : [k];
        const w = members.reduce((a, m) => a + (lv.totals[m] || 0), 0);
        const cnt = members.reduce((a, m) => a + (lv.counts[m] || 0), 0);
        const hpct = lv.voted ? (w / lv.voted) * 100 : 0;
        const pct = lv.blended?.[k] ?? hpct; // holders 75%, site poll 25% (holders alone until someone votes in the poll)
        const mine = members.includes(me?.choice);
        const pollN = members.reduce((a, m) => a + (lv.poll?.counts?.[m] || 0), 0);
        const siteMine = members.includes(s.meq?.choice);
        const picks = grp
          ? el('div', { className: 'cn-sub' }, ...members.map((m) => el('div', { className: 'cn-subrow' }, el('span', { textContent: `${SUB[m] || CHOICES[m]?.label || m} ` }), this.pickButton(m, me))))
          : el('div', {}, this.pickButton(k, me));
        choices.append(el('div', { className: `cn-choice${mine ? ' mine' : ''}` },
          el('div', { className: 'cn-top' }, el('b', { textContent: grp ? grp.label : c.label }), el('span', { textContent: `${pct.toFixed(0)}% of the vote` })),
          el('div', { className: 'cn-bar' }, el('i', { style: `width:${pct.toFixed(1)}%` })),
          el('p', { className: 'pd-small', textContent: grp ? grp.what(r) : c.what(r, s.apprentice?.scorecard?.trust, s.duties) }),
          picks,
          el('button', { type: 'button', className: `cn-btn${siteMine ? '' : ' cn-quiet'}`, textContent: siteMine ? 'your vote here ✓ · tap to take it back' : 'vote here (no wallet)', on: { click: () => (siteMine ? this.siteVote(null, true) : this.siteVote(members[0])) } })));
      }
      kids.push(choices);
      if (s.voteTo) kids.push(this.txVoteBox(r, s));
      else kids.push(el('p', { className: 'cn-warn', textContent: 'voting from a wallet app isn\'t available right now. check back soon.' }));
      kids.push(el('p', { className: 'pd-small', textContent: `the vote only counts if enough people take part: at least ${r.quorumPct}% of all voting power. so far: ${turnout.toFixed(1)}%. if it doesn't get there, or it's a tie, nothing happens and pode keeps it.` }));
      kids.push(this.meLine(me));
      kids.push(this.recordLine(r));
    } else {
      const o = r.result?.outcome || {};
      const w = r.result?.winner;
      kids.push(el('p', { className: 'cn-head' }, el('b', { textContent: `${roundName(r)} closed` }), ` · ${w ? RESULT[w](o, r.result) : `nothing happened (${r.result?.why || 'no result'})`}`, w === 'bounty' && o.tid ? el('a', { href: `/?t=${o.tid}`, textContent: ' → the contest' }) : null));
      if (w && !o.done) kids.push(el('p', { className: 'pd-small', textContent: o.why || '' }));
      const pc = r.result?.poll?.counts || {};
      const pt = Object.entries(pc).sort((a, b) => b[1] - a[1]);
      if (pt.length) kids.push(el('p', { className: 'pd-small cn-poll', textContent: `site poll (25% of the result, ${n(r.result.poll.voters)} ${r.result.poll.voters === 1 ? 'vote' : 'votes'}): ${pt.map(([k, v]) => `${CHOICES[k]?.label || k} ${n(v)}`).join(' · ')}` }));
      if (o.dryrun) kids.push(el('p', { className: 'pd-small', textContent: 'test mode: recorded, not sent.' }));
      if (o.sig) kids.push(el('p', { className: 'pd-small' }, el('a', { href: `https://solscan.io/tx/${o.sig}`, target: '_blank', rel: 'noopener', textContent: 'see the transaction →' })));
      if (w === 'airdrop' && o.done) kids.push(el('button', { type: 'button', className: 'cn-btn', textContent: 'check my airdrop', on: { click: () => { this.close(); this.openAirdrop?.(); } } }));
      if (s.nextOpen) kids.push(el('p', { className: 'pd-small', textContent: `next round opens around ${new Date(s.nextOpen).toLocaleString()}.` }));
      else if (s.held) kids.push(el('p', { className: 'pd-small', textContent: 'the next round is on hold for now. it will show up here when it opens.' }));
      kids.push(this.recordLine(r));
    }

    const more = [];
    const past = (s.history || []).filter((h) => h.id !== r?.id || r?.status === 'closed').slice(0, 5);
    if (past.length) {
      more.push(el('h3', { className: 'cn-h3', textContent: 'past rounds' }));
      more.push(el('ul', { className: 'cn-hist' }, ...past.map((h) => {
        const tally = Object.entries(h.result?.totals || {}).filter(([, v]) => Number(v) > 0).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${CHOICES[k]?.label || k} ${n(v)}`).join(' · ');
        return el('li', { textContent: `${roundName(h)}${h.closedEarly ? ' (closed early)' : ''}: ${h.result?.winner ? RESULT[h.result.winner](h.result.outcome || {}, h.result) : `nothing (${h.result?.why})`}${h.closedEarly && tally ? `. votes: ${tally}` : ''}` });
      })));
    }
    const dn = this.dutyNotes(s, r);
    if (dn) more.push(dn);
    if (s.apprentice?.active) more.push(this.apprenticeSection(s.apprentice, r));
    if (more.length) kids.push(el('details', { className: 'cn-more' }, el('summary', { textContent: 'more: past rounds, pode\'s notes and his calls' }), ...more));
    if (s.admin && s.apprentice?.queue) kids.push(this.adminQueue(s.apprentice.queue));
    if (s.admin && Array.isArray(s.desks)) for (const d of s.desks) kids.push(this.extraDesk(d));
    if (s.admin) kids.push(this.roundBox(s));
    if (s.admin && s.preflight) kids.push(this.preflightBox(s.preflight, s.paused));
    const c = s.config || {};
    kids.push(el('details', { className: 'pd-small cn-rules' }, el('summary', { textContent: 'how the council works' }),
      el('ul', {},
        el('li', { textContent: `a new round starts every ${c.everyLabel || `${c.everyDays} days`}. voting stays open for ${c.voteHours} hours.` }),
        el('li', { textContent: `pode always keeps a little for himself (${c.keepPctSupply ?? 1}% of all pode). everything else he holds is what you vote on.` }),
        el('li', { textContent: 'people who hold pode vote from their wallet app. the more pode you hold, the more your vote counts.' }),
        el('li', { textContent: 'anyone can also vote here without a wallet. those votes make up a quarter of the result.' }),
        el('li', { textContent: `the choice with the most support wins, as long as at least ${c.quorumPct}% of voting power voted.` }),
        r?.testing ? el('li', { textContent: 'right now we\'re testing: any pode holder can vote, and pode doesn\'t really send anything yet.' }) : null),
      el('a', { href: '#', textContent: 'read the full guide →', on: { click: (e) => { e.preventDefault(); this.openGuide(); } } }),
      ' · ',
      el('a', { href: '/proofs/PodeCouncil.lean', target: '_blank', rel: 'noopener', textContent: 'these rules are proven in Lean ↗' })));
    this.body.replaceChildren(...kids);
  }

  /** pode's practice calls: sealed while voting, revealed and scored after. they change nothing */
  /** what pode wrote as the council's host: his announcement, his take on the result, the ballot he proposes */
  dutyNotes(s, r) {
    const d = s.duties;
    if (!d) return null;
    const box = el('div', { className: 'ap-box' }, el('h3', { className: 'cn-h3', textContent: 'from pode, running the council' }));
    let any = false;
    const note = d.notes?.[r?.id];
    if (r?.status === 'voting' && note?.open) { box.append(el('p', { textContent: note.open.text })); any = true; }
    const lastId = Object.keys(d.notes || {}).find((id) => d.notes[id]?.close);
    if (lastId) { box.append(el('p', {}, el('b', { textContent: `on ${lastId}: ` }), d.notes[lastId].close.text)); any = true; }
    if (r?.ballotBy === 'pode') { box.append(el('p', { className: 'pd-small', textContent: `this round's options were picked by pode${r.ballotWhy ? `: "${r.ballotWhy}"` : '.'}` })); any = true; }
    if (d.next) {
      const when = new Date(d.next.appliesAfter).toLocaleString();
      box.append(el('p', { className: 'pd-small' }, el('b', { textContent: d.next.vetoed ? 'his proposed ballot (vetoed by the keeper): ' : 'his proposed ballot for the next round: ' }),
        d.next.choices.map((k) => CHOICES[k]?.label || k).join(', '), d.next.why ? ` · "${d.next.why}"` : '', d.next.vetoed ? '' : ` · used from ${when} unless the keeper vetoes it`));
      if (s.admin && !d.next.vetoed) box.append(el('button', { type: 'button', className: 'cn-btn cn-quiet', textContent: 'veto his ballot', on: { click: async () => {
        try {
          const j = await api('/api/gov', { method: 'POST', headers: { 'content-type': 'application/json', 'x-pode-session': this.brain.session || '' }, body: JSON.stringify({ step: 'ballotveto' }) });
          this.ui.toast(j.ok ? 'vetoed: the next round uses your list' : j.reason || 'didn\'t work');
          await this.refresh();
        } catch (e) { this.ui.toast(e.message); }
      } } }));
      any = true;
    }
    return any ? box : null;
  }

  apprenticeSection(a, r) {
    const tx = (sig, label) => (sig ? el('a', { href: `https://solscan.io/tx/${sig}`, target: '_blank', rel: 'noopener', textContent: label }) : null);
    const box = el('div', { className: 'ap-box' },
      el('h3', { className: 'cn-h3', textContent: 'pode\'s practice calls' }),
      el('p', { className: 'pd-small ap-note', textContent: 'pode is an apprentice. each round he makes his own call, sealed until voting closes. it only counts if holders vote "pode\'s pick"; then his call is what happens, at a size his trust level allows. holders and code decide the rest.' }));
    const tr = a.scorecard?.trust;
    if (tr) box.append(el('p', { className: 'pd-small' }, el('b', { textContent: `trust level ${tr.level} · ${tr.name}` }), `${(this.state?.config?.ballot || []).includes('podepick') ? ` · "pode's pick" can move ${tr.pct}% of the pot` : ''} · accuracy ${tr.accuracy}% over ${tr.rounds} scored ${tr.rounds === 1 ? 'round' : 'rounds'}${tr.next ? ` · next level (${tr.next.name}) needs ${tr.next.needRounds}+ rounds at ${tr.next.needAccuracy}%+` : ''}. worked out by code from his predictions and forecasts, and it drops if he gets worse.`));
    const cur = (a.calls || []).find((c) => c.round === r?.id);
    if (cur?.sealed) {
      const p = el('p', { className: 'ap-sealed' }, el('b', { textContent: `round ${r.n}: call sealed 🔒` }), ` · fingerprint ${cur.hash.slice(0, 12)}…`);
      const m = tx(cur.memos?.sealed, 'sealed on-chain ↗');
      if (m) p.append(' · ', m);
      box.append(p, el('p', { className: 'pd-small', textContent: 'sealed inside: his own call, and his secret prediction of how holders will vote. both revealed when voting closes. he can\'t see the votes and can\'t change either.' }));
    } else if (r?.status === 'voting') {
      box.append(el('p', { className: 'pd-small', textContent: 'pode hasn\'t made his call for this round yet. he does it once a day while a vote is open.' }));
    }
    for (const c of (a.calls || []).filter((x) => !x.sealed).slice(0, 3)) {
      const verdict = c.score?.matched == null ? `holders chose nothing (${c.why || 'no result'})` : c.score.matched ? `holders agreed ✓` : `holders chose ${c.result} ✗`;
      const f = c.score?.forecast;
      const fc = Object.entries(c.forecast || {}).map(([k, v]) => {
        const it = f?.items?.[k];
        const name = { holders: 'holders', top10Pct: 'top-10 share', medianHold: 'median hold' }[k] || k;
        return `${name} ${v}${it?.actual ? (it.actual === v ? ' ✓' : ` ✗ (${it.actual})`) : ''}`;
      }).join(' · ');
      const p = el('div', { className: 'ap-call' },
        el('p', {}, el('b', { textContent: `${c.round}: ${c.call}` }), ` (${c.confidence}% sure) · ${verdict}`),
        el('p', { className: 'pd-small', textContent: `"${c.reasoning}"` }),
        el('p', { className: 'pd-small', textContent: `7-day forecast: ${fc}${f ? '' : ' · scored a week after close'}` }));
      if (c.prediction) {
        const pr = c.prediction, ac = c.actual || {}, ps = c.score?.prediction || {};
        const sh = (x) => `airdrop ${x?.airdrop ?? '?'}% · burn ${x?.burn ?? '?'}% · lock ${x?.lock ?? '?'}%`;
        const nm = (w) => (w === 'none' ? 'nothing passes' : `${w} wins`);
        p.append(el('p', { className: 'ap-predict' }, el('b', { textContent: `his secret prediction: ${nm(pr.winner)} ${ps.winnerRight ? '✓' : '✗'}` })),
          el('p', { className: 'pd-small', textContent: `he guessed ${sh(pr.shares)}, turnout ${pr.turnoutPct}%. actual: ${sh(ac.shares)}, turnout ${ac.turnoutPct ?? '?'}%${ps.shareMiss != null ? ` (off by ${ps.shareMiss} points on average)` : ''}.` }),
          el('p', { className: 'pd-small', textContent: `"${pr.reasoning}"` }));
      }
      const links = [tx(c.memos?.sealed, 'sealed ↗'), tx(c.memos?.revealed, 'revealed ↗'), el('a', { href: `/api/gov?record=${c.round}`, target: '_blank', rel: 'noopener', textContent: 'verify ↗' })].filter(Boolean);
      const lp = el('p', { className: 'pd-small' });
      links.forEach((l, i) => { if (i) lp.append(' · '); lp.append(l); });
      p.append(lp);
      box.append(p);
    }
    const sc = a.scorecard || {};
    if (sc.calls) box.append(el('p', { className: 'pd-small' }, el('b', { textContent: 'record: ' }), `matched holders ${sc.matched}/${sc.judged}${sc.predictions ? ` · predicted the vote ${sc.predictionsRight}/${sc.predictions}` : ''} · forecasts right ${sc.forecastsRight}/${sc.forecasts}`));
    if (a.lessons?.length) box.append(el('details', { className: 'pd-small' }, el('summary', { textContent: `what he's learned (${a.lessons.length})` }), el('ul', {}, ...a.lessons.map((l) => el('li', {}, l.text, stamps(l.at, l.reviewedAt) ? el('span', { className: 'ap-dim', textContent: ` (${stamps(l.at, l.reviewedAt)})` }) : null)))));
    if (a.ideas?.length) {
      box.append(el('details', { className: 'pd-small' }, el('summary', { textContent: `pode's ideas, approved (${a.ideas.length})` }),
        ...a.ideas.map((i) => el('div', { className: 'ap-idea' }, el('b', { textContent: i.title }), stamps(i.at, i.reviewedAt) ? el('p', { className: 'pd-small ap-dim', textContent: stamps(i.at, i.reviewedAt) }) : null, el('p', { textContent: i.proposal }), i.measure ? el('p', { className: 'ap-dim', textContent: `how we'd know: ${i.measure}` }) : null))));
    }
    return box;
  }

  /** admin only: pode's lessons and ideas waiting for an OK */
  adminQueue(queue) {
    const box = el('div', { className: 'ap-box ap-admin' }, el('h3', { className: 'cn-h3', textContent: `waiting for your review (${queue.length})` }));
    if (!queue.length) box.append(el('p', { className: 'pd-small', textContent: 'nothing waiting. pode writes lessons a week after each round and ideas about weekly.' }));
    for (const q of queue) {
      const note = el('input', { className: 'ap-input', placeholder: q.kind === 'idea' ? 'note for pode (why not / what to change)' : 'optional note', maxLength: 300 });
      const act = async (action) => {
        try {
          const j = await api('/api/gov', { method: 'POST', headers: { 'content-type': 'application/json', 'x-pode-session': this.brain.session || '' }, body: JSON.stringify({ step: 'review', id: q.id, action, note: note.value }) });
          if (!j.ok) this.ui.toast(j.reason || 'didn\'t work'); else this.ui.toast(action === 'approve' ? 'approved' : 'rejected; pode will get your note');
          await this.refresh();
        } catch (e) { this.ui.toast(e.message); }
      };
      const roleName = { trader: 'trader', mm: 'market maker', dev: 'developer', majors: 'majors book', memes: 'memes book' }[q.role];
      const body = q.kind === 'lesson'
        ? [el('p', {}, el('b', { textContent: roleName ? `lesson · ${roleName}` : 'lesson · council' }), q.round ? ` (after ${q.round})` : ''), el('p', { textContent: q.text })]
        : [el('p', {}, el('b', { textContent: `idea · ${q.area}: ${q.title}` })), el('p', { className: 'pd-small', textContent: `problem: ${q.problem}` }), el('p', { className: 'pd-small', textContent: `proposal: ${q.proposal}` }), el('p', { className: 'pd-small ap-dim', textContent: `trade-off: ${q.tradeoff} · measure: ${q.measure}` })];
      box.append(el('div', { className: 'ap-call' }, ...body, q.at ? el('p', { className: 'pd-small ap-dim', textContent: `written ${stamp(q.at)}` }) : null, note,
        el('div', { className: 'ap-acts' },
          el('button', { type: 'button', className: 'cn-btn', textContent: 'approve', on: { click: () => act('approve') } }),
          el('button', { type: 'button', className: 'cn-btn cn-quiet', textContent: 'reject', on: { click: () => act('reject') } }))));
    }
    return box;
  }

  /** keeper only: pode's read of the wider solana market, two paper books, and his delegation designs */
  /** pode's two desks live in their own dropdowns under "pode on solana". they're only rebuilt when the data changes,
   * so a dropdown (and anything opened inside it) stays open while people read and scroll */
  renderDesks() {
    const s = this.state || {};
    const put = (id, data, build) => {
      const box = document.getElementById(id);
      if (!box) return;
      if (!data?.active) { box.hidden = true; return; }
      box.hidden = false;
      const key = JSON.stringify(data);
      if (box.dataset.key === key) return;
      box.dataset.key = key;
      const body = box.querySelector('.sb-body');
      const built = build();
      const kids = [...built.childNodes].filter((k) => k.tagName !== 'H3');
      body.replaceChildren(el('p', { className: 'cn-warn', textContent: 'practice only, with pretend money. no trades are ever sent, and none of this is advice or a signal to buy or sell anything.' }), ...kids);
    };
    put('practicebox', s.practice, () => this.practiceDesk(s.practice, s.admin));
    put('ecobox', s.eco, () => this.ecoDesk(s.eco, s.practice?.delegation || [], s.admin));
    put('scoutbox', s.scout, () => this.scoutDesk(s.scout, s.admin));
  }

  ecoDesk(e, designs, admin = true) {
    const $$ = (x) => `$${Number(x || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const vs = (a, b) => { const d = a - b; return `${d >= 0 ? '+' : '−'}${$$(Math.abs(d))}`; };
    const box = el('div', { className: 'ap-box ap-admin' },
      el('h3', { className: 'cn-h3', textContent: 'pode\'s ecosystem desk' }),
      el('p', { className: 'pd-small ap-note', textContent: `the whole solana market and its mood, from free public data, plus two simulated books of ${$$(e.settings.startUsd)} each. no trades are ever sent.` }));
    if (e.read?.text) box.append(el('div', { className: 'ap-idea' }, el('b', { textContent: `pode's market read · ${new Date(e.read.at).toLocaleDateString()}` }), el('p', { textContent: e.read.text })));
    if (e.snapshot) {
      const fg = e.snapshot.fearGreed;
      box.append(el('p', { className: 'pd-small' }, el('b', { textContent: 'sentiment: ' }), `${fg ? `fear & greed ${fg.value} (${fg.label})` : 'fear & greed n/a'} · paid boosts on solana: ${e.snapshot.paidBoosts?.solana ?? '?'} ${admin ? ` · x: ${e.snapshot.xConnected ? 'connected' : 'not connected (add X_BEARER_TOKEN in vercel to switch it on)'}` : ''}${e.snapshot.network?.tps ? ` · network ~${e.snapshot.network.tps} tps` : ''}`),
        el('details', { className: 'pd-small' }, el('summary', { textContent: 'today\'s data' }), el('p', { textContent: e.snapshot.text }), e.snapshot.errors?.length ? el('p', { className: 'ap-dim', textContent: `sources that failed: ${e.snapshot.errors.join('; ')}` }) : null));
    }
    const L = e.latest;
    if (!L) {
      box.append(el('p', { className: 'pd-small', textContent: 'the first ecosystem day hasn\'t run yet. it runs once a day (around 11:13pm central).' }));
    } else {
      const sym = (id) => L.names?.[id] || id;
      const wl = (w) => Object.entries(w).sort((a, b) => b[1] - a[1]).map(([id, p]) => `${sym(id)} ${p}%`).join(', ') || 'all cash';
      box.append(
        el('p', {}, el('b', { textContent: 'majors book ' }), `${$$(L.v.majors)} · vs holding SOL ${vs(L.v.majors, L.v.majorsBench)}`),
        el('p', { className: 'pd-small', textContent: `${wl(L.majors.weights)}. "${L.majors.why}"` }),
        el('p', {}, el('b', { textContent: 'memes book ' }), `${$$(L.v.memes)} · vs equal-weight basket ${vs(L.v.memes, L.v.memesBench)}`),
        el('p', { className: 'pd-small', textContent: `${wl(L.memes.weights)}. "${L.memes.why}"` }),
        el('p', { className: 'pd-small ap-dim', textContent: `day ${e.days}${L.readable ? '' : ' · today\'s answer was unreadable, so he held his positions'} · universes refresh weekly` }));
      const rows = e.log.slice(0, 7).map((x) => el('tr', {}, ...[x.day.slice(5), $$(x.v.majors), $$(x.v.majorsBench), $$(x.v.memes), $$(x.v.memesBench), x.fearGreed ? String(x.fearGreed.value) : '?'].map((t) => el('td', { textContent: t }))));
      box.append(el('details', { className: 'pd-small' }, el('summary', { textContent: 'last 7 days' }),
        el('table', { className: 'ap-table' }, el('tr', {}, ...['day', 'majors', 'SOL hold', 'memes', 'basket', 'f&g'].map((t) => el('th', { textContent: t }))), ...rows)));
    }
    const ls = Object.entries(e.lessons || {}).filter(([, v]) => v.length);
    if (ls.length) box.append(el('details', { className: 'pd-small' }, el('summary', { textContent: 'approved book lessons' }), ...ls.map(([b, v]) => el('div', {}, el('b', { textContent: b }), el('ul', {}, ...v.map((t) => el('li', { textContent: t })))))));
    for (const d of designs) {
      const list = (label, xs) => (xs?.length ? [el('p', {}, el('b', { textContent: label })), el('ul', {}, ...xs.map((x) => el('li', { textContent: x })))] : []);
      box.append(el('details', { className: 'pd-small' }, el('summary', { textContent: `delegation design: ${d.title} (${new Date(d.at).toLocaleDateString()})` }),
        el('p', { textContent: d.summary }), ...list('how it works', d.mechanics),
        d.attacks?.length ? el('div', {}, el('b', { textContent: 'attacks and fixes' }), el('ul', {}, ...d.attacks.map((a) => el('li', { textContent: `${a.attack} → ${a.mitigation}` })))) : null,
        ...list('worth proving in lean', d.leanProperties), ...list('changes', d.spec?.changes), ...list('settings', d.spec?.settings), ...list('tests', d.spec?.tests),
        d.spec?.rollout ? el('p', {}, el('b', { textContent: 'rollout: ' }), d.spec.rollout) : null, ...list('open questions', d.openQuestions)));
    }
    return box;
  }

  /** the scout book: small coins pode finds himself. coin names, reasons and the short list only for the keeper */
  scoutDesk(sc, admin = false) {
    const $$ = (x) => `$${Number(x || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const vs = (a, b) => { const d = a - b; return `${d >= 0 ? '+' : '−'}${$$(Math.abs(d))}`; };
    const box = el('div', { className: 'ap-box ap-admin' },
      el('h3', { className: 'cn-h3', textContent: 'pode\'s scout book' }),
      el('p', { className: 'pd-small ap-note', textContent: `pode hunts for his own small solana coins: every ${sc.rules?.everyHours || 4} hours, code screens trending and new pairs (real liquidity, a lower market cap, both buyers and sellers, no mint or freeze authority) and pode picks up to ${sc.rules?.maxCoins} of them, at most ${sc.rules?.maxWeight}% each. ${$$(sc.startUsd)} of pretend money, priced with fees and price impact; a coin that dies counts as zero.${admin ? '' : ' which coins he holds stays private, so this never reads as a call.'}` }));
    const L = sc.latest;
    if (!L) { box.append(el('p', { className: 'pd-small', textContent: 'the first scout run hasn\'t happened yet. it runs every 4 hours.' })); return box; }
    box.append(el('p', {}, el('b', { textContent: 'scout book ' }), `${$$(L.v)} · vs holding SOL ${vs(L.v, L.bench)}`),
      el('p', { className: 'pd-small', textContent: `${L.coins} ${L.coins === 1 ? 'coin' : 'coins'} · ${L.cashPct}% cash · ${L.screen?.passed ?? 0} of ${L.screen?.screened ?? 0} pairs passed the screen this run${L.writtenOff ? ` · ${L.writtenOff} written off` : ''} · run ${sc.runs}` }));
    if (admin) {
      const sym = (id) => L.names?.[id] || id.slice(0, 6);
      const held = Object.entries(L.weights || {}).sort((a, b) => b[1] - a[1]);
      box.append(el('p', { className: 'pd-small', textContent: held.length ? held.map(([id, p]) => `${sym(id)} ${p}%`).join(', ') : 'all cash' }));
      if (L.why) box.append(el('p', { className: 'pd-small', textContent: `"${L.why}"${L.watch ? ` · sells if: ${L.watch}` : ''}` }));
      if (L.trades?.length) box.append(el('p', { className: 'pd-small ap-dim', textContent: `trades: ${L.trades.map((t) => `${t.usd > 0 ? 'bought' : 'sold'} ${t.symbol} ${$$(Math.abs(t.usd))} (cost ${t.costPct}%)`).join(' · ')}` }));
      if (held.length) box.append(el('details', { className: 'pd-small' }, el('summary', { textContent: 'held coins (mint addresses)' }), el('ul', {}, ...held.map(([id]) => el('li', { textContent: `${sym(id)} · ${L.mints?.[id] || '?'}` })))));
      if (L.shortList?.length) box.append(el('details', { className: 'pd-small' }, el('summary', { textContent: 'this run\'s short list' }), el('ul', {}, ...L.shortList.map((r) => el('li', { textContent: `${r.symbol} · mcap $${Math.round(r.mcap / 1e3)}k · last hour ${r.spike}x its daily pace · ${r.ch24}% 24h${r.isNew ? ' · new pair' : ''}` })))));
      const fails = Object.entries(L.screen?.failed || {}).sort((a, b) => b[1] - a[1]);
      if (fails.length) box.append(el('p', { className: 'pd-small ap-dim', textContent: `screened out: ${fails.map(([w, n]) => `${w} ${n}`).join(' · ')}${L.screen?.errors?.length ? ` · data errors: ${L.screen.errors.join('; ')}` : ''}` }));
      if (sc.lessons?.length) box.append(el('details', { className: 'pd-small' }, el('summary', { textContent: 'approved scout lessons' }), el('ul', {}, ...sc.lessons.map((t) => el('li', { textContent: t })))));
    }
    const rows = (sc.log || []).slice(0, 8).map((x) => el('tr', {}, ...[new Date(x.at).toLocaleString([], { month: 'numeric', day: 'numeric', hour: 'numeric' }), $$(x.v), $$(x.bench), `${x.coins}`, `${x.cashPct}%`].map((t) => el('td', { textContent: t }))));
    box.append(el('details', { className: 'pd-small' }, el('summary', { textContent: 'recent runs' }),
      el('table', { className: 'ap-table' }, el('tr', {}, ...['run', 'book', 'SOL hold', 'coins', 'cash'].map((t) => el('th', { textContent: t }))), ...rows)));
    return box;
  }

  /** keeper only: are the programs pode's wallet uses still the code that was approved? */
  /** keeper only: hold the next council round, or start it now */
  roundBox(s) {
    const r = s.round;
    const next = (r?.n || 0) + 1;
    const hold = s.hold;
    const box = el('div', { className: 'ap-box ap-admin' },
      el('h3', { className: 'cn-h3', textContent: `round ${next}${hold ? ' · on hold until you start it' : ''}` }));
    const post = async (body, okText) => {
      try {
        const j = await api('/api/gov', { method: 'POST', headers: { 'content-type': 'application/json', 'x-pode-session': this.brain.session || '' }, body: JSON.stringify(body) });
        this.ui.toast(j.ok ? okText : (j.reason || j.error || 'didn\'t work'));
        await this.refresh();
      } catch (e) { this.ui.toast(e.message); }
    };
    if (r?.status === 'voting') {
      box.append(el('p', { className: 'pd-small' }, el('b', { textContent: `round ${r.n} open door: ${s.openDoor ? 'on' : 'off'}` }),
        s.openDoor ? ' · any holder can vote, weighted by their balance when they vote' : ' · only the snapshot can vote'),
        el('button', { type: 'button', className: 'cn-btn cn-quiet', textContent: s.openDoor ? 'back to snapshot only' : 'let any holder vote this round', on: { click: () => post({ step: 'anyholder', on: !s.openDoor }, s.openDoor ? 'snapshot only' : 'open door: any holder can vote') } }));
    }
    if (hold) {
      if (hold.note) box.append(el('p', { className: 'cn-howto', textContent: `reminder: ${hold.note}` }));
      box.append(el('p', { className: 'pd-small ap-dim', textContent: `held since ${new Date(hold.since).toLocaleString()}. the current vote still closes on time; nothing new opens until you press start. after that, rounds go back to every ${s.config?.everyDays || 7} days.` }));
      const btn = el('button', { type: 'button', className: 'cn-btn', textContent: `start round ${next} now`, on: { click: () => {
        if (!confirm(`open council round ${next} now? it snapshots holders and goes on-chain right away.`)) return;
        btn.disabled = true;
        post({ step: 'round-start' }, `round ${next} is open`);
      } } });
      if (r?.status === 'voting') { btn.disabled = true; box.append(el('p', { className: 'pd-small', textContent: `round ${r.n} is still voting, so this unlocks once it closes.` })); }
      box.append(btn);
    } else {
      const note = el('input', { className: 'hd-in', placeholder: 'reminder for yourself (optional)', maxLength: 300 });
      box.append(el('p', { className: 'pd-small ap-dim', textContent: s.nextOpen ? `next round opens on its own around ${new Date(s.nextOpen).toLocaleString()}.` : 'rounds open on their own every week.' }), note,
        el('button', { type: 'button', className: 'cn-btn cn-quiet', textContent: 'hold the next round', on: { click: () => post({ step: 'round-hold', note: note.value }, 'next round on hold') } }));
    }
    return box;
  }

  preflightBox(pf, paused) {
    const last = pf.last;
    const bad = (last?.results || []).filter((r) => r.status !== 'ok' && r.status !== 'baseline');
    const box = el('div', { className: 'ap-box ap-admin' },
      el('h3', { className: 'cn-h3', textContent: `pre-flight checks${bad.length ? ' · ⚠ needs you' : ' · all clear'}` }),
      el('p', { className: 'pd-small ap-note', textContent: 'before pode\'s wallet moves anything, he checks that every program it calls is still the exact code you approved, read straight from the chain. if one changes, money stops until you look.' }));
    if (paused) box.append(el('p', { className: 'cn-warn', textContent: `spending is paused: ${paused}` }));
    const post = async (body) => {
      try {
        const j = await api('/api/gov', { method: 'POST', headers: { 'content-type': 'application/json', 'x-pode-session': this.brain.session || '' }, body: JSON.stringify(body) });
        this.ui.toast(j.ok ? (j.preflight?.ok ? 'pre-flight: all clear' : 'checked. something still needs you.') : (j.reason || 'didn\'t work'));
        await this.refresh();
      } catch (e) { this.ui.toast(e.message); }
    };
    const byId = Object.fromEntries((last?.results || []).map((r) => [r.id, r]));
    const ul = el('div', {});
    for (const a of pf.approved) {
      const r = byId[a.id];
      const st = r?.status || 'not checked yet';
      const row = el('div', { className: 'ap-call' },
        el('p', {}, el('b', { textContent: a.name || a.id }), ` · ${st === 'ok' || st === 'baseline' ? '✓ same code' : st === 'changed' ? '⚠ CHANGED' : st}`),
        el('p', { className: 'pd-small ap-dim', textContent: `${a.frozen ? 'frozen (can\'t be upgraded)' : `upgradeable${a.authority ? ' by ' + a.authority.slice(0, 6) + '…' : ''}`} · approved ${new Date(a.approvedAt).toLocaleDateString()} (${a.approvedBy}) · code ${a.sha256.slice(0, 10)}…` }));
      if (st === 'changed') {
        row.append(el('p', { className: 'cn-warn', textContent: `on-chain now: code ${String(r.sha256).slice(0, 10)}…, deployed at slot ${r.deploySlot ?? '?'}${(r.authority ?? null) !== (a.authority ?? null) ? `, upgrade authority now ${r.authority || 'none (frozen)'}` : ''}. check what changed before approving.` }),
          el('button', { type: 'button', className: 'cn-btn', textContent: 'approve the new code', on: { click: () => post({ step: 'preflight-approve', id: a.id }) } }));
      }
      ul.append(row);
    }
    box.append(ul, el('p', { className: 'pd-small ap-dim', textContent: last ? `last check ${new Date(last.at).toLocaleString()}` : 'not checked yet' }),
      el('button', { type: 'button', className: 'cn-btn cn-quiet', textContent: 'check now', on: { click: () => post({ step: 'preflight-check' }) } }));
    return box;
  }

  /** keeper only: an optional extra desk, drawn from plain blocks the server sends */
  extraDesk(d) {
    const box = el('div', { className: 'ap-box ap-admin' }, el('h3', { className: 'cn-h3', textContent: d.title || d.id }));
    const send = async (action, fields, out) => {
      try {
        const j = await api('/api/gov', { method: 'POST', headers: { 'content-type': 'application/json', 'x-pode-session': this.brain.session || '' }, body: JSON.stringify({ step: 'desk', desk: d.id, action, fields }) });
        if (!j.ok) return this.ui.toast(j.reason || j.error || 'didn\'t work');
        if (j.toast) this.ui.toast(j.toast);
        if (j.blocks && out) { out.replaceChildren(...this.deskBlocks(j.blocks, send)); out.hidden = false; }
        if (j.refresh) await this.refresh();
      } catch (e) { this.ui.toast(e.message); }
    };
    box.append(...this.deskBlocks(d.blocks || [], send));
    return box;
  }

  deskBlocks(blocks, send) {
    const out = [];
    for (const b of blocks) {
      if (b.t === 'h') out.push(el('h4', { className: 'kd-h', textContent: b.text }));
      else if (b.t === 'p') out.push(el('p', { className: { note: 'pd-small ap-note', dim: 'pd-small ap-dim', warn: 'cn-warn', howto: 'cn-howto' }[b.tone] || 'pd-small', textContent: b.text }));
      else if (b.t === 'list') out.push(el('ol', { className: 'pd-small kd-list' }, ...(b.items || []).map((x) => el('li', { textContent: x }))));
      else if (b.t === 'code') out.push(el('pre', { className: 'kd-code', textContent: b.text }));
      else if (b.t === 'link') out.push(el('p', { className: 'pd-small' }, el('a', { href: b.href, target: '_blank', rel: 'noopener', textContent: b.text })));
      else if (b.t === 'table') out.push(el('table', { className: 'ap-table kd-table' }, el('tr', {}, ...(b.head || []).map((t) => el('th', { textContent: t }))), ...(b.rows || []).map((r) => el('tr', {}, ...r.map((c) => el('td', { textContent: String(c) }))))));
      else if (b.t === 'details') { const dd = el('details', { className: 'pd-small', open: !!b.open }, el('summary', { textContent: b.summary })); dd.append(...this.deskBlocks(b.blocks || [], send)); out.push(dd); }
      else if (b.t === 'sign') {
        const age = b.age ? ` · planned ${new Date(b.age).toLocaleString()}` : '';
        out.push(el('div', { className: 'kq-row' },
          el('p', { className: 'pd-small', textContent: `${b.label}${b.status === 'sent' ? ' · sent, waiting for confirmation' : ''}${age}` }),
          b.reason ? el('p', { className: 'pd-small ap-dim', textContent: b.reason }) : null,
          b.error ? el('p', { className: 'cn-warn', textContent: b.error }) : null,
          el('button', { type: 'button', className: 'cn-btn', textContent: 'review & sign', on: { click: () => this.keeperSign([b.id]) } }),
          el('button', { type: 'button', className: 'cn-btn cn-quiet', textContent: 'reject', on: { click: () => this.keeperReject(b.id) } })));
      }
      else if (b.t === 'signall') out.push(el('button', { type: 'button', className: 'cn-btn', textContent: b.label, on: { click: () => this.keeperSign(b.ids || []) } }));
      else if (b.t === 'button') out.push(el('button', { type: 'button', className: 'cn-btn cn-quiet', textContent: b.label, on: { click: () => { if (b.confirm && !confirm(b.confirm)) return; send(b.action, b.fields || {}); } } }));
      else if (b.t === 'form') {
        const result = el('div', { className: 'kd-result', hidden: true });
        const inputs = {};
        const form = el('form', { className: 'kd-form' });
        for (const f of b.fields || []) {
          let input;
          if (f.type === 'select') { input = el('select', { className: 'hd-in' }, ...(f.options || []).map((o) => el('option', { value: o.value, textContent: o.label }))); input.value = f.value ?? ''; }
          else input = el('input', { className: 'hd-in', type: f.type === 'number' ? 'number' : 'text', step: 'any', placeholder: f.placeholder || '', value: f.value ?? '' });
          inputs[f.name] = input;
          form.append(el('label', { className: 'kd-field' }, el('span', { textContent: f.label }), input));
        }
        const btn = el('button', { type: 'submit', className: 'cn-btn', textContent: b.submit || 'go' });
        form.append(btn);
        form.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          btn.disabled = true;
          try { await send(b.action, Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value])), result); } finally { btn.disabled = false; }
        });
        out.push(form, result);
      }
    }
    return out;
  }

  /** keeper only: pode builds the transactions, the keeper's wallet signs them, pode checks and sends */
  async keeperSign(ids) {
    if (!ids.length || this.kqBusy) return;
    this.kqBusy = true;
    const post = (body) => api('/api/gov', { method: 'POST', headers: { 'content-type': 'application/json', 'x-pode-session': this.brain.session || '' }, body: JSON.stringify({ step: 'kq', ...body }) });
    const b64 = (u8) => { let s = ''; for (const x of u8) s += String.fromCharCode(x); return btoa(s); };
    const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
    try {
      let p = currentWallet();
      if (!p?.publicKey) { p = await chooseWallet(); if (!p) return; await p.connect(); }
      const j = await post(ids.length > 1 ? { action: 'buildmany', ids } : { action: 'build', id: ids[0] });
      if (!j.ok) return this.ui.toast(j.reason || j.error || 'couldn\'t build it');
      const { VersionedTransaction } = await import('@solana/web3.js');
      const txs = j.built.map((x) => VersionedTransaction.deserialize(unb64(x.tx)));
      const payer = txs[0].message.staticAccountKeys[0].toBase58();
      if (p.publicKey.toString() !== payer) return this.ui.toast(`switch your wallet to pode's wallet (${payer.slice(0, 4)}…${payer.slice(-4)}) first. it's the one that signs.`);
      const lines = j.built.map((x) => `• ${x.item.kind}${x.item.amount != null ? ` ${Number(x.item.amount).toLocaleString('en-US')} pode` : ''}${x.item.to ? ` → ${x.item.to}` : ''}${x.simulation.ok ? '' : `\n   ⚠ simulation failed: ${x.simulation.err}`}`);
      const failed = j.built.some((x) => !x.simulation.ok);
      if (!confirm(`pode wants pode's wallet to sign:\n\n${lines.join('\n')}\n\n${failed ? 'one or more simulations FAILED: signing will likely fail too.\n\n' : ''}your wallet will show the details next. sign?`)) return;
      let signed;
      if (txs.length > 1 && p.signAllTransactions) signed = await p.signAllTransactions(txs);
      else { signed = []; for (const t of txs) signed.push(await p.signTransaction(t)); }
      const r = await post({ action: 'submit', signed: signed.map((t, i) => ({ id: j.built[i].id, tx: b64(t.serialize()) })) });
      const ok = (r.results || []).filter((x) => x.ok).length;
      const bad = (r.results || []).filter((x) => !x.ok);
      this.ui.toast(bad.length ? `${ok} sent. ${bad.length} not: ${bad[0].reason}` : `${ok} sent${(r.results || []).every((x) => x.confirmed) ? ' and confirmed' : '. confirming…'}`);
      await this.refresh();
    } catch (e) {
      this.ui.toast(/reject|cancel|denied/i.test(e.message) ? 'cancelled in your wallet. nothing was sent.' : e.message);
    } finally { this.kqBusy = false; }
  }

  async keeperReject(id) {
    if (!confirm('reject this action? it won\'t be offered again.')) return;
    const j = await api('/api/gov', { method: 'POST', headers: { 'content-type': 'application/json', 'x-pode-session': this.brain.session || '' }, body: JSON.stringify({ step: 'kq', action: 'reject', id }) }).catch((e) => ({ ok: false, reason: e.message }));
    this.ui.toast(j.ok ? 'rejected' : j.reason || 'didn\'t work');
    if (j.ok) await this.refresh();
  }

  /** keeper only: pode's simulated trading / market-making desk and developer specs */
  practiceDesk(p, admin = true) {
    const $$ = (x) => `$${Number(x || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const box = el('div', { className: 'ap-box ap-admin' },
      el('h3', { className: 'cn-h3', textContent: 'pode\'s practice desk' }),
      el('p', { className: 'pd-small ap-note', textContent: `simulated with real pode pool data. no trades are sent. each book started at ${$$(p.settings.startUsd)}; swaps cost ${p.settings.swapFeePct}% + price impact, the pool pays ${p.settings.lpFeePct}% of volume to LPs (assumed).` }));
    const L = p.latest;
    if (!L) {
      box.append(el('p', { className: 'pd-small', textContent: 'first practice day hasn\'t run yet. it runs once a day (around 10:43pm central).' }));
      return box;
    }
    const vs = (a, b) => { const d = a - b; return `${d >= 0 ? '+' : '−'}${$$(Math.abs(d))}`; };
    box.append(
      el('p', {}, el('b', { textContent: 'trader ' }), `${$$(L.v.trader)} · ${L.traderPct}% in pode · vs holding pode ${vs(L.v.trader, L.v.traderHold)} · vs cash ${vs(L.v.trader, L.v.traderCash)}`),
      el('p', { className: 'pd-small', textContent: `today: "${L.traderWhy}" (${L.traderConf}% sure)` }),
      el('p', {}, el('b', { textContent: 'market maker ' }), `${$$(L.v.mm)} · ${L.mmPct}% in the pool · fees so far ${$$(L.v.mmFees)} · vs 50/50 hold ${vs(L.v.mm, L.v.mmHold)} · vs always-in-pool ${vs(L.v.mm, L.v.mmPassive)}`),
      el('p', { className: 'pd-small', textContent: `today: "${L.mmWhy}" · pool vs hold, before fees: ${L.v.ilPct}%` }),
      el('p', { className: 'pd-small ap-dim', textContent: `day ${p.days} · started ${new Date(p.startedAt).toLocaleDateString()}${L.readable ? '' : ' · today\'s answer was unreadable, so he kept yesterday\'s positions'}` }));
    const rows = p.log.slice(0, 7).map((e) => el('tr', {}, ...[e.day.slice(5), e.price.toPrecision(3), `${e.traderPct}%`, $$(e.v.trader), $$(e.v.traderHold), `${e.mmPct}%`, $$(e.v.mm), $$(e.v.mmHold)].map((t) => el('td', { textContent: t }))));
    box.append(el('details', { className: 'pd-small' }, el('summary', { textContent: 'last 7 days' }),
      el('table', { className: 'ap-table' }, el('tr', {}, ...['day', 'price', 'trader %', 'trader', 'hold', 'mm %', 'mm', '50/50'].map((t) => el('th', { textContent: t }))), ...rows)));
    for (const sp of p.specs || []) {
      const list = (label, xs) => (xs?.length ? [el('p', {}, el('b', { textContent: label })), el('ul', {}, ...xs.map((x) => el('li', { textContent: x })))] : []);
      box.append(el('details', { className: 'pd-small' }, el('summary', { textContent: `developer spec: ${sp.idea}` }),
        el('p', { textContent: sp.summary }), ...list('changes', sp.changes), ...list('settings', sp.settings), ...list('edge cases', sp.edgeCases), ...list('tests', sp.tests),
        el('p', {}, el('b', { textContent: 'rollout: ' }), sp.rollout), el('p', {}, el('b', { textContent: 'rollback: ' }), sp.rollback)));
    }
    if (p.lean) {
      const lb = el('details', { className: 'pd-small' }, el('summary', { textContent: `(read-only) · ${p.lean.pools?.count ? `${p.lean.pools.count} pode pool(s)` : 'no pode pools'} · program ${p.lean.program ? (p.lean.program.frozen ? 'frozen' : 'upgradeable') : '?'}` }),
        el('p', { textContent: p.lean.summary }),
        el('p', { className: 'ap-dim', textContent: `read ${new Date(p.lean.at).toLocaleString()}. pode only calls lean's read tools: no wallet, no transactions.${p.lean.errors?.length ? ` some reads failed: ${p.lean.errors.join('; ')}` : ''}` }));
      box.append(lb);
    }
    if (p.leanGit) {
      const g = p.leanGit;
      const imp = (g.events || []).filter((e) => e.important);
      const gb = el('details', { className: 'pd-small', open: imp.length > 0 }, el('summary', { textContent: `github · ${(g.events || []).length} recent change(s)${imp.length ? ' · ⚠ ' + imp.length + ' important' : ''}` }),
        el('p', { className: 'ap-dim', textContent: `checked ${new Date(g.checkedAt).toLocaleString()} · pode checks about every 30 minutes while people are in the room, and daily regardless. lean's AMM program is ${g.programFrozen === true ? 'frozen' : g.programFrozen === false ? 'upgradeable' : 'unknown'}${g.programSha ? ` (build ${g.programSha.slice(0, 8)})` : ''}.` }));
      for (const d of g.digests || []) gb.append(el('div', { className: 'ap-idea' }, el('b', { textContent: `pode's digest ${new Date(d.at).toLocaleDateString()}${d.important ? ' ⚠' : ''}` }), el('p', { textContent: d.digest }), d.watch?.length ? el('ul', {}, ...d.watch.map((w) => el('li', { textContent: w }))) : null));
      if (g.events?.length) gb.append(el('ul', {}, ...g.events.map((e) => el('li', {}, `${new Date(e.at).toLocaleDateString()} ${e.important ? '⚠ ' : ''}${e.repo ? e.repo + ': ' : ''}`, e.url ? el('a', { href: e.url, target: '_blank', rel: 'noopener', textContent: e.title }) : e.title))));
      else gb.append(el('p', { textContent: 'no changes since pode started watching.' }));
      gb.append(el('p', { className: 'ap-dim', textContent: `repos: ${(g.repos || []).map((r) => `${r.name}${r.archived ? ' (archived)' : ''}${r.latestTag ? ' ' + r.latestTag : ''}`).join(' · ')}` }));
      box.append(gb);
    }
    for (const r of p.proofReviews || []) {
      box.append(el('details', { className: 'pd-small' }, el('summary', { textContent: `developer: proof review ${new Date(r.at).toLocaleDateString()} (${r.claims.length} claims)` }),
        el('p', { className: 'ap-dim', textContent: `program ${r.programFrozen ? 'frozen' : 'upgradeable'} · proofs ${r.proofsMatch ? 'match' : r.proofsMatch === false ? 'do NOT match' : '?'} the on-chain build` }),
        ...r.reviews.map((c) => el('div', { className: 'ap-idea' }, el('b', { textContent: c.title || c.id }), el('p', { textContent: `covers: ${c.guarantees}` }), el('p', { className: 'ap-dim', textContent: `doesn't cover: ${c.notCovered}` }))),
        r.checklist.length ? el('div', {}, el('b', { textContent: 'before pode would ever use it' }), el('ul', {}, ...r.checklist.map((x) => el('li', { textContent: x })))) : null,
        r.verdict ? el('p', {}, el('b', { textContent: 'verdict: ' }), r.verdict) : null));
    }
    if (p.devReview?.text) box.append(el('details', { className: 'pd-small' }, el('summary', { textContent: 'developer: review of his past ideas' }), el('p', { textContent: p.devReview.text })));
    const names = { trader: 'trader', mm: 'market maker', dev: 'developer' };
    const ls = Object.entries(p.lessons || {}).filter(([, v]) => v.length);
    const when = (r, i) => { const d = p.lessonDates?.[r]?.[i]; const t = d ? stamps(d.written, d.kept) : ''; return t ? ` (${t})` : ''; };
    if (ls.length) box.append(el('details', { className: 'pd-small' }, el('summary', { textContent: 'approved role lessons' }), ...ls.map(([r, v]) => el('div', {}, el('b', { textContent: names[r] }), el('ul', {}, ...v.map((t, i) => el('li', { textContent: `${t}${when(r, i)}` })))))));
    return box;
  }

  /** one vote per person: answer pode's question, no wallet */


  /** vote without connecting: a Solana Pay request (QR / wallet link) whose memo is the vote.
   * the site never hands the wallet a transaction: the QR only says "send this tiny amount to this address with this note",
   * and the wallet builds the transaction itself. */
  txVoteBox(r, s) {
    const opts = choicesOf(r);
    // nothing is picked until the voter picks it (a default pick looked like a vote for the first choice)
    if (this.txChoice && !opts.includes(this.txChoice)) this.txChoice = null;
    if (!this.txTo) this.txTo = 'pode';
    const out = el('div', { className: 'cn-txv-out' });
    const short = (a) => `${a.slice(0, 8)}…${a.slice(-5)}`;
    const draw = () => {
      out.replaceChildren();
      if (!this.txChoice) { out.append(el('p', { className: 'pd-small', textContent: 'tap "pick this" on a choice above (or pick one here) and the code shows up.' })); return; }
      const self = this.txTo === 'self';
      let to = s.voteTo;
      if (self) {
        const w = String(this.txSelf || '').trim();
        if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(w)) { out.append(el('p', { className: 'pd-small', textContent: 'type your wallet address above (it\'s public, like an account number) and the QR shows up.' })); return; }
        to = w;
      }
      const memo = `pode vote ${r.id} ${this.txChoice}`;
      const sol = ((s.txVoteLamports || 1000) / 1e9).toFixed(9).replace(/0+$/, '');
      const url = `solana:${to}?amount=${sol}&memo=${encodeURIComponent(memo)}&label=${encodeURIComponent('pode council')}&message=${encodeURIComponent(`vote ${this.txChoice} in ${r.id}`)}`;
      const qr = el('div', { className: 'cn-qr' });
      import('qrcode-generator').then(({ default: qrcode }) => { const q = qrcode(0, 'M'); q.addData(url); q.make(); qr.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }).catch(() => {});
      out.append(
        el('div', { className: 'cn-txv-row' }, qr,
          el('div', { className: 'cn-wallet-mock' },
            el('p', { className: 'cn-mock-h', textContent: 'your wallet should show exactly this:' }),
            el('p', { className: 'cn-mock-big', textContent: `send ${sol} SOL` }),
            el('p', { textContent: `to ${short(to)}${self ? ' (that\'s you)' : ' (pode)'}` }),
            el('p', { className: 'cn-mock-memo', textContent: `memo: ${memo}` }),
            el('p', { className: 'pd-small ap-dim', textContent: 'plus the normal network fee (about 0.000005 SOL).' }))),
        el('p', { className: 'cn-warn', textContent: 'if your wallet shows anything else (tokens, NFTs, an "approve" or "sign" request, a bigger amount, or a different address), reject it. that isn\'t us.' }),
        el('div', {}, el('a', { href: url, className: 'cn-btn', textContent: 'open in my wallet app' }), ' ',
          el('button', { type: 'button', className: 'cn-btn cn-quiet', textContent: 'copy memo', on: { click: () => navigator.clipboard?.writeText(memo).then(() => this.ui.toast('memo copied'), () => {}) } })),
        el('p', { className: 'pd-small', textContent: `you don't type anything. scan the code with your wallet app (phantom, solflare, jupiter and others) or tap the button on your phone, then approve. ${sol} SOL is a tiny fraction of a cent.` }),
        self
          ? el('p', { className: 'pd-small', textContent: 'sending to yourself: the SOL goes from your wallet back to your wallet, so nothing leaves it. pode can\'t see it on his own, so press "i sent it" below afterwards.' })
          : el('p', { className: 'pd-small ap-dim', textContent: `pode's only wallet is ${s.voteTo}. it's also at the bottom of podechan.org and on pode's X. check it matches before you approve.` }));
    };
    const pick = el('select', { className: 'cn-answer', on: { change: (e) => { this.txChoice = e.target.value || null; draw(); } } },
      el('option', { value: '', textContent: 'pick one…', selected: !this.txChoice }),
      ...opts.map((k) => el('option', { value: k, textContent: SUB[k] || CHOICES[k]?.label || k, selected: k === this.txChoice })));
    const selfIn = el('input', { type: 'text', className: 'cn-answer', placeholder: 'your wallet address', autocomplete: 'off', value: this.txSelf || '', on: { input: (e) => { this.txSelf = e.target.value; draw(); } } });
    const selfRow = el('label', { className: 'cn-q', hidden: this.txTo !== 'self' }, el('b', { textContent: 'your wallet address' }), selfIn);
    const radio = (val, label) => el('label', { className: 'cn-radio' }, el('input', { type: 'radio', name: 'cn-txto', value: val, checked: this.txTo === val,
      on: { change: () => { this.txTo = val; selfRow.hidden = val !== 'self'; sentBtn.hidden = val !== 'self'; draw(); } } }), ` ${label}`);
    const post = (body) => api('/api/gov', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ step: 'txvote', ...body }) }).catch((e) => ({ ok: false, reason: e.message }));
    const said = (j) => { this.ui.toast(j.ok ? `counted: ${SUB[j.choice] || CHOICES[j.choice]?.label || j.choice}` : j.reason || 'not counted'); if (j.ok) this.refresh(); };
    const sentBtn = el('button', { type: 'button', className: 'cn-btn', hidden: this.txTo !== 'self', textContent: 'i sent it: count my vote', on: { click: async () => said(await post({ wallet: String(this.txSelf || '').trim() })) } });
    const paste = el('input', { type: 'text', className: 'cn-answer', placeholder: 'paste your transaction link or signature', autocomplete: 'off' });
    const check = el('button', { type: 'button', className: 'cn-btn cn-quiet', textContent: 'check my vote', on: { click: async () => { const sig = paste.value.trim(); if (sig) said(await post({ sig })); } } });
    draw();
    this.txBox = el('div', { className: 'cn-txv' },
      el('h3', { className: 'cn-h3', textContent: 'send your vote' }),
      el('p', { className: 'pd-small', textContent: 'this site never asks your wallet to sign anything. the code just says "send this tiny amount, with this note", and your wallet shows you all of it before you approve.' }),
      el('label', { className: 'cn-q' }, el('b', { textContent: 'your pick' }), pick),
      el('div', { className: 'cn-q' }, el('b', { textContent: 'send it to' }),
        radio('pode', 'pode\'s wallet (counted automatically)'),
        radio('self', 'my own wallet (nothing leaves it)')),
      selfRow,
      out,
      sentBtn,
      el('p', { className: 'pd-small', textContent: 'sent it to pode? it shows up within a minute. or paste the transaction here:' }), paste, check);
    this.txPick = pick;
    return this.txBox;
  }

  /** "asking X pode" under each choice */
  askLine(lv, k) {
    const a = lv.amounts?.[k];
    if (a == null) return null;
    if (a?.sol != null) return el('p', { className: 'pd-small cn-ask', textContent: `its voters are asking for: ${n(a.sol, 3)} SOL` });
    return el('p', { className: 'pd-small cn-ask', textContent: a === 'all' ? `its voters are asking for: all of the ${CHOICES[k]?.unit === 'sol' ? 'SOL pot' : 'pot'}` : `its voters are asking for: ${n(a)} pode` });
  }



  /** links to the round's on-chain memos and its full public record */
  recordLine(r) {
    const tx = (sig, label) => (sig ? el('a', { href: `https://solscan.io/tx/${sig}`, target: '_blank', rel: 'noopener', textContent: label }) : null);
    const parts = [tx(r.memos?.open, 'round opened ↗'), tx(r.memos?.close, 'result ↗'), el('a', { href: `/api/gov?record=${r.id}`, target: '_blank', rel: 'noopener', textContent: 'full vote record ↗' })].filter(Boolean);
    const p = el('p', { className: 'pd-small' }, 'on solana, signed by pode: ');
    parts.forEach((a, i) => { if (i) p.append(' · '); p.append(a); });
    return p;
  }

  /** the site poll: no wallet. pode's question pops up first (like a captcha), the same one /b/ asks before posting */
  siteVote(choice, remove = false) {
    const name = (k) => SUB[k] || CHOICES[k]?.label || k;
    const send = async (answer) => {
      try {
        const r = await api('/api/gov', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ step: 'sitevote', choice: choice || '', remove, answer, visitor: visitorId() }) });
        if (!r.ok) { if (r.wrong) { try { localStorage.removeItem('pode:banswer'); } catch { /* fine */ } return ask(true); } return this.ui.toast(r.reason || 'vote didn\'t count'); }
        try { localStorage.setItem('pode:banswer', answer); } catch { /* fine */ }
        this.ui.toast(remove ? 'site poll: your vote is taken back. you can vote again any time before the round closes.'
          : r.same ? `you already voted ${name(choice)} in the site poll`
          : `site poll: you voted ${name(choice)}${r.changed ? ` (was ${name(r.changed)})` : ''}. you can change it any time before the round closes. the site poll counts for 25% of the result; holders count for 75%.`);
        await this.refresh();
      } catch (e) { this.ui.toast(String(e?.message || e)); }
    };
    const ask = (wrong = false) => {
      document.getElementById('cn-ask')?.remove();
      const input = el('input', { type: 'text', className: 'cn-answer', maxLength: 80, placeholder: 'your answer', autocomplete: 'off' });
      const close = () => wrap.remove();
      const go = (e) => { e?.preventDefault(); const a = input.value.trim(); if (!a) return input.focus(); close(); send(a); };
      const wrap = el('div', { id: 'cn-ask', on: { click: (e) => { if (e.target === wrap) close(); } } },
        el('form', { className: 'pd-card cn-ask-card', on: { submit: go } },
          el('button', { type: 'button', className: 'wl-close', textContent: '×', on: { click: close } }),
          el('b', { textContent: remove ? 'before you take your vote back' : `before you vote ${name(choice)}` }),
          el('p', { className: 'pd-small', textContent: wrong ? 'that\'s not it. what was pode born in?' : 'pode asks: what was pode born in?' }),
          input,
          el('div', { className: 'cn-ask-btns' }, el('button', { type: 'submit', className: 'cn-btn', textContent: 'vote' }))));
      document.body.append(wrap);
      input.focus();
    };
    let saved = '';
    try { saved = localStorage.getItem('pode:banswer') || ''; } catch { /* fine */ }
    if (saved) send(saved); else ask();
  }

  /** choose an option for the wallet-app vote: fills in the QR below and scrolls to it */
  pickButton(choice, me) {
    const voted = me?.choice === choice;
    const picked = this.txChoice === choice;
    return el('button', { type: 'button', className: `cn-btn${picked ? '' : ' cn-quiet'}`, textContent: voted ? 'your vote ✓' : picked ? 'picked ✓ · tap again to un-pick' : 'pick this', on: { click: () => {
      this.txChoice = picked ? null : choice; // tap again to un-pick
      this.render();
      setTimeout(() => this.txBox?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
    } } });
  }

  meLine(me) {
    if (!this.wallet) return el('p', { className: 'pd-small', textContent: 'paste your wallet in the bar below the chat to see your voting weight and your vote.' });
    if (!me) return el('p', { className: 'pd-small', textContent: '' });
    if (!me.eligible) return el('p', { className: 'pd-small', textContent: `${short(this.wallet)} wasn't holding ${n(this.state.config.minVote)}+ pode when this round opened, so no vote this round.` });
    if (me.weightAtVote) return el('p', { className: 'pd-small', textContent: `${short(this.wallet)}: test round, so you can vote with whatever pode you hold right now. your weight is set when you vote.` });
    return el('p', { className: 'pd-small' }, `${short(this.wallet)}: your vote counts as ${n(me.weight)} pode${me.choice ? ` · you voted ${SUB[me.choice] || CHOICES[me.choice]?.label || me.choice}` : ' · not voted yet'}`,
      me.memo ? el('span', {}, ' · ', el('a', { href: `https://solscan.io/tx/${me.memo}`, target: '_blank', rel: 'noopener', textContent: 'your vote on-chain ↗' })) : '');
  }
}
