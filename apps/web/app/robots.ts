import type { MetadataRoute } from "next";

/**
 * The console and the claim page are live Testnet tools, not reading material:
 * keeping crawlers out of them stops a stale claim page or a transient Testnet
 * error being indexed as the product. The docs are what should be found.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/claim", "/console"] }],
    sitemap: new URL("/sitemap.xml", base()).toString(),
  };
}

export function base() {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3000";
}
