// Wallet flow: build an unsigned transaction for the connected wallet, then submit what it signed.
import { client, errorResponse, toCall, type ActionBody } from "@/lib/server";

type Body = ({ step: "build"; source: string } & ActionBody) | { step: "submit"; xdr: string };

/**
 * Submitting a transaction means simulate, sign, send, then poll until the
 * ledger closes. Give it room: a platform timeout here is the worst case,
 * because the caller cannot tell a cut-off submit from one that never landed.
 */
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Body;
    if (body.step === "submit") return Response.json(await client.submitSigned(body.xdr));
    if (!/^G[A-Z2-7]{55}$/.test(body.source)) return Response.json({ error: "BadRequest", message: "invalid source" }, { status: 400 });
    const { method, args } = await toCall(body, body.source);
    return Response.json({ xdr: await client.buildUnsigned(body.source, method, args) });
  } catch (e) {
    return errorResponse(e);
  }
}
