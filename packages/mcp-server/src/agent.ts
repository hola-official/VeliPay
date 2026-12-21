// Shared by the CLI and the MCP server. TESTNET ONLY.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  artifactId,
  decryptAuditLedger,
  fromStroops,
  keypairSigner,
  preimageExpect,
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

/**
 * Commit money to a deliverable, payable only against a proof.
 *
 * The amount is reserved and charged against the agent's caps straight away,
 * so the contractor can see it is there before starting; it reaches them only
 * when the proof arrives, and only ever at the address fixed here.
 */
export async function commitMilestone(args: {
  recipient: string;
  amountXlm: string;
  kind: "attestation" | "preimage";
  /** Attestor ed25519 public key (attestation), or sha256(artifact) (preimage), hex. */
  expect: string;
  role?: string;
  deliverable: string;
}) {
  const recipient = resolveRecipient(args.recipient);
  try {
    const { hash, result } = await client.createMilestone(operator(), {
      recipient,
      amount: toStroops(args.amountXlm),
      kind: args.kind,
      expect: args.expect,
      role: args.role ?? "Contractor",
      invoiceId: `AGENT-MS-${Date.now()}`,
      deliverable: args.deliverable,
    });
    return {
      status: "committed" as const,
      milestone_id: result,
      recipient,
      amount_xlm: args.amountXlm,
      proof: args.kind,
      tx_hash: hash,
      explorer: txUrl(hash),
    };
  } catch (e) {
    return rejection(e);
  }
}

/**
 * Submit a proof and let the contract decide. Needs no authority over the
 * money: the proof is the authority, and the recipient was fixed when the
 * milestone was created, so this agent can relay a proof it did not produce
 * without being able to redirect a single stroop.
 */
export async function proveMilestone(args: { milestoneId: number; artifact: string; attestation?: string }) {
  try {
    const m = await client.getMilestone(args.milestoneId);
    if (m.kind === "preimage") {
      const { artifact } = preimageExpect(args.artifact);
      const { hash, result } = await client.settleWithPreimage(operator(), m.id, artifact);
      return { status: "settled" as const, milestone_id: m.id, paid_xlm: fromStroops(m.amount), record_id: result, tx_hash: hash, explorer: txUrl(hash) };
    }
    if (!args.attestation) {
      return {
        status: "needs_attestation" as const,
        milestone_id: m.id,
        attestor: m.expect,
        artifact_id: artifactId(args.artifact),
        digest: await client.getAttestationDigest(m.id, artifactId(args.artifact)),
        message: "This milestone pays on a signed attestation. Have the attestor sign the digest above and pass it as `attestation`.",
      };
    }
    const { hash, result } = await client.settleWithAttestation(operator(), m.id, artifactId(args.artifact), args.attestation);
    return { status: "settled" as const, milestone_id: m.id, paid_xlm: fromStroops(m.amount), record_id: result, tx_hash: hash, explorer: txUrl(hash) };
  } catch (e) {
    return rejection(e);
  }
}

export async function listMilestones(limit = 10) {
  const count = await client.getMilestoneCount();
  const milestones = await client.fetchMilestones(Math.max(0, count - limit), limit);
  return milestones.reverse().map((m) => ({
    id: m.id,
    recipient: m.recipient,
    amount_xlm: fromStroops(m.amount),
    proof: m.kind,
    state: m.settled ? "paid" : m.closed ? "reclaimed" : m.expires_at * 1000 < Date.now() ? "expired" : "awaiting_proof",
    deliverable_committed_at: new Date(m.timestamp * 1000).toISOString(),
    proof_window_ends: new Date(m.expires_at * 1000).toISOString(),
    ...(m.settled ? { released_by_artifact: m.artifact, record_id: m.record_id } : {}),
  }));
}

/** A contract refusal is an answer, not a crash: report it so the agent can act on it. */
function rejection(e: unknown) {
  if (e instanceof VeilPayError) {
    return { status: "rejected_by_contract" as const, error: e.name, code: e.code, message: e.message, hint: e.hint, retryable: e.retryable };
  }
  throw e;
}

/** The FX venues the admin has allowed, with the token each may buy. */
export async function listFxVenues() {
  const config = await client.getConfig();
  const venues = await client.getFxVenues();
  return {
    treasury_token: config.token,
    venues: venues.map((v) => ({ router: v.router, buys: v.token_out })),
  };
}

/**
 * Pay a contractor in a currency the treasury does not hold.
 *
 * `amount` is in the payout token's own smallest unit, because that token need
 * not use seven decimals. The contractor receives exactly that; the treasury
 * spends whatever the pool charges, up to `slippage_bps` over the live quote,
 * and it is that spend the agent's caps are checked against.
 */
export async function payInCurrency(args: {
  recipient: string;
  tokenOut: string;
  amount: string;
  router?: string;
  role?: string;
  slippageBps?: number;
}) {
  const recipient = resolveRecipient(args.recipient);
  const venues = await client.getFxVenues();
  const venue = venues.find(
    (v) => v.token_out === args.tokenOut && (!args.router || v.router === args.router),
  );
  if (!venue) {
    return {
      status: "no_such_venue" as const,
      message: `No allowlisted venue buys ${args.tokenOut}. Call list_fx_venues, or ask the admin to allow one.`,
      venues: venues.map((v) => ({ router: v.router, buys: v.token_out })),
    };
  }
  const path = [(await client.getConfig()).token, venue.token_out];
  const amount = BigInt(args.amount);
  try {
    const quoted = await client.quoteFxPayout(venue.router, path, amount);
    const { hash, result } = await client.executeFxPayout(operator(), {
      router: venue.router,
      path,
      payouts: [{ recipient, amount, role: args.role ?? "Contractor", invoiceId: `AGENT-FX-${Date.now()}` }],
      slippageBps: args.slippageBps ?? 100,
    });
    return {
      status: "paid" as const,
      record_id: result,
      recipient,
      paid_amount: args.amount,
      paid_token: venue.token_out,
      quoted_treasury_spend: fromStroops(quoted),
      tx_hash: hash,
      explorer: txUrl(hash),
    };
  } catch (e) {
    return rejection(e);
  }
}
