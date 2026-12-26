"use client";
import { useEffect, useState } from "react";
import { encodeClaimLink, newClaimMaster, sealBatch, type ClaimSecret } from "@veilpay/sdk/claim";
import { Voucher } from "./Voucher";
import { fmtXlm, toStroops } from "@/lib/format";
import type { AppState, Wallet } from "@/lib/types";
import { runAction } from "@/lib/wallet";
import { setUnsavedGuard } from "@/lib/unsaved";
import { downloadMaster, loadMaster, nextBatchRef, saveMaster } from "@/lib/claim-master";
import { RecoverLinks } from "./RecoverLinks";
import { Button, inputCls, NoticeBar, Panel, type Notice } from "../ui";

type Row = { payee: string; amountXlm: string; role: string; invoiceId: string };
type Link = { payee: string; amountXlm: string; url: string };

const newRow = (): Row => ({ payee: "", amountXlm: "", role: "Contractor", invoiceId: `INV-${Date.now().toString().slice(-6)}` });

export function SealedPayouts({ state, wallet, refresh }: { state: AppState; wallet: Wallet; refresh: () => void }) {
  const { operator, explorerUrl } = state;
  const policy = operator.policy;
  const [rows, setRows] = useState<Row[]>([newRow()]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [links, setLinks] = useState<Link[] | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  /* Which links have left this page. A link is safe once it has been copied
     or written to the CSV; until then this page holds the only copy that has
     ever existed anywhere. */
  const [saved, setSaved] = useState<Set<number>>(new Set());
  const [master, setMaster] = useState<string | null>(null);
  const [showMaster, setShowMaster] = useState(false);
  useEffect(() => setMaster(loadMaster()), []);
  const unsaved = links ? links.length - saved.size : 0;

  useEffect(() => {
    if (!unsaved) {
      setUnsavedGuard(null);
      return;
    }
    const question = `${unsaved} claim link${unsaved === 1 ? "" : "s"} ${
      unsaved === 1 ? "has" : "have"
    } not been copied or downloaded yet. Nothing stores them, so leaving now means nobody can claim ${
      unsaved === 1 ? "that slot" : "those slots"
    } and the money is locked until the batch expires in 30 days.\n\nLeave anyway?`;
    setUnsavedGuard(() => question);
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();          // the browser shows its own wording, not ours
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      setUnsavedGuard(null);       // never leave a guard behind on unmount
    };
  }, [unsaved]);

  const total = rows.reduce((n, r) => n + (Number(r.amountXlm) || 0), 0);
  const free = Number(state.treasuryXlm) - Number(state.reservedXlm);
  const warning =
    !policy ? "This operator has no spending policy, so the contract will refuse the batch."
    : !policy.active ? "The agent is revoked. The contract will refuse the batch."
    : total > Number(policy.maxPerTxXlm) ? `The total is over the ${policy.maxPerTxXlm} XLM per-payout limit. The contract will refuse it with error #7.`
    : total > Number(operator.remainingXlm) ? `The total is more than the ${fmtXlm(operator.remainingXlm)} XLM left today. The contract will refuse it with error #8.`
    : total > free ? `Only ${fmtXlm(String(free))} XLM of the treasury is free; the rest is already promised to unclaimed links and milestones. Error #13.`
    : null;
  const incomplete = rows.some((r) => !r.payee.trim() || !(Number(r.amountXlm) > 0));
  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function submit() {
    setBusy(true);
    setNotice(null);
    try {
      // Sealing happens here. The claim secrets never leave this browser tab.
      // sealBatch also returns the blinding sum that opens the commitment sum;
      // the contract refuses the batch unless the hidden amounts add up to it.
      /* With a master set, the claim keys are derived from it rather than
         sampled, so these links can be rebuilt later from that one secret.
         The ref is the id this batch is expected to get; recovery does not
         trust it, it scans and checks candidates against the chain. */
      const { slots, secrets, total: totalStroops, blindingSum } = sealBatch(
        state.config.auditor_pubkey,
        rows.map((r) => ({
          amount: toStroops(r.amountXlm),
          payee: r.payee.trim().slice(0, 80),
          role: r.role.slice(0, 64),
          invoiceId: r.invoiceId.slice(0, 64),
        })),
        undefined,
        master ? { master, ref: nextBatchRef(state.sealed) } : undefined,
      );
      const { hash } = await runAction(wallet, {
        action: "sealed",
        totalStroops: totalStroops.toString(),
        slots,
        blindingSum,
      });
      // Find our batch by its first claim key, which works for both signing paths.
      const fresh = await (await fetch("/api/state", { cache: "no-store" })).json();
      const batch = (fresh.sealed as AppState["sealed"]).find((b) => b.slots[0]?.claim_key === slots[0].claim_key);
      if (!batch) throw new Error("The batch was created but could not be read back yet. Refresh in a few seconds.");
      setLinks(
        secrets.map((secret, i) => ({
          payee: rows[i].payee,
          amountXlm: rows[i].amountXlm,
          url: encodeClaimLink(window.location.origin, batch.first_slot + i, secret as ClaimSecret),
        })),
      );
      setNotice({ kind: "ok", text: `Sealed batch #${batch.id} created. ${fmtXlm(String(total))} XLM is reserved until claimed.`, hash });
      setRows([newRow()]);
      refresh();
    } catch (e) {
      setNotice({ kind: "error", text: `The contract refused: ${(e as Error).message}` });
    } finally {
      setBusy(false);
    }
  }

  async function copy(i: number, url: string) {
    await navigator.clipboard.writeText(url);
    setCopied(i);
    setSaved((prev) => new Set(prev).add(i));
    setTimeout(() => setCopied(null), 1500);
  }

  function download() {
    const csv = ["payee,amount_xlm,claim_link", ...(links ?? []).map((l) => [JSON.stringify(l.payee), l.amountXlm, l.url].join(","))].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    Object.assign(document.createElement("a"), { href: url, download: "veilpay-claim-links.csv" }).click();
    URL.revokeObjectURL(url);
    setSaved(new Set((links ?? []).map((_, i) => i)));   // the CSV holds all of them
  }

  if (links)
    return (
      <div className="space-y-6">
        <NoticeBar notice={notice} explorer={explorerUrl} onClose={() => setNotice(null)} />
        <Panel
          title="Claim links"
          description="Send each person their own link, privately. Anyone holding a link can claim it, and these links are not stored anywhere. Copy them now."
          right={<Button variant="ghost" onClick={download}>Download CSV</Button>}
        >
          <p className="mb-4 text-sm text-mute">
            {master
              ? "These links were derived from your claim master, so you can rebuild them later if you lose them. Saving them now is still faster than recovering them."
              : "These links were generated at random and are not recoverable. Set a claim master below before the next batch and future links can be rebuilt."}
          </p>
          {unsaved > 0 && (
            <p className="mb-4 rounded-lg border border-mask/30 bg-mask/5 px-3 py-2.5 text-sm text-fg">
              <strong className="font-medium">{unsaved} of {links.length}</strong> not copied yet. These links exist
              nowhere else — not on the chain, not in the receipt, not on a server. If you leave without saving them,
              nobody can claim those slots and the money is locked until the batch expires in 30 days.
            </p>
          )}
          <ul className="grid gap-3 sm:grid-cols-2">
            {links.map((l, i) => (
              <li key={i}>
                <Voucher payee={l.payee} amountXlm={l.amountXlm} url={l.url} copied={copied === i} onCopy={() => copy(i, l.url)} />
              </li>
            ))}
          </ul>
        </Panel>
        <Button
          variant="ghost"
          onClick={() => {
            // This button throws the links away as surely as closing the tab.
            if (unsaved && !window.confirm(`${unsaved} link${unsaved === 1 ? "" : "s"} not yet copied or downloaded. Discard ${unsaved === 1 ? "it" : "them"}?`)) return;
            setLinks(null);
            setSaved(new Set());
          }}
        >
          Create another sealed batch
        </Button>
      </div>
    );

  const masterPanel = (
    <Panel
      title="Claim master"
      description="One secret that rebuilds every claim link sealed with it. Without one, a lost link is lost for good — the slot stays unclaimable until the batch expires."
      right={
        master ? (
          <Button variant="ghost" onClick={() => downloadMaster(master)}>Download</Button>
        ) : (
          <Button
            variant="ghost"
            onClick={() => {
              const m = newClaimMaster();
              saveMaster(m);
              setMaster(m);
              setShowMaster(true);
              downloadMaster(m);      // never create one that exists in only one place
            }}
          >
            Create one
          </Button>
        )
      }
    >
      {master ? (
        <div className="space-y-2">
          <p className="text-sm text-mute">
            Set. New sealed batches derive their claim keys from it.{" "}
            <button className="text-fg underline underline-offset-4" onClick={() => setShowMaster((v) => !v)}>
              {showMaster ? "Hide" : "Show"}
            </button>
          </p>
          {showMaster && <p className="break-all font-mono text-xs text-fg">{master}</p>}
          <p className="text-xs text-dim">
            Held in this browser only, never sent anywhere. Anyone with this secret can rebuild and claim any link it
            derived that is still unclaimed, so keep the downloaded copy somewhere you would keep a private key.
          </p>
        </div>
      ) : (
        <p className="text-sm text-mute">
          Not set. Links sealed now use random keys and cannot be recovered.
        </p>
      )}
    </Panel>
  );

  return (
    <div className="space-y-6">
      <Panel
        title="New sealed batch"
        description="Pay people without naming them on-chain. The chain sees one total; each payee gets a claim link and picks where the money goes."
      >
        <div className="hidden grid-cols-[2fr_1fr_1.4fr_1.4fr_2rem] gap-3 px-1 pb-2 text-[13px] text-mute md:grid">
          <span>Payee (only the auditor sees this)</span><span>Amount (XLM)</span><span>Role</span><span>Invoice</span><span />
        </div>
        <ul className="space-y-3 md:space-y-2">
          {rows.map((r, i) => (
            <li key={i} className="grid grid-cols-2 gap-2 rounded-[var(--radius-sheet)] border border-line p-3 md:grid-cols-[2fr_1fr_1.4fr_1.4fr_2rem] md:gap-3 md:border-0 md:p-0">
              <input className={`${inputCls} col-span-2 md:col-span-1`} placeholder="Name or email" value={r.payee} onChange={(e) => setRow(i, { payee: e.target.value })} aria-label={`Payee ${i + 1}`} />
              <input className={inputCls} placeholder="0.00" value={r.amountXlm} onChange={(e) => setRow(i, { amountXlm: e.target.value })} aria-label={`Amount ${i + 1} in XLM`} inputMode="decimal" />
              <input className={inputCls} placeholder="Role" value={r.role} onChange={(e) => setRow(i, { role: e.target.value })} aria-label={`Role ${i + 1}`} />
              <input className={inputCls} placeholder="Invoice" value={r.invoiceId} onChange={(e) => setRow(i, { invoiceId: e.target.value })} aria-label={`Invoice ${i + 1}`} />
              <button className="h-10 rounded-lg text-dim hover:bg-raised hover:text-bad disabled:invisible" disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={`Remove payee ${i + 1}`}>✕</button>
            </li>
          ))}
        </ul>
        <button className="mt-3 text-sm font-medium text-mute hover:text-fg disabled:opacity-40" disabled={rows.length >= 20} onClick={() => setRows([...rows, newRow()])}>
          + Add payee
        </button>

        <div className="mt-6 flex flex-col gap-4 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[13px] text-mute">Public batch total</p>
            <p className="tnum font-mono text-2xl font-medium text-fg">{fmtXlm(String(total))} <span className="text-sm text-mute">XLM</span></p>
            <p className="mt-0.5 text-xs text-dim">Individual amounts stay hidden until each person claims.</p>
          </div>
          <Button disabled={incomplete} busy={busy} onClick={submit}>Seal and create {rows.length} claim {rows.length > 1 ? "links" : "link"}</Button>
        </div>
        {warning && <p className="mt-4 rounded-lg border border-mask/30 bg-mask/5 px-3 py-2.5 text-sm text-fg">{warning}</p>}
      </Panel>
      {masterPanel}
      {master && <RecoverLinks state={state} master={master} />}
      <NoticeBar notice={notice} explorer={explorerUrl} onClose={() => setNotice(null)} />
      <p className="text-sm leading-relaxed text-dim">
        On-chain: the total, the operator, and per payee a commitment, a one-time claim key and a receipt sealed to the auditor.
        When someone claims, their amount and receiving address become public in that transfer. The recipient allowlist does not apply to sealed batches, since recipients are unknown when the batch is created.
      </p>
    </div>
  );
}
