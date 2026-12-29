"use client";
import { useState } from "react";
import { encodeClaimLink, findClaimRef, recoverSlotSecret } from "@veilpay/sdk/claim";
import { fmtXlm, toStroops, xlmFromStroops } from "@/lib/format";
import type { AppState } from "@/lib/types";
import { Button, inputCls, Panel } from "../ui";

type Slot = { id: number; commitment: string; claim_key: string; claimed: boolean };
type Found = { slotId: number; url: string } | { slotId: number; error: string };

/**
 * Rebuilds claim links for a batch from the claim master.
 *
 * The amount is asked for rather than derived, because it is data and not a
 * key. It is then checked: the amount and the derived blinding must reopen
 * the commitment the chain is holding, so a wrong figure is refused here
 * instead of producing a link that would fail at the moment somebody tried
 * to use it. The employer has these amounts -- they are the payroll they
 * entered -- and the auditor can read them out of the receipts as well.
 */
export function RecoverLinks({ state, master }: { state: AppState; master: string }) {
  const [batchId, setBatchId] = useState<string>("");
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const [ref, setRef] = useState<number | null>(null);
  const [found, setFound] = useState<Found[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const batches = state.sealed.filter((b) => b.claimed_count < b.slot_count);

  async function load() {
    setBusy(true);
    setError(null);
    setFound([]);
    setSlots(null);
    setRef(null);
    try {
      const id = Number(batchId);
      const res = await fetch(`/api/slots?batch=${id}`);
      if (!res.ok) throw new Error(`could not read batch ${id} from the contract`);
      const got: Slot[] = await res.json();
      // Match the chain's own public keys. A hit is proof the master built it.
      const r = findClaimRef(master, got, id);
      if (r === null) {
        setError(
          "This batch was not sealed with this claim master, so its links cannot be rebuilt. " +
            "That is expected for any batch created before you set a master, or on another device.",
        );
        return;
      }
      setSlots(got);
      setRef(r);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function rebuild() {
    if (!slots || ref === null) return;
    setFound(
      slots.map((s, i) => {
        const raw = amounts[s.id];
        if (!raw || !(Number(raw) > 0)) return { slotId: s.id, error: "enter the amount" };
        try {
          const secret = recoverSlotSecret(master, ref, i, toStroops(raw), s);
          return { slotId: s.id, url: encodeClaimLink(window.location.origin, s.id, secret) };
        } catch (e) {
          return { slotId: s.id, error: (e as Error).message };
        }
      }),
    );
  }

  return (
    <Panel
      title="Recover claim links"
      description="Rebuild the links for a batch you sealed with this master — for when the page was closed before they were saved."
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block text-mute">Batch with unclaimed slots</span>
          <select className={inputCls} value={batchId} onChange={(e) => setBatchId(e.target.value)} aria-label="Batch to recover">
            <option value="">Choose a batch…</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                #{b.id} · {xlmFromStroops(b.total)} XLM · {b.slot_count - b.claimed_count} of {b.slot_count} unclaimed
              </option>
            ))}
          </select>
        </label>
        <Button variant="ghost" busy={busy} disabled={!batchId} onClick={load}>Find the slots</Button>
      </div>

      {error && <p className="mt-4 rounded-lg border border-mask/30 bg-mask/5 px-3 py-2.5 text-sm text-fg">{error}</p>}

      {slots && (
        <div className="mt-5 space-y-3">
          <p className="text-sm text-mute">
            Derived under ref {ref}. Enter each slot&rsquo;s amount; it is checked against the commitment on the chain,
            so a wrong figure is refused rather than producing a link that cannot be claimed.
          </p>
          <ul className="rows">
            {slots.map((s) => {
              const r = found.find((f) => f.slotId === s.id);
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-3 py-2.5">
                  <span className="w-20 font-mono text-sm text-mute">slot {s.id}</span>
                  {s.claimed ? (
                    <span className="text-sm text-dim">already claimed — nothing to rebuild</span>
                  ) : (
                    <>
                      <input
                        className={`${inputCls} w-32`}
                        placeholder="0.00"
                        inputMode="decimal"
                        aria-label={`Amount for slot ${s.id}`}
                        value={amounts[s.id] ?? ""}
                        onChange={(e) => setAmounts({ ...amounts, [s.id]: e.target.value })}
                      />
                      {r && "url" in r && (
                        <button
                          className="text-sm text-stamp underline underline-offset-4"
                          onClick={() => navigator.clipboard.writeText(r.url)}
                        >
                          verified — copy link
                        </button>
                      )}
                      {r && "error" in r && <span className="text-sm text-mask">{r.error}</span>}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          <Button variant="ghost" onClick={rebuild}>Rebuild links</Button>
        </div>
      )}
    </Panel>
  );
}
