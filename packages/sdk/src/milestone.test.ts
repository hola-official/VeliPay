import assert from "node:assert/strict";
import { test } from "node:test";

import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";

import {
  artifactId,
  attestorPublicKey,
  generateAttestorKey,
  preimageExpect,
  signAttestation,
} from "./milestone.js";

test("an attestor key round-trips", () => {
  const { secretKey, publicKey } = generateAttestorKey();
  assert.equal(hexToBytes(secretKey).length, 32);
  assert.equal(attestorPublicKey(secretKey), publicKey);
  // Two keys are not the same key.
  assert.notEqual(generateAttestorKey().publicKey, publicKey);
});

test("an attestation verifies under the attestor's published key", () => {
  const { secretKey, publicKey } = generateAttestorKey();
  const digest = bytesToHex(sha256(utf8ToBytes("digest")));
  const sig = signAttestation(secretKey, digest);
  assert.equal(hexToBytes(sig).length, 64);
  assert.ok(ed25519.verify(hexToBytes(sig), hexToBytes(digest), hexToBytes(publicKey)));
});

test("an attestation does not verify under anyone else's key", () => {
  const signer = generateAttestorKey();
  const other = generateAttestorKey();
  const digest = bytesToHex(sha256(utf8ToBytes("digest")));
  const sig = signAttestation(signer.secretKey, digest);
  assert.ok(!ed25519.verify(hexToBytes(sig), hexToBytes(digest), hexToBytes(other.publicKey)));
});

test("a preimage milestone expects sha256 of the exact artifact bytes", () => {
  const { expect, artifact } = preimageExpect("pr-1234-merged");
  assert.equal(artifact, bytesToHex(utf8ToBytes("pr-1234-merged")));
  assert.equal(expect, bytesToHex(sha256(utf8ToBytes("pr-1234-merged"))));
  // A different deliverable expects a different artifact.
  assert.notEqual(preimageExpect("pr-1235-merged").expect, expect);
});

test("artifacts the contract would refuse are refused here first", () => {
  assert.throws(() => preimageExpect(""), /1 to 128 bytes/);
  assert.throws(() => preimageExpect(new Uint8Array(129)), /1 to 128 bytes/);
  assert.doesNotThrow(() => preimageExpect(new Uint8Array(128)));
});

test("an artifact id is 32 bytes, whatever identifies the deliverable", () => {
  // A long commit URL and a short id both become 32 bytes.
  assert.equal(hexToBytes(artifactId("https://github.com/o/r/commit/abc")).length, 32);
  assert.equal(artifactId("abc"), bytesToHex(sha256(utf8ToBytes("abc"))));
  // Raw 32 bytes pass through, so a real commit hash can be used as-is.
  const raw = sha256(utf8ToBytes("commit"));
  assert.equal(artifactId(raw), bytesToHex(raw));
  assert.throws(() => artifactId(new Uint8Array(20)), /32 bytes/);
});

test("malformed keys and digests are rejected before signing", () => {
  const { secretKey } = generateAttestorKey();
  assert.throws(() => signAttestation(secretKey, "aabb"), /32 bytes/);
  assert.throws(() => attestorPublicKey("aabb"), /32 bytes/);
});
