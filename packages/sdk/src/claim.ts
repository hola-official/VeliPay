/**
 * Sealed payouts and stealth claim links. Browser-safe: @noble/* only.
 *
 *   commitment = amount·G + blinding·H on BN254 G1, as big-endian X ‖ Y (64 bytes)
 *   claim key  = one-time ed25519 keypair; its 32-byte seed lives only in the link
 *   link       = <origin>/claim#v2.<slotId>.<seed b64url>.<amount>.<blinding b64url>
 *   claim      = ed25519 signature over get_claim_digest(slotId, to), computed by the contract
 *
 * The fragment after # is never sent to a server by browsers, so the server
 * that relays a claim never learns the claim key.
 *
 * Commitments are Pedersen rather than hashes so that they add up: the contract
 * checks `Σ commitments == total·G + blindingSum·H` when the batch is created,
 * which proves the hidden amounts sum to the public total. `sealBatch` returns
 * the blinding sum that opens it.
 */
import { bn254 } from "@noble/curves/bn254.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { decryptFromAuditor, encryptToAuditor, ReceiptError } from "./receipt.js";

/** Order of the BN254 scalar field; blindings and amounts live mod this. */
const FR_ORDER = bn254.fields.Fr.ORDER;

/**
 * The blinding generator, derived by try-and-increment from
 * sha256("veilpay/pedersen/H/v1" || 0u32be). Must stay identical to
 * `PEDERSEN_H` in contracts/veilpay/src/pedersen.rs; regenerate both with
 * `node scripts/derive-pedersen-h.mjs`.
 */
const H_HEX =
  "09b1d5bf5304087d0cbb5a712939a7681463870190bfba62719598c3401c5106" +
  "07767129a58c479e6324de0bdf59be3edc55af10b7af9538f27094cfeec71d39";

const Point = bn254.G1.Point;

function pointFromHex(hex: string) {
  if (hex.length !== 128) throw new ReceiptError("commitment must be 64 bytes");
  const x = BigInt("0x" + hex.slice(0, 64));
  const y = BigInt("0x" + hex.slice(64));
  const p = new Point(x, y, 1n);
  p.assertValidity();
  return p;
}

function pointToHex(p: InstanceType<typeof Point>): string {
  const a = p.toAffine();
  return a.x.toString(16).padStart(64, "0") + a.y.toString(16).padStart(64, "0");
}

const H = pointFromHex(H_HEX);

function scalar(hex: string): bigint {
  const v = BigInt("0x" + hex);
  // The host reduces out-of-range scalars, so match that rather than throwing.
  return v % FR_ORDER;
}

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
export type ClaimSecret = { seed: string; amount: string; blinding: string };

/** The auditor's view of one slot. */
export type SealedPayoutReceipt = {
  v: "sealed-2";
  payee: string;
  amount: string;
  role: string;
  invoiceId: string;
  timestamp: number;
  claimBlinding: string;
};

/**
 * `amount·G + blinding·H`, as big-endian X ‖ Y hex. The contract computes the
 * same point in `pedersen::commit`; `commit_amount` exposes it for comparison.
 */
export function claimCommitment(amount: bigint, blindingHex: string): string {
  if (amount <= 0n || amount >= 1n << 127n) throw new ReceiptError("amount out of range");
  if (hexToBytes(blindingHex).length !== 32) throw new ReceiptError("blinding must be 32 bytes");
  const commitment = mul(Point.BASE, amount).add(mul(H, scalar(blindingHex)));
  return pointToHex(commitment);
}

/**
 * Scalar multiplication that matches the host's `g1_msm`, which takes a zero
 * scalar to the point at infinity. noble rejects a zero scalar instead, so a
 * slot committed with a zero blinding would otherwise make the SDK and the
 * contract disagree. `randomBlinding` never produces zero, but a hand-built
 * link might.
 */
function mul(p: InstanceType<typeof Point>, k: bigint) {
  return k === 0n ? Point.ZERO : p.multiply(k);
}

/** A uniform blinding factor in [1, r). */
export function randomBlinding(): string {
  for (;;) {
    const candidate = BigInt("0x" + bytesToHex(randomBytes(32))) % FR_ORDER;
    if (candidate !== 0n) return candidate.toString(16).padStart(64, "0");
  }
}

/**
 * `Σ blinding mod r`, the value that opens a batch's commitment sum. Pass it to
 * `create_sealed_batch` as `blinding_sum`.
 */
export function blindingSum(secrets: readonly ClaimSecret[]): string {
  if (secrets.length === 0) throw new ReceiptError("a batch needs at least one payee");
  let sum = 0n;
  for (const s of secrets) sum = (sum + scalar(s.blinding)) % FR_ORDER;
  return sum.toString(16).padStart(64, "0");
}

/**
 * Whether slots open to `total` under `sum` — the same check the contract runs.
 * Worth running client-side before paying a fee for a batch the contract would
 * reject, and it lets a recipient confirm the batch is fully funded.
 */
export function verifyBatchSum(
  commitments: readonly string[],
  total: bigint,
  sumHex: string,
): boolean {
  if (commitments.length === 0) return false;
  let acc = pointFromHex(commitments[0]);
  for (const c of commitments.slice(1)) acc = acc.add(pointFromHex(c));
  return pointToHex(acc) === claimCommitment(total, sumHex);
}

/** Creates the on-chain slot and the matching claim secret for one payee. */
export function sealPayee(auditorPubKey: string, p: SealedPayee, timestamp = Math.floor(Date.now() / 1000)) {
  if (p.amount <= 0n) throw new ReceiptError("amount must be positive");
  const seed = randomBytes(32);
  const blinding = randomBlinding();
  const receipt: SealedPayoutReceipt = {
    v: "sealed-2",
    payee: p.payee,
    amount: p.amount.toString(),
    role: p.role,
    invoiceId: p.invoiceId,
    timestamp,
    claimBlinding: blinding,
  };
  const slot: SealedSlotData = {
    commitment: claimCommitment(p.amount, blinding),
    claim_key: bytesToHex(ed25519.getPublicKey(seed)),
    ciphertext: bytesToHex(encryptToAuditor(auditorPubKey, utf8ToBytes(JSON.stringify(receipt)))),
  };
  const secret: ClaimSecret = { seed: bytesToHex(seed), amount: p.amount.toString(), blinding };
  return { slot, secret };
}

/**
 * Seals a whole batch and returns everything `create_sealed_batch` needs: the
 * slots, the claim secrets, and the blinding sum that opens the commitment sum.
 *
 * `total` defaults to the sum of the amounts, which is the only total the
 * contract will accept — pass one explicitly only to test a rejection.
 */
export function sealBatch(
  auditorPubKey: string,
  payees: readonly SealedPayee[],
  timestamp = Math.floor(Date.now() / 1000),
) {
  if (payees.length === 0) throw new ReceiptError("a batch needs at least one payee");
  const sealed = payees.map((p) => sealPayee(auditorPubKey, p, timestamp));
  const slots = sealed.map((s) => s.slot);
  const secrets = sealed.map((s) => s.secret);
  const total = payees.reduce((acc, p) => acc + p.amount, 0n);
  const sum = blindingSum(secrets);
  // Cheap insurance against a wasted fee: the contract runs this same check.
  if (!verifyBatchSum(slots.map((s) => s.commitment), total, sum)) {
    throw new ReceiptError("sealed batch does not balance; refusing to submit it");
  }
  return { slots, secrets, total, blindingSum: sum };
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
  return `${origin.replace(/\/$/, "")}/claim#v2.${slotId}.${b64u(s.seed)}.${s.amount}.${b64u(s.blinding)}`;
}

/**
 * Parses the part after # (with or without the #). Throws on anything malformed.
 *
 * v1 links carried a hash-commitment salt and cannot be claimed from a contract
 * that commits with Pedersen, so they are rejected by name rather than being
 * misread as a blinding factor.
 */
export function decodeClaimLink(fragment: string): { slotId: number; secret: ClaimSecret } {
  const parts = fragment.replace(/^#/, "").split(".");
  if (parts[0] === "v1") {
    throw new ReceiptError("This claim link was issued by an older version of VeilPay and can no longer be claimed.");
  }
  if (parts.length !== 5 || parts[0] !== "v2") throw new ReceiptError("This is not a VeilPay claim link.");
  const [, slot, seed, amount, blinding] = parts;
  if (!/^\d+$/.test(slot) || !/^\d+$/.test(amount)) throw new ReceiptError("The claim link is damaged.");
  const secret = { seed: unb64u(seed), amount, blinding: unb64u(blinding) };
  if (secret.seed.length !== 64 || secret.blinding.length !== 64) throw new ReceiptError("The claim link is damaged.");
  return { slotId: Number(slot), secret };
}

/**
 * Auditor check for one slot: decrypt, then recompute the commitment from the
 * revealed amount and blinding and compare it with the on-chain one.
 */
export function openSealedSlot(
  viewKey: string | Uint8Array,
  slot: { ciphertext: string; commitment: string },
): SealedPayoutReceipt {
  const r = JSON.parse(new TextDecoder().decode(decryptFromAuditor(viewKey, slot.ciphertext))) as SealedPayoutReceipt;
  if (r.v !== "sealed-2") throw new ReceiptError("not a sealed-payout receipt");
  if (claimCommitment(BigInt(r.amount), r.claimBlinding) !== slot.commitment) {
    throw new ReceiptError("receipt does not match its on-chain commitment");
  }
  return r;
}
