"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { openReceipt } from "@veilpay/sdk/receipt";
import { short, when, xlmFromStroops } from "@/lib/format";
import type { AppState } from "@/lib/types";
import { Button, Card, EncryptedBadge, inputCls, Scramble } from "./ui";

type Row = { id: number; recipient: string; ledger: number; timestamp: number; commitment: string; amount?: string; role?: string; invoiceId?: string; error?: string };

export function Auditor({ state }: { state: AppState }) {
  const [key, setKey] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [phase, setPhase] = useState<"idle" | "decrypting" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  function decrypt(viewKey: string) {
    setError(null);
    if (!/^[0-9a-fA-F]{64}$/.test(viewKey.trim())) return setError("A view key is 64 hex characters.");
    // Decryption runs here in the browser; the key is never sent anywhere.
    const out = state.records.map<Row>((r) => {
      try {
        const rc = openReceipt(viewKey.trim(), r);
        return { ...r, amount: rc.amount, role: rc.role, invoiceId: rc.invoiceId };
      } catch (e) {
        return { ...r, error: (e as Error).message };
      }
    });
    if (out.every((r) => r.error)) return setError("This key opens none of the receipts.");
    setRows(out);
    setPhase("decrypting");
    setTimeout(() => setPhase("done"), 1100);
  }

  async function loadDemo() {
    const res = await fetch("/api/demo/view-key");
    if (!res.ok) return setError("Demo view key is not configured on this server.");
    const { viewKey } = await res.json();
    setKey(viewKey);
    decrypt(viewKey);
  }

  // ?tab=auditor&demo=1 runs the demo straight away (handy for a walkthrough video).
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
    return [...m.entries()];
  }, [rows]);
  const grand = totals.reduce((n, [, v]) => n + v, 0n);

  function exportCsv() {
    const lines = [
      "record_id,date_utc,recipient,role,invoice_id,amount_xlm,commitment,verified",
      ...(rows ?? []).filter((r) => r.amount).map((r) =>
        [r.id, new Date(r.timestamp * 1000).toISOString(), r.recipient, JSON.stringify(r.role), JSON.stringify(r.invoiceId), xlmFromStroops(r.amount!).replace(/,/g, ""), r.commitment, "true"].join(","),
      ),
    ];
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "veilpay-tax-report.csv" });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      <Card title="Auditor view key">
        <p className="mb-3 text-sm text-gray-400">Receipts decrypt in your browser and are checked against the commitment stored on-chain.</p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input type="password" className={inputCls} placeholder="64-hex X25519 view key" value={key} onChange={(e) => setKey(e.target.value)} aria-label="Auditor view key" />
          <Button onClick={() => decrypt(key)}>Decrypt</Button>
          {state.demo.viewKey && <Button variant="ghost" onClick={loadDemo}>Load Demo Auditor View Key</Button>}
        </div>
        {error && <p className="mt-2 text-sm text-bad">{error}</p>}
      </Card>

      {rows && (
        <Card
          title="Decrypted compliance ledger"
          right={phase === "done" && <Button variant="ghost" onClick={exportCsv}>Export Tax CSV</Button>}
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="text-xs text-gray-500 uppercase">
                <tr className="border-b border-line"><th className="py-2 pr-3">#</th><th className="pr-3">When</th><th className="pr-3">Recipient</th><th className="pr-3">Role / invoice</th><th className="pr-3">Amount</th><th>Check</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-line/60">
                    <td className="py-3 pr-3 font-mono text-gray-500">{r.id}</td>
                    <td className="pr-3 text-gray-400">{when(r.timestamp)}</td>
                    <td className="pr-3 font-mono text-gray-200">{short(r.recipient, 5)}</td>
                    <td className="pr-3 text-gray-300">{r.amount ? (phase === "done" ? <span className="reveal">{r.role} · <span className="font-mono text-gray-400">{r.invoiceId}</span></span> : <span className="font-mono text-mask"><Scramble length={10} /></span>) : "—"}</td>
                    <td className="pr-3">
                      {!r.amount ? <EncryptedBadge commitment={r.commitment} />
                        : phase === "done" ? <span className="reveal font-mono text-base font-bold text-ok">{xlmFromStroops(r.amount)} XLM</span>
                        : <span className="font-mono text-mask"><Scramble length={8} /></span>}
                    </td>
                    <td>
                      {r.amount ? (phase === "done" && <span className="reveal inline-block rounded-full bg-ok/15 px-2 py-0.5 text-xs font-semibold text-ok">Verified Against On-Chain Commitment ✓</span>)
                        : <span className="text-xs text-gray-500">not for this key</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {phase === "done" && (
            <div className="reveal mt-5 grid gap-3 sm:grid-cols-3">
              {totals.map(([addr, v]) => (
                <div key={addr} className="rounded-lg border border-line p-3">
                  <p className="font-mono text-xs text-gray-500">{short(addr, 6)}</p>
                  <p className="font-mono text-lg font-bold text-ok">{xlmFromStroops(v)} XLM</p>
                </div>
              ))}
              <div className="rounded-lg border border-ok/40 bg-ok/5 p-3">
                <p className="text-xs text-gray-400">Total disbursed</p>
                <p className="font-mono text-lg font-bold text-ok">{xlmFromStroops(grand)} XLM</p>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
