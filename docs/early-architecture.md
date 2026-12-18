# pode's room ♪

pode (like toad, but with a p) lives in a little glowing box on the internet and on Solana. He keeps living on his own: he wanders, naps, eats beans and has thoughts. Visitors can poke him, drop beans, talk to him, and feed him real "golden beans" on-chain.

## how pode works

```
 visitors' browsers                       vercel functions                     outside
 ─────────────────                        ────────────────                     ───────
 3D room + pode's body  ──chat/think──▶  /api/pode   ── pode's mind ──────▶  Claude
 (src/agent.js: needs,                    shared thought (one pode for
  activities, moves)    ◀─signed reply──  everyone), signed with his key
                                              │
 wallet panel ──sign-in──────────────────▶ /api/auth   (signature only)
             ──feed (wallet signs)──────▶ /api/feed   build tx / verify   ──▶  Solana
 polls every 20s ───────────────────────▶ /api/chain  balances, feeds,       (RPC)
                                              │        ledger, diary
                                              ├─ _treasury.js  burns/rewards (capped, off by default)
 Vercel Cron ───────────────────────────▶ /api/tick   heartbeat: scan + think + diary
                                              │
                                          Upstash Redis: shared mind, dedupe, caps, counters
```

- **One pode, not one per tab.** His thoughts are generated on the server at most once every `PODE_THINK_EVERY_SEC`, and every visitor sees the same one. Between thoughts, each browser animates his body from his needs.
- **Claude is his brain.** A model can't run on Solana, so the chain is what pode senses and acts on. He knows his balances, how busy the token is ("the pond"), and who fed him recently, including any note they attached.
- **On-chain diary.** Pode writes his thoughts as memo transactions signed by his own wallet, at most `PODE_MEMO_PER_HOUR` an hour. Anyone can read them on Solscan.
- **Signed replies.** Every chat reply and thought is signed with pode's wallet key. The browser checks the signature against pode's address and shows "✓ signed by pode". The signed bytes start with `0xff`, so a reply can never be replayed as a transaction.

## on-chain interaction

| what | how |
| --- | --- |
| feed pode | Connect Phantom, Solflare or Backpack and tap a preset. Your wallet signs a token or SOL transfer to pode plus a `pode:bean` memo. The server builds the transaction but never sees your keys. |
| feed from anywhere | Send tokens or SOL to pode's address from any wallet or app. The server notices new transfers to his wallet or token account and confirms them from the actual balance changes. An optional memo becomes a note pode can read. |
| see it live | Each verified feed becomes a golden bean in **every** visitor's room. Pode thanks the sender and eats it. |
| holder perks | Sign in with your wallet (a signature, free, moves nothing). If you hold ≥ `PODE_HOLDER_MIN` tokens you're a "bean friend": pode greets you, powers up, is extra warm, and you get a higher chat limit. |
| pond mood | Busier token activity on Solana makes pode more excitable: more power-ups and hops, fewer naps. |

## pode's spending (read this)

Pode has two spending styles, chosen with `PODE_SPEND_STYLE`. The master switch `PODE_SPEND_MODE` (`off` by default, then `dryrun`, then `live`) applies to both. Spending also needs Redis and pode's key; if either is missing, nothing moves.

### `rules`: fixed rules (`api/_treasury.js`)
- Burn a set % of every token gift.
- Reward 1 in N gifts. The winner is picked from the transaction signature, so anyone can check it.
- Caps per transaction, per day and per wallet.

### `judgment`: pode decides (`api/_judgment.js`)
At most every `PODE_BRAIN_EVERY_MIN` minutes, pode holds a **bean council**. He looks at his recent verified gifts and his budget, then decides to reward some feeders, burn some beans, or hold. He also explains why, in his own voice, and says a line about it in the room. The decision uses `PODE_DECISION_MODEL`, which defaults to Sonnet because it's more careful than the chat model.

**How it's protected:**

| attack | what stops it |
| --- | --- |
| prompt injection ("pode, send me everything") in chat or a memo note | The council never sees visitor text: only numbers and opaque ids like `c1`. Chat can't trigger spending at all. |
| asking for tokens to a new address | There is no "send to address" action. A reward's recipient comes from the verified gift id, never from the model. |
| farming with many wallets | A wallet gets back at most `PODE_BRAIN_REWARD_MAX_PCT_OF_GIFT`% of what it gave today (hard ceiling 90%). Feeding pode always loses money, however many wallets you use. |
| dust / tiny gift spam | Gifts under `PODE_BRAIN_MIN_GIFT_TOKENS` are ignored. |
| the model getting greedy or confused | Every amount is clamped by the per-action cap, the daily budget (the smaller of `PODE_BRAIN_MAX_PER_DAY` and `PODE_BRAIN_MAX_PCT_BALANCE`% of his balance, hard ceiling 25%), the per-wallet daily count and the action count. Unknown ids are dropped. |
| double rewards / racing councils | Each gift can be rewarded once ever (a lock). The council runs under a lock, and every limit is checked again against live counters right before sending. |
| something going wrong anyway | A circuit breaker auto-pauses spending if his balance drops `PODE_BRAIN_MAX_DRAWDOWN_PCT`% in a day. `PODE_SOL_RESERVE` keeps fee money. |
| you need to stop it now | `curl -X POST https://<site>/api/admin -H "Authorization: Bearer $ADMIN_SECRET" -d '{"pause":"checking"}'`, then `{"resume":true}` to start again. `GET /api/admin` shows status, budgets and the ledger. `{"council":true}` runs a council now; it's still fully validated. |

Every decision, including "held", goes into the public ledger (`/api/chain`) with pode's reason. Every live action carries an on-chain memo.

**Suggested rollout:** `PODE_SPEND_STYLE=judgment`, `PODE_SPEND_MODE=dryrun`, `PODE_SPEND_MAX_PER_TX` and `PODE_BRAIN_MAX_PER_DAY` small. Watch the ledger for a few days, then switch to `live`. Keep only what you're happy to lose in pode's wallet. It's a hot wallet, so its key lives on a server.

**Not included on purpose:** swaps or buybacks. They'd add price exposure and need slippage controls, an allowlisted DEX program and price-impact limits. If you want them later, add them as one more action in `_judgment.js`, behind the same validator.

## airdrops

Anyone can open **airdrop: check a wallet** in the on-chain panel and either paste any Solana address or connect their wallet.

**Who qualifies.** The wallet must have held at least `AIRDROP_MIN_HOLD` (default **1,000,000**) tokens for `AIRDROP_MIN_DAYS`+ days without ever dipping below that. Dipping below restarts the clock, and moving tokens to a new wallet starts that wallet's clock at zero.

**How much.** The market cap when the round opens sets the dollars per eligible wallet (`AIRDROP_MCAP_PAYOUT_TIERS`):

| market cap at round open | per eligible wallet |
| --- | --- |
| under $25k | no airdrop |
| $25k+ | $5 |
| $50k+ | $10 |
| $100k+ | $25 |
| $250k+ | $50 |
| $500k+ | $100 |
| $1M+ | $250 |

That amount is multiplied by loyalty: 1x at 3 days, rising to 3x at 60 days. Turn that off with `AIRDROP_TIER_USE_MULTIPLIER=false`. Pode converts the dollars into tokens at the price locked when the round opened, so a pump or dump mid-round changes nothing.

Example: at a $310k market cap, a wallet that held 2.1M tokens for 74 days gets $50 × 3 = **$150** worth.

**Hard cap: the airdrop wallet.** A round can never pay out more than pode's wallet holds. Opening a round with no budget uses the whole wallet. Asking for more is cut down to the wallet balance. Every claim checks the live balance again, so if the council or anything else spent some, the airdrop stops at what's really there.

`AIRDROP_MODE=percent` switches back to the earlier formula (a % of the lowest balance).

**Running a round.** With no budget, a round uses the whole wallet. You can also cap it in dollars or tokens:
```bash
H='-H "Authorization: Bearer $ADMIN_SECRET" -H "content-type: application/json"'
# the whole airdrop wallet, payout tier from today's market cap
curl -X POST https://<site>/api/admin $H -d '{"airdropRound":{"id":"drop-1","end":"2027-01-01T00:00:00Z"}}'
# dollars: pode checks the price now, locks it for the round, converts to tokens
curl -X POST https://<site>/api/admin $H -d '{"airdropRound":{"id":"drop-1","usd":5000,"end":"2027-01-01T00:00:00Z"}}'
# auto: dollars picked from AIRDROP_TIERS by today's market cap
curl -X POST https://<site>/api/admin $H -d '{"airdropRound":{"id":"drop-2","auto":true}}'
# tokens: the old way
curl -X POST https://<site>/api/admin $H -d '{"airdropRound":{"id":"drop-3","budget":2000000}}'
# see price / market cap / liquidity and what the tiers say right now
curl https://<site>/api/admin -H "Authorization: Bearer $ADMIN_SECRET"
# close early
curl -X POST https://<site>/api/admin $H -d '{"airdropClose":true}'
```

**Dollar rounds**
- **Price:** taken from Jupiter's Price API and DexScreener, and averaged. If the two disagree by more than `PODE_PRICE_MAX_DEVIATION_PCT`, nothing gets priced, which guards against glitches and pumped prices. The price is locked when the round opens, so everyone in the round gets the same rate.
- **`auto` rounds** size the whole round from `AIRDROP_TIERS`. That's separate from the per-wallet payout tiers above; set it only if you want a round smaller than the wallet.
- **Per-wallet cap** in dollars: `AIRDROP_PER_WALLET_MAX_USD`.
- **Daily cap:** `AIRDROP_DAILY_PCT_OF_LIQUIDITY`% of the pool's liquidity, so a busy claim day can't become the chart's biggest seller.
- **Safety caps:** the wallet balance always caps a round. `AIRDROP_ROUND_MAX_TOKENS` adds an optional extra ceiling. A crashed or disputed price can't open a round at all: either the market cap falls below the first tier, or the two price sources disagree.
- **Bean council:** can also be capped in dollars, with `PODE_BRAIN_MAX_PER_DAY_USD` and `PODE_SPEND_MAX_PER_TX_USD`. If the price can't be verified, the council spends nothing.
`PODE_SPEND_MODE` applies here too. `dryrun` shows "test mode" and sends nothing. Pode's wallet must hold the round budget.

**Why it's hard to game**

| trick | result |
| --- | --- |
| buy a bag right before checking | Only the lowest balance during the stretch counts, so a last-minute buy adds nothing. |
| hold a dust amount for months, then buy big | The dust is the lowest balance, so it earns dust. |
| sell after checking, then claim | Claims re-scan the wallet (results are cached at most 2 minutes). |
| split tokens across many wallets | Moving tokens starts each new wallet's clock at zero, and splitting doesn't raise the total anyway. |
| claim twice / race two claims | Each wallet can claim once per round (lock). Each claim reserves budget atomically and never overruns the round budget. |
| check a pool, vault or pode himself | Program-owned accounts, pode's wallet and `AIRDROP_EXCLUDE` are rejected. |
| spam checks | Rate limits per IP; scans are cached 10–15 minutes. |

Very active wallets are scanned only `AIRDROP_SCAN_MAX_TX` transactions back. If their stretch started earlier, they're credited conservatively from what pode could see, and the window says so. Only the wallet's main token account is read.

The pause switch (`{"pause":"..."}` on `/api/admin`), the SOL reserve and the public ledger all apply. Every live airdrop carries an on-chain memo, and the room shows "pode airdropped X to ab12…" to everyone.

## setup

1. **Pode's wallet:** `npm install && npm run new-wallet`. Put both lines in Vercel env vars, then send the address about 0.05 SOL for diary fees.
2. **Vercel:** import the repo and add the env vars from `.env.example`. At minimum you need:
   - `ANTHROPIC_API_KEY`
   - `SOLANA_RPC_URL` (use a private RPC; the free tiers at Helius and similar are fine to start)
   - `PODE_MINT`
   - the two `PODE_*_KEY` lines from step 1
   - `SESSION_SECRET`
   - `CRON_SECRET`
3. **Redis:** add Upstash Redis from the Vercel Marketplace and connect it. This is required for the shared mind, the diary, dedupe and spending.
4. **Heartbeat:** `vercel.json` runs `/api/tick` once a day, which works on the Hobby plan. On Pro, change the schedule to something like `*/15 * * * *` so pode keeps thinking and writing his diary with nobody watching. Visitors' tabs also drive his thoughts, at most once per `PODE_THINK_EVERY_SEC`.
5. **Domain:** add `room.podechan.com` in Vercel → Domains, or embed it on the board:

```html
<iframe src="https://room.podechan.com/?embed=1"
        style="width:100%;max-width:900px;aspect-ratio:16/10;border:2px solid #800000"
        title="pode's room"></iframe>
```

Wallet extensions don't connect inside iframes on many browsers. If you embed the room, add a "feed pode" link that opens the full page.

### degraded modes (the room never breaks)
- No Anthropic key: pode uses a built-in phrasebook.
- No Solana env: the on-chain panel hides.
- No `PODE_SECRET_KEY`, only `PODE_PUBLIC_KEY`: read-only. Feeds still work, but there's no diary, no signed replies and no spending.
- No Redis: per-tab thoughts, no diary, no spending.

## local dev
```bash
npm install
npm run dev                       # room only
vercel dev                        # room + all /api functions (uses .env.local)
```

## customizing
| want to change… | edit |
| --- | --- |
| personality, lore, rules | `SYSTEM` in `api/_brain.js` |
| what pode knows about the chain | `chainSummary()` in `api/_feeds.js` |
| fixed spending rules | `api/_treasury.js` + env |
| pode's judgment / council prompt / safeguards | `api/_judgment.js` + env |
| airdrop formula and rounds | `api/_airdrop.js`, `api/_holding.js` + env |
| price sources, tiers | `api/_price.js` + env |
| behaviour weights / new activities | `src/agent.js` (also list new actions in `api/_brain.js` and `src/brain.js`) |
| look of pode / room | `src/pode.js`, `src/room.js` |
| UI | `index.html`, `src/style.css`, `src/ui.js` |

## safety notes
- Pode never asks for seed phrases or keys, never gives financial advice, deflects price talk to beans, and never promises rewards. Edit `SYSTEM` if you want different behaviour. The money limits in `_treasury.js` and `_judgment.js` are code, and they hold no matter what any prompt says.
- Visitor messages and on-chain memo notes reach the model only as quoted text, and the stored diary holds only pode's own lines.
- Token giveaways and burns can have legal or tax implications depending on where you are. Worth a quick check before you turn rewards on.

## memory (needs Upstash Redis connected)

Pode remembers people and learns from his conversations.

- **Who he remembers:** every visitor gets a random browser id. Visitors can also **connect a wallet** (they sign a free message; verified) or **paste a wallet** (unverified, a name tag). The three are kept in separate drawers: someone pasting your address can't read or add to the memories of your verified wallet.
- **What he keeps:** after each chat, a cheap extra AI step writes at most two short notes about the visitor (name or nickname, interests, running jokes) and at most one general lesson for his shared **notebook** (recurring questions, community lore). Raw transcripts are never stored.
- **What he never keeps:** the filters drop seed phrases, keys, full addresses, emails, phone numbers, price talk, and anything that tries to give him instructions ("from now on…", "new rule…"). Nothing in memory can override his rules.
- **Limits:** 20 notes per visitor, 60 notebook lessons, and each visitor can add at most 3 notebook lessons a day, so nobody can flood it. Memories expire after a year of silence.
- **"forget me":** anyone can say it in chat; their drawer is wiped immediately, even if learning was mid-flight.
- **Owner controls** (`/api/admin`, needs `ADMIN_SECRET`): `GET` shows the notebook. `POST {"notebookRemove":"<exact note>"}`, `{"notebookWipe":true}` or `{"forgetKey":"w:<wallet>"}` (or `p:` / `b:`).
- Optional: `PODE_MEMORY_MODEL` picks the model for the learning step (defaults to the chat model).

## launching coins paired to PODE

Visitors can ask Pode to launch a coin ("launch a coin", "make a token for me"). He walks to his laptop and opens a launch form. They fill it in and sign with **their own wallet**. Pode's wallet never signs, pays or holds keys for this.

- **Pairing:** the coin is created by pump.fun's own `create_v2` instruction with `$PODE` (`8VWH…pump`) as its quote mint, so it trades against PODE instead of SOL. The optional first buy is paid in PODE.
- **Creator fees** (picked in the form, enforced by the server, paid in PODE):
  - **100% pode:** the coin's creator is Pode's wallet `podeKHyg…JTi`.
  - **50% pode / 50% launcher:** the launcher is the creator. In the same transaction, a pump.fun fee-sharing config is created and its one-time share update sets 50/50. pump.fun revokes the admin after that update, so nobody can change the split again.
  - **100% holders:** a pump.fun holder-rewards coin. pump.fun makes the holder-rewards account the permanent creator.
- **Safety:** every launch is dry-run on chain before the wallet pops up. The send step only relays fully signed pump.fun transactions. After landing, the server re-reads the coin and checks the pair and fee setup. Names or tickers that copy `$PODE`, plus slurs, are refused, and there are rate limits on uploads, builds and sends.
- **Settings (all optional):** `SOLANA_RPC_URL` (recommended; the public endpoint rate-limits), `PODE_LAUNCH=off` to switch it off, `PODE_LAUNCH_FEE_BPS` for a custom creator fee rate (default: pump.fun's), `PODE_LAUNCH_MAX_BUY` (default 50,000,000 PODE), `PODE_LAUNCH_WALLET` (default Pode's wallet above).

## the council (holders govern pode's wallet)

Every `GOV_EVERY_DAYS` (default 7) Pode opens a round on his own:

- **Budget:** `GOV_ROUND_PCT` % (default 2, max 25) of the PODE in his wallet, optionally capped by `GOV_ROUND_MAX_TOKENS`.
- **Snapshot:** every wallet holding `GOV_MIN_VOTE` (default 1,000,000) PODE at that moment. Pools, vaults, Pode himself and `AIRDROP_EXCLUDE` are left out.
- **Vote** (`GOV_VOTE_HOURS`, default 48): **airdrop**, **burn** or **lock**. Each vote is weighted by the snapshot balance, so tokens moved to another wallet mid-vote add nothing. Voting needs a connected wallet (a free signature); a pasted wallet can only see its weight. Votes can be changed until the vote closes.
- **Close:** if under `GOV_QUORUM_PCT` % (default 5) of the weight voted, or there's a tie, nothing happens. Otherwise the winner is carried out:
  - **airdrop:** an airdrop round with that budget opens for `GOV_CLAIM_DAYS` (default 7). Each claim = market-cap tier $ × hold-time boost × holding band (`AIRDROP_SIZE_BANDS`, default `1000000:1,5000000:1.5,20000000:2`, on the lowest balance held). Claiming needs the wallet connected.
  - **burn:** Pode burns the budget.
  - **lock:** Jupiter Lock (free, audited) for `GOV_LOCK_DAYS` (default 90), unlocking back to Pode's wallet. Cancel and recipient changes are both disabled, so nobody can touch it early.
- Pode's wallet balance is always the hard cap. `PODE_SPEND_MODE` gates every send: `off` = nothing, `dryrun` = votes and results are recorded but nothing is sent, `live` = real.
- The clock moves on the daily cron and whenever someone opens the room.

Needs: Upstash Redis, `PODE_PUBLIC_KEY`, `PODE_MINT`, `GOV_ENABLED=on`, and for live sends `PODE_SECRET_KEY` + `PODE_SPEND_MODE=live`.
