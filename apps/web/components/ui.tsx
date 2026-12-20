"use client";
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
    <section className={`rounded-2xl border border-line bg-card ${className}`}>
      {(title || right) && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            {title && <h2 className="text-[15px] font-semibold text-fg">{title}</h2>}
            {description && <p className="mt-0.5 text-sm text-mute">{description}</p>}
          </div>
          {right}
        </header>
      )}
      <div className="p-5">{children}</div>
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
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={busy || disabled}
      aria-busy={busy || undefined}
      className={`inline-flex h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${styles} ${className}`}
    >
      {busy && <span className="size-3 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden />}
      {busy ? busyText : children}
    </button>
  );
}

export const inputCls =
  "h-10 w-full min-w-0 rounded-lg border border-line bg-bg px-3 font-mono text-sm text-fg outline-none transition-colors placeholder:text-dim focus:border-mute";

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
      className={`settle flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-4 py-3 text-sm ${ok ? "border-line bg-raised text-fg" : "border-bad/40 bg-bad/10 text-red-100"}`}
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
  const [text, setText] = useState(masked);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (timer.current) clearInterval(timer.current);
    if (!plain) {
      setOpen(false);
      setText(masked);
      return;
    }
    if (reduced()) {
      setOpen(true);
      setText(plain);
      return;
    }
    let step = 0;
    const len = Math.max(plain.length, masked.length);
    const steps = 18;
    const start = setTimeout(() => {
      timer.current = setInterval(() => {
        step++;
        const solved = Math.floor((step / steps) * plain.length);
        const noise = Array.from({ length: len - solved }, () => HEX[Math.floor(Math.random() * 16)]).join("");
        setText(plain.slice(0, solved) + noise.slice(0, Math.max(0, plain.length - solved)));
        if (step >= steps) {
          clearInterval(timer.current!);
          setText(plain);
          setOpen(true);
        }
      }, 45);
    }, delay);
    return () => {
      clearTimeout(start);
      if (timer.current) clearInterval(timer.current);
    };
  }, [plain, masked, delay]);

  const pad = size === "lg" ? "px-3 py-1.5 text-[15px]" : "px-2.5 py-1 text-[13px]";
  return (
    <span
      title={plain ? "Decrypted with the auditor key and checked against the on-chain commitment" : `On-chain commitment 0x${commitment}`}
      className={`tnum inline-flex min-w-[9.5rem] items-center justify-between gap-3 rounded-md font-mono ${pad} ${open ? "veil-open text-ok" : plain ? "veil text-fg" : "veil text-mask"}`}
    >
      <span>{text}</span>
      {(label || !open) && <span className={`text-[11px] font-sans font-medium ${open ? "text-ok" : "text-mask/80"}`}>{open ? "Verified" : "Sealed"}</span>}
    </span>
  );
}
