import type { Metadata } from "next";
import { C, DocHeader, DocNav, H2, P } from "@/components/docs";

export const metadata: Metadata = {
  title: "Other currencies · VeilPay docs",
  description: "Pay an exact sum in a currency the treasury does not hold, bought at an admin-allowlisted DEX venue in the same transaction.",
};

export default function Fx() {
  return (
    <>
      <DocHeader
        title="Paying in another currency"
        lead="The treasury holds one asset. A contractor who wants another is owed an exact sum of it, so the swap is quoted backwards: name the output, and bound what the treasury may spend to get it."
      />

      <H2>One transaction, or none</H2>
      <P>
        <C>execute_fx_payout</C> buys the payout currency and pays the batch in a single transaction, so nobody is ever
        half-paid at a stale rate — either every contractor is paid in full, or nothing moves.
      </P>

      <H2>Who carries the exchange-rate risk</H2>
      <P>
        The employer, and deliberately so. A contractor asked for 1,200 of their own currency and receives 1,200 of it;
        if the rate moved overnight, the treasury pays more. <C>amount_in_max</C> is the employer&apos;s protection:
        anything dearer is refused with <C>FxQuoteTooExpensive (#33)</C> rather than quietly overpaid, because the rate
        is read off the pool again when the transaction lands, not when the form was filled in.
      </P>
      <P>
        The spend policy is checked against <C>amount_in_max</C>, not against the payout. That is the only figure
        denominated in money the employer actually holds — a cap in treasury currency cannot say anything meaningful
        about a sum in someone else&apos;s. What is charged against the rolling budget afterwards is what the swap
        really cost, not the bound.
      </P>

      <H2>Which venues may be used</H2>
      <P>
        Venues are allowlisted by the admin as <C>(router, token_out)</C> pairs, and the pair matters as much as the
        router: a real exchange will sell a worthless token as readily as a good one, so &ldquo;which venue&rdquo; and
        &ldquo;what may be bought there&rdquo; have to be one decision. Given that pair the route in between cannot hurt
        the treasury, because the router guarantees the output is exact and the input is at most the bound, whatever
        path it takes.
      </P>
      <P>
        On Testnet the venue is the live{" "}
        <a
          className="underline decoration-line underline-offset-4 hover:text-fg"
          href="https://docs.soroswap.finance/"
          target="_blank"
          rel="noreferrer noopener"
        >
          Soroswap
        </a>{" "}
        router, called directly on-chain — no API key, no off-chain quote service.
      </P>

      <H2>The authorization, which is the hard part</H2>
      <P>
        The router pulls the input <em>from VeilPay</em> and sends the output back to it, so VeilPay has to authorize a
        token transfer that someone else performs on its behalf. The contract grants exactly that, scoped to the one
        pool, token and amount the swap needs, and nothing more. A venue that tried to move anything else would find
        itself unauthorized, and one that takes the money without delivering is caught by a balance check before a
        single contractor is paid.
      </P>
      <P>
        No Soroban test mode can verify that grant — one grants the transfer regardless of whether the contract asked,
        the other forbids asking at all — so the contract tests say so plainly instead of asserting a guarantee they
        never check, and <C>npm run demo:fx</C> against the real router is the proof. It earned its keep: it caught the
        grant being consumed by a balance read that sat between it and the swap, which every unit test passed straight
        through.
      </P>

      <H2>What is public</H2>
      <P>
        A cross-currency payout is a trade on a public DEX, so the rate and the amounts in it are visible. What stays
        private is the same as for any other payout: the role, invoice and memo, in the sealed receipt.
      </P>

      <DocNav slug="fx" />
    </>
  );
}
