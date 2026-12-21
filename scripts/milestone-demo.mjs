// TESTNET ONLY. Runs the pay-on-proof flow against the deployed contract:
//   1. the agent commits money to a deliverable, attested by a named attestor,
//   2. the money is reserved — visible to the contractor, spendable by nobody,
//   3. a forged attestation is refused on-chain,
//   4. the attestor signs the artifact and anyone may submit it; the contract pays,
//   5. a second milestone releases on a bare artifact instead, for comparison,
//   6. the wrong artifact is refused with #26, and the wrong proof kind with #27,
//   7. the auditor opens the receipts the settlements wrote,
//   8. the results are appended to DEPLOYMENTS.md.
// Usage: npm run demo:milestone
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  artifactId,
  fromStroops,
  generateAttestorKey,
  keypairSigner,
  openReceipt,
  preimageExpect,
  signAttestation,
  TESTNET,
  toStroops,
  VeilPayClient,
} from "@veilpay/sdk";

const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
process.loadEnvFile(path(".env"));

const network = { ...TESTNET, contractId: process.env.VEILPAY_CONTRACT_ID || TESTNET.contractId };
const client = new VeilPayClient(network);
const operator = keypairSigner(process.env.OPERATOR_SECRET);
const contractor = process.env.CONTRACTOR_1;
const tx = (h) => `[\`${h.slice(0, 12)}…\`](${TESTNET.explorerUrl}/tx/${h})`;

/** Runs a call that the contract must refuse, and reports how. */
async function refused(label, fn) {
  try {
    await fn();
    throw new Error(`${label}: the contract accepted a call it should have refused`);
  } catch (e) {
    if (/should have refused/.test(e.message)) throw e;
    const how = e.code ? `${e.name} (#${e.code})` : e.message.slice(0, 90);
    console.log("refused as expected —", label + ":", how);
    return how;
  }
}

console.log("contract", network.contractId);
if (!contractor) throw new Error("CONTRACTOR_1 is not set; run scripts/deploy-testnet.mjs first");

// 1. An attestor the employer already trusts: in production this is a CI bot or
//    the endpoint issuing receipts, holding its own key. Here it is generated.
const attestor = generateAttestorKey();
const reservedBefore = await client.getReserved();

const attested = await client.createMilestone(operator, {
  recipient: contractor,
  amount: toStroops("3"),
  kind: "attestation",
  expect: attestor.publicKey,
  role: "Engineer",
  invoiceId: "MS-001",
  deliverable: "Ship the claim page",
});
console.log("milestone", attested.result, "committed, awaiting an attestation", attested.hash);

// 2. The money is reserved: promised to this deliverable, spendable by nobody else.
const reservedAfter = await client.getReserved();
const committed = await client.getMilestone(attested.result);
console.log("reserved", fromStroops(reservedBefore), "→", fromStroops(reservedAfter), "XLM");
if (reservedAfter - reservedBefore !== committed.amount) throw new Error("the milestone did not reserve its amount");
if (committed.settled) throw new Error("a fresh milestone must not be settled");

// 3. A signature from anyone but the named attestor is refused by the contract.
const artifact = "https://github.com/veilpay/veilpay/commit/9f2c1ab";
const id = artifactId(artifact);
const digest = await client.getAttestationDigest(attested.result, id);
const impostor = generateAttestorKey();
const forged = await refused("an attestation signed by the wrong key", () =>
  client.settleWithAttestation(operator, attested.result, id, signAttestation(impostor.secretKey, digest)),
);

// ...and so is a real signature over a different artifact.
const otherId = artifactId("https://github.com/veilpay/veilpay/commit/deadbee");
const swapped = await refused("the attestor's signature over a different artifact", () =>
  client.settleWithAttestation(operator, attested.result, otherId, signAttestation(attestor.secretKey, digest)),
);

// 4. The real attestation. Note who submits it: the operator relays a signature
//    it did not produce and cannot alter, and the money can only go to the
//    recipient fixed when the milestone was created.
const balanceBefore = await client.tokenBalance(contractor);
const settled = await client.settleWithAttestation(operator, attested.result, id, signAttestation(attestor.secretKey, digest));
const balanceAfter = await client.tokenBalance(contractor);
const paid = await client.getMilestone(attested.result);
console.log("settled on proof:", fromStroops(balanceAfter - balanceBefore), "XLM paid, receipt", paid.record_id, settled.hash);
if (balanceAfter - balanceBefore !== committed.amount) throw new Error("the recipient was not paid the committed amount");
if (paid.artifact !== id) throw new Error("the contract did not record the artifact that released the milestone");
if ((await client.getReserved()) !== reservedBefore) throw new Error("settling did not release the reservation");

// 5. The other proof kind: no attestor, just the artifact itself.
const secret = "invoice-7781-delivered";
const { expect, artifact: preimage } = preimageExpect(secret);
const bare = await client.createMilestone(operator, {
  recipient: contractor,
  amount: toStroops("2"),
  kind: "preimage",
  expect,
  role: "Designer",
  invoiceId: "MS-002",
  deliverable: "Deliver the brand kit",
});
console.log("milestone", bare.result, "committed, awaiting the artifact itself", bare.hash);

// 6. The wrong artifact is refused, and so is the wrong kind of proof.
const wrongArtifact = await refused("the wrong artifact", () =>
  client.settleWithPreimage(operator, bare.result, preimageExpect("invoice-7781-almost").artifact),
);
const wrongKind = await refused("an attestation offered to a preimage milestone", () =>
  client.settleWithAttestation(operator, bare.result, id, signAttestation(attestor.secretKey, digest)),
);

const bareBefore = await client.tokenBalance(contractor);
const bareSettled = await client.settleWithPreimage(operator, bare.result, preimage);
const barePaid = fromStroops((await client.tokenBalance(contractor)) - bareBefore);
console.log("settled on the artifact:", barePaid, "XLM paid", bareSettled.hash);

// ...and it only pays once.
const replay = await refused("presenting the same artifact again", () => client.settleWithPreimage(operator, bare.result, preimage));

// 7. Both settlements wrote ordinary audit records, so the auditor needs no
//    new export path: the same view key opens them.
let audit = "skipped (AUDITOR_VIEW_KEY not set)";
if (process.env.AUDITOR_VIEW_KEY) {
  const records = await client.fetchPublicLedger();
  const opened = [paid.record_id, (await client.getMilestone(bare.result)).record_id].map((rid) => {
    const r = records.find((x) => x.id === rid);
    if (!r) throw new Error(`record ${rid} is missing from the audit ledger`);
    return openReceipt(process.env.AUDITOR_VIEW_KEY, r);
  });
  console.log("auditor decrypted:", opened.map((r) => `${r.deliverable} → ${fromStroops(BigInt(r.amount))} XLM`).join(", "));
  audit = opened.map((r) => `"${r.deliverable}" ${fromStroops(BigInt(r.amount))} XLM`).join("; ");
}

appendFileSync(
  path("DEPLOYMENTS.md"),
  `
## Pay-on-proof milestones (${new Date().toISOString().slice(0, 10)})

Generated by \`scripts/milestone-demo.mjs\` against \`${network.contractId}\`.

| Step | Result |
|---|---|
| Milestone #${attested.result}: 3 XLM committed to a deliverable, attestor named | ${tx(attested.hash)} |
| Treasury reserved while it waits | ${fromStroops(reservedBefore)} → ${fromStroops(reservedAfter)} XLM |
| Attestation signed by the wrong key | refused: ${forged} |
| The attestor's signature over a different artifact | refused: ${swapped} |
| Attestation accepted; recipient paid ${fromStroops(balanceAfter - balanceBefore)} XLM, receipt #${paid.record_id} | ${tx(settled.hash)} |
| Milestone #${bare.result}: 2 XLM released by the artifact itself, no attestor | ${tx(bare.hash)} |
| The wrong artifact | refused: ${wrongArtifact} |
| An attestation offered to a preimage milestone | refused: ${wrongKind} |
| Artifact accepted; recipient paid ${barePaid} XLM | ${tx(bareSettled.hash)} |
| Presenting the same artifact twice | refused: ${replay} |
| Auditor opened the receipts both settlements wrote | ${audit} |
`,
);
console.log("appended to DEPLOYMENTS.md");
