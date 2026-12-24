// Server-only helpers. Testnet secrets never leave these route handlers.
import { fromStroops, keypairSigner, proofKindCode, sealReceipt, TESTNET, toStroops, VeilPayClient, VeilPayError, type Signer } from "@veilpay/sdk";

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
    }
  | {
      action: "milestone";
      recipient: string;
      amountXlm: string;
      kind: "attestation" | "preimage" | "ml-dsa-attestation";
      /** An attestor ed25519 public key, or sha256(artifact). */
      expect: string;
      role: string;
      deliverable: string;
    }
  | {
      /** Pays contractors in a currency the treasury does not hold. */
      action: "fx-payout";
      router: string;
      path: string[];
      payouts: { recipient: string; amount: string; role: string; invoiceId: string }[];
      amountInMax: string;
    }
  /** Releases a preimage milestone by presenting the artifact bytes. */
  /** Admin recovery: move free treasury funds out. Reserved funds cannot leave. */
  | { action: "withdraw"; to: string; amountXlm: string }
  /** Admin: rotate the auditor key. Old records stay readable by the old key. */
  | { action: "auditor-key"; publicKey: string }
  /** Admin: allowlist or drop a (router, token_out) FX venue. */
  | { action: "fx-venue"; router: string; tokenOut: string; remove?: boolean }
  /** Admin: return an expired batch or milestone's funds to the treasury. */
  | { action: "close-batch"; batchId: number }
  | { action: "close-milestone"; milestoneId: number }
  | { action: "settle-preimage"; milestoneId: number; artifact: string }
  /** Releases an attestation milestone with the attestor's signature. */
  | { action: "settle-attestation"; milestoneId: number; artifact: string; signature: string }
  /**
   * Releases a post-quantum milestone. The public key rides along because the
   * milestone stores only its hash -- 1952 bytes does not fit in 32.
   */
  | {
      action: "settle-ml-dsa";
      milestoneId: number;
      artifact: string;
      publicKey: string;
      signature: string;
    };

const HEX32 = /^[0-9a-f]{64}$/;
const HEX64 = /^[0-9a-f]{128}$/;
const isHex = (h: unknown, max: number): h is string => typeof h === "string" && /^([0-9a-f]{2})+$/.test(h) && h.length <= max * 2;

const G = /^G[A-Z2-7]{55}$/;
const C = /^C[A-Z2-7]{55}$/;
const resolve = (r: string) => {
  const c = contractors.find((x) => x.name === r);
  const addr = c?.address ?? r.trim();
  if (!G.test(addr)) throw new BadRequest(`invalid recipient: ${r}`);
  return addr;
};

export class BadRequest extends Error {}

const milestoneId = (v: unknown) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) throw new BadRequest("invalid milestone id");
  return n;
};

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
    case "milestone": {
      if (body.kind !== "attestation" && body.kind !== "preimage" && body.kind !== "ml-dsa-attestation") {
        throw new BadRequest("unknown proof kind");
      }
      if (!HEX32.test(String(body.expect))) {
        throw new BadRequest(
          body.kind === "attestation"
            ? "invalid attestor public key"
            : body.kind === "ml-dsa-attestation"
              ? "invalid attestor key hash"
              : "invalid artifact hash",
        );
      }
      const amount = toStroops(body.amountXlm);
      const recipient = resolve(body.recipient);
      const sealed = sealReceipt((await client.getConfig()).auditor_pubkey, {
        recipient,
        amount: amount.toString(),
        role: String(body.role || "Contractor").slice(0, 64),
        invoiceId: `MS-${Date.now()}`,
        deliverable: String(body.deliverable || "").slice(0, 200),
        timestamp: Math.floor(Date.now() / 1000),
      });
      return {
        method: "create_milestone" as const,
        args: {
          operator: source,
          recipient,
          amount,
          // ProofKind is a u32 on the wire: Attestation = 0, Preimage = 1.
          kind: proofKindCode(body.kind),
          expect: Buffer.from(body.expect, "hex"),
          commitment: Buffer.from(sealed.commitment, "hex"),
          ciphertext: Buffer.from(sealed.ciphertext, "hex"),
        },
      };
    }
    case "withdraw": {
      return {
        method: "withdraw_treasury" as const,
        args: { to: resolve(body.to), amount: toStroops(body.amountXlm) },
      };
    }
    case "auditor-key": {
      if (!HEX32.test(String(body.publicKey))) throw new BadRequest("an auditor key must be 32 bytes of hex");
      return {
        method: "update_auditor_key" as const,
        args: { new_auditor_pubkey: Buffer.from(body.publicKey, "hex") },
      };
    }
    case "fx-venue": {
      if (!C.test(String(body.router))) throw new BadRequest("a router must be a C… contract address");
      if (!C.test(String(body.tokenOut))) throw new BadRequest("a payout token must be a C… contract address");
      const args = { router: body.router, token_out: body.tokenOut };
      return body.remove
        ? { method: "remove_fx_venue" as const, args }
        : { method: "set_fx_venue" as const, args };
    }
    case "close-batch": {
      return { method: "close_expired_batch" as const, args: { batch_id: milestoneId(body.batchId) } };
    }
    case "close-milestone": {
      return { method: "close_expired_milestone" as const, args: { milestone_id: milestoneId(body.milestoneId) } };
    }
    case "settle-preimage": {
      if (!isHex(body.artifact, 128)) throw new BadRequest("an artifact must be 1 to 128 bytes");
      return {
        method: "settle_with_preimage" as const,
        args: { milestone_id: milestoneId(body.milestoneId), artifact: Buffer.from(body.artifact, "hex") },
      };
    }
    case "settle-ml-dsa": {
      if (!HEX32.test(String(body.artifact))) throw new BadRequest("an artifact id must be 32 bytes");
      // Exact sizes, from FIPS 204. A key or signature of any other length is
      // not a short ML-DSA-65 one, it is the wrong thing entirely.
      if (!/^[0-9a-f]{3904}$/.test(String(body.publicKey))) {
        throw new BadRequest("an ML-DSA-65 public key must be 1952 bytes");
      }
      if (!/^[0-9a-f]{6618}$/.test(String(body.signature))) {
        throw new BadRequest("an ML-DSA-65 signature must be 3309 bytes");
      }
      return {
        method: "settle_with_ml_dsa_attestation" as const,
        args: {
          milestone_id: milestoneId(body.milestoneId),
          artifact: Buffer.from(body.artifact, "hex"),
          public_key: Buffer.from(body.publicKey, "hex"),
          signature: Buffer.from(body.signature, "hex"),
        },
      };
    }
    case "settle-attestation": {
      if (!HEX32.test(String(body.artifact))) throw new BadRequest("an artifact id must be 32 bytes");
      if (!/^[0-9a-f]{128}$/.test(String(body.signature))) throw new BadRequest("an attestation must be 64 bytes");
      return {
        method: "settle_with_attestation" as const,
        args: {
          milestone_id: milestoneId(body.milestoneId),
          artifact: Buffer.from(body.artifact, "hex"),
          signature: Buffer.from(body.signature, "hex"),
        },
      };
    }
    case "fx-payout": {
      if (!Array.isArray(body.payouts) || body.payouts.length === 0) throw new BadRequest("add at least one payout");
      if (!C.test(String(body.router))) throw new BadRequest("invalid router address");
      const route = Array.isArray(body.path) ? body.path : [];
      if (route.length < 2 || route.length > 4 || !route.every((t) => C.test(t))) throw new BadRequest("invalid swap route");
      if (!/^\d{1,30}$/.test(String(body.amountInMax)) || BigInt(body.amountInMax) <= 0n) throw new BadRequest("invalid spend limit");
      // Amounts are in the payout token, which need not use 7 decimals, so they
      // arrive already in that token's smallest unit.
      const batch = await client.prepareBatch(
        body.payouts.map((p) => {
          if (!/^\d{1,30}$/.test(String(p.amount)) || BigInt(p.amount) <= 0n) throw new BadRequest("invalid payout amount");
          return {
            recipient: resolve(p.recipient),
            amount: BigInt(p.amount),
            role: String(p.role || "Contractor").slice(0, 64),
            invoiceId: String(p.invoiceId || "").slice(0, 64),
          };
        }),
      );
      return {
        method: "execute_fx_payout" as const,
        args: {
          operator: source,
          router: body.router,
          path: route,
          amount_in_max: BigInt(body.amountInMax),
          batch,
          deadline: BigInt(Math.floor(Date.now() / 1000) + 300),
        },
      };
    }
    case "revoke":
      return { method: "revoke_operator" as const, args: { operator: body.operator || operatorAddress() } };
    default:
      throw new BadRequest("unknown action");
  }
}

/**
 * Actions that only the contract's admin may perform.
 *
 * These are listed explicitly rather than derived from "whatever is not an
 * operator action", so that adding a new action cannot quietly inherit the
 * admin's authority by falling through a default branch.
 */
const ADMIN_ACTIONS = new Set<ActionBody["action"]>([
  "policy",
  "revoke",
  "withdraw",
  "auditor-key",
  "fx-venue",
  "close-batch",
  "close-milestone",
]);

/**
 * Whether this deployment will sign an admin action with the server's own admin
 * key.
 *
 * It must be opted into, and it is off by default, because the alternative is
 * indefensible: /api/demo holds ADMIN_SECRET, so anywhere this is on, every
 * visitor to the site governs the contract -- they can empty the treasury,
 * rotate the auditor key that reads the books, or revoke the agent. That is
 * fine on a laptop and unacceptable on a public URL, and a default that is safe
 * only as long as nobody deploys it is not a default.
 *
 * With it off, admin actions still work: they require a connected wallet whose
 * address is the contract's admin, which is how the contract itself decides.
 */
export const demoAdminEnabled = () => process.env.VEILPAY_DEMO_ADMIN === "1";

/** Refuse to govern the contract on a stranger's behalf. */
export function assertDemoMayRun(action: ActionBody["action"]) {
  if (ADMIN_ACTIONS.has(action) && !demoAdminEnabled()) {
    throw new BadRequest(
      "This deployment will not sign admin actions with its own key. Connect the admin wallet with Freighter, " +
        "or set VEILPAY_DEMO_ADMIN=1 to allow demo-signed admin actions on a private deployment.",
    );
  }
}

/** Which demo account signs an action: the operator pays, the admin governs. */
export const demoSignerFor = (action: ActionBody["action"]) =>
  action === "payout" || action === "sealed" || action === "milestone" || action === "fx-payout"
    ? demoOperator()
    : // Settling needs no authority at all: the proof is the authority, and the
      // recipient is fixed. The sponsor relays it so a contractor pays no fee.
      action === "settle-preimage" || action === "settle-attestation" || action === "settle-ml-dsa"
      ? (sponsor() ?? demoOperator())
      : demoAdmin();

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
