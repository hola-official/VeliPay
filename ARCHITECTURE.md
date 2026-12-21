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
| Operator (a clerk or an AI agent) | Operator key | Pay recipients or create sealed batches, within its policy only |
| Payee of a sealed batch | A claim link (one-time ed25519 key, amount, blinding) | Claim that one slot to any address, once, within 30 days |
| Sponsor | Sponsor key (fees only, no treasury rights) | Submit claims and create sponsored recipient accounts |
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
| Sealed batch | Demo wallet or Freighter (operator) | The browser seals each payee and keeps the claim secrets; only commitments, claim public keys, ciphertexts and the blinding sum reach the server |
| Claim | The claim key, in the claimer's browser | The digest is computed locally; `/api/claim` relays the signature with the sponsor key from `.env` |
| Passkey account | Passkey-derived key + sponsor | `/api/claim` builds a 3-op sponsored-create transaction, the browser checks and signs it, the server verifies that exact shape before co-signing |

## Sealed batches, end to end

```text
employer browser                       contract                          payee browser
----------------                       --------                          -------------
per payee: blinding,       ──►  create_sealed_batch(total, slots,
  claim key                       blinding_sum)
Cᵢ = amountᵢ·G + blindingᵢ·H     check caps on total, balance−reserved ≥ total
receipt sealed to auditor        Σ Cᵢ == total·G + blinding_sum·H ?  ← solvency
blinding_sum = Σ blindingᵢ       reserved += total, store slots
claim link (secret in #)  ─────────────── sent privately ──────────────►  open /claim#…
                                                                          check link vs commitment
                                                                          passkey → G-address
                                 ◄── sponsor: create account (0 XLM, sponsored reserve)
                                 ◄── sponsor submits claim(slot, to, amount, blinding, sig)
                                 open Cᵢ + verify ed25519(sig, H(contract‖slot‖to))
                                 remaining −= amount, reserved −= amount, transfer
```

The solvency line is the load-bearing one. Pedersen commitments add, so the
contract can total the hidden amounts without learning any of them: if
`Σ Cᵢ == total·G + blinding_sum·H` then the amounts sum to `total`, because
producing any other set with the same sum would mean knowing `logG(H)` — and `H`
comes out of a hash, not out of `G`. Without it, a batch could promise more than
it reserved and the shortfall would only appear when a late claimant found it
empty. `claim` opens the same `Cᵢ`, so the amounts proven to add up are exactly
the claimable ones.

It constrains the sum, not each part: a slot committed to a field element
outside the payable range still balances, but is then unclaimable rather than
profitable. A per-slot range proof is the next milestone.

---

## Milestones, end to end

A milestone is money committed to one deliverable before the work exists.

```
  employer / agent                      contract                      whoever proves it
  ----------------                      --------                      -----------------
  pick the proof:                 create_milestone
   attestor pubkey, or     ->      caps checked on the amount
   sha256(artifact)                 amount -> Reserved            the contractor can now see
                                    receipt sealed to auditor     the money is there
                                          |
                                          |  up to 90 days
                                          v
  attestor signs the        ->    settle_with_attestation   <-    anyone may submit it:
   artifact (CI, x402, ...)        verify ed25519 over              a relayer, the payee,
                                   sha256(domain | contract |       the agent that committed
                                     milestone_id | artifact)       it. No auth is required.
  or present the artifact   ->    settle_with_preimage
                                   sha256(artifact) == expect
                                          |
                                          v
                                   pay the recipient fixed at creation
                                   write an ordinary AuditRecord
                                   keep the releasing artifact
```

The recipient is fixed when the milestone is created, and every other property
follows from that. Settling needs no authorization, because a proof can release
the money but never redirect it — so a contractor with an empty account can have
a relayer submit the proof and pay the fee, exactly as with a claim link.

The two kinds of proof differ in what they are worth, not in how they are
checked. An attestation is a named party vouching that the work landed; its
value is that party's own diligence and nothing more. A preimage proves the
submitter knew the artifact, which is weaker than it looks: it is a shared
secret, and anyone who learns it can trigger the payment. Both are offered
because both match real workflows, and the UI and agent guide say which is
which rather than presenting either as proof of work.

Because settlement writes the same `AuditRecord` as a named payout, a milestone
needs no separate auditor path: one view key still opens the whole ledger.

---

## Paying in another currency

The swap is quoted backwards, because the contractor is owed a sum and not a rate.

```
  operator                         contract                        Soroswap router
  --------                         --------                        ---------------
  name the payout:          execute_fx_payout
   1,200 of their           caps checked on amount_in_max,
   currency, and a           the bound in treasury money
   bound in ours      ->    route checked against the
                             (router, token_out) allowlist
                                    |
                                    |  quote, then authorize exactly
                                    |  one transfer: amount_in to the pool
                                    v
                            swap_tokens_for_exact_tokens  ->  pulls amount_in FROM us
                                                              sends the exact output TO us
                                    |
                                    v
                            check we really received it
                            charge what was actually spent
                            pay each contractor, write receipts
```

Three decisions carry this design.

**The output is named, not the input.** A contractor who asked for 1,200 of
their own currency receives 1,200 of it; if the rate moved, the treasury pays
more. `amount_in_max` is the employer's protection, and anything dearer is
refused rather than quietly overpaid.

**The caps bind the bound, not the payout.** A cap denominated in treasury
money cannot say anything meaningful about a sum in someone else's currency.
What is charged to the rolling budget afterwards is the real cost, not the bound.

**The venue and the token are one allowlist entry.** A real exchange will sell
a worthless token as readily as a good one, so allowing a router without saying
what may be bought there would be no restriction at all. Given the pair, the
route in between cannot hurt the treasury: the router guarantees an exact
output for at most the bound, whatever path it takes.

The part that needed the most care is authorization. The router pulls the
input *from VeilPay* and returns the output to it, so VeilPay must authorize a
transfer that another contract performs on its behalf. It grants exactly one,
scoped to the pool, token and amount this swap needs. The grant covers only the
*next* contract call, so the contract reads every balance it needs **before**
authorizing: a balance read slipped in between would consume the grant and leave
the swap unauthorized, which is the whole of `Error(Auth, InvalidAction)`. No Soroban test mode can verify this (see
`contracts/veilpay/src/test_fx.rs`), so `scripts/fx-demo.mjs` is what proves it,
against the real router on Testnet.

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
| Claim link reused | `AlreadyClaimed (#16)` | The slot is marked claimed before the transfer |
| Claim redirected by a relayer or a copied transaction | The signature check traps | The destination is inside the signed digest |
| Edited amount in a link | `InvalidClaim (#17)` | The commitment binds amount and salt |
| Slots promise more than the batch total | `ClaimExceedsBatch (#18)` for the overflow | `remaining` never goes below zero, so a batch never pays more than it reserved |
| Link never claimed | After 30 days, `BatchExpired (#20)`; admin calls `close_expired_batch` | Funds stay reserved until released, never lost |
| Admin tries to withdraw reserved funds | `InsufficientTreasury (#13)` | Withdrawals and payouts use `balance − reserved` |
| Forged or borrowed attestation | The signature check traps | The digest names the contract, the milestone and the artifact, so nothing can be replayed |
| Wrong artifact for a milestone | `ProofRejected (#26)` | Compared to the stored `expect` before any money moves |
| The wrong kind of proof | `WrongProofKind (#27)` | Each settle method checks the milestone's own kind |
| A proof arrives twice | `AlreadySettled (#25)` | Settled before the transfer, like a claimed slot |
| A milestone is never proven | After 90 days, `MilestoneExpired (#28)`; admin calls `close_expired_milestone` | Funds stay reserved until released, never lost |
| The exchange rate moves before a payout lands | `FxQuoteTooExpensive (#33)` | The rate is re-read on-chain; the treasury never spends past `amount_in_max` |
| A venue takes the input and delivers nothing | `FxOutputShortfall (#34)` | The received balance is checked before anyone is paid, and the whole transaction is undone |
| A venue tries to move treasury funds elsewhere | The transfer is unauthorized | The contract authorizes exactly one transfer, to one pool, for one amount |
| An unallowed router, or an allowed one used for another token | `FxVenueNotAllowed (#31)` | Venues are allowlisted as (router, token) pairs |

---

## Privacy, stated plainly

| Data | Visible to the public? |
|---|---|
| Role, invoice, memo | No, encrypted to the auditor |
| Receipt integrity | Verifiable by anyone with the key, via the commitment |
| Recipient address | Yes |
| Amount | **Yes, in this version.** It is a call argument and appears in the XLM SAC `transfer` event. The test `veilpay_events_hide_amount_but_sac_settlement_does_not` proves it. |
| Spending limits | Yes, by design: everyone can see what an operator is allowed to do |
| Sealed batch: total, operator, slot count | Yes |
| Sealed batch: who is paid, and each amount | No, until claimed |
| Claimed slot: amount, destination, which batch | **Yes**, in the claim's transfer. No name, role or invoice. |
| Which slot a claimer used | Yes today. Hiding it needs a ZK nullifier scheme (next milestone). |
| Milestone: amount and recipient | Yes. The amount is a call argument and a SAC transfer at settlement |
| Milestone: deliverable, role, invoice | No, encrypted to the auditor |
| Milestone: what released it | Yes, the artifact is stored on purpose, so a payment can be tied to the work |
| Cross-currency payout: the rate the treasury got | Yes — the swap is a public DEX trade |
| Cross-currency payout: role, invoice, memo | No, encrypted to the auditor as for any other payout |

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
