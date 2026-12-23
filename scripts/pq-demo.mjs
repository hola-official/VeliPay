// TESTNET ONLY. Proves the post-quantum path against the deployed contracts:
//   1. an attestor key is generated with ML-DSA-65 (FIPS 204),
//   2. the contract and the SDK agree on the key commitment it will check,
//   3. the agent commits money to a deliverable that only that attestor releases,
//   4. a forged post-quantum signature is refused on-chain,
//   5. a valid signature by the wrong attestor is refused with #35,
//   6. an ed25519 settlement cannot release it — #27,
//   7. the real attestation pays the contractor,
//   8. the deployed PQ smart account agrees with us about its own signer,
//   9. the results are appended to DEPLOYMENTS.md.
// Usage: npm run demo:pq
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  artifactId,
  fromStroops,
  generateAttestorKey,
  generateMlDsaAttestorKey,
  keypairSigner,
  mlDsaKeyHash,
  signMlDsaAttestation,
  TESTNET,
  toStroops,
  VeilPayClient,
} from "@veilpay/sdk";

const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
process.loadEnvFile(path(".env"));

const network = { ...TESTNET, contractId: process.env.VEILPAY_CONTRACT_ID || TESTNET.contractId };
const client = new VeilPayClient(network);
const operator = keypairSigner(process.env.OPERATOR_SECRET);
const admin = keypairSigner(process.env.ADMIN_SECRET);
const contractor = process.env.CONTRACTOR_1;
const pqAccount = process.env.PQ_ACCOUNT_ID;
const tx = (h) => `[\`${h.slice(0, 12)}…\`](${TESTNET.explorerUrl}/tx/${h})`;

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

// The deploy script leaves a tight daily cap. Raise it so this can be re-run.
await client.setSpendPolicy(admin, operator.publicKey, toStroops("100"), toStroops("500"));

// 1. A post-quantum attestor. In production this key lives in the CI system or
//    the delivery service that vouches for work; here it is generated.
const attestor = generateMlDsaAttestorKey();
console.log(`attestor key: ${attestor.publicKey.length / 2} bytes (ML-DSA-65)`);

// 2. The commitment is 32 bytes, so the contract stores the hash of that key.
//    Ask the contract what it will check, and confirm we computed the same.
const onChain = await client.mlDsaKeyHash(attestor.publicKey);
const local = mlDsaKeyHash(attestor.publicKey);
if (onChain !== local) throw new Error(`key hash disagrees: contract ${onChain} vs sdk ${local}`);
console.log("contract and SDK agree on the key commitment:", local.slice(0, 16) + "…");

// 3. Money committed to a deliverable only this attestor can release.
const created = await client.createMilestone(operator, {
  recipient: contractor,
  amount: toStroops("2"),
  kind: "ml-dsa-attestation",
  expect: local,
  role: "Engineer",
  invoiceId: "PQ-001",
  deliverable: "Post-quantum attested delivery",
});
const id = created.result;
console.log("milestone", id, "committed, awaiting a post-quantum attestation", created.hash);

const artifact = artifactId("veilpay-pq-demo-artifact");
const digest = await client.getAttestationDigest(id, artifact);

// 4. A signature that is not a signature.
const good = signMlDsaAttestation(attestor.secretKey, digest);
const forged = good.slice(0, -2) + (good.slice(-2) === "00" ? "01" : "00");
const refusedForged = await refused("a forged post-quantum signature", () =>
  client.settleWithMlDsaAttestation(operator, id, artifact, attestor.publicKey, forged),
);

// 5. A perfectly valid signature — by somebody the employer never named.
const impostor = generateMlDsaAttestorKey();
const refusedImpostor = await refused("a valid signature from the wrong attestor", () =>
  client.settleWithMlDsaAttestation(
    operator,
    id,
    artifact,
    impostor.publicKey,
    signMlDsaAttestation(impostor.secretKey, digest),
  ),
);

// 6. The schemes do not substitute for each other.
const refusedClassical = await refused("an ed25519 attestation on a post-quantum milestone", () =>
  client.settleWithAttestation(operator, id, artifact, "00".repeat(64)),
);

// 7. The real thing. Anyone may submit it — the recipient was fixed at creation.
const before = await client.tokenBalance(contractor);
const settled = await client.settleWithMlDsaAttestation(operator, id, artifact, attestor.publicKey, good);
const after = await client.tokenBalance(contractor);
console.log(
  `paid: contractor received ${fromStroops(after - before)} XLM on a post-quantum attestation`,
  settled.hash,
);
const milestone = await client.getMilestone(id);
if (!milestone.settled) throw new Error("the contract reported no settlement");
console.log("milestone kind read back as:", milestone.kind);

// 8. The smart account, if one is deployed: does it agree about its own signer?
let accountLine = "_not deployed — set `PQ_ACCOUNT_ID`._";
if (pqAccount) {
  const hash = await client.pqAccountSigner(pqAccount);
  console.log("pq account", pqAccount, "enrolled signer:", hash.slice(0, 16) + "…");
  accountLine = `\`${pqAccount}\` — enrolled signer \`${hash.slice(0, 16)}…\``;
}

appendFileSync(
  path("DEPLOYMENTS.md"),
  `
## Post-quantum attestations (ML-DSA-65) — ${new Date().toISOString()}

Protocol 30 (CAP-87) lets the contract verify a FIPS 204 signature, so a
milestone attestor's promise can outlive ed25519. The transaction carrying the
settlement is still ed25519-signed, as every Stellar transaction is.

| Step | Result |
| --- | --- |
| Attestor key | ${attestor.publicKey.length / 2}-byte ML-DSA-65 verifying key, committed as \`sha256\` |
| Contract and SDK agree on the commitment | \`${local.slice(0, 24)}…\` |
| Milestone committed | ${tx(created.hash)} |
| Forged signature | ${refusedForged} |
| Valid signature, wrong attestor | ${refusedImpostor} |
| ed25519 settlement on a PQ milestone | ${refusedClassical} |
| Settled on the real attestation | ${tx(settled.hash)} |
| PQ smart account | ${accountLine} |
`,
);
console.log("appended to DEPLOYMENTS.md");
