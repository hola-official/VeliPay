/**
 * Records the judge walkthrough.
 *
 *   node scripts/record-demo.mjs            # record against localhost:3000
 *   BASE=https://velipay.vercel.app node scripts/record-demo.mjs
 *   node scripts/record-demo.mjs --no-write # read-only: no Testnet writes
 *
 * Produces:
 *   docs/veilpay-walkthrough.webm   the browser track, 1280x800
 *   docs/screenshots/NN-act.png     one still per act, for the README
 *   DEMO_SCRIPT.md                  narration with the MEASURED timestamp of
 *                                   each act, so the voiceover is one take
 *
 * Playwright records a browser context, not a desktop, so the two terminal
 * acts are run for real and their output saved under docs/demo-output/ --
 * DEMO_SCRIPT.md marks where to cut to a terminal clip. Pretending a browser
 * recorder captured a terminal would just produce a video that cannot be cut.
 */
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { chromium } from "playwright";

const run = promisify(execFile);
const BASE = process.env.BASE ?? "http://localhost:3000";
const ROOT = path.resolve(import.meta.dirname, "..");
const DOCS = path.join(ROOT, "docs");
const SHOTS = path.join(DOCS, "screenshots");
const OUT = path.join(DOCS, "demo-output");
const WRITES = !process.argv.includes("--no-write");
/* --tour records the whole product: every console tab, the mechanism section
   on the landing page, the claim page and the docs. It runs about twice as
   long as the default, which is the under-five-minute judge cut. */
const TOUR = process.argv.includes("--tour");

/** Pace. Everything on screen is readable or it is not worth filming. */
const BEAT = 900;       // a short settle between actions
const READ = 2300;      // long enough to read a figure or a hash
const STUDY = 3400;     // long enough to take in a whole panel

const acts = [];
let t0 = 0;
const now = () => Date.now() - t0;
const stamp = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;

/** Words a minute the narration is planned at. */
const WPM = 150;

function act(id, title, narration) {
  const at = now();
  const words = narration.split(/\s+/).filter(Boolean).length;
  const needs = (words / WPM) * 60000;
  acts.push({ id, title, narration, at, words, needs, terminal: title.includes("terminal") });
  console.log(`  ${stamp(at).padStart(5)}  ${title}`);
  return acts.at(-1);
}

/**
 * Hold the shot until this act has had as much screen time as its narration
 * needs. Without this the browser track runs far shorter than the voiceover
 * and every act after the first drifts out of sync -- which is exactly what
 * makes a "one take" voiceover impossible.
 */
async function hold(page, a) {
  const left = a.needs - (now() - a.at);
  if (left > 0) await page.waitForTimeout(left);
  a.held = now() - a.at;
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

/**
 * Click the way a person does: travel to the control, pause, then press.
 * locator.click() teleports the pointer, so on a recording the UI simply
 * changes with nothing to explain why. The journey is the explanation.
 */
async function point(page, locator, { settle = 260 } = {}) {
  await locator.scrollIntoViewIfNeeded({ timeout: 15000 });
  const box = await locator.boundingBox();
  if (!box) throw new Error("cannot point at an element with no box");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 22 });
  await page.waitForTimeout(settle);
}

async function click(page, locator, opts) {
  await point(page, locator, opts);
  await page.mouse.down();
  await page.waitForTimeout(70);
  await page.mouse.up();
  await page.waitForTimeout(180);
}

/** Type into a field the cursor has visibly moved to, at a human rate. */
async function type(page, locator, text) {
  await point(page, locator, { settle: 120 });
  await locator.click();
  await locator.fill("");
  await locator.pressSequentially(text, { delay: 38 });
}

/**
 * Wait for a figure that only exists once the chain has answered. networkidle
 * fires long before this: the console hydrates, then issues its reads, and on
 * Testnet those take the better part of ten seconds. Filming before they land
 * records a panel of dashes.
 */
async function settled(page, re, timeout = 30000) {
  await page.getByText(re).first().waitFor({ timeout }).catch(() => {});
}

/** Scroll so an element sits where a viewer's eye already is, then pause. */
async function reveal(page, locator, pause = READ) {
  try {
    await locator.scrollIntoViewIfNeeded({ timeout: 8000 });
    await page.waitForTimeout(pause);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  await fs.mkdir(SHOTS, { recursive: true });
  await fs.mkdir(OUT, { recursive: true });

  // Fail before recording rather than halfway through a take. The RPC on this
  // network drops out for a few seconds at a time, so a single 503 is not a
  // reason to abandon a take -- retry before giving up.
  let state = null;
  for (let i = 1; i <= 6 && !state; i++) {
    const res = await fetch(`${BASE}/api/state`).catch(() => null);
    if (res?.ok) {
      state = await res.json();
      break;
    }
    const why = res ? `HTTP ${res.status}` : "no answer";
    console.log(`  waiting for ${BASE}/api/state (${why}, attempt ${i}/6)`);
    await new Promise((r) => setTimeout(r, 5000));
  }
  if (!state) {
    console.error(`\n  ${BASE} is not serving /api/state.`);
    console.error("  Start it:  cd apps/web && VEILPAY_DIST_DIR=.next-dev npx next dev");
    console.error("  If it is already up, Stellar Testnet is not answering — wait and retry.\n");
    process.exit(1);
  }
  console.log(`\n  treasury ${state.treasuryXlm} XLM · ${state.records.length} records · contract ${state.contractId.slice(0, 8)}…`);
  console.log(`  recording ${BASE}${WRITES ? "" : "  (read-only)"}\n`);

  const browser = await chromium.launch({ channel: "chrome", headless: false });
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    recordVideo: { dir: DOCS, size: { width: 1280, height: 800 } },
    deviceScaleFactor: 1,
  });
  /* A cursor the recording can actually see.
     Playwright records the page, not the desktop compositor, so the real
     pointer never appears in the video -- clicks happen with nothing on screen
     to explain them. This injects a cursor into the page itself, which works
     because page.mouse dispatches genuine mousemove/mousedown events that any
     listener can follow. addInitScript re-runs it on every navigation. */
  await ctx.addInitScript(() => {
    const draw = () => {
      if (document.getElementById("vp-cursor")) return;
      const style = document.createElement("style");
      style.textContent = `
        #vp-cursor{position:fixed;left:0;top:0;width:22px;height:22px;z-index:2147483647;
          pointer-events:none;transform:translate(-2px,-2px);transition:opacity .2s;opacity:0}
        #vp-cursor svg{filter:drop-shadow(0 1px 2px rgba(0,0,0,.45))}
        #vp-ring{position:fixed;left:0;top:0;width:34px;height:34px;margin:-17px 0 0 -17px;
          border-radius:999px;border:2px solid #047857;z-index:2147483646;pointer-events:none;
          opacity:0;transform:scale(.35)}
        @keyframes vp-tap{from{opacity:.85;transform:scale(.35)}to{opacity:0;transform:scale(1.25)}}
        .vp-tap{animation:vp-tap .42s cubic-bezier(.16,1,.3,1)}
        @media (prefers-reduced-motion:reduce){.vp-tap{animation:none}}`;
      document.head.appendChild(style);
      const cur = document.createElement("div");
      cur.id = "vp-cursor";
      // An arrow, drawn rather than an emoji, so it looks like a pointer and
      // not like a font fallback on whatever machine renders it.
      cur.innerHTML =
        '<svg viewBox="0 0 22 22" width="22" height="22"><path d="M3 2l14 7.5-6.2 1.6L8.3 18z" ' +
        'fill="#f8f9fb" stroke="#13181f" stroke-width="1.4" stroke-linejoin="round"/></svg>';
      const ring = document.createElement("div");
      ring.id = "vp-ring";
      document.body.append(cur, ring);

      addEventListener("mousemove", (e) => {
        cur.style.opacity = "1";
        cur.style.translate = `${e.clientX}px ${e.clientY}px`;
      }, true);
      addEventListener("mousedown", (e) => {
        ring.style.translate = `${e.clientX}px ${e.clientY}px`;
        ring.classList.remove("vp-tap");
        void ring.offsetWidth;          // restart the animation
        ring.classList.add("vp-tap");
      }, true);
    };
    if (document.body) draw();
    else addEventListener("DOMContentLoaded", draw);
  });

  const page = await ctx.newPage();
  t0 = Date.now();

  /* ---- Act 1 — the problem, on a live contract ------------------------ */
  const a1 = act(
    "problem",
    "The problem, on a live contract",
    "Payroll has stayed off public blockchains for one reason: everyone would see what everyone earns. " +
      "VeilPay runs payroll on Stellar anyway. This is a contract deployed on Stellar Testnet, holding real test funds, " +
      "and every number you are about to see is read from it live.",
  );
  await page.goto(BASE, { waitUntil: "networkidle", timeout: 90000 });
  await page.waitForTimeout(STUDY);
  await shot(page, "01-landing");
  await reveal(page, page.getByText("What stays private", { exact: false }).first(), BEAT);
  await hold(page, a1);

  if (TOUR) {
    /* ---- the mechanism, as the landing page lays it out --------------- */
    const aMech = act(
      "mechanism",
      "The mechanism, in four movements",
      "Before any of it runs, here is the whole mechanism on one page, in four movements. " +
        "What the chain will not let you do: a budget it refuses to exceed, and money promised twice that it will not let you spend. " +
        "What the ledger is not allowed to see: a receipt only your auditor opens, hidden amounts that still add up, " +
        "and a slot claimable by someone with no wallet at all. Money that waits for proof, including a signature " +
        "a quantum computer cannot forge. And last, who is actually doing the spending: an agent that cannot overspend, " +
        "and an agent paying for the data it needs.",
    );
    for (const heading of [
      "What the chain will not let you do",
      "What the ledger is not allowed to see",
      "Money that waits for proof",
      "Who is actually doing the spending",
    ]) {
      await reveal(page, page.getByText(heading, { exact: false }).first(), READ);
    }
    await shot(page, "10-mechanism");
    await hold(page, aMech);

    /* ---- the console overview ----------------------------------------- */
    const aOver = act(
      "overview",
      "The treasury, and what is already promised",
      "This is the console. The treasury balance is public — it is an ordinary balance on the contract's own address, " +
        "and we never pretend otherwise. What matters is the line under it: the part already reserved against promises " +
        "nobody has claimed yet. The contract subtracts that before it will let another payout through, " +
        "so money promised twice is money you cannot spend. Under that, the agent's own policy: a limit per payout, " +
        "and a rolling twenty-four hour budget.",
    );
    await page.goto(`${BASE}/console?tab=overview`, { waitUntil: "networkidle", timeout: 90000 });
    await page.waitForTimeout(STUDY);
    await settled(page, /promised, not yet paid/i);
    await reveal(page, page.getByText(/promised, not yet paid/i).first(), READ);
    await reveal(page, page.getByText(/Used in the last 24 hours/i).first(), READ);
    await shot(page, "11-overview");
    await hold(page, aOver);

    /* ---- the cap, refused by the contract rather than the form --------
       Worth doing in the browser and not only in the terminal: a judge
       should see the refusal arrive in the UI a payroll clerk would use. */
    const aCap = act(
      "cap",
      "A budget the contract refuses to exceed",
      "An ordinary named payout, and a deliberate mistake. The per-payout limit is a hundred XLM, so I will ask for a hundred and fifty. " +
        "The bar turns red — but that is only my own browser being polite, and a form can always be bypassed. " +
        "So send it anyway, and watch where the refusal actually comes from: error seven, ExceedsMaxPerTx, raised by the Soroban contract. " +
        "An agent cannot talk that number round, because it was never asking the interface.",
    );
    await page.goto(`${BASE}/console?tab=payouts`, { waitUntil: "networkidle", timeout: 90000 });
    await page.waitForTimeout(BEAT);
    const wallet = page.getByRole("button", { name: /Demo Wallet/i }).first();
    if (await wallet.isVisible().catch(() => false)) {
      await click(page, wallet);
      await page.waitForTimeout(BEAT);
    }
    const amount1 = page.getByLabel("Amount 1 in XLM", { exact: true });
    if (await amount1.isVisible().catch(() => false)) {
      await type(page, amount1, "150");
      await page.waitForTimeout(READ);
      await shot(page, "12-over-cap");
      if (WRITES) {
        const pay = page.getByRole("button", { name: /^Pay 1 person on Testnet$/ });
        if (await pay.isEnabled().catch(() => false)) {
          await click(page, pay);
          /* Wait for the CONTRACT to answer, not for the warning.
             The form already says "error #7" before anything is sent, so
             waiting on that text matched instantly and filmed the button
             still reading "Waiting for Testnet…" -- the refusal, which is the
             entire point of the act, happened after the camera moved on.
             The button swaps its own label while busy, so the original label
             coming back is the signal that the round trip is over. */
          const busy = page.getByRole("button", { name: /Waiting for Testnet/i });
          await busy.waitFor({ timeout: 15000 }).catch(() => {});        // it went busy
          await busy.waitFor({ state: "hidden", timeout: 120000 }).catch(() => {});  // and came back
          await page.waitForTimeout(STUDY);
          await shot(page, "13-cap-refused");
        }
      }
    }
    await hold(page, aCap);
  }

  /* ---- Act 2 — a sealed batch ----------------------------------------- */
  const a2 = act(
    "sealed",
    "A sealed batch: hidden amounts that add up",
    "Here is the part I am proudest of. I am paying three people, and the chain will never learn what any one of them got. " +
      "Each amount is a Pedersen commitment on the BN254 curve, and because those commitments add, the contract can prove " +
      "the three hidden amounts sum to the total it is reserving — without learning any of them. No circuit. No trusted setup. " +
      "No proving system. To be precise, this is not a zero-knowledge proof: the commitments simply add.",
  );
  await page.goto(`${BASE}/console?tab=payouts`, { waitUntil: "networkidle", timeout: 90000 });
  await page.waitForTimeout(BEAT);
  await click(page, page.getByRole("button", { name: "Sealed, with claim links" }));
  await page.waitForTimeout(BEAT);

  const people = [
    ["Amara O.", "12", "Engineer", "INV-114"],
    ["Dayo T.", "9.5", "Designer", "INV-115"],
    ["Ngozi E.", "7.25", "Contractor", "INV-116"],
  ];
  await click(page, page.getByRole("button", { name: "+ Add payee" }));
  await click(page, page.getByRole("button", { name: "+ Add payee" }));
  await page.waitForTimeout(BEAT);
  for (const [i, [payee, amount, role, invoice]] of people.entries()) {
    // Exact matching: getByLabel is a substring match, so "Payee 1" also
    // matched the row's own "Remove payee 1" button.
    const field = (name) => page.getByLabel(name, { exact: true });
    await type(page, field(`Payee ${i + 1}`), payee);
    await type(page, field(`Amount ${i + 1} in XLM`), amount);
    await type(page, field(`Role ${i + 1}`), role);
    await type(page, field(`Invoice ${i + 1}`), invoice);
    await page.waitForTimeout(140);
  }
  await page.waitForTimeout(READ);
  await shot(page, "02-sealed-form");

  if (WRITES) {
    await click(page, page.getByRole("button", { name: /^Seal and create 3 claim links$/ }));
    // The contract has to accept it. Wait for the claim links, not a spinner.
    await page.getByRole("button", { name: "Create another sealed batch" }).waitFor({ timeout: 150000 });
    await page.waitForTimeout(STUDY);
    await shot(page, "03-claim-links");
  }
  await hold(page, a2);

  if (TOUR) {
    const aClaim = act(
      "claim",
      "Claimed by someone with no wallet",
      "Sealing produced three links, one a person. A link is a bearer voucher: whoever holds it can take that slot and nothing else. " +
        "The employer never had to know their Stellar address in advance, which is the actual blocker for paying a new contractor abroad. " +
        "This is the page they land on. They can claim with a passkey — no wallet, no account, and no XLM of their own for the fee, " +
        "because a sponsor covers the reserve. I am not completing it here: a passkey needs a real person touching a real authenticator, " +
        "and I would rather show you the page than fake the tap.",
    );
    await reveal(page, page.getByText(/claim link|voucher/i).first(), READ);
    await shot(page, "14-vouchers");
    await page.goto(`${BASE}/claim`, { waitUntil: "networkidle", timeout: 90000 });
    await page.waitForTimeout(STUDY);
    await shot(page, "15-claim-page");
    await hold(page, aClaim);
  }

  /* ---- Act 3 — what a stranger sees ----------------------------------- */
  const a3 = act(
    "public",
    "What a stranger sees",
    "This is the same batch as anyone reading Stellar sees it. One total: twenty-eight point seven five XLM. " +
      "Three slots, and not one amount among them. The split across those three people is not on the ledger at all, " +
      "and it never will be until each person claims. And the solvency check is not something you are taking from me — " +
      "it just re-ran in your browser, against the commitments the chain is holding.",
  );
  await page.goto(`${BASE}/console?tab=explorer`, { waitUntil: "networkidle", timeout: 90000 });
  await page.waitForTimeout(STUDY);
  await reveal(page, page.getByText("What a stranger sees", { exact: false }).first(), READ);
  await shot(page, "04-public-explorer");
  await hold(page, a3);

  /* ---- Act 4 — the auditor opens it ----------------------------------- */
  const a4 = act(
    "auditor",
    "The auditor opens it, in their own browser",
    "One person can open these: the auditor. Their key decrypts the receipts here, in this browser — it is never sent anywhere. " +
      "Watch the figures resolve. And each one is checked against the commitment the chain has held since the payout, " +
      "so the auditor is not trusting me either. They are verifying. Then it exports as a CSV their accountant can actually file.",
  );
  await page.goto(`${BASE}/console?tab=auditor`, { waitUntil: "networkidle", timeout: 90000 });
  await page.waitForTimeout(BEAT);
  const loadKey = page.getByRole("button", { name: "Load Demo Auditor View Key" });
  if (await loadKey.isVisible().catch(() => false)) {
    await click(page, loadKey);
    await page.waitForTimeout(BEAT);
  }
  await click(page, page.getByRole("button", { name: "Open receipts" }));
  await page.waitForTimeout(STUDY);      // the cipher-scramble reveal
  await shot(page, "05-auditor-decrypted");
  await page.waitForTimeout(READ);
  await hold(page, a4);

  /* ---- Act 5 — the money people actually spend ------------------------
     Market fit is 25 points and was the thinnest part of the cut: everything
     before this is cryptography, and none of it matters to a contractor in
     Lagos who is paid in a currency they cannot spend. */
  const a5fx = act(
    "currency",
    "Paid in the money they actually spend",
    "None of this matters to a contractor who gets paid in a currency they cannot spend rent in. " +
      "So the treasury holds one asset and the contract buys the payout currency on a real DEX, settling in a single transaction. " +
      "Five thousand naira, quoted backwards from what the contractor is owed, not forwards from what the treasury holds. " +
      "Money can also be committed to a deliverable and released only against a proof — and that proof can be signed with " +
      "the lattice signature NIST standardised, which the Stellar host verifies natively.",
  );
  await page.goto(`${BASE}/console?tab=payouts`, { waitUntil: "networkidle", timeout: 90000 });
  await page.waitForTimeout(BEAT);
  await click(page, page.getByRole("button", { name: "In another currency" }));
  await page.waitForTimeout(READ);
  const naira = page.getByRole("button", { name: /tNGNC|naira/i }).first();
  if (await naira.isVisible().catch(() => false)) {
    await click(page, naira);
    await page.waitForTimeout(BEAT);
  }
  await shot(page, "06-local-currency");
  await hold(page, a5fx);

  if (TOUR) {
    /* ---- pay-on-proof -------------------------------------------------- */
    const aMile = act(
      "milestones",
      "Money that waits for a proof",
      "Money can also be committed to one deliverable and released only against proof. The amount is reserved and charged to the budget " +
        "the moment it is committed, so the contractor can see it is there and no other payout can spend it. " +
        "The recipient is fixed at that moment too, and that is what makes the next part safe: settling takes no authorisation at all, " +
        "because a proof can release the money but can never redirect it. A relayer can pay the fee. " +
        "Three kinds of proof: an attestor's signature, a hash preimage, or ML-DSA-65 — the lattice signature NIST standardised in " +
        "FIPS 204, verified natively by the Stellar host. Its key is sixty-one times the size of an ed25519 key, " +
        "which is the whole engineering problem: the contract stores only the key's hash and the settler carries the key.",
    );
    await page.goto(`${BASE}/console?tab=milestones`, { waitUntil: "networkidle", timeout: 90000 });
    await page.waitForTimeout(STUDY);
    const kind = page.getByLabel(/Kind of proof/i).first();
    if (await kind.isVisible().catch(() => false)) {
      await reveal(page, kind, READ);
    }
    await shot(page, "16-milestones");
    await hold(page, aMile);

    /* ---- admin --------------------------------------------------------- */
    const aAdmin = act(
      "admin",
      "Revocation, and the limits of the demo",
      "The admin side: set an agent's caps, change which addresses it may pay, rotate the auditor's key, and revoke an operator outright. " +
        "Revocation takes effect on the very next transaction, because the contract checks it rather than a server. " +
        "One honest note. These controls are refused on the deployed site, deliberately — the demo signs with the admin key, " +
        "so leaving them open in public would let any visitor drain the treasury. They work here, locally, where the flag is set.",
    );
    await page.goto(`${BASE}/console?tab=admin`, { waitUntil: "networkidle", timeout: 90000 });
    await page.waitForTimeout(STUDY);
    await settled(page, /Change the auditor key/i);
    await reveal(page, page.getByText(/Change the auditor key/i).first(), READ);
    await shot(page, "17-admin");
    await hold(page, aAdmin);

    /* ---- the docs, and the agent-readable guide ------------------------ */
    const aDocs = act(
      "docs",
      "Eleven chapters, and a guide written for agents",
      "None of this is worth much if nobody can build on it. Eleven chapters of documentation, every one of them matching the contract " +
        "that is actually deployed — the spending policy, receipts, sealed batches, milestones, cross-currency, post-quantum, " +
        "the error codes with the reason each one fires, the full API and the SDK. " +
        "And because the people integrating this increasingly are not people: a machine-readable guide at slash skill dot md, " +
        "so an agent can read how to pay through VeilPay without a human translating the docs for it first.",
    );
    await page.goto(`${BASE}/docs`, { waitUntil: "networkidle", timeout: 90000 });
    await page.waitForTimeout(STUDY);
    await shot(page, "18-docs");
    await page.goto(`${BASE}/docs/errors`, { waitUntil: "networkidle", timeout: 90000 });
    await page.waitForTimeout(READ);
    await shot(page, "19-docs-errors");
    await page.goto(`${BASE}/skill.md`, { waitUntil: "networkidle", timeout: 90000 });
    await page.waitForTimeout(READ);
    await shot(page, "20-agent-guide");
    await hold(page, aDocs);
  }

  /* ---- Act 6 — the agents, in a terminal ------------------------------
     Recorded as its own clip: Playwright captures a browser context, not a
     desktop, so the demos run after the browser track closes rather than
     freezing a frame on screen for a minute while npm works. */
  const a5 = act(
    "agents",
    "Agents that cannot overspend  [cut to terminal]",
    "Payroll is not only people paying people any more. This is an AI agent with its own key and its own budget. " +
      "It checks what it has left, asks for more than its policy allows, and is refused — error seven, from the contract, " +
      "not from a prompt that asked it nicely. Then it pays within its cap and that settles on Testnet. " +
      "Agents also pay for things, not just people: this is x402, HTTP 402, settling on Stellar, " +
      "with a facilitator covering the fee.",
  );

  /* ---- Act 7 — the honest table --------------------------------------- */
  const a6 = act(
    "honesty",
    "The tests, and what is not private",
    "Underneath all of it: thirty-nine contract functions, eighty-nine Rust tests, and resource-limit tests that assert " +
      "the heaviest cryptography fits real mainnet limits, not generous test-only ones. " +
      "And because payroll tools that overclaim privacy get people hurt, here is the honest table. " +
      "Named payouts have public amounts. The treasury balance is public. Only sealed batches hide amounts, " +
      "and each becomes visible when that slot is claimed. Everything we do hide, we hide for a reason we can show you.",
  );
  await page.goto(`${BASE}/#privacy`, { waitUntil: "networkidle", timeout: 90000 });
  await page.waitForTimeout(STUDY);
  await shot(page, "07-honest-table");
  await reveal(page, page.getByText("Ten mechanisms", { exact: false }).first(), READ);
  await shot(page, "08-mechanisms");
  await hold(page, a6);

  const total = now();
  await ctx.close();   // flushes the video
  await browser.close();

  // Now the terminal clips, with nothing recording a frozen browser.
  if (WRITES) {
    for (const [script, file] of [["demo:agent", "demo-agent.txt"], ["demo:x402", "demo-x402.txt"]]) {
      process.stdout.write(`  running ${script} … `);
      const r = await run("npm", ["run", script], { cwd: ROOT, shell: true, maxBuffer: 1 << 24 }).catch((e) => e);
      const body = `${r.stdout ?? ""}${r.stderr ?? ""}`;
      await fs.writeFile(path.join(OUT, file), body);
      console.log(body.length ? `docs/demo-output/${file}` : "no output");
    }
    a5.ran = true;
  }

  /* ---- Name the video and write the script ---------------------------- */
  // Playwright names the file after the page's guid. Rename it to something a
  // human can find, newest first in case an earlier take left one behind --
  // and remove the target first, because rename does not overwrite on Windows.
  const final = path.join(DOCS, "veilpay-walkthrough.webm");
  const takes = await Promise.all(
    (await fs.readdir(DOCS))
      .filter((f) => f.endsWith(".webm") && f !== "veilpay-walkthrough.webm")
      .map(async (f) => ({ f, at: (await fs.stat(path.join(DOCS, f))).mtimeMs })),
  );
  takes.sort((a, b) => b.at - a.at);
  if (takes.length) {
    await fs.rm(final, { force: true });
    await fs.rename(path.join(DOCS, takes[0].f), final);
    for (const stale of takes.slice(1)) await fs.rm(path.join(DOCS, stale.f), { force: true });
  }

  const words = acts.reduce((n, a) => n + a.words, 0);
  const termNeeds = acts.filter((a) => a.terminal).reduce((n, a) => n + a.needs, 0);
  const lines = [
    "# Demo narration",
    "",
    `Recorded against \`${BASE}\`. Browser track: \`docs/veilpay-walkthrough.webm\` (1280×800).`,
    `Timestamps below are **measured from that recording**, not estimated.`,
    "",
    `- Browser track: **${stamp(total)}**`,
    `- Narration: **${words} words**, about **${stamp((words / WPM) * 60000)}** read at ${WPM} wpm`,
    `- Finished cut, browser track plus the terminal insert: **${stamp(total + termNeeds)}**`,
    "- Acts marked *cut to terminal* are not in the browser track; their real output is in `docs/demo-output/`.",
    "",
    "Honesty beats are load-bearing — see `.claude/skills/veilpay-5min-demo/SKILL.md`. Never cut the last one.",
    "",
  ];
  // The terminal clip is spliced into the middle, so every act after it sits
  // later in the finished cut than it does in the browser recording. Quote the
  // finished-cut time, since that is the one the voiceover is read against.
  let shift = 0;
  for (const [i, a] of acts.entries()) {
    const at = a.at + shift;
    if (a.terminal) {
      lines.push(
        `## ${stamp(at)} · ${i + 1}. ${a.title}`,
        "",
        `Cut to a terminal clip of about **${stamp(a.needs)}**${a.ran ? ", recorded live" : ""}. ` +
          "Source output: `docs/demo-output/demo-agent.txt` and `docs/demo-output/demo-x402.txt`. " +
          "Re-run with `npm run demo:agent` and `npm run demo:x402` while screen-recording your terminal.",
        "",
        `> ${a.narration}`,
        "",
      );
      shift += a.needs;
      continue;
    }
    lines.push(
      `## ${stamp(at)} · ${i + 1}. ${a.title}`,
      "",
      `> ${a.narration}`,
      "",
    );
  }
  lines.push(
    "## Stills",
    "",
    ...(await fs.readdir(SHOTS)).filter((f) => f.endsWith(".png")).sort().map((f) => `- \`docs/screenshots/${f}\``),
    "",
  );
  await fs.writeFile(path.join(ROOT, "DEMO_SCRIPT.md"), `${lines.join("\n")}\n`);

  /* An edit decision list, from the run that produced the video rather than
     from looking at its pixels afterwards. The recorder knows exactly where it
     paused and for how long, so scripts/edit-demo.mjs can cut dead air against
     ground truth instead of guessing from frame differences. */
  await fs.writeFile(
    path.join(OUT, "edl.json"),
    `${JSON.stringify(
      {
        video: "docs/veilpay-walkthrough.webm",
        base: BASE,
        recordedAt: new Date().toISOString(),
        durationMs: total,
        fps: 25,
        size: { width: 1280, height: 800 },
        wpm: WPM,
        tour: TOUR,
        pauses: { beat: BEAT, read: READ, study: STUDY },
        acts: acts.map((a, i) => ({
          n: i + 1,
          id: a.id,
          title: a.title.replace(/\s*\[.*\]$/, "").trim(),
          terminal: a.terminal,
          startMs: a.at,
          endMs: i + 1 < acts.length ? acts[i + 1].at : total,
          narration: a.narration,
          words: a.words,
          needsMs: Math.round(a.needs),
        })),
      },
      null,
      2,
    )}\n`,
  );

  console.log(`\n  video      docs/veilpay-walkthrough.webm  (${stamp(total)})`);
  console.log(`  narration  DEMO_SCRIPT.md  (${words} words ≈ ${stamp((words / WPM) * 60000)})`);
  console.log(`  finished   ${stamp(total + termNeeds)} with the terminal insert`);
  console.log(`  stills     docs/screenshots/\n`);
}

main().catch((e) => {
  console.error("\n  recording failed:", e.message, "\n");
  process.exit(1);
});
