import { client, errorResponse } from "@/lib/server";

/**
 * A batch's slots, as the contract holds them.
 *
 * Read-only and safe to expose: a slot carries a commitment, a claim key's
 * PUBLIC half and a ciphertext only the auditor can open. None of it helps
 * anyone claim anything — claiming needs the private seed, which exists only
 * in a link or behind an employer's claim master.
 *
 * Link recovery needs these to check its work: a rebuilt key is accepted only
 * when it matches the public key already on the chain.
 */
export async function GET(req: Request) {
  try {
    const id = Number(new URL(req.url).searchParams.get("batch"));
    if (!Number.isInteger(id) || id < 0) {
      return Response.json({ error: "batch must be a non-negative integer" }, { status: 400 });
    }
    const slots = await client.getBatchSlots(id);
    return Response.json(
      slots.map((s) => ({
        id: s.id,
        commitment: s.commitment,
        claim_key: s.claim_key,
        claimed: s.claimed,
      })),
    );
  } catch (e) {
    return errorResponse(e);
  }
}
