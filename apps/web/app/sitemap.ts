import type { MetadataRoute } from "next";
import { PAGES, hrefFor } from "@/components/docs";
import { base } from "./robots";

export default function sitemap(): MetadataRoute.Sitemap {
  const root = base();
  const urls = ["/", ...PAGES.map((p) => hrefFor(p.slug))];
  return [...new Set(urls)].map((path) => ({
    url: new URL(path, root).toString(),
    changeFrequency: "weekly" as const,
    priority: path === "/" ? 1 : 0.7,
  }));
}
