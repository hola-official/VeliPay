---
name: veilpay-ux
description: Design and interaction standards for VeilPay's confidential payroll, public masked explorer, and auditor decryption UI.
---

# VeilPay UI & Cryptographic UX Standards
- **Aesthetic:** Precision institutional dark mode (`#090D16` background, `#111827` cards, `#10B981` emerald for verified/decrypted states, `#F59E0B` amber for masked/encrypted commitments, monospace `JetBrains Mono` / `Geist Mono` for hashes, Contract IDs, and decrypted amounts).
- **Signature Interaction (The "Judge Wow" Moment):**
  1. In the **Public Explorer Tab**, render every salary/payout amount as a blurred/scrambled hex commitment badge (`0x9f8a...3c1e • ENCRYPTED`) with a direct link to Stellar Expert Testnet.
  2. In the **Auditor Compliance Portal Tab**, when the user pastes or clicks **"Load Demo Auditor View Key"**, animate a smooth client-side decryption reveal turning the scrambled hex badges into crisp emerald plaintext figures (`$4,500.00 USDC`) with a **"Verified Against On-Chain Commitment ✓"** pill and 1-click **Export Tax CSV** button.
- **Zero Friction Demo Mode:** Always provide a 1-click **"Use Pre-Funded Testnet Demo Wallet"** toggle alongside Freighter wallet connection so hackathon judges can test live Testnet transactions immediately.
