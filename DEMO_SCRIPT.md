# Demo narration

Recorded against `http://localhost:3000`. Browser track: `docs/veilpay-walkthrough.webm` (1280×800).
Timestamps below are **measured from that recording**, not estimated.

- Browser track: **7:52**
- Narration: **1199 words**, about **7:59** read at 150 wpm
- Finished cut, browser track plus the terminal insert: **8:26**
- Acts marked *cut to terminal* are not in the browser track; their real output is in `docs/demo-output/`.

Honesty beats are load-bearing — see `.claude/skills/veilpay-5min-demo/SKILL.md`. Never cut the last one.

## 0:00 · 1. The problem, on a live contract

> Payroll has stayed off public blockchains for one reason: everyone would see what everyone earns. VeilPay runs payroll on Stellar anyway. This is a contract deployed on Stellar Testnet, holding real test funds, and every number you are about to see is read from it live.

## 0:18 · 2. The mechanism, in four movements

> Before any of it runs, here is the whole mechanism on one page, in four movements. What the chain will not let you do: a budget it refuses to exceed, and money promised twice that it will not let you spend. What the ledger is not allowed to see: a receipt only your auditor opens, hidden amounts that still add up, and a slot claimable by someone with no wallet at all. Money that waits for proof, including a signature a quantum computer cannot forge. And last, who is actually doing the spending: an agent that cannot overspend, and an agent paying for the data it needs.

## 1:01 · 3. The treasury, and what is already promised

> This is the console. The treasury balance is public — it is an ordinary balance on the contract's own address, and we never pretend otherwise. What matters is the line under it: the part already reserved against promises nobody has claimed yet. The contract subtracts that before it will let another payout through, so money promised twice is money you cannot spend. Under that, the agent's own policy: a limit per payout, and a rolling twenty-four hour budget.

## 1:32 · 4. A budget the contract refuses to exceed

> An ordinary named payout, and a deliberate mistake. The per-payout limit is a hundred XLM, so I will ask for a hundred and fifty. The bar turns red — but that is only my own browser being polite, and a form can always be bypassed. So send it anyway, and watch where the refusal actually comes from: error seven, ExceedsMaxPerTx, raised by the Soroban contract. An agent cannot talk that number round, because it was never asking the interface.

## 2:04 · 5. A sealed batch: hidden amounts that add up

> Here is the part I am proudest of. I am paying three people, and the chain will never learn what any one of them got. Each amount is a Pedersen commitment on the BN254 curve, and because those commitments add, the contract can prove the three hidden amounts sum to the total it is reserving — without learning any of them. No circuit. No trusted setup. No proving system. To be precise, this is not a zero-knowledge proof: the commitments simply add.

## 3:03 · 6. Claimed by someone with no wallet

> Sealing produced three links, one a person. A link is a bearer voucher: whoever holds it can take that slot and nothing else. The employer never had to know their Stellar address in advance, which is the actual blocker for paying a new contractor abroad. This is the page they land on. They can claim with a passkey — no wallet, no account, and no XLM of their own for the fee, because a sponsor covers the reserve. I am not completing it here: a passkey needs a real person touching a real authenticator, and I would rather show you the page than fake the tap.

## 3:46 · 7. What a stranger sees

> This is the same batch as anyone reading Stellar sees it. One total: twenty-eight point seven five XLM. Three slots, and not one amount among them. The split across those three people is not on the ledger at all, and it never will be until each person claims. And the solvency check is not something you are taking from me — it just re-ran in your browser, against the commitments the chain is holding.

## 4:15 · 8. The auditor opens it, in their own browser

> One person can open these: the auditor. Their key decrypts the receipts here, in this browser — it is never sent anywhere. Watch the figures resolve. And each one is checked against the commitment the chain has held since the payout, so the auditor is not trusting me either. They are verifying. Then it exports as a CSV their accountant can actually file.

## 4:40 · 9. Paid in the money they actually spend

> None of this matters to a contractor who gets paid in a currency they cannot spend rent in. So the treasury holds one asset and the contract buys the payout currency on a real DEX, settling in a single transaction. Five thousand naira, quoted backwards from what the contractor is owed, not forwards from what the treasury holds. Money can also be committed to a deliverable and released only against a proof — and that proof can be signed with the lattice signature NIST standardised, which the Stellar host verifies natively.

## 5:17 · 10. Money that waits for a proof

> Money can also be committed to one deliverable and released only against proof. The amount is reserved and charged to the budget the moment it is committed, so the contractor can see it is there and no other payout can spend it. The recipient is fixed at that moment too, and that is what makes the next part safe: settling takes no authorisation at all, because a proof can release the money but can never redirect it. A relayer can pay the fee. Three kinds of proof: an attestor's signature, a hash preimage, or ML-DSA-65 — the lattice signature NIST standardised in FIPS 204, verified natively by the Stellar host. Its key is sixty-one times the size of an ed25519 key, which is the whole engineering problem: the contract stores only the key's hash and the settler carries the key.

## 6:13 · 11. Revocation, and the limits of the demo

> The admin side: set an agent's caps, change which addresses it may pay, rotate the auditor's key, and revoke an operator outright. Revocation takes effect on the very next transaction, because the contract checks it rather than a server. One honest note. These controls are refused on the deployed site, deliberately — the demo signs with the admin key, so leaving them open in public would let any visitor drain the treasury. They work here, locally, where the flag is set.

## 6:45 · 12. Eleven chapters, and a guide written for agents

> None of this is worth much if nobody can build on it. Eleven chapters of documentation, every one of them matching the contract that is actually deployed — the spending policy, receipts, sealed batches, milestones, cross-currency, post-quantum, the error codes with the reason each one fires, the full API and the SDK. And because the people integrating this increasingly are not people: a machine-readable guide at slash skill dot md, so an agent can read how to pay through VeilPay without a human translating the docs for it first.

## 7:21 · 13. Agents that cannot overspend  [cut to terminal]

Cut to a terminal clip of about **0:34**, recorded live. Source output: `docs/demo-output/demo-agent.txt` and `docs/demo-output/demo-x402.txt`. Re-run with `npm run demo:agent` and `npm run demo:x402` while screen-recording your terminal.

> Payroll is not only people paying people any more. This is an AI agent with its own key and its own budget. It checks what it has left, asks for more than its policy allows, and is refused — error seven, from the contract, not from a prompt that asked it nicely. Then it pays within its cap and that settles on Testnet. Agents also pay for things, not just people: this is x402, HTTP 402, settling on Stellar, with a facilitator covering the fee.

## 7:55 · 14. The tests, and what is not private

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
- `docs/screenshots/10-mechanism.png`
- `docs/screenshots/11-overview.png`
- `docs/screenshots/12-over-cap.png`
- `docs/screenshots/13-cap-refused.png`
- `docs/screenshots/14-vouchers.png`
- `docs/screenshots/15-claim-page.png`
- `docs/screenshots/16-milestones.png`
- `docs/screenshots/17-admin.png`
- `docs/screenshots/18-docs.png`
- `docs/screenshots/19-docs-errors.png`
- `docs/screenshots/20-agent-guide.png`
- `docs/screenshots/claim.png`
- `docs/screenshots/console-auditor.png`
- `docs/screenshots/console-explorer.png`
- `docs/screenshots/console-mobile.png`
- `docs/screenshots/console-overview.png`
- `docs/screenshots/docs.png`
- `docs/screenshots/landing.png`
- `docs/screenshots/sealed-links.png`

