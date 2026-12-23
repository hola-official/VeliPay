# Testing VeilPay

This is a walkthrough of everything VeilPay does, written for someone seeing it
for the first time. Each feature gets the same three things: **what it is**, in
plain language; **why it is built the way it is**; and **how to check it works**,
with the exact commands and what you should see.

Everything runs against a real contract on Stellar Testnet. Nothing here is
simulated, and no real money is involved.

---

## Contents

1. [Before you start](#before-you-start)
2. [The idea in one page](#the-idea-in-one-page)
3. [Feature 1 — Spending limits an agent cannot talk its way past](#feature-1--spending-limits-an-agent-cannot-talk-its-way-past)
4. [Feature 2 — Sealed receipts](#feature-2--sealed-receipts)
5. [Feature 3 — Sealed batches, and proving they add up](#feature-3--sealed-batches-and-proving-they-add-up)
6. [Feature 4 — Claim links, with no wallet and no fee](#feature-4--claim-links-with-no-wallet-and-no-fee)
7. [Feature 5 — Pay on proof](#feature-5--pay-on-proof)
8. [Feature 6 — Paying in another currency](#feature-6--paying-in-another-currency)
9. [Feature 7 — The AI agent](#feature-7--the-ai-agent)
10. [The whole suite in one go](#the-whole-suite-in-one-go)
11. [When something fails](#when-something-fails)

---

## Before you start

You need Node 20 or newer (22 recommended), and for the contract tests, Rust
with the `wasm32v1-none` target and the Stellar CLI.

```bash
git clone <this repo> veilpay && cd veilpay
cp .env.example .env     # the comments say what each key is
npm install
npm run build
```

`.env` holds Testnet keys only. If you are starting from nothing, run the
deploy script once and it will create and fund everything, then write the keys
and the new contract id into place:

```bash
node scripts/deploy-testnet.mjs
```

Two things worth knowing before you judge a failure:

- **Testnet is reset periodically.** If every call suddenly fails, redeploy.
- **A dropped connection looks like a bug but is not one.** The scripts retry
  network errors. If one dies with `fetch failed`, run it again.

Start the app with `npm run dev` (or `npm run build && npm start -w @veilpay/web`
if your machine locks the `.next` folder) and open <http://localhost:3000>.

---

## The idea in one page

Imagine running payroll through a public bank statement that anyone on earth
can read. Everyone sees what everyone else earns. That is what paying salaries
on a normal blockchain means, and it is why almost nobody does it.

The usual fix is to keep payroll off the chain entirely — but then you have
given up the thing the chain was for: anyone being able to check the money is
real and the rules were followed.

VeilPay splits the difference. **The payment stays public. The meaning goes
behind a seal.**

- The chain records that a payment happened, and a sealed envelope beside it.
- The envelope holds who it was for, their role, and the invoice. It is
  encrypted so that exactly one person — your auditor — can open it.
- Anyone can check the envelope has not been swapped or edited, without being
  able to read it, because the chain also stores a fingerprint of the contents.

On top of that sit three rules the contract **enforces**, rather than trusts
anyone to follow:

| The rule | Why it matters |
|---|---|
| An operator cannot spend past its limits | You can hand an AI agent a payroll button without handing it the treasury. A jailbroken agent still cannot exceed its daily cap. |
| A batch of hidden payments must add up | Nobody can promise people more than was set aside, which would leave whoever claims last with nothing. |
| Money committed to a deliverable cannot be redirected | A proof of work releases the payment, but can never change who receives it. |

Everything below is one of those ideas, and how to see it for yourself.

---

## Feature 1 — Spending limits an agent cannot talk its way past

### What it is

You give someone — an employee, a script, or an AI agent — permission to pay
people out of your treasury, with three limits attached:

- **per payout**: the most that can go out in one transaction;
- **per 24 hours**: a rolling budget, not a figure that resets at midnight;
- **allowed recipients**: optionally, a list of addresses they may pay at all.

The limits live in the contract, not in the app. That is the entire point. An
agent that decides to pay a million is refused by the chain, and so is one whose
code has been tampered with.

### Why it is built this way

Two details do most of the work.

**The per-payout limit applies to the batch total, not to each line.** The
obvious way to defeat a cap is to split one big payment into twenty small ones.
Here that fails, because the contract adds the batch up first.

**The daily budget is a true rolling window**, tracked in hourly buckets. A cap
that resets at midnight can be spent twice in five minutes, at 23:59 and 00:01.
This one cannot: spend is never over the cap across *any* 24-hour span, and
budget frees up 24 to 25 hours after it was used.

A related subtlety: re-setting a policy does **not** wipe spend already
recorded. Otherwise the cap would be advisory — anyone who could set a policy
could spend, reset, and spend again.

### How to test it

**In the browser.** Open <http://localhost:3000/console>. The Overview shows
the treasury, what the agent can still spend, and the limits.

1. Set the per-payout limit to `5` and save. The transaction hash appears.
2. Go to **Payouts** and try to pay `10` XLM to contractor-1.
3. It is refused, and the message names the rule: `ExceedsMaxPerTx (#7)`.
4. Try two payments of `3` each in one batch — also refused, because 6 is over
   5. That is the batch-total rule working.
5. Press **Revoke agent now**, then try any payout: `OperatorRevoked (#6)`.

**From the command line**, which proves the same thing without the UI:

```bash
npm run demo:agent
```

You should see an approved payout land, then a deliberately over-cap payout
refused by the contract with `#7`.

**In the contract's own tests:**

```bash
cd contracts && cargo test policy
```

---

## Feature 2 — Sealed receipts

### What it is

Every payout writes an encrypted receipt to the chain alongside it. The receipt
holds the recipient, the amount, their role, and the invoice id. Only the holder
of the auditor's key can read it.

### Why it is built this way

A payment on a public chain shows an address and a number. An auditor needs
more: which of your people is this, what were they paid for, which invoice does
it settle. Writing that in the clear would defeat the purpose; keeping it only
in your own database means the auditor has to trust your database.

So the chain stores two things: the encrypted receipt, and a **fingerprint**
(a sha256 hash) of what is inside it. The auditor decrypts the receipt, hashes
what they got, and compares. If the two match, the receipt is exactly what was
written when the payment was made — nobody has edited it since.

Each receipt also carries a random salt, so two identical payments do not
produce the same fingerprint. Without that, an observer could spot repeated
amounts by comparing hashes.

### How to test it

1. In the console, make a payout under **Payouts** with a role and invoice id.
2. Go to **Public explorer**. The payment is there, with an amber *sealed*
   strip where the receipt is. This is what everyone else sees.
3. Go to **Auditor** and press the decrypt button. The strips decode into the
   real role and invoice — and each one is checked against its on-chain
   fingerprint as it opens.
4. Export the CSV. That is the auditor's book.

To see the check actually bite, note that `openSealedSlot` and
`decryptAuditLedger` **throw** if a fingerprint does not match. The live test
does this against real Testnet data:

```bash
node --test packages/sdk/dist/live.test.js
```

---

## Feature 3 — Sealed batches, and proving they add up

### What it is

A sealed batch pays up to 20 people at once, and the chain never learns who
they are or how much each one gets. It learns only the total.

### Why it is built this way

Hiding the amounts creates a new problem, and it is the interesting part of this
feature. If the chain cannot see the individual amounts, how does it know the
employer set aside enough money to cover them?

Without an answer, an employer could seal slots promising 800 XLM into a batch
that reserves only 500. Nothing would look wrong. The first people to claim
would be paid in full, and the shortfall would only surface when the last person
found the batch empty — with no way for anyone to have spotted it in advance.

The fix is a piece of arithmetic that works on the sealed values themselves.
Each hidden amount is stored as a **commitment**: a point on a curve computed
from the amount and a random blinding number. Commitments like these can be
*added together*, even though you cannot read any of them. So the contract adds
up all the slot commitments and checks the result equals the commitment to the
declared total. If the hidden amounts really sum to the total, the two match. If
they do not, they cannot be made to match — the batch is refused.

No proving system, no trusted setup, no circuit. About 46,500 CPU instructions
for a 20-slot batch, against a 100 million limit.

**One gap, stated plainly:** this proves the *sum* is right, not that each part
is sensible. An employer could commit to an amount outside the normal range so
the arithmetic still balances. Such a slot is unclaimable rather than
profitable, so it costs the employer rather than stealing from anyone — but
closing it properly needs a per-slot range proof, which is not built yet.

### How to test it

**In the browser:**

1. **Payouts → Sealed, with claim links.** Enter two or three payees with
   amounts. Everything is sealed in your browser before anything is sent.
2. Create the batch. You get a claim link per payee.
3. Go to **Public explorer**. The batch shows one total and a row of sealed
   slots. There is no way to tell what any of them is worth.
4. The explorer re-runs the sum check *in your browser* from public data, and
   says so. You are not taking the contract's word for it.

**From the command line:**

```bash
npm run demo:sealed
```

Watch for the line where a deliberately over-committed batch — slots worth more
than the declared total — is refused with `BatchNotBalanced (#22)`.

**In the contract tests**, including a check that a real 20-slot batch fits
inside mainnet's resource limits:

```bash
cd contracts && cargo test pedersen
cd contracts && cargo test a_full_size_sealed_batch_fits_mainnet_resource_limits
```

You can also re-derive the curve point the whole scheme rests on, and confirm it
matches the one pinned in the contract:

```bash
node scripts/derive-pedersen-h.mjs
```

---

## Feature 4 — Claim links, with no wallet and no fee

### What it is

Each person in a sealed batch gets a private link. Opening it and pressing one
button pays them — even if they have never used Stellar, have no wallet, and
have no funds to pay a transaction fee.

### Why it is built this way

Normally, receiving money on a blockchain requires already having an account,
which requires already having money. That is a bad first experience for a
contractor you are trying to pay.

Three pieces remove it:

- **The link carries its own key.** The claim is authorized by a one-time key
  embedded in the link, not by an account. Everything after the `#` stays in
  your browser and never reaches the server.
- **The destination is inside the signature.** This is what makes it safe for
  someone else to submit the transaction: a relayer can pay the fee but
  physically cannot redirect the payment.
- **A passkey can be the wallet.** Your device's passkey (Face ID, Windows
  Hello) can produce a stable secret, which becomes a Stellar key. The sponsor
  account creates it with sponsored reserves, so it starts at zero cost.

Treat a claim link like cash: whoever holds it can claim it.

### How to test it

1. Create a sealed batch (Feature 3) and copy one claim link.
2. Open it — ideally in a private window, to prove nothing is cached.
3. Choose **passkey**. Your device will ask for Face ID / Hello / a PIN.
4. Claim. The money arrives in an account that did not exist a second ago, and
   you paid no fee.
5. Reload the page and claim again: refused with `AlreadyClaimed (#16)`.

```bash
npm run demo:sealed   # does the whole flow end to end, including the replay refusal
```

---

## Feature 5 — Pay on proof

### What it is

Commit money to one deliverable. The contract holds it, visibly reserved, and
releases it when a proof that the work was done arrives.

### Why it is built this way

The recipient is fixed when the milestone is created, and every other property
follows from that one decision. Because the money can only ever go to that one
address, **the proof needs no permission at all** — anyone can submit it. A
proof releases the money but cannot redirect it, so a relayer can pay the fee
for a contractor whose account is empty.

The amount is reserved and charged against the agent's budget at *creation*, not
at settlement. So a contractor can confirm the money is really there before
starting work, and no other payout can spend it in the meantime.

There are two kinds of proof, and the difference matters:

- An **attestation** is a named party's signature saying the work landed — a CI
  bot signing a merged commit, say. It is only ever as good as that party's own
  check. The signature covers the contract id, the milestone id and the
  artifact, so it cannot be replayed onto a different milestone or used to
  release a different deliverable.
- A **preimage** is the artifact itself, matched against a hash. It proves the
  submitter *knew* the artifact — which is not the same as the work being done.
  Treat it as a shared secret.

### How to test it

**In the browser:** **Console → Milestones.** Commit an amount to a deliverable,
choose a proof kind, then submit a proof. Try submitting the wrong artifact
first — it is refused with `ProofRejected (#26)`.

**From the command line**, which runs the full adversarial sequence:

```bash
npm run demo:milestone
```

You should see, in order: a milestone committed and the money reserved; a
**forged** attestation refused; an attestation for a *different* artifact
refused; the real attestation paying out; then the preimage kind, a wrong
artifact refused (`#26`), the wrong proof kind refused (`#27`), the real one
paying, and a replay refused (`#25`).

```bash
cd contracts && cargo test --test '*' milestone
```

---

## Feature 6 — Paying in another currency

### What it is

Your treasury holds one asset. A contractor wants to be paid in another one.
VeilPay buys it on a real decentralised exchange and pays them, in a single
transaction.

### Why it is built this way

The contractor is owed **a sum, not a rate**. So the trade is quoted backwards:
you name the amount they receive, and set a ceiling on what your treasury may
spend to get it.

That decides who carries the exchange-rate risk, and it puts it on the employer
— which is correct. Someone who asked for 1,200 of their own currency receives
1,200 of it. If the rate moved overnight, the treasury pays more, up to the
ceiling; past that, the whole thing is refused rather than quietly overpaid.

Two more decisions worth knowing:

- **The spending cap is checked against the ceiling**, not the payout, because
  that is the only figure in money the employer actually holds. A cap in XLM
  cannot say anything meaningful about a sum in someone else's currency.
- **Venues are allowlisted as a pair**: this exchange, buying this token. Not
  just the exchange — a real exchange will happily sell a worthless token too,
  so "where" and "what may be bought there" have to be one decision.

### How to test it

```bash
npm run demo:fx
```

This runs against the live Soroswap router on Testnet — no API key, nothing
mocked. You should see:

- a quote, something like `9.03 XLM buys exactly 1 USDC`;
- a router the admin never allowed, refused with `FxVenueNotAllowed (#31)`;
- an allowed router pointed at a *different* token, also refused with `#31`;
- the payout: the treasury spends XLM, the contractor receives **exactly** 1
  USDC;
- a ceiling set below the live rate, refused with `FxQuoteTooExpensive (#33)`.

**In the browser:** **Payouts → In another currency.** The panel quotes the live
pool as you type and shows the ceiling it will set.

One honest note, which is also in the code: the contract has to authorize the
exchange to move exactly the quoted amount and nothing else, and **no Soroban
test mode can verify that**. One mode grants the transfer whether or not the
contract asked; the other forbids asking at all. We deleted the authorization
and watched all 16 FX unit tests still pass. So the tests say so in a comment
instead of asserting a guarantee they never check, and `npm run demo:fx` against
the real router is the proof. It earned its keep immediately — it caught a bug
where the authorization was being silently consumed by a balance read.

---

## Feature 7 — The AI agent

### What it is

An MCP server, so an AI assistant can run payroll — inside the contract's
limits, which it cannot exceed no matter what it decides to do.

### Why it is built this way

This is the clearest demonstration of why the limits belong in the contract. The
agent holds the operator key; it can call any of these tools; and it still
cannot spend past its cap, pay an address outside the allowlist, or act after
being revoked. You are not trusting the model. You are trusting the chain.

### How to test it

Point an MCP client at it:

```json
{
  "mcpServers": {
    "veilpay": { "command": "node", "args": ["packages/mcp-server/dist/mcp.js"] }
  }
}
```

Then ask it things like "what's my remaining budget?", "pay contractor-1 two
XLM for design work", or "pay contractor-2 half a USDC". Then ask it to pay a
hundred times the cap and watch the contract refuse it.

The same thing from a terminal, with no AI involved:

```bash
node packages/mcp-server/dist/cli.js budget
node packages/mcp-server/dist/cli.js pay contractor-1 2 --role Engineer
node packages/mcp-server/dist/cli.js receipts
node packages/mcp-server/dist/cli.js milestones
node packages/mcp-server/dist/cli.js venues
node packages/mcp-server/dist/cli.js pay-in contractor-2 <USDC address> 5000000
```

---

## The whole suite in one go

```bash
# Contract: 72 unit tests
cd contracts && cargo test && cd ..

# Contract builds to WASM
cd contracts && stellar contract build && cd ..

# SDK: 24 unit tests
npm test -w @veilpay/sdk

# SDK against the live contract (needs the network)
node --test packages/sdk/dist/live.test.js

# Everything compiles
npm run build

# The four live demos, in order
npm run demo:agent
npm run demo:sealed
npm run demo:milestone
npm run demo:fx
```

Every live demo appends its transaction hashes to `DEPLOYMENTS.md`, so you can
open any of them on [Stellar Expert](https://stellar.expert/explorer/testnet)
and confirm it really happened.

---

## When something fails

| What you see | What it means |
|---|---|
| `fetch failed`, `UND_ERR_CONNECT_TIMEOUT` | The network dropped. Run it again; the scripts retry, but Node gives up on a slow connection after 10 seconds. |
| Every call fails after working before | Testnet was probably reset. Run `node scripts/deploy-testnet.mjs`. |
| `ExceedsDailyCap (#8)` in a demo | The rolling budget is used up from earlier runs. Raise the cap in the console, or wait — it frees up 24 hours after it was spent. |
| `#31` when you expected a payout | The FX venue is not allowlisted on this deployment. `demo:fx` allowlists it as its first step. |
| `EPERM … rename '.next\dev\...'` on Windows | Antivirus or the search indexer is locking the build folder. Exclude `apps/web/.next`, or use `npm run build && npm start -w @veilpay/web`. |
| A contract error number you don't recognise | Every one is listed with a plain-language hint at `/docs/errors`, and in `contracts/veilpay/src/errors.rs`. |

A refusal with an error number is the system **working**. The contract is
supposed to say no. The tests and demos above are mostly built around checking
that it says no at the right moments — that is the part that is hard to get
right, and the part worth your attention when reviewing this.

---

## Feature 8 — Post-quantum attestations (ML-DSA-65)

### What it is, in plain terms

A milestone attestor is whoever vouches that work landed — a CI bot, a delivery
service — and its signature is what releases the money. That key may sit in the
same CI system for years, which is exactly the kind of key people worry about a
future quantum computer forging.

So a milestone can ask for a different kind of signature: **ML-DSA-65**, the
lattice scheme NIST standardised in FIPS 204. Stellar's Protocol 30 taught the
host to verify it, so the check happens on-chain, in the contract, not in a
script you have to trust.

There is also a second contract, `contracts/pq-account/`: a Stellar account
whose only signer is post-quantum. Point VeilPay's operator at it and the
agent's spending authority is post-quantum too, while the spend caps carry on
working exactly as before.

### Why it is built this way

**The key is stored as a hash.** An ML-DSA-65 verifying key is 1952 bytes. The
milestone's `expect` field holds 32. So the milestone commits to
`sha256(public_key)`, and whoever settles presents the key along with the
signature; the contract hashes it and checks it matches before verifying
anything. This is what the other ML-DSA verifiers on Stellar do, for the same
reason, and it gives nothing away — a key that hashes correctly *is* the key the
employer named.

**One signer, not two.** `pq-account` accepts ML-DSA and nothing else. An
account that accepted *either* ed25519 *or* ML-DSA for the same action would be
no safer than ed25519: an attacker who can forge the weaker signature simply
never touches the stronger one. Requiring both is a real design, offering a
choice is not.

**A context string.** Signatures are made under `veilpay-mldsa-v1`. FIPS 204
lets the signer pick one, and every project on Stellar picked differently, so a
signature made for another project cannot be replayed here.

### What it does *not* do

The transaction carrying the settlement is still signed with ed25519, like every
Stellar transaction. Protocol 30 added verification *inside contracts*, not a
new envelope signature. So this hardens the attestor's promise, not the network
path. Post-quantum signing for ordinary Stellar accounts is on the roadmap, not
shipped.

### How to verify it

```bash
cd contracts && cargo test ml_dsa -- --nocapture
```

Eight tests, signing with `fips204` — a real FIPS 204 implementation, not a
fixture — so the test signs exactly what the host verifies. Watch for
`a_signature_made_for_another_context_is_refused`, which proves the context
string is load-bearing, and the printed CPU cost.

```bash
cd contracts && cargo test -p pq-account -- --nocapture
```

Nine tests on the smart account, including that an uninitialised account
authorises nothing and that its signer cannot be replaced.

```bash
npm run demo:pq
```

Against the live Testnet contracts. You should see, in order:

| Step | Expected |
|---|---|
| Key size | `attestor key: 1952 bytes (ML-DSA-65)` |
| Commitment agreement | the contract and the SDK print the same hash |
| Forged signature | refused — `Error(Crypto, InvalidInput)`, the host trapping |
| Valid signature, wrong attestor | refused — `MlDsaKeyMismatch (#35)` |
| ed25519 on a post-quantum milestone | refused — `WrongProofKind (#27)` |
| The real attestation | **2 XLM paid**, kind reads back `ml-dsa-attestation` |
| The smart account | its enrolled signer hash |

In the console, open **Milestones**, pick **Post-quantum**, generate an attestor
key and commit a milestone; settle it from the same tab. The signing happens in
your browser — the key never reaches a server — and the lattice code is loaded
only at that point, so reading the ledger never downloads it.

### Cost, which is the real question

| Operation | CPU instructions | Share of the 100M mainnet limit |
|---|---|---|
| Milestone settled on an ML-DSA attestation | 3,015,726 | 3.0% |
| `__check_auth` on the post-quantum account | 2,675,104 | 2.7% |

Both tests enforce real mainnet resource limits, so these are checked, not
estimated. It fits comfortably — the cost is in the bytes, not the arithmetic.
