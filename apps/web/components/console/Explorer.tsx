"use client";
import { short, when } from "@/lib/format";
import type { AppState } from "@/lib/types";
import { ExtLink, Panel, Veil } from "../ui";

export function Explorer({ state }: { state: AppState }) {
  const { records, explorerUrl } = state;
  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-mask/30 bg-mask/5 px-5 py-4 text-sm leading-relaxed text-amber-100/90">
        <p className="font-medium text-mask">What a stranger sees</p>
        <p className="mt-1">
          The VeilPay contract stores a commitment and a sealed receipt for each payout, never the role, invoice or amount.
          In this version the payout settles in public XLM, so the transfer amount is still visible on Stellar Expert.
          Confidential-token settlement is the next milestone.
        </p>
      </div>
      <Panel title="Public ledger" description={`${records.length} payouts recorded by the contract`}>
        <div className="-mx-5 -my-5 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-[13px] text-mute">
              <tr className="border-b border-line">
                <th scope="col" className="py-3 pr-3 pl-5 font-medium">Record</th>
                <th scope="col" className="pr-3 font-medium">When</th>
                <th scope="col" className="pr-3 font-medium">Recipient</th>
                <th scope="col" className="pr-3 font-medium">Amount</th>
                <th scope="col" className="pr-5 text-right font-medium">Ledger</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {records.map((r) => (
                <tr key={r.id}>
                  <td className="py-3 pr-3 pl-5 font-mono text-dim">#{r.id}</td>
                  <td className="pr-3 text-mute">{when(r.timestamp)}</td>
                  <td className="pr-3"><ExtLink href={`${explorerUrl}/account/${r.recipient}`} className="font-mono text-fg">{short(r.recipient, 5)}</ExtLink></td>
                  <td className="pr-3"><Veil commitment={r.commitment} /></td>
                  <td className="pr-5 text-right"><ExtLink href={`${explorerUrl}/ledger/${r.ledger}`} className="font-mono text-mute">{r.ledger}</ExtLink></td>
                </tr>
              ))}
              {records.length === 0 && (
                <tr><td colSpan={5} className="py-10 text-center text-mute">No payouts yet. Make one from the Payouts page.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
