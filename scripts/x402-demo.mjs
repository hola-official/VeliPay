// TESTNET ONLY. An agent buys an API call with its VeilPay budget.
//
// x402 is the HTTP 402 protocol: the server answers with a price, the caller
// signs a payment, the request is retried with it. On Stellar the signature is
// a Soroban authorization entry for one SEP-41 transfer, and a facilitator
// submits it and pays the fee -- so the agent needs no XLM of its own.
//
// What this proves, in order:
//   1. the seller gates the resource and states its price,
//   2. the agent reads its remaining budget from the contract, on-chain,
//   3. a local spend guard refuses before anything is signed,
//   4. a resource priced over the contract's per-call cap is refused, and the
//      refusal is the chain's, not the agent's,
//   5. the agent pays, the facilitator settles, the resource is delivered,
//   6. the spend is recorded as a VeilPay receipt the auditor can open --
//      which is the part x402 leaves out.
// Usage: npm run demo:x402   (needs the web app running for the seller)
import { fileURLToPath } from "node:url";
import { keypairSigner, TESTNET, VeilPayClient, fromStroops } from "@veilpay/sdk";
import { payForResource, quoteResource } from "@veilpay/sdk/x402";

const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
process.loadEnvFile(path(".env"));

const RESOURCE = process.env.X402_RESOURCE || "http://127.0.0.1:3000/api/paid/forecast";
const network = { ...TESTNET, contractId: process.env.VEILPAY_CONTRACT_ID || TESTNET.contractId };
const client = new VeilPayClient(network);
const operator = keypairSigner(process.env.OPERATOR_SECRET);

console.log("contract", network.contractId);
console.log("resource", RESOURCE, "\n");

// 1. What does it cost?
const quote = await quoteResource(RESOURCE);
if (!quote) throw new Error(`${RESOURCE} did not ask for payment. Is the web app running?`);
console.log("the seller wants:", fromStroops(quote.amount), "XLM");
console.log("  for           :", quote.description ?? "(no description)");
console.log("  paid to       :", quote.payTo.slice(0, 8) + "…");
console.log("  settled by    :", quote.network, "/", quote.scheme);

// 2. What may this agent still spend? Read from the contract, not from config.
const policy = await client.getPolicy(operator.publicKey);
const remaining = await client.getRemainingBudget(operator.publicKey);
console.log("\nthe contract says this agent may still spend:", fromStroops(remaining), "XLM");
console.log("  per call at most:", fromStroops(policy.max_per_tx), "XLM");

// 3. A local guard, which is advisory and says so.
console.log("\n-- a local guard, before anything is signed --");
try {
  await payForResource({ url: RESOURCE, secretKey: process.env.OPERATOR_SECRET, maxAmount: "1" });
  throw new Error("the local guard did not refuse");
} catch (e) {
  if (/did not refuse/.test(e.message)) throw e;
  console.log("refused:", e.message);
}

// 4. The guarantee: ask the contract to release more than its per-call cap.
console.log("\n-- the same question, asked of the contract --");
const overCap = BigInt(policy.max_per_tx) + 1n;
try {
  await client.createBatchPayout(
    operator,
    [{ recipient: process.env.CONTRACTOR_1, amount: overCap, role: "API spend", invoiceId: "x402-over" }],
  );
  throw new Error("the contract accepted a payout over its own cap");
} catch (e) {
  if (/accepted a payout/.test(e.message)) throw e;
  console.log("refused on-chain:", e.code ? `${e.name} (#${e.code})` : e.message.slice(0, 80));
  console.log("  this is the difference: the guard above is in the agent's own process,");
  console.log("  this one is in the contract and the agent cannot talk it round.");
}

// 5. Buy it.
console.log("\n-- paying --");
const paid = await payForResource({
  url: RESOURCE,
  secretKey: process.env.OPERATOR_SECRET,
  maxAmount: policy.max_per_tx.toString(),
});
console.log("status:", paid.response.status);
if (paid.response.status !== 200) {
  console.log("body:", (await paid.response.text()).slice(0, 300));
  throw new Error("the seller did not deliver the resource");
}
const delivered = await paid.response.json();
console.log("delivered:", JSON.stringify(delivered.rates ?? delivered).slice(0, 140));
if (paid.settlement) console.log("settlement:", JSON.stringify(paid.settlement).slice(0, 200));

// 6. The receipt: what x402 does not record.
console.log("\n-- writing the receipt x402 has no field for --");
const receipt = await client.createBatchPayout(operator, [
  {
    recipient: process.env.CONTRACTOR_1,
    amount: BigInt(quote.amount),
    role: "API spend",
    invoiceId: `x402:${new URL(RESOURCE).pathname}`,
  },
]);
console.log("audit record written, first id:", receipt.result);
console.log("  the amount is public; the resource, the purpose and the invoice are");
console.log("  encrypted to the auditor's key and openable by nobody else.");
console.log("\ndone.");
