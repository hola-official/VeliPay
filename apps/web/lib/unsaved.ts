/**
 * A single place to ask "is it safe to throw away what is on screen?"
 *
 * Claim links are the one thing in this app that exists nowhere else. The
 * claim key's seed is generated in the browser and only its public half is
 * ever sent anywhere, so a link that is not copied before the view goes away
 * is gone for good: the slot becomes unclaimable by everyone, including the
 * employer, until the batch expires 30 days later.
 *
 * Three different things can throw that view away, and only one of them is a
 * page unload:
 *
 *   1. closing or reloading the tab      -> beforeunload
 *   2. "Create another sealed batch"     -> in-component
 *   3. switching console section         -> the component simply unmounts,
 *                                           because sections are client state
 *
 * beforeunload covers only the first. This registry covers the other two
 * without the console page needing to know anything about sealed batches.
 */

type Guard = () => string | null;

let guard: Guard | null = null;

/** Register (or clear, with null) the question to ask before discarding. */
export function setUnsavedGuard(g: Guard | null) {
  guard = g;
}

/**
 * Returns true if it is safe to proceed. Asks the person when it is not.
 * Deliberately a plain confirm(): this is a last-ditch interruption, and it
 * must work even if the app's own UI is mid-transition.
 */
export function confirmDiscard(): boolean {
  const message = guard?.();
  if (!message) return true;
  return window.confirm(message);
}
