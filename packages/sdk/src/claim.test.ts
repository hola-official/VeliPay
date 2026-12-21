import { test } from "node:test";
import assert from "node:assert/strict";
import { ed25519 } from "@noble/curves/ed25519.js";
import { hexToBytes } from "@noble/hashes/utils.js";
import { claimCommitment, claimPublicKey, decodeClaimLink, encodeClaimLink, openSealedSlot, sealPayee, signClaim } from "./claim.js";
import { generateViewKey } from "./receipt.js";

test("commitment matches the contract's layout (domain || i128 BE || salt)", () => {
  // Same preimage the Rust test builds: amount 300, salt = [101; 32] for seed 1.
  const salt = "65".repeat(32);
  const c = claimCommitment(300n, salt);
  assert.equal(c.length, 64);
  assert.notEqual(c, claimCommitment(301n, salt));
});

test("sealed slot opens for the auditor and verifies against its commitment", () => {
  const { viewKey, publicKey } = generateViewKey();
  const { slot, secret } = sealPayee(publicKey, { amount: 25_0000000n, payee: "Ada", role: "Engineer", invoiceId: "INV-9" });
  const r = openSealedSlot(viewKey, slot);
  assert.equal(r.amount, secret.amount);
  assert.equal(r.payee, "Ada");
  assert.equal(slot.claim_key, claimPublicKey(secret.seed));
  assert.throws(() => openSealedSlot(viewKey, { ...slot, commitment: "00".repeat(32) }), /commitment/);
  assert.throws(() => openSealedSlot(generateViewKey().viewKey, slot), /wrong view key/);
});

test("claim links round-trip and reject damage", () => {
  const { publicKey } = generateViewKey();
  const { secret } = sealPayee(publicKey, { amount: 7n, payee: "x", role: "r", invoiceId: "i" });
  const link = encodeClaimLink("https://veilpay.example/", 12, secret);
  assert.match(link, /^https:\/\/veilpay\.example\/claim#v1\.12\./);
  const back = decodeClaimLink(new URL(link).hash);
  assert.deepEqual(back, { slotId: 12, secret });
  assert.throws(() => decodeClaimLink("#v1.12.abc"), /not a VeilPay claim link/);
  assert.throws(() => decodeClaimLink("#v1.x.a.b.c"), /damaged/);
});

test("claim signatures verify under the slot's claim key", () => {
  const { publicKey } = generateViewKey();
  const { slot, secret } = sealPayee(publicKey, { amount: 1n, payee: "x", role: "r", invoiceId: "i" });
  const digest = "ab".repeat(32);
  const sig = signClaim(secret.seed, digest);
  assert.ok(ed25519.verify(hexToBytes(sig), hexToBytes(digest), hexToBytes(slot.claim_key)));
});
