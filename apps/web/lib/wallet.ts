"use client";
import type { Wallet } from "./types";

const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";

export class ActionError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new ActionError(json.message ?? json.error ?? res.statusText, json.error);
  return json;
}

/** Runs an action against the live contract, signed by the demo wallet or by Freighter. */
export async function runAction(wallet: Wallet, body: Record<string, unknown>): Promise<{ hash: string; result?: string | null }> {
  if (wallet.mode === "demo") return post("/api/demo", body);
  const { xdr } = await post("/api/tx", { step: "build", source: wallet.address, ...body });
  const { signTransaction } = await import("@stellar/freighter-api");
  const signed = await signTransaction(xdr, { networkPassphrase: TESTNET_PASSPHRASE, address: wallet.address });
  if (signed.error) throw new ActionError(String(signed.error.message ?? signed.error), "WalletDeclined");
  return post("/api/tx", { step: "submit", xdr: signed.signedTxXdr });
}

export async function connectFreighter(): Promise<string> {
  const api = await import("@stellar/freighter-api");
  const conn = await api.isConnected();
  if (!conn.isConnected) throw new ActionError("Freighter extension not found. Install it, or use the demo wallet.");
  const access = await api.requestAccess();
  if (access.error) throw new ActionError(String(access.error.message ?? access.error));
  const net = await api.getNetwork();
  if (net.networkPassphrase && net.networkPassphrase !== TESTNET_PASSPHRASE)
    throw new ActionError("Switch Freighter to Testnet, then connect again.");
  return access.address;
}
