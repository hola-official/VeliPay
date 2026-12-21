import { client, errorResponse } from "@/lib/server";

export const dynamic = "force-dynamic";
/**
 * Soroban simulation over a public RPC is slow and the link can be poor, so
 * give it room: the default platform timeout cuts a read off mid-flight and
 * the browser sees a 504 it cannot tell from a real failure.
 */
export const maxDuration = 60;


/**
 * The 32 bytes an attestor signs to release a milestone, read from the live
 * contract rather than recomputed here — so the browser signs exactly what the
 * contract will verify, and a mismatch shows up as a rejected call rather than
 * a silently unspendable milestone.
 *
 * Public data: it reveals nothing the chain does not already show.
 */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const milestone = Number(url.searchParams.get("milestone"));
    const artifact = url.searchParams.get("artifact") ?? "";
    if (!Number.isInteger(milestone) || milestone < 0) {
      return Response.json({ error: "BadRequest", message: "invalid milestone id" }, { status: 400 });
    }
    if (!/^[0-9a-f]{64}$/.test(artifact)) {
      return Response.json({ error: "BadRequest", message: "an artifact id must be 32 bytes, hex" }, { status: 400 });
    }
    return Response.json({ digest: await client.getAttestationDigest(milestone, artifact) });
  } catch (e) {
    return errorResponse(e);
  }
}
