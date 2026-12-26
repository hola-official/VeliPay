/**
 * The short demo: one command, two proofs, about seventy seconds.
 *
 *   npm run demo:fast
 *
 * Why this exists. The six demo:* scripts total three and a half minutes of
 * waiting, which is far too long to narrate over, and each one rebuilds the
 * SDK before it starts -- on stage that is the same compile three times. This
 * builds once, quietly, then runs the two demos that carry the most argument:
 *
 *   1. an agent paid inside its budget, then REFUSED by the contract
 *   2. a sealed batch where the hidden amounts are proven to add up,
 *      and an over-committed batch REFUSED by the contract
 *
 * Both halves matter. A success alone proves a payment system; a refusal
 * alone proves nothing can move. Together they prove the limit is real and
 * enforced somewhere a frontend cannot reach.
 */
import { execFile, spawn } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "..");
const t0 = Date.now();
const secs = () => ((Date.now() - t0) / 1000).toFixed(0);

const rule = (title) => {
  console.log(`\n\x1b[2m${"─".repeat(64)}\x1b[0m`);
  console.log(`\x1b[1m  ${title}\x1b[0m`);
  console.log(`\x1b[2m${"─".repeat(64)}\x1b[0m\n`);
};

/**
 * Run a step with its output going straight to the terminal.
 *
 * It used to be captured and printed afterwards, which was wrong twice over.
 * stdout and stderr are separate buffers, so concatenating them welded the
 * first stderr line onto the end of the last stdout line whenever that line
 * had no trailing newline -- intermittently, depending on flush timing, which
 * is the worst way to find out on stage. And buffering meant the screen sat
 * empty for twenty-five seconds and then dumped everything at once. Inherited
 * stdio keeps the interleaving the child intended and lets each line appear as
 * the contract answers, so the demo looks alive while you are talking over it.
 */
function runLive(cmd, args) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: ROOT, shell: true, stdio: "inherit" });
    child.on("close", (code) => resolve(code ?? 0));
    child.on("error", () => resolve(1));
  });
}

async function main() {
  process.stdout.write("  building the SDK and the agent CLI once … ");
  try {
    await run("npm", ["run", "build", "-w", "@veilpay/sdk"], { cwd: ROOT, shell: true, maxBuffer: 1 << 26 });
    await run("npx", ["tsc", "-p", "tsconfig.json"], {
      cwd: path.join(ROOT, "packages", "mcp-server"),
      shell: true,
      maxBuffer: 1 << 26,
    });
  } catch (e) {
    console.error(`\n\n  build failed:\n${(e.stdout || e.stderr || e.message).slice(-1200)}\n`);
    process.exit(1);
  }
  console.log(`done (${secs()}s)`);

  const steps = [
    ["An AI agent with a budget the chain enforces", "node", [path.join("packages", "mcp-server", "dist", "cli.js"), "demo"]],
    ["A sealed payroll whose hidden amounts are proven to add up", "node", [path.join("scripts", "sealed-demo.mjs")]],
  ];

  for (const [title, cmd, args] of steps) {
    rule(title);
    const code = await runLive(cmd, args);
    // A non-zero exit here is a real failure: the REFUSALS these demos show
    // are expected results the scripts handle, not crashes.
    if (code) {
      console.error(`\n  ${cmd} exited ${code} — this is a failure, not one of the expected refusals.\n`);
      process.exit(1);
    }
  }

  rule(`Both proofs on live Testnet in ${secs()} seconds`);
  console.log("  Every refusal above came from the Soroban contract, not from a form.\n");
}

main().catch((e) => {
  console.error(`\n  demo:fast failed: ${e.message}\n`);
  process.exit(1);
});
