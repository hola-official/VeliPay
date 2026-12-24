# Recording the demo

A shot-by-shot script for a video **under five minutes**. Narration is written
to be read aloud at a normal pace — roughly 150 words a minute — and every
section lists the exact thing to have on screen while you say it.

Read the narration as written or in your own words, but keep the honesty beats:
they are the reason a judge believes the rest.

---

## Before you press record

| Check | How |
|---|---|
| App is up | `npm run build -w @veilpay/web && npm run start` in `apps/web`, or use the deployed URL |
| Treasury has funds | Console → Overview shows a balance over ~50 XLM |
| Agent has budget | Overview shows "Agent can still spend" over ~50 XLM |
| Auditor demo works | `/console?tab=auditor&demo=1` decrypts without pasting a key |
| Browser | One window, no extensions bar, zoom 110%, tab clutter closed |
| Terminal | Font size up, cleared, sitting in the repo root |

Have these two tabs open and nothing else: the console, and a terminal.

Say "Testnet" early. Everything here is Stellar Testnet; never imply otherwise.

---

## 0:00 – 0:25 · The problem

**On screen:** the landing page, top of the hero. Let the ink bars wipe once.

> Payroll has stayed off public blockchains for one reason: everyone would see
> what everyone earns. VeilPay runs payroll on Stellar anyway. Amounts are struck
> out for the public, and one auditor holds the key that opens them. Everything
> you're about to see is live on Stellar Testnet.

---

## 0:25 – 1:00 · The receipt, and who can read it

**On screen:** scroll to "And none of that was a mock-up." Click **Masked**, then
**Open with the auditor key**. Let the figures scramble into place.

> Here are real payouts this contract has made. Masked is what any block explorer
> shows. Now the auditor's key, applied in my browser — the key never touches a
> server. The figures resolve, and each one is checked against the commitment the
> chain has held since the payout. So the auditor isn't trusting me. They're
> verifying.

---

## 1:00 – 1:35 · A budget the chain enforces

**On screen:** Console → Payouts. Type an amount **over** the per-payout cap so
the quota bar shakes and turns crimson. Send it anyway.

> Payroll clerks and AI agents get a budget the Soroban contract enforces: a
> limit per payout, and a rolling twenty-four hour allowance held in hourly
> buckets, so splitting a payment can't slip past it. Watch what happens when I
> go over. The bar warns me — but that's just my browser being polite. Send it,
> and the refusal comes from the chain: error seven. The agent cannot talk the
> contract round.

---

## 1:35 – 2:15 · Hidden amounts that still add up

**On screen:** Payouts → **Sealed, with claim links**. Create a batch of three.
Then Explorer, showing the batch total and the solvency check re-running.

> This is the part I'm proudest of. In a sealed batch, only the total is public.
> Each person's amount is a Pedersen commitment on the BN254 curve — and because
> those commitments add up, the contract can prove the hidden parts sum to the
> total it's reserving, without learning any of them. No circuit. No trusted
> setup. No proving system. Forty-six thousand CPU instructions against a limit
> of a hundred million. And to be precise: this is not a zero-knowledge proof.
> The commitments simply add.

---

## 2:15 – 2:45 · Paid without a wallet

**On screen:** the voucher cards. Hover one to reveal the secret, copy it, open
`/claim` and claim with a passkey.

> Each slot becomes a bearer voucher. Send someone this link and they can claim
> it with a passkey — no wallet, no account, no XLM for fees. A sponsor covers
> the reserve. The employer never needs to know their address in advance.

---

## 2:45 – 3:10 · The money they actually spend

**On screen:** Payouts → **In another currency**. Pick ₦ tNGNC, enter 5000, show
the quote, send.

> Payroll should arrive in the currency people pay rent in. The treasury holds
> one asset; the contract buys the payout currency on Soroswap and settles in a
> single transaction. Five thousand naira, quoted backwards from what the
> contractor is owed. These are test tokens we issued — but the pool, the swap
> and the payout are real.

---

## 3:10 – 3:45 · Proof, and proof that outlives RSA

**On screen:** Console → Milestones. Create one with **Post-quantum**, settle it.

> Money can also be committed to a deliverable and released only against proof.
> And the attestor can sign with ML-DSA-65 — the lattice signature NIST
> standardised in FIPS 204 — verified natively by the Stellar host under
> Protocol 30. Its key is sixty-one times larger than an ed25519 key, which is
> the whole engineering problem: the contract commits to the key's hash, and the
> settler carries the key.

---

## 3:45 – 4:15 · An agent buying an API call

**On screen:** terminal. `npm run demo:x402`. Let it scroll.

> Agents don't just pay people, they pay for things. This is x402 — HTTP 402,
> Payment Required — settling on Stellar. The agent reads its remaining budget
> from the contract, is refused once locally and once on-chain, then pays, and
> the facilitator covers the fee. And then the part x402 has no field for: a
> receipt recording which project and which invoice, sealed to the auditor. x402
> publishes who paid whom. It never records why.

---

## 4:15 – 4:40 · What is not private

**On screen:** the landing page's "What stays private, and what does not" table.

> Payroll tools that overclaim privacy get people hurt, so here is the honest
> table. Named payouts have public amounts. The treasury balance is public. Only
> sealed batches hide amounts, and each one becomes visible when that slot is
> claimed. Everything we do hide, we hide for a reason we can show you.

---

## 4:40 – 5:00 · Close

**On screen:** Overview, the full ledger of amber seals.

> Thirty-nine contract functions, eighty-nine Rust tests, and every button here
> hitting a contract deployed on Stellar Testnet. Compliant confidential payroll
> for people and for agents. Thank you.

---

## If something fails on camera

- **A transaction hangs** — keep talking; Testnet settles in about five seconds
  but the RPC occasionally lags. Don't click twice.
- **The auditor tab shows nothing** — use `/console?tab=auditor&demo=1`, which
  loads the demo key automatically.
- **Admin actions are refused on the deployed URL** — that is correct and
  deliberate; demo the admin tab locally, where `VEILPAY_DEMO_ADMIN=1` is set.
- **The x402 demo cannot reach the seller** — it needs the web app running;
  point it elsewhere with `X402_RESOURCE=<url> npm run demo:x402`.

## Narration word counts

The narration is **628 words**: 4 minutes 11 seconds at 150 words a minute, or
3 minutes 48 at a brisker 165. The remaining fifty seconds are deliberate --
they are the gaps where you are clicking and a Testnet transaction is settling,
and a script with no slack in it always overruns.

If you still run long, cut **2:15 – 2:45** (claim links) first and
**3:10 – 3:45** (milestones) second. Never cut **4:15 – 4:40**: the honesty
table is the section that makes a judge trust everything before it.
