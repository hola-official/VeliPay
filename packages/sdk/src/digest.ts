/**
 * The claim digest, computed locally so a claimer never has to trust the relayer:
 *   sha256("veilpay-claim-v1" || ScVal(contract) XDR || slotId as u32 BE || ScVal(to) XDR)
 * Must equal the contract's `get_claim_digest(slot_id, to)`.
 */
import { Address } from "@stellar/stellar-sdk";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

export function claimDigest(contractId: string, slotId: number, to: string): string {
  const parts = [
    utf8ToBytes("veilpay-claim-v1"),
    new Uint8Array(new Address(contractId).toScVal().toXDR()),
    new Uint8Array([(slotId >>> 24) & 255, (slotId >>> 16) & 255, (slotId >>> 8) & 255, slotId & 255]),
    new Uint8Array(new Address(to).toScVal().toXDR()),
  ];
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) {
    all.set(p, i);
    i += p.length;
  }
  return bytesToHex(sha256(all));
}
