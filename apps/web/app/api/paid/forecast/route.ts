// An x402-gated resource, so the agent demo has something real to buy.
//
// This is the seller half of x402: the endpoint answers an unpaid request with
// 402 and its price, and serves the content once a payment settles. It is
// deliberately a small thing of real-ish value -- a payroll FX forecast -- priced
// at a fraction of a cent, because the point of HTTP 402 is amounts too small
// for an invoice and too frequent for a human to approve each one.
//
// Priced in the XLM SAC rather than USDC: a classic account holds XLM without a
// trustline, so a judge can run the demo without first finding a USDC faucet.
//
// x402 ships middleware for Express and Hono but not for Next route handlers,
// so the HTTPAdapter below is the adapter, and it is the whole of it.
import { HTTPFacilitatorClient, x402HTTPResourceServer, x402ResourceServer } from "@x402/core/server";
import { ExactStellarScheme } from "@x402/stellar/exact/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NETWORK = "stellar:testnet";
const XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const ROUTE = "GET /api/paid/forecast";
/** 0.05 XLM in stroops: small enough that only an agent would bother. */
const PRICE = "500000";

/** The thing being sold. Static: the payment is the point, not the data. */
const FORECAST = {
  note: "Indicative only. Demo data on Stellar Testnet, not financial advice.",
  rates: [
    { code: "NGN", perXlm: 177, weekAhead: "+1.4%" },
    { code: "EUR", perXlm: 0.1017, weekAhead: "-0.3%" },
    { code: "USD", perXlm: 0.1106, weekAhead: "+0.1%" },
  ],
};

function paywall() {
  const payTo = process.env.X402_PAY_TO ?? process.env.CONTRACTOR_1;
  if (!payTo) return null;
  const facilitator = new HTTPFacilitatorClient({
    url: process.env.X402_FACILITATOR_URL ?? "https://www.x402.org/facilitator",
    ...(process.env.X402_FACILITATOR_KEY
      ? { headers: { Authorization: `Bearer ${process.env.X402_FACILITATOR_KEY}` } }
      : {}),
  });
  const server = new x402ResourceServer(facilitator).register(NETWORK, new ExactStellarScheme());
  return new x402HTTPResourceServer(server, {
    [ROUTE]: {
      accepts: { scheme: "exact", network: NETWORK, payTo, price: { asset: XLM_SAC, amount: PRICE } },
      description: "Payroll FX forecast: next week's indicative rate for each payout currency.",
      mimeType: "application/json",
      serviceName: "VeilPay",
    },
  });
}

/** What x402 needs to know about a request, read off a Next `Request`. */
function adapterFor(req: Request) {
  const url = new URL(req.url);
  return {
    getHeader: (name: string) => req.headers.get(name) ?? undefined,
    getMethod: () => req.method,
    getPath: () => url.pathname,
    getUrl: () => req.url,
    getAcceptHeader: () => req.headers.get("accept") ?? "",
    getUserAgent: () => req.headers.get("user-agent") ?? "",
    getQueryParams: () => Object.fromEntries(url.searchParams),
  };
}

export async function GET(req: Request) {
  const paid = paywall();
  if (!paid) {
    return Response.json(
      { error: "SellerNotConfigured", message: "Set X402_PAY_TO to the account that should receive payments." },
      { status: 503 },
    );
  }
  await paid.initialize();

  const adapter = adapterFor(req);
  const result = await paid.processHTTPRequest({
    adapter,
    path: adapter.getPath(),
    method: req.method,
    paymentHeader: adapter.getHeader("x-payment"),
    routePattern: ROUTE,
  });

  if (result.type === "payment-error") {
    // The 402 and its requirements, or a rejection the client needs to read.
    return Response.json(result.response.body ?? { error: "PaymentRequired" }, {
      status: result.response.status,
      headers: result.response.headers,
    });
  }

  if (result.type === "no-payment-required") {
    return Response.json(FORECAST);
  }

  // Verified. Settle before answering, so the resource is never handed over on
  // a payment that then fails to settle -- the seller takes a little latency
  // instead of giving the content away.
  const settled = await paid.processSettlement(result.paymentPayload, result.paymentRequirements, result.declaredExtensions);
  if (!settled.success) {
    return Response.json(settled.response.body ?? { error: "SettlementFailed", message: settled.errorReason }, {
      status: settled.response.status,
      headers: settled.response.headers,
    });
  }

  return Response.json(FORECAST, { headers: settled.headers });
}
