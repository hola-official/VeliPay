import assert from "node:assert/strict";
import test from "node:test";
import {
  claimCommitment,
  claimPublicKey,
  deriveSlotSecret,
  findClaimRef,
  newClaimMaster,
  recoverSlotSecret,
  sealBatch,
  verifyBatchSum,
} from "./claim.js";

const AUDITOR = "5439db75c0cab5166bbd3ce1abcc6f427e7f2dac6a53604dff3e238366db5c7f";
const PAYEES = [
  { payee: "Ada", amount: 40000000n, role: "Engineer", invoiceId: "INV-1" },
  { payee: "Grace", amount: 25000000n, role: "Designer", invoiceId: "INV-2" },
];

test("the same master and ref derive the same secret every time", () => {
  const m = newClaimMaster();
  assert.deepEqual(deriveSlotSecret(m, 7, 0), deriveSlotSecret(m, 7, 0));
});

test("a different master, ref or index derives a different secret", () => {
  const a = newClaimMaster();
  const b = newClaimMaster();
  const base = deriveSlotSecret(a, 7, 0);
  for (const other of [deriveSlotSecret(b, 7, 0), deriveSlotSecret(a, 8, 0), deriveSlotSecret(a, 7, 1)]) {
    assert.notEqual(other.seed, base.seed, "seeds must not collide");
    assert.notEqual(other.blinding, base.blinding, "blindings must not collide");
  }
});

test("a derived blinding is a usable scalar, never zero and always in range", () => {
  const m = newClaimMaster();
  const r = BigInt("21888242871839275222246405745257275088548364400416034343698204186575808495617");
  for (let i = 0; i < 64; i++) {
    const v = BigInt("0x" + deriveSlotSecret(m, i, i).blinding);
    assert.ok(v > 0n && v < r, `blinding ${i} out of range`);
  }
});

test("a master must be 32 bytes", () => {
  assert.throws(() => deriveSlotSecret("abcd", 1, 0), /32 bytes/);
});

test("a derived batch still balances, so the contract will accept it", () => {
  const m = newClaimMaster();
  const { slots, total, blindingSum } = sealBatch(AUDITOR, PAYEES, 1700000000, { master: m, ref: 12 });
  assert.ok(verifyBatchSum(slots.map((s) => s.commitment), total, blindingSum));
});

test("sealing twice from one master reproduces the identical slots", () => {
  const m = newClaimMaster();
  const a = sealBatch(AUDITOR, PAYEES, 1700000000, { master: m, ref: 12 });
  const b = sealBatch(AUDITOR, PAYEES, 1700000000, { master: m, ref: 12 });
  assert.deepEqual(a.secrets, b.secrets, "the point of the feature: links are rebuildable");
  assert.deepEqual(
    a.slots.map((s) => [s.commitment, s.claim_key]),
    b.slots.map((s) => [s.commitment, s.claim_key]),
    "commitments and claim keys must match the ones already on the chain",
  );
});

test("the ciphertext still differs, because the receipt envelope is not derived", () => {
  const m = newClaimMaster();
  const a = sealBatch(AUDITOR, PAYEES, 1700000000, { master: m, ref: 12 });
  const b = sealBatch(AUDITOR, PAYEES, 1700000000, { master: m, ref: 12 });
  assert.notEqual(a.slots[0].ciphertext, b.slots[0].ciphertext, "an ephemeral X25519 key must never repeat");
});

test("an undeived batch is still random, so nothing changed by default", () => {
  const a = sealBatch(AUDITOR, PAYEES, 1700000000);
  const b = sealBatch(AUDITOR, PAYEES, 1700000000);
  assert.notEqual(a.secrets[0].seed, b.secrets[0].seed);
});

test("recovery rebuilds the secret and proves it against the chain's own data", () => {
  const m = newClaimMaster();
  const { slots, secrets } = sealBatch(AUDITOR, PAYEES, 1700000000, { master: m, ref: 12 });
  const got = recoverSlotSecret(m, 12, 1, PAYEES[1].amount, slots[1]);
  assert.deepEqual(got, secrets[1]);
});

test("recovery refuses a wrong amount instead of building a link that cannot be claimed", () => {
  const m = newClaimMaster();
  const { slots } = sealBatch(AUDITOR, PAYEES, 1700000000, { master: m, ref: 12 });
  assert.throws(() => recoverSlotSecret(m, 12, 1, 99n, slots[1]), /does not reopen/);
});

test("recovery refuses the wrong master", () => {
  const { slots } = sealBatch(AUDITOR, PAYEES, 1700000000, { master: newClaimMaster(), ref: 12 });
  assert.throws(() => recoverSlotSecret(newClaimMaster(), 12, 0, PAYEES[0].amount, slots[0]), /do not derive/);
});

test("the ref is found even when the predicted batch id was wrong", () => {
  const m = newClaimMaster();
  const { slots } = sealBatch(AUDITOR, PAYEES, 1700000000, { master: m, ref: 12 });
  // The batch was derived under 12 but the chain assigned 15: a race.
  assert.equal(findClaimRef(m, slots, 15), 12);
});

test("no ref is claimed for a batch this master did not create", () => {
  const { slots } = sealBatch(AUDITOR, PAYEES, 1700000000, { master: newClaimMaster(), ref: 12 });
  assert.equal(findClaimRef(newClaimMaster(), slots, 12), null);
});

test("a derived claim key is the one the contract will check a signature against", () => {
  const m = newClaimMaster();
  const { slots, secrets } = sealBatch(AUDITOR, PAYEES, 1700000000, { master: m, ref: 3 });
  slots.forEach((s, i) => assert.equal(claimPublicKey(secrets[i].seed), s.claim_key));
});

test("a derived commitment opens to the amount it was built from", () => {
  const m = newClaimMaster();
  const { slots, secrets } = sealBatch(AUDITOR, PAYEES, 1700000000, { master: m, ref: 3 });
  slots.forEach((s, i) => assert.equal(claimCommitment(BigInt(secrets[i].amount), secrets[i].blinding), s.commitment));
});
