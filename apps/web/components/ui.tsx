"use client";
import { CipherReveal, Odometer } from "./motion";
import { useEffect, useRef, useState } from "react";

export function Panel({
  title,
  description,
  right,
  children,
  className = "",
}: {
  title?: string;
  description?: React.ReactNode;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`sheet ${className}`}>
      {(title || right) && (
        <header className="sheet-band flex flex-wrap items-start justify-between gap-3 px-5 py-3.5">
          <div>
            {title && <h2 className="t-sheet text-fg">{title}</h2>}
            {description && <p className="mt-1 max-w-[62ch] text-sm leading-relaxed text-mute">{description}</p>}
          </div>
          {right}
        </header>
      )}
      <div className="sheet-ruled p-5">{children}</div>
    </section>
  );
}

type ButtonProps = {
  children: React.ReactNode;
  onClick?: () => void;
  busy?: boolean;
  busyText?: string;
  variant?: "primary" | "ghost" | "danger";
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
};

export function Button({ children, onClick, busy, busyText = "Waiting for Testnet…", variant = "primary", disabled, type = "button", className = "" }: ButtonProps) {
  const styles = {
    primary: "bg-fg text-bg hover:bg-white",
    ghost: "border border-line text-fg hover:border-mute hover:bg-raised",
    danger: "border border-bad/40 text-bad hover:bg-bad/10",
  }[variant];
  const radius = "rounded-[var(--radius-control)]";
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={busy || disabled}
      aria-busy={busy || undefined}
      className={`inline-flex h-10 items-center justify-center gap-2 ${radius} px-4 text-sm font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${styles} ${className}`}
    >
      {busy && <span className="size-3 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden />}
      {busy ? busyText : children}
    </button>
  );
}

export const inputCls =
  "h-10 w-full min-w-0 rounded-[var(--radius-control)] border border-line bg-bg px-3 font-mono text-sm text-fg outline-none transition-colors placeholder:text-dim focus:border-mute";

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] text-mute">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-dim">{hint}</span>}
    </label>
  );
}

export function ExtIcon({ className = "size-3" }: { className?: string }) {
  return (
    <svg viewBox="0 0 12 12" className={`inline-block shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="M4.5 2.5h5v5M9.5 2.5 3 9" />
    </svg>
  );
}

export function ExtLink({ href, children, className = "" }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={`inline-flex items-center gap-1 hover:text-fg hover:underline underline-offset-4 ${className}`}>
      {children}
      <ExtIcon />
      <span className="sr-only">(opens Stellar Expert)</span>
    </a>
  );
}

export function TxLink({ hash, explorer }: { hash: string; explorer: string }) {
  return (
    <ExtLink href={`${explorer}/tx/${hash}`} className="font-mono text-fg">
      {hash.slice(0, 8)}…{hash.slice(-6)}
    </ExtLink>
  );
}

export type Notice = { kind: "ok" | "error"; text: string; hash?: string } | null;

export function NoticeBar({ notice, explorer, onClose }: { notice: Notice; explorer: string; onClose?: () => void }) {
  if (!notice) return null;
  const ok = notice.kind === "ok";
  return (
    <div
      role={ok ? "status" : "alert"}
      className={`settle flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[var(--radius-sheet)] border px-4 py-3 text-sm ${ok ? "border-line bg-raised text-fg" : "border-bad/40 bg-bad/10 text-bad"}`}
    >
      <span className={`size-2 rounded-full ${ok ? "bg-fg" : "bg-bad"}`} aria-hidden />
      <span>{notice.text}</span>
      {notice.hash && <TxLink hash={notice.hash} explorer={explorer} />}
      {onClose && (
        <button onClick={onClose} className="ml-auto text-mute hover:text-fg" aria-label="Dismiss">
          ✕
        </button>
      )}
    </div>
  );
}

export function StatusPill({ tone, children, pulse }: { tone: "live" | "off" | "neutral"; children: React.ReactNode; pulse?: boolean }) {
  const c = { live: "text-fg border-line", off: "text-bad border-bad/40 bg-bad/10", neutral: "text-mute border-line" }[tone];
  const dot = { live: "bg-ok", off: "bg-bad", neutral: "bg-dim" }[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${c}`}>
      <span className={`size-1.5 rounded-full ${dot} ${pulse ? "pulse-dot" : ""}`} aria-hidden />
      {children}
    </span>
  );
}

const HEX = "0123456789abcdef";
const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A payout amount behind the veil. Closed, it shows the on-chain commitment on an
 * amber hatched strip. When `plain` arrives, it decodes left to right into the
 * emerald figure. `delay` staggers rows so the reveal reads as one sweep.
 */
export function Veil({ commitment, plain, delay = 0, size = "md", label = true }: { commitment: string; plain?: string; delay?: number; size?: "md" | "lg"; label?: boolean }) {
  const masked = `0x${commitment.slice(0, 4)}…${commitment.slice(-4)}`;
  const [armed, setArmed] = useState(false);

  // Staggered down the column, so a page of receipts opens in reading order
  // rather than all at once. The scramble itself is CipherReveal's.
  useEffect(() => {
    if (!plain) return setArmed(false);
    if (reduced()) return setArmed(true);
    const t = setTimeout(() => setArmed(true), delay);
    return () => clearTimeout(t);
  }, [plain, delay]);

  const open = Boolean(plain && armed);
  const pad = size === "lg" ? "px-3 py-1.5 text-[15px]" : "px-2.5 py-1 text-[13px]";

  return (
    <span
      title={plain ? "Decrypted with the auditor key and checked against the on-chain commitment" : `On-chain commitment 0x${commitment}`}
      className={`tnum relative inline-flex min-w-[9.5rem] items-center justify-between gap-3 overflow-hidden rounded-[3px] font-mono ${pad} ${open ? "veil-open text-ok" : "veil"}`}
    >
      {open ? (
        <>
          <CipherReveal value={plain!} durationMs={400} />
          {label && <span className="font-sans text-[11px] font-medium text-ok">Verified</span>}
        </>
      ) : (
        <>
          {/* Knocked out of the ink, the way an annotation on a redaction is:
              the figure is gone, but you can see that something was struck. */}
          <span className="relative z-10 text-card/55">{masked}</span>
          <span className="relative z-10 font-sans text-[11px] font-medium text-card/80">Sealed</span>
        </>
      )}
    </span>
  );
}

/**
 * A figure worth reading at a glance: the number large and in paper white, its
 * name quiet underneath. The name goes below because the number is the thing
 * you came to see.
 */
/** Figures that are purely numeric, and so can be rolled rather than swapped. */
const ROLLS = /^[0-9,]+(\.[0-9]+)?$/;

/** A figure rolls when it is a bare number; text values are printed as-is. */
export function Figure({
  value,
  unit,
  name,
  note,
  tone = "plain",
}: {
  value: string;
  unit?: string;
  name: string;
  note?: React.ReactNode;
  tone?: "plain" | "ok" | "mask" | "bad";
}) {
  const colour = { plain: "text-fg", ok: "text-ok", mask: "text-mask", bad: "text-bad" }[tone];
  return (
    <div className="min-w-0">
      <p className={`tnum truncate font-mono text-[clamp(1.25rem,1.9vw,1.75rem)] leading-none tracking-[-0.02em] ${colour}`}>
        {/* A treasury that just took a deposit should be seen to change, so a
            plain figure rolls to its new value. Anything with other characters
            in it -- a count, a date, a status -- is printed as it came. */}
        {/* A count has no decimals; money does. Follow whatever was passed in. */}
        {ROLLS.test(value) ? <Odometer value={Number(value.replace(/,/g, ""))} dp={value.includes(".") ? 2 : 0} /> : value}
        {unit && <span className="ml-1 text-[0.95rem] text-dim">{unit}</span>}
      </p>
      <p className="mt-2 text-[13px] text-mute">{name}</p>
      {note && <p className="mt-1 text-xs leading-relaxed text-dim">{note}</p>}
    </div>
  );
}

/** One ledger line. Rows stack inside a `.rows` container, divided by hairlines. */
export function Row({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 py-3 ${className}`}>{children}</div>;
}

/**
 * How fresh the numbers on screen are, and a way to re-read them now.
 *
 * The console reads the contract when something has actually happened rather
 * than on a timer, so it has to say when it last looked -- otherwise a page
 * that is correctly doing nothing is indistinguishable from a broken one.
 */
export function Freshness({
  readAt,
  loading,
  onRefresh,
}: {
  readAt: number | null;
  loading: boolean;
  onRefresh: () => void;
}) {
  const [, setNow] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setNow((n) => n + 1), 15_000);
    return () => clearInterval(id);
  }, []);

  const ago = readAt ? Math.round((Date.now() - readAt) / 1000) : null;
  const text =
    loading && !readAt
      ? "Reading the contract"
      : loading
        ? "Reading"
        : ago === null
          ? "Not read yet"
          : ago < 45
            ? "Up to date"
            : ago < 5400
              ? `Read ${Math.max(1, Math.round(ago / 60))} min ago`
              : "Read a while ago";

  return (
    <button
      onClick={onRefresh}
      disabled={loading}
      title="Read the contract again now"
      className="inline-flex items-center gap-2 rounded-full border border-line px-2.5 py-1 text-xs text-mute transition-colors hover:border-mute hover:text-fg disabled:opacity-60"
    >
      <span
        key={readAt ?? 0}
        className={`size-1.5 rounded-full ${loading ? "bg-mute pulse-dot" : "bg-ok tick"}`}
        aria-hidden
      />
      {text}
    </button>
  );
}
