"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CHAPTERS, hrefFor } from "./docs";

/**
 * The chapter list. The page you are on takes the margin rule, the same device
 * the console uses for its current section, so the two read as one product.
 */
export function DocsNav() {
  const path = usePathname();
  return (
    <aside className="hidden lg:block">
      <nav aria-label="Documentation" className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto py-12 text-sm">
        {CHAPTERS.map((chapter) => (
          <div key={chapter.group} className="mb-6">
            <p className="mb-2 px-3 text-[13px] font-medium text-dim">{chapter.group}</p>
            <ul>
              {chapter.pages.map((p) => {
                const href = hrefFor(p.slug);
                const here = path === href;
                return (
                  <li key={p.slug}>
                    <Link
                      href={href}
                      aria-current={here ? "page" : undefined}
                      className={`block border-l-2 py-1.5 pl-3 transition-colors ${
                        here ? "border-l-fg font-medium text-fg" : "border-l-transparent text-mute hover:text-fg"
                      }`}
                    >
                      {p.title}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  );
}
