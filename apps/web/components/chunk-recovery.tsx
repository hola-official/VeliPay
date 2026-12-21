"use client";
import { useEffect } from "react";

/**
 * Recover a tab left open across a deployment.
 *
 * Pages here load some code lazily -- the claim page pulls the Stellar SDK in
 * only when you actually claim -- and each build gives those chunks new names.
 * So a tab opened before a deploy asks for a file the new build does not have,
 * and the button appears to do nothing while the console says the chunk failed
 * to load. Nothing is wrong with the page; it is simply out of date.
 *
 * Vercel's Skew Protection keeps pinned clients on the deployment they started
 * with, which fixes this where it is enabled. This is the belt to that's
 * braces: it covers a self-hosted run, and a tab that was open across the
 * switch. One reload replaces the stale page, and the flag keeps it to one, so
 * a chunk that is genuinely missing cannot put the tab in a reload loop.
 */
const FLAG = "veilpay:reloaded-for-stale-chunk";

const STALE =
  /loading chunk|failed to load chunk|chunkloaderror|loading css chunk|dynamically imported module|importing a module script failed/i;

export function ChunkRecovery() {
  useEffect(() => {
    // We got here and stayed: whatever reload happened, it worked. Clear the
    // flag after a moment so a later deploy can be recovered from too.
    const settle = setTimeout(() => sessionStorage.removeItem(FLAG), 10_000);

    const recover = (message?: unknown) => {
      if (typeof message !== "string" || !STALE.test(message)) return;
      if (sessionStorage.getItem(FLAG)) return;
      sessionStorage.setItem(FLAG, "1");
      location.reload();
    };

    const onError = (e: ErrorEvent) => recover(e.message);
    const onRejection = (e: PromiseRejectionEvent) => recover((e.reason as Error | undefined)?.message);

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      clearTimeout(settle);
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}
