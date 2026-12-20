import Link from "next/link";

/** Two bars: one plain, one veiled. The product in one glyph. */
export function Mark({ className = "size-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <defs>
        <pattern id="vp-hatch" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="1.5" height="3" fill="#f59e0b" />
        </pattern>
      </defs>
      <rect x="2" y="5" width="20" height="5" rx="1.5" fill="#e2e8f0" />
      <rect x="2" y="14" width="20" height="5" rx="1.5" fill="url(#vp-hatch)" stroke="#f59e0b" strokeWidth="0.8" />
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
