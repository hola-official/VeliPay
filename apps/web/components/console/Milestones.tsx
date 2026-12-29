"use client";
import { useState } from "react";
import { artifactId, generateAttestorKey, preimageExpect, signAttestation } from "@veilpay/sdk/milestone";
import { fmtXlm, xlmFromStroops } from "@/lib/format";
import type { AppState, Milestone, Wallet } from "@/lib/types";
import { runAction } from "@/lib/wallet";
import { Button, Field, inputCls, NoticeBar, Panel, StatusPill, TxLink, type Notice } from "../ui";

type Kind = "attestation" | "preimage" | "ml-dsa-attestation";

/** Whether this kind releases money on a signature rather than a secret. */
const isSigned = (k: Kind | Milestone["kind"]) => k === "attestation" || k === "ml-dsa-attestation";

/**
 * ML-DSA is loaded only when somebody actually uses it. A 1952-byte key and a
 * 3309-byte signature need a lattice implementation, which is far too much to
 * put in the bundle of everyone who only ever reads the ledger.
 */
const mldsa = () => import("@veilpay/sdk/mldsa");

const ZERO = "0".repeat(64);
const day = (t: number) => new Date(t * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** What the milestone is waiting for, in the reader's own words. */
function state(m: Milestone): { tone: "live" | "off" | "neutral"; label: string } {
  if (m.settled) return { tone: "live", label: "Paid on proof" };
  if (m.closed) return { tone: "off", label: "Reclaimed" };
  if (m.expires_at * 1000 < Date.now()) return { tone: "off", label: "Expired" };
  return { tone: "neutral", label: "Awaiting proof" };
}

export function Milestones({ state: app, wallet, refresh }: { state: AppState; wallet: Wallet; refresh: () => void }) {
  const { operator, explorerUrl } = app;
  const policy = operator.policy;
  const [kind, setKind] = useState<Kind>("attestation");
  const [recipient, setRecipient] = useState(app.contractors[0]?.name ?? "");
  const [amountXlm, setAmountXlm] = useState("");
  const [deliverable, setDeliverable] = useState("");
  const [artifact, setArtifact] = useState("");
  const [attestor, setAttestor] = useState<{ secretKey: string; publicKey: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [settling, setSettling] = useState<number | null>(null);
  const [proof, setProof] = useState("");

  const amount = Number(amountXlm) || 0;
  const free = Number(app.treasuryXlm) - Number(app.reservedXlm);
  const warning = !policy
    ? "This operator has no spending policy, so the contract will refuse the milestone."
    : !policy.active
      ? "The agent is revoked. The contract will refuse the milestone."
      : amount > Number(policy.maxPerTxXlm)
        ? `Over the ${policy.maxPerTxXlm} XLM per-payout limit. The contract will refuse it with error #7.`
        : amount > Number(operator.remainingXlm)
          ? `More than the ${fmtXlm(operator.remainingXlm)} XLM left today. Error #8.`
          : amount > free
            ? `Only ${fmtXlm(String(free))} XLM of the treasury is free. Error #13.`
            : null;

  const ready =
    recipient.trim() !== "" &&
    amount > 0 &&
    deliverable.trim() !== "" &&
    (isSigned(kind) ? Boolean(attestor) : artifact.trim() !== "");

  async function create() {
    setBusy(true);
    setNotice(null);
    try {
      // What the contract will check the proof against: an attestor's public
      // key, or the hash of the artifact. Either way the amount is reserved now.
      const expect =
        kind === "attestation"
          ? attestor!.publicKey
          : kind === "ml-dsa-attestation"
            ? (await mldsa()).mlDsaKeyHash(attestor!.publicKey)
            : preimageExpect(artifact.trim()).expect;
      const { hash } = await runAction(wallet, {
        action: "milestone",
        recipient: recipient.trim(),
        amountXlm: String(amount),
        kind,
        expect,
        role: "Contractor",
        deliverable: deliverable.trim(),
      });
      setNotice({ kind: "ok", text: `${amount} XLM committed to "${deliverable.trim()}" and reserved until the proof arrives.`, hash });
      setAmountXlm("");
      setDeliverable("");
      refresh();
    } catch (e) {
      setNotice({ kind: "error", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  /** Submit the proof for a milestone and let the contract decide. */
  async function settle(m: Milestone) {
    setBusy(true);
    setNotice(null);
    try {
      const body =
        m.kind === "preimage"
          ? { action: "settle-preimage", milestoneId: m.id, artifact: preimageExpect(proof.trim()).artifact }
          : m.kind === "ml-dsa-attestation"
          ? await (async () => {
              // Signed here, in this browser, with a post-quantum key that
              // never leaves the tab -- same as the ed25519 path below.
              const { signMlDsaAttestation, mlDsaKeyHash } = await mldsa();
              const id = artifactId(proof.trim());
              const digest = await (await fetch(`/api/digest?milestone=${m.id}&artifact=${id}`, { cache: "no-store" })).json();
              if (digest.error) throw new Error(digest.message ?? digest.error);
              const key = attestorKeyPairFor(m, attestor, mlDsaKeyHash);
              return {
                action: "settle-ml-dsa",
                milestoneId: m.id,
                artifact: id,
                publicKey: key.publicKey,
                signature: signMlDsaAttestation(key.secretKey, digest.digest),
              };
            })()
          : await (async () => {
              // The attestor signs here, in this browser. Its key never goes to a server.
              const id = artifactId(proof.trim());
              const digest = await (await fetch(`/api/digest?milestone=${m.id}&artifact=${id}`, { cache: "no-store" })).json();
              if (digest.error) throw new Error(digest.message ?? digest.error);
              return {
                action: "settle-attestation",
                milestoneId: m.id,
                artifact: id,
                signature: signAttestation(attestorKeyFor(m, attestor), digest.digest),
              };
            })();
      const { hash } = await runAction(wallet, body);
      setNotice({ kind: "ok", text: `Proof accepted. ${xlmFromStroops(m.amount)} XLM paid to the recipient.`, hash });
      setSettling(null);
      setProof("");
      refresh();
    } catch (e) {
      setNotice({ kind: "error", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {notice && <NoticeBar notice={notice} explorer={explorerUrl} onClose={() => setNotice(null)} />}

      <Panel
        title="Commit money to a deliverable"
        description="The amount is reserved and charged against the agent's limits straight away, so the contractor can see it is there. It pays out only when the proof arrives — and only ever to the recipient named here."
      >
        <div className="mb-5 flex flex-col rounded-lg border border-line p-0.5 text-[13px] sm:flex-row" role="group" aria-label="Kind of proof">
          {(
            [
              ["attestation", "Signed attestation"],
              ["preimage", "Secret artifact"],
              ["ml-dsa-attestation", "Post-quantum"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setKind(k)}
              aria-pressed={kind === k}
              className={`flex-1 rounded-md px-3 py-1.5 font-medium ${kind === k ? "bg-fg text-bg" : "text-mute hover:text-fg"}`}
            >
              {label}
            </button>
          ))}
        </div>

        <p className="mb-5 text-sm text-mute">
          {kind === "attestation" ? (
            <>
              An attestor you name signs the finished artifact — a CI bot signing a merged commit, an endpoint signing a receipt. The contract checks that
              signature, so the payment stands on someone&apos;s word that the work landed.
            </>
          ) : kind === "ml-dsa-attestation" ? (
            <>
              The same as a signed attestation, but the attestor signs with ML-DSA-65 — the lattice scheme NIST standardised in FIPS 204 — which the contract
              verifies on-chain under Protocol 30. For a key that has to vouch for work for years, and outlive a quantum attacker. The transaction itself is
              still signed with ed25519, as every Stellar transaction is.
            </>
          ) : (
            <>
              The contract stores only <span className="font-mono text-fg">sha256(artifact)</span>; presenting the artifact releases the money. No attestor
              needed — but be clear what it shows: that the sender knew the artifact, not that any work happened.
            </>
          )}
        </p>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Recipient">
            <input className={inputCls} value={recipient} onChange={(e) => setRecipient(e.target.value)} placeholder="contractor-1 or G…" />
          </Field>
          <Field label="Amount (XLM)">
            <input className={inputCls} value={amountXlm} onChange={(e) => setAmountXlm(e.target.value)} inputMode="decimal" placeholder="25" />
          </Field>
          <Field label="Deliverable" hint="Goes in the sealed receipt, for the auditor only.">
            <input className={inputCls} value={deliverable} onChange={(e) => setDeliverable(e.target.value)} placeholder="Ship the claim page" />
          </Field>
          {kind === "preimage" ? (
            <Field label="Artifact" hint="The exact text the payer will later present. Keep it secret until the work is done.">
              <input className={inputCls} value={artifact} onChange={(e) => setArtifact(e.target.value)} placeholder="pr-1234-merged" />
            </Field>
          ) : (
            <Field
              label="Attestor"
              hint={
                kind === "ml-dsa-attestation"
                  ? "Generated here, 1952 bytes. The secret key stays in this tab."
                  : "Generated here. The secret key stays in this tab."
              }
            >
              {attestor ? (
                <p className="truncate rounded-lg border border-line bg-raised px-3 py-2 font-mono text-xs text-mute" title={attestor.publicKey}>
                  {attestor.publicKey.slice(0, 24)}…
                </p>
              ) : (
                <Button
                  variant="ghost"
                  onClick={async () =>
                    setAttestor(
                      kind === "ml-dsa-attestation"
                        ? (await mldsa()).generateMlDsaAttestorKey()
                        : generateAttestorKey(),
                    )
                  }
                >
                  Generate an attestor key
                </Button>
              )}
            </Field>
          )}
        </div>

        {warning && (
          <p role="status" className="mt-4 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-fg">
            {warning}
          </p>
        )}

        <div className="mt-5 flex items-center gap-3">
          <Button onClick={create} busy={busy} disabled={!ready}>
            Commit {amount > 0 ? `${amount} XLM` : "funds"}
          </Button>
          <span className="text-xs text-dim">Reserved for 90 days, then reclaimable by the admin.</span>
        </div>
      </Panel>

      <Panel title="Milestones" description="Everything committed, and what each one is waiting for.">
        {app.milestones.length === 0 ? (
          <p className="text-sm text-mute">Nothing committed yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {app.milestones.map((m) => {
              const s = state(m);
              const canSettle = !m.settled && !m.closed && m.expires_at * 1000 > Date.now();
              return (
                <li key={m.id} className="py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-sm text-fg">
                        <span className="font-mono text-xs text-dim">#{m.id}</span>
                        <span className="font-semibold">{xlmFromStroops(m.amount)} XLM</span>
                        <span className="text-mute">to {m.recipient.slice(0, 6)}…</span>
                      </p>
                      <p className="mt-1 text-xs text-dim">
                        {m.kind === "attestation"
                          ? "Signed attestation"
                          : m.kind === "ml-dsa-attestation"
                            ? "Post-quantum attestation"
                            : "Secret artifact"}{" "}
                        · committed {day(m.timestamp)} · window to {day(m.expires_at)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusPill tone={s.tone}>{s.label}</StatusPill>
                      {canSettle && (
                        <Button variant="ghost" onClick={() => (setSettling(settling === m.id ? null : m.id), setProof(""))}>
                          {settling === m.id ? "Cancel" : "Submit proof"}
                        </Button>
                      )}
                    </div>
                  </div>

                  {m.settled && m.artifact !== ZERO && (
                    <p className="mt-2 text-xs text-ok">
                      Released by artifact <span className="font-mono">{m.artifact.slice(0, 16)}…</span>, recorded as receipt #{m.record_id}.
                    </p>
                  )}

                  {settling === m.id && (
                    <div className="mt-3 rounded-lg border border-line bg-raised p-3">
                      <Field
                        label={m.kind === "preimage" ? "The artifact" : "What the attestor is signing"}
                        hint={
                          m.kind === "preimage"
                            ? "The exact text this milestone was created with. Anything else is refused with error #26."
                            : "Any identifier for the finished work; it is hashed to 32 bytes and signed here in your browser."
                        }
                      >
                        <input className={inputCls} value={proof} onChange={(e) => setProof(e.target.value)} placeholder="pr-1234-merged" />
                      </Field>
                      <div className="mt-3 flex items-center gap-3">
                        <Button onClick={() => settle(m)} busy={busy} disabled={!proof.trim()}>
                          Submit the proof
                        </Button>
                        <span className="text-xs text-dim">The contract checks it. Anyone may submit; it can only pay {m.recipient.slice(0, 6)}….</span>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}

/**
 * The attestor key for a milestone. Only the key generated in this tab can
 * sign, which is the honest limit of a browser demo: a real attestor signs
 * where its key lives — in CI, or in the service issuing the receipt.
 */
function attestorKeyFor(m: Milestone, attestor: { secretKey: string; publicKey: string } | null): string {
  if (attestor && attestor.publicKey === m.expect) return attestor.secretKey;
  throw new Error(
    "This milestone's attestor key was generated in another tab or session, so nothing here can sign for it. Create a milestone in this tab to try the flow end to end.",
  );
}

/**
 * The same lookup for a post-quantum milestone, which commits to the hash of
 * the attestor key rather than the key, so the comparison has to hash first.
 */
function attestorKeyPairFor(
  m: Milestone,
  attestor: { secretKey: string; publicKey: string } | null,
  keyHash: (publicKey: string) => string,
): { secretKey: string; publicKey: string } {
  if (attestor && keyHash(attestor.publicKey) === m.expect) return attestor;
  throw new Error(
    "This milestone names a post-quantum attestor whose key was generated in another tab or session, so nothing here can sign for it. Create one in this tab to try the flow end to end.",
  );
}
