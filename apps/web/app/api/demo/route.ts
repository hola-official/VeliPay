// TESTNET ONLY: signs with the pre-funded demo accounts so judges need no wallet.
import { client, assertDemoMayRun, demoSignerFor, errorResponse, toCall, type ActionBody } from "@/lib/server";

/**
 * Submitting a transaction means simulate, sign, send, then poll until the
 * ledger closes. Give it room: a platform timeout here is the worst case,
 * because the caller cannot tell a cut-off submit from one that never landed.
 */
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as ActionBody;
    assertDemoMayRun(body.action);
    const signer = demoSignerFor(body.action);
    if (!signer) return Response.json({ error: "DemoDisabled", message: "demo wallet keys are not configured in .env" }, { status: 503 });
    const { method, args } = await toCall(body, signer.publicKey);
    const { hash, result } = await client.invoke(signer, method, args);
    return Response.json({ hash, result: typeof result === "bigint" || typeof result === "number" ? String(result) : null });
  } catch (e) {
    return errorResponse(e);
  }
}
