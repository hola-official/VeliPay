"use client";
import { useCallback, useEffect, useState } from "react";
import { fmtXlm, toStroops, xlmFromStroops } from "@/lib/format";
import type { AppState, Wallet } from "@/lib/types";
import { runAction } from "@/lib/wallet";
import { LOCAL_CURRENCIES } from "@veilpay/sdk/config";
import { Button, Field, inputCls, NoticeBar, Panel, type Notice } from "../ui";

/**
 * Currencies we know by name, so a venue reads as money rather than as a
 * contract address. The local ones come from the SDK, which is also what the
 * CLI and the demo scripts use, so a currency added there appears here without
 * a second list to forget to update.
 */
const NAMES: Record<string, { code: string; label: string; symbol?: string }> = {
  CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC: { code: "XLM", label: "Stellar lumens" },
  CDDIA6HYANLPMDKBVQRIIXY3NA6S3TMHZFJUNPMBEJGZ5JSHN3E2TAUI: { code: "XRP", label: "Ripple" },
  CCZGLAUBDKJSQK72QOZHVU7CUWKW45OZWYWCLL27AEK74U2OIBK6LXF2: { code: "XTAR", label: "Test token" },
  ...Object.fromEntries(LOCAL_CURRENCIES.map((c) => [c.token, { code: c.code, label: c.label, symbol: c.symbol }])),
};
const known = (c: string) => NAMES[c];
const name = (c: string) => NAMES[c]?.code ?? `${c.slice(0, 4)}…${c.slice(-4)}`;
const symbolOf = (c: string) => NAMES[c]?.symbol ?? "";

/** 1% over the quote, so a pool that moves mid-flight does not fail the payout. */
const SLIPPAGE_BPS = 100n;

export function FxPayouts({ state, wallet, refresh }: { state: AppState; wallet: Wallet; refresh: () => void }) {
  const { operator, explorerUrl, fxVenues } = state;
  const policy = operator.policy;
  const [venueIdx, setVenueIdx] = useState(0);
  const [recipient, setRecipient] = useState(state.contractors[0]?.name ?? "");
  const [amount, setAmount] = useState("");
  const [role, setRole] = useState("Contractor");
  const [quote, setQuote] = useState<{ amountIn: string } | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  const venue = fxVenues[venueIdx];
  const route = venue ? [state.config.token, venue.token_out] : [];
  const owed = amount.trim() === "" ? 0n : safeStroops(amount);

  // Re-quote as the amount changes: the rate comes off a live pool, so a stale
  // number here would be a promise the chain never made.
  const fetchQuote = useCallback(async () => {
    if (!venue || owed <= 0n) {
      setQuote(null);
      setQuoteError(null);
      return;
    }
    setQuoting(true);
    setQuoteError(null);
    try {
      const url = `/api/quote?router=${venue.router}&path=${route.join(",")}&amountOut=${owed}`;
      const r = await fetch(url, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.message ?? j.error);
      setQuote(j);
    } catch (e) {
      setQuote(null);
      setQuoteError((e as Error).message);
    } finally {
      setQuoting(false);
    }
  }, [venue?.router, venue?.token_out, owed.toString()]);

  useEffect(() => {
    const t = setTimeout(fetchQuote, 400);
    return () => clearTimeout(t);
  }, [fetchQuote]);

  const amountInMax = quote ? (BigInt(quote.amountIn) * (10_000n + SLIPPAGE_BPS)) / 10_000n : 0n;
  const free = Number(state.treasuryXlm) - Number(state.reservedXlm);
  const bound = Number(amountInMax) / 1e7; // XLM, for the comparisons below
  const warning = !venue
    ? "No FX venue is allowlisted. The admin must allow a router and the token it may buy before anyone can pay in another currency."
    : !policy
      ? "This operator has no spending policy, so the contract will refuse the payout."
      : !policy.active
        ? "The agent is revoked. The contract will refuse the payout."
        : !quote
          ? null
          : bound > Number(policy.maxPerTxXlm)
            ? `Buying this would let the treasury spend up to ${xlmFromStroops(amountInMax)} XLM, over the ${policy.maxPerTxXlm} XLM per-payout limit. Error #7.`
            : bound > Number(operator.remainingXlm)
              ? `More than the ${fmtXlm(operator.remainingXlm)} XLM left today. Error #8.`
              : bound > free
                ? `Only ${fmtXlm(String(free))} XLM of the treasury is free. Error #13.`
                : null;

  async function submit() {
    if (!venue || !quote) return;
    setBusy(true);
    setNotice(null);
    try {
      const { hash } = await runAction(wallet, {
        action: "fx-payout",
        router: venue.router,
        path: route,
        amountInMax: amountInMax.toString(),
        payouts: [
          {
            recipient: recipient.trim(),
            amount: owed.toString(),
            role: role.slice(0, 64),
            invoiceId: `FX-${Date.now().toString().slice(-6)}`,
          },
        ],
      });
      setNotice({
        kind: "ok",
        text: `Paid ${amount} ${name(venue.token_out)} — bought and settled in one transaction, for about ${xlmFromStroops(quote.amountIn)} XLM.`,
        hash,
      });
      setAmount("");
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
        title="Pay in another currency"
        description="The treasury holds one asset. A contractor who wants another is owed an exact sum of it — the swap and the payout are one transaction, so they are never half-paid at a stale rate."
      >
        {fxVenues.length === 0 ? (
          <p className="text-sm text-mute">
            No venue is allowlisted yet. The admin allows a DEX router together with the token it may buy — one decision, because a
            real exchange will sell a worthless token as readily as a good one.
          </p>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Pay in" hint="Each currency is a venue an admin allowlisted: a router, and the one token it may buy there.">
                  <div className="flex flex-wrap gap-2">
                    {fxVenues.map((v, i) => {
                      const k = known(v.token_out);
                      return (
                        <button
                          key={`${v.router}-${v.token_out}`}
                          type="button"
                          onClick={() => setVenueIdx(i)}
                          aria-pressed={venueIdx === i}
                          className={`rounded-[var(--radius-control)] border px-3 py-2 text-left transition-colors ${
                            venueIdx === i ? "border-fg bg-card" : "border-line hover:border-mute"
                          }`}
                        >
                          <span className="flex items-baseline gap-1.5">
                            {k?.symbol && <span className="font-mono text-[15px] text-fg">{k.symbol}</span>}
                            <span className="text-sm font-semibold text-fg">{name(v.token_out)}</span>
                          </span>
                          <span className="mt-0.5 block text-xs text-dim">{k?.label ?? "Unnamed token"}</span>
                        </button>
                      );
                    })}
                  </div>
                </Field>
              </div>
              <Field label="Recipient">
                <input className={inputCls} value={recipient} onChange={(e) => setRecipient(e.target.value)} placeholder="contractor-1 or G…" />
              </Field>
              <Field
                label={`Amount owed${venue ? ` in ${name(venue.token_out)}` : ""}`}
                hint="What the contractor receives, exactly. The swap is quoted backwards from this."
              >
                <div className="relative">
                  {venue && symbolOf(venue.token_out) && (
                    <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center font-mono text-[15px] text-dim">
                      {symbolOf(venue.token_out)}
                    </span>
                  )}
                  <input
                    className={`${inputCls} ${venue && symbolOf(venue.token_out) ? "pl-7" : ""}`}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    inputMode="decimal"
                    placeholder="5000"
                  />
                </div>
              </Field>
              <Field label="Role" hint="Sealed in the receipt, for the auditor only.">
                <input className={inputCls} value={role} onChange={(e) => setRole(e.target.value)} />
              </Field>
            </div>

            {venue && LOCAL_CURRENCIES.some((c) => c.token === venue.token_out) && (

              <p className="mt-4 rounded-[var(--radius-control)] border border-warn/40 bg-warn/10 px-3 py-2.5 text-sm text-fg">

                {name(venue.token_out)} is a Stellar asset, so the recipient needs a trustline for it before they can be paid.

                Without one the swap succeeds and the transfer fails. The demo contractors already have theirs.

              </p>

            )}


            <div className="mt-5 rounded-lg border border-line bg-raised px-4 py-3 text-sm">
              {quoting ? (
                <p className="text-mute">Quoting against the pool…</p>
              ) : quoteError ? (
                <p className="text-bad">Could not quote: {quoteError}</p>
              ) : quote && venue ? (
                <>
                  <p className="text-fg">
                    <span className="font-semibold">{xlmFromStroops(quote.amountIn)} XLM</span>
                    <span className="text-mute"> buys exactly </span>
                    <span className="font-semibold">
                      {amount} {name(venue.token_out)}
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-dim">
                    The contract is allowed to spend up to {xlmFromStroops(amountInMax)} XLM (1% over the quote). Anything dearer
                    than that is refused rather than overpaid — the rate is read off the pool again when the transaction lands.
                  </p>
                </>
              ) : (
                <p className="text-mute">Enter an amount to see what the treasury would spend.</p>
              )}
            </div>

            {warning && (
              <p role="status" className="mt-4 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-fg">
                {warning}
              </p>
            )}

            <div className="mt-5 flex items-center gap-3">
              <Button onClick={submit} busy={busy} disabled={!quote || !recipient.trim() || owed <= 0n}>
                Buy and pay
              </Button>
              <span className="text-xs text-dim">The agent&apos;s limits apply to the XLM spent, not the sum paid.</span>
            </div>
          </>
        )}
      </Panel>

      <Panel title="Allowlisted venues" description="Set by the admin. Each line is one router and the one token it may buy there.">
        {fxVenues.length === 0 ? (
          <p className="text-sm text-mute">None.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {fxVenues.map((v) => (
              <li key={`${v.router}-${v.token_out}`} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                <span className="text-fg">
                  may buy <span className="font-semibold">{name(v.token_out)}</span>
                </span>
                <a
                  className="font-mono text-xs text-mute hover:text-fg"
                  href={`${explorerUrl}/contract/${v.router}`}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {v.router.slice(0, 10)}…{v.router.slice(-4)}
                </a>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

/** Amounts are typed, so a half-finished number must not throw on every keypress. */
function safeStroops(v: string): bigint {
  try {
    return toStroops(v);
  } catch {
    return 0n;
  }
}
