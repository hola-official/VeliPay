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

export function Stack() {
  return (
    <section id="stack" className="border-t border-line">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div className="max-w-3xl">
          <h2 className="t-section text-fg">Seven mechanisms, one payroll run.</h2>
          <p className="measure mt-4 t-body text-mute">
            None of this is a wrapper around a payment API. Each piece is a property the Soroban contract enforces or a
            piece of cryptography the chain itself verifies, and they are only useful together: caps without sealed
            receipts is a public salary list, sealed receipts without caps is an agent with your treasury.
          </p>
        </div>

        <div className="mt-14 space-y-4">
          <Plate
            n="01"
            kind="Soroban"
            title="A budget the chain refuses to exceed"
            body="Each operator gets a per-payout ceiling and a rolling 24-hour allowance. The window is real: twenty-four hourly buckets, so splitting a payout cannot slip past it and re-setting the policy does not wipe what was already spent. Revocation takes effect on the next invocation."
            figure={<Buckets />}
          />
          <Plate
            n="02"
            kind="X25519 · AES-256-GCM"
            title="A receipt only your auditor opens"
            body="Every payout writes a receipt encrypted to the auditor's key: role, invoice, memo. The chain stores its SHA-256 commitment, so the auditor decrypts in their own browser, recomputes the hash and checks it matches what the ledger has held since the payout. Nothing is taken on trust, including from us."
            figure={<Envelope />}
            flip
          />
          <Plate
            n="03"
            kind="Pedersen · BN254"
            title="Hidden amounts that still add up"
            body="A sealed batch publishes one total and keeps every individual amount off-chain as a curve point. Because those points add, the contract can check the parts sum to the total it is reserving — without learning any of them. No circuit, no trusted setup, no proving system: 46,500 CPU instructions against a 100,000,000 limit."
            figure={<Summation />}
          />
          <Plate
            n="04"
            kind="Protocol 30 · CAP-87"
            title="Signatures a quantum computer cannot forge"
            body="A milestone attestor vouches for delivered work, and that key may sit in a CI system for years. It can sign with ML-DSA-65 — the lattice scheme NIST standardised in FIPS 204 — which the Stellar host verifies natively. The key is sixty-one times larger than an ed25519 one, which is the whole engineering problem."
            figure={<KeyScale />}
            flip
          />
          <Plate
            n="05"
            kind="Soroswap"
            title="Paid in the money they pay rent in"
            body="The treasury holds one asset; the contract buys the payout currency and settles the batch in a single transaction. Each person is owed an exact local sum, so the swap is quoted backwards from what they are owed, and the bound on treasury spend is what the caps are checked against."
            figure={<Exchange />}
          />
          <Plate
            n="06"
            kind="Passkeys · sponsored reserves"
            title="Claimed by someone with no wallet"
            body="A sealed slot is claimed with a link and a signature, not an account. The recipient makes a passkey, a sponsor covers the reserve and the fee, and the contract pays out — so a contractor with an empty account and no XLM can still be paid without the employer learning their address in advance."
            figure={<Voucherette />}
            flip
          />
          <Plate
            n="07"
            kind="MCP"
            title="An agent that cannot overspend"
            body="The same contract, exposed to an AI agent as three tools. The agent checks its own remaining budget, pays a contractor, and lists receipts — and when it asks for more than its policy allows, the refusal comes from the chain, not from a prompt that asked it nicely."
            figure={<AgentLog />}
          />
        </div>
      </div>
    </section>
  );
}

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
