import Link from "next/link";
import { Wordmark } from "@/components/brand";
import { DocsNav } from "@/components/docs-nav";

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-hidden">
      <header className="sticky top-0 z-10 border-b border-line bg-bg/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Wordmark />
            <Link href="/docs" className="text-sm text-dim hover:text-mute">
              Docs
            </Link>
          </div>
          <nav className="flex items-center gap-1 text-sm text-mute sm:gap-2">
            <a href="/skill.md" className="hidden rounded-md px-3 py-2 hover:text-fg sm:block">
              Agent guide
            </a>
            <Link
              href="/console"
              className="inline-flex h-9 items-center rounded-[var(--radius-control)] bg-fg px-3.5 font-semibold text-bg hover:bg-white"
            >
              Open the console
            </Link>
          </nav>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:grid lg:grid-cols-[14rem_1fr] lg:gap-14">
        <DocsNav />
        <main className="min-w-0 max-w-[48rem] py-12">{children}</main>
      </div>

      <footer className="border-t border-line">
        <div className="mx-auto max-w-6xl px-4 py-8 text-sm text-dim sm:px-6">
          VeilPay, built for Stellar Hacks: Full Orbit. Testnet only.
        </div>
      </footer>
    </div>
  );
}
