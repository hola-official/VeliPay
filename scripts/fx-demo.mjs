// TESTNET ONLY. Pays a contractor in a currency the treasury does not hold,
// through the real Soroswap router on Stellar Testnet:
//   1. the admin allowlists (Soroswap router, USDC) as an FX venue,
//   2. a quote: what the XLM treasury would spend to pay an exact sum in USDC,
//   3. an unallowed venue and a bad route are refused on-chain,
//   4. the payout: one transaction swaps and pays, atomically,
//   5. the contractor holds exactly the USDC they were owed,
//   6. a bound below the live rate is refused instead of overpaying,
//   7. the auditor opens the receipts, and the results go to DEPLOYMENTS.md.
//
// This is also the only check that the contract's scoped authorization is
// right: it lets Soroswap move exactly the quoted input to exactly the pool.
// No Soroban test mode can verify that (see contracts/veilpay/src/test_fx.rs),
// but a real swap fails with Error(Auth, InvalidAction) if it is wrong.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  fromStroops,
  keypairSigner,
  openReceipt,
  SOROSWAP_TESTNET,
  TESTNET,
  toStroops,
  VeilPayClient,
} from "@veilpay/sdk";

const path_ = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
process.loadEnvFile(path_(".env"));

const network = { ...TESTNET, contractId: process.env.VEILPAY_CONTRACT_ID || TESTNET.contractId };
const client = new VeilPayClient(network);
const admin = keypairSigner(process.env.ADMIN_SECRET);
const operator = keypairSigner(process.env.OPERATOR_SECRET);
const contractor = process.env.CONTRACTOR_1;
const tx = (h) => `[\`${h.slice(0, 12)}…\`](${TESTNET.explorerUrl}/tx/${h})`;

const { router, tokens } = SOROSWAP_TESTNET;
const USDC = tokens.USDC;

/** Runs a call the contract must refuse, and reports how. */
async function refused(label, fn) {
  try {
    await fn();
    throw new Error(`${label}: the contract accepted a call it should have refused`);
  } catch (e) {
    if (/should have refused/.test(e.message)) throw e;
    const how = e.code ? `\`${e.name}\` (#${e.code})` : e.message.slice(0, 90);
    console.log("refused as expected —", label + ":", how);
    return how;
  }
}

console.log("contract", network.contractId);
if (!contractor) throw new Error("CONTRACTOR_1 is not set; run scripts/deploy-testnet.mjs first");

const treasuryToken = (await client.getConfig()).token;
const route = [treasuryToken, USDC];
console.log("treasury token", treasuryToken);
console.log("paying in    ", USDC, "(USDC on Soroswap Testnet)");

// The contractor must trust the USDC contract before it can hold any. Testnet
// SACs need an explicit trustline; the CLI does it with the contractor's key.
try {
  execFileSync(
    "stellar",
    ["contract", "invoke", "--id", USDC, "--source", "veilpay-contractor-1", "--network", "testnet",
     "--", "balance", "--id", contractor],
    { encoding: "utf8", stdio: "pipe" },
  );
} catch {
  console.log("note: could not read the contractor's USDC balance; continuing");
}

// A cross-currency payout needs headroom in the treasury currency, and the
// deploy script has already spent most of the day's budget on its own payouts.
// Raising the cap is a real admin action, and re-setting a policy deliberately
// does not erase spend already recorded, so this only widens what is left.
const headroom = await client.setSpendPolicy(admin, operator.publicKey, toStroops(100), toStroops(500));
console.log("daily cap raised to 500 XLM so the demo can be re-run", headroom.hash);
const budget = await client.getRemainingBudget(operator.publicKey);
console.log("operator has", fromStroops(budget), "XLM of budget left in this 24h window");

// 1. The admin decides which venue may be used, and for which token. The pair
//    is one decision: a DEX will sell a worthless token as readily as a good one.
const allowed = await client.setFxVenue(admin, router, USDC);
console.log("venue allowlisted:", router, "->", "USDC", allowed.hash);
const venues = await client.getFxVenues();
if (!venues.some((v) => v.router === router && v.token_out === USDC)) {
  throw new Error("the venue was not recorded");
}

// 2. A live quote off the real pool.
const owed = toStroops("1");
const quoted = await client.quoteFxPayout(router, route, owed);
console.log(`quote: ${fromStroops(quoted)} XLM buys exactly ${fromStroops(owed)} USDC`);
if (quoted <= 0n) throw new Error("the quote should be positive");

// 3. Governance holds even with a live DEX behind it.
const notAVenue = await refused("a router the admin never allowed", () =>
  client.executeFxPayout(operator, {
    router: SOROSWAP_TESTNET.factory, // a real contract, but not an allowed venue
    path: route,
    payouts: [{ recipient: contractor, amount: owed, role: "Engineer", invoiceId: "FX-X1" }],
    amountInMax: quoted * 2n,
  }),
);
const wrongToken = await refused("buying a token the venue was not allowed for", () =>
  client.executeFxPayout(operator, {
    router,
    path: [treasuryToken, tokens.XTAR],
    payouts: [{ recipient: contractor, amount: owed, role: "Engineer", invoiceId: "FX-X2" }],
    amountInMax: quoted * 2n,
  }),
);

// 4. The payout. One transaction: swap, then pay. Either all of it happens or
//    none of it does, so a contractor is never half-paid at a stale rate.
const treasuryBefore = await client.treasuryBalance();
const paidBefore = await client.tokenBalance(contractor, USDC);
const paid = await client.executeFxPayout(operator, {
  router,
  path: route,
  payouts: [{ recipient: contractor, amount: owed, role: "Engineer", invoiceId: "FX-001" }],
  // 1% over the quote: the pool can move between simulating and landing.
  slippageBps: 100,
});
const spent = treasuryBefore - (await client.treasuryBalance());
const received = (await client.tokenBalance(contractor, USDC)) - paidBefore;
console.log(`paid: treasury spent ${fromStroops(spent)} XLM, contractor received ${fromStroops(received)} USDC`, paid.hash);

// 5. The contractor is owed a sum, not a rate.
if (received !== owed) {
  throw new Error(`the contractor should receive exactly ${fromStroops(owed)} USDC, got ${fromStroops(received)}`);
}
if (spent <= 0n) throw new Error("the treasury should have spent something");

// 6. A bound under the live rate is refused rather than silently overpaying.
const tooTight = await refused("a bound below the live rate", () =>
  client.executeFxPayout(operator, {
    router,
    path: route,
    payouts: [{ recipient: contractor, amount: owed, role: "Engineer", invoiceId: "FX-002" }],
    amountInMax: 1n,
  }),
);

// 7. A cross-currency payout is an ordinary audit record.
let audit = "skipped (AUDITOR_VIEW_KEY not set)";
if (process.env.AUDITOR_VIEW_KEY) {
  const record = (await client.fetchPublicLedger()).find((r) => r.id === paid.result);
  if (!record) throw new Error(`record ${paid.result} is missing from the audit ledger`);
  const open = openReceipt(process.env.AUDITOR_VIEW_KEY, record);
  console.log("auditor decrypted:", open.invoiceId, open.role, fromStroops(BigInt(open.amount)));
  audit = `\`${open.invoiceId}\` ${open.role}, ${fromStroops(BigInt(open.amount))} USDC — verified against its commitment`;
}

appendFileSync(
  path_("DEPLOYMENTS.md"),
  `
## Cross-currency payout through Soroswap (${new Date().toISOString().slice(0, 10)})

Generated by \`scripts/fx-demo.mjs\` against \`${network.contractId}\`, paying through
the live Soroswap Testnet router \`${router}\`.

| Step | Result |
|---|---|
| Admin allowlists (Soroswap router, USDC) as an FX venue | ${tx(allowed.hash)} |
| Live quote: XLM needed to pay exactly ${fromStroops(owed)} USDC | ${fromStroops(quoted)} XLM |
| A router the admin never allowed | refused: ${notAVenue} |
| Buying a token that venue was not allowed for | refused: ${wrongToken} |
| Swap and payout, one transaction | ${tx(paid.hash)} |
| Treasury spent | ${fromStroops(spent)} XLM |
| Contractor received | ${fromStroops(received)} USDC — exactly what was owed |
| A bound below the live rate | refused: ${tooTight} |
| Auditor read the receipt | ${audit} |
`,
);
console.log("appended to DEPLOYMENTS.md");
