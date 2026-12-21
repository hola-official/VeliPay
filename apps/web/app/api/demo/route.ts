// TESTNET ONLY: signs with the pre-funded demo accounts so judges need no wallet.
import { client, demoSignerFor, errorResponse, toCall, type ActionBody } from "@/lib/server";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as ActionBody;
    const signer = demoSignerFor(body.action);
    if (!signer) return Response.json({ error: "DemoDisabled", message: "demo wallet keys are not configured in .env" }, { status: 503 });
    const { method, args } = await toCall(body, signer.publicKey);
    const { hash, result } = await client.invoke(signer, method, args);
    return Response.json({ hash, result: typeof result === "bigint" || typeof result === "number" ? String(result) : null });
  } catch (e) {
    return errorResponse(e);
  }
}
