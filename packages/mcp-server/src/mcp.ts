#!/usr/bin/env node
// VeilPay MCP server (stdio). Lets an AI agent pay contractors within the
// on-chain spend policy. TESTNET ONLY. Never write to stdout except via MCP.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { checkBudget, commitMilestone, listAuditReceipts, listMilestones, payContractor, proveMilestone } from "./agent.js";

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

server.registerTool(
  "commit_milestone",
  {
    description:
      "Commit XLM to a deliverable, payable only when its proof arrives. The amount is reserved and charged against this agent's caps immediately, so the contractor can see the money is there; it is released by prove_milestone and can only ever reach the recipient named here. Two kinds of proof: \"attestation\" checks a named attestor's ed25519 signature over the finished artifact (expect = that attestor's 32-byte public key), and \"preimage\" releases on the artifact itself (expect = sha256 of the exact artifact bytes). Prefer attestation: a preimage proves only that the sender knew the artifact, not that any work was delivered.",
    inputSchema: {
      recipient: z.string().describe("contractor-1, contractor-2, or a Stellar G... address"),
      amount_xlm: z.string().regex(/^\d+(\.\d{1,7})?$/).describe("Amount in XLM, e.g. \"5\" or \"2.5\""),
      kind: z.enum(["attestation", "preimage"]).describe("How the milestone is proved"),
      expect: z.string().regex(/^[0-9a-f]{64}$/).describe("Attestor ed25519 public key (attestation) or sha256(artifact) (preimage), 32 bytes hex"),
      deliverable: z.string().max(200).describe("What the money is for. Goes in the receipt encrypted to the auditor, never on the public ledger."),
      role: z.string().max(64).optional(),
    },
  },
  async (a) => {
    try {
      return reply(
        await commitMilestone({ recipient: a.recipient, amountXlm: a.amount_xlm, kind: a.kind, expect: a.expect, deliverable: a.deliverable, role: a.role }),
      );
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  "prove_milestone",
  {
    description:
      "Submit the proof for a milestone; the contract checks it and pays the recipient. For a preimage milestone pass the artifact text it was created with. For an attestation milestone, call this with just the artifact to get back the digest the attestor must sign, then call again with that signature as `attestation`. A wrong artifact comes back as rejected_by_contract #26, the wrong kind of proof as #27, and an already-paid milestone as #25.",
    inputSchema: {
      milestone_id: z.number().int().min(0),
      artifact: z.string().min(1).max(128).describe("What identifies the finished work: a commit id, a receipt id, a delivery hash."),
      attestation: z.string().regex(/^[0-9a-f]{128}$/).optional().describe("The attestor's ed25519 signature over the digest, 64 bytes hex"),
    },
  },
  async (a) => {
    try {
      return reply(await proveMilestone({ milestoneId: a.milestone_id, artifact: a.artifact, attestation: a.attestation }));
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  "list_milestones",
  {
    description: "Milestones this contract holds, newest first: what each is waiting for, and what released the ones already paid.",
    inputSchema: { limit: z.number().int().min(1).max(50).default(10) },
  },
  async ({ limit }) => {
    try {
      return reply(await listMilestones(limit));
    } catch (e) {
      return fail(e);
    }
  },
);

await server.connect(new StdioServerTransport());
console.error("veilpay MCP server running on stdio (Stellar Testnet)");
