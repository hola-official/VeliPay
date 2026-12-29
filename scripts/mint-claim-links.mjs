// Mints a real sealed batch on Testnet and prints its claim links, so the demo
// recording can open one. TESTNET ONLY. Each link is a bearer voucher: claiming
// it is irreversible, so these are made fresh for a take and never committed.
import { fileURLToPath } from "node:url";
import { TESTNET, VeilPayClient, keypairSigner, toStroops, fromStroops } from "@veilpay/sdk";
import { encodeClaimLink } from "@veilpay/sdk/claim";

process.loadEnvFile(fileURLToPath(new URL("../.env", import.meta.url)));
const origin = process.argv[2] || "http://localhost:3000";
const network = { ...TESTNET, contractId: process.env.VEILPAY_CONTRACT_ID || TESTNET.contractId };
const client = new VeilPayClient(network);
const operator = keypairSigner(process.env.OPERATOR_SECRET);

const created = await client.createSealedBatch(operator, [
  { amount: toStroops("3"), payee: "Ada Lovelace", role: "Engineer", invoiceId: "INV-204" },
  { amount: toStroops("3"), payee: "Ada Lovelace", role: "Engineer", invoiceId: "INV-206" },
  { amount: toStroops("3"), payee: "Ada Lovelace", role: "Engineer", invoiceId: "INV-207" },
]);
console.log("batch", created.batch.id, "total", fromStroops(created.batch.total), "XLM", created.hash);
for (const c of created.claims) console.log("LINK", encodeClaimLink(origin, c.slotId, c.secret));
