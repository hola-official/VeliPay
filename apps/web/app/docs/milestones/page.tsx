import type { Metadata } from "next";
import { C, DocHeader, DocNav, H2, P } from "@/components/docs";

export const metadata: Metadata = {
  title: "Pay on proof · VeilPay docs",
  description: "Commit money to one deliverable; the contract releases it when a proof arrives, and can never redirect it.",
};

export default function Milestones() {
  return (
    <>
      <DocHeader
        title="Pay on proof"
        lead="A milestone is money committed to one deliverable. It is reserved and charged against the agent's caps the moment it is created, so a contractor can see the money is there before starting work — and no other payout can spend it meanwhile. It leaves the treasury only when a proof arrives."
      />

      <H2>Why the recipient is fixed first</H2>
      <P>
        The recipient is set when the milestone is created, and that single decision is what makes the rest safe:{" "}
        <C>settle_with_attestation</C> and <C>settle_with_preimage</C> need no authorization at all. A proof releases
        the money but can never redirect it, so anyone may submit one — including a relayer paying the fee for a
        contractor whose account is empty.
      </P>

      <H2>Two kinds of proof</H2>
      <P>
        An <strong className="font-medium text-fg">attestation</strong> milestone stores an attestor&apos;s ed25519
        public key and releases on that attestor&apos;s signature over{" "}
        <C>sha256(domain ‖ contract ‖ milestone_id ‖ artifact)</C>. Because the digest names the contract and the
        milestone, a signature cannot be replayed onto another milestone or another deployment; because it covers the
        artifact, a signature for one deliverable cannot release a milestone by presenting a different one.
      </P>
      <P>
        A <strong className="font-medium text-fg">preimage</strong> milestone stores <C>sha256(artifact)</C> and
        releases when the artifact itself is presented.
      </P>

      <H2>What each one actually proves</H2>
      <P>
        Be clear about the difference, because it is the whole security story. An attestation is a named party vouching
        that the work landed — a CI bot signing a merged commit, an endpoint signing a receipt — and is only ever as
        good as that party&apos;s own check. A preimage proves that whoever submitted it knew the artifact, which is
        not the same as the work being done: treat it as a shared secret, and expect anyone who learns it to be able to
        trigger the payment. Prefer attestation when the distinction matters.
      </P>

      <H2>Settling, and not settling</H2>
      <P>
        Settling writes an ordinary audit record, so a milestone payment appears in the same ledger as every other
        payout and the auditor needs no separate export. The artifact that released it is kept on the milestone, which
        ties a payment to the work it paid for.
      </P>
      <P>
        If no proof arrives within 90 days, the admin can return the funds to the free treasury with{" "}
        <C>close_expired_milestone</C>. The operator&apos;s spent budget is <em>not</em> refunded, because the money was
        withheld from other payouts for that whole window.
      </P>

      <H2>What stays private</H2>
      <P>
        The milestone amount is public: it is an argument to <C>create_milestone</C> and a token transfer at
        settlement. What stays sealed is the deliverable, the role and the invoice, in the receipt.
      </P>

      <DocNav slug="milestones" />
    </>
  );
}
