#!/usr/bin/env node
// VeilPay agent CLI. TESTNET ONLY.
import { checkBudget, commitMilestone, listAuditReceipts, listFxVenues, listMilestones, payContractor, payInCurrency, proveMilestone } from "./agent.js";
import { generateAttestorKey, preimageExpect } from "@veilpay/sdk";

const [cmd, ...rest] = process.argv.slice(2);
const flag = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const show = (v: unknown) => console.log(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x), 2));

async function demo() {
  console.log("VeilPay agent demo (Stellar Testnet)\n");
  const before = await checkBudget();
  console.log(`1. check_budget: ${before.remaining_24h_xlm} XLM left today (max ${before.max_per_tx_xlm} per tx)`);
  if (!before.active) throw new Error("operator is revoked; reinstate it with set_spend_policy first");

  const small = Math.min(5, Number(before.remaining_24h_xlm));
  if (small > 0) {
    const ok = await payContractor({ recipient: "contractor-1", amountXlm: String(small), role: "Engineer", invoiceId: `DEMO-${Date.now()}` });
    if (ok.status !== "paid") throw new Error(`approved payout was rejected: ${JSON.stringify(ok)}`);
    console.log(`2. pay_contractor ${small} XLM -> paid, record #${ok.record_id}\n   ${ok.explorer}`);
  } else {
    console.log("2. no budget left in the current 24h window; skipping the approved payout");
  }

  const over = String(Number(before.max_per_tx_xlm) + 1);
  const bad = await payContractor({ recipient: "contractor-1", amountXlm: over, role: "Engineer", invoiceId: "DEMO-OVERCAP" });
  if (bad.status !== "rejected_by_contract") throw new Error(`over-cap payout was NOT rejected: ${JSON.stringify(bad)}`);
  console.log(`3. pay_contractor ${over} XLM -> rejected by the Soroban contract: ${bad.error} (#${bad.code})`);
  console.log("   (rejected while simulating against the live contract, so no transaction was submitted)");

  const after = await checkBudget();
  console.log(`4. check_budget: ${after.remaining_24h_xlm} XLM left today`);
}

const usage = `usage: veilpay <command>
  budget                                  remaining 24h budget and policy
  pay <contractor-1|contractor-2|G...> <xlm> [--role R] [--invoice ID]
  receipts [--limit N]                    audit records (decrypted if AUDITOR_VIEW_KEY is set)
  milestones [--limit N]                  committed milestones and what each awaits
  commit <recipient> <xlm> --for "<deliverable>" [--artifact "<secret>" | --attestor <hex pubkey>]
                                          commit money to a deliverable; prints the attestor key if it generates one
  prove <milestone-id> --artifact "<text>" [--attestation <hex sig>]
                                          submit the proof; the contract checks it and pays
  venues                                  currencies this treasury can pay in besides its own
  pay-in <recipient> <token-address> <amount>
                                          pay an exact sum in another currency, bought at an allowlisted venue
  demo                                    approved payout, then an over-cap payout the contract rejects`;

try {
  if (cmd === "budget") show(await checkBudget());
  else if (cmd === "pay" && rest[0] && rest[1])
    show(await payContractor({ recipient: rest[0], amountXlm: rest[1], role: flag("role"), invoiceId: flag("invoice") }));
  else if (cmd === "receipts") show(await listAuditReceipts(Number(flag("limit") ?? 10)));
  else if (cmd === "milestones") show(await listMilestones(Number(flag("limit") ?? 10)));
  else if (cmd === "venues") show(await listFxVenues());
  else if (cmd === "pay-in" && rest[0] && rest[1] && rest[2])
    show(await payInCurrency({ recipient: rest[0], tokenOut: rest[1], amount: rest[2], role: flag("role"), router: flag("router") }));
  else if (cmd === "commit" && rest[0] && rest[1]) {
    const deliverable = flag("for");
    if (!deliverable) throw new Error("say what the money is for: --for \"<deliverable>\"");
    const secret = flag("artifact");
    // An artifact makes it a preimage milestone; otherwise an attestor signs.
    // Generating the attestor key here is a convenience for trying the flow:
    // a real attestor holds its own key, in CI or in the service issuing receipts.
    let generated;
    const [kind, expect] = secret
      ? ["preimage" as const, preimageExpect(secret).expect]
      : ["attestation" as const, flag("attestor") ?? (generated = generateAttestorKey()).publicKey];
    const out = await commitMilestone({ recipient: rest[0], amountXlm: rest[1], kind, expect, deliverable, role: flag("role") });
    show(generated ? { ...out, attestor: generated, warning: "TESTNET ONLY. Save the attestor secret: nothing else can release this milestone." } : out);
  } else if (cmd === "prove" && rest[0]) {
    const artifact = flag("artifact");
    if (!artifact) throw new Error("pass the proof: --artifact \"<text>\"");
    show(await proveMilestone({ milestoneId: Number(rest[0]), artifact, attestation: flag("attestation") }));
  }
  else if (cmd === "demo") await demo();
  else {
    console.log(usage);
    process.exitCode = cmd ? 1 : 0;
  }
} catch (e) {
  console.error(`error: ${(e as Error).message}`);
  process.exitCode = 1;
}
