"use client";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { AppState } from "./types";

/**
 * One reader for the whole app, mounted once in the root layout.
 *
 * Reading the console state costs about a dozen contract simulations, so doing
 * it on a timer -- once per component, every fifteen seconds, whether or not
 * anything happened -- is most of the waiting a visitor used to do. Instead one
 * provider holds the state and every panel reads from it, and between reads it
 * asks `/api/changes` the cheap question: has the contract emitted anything
 * since the ledger we last read at? Only a yes costs a full read.
 *
 * It lives in the root layout rather than in each page because the provider is
 * what holds the answer: mounted per page, walking from the landing page to the
 * console to the docs and back threw the state away and paid for it again each
 * time, which is the loading that greeted you on every click. Above the router
 * it survives navigation, so the second visit to a page renders from what is
 * already in memory and only asks whether it went stale.
 *
 * Three things also trigger a read, because waiting for a probe would feel
 * broken: your own action finishing (`refresh`), returning to a tab that was
 * hidden, and a slow heartbeat that catches the two changes the event stream
 * cannot see -- a treasury deposit or withdrawal, which settles through the
 * token contract without an event of its own.
 */

/** How often to ask whether anything changed. */
const PROBE_MS = 10_000;
/** How often to re-read regardless, for changes no event covers. */
const HEARTBEAT_MS = 180_000;

/** Routes that show contract state. Elsewhere we hold what we have and stop
 *  asking: a docs reader should not be polling Stellar every ten seconds. */
const LIVE = (path: string) => path === "/" || path.startsWith("/console");

export type AppStateValue = {
  state: AppState | null;
  error: string | null;
  /** Read everything now; resolves when the state has been replaced. */
  refresh: () => Promise<void>;
  /** A full read is in flight. */
  loading: boolean;
  /** The clock time of the last successful read. */
  readAt: number | null;
  /** The ledger that read was taken at. */
  ledger: number | null;
};

const Ctx = createContext<AppStateValue | null>(null);

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [readAt, setReadAt] = useState<number | null>(null);
  const [ledgerShown, setLedgerShown] = useState<number | null>(null);

  // Kept in refs so the polling effect never has to be torn down and rebuilt:
  // the ledger moves on every read, and restarting the timers each time would
  // mean the probe never fires on a slow connection. `lastFull` is a ref for
  // the same reason -- it has to outlive a walk through the docs, or coming
  // back would look like a first visit and pay for a full read.
  const ledger = useRef<number | null>(null);
  const reading = useRef(false);
  const lastFull = useRef(0);

  const live = LIVE(usePathname());

  /**
   * `fresh` marks a read that must not be served from a cache: the state after
   * your own action. An ordinary read may come from the CDN, which is what
   * makes a first paint quick.
   */
  const read = useCallback(async (fresh = false) => {
    if (reading.current) return;
    reading.current = true;
    lastFull.current = Date.now();
    setLoading(true);
    try {
      const res = await fetch(fresh ? "/api/state?fresh=1" : "/api/state", {
        cache: fresh ? "no-store" : "default",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? "Testnet did not answer");
      setState(json);
      setError(null);
      setReadAt(Date.now());
      if (typeof json.ledger === "number") {
        ledger.current = json.ledger;
        setLedgerShown(json.ledger);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      reading.current = false;
      setLoading(false);
    }
  }, []);

  /** After your own action: skip every cache, yours and the CDN's. */
  const refresh = useCallback(() => read(true), [read]);

  useEffect(() => {
    if (!live) return;
    let mounted = true;

    const probe = async () => {
      if (!mounted || document.visibilityState === "hidden" || reading.current) return;
      if (ledger.current === null || Date.now() - lastFull.current >= HEARTBEAT_MS) {
        await read();
        return;
      }
      try {
        const res = await fetch(`/api/changes?since=${ledger.current}`, { cache: "no-store" });
        if (!res.ok) return; // A failed probe is not news; the heartbeat still runs.
        const { changed, ledger: now } = await res.json();
        if (!mounted) return;
        if (changed) await read();
        else if (typeof now === "number") ledger.current = now;
      } catch {
        // Offline or the link dropped. Leave the last good state on screen.
      }
    };

    // Arriving with state already in hand: show it and just ask if it is stale.
    void probe();

    const id = setInterval(probe, PROBE_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void probe();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      mounted = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [read, live]);

  return (
    <Ctx.Provider value={{ state, error, refresh, loading, readAt, ledger: ledgerShown }}>{children}</Ctx.Provider>
  );
}

/** The shared contract state. Must be used inside an AppStateProvider. */
export function useAppState(): AppStateValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAppState needs an <AppStateProvider> above it");
  return v;
}
