"use client";
import { claimCommitment, signClaim, type ClaimSecret } from "@veilpay/sdk/claim";
import { claimDigest } from "@veilpay/sdk/digest";

export class ClaimError extends Error {
  constructor(message: string, readonly hint?: string) {
    super(message);
  }
}

async function post<T>(body: unknown): Promise<T> {
  const res = await fetch("/api/claim", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new ClaimError(json.message ?? json.error ?? res.statusText, json.hint);
  return json;
}

export type SlotStatus = {
  contractId: string;
  explorerUrl: string;
  slot: { id: number; batchId: number; claimed: boolean; claimKey: string; commitment: string };
  batch: { id: number; operator: string; remaining: string; expiresAt: number; closed: boolean; slotCount: number; claimedCount: number };
  sponsor: boolean;
  toExists: boolean | null;
};

export async function slotStatus(slotId: number, to?: string): Promise<SlotStatus> {
  const res = await fetch(`/api/claim?slot=${slotId}${to ? `&to=${to}` : ""}`, { cache: "no-store" });
  const json = await res.json();
  if (!res.ok) throw new ClaimError(json.message ?? json.error, json.hint);
  return json;
}

/** The link's amount and blinding must reproduce the on-chain commitment. */
export const linkMatchesChain = (s: ClaimSecret, commitment: string) => {
  try {
    return claimCommitment(BigInt(s.amount), s.blinding) === commitment;
  } catch {
    return false;
  }
};

/** Creates `address` with sponsored reserves; the passkey key co-signs, the sponsor pays. */
export async function sponsoredCreate(slotId: number, address: string, seedHex: string, passphrase: string) {
  const built = await post<{ xdr?: string; exists?: boolean }>({ step: "account-build", address, slotId });
  if (built.exists || !built.xdr) return null;
  const { Keypair, TransactionBuilder } = await import("@stellar/stellar-sdk");
  const tx = TransactionBuilder.fromXDR(built.xdr, passphrase);
  // Sign only the transaction we expect: create this account, nothing else.
  const ops = "operations" in tx ? tx.operations : [];
  const expected =
    ops.length === 3 &&
    ops[0].type === "beginSponsoringFutureReserves" &&
    ops[1].type === "createAccount" && ops[1].destination === address &&
    ops[2].type === "endSponsoringFutureReserves" && ops[2].source === address;
  if (!expected) throw new ClaimError("The relayer sent an unexpected transaction. Nothing was signed.");
  const bytes = Uint8Array.from(seedHex.match(/../g)!.map((h) => parseInt(h, 16)));
  tx.sign(Keypair.fromRawEd25519Seed(bytes as never));
  return (await post<{ hash: string }>({ step: "account-submit", xdr: tx.toXDR(), address })).hash;
}

/** Signs the claim digest locally with the link's one-time key and asks the sponsor to submit it. */
export async function submitClaim(contractId: string, slotId: number, to: string, secret: ClaimSecret) {
  const signature = signClaim(secret.seed, claimDigest(contractId, slotId, to));
  return (await post<{ hash: string }>({ step: "claim", slotId, to, amount: secret.amount, blinding: secret.blinding, signature })).hash;
}
