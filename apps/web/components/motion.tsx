"use client";
import { AnimatePresence, motion, useReducedMotion, useSpring, useTransform } from "motion/react";
import { useEffect, useRef, useState } from "react";

/**
 * The app's motion vocabulary.
 *
 * One rule governs all of it: motion answers an action or shows a state
 * changing, and never decorates. Everything here is transform and opacity only,
 * so it runs on the compositor and never reflows a ledger of several hundred
 * rows. Every piece checks `prefers-reduced-motion` and resolves instantly to
 * its finished state rather than simply animating faster.
 */

/** The house curve: fast out, settled, no bounce where money is concerned. */
const EASE = [0.16, 1, 0.3, 1] as const;

const HEX = "0123456789abcdef";

/**
 * A figure that arrives decrypted.
 *
 * While the auditor's key is being applied, the slot cycles hex -- the bytes
 * that are genuinely there before the key opens them -- then locks to the
 * figure. It is a literal depiction of what just happened, which is the only
 * reason it earns the 400ms it costs: the same effect on a number nobody
 * decrypted would be a lie.
 *
 * The width never changes, because a payroll column that reflows while you
 * read it is worse than no animation at all.
 */
export function CipherReveal({
  value,
  durationMs = 400,
  className = "",
}: {
  value: string;
  durationMs?: number;
  className?: string;
}) {
  const still = useReducedMotion();
  const [shown, setShown] = useState(() => (still ? value : scramble(value)));
  const [locked, setLocked] = useState(Boolean(still));

  useEffect(() => {
    if (still) {
      setShown(value);
      setLocked(true);
      return;
    }
    setLocked(false);
    const started = performance.now();
    let frame = 0;
    const tick = () => {
      const done = performance.now() - started;
      if (done >= durationMs) {
        setShown(value);
        setLocked(true);
        return;
      }
      // Lock characters left to right, so the figure resolves the way it reads.
      setShown(scramble(value, done / durationMs));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, durationMs, still]);

  return (
    <span
      className={`tnum font-mono transition-colors duration-200 ${locked ? "text-ok" : "text-dim"} ${
        locked && !still ? "unlock-glow rounded-[3px]" : ""
      } ${className}`}
      aria-label={value}
    >
      <span aria-hidden>{shown}</span>
    </span>
  );
}

/** Replace the not-yet-locked tail of a figure with hex, keeping its shape. */
function scramble(value: string, progress = 0) {
  const settled = Math.floor(value.length * progress);
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    // Separators stay put: scrambling them makes the column jitter.
    if (i < settled || ch === "," || ch === "." || ch === " ") out += ch;
    else out += HEX[Math.floor(Math.random() * HEX.length)];
  }
  return out;
}

/**
 * How much of an agent's 24-hour allowance is gone, and whether what you have
 * just typed would break it.
 *
 * `over` is the important state: the bar shakes once and goes crimson. It is
 * the only shake in the app, reserved for the one case where continuing costs
 * a transaction fee to be told no by the contract.
 */
export function QuotaBar({
  used,
  total,
  pending = 0,
  over = false,
  threshold,
  label,
}: {
  used: number;
  total: number;
  pending?: number;
  over?: boolean;
  /** The per-payout ceiling, in the same unit as `total`. */
  threshold?: number;
  label?: string;
}) {
  const still = useReducedMotion();
  const pct = total > 0 ? Math.min(100, (used / total) * 100) : 0;
  const pendingPct = total > 0 ? Math.min(100 - pct, (pending / total) * 100) : 0;

  const width = useSpring(0, { stiffness: 210, damping: 28, mass: 0.6 });
  const pendingWidth = useSpring(0, { stiffness: 210, damping: 28, mass: 0.6 });
  useEffect(() => {
    if (still) {
      width.jump(pct);
      pendingWidth.jump(pendingPct);
    } else {
      width.set(pct);
      pendingWidth.set(pendingPct);
    }
  }, [pct, pendingPct, width, pendingWidth, still]);

  const w = useTransform(width, (v) => `${v}%`);
  const pw = useTransform(pendingWidth, (v) => `${v}%`);

  return (
    <motion.div
      animate={over && !still ? { x: [0, -4, 4, -3, 2, 0] } : { x: 0 }}
      transition={{ duration: 0.34, ease: "easeInOut" }}
    >
      {label && (
        <div className="mb-1.5 flex items-baseline justify-between gap-2">
          <span className="text-[13px] text-mute">{label}</span>
          <span className={`tnum font-mono text-[12px] ${over ? "text-bad" : "text-dim"}`}>
            {Math.round(pct)}% used
          </span>
        </div>
      )}
      <div
        className="relative h-2 overflow-hidden rounded-full bg-raised ring-1 ring-line ring-inset"
        role="meter"
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label ?? "Allowance used"}
      >
        <motion.div
          className={`absolute inset-y-0 left-0 rounded-full ${over ? "bg-bad" : "bg-fg"}`}
          style={{ width: w }}
        />
        {/* What this payout would add, drawn ahead of what is already spent. */}
        <motion.div
          className={`absolute inset-y-0 rounded-full ${over ? "bg-bad/50" : "bg-ok/55"}`}
          style={{ left: w, width: pw }}
        />
        {/* The per-payout ceiling, marked inside the daily one. */}
        {threshold !== undefined && total > 0 && (
          <span
            aria-hidden
            className={`absolute inset-y-0 w-[2px] bg-warn ${still ? "" : "pulse-dot"}`}
            style={{ left: `${Math.min(100, (threshold / total) * 100)}%` }}
          />
        )}
      </div>
    </motion.div>
  );
}

/**
 * Where a payout is, while you wait for it.
 *
 * Treasury, then the contract's policy check, then the ledger. The pulse
 * travels the path once per stage rather than looping decoratively, so its
 * position means something: it is the stage you are waiting on. It stops when
 * the transaction lands.
 */
export function SettlementBeam({ stage }: { stage: 0 | 1 | 2 | 3 }) {
  const still = useReducedMotion();
  const stops = ["Treasury", "Policy check", "Stellar"];

  return (
    <div className="py-1">
      <svg viewBox="0 0 320 28" className="h-7 w-full" role="img" aria-label={`Settling: ${stops[Math.min(stage, 2)]}`}>
        <path d="M14 14 H306" stroke="var(--color-line)" strokeWidth="1.5" fill="none" />
        {/* The travelled part of the route, drawn over the plain rule. */}
        <motion.path
          d="M14 14 H306"
          stroke="var(--color-ok)"
          strokeWidth="1.5"
          fill="none"
          initial={false}
          animate={{ pathLength: stage / 3 }}
          transition={still ? { duration: 0 } : { duration: 0.45, ease: EASE }}
        />
        {[14, 160, 306].map((cx, i) => (
          <circle
            key={cx}
            cx={cx}
            cy={14}
            r={stage > i ? 4.5 : 3}
            fill={stage > i ? "var(--color-ok)" : "var(--color-raised)"}
            stroke={stage > i ? "var(--color-ok)" : "var(--color-line)"}
            strokeWidth="1.5"
          />
        ))}
        {/* It landed: one ripple out of the final stop. */}
        {stage === 3 && !still && (
          <circle cx={306} cy={14} r={5} fill="var(--color-stamp-glow)" className="land-ripple" style={{ transformOrigin: "306px 14px" }} />
        )}
        {/* The pulse sits on the stage in flight, and is simply absent once
            everything has landed. */}
        {!still && stage < 3 && (
          <motion.circle
            r={3.5}
            cy={14}
            fill="var(--color-ok)"
            initial={{ cx: 14, opacity: 0 }}
            animate={{ cx: [14, 160, 306], opacity: [0, 1, 0] }}
            transition={{ duration: 1.5, ease: "easeInOut", repeat: Infinity }}
          />
        )}
      </svg>
      <div className="flex justify-between font-mono text-[10px] text-dim">
        {stops.map((s, i) => (
          <span key={s} className={stage > i ? "text-ok" : undefined}>
            {s}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * A figure that rolls to its new value instead of cutting to it, so a number
 * changing under you is something you can see happen rather than something you
 * have to notice. Used only on the headline totals.
 */
export function Odometer({ value, dp = 2, className = "" }: { value: number; dp?: number; className?: string }) {
  const still = useReducedMotion();
  const spring = useSpring(value, { stiffness: 90, damping: 22, mass: 0.8 });
  const [shown, setShown] = useState(value);

  useEffect(() => {
    if (still) {
      setShown(value);
      return;
    }
    spring.set(value);
  }, [value, spring, still]);

  useEffect(() => {
    if (still) return;
    return spring.on("change", (v) => setShown(v));
  }, [spring, still]);

  return (
    <span className={`tnum font-mono ${className}`}>
      {shown.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp })}
    </span>
  );
}

/** Table rows that arrive in order, 30ms apart. Transform and opacity only. */
export function StaggerRows({ children }: { children: React.ReactNode }) {
  const still = useReducedMotion();
  if (still) return <>{children}</>;
  return (
    <motion.div
      initial="hidden"
      animate="shown"
      variants={{ shown: { transition: { staggerChildren: 0.03 } } }}
      className="contents"
    >
      {children}
    </motion.div>
  );
}

export function StaggerRow({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const still = useReducedMotion();
  if (still) return <div className={className}>{children}</div>;
  return (
    <motion.div
      className={className}
      variants={{ hidden: { opacity: 0, y: 6 }, shown: { opacity: 1, y: 0 } }}
      transition={{ duration: 0.26, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

/**
 * The console's section switcher. One shared indicator slides between items
 * rather than each item lighting up on its own, so the movement tells you where
 * you came from.
 */
export function TabIndicator({ id }: { id: string }) {
  const still = useReducedMotion();
  return (
    <motion.span
      layoutId={id}
      className="absolute inset-y-0 left-0 w-[2px] rounded-full bg-fg"
      transition={still ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 36 }}
    />
  );
}

export { AnimatePresence, motion, EASE };

/** A value that has just been read, settling in. Used for KPI tiles. */
export function useFirstRender() {
  const first = useRef(true);
  useEffect(() => {
    first.current = false;
  }, []);
  return first.current;
}
