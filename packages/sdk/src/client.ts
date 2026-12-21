import { contract, Keypair, rpc, TransactionBuilder } from "@stellar/stellar-sdk";
import { TESTNET, type NetworkConfig } from "./config.js";
import { openReceipt, sealReceipt, type OpenedReceipt, type Receipt } from "./receipt.js";
import { sealBatch, signClaim, type ClaimSecret, type SealedPayee, type SealedSlotData } from "./claim.js";
import { artifactId, signAttestation, type ProofKind } from "./milestone.js";

/** Contract error codes, mirroring contracts/veilpay/src/errors.rs. */
export const ERROR_CODES = {
  1: "AlreadyInitialized",
  2: "NotInitialized",
  3: "InvalidAmount",
  4: "InvalidPolicy",
  5: "PolicyNotFound",
  6: "OperatorRevoked",
  7: "ExceedsMaxPerTx",
  8: "ExceedsDailyCap",
  9: "RecipientNotAllowed",
  10: "EmptyBatch",
  11: "BatchTooLarge",
  12: "InvalidCiphertext",
  13: "InsufficientTreasury",
  14: "TooManyRecipients",
  15: "SlotNotFound",
  16: "AlreadyClaimed",
  17: "InvalidClaim",
  18: "ClaimExceedsBatch",
  19: "BatchNotFound",
  20: "BatchExpired",
  21: "BatchNotExpired",
  22: "BatchNotBalanced",
  23: "InvalidCommitment",
  24: "MilestoneNotFound",
  25: "AlreadySettled",
  26: "ProofRejected",
  27: "WrongProofKind",
  28: "MilestoneExpired",
  29: "MilestoneNotExpired",
  30: "InvalidArtifact",
  31: "FxVenueNotAllowed",
  32: "InvalidFxPath",
  33: "FxQuoteTooExpensive",
  34: "FxOutputShortfall",
} as const;
export type ErrorName = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

/**
 * What to do about each contract error, written for an AI agent or an operator.
 * `retryable` means the same call can succeed later without a human changing anything.
 */
export const ERROR_HINTS: Record<ErrorName, { hint: string; retryable: boolean }> = {
  AlreadyInitialized: { hint: "The contract is already set up. Nothing to do.", retryable: false },
  NotInitialized: { hint: "The contract has not been initialized. Ask the admin to run the deploy script.", retryable: false },
  InvalidAmount: { hint: "Every amount must be greater than zero.", retryable: false },
  InvalidPolicy: { hint: "Limits must be positive and the per-payout limit cannot exceed the 24-hour budget.", retryable: false },
  PolicyNotFound: { hint: "This wallet is not an authorized operator. Ask the admin to set a spending policy for it.", retryable: false },
  OperatorRevoked: { hint: "The admin revoked this operator. Stop paying and ask a human to reinstate it.", retryable: false },
  ExceedsMaxPerTx: { hint: "The batch total is over the per-payout limit. Ask the user whether to pay less, or ask the admin to raise the limit. Do not split the payment to get around it.", retryable: false },
  ExceedsDailyCap: { hint: "Not enough budget left in the rolling 24 hours. Check check_budget and retry once spend ages out (24 to 25 hours).", retryable: true },
  RecipientNotAllowed: { hint: "A recipient is not on this operator's allowlist. Ask the admin to add it.", retryable: false },
  EmptyBatch: { hint: "Send at least one payout.", retryable: false },
  BatchTooLarge: { hint: "A batch holds at most 20 payouts. Split it.", retryable: false },
  InvalidCiphertext: { hint: "A sealed receipt is empty or over 1024 bytes. Shorten the role or invoice text.", retryable: false },
  InsufficientTreasury: { hint: "The treasury cannot cover this batch. Ask the admin to deposit more XLM.", retryable: true },
  TooManyRecipients: { hint: "The allowlist holds at most 100 addresses.", retryable: false },
  SlotNotFound: { hint: "This claim link points to a payout that does not exist on this contract. Check the link.", retryable: false },
  AlreadyClaimed: { hint: "This payout was already claimed. Each claim link works once.", retryable: false },
  InvalidClaim: { hint: "The amount or blinding factor in the claim link does not match the sealed payout. The link is damaged.", retryable: false },
  ClaimExceedsBatch: { hint: "The batch was over-committed and has no funds left for this claim. Contact the employer.", retryable: false },
  BatchNotFound: { hint: "No sealed batch with this id.", retryable: false },
  BatchExpired: { hint: "The claim window closed. Ask the employer to pay again.", retryable: false },
  BatchNotExpired: { hint: "Unclaimed funds can be released only after the 30-day claim window.", retryable: true },
  BatchNotBalanced: { hint: "The sealed amounts do not add up to the batch total, so some payees could not be paid. Re-seal the batch with a total equal to the sum of the amounts; sealBatch does this for you.", retryable: false },
  InvalidCommitment: { hint: "A slot commitment is not a valid curve point. Re-seal the batch with the SDK rather than hand-building slots.", retryable: false },
  MilestoneNotFound: { hint: "No milestone with that id. Check get_milestone_count.", retryable: false },
  AlreadySettled: { hint: "This milestone has already been paid. Check get_milestone for the record id.", retryable: false },
  ProofRejected: { hint: "The artifact does not match what the milestone expects. Check you are presenting the exact bytes the milestone was created with.", retryable: false },
  WrongProofKind: { hint: "This milestone expects the other kind of proof. Read get_milestone.kind and call the matching settle method.", retryable: false },
  MilestoneExpired: { hint: "The proof window closed and the funds can be reclaimed by the admin. Ask the employer for a new milestone.", retryable: false },
  MilestoneNotExpired: { hint: "The milestone is still live, so its funds cannot be reclaimed yet. Wait for expires_at.", retryable: false },
  InvalidArtifact: { hint: "An artifact must be 1 to 128 bytes.", retryable: false },
  FxVenueNotAllowed: { hint: "The admin has not allowed this router to buy this token. Call get_fx_venues to see what is allowed.", retryable: false },
  InvalidFxPath: { hint: "A swap route must start at the treasury token, end at the venue's token, and be 2 to 4 hops.", retryable: false },
  FxQuoteTooExpensive: { hint: "The rate moved: buying the payout now costs more of the treasury than you allowed. Re-quote and raise amount_in_max, or wait.", retryable: true },
  FxOutputShortfall: { hint: "The venue took the money and delivered less than it promised. Nothing was paid out. Do not retry this venue; tell the admin.", retryable: false },
};

export class VeilPayError extends Error {
  constructor(
    public readonly code: number,
    public readonly name: ErrorName | "Unknown",
    detail?: string,
  ) {
    super(`${name} (contract error #${code})${detail ? `: ${detail}` : ""}`);
  }
  /** What to do next, in plain words. */
  get hint(): string {
    return this.name === "Unknown" ? "Unknown contract error. Check the contract version." : ERROR_HINTS[this.name].hint;
  }
  get retryable(): boolean {
    return this.name === "Unknown" ? false : ERROR_HINTS[this.name].retryable;
  }
  static from(e: unknown): VeilPayError | undefined {
    if (e instanceof VeilPayError) return e;
    const m = String((e as Error)?.message ?? e).match(/Error\(Contract, #(\d+)\)/);
    if (!m) return undefined;
    const code = Number(m[1]);
    return new VeilPayError(code, ERROR_CODES[code as keyof typeof ERROR_CODES] ?? "Unknown");
  }
}

export type Signer = {
  publicKey: string;
  signTransaction: NonNullable<contract.ClientOptions["signTransaction"]>;
};

/** Signs with a raw secret key. For Node scripts and the Testnet demo wallet only. */
export function keypairSigner(secret: string, networkPassphrase: string = TESTNET.networkPassphrase): Signer {
  const kp = Keypair.fromSecret(secret);
  return { publicKey: kp.publicKey(), ...contract.basicNodeSigner(kp, networkPassphrase) };
}

export type SpendPolicy = {
  max_per_tx: bigint;
  daily_cap: bigint;
  allowed_recipients: string[];
  active: boolean;
};

export type Config = {
  admin: string;
  token: string;
  auditor_pubkey: string;
  auditor_key_version: number;
};

/** An on-chain audit record. It deliberately carries no amount. */
export type AuditRecord = {
  id: number;
  operator: string;
  recipient: string;
  commitment: string;
  ciphertext: string;
  auditor_key_version: number;
  timestamp: number;
  ledger: number;
};

export type DecryptedRecord = AuditRecord & { receipt?: OpenedReceipt; error?: string };

export type PayoutRequest = {
  recipient: string;
  /** Smallest token unit (stroops for XLM). */
  amount: bigint;
  role: string;
  invoiceId: string;
};

export type TxResult<T> = { hash: string; result: T };

export type WriteMethod =
  | "execute_confidential_payout"
  | "set_spend_policy"
  | "revoke_operator"
  | "deposit_treasury"
  | "withdraw_treasury"
  | "update_auditor_key"
  | "create_sealed_batch"
  | "close_expired_batch"
  | "create_milestone"
  | "settle_with_preimage"
  | "settle_with_attestation"
  | "close_expired_milestone"
  | "set_fx_venue"
  | "remove_fx_venue"
  | "execute_fx_payout";

const hex = (v: unknown) => Buffer.from(v as Uint8Array).toString("hex");
const toRecord = (r: any): AuditRecord => ({
  id: Number(r.id),
  operator: r.operator,
  recipient: r.recipient,
  commitment: hex(r.commitment),
  ciphertext: hex(r.ciphertext),
  auditor_key_version: Number(r.auditor_key_version),
  timestamp: Number(r.timestamp),
  ledger: Number(r.ledger),
});

export type SealedBatch = {
  id: number;
  operator: string;
  total: bigint;
  remaining: bigint;
  /** Opens the commitment sum: `Σ commitments == total·G + blinding_sum·H`. */
  blinding_sum: string;
  first_slot: number;
  slot_count: number;
  claimed_count: number;
  auditor_key_version: number;
  timestamp: number;
  ledger: number;
  expires_at: number;
  closed: boolean;
};

export type SlotRecord = {
  id: number;
  batch_id: number;
  commitment: string;
  claim_key: string;
  ciphertext: string;
  claimed: boolean;
};

const toBatch = (b: any): SealedBatch => ({
  id: Number(b.id),
  operator: b.operator,
  total: BigInt(b.total),
  remaining: BigInt(b.remaining),
  blinding_sum: hex(b.blinding_sum),
  first_slot: Number(b.first_slot),
  slot_count: Number(b.slot_count),
  claimed_count: Number(b.claimed_count),
  auditor_key_version: Number(b.auditor_key_version),
  timestamp: Number(b.timestamp),
  ledger: Number(b.ledger),
  expires_at: Number(b.expires_at),
  closed: Boolean(b.closed),
});
/** A DEX router the admin trusts, and the token it may be used to buy. */
export type FxVenue = { router: string; token_out: string };

export type Milestone = {
  id: number;
  operator: string;
  recipient: string;
  /** Public, and reserved from the treasury the moment the milestone is created. */
  amount: bigint;
  kind: ProofKind;
  /** An attestor ed25519 public key, or sha256(artifact), per `kind`. */
  expect: string;
  commitment: string;
  ciphertext: string;
  auditor_key_version: number;
  timestamp: number;
  ledger: number;
  expires_at: number;
  settled: boolean;
  closed: boolean;
  /** The artifact that released it; all zeroes until settled. */
  artifact: string;
  /** Its id in the audit ledger; 0 until settled. */
  record_id: number;
};

const toMilestone = (m: any): Milestone => ({
  id: Number(m.id),
  operator: m.operator,
  recipient: m.recipient,
  amount: BigInt(m.amount),
  // ProofKind has explicit discriminants, so Soroban carries it as a plain
  // u32 rather than a tagged union: Attestation = 0, Preimage = 1.
  kind: Number(m.kind) === 1 ? "preimage" : "attestation",
  expect: hex(m.expect),
  commitment: hex(m.commitment),
  ciphertext: hex(m.ciphertext),
  auditor_key_version: Number(m.auditor_key_version),
  timestamp: Number(m.timestamp),
  ledger: Number(m.ledger),
  expires_at: Number(m.expires_at),
  settled: Boolean(m.settled),
  closed: Boolean(m.closed),
  artifact: hex(m.artifact),
  record_id: Number(m.record_id),
});

const toSlot = (s: any): SlotRecord => ({
  id: Number(s.id),
  batch_id: Number(s.batch_id),
  commitment: hex(s.commitment),
  claim_key: hex(s.claim_key),
  ciphertext: hex(s.ciphertext),
  claimed: Boolean(s.claimed),
});
const buf = (h: string) => Buffer.from(h, "hex");

const isNetworkError = (e: unknown) =>
  /fetch failed|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|socket hang up|network|timeout/i.test(
    String((e as { message?: string })?.message) + String((e as { cause?: { code?: string } })?.cause?.code ?? ""),
  );

export class VeilPayClient {
  private readonly clients = new Map<string, Promise<any>>();
  readonly server: rpc.Server;

  constructor(readonly network: NetworkConfig = TESTNET) {
    this.server = new rpc.Server(network.rpcUrl);
  }

  /** One spec-driven contract client per signing account (`""` for read-only). */
  private client(signer?: Signer, contractId = this.network.contractId, tag = ""): Promise<any> {
    const key = `${contractId}:${signer?.publicKey ?? ""}:${tag}`;
    let c = this.clients.get(key);
    if (!c) {
      c = contract.Client.from({
        contractId,
        rpcUrl: this.network.rpcUrl,
        networkPassphrase: this.network.networkPassphrase,
        publicKey: signer?.publicKey,
        signTransaction: signer?.signTransaction,
      });
      c.catch(() => this.clients.delete(key));
      this.clients.set(key, c);
    }
    return c;
  }

  /** Reads are idempotent, so network failures (not contract errors) are retried. */
  private async read<T>(method: string, args: Record<string, unknown> = {}): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.readOnce<T>(method, args);
      } catch (e) {
        if (e instanceof VeilPayError || attempt >= 4 || !isNetworkError(e)) throw e;
        await new Promise((r) => setTimeout(r, 300 * attempt));
      }
    }
  }

  private async readOnce<T>(method: string, args: Record<string, unknown>): Promise<T> {
    const tx = await (await this.client())[method](args);
    const result = tx.result;
    if (result?.isErr?.()) throw VeilPayError.from(tx.simulation?.error) ?? new Error(result.unwrapErr().message);
    return result?.isOk?.() ? result.unwrap() : result;
  }

  /** Simulates, signs with `signer` and submits any contract call. */
  invoke<T = unknown>(signer: Signer, method: WriteMethod, args: Record<string, unknown>): Promise<TxResult<T>> {
    return this.write<T>(signer, method, args);
  }

  private async write<T>(signer: Signer, method: string, args: Record<string, unknown>): Promise<TxResult<T>> {
    try {
      const tx = await (await this.client(signer))[method](args);
      if (rpc.Api.isSimulationError(tx.simulation)) {
        throw VeilPayError.from(tx.simulation.error) ?? new Error(tx.simulation.error);
      }
      const sent = await tx.signAndSend();
      const result = sent.result;
      return {
        hash: sent.sendTransactionResponse?.hash ?? "",
        result: result?.isOk?.() ? result.unwrap() : result,
      };
    } catch (e) {
      throw VeilPayError.from(e) ?? e;
    }
  }

  // --- reads ---

  async getConfig(): Promise<Config> {
    const c: any = await this.read("get_config");
    return { ...c, auditor_pubkey: hex(c.auditor_pubkey), auditor_key_version: Number(c.auditor_key_version) };
  }

  getPolicy(operator: string): Promise<SpendPolicy> {
    return this.read("get_policy", { operator });
  }

  /** Remaining rolling-24h budget, 0 if revoked. */
  getRemainingBudget(operator: string): Promise<bigint> {
    return this.read("get_remaining_budget", { operator });
  }

  async getRecordCount(): Promise<number> {
    return Number(await this.read("get_record_count"));
  }

  async getAuditRecords(offset = 0, limit = 50): Promise<AuditRecord[]> {
    const rows: any[] = await this.read("get_audit_records", { offset, limit });
    return rows.map(toRecord);
  }

  /** Every audit record, newest first. This is what anyone can see on-chain. */
  async fetchPublicLedger(): Promise<AuditRecord[]> {
    const count = await this.getRecordCount();
    const pages = [];
    for (let offset = 0; offset < count; offset += 50) pages.push(this.getAuditRecords(offset, 50));
    return (await Promise.all(pages)).flat().reverse();
  }

  /** Settlement-token balance of any account or contract. */
  async tokenBalance(id: string, token?: string): Promise<bigint> {
    const asset = token ?? (await this.getConfig()).token;
    const tx = await (await this.client(undefined, asset)).balance({ id });
    return tx.result as bigint;
  }

  /** Settlement-token balance held by VeilPay. Public, like any SAC balance. */
  async treasuryBalance(): Promise<bigint> {
    return this.tokenBalance(this.network.contractId);
  }

  /**
   * Pre-flight check that mirrors the contract's rules. The contract re-checks
   * everything on-chain; this only saves a failed transaction.
   */
  async checkSpendPolicy(
    operator: string,
    payouts: { recipient: string; amount: bigint }[],
  ): Promise<{ ok: true; total: bigint; remaining: bigint } | { ok: false; reason: ErrorName; detail: string }> {
    let policy: SpendPolicy;
    try {
      policy = await this.getPolicy(operator);
    } catch (e) {
      if (e instanceof VeilPayError) return { ok: false, reason: e.name as ErrorName, detail: e.message };
      throw e;
    }
    const total = payouts.reduce((n, p) => n + p.amount, 0n);
    const remaining = await this.getRemainingBudget(operator);
    if (!policy.active) return { ok: false, reason: "OperatorRevoked", detail: "operator is revoked" };
    if (payouts.length === 0) return { ok: false, reason: "EmptyBatch", detail: "no payouts" };
    if (payouts.some((p) => p.amount <= 0n)) return { ok: false, reason: "InvalidAmount", detail: "amounts must be positive" };
    const allowed = policy.allowed_recipients;
    const bad = payouts.find((p) => allowed.length > 0 && !allowed.includes(p.recipient));
    if (bad) return { ok: false, reason: "RecipientNotAllowed", detail: `${bad.recipient} is not allowlisted` };
    if (total > policy.max_per_tx)
      return { ok: false, reason: "ExceedsMaxPerTx", detail: `batch ${total} > max_per_tx ${policy.max_per_tx}` };
    if (total > remaining)
      return { ok: false, reason: "ExceedsDailyCap", detail: `batch ${total} > remaining 24h budget ${remaining}` };
    return { ok: true, total, remaining };
  }

  // --- writes ---

  /** Contract arguments for a payout: each receipt sealed to the current auditor key. */
  async prepareBatch(payouts: PayoutRequest[]) {
    const { auditor_pubkey } = await this.getConfig();
    const timestamp = Math.floor(Date.now() / 1000);
    const batch = payouts.map((p) => {
      const receipt: Receipt = {
        recipient: p.recipient,
        amount: p.amount.toString(),
        role: p.role,
        invoiceId: p.invoiceId,
        timestamp,
      };
      const sealed = sealReceipt(auditor_pubkey, receipt);
      return {
        recipient: p.recipient,
        amount: p.amount,
        commitment: Buffer.from(sealed.commitment, "hex"),
        ciphertext: Buffer.from(sealed.ciphertext, "hex"),
      };
    });
    return batch;
  }

  // --- sealed batches and claims ---

  async getReserved(): Promise<bigint> {
    return BigInt(await this.read<bigint>("get_reserved"));
  }

  async getBatchCount(): Promise<number> {
    return Number(await this.read("get_batch_count"));
  }

  async getSealedBatches(offset = 0, limit = 50): Promise<SealedBatch[]> {
    const raw = await this.read<any[]>("get_sealed_batches", { offset, limit });
    return raw.map(toBatch);
  }

  async getSealedBatch(batchId: number): Promise<SealedBatch> {
    return toBatch(await this.read("get_sealed_batch", { batch_id: batchId }));
  }

  async getBatchSlots(batchId: number): Promise<SlotRecord[]> {
    return (await this.read<any[]>("get_batch_slots", { batch_id: batchId })).map(toSlot);
  }

  async getSlot(slotId: number): Promise<SlotRecord> {
    return toSlot(await this.read("get_slot", { slot_id: slotId }));
  }

  /** The 32-byte digest a claim key signs for (slot, destination), hex. */
  async getClaimDigest(slotId: number, to: string): Promise<string> {
    return hex(await this.read("get_claim_digest", { slot_id: slotId, to }));
  }

  /**
   * Asks the contract whether a batch's stored slots still open to its public
   * total. Always true for an accepted batch; useful to show that the solvency
   * check is reproducible rather than taken on trust.
   */
  async verifyBatchSum(batchId: number): Promise<boolean> {
    return Boolean(await this.read("verify_batch_sum", { batch_id: batchId }));
  }

  /**
   * The commitment the contract computes for this (amount, blinding) pair.
   * `claimCommitment` computes the same point locally; comparing the two checks
   * that the SDK and the deployed contract agree on the curve arithmetic.
   */
  async commitAmount(amount: bigint, blinding: string): Promise<string> {
    return hex(await this.read("commit_amount", { amount, blinding: buf(blinding) }));
  }

  /**
   * Seals payees for a batch (see `sealPayee`) and creates it on-chain.
   * Returns the claim secrets with their slot ids; hand each one to its payee only.
   */
  async createSealedBatch(signer: Signer, payees: SealedPayee[]) {
    const { auditor_pubkey } = await this.getConfig();
    const { slots, secrets, total, blindingSum } = sealBatch(auditor_pubkey, payees);
    const r = await this.submitSealedBatch(signer, total, slots, blindingSum);
    const batch = await this.getSealedBatch(r.batchId);
    return {
      hash: r.hash,
      batch,
      claims: secrets.map((secret, i) => ({ slotId: batch.first_slot + i, secret })),
    };
  }

  /**
   * Submits already-sealed slots (e.g. sealed in a browser that keeps the
   * secrets). `blindingSum` opens the commitment sum: the contract rejects the
   * batch unless the slots add up to `total`.
   */
  async submitSealedBatch(signer: Signer, total: bigint, slots: SealedSlotData[], blindingSum: string) {
    const r = await this.write<number>(signer, "create_sealed_batch", {
      operator: signer.publicKey,
      total,
      slots: slots.map((s) => ({ commitment: buf(s.commitment), claim_key: buf(s.claim_key), ciphertext: buf(s.ciphertext) })),
      blinding_sum: buf(blindingSum),
    });
    return { hash: r.hash, batchId: Number(r.result) };
  }

  /**
   * Submits a claim. `sponsor` only pays the fee: the contract authorizes the
   * claim by the claim key's signature, not by the sponsor.
   */
  async submitClaim(sponsor: Signer, c: { slotId: number; to: string; amount: bigint; blinding: string; signature: string }) {
    return this.write<null>(sponsor, "claim", {
      slot_id: c.slotId,
      to: c.to,
      amount: c.amount,
      blinding: buf(c.blinding),
      signature: buf(c.signature),
    });
  }

  /** Signs and submits a claim in one step, for Node scripts holding the link. */
  async claimWithSecret(sponsor: Signer, slotId: number, to: string, secret: ClaimSecret) {
    const digest = await this.getClaimDigest(slotId, to);
    return this.submitClaim(sponsor, { slotId, to, amount: BigInt(secret.amount), blinding: secret.blinding, signature: signClaim(secret.seed, digest) });
  }

  // ---- pay-on-proof milestones ----

  async getMilestoneCount(): Promise<number> {
    return Number(await this.read("get_milestone_count", {}));
  }

  async getMilestone(milestoneId: number): Promise<Milestone> {
    return toMilestone(await this.read("get_milestone", { milestone_id: milestoneId }));
  }

  async fetchMilestones(offset = 0, limit = 50): Promise<Milestone[]> {
    const raw = await this.read<any[]>("get_milestones", { offset, limit });
    return raw.map(toMilestone);
  }

  /** The 32-byte digest an attestor signs to release a milestone, hex. */
  async getAttestationDigest(milestoneId: number, artifactId: string): Promise<string> {
    return hex(await this.read("get_attestation_digest", { milestone_id: milestoneId, artifact: buf(artifactId) }));
  }

  /**
   * Commit money to a deliverable. The receipt is encrypted to the current
   * auditor key, and the amount is reserved and charged against the operator's
   * caps straight away, so the contractor can see it is there.
   *
   * `expect` is an attestor's ed25519 public key for "attestation", or
   * `sha256(artifact)` for "preimage" — see `preimageExpect`.
   */
  async createMilestone(
    signer: Signer,
    m: { recipient: string; amount: bigint; kind: ProofKind; expect: string; role: string; invoiceId: string; deliverable?: string },
  ): Promise<TxResult<number>> {
    const config = await this.getConfig();
    const sealed = sealReceipt(config.auditor_pubkey, {
      recipient: m.recipient,
      amount: m.amount.toString(),
      role: m.role,
      invoiceId: m.invoiceId,
      deliverable: m.deliverable,
      timestamp: Math.floor(Date.now() / 1000),
    });
    const r = await this.write<number>(signer, "create_milestone", {
      operator: signer.publicKey,
      recipient: m.recipient,
      amount: m.amount,
      kind: m.kind === "preimage" ? 1 : 0,
      expect: buf(m.expect),
      commitment: buf(sealed.commitment),
      ciphertext: buf(sealed.ciphertext),
    });
    return { ...r, result: Number(r.result) };
  }

  /**
   * Release a preimage milestone by presenting the artifact. Pays the
   * recipient named when the milestone was created, whoever submits it, so
   * `submitter` only pays the fee.
   */
  async settleWithPreimage(submitter: Signer, milestoneId: number, artifact: string): Promise<TxResult<number>> {
    const r = await this.write<number>(submitter, "settle_with_preimage", { milestone_id: milestoneId, artifact: buf(artifact) });
    return { ...r, result: Number(r.result) };
  }

  /** Release an attestation milestone with the attestor's signature. */
  async settleWithAttestation(submitter: Signer, milestoneId: number, artifactId: string, signature: string): Promise<TxResult<number>> {
    const r = await this.write<number>(submitter, "settle_with_attestation", {
      milestone_id: milestoneId,
      artifact: buf(artifactId),
      signature: buf(signature),
    });
    return { ...r, result: Number(r.result) };
  }

  /** Sign the artifact as the attestor and settle in one step. */
  async attestAndSettle(submitter: Signer, milestoneId: number, artifact: string | Uint8Array, attestorSecret: string) {
    const id = artifactId(artifact);
    const digest = await this.getAttestationDigest(milestoneId, id);
    return this.settleWithAttestation(submitter, milestoneId, id, signAttestation(attestorSecret, digest));
  }

  /** Admin: return an expired, unsettled milestone's funds to the treasury. */
  async closeExpiredMilestone(admin: Signer, milestoneId: number): Promise<TxResult<bigint>> {
    const r = await this.write<bigint>(admin, "close_expired_milestone", { milestone_id: milestoneId });
    return { ...r, result: BigInt(r.result as any) };
  }

  // ---- paying in a currency the treasury does not hold ----

  async getFxVenues(): Promise<FxVenue[]> {
    const raw = await this.read<any[]>("get_fx_venues", {});
    return raw.map((v) => ({ router: v.router, token_out: v.token_out }));
  }

  /** Admin: allow an operator to buy `tokenOut` at `router`. */
  async setFxVenue(admin: Signer, router: string, tokenOut: string) {
    return this.write<void>(admin, "set_fx_venue", { router, token_out: tokenOut });
  }

  /** Admin: stop an operator buying `tokenOut` at `router`. */
  async removeFxVenue(admin: Signer, router: string, tokenOut: string) {
    return this.write<void>(admin, "remove_fx_venue", { router, token_out: tokenOut });
  }

  /**
   * What the treasury would spend right now to pay `amountOut` of the venue
   * token. A quote, not a promise: the rate moves with the pool.
   */
  async quoteFxPayout(router: string, path: string[], amountOut: bigint): Promise<bigint> {
    return BigInt((await this.read("quote_fx_payout", { router, path, amount_out: amountOut })) as any);
  }

  /**
   * Pay contractors in a currency the treasury does not hold.
   *
   * Each payout's `amount` is in the payout token: the contractor is owed an
   * exact sum in the money they asked for. `amountInMax` bounds what the
   * treasury may spend to buy it, and that bound is what the spend policy is
   * checked against. Defaults to the live quote plus `slippageBps` (1%).
   */
  async executeFxPayout(
    signer: Signer,
    opts: {
      router: string;
      path: string[];
      payouts: PayoutRequest[];
      amountInMax?: bigint;
      slippageBps?: number;
      deadline?: number;
    },
  ): Promise<TxResult<number>> {
    const batch = await this.prepareBatch(opts.payouts);
    const totalOut = opts.payouts.reduce((n, p) => n + p.amount, 0n);
    const bps = BigInt(opts.slippageBps ?? 100);
    const amountInMax =
      opts.amountInMax ?? ((await this.quoteFxPayout(opts.router, opts.path, totalOut)) * (10_000n + bps)) / 10_000n;
    const r = await this.write<number>(signer, "execute_fx_payout", {
      operator: signer.publicKey,
      router: opts.router,
      path: opts.path,
      amount_in_max: amountInMax,
      batch,
      // Soroban compares this to the ledger clock, not the caller's.
      deadline: BigInt(opts.deadline ?? Math.floor(Date.now() / 1000) + 300),
    });
    return { ...r, result: Number(r.result) };
  }

  /** Encrypts each receipt to the current auditor key and pays the batch atomically. */
  async createBatchPayout(signer: Signer, payouts: PayoutRequest[]): Promise<TxResult<number>> {
    const batch = await this.prepareBatch(payouts);
    const r = await this.write<number>(signer, "execute_confidential_payout", { operator: signer.publicKey, batch });
    return { ...r, result: Number(r.result) };
  }

  /**
   * Simulates a call with `source` as the transaction source and returns the
   * unsigned, assembled XDR, for a wallet such as Freighter to sign.
   */
  async buildUnsigned(source: string, method: WriteMethod, args: Record<string, unknown>): Promise<string> {
    try {
      const unsigned: Signer = {
        publicKey: source,
        signTransaction: async () => {
          throw new Error("buildUnsigned never signs");
        },
      };
      const tx = await (await this.client(unsigned, this.network.contractId, "unsigned"))[method](args);
      if (rpc.Api.isSimulationError(tx.simulation)) {
        throw VeilPayError.from(tx.simulation.error) ?? new Error(tx.simulation.error);
      }
      return tx.toXDR();
    } catch (e) {
      throw VeilPayError.from(e) ?? e;
    }
  }

  /** Submits a signed transaction and waits for it to land. */
  async submitSigned(signedXdr: string): Promise<{ hash: string }> {
    const tx = TransactionBuilder.fromXDR(signedXdr, this.network.networkPassphrase);
    const sent = await this.server.sendTransaction(tx);
    if (sent.status === "ERROR") throw VeilPayError.from(JSON.stringify(sent.errorResult)) ?? new Error(`rejected: ${sent.status}`);
    const done = await this.server.pollTransaction(sent.hash, { attempts: 30 });
    if (done.status !== "SUCCESS") throw new Error(`transaction ${sent.hash} ${done.status}`);
    return { hash: sent.hash };
  }

  setSpendPolicy(admin: Signer, operator: string, maxPerTx: bigint, dailyCap: bigint, allowedRecipients: string[] = []) {
    return this.write<void>(admin, "set_spend_policy", {
      operator,
      max_per_tx: maxPerTx,
      daily_cap: dailyCap,
      allowed_recipients: allowedRecipients,
    });
  }

  revokeOperator(admin: Signer, operator: string) {
    return this.write<void>(admin, "revoke_operator", { operator });
  }

  depositTreasury(from: Signer, amount: bigint) {
    return this.write<void>(from, "deposit_treasury", { from: from.publicKey, amount });
  }

  withdrawTreasury(admin: Signer, to: string, amount: bigint) {
    return this.write<void>(admin, "withdraw_treasury", { to, amount });
  }

  updateAuditorKey(admin: Signer, newPublicKey: string) {
    return this.write<void>(admin, "update_auditor_key", { new_auditor_pubkey: Buffer.from(newPublicKey, "hex") });
  }
}

/** Decrypts every record the view key can open. Records for other keys are kept with an error. */
export function decryptAuditLedger(viewKey: string, records: AuditRecord[]): DecryptedRecord[] {
  return records.map((r) => {
    try {
      return { ...r, receipt: openReceipt(viewKey, r) };
    } catch (e) {
      return { ...r, error: (e as Error).message };
    }
  });
}

export const txUrl = (hash: string, explorer = TESTNET.explorerUrl) => `${explorer}/tx/${hash}`;
export const accountUrl = (id: string, explorer = TESTNET.explorerUrl) =>
  `${explorer}/${id.startsWith("C") ? "contract" : "account"}/${id}`;
