/**
 * Post-quantum attestors: ML-DSA-65 signing for VeilPay milestones.
 *
 * A milestone attestor vouches that work landed, and its signature is what
 * releases the money. That key can sit in a CI system for years, which is the
 * case for signing it with something a quantum computer cannot forge. ML-DSA is
 * the lattice scheme NIST standardised in FIPS 204; Protocol 30 (CAP-87) taught
 * the Stellar host to verify it, so the check happens on-chain, not here.
 *
 * Nothing else about the milestone changes. The recipient is still fixed when
 * the milestone is created, so a post-quantum proof still cannot redirect the
 * payment -- it only decides whether it happens.
 *
 * ## What is not post-quantum
 *
 * The *transaction* carrying the settlement is still signed with ed25519, as
 * every Stellar transaction is: Protocol 30 added in-contract verification, not
 * a new transaction signature. So this hardens the attestor's promise, not the
 * network path. Say it that way round in any pitch.
 */
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, randomBytes } from "@noble/hashes/utils.js";
import { ReceiptError } from "./receipt.js";

/**
 * The domain separation string VeilPay attestations are signed under, matching
 * `ML_DSA_CONTEXT` in the contract.
 *
 * FIPS 204 lets the signer pick up to 255 bytes of context, and every project
 * on Stellar picked a different one, so a signature made for another project
 * will not verify here and ours will not verify there. Changing this string
 * invalidates every signature ever made under it.
 */
export const ML_DSA_CONTEXT = new TextEncoder().encode("veilpay-mldsa-v1");

/** Byte lengths the host requires, from FIPS 204. */
export const ML_DSA_65_PUBLIC_KEY_BYTES = 1952;
export const ML_DSA_65_SIGNATURE_BYTES = 3309;

/**
 * A fresh ML-DSA-65 attestor key.
 *
 * `secretKey` stays with the attestor. `publicKey` is 1952 bytes of hex, which
 * is too large for the contract's 32-byte `expect` field -- commit to
 * `mlDsaKeyHash(publicKey)` instead and present the key when settling.
 */
export function generateMlDsaAttestorKey(): { secretKey: string; publicKey: string; seed: string } {
  const seed = randomBytes(32);
  const { publicKey, secretKey } = ml_dsa65.keygen(seed);
  return { secretKey: bytesToHex(secretKey), publicKey: bytesToHex(publicKey), seed: bytesToHex(seed) };
}

/** Recover an attestor's keys from the 32-byte seed, so only the seed needs keeping. */
export function mlDsaKeyFromSeed(seed: string): { secretKey: string; publicKey: string } {
  const bytes = hexToBytes(seed);
  if (bytes.length !== 32) throw new ReceiptError(`ML-DSA seed must be 32 bytes, got ${bytes.length}`);
  const { publicKey, secretKey } = ml_dsa65.keygen(bytes);
  return { secretKey: bytesToHex(secretKey), publicKey: bytesToHex(publicKey) };
}

/**
 * What to commit to as a milestone's `expect`: the SHA-256 of the attestor's
 * public key. The contract publishes the same value from `ml_dsa_key_hash`, and
 * a live test checks the two agree.
 */
export function mlDsaKeyHash(publicKey: string): string {
  const key = hexToBytes(publicKey);
  if (key.length !== ML_DSA_65_PUBLIC_KEY_BYTES) {
    throw new ReceiptError(
      `ML-DSA-65 public key must be ${ML_DSA_65_PUBLIC_KEY_BYTES} bytes, got ${key.length}`,
    );
  }
  return bytesToHex(sha256(key));
}

/**
 * Sign a milestone's attestation digest, which must come from the contract's
 * own `get_attestation_digest` so the bytes signed are the bytes verified.
 */
export function signMlDsaAttestation(secretKey: string, digest: string): string {
  const message = hexToBytes(digest);
  if (message.length !== 32) throw new ReceiptError(`digest must be 32 bytes, got ${message.length}`);
  const signature = ml_dsa65.sign(message, hexToBytes(secretKey), { context: ML_DSA_CONTEXT });
  if (signature.length !== ML_DSA_65_SIGNATURE_BYTES) {
    throw new ReceiptError(`unexpected ML-DSA signature length ${signature.length}`);
  }
  return bytesToHex(signature);
}

/**
 * Check a signature locally before paying a fee to have it rejected on-chain.
 * The contract is the authority; this only saves a wasted transaction.
 */
export function verifyMlDsaAttestation(publicKey: string, digest: string, signature: string): boolean {
  try {
    return ml_dsa65.verify(hexToBytes(signature), hexToBytes(digest), hexToBytes(publicKey), {
      context: ML_DSA_CONTEXT,
    });
  } catch {
    return false;
  }
}
