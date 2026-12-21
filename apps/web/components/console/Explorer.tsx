"use client";
import { verifyBatchSum } from "@veilpay/sdk/claim";
import { fmtXlm, short, when, xlmFromStroops } from "@/lib/format";
import type { AppState, SealedBatch } from "@/lib/types";
import { ExtLink, Panel, Veil } from "../ui";

/**
 * Re-runs the contract's solvency check here, in the reader's own browser:
 * the slot commitments must add up to `total·G + blinding_sum·H`. Nothing is
 * taken on trust and no amount is revealed.
 */
function balances(b: SealedBatch): boolean {
  try {
    return verifyBatchSum(b.slots.map((s) => s.commitment), BigInt(b.total), b.blinding_sum);
  } catch {
    return false;
  }
}

export function Explorer({ state }: { state: AppState }) {
  const { records, explorerUrl, sealed } = state;
  const treasury = Number(state.treasuryXlm);
  const reserved = Number(state.reservedXlm);
  return (
    <div className="space-y-6">
      <div className="rounded-[var(--radius-sheet)] border border-mask/30 bg-mask/5 px-5 py-4 text-sm leading-relaxed text-amber-100/90">
        <p className="font-medium text-mask">What a stranger sees</p>
        <p className="mt-1">
          The VeilPay contract stores a commitment and a sealed receipt for each payout, never the role, invoice or amount.
          Named payouts settle in public XLM, so their amounts are visible on Stellar Expert. Sealed batches show one total;
          each amount and receiving address appear only when that link is claimed. Confidential-token settlement is the next milestone.
        </p>
      </div>
      <Panel title="Solvency" description="The contract never reserves more than it holds, and a batch is refused unless its hidden amounts sum to the total it reserves — so every unclaimed link is funded.">
        <div className="h-2.5 overflow-hidden rounded-full bg-raised" role="img" aria-label={`${fmtXlm(state.reservedXlm)} of ${fmtXlm(state.treasuryXlm)} XLM reserved`}>
          <div className="h-full rounded-full bg-fg/70" style={{ width: `${treasury ? Math.min(100, (reserved / treasury) * 100) : 0}%` }} />
        </div>
        <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
          <div><dt className="text-[13px] text-mute">Treasury</dt><dd className="tnum font-mono text-fg">{fmtXlm(state.treasuryXlm)} XLM</dd></div>
          <div><dt className="text-[13px] text-mute">Reserved for claims</dt><dd className="tnum font-mono text-fg">{fmtXlm(state.reservedXlm)} XLM</dd></div>
          <div><dt className="text-[13px] text-mute">Free</dt><dd className="tnum font-mono text-fg">{fmtXlm(String(Math.max(0, treasury - reserved)))} XLM</dd></div>
        </dl>
      </Panel>

      <Panel
        title="Sealed batches"
        description="One public total per batch. Who is paid, and how much each, stays sealed until a link is claimed — and the hidden amounts are still proven to add up to the total."
      >
        {sealed.length === 0 ? (
          <p className="py-6 text-center text-mute">No sealed batches yet. Create one from Payouts.</p>
        ) : (
          <ul className="-my-2 divide-y divide-line">
            {sealed.map((b) => (
              <li key={b.id} className="py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm text-fg">
                    <span className="font-mono text-dim">#{b.id}</span> <span className="tnum ml-2 font-mono">{xlmFromStroops(b.total)} XLM</span>
                    <span className="ml-2 text-mute">to {b.slot_count} {b.slot_count > 1 ? "people" : "person"}</span>
                  </p>
                  <p className="text-xs text-dim">
                    {when(b.timestamp)} · {b.claimed_count}/{b.slot_count} claimed · {xlmFromStroops(b.remaining)} XLM unclaimed
                    {b.closed ? " · closed" : ` · expires ${when(b.expires_at)}`}
                  </p>
                </div>
                <p className="mt-1.5 text-xs">
                  {balances(b) ? (
                    <span className="text-emerald-300">
                      Sealed amounts add up to the total — checked in your browser, no amount revealed
                    </span>
                  ) : (
                    <span className="text-mute">Commitment sum could not be checked here</span>
                  )}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {b.slots.map((sl) => (
                    <span key={sl.id} className="inline-flex items-center gap-2">
                      <Veil commitment={sl.commitment} />
                      <span className={`text-xs ${sl.claimed ? "text-fg" : "text-dim"}`}>{sl.claimed ? "claimed" : "open"}</span>
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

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
