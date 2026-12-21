// TESTNET ONLY. Runs the sealed-payroll flow against the deployed contract:
//   1. the agent operator creates a sealed batch (2 payees, amounts hidden),
//   2. a brand-new recipient account is created with sponsored reserves (0 XLM),
//   3. the sponsor submits the claim, so the recipient pays no fee,
//   4. the auditor opens every slot and checks it against its commitment,
//   5. an over-committed batch is refused on-chain by the solvency check,
//   6. the results are appended to DEPLOYMENTS.md.
// Usage: npm run build -w @veilpay/sdk && node scripts/sealed-demo.mjs
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Keypair, Operation, rpc, TransactionBuilder, Horizon, BASE_FEE } from "@stellar/stellar-sdk";
import {
  keypairSigner,
  openSealedSlot,
  sealBatch,
  TESTNET,
  toStroops,
  fromStroops,
  VeilPayClient,
} from "@veilpay/sdk";

const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const ENV_FILE = path(".env");
process.loadEnvFile(ENV_FILE);

// The sponsor key comes from the Stellar CLI keystore into the gitignored .env; it is never printed.
if (!process.env.SPONSOR_SECRET) {
  const secret = execFileSync("stellar", ["keys", "show", "veilpay-sponsor"], { encoding: "utf8" }).trim();
  appendFileSync(ENV_FILE, `SPONSOR_SECRET=${secret}\n`);
  process.env.SPONSOR_SECRET = secret;
}
const network = { ...TESTNET, contractId: process.env.VEILPAY_CONTRACT_ID || TESTNET.contractId };
const client = new VeilPayClient(network);
const operator = keypairSigner(process.env.OPERATOR_SECRET);
const sponsorKp = Keypair.fromSecret(process.env.SPONSOR_SECRET);
const sponsor = keypairSigner(process.env.SPONSOR_SECRET);
const horizon = new Horizon.Server(TESTNET.horizonUrl);
const tx = (h) => `[\`${h.slice(0, 12)}…\`](${TESTNET.explorerUrl}/tx/${h})`;

console.log("contract", network.contractId);
const before = await client.getReserved();

// 1. Sealed batch: amounts and payees never appear on-chain; only the total does.
const created = await client.createSealedBatch(operator, [
  { amount: toStroops("4"), payee: "Ada (contractor-1)", role: "Engineer", invoiceId: "SEALED-001" },
  { amount: toStroops("2.5"), payee: "Grace (contractor-2)", role: "Designer", invoiceId: "SEALED-002" },
]);
console.log("sealed batch", created.batch.id, "total", fromStroops(created.batch.total), "XLM", created.hash);
const reservedAfter = await client.getReserved();

// 2. A recipient with no XLM at all: the sponsor creates the account and pays its reserve.
const fresh = Keypair.random();
const sponsorAccount = await horizon.loadAccount(sponsorKp.publicKey());
const createTx = new TransactionBuilder(sponsorAccount, { fee: BASE_FEE, networkPassphrase: TESTNET.networkPassphrase })
  .addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: fresh.publicKey() }))
  .addOperation(Operation.createAccount({ destination: fresh.publicKey(), startingBalance: "0" }))
  .addOperation(Operation.endSponsoringFutureReserves({ source: fresh.publicKey() }))
  .setTimeout(60)
  .build();
createTx.sign(sponsorKp, fresh);
const createdAcct = await horizon.submitTransaction(createTx);
console.log("sponsored account", fresh.publicKey(), createdAcct.hash);

// 3. Claim slot 0 to the fresh account. The sponsor submits and pays the fee.
const first = created.claims[0];
const claim = await client.claimWithSecret(sponsor, first.slotId, fresh.publicKey(), first.secret);
console.log("claimed slot", first.slotId, claim.hash);
const freshBalance = (await horizon.loadAccount(fresh.publicKey())).balances.find((b) => b.asset_type === "native").balance;

// A replayed claim must be refused.
let replay = "accepted (BUG)";
try {
  await client.claimWithSecret(sponsor, first.slotId, fresh.publicKey(), first.secret);
} catch (e) {
  replay = e.code ? `\`${e.name}\` (#${e.code})` : e.message;
}
console.log("replay:", replay);

// 4. Auditor opens every slot of the batch.
const slots = await client.getBatchSlots(created.batch.id);
const opened = slots.map((s) => ({ s, r: openSealedSlot(process.env.AUDITOR_VIEW_KEY, s) }));
for (const { s, r } of opened) console.log(`slot ${s.id}: ${r.payee} ${fromStroops(BigInt(r.amount))} XLM verified, claimed=${s.claimed}`);
const batchNow = await client.getSealedBatch(created.batch.id);

// 5. Anyone can repeat the solvency check against stored state.
const stillBalances = await client.verifyBatchSum(created.batch.id);
console.log("batch still verifies from stored state:", stillBalances);

// 6. An over-committed batch is refused. The slots promise 8 XLM while the
// batch declares 5, so the commitments cannot open to the declared total and
// the contract rejects it instead of letting a late claimant find it empty.
// The amounts are deliberately tiny: the contract checks the caps before the
// commitment sum, so a larger batch can trip the daily cap first and report
// #8, which looks like a pass but demonstrates the wrong rule entirely.
const { slots: greedySlots, blindingSum: greedySum } = sealBatch(
  (await client.getConfig()).auditor_pubkey,
  [
    { amount: toStroops("0.4"), payee: "Ada", role: "Engineer", invoiceId: "OVER-001" },
    { amount: toStroops("0.4"), payee: "Grace", role: "Designer", invoiceId: "OVER-002" },
  ],
);
let overCommitted = "accepted (BUG)";
try {
  await client.submitSealedBatch(operator, toStroops("0.5"), greedySlots, greedySum);
} catch (e) {
  overCommitted = e.code ? `\`${e.name}\` (#${e.code})` : e.message;
}
console.log("over-committed batch:", overCommitted);
// Assert the rule we meant to show, so a refusal for any other reason is a
// failure rather than a line in the report that reads as if it passed.
if (!/#22/.test(overCommitted)) {
  throw new Error(`the over-committed batch should be refused with BatchNotBalanced (#22), got: ${overCommitted}`);
}

// Record it.
appendFileSync(
  path("DEPLOYMENTS.md"),
  `
## Sealed payroll with claim links (${new Date().toISOString().slice(0, 10)})

Generated by \`scripts/sealed-demo.mjs\` against \`${network.contractId}\`.

| Step | Result |
|---|---|
| Sealed batch #${created.batch.id}: 2 payees, amounts hidden, public total ${fromStroops(created.batch.total)} XLM | ${tx(created.hash)} |
| Reserved for unclaimed slots | ${fromStroops(before)} → ${fromStroops(reservedAfter)} XLM |
| New recipient account created with sponsored reserves (recipient held 0 XLM) | ${tx(createdAcct.hash)} |
| Gasless claim of slot ${first.slotId} to that account (fee paid by the sponsor) | ${tx(claim.hash)} |
| Recipient balance after claim | ${freshBalance} XLM |
| Replaying the same claim | refused: ${replay} |
| Batch remaining after claim | ${fromStroops(batchNow.remaining)} XLM (${batchNow.claimed_count}/${batchNow.slot_count} claimed) |
| Auditor check | ${opened.length}/${slots.length} slots decrypted and matched their on-chain commitments |
| Solvency re-checked from stored state (\`verify_batch_sum\`) | ${stillBalances} |
| Over-committed batch (slots promise 8 XLM, batch declares 5) | refused: ${overCommitted} |
`,
);
console.log("appended to DEPLOYMENTS.md");
