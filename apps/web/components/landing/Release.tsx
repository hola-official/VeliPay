"use client";
import { useEffect, useRef, useState } from "react";

/**
 * The one motion moment on the site.
 *
 * It is not decoration: it is the product's single idea performed once. The
 * same payroll document is shown twice over — as Stellar publishes it, with
 * every amount struck out in ink, and as the auditor's view key opens it, each
 * figure cleared and stamped against the commitment the chain already holds.
 * Nothing about the document changes between the two. Only who is reading it.
 *
 * Everything else on the page is still, so this has room to be the thing you
 * watch. Under `prefers-reduced-motion` the sequence does not run at all: the
 * opened state is shown outright, which says the same thing without moving.
 */

type Phase = "sealed" | "opening" | "open";

const ROWS = [
  { role: "Senior engineer", to: "GAEUUKLJ…PAFE", amount: "4,250,000.00", unit: "₦" },
  { role: "Designer", to: "GBEZFVZM…PQOQ", amount: "3,180.00", unit: "€" },
  { role: "Agent: vendor API", to: "GCR4QILD…ZMHR", amount: "412.60", unit: "$" },
];

/** How long each phase holds, in order. The open state lingers: it is the point. */
const HOLD: Record<Phase, number> = { sealed: 2200, opening: 1500, open: 4200 };

export function Release() {
  const [phase, setPhase] = useState<Phase>("sealed");
  const [still, setStill] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      setStill(query.matches);
      if (query.matches) setPhase("open");
    };
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    if (still) return;
    const next: Record<Phase, Phase> = { sealed: "opening", opening: "open", open: "sealed" };
    timer.current = setTimeout(() => setPhase(next[phase]), HOLD[phase]);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [phase, still]);

  const opened = phase === "open";
  const stamping = phase === "opening" || opened;

  return (
    <figure className="sheet relative overflow-hidden" aria-live="off">
      {/* Who is reading. The caption is half the point: the document is the
          same either way, so the label is what changes meaning. */}
      <figcaption className="sheet-band flex items-baseline justify-between gap-3 px-5 py-3">
        <span className="t-sheet text-fg">Payroll · December</span>
        <span className="font-mono text-[11px] tracking-tight text-mute">
          {opened ? "opened with the auditor key" : "sealed: one total on chain"}
        </span>
      </figcaption>

      <div className="rows relative">
        {ROWS.map((row, i) => (
          <div key={row.to} className="flex items-center gap-4 px-5 py-4">
            <div className="min-w-0 flex-1">
              <p className="t-sheet truncate text-fg">{row.role}</p>
              <p className="mt-0.5 truncate font-mono text-[11px] text-dim">{row.to}</p>
            </div>

            {/* The figure, and the ink over it. The number is always in the
                document — that is what makes the redaction honest rather than
                a placeholder. */}
            <div className="relative shrink-0 text-right">
              <span
                className={`tnum font-mono text-[15px] transition-colors duration-500 ${
                  opened ? "text-stamp" : "text-transparent"
                }`}
              >
                {row.unit}
                {row.amount}
              </span>
              <span
                aria-hidden
                className="veil absolute inset-y-[-2px] inset-x-[-6px] rounded-[3px]"
                style={{
                  clipPath: stamping ? "inset(0 0 0 100%)" : "inset(0 0 0 0)",
                  transition: still ? "none" : `clip-path 620ms cubic-bezier(0.65, 0, 0.35, 1) ${i * 130}ms`,
                }}
              />
            </div>

            {/* The commitment check. It arrives after the figure, because that
                is the order it happens in: decrypt, then recompute, then agree. */}
            <span
              aria-hidden
              className={`w-4 shrink-0 font-mono text-[13px] text-stamp transition-opacity duration-500 ${
                opened ? "opacity-100" : "opacity-0"
              }`}
              style={{ transitionDelay: still ? "0ms" : `${520 + i * 130}ms` }}
            >
              ✓
            </span>
          </div>
        ))}
      </div>

      <div className="sheet-band border-t border-b-0 px-5 py-3">
        <p className="font-mono text-[11px] text-mute">
          {opened ? "3 receipts match their on-chain commitments" : "3 sealed receipts · commitments on-chain"}
        </p>
      </div>

      {/* The stamp itself: the auditor's key landing on the page. It presses
          once, slightly off-square, the way a real one does. */}
      <span
        aria-hidden
        className="pointer-events-none absolute right-4 bottom-14 select-none font-mono text-[10px] leading-tight font-semibold tracking-[0.08em] text-stamp"
        style={{
          opacity: stamping ? 0.9 : 0,
          transform: `rotate(-8deg) scale(${stamping ? 1 : 1.5})`,
          transition: still ? "none" : "opacity 320ms ease-out 260ms, transform 420ms cubic-bezier(0.16, 1, 0.3, 1) 260ms",
          border: "1.5px solid currentColor",
          borderRadius: "3px",
          padding: "4px 7px",
        }}
      >
        AUDITED
      </span>

      <span className="sr-only">
        A sealed payroll batch with three amounts hidden, then opened with the auditor key and stamped as audited.
      </span>
    </figure>
  );
}
