// Integration check against the live Testnet deployment (read-only).
// Run: node --test dist/live.test.js   (needs AUDITOR_VIEW_KEY for the decrypt step)
import assert from "node:assert/strict";
import { test } from "node:test";
import { auditorPublicKey, decryptAuditLedger, VeilPayClient, VeilPayError } from "./index.js";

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
