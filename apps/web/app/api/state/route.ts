import { client, contractors, demoAdmin, errorResponse, network, operatorAddress, sponsor, xlm } from "@/lib/server";

export const dynamic = "force-dynamic";
/**
 * Soroban simulation over a public RPC is slow and the link can be poor, so
 * give it room: the default platform timeout cuts a read off mid-flight and
 * the browser sees a 504 it cannot tell from a real failure.
 */
export const maxDuration = 60;


/** Everything the three tabs show. All of it is public on-chain data. */
export async function GET() {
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
      demo: { wallet: Boolean(demoAdmin() && op), viewKey: Boolean(process.env.AUDITOR_VIEW_KEY), sponsor: Boolean(sponsor()) },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
