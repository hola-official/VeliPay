import { client, errorResponse } from "@/lib/server";

export const dynamic = "force-dynamic";
/**
 * Soroban simulation over a public RPC is slow and the link can be poor, so
 * give it room: the default platform timeout cuts a read off mid-flight and
 * the browser sees a 504 it cannot tell from a real failure.
 */
export const maxDuration = 60;


const C = /^C[A-Z2-7]{55}$/;

/**
 * What the treasury would spend right now to pay an exact sum in another
 * currency, read from the DEX through the contract itself. Public data: the
 * pool's reserves are on-chain and anyone can quote against them.
 */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const router = url.searchParams.get("router") ?? "";
    const path = (url.searchParams.get("path") ?? "").split(",").filter(Boolean);
    const amountOut = url.searchParams.get("amountOut") ?? "";

    if (!C.test(router)) {
      return Response.json({ error: "BadRequest", message: "invalid router address" }, { status: 400 });
    }
    if (path.length < 2 || path.length > 4 || !path.every((t) => C.test(t))) {
      return Response.json({ error: "BadRequest", message: "a route is 2 to 4 token addresses" }, { status: 400 });
    }
    if (!/^\d{1,30}$/.test(amountOut) || BigInt(amountOut) <= 0n) {
      return Response.json({ error: "BadRequest", message: "invalid amount" }, { status: 400 });
    }

    const amountIn = await client.quoteFxPayout(router, path, BigInt(amountOut));
    return Response.json({ amountIn: amountIn.toString() });
  } catch (e) {
    return errorResponse(e);
  }
}
