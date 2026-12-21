import type { Metadata } from "next";
import { DocHeader, DocNav, H2, P, Table } from "@/components/docs";

export const metadata: Metadata = {
  title: "Contract API · VeilPay docs",
  description: "Every VeilPay contract function, who signs it, and what it does.",
};

const writes: [string, string, string][] = [
  ["initialize(admin, token, auditor_pubkey)", "admin", "One-time setup: the payout token (XLM SAC) and the auditor's X25519 key."],
  ["set_spend_policy(operator, max_per_tx, daily_cap, allowed_recipients)", "admin", "Lets an operator pay. Re-setting keeps recent spend in the window."],
  ["revoke_operator(operator)", "admin", "Stops an operator immediately. Re-set the policy to reinstate."],
  ["update_auditor_key(new_pubkey)", "admin", "Rotates the auditor key. Old receipts keep their key version."],
  ["deposit_treasury(from, amount)", "from", "Moves tokens into the contract treasury."],
  ["withdraw_treasury(to, amount)", "admin", "Recovers free funds. Anything already promised — unclaimed slots, unsettled milestones — cannot be withdrawn."],
  ["execute_confidential_payout(operator, batch)", "operator", "Pays up to 20 known addresses and stores a sealed receipt for each."],
  ["create_sealed_batch(operator, total, slots, blinding_sum)", "operator", "Reserves a public total for up to 20 unnamed payees, one claim slot each. Refused unless the slots' hidden amounts sum to the total."],
  ["claim(slot_id, to, amount, blinding, signature)", "anyone", "Pays one slot to `to`. Authorized by the slot's one-time claim key, so a sponsor can submit it."],
  ["close_expired_batch(batch_id)", "admin", "After 30 days, releases a batch's unclaimed funds back to the free treasury."],
  ["create_milestone(operator, recipient, amount, kind, expect, commitment, ciphertext)", "operator", "Commits money to one deliverable. Reserved and charged against the caps at once; pays only against a proof."],
  ["settle_with_attestation(milestone_id, artifact, signature)", "anyone", "Releases a milestone with the named attestor's signature over the artifact. Pays the recipient fixed at creation."],
  ["settle_with_preimage(milestone_id, artifact)", "anyone", "Releases a milestone by presenting the artifact itself."],
  ["close_expired_milestone(milestone_id)", "admin", "After 90 days, returns an unproven milestone's funds to the free treasury."],
  ["set_fx_venue(router, token_out) · remove_fx_venue(router, token_out)", "admin", "Allows, or stops, buying one token at one DEX router. The pair is one decision."],
  ["execute_fx_payout(operator, router, path, amount_in_max, batch, deadline)", "operator", "Buys the payout currency and pays the batch in one transaction. Each amount is in the payout token; the caps bind amount_in_max."],
];

const reads: [string, string][] = [
  ["get_config · get_policy · get_remaining_budget", "Contract settings, an operator's limits, and what it can still spend in the rolling 24 hours."],
  ["get_audit_records · get_record_count", "Named payout records, 50 per page."],
  ["get_reserved · get_batch_count · get_sealed_batches · get_sealed_batch · get_batch_slots · get_slot", "Sealed batches, their slots, and everything promised and not yet paid."],
  ["get_claim_digest(slot_id, to)", "The 32 bytes a claim key signs. Clients can also compute it locally."],
  ["get_milestone · get_milestones · get_milestone_count", "Committed milestones, what each awaits, and what released the ones already paid."],
  ["get_attestation_digest(milestone_id, artifact)", "The 32 bytes an attestor signs. Covers this contract and this milestone."],
  ["get_fx_venues · quote_fx_payout(router, path, amount_out)", "Allowed venues, and what the treasury would spend right now to pay an exact sum in another currency."],
  ["commit_amount(amount, blinding) · verify_batch_sum(batch_id)", "The commitment for an (amount, blinding) pair, and a re-run of a batch's solvency check against stored state."],
];

export default function Api() {
  return (
    <>
      <DocHeader
        title="Contract API"
        lead="Every function on the contract, and who has to sign it. Reads cost nothing and need no account; anything that moves money is in the first table."
      />

      <H2>Calls that change something</H2>
      <Table headers={["Function", "Signed by", "What it does"]} rows={writes.map((r) => [...r])} minWidth={640} />
      <P>
        &ldquo;anyone&rdquo; is not an oversight. <code className="font-mono text-fg">claim</code> and the two settle
        calls carry their own proof — a claim key signature, an attestor signature, or the artifact — and that proof
        fixes the destination, so letting a stranger submit the transaction lets them pay the fee without being able to
        take the money.
      </P>

      <H2>Reads</H2>
      <Table headers={["Function", "What it returns"]} rows={reads.map((r) => [...r])} minWidth={560} />

      <DocNav slug="api" />
    </>
  );
}
