import type { Metadata } from "next";
import { C, DocHeader, DocNav, H2, P, Table } from "@/components/docs";

export const metadata: Metadata = {
  title: "Post-quantum signers · VeilPay docs",
  description:
    "Milestone attestors and Stellar accounts that sign with ML-DSA-65, verified on-chain under Protocol 30.",
};

export default function PostQuantum() {
  return (
    <>
      <DocHeader
        title="Post-quantum signers"
        lead="An attestor's key can sit in a CI system for years. VeilPay lets it sign with ML-DSA-65 instead of ed25519, and the contract checks it on-chain."
      />

      <P>
        A milestone attestor vouches that work landed, and its signature is what releases the money. Protocol 30 taught
        the Stellar host to verify <C>ML-DSA</C>, the lattice signature scheme NIST standardised in FIPS 204, so a
        milestone can ask for one. Nothing else about the flow changes: the recipient is still fixed when the milestone
        is created, so a post-quantum proof still cannot redirect the payment — it only decides whether it happens.
      </P>

      <H2>What it does not do</H2>
      <P>
        The transaction carrying the settlement is still signed with ed25519, as every Stellar transaction is. Protocol
        30 added verification <em>inside contracts</em>, not a new envelope signature. So this hardens the attestor&apos;s
        promise, not the network path. Post-quantum signing for ordinary Stellar accounts is on the roadmap, not
        shipped — be precise about that distinction rather than calling the whole thing quantum-safe.
      </P>

      <H2>Why the key is stored as a hash</H2>
      <P>
        An ML-DSA-65 verifying key is 1952 bytes and a signature is 3309. The milestone&apos;s <C>expect</C> field holds
        32 bytes, so it commits to <C>sha256(public_key)</C> and whoever settles presents the key alongside the
        signature. The contract hashes it and compares before verifying anything, answering{" "}
        <C>#35 MlDsaKeyMismatch</C> when the key is not the attestor the employer named. This is the arrangement the
        other ML-DSA verifiers on Stellar use, for the same reason, and it concedes nothing: a key that hashes correctly
        is the enrolled key.
      </P>

      <H2>The context string</H2>
      <P>
        FIPS 204 lets the signer choose a domain separation string, and every project on Stellar chose a different one.
        VeilPay attestations are signed under <C>veilpay-mldsa-v1</C> and the post-quantum account under{" "}
        <C>veilpay-pq-account-v1</C>, so a signature made for another project will not authorise anything here, and ours
        will not work there. Changing either string invalidates every signature made under it.
      </P>

      <H2>The post-quantum account</H2>
      <P>
        <C>contracts/pq-account/</C> is a contract account whose <C>__check_auth</C> accepts one ML-DSA-65 signer and
        nothing else. Make it VeilPay&apos;s operator or admin and that authority is post-quantum, while the spend caps
        and instant revocation carry on working — the contract never learns which scheme authorised the call.
      </P>
      <P>
        It has exactly one signer deliberately. An account that accepted <em>either</em> ed25519 <em>or</em> ML-DSA for
        the same action would be no safer than ed25519: an attacker who can forge the weaker signature never touches the
        stronger one. Requiring both is a real design; offering a choice is not.
      </P>

      <H2>What it costs</H2>
      <P>
        The expense is in the bytes, not the arithmetic. Both figures are checked against real mainnet resource limits
        by a test, not estimated.
      </P>
      <Table
        headers={["Operation", "CPU instructions", "Share of the 100M limit"]}
        rows={[
          ["Milestone settled on an ML-DSA attestation", "3,015,726", "3.0%"],
          ["__check_auth on the post-quantum account", "2,675,104", "2.7%"],
        ]}
      />

      <DocNav slug="post-quantum" />
    </>
  );
}
