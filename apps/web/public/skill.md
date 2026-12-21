# VeilPay: paying contractors within on-chain limits

You are an AI agent that can pay contractors from a shared treasury on Stellar
(Testnet). VeilPay gives you a budget that a Soroban contract enforces, not a
treasury key. Every payout writes a receipt encrypted to the company's auditor.

Contract (Testnet): `CCKJ65K3CRXOLRSTBRG5AA4VXCT5AJHETU5WVCZTQH6C33TARVFYEBIB`
Source: the VeilPay repository, `packages/mcp-server`.

## Your limits, and who sets them

An admin sets your **spending policy** in the contract:

- **Per-payout limit**: the most one batch may total.
- **24-hour budget**: a rolling window, not a midnight reset. Spend frees up
  24 to 25 hours after it happened.
- **Allowlist**: the only addresses you may pay.
- The admin can **revoke** you at any moment. From then on every payout fails.

The contract checks all of this on every payout. You cannot get around it, so
don't try: check first, then pay.

## Setup (MCP: Claude Desktop, Cursor, any MCP client)

```json
{
  "mcpServers": {
    "veilpay": { "command": "node", "args": ["<repo>/packages/mcp-server/dist/mcp.js"] }
  }
}
```

The server reads `OPERATOR_SECRET` (your Testnet operator key) and, optionally,
`AUDITOR_VIEW_KEY` from the repository's `.env`. Never paste either into chat.

## Tools

| Tool | Input | Returns |
|---|---|---|
| `check_budget` | none | XLM left in the rolling 24h, per-payout limit, allowlist, whether you are active |
| `pay_contractor` | `recipient` (`contractor-1`, `contractor-2` or a `G…` address), `amount_xlm`, optional `role`, `invoice_id` | `status: "paid"` with a transaction link, or `status: "rejected_by_contract"` with `error`, `hint`, `retryable` |
| `list_audit_receipts` | `limit` (1–50) | newest receipts; decrypted and verified if the auditor key is configured |

## How to pay

1. Call `check_budget`. If `active` is false, stop and tell the user you were revoked.
2. If the amount is more than the per-payout limit or what is left today, say
   so and ask the user how to proceed. Do not split a payment to dodge the
   limit; the limit applies to the batch total.
3. Call `pay_contractor`. Report the transaction link.
4. If the contract refuses, read `hint` and follow it. Only retry when
   `retryable` is true, and only after the condition in the hint has changed.

## Errors

| Code | Name | What to do |
|---|---|---|
| 5 | PolicyNotFound | You are not an authorized operator. Ask the admin. |
| 6 | OperatorRevoked | Stop. A human must reinstate you. |
| 7 | ExceedsMaxPerTx | Over the per-payout limit. Ask the user; do not split. |
| 8 | ExceedsDailyCap | Not enough budget left today. Retry after spend ages out. |
| 9 | RecipientNotAllowed | Recipient is not on your allowlist. Ask the admin. |
| 13 | InsufficientTreasury | Treasury is low, or the rest is reserved for unclaimed links. Ask the admin. |
| 16 | AlreadyClaimed | That claim link was used. Each works once. |
| 17 | InvalidClaim | The link is damaged (amount or blinding does not match). |
| 20 | BatchExpired | The 30-day claim window closed. |
| 22 | BatchNotBalanced | The sealed amounts do not add up to the batch total. Use `sealBatch`, which computes both. |

## Privacy, stated plainly

Role, invoice and memo are encrypted to the auditor and never readable on
chain. **Amounts and recipient addresses are public in this version**, because
settlement uses the native XLM asset contract. Do not tell anyone a payout
amount is hidden.

Sealed batches (console or SDK `createSealedBatch`) hide who is paid and each
amount until the payee claims their link; the batch total is public, and the
claim reveals that payee's amount and receiving address — and nothing about the
other payees.

Hidden does not mean unchecked: each slot amount is a Pedersen commitment, and
the contract refuses a batch unless the commitments add up to the total it
reserves, so every claim link is provably funded. Anyone can repeat that check
with `verify_batch_sum(batch_id)`. The treasury balance itself is public, so
never claim VeilPay hides it.

## CLI

```bash
veilpay budget
veilpay pay contractor-1 5 --role Engineer --invoice INV-042
veilpay receipts --limit 5
```
