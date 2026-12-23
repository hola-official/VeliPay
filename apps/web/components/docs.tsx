import Link from "next/link";

/**
 * The documentation, as chapters rather than one scroll.
 *
 * The order here is the reading order: it drives the sidebar, the chapter list
 * on the index, and the "next" link at the foot of every page. Add a page in
 * one place and it appears in all three.
 */
export const CHAPTERS = [
  {
    group: "Start here",
    pages: [
      { slug: "", title: "What VeilPay is", blurb: "The idea in a page, and how to run it yourself." },
      { slug: "policy", title: "Spend policies", blurb: "The three limits the contract checks before money moves." },
      { slug: "receipts", title: "Sealed receipts", blurb: "How a payout is recorded so only the auditor can read it." },
    ],
  },
  {
    group: "Ways to pay",
    pages: [
      { slug: "sealed", title: "Sealed batches", blurb: "Pay people without naming them, and prove the batch adds up." },
      { slug: "milestones", title: "Pay on proof", blurb: "Commit money to a deliverable; a proof releases it." },
      { slug: "fx", title: "Other currencies", blurb: "Pay an exact sum in a currency the treasury does not hold." },
      { slug: "post-quantum", title: "Post-quantum signers", blurb: "Attestors and accounts that sign with ML-DSA, not ed25519." },
    ],
  },
  {
    group: "Know the limits",
    pages: [
      { slug: "privacy", title: "What is public", blurb: "Line by line: private, verifiable, or on the ledger for anyone." },
      { slug: "errors", title: "Errors", blurb: "Every refusal the contract can give, and what to do about it." },
    ],
  },
  {
    group: "Reference",
    pages: [
      { slug: "api", title: "Contract API", blurb: "Every function, who signs it, and what it does." },
      { slug: "sdk", title: "SDK and agents", blurb: "The TypeScript client, and the MCP server for AI agents." },
      { slug: "deployment", title: "Deployment", blurb: "Where this one lives on Testnet." },
    ],
  },
] as const;

type Page = { slug: string; title: string; blurb: string };

/** The chapters flattened into reading order, for prev/next. */
export const PAGES: Page[] = CHAPTERS.flatMap((c) => c.pages as readonly Page[]);

export const hrefFor = (slug: string) => (slug ? `/docs/${slug}` : "/docs");

/* ---- Prose primitives -------------------------------------------------- */

export function P({ children }: { children: React.ReactNode }) {
  return <p className="t-body measure mt-4 text-mute">{children}</p>;
}

export function C({ children }: { children: React.ReactNode }) {
  return <code className="rounded bg-raised px-1.5 py-0.5 font-mono text-[0.86em] text-fg">{children}</code>;
}

export function H2({ children }: { children: React.ReactNode }) {
  const id = String(children)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return (
    <h2 id={id} className="mt-12 scroll-mt-24 text-[1.4rem] leading-snug font-semibold tracking-[-0.02em] text-fg">
      {children}
    </h2>
  );
}

export function Bullets({ children }: { children: React.ReactNode }) {
  return <ul className="measure mt-4 list-disc space-y-2 pl-5 leading-relaxed text-mute marker:text-dim">{children}</ul>;
}

export function Code({ children, label }: { children: string; label?: string }) {
  return (
    <figure className="my-5 overflow-hidden rounded-[var(--radius-sheet)] border border-line bg-raised">
      {label && <figcaption className="sheet-band px-4 py-2 text-xs text-dim">{label}</figcaption>}
      <pre className="overflow-x-auto px-4 py-3.5 font-mono text-[13px] leading-relaxed text-fg">
        <code>{children}</code>
      </pre>
    </figure>
  );
}

/** A reference table. Columns are given as headers; rows as plain strings. */
export function Table({
  headers,
  rows,
  minWidth = 620,
  mono = 0,
}: {
  headers: string[];
  rows: React.ReactNode[][];
  minWidth?: number;
  /** Which column holds code, so it is set in mono. */
  mono?: number;
}) {
  return (
    <div className="mt-5 overflow-x-auto rounded-[var(--radius-sheet)] border border-line">
      <table className="w-full text-left text-sm" style={{ minWidth }}>
        <thead className="sheet-band text-[13px] text-mute">
          <tr>
            {headers.map((h) => (
              <th key={h} scope="col" className="px-4 py-2.5 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-hair">
          {rows.map((r, i) => (
            <tr key={i} className="align-top">
              {r.map((cell, j) => (
                <td
                  key={j}
                  className={`px-4 py-3 ${j === mono ? "font-mono text-[12.5px] text-fg" : "text-mute"}`}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---- Page chrome ------------------------------------------------------- */

/** The title block at the top of a chapter. */
export function DocHeader({ title, lead }: { title: string; lead: string }) {
  return (
    <header>
      <h1 className="text-[2.1rem] leading-[1.08] font-semibold tracking-[-0.03em] text-fg">{title}</h1>
      <p className="t-lead measure mt-4 text-mute">{lead}</p>
    </header>
  );
}

/**
 * Where to go next. A chapter's last line should be a way onward, not a dead
 * end, so every page carries the one before and the one after it.
 */
export function DocNav({ slug }: { slug: string }) {
  const i = PAGES.findIndex((p) => p.slug === slug);
  const prev = i > 0 ? PAGES[i - 1] : null;
  const next = i >= 0 && i < PAGES.length - 1 ? PAGES[i + 1] : null;
  if (!prev && !next) return null;
  return (
    <nav aria-label="Chapters" className="mt-16 grid gap-3 border-t border-line pt-8 sm:grid-cols-2">
      {prev ? (
        <Link
          href={hrefFor(prev.slug)}
          className="group rounded-[var(--radius-sheet)] border border-line px-4 py-3 transition-colors hover:border-mute"
        >
          <span className="text-xs text-dim">Before this</span>
          <span className="mt-1 block text-sm font-medium text-mute group-hover:text-fg">{prev.title}</span>
        </Link>
      ) : (
        <span />
      )}
      {next && (
        <Link
          href={hrefFor(next.slug)}
          className="group rounded-[var(--radius-sheet)] border border-line px-4 py-3 transition-colors hover:border-mute sm:text-right"
        >
          <span className="text-xs text-dim">Next</span>
          <span className="mt-1 block text-sm font-medium text-mute group-hover:text-fg">{next.title}</span>
        </Link>
      )}
    </nav>
  );
}
