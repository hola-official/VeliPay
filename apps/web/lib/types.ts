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

export type AppState = {
  contractId: string;
  explorerUrl: string;
  config: { admin: string; token: string; auditor_pubkey: string; auditor_key_version: number };
  treasuryXlm: string;
  operator: {
    address: string;
    policy: { maxPerTxXlm: string; dailyCapXlm: string; allowed: string[]; active: boolean } | null;
    remainingXlm: string;
  };
  records: AuditRecord[];
  contractors: { name: string; address: string }[];
  demo: { wallet: boolean; viewKey: boolean };
};

export type Wallet = { mode: "demo" } | { mode: "freighter"; address: string };
