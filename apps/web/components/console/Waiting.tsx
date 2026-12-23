/**
 * The console's shape before the first read lands.
 *
 * Not a spinner: the point is that the page is already here and only the
 * figures are missing, so the layout stands exactly where it will stand a
 * moment later and nothing jumps when the numbers arrive. After the first read
 * this is never seen again -- the state now lives above the router, so moving
 * between the ledger, the docs and back renders from memory.
 */
export function Waiting({ error }: { error: string | null }) {
  if (error) {
    return (
      <div className="sheet px-5 py-12 text-center">
        <p className="t-body text-fg">Stellar Testnet did not answer.</p>
        <p className="mt-2 text-sm text-mute">{error}</p>
        <p className="mt-1 text-sm text-dim">Trying again every ten seconds.</p>
      </div>
    );
  }
  return (
    <div className="space-y-5" aria-busy="true" aria-live="polite">
      <span className="sr-only">Reading the contract on Stellar Testnet.</span>
      <div className="sheet-band grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-sheet)] sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="bg-card px-5 py-6">
            <Bar className="h-7 w-24" />
            <Bar className="mt-3 h-3 w-16" />
          </div>
        ))}
      </div>
      <div className="sheet">
        <div className="sheet-band px-5 py-3">
          <Bar className="h-4 w-28" />
        </div>
        <div className="rows">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center gap-4 px-5 py-4">
              <div className="h-9 w-9 shrink-0 rounded-[var(--radius-control)] bg-raised" />
              <div className="min-w-0 flex-1">
                <Bar className="h-4 w-40" />
                <Bar className="mt-2 h-3 w-24" />
              </div>
              <Bar className="h-5 w-20" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** One placeholder. The pulse is the only thing moving, and it respects
 *  prefers-reduced-motion through the utility in globals.css. */
function Bar({ className }: { className: string }) {
  return <div className={`rounded bg-raised ${className}`} />;
}
