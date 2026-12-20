# VeilPay architecture

VeilPay lets a company, a DAO or an AI agent pay people from a shared treasury
on Stellar, under limits a Soroban contract enforces, while the details of each
payment are readable only by an auditor. Everything runs on Stellar Testnet.

| Component | Directory | Role |
|---|---|---|
| Contract | `contracts/veilpay/` | Treasury, per-operator spending policy, audit records (Rust, soroban-sdk 30) |
| SDK | `packages/sdk/` | Contract client, receipt sealing and opening, typed errors with hints |
| MCP server + CLI | `packages/mcp-server/` | Agent tools `check_budget`, `pay_contractor`, `list_audit_receipts` |
| Web | `apps/web/` | Landing page, operator console, public explorer, auditor portal (Next.js 16) |
| Deploy script | `scripts/deploy-testnet.mjs` | Funds accounts, deploys, configures, proves the rejections, writes `DEPLOYMENTS.md` |

There is no backend database. The contract is the only source of truth; the web
app and the MCP server read it over Soroban RPC on every request.

---

## Roles

| Role | Holds | Can do |
|---|---|---|
| Admin | Admin key | Initialize, set or reinstate a policy, revoke an operator, deposit and withdraw treasury, rotate the auditor key |
| Operator (a clerk or an AI agent) | Operator key | Pay recipients, within its policy only |
| Auditor | X25519 view key (off-chain) | Decrypt receipts and verify them against on-chain commitments |
| Anyone | Nothing | Read records: recipient, commitment, ciphertext, time |

The auditor key never touches the chain. The contract stores only its public
half and a version number, so rotating it (`update_auditor_key`) does not
re-encrypt history: older receipts stay readable with the older key.

---

## A payout, end to end

```
 Operator (agent / clerk)           VeilPay contract                    Auditor
 ────────────────────────           ────────────────                    ───────
 1. build receipts
    { recipient, amount, role,
      invoiceId, timestamp, salt }
    commitment = sha256(receipt)
    ciphertext = seal(receipt,
                 auditor_pubkey)
 2. execute_confidential_payout ──▶ 3. require_auth(operator)
    (operator, batch[≤20])             policy active?          ── no ─▶ #6
                                       recipients allowlisted? ── no ─▶ #9
                                       batch total ≤ max_per_tx ─ no ─▶ #7
                                       total ≤ 24h budget left ── no ─▶ #8
                                       treasury ≥ total ──────── no ─▶ #13
                                    4. record spend in the hour bucket
                                       store AuditRecord per item
                                       (commitment + ciphertext, no amount)
                                    5. XLM transfer treasury ─▶ recipient
                                       emit PayoutRecorded (no amount)
                                                                    6. get_audit_records
                                                                       open(ciphertext, view key)
                                                                       sha256(plaintext)
                                                                         == commitment ?
                                                                       export CSV
```

Every check in step 3 happens before any state changes, and step 4 (effects)
happens before step 5 (the token call). A refused batch costs the operator only
the simulation; there is no transaction hash because nothing is submitted.

### The rolling 24-hour budget

Spend is stored per operator as hourly buckets `{ hour, amount }`. A payout
counts every bucket with `hour + 24 >= now_hour`, so the cap holds over **any**
24-hour span, never resetting at midnight. Budget frees up 24 to 25 hours after
it was spent. Re-setting a policy keeps the buckets, so an admin cannot
accidentally hand an operator a fresh day's budget by saving the same limits.

`max_per_tx` applies to the **batch total**, so splitting one large payment
into many small items in the same call does not get around it.

---

## Receipt format (v1)

```
plaintext  = JSON { recipient, amount, role, invoiceId, timestamp, salt(16 random bytes, hex) }
commitment = sha256(plaintext)                                  → PayoutItem.commitment (32 bytes)
key        = HKDF-SHA256(X25519(eph_sk, auditor_pub),
                         salt = eph_pub ‖ auditor_pub,
                         info = "veilpay-receipt-v1")
ciphertext = eph_pub(32) ‖ nonce(12) ‖ tag(16) ‖ AES-256-GCM(plaintext)   → PayoutItem.ciphertext (≤1024 bytes)
```

The salt stops anyone from confirming a guessed salary by hashing candidates
against the public commitment. The same code (`@veilpay/sdk/receipt`, built on
`@noble/*`) runs in Node, in the MCP server and in the browser.

---

## Signing paths in the web app

| Path | Who signs | Where the key lives |
|---|---|---|
| Demo wallet | Server route `/api/demo` | Repo-root `.env`, TESTNET ONLY, never sent to the browser |
| Freighter | The user's extension | Browser extension. `/api/tx` builds the unsigned XDR, Freighter signs, `/api/tx` submits |
| Auditor | Nobody, decryption only | The view key stays in the page; `/api/demo/view-key` serves the demo key only |

---

## Failure modes

| What happens | What the user sees | Why it is safe |
|---|---|---|
| Over a limit, revoked, or not allowlisted | `Error(Contract, #N)`, mapped by the SDK to a name, a hint and a `retryable` flag | Rejected in simulation; nothing is submitted |
| Treasury too low | `InsufficientTreasury (#13)` | Checked before transfer; no partial batches |
| One item in a batch is invalid | The whole batch is refused | Batches are atomic |
| Testnet RPC or DNS drops | The console keeps the last state and retries every 15 s; scripts retry pre-send network errors | Retries happen only before a transaction is sent, so nothing is paid twice |
| Auditor key rotated | New receipts use the new key; old ones still open with the old key | Each record stores `auditor_key_version` |
| Wrong view key | "This key opens none of these receipts" | AES-GCM authentication fails closed; no garbage amounts are shown |
| Tampered ciphertext or commitment | That row fails verification | Plaintext is re-hashed and compared to the on-chain commitment |

---

## Privacy, stated plainly

| Data | Visible to the public? |
|---|---|
| Role, invoice, memo | No, encrypted to the auditor |
| Receipt integrity | Verifiable by anyone with the key, via the commitment |
| Recipient address | Yes |
| Amount | **Yes, in this version.** It is a call argument and appears in the XLM SAC `transfer` event. The test `veilpay_events_hide_amount_but_sac_settlement_does_not` proves it. |
| Spending limits | Yes, by design: everyone can see what an operator is allowed to do |

Hiding amounts needs confidential-token settlement (OpenZeppelin
`stellar-confidential`). Its spender allowances map directly onto VeilPay's
operator budgets, but it ships no client implementation yet; see the README
roadmap.

---

## Where to look when something breaks

- A payout is refused unexpectedly: `veilpay budget`, or the console Overview, then the error's `hint`.
- The console shows "Testnet not answering": check `https://soroban-testnet.stellar.org`; the app retries by itself.
- Receipts do not open: compare the key's public half with `get_config().auditor_pubkey` and the record's `auditor_key_version`.
- A redeploy: `node scripts/deploy-testnet.mjs` writes a new contract ID to `.env` and `DEPLOYMENTS.md`; the SDK reads the contract spec live, so nothing needs regenerating.
