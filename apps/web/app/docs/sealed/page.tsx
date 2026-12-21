import type { Metadata } from "next";
import { C, Code, DocHeader, DocNav, H2, P } from "@/components/docs";

export const metadata: Metadata = {
  title: "Sealed batches · VeilPay docs",
  description:
    "Pay up to 20 people without naming them on-chain, prove the hidden amounts add up to the public total, and let recipients claim with no wallet and no fee.",
};

export default function Sealed() {
  return (
    <>
      <DocHeader
        title="Sealed batches and claim links"
        lead="A sealed batch pays up to 20 people without naming any of them on-chain. The ledger sees one total; who shares it, and in what proportion, is never written down."
      />

      <H2>What the contract is told</H2>
      <P>
        The employer&apos;s browser creates, for each payee, a random blinding factor and a one-time ed25519 claim key.
        It sends the contract only:
      </P>
      <ul className="measure mt-4 list-disc space-y-2 pl-5 leading-relaxed text-mute marker:text-dim">
        <li>the batch <C>total</C>, checked against the operator&apos;s limits;</li>
        <li>per slot, <C>commitment = amount·G + blinding·H</C> on BN254 G1;</li>
        <li>per slot, the claim key&apos;s public half and a receipt sealed to the auditor;</li>
        <li>once per batch, <C>blinding_sum = Σ blinding</C>.</li>
      </ul>
      <P>
        The total moves into a <C>Reserved</C> counter the contract never lets exceed the treasury, so every
        outstanding link is funded. Links expire after 30 days, after which the admin can release what is left.
      </P>

      <H2>Proving a batch adds up</H2>
      <P>
        Commitments like these are additively homomorphic, so the contract can check a batch without opening it. It adds
        the slot commitments and requires the result to equal <C>total·G + blinding_sum·H</C>. Because nobody knows{" "}
        <C>log<sub>G</sub>(H)</C> — <C>H</C> comes out of a hash, not out of <C>G</C> — the only way to satisfy that
        equation is for the hidden amounts to really sum to the declared total. No proving system, no trusted setup, no
        circuit: about 46,500 CPU instructions for a 20-slot batch against a 100 million mainnet limit.
      </P>
      <P>
        This matters because the alternative is worse than it looks. Without the check an employer could seal slots
        promising 800 XLM into a batch reserving 500, and nothing would be visibly wrong: early claimants would be paid
        in full and the shortfall would surface only when a late claimant found the batch empty. No recipient could tell
        their link was underfunded. Now such a batch is refused outright with <C>BatchNotBalanced (#22)</C>, and anyone
        can repeat the check — the Explorer does it in your browser from public data, and <C>verify_batch_sum</C> re-runs
        it on-chain.
      </P>
      <P>
        One gap remains, and it is worth naming: the check constrains the <em>sum</em>, not each part. A malicious
        employer could commit to an amount outside the sensible range so that the field arithmetic still balances. Such
        a slot is unclaimable rather than profitable — the amount would not be representable as a payout — so it costs
        the employer rather than stealing from anyone. Closing it properly needs a per-slot range proof, which is the
        next piece of work.
      </P>

      <H2>The claim link</H2>
      <Code label="Claim link">{`https://<host>/claim#v2.<slotId>.<claimKey>.<amount>.<blinding>`}</Code>
      <P>
        Everything after <C>#</C> stays in the browser; it is never sent to the server. Treat a link like cash: whoever
        holds it can claim it. The recipient allowlist does not apply to sealed batches, since recipients are unknown
        when the batch is created.
      </P>

      <H2>Claiming with no wallet and no fee</H2>
      <P>
        <C>claim</C> needs no account signature. The claimer&apos;s browser signs{" "}
        <C>sha256(domain ‖ contract ‖ slot ‖ to)</C> with the link&apos;s claim key, and the contract verifies it.
        Because the destination is inside the signature, a relayer cannot redirect the payment — which is what makes it
        safe for VeilPay&apos;s sponsor account to submit the transaction and pay the fee.
      </P>
      <P>
        Recipients without a wallet can use a passkey. With the WebAuthn PRF extension the passkey produces a stable
        secret, which is hashed into a Stellar key. The sponsor creates that account with sponsored reserves, so it
        starts with 0 XLM and costs the recipient nothing. The same passkey opens the account again on any device it
        syncs to. Freighter, or any address you already have, also works.
      </P>

      <H2>What a claim reveals</H2>
      <P>
        The amount and destination of one slot become public when <em>that</em> slot is claimed, since the claim is an
        ordinary token transfer. It reveals nothing about the others. So &ldquo;individual salaries are not on the
        ledger&rdquo; is fair for a sealed batch; &ldquo;nothing is ever revealed&rdquo; is not.
      </P>

      <DocNav slug="sealed" />
    </>
  );
}
