import { test } from "node:test";
import assert from "node:assert/strict";
import { ed25519 } from "@noble/curves/ed25519.js";
import { hexToBytes } from "@noble/hashes/utils.js";
import {
  blindingSum,
  claimCommitment,
  claimPublicKey,
  decodeClaimLink,
  encodeClaimLink,
  openSealedSlot,
  randomBlinding,
  sealBatch,
  sealPayee,
  signClaim,
  verifyBatchSum,
} from "./claim.js";
import { generateViewKey } from "./receipt.js";

test("a commitment is a 64-byte curve point that depends on both inputs", () => {
  const blinding = "65".repeat(32);
  const c = claimCommitment(300n, blinding);
  assert.equal(c.length, 128);
  assert.notEqual(c, claimCommitment(301n, blinding));
  assert.notEqual(c, claimCommitment(300n, "66".repeat(32)));
  // Deterministic for a given pair.
  assert.equal(c, claimCommitment(300n, blinding));
});

test("commitments add, which is what lets the contract check a batch's total", () => {
  const b1 = randomBlinding();
  const b2 = randomBlinding();
  const sum = blindingSum([
    { seed: "", amount: "", blinding: b1 },
    { seed: "", amount: "", blinding: b2 },
  ]);
  assert.ok(verifyBatchSum([claimCommitment(300n, b1), claimCommitment(200n, b2)], 500n, sum));
  // A total that does not match the parts cannot be opened by the same sum.
  assert.ok(!verifyBatchSum([claimCommitment(300n, b1), claimCommitment(200n, b2)], 501n, sum));
});

test("sealBatch produces slots that balance against their total", () => {
  const { publicKey } = generateViewKey();
  const { slots, secrets, total, blindingSum: sum } = sealBatch(publicKey, [
    { amount: 300n, payee: "Ada", role: "Engineer", invoiceId: "INV-1" },
    { amount: 150n, payee: "Grace", role: "Design", invoiceId: "INV-2" },
    { amount: 50n, payee: "Alan", role: "Ops", invoiceId: "INV-3" },
  ]);
  assert.equal(total, 500n);
  assert.equal(slots.length, 3);
  assert.equal(secrets.length, 3);
  assert.ok(verifyBatchSum(slots.map((s) => s.commitment), total, sum));
  // Every payee gets a distinct one-time claim key.
  assert.equal(new Set(slots.map((s) => s.claim_key)).size, 3);
});

test("a batch declaring the wrong total does not balance", () => {
  const { publicKey } = generateViewKey();
  const { slots, blindingSum: sum } = sealBatch(publicKey, [
    { amount: 400n, payee: "a", role: "r", invoiceId: "i" },
    { amount: 400n, payee: "b", role: "r", invoiceId: "i" },
  ]);
  // What a dishonest employer would try: promise 800, declare 500.
  assert.ok(!verifyBatchSum(slots.map((s) => s.commitment), 500n, sum));
});

test("sealed slot opens for the auditor and verifies against its commitment", () => {
  const { viewKey, publicKey } = generateViewKey();
  const { slot, secret } = sealPayee(publicKey, { amount: 25_0000000n, payee: "Ada", role: "Engineer", invoiceId: "INV-9" });
  const r = openSealedSlot(viewKey, slot);
  assert.equal(r.amount, secret.amount);
  assert.equal(r.payee, "Ada");
  assert.equal(slot.claim_key, claimPublicKey(secret.seed));
  assert.throws(
    () => openSealedSlot(viewKey, { ...slot, commitment: claimCommitment(1n, randomBlinding()) }),
    /commitment/,
  );
  assert.throws(() => openSealedSlot(generateViewKey().viewKey, slot), /wrong view key/);
});

test("claim links round-trip and reject damage", () => {
  const { publicKey } = generateViewKey();
  const { secret } = sealPayee(publicKey, { amount: 7n, payee: "x", role: "r", invoiceId: "i" });
  const link = encodeClaimLink("https://veilpay.example/", 12, secret);
  assert.match(link, /^https:\/\/veilpay\.example\/claim#v2\.12\./);
  const back = decodeClaimLink(new URL(link).hash);
  assert.deepEqual(back, { slotId: 12, secret });
  assert.throws(() => decodeClaimLink("#v2.12.abc"), /not a VeilPay claim link/);
  assert.throws(() => decodeClaimLink("#v2.x.a.b.c"), /damaged/);
});

test("links from the hash-commitment version are refused rather than misread", () => {
  assert.throws(() => decodeClaimLink("#v1.12.c2VlZA.7.c2FsdA"), /older version/);
});

test("claim signatures verify under the slot's claim key", () => {
  const { publicKey } = generateViewKey();
  const { slot, secret } = sealPayee(publicKey, { amount: 1n, payee: "x", role: "r", invoiceId: "i" });
  const digest = "ab".repeat(32);
  const sig = signClaim(secret.seed, digest);
  assert.ok(ed25519.verify(hexToBytes(sig), hexToBytes(digest), hexToBytes(slot.claim_key)));
});

test("blinding factors are in range and not reused", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 50; i++) {
    const b = randomBlinding();
    assert.equal(b.length, 64);
    assert.notEqual(BigInt("0x" + b), 0n);
    seen.add(b);
  }
  assert.equal(seen.size, 50);
});
