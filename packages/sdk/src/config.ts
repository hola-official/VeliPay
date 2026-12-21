import { Networks } from "@stellar/stellar-sdk";

/** Live Stellar Testnet deployment (see DEPLOYMENTS.md). */
export const TESTNET = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  networkPassphrase: Networks.TESTNET,
  contractId: "CCQYWKYBJDSMNWIH6NMGEAY2FCTQXSWEHISE4URMTVHKO2A2LO7DHE2V",
  explorerUrl: "https://stellar.expert/explorer/testnet",
} as const;

/**
 * Soroswap on Stellar Testnet: the DEX VeilPay buys payout currencies at.
 *
 * Taken from soroswap/core's own `public/testnet.contracts.json` and
 * `public/tokens.json`. The router is called directly on-chain, so no API key
 * is involved. Testnet addresses change when the network is reset, so re-read
 * those files if a swap starts failing.
 */
export const SOROSWAP_TESTNET = {
  router: "CCJUD55AG6W5HAI5LRVNKAE5WDP5XGZBUDS5WNTIVDU7O264UZZE7BRD",
  factory: "CDP3HMUH6SMS3S7NPGNDJLULCOXXEPSHY4JKUKMBNQMATHDHWXRRJTBY",
  tokens: {
    XLM: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    USDC: "CB3TLW74NBIOT3BUWOZ3TUM6RFDF6A4GVIRUQRQZABG5KPOUL4JJOV2F",
    XRP: "CDDIA6HYANLPMDKBVQRIIXY3NA6S3TMHZFJUNPMBEJGZ5JSHN3E2TAUI",
    XTAR: "CCZGLAUBDKJSQK72QOZHVU7CUWKW45OZWYWCLL27AEK74U2OIBK6LXF2",
  },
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
