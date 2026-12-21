// Integration check against the live Testnet deployment (read-only).
// Run: node --test dist/live.test.js   (needs AUDITOR_VIEW_KEY for the decrypt step)
import assert from "node:assert/strict";
import { test } from "node:test";
import { auditorPublicKey, decryptAuditLedger, VeilPayClient, VeilPayError } from "./index.js";
import { blindingSum, claimCommitment, randomBlinding, verifyBatchSum } from "./claim.js";

const client = new VeilPayClient();

test("reads config, records and policy from Testnet", async () => {
  const cfg = await client.getConfig();
  assert.match(cfg.admin, /^G[A-Z2-7]{55}$/);
  const records = await client.fetchPublicLedger();
  assert.ok(records.length >= 2);
  assert.match(records[0].commitment, /^[0-9a-f]{64}$/);
  if (process.env.AUDITOR_VIEW_KEY) {
    assert.equal(auditorPublicKey(process.env.AUDITOR_VIEW_KEY), cfg.auditor_pubkey);
    const opened = decryptAuditLedger(process.env.AUDITOR_VIEW_KEY, records);
    assert.ok(opened.every((r) => r.receipt), JSON.stringify(opened.filter((r) => r.error)));
    console.log(opened.map((r) => `${r.receipt!.invoiceId} ${r.receipt!.amount}`));
  }
  await assert.rejects(client.getPolicy(cfg.token), (e) => e instanceof VeilPayError && e.name === "PolicyNotFound");
});

// The whole solvency argument rests on the SDK and the contract computing the
// same curve points. If they ever disagreed, batches would be rejected (or,
// worse, accepted on a different arithmetic than the one we reason about), so
// check it against the live deployment rather than trusting both copies of the
// generator constants.
test("the SDK and the deployed contract agree on commitment arithmetic", async () => {
  const blinding = randomBlinding();
  const local = claimCommitment(1234n, blinding);
  const onChain = await client.commitAmount(1234n, blinding);
  assert.equal(local, onChain, "pedersen.rs and claim.ts disagree — check the H constant in both");

  // And the homomorphism the contract relies on, end to end.
  const b1 = randomBlinding();
  const b2 = randomBlinding();
  const sum = blindingSum([
    { seed: "", amount: "", blinding: b1 },
    { seed: "", amount: "", blinding: b2 },
  ]);
  assert.equal(
    await client.commitAmount(500n, sum),
    await (async () => {
      // 300·G + b1·H  +  200·G + b2·H  must equal  500·G + (b1+b2)·H
      const parts = [claimCommitment(300n, b1), claimCommitment(200n, b2)];
      assert.ok(verifyBatchSum(parts, 500n, sum));
      return claimCommitment(500n, sum);
    })(),
  );
});

test("every sealed batch on Testnet still balances", async () => {
  const count = await client.getBatchCount();
  if (count === 0) return console.log("no sealed batches on this deployment yet");
  const batches = await client.getSealedBatches(Math.max(0, count - 10), 10);
  for (const b of batches) {
    const slots = await client.getBatchSlots(b.id);
    assert.ok(
      verifyBatchSum(slots.map((s) => s.commitment), b.total, b.blinding_sum),
      `batch ${b.id} does not balance locally`,
    );
    assert.ok(await client.verifyBatchSum(b.id), `batch ${b.id} does not balance on-chain`);
  }
  console.log(`${batches.length} sealed batch(es) verified against their totals`);
});
