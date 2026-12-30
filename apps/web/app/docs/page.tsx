import type { Metadata } from "next";
import Link from "next/link";
import { C, CHAPTERS, Code, DocHeader, DocNav, H2, hrefFor, P } from "@/components/docs";

export const metadata: Metadata = {
  title: "Docs · VeilPay",
  description:
    "How VeilPay works: spend policies, sealed receipts, sealed batches with claim links, pay-on-proof milestones, cross-currency payouts, the contract API, the SDK and the MCP server.",
};

export default function DocsIndex() {
  return (
    <>
      <DocHeader
        title="How VeilPay works"
        lead="A Soroban contract, a TypeScript SDK, a web console and an MCP server. An admin funds a treasury and gives operators — people or AI agents — a budget the contract enforces. Every payout writes a receipt sealed to the auditor's key."
      />

      <H2>The shape of it</H2>
      <P>
        Payroll on a public ledger has an obvious problem: everyone can read everyone&apos;s salary. The usual answer is
        to keep payroll off-chain entirely, which gives up the thing the ledger was for. VeilPay keeps settlement public
        and moves the <em>meaning</em> behind a seal: the chain records a commitment and a ciphertext, and one
        key-holder — your auditor — can open it, check it against the commitment, and export the books.
      </P>
      <P>
        Around that sit three guarantees the contract enforces rather than promises. An operator cannot spend past its
        limits, whatever its software decides. A sealed batch cannot reserve less than it owes. And money committed to a
        deliverable cannot be redirected, even by whoever proves the work was done.
      </P>

      <H2>Try it without installing anything</H2>
      <P>
        The <Link href="/console" className="text-fg underline underline-offset-4">console</Link> signs with a
        pre-funded Testnet demo wallet. Make a sealed batch under Payouts, open one of the claim links it gives you, and
        claim it to a passkey wallet — no account, no funds, no extension.
      </P>
      <Code label="Or run it locally (Node 22 recommended)">{`git clone https://github.com/hola-official/VeliPay.git veilpay && cd veilpay
cp .env.example .env          # fill in Testnet keys, see the comments
npm install && npm run dev    # http://localhost:3000

npm test                      # SDK unit tests
npm run demo:agent            # agent payout, then an on-chain cap rejection
npm run demo:sealed           # sealed batch, sponsored account, gasless claim
npm run demo:milestone        # a forged proof refused, a real one paid
npm run demo:fx               # buy a currency and pay in it, in one transaction
cd contracts && cargo test    # 89 contract tests`}</Code>
      <P>
        There is also a walkthrough of every feature written for someone testing it for the first time, in{" "}
        <C>TESTING.md</C> in the repository.
      </P>

      <H2>The chapters</H2>
      <div className="mt-6 space-y-8">
        {CHAPTERS.map((chapter) => (
          <section key={chapter.group}>
            <h3 className="text-[13px] font-medium text-dim">{chapter.group}</h3>
            <ul className="rows mt-1">
              {chapter.pages
                .filter((p) => p.slug !== "")
                .map((p) => (
                  <li key={p.slug}>
                    <Link href={hrefFor(p.slug)} className="group flex flex-wrap items-baseline gap-x-3 gap-y-1 py-3">
                      <span className="text-[15px] font-medium text-fg group-hover:underline group-hover:underline-offset-4">
                        {p.title}
                      </span>
                      <span className="text-sm text-mute">{p.blurb}</span>
                    </Link>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>

      <DocNav slug="" />
    </>
  );
}
