import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Claim your payment · VeilPay",
  description: "Claim a sealed VeilPay payout to a passkey wallet, Freighter or any Stellar address. No fee, no app.",
  robots: { index: false },
  referrer: "no-referrer",
};

export default function ClaimLayout({ children }: { children: React.ReactNode }) {
  return children;
}
