import assert from "node:assert/strict";
import { test } from "node:test";
import { auditorPublicKey, generateViewKey, openReceipt, ReceiptError, sealReceipt } from "./receipt.js";
import { fromStroops, toStroops } from "./config.js";

const receipt = { recipient: "GABC", amount: "45000000000", role: "Engineer", invoiceId: "INV-9", timestamp: 1 };

test("seal and open round-trip", () => {
  const { viewKey, publicKey } = generateViewKey();
  assert.equal(auditorPublicKey(viewKey), publicKey);
  const sealed = sealReceipt(publicKey, receipt);
  const opened = openReceipt(viewKey, sealed);
  assert.deepEqual({ ...opened, salt: undefined }, { ...receipt, salt: undefined });
  assert.match(opened.salt, /^[0-9a-f]{32}$/);
});

test("same receipt gives a different commitment each time", () => {
  const { publicKey } = generateViewKey();
  assert.notEqual(sealReceipt(publicKey, receipt).commitment, sealReceipt(publicKey, receipt).commitment);
});

test("wrong key, tampering and swapped commitments are rejected", () => {
  const a = generateViewKey();
  const sealed = sealReceipt(a.publicKey, receipt);
  assert.throws(() => openReceipt(generateViewKey().viewKey, sealed), ReceiptError);
  const flipped = sealed.ciphertext.slice(0, -2) + (sealed.ciphertext.endsWith("00") ? "01" : "00");
  assert.throws(() => openReceipt(a.viewKey, { ...sealed, ciphertext: flipped }), ReceiptError);
  const other = sealReceipt(a.publicKey, { ...receipt, amount: "1" });
  assert.throws(() => openReceipt(a.viewKey, { ...sealed, commitment: other.commitment }), /commitment/);
});

test("stroop conversion", () => {
  assert.equal(toStroops("25"), 250000000n);
  assert.equal(toStroops("0.0000001"), 1n);
  assert.equal(fromStroops(250000000n), "25");
  assert.equal(fromStroops(15000001n), "1.5000001");
  assert.throws(() => toStroops("1.23456789"));
  assert.throws(() => toStroops("-1"));
});
