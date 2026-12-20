# VeilPay — Stellar Hacks: Full Orbit submission

## One-liner
Policy-capped payroll and AI-agent payouts on Stellar: an agent can only spend within limits the contract enforces, and every payout leaves a receipt only the auditor can read.

## Problem
Teams want to let a payroll clerk or an AI agent pay contractors from a shared treasury. Today that means handing over a hot key with no limits, and publishing every invoice, role and memo on a public ledger. Auditors then rebuild the books from spreadsheets nobody can verify.

## What VeilPay does
- **On-chain spend policy per operator.** Per-transaction cap (applied to the whole batch), true rolling 24-hour cap, recipient allowlist, and an instant admin revoke. All enforced by the Soroban contract, not the app.
- **Encrypted, verifiable receipts.** Each payout stores a sha256 commitment and a receipt encrypted to the auditor's X25519 key (HKDF + AES-256-GCM). The auditor decrypts in the browser and checks every receipt against its on-chain commitment, then exports a tax CSV.
- **Built for agents.** An MCP server gives any MCP-capable agent `check_budget`, `pay_contractor` and `list_audit_receipts`. Over-limit payments come back as a contract rejection the agent can reason about.
- **One-click judging.** The web app has a pre-funded Testnet demo wallet (signed server-side, keys never reach the browser) as well as Freighter.

## What's live
- Contract on Testnet: `CDNDJAOOLDA3CT6FUJZGXQ5TJTOERXZJ5IPDHZXLBIWFKZEOE644TDJJ`, with deploy, payout, revoke and agent transactions in [DEPLOYMENTS.md](DEPLOYMENTS.md).
- 19 contract tests, SDK tests, CI on every push.

## Honest scope
Amounts are **not** hidden in this version. Settlement goes through the standard XLM asset contract, whose transfer event shows the amount, and a contract test documents this. What is private is the receipt: role, invoice, memo and salt. We evaluated OpenZeppelin's `stellar-confidential` (v0.8.0) for hidden amounts. Its spender allowances map directly onto VeilPay's agent caps, but it ships no client implementation. The only public TypeScript client targets the earlier preview circuits (its verification keys don't match v0.8.0), so a trustworthy integration didn't fit the hackathon window. It is the next milestone.

## Tech
Soroban (Rust, soroban-sdk 30) · TypeScript SDK (@stellar/stellar-sdk, @noble crypto) · Next.js 16 + Tailwind 4 · MCP TypeScript SDK · Stellar CLI.

## Demo video script (about 3 minutes)
1. **Hook (15s).** "Giving an AI agent your treasury key is terrifying. VeilPay gives it a budget the blockchain enforces."
2. **Landing to console (45s).** On the landing page flip the hero ledger from "Anyone" to "Your auditor". Open the console: Overview shows treasury, budget meter and policy. On Payouts, pay two contractors with the demo wallet and open the transaction on Stellar Expert.
3. **Cap enforcement (30s).** Enter 51 XLM. The preview warns, submitting fails with `ExceedsMaxPerTx (#7)` from the contract. Click "Revoke agent now", try again, get `OperatorRevoked (#6)`. Reinstate.
4. **Agent (30s).** In a terminal run `npm run demo:agent`: budget check, a paid payout with a tx link, then an over-cap payout rejected by the contract.
5. **Public Explorer (20s).** Commitments only, shown as sealed amber strips, plus the honest note about settlement amounts.
6. **Auditor (30s).** Click "Load Demo Auditor View Key". Receipts unscramble into amounts with "Verified Against On-Chain Commitment ✓". Export the tax CSV.
7. **Close (10s).** Live on Testnet, open source, MCP-ready. Next: confidential-token settlement for hidden amounts.

## Links
- Repo: <add GitHub URL>
- Live app: <add deployment URL>
- Video: <add video URL>
