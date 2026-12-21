/**
 * Receipt format v1. Must stay byte-compatible with scripts/deploy-testnet.mjs.
 *
 *   plaintext  = UTF-8 JSON { recipient, amount, role, invoiceId, timestamp, salt }
 *   commitment = sha256(plaintext)
 *   key        = HKDF-SHA256(ikm = X25519(eph, auditor), salt = ephPub || auditorPub,
 *                            info = "veilpay-receipt-v1", 32 bytes)
 *   ciphertext = ephPub(32) || nonce(12) || tag(16) || AES-256-GCM(plaintext)
 */
import { gcm } from "@noble/ciphers/aes.js";
import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";

const INFO = utf8ToBytes("veilpay-receipt-v1");

export type Receipt = {
  recipient: string;
  /** Integer amount in the token's smallest unit, as a decimal string. */
  amount: string;
  role: string;
  invoiceId: string;
  /** What the money was for, when the payout settles a milestone. */
  deliverable?: string;
  /** Unix seconds. */
  timestamp: number;
};

export type SealedReceipt = {
  /** 32-byte commitment, hex. */
  commitment: string;
  /** Encrypted receipt, hex. */
  ciphertext: string;
};

export type OpenedReceipt = Receipt & { salt: string };

export class ReceiptError extends Error {}

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) {
    out.set(p, i);
    i += p.length;
  }
  return out;
};
const toBytes = (v: string | Uint8Array) => (typeof v === "string" ? hexToBytes(v) : v);
const deriveKey = (shared: Uint8Array, eph: Uint8Array, auditorPub: Uint8Array) =>
  hkdf(sha256, shared, concat(eph, auditorPub), INFO, 32);

export function generateViewKey(): { viewKey: string; publicKey: string } {
  const sk = randomBytes(32);
  return { viewKey: bytesToHex(sk), publicKey: bytesToHex(x25519.getPublicKey(sk)) };
}

/** The X25519 public key for an auditor view key (both hex). */
export function auditorPublicKey(viewKey: string): string {
  return bytesToHex(x25519.getPublicKey(toBytes(viewKey)));
}

/** Encrypts bytes to the auditor key: ephPub(32) || nonce(12) || tag(16) || ct. */
export function encryptToAuditor(auditorPubKey: string | Uint8Array, plain: Uint8Array): Uint8Array {
  const auditorPub = toBytes(auditorPubKey);
  if (auditorPub.length !== 32) throw new ReceiptError("auditor public key must be 32 bytes");
  const ephSk = randomBytes(32);
  const eph = x25519.getPublicKey(ephSk);
  const nonce = randomBytes(12);
  const key = deriveKey(x25519.getSharedSecret(ephSk, auditorPub), eph, auditorPub);
  const sealed = gcm(key, nonce).encrypt(plain); // ct || tag
  const ct = sealed.subarray(0, sealed.length - 16);
  const tag = sealed.subarray(sealed.length - 16);
  return concat(eph, nonce, tag, ct);
}

/** Decrypts bytes sealed with `encryptToAuditor`. Fails closed on a wrong key. */
export function decryptFromAuditor(viewKey: string | Uint8Array, ciphertext: string | Uint8Array): Uint8Array {
  const sk = toBytes(viewKey);
  const b = toBytes(ciphertext);
  if (b.length < 61) throw new ReceiptError("ciphertext too short");
  const eph = b.subarray(0, 32);
  const nonce = b.subarray(32, 44);
  const tag = b.subarray(44, 60);
  const ct = b.subarray(60);
  const key = deriveKey(x25519.getSharedSecret(sk, eph), eph, x25519.getPublicKey(sk));
  try {
    return gcm(key, nonce).decrypt(concat(ct, tag));
  } catch {
    throw new ReceiptError("cannot decrypt: wrong view key or corrupted ciphertext");
  }
}

export function sealReceipt(auditorPubKey: string | Uint8Array, receipt: Receipt): SealedReceipt {
  const plain = utf8ToBytes(JSON.stringify({ ...receipt, salt: bytesToHex(randomBytes(16)) }));
  return {
    commitment: bytesToHex(sha256(plain)),
    ciphertext: bytesToHex(encryptToAuditor(auditorPubKey, plain)),
  };
}

/** Decrypts a receipt and checks it against its on-chain commitment. */
export function openReceipt(
  viewKey: string | Uint8Array,
  record: { ciphertext: string | Uint8Array; commitment: string | Uint8Array },
): OpenedReceipt {
  const plain = decryptFromAuditor(viewKey, record.ciphertext);
  if (bytesToHex(sha256(plain)) !== bytesToHex(toBytes(record.commitment))) {
    throw new ReceiptError("receipt does not match its on-chain commitment");
  }
  return JSON.parse(new TextDecoder().decode(plain)) as OpenedReceipt;
}
