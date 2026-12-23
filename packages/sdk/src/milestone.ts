/**
 * Pay-on-proof milestones: money committed to a deliverable, released only
 * when the proof of delivery arrives.
 *
 * Two kinds of proof, chosen per milestone:
 *
 *   Attestation — a named attestor's ed25519 signature over the artifact.
 *                 The attestor is whoever you already trust to say the work
 *                 landed: a CI bot signing a merged commit, an x402 endpoint
 *                 signing a receipt, a client signing a delivery hash.
 *
 *   Preimage    — `expect = sha256(artifact)`, released by presenting the
 *                 artifact. Simpler and attestor-free, but be clear about what
 *                 it shows: knowledge of the artifact, not delivery of work.
 *                 Anyone who learns the artifact can trigger the payment.
 *
 * Neither releases money to anywhere but the recipient fixed when the
 * milestone was created, so submitting a proof is safe to leave open to
 * anyone — including a relayer paying the fee on a contractor's behalf.
 */
import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { ReceiptError } from "./receipt.js";

export type ProofKind = "attestation" | "preimage" | "ml-dsa-attestation";

/**
 * The on-chain discriminants, mirroring `ProofKind` in types.rs.
 *
 * A table rather than a conditional, because a conditional silently sends an
 * unrecognised kind down the ed25519 path: an employer who asked for a
 * post-quantum attestor would get a classical one and never be told.
 */
export const PROOF_KINDS = { attestation: 0, preimage: 1, "ml-dsa-attestation": 2 } as const;

/** The discriminant for a kind, refusing anything that is not one. */
export function proofKindCode(kind: ProofKind): number {
  const code = PROOF_KINDS[kind];
  if (code === undefined) throw new ReceiptError(`unknown proof kind: ${String(kind)}`);
  return code;
}

/** The kind a discriminant stands for, refusing anything unrecognised. */
export function proofKindName(code: number): ProofKind {
  const found = (Object.keys(PROOF_KINDS) as ProofKind[]).find((k) => PROOF_KINDS[k] === code);
  if (!found) throw new ReceiptError(`unknown proof kind code: ${code}`);
  return found;
}

/** A fresh attestor keypair. Keep `secretKey` off-chain; publish `publicKey`. */
export function generateAttestorKey(): { secretKey: string; publicKey: string } {
  const secretKey = randomBytes(32);
  return {
    secretKey: bytesToHex(secretKey),
    publicKey: bytesToHex(ed25519.getPublicKey(secretKey)),
  };
}

export function attestorPublicKey(secretKey: string): string {
  return bytesToHex(ed25519.getPublicKey(seed32(secretKey, "attestor secret key")));
}

/**
 * The artifact bytes for a deliverable identified by a string — a commit id, an
 * x402 receipt id, a delivery hash. Hashed so that any identifier, of any
 * length, fits the contract's 32-byte artifact.
 */
export function artifactBytes(artifact: string | Uint8Array): Uint8Array {
  return typeof artifact === "string" ? sha256(utf8ToBytes(artifact)) : artifact;
}

/** The 32-byte artifact id an attestation milestone is settled with, hex. */
export function artifactId(artifact: string | Uint8Array): string {
  const bytes = artifactBytes(artifact);
  if (bytes.length !== 32) throw new ReceiptError("an artifact id must be 32 bytes");
  return bytesToHex(bytes);
}

/**
 * What a preimage milestone stores as `expect`: `sha256(artifact)`.
 *
 * Pass the exact bytes that will later be presented to `settle_with_preimage`.
 * They must be 1..=128 bytes, the contract's limit.
 */
export function preimageExpect(artifact: string | Uint8Array): { expect: string; artifact: string } {
  const bytes = typeof artifact === "string" ? utf8ToBytes(artifact) : artifact;
  if (bytes.length === 0 || bytes.length > 128) {
    throw new ReceiptError("an artifact must be 1 to 128 bytes");
  }
  return { expect: bytesToHex(sha256(bytes)), artifact: bytesToHex(bytes) };
}

/**
 * Sign a milestone's attestation digest, as returned by
 * `client.getAttestationDigest(milestoneId, artifactId)`.
 *
 * The digest already names this contract and this milestone, so the signature
 * cannot be replayed onto another milestone or another deployment — but it is
 * only ever as meaningful as the attestor's own check that the work landed.
 */
export function signAttestation(secretKey: string, digest: string): string {
  const d = hexToBytes(digest);
  if (d.length !== 32) throw new ReceiptError("an attestation digest must be 32 bytes");
  return bytesToHex(ed25519.sign(d, seed32(secretKey, "attestor secret key")));
}

function seed32(hex: string, what: string): Uint8Array {
  const bytes = hexToBytes(hex);
  if (bytes.length !== 32) throw new ReceiptError(`${what} must be 32 bytes`);
  return bytes;
}
