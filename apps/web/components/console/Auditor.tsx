"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { fetchDemoKey, isViewKey, openAll, openSealed, type Opened, type OpenedSlot } from "@/lib/audit";
import { short, when, xlmFromStroops } from "@/lib/format";
import type { AppState } from "@/lib/types";
import { Button, inputCls, Panel, Veil } from "../ui";

export function Auditor({ state }: { state: AppState }) {
  const [key, setKey] = useState("");
  const [rows, setRows] = useState<Opened[] | null>(null);
  const [slots, setSlots] = useState<OpenedSlot[]>([]);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameOf = (a: string) => state.contractors.find((c) => c.address === a)?.name;

  function decrypt(viewKey: string) {
    setError(null);
    if (!isViewKey(viewKey)) return setError("A view key is 64 hexadecimal characters. Check for a missing or extra character.");
    // Decryption runs here in the browser; the key is never sent anywhere.
    const out = openAll(viewKey, state.records);
    const sealed = openSealed(viewKey, state.sealed);
    setSlots(sealed);
    if (out.every((r) => r.error) && !sealed.some((s) => s.amount)) return setError("This key opens none of these receipts. It may belong to an older auditor key version.");
    setDone(false);
    setRows(out);
    setTimeout(() => setDone(true), 1100 + out.length * 110);
  }

  async function loadDemo() {
    const k = await fetchDemoKey();
    if (!k) return setError("This server has no demo auditor key configured.");
    setKey(k);
    decrypt(k);
  }

  // /console?tab=auditor&demo=1 opens the receipts straight away, for walkthrough videos.
  const autoRan = useRef(false);
  useEffect(() => {
    if (autoRan.current || !state.demo.viewKey) return;
    if (new URLSearchParams(window.location.search).get("demo") === "1") {
      autoRan.current = true;
      loadDemo();
    }
  });

  const totals = useMemo(() => {
    const m = new Map<string, bigint>();
    for (const r of rows ?? []) if (r.amount) m.set(r.recipient, (m.get(r.recipient) ?? 0n) + BigInt(r.amount));
    return [...m.entries()].sort((a, b) => (b[1] > a[1] ? 1 : -1));
  }, [rows]);
  const grand = totals.reduce((n, [, v]) => n + v, 0n);
  const opened = rows?.filter((r) => r.amount).length ?? 0;

  function exportCsv() {
    const lines = [
      "record_id,date_utc,recipient,role,invoice_id,amount_xlm,commitment,verified,claimed",
      ...(rows ?? []).filter((r) => r.amount).map((r) =>
        [r.id, new Date(r.timestamp * 1000).toISOString(), r.recipient, JSON.stringify(r.role), JSON.stringify(r.invoiceId), xlmFromStroops(r.amount!).replace(/,/g, ""), r.commitment, "true", "true"].join(","),
      ),
      ...slots.filter((s) => s.amount).map((s) =>
        [`slot-${s.id}`, new Date(s.timestamp! * 1000).toISOString(), JSON.stringify(s.payee), JSON.stringify(s.role), JSON.stringify(s.invoiceId), xlmFromStroops(s.amount!).replace(/,/g, ""), s.commitment, "true", String(s.claimed)].join(","),
      ),
    ];
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "veilpay-tax-report.csv" });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <Panel title="Open receipts with your view key" description="Receipts decrypt in this browser. Each one is checked against the commitment the contract stored.">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="password"
            className={inputCls}
            placeholder="64-character X25519 view key"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && decrypt(key)}
            aria-label="Auditor view key"
            autoComplete="off"
            spellCheck={false}
          />
          <Button onClick={() => decrypt(key)} disabled={!key}>Open receipts</Button>
          {state.demo.viewKey && <Button variant="ghost" onClick={loadDemo}>Load Demo Auditor View Key</Button>}
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-bad">{error}</p>}
        <p className="mt-3 text-xs text-dim">The key never leaves this page. The demo key is TESTNET ONLY.</p>
      </Panel>

      {rows && (
        <Panel
          title="Compliance ledger"
          description={done ? `${opened} of ${rows.length} receipts opened and verified` : "Opening receipts…"}
          right={<Button variant="ghost" onClick={exportCsv} disabled={!done}>Export Tax CSV</Button>}
        >
          <div className="-mx-5 -mt-5 overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="text-[13px] text-mute">
                <tr className="border-b border-line">
                  <th scope="col" className="py-3 pr-3 pl-5 font-medium">Record</th>
                  <th scope="col" className="pr-3 font-medium">When</th>
                  <th scope="col" className="pr-3 font-medium">Paid to</th>
                  <th scope="col" className="pr-3 font-medium">Role and invoice</th>
                  <th scope="col" className="pr-3 font-medium">Amount</th>
                  <th scope="col" className="pr-5 font-medium">Check</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r, i) => (
                  <tr key={r.id}>
                    <td className="py-3 pr-3 pl-5 font-mono text-dim">#{r.id}</td>
                    <td className="pr-3 text-mute">{when(r.timestamp)}</td>
                    <td className="pr-3">
                      <p className="text-fg">{nameOf(r.recipient) ?? "Unknown"}</p>
                      <p className="font-mono text-xs text-dim">{short(r.recipient, 5)}</p>
                    </td>
                    <td className="pr-3">
                      {r.amount && done ? (
                        <span className="settle">
                          <span className="text-fg">{r.role}</span> <span className="font-mono text-xs text-mute">{r.invoiceId}</span>
                        </span>
                      ) : (
                        <span className="text-dim">{r.amount ? "…" : "Not for this key"}</span>
                      )}
                    </td>
                    <td className="pr-3">
                      <Veil commitment={r.commitment} plain={r.amount ? `${xlmFromStroops(r.amount)} XLM` : undefined} delay={i * 110} label={false} />
                    </td>
                    <td className="pr-5">
                      {r.amount && done && (
                        <span className="settle inline-flex items-center gap-1 rounded-full bg-ok/12 px-2.5 py-1 text-xs font-medium text-ok">
                          Verified Against On-Chain Commitment ✓
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {done && slots.length > 0 && <SealedLedger slots={slots} />}

          {done && (
            <div className="settle mt-5 grid gap-px overflow-hidden rounded-[var(--radius-sheet)] border border-line bg-line sm:grid-cols-3">
              {totals.map(([addr, v]) => (
                <div key={addr} className="bg-bg p-4">
                  <p className="text-[13px] text-mute">{nameOf(addr) ?? short(addr, 5)}</p>
                  <p className="tnum mt-1 font-mono text-xl font-medium text-ok">{xlmFromStroops(v)} <span className="text-sm">XLM</span></p>
                </div>
              ))}
              <div className="bg-bg p-4">
                <p className="text-[13px] text-mute">Total paid</p>
                <p className="tnum mt-1 font-mono text-xl font-medium text-fg">{xlmFromStroops(grand)} <span className="text-sm text-mute">XLM</span></p>
              </div>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}

function SealedLedger({ slots }: { slots: OpenedSlot[] }) {
  return (
    <div className="settle mt-6">
      <h3 className="text-[15px] font-semibold text-fg">Sealed payouts</h3>
      <p className="mt-0.5 text-sm text-mute">Paid by claim link. The payee is known only to you; the chain shows a commitment until the link is claimed.</p>
      <div className="-mx-5 mt-3 overflow-x-auto">
        <table className="w-full min-w-[680px] text-left text-sm">
          <thead className="text-[13px] text-mute">
            <tr className="border-y border-line">
              <th scope="col" className="py-3 pr-3 pl-5 font-medium">Slot</th>
              <th scope="col" className="pr-3 font-medium">Payee</th>
              <th scope="col" className="pr-3 font-medium">Role and invoice</th>
              <th scope="col" className="pr-3 font-medium">Amount</th>
              <th scope="col" className="pr-5 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {slots.map((s) => (
              <tr key={s.id}>
                <td className="py-3 pr-3 pl-5 font-mono text-dim">#{s.id} <span className="text-xs">b{s.batch_id}</span></td>
                <td className="pr-3 text-fg">{s.payee ?? <span className="text-dim">Not for this key</span>}</td>
                <td className="pr-3">{s.role && <><span className="text-fg">{s.role}</span> <span className="font-mono text-xs text-mute">{s.invoiceId}</span></>}</td>
                <td className="pr-3"><Veil commitment={s.commitment} plain={s.amount ? `${xlmFromStroops(s.amount)} XLM` : undefined} label={false} /></td>
                <td className="pr-5 text-xs">{s.claimed ? <span className="text-fg">Claimed</span> : <span className="text-mute">Waiting for claim</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
