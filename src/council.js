// Pode's council: holders vote on what each round does (airdrop / burn / lock / liquidity).
// Weight = PODE held when the round opened. Voting needs a connected wallet;
// a pasted wallet can see its weight but not vote.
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
  airdrop: { label: 'airdrop', what: (r) => `the ${n(r.budget)} PODE goes to holders. claims sized by market cap, hold time and how much you hold.` },
  burn: { label: 'burn', what: (r) => `pode burns ${n(r.budget)} PODE. gone for good.` },
  lock: { label: 'lock', what: (r) => (r.lockVenue === 'lean' ? `pode locks ${n(r.budget)} PODE on Lean AMM for ${r.lockDays} days. nobody can touch it early, pode included.` : `pode locks ${n(r.budget)} PODE in Jupiter Lock for ${r.lockDays} days. nobody can touch it early, pode included.`) },
  lp: { label: 'liquidity', what: (r) => `pode adds ${n(r.budget)} PODE as liquidity on Lean AMM. the pool's trading fees go to pode.` },
  keep: { label: 'keep', what: (r) => `nothing moves. the ${n(r.budget)} PODE rolls into the next round, so that one's bigger.` },
  beanback: { label: 'bean back', what: (r) => `the ${n(r.budget)} PODE goes back to everyone who fed pode a golden bean since the last round, split by how much they fed.` },
  mainpool: { label: 'deepen the pool', what: (r) => `pode adds ${n(r.budget)} PODE to PODE's main trading pool, with matching SOL, so trades move the price less.` },
  drip: { label: 'drip', what: (r) => `the ${n(r.budget)} PODE goes to holders like an airdrop, but paid out a little each day instead of all at once.` },
  bounty: { label: 'bounty', what: (r) => `a ${n(r.budget)} PODE contest on /b/. post an entry, holders vote, the top entries get paid.` },
};
// rounds keep the options they opened with (round 1 had three)
const choicesOf = (r) => (Array.isArray(r?.choices) && r.choices.length ? r.choices.filter((k) => CHOICES[k]) : ['airdrop', 'burn', 'lock']);
const RESULT = {
  airdrop: (o) => `airdrop won · ${n(o.amount)} PODE opened for claims`,
  burn: (o) => `burn won · ${n(o.amount)} PODE burned`,
  keep: (o) => `keep won · ${n(o.amount)} PODE rolled into the next round`,
  beanback: (o) => (o.wallets ? `bean back won · ${n(o.amount)} PODE to ${n(o.wallets)} wallets that fed pode` : `bean back won · nobody fed pode, so it rolled into the next round`),
  mainpool: (o) => `deepen the pool won · ${n(o.amount)} PODE added to PODE's main pool`,
  drip: (o) => `drip won · ${n(o.amount)} PODE opened for claims, paid out a little each day`,
  bounty: (o) => `bounty won · a ${n(o.amount)} PODE contest on /b/${o.endsAt ? ` until ${new Date(o.endsAt).toLocaleDateString()}` : ''}`,
  lp: (o) => `liquidity won · ${n(o.amount)} PODE added as liquidity on Lean AMM`,
  lock: (o) => (o.venue === 'lean' ? `lock won · ${n(o.amount)} PODE locked on Lean AMM until ${o.unlockAt ? new Date(o.unlockAt).toLocaleDateString() : '—'}` : `lock won · ${n(o.amount)} PODE locked until ${o.unlockAt ? new Date(o.unlockAt).toLocaleDateString() : '—'}`),
};

async function api(path, opts = {}) {
  const r = await fetch(path, opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || `request failed (${r.status})`); e.needsConnect = j.needsConnect; throw e; }
  return j;
}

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
    setInterval(() => { if (!this.el.hidden && ![...this.el.querySelectorAll('.ap-input')].some((i) => i.value || i === document.activeElement)) this.refresh().catch(() => {}); }, 30_000);
  }

  get wallet() { return this.identity?.wallet || null; }

  async refresh() {
    const q = this.wallet ? `?wallet=${encodeURIComponent(this.wallet)}` : '';
    this.state = await api(`/api/gov${q}`, this.brain?.session ? { headers: { 'x-pode-session': this.brain.session } } : {});
    this.btn.hidden = !this.state.active;
    this.renderCallouts();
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
    this.banner.textContent = mine
      ? `✓ you voted ${mine} in round ${r.n} · ${left(r.endsAt - Date.now())}`
      : `🗳 council vote open · round ${r.n} · ${left(r.endsAt - Date.now())} · vote here`;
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
          `council's in session. round ${r.n}. the yellow button up top. pode doesn't tell you how to vote. just that you can.`,
          `round ${r.n} vote is open. hit the yellow button up top if you hold. pode's not picking for you.`,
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
    if (s.config?.spendMode !== 'live') kids.push(el('p', { className: 'cn-test', textContent: 'test mode: votes count and results are recorded, but pode\'s wallet doesn\'t send anything yet.' }));

    if (!r) {
      kids.push(el('p', { className: 'pd-small', textContent: 'no round has opened yet. pode opens one on his own; check back soon.' }));
    } else if (r.status === 'voting') {
      const me = s.me;
      const lv = r.live || { totals: {}, counts: {}, voted: 0 };
      const turnout = r.totalWeight ? (lv.voted / r.totalWeight) * 100 : 0;
      kids.push(el('p', { className: 'cn-head' },
        el('b', { textContent: `round ${r.n}` }), ` · ${n(r.budget)} PODE up for a vote · ${left(r.endsAt - Date.now())}`));
      if (s.openDoor) kids.push(el('p', { className: 'cn-howto', textContent: `test round: any wallet holding any PODE can vote this time, no minimum and no holding time. the ${n(r.holders)} wallets in the snapshot count what they held when the round opened; everyone else counts what they hold when they first vote.` }));
      else kids.push(el('p', { className: 'pd-small', textContent: `${n(r.holders)} wallets can vote: everyone who held ${n(s.config.minVote)}+ PODE when this round opened. votes count by how much PODE you held then.` }));
      if (!this.identity?.verified) {
        kids.push(el('div', { className: 'cn-howto' },
          el('b', { textContent: 'how to vote' }),
          el('ol', {},
            el('li', { textContent: 'connect your wallet (the bar under the chat box, or any "connect to vote" button below)' }),
            el('li', { textContent: 'press the option you want' }),
            el('li', { textContent: 'sign in your wallet. it\'s free and sends nothing' })),
          el('a', { href: '#', textContent: 'full guide →', on: { click: (e) => { e.preventDefault(); this.openGuide(); } } })));
      }
      const choices = el('div', { className: 'cn-choices' });
      for (const k of choicesOf(r)) {
        const c = CHOICES[k];
        const w = lv.totals[k] || 0;
        const pct = lv.voted ? (w / lv.voted) * 100 : 0;
        const mine = me?.choice === k;
        choices.append(el('div', { className: `cn-choice${mine ? ' mine' : ''}` },
          el('div', { className: 'cn-top' }, el('b', { textContent: c.label }), el('span', { textContent: `${pct.toFixed(0)}% · ${n(lv.counts[k] || 0)} voters` })),
          el('div', { className: 'cn-bar' }, el('i', { style: `width:${pct.toFixed(1)}%` })),
          el('p', { className: 'pd-small', textContent: c.what(r) }),
          (k === 'airdrop' || k === 'drip') && s.market?.airdropCanPay === false
            ? el('p', { className: 'cn-warn', textContent: `heads up: airdrops only pay once PODE's market cap reaches $${n(s.market.firstTierMcap)} (it's about $${n(s.market.marketCapUsd)} now). if ${k} wins before then, nothing is sent.` })
            : null,
          this.voteButton(k, me)));
      }
      kids.push(choices);
      kids.push(el('p', { className: 'pd-small', textContent: `${turnout.toFixed(1)}% of all voting power has voted so far. at least ${r.quorumPct}% has to vote for the result to count; otherwise, or on a tie, nothing happens.` }));
      kids.push(this.meLine(me));
      kids.push(this.recordLine(r));
    } else {
      const o = r.result?.outcome || {};
      const w = r.result?.winner;
      kids.push(el('p', { className: 'cn-head' }, el('b', { textContent: `round ${r.n} closed` }), ` · ${w ? RESULT[w](o) : `nothing happened (${r.result?.why || 'no result'})`}`, w === 'bounty' && o.tid ? el('a', { href: `/b/?t=${o.tid}`, textContent: ' → the contest' }) : null));
      if (w && !o.done) kids.push(el('p', { className: 'pd-small', textContent: o.why || '' }));
      if (o.dryrun) kids.push(el('p', { className: 'pd-small', textContent: 'test mode: recorded, not sent.' }));
      if (o.sig) kids.push(el('p', { className: 'pd-small' }, el('a', { href: `https://solscan.io/tx/${o.sig}`, target: '_blank', rel: 'noopener', textContent: 'see the transaction →' })));
      if (w === 'airdrop' && o.done) kids.push(el('button', { type: 'button', className: 'cn-btn', textContent: 'check my airdrop', on: { click: () => { this.close(); this.openAirdrop?.(); } } }));
      if (s.nextOpen) kids.push(el('p', { className: 'pd-small', textContent: `next round opens around ${new Date(s.nextOpen).toLocaleString()}.` }));
      else if (s.held) kids.push(el('p', { className: 'pd-small', textContent: 'the next round is on hold for now. it will show up here when it opens.' }));
      kids.push(this.recordLine(r));
    }

    const past = (s.history || []).filter((h) => h.id !== r?.id || r?.status === 'closed').slice(0, 5);
    if (past.length) {
      kids.push(el('h3', { className: 'cn-h3', textContent: 'past rounds' }));
      kids.push(el('ul', { className: 'cn-hist' }, ...past.map((h) => el('li', { textContent: `round ${h.n}: ${h.result?.winner ? RESULT[h.result.winner](h.result.outcome || {}) : `nothing (${h.result?.why})`}` }))));
    }
    if (s.apprentice?.active) kids.push(this.apprenticeSection(s.apprentice, r));
    if (s.admin && s.apprentice?.queue) kids.push(this.adminQueue(s.apprentice.queue));
    if (s.admin && s.practice?.active) kids.push(this.practiceDesk(s.practice));
    if (s.admin && Array.isArray(s.desks)) for (const d of s.desks) kids.push(this.extraDesk(d));
    if (s.admin && s.eco?.active) kids.push(this.ecoDesk(s.eco, s.practice?.delegation || []));
    if (s.admin) kids.push(this.roundBox(s));
    if (s.admin && s.preflight) kids.push(this.preflightBox(s.preflight, s.paused));
    const c = s.config || {};
    kids.push(el('details', { className: 'pd-small cn-rules' }, el('summary', { textContent: 'how the council works' }),
      el('ul', {},
        el('li', { textContent: `every ${c.everyDays} days, part of pode's holdings goes up for a vote. the amount is shown when each round opens, and it's never more than a quarter of his wallet.` }),
        el('li', { textContent: `anyone holding ${n(c.minVote)}+ PODE when a round opens can vote. votes count by how much they held then.` }),
        el('li', { textContent: `voting lasts ${c.voteHours} hours and is free. the most-supported option wins if at least ${c.quorumPct}% of voting power voted.` }),
        el('li', { textContent: `airdrop: shared to qualifying holders (claim within ${c.claimDays} days). burn: destroyed for good. lock: ${c.lockVenue === 'lean' ? `locked on Lean AMM for ${c.lockDays} days` : `locked ${c.lockDays} days, then back to pode's wallet`}.${c.lp ? ' liquidity: added to a pool on Lean AMM.' : ''}${(c.ballot || []).includes('keep') ? ' keep: rolls into the next round. bean back: to the wallets that fed pode. deepen the pool: added to PODE\'s main pool. drip: an airdrop paid out daily. bounty: a /b/ contest holders vote on.' : ''}` })),
      el('a', { href: '#', textContent: 'read the full guide →', on: { click: (e) => { e.preventDefault(); this.openGuide(); } } }),
      ' · ',
      el('a', { href: '/proofs/PodeCouncil.lean', target: '_blank', rel: 'noopener', textContent: 'these rules are proven in Lean ↗' })));
    this.body.replaceChildren(...kids);
  }

  /** pode's practice calls: sealed while voting, revealed and scored after. they change nothing */
  apprenticeSection(a, r) {
    const tx = (sig, label) => (sig ? el('a', { href: `https://solscan.io/tx/${sig}`, target: '_blank', rel: 'noopener', textContent: label }) : null);
    const box = el('div', { className: 'ap-box' },
      el('h3', { className: 'cn-h3', textContent: 'pode\'s practice calls' }),
      el('p', { className: 'pd-small ap-note', textContent: 'pode is an apprentice. each round he makes his own call, sealed until voting closes. it doesn\'t count and changes nothing; holders and code decide. it\'s how he earns a track record.' }));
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
    if (a.lessons?.length) box.append(el('details', { className: 'pd-small' }, el('summary', { textContent: `what he's learned (${a.lessons.length})` }), el('ul', {}, ...a.lessons.map((l) => el('li', { textContent: l.text })))));
    if (a.ideas?.length) {
      box.append(el('details', { className: 'pd-small' }, el('summary', { textContent: `pode's ideas, approved (${a.ideas.length})` }),
        ...a.ideas.map((i) => el('div', { className: 'ap-idea' }, el('b', { textContent: i.title }), el('p', { textContent: i.proposal }), i.measure ? el('p', { className: 'ap-dim', textContent: `how we'd know: ${i.measure}` }) : null))));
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
      box.append(el('div', { className: 'ap-call' }, ...body, note,
        el('div', { className: 'ap-acts' },
          el('button', { type: 'button', className: 'cn-btn', textContent: 'approve', on: { click: () => act('approve') } }),
          el('button', { type: 'button', className: 'cn-btn cn-quiet', textContent: 'reject', on: { click: () => act('reject') } }))));
    }
    return box;
  }

  /** keeper only: pode's read of the wider solana market, two paper books, and his delegation designs */
  ecoDesk(e, designs) {
    const $$ = (x) => `$${Number(x || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const vs = (a, b) => { const d = a - b; return `${d >= 0 ? '+' : '−'}${$$(Math.abs(d))}`; };
    const box = el('div', { className: 'ap-box ap-admin' },
      el('h3', { className: 'cn-h3', textContent: 'pode\'s ecosystem desk (only you see this)' }),
      el('p', { className: 'pd-small ap-note', textContent: `the whole solana market and its mood, from free public data, plus two simulated books of ${$$(e.settings.startUsd)} each. no trades are ever sent. nothing here is public or said in chat.` }));
    if (e.read?.text) box.append(el('div', { className: 'ap-idea' }, el('b', { textContent: `pode's market read · ${new Date(e.read.at).toLocaleDateString()}` }), el('p', { textContent: e.read.text })));
    if (e.snapshot) {
      const fg = e.snapshot.fearGreed;
      box.append(el('p', { className: 'pd-small' }, el('b', { textContent: 'sentiment: ' }), `${fg ? `fear & greed ${fg.value} (${fg.label})` : 'fear & greed n/a'} · paid boosts on solana: ${e.snapshot.paidBoosts?.solana ?? '?'} · x: ${e.snapshot.xConnected ? 'connected' : 'not connected (add X_BEARER_TOKEN in vercel to switch it on)'}${e.snapshot.network?.tps ? ` · network ~${e.snapshot.network.tps} tps` : ''}`),
        el('details', { className: 'pd-small' }, el('summary', { textContent: 'today\'s data' }), el('p', { textContent: e.snapshot.text }), e.snapshot.errors?.length ? el('p', { className: 'ap-dim', textContent: `sources that failed: ${e.snapshot.errors.join('; ')}` }) : null));
    }
    const L = e.latest;
    if (!L) {
      box.append(el('p', { className: 'pd-small', textContent: 'the first ecosystem day hasn\'t run yet. it runs once a day (around 11:13pm your time).' }));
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

  /** keeper only: pode's simulated trading / market-making desk and developer specs */
  practiceDesk(p) {
    const $$ = (x) => `$${Number(x || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const box = el('div', { className: 'ap-box ap-admin' },
      el('h3', { className: 'cn-h3', textContent: 'pode\'s practice desk (only you see this)' }),
      el('p', { className: 'pd-small ap-note', textContent: `simulated with real PODE pool data. no trades are sent. each book started at ${$$(p.settings.startUsd)}; swaps cost ${p.settings.swapFeePct}% + price impact, the pool pays ${p.settings.lpFeePct}% of volume to LPs (assumed).` }));
    const L = p.latest;
    if (!L) {
      box.append(el('p', { className: 'pd-small', textContent: 'first practice day hasn\'t run yet. it runs once a day (around 10:43pm your time).' }));
      return box;
    }
    const vs = (a, b) => { const d = a - b; return `${d >= 0 ? '+' : '−'}${$$(Math.abs(d))}`; };
    box.append(
      el('p', {}, el('b', { textContent: 'trader ' }), `${$$(L.v.trader)} · ${L.traderPct}% in PODE · vs holding PODE ${vs(L.v.trader, L.v.traderHold)} · vs cash ${vs(L.v.trader, L.v.traderCash)}`),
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
      const lb = el('details', { className: 'pd-small' }, el('summary', { textContent: `lean client (read-only) · ${p.lean.pools?.count ? `${p.lean.pools.count} PODE pool(s)` : 'no PODE pools'} · program ${p.lean.program ? (p.lean.program.frozen ? 'frozen' : 'upgradeable') : '?'}` }),
        el('p', { textContent: p.lean.summary }),
        el('p', { className: 'ap-dim', textContent: `read ${new Date(p.lean.at).toLocaleString()}. pode only calls lean's read tools: no wallet, no transactions.${p.lean.errors?.length ? ` some reads failed: ${p.lean.errors.join('; ')}` : ''}` }));
      box.append(lb);
    }
    if (p.leanGit) {
      const g = p.leanGit;
      const imp = (g.events || []).filter((e) => e.important);
      const gb = el('details', { className: 'pd-small', open: imp.length > 0 }, el('summary', { textContent: `lean client github · ${(g.events || []).length} recent change(s)${imp.length ? ' · ⚠ ' + imp.length + ' important' : ''}` }),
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
    if (ls.length) box.append(el('details', { className: 'pd-small' }, el('summary', { textContent: 'approved role lessons' }), ...ls.map(([r, v]) => el('div', {}, el('b', { textContent: names[r] }), el('ul', {}, ...v.map((t) => el('li', { textContent: t })))))));
    return box;
  }

  /** links to the round's on-chain memos and its full public record */
  recordLine(r) {
    const tx = (sig, label) => (sig ? el('a', { href: `https://solscan.io/tx/${sig}`, target: '_blank', rel: 'noopener', textContent: label }) : null);
    const parts = [tx(r.memos?.open, 'round opened ↗'), tx(r.memos?.close, 'result ↗'), el('a', { href: `/api/gov?record=${r.id}`, target: '_blank', rel: 'noopener', textContent: 'full vote record ↗' })].filter(Boolean);
    const p = el('p', { className: 'pd-small' }, 'on solana, signed by pode: ');
    parts.forEach((a, i) => { if (i) p.append(' · '); p.append(a); });
    return p;
  }

  voteButton(choice, me) {
    const verified = this.identity?.verified;
    if (!verified) return el('button', { type: 'button', className: 'cn-btn cn-quiet', textContent: 'connect to vote', on: { click: () => this.connectThenVote(choice) } });
    if (me && !me.eligible) return el('button', { type: 'button', className: 'cn-btn', disabled: true, textContent: 'no vote this round' });
    return el('button', { type: 'button', className: 'cn-btn', textContent: me?.choice === choice ? 'your vote ✓' : `vote ${choice}`, disabled: me?.choice === choice, on: { click: () => this.vote(choice) } });
  }

  meLine(me) {
    if (!this.wallet) return el('p', { className: 'pd-small', textContent: 'connect or paste your wallet in the bar below the chat to see your voting weight.' });
    if (!me) return el('p', { className: 'pd-small', textContent: '' });
    if (!me.eligible) return el('p', { className: 'pd-small', textContent: `${short(this.wallet)} wasn't holding ${n(this.state.config.minVote)}+ PODE when this round opened, so no vote this round.` });
    if (me.weightAtVote) return el('p', { className: 'pd-small', textContent: `${short(this.wallet)}: test round, so you can vote with whatever PODE you hold right now. your weight is set when you vote.${this.identity?.verified ? '' : ' · connect (not paste) to vote'}` });
    return el('p', { className: 'pd-small' }, `${short(this.wallet)}: ${n(me.weight)} PODE of weight${me.choice ? ` · voted ${me.choice}` : ' · not voted yet'}${this.identity?.verified ? '' : ' · connect (not paste) to vote'}`,
      me.memo ? el('span', {}, ' · ', el('a', { href: `https://solscan.io/tx/${me.memo}`, target: '_blank', rel: 'noopener', textContent: 'your vote on-chain ↗' })) : me.choice ? ' · writing it on-chain…' : '');
  }

  async connectThenVote(choice) {
    await this.identity.connect();
    if (this.identity.verified) { await this.refresh(); if (this.state.me?.eligible) this.vote(choice); }
  }

  /**
   * the wallet that will sign the vote. after a page reload the sign-in is remembered but the live link
   * to the wallet app isn't, so reconnect (usually silent) and make sure it's still the same account.
   */
  async signer() {
    let p = this.identity?.provider?.();
    if (p?.signMessage && p.publicKey && p.publicKey.toString() === this.identity.wallet) return p;
    const { chooseWallet } = await import('./wallets.js');
    p = await chooseWallet();
    if (!p) return null;
    const r = await p.connect();
    const w = String((r?.publicKey || p.publicKey) ?? '');
    if (w !== this.identity.wallet) {
      this.ui.toast(`your wallet is on ${short(w)}, but you're signed in as ${short(this.identity.wallet)}. switch accounts in your wallet, or hit disconnect and connect again.`);
      return null;
    }
    return p;
  }

  async vote(choice, retried = false) {
    try {
      const round = this.state?.round;
      if (!round) return;
      if (!this.identity?.verified) { await this.connectThenVote(choice); return; }
      const p = await this.signer();
      if (!p?.signMessage) { if (p) this.ui.toast('this wallet can\'t sign messages. phantom, solflare, jupiter or backpack all work.'); return; }
      // the vote message the wallet signs; the signature goes on-chain with the vote
      const message = `pode council round ${round.n} (${round.id}): I vote ${choice}. wallet ${this.identity.wallet}`;
      this.ui.toast('sign the vote in your wallet (free, nothing is sent)');
      const { signText } = await import('./wallets.js');
      const { signature, signed } = await signText(p, message);
      const r = await api('/api/gov', { method: 'POST', headers: { 'content-type': 'application/json', 'x-pode-session': this.brain.session || '' }, body: JSON.stringify({ step: 'vote', choice, signature, signed }) });
      if (!r.ok) { this.ui.toast(r.reason || 'vote didn\'t count'); return; }
      this.agent?.onVote?.(r);
      await this.refresh();
    } catch (e) {
      const m = String(e?.message || e);
      if (e.needsConnect && !retried) {
        // the server didn't recognise the sign-in (expired or missing): sign in again, then try the vote once more
        this.ui.toast('your sign-in expired. sign in again and pode will retry the vote.');
        await this.identity.connect();
        if (this.identity.verified) return this.vote(choice, true);
        return;
      }
      this.ui.toast(/reject|denied|cancel|declined/i.test(m) ? 'vote not signed. nothing counted.' : m);
    }
  }
}
