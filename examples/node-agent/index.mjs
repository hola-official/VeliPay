#!/usr/bin/env node
/**
 * VeilPay agent example: check the budget, pay a contractor, handle a refusal.
 * TESTNET ONLY.
 *
 * Prerequisites (from the repo root):
 *   npm install && npm run build -w @veilpay/sdk
 *   OPERATOR_SECRET in .env (created by scripts/deploy-testnet.mjs)
 *
 * Run:
 *   node examples/node-agent/index.mjs <G...recipient> <amount_xlm>
 */
import { keypairSigner, TESTNET, toStroops, VeilPayClient, VeilPayError } from "@veilpay/sdk";

process.loadEnvFile?.(new URL("../../.env", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const secret = process.env.OPERATOR_SECRET;
const [arg, amount = "1"] = process.argv.slice(2);
const recipient = arg || process.env.CONTRACTOR_1;
if (!secret || !recipient) {
  console.error("Set OPERATOR_SECRET (and CONTRACTOR_1 or pass a recipient) in .env first.");
  process.exit(1);
}

const network = { ...TESTNET, contractId: process.env.VEILPAY_CONTRACT_ID || TESTNET.contractId };
const client = new VeilPayClient(network);
const operator = keypairSigner(secret);

// 1. Check before paying. The contract would refuse anyway, but agents should not guess.
const check = await client.checkSpendPolicy(operator.publicKey, [{ recipient, amount: toStroops(amount) }]);
console.log("preflight:", check);

// 2. Pay. The SDK seals each receipt to the auditor key stored in the contract.
try {
  const res = await client.createBatchPayout(operator, [
    { recipient, amount: toStroops(amount), role: "Contractor", invoiceId: `EX-${Date.now()}` },
  ]);
  console.log("paid:", `${network.explorerUrl}/tx/${res.hash}`);
} catch (e) {
  const err = VeilPayError.from(e);
  if (!err) throw e;
  // 3. A refusal is an answer, not a crash: tell the human what to do.
  console.log(`refused: ${err.name} (#${err.code})\nwhat to do: ${err.hint}\nretry later: ${err.retryable}`);
}
