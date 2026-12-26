# VeilPay
### Compliant confidential payroll, treasury and AI-agent spend rails on Stellar

Payroll has stayed off public blockchains for one reason: everyone would see what everyone earns. VeilPay runs it anyway — a Soroban contract that pays people *and* autonomous agents from a shared treasury, under a budget the chain itself enforces, with the salary split kept off the public ledger and a single auditor holding the key that opens it.

**Everything below is deployed and running on Stellar Testnet.** Every button in the app calls the live contract; nothing is mocked.

| | |
|---|---|
| Payroll contract | `CDNHULRVJKX23XVVKXEKSQKQBSCHHJMEHCG7H46J7ZQWTQ7RIIQU56LG` |
| Post-quantum smart account | `CBR5TQWVJAAAW3JT6ZOND74CIRBC4HBVWJ3KGVPC7UXURIWDUFCJSL3N` |
| App | https://velipay.vercel.app |
| SDK | `@veilpay/sdk` on npm |

**39 contract functions · 35 typed error codes · 89 Rust tests · 45 SDK tests · 11 chapters of documentation**

---

## 1 · A budget the contract refuses to exceed

Giving a payroll clerk — or an AI agent — a treasury key normally means giving away everything. Here the authority is a policy the Soroban contract checks on every single call:

- **Per-payout cap**, applied to the *batch total*, so splitting a payment into pieces cannot slip past it.
- **A true rolling 24-hour allowance**, held in hourly buckets. It is never exceeded over any 24-hour span, and budget frees 24–25 hours later. Re-setting a policy does not erase recent spend.
- **A recipient allowlist**, so an agent can pay your contractors and nobody else.
- **Instant revocation**, effective on the very next transaction, because the contract checks it rather than a server.

Ask for more than the policy allows and the refusal is `ExceedsMaxPerTx (#7)`, raised by Soroban — not by the form. An agent cannot talk that number round, because it was never asking the interface.

**A solvency counter under all of it.** Money promised to an unclaimed slot or an open milestone is held in a `Reserved` figure, and payouts and withdrawals settle against *balance − reserved*. Money promised twice is money the contract will not let you spend.

## 2 · A receipt only your auditor can open

Every payout writes an encrypted receipt on-chain: recipient, amount, role, invoice, timestamp and salt. Encryption is an ephemeral **X25519** key agreed with the auditor's public key, run through **HKDF-SHA256**, sealing the receipt with **AES-256-GCM**.

The auditor decrypts **in their own browser** — the view key never reaches a server — and each receipt is checked against the SHA-256 commitment the chain has held since the payout. So the auditor is not trusting the employer. They are *verifying*, then exporting a CSV their accountant can file. Keys are versioned and rotatable; receipts already written stay readable with the old key, because rotating must not silently orphan your books.

## 3 · Hidden amounts that still add up

The part I am proudest of. In a **sealed batch** only the total is public. Each person's amount is a **Pedersen commitment on the BN254 G1 curve** — and because commitments add, the contract can verify

```
Σ commitments == total·G + blinding_sum·H
```

and reject anything else as `BatchNotBalanced (#22)`. The hidden amounts are *proven* to sum to exactly what the batch reserves, without the chain learning one of them. **No circuit, no trusted setup, no proving system** — roughly **46,500 CPU instructions** against a 100,000,000 mainnet limit, enforced by a test that uses real mainnet resource limits rather than generous test-only ones.

The generator `H` is derived by try-and-increment from `sha256("veilpay/pedersen/H/v1")`, so nobody — including us — knows its discrete log relative to `G`. The derivation is reproducible with a script and pinned by a unit test. Anyone can repeat the whole check: `verify_batch_sum` re-runs it on-chain, and the public Explorer re-runs it in the visitor's own browser.

## 4 · Paid without a wallet, and without a cent for fees

Each sealed slot becomes a **bearer claim link**. Send it to someone and they can take that slot and nothing else — the employer never needed their Stellar address in advance, which is the actual blocker for paying a new contractor abroad.

They open the link, tap a **WebAuthn PRF passkey**, and a sponsor creates their account with **sponsored reserves**. They hold zero XLM and pay no fee. `claim` takes no account signature at all: authority is the link's one-time ed25519 key signing over the destination, so a relayer can submit the transaction but can never redirect the money. Unclaimed batches expire after 30 days and the funds return.

**And a lost link is not lost money.** A claim key is generated in the browser and only its public half is ever sent, so by default a link nobody saved is gone — that slot is unclaimable by everyone, the employer included, until the batch expires. Two things fix that. The console refuses to let you leave the page with unsaved links, counting down as you copy them. And an optional **claim master** derives every claim key and blinding with `HKDF-SHA256` over `(master, ref, index)` instead of sampling them, so any link can be rebuilt from that one secret. The contract needed no change for this and got none: it has never seen more than the public key, and the bearer property is untouched — whoever holds a link still claims without asking anybody.

The reference cannot be the batch id, because the keys must exist before the transaction that assigns one; the console derives under the id the batch is expected to get, and recovery scans nearby references and checks each against the public keys the chain is already holding, so a match is proof rather than an assumption. The amount is not derived, because it is data and not a key — recovery asks for it and verifies that it reopens the on-chain commitment, refusing a wrong figure instead of handing back a link that would fail at the moment somebody tried to use it. `npm run demo:derive` proves the whole thing on the live contract: it seals a derived batch, throws the secrets away, rebuilds them from the master alone and claims with the rebuilt link.

## 5 · Money that waits for a proof

An amount can be committed to one deliverable. It is reserved and charged against the agent's caps **the moment it is promised**, so a contractor can see the money is there before starting and no other payout can spend it meanwhile.

The recipient is fixed at creation — and that is precisely what makes the release safe. Settling takes **no authorization whatsoever**, because a proof can release the money but can never redirect it, which lets a relayer pay the fee for someone with an empty account. Three kinds of proof:

- **Attestation** — a named attestor's ed25519 signature over the finished artifact. A CI bot signing a merged commit; an endpoint signing an x402 receipt.
- **Preimage** — the artifact itself, against a committed SHA-256 hash.
- **ML-DSA-65** — see below.

## 6 · Signatures a quantum computer cannot forge

The attestor can sign with **ML-DSA-65**, the lattice signature NIST standardised in **FIPS 204**, verified natively by the Stellar host under **Protocol 30 / CAP-87** via `env.crypto().ml_dsa_65_verify`. Cost: **3,015,726 CPU instructions** against the 100M mainnet limit, enforced by a resource-limit test.

A verifying key is 1,952 bytes — about **61× an ed25519 key** — and that is the whole engineering problem. The milestone stores only `sha256(public_key)` in its existing 32-byte commitment field; the settler carries the key and the contract checks it hashes to what was promised.

Alongside it, **`pq-account`**: a Soroban smart account whose `__check_auth` accepts exactly one signer type, ML-DSA-65, at **2,675,104 instructions**. Point VeilPay's operator or admin at it and that authority becomes post-quantum while the caps and revocation work unchanged. It has exactly one signer on purpose — an account accepting *either* ed25519 *or* ML-DSA is no safer than ed25519.

## 7 · Paid in the money they actually spend

None of the cryptography matters to a contractor paid in a currency they cannot pay rent in. The treasury holds one asset; the contract buys the payout currency on the **live Soroswap router** and settles in a single transaction, so nobody is half-paid at a stale rate.

It is quoted *backwards* — the contractor names what they are owed and the router works out the input, using `swap_tokens_for_exact_tokens`. `amount_in_max` bounds the treasury spend and is what the caps are checked against, because that is the only figure denominated in money the employer actually holds. Venues are admin-allowlisted as **(router, token_out) pairs** — the pair, because a DEX will sell a worthless token as readily as a good one.

## 8 · Built for agents, not just for people

An **MCP server** exposes eight tools to any MCP-capable agent — `check_budget`, `pay_contractor`, `list_audit_receipts`, `commit_milestone`, `prove_milestone`, `list_milestones`, `list_fx_venues`, `pay_in_currency` — plus a nine-verb CLI. Contract rejections come back as structured errors carrying a human-readable `hint` and a `retryable` flag, so an agent can reason about a refusal instead of retrying blindly.

**x402 (HTTP 402) settles on Stellar** through Soroban *authorization entries* rather than pre-signed transactions: the payer signs an entry for one SEP-41 transfer and a facilitator submits it and pays the fee. Both halves are built — a seller route priced at 0.05 XLM that settles *before* answering, and a buyer in the SDK. It runs against Coinbase's facilitator, which needs no API key, so a judge can run it cold.

And because the people integrating this increasingly are not people, the app serves a machine-readable agent guide at `/skill.md` and `/llms.txt`.

---

## What is *not* private

Payroll tools that overclaim privacy get people hurt, so plainly:

- **Named payouts have public amounts.** Settlement rides the standard Stellar Asset Contract, whose `transfer` event publishes the figure. A contract test documents exactly this. What stays private there is the receipt — role, invoice, memo.
- **The treasury balance is public.** It is an ordinary token balance on the contract's address. We do not claim a hidden treasury.
- **Only sealed batches hide amounts**, and each slot becomes visible when *that* slot is claimed — revealing nothing about the others.
- **The sum check constrains the sum, not each part.** A slot committed to a value outside the payable range still balances the arithmetic, but is unclaimable rather than profitable. Closing it needs a per-slot range proof (Groth16 over BN254) — the next milestone.
- **This is not a zero-knowledge proof.** The commitments simply add.
- **A claim master is a real secret.** It lives in the employer's browser and is never transmitted, because anywhere else could rebuild and spend every link they ever issued. Anyone with that device, or the downloaded copy, can do the same for slots still unclaimed. It is optional, and without it links are random and simply unrecoverable — that is the trade, and we state it in the UI rather than only here.
- **A proof is only as good as what stands behind it.** An attestation is worth the attestor's own check; a preimage proves only that the submitter knew the artifact.
- **Post-quantum here hardens the attestor's promise, not the network path.** The transaction carrying the settlement is still ed25519-signed, because Protocol 30 added in-contract verification, not a new envelope signature.

## Verify it yourself in two minutes

```bash
git clone https://github.com/hola-official/VeliPay && npm install

npm run demo:fast   # 2 demos, ~55s  — an agent refused by the contract,
                    #                  and a sealed payroll proven to add up
npm run demo:all    # all 7, ~3min   — the above plus pay-on-proof, a
                    #                  post-quantum settlement, a live USDC
                    #                  swap, a claim link rebuilt after being
                    #                  lost, and an agent buying an API call
```

Every one of them shows a **success and a refusal**, against the deployed
contract. A success alone would prove only that a payment system exists; a
refusal alone, that nothing can move. Together they show the limit is real and
enforced inside Soroban, where no frontend can reach it. (`demo:all` needs the
web app running for its last step, because the agent buys from this repo's own
seller route; it says so and skips that step if it is not up.)

## Tech

**Contract** — Rust, `soroban-sdk` 30, BN254 host functions for the commitment arithmetic, ML-DSA-65 host verification (Protocol 30), ed25519, SHA-256, SEP-41/SAC settlement, `__check_auth` smart account.

**Crypto in the clients** — X25519 ECDH, HKDF-SHA256, AES-256-GCM, Pedersen commitments, WebAuthn PRF passkeys, `@noble/*` and WebCrypto only.

**SDK** — TypeScript, `@stellar/stellar-sdk`, published to npm; reads the contract spec from the live chain, so redeploys need no regenerated bindings.

**Agents** — MCP TypeScript SDK, `@x402/core` + `@x402/stellar`.

**App** — Next.js 16 App Router, Tailwind 4, Freighter and a server-signed demo wallet, deployed on Vercel.

**Integrations** — Soroswap Testnet router, Coinbase and OpenZeppelin x402 facilitators.

## What's next

Per-slot **range proofs** (Groth16 over BN254) to constrain each hidden amount and not only their sum; **nullifier claims** so the chain cannot tell which slot was claimed; and **confidential-token settlement** via OpenZeppelin's `stellar-confidential` once a conformant client exists, which would hide named-payout amounts too.
