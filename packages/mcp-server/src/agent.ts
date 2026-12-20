// Shared by the CLI and the MCP server. TESTNET ONLY.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  decryptAuditLedger,
  fromStroops,
  keypairSigner,
  TESTNET,
  toStroops,
  txUrl,
  VeilPayClient,
  VeilPayError,
} from "@veilpay/sdk";

const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} is not set. Copy .env.example to .env (see README).`);
  return v;
};

export const client = new VeilPayClient({
  ...TESTNET,
  contractId: process.env.VEILPAY_CONTRACT_ID || TESTNET.contractId,
});
export const operator = () => keypairSigner(need("OPERATOR_SECRET"));

/** Accepts `contractor-1`, `contractor-2` or a G... address. */
export function resolveRecipient(name: string): string {
  if (/^G[A-Z2-7]{55}$/.test(name)) return name;
  const m = name.match(/^contractor-?([12])$/i);
  if (m) return need(`CONTRACTOR_${m[1]}`);
  throw new Error(`unknown recipient "${name}" (use contractor-1, contractor-2 or a G... address)`);
}

export async function checkBudget() {
  const op = operator().publicKey;
  const [policy, remaining] = await Promise.all([client.getPolicy(op), client.getRemainingBudget(op)]);
  return {
    operator: op,
    active: policy.active,
    remaining_24h_xlm: fromStroops(remaining),
    max_per_tx_xlm: fromStroops(policy.max_per_tx),
    daily_cap_xlm: fromStroops(policy.daily_cap),
    allowed_recipients: policy.allowed_recipients,
  };
}

/** Pays one contractor. The contract enforces the caps; a rejection is reported, not thrown. */
export async function payContractor(args: { recipient: string; amountXlm: string; role?: string; invoiceId?: string }) {
  const recipient = resolveRecipient(args.recipient);
  const amount = toStroops(args.amountXlm);
  try {
    const { hash, result } = await client.createBatchPayout(operator(), [
      { recipient, amount, role: args.role ?? "Contractor", invoiceId: args.invoiceId ?? `AGENT-${Date.now()}` },
    ]);
    return { status: "paid" as const, record_id: result, tx_hash: hash, explorer: txUrl(hash) };
  } catch (e) {
    if (e instanceof VeilPayError) {
      return { status: "rejected_by_contract" as const, error: e.name, code: e.code, message: e.message, hint: e.hint, retryable: e.retryable };
    }
    throw e;
  }
}

export async function listAuditReceipts(limit = 10) {
  const records = (await client.fetchPublicLedger()).slice(0, limit);
  const viewKey = process.env.AUDITOR_VIEW_KEY;
  if (!viewKey) return { decrypted: false, records };
  return {
    decrypted: true,
    records: decryptAuditLedger(viewKey, records).map((r) => ({
      id: r.id,
      recipient: r.recipient,
      commitment: r.commitment,
      ledger: r.ledger,
      ...(r.receipt
        ? { amount_xlm: fromStroops(r.receipt.amount), role: r.receipt.role, invoice_id: r.receipt.invoiceId, verified: true }
        : { error: r.error }),
    })),
  };
}
