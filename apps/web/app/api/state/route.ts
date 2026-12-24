import { client, contractors, demoAdmin, demoAdminEnabled, errorResponse, network, operatorAddress, sponsor, xlm } from "@/lib/server";

export const dynamic = "force-dynamic";
/**
 * Soroban simulation over a public RPC is slow and the link can be poor, so
 * give it room: the default platform timeout cuts a read off mid-flight and
 * the browser sees a 504 it cannot tell from a real failure.
 */
export const maxDuration = 60;


/**
 * How long a reader may be served a copy of this read.
 *
 * Every figure here is public on-chain state, identical for everybody, and
 * costs about a dozen contract simulations to assemble -- six seconds on a
 * poor link. Paying that per visitor, per page view, is what made the console
 * sit on "Reading the contract" so often. Ten seconds of shared cache is
 * shorter than Stellar's own ledger close, so nobody sees a figure that was
 * not true a moment ago; stale-while-revalidate then hands the next reader the
 * last copy at once and refreshes behind them, so the wait lands on nobody.
 *
 * Your own action skips all of it: the console asks for `?fresh=1` after a
 * payout, because then you are not a reader, you are the person who just
 * changed it and wants to see that it took.
 */
const SHARED_CACHE = "public, s-maxage=10, stale-while-revalidate=59";

/** Everything the tabs show. All of it is public on-chain data. */
export async function GET(req: Request) {
  const fresh = new URL(req.url).searchParams.get("fresh") === "1";
  try {
    const op = operatorAddress();
    const [latest, config, treasury, records, policy, remaining, reserved, batches, milestones, fxVenues] = await Promise.all([
      client.server.getLatestLedger(),
      client.getConfig(),
      client.treasuryBalance(),
      client.fetchPublicLedger(),
      op ? client.getPolicy(op).catch(() => null) : null,
      op ? client.getRemainingBudget(op).catch(() => 0n) : 0n,
      client.getReserved(),
      client.getBatchCount().then((n) => client.getSealedBatches(Math.max(0, n - 10), 10)),
      client.getMilestoneCount().then((n) => client.fetchMilestones(Math.max(0, n - 20), 20)),
      client.getFxVenues(),
    ]);
    const slots = await Promise.all(batches.map((b) => client.getBatchSlots(b.id)));
    const sealed = batches
      .map((b, i) => ({
        ...b,
        total: b.total.toString(),
        remaining: b.remaining.toString(),
        slots: slots[i],
      }))
      .reverse();
    return Response.json({
      // The ledger this snapshot was read at. /api/changes takes it back to say
      // whether anything has happened since, so the browser can skip a read.
      ledger: latest.sequence,
      contractId: network.contractId,
      explorerUrl: network.explorerUrl,
      config,
      treasuryXlm: xlm(treasury),
      reservedXlm: xlm(reserved),
      sealed,
      milestones: milestones.map((m) => ({ ...m, amount: m.amount.toString() })).reverse(),
      fxVenues,
      operator: {
        address: op,
        policy: policy && {
          maxPerTxXlm: xlm(policy.max_per_tx),
          dailyCapXlm: xlm(policy.daily_cap),
          allowed: policy.allowed_recipients,
          active: policy.active,
        },
        remainingXlm: xlm(remaining),
      },
      records,
      contractors,
      demo: { wallet: Boolean(demoAdmin() && op), viewKey: Boolean(process.env.AUDITOR_VIEW_KEY), sponsor: Boolean(sponsor()), admin: demoAdminEnabled() },
    }, { headers: { "Cache-Control": fresh ? "no-store" : SHARED_CACHE } });
  } catch (e) {
    return errorResponse(e);
  }
}
