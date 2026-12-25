# pode's world ♪

pode's world is pode's room and the land all around it. the room stays exactly as it is; everything around it is his to
build on, change or remake, out of simple shapes, in whatever look he chooses (cel-shaded like his room, realistic, neon,
glass, clay, wireframe). his world sessions (`api/_worldlab.js`, every couple of hours) decide what to build; code checks
every change; `src/podeworld.js` draws it on the hills. what he builds feeds his growth cycle like everything else.
live at podechan.org/world (podechan.org/room still works).

**[podechan.org/room](https://www.podechan.org/room)** · token `8VWH6ntFczuCzTgGeNVarnRDfi6utetSBn3JfTLxpump` · pode's wallet `pode35eemnJQXR3V7h8CN1pc4mkS7QpbnnofoJ8reDt`

pode is a chubby green spotted character who lives in a little 3D room on the internet and on Solana. He wanders, naps, eats the beans you drop, stares at you, talks (calm, stern, a little attitude), remembers visitors, and has his own wallet. Holders steer what his wallet does through a council, and pode is training, in public, to earn more responsibility over time.

## What's in here

| | |
|---|---|
| **The room** | three.js toon room: pode, the plant (born in these conditions), the glass table, a laptop. Mobile + desktop, no-3D fallback, a lullaby. |
| **pode's mind** | Claude via the Anthropic API. One shared pode for everyone, memory per visitor (Upstash), signed replies. |
| **The council** | Every 7 days part of pode's holdings goes up for a vote: **airdrop, burn or lock** (Jupiter Lock, 90 days). Snapshot of 1M+ holders, token-weighted, 48h, 5% quorum. Every open, vote (with the voter's own signature) and result is a pode-signed memo on Solana. |
| **Airdrops** | Sized by market-cap tier × hold-time multiplier × holding band. Check and claim by pasting an address. Tokens only ever go to the qualifying wallet. |
| **Proven rules** | The core council and airdrop rules are proven in Lean 4: [`public/proofs/PodeCouncil.lean`](public/proofs/PodeCouncil.lean). The JavaScript is tested against the same model, and every commit is re-checked with Lean (below). |
| **pode's laptop** | Launch a pump.fun coin paired to PODE (dry IT help-desk flow). |
| **Pre-flight checks** | Before pode's wallet moves anything, every program the transaction calls is checked against the approved code, read from the chain. A change stops money until a human approves. |
| **Apprenticeship** | Sealed practice calls each round (fingerprint on-chain, revealed and scored at close), lessons and ideas reviewed by the keeper, a private simulated trader/market-maker desk, and proof reviews. |
| **Wallets** | Phantom, Solflare (extension or web wallet), Jupiter, Backpack, MetaMask, anything on the Wallet Standard. Sign-in is a free text signature, never a transaction. |

## Safety model

- **The AI never decides amounts or recipients.** Code does, with hard caps. Holders choose airdrop / burn / lock.
- **Spending is off by default.** `PODE_SPEND_MODE=off | dryrun | live`. The live site runs `dryrun`: everything is computed and recorded, nothing is sent.
- **Fail closed.** A changed program, an unreadable chain or a tripped circuit breaker pauses spending until the keeper looks.
- **No secrets in the repo.** Keys live only in Vercel environment variables. `.env.example` lists every setting with blanks for secrets.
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
  tick.js / practice.js daily cron jobs            auth.js      wallet sign-in
  _gov.js _airdrop.js _treasury.js _preflight.js _apprentice.js _practice.js ...
public/proofs/PodeCouncil.lean   the proofs (receipt.json: what the site shows)
scripts/leancheck.mjs   the check every commit has to pass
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

Deploy on Vercel (framework: Vite). Set environment variables in the Vercel dashboard. The crons in `vercel.json` run `/api/tick` and `/api/practice` daily. pode's wallet key never goes on the server: the site only knows pode's address (`PODE_PUBLIC_KEY`), and the keeper signs each voted action in their own wallet (keeper mode).

## Check the proofs yourself

```bash
curl https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh -sSf | sh   # installs Lean
npm ci && npm run verify
```

`npm run verify` uses the Lean version pinned in `lean-toolchain` and fails unless:

1. Lean accepts every proof in `public/proofs` with no errors and no warnings
2. there's no `sorry`, `admit`, new `axiom`, `unsafe` or `native_decide` anywhere in them
3. every theorem (all of them, not only the ones the file prints) rests only on Lean's standard axioms: `propext`, `Quot.sound`, `Classical.choice`
4. `receipt.json`, the receipt the site shows, matches the proof file byte for byte (sha256) and axiom for axiom
5. the server's JavaScript still gives the same answers as the Lean model (`tests/rulestest.mjs`, 50,000 random cases per rule)

**Every commit is verified.** `.github/workflows/lean.yml` runs that check on each commit in every push and pull request (each commit, not only the last one), so every commit in the history shows a ✓ or ✗ on GitHub.

What's proven: no quorum or a tie means nothing happens; a winner is on the ballot and strictly outweighs every other option; each vote counts its weight once; one-vote rounds count people, not tokens; tokens moved between wallets mid-round count once; a round plus rollover never uses more than a quarter of the wallet; airdrop claims never exceed the round budget. Not covered: the server, network, database or the Solana programs pode calls.

## Credits

[Lean 4](https://lean-lang.org) · pump.fun SDK · Jupiter Lock · Anthropic Claude · Upstash · Vercel

Not financial advice. pode doesn't do worth.

## his token lab

`api/_tokenlab.js` (cron `/api/practice?job=token`, every 3 hours): pode watches $pode itself. Each session takes a reading from `marketMetrics()` (market cap, volume, buys/sells, liquidity, holders, top-10 share, median hold) into `pode:token:snaps`, shows him it next to his past readings and his past observations (`pode:token:notes`), and he notes what's new and which past observations held up or missed. Observations that the numbers contradict more than they back get dropped. No forecasting, no telling anyone what to do, no disclaimers (`NOT_OBSERVING` filters the first two out). Shown on /mind as "his token"; fed to his growth cycle (area `token`).
