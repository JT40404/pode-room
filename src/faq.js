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

/** "do i ever connect my wallet?": no. what each action needs, and what a drainer looks like */
function walletSection(min) {
  return { id: 'wallet', open: true, q: 'do i need to connect my wallet? is it safe?', a: [
    'no. nothing on podechan ever asks you to connect a wallet. there is no connect button for visitors anywhere.',
    'what each thing needs:',
    [
      'chatting with pode, reading or posting on /b/: nothing. pode remembers you by this browser, and /b/ posts are anonymous.',
      'checking or claiming an airdrop: just paste your address.',
      `voting: from your own wallet app. scan the QR in the council window and approve a tiny send (0.000001 SOL) with your vote in the memo. your wallet signing that send is how anyone can check the vote came from a ${min}+ pode wallet.`,
      'feeding pode a bean: also a QR. your wallet app sends the pode or SOL you picked to pode\'s wallet.',
      'the coin launch help on pode\'s laptop is the one exception: it asks your wallet to sign the launch transaction. only use it if you mean to launch a coin.',
    ],
    'the site never hands your wallet a transaction for votes or beans. the QR only says "send this amount to this address, with this note". your wallet builds the send itself, so what it shows you is everything that happens.',
    'what you\'ll see when you vote: "send 0.000001 SOL" to pode\'s wallet (or to yourself), with a memo like "pode vote r3 burn 2000000". nothing else.',
    { note: 'red flags. reject anything that: asks for your secret phrase or private key (nobody here will ever ask), asks you to connect your wallet to vote, shows a different token, amount or address than you picked, or asks you to "approve" spending or change ownership of your tokens. pode\'s only wallet starts with pode35ee and ends with 8reDt.' },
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
  const bands = (c.sizeBands || []).map((b) => `${n(b.min / 1e6, 1)}M+ pode = ${b.mult}x`).join(', ') || '1M+ = 1x, 5M+ = 1.5x, 20M+ = 2x';
  const tiers = (c.payTiers || []).map((t) => `market cap ${big(t.mcap)}+ → $${n(t.usd)}`);
  const short = (a) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : '');
  const out = [];
  const WORD = { airdrop: 'airdrop', burn: 'burn', lock: 'lock', lp: 'liquidity', keep: 'keep', beanback: 'bean back', mainpool: 'deepen the pool', drip: 'drip', bounty: 'bounty', buyburn: 'buyback & burn', buykeep: 'buyback & keep', podepick: "pode's pick" };
  const ballot = (r?.choices || c.ballot || ['airdrop', 'burn', 'lock']).map((k) => WORD[k] || k);
  const ballotWords = ballot.length > 1 ? `${ballot.slice(0, -1).join(', ')} or ${ballot[ballot.length - 1]}` : ballot[0];

  if (g?.active) {
    // ------------------------------------------------ the short version
    out.push({ open: true, q: 'the 30-second version', a: [
      [
        `pode always keeps ${c.keepPctSupply ?? 0.33}% of supply. every ${c.everyLabel || `${n(c.everyDays)} days`}, everything he holds above that goes up for a vote.`,
        r?.testing ? `${r.n ? `round ${r.n}` : 'this round'} is a testing round: any wallet holding pode can vote, and pode's wallet doesn't send anything yet.`
          : `if you hold at least ${min} pode when a vote opens, you get a say. the more you hold, the more your vote counts.`,
        `you pick one option on the ballot (${ballotWords}) and how many pode should go to it.`,
        'holders vote from their own wallet app by scanning a QR, never by connecting. anyone can also vote on the site without a wallet. all holders together count for 75% of the result and the site poll for 25%.',
        `voting is free and lasts ${n(c.voteHours)} hours. the choice with the most support wins.`,
        'everything is recorded on solana, so anyone can check it.',
      ],
    ] });

    // ------------------------------------------------ live status
    const now = [];
    if (r?.status === 'voting') {
      now.push(`round ${r.n} is open for voting. it closes ${when(r.endsAt)} (${left(r.endsAt - Date.now())}).`);
      now.push(`about ${n(r.budget)} pode is up for a vote.${r.testing ? ' testing round: any wallet holding pode can vote.' : ` ${n(r.holders)} wallets can vote this round.`}`);
      if (!r.testing) now.push(`bought pode after this round opened? that's fine, you'll be able to vote from the next round.`);
    } else if (r) {
      now.push(`no vote is open right now. round ${r.n} closed: ${r.result?.winner ? `${r.result.winner} won` : `nothing happened (${r.result?.why || 'no result'})`}.`);
      if (g.nextOpen) now.push(`the next round opens around ${when(g.nextOpen)}. hold ${min}+ pode by then to vote in it.`);
    } else {
      now.push(`no round has opened yet. pode opens the first one on his own. hold ${min}+ pode so you can vote in it.`);
    }
    if (!live) now.push({ note: 'test mode: votes are real and results are recorded, but pode\'s wallet doesn\'t actually send, burn or lock anything yet. this note goes away when it\'s live.' });
    out.push({ open: true, q: 'right now', a: now });
    out.push(walletSection(min));

    // ------------------------------------------------ how to vote
    out.push({ open: true, q: 'how to vote, step by step', a: [
      { steps: [
        `hold at least ${min} pode in your wallet before a round opens. pode checks every wallet the moment it opens.`,
        'while a vote is open, a yellow "council vote open" banner sits at the top left, under "how it works". click it (or the "council" button in the "pode on solana" box).',
        'pick the option you want.',
        'scan the code with your wallet app (phantom, solflare, jupiter...), or tap "open in my wallet app" on your phone. you don\'t type anything.',
        'your wallet shows "send 0.000001 SOL" with your vote in the memo. approve it. anything else? reject it.',
        'done. it counts within a minute. changed your mind? send a new one any time before voting closes: the newest counts.',
      ] },
      'no connecting to this site, ever, to vote. the site never hands your wallet a transaction: your wallet builds the send itself.',
      'extra careful? choose "my own wallet" and the tiny send goes back to you, so nothing leaves your wallet. then press "i sent it".',
      'can\'t see the 3D room? voting needs it for now, so try another browser or device.',
    ] });

    // ------------------------------------------------ the choices
    out.push({ q: 'what does each council option do?', a: [
      [
        ...((c.ballot || []).includes('airdrop') ? [`airdrop: the pode is shared out to holders. each holder who qualifies claims their share within ${n(c.claimDays)} days.`] : []),
        'buyback and/or burn: pode burns the pode he has, or uses his SOL to buy more pode and burns that. burned pode is gone forever, so there are fewer left.',
        `lock: pode locks it away for ${n(c.lockDays)} days. nobody can touch it until then, not even pode.`,
        ...(c.lp ? ['liquidity: the pode goes into a liquidity pool, and the pool\'s trading fees go to pode.'] : []),
        ...((c.ballot || []).includes('keep') ? ['keep: nothing moves. the pode rolls into the next round, so that one has a bigger budget.'] : []),
        ...((c.ballot || []).includes('beanback') ? ['bean back: the pode goes back to everyone who fed pode a golden bean since the last round, split by how much each wallet fed. SOL feeds count at the pode/SOL price.'] : []),
        ...((c.ballot || []).includes('mainpool') ? ['deepen the pool: the pode goes into pode\'s main trading pool (pode/PUMP on PumpSwap) with the matching PUMP, so trades move the price less.'] : []),
        ...((c.ballot || []).includes('drip') ? ['airdrop / drip: pode shares it with holders, a little each day. the more pode you hold, the bigger your share.'] : []),
        ...((c.ballot || []).includes('bounty') ? ['bounty for /b/ posts: pode runs a contest on the board. people post, and the best posts win the prize.'] : []),
      ],
      'pode doesn\'t pick. holders do.',
    ] });

    // ------------------------------------------------ weight + winning
    out.push({ q: 'how much does my vote count?', a: [
      `your vote counts in proportion to how much pode you held when the round opened. someone with 10M pode counts ten times as much as someone with 1M.`,
      'that number is locked in when the round opens. moving tokens to another wallet afterwards doesn\'t give you a second vote.',
      'trading pools, vaults and pode\'s own wallet can\'t vote.',
    ] });
    out.push({ q: 'how is the winner decided?', a: [
      'the choice with the most support wins, and pode uses everything that\'s up for the vote on it.',
      'votes from wallets count by how much pode each one holds. votes here without a wallet make up a quarter of the result.',
      `but at least ${n(c.quorumPct)}% of all the pode that could vote has to actually vote. if not enough people vote, or it\'s a tie, nothing happens and the pode stays in pode\'s wallet.`,
      'pode announces when a round opens and what won. he never tells anyone how to vote.',
    ] });

    // ------------------------------------------------ airdrop size
    out.push({ q: 'if airdrop wins, how much do I get?', a: [
      'the pode the holders voted for is split among the wallets in that round\'s snapshot. no price or market cap is involved, so it works at any size.',
      { steps: [
        `your slice is your share of everyone's balance in the snapshot (each wallet counts up to ${n(c.balanceCap || 10000000)} pode).`,
        `how long you've held scales it: you need ${n(c.minDays)} days; a full slice takes ${n(c.fullDays)} days of holding, and newer holders get part of theirs.`,
        'it uses the lowest of your snapshot balance and your balance since, so selling after the snapshot shrinks your slice.',
      ] },
      'the slices can never add up to more than the amount voted. whatever isn\'t claimed stays in pode\'s wallet.',
      'to check or claim: press "airdrop: check a wallet", paste your address, and press claim if it qualifies. no connecting or signing needed.',
      'tokens can only ever be sent to the wallet that qualifies. pasting someone else\'s address can only send them their own airdrop.',
    ] });

    out.push({ q: 'how do the buybacks work?', a: [
      'buyback & burn and buyback & keep spend pode\'s SOL instead of his pode. pode always keeps a small SOL reserve for fees; everything above it is the SOL pot.',
      'you vote an amount in SOL (like 0.5), or leave it blank for the whole SOL pot. the winning side\'s middle amount is used, never more than the pot.',
      'the SOL buys pode. with buyback & burn, every pode bought is burned. with buyback & keep, it stays in pode\'s wallet for later rounds.',
      'the swap is checked on-chain: pode\'s SOL went down by the planned amount and his pode went up. the burn is of exactly what was bought.',
    ] });

    out.push({ q: 'what is "pode\'s pick"?', a: [
      'a way for holders to hand the decision to pode. if "pode\'s pick" wins, his own call for that round is what happens.',
      'his call is made and sealed before voting, with its fingerprint written on solana, so he can\'t see the votes or change it afterwards.',
      'pode picks the option. the code sets the size: a share of the pot from his trust level, and there\'s no amount to type for this option.',
      'trust levels: new 10%, learning 25%, steady 50%, trusted 100%. he earns them only from how accurate his vote predictions and 7-day forecasts were over his last 8 rounds, and he drops back down if he gets worse.',
      `everything else still applies: pode always keeps his floor (${c.keepPctSupply ?? 0.33}% of supply), and spending goes through the same checks as any other result.`,
    ] });

    out.push({ q: 'what does pode do in the council on his own?', a: [
      'he announces each round when it opens and explains the result when it closes.',
      'he proposes the options for the next round. the keeper has a day to veto that; otherwise the next round opens with his list. "keep" and "pode\'s pick" always stay on it.',
      'if "bounty" is on the ballot, he picks the theme for the /b/ contest.',
      'none of this moves pode or SOL by itself. only a vote does.',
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
        'a winner is on the round\'s ballot and has strictly more votes than every other option on it. a tie at the top means nothing happens.',
        'each vote counts the voter\'s weight, once, for one option. in one-vote-per-person rounds everyone counts exactly 1.',
        'in open-door rounds, pode moved to another wallet mid-round still only counts once: at close nobody counts for more than they hold.',
        'a round, plus anything rolled over from earlier rounds, can never put more than a quarter of pode\'s wallet up for a vote.',
        'airdrop claims, in any order and any amounts, can never pay out more than the round\'s budget.',
      ],
      'the proofs are about a model of the rules. the site\'s actual code is tested against that same model on thousands of random cases per rule (50,000 for most). the server, the network and the solana programs pode calls aren\'t covered by the proofs.',
      'read it or check it yourself: podechan.org/proofs/PodeCouncil.lean (and receipt.json next to it).',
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
        'round: one vote. a new one opens every ' + (c.everyLabel || n(c.everyDays) + ' days') + '.',
        'snapshot: the record of who held what at the moment a round opened. that\'s what decides who can vote and how much it counts.',
        'weight: how much your vote counts (the pode you held in the snapshot).',
        `quorum: the minimum turnout (${n(c.quorumPct)}% of all voting power) for a result to count.`,
        'sign / signature: your wallet proving it\'s you. it\'s free and moves nothing. pode never asks for your secret phrase.',
        'memo: a small public note written on solana. pode uses them to record the council.',
        'solscan: a website for looking up anything on solana.',
      ],
    ] });
  }

  out.push({ q: 'who is pode?', a: [
    'pode is a pode. he was born in these conditions. he lives in this box, has moods, naps, eats the beans you drop on the floor, and answers when you talk to him. calm, stern, a little attitude.',
    'he remembers you by this browser. say "forget me" in chat and he wipes it.',
    'don\'t touch the plant. it was also born in these conditions. it understands the light.',
  ] });



  out.push({ q: 'what\'s on pode\'s laptop?', a: [
    'click the laptop (or ask pode to inspect an address) and he opens a help desk ticket with three options:',
    [
      'launch on pump.fun: an instant coin paired to pode.',
      'fair launch on lean: a coin that raises pode. everyone pays the same price, and if the raise misses its minimum, everyone can take their pode back. lean () runs it and takes 5% of what\'s raised. pode drafts it with you; you check and sign it on lean\'s own site with your own wallet.',
      'inspect a token: paste any token or lean fair launch address and pode reports what it can do: can someone mint more, freeze wallets, take a fee on transfers, is the liquidity locked. facts, not advice.',
    ],
    'pode reads lean\'s public tools read-only. he isn\'t affiliated with lean and doesn\'t talk about any token\'s price.',
  ] });

  if (launch?.enabled) {
    out.push({ q: 'can I launch my own coin here?', a: [
      'yes. click pode\'s laptop (or tell him you want to launch a coin). he sits at his desk and opens a help desk ticket, dry IT guy energy, and asks for a name, ticker, picture and so on, one at a time.',
      'every coin launched here is a pump.fun coin paired to pode: it trades against pode instead of SOL.',
      `you pick where the creator fees go: 100% to pode${launch.ready?.split ? ', 50% pode / 50% you (locked forever)' : ''}, or 100% to the coin's holders. fees are paid in pode.`,
      'you sign from your own wallet and it costs a little SOL. pode never touches your keys, and every launch is checked before your wallet even pops up.',
    ] });
  }

  out.push({ q: 'is any of this financial advice?', a: [
    'no. pode doesn\'t talk prices or tell anyone to buy, sell, launch or vote a certain way. everything here is public: pode\'s wallet' + (chain?.pode ? ` (${short(chain.pode)})` : '') + ' and every burn, lock and airdrop can be checked on solscan.',
    'never share your secret phrase or private key with anyone, including here. nothing here asks you to connect a wallet: votes and beans are a QR you approve in your own wallet app.',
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
