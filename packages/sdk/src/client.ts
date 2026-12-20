import { contract, Keypair, rpc, TransactionBuilder } from "@stellar/stellar-sdk";
import { TESTNET, type NetworkConfig } from "./config.js";
import { openReceipt, sealReceipt, type OpenedReceipt, type Receipt } from "./receipt.js";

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
  | "update_auditor_key";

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

  private async read<T>(method: string, args: Record<string, unknown> = {}): Promise<T> {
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

  /** Token balance held by the VeilPay contract. */
  async treasuryBalance(): Promise<bigint> {
    const { token } = await this.getConfig();
    const tx = await (await this.client(undefined, token)).balance({ id: this.network.contractId });
    return tx.result;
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
