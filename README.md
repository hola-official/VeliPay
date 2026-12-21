# VeilPay

Policy-capped payroll and AI-agent payouts on Stellar, with receipts only an auditor can read.

Companies, DAOs and AI agents need to pay people from a shared treasury without handing anyone an unlimited key, and without publishing every invoice and role to the world. VeilPay is a Soroban contract that holds the treasury and lets an operator (a payroll clerk or an AI agent) pay out only within on-chain limits: a per-transaction cap, a rolling 24-hour cap, a recipient allowlist, and an instant admin kill switch. Every payout stores a hash commitment and a receipt encrypted to the auditor's X25519 key, so the auditor can rebuild an exact, verifiable ledger and export it for tax.

**Sealed batches** go further: the chain sees one total, and each payee gets a private claim link. The contract keeps a solvency reserve so every link is funded, and claims are gasless. A recipient with no wallet taps a passkey, gets a sponsored Stellar account, and the contract checks a one-time signature that binds the payment to that address.

**Live on Stellar Testnet:** [`CC443TA67GAEA5MASCIMCP2SVRB2RJCAHPM25CJUD4NSPG3RFUTDHKEL`](https://stellar.expert/explorer/testnet/contract/CC443TA67GAEA5MASCIMCP2SVRB2RJCAHPM25CJUD4NSPG3RFUTDHKEL). Accounts and transaction hashes are in [DEPLOYMENTS.md](DEPLOYMENTS.md).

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
| Sealed payee and per-person amount | Commitment + receipt sealed to the auditor | No, until claimed |
| Claimed slot: amount, destination, slot→batch | The claim's XLM transfer | **Yes**, but no name, role or invoice |
| Claim key (one-time ed25519) | Only in the claim link's URL fragment | No, never sent to the server |
| Treasury balance and amount reserved for claims | Contract state | Yes |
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
| `create_sealed_batch(operator, total, slots)` | operator | Reserve a public total for up to 20 unnamed payees (commitment + one-time claim key each) |
| `claim(slot_id, to, amount, salt, signature)` | nobody (claim-key signature) | Pay one slot; a sponsor submits and pays the fee |
| `close_expired_batch(batch_id)` | admin | After 30 days, release unclaimed funds |
| `update_auditor_key(new_pubkey)` | admin | Rotate the auditor key; records keep their key version |
| `get_audit_records`, `get_policy`, `get_remaining_budget`, `get_config`, `get_record_count`, `get_reserved`, `get_sealed_batches`, `get_batch_slots`, `get_slot`, `get_claim_digest` | — | Reads |

`max_per_tx` limits the whole batch, so splitting a payment doesn't get around it. `daily_cap` is a true rolling 24-hour window. Errors: `6` OperatorRevoked, `7` ExceedsMaxPerTx, `8` ExceedsDailyCap, `9` RecipientNotAllowed, `13` InsufficientTreasury, `16` AlreadyClaimed, `17` InvalidClaim, `18` ClaimExceedsBatch, `20` BatchExpired. The full list with hints is at `/docs#errors`.

## Sealed batches and claim links

- Per payee the employer's browser makes a 32-byte salt and a one-time ed25519 claim key. On-chain go `commitment = sha256("veilpay-claim-v1" ‖ amount i128 BE ‖ salt)`, the claim public key, and a receipt sealed to the auditor (payee, role, invoice, amount, salt).
- The link is `/claim#v1.<slot>.<seed>.<amount>.<salt>`. Browsers never send the fragment to the server. It is a bearer credential.
- `claim` checks the commitment and an ed25519 signature over `sha256("veilpay-claim-v1" ‖ contract ‖ slot ‖ to)`, so a relayer cannot redirect the payment. No `require_auth`, so the sponsor account submits it and pays the fee.
- Solvency: the total moves into `Reserved`; payouts and withdrawals can only use `balance − reserved`, and a batch can never pay more than its total.
- Passkey wallets: the WebAuthn PRF output is hashed into an ed25519 seed. The sponsor creates the account with sponsored reserves (0 XLM). The server co-signs only that exact 3-operation transaction.
- Limits, stated plainly: the batch total and the treasury are public; at claim time the amount and destination are public and linkable to the batch. The allowlist does not apply to sealed batches. Hiding which slot was claimed needs a ZK nullifier scheme (next milestone).

## Receipt format v1

Plaintext is JSON `{ recipient, amount, role, invoiceId, timestamp, salt }`. The commitment is `sha256(plaintext)`. The receipt is encrypted with an ephemeral X25519 key, HKDF-SHA256 (`veilpay-receipt-v1`) and AES-256-GCM, laid out as `ephPub ‖ nonce ‖ tag ‖ ciphertext`.

## For AI agents (MCP)

```json
{ "mcpServers": { "veilpay": { "command": "node", "args": ["packages/mcp-server/dist/mcp.js"] } } }
```

Tools: `check_budget`, `pay_contractor`, `list_audit_receipts`. A payment over the agent's caps comes back as `status: "rejected_by_contract"` with the contract's error code.

## Security notes

Everything here is **Testnet only**. Keys live in the Stellar CLI keystore and the gitignored `.env`. The demo wallet and demo view key exist so judges can try the app in one click; never use this setup with real funds.

## Roadmap: hidden amounts (Path A)

We evaluated OpenZeppelin's `stellar-confidential` (v0.8.0) as the settlement layer. Its spender delegation (`set_spender` / `confidential_transfer_from` / `revoke_spender`) is exactly a hidden-amount agent allowance with instant revocation. It ships no client implementation, though. The one public TypeScript client targets earlier circuits (its verification keys differ from v0.8.0) and has no spender flows. Settling through it is the next milestone once a conformant client exists. Until then VeilPay is honest about it: receipts are private, and amounts become public when money moves.

Next after that: a Groth16 (BN254) proof that a sealed batch's hidden amounts sum to its total and are each in range, and a nullifier-based claim so the chain cannot tell which slot was claimed. Soroban's BN254 host functions make the verifier cheap; the circuits need the circom/snarkjs toolchain.

## Submission

See [SUBMISSION.md](SUBMISSION.md) for the pitch and demo-video script. Full docs are served at `/docs`. The console deep-links to each section: `/console?tab=explorer`, `/console?tab=auditor&demo=1` (opens the receipts automatically). Agents can start from [`/skill.md`](apps/web/public/skill.md). The full system design is in [ARCHITECTURE.md](ARCHITECTURE.md).
