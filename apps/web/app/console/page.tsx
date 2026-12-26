"use client";
import Link from "next/link";
import { confirmDiscard } from "@/lib/unsaved";
import { useEffect, useState } from "react";
import { Mark } from "@/components/brand";
import { Admin } from "@/components/console/Admin";
import { Auditor } from "@/components/console/Auditor";
import { Explorer } from "@/components/console/Explorer";
import { TabIndicator } from "@/components/motion";
import { Waiting } from "@/components/console/Waiting";
import { Overview } from "@/components/console/Overview";
import { Milestones } from "@/components/console/Milestones";
import { Payouts } from "@/components/console/Payouts";
import { ExtLink, Freshness } from "@/components/ui";
import { short } from "@/lib/format";
import type { Wallet } from "@/lib/types";
import { useAppState } from "@/lib/state";
import { connectFreighter } from "@/lib/wallet";

const SECTIONS = [
  { id: "overview", label: "Overview", short: "Overview", title: "Overview", lead: "Treasury, the agent's budget and its spending limits." },
  { id: "payouts", label: "Payouts", short: "Payouts", title: "Payouts", lead: "Pay contractors from the treasury, within the agent's limits." },
  { id: "milestones", label: "Milestones", short: "Milestones", title: "Pay on proof", lead: "Commit money to a deliverable; the contract releases it when the proof arrives." },
  { id: "explorer", label: "Public explorer", short: "Explorer", title: "Public explorer", lead: "Every payout, as anyone reading Stellar sees it." },
  { id: "auditor", label: "Auditor", short: "Auditor", title: "Auditor", lead: "Open the sealed receipts and export the books." },
  { id: "admin", label: "Admin", short: "Admin", title: "Admin", lead: "Recover the treasury, rotate the auditor key, choose the currencies, reclaim what expired." },
] as const;
type Section = (typeof SECTIONS)[number]["id"];
const LEGACY: Record<string, Section> = { employer: "overview" };

function Icon({ id }: { id: Section }) {
  const d = {
    overview: "M3 3h6v6H3zM11 3h6v4h-6zM11 9h6v8h-6zM3 11h6v6H3z",
    payouts: "M3 10h14M12 5l5 5-5 5",
    milestones: "M4 17V4m0 0 9 2.5L4 9m2 8h12M8.5 13.5 11 16l4.5-5",
    explorer: "M3 5h14M3 10h14M3 15h9",
    auditor: "M10 3 4 5.5v4.2c0 3.4 2.5 6.3 6 7.3 3.5-1 6-3.9 6-7.3V5.5zM7.5 10l1.8 1.8L13 8",
    admin: "M10 2.5 3.5 6v8L10 17.5 16.5 14V6zM10 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
  }[id];
  return (
    <svg viewBox="0 0 20 20" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}


export default function ConsolePage() {
  const { state, error, refresh, loading, readAt } = useAppState();
  const [section, setSection] = useState<Section>("overview");
  const [wallet, setWallet] = useState<Wallet>({ mode: "demo" });
  const [walletError, setWalletError] = useState<string | null>(null);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab") ?? "";
    const s = LEGACY[t] ?? t;
    if (SECTIONS.some((x) => x.id === s)) setSection(s as Section);
  }, []);

  function go(s: Section) {
    // Sections are client state, so leaving one unmounts it and takes
    // anything it was holding with it. Claim links exist nowhere else.
    if (!confirmDiscard()) return;
    setSection(s);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", s);
    url.searchParams.delete("demo");
    window.history.replaceState(null, "", url);
    window.scrollTo({ top: 0 });
  }

  async function useFreighter() {
    setWalletError(null);
    try {
      setWallet({ mode: "freighter", address: await connectFreighter() });
    } catch (e) {
      setWalletError((e as Error).message);
    }
  }

  const current = SECTIONS.find((s) => s.id === section)!;

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="border-b border-line bg-raised lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:border-r lg:border-b-0">
        <div className="flex items-center justify-between px-4 py-4 lg:px-5 lg:py-5">
          <Link href="/" className="inline-flex items-center gap-2 text-[17px] font-semibold tracking-tight text-fg">
            <Mark />
            VeilPay
          </Link>
          <span className="rounded-md border border-line px-2 py-0.5 text-xs text-mute lg:hidden">Testnet</span>
        </div>
        <nav aria-label="Console" className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:px-3 lg:pb-0">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              onClick={() => go(s.id)}
              aria-current={section === s.id ? "page" : undefined}
              className={`relative flex items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                section === s.id ? "bg-card text-fg" : "text-mute hover:bg-card/60 hover:text-fg"
              }`}
            >
              {section === s.id && <TabIndicator id="console-section" />}
              <span className="hidden sm:inline-flex"><Icon id={s.id} /></span>
              <span className="sm:hidden">{s.short}</span>
              <span className="hidden sm:inline">{s.label}</span>
            </button>
          ))}
        </nav>
        <div className="mt-auto hidden space-y-1 border-t border-line px-5 py-4 text-xs text-dim lg:block">
          <Link href="/docs" className="mb-2 block text-sm text-mute hover:text-fg">Docs</Link>
          <p className="flex items-center gap-1.5 text-mute">
            <span className={`size-1.5 rounded-full ${state ? "bg-ok pulse-dot" : "bg-dim"}`} aria-hidden />
            {state ? "Connected to Stellar Testnet" : error ? "Testnet not answering" : "Connecting…"}
          </p>
          {state && (
            <ExtLink href={`${state.explorerUrl}/contract/${state.contractId}`} className="font-mono">
              {short(state.contractId, 6)}
            </ExtLink>
          )}
        </div>
      </aside>

      <div className="min-w-0">
        <header className="flex flex-col gap-4 border-b border-line px-4 py-5 sm:px-8 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="text-[1.65rem] leading-tight font-semibold tracking-[-0.03em] text-fg">{current.title}</h1>
            <p className="mt-1.5 max-w-[58ch] text-sm leading-relaxed text-mute">{current.lead}</p>
          </div>
          <div className="flex flex-col gap-2 md:items-end">
            <Freshness readAt={readAt} loading={loading} onRefresh={() => void refresh()} />
            <div className="flex w-full flex-col rounded-[var(--radius-control)] border border-line p-0.5 text-[13px] sm:flex-row md:w-auto" role="group" aria-label="Sign transactions with">
              <button
                onClick={() => setWallet({ mode: "demo" })}
                disabled={state ? !state.demo.wallet : false}
                aria-pressed={wallet.mode === "demo"}
                className={`flex-1 rounded-md px-3 py-1.5 font-medium whitespace-nowrap md:flex-none ${wallet.mode === "demo" ? "bg-fg text-bg" : "text-mute hover:text-fg"}`}
              >
                Use Pre-Funded Testnet Demo Wallet
              </button>
              <button
                onClick={useFreighter}
                aria-pressed={wallet.mode === "freighter"}
                className={`flex-1 rounded-md px-3 py-1.5 font-medium whitespace-nowrap md:flex-none ${wallet.mode === "freighter" ? "bg-fg text-bg" : "text-mute hover:text-fg"}`}
              >
                {wallet.mode === "freighter" ? `Freighter ${short(wallet.address)}` : "Connect Freighter"}
              </button>
            </div>
            {walletError ? <p role="alert" className="text-xs text-bad">{walletError}</p> : <p className="text-xs text-dim">Testnet only. No real funds.</p>}
          </div>
        </header>

        <main className="px-4 py-6 sm:px-8 sm:py-8">
          {error && state && (
            <p role="status" className="mb-6 rounded-[var(--radius-sheet)] border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">
              Lost contact with Stellar Testnet ({error}). Showing the last state read; retrying every 15 seconds.
            </p>
          )}
          {!state ? (
            <Waiting error={error} />
          ) : section === "overview" ? (
            <Overview state={state} wallet={wallet} refresh={refresh} go={go} />
          ) : section === "payouts" ? (
            <Payouts state={state} wallet={wallet} refresh={refresh} />
          ) : section === "milestones" ? (
            <Milestones state={state} wallet={wallet} refresh={refresh} />
          ) : section === "explorer" ? (
            <Explorer state={state} />
          ) : section === "admin" ? (
            <Admin state={state} wallet={wallet} refresh={refresh} />
          ) : (
            <Auditor state={state} />
          )}
        </main>
      </div>
    </div>
  );
}
