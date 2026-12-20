import { Networks } from "@stellar/stellar-sdk";

/** Live Stellar Testnet deployment (see DEPLOYMENTS.md). */
export const TESTNET = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  networkPassphrase: Networks.TESTNET,
  contractId: "CDNDJAOOLDA3CT6FUJZGXQ5TJTOERXZJ5IPDHZXLBIWFKZEOE644TDJJ",
  explorerUrl: "https://stellar.expert/explorer/testnet",
} as const;

export type NetworkConfig = {
  rpcUrl: string;
  networkPassphrase: string;
  contractId: string;
  explorerUrl?: string;
};

/** XLM and the native SAC use 7 decimal places. */
export const STROOPS_PER_UNIT = 10_000_000n;

export function toStroops(units: string | number): bigint {
  const [whole, frac = ""] = String(units).trim().split(".");
  if (!/^\d+$/.test(whole) || !/^\d*$/.test(frac) || frac.length > 7) {
    throw new Error(`invalid amount: ${units}`);
  }
  return BigInt(whole) * STROOPS_PER_UNIT + BigInt(frac.padEnd(7, "0"));
}

export function fromStroops(stroops: bigint | string): string {
  const v = BigInt(stroops);
  const sign = v < 0n ? "-" : "";
  const abs = v < 0n ? -v : v;
  const frac = (abs % STROOPS_PER_UNIT).toString().padStart(7, "0").replace(/0+$/, "");
  return `${sign}${abs / STROOPS_PER_UNIT}${frac ? "." + frac : ""}`;
}
