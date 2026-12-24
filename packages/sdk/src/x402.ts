/**
 * Paying for an API with an agent's VeilPay budget.
 *
 * x402 is the HTTP 402 protocol: a server answers a request with a price, the
 * caller signs a payment, and the request is retried with it. On Stellar the
 * signature is a Soroban authorization entry for one SEP-41 transfer, and a
 * facilitator submits it and pays the network fee -- so the agent needs no XLM
 * and the seller runs no node.
 *
 * What VeilPay adds is the part x402 leaves out. An x402 payment publishes who
 * paid whom and how much, and records nothing about *why*: which project, which
 * budget, which invoice. For a company whose agents spend on APIs all day, that
 * is the expense report, and it is missing. So every payment made here is
 * recorded as an ordinary VeilPay receipt, encrypted to the auditor's key.
 *
 * Read `checkBudget` before trusting the local guard below: x402's own
 * `setSpendControls` live in the agent's own process, which is exactly the
 * thing an employer cannot rely on. The cap that matters is the contract's.
 */
import { x402Client } from "@x402/core/client";
import { x402HTTPClient } from "@x402/core/client";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { createEd25519Signer } from "@x402/stellar";

/** Facilitators that settle Stellar payments. */
export const X402_FACILITATORS = {
  /** Coinbase's: supports stellar:testnet and needs no API key. */
  coinbase: "https://www.x402.org/facilitator",
  /** OpenZeppelin's "Built on Stellar": testnet and mainnet, needs an API key. */
  openzeppelinTestnet: "https://channels.openzeppelin.com/x402/testnet",
  openzeppelin: "https://channels.openzeppelin.com/x402",
} as const;

export type X402Network = "stellar:testnet" | "stellar:pubnet";

/** What a paid endpoint asked for, before anything is signed. */
export type X402Quote = {
  /** The amount in the token's own base units. */
  amount: string;
  /** The SEP-41 token contract the seller wants. */
  asset: string;
  /** Where the money goes. */
  payTo: string;
  network: string;
  scheme: string;
  /** The seller's own description of what is being sold. */
  description?: string;
  /** The whole requirements object, for a caller that needs more of it. */
  raw: unknown;
};

/**
 * Ask a paid endpoint what it costs, without paying.
 *
 * A plain GET: a compliant seller answers 402 with its requirements. Anything
 * else means the resource is not actually gated, which is worth knowing before
 * an agent is told it must pay for it.
 */
function httpClientFor(network: X402Network, secretKey?: string, rpcUrl?: string) {
  const client = new x402Client();
  if (secretKey) {
    const scheme = new ExactStellarScheme(createEd25519Signer(secretKey, network), rpcUrl ? { url: rpcUrl } : undefined);
    client.register(network, scheme);
  }
  return new x402HTTPClient(client);
}

/**
 * Ask a paid endpoint what it costs, without paying.
 *
 * x402 v2 carries the requirements in a base64 `payment-required` header rather
 * than the body, so this decodes them with x402's own reader instead of guessing
 * at the JSON. Anything other than a 402 means the resource is not gated, which
 * is worth knowing before an agent is told it must pay.
 */
export async function quoteResource(
  url: string,
  init?: RequestInit,
  network: X402Network = "stellar:testnet",
): Promise<X402Quote | null> {
  const res = await fetch(url, init);
  if (res.status !== 402) return null;
  const body = await res.json().catch(() => undefined);
  const required = httpClientFor(network).getPaymentRequiredResponse((n) => res.headers.get(n), body);
  const first = (required.accepts ?? [])[0] as Record<string, unknown> | undefined;
  if (!first) throw new Error("402 carried no payment requirements.");
  return {
    amount: String(first.amount ?? first.maxAmountRequired ?? ""),
    asset: String(first.asset ?? ""),
    payTo: String(first.payTo ?? ""),
    network: String(first.network ?? ""),
    scheme: String(first.scheme ?? ""),
    description: (required as { resource?: { description?: string } }).resource?.description,
    raw: required,
  };
}

export type PayForResourceOptions = {
  /** The gated URL. */
  url: string;
  /** Ed25519 secret of the paying account. TESTNET ONLY in this project. */
  secretKey: string;
  network?: X402Network;
  /** Defaults to Coinbase's, which needs no API key on Testnet. */
  facilitatorUrl?: string;
  /** Sent as `Authorization: Bearer …`; OpenZeppelin's facilitator needs one. */
  facilitatorApiKey?: string;
  rpcUrl?: string;
  init?: RequestInit;
  /**
   * The most this call may spend, in the token's base units.
   *
   * This is a local guard and nothing more. It is honest about being advisory:
   * it stops an obvious mistake before a signature exists, and an agent that
   * wanted to could simply not pass it. Use the contract's policy for the
   * guarantee.
   */
  maxAmount?: string;
};

export type PaidResource = {
  /** The response to the retried, paid request. */
  response: Response;
  /** What was actually agreed to. */
  quote: X402Quote;
  /** The facilitator's settlement details, when it returned any. */
  settlement: unknown;
};

/**
 * Pay for a resource and return it.
 *
 * The sequence is x402's: request, read the 402, sign an authorization entry
 * for the transfer, retry with it. Nothing here is VeilPay-specific -- record
 * the spend with `VeilPayClient.recordApiSpend` afterwards to give it a
 * receipt.
 */
export async function payForResource(opts: PayForResourceOptions): Promise<PaidResource> {
  const network: X402Network = opts.network ?? "stellar:testnet";
  const http = httpClientFor(network, opts.secretKey, opts.rpcUrl);

  const challenge = await fetch(opts.url, opts.init);
  if (challenge.status !== 402) {
    throw new Error(`${opts.url} answered ${challenge.status}, not 402: it is not an x402 resource.`);
  }
  const body = await challenge.json().catch(() => undefined);
  const required = http.getPaymentRequiredResponse((n) => challenge.headers.get(n), body);

  const first = (required.accepts ?? [])[0] as Record<string, unknown> | undefined;
  if (!first) throw new Error("402 carried no payment requirements.");
  const quote: X402Quote = {
    amount: String(first.amount ?? first.maxAmountRequired ?? ""),
    asset: String(first.asset ?? ""),
    payTo: String(first.payTo ?? ""),
    network: String(first.network ?? ""),
    scheme: String(first.scheme ?? ""),
    description: (required as { resource?: { description?: string } }).resource?.description,
    raw: required,
  };

  if (quote.network !== network) {
    throw new Error(`The seller wants ${quote.network}; this client is set to ${network}.`);
  }
  // Checked before anything is signed, so refusing costs nothing.
  if (opts.maxAmount && BigInt(quote.amount) > BigInt(opts.maxAmount)) {
    throw new Error(
      `The seller wants ${quote.amount} base units, over the ${opts.maxAmount} this call allows. Nothing was signed.`,
    );
  }

  const payload = await http.createPaymentPayload(required);
  const headers = http.encodePaymentSignatureHeader(payload);
  const response = await fetch(opts.url, {
    ...opts.init,
    headers: { ...(opts.init?.headers ?? {}), ...headers },
  });

  let settlement: unknown = null;
  try {
    settlement = http.getPaymentSettleResponse((n) => response.headers.get(n));
  } catch {
    settlement = null;
  }

  return { response, quote, settlement };
}

/** The default USDC the Stellar facilitators price in, by network. */
export const X402_USDC: Record<X402Network, string> = {
  "stellar:testnet": "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  "stellar:pubnet": "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
};
