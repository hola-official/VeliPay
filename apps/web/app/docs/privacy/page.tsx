import type { Metadata } from "next";
import { DocHeader, DocNav, H2, P } from "@/components/docs";

export const metadata: Metadata = {
  title: "What is public · VeilPay docs",
  description: "Line by line: what VeilPay keeps private, what it makes verifiable, and what is on the public ledger for anyone to read.",
};

const rows: [string, string, "private" | "verifiable" | "public"][] = [
  ["Role, invoice and payee name", "Encrypted to the auditor's key in every receipt", "private"],
  ["Who a sealed batch pays, and how much each", "Hidden behind a Pedersen commitment until that link is claimed", "private"],
  ["A milestone's deliverable", "Sealed in the receipt like any other payout detail", "private"],
  ["Receipt integrity", "sha256 commitments stored on-chain", "verifiable"],
  ["A sealed batch adds up", "The contract checks the hidden amounts sum to the public total, without seeing them", "verifiable"],
  ["Solvency of claim links", "The contract never reserves more than the treasury holds", "verifiable"],
  ["Spending limits and batch totals", "Stored and enforced by the contract", "public"],
  ["Named payouts: recipient and amount", "Part of the token transfer", "public"],
  ["Claimed slot: amount and receiving address", "Part of the claim's token transfer; the slot's batch is visible too", "public"],
  ["Milestone amount", "An argument to create_milestone, and a transfer at settlement", "public"],
  ["A cross-currency payout's rate", "A trade on a public DEX", "public"],
  ["Treasury balance", "An ordinary token balance on the contract address", "public"],
];

const tone = { private: "text-ok", verifiable: "text-fg", public: "text-mute" } as const;
const label = { private: "Private", verifiable: "Verifiable", public: "Public" } as const;

export default function Privacy() {
  return (
    <>
      <DocHeader
        title="What is public"
        lead="A privacy claim is only worth what its smallest print says. This is the smallest print: everything VeilPay hides, everything it lets you check, and everything it leaves on the ledger for anyone to read."
      />

      <H2>The honest summary</H2>
      <P>
        VeilPay settles in public XLM today. That hides receipts and, for sealed batches, who is paid until they claim.
        It does not hide amounts once money moves. Hidden-amount settlement through OpenZeppelin&apos;s confidential
        token is the next milestone, and until it ships the table below is the whole truth.
      </P>
      <P>
        Two claims we will not make, because they are not true: the treasury balance is not hidden — it is an ordinary
        token balance on a public address — and a named payout&apos;s amount is not hidden either. If you only need one
        sentence: <em>the ledger shows that you paid, and how much in total; the sealed receipt shows whom and what for,
        and only your auditor can open it.</em>
      </P>

      <H2>Line by line</H2>
      <dl className="mt-5 divide-y divide-hair rounded-[var(--radius-sheet)] border border-line">
        {rows.map(([what, how, t]) => (
          <div key={what} className="grid gap-1 px-4 py-3.5 sm:grid-cols-[1fr_1.3fr_5.5rem] sm:gap-4">
            <dt className="text-[15px] text-fg">{what}</dt>
            <dd className="text-sm text-mute">{how}</dd>
            <dd className={`text-sm font-medium sm:text-right ${tone[t]}`}>{label[t]}</dd>
          </div>
        ))}
      </dl>

      <DocNav slug="privacy" />
    </>
  );
}
