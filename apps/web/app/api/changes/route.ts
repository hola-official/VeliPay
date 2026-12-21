import { client, errorResponse, network } from "@/lib/server";

export const dynamic = "force-dynamic";
/**
 * Soroban simulation over a public RPC is slow and the link can be poor, so
 * give it room: the default platform timeout cuts a read off mid-flight and
 * the browser sees a 504 it cannot tell from a real failure.
 */
export const maxDuration = 60;


/**
 * Has anything happened to the contract since ledger `since`?
 *
 * This is the cheap half of the reading loop. Reading the whole console state
 * costs around a dozen contract simulations; this costs two plain RPC lookups
 * and no simulation at all, so the browser can ask often and only pay for the
 * full read when the answer is yes.
 *
 * It answers from the contract's own event stream, which covers every call that
 * changes what the console shows -- payouts, policies, sealed batches, claims,
 * milestones and FX venues. Two things it cannot see: a treasury deposit or
 * withdrawal, which the contract settles through the token without emitting an
 * event of its own, and XLM sent straight to the contract address by someone
 * else. The browser's periodic full read is what catches those.
 */
export async function GET(req: Request) {
  try {
    const since = Number(new URL(req.url).searchParams.get("since") ?? "");
    const latest = await client.server.getLatestLedger();

    // No usable starting point: tell the caller to read everything.
    if (!Number.isSafeInteger(since) || since <= 0) {
      return Response.json({ ledger: latest.sequence, changed: true });
    }
    // No ledger has closed since the last read, so nothing can have changed.
    if (since >= latest.sequence) {
      return Response.json({ ledger: latest.sequence, changed: false });
    }

    try {
      const events = await client.server.getEvents({
        startLedger: since + 1,
        filters: [{ type: "contract", contractIds: [network.contractId] }],
        limit: 1,
      });
      return Response.json({ ledger: latest.sequence, changed: events.events.length > 0 });
    } catch {
      // Most often the window has moved past `since`: RPC keeps only about a
      // day of events. We cannot tell "nothing happened" from "cannot say", so
      // we say it changed and let the full read settle it.
      return Response.json({ ledger: latest.sequence, changed: true });
    }
  } catch (e) {
    return errorResponse(e);
  }
}
