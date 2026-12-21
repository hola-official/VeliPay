"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { decodeClaimLink, type ClaimSecret } from "@veilpay/sdk/claim";
import { Mark } from "@/components/brand";
import { Button, ExtLink, inputCls, Veil } from "@/components/ui";
import { ClaimError, linkMatchesChain, slotStatus, sponsoredCreate, submitClaim, type SlotStatus } from "@/lib/claim";
import { short, when, xlmFromStroops } from "@/lib/format";
import { createPasskey, passkeySupported, rememberedPasskey, unlockPasskey, type PasskeyWallet } from "@/lib/passkey";
import { connectFreighter } from "@/lib/wallet";

const PASSPHRASE = "Test SDF Network ; September 2015";
type Dest = "passkey" | "freighter" | "address";
type Phase = { step: "idle" } | { step: "working"; text: string } | { step: "done"; hash: string; to: string; accountHash?: string } | { step: "error"; text: string; hint?: string };

export default function ClaimPage() {
  const [link, setLink] = useState<{ slotId: number; secret: ClaimSecret } | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [status, setStatus] = useState<SlotStatus | null>(null);
  const [dest, setDest] = useState<Dest>("passkey");
  const [pk, setPk] = useState<PasskeyWallet | null>(null);
  const [freighter, setFreighter] = useState<string | null>(null);
  const [pasted, setPasted] = useState("");
  const [phase, setPhase] = useState<Phase>({ step: "idle" });
  const [canPasskey, setCanPasskey] = useState(true);
  const [remembered, setRemembered] = useState<ReturnType<typeof rememberedPasskey>>(null);

  useEffect(() => {
    setCanPasskey(passkeySupported());
    setRemembered(rememberedPasskey());
    if (!passkeySupported()) setDest("freighter");
    try {
      const l = decodeClaimLink(window.location.hash);
      setLink(l);
      slotStatus(l.slotId).then(setStatus, (e) => setLinkError((e as Error).message));
    } catch (e) {
      setLinkError(window.location.hash ? (e as Error).message : "Open the claim link you were sent. It ends in a long code after #.");
    }
  }, []);

  const verified = link && status ? linkMatchesChain(link.secret, status.slot.commitment) : null;
  const expired = status ? status.batch.closed || Date.now() / 1000 > status.batch.expiresAt : false;
  const to = dest === "passkey" ? pk?.address : dest === "freighter" ? freighter : /^G[A-Z2-7]{55}$/.test(pasted.trim()) ? pasted.trim() : null;
  const amount = link ? xlmFromStroops(link.secret.amount) : "";

  async function wallet(kind: "create" | "unlock") {
    setPhase({ step: "idle" });
    try {
      setPk(kind === "create" ? await createPasskey() : await unlockPasskey(remembered?.credentialId));
    } catch (e) {
      setPhase({ step: "error", text: (e as Error).name === "NotAllowedError" ? "The passkey prompt was dismissed." : (e as Error).message });
    }
  }

  async function claim() {
    if (!link || !status || !to) return;
    try {
      let accountHash: string | undefined;
      const s = await slotStatus(link.slotId, to);
      if (!s.toExists) {
        if (dest !== "passkey" || !pk) throw new ClaimError("That address has no Stellar account yet. Fund it first, or claim to a passkey wallet, which is created for you.");
        setPhase({ step: "working", text: "Creating your account. The reserve is sponsored." });
        accountHash = (await sponsoredCreate(link.slotId, to, pk.seed, PASSPHRASE)) ?? undefined;
      }
      setPhase({ step: "working", text: "Signing the claim on this device and submitting it. The fee is paid for you." });
      const hash = await submitClaim(status.contractId, link.slotId, to, link.secret);
      setPhase({ step: "done", hash, to, accountHash });
      setStatus(await slotStatus(link.slotId));
    } catch (e) {
      setPhase({ step: "error", text: (e as Error).message, hint: (e as ClaimError).hint });
    }
  }

  const explorer = status?.explorerUrl ?? "https://stellar.expert/explorer/testnet";

  return (
    <div className="mx-auto flex min-h-screen max-w-xl flex-col px-4 py-8 sm:py-14">
      <header className="flex items-center justify-between">
        <Link href="/" className="inline-flex items-center gap-2 text-[17px] font-semibold tracking-tight text-fg"><Mark />VeilPay</Link>
        <span className="rounded-md border border-line px-2 py-0.5 text-xs text-mute">Testnet</span>
      </header>

      <main className="mt-10 flex-1">
        {linkError ? (
          <section className="rounded-[var(--radius-sheet)] border border-line bg-card p-6">
            <h1 className="text-xl font-semibold text-fg">This link can't be used</h1>
            <p className="mt-2 text-sm text-mute">{linkError}</p>
          </section>
        ) : !link || !status ? (
          <p className="text-mute">Reading this payment on Stellar Testnet…</p>
        ) : (
          <>
            <p className="text-sm text-mute">Payment from batch #{status.batch.id}</p>
            <h1 className="tnum mt-2 font-mono text-5xl font-medium tracking-tight text-fg">
              {amount}<span className="ml-2 text-xl text-mute">XLM</span>
            </h1>
            <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
              <Veil commitment={status.slot.commitment} plain={verified ? `${amount} XLM` : undefined} delay={300} />
              <span className="text-dim">
                {verified ? "Matches the commitment on-chain" : "Does not match the commitment on-chain"}
              </span>
            </div>

            {status.slot.claimed && phase.step !== "done" ? (
              <Box tone="mute" title="Already claimed">This payment was claimed, and each link works once. If you just claimed it and saw a network error, the claim went through: check the receiving account on Stellar Expert.</Box>
            ) : expired ? (
              <Box tone="mute" title="Expired">The 30-day claim window closed on {when(status.batch.expiresAt)}. Ask the sender to pay again.</Box>
            ) : !verified ? (
              <Box tone="bad" title="Damaged link">The amount in this link does not match the sealed payment. Ask the sender for the link again.</Box>
            ) : phase.step === "done" ? (
              <section className="mt-8 rounded-[var(--radius-sheet)] border border-ok/30 bg-ok/5 p-6">
                <h2 className="text-lg font-semibold text-ok">Received</h2>
                <p className="mt-1 text-sm text-fg">{amount} XLM is in <span className="font-mono">{short(phase.to, 6)}</span>.</p>
                <ul className="mt-4 space-y-1.5 text-sm">
                  {phase.accountHash && <li><ExtLink href={`${explorer}/tx/${phase.accountHash}`} className="text-mute">Account created (sponsored)</ExtLink></li>}
                  <li><ExtLink href={`${explorer}/tx/${phase.hash}`} className="text-mute">Claim transaction</ExtLink></li>
                  <li><ExtLink href={`${explorer}/account/${phase.to}`} className="text-mute">Your account</ExtLink></li>
                </ul>
                {dest === "passkey" && <p className="mt-4 text-xs text-dim">Your passkey opens this account again on any device it syncs to. Come back to this page and choose “Use my passkey”.</p>}
              </section>
            ) : (
              <section className="mt-8 rounded-[var(--radius-sheet)] border border-line bg-card">
                <div className="border-b border-line px-5 py-4">
                  <h2 className="text-[15px] font-semibold text-fg">Where should it go?</h2>
                  <p className="mt-0.5 text-sm text-mute">{status.sponsor ? "No fee. VeilPay pays the network fee for you." : "Gasless claims are off on this server."}</p>
                </div>
                <div className="flex gap-1 border-b border-line p-1.5 text-[13px]" role="tablist" aria-label="Destination">
                  {(["passkey", "freighter", "address"] as const).map((d) => (
                    <button key={d} role="tab" aria-selected={dest === d} disabled={d === "passkey" && !canPasskey} onClick={() => setDest(d)}
                      className={`flex-1 rounded-md px-2 py-1.5 font-medium disabled:opacity-40 ${dest === d ? "bg-raised text-fg ring-1 ring-line" : "text-mute hover:text-fg"}`}>
                      {d === "passkey" ? "Passkey wallet" : d === "freighter" ? "Freighter" : "Stellar address"}
                    </button>
                  ))}
                </div>
                <div className="space-y-4 p-5">
                  {dest === "passkey" && (
                    pk ? (
                      <p className="text-sm text-mute">Wallet ready: <span className="font-mono text-fg">{short(pk.address, 6)}</span></p>
                    ) : (
                      <>
                        <p className="text-sm leading-relaxed text-mute">Your device's passkey (Face ID, Touch ID, Windows Hello or a security key) becomes a Stellar wallet. No app and no seed phrase. The account is created for you.</p>
                        <div className="flex flex-wrap gap-2">
                          <Button onClick={() => wallet("create")}>Create a passkey wallet</Button>
                          <Button variant="ghost" onClick={() => wallet("unlock")}>{remembered ? `Use my passkey (${short(remembered.address)})` : "Use an existing passkey"}</Button>
                        </div>
                      </>
                    )
                  )}
                  {dest === "freighter" && (
                    freighter ? <p className="text-sm text-mute">Connected: <span className="font-mono text-fg">{short(freighter, 6)}</span></p> : (
                      <Button variant="ghost" onClick={async () => { try { setFreighter(await connectFreighter()); } catch (e) { setPhase({ step: "error", text: (e as Error).message }); } }}>Connect Freighter</Button>
                    )
                  )}
                  {dest === "address" && (
                    <input className={inputCls} placeholder="G… address of an existing Testnet account" value={pasted} onChange={(e) => setPasted(e.target.value)} aria-label="Stellar address" spellCheck={false} />
                  )}
                  <Button className="w-full" disabled={!to || !status.sponsor} busy={phase.step === "working"} busyText={phase.step === "working" ? phase.text : undefined} onClick={claim}>
                    Claim {amount} XLM
                  </Button>
                  {phase.step === "error" && (
                    <p role="alert" className="text-sm text-bad">{phase.text}{phase.hint && <span className="mt-1 block text-mute">{phase.hint}</span>}</p>
                  )}
                </div>
              </section>
            )}

            <section className="mt-8 space-y-2 text-sm leading-relaxed text-dim">
              <h2 className="font-medium text-mute">What becomes public when you claim</h2>
              <p>The amount and your receiving address appear in the transfer, and the chain shows that this address claimed slot #{status.slot.id} of batch #{status.batch.id}. Your name, role and invoice never appear on-chain; only the employer's auditor can read them.</p>
              <p>Anyone holding this link can claim it, so do not forward it. The secret after # is never sent to VeilPay's server; your browser signs the claim itself.</p>
            </section>
          </>
        )}
      </main>
    </div>
  );
}

function Box({ tone, title, children }: { tone: "mute" | "bad"; title: string; children: React.ReactNode }) {
  return (
    <section className={`mt-8 rounded-[var(--radius-sheet)] border p-6 ${tone === "bad" ? "border-bad/40 bg-bad/5" : "border-line bg-card"}`}>
      <h2 className={`text-lg font-semibold ${tone === "bad" ? "text-bad" : "text-fg"}`}>{title}</h2>
      <p className="mt-1 text-sm text-mute">{children}</p>
    </section>
  );
}
