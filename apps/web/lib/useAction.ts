"use client";
import { useState } from "react";
import type { Notice } from "@/components/ui";
import type { Wallet } from "./types";
import { runAction } from "./wallet";

/** Runs one contract action at a time and reports the outcome. */
export function useAction(wallet: Wallet, refresh: () => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  async function act(key: string, body: Record<string, unknown>, okText: string) {
    setBusy(key);
    setNotice(null);
    try {
      const { hash } = await runAction(wallet, body);
      setNotice({ kind: "ok", text: okText, hash });
      refresh();
      return true;
    } catch (e) {
      setNotice({ kind: "error", text: `The contract refused: ${(e as Error).message}` });
      return false;
    } finally {
      setBusy(null);
    }
  }

  return { busy, notice, setNotice, act };
}
