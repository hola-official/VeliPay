/**
 * The employer's claim master: one 32-byte secret that regenerates every
 * claim key and blinding this browser has ever derived.
 *
 * Why it lives in localStorage. The alternative is a server, and a server
 * that holds this could rebuild and spend every claim link the employer ever
 * issued -- which is exactly the power the design refuses to concentrate
 * anywhere. Keeping it on the device means it is never transmitted, and the
 * cost is honest and worth stating in the UI: anyone with the device, or with
 * script execution on this origin, can read it. It is a convenience key for
 * recovering links, not a treasury key -- it cannot move money that is not
 * already promised to a slot it derived.
 *
 * It is shown once on creation and downloadable at any time, because a master
 * that only exists in one browser profile has merely moved the single point
 * of failure rather than removed it.
 */
const KEY = "veilpay.claim-master.v1";

export function loadMaster(): string | null {
  if (typeof window === "undefined") return null;
  const v = window.localStorage.getItem(KEY);
  return v && /^[0-9a-f]{64}$/i.test(v) ? v.toLowerCase() : null;
}

export function saveMaster(master: string) {
  if (!/^[0-9a-f]{64}$/i.test(master)) throw new Error("a claim master is 64 hex characters");
  window.localStorage.setItem(KEY, master.toLowerCase());
}

export function forgetMaster() {
  window.localStorage.removeItem(KEY);
}

/** Downloads the master, so it survives this browser profile. */
export function downloadMaster(master: string) {
  const body = [
    "VeilPay claim master — TESTNET",
    "",
    master,
    "",
    "This one secret regenerates every claim link sealed with it.",
    "Anyone who holds it can rebuild those links and claim any slot that is",
    "still unclaimed. Store it like a private key. It cannot be re-derived.",
    "",
    "To recover links: console -> Payouts -> Sealed -> Recover claim links.",
  ].join("\n");
  const url = URL.createObjectURL(new Blob([body], { type: "text/plain" }));
  Object.assign(document.createElement("a"), { href: url, download: "veilpay-claim-master.txt" }).click();
  URL.revokeObjectURL(url);
}

/**
 * The id the next sealed batch is expected to get, which is what the claim
 * keys are derived under. Ids are assigned from the batch count, so the next
 * one is the highest seen plus one. Recovery does not depend on this being
 * right -- it scans and checks candidates against the chain -- so a stale
 * read costs nothing.
 */
export function nextBatchRef(sealed: readonly { id: number }[]): number {
  return sealed.length ? Math.max(...sealed.map((b) => b.id)) + 1 : 0;
}
