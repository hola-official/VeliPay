"use client";
import { useCallback, useEffect, useState } from "react";
import { Auditor } from "@/components/Auditor";
import { Employer } from "@/components/Employer";
import { Explorer } from "@/components/Explorer";
import { short } from "@/lib/format";
import type { AppState, Wallet } from "@/lib/types";
import { connectFreighter } from "@/lib/wallet";

const TABS = [
  { id: "employer", label: "Employer & Agent Policy", short: "Employer" },
  { id: "explorer", label: "Public Explorer", short: "Explorer" },
  { id: "auditor", label: "Auditor Portal", short: "Auditor" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export default function Home() {
  const [tab, setTab] = useState<Tab>("employer");
  const [state, setState] = useState<AppState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [wallet, setWallet] = useState<Wallet>({ mode: "demo" });
  const [walletError, setWalletError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? "failed to load");
      setState(json);
      setLoadError(null);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (TABS.some((x) => x.id === t)) setTab(t as Tab);
  }, []);

  const selectTab = (t: Tab) => {
    setTab(t);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", t);
    url.searchParams.delete("demo");
    window.history.replaceState(null, "", url);
  };

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 15000);
    return () => clearInterval(id);
  }, [refresh]);

  async function useFreighter() {
    setWalletError(null);
    try {
      setWallet({ mode: "freighter", address: await connectFreighter() });
    } catch (e) {
      setWalletError((e as Error).message);
    }
  }

  return (
    <main className="mx-auto max-w-6xl overflow-x-hidden px-4 py-8 sm:px-6">
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Veil<span className="text-ok">Pay</span></h1>
          <p className="text-sm text-gray-400">Policy-capped payroll and agent payouts on Stellar, with auditor-only receipts.</p>
          {state && (
            <a className="font-mono text-xs text-gray-500 hover:text-ok" href={`${state.explorerUrl}/contract/${state.contractId}`} target="_blank" rel="noreferrer">
              Testnet contract {short(state.contractId, 6)} ↗
            </a>
          )}
        </div>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <div className="flex w-full flex-col gap-1 rounded-lg border border-line p-1 text-xs sm:w-auto sm:flex-row">
            <button
              className={`rounded-md px-3 py-1.5 font-semibold ${wallet.mode === "demo" ? "bg-ok text-black" : "text-gray-300"}`}
              onClick={() => setWallet({ mode: "demo" })}
              disabled={state ? !state.demo.wallet : false}
            >
              Use Pre-Funded Testnet Demo Wallet
            </button>
            <button className={`rounded-md px-3 py-1.5 font-semibold ${wallet.mode === "freighter" ? "bg-ok text-black" : "text-gray-300"}`} onClick={useFreighter}>
              {wallet.mode === "freighter" ? `Freighter ${short(wallet.address)}` : "Connect Freighter"}
            </button>
          </div>
          {walletError && <p className="text-xs text-bad">{walletError}</p>}
          <p className="text-[11px] text-gray-500">Testnet only. No real funds.</p>
        </div>
      </header>

      <nav className="mb-6 flex gap-1 overflow-x-auto border-b border-line" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => selectTab(t.id)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium whitespace-nowrap ${tab === t.id ? "border-ok text-white" : "border-transparent text-gray-400 hover:text-gray-200"}`}
          >
            <span className="hidden sm:inline">{t.label}</span>
            <span className="sm:hidden">{t.short}</span>
          </button>
        ))}
      </nav>

      {loadError && <p className="mb-4 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">Could not reach Stellar Testnet: {loadError}. Retrying…</p>}
      {!state ? (
        !loadError && <p className="text-gray-500">Loading live contract state…</p>
      ) : tab === "employer" ? (
        <Employer state={state} wallet={wallet} refresh={refresh} />
      ) : tab === "explorer" ? (
        <Explorer state={state} />
      ) : (
        <Auditor state={state} />
      )}
    </main>
  );
}
