# @veilpay/sdk

Client for [VeilPay](https://github.com/hola-official/VeliPay) — confidential payroll, treasury and
AI-agent spend rails on [Stellar](https://stellar.org) Soroban.

Payroll on a public ledger shows everybody what everybody earns. VeilPay runs it on Stellar anyway:
payouts happen under a budget the contract enforces, each one writes a receipt only the auditor's key
opens, and sealed batches keep individual amounts off-chain while still proving they add up to the
total being reserved.

```bash
npm install @veilpay/sdk
```

Node 20 or newer. Every module here is ESM.

## What it does

```ts
import { VeilPayClient } from "@veilpay/sdk";

const client = new VeilPayClient({
  contractId: "C...",
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
});

// What a stranger reading Stellar can see.
const ledger = await client.fetchPublicLedger();

// What the auditor can see, decrypted locally and checked against the
// commitment the chain has held since the payout.
const books = await client.decryptAuditLedger(auditorSecretKeyHex);
```

The client reads its interface from the deployed contract with `contract.Client.from()`, so a redeploy
needs no regenerated bindings.

## Entry points

Import the narrow ones in a browser: `@veilpay/sdk` pulls in `@stellar/stellar-sdk`, and the crypto
modules do not.

| Import | Holds | Needs Stellar SDK |
|---|---|---|
| `@veilpay/sdk` | `VeilPayClient`, every contract call | yes |
| `@veilpay/sdk/receipt` | sealed receipts: X25519 → HKDF → AES-256-GCM, and opening them | no |
| `@veilpay/sdk/claim` | sealed batches, Pedersen commitments, claim links | no |
| `@veilpay/sdk/milestone` | pay-on-proof attestations and preimages | no |
| `@veilpay/sdk/mldsa` | ML-DSA-65 attestations (FIPS 204) | no |
| `@veilpay/sdk/digest` | the signing digests, computed locally | no |
| `@veilpay/sdk/errors` | contract error codes and what to do about each | no |
| `@veilpay/sdk/config` | Testnet addresses, Soroswap venues, local currencies | no |

## Receipts

A payout stores `sha256(plaintext)` on-chain and the ciphertext beside it. The auditor decrypts, recomputes
the hash and compares — so nothing is taken on trust, including from whoever wrote the receipt.

```ts
import { openSealedSlot, sealPayee } from "@veilpay/sdk/claim";
import { decryptReceipt } from "@veilpay/sdk/receipt";
```

## Sealed batches add up

Slot amounts are Pedersen commitments on BN254 G1, so they add. `create_sealed_batch` refuses unless
`Σ commitments == total·G + blinding_sum·H`, which proves the hidden parts sum to the public total —
with no circuit, no trusted setup and no proving system.

This is **not** a zero-knowledge proof, and it constrains the sum rather than each part. See the
project's docs for exactly what that does and does not give you.

## Honest limits

- Named payouts have **public amounts** — they are contract arguments and appear in the token transfer
  event. Sealed batches are what hide amounts, until each slot is claimed.
- The **treasury balance is public**: it is an ordinary balance on the contract address.
- ML-DSA hardens an attestor's signature, not the network path: the transaction carrying it is still
  signed with ed25519.

## Licence

MIT
