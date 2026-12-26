/**
 * Proves the recovery story end to end against the live contract.
 *
 * Seals a batch whose claim keys are derived from a master secret, then
 * THROWS THE SECRETS AWAY -- the situation a closed browser tab creates --
 * rebuilds them from the master alone, and claims a slot with the rebuilt
 * link. If the chain accepts that signature, the links were genuinely
 * recoverable and not merely re-rendered from something still in memory.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair, Operation, TransactionBuilder, BASE_FEE, Horizon } from "@stellar/stellar-sdk";

process.loadEnvFile(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".env"));
import {
  TESTNET,
  VeilPayClient,
  keypairSigner,
  fromStroops,
  toStroops,
} from "@veilpay/sdk";
import { findClaimRef, newClaimMaster, recoverSlotSecret } from "@veilpay/sdk/claim";

const network = { ...TESTNET, contractId: process.env.VEILPAY_CONTRACT_ID || TESTNET.contractId };
const client = new VeilPayClient(network);
const operator = keypairSigner(process.env.OPERATOR_SECRET);
const sponsorKp = Keypair.fromSecret(process.env.SPONSOR_SECRET);
const sponsor = keypairSigner(process.env.SPONSOR_SECRET);
const horizon = new Horizon.Server(TESTNET.horizonUrl);

console.log("contract", network.contractId);

const master = newClaimMaster();
console.log("master secret (the only thing the employer must keep):", `${master.slice(0, 16)}…`);

const payees = [
  { amount: toStroops("1"), payee: "Ada (recovered)", role: "Engineer", invoiceId: "DERIVE-001" },
  { amount: toStroops("1.5"), payee: "Grace (recovered)", role: "Designer", invoiceId: "DERIVE-002" },
];
const created = await client.createSealedBatch(operator, payees, { master });
console.log(`sealed batch ${created.batch.id} total ${fromStroops(created.batch.total)} XLM ${created.hash}`);
console.log(`derived under ref ${created.ref}; the chain assigned id ${created.batch.id} —`, created.refMatchedId ? "matched" : "RACED, recovery will scan");

// Everything the browser was holding is now gone.
const slots = await client.getBatchSlots(created.batch.id);
console.log("\n-- the tab is closed; the links are gone --");
console.log("what is left on-chain is only the public half:", `${slots[0].claim_key.slice(0, 16)}…`);

// Rebuild from the master. The ref is found by matching the chain's own keys.
const ref = findClaimRef(master, slots, created.batch.id);
if (ref === null) throw new Error("could not find the ref — recovery failed");
console.log(`\n-- rebuilding from the master alone --`);
console.log(`found the ref by matching public keys on-chain: ${ref}`);

const index = 0;
const recovered = recoverSlotSecret(master, ref, index, payees[index].amount, slots[index]);
console.log("rebuilt slot", slots[index].id, "seed", `${recovered.seed.slice(0, 16)}…`);

try {
  recoverSlotSecret(master, ref, index, 999999n, slots[index]);
  throw new Error("a wrong amount should not have been accepted");
} catch (e) {
  if (!/does not reopen/.test(e.message)) throw e;
  console.log("refused as expected — a wrong amount does not reopen the commitment");
}

// Claim with the rebuilt link. Only the contract can say whether it is real.
const fresh = Keypair.random();
const acct = await horizon.loadAccount(sponsorKp.publicKey());
const tx = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: TESTNET.networkPassphrase })
  .addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: fresh.publicKey() }))
  .addOperation(Operation.createAccount({ destination: fresh.publicKey(), startingBalance: "0" }))
  .addOperation(Operation.endSponsoringFutureReserves({ source: fresh.publicKey() }))
  .setTimeout(60)
  .build();
tx.sign(sponsorKp, fresh);
await horizon.submitTransaction(tx);

const claim = await client.claimWithSecret(sponsor, slots[index].id, fresh.publicKey(), recovered);
const balance = (await horizon.loadAccount(fresh.publicKey())).balances.find((b) => b.asset_type === "native").balance;
console.log(`\nclaimed with the REBUILT link: ${claim.hash}`);
console.log(`the account that held nothing now holds ${balance} XLM`);
console.log("\nthe link was reconstructed from one 32-byte secret, and the contract accepted it.");
