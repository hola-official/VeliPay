#!/usr/bin/env node
// VeilPay MCP server (stdio). Lets an AI agent pay contractors within the
// on-chain spend policy. TESTNET ONLY. Never write to stdout except via MCP.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { checkBudget, listAuditReceipts, payContractor } from "./agent.js";

const server = new McpServer({ name: "veilpay", version: "0.1.0" });
const reply = (v: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x), 2) }],
});
const fail = (e: unknown) => ({ ...reply({ error: (e as Error).message }), isError: true });

server.registerTool(
  "check_budget",
  {
    description: "How much XLM this agent may still spend in the rolling 24h window, its per-transaction cap and allowed recipients.",
    inputSchema: {},
  },
  async () => {
    try {
      return reply(await checkBudget());
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  "pay_contractor",
  {
    description:
      "Pay a contractor in XLM on Stellar Testnet. The receipt is encrypted to the auditor. The VeilPay contract rejects payments over the agent's caps, to non-allowlisted recipients, or after revocation; a rejection comes back as status rejected_by_contract.",
    inputSchema: {
      recipient: z.string().describe("contractor-1, contractor-2, or a Stellar G... address"),
      amount_xlm: z.string().regex(/^\d+(\.\d{1,7})?$/).describe("Amount in XLM, e.g. \"5\" or \"2.5\""),
      role: z.string().max(64).optional(),
      invoice_id: z.string().max(64).optional(),
    },
  },
  async (a) => {
    try {
      return reply(await payContractor({ recipient: a.recipient, amountXlm: a.amount_xlm, role: a.role, invoiceId: a.invoice_id }));
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  "list_audit_receipts",
  {
    description: "Newest VeilPay audit records. Decrypted and checked against their on-chain commitments when AUDITOR_VIEW_KEY is configured.",
    inputSchema: { limit: z.number().int().min(1).max(50).default(10) },
  },
  async ({ limit }) => {
    try {
      return reply(await listAuditReceipts(limit));
    } catch (e) {
      return fail(e);
    }
  },
);

await server.connect(new StdioServerTransport());
console.error("veilpay MCP server running on stdio (Stellar Testnet)");
