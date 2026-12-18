# pode's room ♪

**[podechan.com/room](https://www.podechan.com/room)** · token `8VWH6ntFczuCzTgGeNVarnRDfi6utetSBn3JfTLxpump` · pode's wallet `podeKHyg73wqVryPmuKAQ8Z6oxDRrY6miXciT8rvJTi`

pode is a chubby green spotted character who lives in a little 3D room on the internet and on Solana. He wanders, naps, eats the beans you drop, stares at you, talks (calm, stern, a little attitude), remembers visitors, and has his own wallet. Holders steer what his wallet does through a council, and pode is training, in public, to earn more responsibility over time.

## What's in here

| | |
|---|---|
| **The room** | three.js toon room: pode, the plant (born in these conditions), the glass table, a laptop. Mobile + desktop, no-3D fallback, a lullaby. |
| **pode's mind** | Claude via the Anthropic API. One shared pode for everyone, memory per visitor (Upstash), signed replies. |
| **The council** | Every 7 days part of pode's holdings goes up for a vote: **airdrop, burn or lock** (Jupiter Lock, 90 days). Snapshot of 1M+ holders, token-weighted, 48h, 5% quorum. Every open, vote (with the voter's own signature) and result is a pode-signed memo on Solana. |
| **Airdrops** | Sized by market-cap tier × hold-time multiplier × holding band. Check and claim by pasting an address. Tokens only ever go to the qualifying wallet. |
| **Proven rules** | The core council and airdrop rules are proven in Lean 4: [`lean/PodeCouncil.lean`](lean/PodeCouncil.lean). The JavaScript is tested against the same model. |
| **pode's laptop** | Launch a pump.fun coin paired to PODE (dry IT help-desk flow), plan a **fair launch raising PODE** on [Lean Client](https://leanclient.app), or **inspect** any token or fair launch. |
| **Pre-flight checks** | Before pode's wallet moves anything, every program the transaction calls is checked against the approved code, read from the chain. A change stops money until a human approves. |
| **Apprenticeship** | Sealed practice calls each round (fingerprint on-chain, revealed and scored at close), lessons and ideas reviewed by the keeper, a private simulated trader/market-maker desk, proof reviews, and a watcher on Lean Client's GitHub. |
| **Wallets** | Phantom, Solflare (extension or web wallet), Jupiter, Backpack, MetaMask, anything on the Wallet Standard. Sign-in is a free text signature, never a transaction. |

## Safety model

- **The AI never decides amounts or recipients.** Code does, with hard caps. Holders choose airdrop / burn / lock.
- **Spending is off by default.** `PODE_SPEND_MODE=off | dryrun | live`. The live site runs `dryrun`: everything is computed and recorded, nothing is sent.
- **Fail closed.** A changed program, an unreadable chain or a tripped circuit breaker pauses spending until the keeper looks.
- **No secrets in the repo.** Keys live only in Vercel environment variables. `.env.example` lists every setting with blanks for secrets.
- **Read-only integrations.** pode only calls Lean Client's read and planning tools; anything that builds or signs a transaction is refused before it reaches the network. Fair launches are signed on leanclient.app by the creator, never here.
- **No price talk.** pode keeps tabs on the numbers but gives no advice or predictions.

## Layout

```
room/index.html         the room page (also index.html: the board at /)
src/                    browser code
  main.js               scene, input, wiring          agent.js   pode's behavior (needs, activities, staring)
  pode.js / room.js     pode's body and the room       brain.js   local phrasebook + chat client
  council.js            council window + keeper desk   faq.js     "how it works"
  helpdesk.js           the laptop: launch / fair launch / inspect
  wallets.js            wallet picker (Wallet Standard + injected)   identity.js, chain.js   sign-in, feeding
  music.js              the lullaby
api/                    Vercel serverless functions (files starting with _ are modules, not routes)
  pode.js               chat + thoughts            gov.js       council (+ keeper actions)
  airdrop.js            check / claim              launch.js    pump.fun launches
  laptop.js             inspector + fair-launch planner (Lean)
  tick.js / practice.js daily cron jobs            auth.js      wallet sign-in
  _gov.js _airdrop.js _treasury.js _preflight.js _apprentice.js _practice.js _lean.js _leangit.js ...
lean/PodeCouncil.lean   the proofs
tests/                  318 checks: npm test
public/                 static files (audio, published proofs)
docs/                   older architecture notes
```

## Run it

```bash
npm install
cp .env.example .env.local   # fill in what you need; never commit it
npm run dev                  # http://localhost:5173/room/
npm test                     # all test suites
```

Deploy on Vercel (framework: Vite). Set environment variables in the Vercel dashboard. The crons in `vercel.json` run `/api/tick` and `/api/practice` daily. pode's wallet key (`PODE_SECRET_KEY`) is only needed for memos and spending; generate one with `npm run new-wallet` on your own machine.

## Check the proofs yourself

```bash
curl https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh -sSf | sh   # installs Lean
cd lean && lean PodeCouncil.lean
```

No errors means every theorem holds. The `#print axioms` lines show each proof uses only Lean's standard axioms. What's proven: no quorum or a tie means nothing happens; a winner strictly outweighs every other option; each vote counts its snapshot weight once; a round never uses more than a quarter of the wallet; airdrop claims never exceed the round budget. Not covered: the server, network, database or the Solana programs pode calls.

## Credits

[Lean 4](https://lean-lang.org) · [Lean Client](https://leanclient.app) ([@LeanClient](https://x.com/LeanClient), read-only tools; not affiliated) · pump.fun SDK · Jupiter Lock · Anthropic Claude · Upstash · Vercel

Not financial advice. pode doesn't do worth.
