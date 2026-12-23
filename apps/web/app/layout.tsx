import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Schibsted_Grotesk } from "next/font/google";
import { ChunkRecovery } from "@/components/chunk-recovery";
import { AppStateProvider } from "@/lib/state";
import "./globals.css";

/**
 * Fonts are self-hosted by next/font rather than fetched from Google at
 * runtime: it downloads them at build time, serves them from our own origin,
 * and reserves the right metrics up front, so there is no render-blocking
 * round trip to a third party and no reflow when they land.
 */
const sans = Schibsted_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans-face",
  display: "swap",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-mono-face",
  display: "swap",
});

/** Absolute URLs for social cards. Vercel sets VERCEL_PROJECT_PRODUCTION_URL. */
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL
  ? process.env.NEXT_PUBLIC_SITE_URL
  : process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: "VeilPay: payroll and agent payouts on Stellar", template: "%s | VeilPay" },
  description:
    "Policy-capped payroll and AI-agent payouts on Stellar. The contract enforces each agent's budget; every payout leaves a receipt only your auditor can open.",
  openGraph: {
    type: "website",
    siteName: "VeilPay",
    title: "VeilPay: payroll and agent payouts on Stellar",
    description:
      "The contract enforces each agent's budget. Every payout leaves a receipt only your auditor can open.",
  },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { themeColor: "#0a0f1c" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body className="min-h-screen font-sans antialiased">
        <ChunkRecovery />
        <AppStateProvider>{children}</AppStateProvider>
      </body>
    </html>
  );
}
