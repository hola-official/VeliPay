/**
 * The demo suite. Builds once, then runs the demos back to back with their
 * output streaming live.
 *
 *   npm run demo:fast     two demos, about 55s  -- the one to narrate over
 *   npm run demo:all      all seven, about 3m   -- the codebase explaining itself
 *
 * Every demo here shows a success AND a refusal, which is the point of all of
 * them. A success alone proves a payment system exists; a refusal alone proves
 * nothing can move. Together they prove the limit is real and enforced in the
 * contract, where a frontend cannot reach it -- any website can draw a red
 * error box, so a UI demo can never establish this on its own.
 *
 * The scripts each rebuild the SDK when run through their own npm script, so
 * running six of them in a row would compile the same code six times. This
 * builds once and calls them directly.
 */
import { execFile, spawn } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "..");
const ALL = process.argv.includes("--all");
const t0 = Date.now();
const secs = () => ((Date.now() - t0) / 1000).toFixed(0);

const WEB = process.env.BASE ?? "http://localhost:3000";
const skipped = [];

/** Is the web app answering? x402 buys from its own seller route. */
async function webIsUp() {
  const res = await fetch(`${WEB}/api/state`).catch(() => null);
  return Boolean(res?.ok);
}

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

const FAST = [
    ["An AI agent with a budget the chain enforces", [path.join("packages", "mcp-server", "dist", "cli.js"), "demo"]],
    ["A sealed payroll whose hidden amounts are proven to add up", [path.join("scripts", "sealed-demo.mjs")]],
  ];

  /* The remaining four, in the order that tells the best story: money held
     against a deliverable, then the same thing signed post-quantum, then a
     real swap, and last the agent buying something rather than paying
     somebody. x402 is last because it is the only one that needs the web app,
     so if it has to be skipped the suite has already made its case. */
  const REST = [
    ["Money released only by a proof, and a forged proof refused", [path.join("scripts", "milestone-demo.mjs")]],
    ["The same proof, signed with post-quantum ML-DSA-65", [path.join("scripts", "pq-demo.mjs")]],
    ["A live DEX swap and a payout in one transaction", [path.join("scripts", "fx-demo.mjs")]],
    ["A claim link rebuilt from one secret after the links were lost", [path.join("scripts", "derive-demo.mjs")]],
    ["An agent buying an API call over x402", [path.join("scripts", "x402-demo.mjs")], { needsWeb: true }],
  ];

  const steps = ALL ? [...FAST, ...REST] : FAST;

  for (const [title, args, opts = {}] of steps) {
    /* x402 buys from this repo's own seller route, so it needs the web app.
       Checked before the header is printed rather than letting it fail with a
       connection error, which on stage looks like the feature is broken when
       the only thing missing is a dev server. */
    if (opts.needsWeb && !(await webIsUp())) {
      rule(`${title}  — SKIPPED`);
      console.log("  Needs the web app, which is not answering on " + WEB + ".");
      console.log("  Start it:  cd apps/web && npx next dev --port 3000\n");
      skipped.push(title);
      continue;
    }
    rule(title);
    const code = await runLive("node", args);
    // A non-zero exit here is a real failure: the REFUSALS these demos show
    // are expected results the scripts handle, not crashes.
    if (code) {
      console.error(`\n  exited ${code} — this is a failure, not one of the expected refusals.\n`);
      process.exit(1);
    }
  }

  const ran = steps.length - skipped.length;
  rule(`${ran} of ${steps.length} demos on live Testnet in ${secs()} seconds`);
  console.log("  Every refusal above came from the Soroban contract, not from a form.");
  if (skipped.length) console.log(`  Skipped: ${skipped.join(", ")}.`);
  if (!ALL) console.log("  This is the short set. For all six:  npm run demo:all");
  console.log("");
}

main().catch((e) => {
  console.error(`\n  demo:fast failed: ${e.message}\n`);
  process.exit(1);
});
