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

export type SlotRecord = { id: number; batch_id: number; commitment: string; claim_key: string; ciphertext: string; claimed: boolean };

export type SealedBatch = {
  id: number;
  operator: string;
  /** Stroops, as a decimal string. */
  total: string;
  remaining: string;
  /** Opens the commitment sum, so the solvency check can be repeated here. */
  blinding_sum: string;
  first_slot: number;
  slot_count: number;
  claimed_count: number;
  auditor_key_version: number;
  timestamp: number;
  ledger: number;
  expires_at: number;
  closed: boolean;
  slots: SlotRecord[];
};

export type Milestone = {
  id: number;
  operator: string;
  recipient: string;
  /** Stroops, as a decimal string. */
  amount: string;
  kind: "attestation" | "preimage" | "ml-dsa-attestation";
  /** An attestor ed25519 public key, or sha256(artifact), per kind. */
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
  record_id: number;
};

/** A DEX router the admin trusts, and the token it may be used to buy. */
export type FxVenue = { router: string; token_out: string };

export type AppState = {
  contractId: string;
  explorerUrl: string;
  config: { admin: string; token: string; auditor_pubkey: string; auditor_key_version: number };
  treasuryXlm: string;
  reservedXlm: string;
  sealed: SealedBatch[];
  milestones: Milestone[];
  fxVenues: FxVenue[];
  operator: {
    address: string;
    policy: { maxPerTxXlm: string; dailyCapXlm: string; allowed: string[]; active: boolean } | null;
    remainingXlm: string;
  };
  records: AuditRecord[];
  contractors: { name: string; address: string }[];
  demo: { wallet: boolean; viewKey: boolean; sponsor: boolean; admin: boolean };
};

export type Wallet = { mode: "demo" } | { mode: "freighter"; address: string };
