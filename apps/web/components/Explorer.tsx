"use client";
import { short, when } from "@/lib/format";
import type { AppState } from "@/lib/types";
import { Card, EncryptedBadge } from "./ui";

export function Explorer({ state }: { state: AppState }) {
  const { records, explorerUrl } = state;
  return (
    <Card title={`Public ledger · ${records.length} payouts`}>
      <div className="mb-4 rounded-lg border border-mask/30 bg-mask/5 p-3 text-xs leading-relaxed text-amber-100/90">
        <strong className="text-mask">What the public sees.</strong> VeilPay stores only a hash commitment and an
        auditor-encrypted receipt for each payout, never the role, invoice or amount. Honest caveat for this version:
        settlement uses the public XLM asset contract, so the transfer itself still shows the amount on a block explorer.
        Confidential-token settlement is the next milestone.
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="text-xs text-gray-500 uppercase">
            <tr className="border-b border-line">
              <th className="py-2 pr-3">#</th><th className="pr-3">When</th><th className="pr-3">Recipient</th>
              <th className="pr-3">Amount</th><th className="pr-3">Ledger</th>
            </tr>
          </thead>
          <tbody>
            {records.map((r) => (
              <tr key={r.id} className="border-b border-line/60">
                <td className="py-3 pr-3 font-mono text-gray-500">{r.id}</td>
                <td className="pr-3 text-gray-400">{when(r.timestamp)}</td>
                <td className="pr-3"><a className="font-mono text-gray-200 hover:underline" href={`${explorerUrl}/account/${r.recipient}`} target="_blank" rel="noreferrer">{short(r.recipient, 5)}</a></td>
                <td className="pr-3"><EncryptedBadge commitment={r.commitment} /></td>
                <td className="pr-3"><a className="font-mono text-gray-400 hover:text-ok" href={`${explorerUrl}/ledger/${r.ledger}`} target="_blank" rel="noreferrer">{r.ledger} ↗</a></td>
              </tr>
            ))}
            {records.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-gray-500">No payouts yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
