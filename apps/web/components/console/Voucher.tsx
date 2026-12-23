"use client";
import { Lock, LockOpen } from "lucide-react";
import { useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { fmtXlm } from "@/lib/format";

/**
 * A claim link, as the thing it actually is: a bearer voucher.
 *
 * This card is the one dark object on a paper page, and that is the argument
 * it makes. Everything else here is a record — written down, kept, auditable.
 * This is a secret you are holding for a moment and then handing over, and it
 * should not look like the rest of the filing.
 *
 * The secret is masked until you hover it, because it is shoulder-surfable and
 * the page may well be on a screen in a room with other people. The lock closes
 * when you copy, which is the only confirmation that matters: the link is now
 * somewhere else, and this card is the only copy that ever existed — nothing
 * stores these.
 */
export function Voucher({
  payee,
  amountXlm,
  url,
  onCopy,
  copied,
}: {
  payee: string;
  amountXlm: string;
  url: string;
  onCopy: () => void;
  copied: boolean;
}) {
  const still = useReducedMotion();
  const card = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [sheen, setSheen] = useState({ x: 50, y: 50 });
  const [shown, setShown] = useState(false);

  // The sheen tracks the cursor so the card reads as a physical surface under
  // a light. Kept to a few degrees: more and it becomes a toy.
  function track(e: React.PointerEvent) {
    if (still || !card.current) return;
    const r = card.current.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    setTilt({ x: (0.5 - py) * 7, y: (px - 0.5) * 9 });
    setSheen({ x: px * 100, y: py * 100 });
  }

  const secret = url.split("#")[1] ?? "";
  const masked = `#${"•".repeat(Math.min(22, secret.length))}`;

  return (
    <motion.div
      ref={card}
      onPointerMove={track}
      onPointerLeave={() => {
        setTilt({ x: 0, y: 0 });
        setShown(false);
      }}
      animate={still ? undefined : { rotateX: tilt.x, rotateY: tilt.y }}
      transition={{ type: "spring", stiffness: 260, damping: 24 }}
      style={{ transformStyle: "preserve-3d", perspective: 900 }}
      className="relative overflow-hidden rounded-[var(--radius-sheet)] border border-[#2a3240] bg-[#141922] p-4 text-[#e7ebf1] shadow-[0_6px_22px_rgb(19_24_31/0.18)]"
    >
      {/* The specular highlight. Pure opacity and position, no filters. */}
      {!still && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-70 transition-opacity"
          style={{
            background: `radial-gradient(420px circle at ${sheen.x}% ${sheen.y}%, rgb(16 185 129 / 0.13), transparent 62%)`,
          }}
        />
      )}

      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[10px] tracking-[0.1em] text-[#7d8899]">BEARER VOUCHER</p>
          <p className="mt-1 truncate text-[15px] font-semibold">{payee}</p>
          <p className="tnum mt-0.5 font-mono text-[13px] text-[#34d399]">{fmtXlm(amountXlm)} XLM</p>
        </div>
        <motion.span
          aria-hidden
          animate={still ? undefined : copied ? { rotate: [0, -12, 0], scale: [1, 1.14, 1] } : { rotate: 0, scale: 1 }}
          transition={{ duration: 0.34, ease: "easeOut" }}
          className={copied ? "text-[#34d399]" : "text-[#7d8899]"}
        >
          {copied ? <Lock size={17} strokeWidth={2.2} /> : <LockOpen size={17} strokeWidth={2.2} />}
        </motion.span>
      </div>

      {/* The secret, hidden until you ask for it. */}
      <p
        onPointerEnter={() => setShown(true)}
        onFocus={() => setShown(true)}
        onBlur={() => setShown(false)}
        tabIndex={0}
        title="Hover to reveal. Anyone holding this link can claim the money."
        className="relative mt-3 cursor-default truncate rounded-[var(--radius-control)] bg-[#0d1117] px-2.5 py-2 font-mono text-[11px] text-[#9aa5b5] ring-1 ring-[#242c38] ring-inset"
      >
        {shown ? secret.slice(0, 44) + (secret.length > 44 ? "…" : "") : masked}
      </p>

      <div className="relative mt-3 flex gap-2">
        <button
          onClick={onCopy}
          className="inline-flex h-9 flex-1 items-center justify-center rounded-[var(--radius-control)] bg-[#e7ebf1] px-3 text-sm font-semibold text-[#141922] transition-colors hover:bg-white"
        >
          {copied ? "Copied — send it privately" : "Copy claim link"}
        </button>
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-9 items-center rounded-[var(--radius-control)] border border-[#2a3240] px-3 text-sm font-medium text-[#e7ebf1] hover:border-[#49556a]"
        >
          Open
        </a>
      </div>
    </motion.div>
  );
}
