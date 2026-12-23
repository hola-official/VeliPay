"use client";
import { useState } from "react";
import { fmtXlm, short } from "@/lib/format";
import type { AppState, Wallet } from "@/lib/types";
import { useAction } from "@/lib/useAction";
import { Odometer, QuotaBar, SettlementBeam } from "../motion";
import { Button, inputCls, NoticeBar, Panel } from "../ui";
import { FxPayouts } from "./FxPayouts";
import { SealedPayouts } from "./SealedPayouts";

type Row = { recipient: string; amountXlm: string; role: string; invoiceId: string };

const newRow = (recipient = ""): Row => ({ recipient, amountXlm: "", role: "Contractor", invoiceId: `INV-${Date.now().toString().slice(-6)}` });

function parseCsv(text: string): Row[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (/recipient/i.test(lines[0] ?? "")) lines.shift();
  return lines.map((l) => {
    const [recipient = "", amountXlm = "", role = "Contractor", invoiceId = ""] = l.split(",").map((c) => c.trim());
    return { recipient, amountXlm, role, invoiceId };
  });
}

export function Payouts(props: { state: AppState; wallet: Wallet; refresh: () => void }) {
  const [mode, setMode] = useState<"named" | "sealed" | "fx">("named");
  return (
    <div className="space-y-5">
      <div className="inline-flex rounded-lg border border-line p-0.5 text-[13px]" role="group" aria-label="Payout type">
        {([["named", "Pay known addresses"], ["sealed", "Sealed, with claim links"], ["fx", "In another currency"]] as const).map(([id, label]) => (
          <button key={id} onClick={() => setMode(id)} aria-pressed={mode === id} className={`rounded-md px-3 py-1.5 font-medium ${mode === id ? "bg-fg text-bg" : "text-mute hover:text-fg"}`}>
            {label}
          </button>
        ))}
      </div>
      {mode === "named" ? <NamedPayouts {...props} /> : mode === "sealed" ? <SealedPayouts {...props} /> : <FxPayouts {...props} />}
    </div>
  );
}

function NamedPayouts({ state, wallet, refresh }: { state: AppState; wallet: Wallet; refresh: () => void }) {
  const { operator, explorerUrl } = state;
  const policy = operator.policy;
  const { busy, notice, setNotice, act } = useAction(wallet, refresh);
  const [rows, setRows] = useState<Row[]>([newRow(state.contractors[0]?.name)]);

  const isOperator = wallet.mode === "demo" || wallet.address === operator.address;
  const total = rows.reduce((n, r) => n + (Number(r.amountXlm) || 0), 0);
  const remaining = Number(operator.remainingXlm);
  const warning =
    !policy ? "This operator has no spending policy, so the contract will refuse the batch."
    : !policy.active ? "The agent is revoked. The contract will refuse the batch until an admin reinstates it."
    : total > Number(policy.maxPerTxXlm) ? `${fmtXlm(String(total))} XLM is over the ${policy.maxPerTxXlm} XLM per-payout limit. The contract will refuse it with error #7.`
    : total > remaining ? `${fmtXlm(String(total))} XLM is more than the ${fmtXlm(operator.remainingXlm)} XLM left in this 24-hour window. The contract will refuse it with error #8.`
    : null;
  const incomplete = rows.some((r) => !r.recipient || !(Number(r.amountXlm) > 0));
  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function submit() {
    const ok = await act("payout", { action: "payout", payouts: rows }, `Paid ${rows.length} ${rows.length > 1 ? "people" : "person"}. Receipts sealed to the auditor.`);
    if (ok) setRows([newRow(state.contractors[0]?.name)]);
  }

  return (
    <div className="space-y-6">
      <Panel
        title="New batch payout"
        description="Up to 20 recipients in one transaction. Role and invoice are sealed; only the auditor can read them."
        right={
          <label className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-line px-3 text-sm font-medium text-fg hover:border-mute focus-within:outline-2 focus-within:outline-fg">
            Import CSV
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) setRows(parseCsv(await f.text()));
                e.target.value = "";
              }}
            />
          </label>
        }
      >
        <div className="hidden grid-cols-[2fr_1fr_1.4fr_1.4fr_2rem] gap-3 px-1 pb-2 text-[13px] text-mute md:grid">
          <span>Recipient</span><span>Amount (XLM)</span><span>Role</span><span>Invoice</span><span />
        </div>
        <ul className="space-y-3 md:space-y-2">
          {rows.map((r, i) => (
            <li key={i} className="grid grid-cols-2 gap-2 rounded-[var(--radius-sheet)] border border-line p-3 md:grid-cols-[2fr_1fr_1.4fr_1.4fr_2rem] md:gap-3 md:border-0 md:p-0">
              <select className={`${inputCls} col-span-2 md:col-span-1`} value={r.recipient} onChange={(e) => setRow(i, { recipient: e.target.value })} aria-label={`Recipient ${i + 1}`}>
                {state.contractors.map((c) => <option key={c.name} value={c.name}>{c.name} ({short(c.address)})</option>)}
                {!state.contractors.some((c) => c.name === r.recipient) && r.recipient && <option value={r.recipient}>{short(r.recipient)}</option>}
              </select>
              <input className={inputCls} placeholder="0.00" value={r.amountXlm} onChange={(e) => setRow(i, { amountXlm: e.target.value })} aria-label={`Amount ${i + 1} in XLM`} inputMode="decimal" />
              <input className={inputCls} placeholder="Role" value={r.role} onChange={(e) => setRow(i, { role: e.target.value })} aria-label={`Role ${i + 1}`} />
              <input className={inputCls} placeholder="Invoice" value={r.invoiceId} onChange={(e) => setRow(i, { invoiceId: e.target.value })} aria-label={`Invoice ${i + 1}`} />
              <button
                className="h-10 rounded-lg text-dim hover:bg-raised hover:text-bad disabled:invisible"
                disabled={rows.length === 1}
                onClick={() => setRows(rows.filter((_, j) => j !== i))}
                aria-label={`Remove recipient ${i + 1}`}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
        <button
          className="mt-3 text-sm font-medium text-mute hover:text-fg disabled:opacity-40"
          disabled={rows.length >= 20}
          onClick={() => setRows([...rows, newRow(state.contractors[rows.length % Math.max(1, state.contractors.length)]?.name)])}
        >
          + Add recipient
        </button>

        <div className="mt-6 flex flex-col gap-4 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[13px] text-mute">Batch total</p>
            <p className="text-2xl font-medium text-fg">
              <Odometer value={total} /> <span className="text-sm text-mute">XLM</span>
            </p>
            <p className="mt-0.5 text-xs text-dim">
              {fmtXlm(operator.remainingXlm)} XLM left today{policy ? `, ${policy.maxPerTxXlm} XLM per payout` : ""}
            </p>
            {policy && (
              <div className="mt-3 max-w-xs">
                <QuotaBar
                  used={Number(policy.dailyCapXlm) - remaining}
                  total={Number(policy.dailyCapXlm)}
                  pending={total}
                  over={Boolean(warning)}
                  label="This agent, rolling 24 hours"
                />
              </div>
            )}
          </div>
          <div>
            <Button disabled={!isOperator || incomplete} busy={busy === "payout"} onClick={submit}>
              Pay {rows.length} {rows.length > 1 ? "people" : "person"} on Testnet
            </Button>
            {busy === "payout" && (
              <div className="mt-3 w-56">
                <SettlementBeam stage={1} />
              </div>
            )}
          </div>
        </div>

        {warning && (
          <p className="mt-4 rounded-lg border border-mask/30 bg-mask/5 px-3 py-2.5 text-sm text-fg">
            {warning} You can still send it to see the rejection.
          </p>
        )}
        {!isOperator && <p className="mt-3 text-sm text-dim">The connected wallet is not this contract's operator, so the contract will refuse its payouts. Switch to the demo wallet to pay.</p>}
      </Panel>
      <NoticeBar notice={notice} explorer={explorerUrl} onClose={() => setNotice(null)} />
      <p className="text-sm text-dim">CSV columns: recipient (contractor name or G-address), amount in XLM, role, invoice.</p>
    </div>
  );
}
