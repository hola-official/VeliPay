# Demo narration

Recorded against `http://localhost:3000`. Browser track: `docs/veilpay-walkthrough.webm` (1280×800).
Timestamps below are **measured from that recording**, not estimated.

- Browser track: **2:57**
- Narration: **519 words**, about **3:27** read at 150 wpm
- Finished cut, browser track plus the terminal insert: **3:31**
- Acts marked *cut to terminal* are not in the browser track; their real output is in `docs/demo-output/`.

Honesty beats are load-bearing — see `.claude/skills/veilpay-5min-demo/SKILL.md`. Never cut the last one.

## 0:00 · 1. The problem, on a live contract

> Payroll has stayed off public blockchains for one reason: everyone would see what everyone earns. VeilPay runs payroll on Stellar anyway. This is a contract deployed on Stellar Testnet, holding real test funds, and every number you are about to see is read from it live.

## 0:18 · 2. A sealed batch: hidden amounts that add up

> Here is the part I am proudest of. I am paying three people, and the chain will never learn what any one of them got. Each amount is a Pedersen commitment on the BN254 curve, and because those commitments add, the contract can prove the three hidden amounts sum to the total it is reserving — without learning any of them. No circuit. No trusted setup. No proving system. To be precise, this is not a zero-knowledge proof: the commitments simply add.

## 0:55 · 3. What a stranger sees

> This is the same batch as anyone reading Stellar sees it. One total: twenty-eight point seven five XLM. Three slots, and not one amount among them. The split across those three people is not on the ledger at all, and it never will be until each person claims. And the solvency check is not something you are taking from me — it just re-ran in your browser, against the commitments the chain is holding.

## 1:24 · 4. The auditor opens it, in their own browser

> One person can open these: the auditor. Their key decrypts the receipts here, in this browser — it is never sent anywhere. Watch the figures resolve. And each one is checked against the commitment the chain has held since the payout, so the auditor is not trusting me either. They are verifying. Then it exports as a CSV their accountant can actually file.

## 1:49 · 5. Paid in the money they actually spend

> None of this matters to a contractor who gets paid in a currency they cannot spend rent in. So the treasury holds one asset and the contract buys the payout currency on a real DEX, settling in a single transaction. Five thousand naira, quoted backwards from what the contractor is owed, not forwards from what the treasury holds. Money can also be committed to a deliverable and released only against a proof — and that proof can be signed with the lattice signature NIST standardised, which the Stellar host verifies natively.

## 2:26 · 6. Agents that cannot overspend  [cut to terminal]

Cut to a terminal clip of about **0:34**, recorded live. Source output: `docs/demo-output/demo-agent.txt` and `docs/demo-output/demo-x402.txt`. Re-run with `npm run demo:agent` and `npm run demo:x402` while screen-recording your terminal.

> Payroll is not only people paying people any more. This is an AI agent with its own key and its own budget. It checks what it has left, asks for more than its policy allows, and is refused — error seven, from the contract, not from a prompt that asked it nicely. Then it pays within its cap and that settles on Testnet. Agents also pay for things, not just people: this is x402, HTTP 402, settling on Stellar, with a facilitator covering the fee.

## 3:00 · 7. The tests, and what is not private

> Underneath all of it: thirty-nine contract functions, eighty-nine Rust tests, and resource-limit tests that assert the heaviest cryptography fits real mainnet limits, not generous test-only ones. And because payroll tools that overclaim privacy get people hurt, here is the honest table. Named payouts have public amounts. The treasury balance is public. Only sealed batches hide amounts, and each becomes visible when that slot is claimed. Everything we do hide, we hide for a reason we can show you.

## Stills

- `docs/screenshots/01-landing.png`
- `docs/screenshots/02-sealed-form.png`
- `docs/screenshots/03-claim-links.png`
- `docs/screenshots/04-public-explorer.png`
- `docs/screenshots/05-auditor-decrypted.png`
- `docs/screenshots/06-local-currency.png`
- `docs/screenshots/07-honest-table.png`
- `docs/screenshots/08-mechanisms.png`
- `docs/screenshots/claim.png`
- `docs/screenshots/console-auditor.png`
- `docs/screenshots/console-explorer.png`
- `docs/screenshots/console-mobile.png`
- `docs/screenshots/console-overview.png`
- `docs/screenshots/docs.png`
- `docs/screenshots/landing.png`
- `docs/screenshots/sealed-links.png`

