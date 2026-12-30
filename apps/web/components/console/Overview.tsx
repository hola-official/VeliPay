"use client";
import { useEffect, useState } from "react";
import { fmtXlm, short, when } from "@/lib/format";
import type { AppState, Wallet } from "@/lib/types";
import { useAction } from "@/lib/useAction";
import { Odometer, QuotaBar, StaggerRow, StaggerRows } from "../motion";
import { Button, ExtLink, Field, Figure, inputCls, NoticeBar, Panel, StatusPill, Veil } from "../ui";

/** A cell in the summary band. The band is one sheet, divided by rules. */
function Cell({ children }: { children: React.ReactNode }) {
  return <div className="min-w-0 px-5 py-5">{children}</div>;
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
  // What the contract would really let an agent spend now: the treasury
  // less everything already promised to sealed slots and milestones.
  const freeXlm = Math.max(0, Number(state.treasuryXlm) - Number(state.reservedXlm));

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-sheet)] border border-line bg-line lg:grid-cols-4 [&>*]:bg-card">
        <Cell>
          <Figure
            value={fmtXlm(state.treasuryXlm)}
            unit="XLM"
            name="Treasury"
            note={Number(state.reservedXlm) > 0 ? `${fmtXlm(state.reservedXlm)} promised, ${fmtXlm(String(freeXlm))} free to pay` : "Held by the contract"}
          />
        </Cell>
        <Cell>
          {/* The cap is not the only limit: a payout also needs free treasury
              (balance less what sealed batches and milestones reserved). Showing
              the cap alone promises headroom that is not there, so show whichever
              binds first and say which one it is. */}
          <Figure
            value={fmtXlm(String(Math.min(Number(operator.remainingXlm), freeXlm)))}
            unit="XLM"
            name="Agent can still spend"
            tone={freeXlm < Number(operator.remainingXlm) ? "mask" : "plain"}
            note={
              freeXlm < Number(operator.remainingXlm)
                ? `Held down by the free treasury; the 24-hour cap has ${fmtXlm(operator.remainingXlm)} XLM left`
                : "In the rolling 24 hours"
            }
          />
          {policy && (
            <div className="mt-3">
              <QuotaBar
                used={Number(policy.dailyCapXlm) - Number(operator.remainingXlm)}
                total={Number(policy.dailyCapXlm)}
                threshold={Number(policy.maxPerTxXlm)}
              />
            </div>
          )}
        </Cell>
        <Cell>
          <Figure
            value={String(state.records.length + state.sealed.reduce((n, b) => n + b.slot_count, 0))}
            name="Payouts recorded"
            note={state.sealed.length ? `Including ${state.sealed.reduce((n, b) => n + b.slot_count, 0)} sealed` : "Each with a sealed receipt"}
          />
        </Cell>
        <Cell>
          <div className="mt-0.5">
            {policy ? (
              <StatusPill tone={policy.active ? "live" : "off"} pulse={policy.active}>{policy.active ? "Allowed to pay" : "Revoked"}</StatusPill>
            ) : (
              <StatusPill tone="neutral">No policy</StatusPill>
            )}
          </div>
          <p className="mt-3 text-[13px] text-mute">Agent operator</p>
          <p className="mt-1 truncate text-xs text-dim">
            <ExtLink href={`${explorerUrl}/account/${operator.address}`} className="font-mono">{short(operator.address, 5)}</ExtLink>
          </p>
        </Cell>
      </section>

      <NoticeBar notice={notice} explorer={explorerUrl} onClose={() => setNotice(null)} />

      <div className="grid items-start gap-6 lg:grid-cols-[1.35fr_1fr]">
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

        <Panel title="Fund the treasury" description="Moves XLM from the admin wallet into the contract.">
          <div className="flex items-end gap-2">
            <Field label="Amount (XLM)">
              <input className={inputCls} value={deposit} onChange={(e) => setDeposit(e.target.value)} inputMode="decimal" />
            </Field>
            <Button busy={busy === "deposit"} busyText="Depositing…" onClick={() => act("deposit", { action: "deposit", amountXlm: deposit }, `Deposited ${deposit} XLM.`)}>
              Deposit
            </Button>
          </div>
          <p className="mt-4 text-sm leading-relaxed text-dim">
            The treasury is an ordinary token balance on the contract address, so it is public. What the ledger below
            does not show is who each payout was for, or what they did.
          </p>
        </Panel>
      </div>

      <Panel
        title="The ledger"
        description="Every named payout this contract has made. The amount is on the chain; the seal is the receipt, and only the auditor's key opens it."
        right={
          <button onClick={() => go("explorer")} className="text-sm text-mute hover:text-fg">
            Open the explorer
          </button>
        }
      >
        {state.records.length === 0 ? (
          <p className="py-6 text-center text-sm text-mute">
            No payouts yet.{" "}
            <button className="text-fg underline underline-offset-4" onClick={() => go("payouts")}>
              Make the first one
            </button>
            .
          </p>
        ) : (
          <StaggerRows>
          <ul className="rows -my-3">
            {state.records.slice(0, 6).map((r, i) => (
              <StaggerRow key={r.id} className="-mx-2 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-[var(--radius-control)] px-2 py-3 ring-1 ring-transparent transition-[background-color,box-shadow] duration-150 hover:bg-raised hover:ring-hair">
                <span className="tnum w-8 shrink-0 font-mono text-xs text-dim">{String(r.id).padStart(3, "0")}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-[13px] text-fg">
                    {state.contractors.find((c) => c.address === r.recipient)?.name ?? short(r.recipient, 6)}
                  </span>
                  <span className="block text-xs text-dim">{when(r.timestamp)}</span>
                </span>
                <Veil commitment={r.commitment} delay={i * 60} />
              </StaggerRow>
            ))}
          </ul>
          </StaggerRows>
        )}
      </Panel>
    </div>
  );
}
