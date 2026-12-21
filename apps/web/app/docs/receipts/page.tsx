import type { Metadata } from "next";
import { C, Code, DocHeader, DocNav, H2, P } from "@/components/docs";

export const metadata: Metadata = {
  title: "Sealed receipts · VeilPay docs",
  description: "How a payout is recorded on-chain so that only the auditor can read it, and anyone can check it has not been altered.",
};

export default function Receipts() {
  return (
    <>
      <DocHeader
        title="Sealed receipts"
        lead="A payout on a public chain shows an address and a figure. What it does not show — who this person is to you, what they did, which invoice it settles — is exactly what an auditor needs. VeilPay writes that to the chain too, sealed."
      />

      <H2>What gets written</H2>
      <P>
        For each payout the SDK builds a JSON receipt, commits to it with sha256, and encrypts it to the auditor&apos;s
        X25519 key. The contract stores the commitment and the ciphertext alongside the record. The auditor decrypts in
        their own browser and checks every receipt against its on-chain commitment, so a receipt cannot be quietly
        rewritten after the fact: the commitment would stop matching.
      </P>
      <Code label="Receipt format v1">{`plaintext  = JSON { recipient, amount, role, invoiceId, timestamp, salt }
commitment = sha256(plaintext)
key        = HKDF-SHA256(X25519(ephemeral, auditor), salt = ephPub || auditorPub,
                         info = "veilpay-receipt-v1")
ciphertext = ephPub(32) || nonce(12) || tag(16) || AES-256-GCM(plaintext)`}</Code>
      <P>
        Each record also carries the auditor key version it was sealed to, so rotating the key with{" "}
        <C>update_auditor_key</C> does not strand old receipts: they stay readable with the key they were written for.
      </P>

      <H2>Who can read it</H2>
      <P>
        Only the holder of the auditor&apos;s private key. It never goes to a server — in this demo the console fetches
        a Testnet-only key into the browser and decrypts there, and in a real deployment the auditor would hold it
        themselves. The salt in each receipt means two identical payouts do not produce an identical commitment, so the
        commitments cannot be used to spot repeated amounts.
      </P>
      <P>
        Be clear about what this does and does not hide. The receipt is sealed; the <em>settlement</em> is not. A named
        payout&apos;s recipient and amount are part of the ordinary token transfer and are public. Sealing the receipt
        hides the role, the invoice and the relationship — not the figure. For hidden figures, see sealed batches.
      </P>

      <DocNav slug="receipts" />
    </>
  );
}
