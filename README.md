# VeilPay

Policy-capped payroll and AI-agent payouts on Stellar, with receipts only an auditor can read.

Companies, DAOs and AI agents need to pay people from a shared treasury without handing anyone an unlimited key, and without publishing every invoice and role to the world. VeilPay is a Soroban contract that holds the treasury and lets an operator (a payroll clerk or an AI agent) pay out only within on-chain limits: a per-transaction cap, a rolling 24-hour cap, a recipient allowlist, and an instant admin kill switch. Every payout stores a hash commitment and a receipt encrypted to the auditor's X25519 key, so the auditor can rebuild an exact, verifiable ledger and export it for tax.

**Sealed batches** go further: the chain sees one total, and each payee gets a private claim link. The contract keeps a solvency reserve so every link is funded, and claims are gasless. A recipient with no wallet taps a passkey, gets a sponsored Stellar account, and the contract checks a one-time signature that binds the payment to that address.

Those per-person amounts are hidden, but they are not unchecked: each is a Pedersen commitment, and the contract **adds the commitments up and refuses any batch whose hidden amounts do not sum to the total it reserves** — spend caps enforced on figures the ledger cannot read. Anyone can re-run that check, and it needs no proving system or trusted setup.

**Demo video (5:36):** https://youtu.be/Uw_U8ZluXbc — every transaction in it is real, on Testnet.

**Live on Stellar Testnet:** [`CDNHULRVJKX23XVVKXEKSQKQBSCHHJMEHCG7H46J7ZQWTQ7RIIQU56LG`](https://stellar.expert/explorer/testnet/contract/CDNHULRVJKX23XVVKXEKSQKQBSCHHJMEHCG7H46J7ZQWTQ7RIIQU56LG). Accounts and transaction hashes are in [DEPLOYMENTS.md](DEPLOYMENTS.md).

## Quickstart

Requires Node 22 (tested on 20.20 as well), npm, and for the contract: Rust with `wasm32v1-none` and the Stellar CLI.

```bash
npm install
cp .env.example .env        # fill in, or run `npm run deploy:testnet` to create everything
npm run dev                 # http://localhost:3000 (landing), /console (the app)
```

```bash
npm run demo:agent          # agent pays a contractor, then the contract rejects an over-cap payment
npm run demo:sealed         # sealed batch, sponsored 0-XLM account, gasless claim, replay refused
npm test                    # SDK tests (receipts, claim links, errors)
cd contracts && cargo test  # 30 contract tests
```


## Screenshots

| Landing | Console overview | Public explorer |
|---|---|---|
| ![Landing](docs/screenshots/landing.png) | ![Overview](docs/screenshots/console-overview.png) | ![Explorer](docs/screenshots/console-explorer.png) |

| Sealed batch and claim links | Claim with a passkey | Auditor portal |
|---|---|---|
| ![Claim links](docs/screenshots/sealed-links.png) | ![Claim](docs/screenshots/claim.png) | ![Auditor](docs/screenshots/console-auditor.png) |

All data is live from the Testnet contract.

## The walkthrough

`npm run demo:record` drives Chrome through the whole product against the live
Testnet contract and records it. It writes the browser track to
`docs/veilpay-walkthrough.webm`, a still per act to `docs/screenshots/`, and
`DEMO_SCRIPT.md` — narration with the **measured** timestamp of each act, so a
voiceover can be read in one take.

The run makes real Testnet writes: a sealed batch, an agent payout, an on-chain
refusal and an x402 settlement. Pass `--no-write` to rehearse the camera moves
without spending anything.

| 1. The problem, on a live contract | 2. A sealed batch | 3. What a stranger sees |
|---|---|---|
| ![Landing](docs/screenshots/01-landing.png) | ![Sealed batch](docs/screenshots/02-sealed-form.png) | ![Public explorer](docs/screenshots/04-public-explorer.png) |

| 4. The auditor opens it | 5. Paid in local currency | 6. What is not private |
|---|---|---|
| ![Auditor](docs/screenshots/05-auditor-decrypted.png) | ![Local currency](docs/screenshots/06-local-currency.png) | ![Honest table](docs/screenshots/07-honest-table.png) |

The video is not committed — it is ~19 MB a take and rebuilt on demand. Two acts
are terminal rather than browser (`npm run demo:agent`, `npm run demo:x402`),
because Playwright records a browser context and not a desktop;
`DEMO_SCRIPT.md` marks where to cut to them and keeps their real output under
`docs/demo-output/`.

## What's in the repo

| Path | What it is |
|---|---|
| `contracts/veilpay` | Soroban contract (Rust): treasury, spend policies, payouts, audit records |
| `packages/sdk` | TypeScript SDK: contract client, receipt encryption, auditor decryption, typed errors with agent-readable hints |
| `packages/mcp-server` | MCP server (stdio) and `veilpay` CLI for AI agents |
| `apps/web` | Next.js app: landing page (`/`), operator console (`/console`: Overview, Payouts, Public explorer, Auditor), claim page (`/claim`), docs (`/docs`). Serves the agent guide at `/skill.md` and `/llms.txt` |
| `examples/` | A plain-Node agent loop and a Claude Desktop MCP config |
| `ARCHITECTURE.md` | Roles, payout flow, receipt format, failure modes, privacy table |
| `scripts/deploy-testnet.mjs` | One command: fund accounts, deploy, pay, prove the caps reject, write DEPLOYMENTS.md |
| `scripts/sealed-demo.mjs` | Sealed batch, sponsored account creation, gasless claim, replay check, auditor check; appends to DEPLOYMENTS.md |

## Architecture

```text
 Employer / AI agent ──► Web app or MCP server ──► VeilPay contract (Soroban) ──► XLM asset contract
        │                   seal receipt to             checks policy, stores          moves funds
        │                   auditor X25519 key          commitment + ciphertext
        ▼
 Auditor ◄── reads audit records from the chain, decrypts in the browser, checks sha256 == commitment
```

## What's on-chain vs. client-side

| Thing | Where | Visible to the public? |
|---|---|---|
| Spend caps, allowlist, revocation | Enforced by the contract | Yes (policy is public state) |
| Recipient address | Contract record and transfer | Yes |
| Payout amount (named payouts) | Transaction arguments and the XLM `transfer` event | **Yes, in this version** |
| Sealed batch total | Contract state, checked against the caps | Yes |
| Sealed payee and per-person amount | Pedersen commitment + receipt sealed to the auditor | No, until that slot is claimed |
| That the sealed amounts sum to the batch total | Checked on-chain against the commitments | Yes — provable by anyone, and reveals no amount |
| Claimed slot: amount, destination, slot→batch | The claim's XLM transfer | **Yes**, but no name, role or invoice |
| Claim key (one-time ed25519) | Only in the claim link's URL fragment | No, never sent to the server |
| Treasury balance and the amount already promised | Contract state | Yes |
| Role, invoice id, timestamp, salt | Encrypted receipt stored on-chain | No, only the auditor key opens it |
| Receipt commitment (sha256) | Stored on-chain | Yes, but reveals nothing without the receipt |
| Receipt encryption | Client (SDK, web server or agent) | — |
| Receipt decryption and verification | Auditor's browser only | — |
| Demo wallet signing | Web server (`/api/demo`), Testnet keys from `.env` | — |

**Honest limitation.** Settlement uses the standard Stellar Asset Contract, so amounts are public. A contract test (`veilpay_events_hide_amount_but_sac_settlement_does_not`) checks exactly this. Hiding amounts needs a confidential token as the settlement layer. OpenZeppelin's audited `stellar-confidential` (v0.8.0) provides Pedersen-committed balances, auditor ciphertexts and spender allowances, and is the planned next step. Its own docs note that its proofs are not yet zero-knowledge.

## Contract interface

| Function | Who signs | What it does |
|---|---|---|
| `initialize(admin, token, auditor_pubkey)` | admin | One-time setup |
| `set_spend_policy(operator, max_per_tx, daily_cap, allowed_recipients)` | admin | Create, change or reinstate an operator |
| `revoke_operator(operator)` | admin | Instantly block all payouts by an operator |
| `deposit_treasury(from, amount)` | anyone | Fund the treasury |
| `withdraw_treasury(to, amount)` | admin | Recover funds |
| `execute_confidential_payout(operator, batch)` | operator | Pay up to 20 recipients atomically |
| `create_sealed_batch(operator, total, slots, blinding_sum)` | operator | Reserve a public total for up to 20 unnamed payees (commitment + one-time claim key each). Refused unless the hidden amounts sum to the total |
| `claim(slot_id, to, amount, blinding, signature)` | nobody (claim-key signature) | Pay one slot; a sponsor submits and pays the fee |
| `close_expired_batch(batch_id)` | admin | After 30 days, release unclaimed funds |
| `create_milestone(operator, recipient, amount, kind, expect, commitment, ciphertext)` | operator | Commit money to one deliverable; reserved and capped at once, paid only against a proof |
| `settle_with_attestation(milestone_id, artifact, signature)` | nobody (attestor signature) | Release a milestone on the named attestor's signature over the artifact |
| `settle_with_preimage(milestone_id, artifact)` | nobody (the artifact is the proof) | Release a milestone by presenting the artifact itself |
| `close_expired_milestone(milestone_id)` | admin | After 90 days, return an unproven milestone's funds to the treasury |
| `set_fx_venue(router, token_out)` / `remove_fx_venue(router, token_out)` | admin | Allow, or stop, buying one token at one DEX router |
| `execute_fx_payout(operator, router, path, amount_in_max, batch, deadline)` | operator | Buy the payout currency and pay the batch in one transaction |
| `update_auditor_key(new_pubkey)` | admin | Rotate the auditor key; records keep their key version |
| `get_audit_records`, `get_policy`, `get_remaining_budget`, `get_config`, `get_record_count`, `get_reserved`, `get_sealed_batches`, `get_batch_slots`, `get_slot`, `get_claim_digest`, `commit_amount`, `verify_batch_sum`, `get_milestone`, `get_milestones`, `get_milestone_count`, `get_attestation_digest`, `get_fx_venues`, `quote_fx_payout` | — | Reads |

`max_per_tx` limits the whole batch, so splitting a payment doesn't get around it. `daily_cap` is a true rolling 24-hour window. Errors: `6` OperatorRevoked, `7` ExceedsMaxPerTx, `8` ExceedsDailyCap, `9` RecipientNotAllowed, `13` InsufficientTreasury, `16` AlreadyClaimed, `17` InvalidClaim, `18` ClaimExceedsBatch, `20` BatchExpired. The full list with hints is at `/docs/errors`.

## Sealed batches and claim links

- Per payee the employer's browser makes a random blinding factor and a one-time ed25519 claim key. On-chain go `commitment = amount·G + blinding·H` on BN254 G1, the claim public key, and a receipt sealed to the auditor (payee, role, invoice, amount, blinding).
- The link is `/claim#v2.<slot>.<seed>.<amount>.<blinding>`. Browsers never send the fragment to the server. It is a bearer credential.
- `claim` opens the commitment and checks an ed25519 signature over `sha256("veilpay-claim-v1" ‖ contract ‖ slot ‖ to)`, so a relayer cannot redirect the payment. No `require_auth`, so the sponsor account submits it and pays the fee.
- Solvency: the total moves into `Reserved`; payouts and withdrawals can only use `balance − reserved`.
- Passkey wallets: the WebAuthn PRF output is hashed into an ed25519 seed. The sponsor creates the account with sponsored reserves (0 XLM). The server co-signs only that exact 3-operation transaction.
- Limits, stated plainly: the batch total and the treasury are public; at claim time that slot's amount and destination are public and linkable to the batch, though they say nothing about the other slots. The allowlist does not apply to sealed batches. Hiding which slot was claimed needs a ZK nullifier scheme (next milestone).

## Proving a sealed batch adds up

Hiding the per-person amounts creates a problem of its own: how does a recipient know the batch is actually funded for them? Without a check, an employer could seal slots promising 800 XLM into a batch reserving 500. Early claimants would be paid in full and the shortfall would surface only when a late claimant found the batch empty — and no recipient could tell in advance.

Pedersen commitments are additively homomorphic, so the contract can check a batch without opening it:

```
Σ commitmentᵢ  ==  total·G + blinding_sum·H
```

`create_sealed_batch` takes `blinding_sum = Σ blindingᵢ` and refuses the batch with `22 BatchNotBalanced` unless that holds. Because `H` is derived from a hash rather than from `G`, nobody knows `logG(H)`, so the only way to satisfy the equation is for the hidden amounts to really sum to the declared total. `claim` opens the very same commitment, so the amounts proven to add up are exactly the ones that can be claimed.

This costs about 46,500 CPU instructions for a full 20-slot batch, against a 100,000,000 limit — no proving system, no trusted setup, no circuit. And it is reproducible: `verify_batch_sum(batch_id)` re-runs it on-chain, and the Explorer re-runs it in your own browser from public data.

`H` is `sha256("veilpay/pedersen/H/v1" ‖ 0u32be)` mapped to the curve by try-and-increment; `node scripts/derive-pedersen-h.mjs` reproduces the constant that `pedersen.rs` and the SDK both pin.

**What this does not prove.** The check constrains the sum, not each part. A malicious employer could commit a slot to a field element outside the sensible range so the arithmetic still balances; that slot is then unclaimable rather than profitable, since the value is not representable as a payout and `remaining` still caps the batch. Closing it properly needs a per-slot range proof, which is the next piece of work.

## Pay-on-proof milestones

A milestone is money committed to one deliverable. `create_milestone` reserves the amount and charges it against the agent's caps immediately, so a contractor can see the money is there before starting and no other payout can spend it meanwhile. It leaves the treasury only when a proof arrives.

The recipient is fixed at creation, and that is what makes the rest safe: settling needs **no authorization at all**. A proof releases the money but can never redirect it, so anyone may submit one — including a relayer paying the fee for a contractor with an empty account.

Three kinds of proof, chosen per milestone:

| Kind | `expect` stores | Released by | What it actually proves |
|---|---|---|---|
| `Attestation` | an attestor's ed25519 public key | that attestor's signature over `sha256("veilpay-attest-v1" ‖ contract ‖ milestone_id ‖ artifact)` | a named party vouches the work landed — as good as that party's own check, no better |
| `Preimage` | `sha256(artifact)` | presenting the artifact | that the sender knew the artifact. **Not** that any work was delivered |
| `MlDsaAttestation` | `sha256(attestor ML-DSA-65 public key)` | that attestor's post-quantum signature over the same digest | the same as `Attestation`, by a key a quantum attacker cannot forge |

The digest names the contract and the milestone, so an attestation cannot be replayed onto another milestone or another deployment, and it covers the artifact, so a signature for one deliverable cannot release a milestone by presenting another. Prefer attestation where the distinction matters; a preimage is a shared secret, and anyone who learns it can trigger the payment.

Settling writes an ordinary audit record, so a milestone payment lands in the same ledger as every other payout and the auditor needs no separate export. The artifact that released it is stored on the milestone, tying the payment to the work. Unproven after 90 days, the admin reclaims the funds with `close_expired_milestone`; the operator's spent budget is not refunded, because the money was withheld from other payouts for that whole window.

```bash
npm run demo:milestone   # commit, forge an attestation (refused), attest properly, pay; then the preimage kind
```

### Post-quantum attestations

An attestor key can sit in a CI system for years, so it is a fair place to want a signature a quantum computer cannot forge. `ProofKind::MlDsaAttestation` takes an **ML-DSA-65** signature — the lattice scheme NIST standardised in [FIPS 204](https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.204.pdf) — which the host verifies natively under **Protocol 30** ([CAP-87](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0087.md)). Nothing else about the flow changes: the recipient is still fixed at creation, so the proof still cannot redirect the payment.

A verifying key is 1952 bytes and `expect` holds 32, so the milestone commits to `sha256(key)` and the settler presents the key alongside the signature; the contract checks the hash before it checks anything else, and answers **#35 `MlDsaKeyMismatch`** when the key is not the attestor the employer named. Signatures are made under the context string `veilpay-mldsa-v1`, so a signature made for another project on Stellar will not verify here and ours will not verify there.

**What this does not do:** the transaction carrying the settlement is still signed with ed25519, as every Stellar transaction is — Protocol 30 added in-contract verification, not a new envelope signature. This hardens the attestor's promise, not the network path.

There is also **`contracts/pq-account/`**: a contract account whose `__check_auth` accepts one ML-DSA-65 signer and nothing else. Make it VeilPay's operator or admin and that authority is post-quantum, while the spend caps and instant revocation go on working — the contract never knows which scheme authorised the call. It has exactly one signer on purpose: an account that accepts *either* ed25519 *or* ML-DSA for the same action is no safer than ed25519, because an attacker who can forge the weaker signature never touches the stronger one.

```bash
npm run demo:pq          # commit, forge (refused), wrong attestor (#35), ed25519 (#27), then pay on the real attestation
```

## Testing it

[`TESTING.md`](TESTING.md) walks through every feature: what it is in plain language, why it is built the way it is, and the exact commands to verify it, with what you should see. Start there if you are reviewing this.

## Paying in another currency

The treasury holds one asset. A contractor who wants another is owed an *exact* sum of it, so the swap is quoted backwards: name the output, and bound what the treasury may spend to get it. `execute_fx_payout` buys the payout currency and pays the batch in a single transaction — nobody is half-paid at a stale rate.

That shape puts exchange-rate risk on the employer, which is where it belongs: a contractor who asked for 1,200 of their own currency receives 1,200 of it. `amount_in_max` is the employer's protection — anything dearer is refused with `FxQuoteTooExpensive (#33)` rather than quietly overpaid, because the rate is re-read off the pool when the transaction lands.

The spend policy is checked against `amount_in_max`, not the payout: it is the only figure in money the employer actually holds. What is charged against the rolling budget afterwards is what the swap really cost.

Venues are allowlisted by the admin as `(router, token_out)` pairs. The pair is one decision because a real exchange will sell a worthless token as readily as a good one; given it, the route in between cannot hurt the treasury, since the router guarantees an exact output for at most the bound. On Testnet this is the live [Soroswap](https://docs.soroswap.finance/) router, called directly on-chain — no API key and no off-chain quote service.

The router pulls the input *from VeilPay* and returns the output to it, so VeilPay authorizes a transfer another contract makes on its behalf — scoped to exactly the one pool, token and amount the swap needs. A venue that took the money without delivering is caught by a balance check before anyone is paid.

```bash
npm run demo:fx   # allowlist Soroswap, quote, refuse two bad venues, then buy and pay in one transaction
```

## Receipt format v1

Plaintext is JSON `{ recipient, amount, role, invoiceId, timestamp, salt }`. The commitment is `sha256(plaintext)`. The receipt is encrypted with an ephemeral X25519 key, HKDF-SHA256 (`veilpay-receipt-v1`) and AES-256-GCM, laid out as `ephPub ‖ nonce ‖ tag ‖ ciphertext`.

## For AI agents (MCP)

```json
{ "mcpServers": { "veilpay": { "command": "node", "args": ["packages/mcp-server/dist/mcp.js"] } } }
```

Tools: `check_budget`, `pay_contractor`, `list_audit_receipts`, `commit_milestone`, `prove_milestone`, `list_milestones`, `list_fx_venues`, `pay_in_currency`. A payment over the agent's caps comes back as `status: "rejected_by_contract"` with the contract's error code.

## Security notes

Everything here is **Testnet only**. Keys live in the Stellar CLI keystore and the gitignored `.env`. The demo wallet and demo view key exist so judges can try the app in one click; never use this setup with real funds.

## Roadmap: hidden amounts (Path A)

We evaluated OpenZeppelin's `stellar-confidential` (v0.8.0) as the settlement layer. Its spender delegation (`set_spender` / `confidential_transfer_from` / `revoke_spender`) is exactly a hidden-amount agent allowance with instant revocation. It ships no client implementation, though. The one public TypeScript client targets earlier circuits (its verification keys differ from v0.8.0) and has no spender flows. Settling through it is the next milestone once a conformant client exists. Until then VeilPay is honest about it: receipts are private, and amounts become public when money moves.

Next after that: a Groth16 (BN254) **range** proof so each hidden slot amount is provably in range, not just the sum (see "Proving a sealed batch adds up" above for the gap this closes), and a nullifier-based claim so the chain cannot tell which slot was claimed. Soroban's BN254 host functions make the verifier cheap — `references/soroban-examples/groth16_verifier` is 67 lines — and the circuit can be built with Arkworks in Rust, so no circom toolchain is needed.

## Submission

See [SUBMISSION.md](SUBMISSION.md) for the pitch and demo-video script. Full docs are served at `/docs`. The console deep-links to each section: `/console?tab=explorer`, `/console?tab=auditor&demo=1` (opens the receipts automatically). Agents can start from [`/skill.md`](apps/web/public/skill.md). The full system design is in [ARCHITECTURE.md](ARCHITECTURE.md).
