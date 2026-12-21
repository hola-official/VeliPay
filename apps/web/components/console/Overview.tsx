"use client";
import { useEffect, useState } from "react";
import { fmtXlm, short, when } from "@/lib/format";
import type { AppState, Wallet } from "@/lib/types";
import { useAction } from "@/lib/useAction";
import { Button, ExtLink, Field, inputCls, NoticeBar, Panel, StatusPill, Veil } from "../ui";

function Figure({ label, value, unit, sub }: { label: string; value: string; unit?: string; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0 px-5 py-5">
      <p className="text-[13px] text-mute">{label}</p>
      <p className="tnum mt-2 truncate font-mono text-[1.7rem] leading-none font-medium tracking-tight text-fg">
        {value}
        {unit && <span className="ml-1.5 text-sm text-mute">{unit}</span>}
      </p>
      {sub && <p className="mt-2 text-xs text-dim">{sub}</p>}
    </div>
  );
}

export function Overview({ state, wallet, refresh, go }: { state: AppState; wallet: Wallet; refresh: () => void; go: (t: "payouts" | "explorer") => void }) {
  const { operator, explorerUrl } = state;
  const policy = operator.policy;
  const { busy, notice, setNotice, act } = useAction(wallet, refresh);
  const [deposit, setDeposit] = useState("10");
  const [maxTx, setMaxTx] = useState(policy?.maxPerTxXlm ?? "50");
  const [cap, setCap] = useState(policy?.dailyCapXlm ?? "60");
  useEffect(() => {
    if (policy) {
      setMaxTx(policy.maxPerTxXlm);
      setCap(policy.dailyCapXlm);
    }
  }, [policy?.maxPerTxXlm, policy?.dailyCapXlm]); // eslint-disable-line react-hooks/exhaustive-deps

  const isAdmin = wallet.mode === "demo" || wallet.address === state.config.admin;
  const capN = Number(policy?.dailyCapXlm ?? 0);
  const left = Number(operator.remainingXlm);
  const spent = Math.max(0, capN - left);
  const pct = capN ? Math.min(100, (spent / capN) * 100) : 0;
  const perTxPct = capN ? Math.min(100, (Number(policy?.maxPerTxXlm ?? 0) / capN) * 100) : 0;

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line lg:grid-cols-4 [&>*]:bg-card">
        <Figure label="Treasury" value={fmtXlm(state.treasuryXlm)} unit="XLM" sub={Number(state.reservedXlm) > 0 ? `${fmtXlm(state.reservedXlm)} reserved for claim links` : "Held by the contract"} />
        <Figure label="Agent can still spend" value={fmtXlm(operator.remainingXlm)} unit="XLM" sub="In the rolling 24 hours" />
        <Figure label="Payouts recorded" value={String(state.records.length + state.sealed.reduce((n, b) => n + b.slot_count, 0))} sub={state.sealed.length ? `Including ${state.sealed.reduce((n, b) => n + b.slot_count, 0)} sealed` : "Each with a sealed receipt"} />
        <div className="min-w-0 px-5 py-5">
          <p className="text-[13px] text-mute">Agent operator</p>
          <div className="mt-2.5">
            {policy ? (
              <StatusPill tone={policy.active ? "live" : "off"} pulse={policy.active}>{policy.active ? "Allowed to pay" : "Revoked"}</StatusPill>
            ) : (
              <StatusPill tone="neutral">No policy</StatusPill>
            )}
          </div>
          <p className="mt-2 truncate text-xs text-dim">
            <ExtLink href={`${explorerUrl}/account/${operator.address}`} className="font-mono">{short(operator.address, 5)}</ExtLink>
          </p>
        </div>
      </section>

      <NoticeBar notice={notice} explorer={explorerUrl} onClose={() => setNotice(null)} />

      <div className="grid gap-6 lg:grid-cols-[1.35fr_1fr]">
        <Panel title="Agent spending policy" description="The contract checks these limits on every payout. Changing them never erases recent spend.">
          <div>
            <div className="flex items-baseline justify-between text-sm">
              <span className="text-mute">Used in the last 24 hours</span>
              <span className="tnum font-mono text-fg">
                {fmtXlm(String(spent))} <span className="text-dim">/ {fmtXlm(String(capN))} XLM</span>
              </span>
            </div>
            <div className="relative mt-2.5 h-2.5 rounded-full bg-bg ring-1 ring-line" role="meter" aria-valuemin={0} aria-valuemax={capN} aria-valuenow={spent} aria-label="Daily budget used">
              <div className={`h-full rounded-full transition-[width] duration-700 ${pct > 85 ? "bg-bad" : "bg-fg"}`} style={{ width: `${pct}%` }} />
              {perTxPct > 0 && perTxPct < 100 && (
                <span className="absolute -top-1 h-4.5 w-px bg-mute" style={{ left: `${perTxPct}%` }} title="Per-payout limit" />
              )}
            </div>
            <p className="mt-2 text-xs text-dim">The tick marks the per-payout limit. Budget frees up 24 to 25 hours after it was spent.</p>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <Field label="Per-payout limit (XLM)" hint="Applies to the whole batch">
              <input className={inputCls} value={maxTx} onChange={(e) => setMaxTx(e.target.value)} inputMode="decimal" />
            </Field>
            <Field label="24-hour budget (XLM)" hint="Rolling window, never a midnight reset">
              <input className={inputCls} value={cap} onChange={(e) => setCap(e.target.value)} inputMode="decimal" />
            </Field>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button
              disabled={!isAdmin}
              busy={busy === "policy"}
              onClick={() => act("policy", { action: "policy", maxPerTxXlm: maxTx, dailyCapXlm: cap }, policy?.active ? "Limits saved." : "Agent reinstated with these limits.")}
            >
              {policy?.active ? "Save limits" : "Reinstate agent"}
            </Button>
            {policy?.active && (
              <Button variant="danger" disabled={!isAdmin} busy={busy === "revoke"} onClick={() => act("revoke", { action: "revoke" }, "Agent revoked. The contract now refuses its payouts.")}>
                Revoke agent now
              </Button>
            )}
          </div>
          {!isAdmin && <p className="mt-3 text-sm text-dim">Only the contract admin can change limits. Switch to the demo wallet to try it.</p>}
          <div className="mt-6 border-t border-line pt-4 text-sm">
            <p className="text-mute">Allowed recipients</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {policy?.allowed.length ? (
                policy.allowed.map((a) => {
                  const name = state.contractors.find((c) => c.address === a)?.name;
                  return (
                    <li key={a} className="rounded-md border border-line px-2 py-1 font-mono text-xs text-fg">
                      {name ? `${name} ` : ""}<span className="text-dim">{short(a, 4)}</span>
                    </li>
                  );
                })
              ) : (
                <li className="text-dim">Anyone</li>
              )}
            </ul>
          </div>
        </Panel>

        <div className="space-y-6">
          <Panel title="Fund the treasury" description="Moves XLM from the admin wallet into the contract.">
            <div className="flex items-end gap-2">
              <Field label="Amount (XLM)">
                <input className={inputCls} value={deposit} onChange={(e) => setDeposit(e.target.value)} inputMode="decimal" />
              </Field>
              <Button busy={busy === "deposit"} busyText="Depositing…" onClick={() => act("deposit", { action: "deposit", amountXlm: deposit }, `Deposited ${deposit} XLM.`)}>
                Deposit
              </Button>
            </div>
          </Panel>

          <Panel title="Recent payouts" right={<button onClick={() => go("explorer")} className="text-sm text-mute hover:text-fg">See all</button>}>
            <ul className="-my-2 divide-y divide-line">
              {state.records.slice(0, 4).map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-[13px] text-fg">{short(r.recipient, 5)}</p>
                    <p className="text-xs text-dim">{when(r.timestamp)}</p>
                  </div>
                  <Veil commitment={r.commitment} />
                </li>
              ))}
              {state.records.length === 0 && (
                <li className="py-4 text-sm text-mute">
                  No payouts yet. <button className="text-fg underline underline-offset-4" onClick={() => go("payouts")}>Make the first one</button>.
                </li>
              )}
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
