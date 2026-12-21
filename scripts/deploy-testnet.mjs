// TESTNET ONLY. Deploys VeilPay, runs a live batch payout, checks that the caps
// and revocation reject on-chain, and writes DEPLOYMENTS.md.
// Usage: node scripts/deploy-testnet.mjs   (run `stellar contract build` in contracts/ first)
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const WASM = path("contracts/target/wasm32v1-none/release/veilpay.wasm");
const ENV_FILE = path(".env");
const NET = ["--network", "testnet"];
const XLM = 10_000_000n;

function run(args) {
  const r = spawnSync("stellar", args, { encoding: "utf8" });
  if (r.error) throw r.error;
  return { ok: r.status === 0, out: r.stdout.trim(), log: r.stderr };
}
/**
 * Retry only failures that happen before a transaction can have been sent, so a
 * flaky link never turns into a double payout.
 *
 * `Request timeout` is ambiguous on its own — the CLI prints it both when
 * simulation times out and when it gives up waiting for a submitted
 * transaction. It only counts as pre-send when the log shows the CLI never got
 * as far as signing or submitting, and carries no transaction hash.
 */
function must(args) {
  for (let i = 0; ; i++) {
    const r = run(args);
    if (r.ok) return r;
    if (i) spawnSync("node", ["-e", "setTimeout(()=>{},10000)"]);
    // A WASM hash is also 64 hex characters, so strip it before looking for a
    // transaction hash: otherwise every deploy looks as if it had been sent.
    const log = r.log.replace(/wasm hash [0-9a-f]{64}/gi, "");
    const sent = /signing|submitt?ing|sending/i.test(log) || Boolean(txHash(log));
    // Transport-level failures: the link dropped, rather than the network
    // rejecting anything. Safe to repeat only while nothing has been sent.
    const transport =
      /dns|resolve|connect error|client error|error trying to connect|timed out|request timeout|canceled|cancelled|connection (closed|reset)|broken pipe/i.test(
        r.log,
      );
    if (!(transport && !sent) || i >= 6) throw new Error(`stellar ${args.slice(0, 3).join(" ")} failed:\n${r.log}`);
    console.log(`  retrying ${args.slice(0, 3).join(" ")} (attempt ${i + 2})`);
  }
}
const txHash = (log) => (log.match(/\b[0-9a-f]{64}\b/g) ?? []).at(-1);

/**
 * `fetch` with retries. Node's undici gives up on a connection after 10s, and
 * on a slow link the first handshake to Horizon can take longer than that, so
 * a single attempt fails where a second succeeds. Read-only probes, so retrying
 * is always safe.
 */
async function fetchRetry(url, attempts = 6) {
  for (let i = 1; ; i++) {
    try {
      return await fetch(url);
    } catch (e) {
      if (i >= attempts) throw e;
      console.log(`  retrying ${new URL(url).pathname} (${e.cause?.code ?? e.message})`);
      await new Promise((r) => setTimeout(r, 1000 * i));
    }
  }
}

// --- accounts: keys live in the Stellar CLI keystore, never in the repo ---
// "sponsor" pays fees for gasless claims; it never holds treasury funds.
const NAMES = ["admin", "agent-operator", "contractor-1", "contractor-2", "auditor", "sponsor"];
const addr = {};
for (const n of NAMES) {
  const id = `veilpay-${n}`;
  let r = run(["keys", "address", id]);
  if (!r.ok) {
    must(["keys", "generate", id]);
    r = must(["keys", "address", id]);
  }
  addr[n] = r.out;
  const exists = async () =>
    (await fetchRetry(`https://horizon-testnet.stellar.org/accounts/${r.out}`)).status === 200;
  if (!(await exists())) {
    must(["keys", "fund", id, ...NET]);
    if (!(await exists())) throw new Error(`${id} still unfunded after Friendbot`);
  }
  console.log(`${id} ${r.out} funded`);
}

// --- auditor view key (X25519), kept in the gitignored .env ---
const env = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, "utf8") : "";
let viewKey = env.match(/^AUDITOR_VIEW_KEY=([0-9a-f]{64})$/m)?.[1];
if (!viewKey) {
  const jwk = crypto.generateKeyPairSync("x25519").privateKey.export({ format: "jwk" });
  viewKey = Buffer.from(jwk.d, "base64url").toString("hex");
  writeFileSync(ENV_FILE, `${env}# TESTNET ONLY\nAUDITOR_VIEW_KEY=${viewKey}\n`);
}
const PKCS8 = Buffer.from("302e020100300506032b656e04220420", "hex");
const SPKI = Buffer.from("302a300506032b656e032100", "hex");
const priv = (raw) => crypto.createPrivateKey({ key: Buffer.concat([PKCS8, raw]), format: "der", type: "pkcs8" });
const pub = (raw) => crypto.createPublicKey({ key: Buffer.concat([SPKI, raw]), format: "der", type: "spki" });
const rawPub = (key) => crypto.createPublicKey(key).export({ format: "der", type: "spki" }).subarray(-32);
const auditorPriv = priv(Buffer.from(viewKey, "hex"));
const auditorPub = rawPub(auditorPriv);

// Receipt format v1: ephemeralPub(32) | nonce(12) | tag(16) | AES-256-GCM ciphertext
const kdf = (shared, eph) =>
  Buffer.from(crypto.hkdfSync("sha256", shared, Buffer.concat([eph, auditorPub]), "veilpay-receipt-v1", 32));
function seal(receipt) {
  const plain = Buffer.from(JSON.stringify({ ...receipt, salt: crypto.randomBytes(16).toString("hex") }));
  const e = crypto.generateKeyPairSync("x25519");
  const eph = rawPub(e.publicKey.export({ format: "pem", type: "spki" }));
  const nonce = crypto.randomBytes(12);
  const c = crypto.createCipheriv(
    "aes-256-gcm",
    kdf(crypto.diffieHellman({ privateKey: e.privateKey, publicKey: pub(auditorPub) }), eph),
    nonce,
  );
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return {
    commitment: crypto.createHash("sha256").update(plain).digest("hex"),
    ciphertext: Buffer.concat([eph, nonce, c.getAuthTag(), ct]).toString("hex"),
  };
}
function open(record) {
  const b = Buffer.from(record.ciphertext, "hex");
  const eph = b.subarray(0, 32);
  const d = crypto.createDecipheriv(
    "aes-256-gcm",
    kdf(crypto.diffieHellman({ privateKey: auditorPriv, publicKey: pub(eph) }), eph),
    b.subarray(32, 44),
  );
  d.setAuthTag(b.subarray(44, 60));
  const plain = Buffer.concat([d.update(b.subarray(60)), d.final()]);
  if (crypto.createHash("sha256").update(plain).digest("hex") !== record.commitment)
    throw new Error(`record ${record.id}: commitment mismatch`);
  return JSON.parse(plain);
}

// --- deploy ---
const txs = [];
const token = must(["contract", "id", "asset", "--asset", "native", ...NET]).out;
// Upload and instantiate as two steps rather than one `deploy --wasm`, which
// is two transactions behind one command: when the second timed out, the first
// had already been submitted, so nothing could be safely retried. Uploading
// the same WASM twice is a no-op that yields the same hash, so this step is
// freely retryable, and the instantiation that follows is a single
// transaction, which makes the "already sent" check mean something.
const up = must(["contract", "upload", "--wasm", WASM, "--source", "veilpay-admin", ...NET]);
const wasmHash = up.out.trim().split(/\s+/).at(-1);
txs.push(["Upload WASM", txHash(up.log)]);
const dep = must(["contract", "deploy", "--wasm-hash", wasmHash, "--source", "veilpay-admin", ...NET]);
const contract = dep.out.split(/\s+/).at(-1);
txs.push(["Deploy contract", txHash(dep.log)]);
console.log("contract", contract);

const call = (source, fn, args, send = "yes") => [
  "contract", "invoke", "--id", contract, "--source", `veilpay-${source}`, ...NET, "--send", send, "--", fn, ...args,
];
function invoke(label, source, fn, args) {
  const r = must(call(source, fn, args));
  txs.push([label, txHash(r.log)]);
  console.log("ok", label, txHash(r.log));
  return r.out;
}
const view = (fn, args) => JSON.parse(must(call("admin", fn, args, "no")).out);

const operator = addr["agent-operator"];
const limits = (max, cap) => [
  "--operator", operator, "--max_per_tx", String(max * XLM), "--daily_cap", String(cap * XLM),
  "--allowed_recipients", JSON.stringify([addr["contractor-1"], addr["contractor-2"]]),
];
invoke("Initialize", "admin", "initialize", [
  "--admin", addr.admin, "--token", token, "--auditor_pubkey", auditorPub.toString("hex"),
]);
const cfg = view("get_config", []);
if (cfg.admin !== addr.admin || cfg.token !== token) throw new Error("unexpected config: initialize was front-run");
invoke("Set spend policy (50 XLM per tx, 60 XLM per 24h)", "admin", "set_spend_policy", limits(50n, 60n));
invoke("Deposit 500 XLM treasury", "admin", "deposit_treasury", ["--from", addr.admin, "--amount", String(500n * XLM)]);

const item = (to, xlm, role, invoiceId) => {
  const amount = String(xlm * XLM);
  const recipient = addr[to];
  return { recipient, amount, ...seal({ recipient, amount, role, invoiceId, timestamp: Math.floor(Date.now() / 1000) }) };
};
const payout = (batch) => ["--operator", operator, "--batch", JSON.stringify(batch)];
invoke("Batch payout (2 contractors)", "agent-operator", "execute_confidential_payout", payout([
  item("contractor-1", 25n, "Engineer", "INV-001"),
  item("contractor-2", 15n, "Designer", "INV-002"),
]));

// --- negative checks: the contract itself must refuse these ---
const rejections = [];
function rejected(label, code, batch) {
  // These calls are expected to fail, so a transport failure is indistinguishable
  // from the rejection we are testing for. Retry until the contract itself
  // answers: either with the error we want, or by accepting a call it should
  // have refused, which is a real bug and must not be hidden by a flaky link.
  for (let i = 0; ; i++) {
    const r = run(call("agent-operator", "execute_confidential_payout", payout(batch)));
    if (!r.ok && r.log.includes(`#${code}`)) break;
    const transport = !r.ok && /client error|connect|timed out|timeout|canceled|cancelled|dns|resolve/i.test(r.log);
    if (!transport || i >= 6) throw new Error(`${label}: expected error #${code}\n${r.log}`);
    console.log(`  retrying rejection check "${label}" (attempt ${i + 2})`);
    spawnSync("node", ["-e", "setTimeout(()=>{},10000)"]);
  }
  rejections.push([label, code]);
  console.log("rejected as expected", label, `#${code}`);
}
rejected("Over per-tx cap (51 XLM)", 7, [item("contractor-1", 51n, "Engineer", "INV-003")]);
rejected("Over 24h cap (40 spent + 21 XLM)", 8, [item("contractor-1", 21n, "Engineer", "INV-004")]);
invoke("Revoke operator", "admin", "revoke_operator", ["--operator", operator]);
rejected("Payout by revoked operator", 6, [item("contractor-1", 1n, "Engineer", "INV-005")]);
invoke("Reinstate operator", "admin", "set_spend_policy", limits(50n, 60n));

// --- auditor reads the chain and decrypts ---
const receipts = view("get_audit_records", ["--offset", "0", "--limit", "10"]).map(open);
console.log("auditor decrypted:", receipts.map((r) => `${r.invoiceId} ${r.role} ${r.amount}`));
if (receipts.length !== 2) throw new Error("expected 2 audit records");

const link = (h) => (h ? `[\`${h}\`](https://stellar.expert/explorer/testnet/tx/${h})` : "hash not captured");
writeFileSync(path("DEPLOYMENTS.md"), `# Deployments (Stellar Testnet)

Generated by \`scripts/deploy-testnet.mjs\` on ${new Date().toISOString()}.

- **VeilPay contract:** [\`${contract}\`](https://stellar.expert/explorer/testnet/contract/${contract})
- **Settlement token (native XLM SAC):** \`${token}\`
- **Auditor X25519 public key:** \`${auditorPub.toString("hex")}\`

## Accounts

${NAMES.map((n) => `- \`veilpay-${n}\`: \`${addr[n]}\``).join("\n")}

## Transactions

| Step | Transaction |
|---|---|
${txs.map(([l, h]) => `| ${l} | ${link(h)} |`).join("\n")}

## Rejected by the contract

These fail in simulation with the contract's own error, so there is no transaction hash.

${rejections.map(([l, c]) => `- ${l}: error #${c}`).join("\n")}

## Known limitation

Payout amounts are **public** in this version: they appear in the transaction
arguments and in the XLM \`transfer\` events. Only receipt details (role, invoice,
timestamp, salt) are encrypted.
`);
console.log("wrote DEPLOYMENTS.md");

// Point the apps at the new contract (TESTNET ONLY, gitignored).
const envNow = readFileSync(ENV_FILE, "utf8");
writeFileSync(
  ENV_FILE,
  /^VEILPAY_CONTRACT_ID=.*$/m.test(envNow)
    ? envNow.replace(/^VEILPAY_CONTRACT_ID=.*$/m, `VEILPAY_CONTRACT_ID=${contract}`)
    : `${envNow}VEILPAY_CONTRACT_ID=${contract}\n`,
);
console.log("set VEILPAY_CONTRACT_ID in .env");

// The docs quote the contract id in prose, where it silently goes stale on a
// redeploy and leaves readers pointing at a dead contract. Rewrite every
// occurrence of any Testnet contract id to the one just deployed.
const CONTRACT_ID = /\bC[A-Z2-7]{55}\b/g;
const SYNC = [
  ".env.example",
  "README.md",
  "apps/web/public/llms.txt",
  "apps/web/public/skill.md",
  // The SDK's built-in Testnet default, used when VEILPAY_CONTRACT_ID is unset.
  "packages/sdk/src/config.ts",
];
// Addresses that are not VeilPay and must survive a redeploy: the settlement
// token, and the third-party venues the contract trades at. Read from the SDK's
// own config so the two cannot drift apart.
const FOREIGN = new Set([token]);
{
  const cfg = readFileSync(path("packages/sdk/src/config.ts"), "utf8");
  const soroswap = cfg.slice(cfg.indexOf("SOROSWAP_TESTNET"), cfg.indexOf("export type NetworkConfig"));
  for (const id of soroswap.match(CONTRACT_ID) ?? []) FOREIGN.add(id);
  if (FOREIGN.size < 2) throw new Error("could not read the FX venue addresses; refusing to rewrite contract ids");
}

for (const file of SYNC) {
  const p = path(file);
  if (!existsSync(p)) continue;
  const before = readFileSync(p, "utf8");
  const after = before.replace(CONTRACT_ID, (id) => (FOREIGN.has(id) ? id : contract));
  if (after !== before) {
    writeFileSync(p, after);
    console.log(`updated contract id in ${file}`);
  }
}
