"use client";
/**
 * Passkey wallet: a WebAuthn passkey with the PRF extension yields a stable
 * 32-byte secret per credential, which we hash into an ed25519 seed. The same
 * passkey on any synced device gives the same Stellar account. Nothing secret
 * is stored; we only remember the credential id and the public address.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

const PRF_SALT = utf8ToBytes("veilpay-wallet-v1");
const STORE = "veilpay.passkey";

export class PasskeyError extends Error {}

export type PasskeyWallet = { address: string; seed: string };

export const passkeySupported = () =>
  typeof window !== "undefined" && typeof window.PublicKeyCredential !== "undefined" && window.isSecureContext;

type Remembered = { credentialId: string; address: string };
const b64u = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

export function rememberedPasskey(): Remembered | null {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "null");
  } catch {
    return null;
  }
}

async function toWallet(prf: ArrayBuffer, credentialId: ArrayBuffer): Promise<PasskeyWallet> {
  const seed = sha256(new Uint8Array([...utf8ToBytes("veilpay-stellar-seed-v1"), ...new Uint8Array(prf)]));
  const { Keypair } = await import("@stellar/stellar-sdk");
  const kp = Keypair.fromRawEd25519Seed(seed as never);
  try {
    localStorage.setItem(STORE, JSON.stringify({ credentialId: b64u(credentialId), address: kp.publicKey() }));
  } catch {}
  return { address: kp.publicKey(), seed: bytesToHex(seed) };
}

const prfOf = (cred: PublicKeyCredential) =>
  (cred.getClientExtensionResults() as { prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } } }).prf;

/** Opens the wallet with an existing passkey (any passkey made here, or the remembered one). */
export async function unlockPasskey(credentialId?: string): Promise<PasskeyWallet> {
  const cred = (await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      userVerification: "required",
      allowCredentials: credentialId ? [{ type: "public-key", id: unb64u(credentialId) }] : [],
      extensions: { prf: { eval: { first: PRF_SALT } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new PasskeyError("No passkey was chosen.");
  const first = prfOf(cred)?.results?.first;
  if (!first) throw new PasskeyError("This passkey or browser does not support the PRF extension. Use Freighter or paste an address instead.");
  return toWallet(first, cred.rawId);
}

/** Creates a new passkey and the Stellar account it controls. */
export async function createPasskey(): Promise<PasskeyWallet> {
  const cred = (await navigator.credentials.create({
    publicKey: {
      rp: { name: "VeilPay" },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: "VeilPay wallet", displayName: "VeilPay wallet" },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      extensions: { prf: { eval: { first: PRF_SALT } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new PasskeyError("Passkey creation was cancelled.");
  const prf = prfOf(cred);
  if (prf?.results?.first) return toWallet(prf.results.first, cred.rawId);
  if (prf && prf.enabled === false) throw new PasskeyError("This authenticator cannot derive keys (no PRF). Use Freighter or paste an address instead.");
  // Some browsers only evaluate PRF on sign-in, so sign in once with the new passkey.
  return unlockPasskey(b64u(cred.rawId));
}
