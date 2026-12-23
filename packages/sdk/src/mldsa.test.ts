import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  generateMlDsaAttestorKey,
  mlDsaKeyFromSeed,
  mlDsaKeyHash,
  signMlDsaAttestation,
  verifyMlDsaAttestation,
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
} from "./mldsa.js";

const digest = "11".repeat(32);

test("an attestor key has the sizes FIPS 204 and the host require", () => {
  const { publicKey, secretKey } = generateMlDsaAttestorKey();
  assert.equal(publicKey.length / 2, ML_DSA_65_PUBLIC_KEY_BYTES);
  assert.ok(secretKey.length > 0);
});

test("a signature verifies, and is the length the contract expects", () => {
  const attestor = generateMlDsaAttestorKey();
  const sig = signMlDsaAttestation(attestor.secretKey, digest);
  assert.equal(sig.length / 2, ML_DSA_65_SIGNATURE_BYTES);
  assert.equal(verifyMlDsaAttestation(attestor.publicKey, digest, sig), true);
});

test("a signature does not carry to another digest or another attestor", () => {
  const attestor = generateMlDsaAttestorKey();
  const other = generateMlDsaAttestorKey();
  const sig = signMlDsaAttestation(attestor.secretKey, digest);
  assert.equal(verifyMlDsaAttestation(attestor.publicKey, "22".repeat(32), sig), false);
  assert.equal(verifyMlDsaAttestation(other.publicKey, digest, sig), false);
});

test("the seed alone recovers the same attestor", () => {
  const made = generateMlDsaAttestorKey();
  const again = mlDsaKeyFromSeed(made.seed);
  assert.equal(again.publicKey, made.publicKey);
  assert.equal(again.secretKey, made.secretKey);
});

test("the key hash is 32 bytes and refuses a key of the wrong size", () => {
  const { publicKey } = generateMlDsaAttestorKey();
  assert.equal(mlDsaKeyHash(publicKey).length / 2, 32);
  assert.throws(() => mlDsaKeyHash("00".repeat(32)), /1952 bytes/);
});

test("a digest that is not 32 bytes is refused rather than signed", () => {
  const { secretKey } = generateMlDsaAttestorKey();
  assert.throws(() => signMlDsaAttestation(secretKey, "00".repeat(16)), /32 bytes/);
});
