"use client";
import { useState } from "react";
import { fmtXlm, short } from "@/lib/format";
import type { AppState, Wallet } from "@/lib/types";
import { runAction } from "@/lib/wallet";
import { Button, Card, Field, inputCls, NoticeBar, type Notice } from "./ui";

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

export function Employer({ state, wallet, refresh }: { state: AppState; wallet: Wallet; refresh: () => void }) {
  const { operator, explorerUrl } = state;
  const policy = operator.policy;
  const [deposit, setDeposit] = useState("10");
  const [maxTx, setMaxTx] = useState(policy?.maxPerTxXlm ?? "50");
  const [cap, setCap] = useState(policy?.dailyCapXlm ?? "60");
  const [rows, setRows] = useState<Row[]>([newRow(state.contractors[0]?.name)]);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  const isAdmin = wallet.mode === "demo" || wallet.address === state.config.admin;
  const isOperator = wallet.mode === "demo" || wallet.address === operator.address;
  const total = rows.reduce((n, r) => n + (Number(r.amountXlm) || 0), 0);
  const remaining = Number(operator.remainingXlm);
  const preflight =
    !policy ? "No spend policy for this operator."
    : !policy.active ? "Operator is revoked. The contract will reject payouts."
    : total > Number(policy.maxPerTxXlm) ? `Batch ${total} XLM is over the per-tx cap of ${policy.maxPerTxXlm} XLM. The contract will reject it.`
    : total > remaining ? `Batch ${total} XLM is over the ${operator.remainingXlm} XLM left in this 24h window. The contract will reject it.`
    : null;

  async function act(key: string, body: Record<string, unknown>, okText: string) {
    setBusy(key);
    setNotice(null);
    try {
      const { hash } = await runAction(wallet, body);
      setNotice({ kind: "ok", text: okText, hash });
      refresh();
    } catch (e) {
      setNotice({ kind: "error", text: `Rejected: ${(e as Error).message}` });
    } finally {
      setBusy(null);
    }
  }

  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Treasury">
        <p className="font-mono text-3xl font-bold text-white">{fmtXlm(state.treasuryXlm)} <span className="text-base text-gray-400">XLM</span></p>
        <p className="mt-1 text-xs text-gray-500">Held by the VeilPay contract on Testnet.</p>
        <div className="mt-4 flex items-end gap-2">
          <Field label="Deposit (XLM)">
            <input className={inputCls} value={deposit} onChange={(e) => setDeposit(e.target.value)} inputMode="decimal" />
          </Field>
          <Button busy={busy === "deposit"} onClick={() => act("deposit", { action: "deposit", amountXlm: deposit }, `Deposited ${deposit} XLM.`)}>
            Fund
          </Button>
        </div>
      </Card>

      <Card
        title="Agent spend policy"
        right={
          policy && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${policy.active ? "bg-ok/15 text-ok" : "bg-red-500/15 text-bad"}`}>
              {policy.active ? "ACTIVE" : "REVOKED"}
            </span>
          )
        }
      >
        <p className="text-xs text-gray-400">
          Operator <a className="font-mono text-gray-200 hover:underline" href={`${explorerUrl}/account/${operator.address}`} target="_blank" rel="noreferrer">{short(operator.address, 6)}</a>
        </p>
        <p className="mt-2 font-mono text-sm">
          <span className="text-ok">{fmtXlm(operator.remainingXlm)}</span> XLM left in rolling 24h
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Field label="Max per tx (XLM)"><input className={inputCls} value={maxTx} onChange={(e) => setMaxTx(e.target.value)} /></Field>
          <Field label="Daily cap (XLM)"><input className={inputCls} value={cap} onChange={(e) => setCap(e.target.value)} /></Field>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            disabled={!isAdmin}
            busy={busy === "policy"}
            onClick={() => act("policy", { action: "policy", maxPerTxXlm: maxTx, dailyCapXlm: cap }, policy?.active ? "Policy updated." : "Operator reinstated.")}
          >
            {policy?.active ? "Save limits" : "Reinstate"}
          </Button>
          {policy?.active && (
            <Button variant="danger" disabled={!isAdmin} busy={busy === "revoke"} onClick={() => act("revoke", { action: "revoke" }, "Operator revoked. Payouts are now blocked on-chain.")}>
              Emergency revoke
            </Button>
          )}
        </div>
        {!isAdmin && <p className="mt-2 text-xs text-gray-500">Only the contract admin can change limits. Use the demo wallet to try it.</p>}
        <p className="mt-3 text-xs text-gray-500">Allowlisted recipients: {policy?.allowed.length ? policy.allowed.map((a) => short(a)).join(", ") : "any"}</p>
      </Card>

      <div className="lg:col-span-2">
      <Card title="Confidential batch payout" right={<label className="cursor-pointer text-xs text-ok hover:underline">Upload CSV<input type="file" accept=".csv,text/csv" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setRows(parseCsv(await f.text())); e.target.value = ""; }} /></label>}>
        <div className="space-y-3">
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-2 gap-2 rounded-lg border border-line p-2 sm:grid-cols-[2fr_1fr_1.5fr_1.5fr]">
              <select className={inputCls} value={r.recipient} onChange={(e) => setRow(i, { recipient: e.target.value })} aria-label="Recipient">
                {state.contractors.map((c) => <option key={c.name} value={c.name}>{c.name} ({short(c.address)})</option>)}
                {!state.contractors.some((c) => c.name === r.recipient) && r.recipient && <option value={r.recipient}>{short(r.recipient)}</option>}
              </select>
              <input className={inputCls} placeholder="XLM" value={r.amountXlm} onChange={(e) => setRow(i, { amountXlm: e.target.value })} aria-label="Amount in XLM" inputMode="decimal" />
              <input className={inputCls} placeholder="Role" value={r.role} onChange={(e) => setRow(i, { role: e.target.value })} aria-label="Role" />
              <div className="flex gap-1">
                <input className={inputCls} placeholder="Invoice" value={r.invoiceId} onChange={(e) => setRow(i, { invoiceId: e.target.value })} aria-label="Invoice id" />
                {rows.length > 1 && <button className="px-1 text-gray-500 hover:text-bad" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove row">×</button>}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between">
          <button className="text-xs text-gray-400 hover:text-white" onClick={() => setRows([...rows, newRow(state.contractors[rows.length % Math.max(1, state.contractors.length)]?.name)])}>+ Add contractor</button>
          <span className="font-mono text-sm text-gray-300">Total {total.toLocaleString("en-US")} XLM</span>
        </div>
        {preflight && <p className="mt-2 text-xs text-mask">⚠ {preflight}</p>}
        <div className="mt-3">
          <Button
            disabled={!isOperator || rows.some((r) => !r.recipient || !(Number(r.amountXlm) > 0))}
            busy={busy === "payout"}
            onClick={() => act("payout", { action: "payout", payouts: rows }, `Paid ${rows.length} contractor${rows.length > 1 ? "s" : ""}. Receipts encrypted to the auditor.`)}
          >
            Execute payout on Testnet
          </Button>
        </div>
        {!isOperator && <p className="mt-2 text-xs text-gray-500">Your wallet is not an authorized operator, so the contract will reject payouts from it.</p>}
        <p className="mt-2 text-xs text-gray-500">The contract re-checks every limit on-chain; the warning above is only a preview.</p>
      </Card>
      </div>

      <div className="lg:col-span-2"><NoticeBar notice={notice} explorer={explorerUrl} /></div>
    </div>
  );
}
