import { test } from "node:test";
import assert from "node:assert/strict";
import { ERROR_CODES, ERROR_HINTS, VeilPayError } from "./client.js";

test("every contract error code has a hint", () => {
  for (const name of Object.values(ERROR_CODES)) {
    assert.ok(ERROR_HINTS[name]?.hint.length > 10, `missing hint for ${name}`);
  }
});

test("VeilPayError.from parses a simulation failure into code, name and hint", () => {
  const e = VeilPayError.from(new Error("HostError: Error(Contract, #7)\nEvent log ..."));
  assert.ok(e);
  assert.equal(e.code, 7);
  assert.equal(e.name, "ExceedsMaxPerTx");
  assert.match(e.hint, /per-payout limit/);
  assert.equal(e.retryable, false);
  assert.equal(VeilPayError.from(new Error("Error(Contract, #8)"))?.retryable, true);
});

test("non-contract errors are not misread as contract errors", () => {
  assert.equal(VeilPayError.from(new Error("fetch failed")), undefined);
});

test("VeilPayError.from passes an existing VeilPayError through", () => {
  const original = new VeilPayError(6, "OperatorRevoked");
  assert.equal(VeilPayError.from(original), original);
});
