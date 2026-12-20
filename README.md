# VeilPay

Policy-capped payroll and AI-agent payouts on Stellar, with receipts only an auditor can read.

Companies, DAOs and AI agents need to pay people from a shared treasury without handing anyone an unlimited key, and without publishing every invoice and role to the world. VeilPay is a Soroban contract that holds the treasury and lets an operator (a payroll clerk or an AI agent) pay out only within on-chain limits: a per-transaction cap, a rolling 24-hour cap, a recipient allowlist, and an instant admin kill switch. Every payout stores a hash commitment and a receipt encrypted to the auditor's X25519 key, so the auditor can rebuild an exact, verifiable ledger and export it for tax.

**Live on Stellar Testnet:** [`CDNDJAOOLDA3CT6FUJZGXQ5TJTOERXZJ5IPDHZXLBIWFKZEOE644TDJJ`](https://stellar.expert/explorer/testnet/contract/CDNDJAOOLDA3CT6FUJZGXQ5TJTOERXZJ5IPDHZXLBIWFKZEOE644TDJJ). Accounts and transaction hashes are in [DEPLOYMENTS.md](DEPLOYMENTS.md).

## Quickstart

Requires Node 22 (tested on 20.20 as well), npm, and for the contract: Rust with `wasm32v1-none` and the Stellar CLI.

```bash
npm install
cp .env.example .env        # fill in, or run `npm run deploy:testnet` to create everything
npm run dev                 # http://localhost:3000 (landing), /console (the app)
```

```bash
npm run demo:agent          # agent pays a contractor, then the contract rejects an over-cap payment
npm test                    # SDK receipt tests
cd contracts && cargo test  # 19 contract tests
```


## Screenshots

| Employer & agent policy | Public explorer | Auditor portal |
|---|---|---|
| ![Employer](docs/screenshots/employer.png) | ![Explorer](docs/screenshots/explorer.png) | ![Auditor](docs/screenshots/auditor.png) |

All data is live from the Testnet contract.

## What's in the repo

| Path | What it is |
|---|---|
| `contracts/veilpay` | Soroban contract (Rust): treasury, spend policies, payouts, audit records |
| `packages/sdk` | TypeScript SDK: contract client, receipt encryption, auditor decryption, typed errors with agent-readable hints |
| `packages/mcp-server` | MCP server (stdio) and `veilpay` CLI for AI agents |
| `apps/web` | Next.js app: landing page (`/`) and operator console (`/console`: Overview, Payouts, Public explorer, Auditor). Serves the agent guide at `/skill.md` and `/llms.txt` |
| `examples/` | A plain-Node agent loop and a Claude Desktop MCP config |
| `ARCHITECTURE.md` | Roles, payout flow, receipt format, failure modes, privacy table |
| `scripts/deploy-testnet.mjs` | One command: fund accounts, deploy, pay, prove the caps reject, write DEPLOYMENTS.md |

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
| Payout amount | Transaction arguments and the XLM `transfer` event | **Yes, in this version** |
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
| `update_auditor_key(new_pubkey)` | admin | Rotate the auditor key; records keep their key version |
| `get_audit_records`, `get_policy`, `get_remaining_budget`, `get_config`, `get_record_count` | — | Reads |

`max_per_tx` limits the whole batch, so splitting a payment doesn't get around it. `daily_cap` is a true rolling 24-hour window. Errors: `6` OperatorRevoked, `7` ExceedsMaxPerTx, `8` ExceedsDailyCap, `9` RecipientNotAllowed, `13` InsufficientTreasury.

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

We evaluated OpenZeppelin's `stellar-confidential` (v0.8.0) as the settlement layer. Its spender delegation (`set_spender` / `confidential_transfer_from` / `revoke_spender`) is exactly a hidden-amount agent allowance with instant revocation. It ships no client implementation, though. The one public TypeScript client targets earlier circuits (its verification keys differ from v0.8.0) and has no spender flows. Settling through it is the next milestone once a conformant client exists. Until then VeilPay is honest about it: receipts are private, amounts are not.

## Submission

See [SUBMISSION.md](SUBMISSION.md) for the pitch and demo-video script. The console deep-links to each section: `/console?tab=explorer`, `/console?tab=auditor&demo=1` (opens the receipts automatically). Agents can start from [`/skill.md`](apps/web/public/skill.md). The full system design is in [ARCHITECTURE.md](ARCHITECTURE.md).
