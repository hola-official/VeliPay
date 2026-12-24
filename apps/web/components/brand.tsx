import Link from "next/link";

/**
 * The product in one glyph: a line struck out, and the same line read.
 *
 * The upper bar is a redaction — solid ink with a bite taken out of its right
 * edge, the same tooth the `.veil` component carries, so the mark and the
 * interface are visibly the same idea. The lower bar is what the auditor sees
 * once the key is applied, in the emerald that means verified everywhere else
 * here. Nothing is hatched, tinted or decorated: a hidden salary is not a
 * warning, it is the product working.
 *
 * The ink takes `currentColor` so the mark survives being put on paper, on the
 * dark voucher card, or in a footer, while emerald stays emerald because it
 * carries meaning rather than style.
 */
export function Mark({ className = "size-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      {/* Struck out, as the public ledger has it. The gap is the tooth. */}
      <rect x="2.4" y="5.6" width="14" height="5.2" rx="0.6" fill="currentColor" />
      <rect x="18.4" y="5.6" width="3.2" height="5.2" rx="0.6" fill="currentColor" />
      {/* Opened, and checked against the commitment. */}
      <rect x="2.4" y="14.4" width="12.4" height="4" rx="0.6" fill="#047857" />
      <path
        d="M17 16.8l1.6 1.7 3-3.4"
        fill="none"
        stroke="#047857"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Wordmark({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2 text-[17px] font-semibold tracking-tight text-fg">
      <Mark />
      VeilPay
    </Link>
  );
}
