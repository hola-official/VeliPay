import { Networks } from "@stellar/stellar-sdk";

/** Live Stellar Testnet deployment (see DEPLOYMENTS.md). */
export const TESTNET = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  networkPassphrase: Networks.TESTNET,
  contractId: "CDNHULRVJKX23XVVKXEKSQKQBSCHHJMEHCG7H46J7ZQWTQ7RIIQU56LG",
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

/**
 * Local payout currencies, deployed for this demo on Testnet.
 *
 * Payroll is paid in the currency someone pays rent in, not in XLM. On mainnet
 * these are real anchored assets -- Circle issues EURC, local anchors issue
 * their own -- but Testnet has no liquid pool for any of them, so VeilPay
 * issues its own and seeds a Soroswap pool, which is why every code here is
 * prefixed with a "t". The swap and the payout are real; only the issuer is us.
 *
 * `perXlm` is the rate the pool was seeded at, for display only -- the live
 * rate always comes from the router, never from here.
 */
export const LOCAL_CURRENCIES = [
  {
    code: "tNGNC",
    label: "Nigerian naira",
    symbol: "₦",
    token: "CBXC32BSAFSETICHGGE62THSESZ4YCQ45RM3UKJBRE7PBFASDI235LPW",
    pair: "CA5IEW5DCAJDTX3PQ53ZOLOVBMDW4BQYLO3HJZJHO56MBYUC3TW36YGL",
    perXlm: 177,
  },
  {
    code: "tEURC",
    label: "Euro",
    symbol: "€",
    token: "CBBZQXU4DBWEG5QLSHGRQUPZZE6WT5QQV4V436YNVXU3WWNCL2CBP5SS",
    pair: "CCCZ236PFVLMJ2CZHRO33QCDSJEVFSDDQQ6QYCXIAFPBFYR3BWBYFHEZ",
    perXlm: 0.1017,
  },
  {
    code: "USDC",
    label: "US dollar",
    symbol: "$",
    token: "CB3TLW74NBIOT3BUWOZ3TUM6RFDF6A4GVIRUQRQZABG5KPOUL4JJOV2F",
    pair: null,
    perXlm: 0.1106,
  },
] as const;

/** The account issuing the demo local currencies. TESTNET ONLY. */
export const LOCAL_CURRENCY_ISSUER = "GDO3XBFQEOW2X42JKYBZTLNBJDRSWAX3JS6CSNN65HO6MEKYH63DWJ5F";

export type LocalCurrency = (typeof LOCAL_CURRENCIES)[number];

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
