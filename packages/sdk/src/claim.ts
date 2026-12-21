/**
 * Sealed payouts and stealth claim links. Browser-safe: @noble/* only.
 *
 *   commitment = sha256("veilpay-claim-v1" || amount as 16-byte big-endian || salt(32))
 *   claim key  = one-time ed25519 keypair; its 32-byte seed lives only in the link
 *   link       = <origin>/claim#v1.<slotId>.<seed b64url>.<amount>.<salt b64url>
 *   claim      = ed25519 signature over get_claim_digest(slotId, to), computed by the contract
 *
 * The fragment after # is never sent to a server by browsers, so the server
 * that relays a claim never learns the claim key.
 */
import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { decryptFromAuditor, encryptToAuditor, ReceiptError } from "./receipt.js";

const DOMAIN = utf8ToBytes("veilpay-claim-v1");

export type SealedPayee = {
  /** Integer amount in the token's smallest unit. */
  amount: bigint;
  /** Who this is for, as the employer knows them. Only the auditor can read it. */
  payee: string;
  role: string;
  invoiceId: string;
};

/** What goes on-chain for one payee (all hex). */
export type SealedSlotData = { commitment: string; claim_key: string; ciphertext: string };

/** What the payee needs to claim. Keep it secret: it is a bearer credential. */
export type ClaimSecret = { seed: string; amount: string; salt: string };

/** The auditor's view of one slot. */
export type SealedPayoutReceipt = {
  v: "sealed-1";
  payee: string;
  amount: string;
  role: string;
  invoiceId: string;
  timestamp: number;
  claimSalt: string;
};

export function claimCommitment(amount: bigint, saltHex: string): string {
  if (amount < 0n || amount >= 1n << 127n) throw new ReceiptError("amount out of range");
  const be = new Uint8Array(16);
  let v = amount;
  for (let i = 15; i >= 0; i--) {
    be[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  const salt = hexToBytes(saltHex);
  if (salt.length !== 32) throw new ReceiptError("salt must be 32 bytes");
  const pre = new Uint8Array(DOMAIN.length + 16 + 32);
  pre.set(DOMAIN, 0);
  pre.set(be, DOMAIN.length);
  pre.set(salt, DOMAIN.length + 16);
  return bytesToHex(sha256(pre));
}

/** Creates the on-chain slot and the matching claim secret for one payee. */
export function sealPayee(auditorPubKey: string, p: SealedPayee, timestamp = Math.floor(Date.now() / 1000)) {
  if (p.amount <= 0n) throw new ReceiptError("amount must be positive");
  const seed = randomBytes(32);
  const salt = bytesToHex(randomBytes(32));
  const receipt: SealedPayoutReceipt = {
    v: "sealed-1",
    payee: p.payee,
    amount: p.amount.toString(),
    role: p.role,
    invoiceId: p.invoiceId,
    timestamp,
    claimSalt: salt,
  };
  const slot: SealedSlotData = {
    commitment: claimCommitment(p.amount, salt),
    claim_key: bytesToHex(ed25519.getPublicKey(seed)),
    ciphertext: bytesToHex(encryptToAuditor(auditorPubKey, utf8ToBytes(JSON.stringify(receipt)))),
  };
  const secret: ClaimSecret = { seed: bytesToHex(seed), amount: p.amount.toString(), salt };
  return { slot, secret };
}

/** Signs the contract's claim digest with the link's one-time key. */
export function signClaim(seedHex: string, digestHex: string): string {
  return bytesToHex(ed25519.sign(hexToBytes(digestHex), hexToBytes(seedHex)));
}

export function claimPublicKey(seedHex: string): string {
  return bytesToHex(ed25519.getPublicKey(hexToBytes(seedHex)));
}

const b64u = (hex: string) =>
  btoa(String.fromCharCode(...hexToBytes(hex))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return bytesToHex(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};

export function encodeClaimLink(origin: string, slotId: number, s: ClaimSecret): string {
  return `${origin.replace(/\/$/, "")}/claim#v1.${slotId}.${b64u(s.seed)}.${s.amount}.${b64u(s.salt)}`;
}

/** Parses the part after # (with or without the #). Throws on anything malformed. */
export function decodeClaimLink(fragment: string): { slotId: number; secret: ClaimSecret } {
  const parts = fragment.replace(/^#/, "").split(".");
  if (parts.length !== 5 || parts[0] !== "v1") throw new ReceiptError("This is not a VeilPay claim link.");
  const [, slot, seed, amount, salt] = parts;
  if (!/^\d+$/.test(slot) || !/^\d+$/.test(amount)) throw new ReceiptError("The claim link is damaged.");
  const secret = { seed: unb64u(seed), amount, salt: unb64u(salt) };
  if (secret.seed.length !== 64 || secret.salt.length !== 64) throw new ReceiptError("The claim link is damaged.");
  return { slotId: Number(slot), secret };
}

/**
 * Auditor check for one slot: decrypt, then recompute the claim commitment
 * from the revealed amount and salt and compare it with the on-chain one.
 */
export function openSealedSlot(
  viewKey: string | Uint8Array,
  slot: { ciphertext: string; commitment: string },
): SealedPayoutReceipt {
  const r = JSON.parse(new TextDecoder().decode(decryptFromAuditor(viewKey, slot.ciphertext))) as SealedPayoutReceipt;
  if (r.v !== "sealed-1") throw new ReceiptError("not a sealed-payout receipt");
  if (claimCommitment(BigInt(r.amount), r.claimSalt) !== slot.commitment) {
    throw new ReceiptError("receipt does not match its on-chain commitment");
  }
  return r;
}
