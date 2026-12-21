"use client";
import { useState } from "react";
import { fetchDemoKey, openAll, type Opened } from "@/lib/audit";
import { short, when, xlmFromStroops } from "@/lib/format";
import { AppStateProvider, useAppState } from "@/lib/state";
import { ExtLink, Veil } from "../ui";

type View = "public" | "auditor";

/** Hero: the latest real Testnet payouts, seen by the public or by the auditor. */
export function LiveLedger() {
  return (
    <AppStateProvider>
      <Ledger />
    </AppStateProvider>
  );
}

function Ledger() {
  const { state, error } = useAppState();
  const [view, setView] = useState<View>("public");
  const [opened, setOpened] = useState<Opened[] | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function show(v: View) {
    setView(v);
    if (v === "auditor" && !opened && state) {
      const key = await fetchDemoKey();
      if (!key) return setNote("The demo auditor key is not configured on this server.");
      setOpened(openAll(key, state.records));
    }
  }

  const rows = (state?.records ?? []).slice(0, 5);
  const byId = new Map((opened ?? []).map((o) => [o.id, o]));

  return (
    <div className="rounded-[var(--radius-sheet)] border border-line bg-card shadow-[0_40px_120px_-40px_rgba(0,0,0,0.9)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <p className="flex items-center gap-2 text-sm text-mute">
          <span className="pulse-dot size-1.5 rounded-full bg-ok" aria-hidden />
          Latest payouts on Stellar Testnet
        </p>
        <div className="flex rounded-lg border border-line p-0.5 text-[13px]" role="group" aria-label="Choose who is looking">
          {(["public", "auditor"] as const).map((v) => (
            <button
              key={v}
              onClick={() => show(v)}
              aria-pressed={view === v}
              className={`rounded-md px-3 py-1 font-medium transition-colors ${view === v ? "bg-fg text-bg" : "text-mute hover:text-fg"}`}
            >
              {v === "public" ? "Anyone" : "Your auditor"}
            </button>
          ))}
        </div>
      </div>

      <ol className="divide-y divide-line">
        {!state && (
          <li className="px-4 py-10 text-center text-sm text-mute">{error ? `Testnet did not answer: ${error}` : "Reading the contract…"}</li>
        )}
        {rows.map((r, i) => {
          const o = view === "auditor" ? byId.get(r.id) : undefined;
          return (
            <li key={r.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[3rem_1fr_auto]">
              <span className="hidden font-mono text-xs text-dim sm:block">#{r.id}</span>
              <div className="min-w-0">
                <p className="truncate font-mono text-[13px] text-fg">{short(r.recipient, 5)}</p>
                <p className="truncate text-xs text-mute">
                  {o?.role ? `${o.role}, ${o.invoiceId}` : when(r.timestamp)}
                </p>
              </div>
              <Veil commitment={r.commitment} plain={o?.amount ? `${xlmFromStroops(o.amount)} XLM` : undefined} delay={i * 110} />
            </li>
          );
        })}
      </ol>

      <div className="border-t border-line px-4 py-3 text-xs leading-relaxed text-mute">
        {note ??
          (view === "public"
            ? "This is what the VeilPay contract records: a commitment and a sealed receipt. The XLM transfer itself is still visible on Stellar in this version."
            : "Decrypted in this browser with the demo auditor key. Each figure matched its on-chain commitment.")}
        {state && (
          <>
            {" "}
            <ExtLink href={`${state.explorerUrl}/contract/${state.contractId}`} className="text-mute">
              View the contract
            </ExtLink>
          </>
        )}
      </div>
    </div>
  );
}
