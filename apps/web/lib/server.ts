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
/** Pays fees and account reserves for gasless claims. Holds no treasury funds. */
export const sponsor = () => signer("SPONSOR_SECRET");

export type ActionBody =
  | { action: "payout"; payouts: { recipient: string; amountXlm: string; role: string; invoiceId: string }[] }
  | { action: "deposit"; amountXlm: string }
  | { action: "policy"; operator?: string; maxPerTxXlm: string; dailyCapXlm: string; allowed?: string[] }
  | { action: "revoke"; operator?: string }
  | {
      action: "sealed";
      totalStroops: string;
      slots: { commitment: string; claim_key: string; ciphertext: string }[];
      blindingSum: string;
    };

const HEX32 = /^[0-9a-f]{64}$/;
const HEX64 = /^[0-9a-f]{128}$/;
const isHex = (h: unknown, max: number): h is string => typeof h === "string" && /^([0-9a-f]{2})+$/.test(h) && h.length <= max * 2;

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
    case "sealed": {
      // The browser sealed these slots and keeps the claim secrets. Only public data arrives here.
      const slots = Array.isArray(body.slots) ? body.slots : [];
      if (slots.length < 1 || slots.length > 20) throw new BadRequest("a sealed batch has 1 to 20 payees");
      for (const sl of slots)
        if (!HEX64.test(sl.commitment) || !HEX32.test(sl.claim_key) || !isHex(sl.ciphertext, 1024)) throw new BadRequest("malformed sealed slot");
      if (!/^\d{1,30}$/.test(String(body.totalStroops))) throw new BadRequest("invalid total");
      if (!HEX32.test(String(body.blindingSum))) throw new BadRequest("invalid blinding sum");
      return {
        method: "create_sealed_batch" as const,
        args: {
          operator: source,
          total: BigInt(body.totalStroops),
          slots: slots.map((sl) => ({
            commitment: Buffer.from(sl.commitment, "hex"),
            claim_key: Buffer.from(sl.claim_key, "hex"),
            ciphertext: Buffer.from(sl.ciphertext, "hex"),
          })),
          blinding_sum: Buffer.from(body.blindingSum, "hex"),
        },
      };
    }
    case "revoke":
      return { method: "revoke_operator" as const, args: { operator: body.operator || operatorAddress() } };
    default:
      throw new BadRequest("unknown action");
  }
}

/** Which demo account signs an action: the operator pays, the admin governs. */
export const demoSignerFor = (action: ActionBody["action"]) => (action === "payout" || action === "sealed" ? demoOperator() : demoAdmin());

export function errorResponse(e: unknown) {
  if (e instanceof VeilPayError) return Response.json({ error: e.name, code: e.code, message: e.message, hint: e.hint }, { status: 422 });
  if (e instanceof BadRequest || /invalid amount/.test(String((e as Error)?.message)))
    return Response.json({ error: "BadRequest", message: (e as Error).message }, { status: 400 });
  if (/fetch failed|ETIMEDOUT|ECONNRESET|ENOTFOUND|EAI_AGAIN|socket hang up/i.test(String((e as Error)?.message) + String((e as { cause?: { code?: string } })?.cause?.code ?? "")))
    return Response.json(
      { error: "NetworkError", message: "Could not reach Stellar Testnet. Try again.", hint: "Retrying is safe: a payout or claim can never be paid twice." },
      { status: 503 },
    );
  console.error(e);
  return Response.json({ error: "Internal", message: (e as Error)?.message ?? String(e) }, { status: 500 });
}

export const xlm = (v: bigint) => fromStroops(v);
