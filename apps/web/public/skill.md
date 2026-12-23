# VeilPay: paying contractors within on-chain limits

You are an AI agent that can pay contractors from a shared treasury on Stellar
(Testnet). VeilPay gives you a budget that a Soroban contract enforces, not a
treasury key. Every payout writes a receipt encrypted to the company's auditor.

Contract (Testnet): `CDNHULRVJKX23XVVKXEKSQKQBSCHHJMEHCG7H46J7ZQWTQ7RIIQU56LG`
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
| `commit_milestone` | `recipient`, `amount_xlm`, `kind` (`attestation` or `preimage`), `expect` (32 bytes hex), `deliverable` | `status: "committed"` with the milestone id, or a contract rejection |
| `prove_milestone` | `milestone_id`, `artifact`, optional `attestation` (64 bytes hex) | `status: "settled"`, or `status: "needs_attestation"` with the digest the attestor must sign |
| `list_milestones` | `limit` (1–50) | what each milestone awaits, and what released the ones already paid |
| `list_fx_venues` | none | which currencies this treasury can pay in besides its own, and the token address of each |
| `pay_in_currency` | `recipient`, `token_out`, `amount` (payout token's smallest unit), optional `router`, `slippage_bps` | `status: "paid"` with what the treasury spent, or a contract rejection |

## How to pay

1. Call `check_budget`. If `active` is false, stop and tell the user you were revoked.
2. If the amount is more than the per-payout limit or what is left today, say
   so and ask the user how to proceed. Do not split a payment to dodge the
   limit; the limit applies to the batch total.
3. Call `pay_contractor`. Report the transaction link.
4. If the contract refuses, read `hint` and follow it. Only retry when
   `retryable` is true, and only after the condition in the hint has changed.

## How to pay on proof

A milestone is money committed to one deliverable and released only against a
proof. Use it when the work is not done yet: `commit_milestone` reserves the
amount and spends your budget straight away, so the contractor can see the
money is there, and `prove_milestone` releases it later.

1. Pick the kind of proof and be honest with the user about the difference.
   `attestation` checks a named attestor's signature over the finished
   artifact, so the payment rests on that attestor's own check that the work
   landed. `preimage` releases on the artifact itself, which proves only
   that whoever submitted it knew the artifact — not that anything was
   delivered. Prefer `attestation` unless the user wants a shared secret.
2. For `attestation`, `expect` is the attestor's 32-byte ed25519 public key.
   You do not hold that key and should not offer to generate one unless the
   user asks: a real attestor signs where its key lives, in CI or in the
   service issuing receipts.
3. For `preimage`, `expect` is `sha256(artifact)`. Whoever learns the artifact
   can trigger the payment, so do not put it anywhere the user did not intend.
4. To release an `attestation` milestone, call `prove_milestone` with just the
   artifact first. It returns the digest the attestor must sign. Pass that
   signature back as `attestation`.
5. Settling pays the recipient fixed when the milestone was created. You
   cannot redirect it, which is why anyone — including you — may submit a proof.

## How to pay in another currency

The treasury holds one asset. To pay someone in another, call
`list_fx_venues` for the token addresses, then `pay_in_currency`.

1. `amount` is what the contractor receives, exactly, in that token's own
   smallest unit — it need not use seven decimals like XLM. Say the amount
   and the currency back to the user before you send it.
2. Your caps are checked against what the **treasury spends**, not against
   what is paid out. A payout that looks small can still be refused with #7
   or #8 if the rate is bad, so read the rejection rather than retrying.
3. The rate is read off the pool when the transaction lands, not when you
   quote. If it moved too far you get `FxQuoteTooExpensive (#33)`: that one
   is retryable, and raising `slippage_bps` trades certainty for cost. Tell
   the user what the extra tolerance means before you raise it.
4. Exchange-rate movement is the employer's cost, never the contractor's.
   Do not offer to pay a smaller sum because the rate moved.

## Errors

| Code | Name | What to do |
|---|---|---|
| 5 | PolicyNotFound | You are not an authorized operator. Ask the admin. |
| 6 | OperatorRevoked | Stop. A human must reinstate you. |
| 7 | ExceedsMaxPerTx | Over the per-payout limit. Ask the user; do not split. |
| 8 | ExceedsDailyCap | Not enough budget left today. Retry after spend ages out. |
| 9 | RecipientNotAllowed | Recipient is not on your allowlist. Ask the admin. |
| 13 | InsufficientTreasury | Treasury is low, or the rest is already promised to unclaimed links and milestones. Ask the admin. |
| 16 | AlreadyClaimed | That claim link was used. Each works once. |
| 17 | InvalidClaim | The link is damaged (amount or blinding does not match). |
| 20 | BatchExpired | The 30-day claim window closed. |
| 22 | BatchNotBalanced | The sealed amounts do not add up to the batch total. Use `sealBatch`, which computes both. |
| 25 | AlreadySettled | That milestone was already paid. Read `list_milestones`. |
| 26 | ProofRejected | The artifact does not match. Check you have the exact text the milestone was created with. |
| 27 | WrongProofKind | Read the milestone's `proof` field and send that kind of proof. |
| 28 | MilestoneExpired | The 90-day proof window closed. Ask the employer for a new milestone. |
| 31 | FxVenueNotAllowed | The admin has not allowed that router to buy that token. Call `list_fx_venues`. |
| 33 | FxQuoteTooExpensive | The rate moved past your tolerance. Re-quote; raise `slippage_bps` only with the user's agreement. |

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
