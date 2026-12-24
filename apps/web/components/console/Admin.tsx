"use client";
import { useState } from "react";
import { LOCAL_CURRENCIES, SOROSWAP_TESTNET } from "@veilpay/sdk/config";
import { fmtXlm, short } from "@/lib/format";
import type { AppState, Wallet } from "@/lib/types";
import { useAction } from "@/lib/useAction";
import { Button, ExtLink, Field, inputCls, NoticeBar, Panel, Row } from "../ui";

/**
 * The things only the admin may do.
 *
 * These are gathered on one page rather than scattered next to the feature each
 * one affects, because they share a property worth making obvious: every one of
 * them takes something away or hands something over. Recovering the treasury,
 * rotating the key that can read every past receipt, deciding which exchange may
 * be used, and reclaiming money a contractor never claimed.
 *
 * Nothing here is reversible by the person it affects, so each panel says what
 * it will do before you press anything, and the destructive ones ask twice.
 */
export function Admin({ state, wallet, refresh }: { state: AppState; wallet: Wallet; refresh: () => void }) {
  const { busy, notice, setNotice, act } = useAction(wallet, refresh);
  // The demo wallet governs the contract only where the deployment has opted
  // into it. Everywhere else, being admin means holding the admin key -- which
  // is what the contract checks, so the UI should not imply otherwise.
  const demoGoverns = wallet.mode === "demo" && state.demo.admin;
  const isAdmin = demoGoverns || (wallet.mode === "freighter" && wallet.address === state.config.admin);

  const [to, setTo] = useState(state.config.admin);
  const [amount, setAmount] = useState("");
  const [key, setKey] = useState("");
  const [router, setRouter] = useState<string>(SOROSWAP_TESTNET.router);
  const [tokenOut, setTokenOut] = useState<string>(LOCAL_CURRENCIES[0]?.token ?? "");
  const [batchId, setBatchId] = useState("");
  const [milestoneId, setMilestoneId] = useState("");
  const [confirmKey, setConfirmKey] = useState(false);

  // Both arrive as XLM strings, so compare them as numbers rather than
  // round-tripping through stroops here.
  const free = Math.max(0, Number(state.treasuryXlm) - Number(state.reservedXlm));

  return (
    <div className="space-y-4">
      <NoticeBar notice={notice} explorer={state.explorerUrl} onClose={() => setNotice(null)} />

      {!isAdmin && (
        <div className="sheet px-4 py-3.5 text-sm">
          <p className="font-medium text-fg">
            {wallet.mode === "demo"
              ? "This deployment will not sign admin actions with its own key."
              : `You are connected as ${short(wallet.address ?? "", 6)}, which is not this contract's admin.`}
          </p>
          <p className="mt-1.5 text-mute">
            {wallet.mode === "demo"
              ? "The demo wallet holds the admin secret on the server, so allowing it here would hand the treasury, the auditor key and the agent's revocation to every visitor. Connect the admin wallet with Freighter to govern the contract, or set VEILPAY_DEMO_ADMIN=1 on a deployment only you can reach."
              : "Everything here is readable by anyone — these are public contract reads. The contract itself refuses the actions to anyone but the admin, so the buttons below would fail."}
          </p>
        </div>
      )}

      {/* --- Treasury recovery ------------------------------------------- */}
      <Panel
        title="Take funds back out"
        description="Withdraws from the treasury to any address. Money promised to a sealed slot or a milestone is reserved and cannot be withdrawn, which is why the figure below is lower than the balance."
      >
        <div className="rows mb-4">
          <Row>
                    <span className="flex-1 text-sm text-mute">Treasury balance</span>
                    <span className="tnum font-mono text-sm text-fg">{fmtXlm(state.treasuryXlm)} XLM</span>
                  </Row>
          <Row>
                    <span className="flex-1 text-sm text-mute">Reserved against unclaimed promises</span>
                    <span className="tnum font-mono text-sm text-fg">{fmtXlm(state.reservedXlm)} XLM</span>
                  </Row>
          <Row>
                    <span className="flex-1 text-sm text-mute">Free to withdraw</span>
                    <span className="tnum font-mono text-sm font-medium text-fg">{free.toFixed(7).replace(/0+$/, "").replace(/\.$/, "")} XLM</span>
                  </Row>
        </div>
        <div className="grid gap-4 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
          <Field label="To">
            <input className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} placeholder="G…" />
          </Field>
          <Field label="Amount (XLM)">
            <input className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0.00" />
          </Field>
          <Button
            disabled={!isAdmin || !to || !(Number(amount) > 0)}
            busy={busy === "withdraw"}
            busyText="Withdrawing…"
            onClick={() => act("withdraw", { action: "withdraw", to, amountXlm: amount }, `Withdrew ${amount} XLM.`)}
          >
            Withdraw
          </Button>
        </div>
      </Panel>

      {/* --- The auditor key ---------------------------------------------- */}
      <Panel
        title="Change the auditor key"
        description="New payouts are encrypted to the new key. Receipts already written stay encrypted to the old one — rotating does not re-key the past, so keep the old key to read old books."
      >
        <div className="rows mb-4">
          <Row>
                    <span className="flex-1 text-sm text-mute">Current key version</span>
                    <span className="tnum font-mono text-sm text-fg">v{state.config.auditor_key_version}</span>
                  </Row>
          <Row>
            <span className="flex-1 text-sm text-mute">Current public key</span>
            <span className="tnum font-mono text-sm text-mute">{short(state.config.auditor_pubkey ?? "", 10)}</span>
          </Row>
        </div>
        <Field label="New X25519 public key" hint="64 hex characters, 32 bytes.">
          <input
            className={inputCls}
            value={key}
            onChange={(e) => {
              setKey(e.target.value.trim());
              setConfirmKey(false);
            }}
            placeholder="a1b2c3…"
            spellCheck={false}
          />
        </Field>
        {!/^[0-9a-fA-F]{64}$/.test(key) && key.length > 0 && (
          <p className="mt-2 text-sm text-bad">That is {key.length} characters. A 32-byte key is exactly 64 hex characters.</p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {confirmKey ? (
            <>
              <Button
                variant="danger"
                busy={busy === "auditor-key"}
                onClick={() => {
                  setConfirmKey(false);
                  act("auditor-key", { action: "auditor-key", publicKey: key }, "Auditor key rotated. New receipts use it from now on.");
                }}
              >
                Yes, rotate the key
              </Button>
              <button className="text-sm text-mute hover:text-fg" onClick={() => setConfirmKey(false)}>
                Cancel
              </button>
            </>
          ) : (
            <Button
              disabled={!isAdmin || !/^[0-9a-fA-F]{64}$/.test(key)}
              onClick={() => setConfirmKey(true)}
            >
              Rotate the auditor key
            </Button>
          )}
        </div>
      </Panel>

      {/* --- Which exchange may be used ------------------------------------ */}
      <Panel
        title="Currencies the treasury may buy"
        description="A venue is a router together with the one token it may buy there. It is deliberately a pair: a real exchange will sell a worthless token as readily as a good one, so allowing a router alone would allow anything it lists."
      >
        {state.fxVenues.length === 0 ? (
          <p className="py-2 text-sm text-mute">No venue is allowlisted, so cross-currency payouts are refused.</p>
        ) : (
          <ul className="rows mb-4">
            {state.fxVenues.map((v) => {
              const c = LOCAL_CURRENCIES.find((x) => x.token === v.token_out);
              return (
                <li key={`${v.router}-${v.token_out}`} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-fg">
                      {c ? `${c.symbol} ${c.code} — ${c.label}` : short(v.token_out, 6)}
                    </span>
                    <span className="block font-mono text-xs text-dim">router {short(v.router, 6)}</span>
                  </span>
                  <Button
                    variant="ghost"
                    disabled={!isAdmin}
                    busy={busy === `rm-${v.token_out}`}
                    onClick={() =>
                      act(
                        `rm-${v.token_out}`,
                        { action: "fx-venue", router: v.router, tokenOut: v.token_out, remove: true },
                        `${c?.code ?? "Venue"} removed. Payouts in it are refused from now on.`,
                      )
                    }
                  >
                    Remove
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="Router">
            <input className={inputCls} value={router} onChange={(e) => setRouter(e.target.value)} spellCheck={false} />
          </Field>
          <Field label="Token it may buy">
            <select className={inputCls} value={tokenOut} onChange={(e) => setTokenOut(e.target.value)}>
              {LOCAL_CURRENCIES.map((c) => (
                <option key={c.token} value={c.token}>
                  {c.symbol} {c.code} — {c.label}
                </option>
              ))}
            </select>
          </Field>
          <Button
            disabled={!isAdmin || !router || !tokenOut}
            busy={busy === "fx-venue"}
            onClick={() => act("fx-venue", { action: "fx-venue", router, tokenOut }, "Venue allowed. The treasury may now buy that currency there.")}
          >
            Allow
          </Button>
        </div>
      </Panel>

      {/* --- Reclaiming what was never claimed ----------------------------- */}
      <Panel
        title="Reclaim expired promises"
        description="A sealed batch has 30 days to be claimed and a milestone 90 to be proved. After that the admin can return the money to the treasury. Budget already charged against the operator is not refunded, by design — the allowance was spent when the promise was made."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex items-end gap-3">
            <Field label="Sealed batch id">
              <input className={inputCls} value={batchId} onChange={(e) => setBatchId(e.target.value)} inputMode="numeric" placeholder="0" />
            </Field>
            <Button
              disabled={!isAdmin || batchId === ""}
              busy={busy === "close-batch"}
              onClick={() => act("close-batch", { action: "close-batch", batchId: Number(batchId) }, `Batch ${batchId} closed; unclaimed slots returned.`)}
            >
              Close
            </Button>
          </div>
          <div className="flex items-end gap-3">
            <Field label="Milestone id">
              <input className={inputCls} value={milestoneId} onChange={(e) => setMilestoneId(e.target.value)} inputMode="numeric" placeholder="0" />
            </Field>
            <Button
              disabled={!isAdmin || milestoneId === ""}
              busy={busy === "close-milestone"}
              onClick={() => act("close-milestone", { action: "close-milestone", milestoneId: Number(milestoneId) }, `Milestone ${milestoneId} closed; the reservation is released.`)}
            >
              Close
            </Button>
          </div>
        </div>
      </Panel>

      <p className="text-sm text-dim">
        Contract <ExtLink href={state.explorerUrl}>{short(state.contractId, 8)}</ExtLink> · admin{" "}
        <span className="font-mono">{short(state.config.admin ?? "", 6)}</span>
      </p>
    </div>
  );
}
