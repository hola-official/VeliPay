"use client";
import { useEffect, useState } from "react";

export function Card({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-card p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold tracking-wide text-gray-300 uppercase">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Button({
  children,
  onClick,
  busy,
  variant = "primary",
  disabled,
  type = "button",
}: {
  children: React.ReactNode;
  onClick?: () => void;
  busy?: boolean;
  variant?: "primary" | "ghost" | "danger";
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  const styles = {
    primary: "bg-ok text-black hover:bg-emerald-400",
    ghost: "border border-line text-gray-200 hover:border-gray-500",
    danger: "border border-red-500/40 text-bad hover:bg-red-500/10",
  }[variant];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={busy || disabled}
      className={`rounded-lg px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${styles}`}
    >
      {busy ? "Working…" : children}
    </button>
  );
}

export const inputCls =
  "w-full min-w-0 rounded-lg border border-line bg-bg px-3 py-2 text-sm text-gray-100 outline-none focus:border-ok font-mono";

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-xs text-gray-400">
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  );
}

export function TxLink({ hash, explorer }: { hash: string; explorer: string }) {
  return (
    <a className="font-mono text-ok underline-offset-2 hover:underline" href={`${explorer}/tx/${hash}`} target="_blank" rel="noreferrer">
      {hash.slice(0, 10)}…{hash.slice(-6)} ↗
    </a>
  );
}

export type Notice = { kind: "ok" | "error"; text: string; hash?: string } | null;

export function NoticeBar({ notice, explorer }: { notice: Notice; explorer: string }) {
  if (!notice) return null;
  return (
    <div
      role="status"
      className={`mt-3 rounded-lg border px-3 py-2 text-sm ${
        notice.kind === "ok" ? "border-ok/40 bg-ok/10 text-emerald-200" : "border-red-500/40 bg-red-500/10 text-red-200"
      }`}
    >
      {notice.text} {notice.hash && <TxLink hash={notice.hash} explorer={explorer} />}
    </div>
  );
}

const HEX = "0123456789abcdef";
/** Hex that keeps shuffling: a visual stand-in for a value the viewer cannot read. */
export function Scramble({ length = 8, active = true }: { length?: number; active?: boolean }) {
  const [s, setS] = useState("•".repeat(length));
  useEffect(() => {
    if (!active) return;
    const id = setInterval(
      () => setS(Array.from({ length }, () => HEX[Math.floor(Math.random() * 16)]).join("")),
      90,
    );
    return () => clearInterval(id);
  }, [length, active]);
  return <span aria-hidden>{s}</span>;
}

export function EncryptedBadge({ commitment }: { commitment: string }) {
  return (
    <span
      title={`Commitment 0x${commitment}`}
      className="inline-flex items-center gap-2 rounded-md border border-mask/40 bg-mask/10 px-2 py-1 font-mono text-xs text-mask"
    >
      <span className="blur-[0.6px]">0x{commitment.slice(0, 4)}…{commitment.slice(-4)}</span>
      <span className="text-[10px] font-bold tracking-widest">• ENCRYPTED</span>
    </span>
  );
}
