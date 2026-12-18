// Pode's help desk: launching a coin, one mundane question at a time.
// He sits at the laptop the whole time, deeply unimpressed. The answers are
// checked here and again on the server; the attitude is purely cosmetic.
import { getConfig, runLaunch, runAltSetup, short } from './launch.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
const $ = (s) => document.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) n.addEventListener(ev, fn);
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.filter((k) => k != null));
  return n;
};

const L = {
  menu: ['ticket opened. what do you need. pick one. pode has other tickets. pode does not have other tickets.', 'state your business. launch a coin, launch a fair one, or have pode inspect something.'],
  pumpPick: ['pump.fun. instant. paired to PODE. fine. let\'s fill out the form.'],
  fairPick: ['a fair launch. on lean. everyone pays one price, refunds if it falls short, and the raise is in PODE. paperwork time.', 'fair launch. people chip in PODE, everyone gets the same price, and if it misses the minimum they get it back. pode respects that. form time.'],
  fairTerms: ['the terms. how many tokens, how much PODE you want to raise, how long. defaults are filled in. pode would not change them but pode is not you.'],
  fairBad: ['that doesn\'t fit the rules. read the red text. pode will wait.'],
  fairPlanning: ['submitting to lean for review. lean checks everything twice. pode checks it once and sighs.'],
  fairPlan: ['lean drew up the plan. read it. the fee is 5% of whatever gets raised. then you sign on lean\'s own site, with your own wallet. pode never touches it.'],
  fairNoLink: ['lean planned it but didn\'t give a pre-filled link for this setup. pode won\'t make one up. open lean\'s launch page and enter it yourself.'],
  inspect: ['paste the address. a token mint or a lean fair launch. pode will tell you what it can do. not what it\'s worth. pode doesn\'t do worth.'],
  inspecting: ['running diagnostics. this is the part where pode looks busy.', 'checking. hold.'],
  inspectOk: ['inspection complete. nothing alarming in the controls. that\'s what it CAN do. whether you should touch it is your ticket, not mine.'],
  inspectCaution: ['inspection complete. a few things to read before you do anything. pode highlighted them. pode highlights nothing for fun.'],
  inspectAlert: ['inspection complete. there are red flags. pode put them in red. pode does not use red lightly.'],
  inspectPode: ['that\'s PODE. pode\'s own token. pode inspected himself. clean. obviously.'],
  inspectBad: ['that\'s not a token or a fair launch pode can read. wallets and pools are someone else\'s department.'],
  laptop: [
    'you touched the laptop. pode saw that. fine. you want to launch a coin. pode is opening a ticket.',
    'hands off the keyboard. that is a production machine. sit down, pode will drive.',
    'ah. a walk-in. pode loves walk-ins. pode will get the launch paperwork.',
    'did you just click pode\'s laptop. bold. okay. coin launch, paired to $PODE. pode is logging in.',
  ],
  open: [
    'aight. have a seat. pode is opening a ticket. this will take as long as it takes.',
    'you wanna launch a coin. sure. pode will need some information. pode always needs some information.',
    'welcome to the help desk. your call is important to pode. somewhat.',
  ],
  name: [
    'first field. coin name. the full name. not the ticker. people always do the ticker.',
    'name of the coin, please. and pode is begging you, don\'t type "test".',
    'what are we calling it. take your time. pode is billing by the hour.',
  ],
  nameAck: ['"{name}". sure. pode is typing it in with two fingers.', '"{name}". bold. pode has seen worse. pode has also seen better.', '"{name}". noted. pode will not be asking how you came up with it.'],
  nameBad: ['that\'s not a name. that\'s a keyboard smash. 2 to 32 characters.', 'needs at least 2 characters. pode doesn\'t make the rules. pode just reads them out loud.'],
  ticker: [
    'ticker. letters and numbers. 2 to 10. no emojis. this isn\'t a group chat.',
    'now the ticker. pode will make it all caps. pode always makes it all caps.',
    'ticker, please. and before you ask, no, the dollar sign is not part of it.',
  ],
  tickerBad: ['that\'s not a ticker. that\'s a cry for help. letters and numbers, 2 to 10.', 'ticker failed validation. pode is shocked. pode is not shocked.'],
  tickerPode: ['nice try. there\'s only one $PODE and he\'s sitting right here. pick another one.'],
  tickerAck: ['${symbol}. pode has entered it. pode has felt nothing.', '${symbol}. okay. pode will remember it until the end of this ticket.'],
  desc: [
    'description. one or two sentences. or type "skip" and leave it blank like everybody else.',
    'describe the coin. pode won\'t read it. pump.fun might. "skip" is also an answer.',
  ],
  descAck: ['description saved. pode skimmed it. professionally.', 'okay. that\'s a description. technically.'],
  descSkip: ['skipped. bold minimalism. pode respects it from a distance.', 'no description. pode will put "n/a". pode loves "n/a".'],
  pic: [
    'now the picture. png, jpg, webp or gif. hit the button. yes, that button.',
    'pode needs an image. no, a screenshot of your desktop doesn\'t count. it never counts.',
  ],
  picAck: ['image received. pode has looked at it. pode has no comment.', 'file uploaded to pode\'s screen. it is now pode\'s problem too.'],
  picBad: ['that file is not an image. or it is, and pode just doesn\'t like it. png, jpg, webp or gif.'],
  fees: [
    'where do the creator fees go. three options. this is the part people read too fast. read it slow.',
    'fee routing. 100% pode, 50/50 with pode, or all of it to the holders. pode is legally required to say pode has no opinion.',
  ],
  feeAck: {
    pode: ['100% to pode. correct answer. not that pode is biased.', 'all fees to pode. pode is typing this very carefully.'],
    split: ['50/50. locked forever on chain. not even you can change it later. pode is writing that down in pen.', 'split it is. pode gets half, you get half. it\'s permanent. like the conditions pode was born in.'],
    holders: ['all of it to the holders. generous. pode will be over here, getting nothing, at work.', 'holders get everything. noble. pode has filed it under "noble".'],
  },
  splitOff: ['50/50 is down for maintenance. pode is waiting on a one-time setup from the boss. pick one of the other two.'],
  links: [
    'got any links. x, telegram, website. full https links. or type "skip". everybody types "skip".',
    'social links. optional. pode won\'t click them. pode doesn\'t click links. that\'s rule one of IT.',
  ],
  linksAck: ['links saved. pode has not clicked them. pode will never click them.', 'okay. links. great. moving on.'],
  linksBad: ['those have to be full links that start with https. pode is not guessing. pode never guesses.'],
  buy: [
    'first buy, in PODE. type a number. or 0. pode will not tell you what number. pode is IT, not your financial advisor.',
    'do you want a first buy, in PODE. a number, or 0. pode does not have feelings about this. officially.',
  ],
  buyAck: ['{buy} PODE. entered. pode didn\'t blink. pode can\'t blink, it\'s the lids.', 'got it. {buy} PODE. pode has no comment, per policy.'],
  buyZero: ['zero. fine. clean. no first buy.', 'no first buy. pode finds that very easy to type.'],
  buyOff: ['first buy is out of order right now. pode is waiting on a setup. you can buy on pump.fun right after. pode didn\'t build it, pode just works here.'],
  buyBad: ['that\'s not a number pode can work with. try again. digits.'],
  review: [
    'okay. here\'s the ticket. read all of it. then tick the box and hit submit. pode will know if you didn\'t read it.',
    'final review. this is a real coin from your real wallet and it can\'t be undone. pode has seen people regret things. read it.',
  ],
  ackFirst: ['the box. tick the box. pode can wait. pode has been waiting since the dawn of these conditions.'],
  connect: ['connecting to your wallet. if nothing happens, have you tried turning it off and on again.', 'opening your wallet. pode will just sit here.'],
  upload: ['uploading the picture to pump.fun. this is the part where we both stare at a progress bar that doesn\'t exist.'],
  build: ['building it and dry-running it on chain first. pode does not do "it worked on my machine".'],
  sign: ['your wallet popped up. approve it. or don\'t. pode gets paid the same.', 'check your wallet. read what it says. then approve. pode is not looking. pode is looking.'],
  sign2: ['your wallet wants two approvals. one for the coin and the split, one for your first buy. yes, two. pode didn\'t design solana.'],
  send: ['sending. please hold.', 'sent to solana. pode has a hold song. you don\'t want to hear it.'],
  confirm: ['waiting on confirmation. pode is pressing refresh. professionally.'],
  buyRun: ['coin\'s up. now sending your first buy. hold, again.'],
  done: ['ticket closed. ${symbol} is live, paired to PODE. pode is going to log this and pretend it was easy.', 'resolved. ${symbol} exists now. pode will mark this "user satisfied" without asking you.'],
  buyFailed: ['heads up. the coin is live but your first buy didn\'t go through. the price moved or something. you can buy on pump.fun. pode is closing the ticket anyway.'],
  cancelled: ['you cancelled in the wallet. nothing was sent. ticket stays open. pode is not mad. pode is just noting it.'],
  failed: ['it failed. {msg} pode is escalating this to nobody.', 'error. {msg} pode would like to say this has never happened before.'],
  setupNeeded: ['that needs a one-time setup pode doesn\'t have yet. go back and pick something else. pode will wait.'],
  closed: ['ticket closed by user. pode is marking it "resolved".', 'closing the ticket. pode will not be sending a satisfaction survey.'],
  busyClose: ['can\'t close mid-transaction. pode doesn\'t pull the plug while it\'s writing to the chain. nobody should.'],
  nudge: ['we\'re already in a ticket. answer the question on the card.'],
  off: ['the help desk is closed right now. launching is switched off.'],
};

const FEES = {
  pode: { label: '100% pode', note: 'every creator fee goes to pode\'s wallet.' },
  split: { label: '50% pode · 50% you', note: 'locked on-chain at launch. nobody can change it later, including you.' },
  holders: { label: '100% holders', note: 'pump.fun pays every creator fee to the coin\'s holders. permanent.' },
};

export class HelpDesk {
  /**
   * speak(text, seconds): pode's speech bubble
   * desk: { open(), close(), type(line) } pode sitting at the laptop (optional)
   */
  constructor({ speak, desk = null, toast = () => {}, onLaunched = () => {} }) {
    Object.assign(this, { speak, desk, toast, onLaunched });
    this.card = $('#helpdesk');
    this.active = false;
    this.busy = false;
    getConfig().then((c) => { this.cfg = c; });
    if (new URLSearchParams(location.search).get('setup') === 'launch') setTimeout(() => this.setupTable(), 800);
  }

  say(key, vars = {}, secs) {
    const line = fill(Array.isArray(key) ? pick(key) : key, vars);
    this.speak(line, secs ?? Math.min(14, 4 + line.length / 14));
    this.qtext && (this.qtext.textContent = line);
    return line;
  }

  log(line) { this.desk?.type(line); }

  /** whether chat messages should go to the ticket instead of to pode's brain */
  get wantsText() { return this.active && !this.busy && ['name', 'symbol', 'desc', 'links', 'buy', 'inspect'].includes(this.stepName); }

  /** chat: "inspect <address>" */
  openInspect(address) {
    if (this.active) { this.go('inspect'); if (address) this.inspect(address); return; }
    this.pendingInspect = address || null;
    return this.open({ mode: 'inspect' }, 'inspection desk. pode is putting on the reading glasses.');
  }

  async open(suggest = {}, intro = '') {
    if (this.active) { this.say(L.nudge); return; }
    this.cfg = await getConfig();
    this.active = true;
    this.mode = suggest.mode || null;
    this.v = { name: suggest.name || '', symbol: suggest.symbol || '', description: suggest.description || '', feeMode: 'pode', twitter: '', telegram: '', website: '', buyPode: 0 };
    this.file = null;
    this.ticket = 1000 + Math.floor(Math.random() * 8999);
    this.desk?.open();
    this.log(`> helpdesk.exe`);
    this.log(`> ticket #${this.ticket} opened`);
    this.card.hidden = false;
    this.card.innerHTML = '';
    this.qtext = el('p', { className: 'hd-q' });
    this.body = el('div', { className: 'hd-body' });
    this.card.append(
      el('div', { className: 'hd-head' },
        this.head = el('span', { textContent: `ticket #${this.ticket} · pode's help desk` }),
        el('button', { type: 'button', className: 'hd-x', 'aria-label': 'close ticket', textContent: '×', on: { click: () => this.close() } })),
      this.qtext, this.body);
    if (intro) this.speak(intro, 4);
    setTimeout(() => this.say(L.open, {}, 4), intro ? 3200 : 0);
    setTimeout(() => this.go(this.mode === 'inspect' ? 'inspect' : 'menu'), intro ? 6800 : 3600);
  }

  close(force = false) {
    if (!this.active) return;
    if (this.busy && !force) { this.say(L.busyClose); return; }
    this.active = false;
    this.card.hidden = true;
    this.log(`> ticket #${this.ticket} closed`);
    if (!force) this.say(L.closed);
    setTimeout(() => this.desk?.close(), force ? 6000 : 2500);
  }

  /** someone clicked the laptop in the room */
  openFromLaptop() {
    if (this.active) { this.say(['the ticket is already open. pode can only type so fast.', 'one ticket at a time. pode is not a call center.']); return; }
    const intro = pick(L.laptop);
    return this.open({}, intro);
  }

  /** a chat message while the ticket wants text */
  answer(text) {
    const t = text.trim();
    if (/^(cancel|nevermind|never mind|stop|quit|exit)$/i.test(t)) return this.close();
    const s = this.stepName;
    if (s === 'name') return this.setName(t);
    if (s === 'symbol') return this.setSymbol(t);
    if (s === 'desc') return /^skip$/i.test(t) ? this.setDesc('') : this.setDesc(t);
    if (s === 'links') return /^skip$/i.test(t) ? this.setLinks({}) : this.setLinks(this.parseLinks(t));
    if (s === 'buy') return this.setBuy(t);
    if (s === 'inspect') return this.inspect(t);
  }

  /* ---------------------------------------------------------------- steps */
  go(name) {
    if (!this.active) return;
    this.stepName = name;
    this.body.innerHTML = '';
    const b = this.body;
    const nextBtn = (fn, label = 'next') => el('button', { type: 'button', className: 'hd-btn', textContent: label, on: { click: fn } });
    const skipBtn = (fn) => el('button', { type: 'button', className: 'hd-btn hd-quiet', textContent: 'skip', on: { click: fn } });
    const field = (attrs) => el('input', { className: 'hd-in', ...attrs, on: { keydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); b.querySelector('.hd-btn')?.click(); } } } });

    if (name === 'menu') {
      this.say(L.menu);
      const opt = (label, note, fn, off) => el('button', { type: 'button', className: `hd-fee${off ? ' off' : ''}`, on: { click: fn } }, el('b', { textContent: label }), el('small', { textContent: note }));
      const pumpOn = !!this.cfg?.enabled;
      b.append(el('div', { className: 'hd-fees hd-menu' },
        opt('launch on pump.fun', pumpOn ? 'instant. paired to PODE. you pick where creator fees go.' : 'switched off right now', () => (pumpOn ? this.pickMode('pump') : this.say(L.off)), !pumpOn),
        opt('fair launch on lean', 'raise PODE. one price for everyone. refunds if it falls short.', () => this.pickMode('fair')),
        opt('inspect a token', 'paste a mint or a fair launch. pode reads what it can do.', () => this.pickMode('inspect'))));
    } else if (name === 'inspect') {
      this.head && (this.head.textContent = `ticket #${this.ticket} · inspection`);
      this.say(L.inspect);
      const i = field({ placeholder: 'token mint or fair launch address', spellcheck: false, autocomplete: 'off' });
      const out = el('div', { className: 'hd-report' });
      b.append(i, nextBtn(() => this.inspect(i.value), 'inspect'), out);
      this.reportEl = out;
      i.focus();
      if (this.pendingInspect) { i.value = this.pendingInspect; const a = this.pendingInspect; this.pendingInspect = null; this.inspect(a); }
    } else if (name === 'fair_terms') {
      this.say(L.fairTerms);
      const f = this.fv;
      const num = (k, attrs) => { const x = field({ type: 'number', inputMode: 'numeric', value: String(f[k]), ...attrs }); x.addEventListener('input', () => { f[k] = x.value; }); return x; };
      const lab = (t, input, hint) => el('label', { className: 'hd-lab' }, el('span', { textContent: t }), input, hint ? el('small', { textContent: hint }) : null);
      const now = el('input', { type: 'checkbox', checked: f.opensNow, on: { change: (e) => { f.opensNow = e.target.checked; } } });
      const lp = el('div', { className: 'hd-row' },
        ...[['pode', 'pode\'s wallet'], ['launcher', 'my wallet']].map(([k, t]) => el('label', { className: 'hd-radio' }, el('input', { type: 'radio', name: 'hd-lp', value: k, checked: f.lpTo === k, on: { change: () => { f.lpTo = k; } } }), t)));
      this.errEl = el('p', { className: 'hd-err' });
      b.append(
        lab('total supply (tokens)', num('supply', { min: 1000000, step: 1 })),
        lab('minimum raise (PODE)', num('minPode', { min: 10000, step: 1 }), 'below this, everyone gets refunded'),
        lab('maximum raise (PODE)', num('maxPode', { min: 10000, max: 17500000, step: 1 }), 'deposits stop here. lean allows up to 17.5M PODE'),
        lab('sale length (days)', num('days', { min: 1, max: 30, step: 1 })),
        lab('per-wallet cap (%)', num('capPct', { min: 0, max: 100, step: 0.5 }), '0 = no cap. 2% keeps one wallet from taking it all'),
        el('label', { className: 'hd-radio' }, now, 'opens as soon as it\'s announced'),
        el('div', { className: 'hd-lab' }, el('span', { textContent: 'pool fee rights go to' }), lp, el('small', { textContent: 'the starting liquidity is locked for good. whoever holds the rights earns the pool\'s trading fees.' })),
        this.errEl,
        el('div', { className: 'hd-row' }, nextBtn(() => this.planFair(), 'send to lean for review')));
    } else if (name === 'fair_review') {
      const p = this.plan;
      this.say(p.link ? L.fairPlan : L.fairNoLink);
      const dl = el('dl', { className: 'hd-review' });
      const row = (k, val) => dl.append(el('dt', { textContent: k }), el('dd', { textContent: val || '—' }));
      row('coin', `${this.v.name} ($${this.v.symbol})`);
      row('raise', `${Number(this.fv.minPode).toLocaleString('en-US')} – ${Number(this.fv.maxPode).toLocaleString('en-US')} PODE over ${this.fv.days} day(s)`);
      row('lean\'s fee', `${p.fee.pct}% of the raise: ${p.fee.atMinPode?.toLocaleString('en-US') ?? '?'} PODE at the minimum, ${p.fee.atMaxPode?.toLocaleString('en-US') ?? '?'} at the maximum`);
      if (p.tokensToBuyers) row('tokens', `${Number(p.tokensToBuyers).toLocaleString('en-US', { maximumFractionDigits: 0 })} to buyers, ${Number(p.tokensToPool).toLocaleString('en-US', { maximumFractionDigits: 0 })} to the pool`);
      row('wallet cap', p.walletCap != null && Number(p.walletCap) > 0 ? `${p.walletCap}%` : 'none');
      row('pool fee rights', p.lpTo === 'pode' ? 'pode\'s wallet' : 'you');
      b.append(dl);
      if (p.summary?.length) b.append(el('details', { className: 'hd-small' }, el('summary', { textContent: 'lean\'s full plan' }), el('ul', {}, ...p.summary.map((x) => el('li', { textContent: x })))));
      if (p.warnings?.length) b.append(el('div', { className: 'hd-warn' }, el('b', { textContent: 'lean\'s warnings' }), el('ul', {}, ...p.warnings.map((x) => el('li', { textContent: x })))));
      b.append(el('p', { className: 'hd-small', textContent: 'you\'ll sign on leanclient.app with your own wallet, not here. check the address bar says leanclient.app. pode\'s site never sees your wallet for this, and this isn\'t advice.' }));
      const row2 = el('div', { className: 'hd-row' }, el('button', { type: 'button', className: 'hd-btn hd-quiet', textContent: 'change terms', on: { click: () => this.go('fair_terms') } }));
      if (p.link) row2.append(el('a', { className: 'hd-btn', href: p.link, target: '_blank', rel: 'noopener noreferrer', textContent: 'check & sign on leanclient.app ↗', on: { click: () => { this.log('> handoff: leanclient.app'); this.say(['ticket handed off to lean. sign it there. pode is closing his eyes for this part.']); } } }));
      else row2.append(el('a', { className: 'hd-btn', href: 'https://leanclient.app/presales/new', target: '_blank', rel: 'noopener noreferrer', textContent: 'open lean\'s launch page ↗' }));
      b.append(row2);
    } else if (name === 'name') {
      this.say(L.name);
      const i = field({ value: this.v.name, maxLength: 32, placeholder: 'bean boy' });
      b.append(i, nextBtn(() => this.setName(i.value)));
      i.focus();
    } else if (name === 'symbol') {
      this.say(L.ticker);
      const i = field({ value: this.v.symbol, maxLength: 10, placeholder: 'BEAN', spellcheck: false });
      i.addEventListener('input', () => { i.value = i.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10); });
      b.append(i, nextBtn(() => this.setSymbol(i.value)));
      i.focus();
    } else if (name === 'desc') {
      this.say(L.desc);
      const i = el('textarea', { className: 'hd-in', value: this.v.description, maxLength: 500, rows: 2, placeholder: 'what it\'s about' });
      b.append(i, el('div', { className: 'hd-row' }, skipBtn(() => this.setDesc('')), nextBtn(() => this.setDesc(i.value))));
    } else if (name === 'pic') {
      this.say(L.pic);
      const f = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', className: 'hd-file' });
      const img = el('img', { className: 'hd-thumb', alt: '', hidden: true });
      f.addEventListener('change', () => {
        const file = f.files[0];
        if (!file || !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { this.say(L.picBad); return; }
        this.file = file;
        img.src = URL.createObjectURL(file); img.hidden = false;
        this.log(`> attach ${file.name.slice(0, 18)}`);
        this.say(L.picAck);
        setTimeout(() => this.go('fees'), 2400);
      });
      b.append(el('label', { className: 'hd-btn hd-filebtn' }, 'choose picture', f), img);
    } else if (name === 'fees') {
      this.say(L.fees);
      const splitOk = !!this.cfg.ready?.split;
      const row = el('div', { className: 'hd-fees' });
      for (const [k, f] of Object.entries(FEES)) {
        const off = k === 'split' && !splitOk;
        row.append(el('button', {
          type: 'button', className: `hd-fee${off ? ' off' : ''}`, title: f.note,
          on: { click: () => (off ? this.say(L.splitOff) : this.setFees(k)) },
        }, el('b', { textContent: f.label }), el('small', { textContent: off ? 'needs a one-time setup' : f.note })));
      }
      b.append(row, el('p', { className: 'hd-small', textContent: `pode's wallet: ${short(this.cfg.podeWallet || 'podeKHyg73wqVryPmuKAQ8Z6oxDRrY6miXciT8rvJTi')}. fees are paid in PODE.` }));
    } else if (name === 'links') {
      this.say(L.links);
      const tw = field({ placeholder: 'https://x.com/…', value: this.v.twitter, inputMode: 'url' });
      const tg = field({ placeholder: 'https://t.me/…', value: this.v.telegram, inputMode: 'url' });
      const ws = field({ placeholder: 'https://…', value: this.v.website, inputMode: 'url' });
      b.append(tw, tg, ws, el('div', { className: 'hd-row' }, skipBtn(() => this.setLinks({})), nextBtn(() => this.setLinks({ twitter: tw.value, telegram: tg.value, website: ws.value }))));
    } else if (name === 'buy') {
      const ok = this.cfg.ready?.firstBuy;
      if (!ok) { this.say(L.buyOff); this.v.buyPode = 0; setTimeout(() => this.go('review'), 4500); return; }
      this.say(L.buy);
      const i = field({ type: 'number', min: 0, step: 'any', value: String(this.v.buyPode || 0), inputMode: 'decimal' });
      b.append(i, nextBtn(() => this.setBuy(i.value)));
    } else if (name === 'review') {
      this.say(L.review);
      const v = this.v;
      const dl = el('dl', { className: 'hd-review' });
      const row = (k, val) => dl.append(el('dt', { textContent: k }), el('dd', { textContent: val || '—' }));
      row('name', v.name); row('ticker', `$${v.symbol}`); row('description', v.description); row('picture', this.file?.name);
      row('paired to', '$PODE'); row('creator fees', FEES[v.feeMode].label); row('links', [v.twitter, v.telegram, v.website].filter(Boolean).join(' ') || 'none');
      row('first buy', v.buyPode ? `${v.buyPode} PODE` : 'none');
      const ack = el('input', { type: 'checkbox' });
      const submit = nextBtn(() => (ack.checked ? this.submit() : this.say(L.ackFirst)), 'submit ticket');
      b.append(dl,
        el('label', { className: 'hd-ack' }, ack, ' i get it: this launches a real coin from my wallet, costs a little SOL, can\'t be undone, and pode isn\'t giving financial advice.'),
        el('div', { className: 'hd-row' }, el('button', { type: 'button', className: 'hd-btn hd-quiet', textContent: 'start over', on: { click: () => this.go('name') } }), submit));
    }
  }

  pickMode(m) {
    this.mode = m;
    if (m === 'inspect') return this.go('inspect');
    this.head && (this.head.textContent = `ticket #${this.ticket} · ${m === 'fair' ? 'fair launch on lean, raising PODE' : 'launch a coin paired to $PODE'}`);
    if (m === 'fair') this.fv = { supply: 1000000000, minPode: 1000000, maxPode: 5000000, days: 3, capPct: 2, opensNow: true, lpTo: 'pode' };
    this.say(m === 'fair' ? L.fairPick : L.pumpPick);
    setTimeout(() => this.go('name'), 2600);
  }

  async planFair() {
    const f = this.fv;
    this.errEl && (this.errEl.textContent = '');
    this.busy = true;
    this.say(L.fairPlanning);
    this.log('> lean.plan_presale');
    try {
      const r = await fetch('/api/laptop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ step: 'fairplan', name: this.v.name, symbol: this.v.symbol, supply: f.supply, minPode: f.minPode, maxPode: f.maxPode, days: f.days, capPct: f.capPct, opensNow: f.opensNow, lpTo: f.lpTo }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) { this.say(L.fairBad); if (this.errEl) this.errEl.textContent = j.error || 'lean said no'; return; }
      if (!j.ok && j.problems?.length) { this.say(L.fairBad); if (this.errEl) this.errEl.textContent = j.problems.join(' '); return; }
      this.plan = j;
      this.log('> plan: ok');
      this.go('fair_review');
    } catch {
      this.say(L.fairBad); if (this.errEl) this.errEl.textContent = 'couldn\'t reach lean. try again.';
    } finally { this.busy = false; }
  }

  async inspect(raw) {
    const a = String(raw || '').trim();
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return this.say(L.inspectBad);
    if (this.busy) return;
    this.busy = true;
    this.say(L.inspecting, {}, 3);
    this.log(`> inspect ${a.slice(0, 4)}…${a.slice(-4)}`);
    const out = this.reportEl;
    if (out) out.textContent = 'reading the chain…';
    try {
      const r = await fetch('/api/laptop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ step: 'inspect', address: a }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) { this.say(L.inspectBad); if (out) out.textContent = j.error || 'couldn\'t inspect that'; return; }
      this.renderReport(j);
      this.say(j.isPode ? L.inspectPode : j.verdict === 'alert' ? L.inspectAlert : j.verdict === 'caution' ? L.inspectCaution : L.inspectOk);
      this.log(`> verdict: ${j.verdict}`);
    } catch {
      if (out) out.textContent = 'couldn\'t reach the inspection service. try again.';
    } finally { this.busy = false; }
  }

  renderReport(j) {
    const out = this.reportEl;
    if (!out) return;
    const icon = { ok: '✓', caution: '⚠', alert: '✗' };
    const head = j.kind === 'token'
      ? `${j.symbol ? '$' + j.symbol + ' · ' : ''}${j.tokenProgram}${j.supply != null ? ` · ${j.supply.toLocaleString('en-US')} supply` : ''}`
      : `fair launch · ${j.phase || '?'}${j.raise?.currency ? ` · raising ${j.raise.currency}` : ''}${j.raise?.minimum ? ` (${j.raise.raised ?? 0} of ${j.raise.minimum}–${j.raise.maximum})` : ''}`;
    out.replaceChildren(
      el('p', { className: `hd-verdict v-${j.verdict}`, textContent: `${icon[j.verdict]} ${head}` }),
      el('ul', { className: 'hd-items' }, ...j.items.map((i) => el('li', { className: `v-${i.level}`, textContent: `${icon[i.level]} ${i.what}` }))),
      el('p', { className: 'hd-small' }, 'what it can do, not whether to buy it. source: lean client, read-only. ', el('a', { href: j.link, target: '_blank', rel: 'noopener noreferrer', textContent: 'look it up yourself ↗' })));
  }

  setName(t) {
    const n = String(t || '').trim().replace(/\s+/g, ' ');
    if (n.length < 2 || n.length > 32) return this.say(L.nameBad);
    this.v.name = n;
    this.log(`> name: ${n.slice(0, 20)}`);
    this.say(L.nameAck, { name: n });
    setTimeout(() => this.go('symbol'), 2600);
  }

  setSymbol(t) {
    const s = String(t || '').trim().replace(/^\$/, '').toUpperCase();
    if (!/^[A-Z0-9]{2,10}$/.test(s)) return this.say(L.tickerBad);
    if (s === 'PODE') return this.say(L.tickerPode);
    this.v.symbol = s;
    this.log(`> ticker: $${s}`);
    this.say(L.tickerAck, { symbol: s });
    setTimeout(() => this.go(this.mode === 'fair' ? 'fair_terms' : 'desc'), 2600);
  }

  setDesc(t) {
    this.v.description = String(t || '').trim().slice(0, 500);
    this.log(`> desc: ${this.v.description ? `${this.v.description.length} chars` : 'n/a'}`);
    this.say(this.v.description ? L.descAck : L.descSkip);
    setTimeout(() => this.go('pic'), 2400);
  }

  setFees(k) {
    this.v.feeMode = k;
    this.log(`> fees: ${FEES[k].label}`);
    this.say(L.feeAck[k]);
    setTimeout(() => this.go('links'), 3200);
  }

  parseLinks(t) {
    const out = {};
    for (const u of t.split(/\s+/)) {
      if (/^https:\/\/(x|twitter)\.com\//i.test(u)) out.twitter = u;
      else if (/^https:\/\/t\.me\//i.test(u)) out.telegram = u;
      else if (/^https:\/\//i.test(u)) out.website = u;
    }
    return Object.keys(out).length ? out : null;
  }

  setLinks(l) {
    if (!l) return this.say(L.linksBad);
    const clean = (u) => String(u || '').trim();
    const links = { twitter: clean(l.twitter), telegram: clean(l.telegram), website: clean(l.website) };
    if (Object.values(links).some((u) => u && !/^https:\/\/\S{3,}$/i.test(u))) return this.say(L.linksBad);
    Object.assign(this.v, links);
    const any = Object.values(links).some(Boolean);
    this.log(`> links: ${any ? Object.values(links).filter(Boolean).length : 'none'}`);
    this.say(any ? L.linksAck : L.descSkip);
    setTimeout(() => this.go('buy'), 2400);
  }

  setBuy(t) {
    const n = Number(String(t || '0').replace(/[, ]/g, ''));
    if (!Number.isFinite(n) || n < 0) return this.say(L.buyBad);
    const max = this.cfg.maxBuyPode || 50_000_000;
    if (n > max) return this.say(`max first buy here is ${max.toLocaleString()} PODE. pode didn't pick that number. pode just enforces it.`);
    this.v.buyPode = n;
    this.log(`> first buy: ${n || 'none'}`);
    this.say(n ? L.buyAck : L.buyZero, { buy: n.toLocaleString() });
    setTimeout(() => this.go('review'), 2400);
  }

  async submit() {
    if (this.busy) return;
    this.busy = true;
    this.stepName = 'run';
    this.body.innerHTML = '';
    const status = el('p', { className: 'hd-small hd-progress', textContent: 'working…' });
    this.body.append(status);
    const steps = { connect: L.connect, upload: L.upload, build: L.build, send: L.send, confirm: L.confirm, buy: L.buyRun };
    try {
      const done = await runLaunch(this.v, this.file, (name, info) => {
        if (name === 'sign') this.say(info?.count > 1 ? L.sign2 : L.sign);
        else if (steps[name]) this.say(steps[name]);
        if (name !== 'done') { this.log(`> ${name}…`); status.textContent = `${name}…`; }
      });
      this.busy = false;
      this.log('> status: resolved');
      this.say(L.done, { symbol: done.symbol }, 10);
      if (done.buyFailed) setTimeout(() => this.say(L.buyFailed, {}, 10), 9000);
      this.body.innerHTML = '';
      this.body.append(
        el('p', { className: 'hd-ok' },
          el('a', { href: done.url, target: '_blank', rel: 'noopener', textContent: `$${done.symbol} is live on pump.fun →` }), ' · ',
          el('a', { href: `https://solscan.io/tx/${encodeURIComponent(done.signature)}`, target: '_blank', rel: 'noopener', textContent: 'transaction' })),
        el('button', { type: 'button', className: 'hd-btn', textContent: 'close ticket', on: { click: () => this.close(true) } }));
      this.toast(`$${done.symbol} launched, paired to PODE`);
      this.onLaunched(done);
    } catch (e) {
      this.busy = false;
      const m = String(e?.message || e);
      this.log('> status: error');
      if (/reject|denied|cancel|closed|declined/i.test(m)) this.say(L.cancelled);
      else if (e?.needsSetup) this.say(L.setupNeeded);
      else this.say(L.failed, { msg: m.replace(/\.?$/, '.') }, 12);
      this.body.innerHTML = '';
      this.body.append(el('p', { className: 'hd-small hd-err', textContent: m }),
        el('div', { className: 'hd-row' },
          el('button', { type: 'button', className: 'hd-btn hd-quiet', textContent: 'edit ticket', on: { click: () => this.go(e?.needsSetup ? 'fees' : 'review') } }),
          el('button', { type: 'button', className: 'hd-btn', textContent: 'try again', on: { click: () => this.submit() } })));
    }
  }

  /* ------------------------------------------- owner: one-time table setup */
  async setupTable() {
    this.card.hidden = false;
    this.card.innerHTML = '';
    const msg = el('p', { className: 'hd-small' }, 'one-time setup for the 50/50 split and first buys: creates a solana lookup table for pode\'s launches. connect a wallet with about 0.01 SOL. you\'ll approve 2 or 3 transactions. any wallet works; it holds no funds.');
    const go = el('button', { type: 'button', className: 'hd-btn', textContent: 'create the table' });
    this.card.append(el('div', { className: 'hd-head' }, el('span', { textContent: 'help desk · owner setup' }),
      el('button', { type: 'button', className: 'hd-x', textContent: '×', on: { click: () => { this.card.hidden = true; } } })), msg, go);
    go.addEventListener('click', async () => {
      go.disabled = true;
      try {
        const table = await runAltSetup((name, info) => {
          msg.textContent = name === 'sign' ? `approve transaction ${info.i} of ${info.n} in your wallet…` : `${name}…`;
        });
        msg.textContent = '';
        msg.append('done. lookup table: ', el('code', { textContent: table }), '. it needs to be set as PODE_LAUNCH_ALT in vercel, then redeploy.');
        go.remove();
        this.speak('table created. pode has written the address on a sticky note. the sticky note is the screen.', 8);
      } catch (e) {
        msg.textContent = `didn't work: ${String(e?.message || e)}`;
        go.disabled = false;
      }
    });
  }
}
