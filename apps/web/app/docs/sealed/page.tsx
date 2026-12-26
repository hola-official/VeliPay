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

      <H2>Losing a link, and getting it back</H2>
      <P>
        A claim key is generated in your browser and only its public half is ever sent anywhere. It is not on the
        chain, not in the auditor&rsquo;s receipt and not on any server, so by default a link that is never saved is
        gone: nobody can claim that slot — not the payee, not you, not the admin — until the batch expires and the
        funds return. The console will not let you leave the page with unsaved links by accident, but an accident is
        not the only way to lose them.
      </P>
      <P>
        Set a <strong>claim master</strong> and that changes. Every claim key and blinding is then derived from that
        one secret with <C>HKDF-SHA256</C> over <C>(master, ref, index)</C> instead of being sampled, so any link can
        be rebuilt from it later. The contract is untouched by this and needs no new version: it has never seen
        anything but the public key. Nothing about the bearer property changes either — whoever holds a link still
        claims with it, without asking anybody.
      </P>
      <P>
        The reference cannot be the batch id, because the keys must exist before the transaction that assigns one. The
        console derives under the id the batch is expected to get; if another batch takes it first the links still
        work, because recovery scans nearby references and checks each candidate against the public keys the chain is
        already holding. A match is proof rather than an assumption. The amount is not derived — it is data, not a key
        — so recovery asks for it and then verifies that the amount and the derived blinding reopen the on-chain
        commitment, refusing a wrong figure instead of handing back a link that would fail at the moment somebody
        tried to use it.
      </P>
      <P>
        The master is held in that browser and never transmitted, which is the point: anywhere else could rebuild and
        spend every link you have issued. Download it, and treat the copy as you would any private key.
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
