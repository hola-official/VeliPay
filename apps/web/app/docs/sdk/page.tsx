import type { Metadata } from "next";
import { C, Code, DocHeader, DocNav, H2, P } from "@/components/docs";

export const metadata: Metadata = {
  title: "SDK and agents · VeilPay docs",
  description: "The TypeScript client for VeilPay, and the MCP server that lets an AI agent pay within on-chain limits.",
};

export default function Sdk() {
  return (
    <>
      <DocHeader
        title="SDK and agents"
        lead="One TypeScript client for the browser, Node and the MCP server. It reads the contract spec off the chain, so a redeploy needs no generated bindings."
      />

      <H2>The client</H2>
      <P>
        <C>@veilpay/sdk</C> talks to whatever is deployed. The receipt and claim modules use only <C>@noble/*</C>, so
        they run in a browser without a bundler shim — which is what lets the auditor decrypt locally and the employer
        seal a batch client-side.
      </P>
      <Code label="Pay named recipients">{`import { VeilPayClient, keypairSigner, toStroops } from "@veilpay/sdk";

const client = new VeilPayClient();                 // Testnet defaults
const operator = keypairSigner(process.env.OPERATOR_SECRET!);

await client.createBatchPayout(operator, [
  { recipient: "G…", amount: toStroops("25"), role: "Engineer", invoiceId: "INV-001" },
]);`}</Code>
      <Code label="Sealed batch, claim links, gasless claim">{`import { encodeClaimLink } from "@veilpay/sdk/claim";

const { claims } = await client.createSealedBatch(operator, [
  { amount: toStroops("4"), payee: "Ada", role: "Engineer", invoiceId: "INV-7" },
]);
const link = encodeClaimLink("https://veilpay.example", claims[0].slotId, claims[0].secret);

// Later, whoever holds the link (here a Node script) claims to any address:
await client.claimWithSecret(sponsor, claims[0].slotId, "G…", claims[0].secret);`}</Code>
      <Code label="Pay in another currency">{`import { SOROSWAP_TESTNET } from "@veilpay/sdk";

const { router, tokens } = SOROSWAP_TESTNET;
await client.executeFxPayout(operator, {
  router,
  path: [(await client.getConfig()).token, tokens.USDC],
  payouts: [{ recipient: "G…", amount: 10_000_000n, role: "Engineer", invoiceId: "INV-9" }],
  slippageBps: 100,            // how far over the live quote the treasury may go
});`}</Code>
      <Code label="Audit">{`import { decryptAuditLedger, openSealedSlot } from "@veilpay/sdk";

const named = decryptAuditLedger(viewKey, await client.fetchPublicLedger());
const slots = await client.getBatchSlots(0);
const sealed = slots.map((s) => openSealedSlot(viewKey, s));  // throws if a commitment does not match`}</Code>
      <P>
        Every contract refusal is a <C>VeilPayError</C> with <C>code</C>, <C>name</C>, a <C>hint</C> and{" "}
        <C>retryable</C>.
      </P>

      <H2>AI agents, over MCP</H2>
      <P>
        The MCP server gives an agent a small set of tools: <C>check_budget</C>, <C>pay_contractor</C>,{" "}
        <C>list_audit_receipts</C>, <C>commit_milestone</C>, <C>prove_milestone</C>, <C>list_milestones</C>,{" "}
        <C>list_fx_venues</C> and <C>pay_in_currency</C>. The agent signs as the operator, so the contract&apos;s limits
        bind it no matter what the model decides — the interesting property being that a jailbroken agent still cannot
        exceed its daily cap.
      </P>
      <Code label="claude_desktop_config.json">{`{
  "mcpServers": {
    "veilpay": { "command": "node", "args": ["packages/mcp-server/dist/mcp.js"] }
  }
}`}</Code>
      <P>
        The drop-in guide an agent should read first is at{" "}
        <a href="/skill.md" className="text-fg underline underline-offset-4">/skill.md</a>, and{" "}
        <a href="/llms.txt" className="text-fg underline underline-offset-4">/llms.txt</a> indexes the project for
        crawlers. There is a command-line equivalent too: <C>veilpay budget | pay | receipts | milestones | venues | pay-in</C>.
      </P>

      <DocNav slug="sdk" />
    </>
  );
}
