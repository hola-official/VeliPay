import type { Metadata } from "next";
import Link from "next/link";
import { ERROR_CODES, ERROR_HINTS, TESTNET } from "@veilpay/sdk";
import { Wordmark } from "@/components/brand";

export const metadata: Metadata = {
  title: "Docs · VeilPay",
  description: "How VeilPay works: spend policies, sealed receipts, sealed batches with claim links, gasless passkey claims, the contract API, the SDK and the MCP server.",
};

const contractId = process.env.VEILPAY_CONTRACT_ID || TESTNET.contractId;
const explorer = TESTNET.explorerUrl;

const toc = [
  ["start", "Quickstart"],
  ["policy", "Spend policies"],
  ["receipts", "Sealed receipts"],
  ["sealed", "Sealed batches"],
  ["solvency", "Proving it adds up"],
  ["claims", "Gasless claims"],
  ["milestones", "Pay on proof"],
  ["fx", "Other currencies"],
  ["api", "Contract API"],
  ["sdk", "TypeScript SDK"],
  ["agents", "AI agents (MCP)"],
  ["errors", "Errors"],
  ["privacy", "What is public"],
  ["deployment", "Deployment"],
] as const;

const api: [string, string, string][] = [
  ["initialize(admin, token, auditor_pubkey)", "admin", "One-time setup: the payout token (XLM SAC) and the auditor's X25519 key."],
  ["set_spend_policy(operator, max_per_tx, daily_cap, allowed_recipients)", "admin", "Lets an operator pay. Re-setting keeps recent spend in the window."],
  ["revoke_operator(operator)", "admin", "Stops an operator immediately. Re-set the policy to reinstate."],
  ["deposit_treasury(from, amount)", "from", "Moves tokens into the contract treasury."],
  ["withdraw_treasury(to, amount)", "admin", "Recovers free funds. Anything already promised — unclaimed slots, unsettled milestones — cannot be withdrawn."],
  ["execute_confidential_payout(operator, batch)", "operator", "Pays up to 20 known addresses and stores a sealed receipt for each."],
  ["create_sealed_batch(operator, total, slots, blinding_sum)", "operator", "Reserves a public total for up to 20 unnamed payees, one claim slot each. Refused unless the slots' hidden amounts sum to the total."],
  ["claim(slot_id, to, amount, blinding, signature)", "anyone", "Pays one slot to `to`. Authorized by the slot's one-time claim key, so a sponsor can submit it."],
  ["close_expired_batch(batch_id)", "admin", "After 30 days, releases a batch's unclaimed funds back to the free treasury."],
  ["create_milestone(operator, recipient, amount, kind, expect, commitment, ciphertext)", "operator", "Commits money to one deliverable. Reserved and charged against the caps at once; pays only against a proof."],
  ["settle_with_attestation(milestone_id, artifact, signature)", "anyone", "Releases a milestone with the named attestor's signature over the artifact. Pays the recipient fixed at creation."],
  ["settle_with_preimage(milestone_id, artifact)", "anyone", "Releases a milestone by presenting the artifact itself."],
  ["close_expired_milestone(milestone_id)", "admin", "After 90 days, returns an unproven milestone's funds to the free treasury."],
  ["set_fx_venue(router, token_out) · remove_fx_venue(router, token_out)", "admin", "Allows, or stops, buying one token at one DEX router. The pair is one decision."],
  ["execute_fx_payout(operator, router, path, amount_in_max, batch, deadline)", "operator", "Buys the payout currency and pays the batch in one transaction. Each amount is in the payout token; the caps bind amount_in_max."],
  ["update_auditor_key(new_pubkey)", "admin", "Rotates the auditor key. Old receipts keep their key version."],
  ["get_config · get_policy · get_remaining_budget", "read", "Contract settings, an operator's limits, and what it can still spend in the rolling 24 hours."],
  ["get_audit_records · get_record_count", "read", "Named payout records, 50 per page."],
  ["get_reserved · get_batch_count · get_sealed_batches · get_sealed_batch · get_batch_slots · get_slot", "read", "Sealed batches, their slots, and everything promised and not yet paid."],
  ["get_claim_digest(slot_id, to)", "read", "The 32 bytes a claim key signs. Clients can also compute it locally."],
  ["get_milestone · get_milestones · get_milestone_count", "read", "Committed milestones, what each awaits, and what released the ones already paid."],
  ["get_attestation_digest(milestone_id, artifact)", "read", "The 32 bytes an attestor signs. Covers this contract and this milestone."],
  ["get_fx_venues · quote_fx_payout(router, path, amount_out)", "read", "Allowed venues, and what the treasury would spend right now to pay an exact sum in another currency."],
  ["commit_amount(amount, blinding) · verify_batch_sum(batch_id)", "read", "The commitment for an (amount, blinding) pair, and a re-run of a batch's solvency check against stored state."],
];

const privacy: [string, string, "private" | "public" | "verifiable"][] = [
  ["Role, invoice and payee name", "Encrypted to the auditor's key in every receipt", "private"],
  ["Who a sealed batch pays, and how much each", "Hidden behind a Pedersen commitment until that link is claimed", "private"],
  ["Receipt integrity", "sha256 commitments stored on-chain", "verifiable"],
  ["A sealed batch adds up", "The contract checks the hidden amounts sum to the public total, without seeing them", "verifiable"],
  ["Solvency of claim links", "The contract never reserves more than the treasury holds", "verifiable"],
  ["Spending limits and batch totals", "Stored and enforced by the contract", "public"],
  ["Named payouts: recipient and amount", "Part of the XLM transfer", "public"],
  ["Claimed slot: amount and receiving address", "Part of the claim's XLM transfer; the slot's batch is visible too", "public"],
  ["Treasury balance", "A public token balance", "public"],
];
const tone = { private: "text-ok", verifiable: "text-fg", public: "text-mute" } as const;
const toneLabel = { private: "Private", verifiable: "Verifiable", public: "Public" } as const;

function Code({ children, label }: { children: string; label?: string }) {
  return (
    <figure className="my-5 overflow-hidden rounded-xl border border-line bg-raised">
      {label && <figcaption className="border-b border-line px-4 py-2 text-xs text-dim">{label}</figcaption>}
      <pre className="overflow-x-auto px-4 py-3.5 font-mono text-[13px] leading-relaxed text-fg"><code>{children}</code></pre>
    </figure>
  );
}

function H2({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="scroll-mt-24 border-t border-line pt-12 text-2xl font-semibold tracking-[-0.02em] text-fg first:border-0 first:pt-0">
      <a href={`#${id}`} className="hover:underline hover:decoration-line hover:underline-offset-4">{children}</a>
    </h2>
  );
}

const P = ({ children }: { children: React.ReactNode }) => <p className="mt-4 leading-relaxed text-mute">{children}</p>;
const C = ({ children }: { children: React.ReactNode }) => <code className="rounded bg-raised px-1.5 py-0.5 font-mono text-[0.86em] text-fg">{children}</code>;

export default function Docs() {
  const errors = Object.entries(ERROR_CODES) as [string, keyof typeof ERROR_HINTS][];
  return (
    <div className="overflow-x-hidden">
      <header className="sticky top-0 z-10 border-b border-line bg-bg/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Wordmark />
            <span className="text-sm text-dim">Docs</span>
          </div>
          <nav className="flex items-center gap-1 text-sm text-mute sm:gap-2">
            <a href="/skill.md" className="hidden rounded-md px-3 py-2 hover:text-fg sm:block">Agent guide</a>
            <Link href="/console" className="inline-flex h-9 items-center rounded-lg bg-fg px-3.5 font-semibold text-bg hover:bg-white">Open the console</Link>
          </nav>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:grid lg:grid-cols-[13rem_1fr] lg:gap-14">
        <aside className="hidden lg:block">
          <nav aria-label="On this page" className="sticky top-24 py-12 text-sm">
            <ul className="space-y-1.5">
              {toc.map(([id, label]) => (
                <li key={id}><a href={`#${id}`} className="text-mute hover:text-fg">{label}</a></li>
              ))}
            </ul>
          </nav>
        </aside>

        <main className="max-w-[44rem] py-12">
          <h1 className="text-4xl font-semibold tracking-[-0.03em] text-fg">VeilPay documentation</h1>
          <p className="mt-4 text-[17px] leading-relaxed text-mute">
            VeilPay is a Soroban contract plus a TypeScript SDK, a web console and an MCP server. An admin funds a treasury and gives
            operators, people or AI agents, a budget the contract enforces. Every payout writes a receipt sealed to the auditor&apos;s key.
            Sealed batches go further: the chain sees one total, and each payee claims their share with a private link.
          </p>

          <div className="mt-12 space-y-0">
            <H2 id="start">Quickstart</H2>
            <P>Try it without installing anything: the <Link href="/console" className="text-fg underline underline-offset-4">console</Link> signs with a pre-funded Testnet demo wallet. Make a sealed batch under Payouts, open one of the claim links, and claim it to a passkey wallet.</P>
            <Code label="Run it locally (Node 22 recommended)">{`git clone <this repo> veilpay && cd veilpay
cp .env.example .env          # fill in Testnet keys, see the comments
npm install && npm run dev    # http://localhost:3000

npm test                      # SDK unit tests
npm run demo:agent            # agent payout, then an on-chain cap rejection
npm run demo:sealed           # sealed batch, sponsored account, gasless claim
cd contracts && cargo test    # 30 contract tests`}</Code>

            <H2 id="policy">Spend policies</H2>
            <P>Each operator has three limits, all checked by the contract before any money moves:</P>
            <ul className="mt-4 list-disc space-y-2 pl-5 leading-relaxed text-mute marker:text-dim">
              <li><span className="text-fg">Per-payout limit</span> applies to the whole batch total, so splitting a payment into many small items cannot get around it.</li>
              <li><span className="text-fg">Rolling 24-hour budget</span> is tracked in hourly buckets. Spend is never more than the cap over any 24-hour span, and budget frees up 24 to 25 hours after it was used.</li>
              <li><span className="text-fg">Recipient allowlist</span> (optional, up to 100 addresses) for named payouts.</li>
            </ul>
            <P>The admin can revoke an operator at any time; the next payout fails with error #6. Sealed batches count against the same per-payout and daily limits.</P>

            <H2 id="receipts">Sealed receipts</H2>
            <P>For each payout the SDK builds a JSON receipt, commits to it with sha256, and encrypts it to the auditor&apos;s X25519 key. The contract stores the commitment and ciphertext with the record. The auditor decrypts in the browser and checks every receipt against its on-chain commitment.</P>
            <Code label="Receipt format v1">{`plaintext  = JSON { recipient, amount, role, invoiceId, timestamp, salt }
commitment = sha256(plaintext)
key        = HKDF-SHA256(X25519(ephemeral, auditor), salt = ephPub || auditorPub,
                         info = "veilpay-receipt-v1")
ciphertext = ephPub(32) || nonce(12) || tag(16) || AES-256-GCM(plaintext)`}</Code>

            <H2 id="sealed">Sealed batches and claim links</H2>
            <P>A sealed batch pays up to 20 people without naming them on-chain. The employer&apos;s browser creates, for each payee, a random blinding factor and a one-time ed25519 claim key, then sends the contract only:</P>
            <ul className="mt-4 list-disc space-y-2 pl-5 leading-relaxed text-mute marker:text-dim">
              <li>the batch <C>total</C>, checked against the operator&apos;s limits;</li>
              <li>per slot, <C>commitment = amount·G + blinding·H</C> on BN254 G1;</li>
              <li>per slot, the claim key&apos;s public half and a receipt sealed to the auditor;</li>
              <li>once per batch, <C>blinding_sum = Σ blinding</C>.</li>
            </ul>
            <P>The total moves into a <C>Reserved</C> counter that the contract never lets exceed the treasury, so every outstanding link is funded. Links expire after 30 days, after which the admin can release what is left.</P>

            <H2 id="solvency">Proving a batch adds up</H2>
            <P>Commitments like these are additively homomorphic, so the contract can check a batch without opening it. It adds the slot commitments and requires the result to equal <C>total·G + blinding_sum·H</C>. Because nobody knows <C>log<sub>G</sub>(H)</C> — <C>H</C> comes out of a hash, not out of <C>G</C> — the only way to satisfy that equation is for the hidden amounts to really sum to the declared total.</P>
            <P>This matters because the alternative is worse than it looks. Without the check an employer could seal slots promising 800 XLM into a batch reserving 500, and nothing would be visibly wrong: early claimants would be paid in full and the shortfall would surface only when a late claimant found the batch empty. No recipient could tell their link was underfunded. Now such a batch is refused outright, and anyone can repeat the check — the Explorer does it in your browser from public data, and <C>verify_batch_sum</C> re-runs it on-chain.</P>
            <P>One gap remains, and it is worth naming: the check constrains the <em>sum</em>, not each part. A malicious employer could commit to an amount outside the sensible range so that the field arithmetic still balances. Such a slot is unclaimable rather than profitable — the amount would not be representable as a payout — so this costs the employer rather than stealing from anyone, but closing it properly needs a per-slot range proof, which is the next piece of work.</P>
            <Code label="Claim link">{`https://<host>/claim#v2.<slotId>.<claimKey>.<amount>.<blinding>`}</Code>
            <P>Everything after <C>#</C> stays in the browser; it is never sent to the server. Treat a link like cash: whoever holds it can claim it. The recipient allowlist does not apply to sealed batches, since recipients are unknown when the batch is created.</P>

            <H2 id="claims">Gasless claims and passkey wallets</H2>
            <P><C>claim</C> needs no account signature. The claimer&apos;s browser signs <C>sha256(domain ‖ contract ‖ slot ‖ to)</C> with the link&apos;s claim key, and the contract verifies it. Because the destination is inside the signature, a relayer cannot redirect the payment. VeilPay&apos;s sponsor account submits the transaction and pays the fee.</P>
            <P>Recipients without a wallet can use a passkey. With the WebAuthn PRF extension the passkey produces a stable secret, which is hashed into a Stellar key. The sponsor creates that account with sponsored reserves, so it starts with 0 XLM and costs the recipient nothing. The same passkey opens the account again on any device it syncs to. Freighter or any existing address also works.</P>

            <H2 id="milestones">Pay on proof</H2>
            <P>A milestone is money committed to one deliverable. <C>create_milestone</C> reserves the amount and charges it against the agent&apos;s caps immediately, so a contractor can see the money is there before starting work — and so no other payout can spend it meanwhile. It leaves the treasury only when a proof arrives.</P>
            <P>The recipient is fixed when the milestone is created, and that single decision is what makes the rest safe: <C>settle_with_attestation</C> and <C>settle_with_preimage</C> need no authorization at all. A proof releases the money, but can never redirect it, so anyone may submit one — including a relayer paying the fee for a contractor with an empty account.</P>
            <P>There are two kinds of proof, chosen per milestone. An <strong>attestation</strong> milestone stores an attestor&apos;s ed25519 public key, and releases on that attestor&apos;s signature over <C>sha256(domain ‖ contract ‖ milestone_id ‖ artifact)</C>. Because the digest names the contract and the milestone, a signature cannot be replayed onto another milestone or another deployment, and because it covers the artifact, a signature for one deliverable cannot release a milestone by presenting a different one. A <strong>preimage</strong> milestone stores <C>sha256(artifact)</C> and releases when the artifact is presented.</P>
            <P>Be clear about what each one proves. An attestation is a named party vouching that the work landed — a CI bot signing a merged commit, an endpoint signing a receipt — and is only ever as good as that party&apos;s own check. A preimage proves that whoever submitted it knew the artifact, which is not the same as the work being done: treat it as a shared secret, and expect anyone who learns it to be able to trigger the payment. Prefer attestation when the distinction matters.</P>
            <P>Settling writes an ordinary audit record, so a milestone payment appears in the same ledger as every other payout and the auditor needs no separate export. The artifact that released it is stored on the milestone, which ties a payment to the work it paid for. If no proof arrives within 90 days, the admin can return the funds to the free treasury with <C>close_expired_milestone</C>; the operator&apos;s spent budget is not refunded, because the money was withheld from other payouts for that whole window.</P>

            <H2 id="fx">Paying in another currency</H2>
            <P>The treasury holds one asset. A contractor who wants another is owed an <em>exact</em> sum of it, so the swap is quoted backwards: name the output, and bound what the treasury may spend to get it. <C>execute_fx_payout</C> buys the payout currency and pays the batch in a single transaction, so nobody is ever half-paid at a stale rate — either every contractor is paid in full, or nothing moves.</P>
            <P>That shape decides who carries exchange-rate risk, and it puts it on the employer. A contractor asked for 1,200 of their own currency and receives 1,200 of it; if the rate moved overnight, the treasury pays more. <C>amount_in_max</C> is the employer&apos;s protection: anything dearer is refused with <C>FxQuoteTooExpensive (#33)</C> rather than quietly overpaid, because the rate is read off the pool again when the transaction lands, not when the form was filled in.</P>
            <P>The spend policy is checked against <C>amount_in_max</C>, not against the payout. That is the only figure denominated in money the employer actually holds — a cap in treasury currency cannot say anything meaningful about a sum in someone else&apos;s. What is charged against the rolling budget afterwards is what the swap really cost, not the bound.</P>
            <P>Venues are allowlisted by the admin as <C>(router, token_out)</C> pairs, and the pair matters as much as the router: a real exchange will sell a worthless token as readily as a good one, so &ldquo;which venue&rdquo; and &ldquo;what may be bought there&rdquo; have to be one decision. Given that pair the route in between cannot hurt the treasury, because the router guarantees the output is exact and the input is at most the bound whatever path it takes. On Testnet the venue is the live <a className="underline decoration-line underline-offset-4 hover:text-fg" href="https://docs.soroswap.finance/" target="_blank" rel="noreferrer noopener">Soroswap</a> router, called directly on-chain — no API key, no off-chain quote service.</P>
            <P>One subtlety worth stating, since it is the part that took the longest to get right: the router pulls the input <em>from VeilPay</em> and sends the output back to it, so VeilPay has to authorize a token transfer that someone else performs on its behalf. The contract grants exactly that, scoped to the one pool, token and amount the swap needs, and nothing more. A venue that tried to move anything else would find itself unauthorized, and one that takes the money without delivering is caught by a balance check before a single contractor is paid.</P>

            <H2 id="api">Contract API</H2>
            <div className="mt-5 overflow-x-auto rounded-xl border border-line">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead className="bg-raised text-[13px] text-mute">
                  <tr><th scope="col" className="px-4 py-2.5 font-medium">Function</th><th scope="col" className="px-4 py-2.5 font-medium">Signed by</th><th scope="col" className="px-4 py-2.5 font-medium">What it does</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {api.map(([fn, who, what]) => (
                    <tr key={fn} className="align-top">
                      <td className="px-4 py-3 font-mono text-[12.5px] text-fg">{fn}</td>
                      <td className="px-4 py-3 whitespace-nowrap text-mute">{who}</td>
                      <td className="px-4 py-3 text-mute">{what}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <H2 id="sdk">TypeScript SDK</H2>
            <P><C>@veilpay/sdk</C> reads the contract spec from the chain, so a redeploy needs no generated bindings. The receipt and claim modules use only <C>@noble/*</C> and run in the browser.</P>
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
            <Code label="Audit">{`import { decryptAuditLedger, openSealedSlot } from "@veilpay/sdk";

const named = decryptAuditLedger(viewKey, await client.fetchPublicLedger());
const slots = await client.getBatchSlots(0);
const sealed = slots.map((s) => openSealedSlot(viewKey, s));  // throws if a commitment does not match`}</Code>
            <P>Every contract refusal is a <C>VeilPayError</C> with <C>code</C>, <C>name</C>, a <C>hint</C> and <C>retryable</C>.</P>

            <H2 id="agents">AI agents (MCP)</H2>
            <P>The MCP server gives an agent three tools: <C>check_budget</C>, <C>pay_contractor</C> and <C>list_audit_receipts</C>. The agent signs as the operator, so the contract&apos;s limits bind it no matter what the model decides. The drop-in guide is at <a href="/skill.md" className="text-fg underline underline-offset-4">/skill.md</a>, and <a href="/llms.txt" className="text-fg underline underline-offset-4">/llms.txt</a> indexes the project for crawlers.</P>
            <Code label="claude_desktop_config.json">{`{
  "mcpServers": {
    "veilpay": { "command": "node", "args": ["packages/mcp-server/dist/mcp.js"] }
  }
}`}</Code>

            <H2 id="errors">Errors</H2>
            <div className="mt-5 overflow-x-auto rounded-xl border border-line">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="bg-raised text-[13px] text-mute">
                  <tr><th scope="col" className="px-4 py-2.5 font-medium">#</th><th scope="col" className="px-4 py-2.5 font-medium">Name</th><th scope="col" className="px-4 py-2.5 font-medium">What to do</th><th scope="col" className="px-4 py-2.5 font-medium">Retry</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {errors.map(([code, name]) => (
                    <tr key={code} className="align-top">
                      <td className="px-4 py-3 font-mono text-dim">{code}</td>
                      <td className="px-4 py-3 font-mono text-[12.5px] text-fg">{name}</td>
                      <td className="px-4 py-3 text-mute">{ERROR_HINTS[name].hint}</td>
                      <td className="px-4 py-3 text-mute">{ERROR_HINTS[name].retryable ? "Later" : "No"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <H2 id="privacy">What is public</H2>
            <P>VeilPay settles in public XLM today. That hides receipts and, for sealed batches, who is paid until they claim. It does not hide amounts once money moves. Hidden-amount settlement through OpenZeppelin&apos;s confidential token is the next milestone.</P>
            <dl className="mt-5 divide-y divide-line rounded-xl border border-line">
              {privacy.map(([what, how, t]) => (
                <div key={what} className="grid gap-1 px-4 py-3.5 sm:grid-cols-[1fr_1.3fr_5.5rem] sm:gap-4">
                  <dt className="text-fg">{what}</dt>
                  <dd className="text-sm text-mute">{how}</dd>
                  <dd className={`text-sm font-medium sm:text-right ${tone[t]}`}>{toneLabel[t]}</dd>
                </div>
              ))}
            </dl>

            <H2 id="deployment">Deployment</H2>
            <dl className="mt-5 space-y-3 text-sm">
              <div><dt className="text-mute">Network</dt><dd className="text-fg">Stellar Testnet</dd></div>
              <div><dt className="text-mute">Contract</dt><dd><a href={`${explorer}/contract/${contractId}`} target="_blank" rel="noreferrer" className="font-mono break-all text-fg underline underline-offset-4">{contractId}</a></dd></div>
              <div><dt className="text-mute">RPC</dt><dd className="font-mono text-fg">{TESTNET.rpcUrl}</dd></div>
            </dl>
            <P>Every transaction from the deploy and demo scripts is listed in <C>DEPLOYMENTS.md</C> in the repository.</P>
          </div>
        </main>
      </div>

      <footer className="border-t border-line">
        <div className="mx-auto max-w-6xl px-4 py-8 text-sm text-dim sm:px-6">VeilPay, built for Stellar Hacks: Full Orbit. Testnet only.</div>
      </footer>
    </div>
  );
}
