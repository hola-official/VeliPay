import type { Metadata } from "next";
import { C, DocHeader, DocNav, H2, P } from "@/components/docs";

export const metadata: Metadata = {
  title: "Spend policies · VeilPay docs",
  description: "The three limits the contract checks before any money moves, and why splitting a payment cannot get around them.",
};

export default function Policy() {
  return (
    <>
      <DocHeader
        title="Spend policies"
        lead="What an operator is allowed to spend is a contract rule, not an application setting. Whatever the software on the other end decides — a payroll clerk, a script, a language model — the contract checks these three limits before any money moves."
      />

      <H2>The three limits</H2>
      <ul className="measure mt-4 space-y-5">
        <li>
          <p className="text-[15px] font-medium text-fg">Per-payout limit</p>
          <p className="t-body mt-1 text-mute">
            Applies to the whole batch total, not to each line. Splitting one large payment into many small items
            therefore cannot get around it — the usual way a naive cap is defeated.
          </p>
        </li>
        <li>
          <p className="text-[15px] font-medium text-fg">Rolling 24-hour budget</p>
          <p className="t-body mt-1 text-mute">
            Tracked in hourly buckets, so it is a true rolling window rather than a figure that resets at midnight.
            Spend is never more than the cap over any 24-hour span, and budget frees up 24 to 25 hours after it was
            used.
          </p>
        </li>
        <li>
          <p className="text-[15px] font-medium text-fg">Recipient allowlist</p>
          <p className="t-body mt-1 text-mute">
            Optional, up to 100 addresses, for named payouts. It does not apply to sealed batches, because their
            recipients are unknown when the batch is created.
          </p>
        </li>
      </ul>

      <H2>Revoking an operator</H2>
      <P>
        The admin can revoke an operator at any time, and the next payout fails with <C>OperatorRevoked (#6)</C>. There
        is no grace period and nothing in flight to drain: the check happens at the start of every paying call.
        Re-setting the policy reinstates the operator.
      </P>
      <P>
        Re-setting a policy deliberately does <em>not</em> erase spend already recorded in the window. Raising a cap
        widens what is left; it does not hand back what was used. Otherwise the daily cap would be advisory — an
        operator that could also set its own policy could spend its budget, reset, and spend it again.
      </P>

      <H2>What counts against the limits</H2>
      <P>
        Every way of paying draws on the same budget. A named payout is charged its batch total; a sealed batch its
        public total; a milestone its amount, charged when the milestone is <em>created</em> rather than when it
        settles, because the money is withheld from other payouts for the whole window. A cross-currency payout is
        checked against the bound on what the treasury may spend, and charged what the swap actually cost.
      </P>

      <DocNav slug="policy" />
    </>
  );
}
