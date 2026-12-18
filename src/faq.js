// "how it works": a short FAQ for visitors. Numbers come from the live settings
// (/api/gov, /api/launch, /api/chain) so the page never goes stale when they change.
const $ = (s) => document.querySelector(s);
const n = (v, d = 0) => Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: d });
const big = (v) => (v >= 1e6 ? `$${n(v / 1e6, 1)}M` : v >= 1e3 ? `$${n(v / 1e3, 0)}k` : `$${n(v)}`);
const get = (u) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);

const when = (t) => new Date(t).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const left = (ms) => {
  if (ms <= 0) return 'closing now';
  const h = Math.floor(ms / 3600e3);
  const pl = (x, w) => `${x} ${w}${x === 1 ? '' : 's'}`;
  return h >= 24 ? `${pl(Math.floor(h / 24), 'day')} ${pl(h % 24, 'hour')} left` : h >= 1 ? `${pl(h, 'hour')} left` : `${pl(Math.max(1, Math.floor(ms / 60e3)), 'minute')} left`;
};

/** "is connecting my wallet safe?": what each action needs, and what a drainer looks like */
function walletSection(min) {
  return { id: 'wallet', open: true, q: 'is connecting my wallet safe? what does it do?', a: [
    'connecting means your wallet signs a short text message. that proves the wallet is yours. it is not a transaction: it costs nothing, approves nothing, and can\'t move your tokens.',
    'what each thing needs:',
    [
      'chatting with pode: nothing. connecting just lets him remember you across devices.',
      'checking or claiming an airdrop: just paste your address. no connecting, no signing.',
      `voting: connect your wallet, then sign each vote. both are free text signatures; that's how anyone can check the vote really came from a ${min}+ PODE wallet.`,
      'feeding pode a bean or launching a coin: these are real transactions that you start yourself. your wallet shows exactly what it sends before you approve.',
    ],
    'to disconnect, press "disconnect" in the bar under the chat (or click your address in the pode on solana box). you can also remove podechan.com from your wallet\'s connected sites at any time.',
    'what you\'ll see when you connect: a "sign message" request that starts with "pode\'s room wants to know it\'s you." a vote looks like "pode council round 3 (r3): I vote burn."',
    { note: 'red flags. reject anything that: asks for your secret phrase or private key (nobody here will ever ask), shows a transaction when you only meant to sign in or vote, or asks you to "approve" spending or change ownership of your tokens. and check the address bar says podechan.com.' },
  ] };
}

// a section is { q, a: [...], open? }. inside `a`: a string is a paragraph, an array is a bullet list,
// { steps: [...] } is a numbered list, { note: '...' } is a highlighted box
function sections(g, launch, chain) {
  const c = g?.config || {};
  const min = n(c.minVote || 1_000_000);
  const live = c.spendMode === 'live';
  const r = g?.round;
  const mk = g?.market || {};
  const bands = (c.sizeBands || []).map((b) => `${n(b.min / 1e6, 1)}M+ PODE = ${b.mult}x`).join(', ') || '1M+ = 1x, 5M+ = 1.5x, 20M+ = 2x';
  const tiers = (c.payTiers || []).map((t) => `market cap ${big(t.mcap)}+ → $${n(t.usd)}`);
  const short = (a) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : '');
  const out = [];

  if (g?.active) {
    // ------------------------------------------------ the short version
    out.push({ open: true, q: 'the 30-second version', a: [
      [
        `pode has a wallet full of PODE. every ${n(c.everyDays)} days, part of pode's holdings goes up for a vote. the exact amount is shown when each round opens.`,
        `if you hold at least ${min} PODE when a vote opens, you get a say. the more you hold, the more your vote counts.`,
        'you pick one of three things: airdrop it to holders, burn it, or lock it away for a while.',
        'voting needs your wallet connected (a free signature). getting an airdrop only needs your address pasted.',
        `voting is free and lasts ${n(c.voteHours)} hours. the choice with the most support wins.`,
        'everything is recorded on solana, so anyone can check it.',
      ],
    ] });

    // ------------------------------------------------ live status
    const now = [];
    if (r?.status === 'voting') {
      now.push(`round ${r.n} is open for voting. it closes ${when(r.endsAt)} (${left(r.endsAt - Date.now())}).`);
      now.push(`${n(r.budget)} PODE is up for a vote. ${n(r.holders)} wallets can vote this round.`);
      now.push(`bought PODE after this round opened? that's fine, you'll be able to vote from the next round.`);
    } else if (r) {
      now.push(`no vote is open right now. round ${r.n} closed: ${r.result?.winner ? `${r.result.winner} won` : `nothing happened (${r.result?.why || 'no result'})`}.`);
      if (g.nextOpen) now.push(`the next round opens around ${when(g.nextOpen)}. hold ${min}+ PODE by then to vote in it.`);
    } else {
      now.push(`no round has opened yet. pode opens the first one on his own. hold ${min}+ PODE so you can vote in it.`);
    }
    if (!live) now.push({ note: 'test mode: votes are real and results are recorded, but pode\'s wallet doesn\'t actually send, burn or lock anything yet. this note goes away when it\'s live.' });
    if (mk.airdropCanPay === false) {
      now.push({ note: `airdrops can't pay out yet. PODE's market cap is about ${big(mk.marketCapUsd)}, and airdrops only start at ${big(mk.firstTierMcap)}. if "airdrop" wins while it's below that, nothing is sent and the PODE stays in pode's wallet. burn and lock work at any size.` });
    }
    out.push({ open: true, q: 'right now', a: now });
    out.push(walletSection(min));

    // ------------------------------------------------ how to vote
    out.push({ open: true, q: 'how to vote, step by step', a: [
      { steps: [
        `hold at least ${min} PODE in your wallet before a round opens. pode checks every wallet the moment it opens.`,
        'click "connect wallet" in the bar under the chat box. pick your wallet (phantom, solflare, jupiter, backpack...). it asks you to sign a message: that\'s free and sends nothing.',
        'while a vote is open, a yellow "council vote open" banner sits at the top left, under "how it works". click it (or the "council" button in the "pode on solana" box).',
        'press "vote airdrop", "vote burn" or "vote lock". your wallet asks you to sign once more. still free, still sends nothing.',
        'done. you\'ll see "your vote ✓". changed your mind? press another option any time before voting closes.',
      ] },
      'on a phone: open this page inside your wallet app\'s browser (phantom, solflare or jupiter), or use the "open in" buttons when you connect.',
      '"paste wallet" only lets you look up a wallet. to vote you have to connect it, so nobody can vote with someone else\'s address.',
      'can\'t see the 3D room? voting needs it for now, so try another browser or device.',
    ] });

    // ------------------------------------------------ the choices
    out.push({ q: 'what does each council option do?', a: [
      [
        `airdrop: the PODE is shared out to holders. each holder who qualifies claims their share within ${n(c.claimDays)} days.`,
        'burn: the PODE is destroyed forever. there\'s less PODE in the world afterwards.',
        c.lockVenue === 'lean' ? `lock: the PODE goes into a time lock on Lean AMM for ${n(c.lockDays)} days. nobody can touch it until then, not even pode. (round 1 used Jupiter Lock.)` : `lock: the PODE goes into a time lock (Jupiter Lock) for ${n(c.lockDays)} days. nobody can touch it until then, not even pode. after that it goes back to pode's wallet.`,
        ...(c.lp ? ['liquidity: the PODE goes into a liquidity pool on Lean AMM, and the pool\'s trading fees go to pode. (new from round 2.)'] : []),
        ...((c.ballot || []).includes('keep') ? ['keep: nothing moves. the PODE rolls into the next round, so that one has a bigger budget.'] : []),
        ...((c.ballot || []).includes('beanback') ? ['bean back: the PODE goes back to everyone who fed pode a golden bean since the last round, split by how much each wallet fed. SOL feeds count at the PODE/SOL price.'] : []),
        ...((c.ballot || []).includes('mainpool') ? ['deepen the pool: the PODE goes into PODE\'s main trading pool with matching SOL, so trades move the price less.'] : []),
        ...((c.ballot || []).includes('drip') ? ['drip: like an airdrop, but each holder\'s share is paid out a little each day instead of all at once. nobody can cancel a drip once it starts.'] : []),
        ...((c.ballot || []).includes('bounty') ? ['bounty: pode opens a contest thread on /b/. post an entry; holders who can post vote (one vote per wallet); the top entries are paid to the wallet that posted them. prize places nobody wins roll into the next round.'] : []),
      ],
      'pode doesn\'t pick. holders do.',
    ] });

    // ------------------------------------------------ weight + winning
    out.push({ q: 'how much does my vote count?', a: [
      `your vote counts in proportion to how much PODE you held when the round opened. someone with 10M PODE counts ten times as much as someone with 1M.`,
      'that number is locked in when the round opens. moving tokens to another wallet afterwards doesn\'t give you a second vote.',
      'trading pools, vaults and pode\'s own wallet can\'t vote.',
    ] });
    out.push({ q: 'how is the winner decided?', a: [
      'the option with the most votes (counted by PODE held) wins.',
      `but at least ${n(c.quorumPct)}% of all the PODE that could vote has to actually vote. if not enough people vote, or it\'s a tie, nothing happens and the PODE stays in pode\'s wallet.`,
      'pode announces when a round opens and what won. he never tells anyone how to vote.',
    ] });

    // ------------------------------------------------ airdrop size
    out.push({ q: 'if airdrop wins, how much do I get?', a: [
      `you need ${min}+ PODE, held the whole time, for at least ${n(c.minDays)} days. your amount is worked out by code from three things:`,
      { steps: [
        `the market cap when the round opened sets a base dollar amount${tiers.length ? `: ${tiers.join(', ')}.` : '.'}`,
        `how long you've held multiplies it: 1x at ${n(c.minDays)} days, rising to ${n(c.maxMult, 1)}x at ${n(c.fullDays)} days.`,
        `how much you hold multiplies it again: ${bands}.`,
      ] },
      `it uses the lowest balance you had while holding. buying a big bag right before an airdrop doesn't count, and dropping below ${min} restarts your clock.`,
      'to check or claim: press "airdrop: check a wallet", paste your address, and press claim if it qualifies. no connecting or signing needed.',
      'tokens can only ever be sent to the wallet that qualifies. pasting someone else\'s address can only send them their own airdrop. the total can never be more than pode\'s wallet holds.',
    ] });

    // ------------------------------------------------ trust
    out.push({ q: 'how do I know the vote is fair?', a: [
      'every step is written on solana and signed by pode\'s wallet: when a round opens (with a fingerprint of every wallet\'s voting power), every single vote (with that voter\'s own signature), and the result.',
      'in the council window, "round opened ↗", "result ↗" and "your vote on-chain ↗" open those records on solscan. "full vote record ↗" lists every vote so anyone can recount it.',
      'the rules are fixed in code. pode, the AI, never decides amounts or who gets what.',
    ] });

    out.push({ q: 'are the rules actually proven?', a: [
      'yes, the core ones, in Lean 4: a language where a computer checks every step of a proof. proven:',
      [
        'no votes, or turnout below quorum, means nothing happens.',
        'a winner always has strictly more votes than every other option. a tie at the top means nothing happens.',
        'each vote counts the voter\'s snapshot weight, once, for one option. a wallet that wasn\'t in the snapshot changes nothing.',
        'a round can never put more than a quarter of pode\'s wallet up for a vote.',
        'airdrop claims, in any order and any amounts, can never pay out more than the round\'s budget.',
      ],
      'the proofs are about a model of the rules. the site\'s actual code is tested against that same model on 50,000 random cases per rule. the server, the network and the solana programs pode calls aren\'t covered by the proofs.',
      'read it or check it yourself: podechan.com/proofs/PodeCouncil.lean (and receipt.json next to it).',
    ] });

    // ------------------------------------------------ apprentice
    out.push({ q: 'what are "pode\'s practice calls"?', a: [
      'pode is in training. each round he makes his own pick from the options on the ballot, with his reasons. it doesn\'t count and changes nothing.',
      'his pick stays sealed until voting closes, so it can\'t sway anyone and he can\'t change it later. then it\'s revealed and scored. his track record is public, so you can judge whether he\'s getting good at this.',
      'he also suggests ideas for the token\'s long-term health. a person reviews every one before it shows up.',
    ] });

    // ------------------------------------------------ glossary
    out.push({ q: 'words you\'ll see', a: [
      [
        'round: one vote. a new one opens every ' + n(c.everyDays) + ' days.',
        'snapshot: the record of who held what at the moment a round opened. that\'s what decides who can vote and how much it counts.',
        'weight: how much your vote counts (the PODE you held in the snapshot).',
        `quorum: the minimum turnout (${n(c.quorumPct)}% of all voting power) for a result to count.`,
        'sign / signature: your wallet proving it\'s you. it\'s free and moves nothing. pode never asks for your secret phrase.',
        'memo: a small public note written on solana. pode uses them to record the council.',
        'solscan: a website for looking up anything on solana.',
      ],
    ] });
  }

  out.push({ q: 'who is pode?', a: [
    'pode is a pode. he was born in these conditions. he lives in this box, has moods, naps, eats the beans you drop on the floor, and answers when you talk to him. calm, stern, a little attitude.',
    'he remembers you. connect your wallet and he knows you across visits; otherwise he remembers you by this browser. say "forget me" in chat and he wipes it.',
    'don\'t touch the plant. it was also born in these conditions. it understands the light.',
  ] });

  if (chain?.dev?.wallet) out.push({ q: 'which wallet is the dev\'s?', a: [
    `the dev (GIGA_JT) works from ${chain.dev.wallet}. it's listed here so anyone can watch what it does on solscan.`,
    chain.dev.pools?.length ? `liquidity pools the dev opened from it on Lean AMM: ${chain.dev.pools.map((p) => p.pool).join(', ')}. they show in the "pode on solana" panel with what's in them.` : 'any liquidity pools the dev opens from it on Lean AMM show up in the "pode on solana" panel, with what\'s in them.',
    'it\'s separate from pode\'s own wallet. pode\'s wallet runs the council and the airdrops; the dev\'s wallet is the dev\'s.',
  ] });

  out.push({ q: 'what\'s on pode\'s laptop?', a: [
    'click the laptop (or ask pode to inspect an address) and he opens a help desk ticket with three options:',
    [
      'launch on pump.fun: an instant coin paired to PODE.',
      'fair launch on lean: a coin that raises PODE. everyone pays the same price, and if the raise misses its minimum, everyone can take their PODE back. lean (leanclient.app) runs it and takes 5% of what\'s raised. pode drafts it with you; you check and sign it on lean\'s own site with your own wallet.',
      'inspect a token: paste any token or lean fair launch address and pode reports what it can do: can someone mint more, freeze wallets, take a fee on transfers, is the liquidity locked. facts, not advice.',
    ],
    'pode reads lean\'s public tools read-only. he isn\'t affiliated with lean and doesn\'t talk about any token\'s price.',
  ] });

  if (launch?.enabled) {
    out.push({ q: 'can I launch my own coin here?', a: [
      'yes. click pode\'s laptop (or tell him you want to launch a coin). he sits at his desk and opens a help desk ticket, dry IT guy energy, and asks for a name, ticker, picture and so on, one at a time.',
      'every coin launched here is a pump.fun coin paired to PODE: it trades against PODE instead of SOL.',
      `you pick where the creator fees go: 100% to pode${launch.ready?.split ? ', 50% pode / 50% you (locked forever)' : ''}, or 100% to the coin's holders. fees are paid in PODE.`,
      'you sign from your own wallet and it costs a little SOL. pode never touches your keys, and every launch is checked before your wallet even pops up.',
    ] });
  }

  out.push({ q: 'is any of this financial advice?', a: [
    'no. pode doesn\'t talk prices or tell anyone to buy, sell, launch or vote a certain way. everything here is public: pode\'s wallet' + (chain?.pode ? ` (${short(chain.pode)})` : '') + ' and every burn, lock and airdrop can be checked on solscan.',
    'never share your secret phrase or private key with anyone, including here. connecting and voting only ever ask for a free signature.',
  ] });
  return out;
}

export class Faq {
  constructor() {
    this.el = $('#faq');
    this.body = $('#faq-body');
    for (const b of document.querySelectorAll('#btn-faq, .faq-open')) b.addEventListener('click', () => this.open());
    window.podeFaq = this; // so other buttons can open a specific section
    $('#faq-close').addEventListener('click', () => this.close());
    this.el.addEventListener('click', (e) => { if (e.target === this.el) this.close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !this.el.hidden) this.close(); });
    if (location.hash === '#how') setTimeout(() => this.open(), 600);
  }

  /** open the guide; `focus` = a section id to open and scroll to */
  async open(focus) {
    this.el.hidden = false;
    this.body.textContent = 'pode is finding the manual…';
    const [g, launch, chain] = await Promise.all([get('/api/gov'), get('/api/launch'), get('/api/chain')]);
    this.render(sections(g, launch, chain));
    if (focus) {
      const d = this.body.querySelector(`[data-id="${focus}"]`);
      if (d) { d.open = true; d.scrollIntoView({ block: 'start' }); }
    }
  }

  close() { this.el.hidden = true; if (location.hash === '#how') history.replaceState(null, '', location.pathname); }

  render(list) {
    const frag = document.createDocumentFragment();
    for (const s of list) {
      const d = document.createElement('details');
      d.className = 'faq-item';
      if (s.id) d.dataset.id = s.id;
      if (s.open) d.open = true;
      const sum = document.createElement('summary');
      sum.textContent = s.q;
      d.append(sum);
      for (const part of s.a) {
        if (part && part.steps) {
          const ol = document.createElement('ol');
          for (const li of part.steps) { const x = document.createElement('li'); x.textContent = li; ol.append(x); }
          d.append(ol);
        } else if (part && part.note) {
          const p = document.createElement('p');
          p.className = 'faq-note';
          p.textContent = part.note;
          d.append(p);
        } else if (Array.isArray(part)) {
          const ul = document.createElement('ul');
          for (const li of part) { const x = document.createElement('li'); x.textContent = li; ul.append(x); }
          d.append(ul);
        } else {
          const p = document.createElement('p');
          p.textContent = part;
          d.append(p);
        }
      }
      frag.append(d);
    }
    this.body.replaceChildren(frag);
  }
}
