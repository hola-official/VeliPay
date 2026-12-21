"use client";
import { openReceipt } from "@veilpay/sdk/receipt";
import { openSealedSlot } from "@veilpay/sdk/claim";
import type { AuditRecord, SealedBatch, SlotRecord } from "./types";

export type Opened = AuditRecord & { amount?: string; role?: string; invoiceId?: string; error?: string };

export const isViewKey = (k: string) => /^[0-9a-fA-F]{64}$/.test(k.trim());

/** Decrypts every receipt in the browser and checks it against its on-chain commitment. */
export function openAll(viewKey: string, records: AuditRecord[]): Opened[] {
  return records.map((r) => {
    try {
      const rc = openReceipt(viewKey.trim(), r);
      return { ...r, amount: rc.amount, role: rc.role, invoiceId: rc.invoiceId };
    } catch (e) {
      return { ...r, error: (e as Error).message };
    }
  });
}

export async function fetchDemoKey(): Promise<string | null> {
  const res = await fetch("/api/demo/view-key");
  if (!res.ok) return null;
  return (await res.json()).viewKey ?? null;
}

export type OpenedSlot = SlotRecord & { payee?: string; amount?: string; role?: string; invoiceId?: string; timestamp?: number; error?: string };

/** Opens every sealed slot and checks each against its claim commitment. */
export function openSealed(viewKey: string, batches: SealedBatch[]): OpenedSlot[] {
  return batches.flatMap((b) =>
    b.slots.map((s) => {
      try {
        const r = openSealedSlot(viewKey.trim(), s);
        return { ...s, payee: r.payee, amount: r.amount, role: r.role, invoiceId: r.invoiceId, timestamp: r.timestamp };
      } catch (e) {
        return { ...s, timestamp: b.timestamp, error: (e as Error).message };
      }
    }),
  );
}
