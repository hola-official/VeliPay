import { client, contractors, demoAdmin, errorResponse, network, operatorAddress, xlm } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Everything the three tabs show. All of it is public on-chain data. */
export async function GET() {
  try {
    const op = operatorAddress();
    const [config, treasury, records, policy, remaining] = await Promise.all([
      client.getConfig(),
      client.treasuryBalance(),
      client.fetchPublicLedger(),
      op ? client.getPolicy(op).catch(() => null) : null,
      op ? client.getRemainingBudget(op).catch(() => 0n) : 0n,
    ]);
    return Response.json({
      contractId: network.contractId,
      explorerUrl: network.explorerUrl,
      config,
      treasuryXlm: xlm(treasury),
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
      demo: { wallet: Boolean(demoAdmin() && op), viewKey: Boolean(process.env.AUDITOR_VIEW_KEY) },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
