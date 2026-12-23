import Link from "next/link";
import { TESTNET } from "@veilpay/sdk/config";
import { Mark, Wordmark } from "@/components/brand";
import { Release } from "@/components/landing/Release";
import { LiveLedger } from "@/components/landing/LiveLedger";

const contractId = process.env.VEILPAY_CONTRACT_ID || TESTNET.contractId;
const explorer = TESTNET.explorerUrl;

const steps = [
  {
    title: "Check the policy",
    body: "The contract compares the whole batch with the operator's per-payout limit, rolling 24-hour budget and recipient list. Anything over is rejected on-chain, before money moves.",
  },
  {
    title: "Settle",
    body: "XLM moves from the contract treasury to each recipient in the same transaction.",
  },
  {
    title: "Seal the receipt",
    body: "Role, invoice and amount are encrypted to the auditor's key. The chain stores the sealed receipt and a sha256 commitment to it.",
  },
  {
    title: "Audit",
    body: "The auditor opens receipts in the browser, each one is checked against its commitment, and the books export as CSV.",
  },
];

const privacy: [string, string, "private" | "public" | "verifiable"][] = [
  ["Role, invoice and memo", "Encrypted to the auditor's key", "private"],
  ["Receipt integrity", "sha256 commitment stored on-chain", "verifiable"],
  ["Spending limits", "Stored and enforced by the contract", "public"],
  ["Recipient address", "Part of every Stellar transfer", "public"],
  ["Who a sealed batch pays, and how much each", "Hidden until each person claims their link", "private"],
  ["Amount", "Visible in the XLM transfer once money moves. Confidential-token settlement is next.", "public"],
];

const tone = { private: "text-ok", verifiable: "text-fg", public: "text-mute" } as const;
const toneLabel = { private: "Private", verifiable: "Verifiable", public: "Public" } as const;

const mcpConfig = `{
  "mcpServers": {
    "veilpay": {
      "command": "node",
      "args": ["packages/mcp-server/dist/mcp.js"]
    }
  }
}`;

export default function Landing() {
  return (
    <div className="overflow-x-clip">
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-5 sm:px-6">
        <Wordmark />
        <nav className="flex items-center gap-1 text-sm text-mute sm:gap-2">
          <a href="#how" className="hidden rounded-md px-3 py-2 hover:text-fg sm:block">How it works</a>
          <a href="#agents" className="hidden rounded-md px-3 py-2 hover:text-fg sm:block">For agents</a>
          <a href="#privacy" className="hidden rounded-md px-3 py-2 hover:text-fg md:block">What&apos;s private</a>
          <Link href="/docs" className="rounded-md px-3 py-2 hover:text-fg">Docs</Link>
          <Link href="/console" className="ml-1 inline-flex h-9 items-center rounded-lg bg-fg px-3.5 font-semibold text-bg hover:bg-white">
            Open the console
          </Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl gap-12 px-4 pt-10 pb-20 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:gap-16 lg:pt-20 lg:pb-28">
          <div className="max-w-xl">
            <h1 className="t-display text-balance text-fg">
              Run payroll on a public ledger without publishing what anyone earns.
            </h1>
            <p className="mt-6 max-w-[34rem] text-[17px] leading-relaxed text-mute">
              Stellar settles in seconds and shows everybody everything, which is why payroll has stayed off it. VeilPay
              pays your people and your agents on Stellar under a budget the contract enforces, and leaves every amount
              struck out to the public and legible to one auditor holding one key.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/console" className="inline-flex h-11 items-center rounded-lg bg-fg px-5 text-[15px] font-semibold text-bg hover:bg-white">
                Open the console
              </Link>
              <a href="/skill.md" className="inline-flex h-11 items-center rounded-lg border border-line px-5 text-[15px] font-semibold text-fg hover:border-mute">
                Read the agent guide
              </a>
            </div>
            <p className="mt-6 text-sm text-dim">Runs on Stellar Testnet with a pre-funded demo wallet. No sign-up, no real funds.</p>
          </div>
          <Release />
        </section>

        <section className="border-t border-line bg-raised/60">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
            <div className="mb-8 max-w-2xl">
              <h2 className="t-section text-fg">And none of that was a mock-up.</h2>
              <p className="mt-4 t-body measure text-mute">
                Below are the receipts this deployment has actually written to Stellar Testnet, read live. Masked is
                what any explorer sees. Open one with the auditor key and the figure appears, checked against the
                commitment the chain has held since the payout.
              </p>
            </div>
            <LiveLedger />
          </div>
        </section>

        <section id="how" className="border-t border-line bg-raised/60">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <h2 className="max-w-2xl text-3xl font-semibold tracking-[-0.025em] text-fg sm:text-[2.4rem] sm:leading-[1.1]">
              One transaction, four things happen.
            </h2>
            <ol className="mt-12 grid gap-px overflow-hidden rounded-[var(--radius-sheet)] border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
              {steps.map((s, i) => (
                <li key={s.title} className="bg-bg p-6">
                  <span className="font-mono text-sm text-dim">{i + 1}</span>
                  <h3 className="mt-6 text-lg font-semibold text-fg">{s.title}</h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-mute">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="agents" className="mx-auto grid max-w-6xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-2 lg:gap-16">
          <div className="max-w-lg">
            <h2 className="text-3xl font-semibold tracking-[-0.025em] text-fg sm:text-[2.4rem] sm:leading-[1.1]">
              Give an agent a budget, not your treasury key.
            </h2>
            <p className="mt-5 text-[17px] leading-relaxed text-mute">
              The VeilPay MCP server lets Claude, or any MCP client, pay contractors from a shared treasury. The agent
              signs as an operator whose limits live in the contract, so a confused or compromised agent hits the same
              wall a script would.
            </p>
            <dl className="mt-8 divide-y divide-line border-y border-line">
              {[
                ["check_budget", "What's left in the rolling 24 hours, the per-payout limit and the allowlist."],
                ["pay_contractor", "Pays and seals the receipt, or returns the contract's reason for refusing."],
                ["list_audit_receipts", "Opens receipts with the auditor key, for reconciliation."],
              ].map(([k, v]) => (
                <div key={k} className="grid gap-1 py-4 sm:grid-cols-[11rem_1fr] sm:gap-4">
                  <dt className="font-mono text-sm text-fg">{k}</dt>
                  <dd className="text-[15px] text-mute">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <figure className="overflow-hidden rounded-[var(--radius-sheet)] border border-line bg-card">
              <figcaption className="border-b border-line px-4 py-2.5 text-[13px] text-mute">claude_desktop_config.json</figcaption>
              <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-relaxed text-fg">{mcpConfig}</pre>
            </figure>
            <figure className="overflow-hidden rounded-[var(--radius-sheet)] border border-line bg-card">
              <figcaption className="border-b border-line px-4 py-2.5 text-[13px] text-mute">Example run of npm run demo:agent</figcaption>
              <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-relaxed text-mute">
                <span className="text-fg">budget</span>{"   20.00 XLM left today, 50.00 per payout\n"}
                <span className="text-fg">pay</span>{"      5 XLM to contractor-1  "}<span className="text-ok">paid</span>{"\n"}
                <span className="text-fg">pay</span>{"      51 XLM to contractor-2  "}<span className="text-bad">refused by contract</span>{"\n"}
                {"         ExceedsMaxPerTx (#7): over the 50 XLM per-payout limit"}
              </pre>
            </figure>
          </div>
        </section>

        <section id="privacy" className="border-t border-line bg-raised/60">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
              <div className="max-w-md">
                <h2 className="text-3xl font-semibold tracking-[-0.025em] text-fg sm:text-[2.4rem] sm:leading-[1.1]">
                  What stays private, and what doesn&apos;t yet.
                </h2>
                <p className="mt-5 text-[17px] leading-relaxed text-mute">
                  Payroll tools that overclaim privacy get people hurt. Here is exactly what a stranger reading Stellar can
                  and cannot learn from a VeilPay payout today.
                </p>
              </div>
              <dl className="divide-y divide-line overflow-hidden rounded-[var(--radius-sheet)] border border-line bg-bg text-[15px]" aria-label="What the public can see for each payout">
                {privacy.map(([what, how, t]) => (
                  <div key={what} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 px-5 py-4 sm:grid-cols-[38%_1fr_auto]">
                    <dt className="font-medium text-fg">{what}</dt>
                    <dd className={`text-sm font-medium whitespace-nowrap sm:order-last ${tone[t]}`}>{toneLabel[t]}</dd>
                    <dd className="col-span-2 text-mute sm:col-span-1">{how}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-20 text-center sm:px-6">
          <Mark className="mx-auto size-10" />
          <h2 className="mx-auto mt-6 max-w-xl text-3xl font-semibold tracking-[-0.025em] text-fg sm:text-[2.4rem] sm:leading-[1.1]">
            Run a payout on Testnet in under a minute.
          </h2>
          <p className="mx-auto mt-4 max-w-md text-[17px] text-mute">The demo wallet is already funded and authorized. Try going over the limit too.</p>
          <Link href="/console" className="mt-8 inline-flex h-11 items-center rounded-lg bg-fg px-5 text-[15px] font-semibold text-bg hover:bg-white">
            Open the console
          </Link>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-sm text-dim sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>VeilPay, built for Stellar Hacks: Full Orbit. Testnet only. <Link href="/docs" className="ml-2 hover:text-fg">Docs</Link></p>
          <a href={`${explorer}/contract/${contractId}`} target="_blank" rel="noreferrer" className="font-mono text-xs hover:text-fg">
            {contractId.slice(0, 8)}…{contractId.slice(-8)}
          </a>
        </div>
      </footer>
    </div>
  );
}
