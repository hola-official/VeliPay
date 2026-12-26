# VeilPay — Stellar Hacks: Full Orbit submission

## One-liner
Confidential payroll on Stellar: pay people who have no wallet, keep each salary off the ledger, and still prove on-chain that every payout is funded and within the agent's budget.

## Problem
Teams want to let a payroll clerk or an AI agent pay contractors from a shared treasury. Today that means handing over a hot key with no limits, and publishing every invoice, role, memo and salary on a public ledger. Recipients need a funded wallet before they can be paid at all. Auditors then rebuild the books from spreadsheets nobody can verify.

## What VeilPay does
- **On-chain spend policy per operator.** Per-transaction cap (applied to the whole batch, so splitting cannot bypass it), true rolling 24-hour cap, recipient allowlist, and an instant admin revoke. All enforced by the Soroban contract, not the app.
- **Encrypted, verifiable receipts.** Each payout stores a commitment and a receipt encrypted to the auditor's X25519 key (HKDF + AES-256-GCM). The auditor decrypts in the browser and checks every receipt against its on-chain commitment, then exports a tax CSV.
- **Sealed batches.** A payroll run publishes one total. Who is paid and how much each stays off the ledger; each payee gets a private claim link instead.
- **Pay people with no wallet, and no XLM.** A recipient opens their link, taps a passkey, and a sponsor creates their Stellar account with sponsored reserves. They hold zero XLM and pay no fee. `claim` takes no account signature: authority is the link's one-time ed25519 key signing over the destination, so a relayer cannot redirect the money.
- **Proof that a sealed batch adds up.** Hiding the per-person amounts raises an obvious question: how does a payee know the batch is funded for *them*? Slot amounts are Pedersen commitments on BN254 G1, so the contract can add them without opening them, and it refuses any batch where `Σ commitments ≠ total·G + blinding_sum·H`. The hidden amounts are therefore proven to sum to the public total — spend caps enforced on figures the ledger cannot read — for about 46,500 CPU instructions against a 100,000,000 limit, with no proving system, no circuit and no trusted setup. Anyone can repeat the check: `verify_batch_sum` re-runs it on-chain and the Explorer re-runs it in the visitor's own browser.
- **Pay on proof, not on trust.** Money can be committed to a single deliverable: the amount is reserved and charged against the agent's caps the moment it is promised, so a contractor can see it is there before starting, and no other payout can spend it meanwhile. It is released by a proof — either a named attestor's ed25519 signature over the finished artifact (a CI bot signing a merged commit, an endpoint signing an x402 receipt), or the artifact itself. The recipient is fixed when the milestone is created, so settling needs **no authorization at all**: a proof releases the money but can never redirect it, which is what lets a relayer submit it and pay the fee for someone with an empty account.
- **Pay anyone in their own currency.** The treasury holds one asset; a contractor who wants another is owed an *exact* sum of it. VeilPay buys it on the live Soroswap Testnet router and pays, in a single transaction, so nobody is half-paid at a stale rate. Exchange-rate movement is the employer's cost, not the contractor's — and the agent's caps bind what the **treasury spends**, which is the only figure denominated in money the employer actually holds. Venues are allowlisted as (router, token) pairs, because an exchange will sell a worthless token as readily as a good one.
- **Built for agents.** An MCP server gives any MCP-capable agent `check_budget`, `pay_contractor`, `list_audit_receipts`, `commit_milestone`, `prove_milestone`, `list_milestones`, `list_fx_venues` and `pay_in_currency`. Over-limit payments come back as a contract rejection, with a hint and a `retryable` flag, that the agent can reason about.
- **One-click judging.** The web app has a pre-funded Testnet demo wallet (signed server-side, keys never reach the browser) as well as Freighter.

## What's live
- Contract on Testnet, with deploy, payout, revoke, sealed-batch, gasless-claim and agent transactions in [DEPLOYMENTS.md](DEPLOYMENTS.md) — including the calls the contract *rejected*.
- 89 Rust tests (80 in the payroll contract, 9 in the post-quantum smart account) and 45 SDK tests, CI on every push. Resource-limit tests assert the heaviest cryptography fits real mainnet limits, not generous test-only ones.

## Honest scope
- **Named payouts do not hide amounts.** Settlement goes through the standard XLM asset contract, whose `transfer` event shows the amount; a contract test documents exactly this. What is private there is the receipt: role, invoice, memo.
- **Sealed batches do hide the salary split**, and only the batch total is public. When one payee claims, that slot's amount and destination become public — and reveal nothing about the other slots.
- **The treasury balance is public.** It is an ordinary token balance on the contract address. We do not claim a hidden treasury.
- **The sum check constrains the sum, not each part.** A malicious employer could commit a slot to a value outside the payable range so the arithmetic still balances; that slot is then unclaimable rather than profitable, and `remaining` still caps the batch. Closing it properly needs a per-slot range proof — Groth16 over BN254, which Soroban verifies cheaply — and that is the next milestone, together with nullifier claims so the chain cannot tell which slot was claimed.
- **A proof is only as good as what is behind it.** An attestation says a named party vouched that the work landed — no more than that party's own check is worth. A preimage proves only that whoever submitted it knew the artifact, not that anything was delivered; it is a shared secret, and anyone who learns it can trigger the payment. We offer both because both match real workflows, and we say which is which in the UI and in the agent guide rather than calling either one "proof of work".
- **A cross-currency payout is a public trade.** The swap goes through a public DEX, so the rate and the amounts in it are visible. What stays private is the same as for any other payout: role, invoice and memo, in the sealed receipt.
- **One guarantee we cannot unit-test.** The contract authorizes the DEX to move exactly the quoted input to exactly the pool and nothing else. No Soroban test mode can check that — one mode grants it regardless, the other forbids asking — and we confirmed by experiment that deleting the authorization leaves every FX test green. Rather than assert a guarantee the test never checked, the test file says so, and `npm run demo:fx` against the real router is what proves it.
- **Milestone amounts are public.** The amount is a call argument and a token transfer at settlement. What stays private is the deliverable, role and invoice, in the sealed receipt.
- **Fully hidden amounts** need a confidential token as the settlement layer. We evaluated OpenZeppelin's `stellar-confidential` (v0.8.0): its spender allowances map directly onto VeilPay's agent caps, but it ships no client implementation, and the only public TypeScript client targets the earlier preview circuits, so its proofs would be rejected. A trustworthy integration did not fit the hackathon window.

## Tech
Soroban (Rust, soroban-sdk 30; BN254 host functions for the commitment arithmetic) · TypeScript SDK (@stellar/stellar-sdk, @noble crypto) · Next.js 16 + Tailwind 4 · WebAuthn PRF passkeys · MCP TypeScript SDK · Stellar CLI.

## Demo video script (about 3 minutes)
1. **Hook (15s).** "Giving an AI agent your treasury key is terrifying. VeilPay gives it a budget the blockchain enforces — and a payroll the blockchain cannot read."
2. **Landing to console (35s).** On the landing page flip the hero ledger from "Anyone" to "Your auditor". Open the console: Overview shows treasury, budget meter and policy. On Payouts, pay two contractors with the demo wallet and open the transaction on Stellar Expert.
3. **Cap enforcement (25s).** Enter 150 XLM, which is over the deployed 100 XLM per-payout limit. The preview warns; submitting fails with `ExceedsMaxPerTx (#7)` from the contract. Click "Revoke agent now", try again, get `OperatorRevoked (#6)`. Reinstate.
4. **Sealed payroll and a wallet-less claim (45s).** Switch Payouts to "Sealed, with claim links" and pay three people. The chain shows one total and three sealed strips. Open one claim link in a fresh browser, tap the passkey, and watch the money arrive in an account that never held a single XLM.
5. **The proof (25s).** On the Explorer, point at "Sealed amounts add up to the total — checked in your browser". Then show the terminal: `npm run demo:sealed` ends by trying to create a batch whose slots promise 8 XLM while declaring 5, and the contract rejects it with `BatchNotBalanced (#22)`. Nobody can over-promise a payroll, and nobody had to reveal a salary to prove it.
6. **Pay on proof (25s).** On Milestones, commit 3 XLM to "Ship the claim page" with a generated attestor. Overview shows the treasury reserved while nothing has been paid. Then `npm run demo:milestone`: a forged attestation is refused on-chain, the attestor's real signature over the artifact pays the contractor, and the receipt lands in the same auditor ledger.
7. **Another currency (25s).** On Payouts, switch to "In another currency". Ask to pay a contractor exactly 1 USDC: the panel quotes the live Soroswap pool — about 9 XLM — and says the treasury may spend up to 1% more. Send it; one transaction swaps and pays. Point out that the agent's 100 XLM cap applied to the XLM spent, not the dollar paid.
8. **Agent (20s).** `npm run demo:agent`: budget check, a paid payout with a tx link, then an over-cap payout rejected by the contract.
9. **Auditor (20s).** Click "Load Demo Auditor View Key". Receipts unscramble into amounts, each marked verified against its on-chain commitment. Export the tax CSV.
10. **Close (10s).** Live on Testnet, open source, MCP-ready. Next: per-slot range proofs and confidential-token settlement.

## Links
- Repo: https://github.com/hola-official/VeliPay
- SDK: https://www.npmjs.com/package/@veilpay/sdk
- Live app: https://velipay.vercel.app
- Video: <add video URL>  <!-- record with DEMO.md, then paste here -->
