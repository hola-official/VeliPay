"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { AppState } from "./types";

/**
 * One reader for the whole app.
 *
 * Reading the console state costs about a dozen contract simulations, so doing
 * it on a timer -- once per component, every fifteen seconds, whether or not
 * anything happened -- is most of the waiting a visitor used to do. Instead one
 * provider holds the state and every panel reads from it, and between reads it
 * asks `/api/changes` the cheap question: has the contract emitted anything
 * since the ledger we last read at? Only a yes costs a full read.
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

  // Kept in refs so the polling effect never has to be torn down and rebuilt:
  // the ledger moves on every read, and restarting the timers each time would
  // mean the probe never fires on a slow connection.
  const ledger = useRef<number | null>(null);
  const reading = useRef(false);
  const [ledgerShown, setLedgerShown] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    if (reading.current) return;
    reading.current = true;
    setLoading(true);
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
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

  useEffect(() => {
    let live = true;
    let lastFull = 0;

    const read = async () => {
      lastFull = Date.now();
      await refresh();
    };

    const probe = async () => {
      if (!live || document.visibilityState === "hidden" || reading.current) return;
      if (Date.now() - lastFull >= HEARTBEAT_MS || ledger.current === null) {
        await read();
        return;
      }
      try {
        const res = await fetch(`/api/changes?since=${ledger.current}`, { cache: "no-store" });
        if (!res.ok) return; // A failed probe is not news; the heartbeat still runs.
        const { changed, ledger: now } = await res.json();
        if (!live) return;
        if (changed) await read();
        else if (typeof now === "number") ledger.current = now;
      } catch {
        // Offline or the link dropped. Leave the last good state on screen.
      }
    };

    void read();
    const id = setInterval(probe, PROBE_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void probe();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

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
