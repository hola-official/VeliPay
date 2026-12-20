// Server-only helpers. Testnet secrets never leave these route handlers.
import { fromStroops, keypairSigner, TESTNET, toStroops, VeilPayClient, VeilPayError, type Signer } from "@veilpay/sdk";

export const network = { ...TESTNET, contractId: process.env.VEILPAY_CONTRACT_ID || TESTNET.contractId };
export const client = new VeilPayClient(network);

export const contractors = [
  { name: "contractor-1", address: process.env.CONTRACTOR_1 ?? "" },
  { name: "contractor-2", address: process.env.CONTRACTOR_2 ?? "" },
].filter((c) => c.address);

const signer = (k: string): Signer | undefined => (process.env[k] ? keypairSigner(process.env[k]!) : undefined);
export const demoAdmin = () => signer("ADMIN_SECRET");
export const demoOperator = () => signer("OPERATOR_SECRET");
export const operatorAddress = () => demoOperator()?.publicKey ?? process.env.OPERATOR_ADDRESS ?? "";

export type ActionBody =
  | { action: "payout"; payouts: { recipient: string; amountXlm: string; role: string; invoiceId: string }[] }
  | { action: "deposit"; amountXlm: string }
  | { action: "policy"; operator?: string; maxPerTxXlm: string; dailyCapXlm: string; allowed?: string[] }
  | { action: "revoke"; operator?: string };

const G = /^G[A-Z2-7]{55}$/;
const resolve = (r: string) => {
  const c = contractors.find((x) => x.name === r);
  const addr = c?.address ?? r.trim();
  if (!G.test(addr)) throw new BadRequest(`invalid recipient: ${r}`);
  return addr;
};

export class BadRequest extends Error {}

/** Contract method and arguments for an action, with `source` as the signing account. */
export async function toCall(body: ActionBody, source: string) {
  switch (body.action) {
    case "payout": {
      if (!Array.isArray(body.payouts) || body.payouts.length === 0) throw new BadRequest("add at least one payout");
      const batch = await client.prepareBatch(
        body.payouts.map((p) => ({
          recipient: resolve(p.recipient),
          amount: toStroops(p.amountXlm),
          role: String(p.role || "Contractor").slice(0, 64),
          invoiceId: String(p.invoiceId || "").slice(0, 64),
        })),
      );
      return { method: "execute_confidential_payout" as const, args: { operator: source, batch } };
    }
    case "deposit":
      return { method: "deposit_treasury" as const, args: { from: source, amount: toStroops(body.amountXlm) } };
    case "policy":
      return {
        method: "set_spend_policy" as const,
        args: {
          operator: body.operator || operatorAddress(),
          max_per_tx: toStroops(body.maxPerTxXlm),
          daily_cap: toStroops(body.dailyCapXlm),
          allowed_recipients: (body.allowed ?? contractors.map((c) => c.address)).map(resolve),
        },
      };
    case "revoke":
      return { method: "revoke_operator" as const, args: { operator: body.operator || operatorAddress() } };
    default:
      throw new BadRequest("unknown action");
  }
}

/** Which demo account signs an action: the operator pays, the admin governs. */
export const demoSignerFor = (action: ActionBody["action"]) => (action === "payout" ? demoOperator() : demoAdmin());

export function errorResponse(e: unknown) {
  if (e instanceof VeilPayError) return Response.json({ error: e.name, code: e.code, message: e.message }, { status: 422 });
  if (e instanceof BadRequest || /invalid amount/.test(String((e as Error)?.message)))
    return Response.json({ error: "BadRequest", message: (e as Error).message }, { status: 400 });
  console.error(e);
  return Response.json({ error: "Internal", message: (e as Error)?.message ?? String(e) }, { status: 500 });
}

export const xlm = (v: bigint) => fromStroops(v);
