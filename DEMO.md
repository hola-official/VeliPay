# Running the demo yourself

Everything below has been performed end to end against the live Stellar
Testnet contract. The values are the ones the automated recorder uses, so they
are known to be accepted: **type them exactly** and nothing will surprise you.

Each act has three columns of information:

- **Do** — the clicks, in order, with the exact text to type.
- **Say** — narration, written for about 150 words a minute. Read it or
  paraphrase it, but keep the honesty beats; they are why a judge believes the
  rest.
- **Check** — what should be on screen before you move on. If it is not there,
  see [When something fails](#when-something-fails) rather than clicking again.

Total narration is **580 words — 3:52 at 150 wpm**, counted from the Say
blocks below. The remaining minute or so is the clicking and the Testnet
settling. Do not try to fill it: the sealed batch alone can take fifteen
seconds, and a script with no slack always overruns.

> Say **"Testnet"** in the first twenty seconds. Everything here is Stellar
> Testnet and nothing should imply otherwise.

---

## The fast version — 2:30

Use this when you have three minutes or less. It leads with the terminal on
purpose: **a refusal printed by the Soroban contract is evidence a frontend
cannot fake**, and it is the single most convincing thing in the project.
The browser then does the one job a terminal cannot — showing a human
reading an encrypted ledger.

One command carries the whole middle of it. `npm run demo:fast` builds once,
then runs the agent demo and the sealed-batch demo back to back in about
**55 seconds** — you talk over it rather than waiting through it.

If you are not on a clock and would rather let the codebase speak for itself,
`npm run demo:all` runs all six in **about three minutes**: the two above plus
pay-on-proof, a post-quantum settlement, a live USDC swap and an agent buying
an API call over x402. Too long to narrate over, which is exactly why the
short demo is not built from it. Its last step needs the web app running.

### Before you start

```bash
npm run build -w @veilpay/sdk     # so nothing compiles on camera
```

Terminal cleared and large, browser on `/console?tab=auditor&demo=1`, nothing
else open.

---

**0:00 – 0:20 · What it is**

*Do* — Landing page, top of the hero. Do not scroll.

> Payroll has stayed off public blockchains for one reason: everyone would see
> what everyone earns. VeilPay runs payroll on Stellar anyway, under a budget
> the contract itself enforces. This is live on Testnet, and I am going to
> prove both halves of that from a terminal.

---

**0:20 – 1:30 · The proof, in one command**

*Do* — Switch to the terminal. Run it and keep talking:

```bash
npm run demo:fast
```

> First, an AI agent with its own key and its own budget. It checks what it has
> left, pays a contractor five XLM — that settles on Testnet, there is the
> transaction — and then asks for a hundred and one, over its cap. Refused.
> Error seven, ExceedsMaxPerTx, and the refusal came from the Soroban contract,
> not from a form an agent could bypass.
>
> Second, a sealed payroll. Only the total is public; each person's amount is a
> Pedersen commitment on BN254, and because commitments add, the contract
> proves the hidden amounts sum to the total it is reserving — without learning
> any of them. Someone claims a slot with no wallet and no XLM for fees. A
> replay is refused. And an over-committed batch, one that promises more than
> it declares, is refused too: BatchNotBalanced, error twenty-two. Nobody can
> over-promise a payroll, and nobody had to reveal a salary to prove it.

*Check* — Two refusals on screen: **#7** and **#22**. Say both numbers aloud.

---

**1:30 – 2:05 · The one thing a terminal cannot show**

*Do* — Browser, `/console?tab=auditor&demo=1`. It decrypts on load.

> One person can open these: the auditor. Their key decrypts the receipts here,
> in this browser — it never touches a server. And each one is checked against
> the commitment the chain has held since the payout, so the auditor is not
> trusting me either. They are verifying. Then it exports as a CSV their
> accountant can file.

---

**2:05 – 2:30 · What is not private, and close**

*Do* — Landing page, the "What stays private, and what does not" table.

> Payroll tools that overclaim privacy get people hurt, so here is the honest
> table. Named payouts have public amounts. The treasury balance is public.
> Only sealed batches hide amounts, and each becomes visible when that slot is
> claimed. Everything we do hide, we hide for a reason we can show you.
> Eighty-nine Rust tests, thirty-nine contract functions, every one of them
> live on Testnet. Thank you.

---

### If it runs long

Cut **1:30 – 2:05** (the auditor) and say one line instead: *"An auditor opens
these in their own browser with a key that never reaches a server."*

Never cut the last beat. The honesty table is what makes a judge believe
everything before it.

### If `demo:fast` fails

It needs Stellar Testnet, nothing else. If it cannot reach the RPC it says so
and changes nothing. Wait and rerun — do not start editing anything on camera.

---

## Narration, if you are not reading it live

Two engines, both offline, both aligned to `docs/demo-output/timeline.json`
so the words land on the pictures they describe:

```bash
npm run demo:voice                              # Kokoro, and lay it into the video
node scripts/voiceover.mjs                      # synthesise only, and report the fit
node scripts/voiceover.mjs --kokoro-voice af_heart   # af_heart | am_fenrir | bm_fable
node scripts/voiceover.mjs --engine sapi        # the Windows voice, no install needed
```

**Kokoro** is a neural voice from the `unveo` skill (`npx unveo@latest --agent
claude`, then it fetches a venv and its model on first run; it needs Python
3.10+). It is the default when that venv is present. **SAPI** is the voice
Windows already has — far more robotic, but it needs nothing installed, so the
script still runs on a bare machine.

Neither is a human. If you can record yourself reading `DEMO.md`, do that
instead; a real voice beats both and this is the one part of the pipeline a
machine does not do well.

The cryptographic terms are respelled for the ear before they are spoken —
`SAY_AS` in `scripts/voiceover.mjs` turns `BN254` into "B N two-five-four" and
`ed25519` into "E D twenty-five five nineteen", because a listener hears a
curve name and a speech engine otherwise emits noise. Add a term there if you
change the script. The first run voices every sentence and is slow; after that
they are cached per voice and pace, so only lines you actually edited are
re-voiced.

## Setting up, from cold

Run these in order. The whole thing takes about three minutes, most of it the
first build.

```bash
npm install
npm run build -w @veilpay/sdk

# This machine only: a protected-folder policy makes apps/web/.next
# undeletable, so dev and build are pointed at a different directory.
cd apps/web
VEILPAY_DIST_DIR=.next-dev VEILPAY_DEMO_ADMIN=1 npx next dev --port 3000
```

Then, in a second terminal, confirm the app can actually reach the chain:

```bash
curl -s http://localhost:3000/api/state | head -c 300
```

You want a JSON body with a treasury balance in it. **A 503 means Stellar
Testnet is not answering, not that your app is broken** — wait a minute and ask
again. Do not start recording until this returns 200.

### Local or deployed?

| | `localhost:3000` | `velipay.vercel.app` |
|---|---|---|
| Payouts, sealed batches, auditor, FX, milestones | yes | yes |
| Admin tab (withdraw, rotate key, revoke) | yes | **refused, deliberately** |
| Risk of a cold start pause on camera | none | first hit can take a few seconds |

Demo **locally**. The admin refusal on the deployed site is correct behaviour —
`VEILPAY_DEMO_ADMIN` is never set in production, because it would let any
visitor drain the treasury. Mention that if the admin tab comes up.

### Pre-flight

| Check | Where | Want |
|---|---|---|
| Treasury funded | Console → Overview | over ~50 XLM |
| Agent has budget | Console → Overview | "Agent can still spend" over ~50 XLM |
| Auditor key loads | `/console?tab=auditor&demo=1` | decrypts with no pasting |
| Browser | one window | zoom 110%, no extension bar, no other tabs |
| Terminal | cleared, large font | sitting in the repo root |

Two windows open and nothing else: the console, and a terminal.

---

## 0:00 – 0:25 · The problem

**Do** — Open `http://localhost:3000`. Sit on the hero and let the ink bars
wipe once. Do not scroll while talking.

**Say**

> Payroll has stayed off public blockchains for one reason: everyone would see
> what everyone earns. VeilPay runs payroll on Stellar anyway. Amounts are
> struck out for the public, and one auditor holds the key that opens them.
> Everything you're about to see is live on Stellar Testnet.

**Check** — the three ink bars in the hero card have finished animating.

---

## 0:25 – 1:00 · The receipt, and who can read it

**Do**

1. Scroll to **"And none of that was a mock-up."**
2. Click **Masked**.
3. Click **Open with the auditor key**. Let the figures scramble into place —
   do not talk over the animation's first half-second.

**Say**

> Here are real payouts this contract has made. Masked is what any block
> explorer shows. Now the auditor's key, applied in my browser — the key never
> touches a server. The figures resolve, and each one is checked against the
> commitment the chain has held since the payout. So the auditor isn't trusting
> me. They're verifying.

**Check** — every row shows an amount and a green verified tick.

---

## 1:00 – 1:35 · A budget the chain enforces

**Do**

1. Console → **Payouts**, on the **Pay known addresses** tab.
2. Click **Use Pre-Funded Testnet Demo Wallet**.
3. In **Amount**, type `150` — above the 100 XLM per-payout cap. The quota bar
   turns crimson.
4. Send it anyway.

**Say**

> Payroll clerks and AI agents get a budget the Soroban contract enforces: a
> limit per payout, and a rolling twenty-four hour allowance held in hourly
> buckets, so splitting a payment can't slip past it. Watch what happens when I
> go over. The bar warns me — but that's just my browser being polite. Send it,
> and the refusal comes from the chain: error seven. The agent cannot talk the
> contract round.

**Check** — the error names **ExceedsMaxPerTx (#7)**. Say the number aloud; it
is the proof the refusal came from the contract and not from the form.

---

## 1:35 – 2:15 · Hidden amounts that still add up

**Do**

1. Payouts → **Sealed, with claim links**.
2. Click **+ Add payee** twice, so there are three rows.
3. Fill them exactly:

   | Payee | Amount (XLM) | Role | Invoice |
   |---|---|---|---|
   | `Amara O.` | `12` | `Engineer` | `INV-114` |
   | `Dayo T.` | `9.5` | `Designer` | `INV-115` |
   | `Ngozi E.` | `7.25` | `Contractor` | `INV-116` |

4. Click **Seal and create 3 claim links**. This one takes the longest —
   **up to about fifteen seconds**. Keep talking; do not click twice.
5. Go to Console → **Public explorer** and show the solvency check re-running.

**Say**

> This is the part I'm proudest of. In a sealed batch, only the total is
> public. Each person's amount is a Pedersen commitment on the BN254 curve —
> and because those commitments add up, the contract can prove the hidden parts
> sum to the total it's reserving, without learning any of them. No circuit. No
> trusted setup. No proving system. Forty-six thousand CPU instructions against
> a limit of a hundred million. And to be precise: this is not a zero-knowledge
> proof. The commitments simply add.

**Check** — the batch total reads **28.75 XLM** across **3 slots**, and the
explorer's check passes in the browser.

---

## 2:15 – 2:45 · Paid without a wallet

**Do**

1. Stay on the voucher cards from the previous act.
2. Hover one card to reveal its secret, and copy the link.
3. Open `/claim` in the same window, paste, and claim with a passkey.

**Say**

> Each slot becomes a bearer voucher. Send someone this link and they can claim
> it with a passkey — no wallet, no account, no XLM for fees. A sponsor covers
> the reserve. The employer never needs to know their address in advance.

**Check** — the claim succeeds and the slot's amount becomes visible. Point out
that **this** is the moment that amount stops being private, and that the other
two slots are unaffected.

---

## 2:45 – 3:10 · The money they actually spend

**Do**

1. Payouts → **In another currency**.
2. Choose **₦ tNGNC**.
3. Enter `5000` as the amount the contractor should receive.
4. Show the quote, then send.

**Say**

> Payroll should arrive in the currency people pay rent in. The treasury holds
> one asset; the contract buys the payout currency on Soroswap and settles in a
> single transaction. Five thousand naira, quoted backwards from what the
> contractor is owed. These are test tokens we issued — but the pool, the swap
> and the payout are real.

**Check** — the quote appears *before* you send. "Quoted backwards" is the
point: you name the output, the router works out the input.

---

## 3:10 – 3:45 · Proof, and proof that outlives RSA

**Do**

1. Console → **Milestones**.
2. Create one, choosing the **Post-quantum (ML-DSA-65)** kind.
3. Settle it.

**Say**

> Money can also be committed to a deliverable and released only against proof.
> And the attestor can sign with ML-DSA-65 — the lattice signature NIST
> standardised in FIPS 204 — verified natively by the Stellar host under
> Protocol 30. Its key is sixty-one times larger than an ed25519 key, which is
> the whole engineering problem: the contract commits to the key's hash, and the
> settler carries the key.

**Check** — the milestone settles and a new audit record appears.

---

## 3:45 – 4:15 · An agent buying an API call

**Do** — Switch to the terminal. Run it and let it scroll:

```bash
npm run demo:x402
```

**Say**

> Agents don't just pay people, they pay for things. This is x402 — HTTP 402,
> Payment Required — settling on Stellar. The agent reads its remaining budget
> from the contract, is refused once locally and once on-chain, then pays, and
> the facilitator covers the fee. And then the part x402 has no field for: a
> receipt recording which project and which invoice, sealed to the auditor.
> x402 publishes who paid whom. It never records why.

**Check** — the output shows the refusal, then a settlement hash. It needs the
web app running; it is talking to your own seller route.

---

## 4:15 – 4:40 · What is not private

**Do** — Back to the landing page, the **"What stays private, and what does
not"** table. Slow down here. This is the most important forty seconds.

**Say**

> Payroll tools that overclaim privacy get people hurt, so here is the honest
> table. Named payouts have public amounts. The treasury balance is public.
> Only sealed batches hide amounts, and each one becomes visible when that slot
> is claimed. Everything we do hide, we hide for a reason we can show you.

**Check** — the table is fully in frame. Do not scroll past it while speaking.

---

## 4:40 – 5:00 · Close

**Do** — Console → Overview, showing the full ledger of amber seals.

**Say**

> Thirty-nine contract functions, eighty-nine Rust tests, and every button here
> hitting a contract deployed on Stellar Testnet. Compliant confidential
> payroll for people and for agents. Thank you.

---

## When something fails

| What you see | What to do |
|---|---|
| A transaction hangs | Keep talking. Testnet usually settles in about five seconds and occasionally lags to fifteen. **Do not click twice** — you will send it twice. |
| `/api/state` returns 503 | Testnet is down, not your app. Wait and retry; it comes back on its own. |
| The auditor tab is empty | Use `/console?tab=auditor&demo=1`, which loads the demo key for you. |
| Admin actions refused | Correct on the deployed site. Say so — it is a feature — and demo admin locally. |
| x402 cannot reach the seller | It needs the web app running. Point it elsewhere: `X402_RESOURCE=<url> npm run demo:x402` |
| A sealed batch is rejected | Check the three amounts are `12`, `9.5`, `7.25`. The contract refuses a batch whose commitments do not sum to the stated total. |

## If you are running long

Cut **2:15 – 2:45** (claim links) first, then **3:10 – 3:45** (milestones).

**Never cut 4:15 – 4:40.** The honesty table is what makes a judge trust
everything that came before it.

## Cheat card

Keep this on a second screen.

```
 1. 0:00  landing, let the bars wipe          "live on Stellar Testnet"
 2. 0:25  Masked -> Open with auditor key     "verifying, not trusting"
 3. 1:00  Payouts, amount 150, send           "error seven"
 4. 1:35  Sealed: 12 / 9.5 / 7.25 = 28.75     "the commitments simply add"
 5. 2:15  copy a voucher, /claim, passkey     "no wallet, no fees"
 6. 2:45  In another currency, tNGNC, 5000    "quoted backwards"
 7. 3:10  Milestones, post-quantum, settle    "the settler carries the key"
 8. 3:45  terminal: npm run demo:x402         "it never records why"
 9. 4:15  the privacy table   <- never cut    "a reason we can show you"
10. 4:40  Overview, the ledger                "thank you"
```

---

Related: `docs/STORYBOARD.md` (shot framing for a recorded cut),
`docs/DEMO_STYLE.md` (colour, type and caption rules), and `DEMO_SCRIPT.md`,
which `npm run demo:record` generates and overwrites — edit this file, not that
one.
