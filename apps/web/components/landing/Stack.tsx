"use client";
import { motion, useReducedMotion } from "motion/react";
import { useId } from "react";

/**
 * What VeilPay is made of, one capability at a time.
 *
 * Each plate gets a diagram drawn for that mechanism and no other: the shapes
 * differ because the mechanisms differ, which is the opposite of a card grid
 * where every feature is the same rectangle with a different icon. Read down
 * the page and the diagrams should teach the architecture even with the prose
 * covered up.
 *
 * Everything animates once, on arrival, and only ever by transform or opacity.
 */

const EASE = [0.16, 1, 0.3, 1] as const;

function useArrive() {
  const still = useReducedMotion();
  return still
    ? {}
    : {
        initial: { opacity: 0, y: 14 },
        whileInView: { opacity: 1, y: 0 },
        viewport: { once: true, margin: "-80px" },
        transition: { duration: 0.5, ease: EASE },
      };
}

/* One mechanism: the words on one side, the drawing on the other, alternating
   so the eye has somewhere to go down a long page. */
function Plate({
  n,
  kind,
  title,
  body,
  figure,
  flip = false,
}: {
  n: string;
  kind: string;
  title: string;
  body: string;
  figure: React.ReactNode;
  flip?: boolean;
}) {
  const arrive = useArrive();
  return (
    <motion.article
      {...arrive}
      className="sheet grid items-center gap-8 p-6 sm:p-8 lg:grid-cols-[1fr_minmax(0,22rem)] lg:gap-14"
    >
      <div className={flip ? "lg:order-2" : undefined}>
        <div className="flex items-baseline gap-3">
          <span className="tnum font-mono text-[13px] text-dim">{n}</span>
          <span className="font-mono text-[11px] tracking-[0.06em] text-mute">{kind}</span>
        </div>
        <h3 className="mt-3 text-[1.45rem] leading-tight font-semibold tracking-[-0.02em] text-fg">{title}</h3>
        <p className="measure mt-3 t-body text-mute">{body}</p>
      </div>
      <div className={flip ? "lg:order-1" : undefined}>{figure}</div>
    </motion.article>
  );
}

/* A movement heading. The section used to be a flat run of seven plates, which
   scrolled forever and had no shape: nothing told you where you were, or why
   spending caps sat next to curve points. Four movements give it an argument --
   what the chain enforces, what it is not allowed to see, what must be proven,
   and who is doing the spending -- and leave somewhere obvious for the pieces
   that were missing to go. */
function Movement({ n, title, blurb }: { n: string; title: string; blurb: string }) {
  return (
    <div className="mt-16 flex flex-col gap-2 border-b border-line pb-5 sm:flex-row sm:items-baseline sm:gap-5">
      <span className="tnum shrink-0 font-mono text-[13px] text-dim">{n}</span>
      <div>
        <h3 className="text-[1.15rem] leading-tight font-semibold tracking-[-0.015em] text-fg">{title}</h3>
        <p className="measure mt-1.5 text-sm leading-relaxed text-mute">{blurb}</p>
      </div>
    </div>
  );
}

const REST: [string, string][] = [
  ["Published SDK", "@veilpay/sdk on npm \u2014 nine entry points, with the receipt crypto on @noble alone so it runs in a browser."],
  ["MCP server and CLI", "Eight tools over stdio, and a veilpay command for budget, pay, receipts, milestones, venues and every demo."],
  ["Post-quantum smart account", "A __check_auth account whose single signer is ML-DSA-65, enrolled once by key hash and never replaceable."],
  ["Admin, and its limits", "Treasury recovery, auditor-key rotation, venue allow-listing and operator revocation \u2014 each gated on-chain by require_auth, and refused outright by the public deployment\u2019s own signer."],
  ["Agent-readable docs", "skill.md and llms.txt, so an agent can drive the contract without a human reading the README to it first."],
  ["Proof it holds", "89 Rust tests and 30 SDK tests, including resource-limit tests that assert the heaviest paths fit real mainnet limits rather than generous test-only ones."],
  ["Honest about the gaps", "The commitment check constrains the sum and not each part; a named payout\u2019s amount is public; the treasury balance is public. All three are written down rather than glossed."],
];

export function Stack() {
  return (
    <section id="stack" className="border-t border-line">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div className="max-w-3xl">
          <h2 className="t-section text-fg">Ten mechanisms, one payroll run.</h2>
          <p className="measure mt-4 t-body text-mute">
            None of this is a wrapper around a payment API. Each piece is a property the Soroban contract enforces or a
            piece of cryptography the chain itself verifies, and they are only useful together: caps without sealed
            receipts is a public salary list, sealed receipts without caps is an agent with your treasury.
          </p>
        </div>

        <Movement
          n="I"
          title="What the chain will not let you do"
          blurb="Limits that hold whoever is asking \u2014 a payroll clerk, a stolen key, or an agent that has talked itself into a larger number."
        />
        <div className="mt-6 space-y-4">
          <Plate
            n="01"
            kind="Soroban"
            title="A budget the chain refuses to exceed"
            body="Each operator gets a per-payout ceiling and a rolling 24-hour allowance. The window is real: twenty-four hourly buckets, so splitting a payout cannot slip past it and re-setting the policy does not wipe what was already spent. Revocation takes effect on the next invocation."
            figure={<Buckets />}
          />
          <Plate
            n="02"
            kind="Reserved counter"
            title="Money promised twice is money you do not have"
            body="Sealing a batch or committing a milestone subtracts the amount from what the treasury may still pay \u2014 at the moment it is promised, not when it is claimed. So a contractor can see the money is already set aside, and no later payout, withdrawal or swap can quietly spend it first."
            figure={<Reserved />}
            flip
          />
        </div>

        <Movement
          n="II"
          title="What the ledger is not allowed to see"
          blurb="A public chain shows everyone everything. These are the three ways VeilPay takes that back without asking anyone to trust us."
        />
        <div className="mt-6 space-y-4">
          <Plate
            n="03"
            kind="X25519 \u00b7 AES-256-GCM"
            title="A receipt only your auditor opens"
            body="Every payout writes a receipt encrypted to the auditor key: role, invoice, memo. The chain stores its SHA-256 commitment, so the auditor decrypts in their own browser, recomputes the hash and checks it matches what the ledger has held since the payout. Nothing is taken on trust, including from us."
            figure={<Envelope />}
          />
          <Plate
            n="04"
            kind="Pedersen \u00b7 BN254"
            title="Hidden amounts that still add up"
            body="A sealed batch publishes one total and keeps every individual amount off-chain as a curve point. Because those points add, the contract can check the parts sum to the total it is reserving \u2014 without learning any of them. No circuit, no trusted setup, no proving system: 46,500 CPU instructions against a 100,000,000 limit."
            figure={<Summation />}
            flip
          />
          <Plate
            n="05"
            kind="Passkeys \u00b7 sponsored reserves"
            title="Claimed by someone with no wallet"
            body="A sealed slot is claimed with a link and a signature, not an account. The recipient makes a passkey, a sponsor covers the reserve and the fee, and the contract pays out \u2014 so a contractor with an empty account and no XLM can still be paid, without the employer learning their address in advance."
            figure={<Voucherette />}
          />
        </div>

        <Movement
          n="III"
          title="Money that waits for proof"
          blurb="Payment on delivery, where the contract holds the funds and a piece of cryptography \u2014 not an invoice chase \u2014 is what releases them."
        />
        <div className="mt-6 space-y-4">
          <Plate
            n="06"
            kind="Attestation \u00b7 preimage"
            title="Committed to a deliverable, released by a proof"
            body="Money can be put behind one piece of work: the amount is reserved and charged against the caps the moment it is committed, and only a valid attestation or the artifact itself releases it. A forged proof is refused on-chain. If nothing ever arrives the funds return after ninety days \u2014 though the spent budget does not, by design."
            figure={<Proof />}
          />
          <Plate
            n="07"
            kind="Protocol 30 \u00b7 CAP-87"
            title="Signatures a quantum computer cannot forge"
            body="A milestone attestor vouches for delivered work, and that key may sit in a CI system for years. It can sign with ML-DSA-65 \u2014 the lattice scheme NIST standardised in FIPS 204 \u2014 verified natively by the Stellar host. The key is sixty-one times larger than an ed25519 one, which is the whole engineering problem. A companion smart account goes further: its only signer is ML-DSA, so the authority over the treasury is post-quantum too."
            figure={<KeyScale />}
            flip
          />
        </div>

        <Movement
          n="IV"
          title="Who is actually doing the spending"
          blurb="Payroll is not only people paying people any more. An agent with a key needs limits it cannot argue with, and a way to buy what it needs."
        />
        <div className="mt-6 space-y-4">
          <Plate
            n="08"
            kind="MCP"
            title="An agent that cannot overspend"
            body="The same contract, handed to an AI agent as a set of tools. The agent checks its own remaining budget, pays a contractor, and lists receipts \u2014 and when it asks for more than its policy allows, the refusal comes from the chain, not from a prompt that asked it nicely."
            figure={<AgentLog />}
          />
          <Plate
            n="09"
            kind="x402 \u00b7 HTTP 402"
            title="An agent paying for the data it needs"
            body="Agents do not only pay people, they pay for things. A priced endpoint answers 402 with its terms, the agent signs a Soroban authorization entry for one transfer, and a facilitator submits it and covers the fee. The reason for the spend \u2014 which project, which invoice \u2014 goes into a sealed receipt, because x402 records who paid whom and never why."
            figure={<Http402 />}
            flip
          />
          <Plate
            n="10"
            kind="Soroswap"
            title="Paid in the money they pay rent in"
            body="The treasury holds one asset; the contract buys the payout currency and settles the batch in a single transaction. Each person is owed an exact local sum, so the swap is quoted backwards from what they are owed, and the bound on treasury spend is what the caps are checked against. Venues are allow-listed as a pair, because a DEX will sell a worthless token too."
            figure={<Exchange />}
          />
        </div>

        {/* Everything that earns a line but not a diagram. Someone hunting for a
            particular bounty item should find it here rather than conclude it
            was never built. */}
        <div className="mt-16 border-t border-line pt-10">
          <h3 className="text-[1.15rem] leading-tight font-semibold tracking-[-0.015em] text-fg">And the rest of it</h3>
          <p className="measure mt-1.5 text-sm leading-relaxed text-mute">
            The parts that are real and working but do not need a diagram to believe.
          </p>
          <dl className="rows mt-6 border-t border-hair text-sm">
            {REST.map(([k, v]) => (
              <div key={k} className="grid gap-1 py-4 sm:grid-cols-[13rem_1fr] sm:gap-6">
                <dt className="font-medium text-fg">{k}</dt>
                <dd className="measure text-mute">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

/* ---- 01. The rolling window, drawn as the buckets it actually is --------- */
function Buckets() {
  const still = useReducedMotion();
  const spend = [0, 0, 3, 0, 0, 8, 2, 0, 0, 14, 0, 0, 5, 0, 0, 0, 11, 4, 0, 0, 0, 7, 0, 0];
  const cap = 16;
  return (
    <div className="rounded-[var(--radius-control)] bg-raised p-4 ring-1 ring-hair ring-inset">
      <div className="mb-2 flex items-baseline justify-between font-mono text-[10px] text-dim">
        <span>24h window</span>
        <span className="text-warn">ceiling</span>
      </div>
      <div className="relative flex h-20 items-end gap-[3px]">
        <span className="absolute inset-x-0 border-t border-dashed border-warn" style={{ bottom: "100%" }} />
        {spend.map((v, i) => (
          <motion.span
            key={i}
            className={`flex-1 rounded-[1px] ${v > 0 ? "bg-fg" : "bg-hair"}`}
            style={{ transformOrigin: "bottom" }}
            initial={still ? undefined : { scaleY: 0 }}
            whileInView={still ? undefined : { scaleY: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.3, delay: i * 0.016, ease: EASE }}
          >
            <span className="block" style={{ height: `${Math.max(4, (v / cap) * 80)}px` }} />
          </motion.span>
        ))}
      </div>
      <p className="mt-2 font-mono text-[10px] text-dim">each bar is one hour of spend · the oldest falls off</p>
    </div>
  );
}

/* ---- 02. The envelope: one record, two readings -------------------------- */
function Envelope() {
  return (
    <div className="space-y-2">
      <Row label="on the chain" mono="sha256 · 0x8f4c…91a2" tone="void" />
      <Row label="in the ciphertext" mono="eph ‖ nonce ‖ tag ‖ ct" tone="plain" />
      <div className="flex items-center gap-2 pl-1 font-mono text-[10px] text-dim">
        <span className="h-3 w-px bg-line" />
        <span>auditor key, in their browser</span>
      </div>
      <Row label="opened" mono='{ role, invoice, memo }' tone="ok" />
    </div>
  );
}

function Row({ label, mono, tone }: { label: string; mono: string; tone: "void" | "plain" | "ok" }) {
  const skin =
    tone === "void"
      ? "bg-void text-card/70 ring-void"
      : tone === "ok"
        ? "bg-ok/8 text-ok ring-ok/30"
        : "bg-raised text-mute ring-hair";
  return (
    <div className={`rounded-[3px] px-3 py-2 ring-1 ring-inset ${skin}`}>
      <p className="font-mono text-[10px] opacity-70">{label}</p>
      <p className="truncate font-mono text-[12px]">{mono}</p>
    </div>
  );
}

/* ---- 03. The sum: parts the chain cannot read, adding to a total it can --- */
function Summation() {
  const still = useReducedMotion();
  const parts = [
    { w: "38%", label: "C₁" },
    { w: "27%", label: "C₂" },
    { w: "35%", label: "C₃" },
  ];
  return (
    <div className="rounded-[var(--radius-control)] bg-raised p-4 ring-1 ring-hair ring-inset">
      <div className="space-y-2">
        {parts.map((p, i) => (
          <motion.div
            key={p.label}
            className="flex items-center gap-2"
            initial={still ? undefined : { opacity: 0, x: -10 }}
            whileInView={still ? undefined : { opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.34, delay: i * 0.09, ease: EASE }}
          >
            <span className="w-6 font-mono text-[11px] text-dim">{p.label}</span>
            <span className="veil relative h-5 rounded-[2px]" style={{ width: p.w }} />
          </motion.div>
        ))}
      </div>
      <div className="my-3 flex items-center gap-2">
        <span className="w-6 text-center font-mono text-[13px] text-mute">=</span>
        <span className="h-px flex-1 bg-line" />
      </div>
      <motion.div
        className="flex items-center gap-2"
        initial={still ? undefined : { opacity: 0 }}
        whileInView={still ? undefined : { opacity: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 0.4, delay: 0.42, ease: EASE }}
      >
        <span className="w-6 font-mono text-[11px] text-ok">T</span>
        <span className="h-5 flex-1 rounded-[2px] bg-ok/15 ring-1 ring-ok/40 ring-inset" />
      </motion.div>
      <p className="mt-3 font-mono text-[10px] leading-relaxed text-dim">
        ΣC<span className="align-super text-[8px]">i</span> == T·G + r·H — checked on-chain, and it is{" "}
        <span className="text-fg">not</span> a zero-knowledge proof: the commitments simply add.
      </p>
    </div>
  );
}

/* ---- 04. Key sizes, to scale, because that is the actual story ----------- */
function KeyScale() {
  const still = useReducedMotion();
  const id = useId();
  return (
    <div className="rounded-[var(--radius-control)] bg-raised p-4 ring-1 ring-hair ring-inset">
      <Scale label="ed25519" bytes={32} width={1.6} still={still} id={`${id}-a`} />
      <div className="h-3" />
      <Scale label="ML-DSA-65" bytes={1952} width={100} still={still} id={`${id}-b`} tone="ok" />
      <p className="mt-4 font-mono text-[10px] leading-relaxed text-dim">
        drawn to scale · a 1952-byte key does not fit a 32-byte field, so the milestone commits to its hash and the
        settler carries the key
      </p>
    </div>
  );
}

function Scale({
  label,
  bytes,
  width,
  still,
  id,
  tone = "plain",
}: {
  label: string;
  bytes: number;
  width: number;
  still: boolean | null;
  id: string;
  tone?: "plain" | "ok";
}) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between font-mono text-[10px]">
        <span className={tone === "ok" ? "text-ok" : "text-mute"}>{label}</span>
        <span className="tnum text-dim">{bytes.toLocaleString("en-US")} bytes</span>
      </div>
      <motion.div
        key={id}
        className={`h-4 rounded-[2px] ${tone === "ok" ? "bg-ok/70" : "bg-fg"}`}
        style={{ transformOrigin: "left" }}
        initial={still ? undefined : { scaleX: 0 }}
        whileInView={still ? undefined : { scaleX: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 0.6, ease: EASE }}
      >
        <span className="block h-full" style={{ width: `${width}%` }} />
      </motion.div>
    </div>
  );
}

/* ---- 05. One asset in, exact local sums out ------------------------------ */
function Exchange() {
  const still = useReducedMotion();
  const out = [
    { sym: "₦", amount: "5,000.00", code: "NGN" },
    { sym: "€", amount: "3,180.00", code: "EUR" },
    { sym: "$", amount: "412.60", code: "USD" },
  ];
  return (
    <div className="rounded-[var(--radius-control)] bg-raised p-4 ring-1 ring-hair ring-inset">
      <div className="mb-3 flex items-center justify-between rounded-[3px] bg-card px-3 py-2 ring-1 ring-hair ring-inset">
        <span className="font-mono text-[11px] text-mute">treasury</span>
        <span className="tnum font-mono text-[12px] text-fg">XLM</span>
      </div>
      <div className="space-y-1.5">
        {out.map((o, i) => (
          <motion.div
            key={o.code}
            className="flex items-center gap-2"
            initial={still ? undefined : { opacity: 0, x: -8 }}
            whileInView={still ? undefined : { opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.3, delay: 0.12 + i * 0.08, ease: EASE }}
          >
            <span className="font-mono text-[10px] text-dim">└</span>
            <span className="flex-1 rounded-[3px] bg-card px-3 py-1.5 ring-1 ring-hair ring-inset">
              <span className="tnum font-mono text-[12px] text-ok">
                {o.sym}
                {o.amount}
              </span>
              <span className="ml-2 font-mono text-[10px] text-dim">{o.code}</span>
            </span>
          </motion.div>
        ))}
      </div>
      <p className="mt-3 font-mono text-[10px] text-dim">one transaction · exact output, bounded input</p>
    </div>
  );
}

/* ---- 06. The voucher, as the bearer instrument it is --------------------- */
function Voucherette() {
  return (
    <div className="rounded-[var(--radius-control)] border border-[#2a3240] bg-[#141922] p-4 text-[#e7ebf1]">
      <p className="font-mono text-[10px] tracking-[0.1em] text-[#7d8899]">BEARER VOUCHER</p>
      <p className="tnum mt-2 font-mono text-[13px] text-[#34d399]">slot 14 · sealed</p>
      <p className="mt-3 truncate rounded-[3px] bg-[#0d1117] px-2.5 py-2 font-mono text-[11px] text-[#9aa5b5] ring-1 ring-[#242c38] ring-inset">
        /claim#v2.14.••••••••••••
      </p>
      <p className="mt-3 font-mono text-[10px] leading-relaxed text-[#7d8899]">
        no account needed · sponsor pays the reserve · the link is the only copy
      </p>
    </div>
  );
}

/* ---- 07. What the agent is actually told --------------------------------- */
function AgentLog() {
  const lines = [
    { k: "→", t: "check_budget", c: "text-mute" },
    { k: "←", t: "41.0 XLM left of 60.0", c: "text-fg" },
    { k: "→", t: "pay_contractor 51.0", c: "text-mute" },
    { k: "←", t: "ExceedsMaxPerTx (#7)", c: "text-bad" },
    { k: "→", t: "pay_contractor 25.0", c: "text-mute" },
    { k: "←", t: "paid · record 6", c: "text-ok" },
  ];
  const still = useReducedMotion();
  return (
    <div className="rounded-[var(--radius-control)] bg-void p-4">
      {lines.map((l, i) => (
        <motion.p
          key={i}
          className="flex gap-2 font-mono text-[11px] leading-6"
          initial={still ? undefined : { opacity: 0 }}
          whileInView={still ? undefined : { opacity: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.2, delay: i * 0.1 }}
        >
          <span className="text-card/40">{l.k}</span>
          <span className={l.c === "text-fg" ? "text-card/90" : l.c}>{l.t}</span>
        </motion.p>
      ))}
      <p className="mt-3 font-mono text-[10px] text-card/40">the refusal is the contract's, not the prompt's</p>
    </div>
  );
}

/* ---- Solvency, drawn as the two parts a balance actually has ------------ */
function Reserved() {
  const still = useReducedMotion();
  return (
    <figure className="rounded-[var(--radius-control)] border border-hair bg-raised p-4">
      <div className="flex h-7 w-full overflow-hidden rounded-[3px] ring-1 ring-void/15 ring-inset">
        <motion.div
          className="flex items-center justify-center bg-void"
          initial={still ? undefined : { width: "0%" }}
          whileInView={{ width: "46%" }}
          viewport={{ once: true }}
          transition={{ duration: 0.5, ease: EASE }}
        >
          <span className="font-mono text-[10px] text-card/80">spoken for</span>
        </motion.div>
        <div className="flex flex-1 items-center justify-center bg-card">
          <span className="font-mono text-[10px] text-mute">free</span>
        </div>
      </div>
      <figcaption className="mt-3 space-y-1 font-mono text-[11px] text-mute">
        <p className="flex justify-between"><span>balance</span><span className="tnum text-fg">423.88</span></p>
        <p className="flex justify-between"><span>− reserved</span><span className="tnum text-fg">195.00</span></p>
        <p className="flex justify-between border-t border-hair pt-1">
          <span className="text-fg">payable</span><span className="tnum text-ok">228.88</span>
        </p>
      </figcaption>
      <p className="mt-3 font-mono text-[10px] leading-relaxed text-dim">
        a sealed slot or a committed milestone is subtracted the moment it is made, not when it is claimed
      </p>
    </figure>
  );
}

/* ---- Pay on proof: the lock only one artifact opens -------------------- */
function Proof() {
  const still = useReducedMotion();
  const steps = [
    { t: "committed · 120.00 XLM", c: "text-fg", k: "□" },
    { t: "forged attestation", c: "text-bad", k: "✕" },
    { t: "ProofRejected (#26)", c: "text-bad", k: "←" },
    { t: "signed by the attestor", c: "text-mute", k: "✓" },
    { t: "released · record 7", c: "text-ok", k: "←" },
  ];
  return (
    <figure className="rounded-[var(--radius-control)] border border-hair bg-raised p-4">
      <ol className="space-y-1.5">
        {steps.map((s, i) => (
          <motion.li
            key={i}
            className="flex items-baseline gap-2 font-mono text-[11px] leading-5"
            initial={still ? undefined : { opacity: 0, x: -3 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.22, delay: i * 0.09, ease: EASE }}
          >
            <span className="text-dim">{s.k}</span>
            <span className={s.c}>{s.t}</span>
          </motion.li>
        ))}
      </ol>
      <p className="mt-3 border-t border-hair pt-3 font-mono text-[10px] leading-relaxed text-dim">
        the recipient was fixed when the money was committed, so a proof can release it but never redirect it — which
        is why settling needs no signature at all
      </p>
    </figure>
  );
}

/* ---- x402: the status code doing the asking ---------------------------- */
function Http402() {
  const still = useReducedMotion();
  const wire = [
    { m: "GET", t: "/api/paid/forecast", c: "text-mute" },
    { m: "402", t: "Payment Required · 0.05 XLM", c: "text-warn" },
    { m: "···", t: "contract: 100 XLM per call left", c: "text-dim" },
    { m: "GET", t: "+ signed authorization entry", c: "text-mute" },
    { m: "200", t: "forecast · settled e3518c7e", c: "text-ok" },
  ];
  return (
    <figure className="rounded-[var(--radius-control)] bg-void p-4">
      {wire.map((w, i) => (
        <motion.p
          key={i}
          className="flex gap-2.5 font-mono text-[11px] leading-6"
          initial={still ? undefined : { opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.2, delay: i * 0.1 }}
        >
          <span className="w-7 shrink-0 text-card/45">{w.m}</span>
          <span className={w.c === "text-mute" ? "text-card/85" : w.c}>{w.t}</span>
        </motion.p>
      ))}
      <p className="mt-3 font-mono text-[10px] text-card/45">the fee is paid by the facilitator, not the agent</p>
    </figure>
  );
}
