"use server"

import { revalidatePath } from "next/cache"

import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { omrToBaisa } from "@/lib/format"
import { restorePayment, reversePayment } from "@/lib/payments/engine"
import { createServerSupabase } from "@/lib/supabase/server"

import { paymentSchema, type PaymentFieldErrors, type PaymentFormState } from "./schema"

/**
 * The office-side payments actions (§8.5). The money arithmetic — insert the
 * payment, let the trigger assign the receipt number, apply the amount to the
 * charge(s) oldest-first, reject an overpayment — lives in ONE race-safe RPC,
 * public.record_payment (migration 0014, owned by the money-engine agent, §17).
 * These actions call that shared RPC directly under the caller's own session so
 * RLS, the receipt-number and received_by triggers and the payments audit trigger
 * all apply as 0006/0004 wrote them; they add only auth, the read-only lock, Zod
 * (§14 rule 5) and OMR to baisa (§7). Recording is data entry, so the floor is
 * STAFF (§2); voiding is manager-only (the payments UPDATE policy).
 */

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>

const flatten = (
  issues: readonly { path: PropertyKey[]; message?: string }[]
): PaymentFieldErrors => {
  const out: PaymentFieldErrors = {}
  for (const issue of issues) {
    const key = issue.path[0]
    if (typeof key === "string" && !(key in out)) {
      out[key as keyof PaymentFieldErrors] = issue.message ?? "invalid"
    }
  }
  return out
}

const readForm = (fd: FormData) => ({
  contract_id: String(fd.get("contract_id") ?? ""),
  rent_charge_id: String(fd.get("rent_charge_id") ?? ""),
  method: String(fd.get("method") ?? "cash"),
  amount_omr: String(fd.get("amount_omr") ?? ""),
  reference: String(fd.get("reference") ?? ""),
  received_at: String(fd.get("received_at") ?? ""),
  notes: String(fd.get("notes") ?? ""),
})

/**
 * received_at is a timestamptz (§7). A date typed for today records at the
 * current instant so receipts issued the same day keep their true order; a past
 * date records at midday UTC, away from the day boundary in Gulf time.
 */
const toReceivedAt = (date: string): string => {
  const today = new Date().toISOString().slice(0, 10)
  return date === today ? new Date().toISOString() : `${date}T12:00:00Z`
}

/** Revalidate every surface a recorded or reversed payment changes. */
const revalidateFor = async (supabase: Supabase, contractId: string) => {
  revalidatePath("/payments")
  revalidatePath(`/contracts/${contractId}`)
  revalidatePath("/contracts")
  const { data } = await supabase
    .from("contracts")
    .select("unit_id")
    .eq("id", contractId)
    .maybeSingle()
  const unitId = (data as { unit_id: string } | null)?.unit_id
  if (unitId) revalidatePath(`/units/${unitId}`)
  revalidatePath("/units")
}

/** Map the record_payment RPC's raised messages to a user-facing outcome. */
const mapRpcError = (message: string): PaymentFormState => {
  if (/exceeds the outstanding/i.test(message)) {
    return { ok: false, message: "overpaid", fieldErrors: { amount_omr: "overpaid" } }
  }
  if (/is not available|not permitted/i.test(message)) {
    return { ok: false, message: "notEligible" }
  }
  return { ok: false, message: "server" }
}

/**
 * Record a payment (§8.5). Staff may record (§2). The engine RPC does the money
 * work atomically; the contract balance and the audit log follow by trigger.
 */
export async function recordPaymentAction(
  _prev: PaymentFormState,
  formData: FormData
): Promise<PaymentFormState> {
  await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const parsed = paymentSchema.safeParse(readForm(formData))
  if (!parsed.success) {
    return { ok: false, message: "invalid", fieldErrors: flatten(parsed.error.issues) }
  }

  const amountBaisa = omrToBaisa(parsed.data.amount_omr)
  if (amountBaisa == null || amountBaisa <= 0) {
    return { ok: false, message: "invalid", fieldErrors: { amount_omr: "invalid" } }
  }

  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("record_payment", {
    p_contract_id: parsed.data.contract_id,
    p_amount_baisa: amountBaisa,
    p_method: parsed.data.method,
    p_rent_charge_id: parsed.data.rent_charge_id ?? null,
    p_reference: parsed.data.reference ?? null,
    p_received_at: toReceivedAt(parsed.data.received_at),
    p_notes: parsed.data.notes ?? null,
  })

  if (error) {
    console.error("[payments:record]", error.message)
    return mapRpcError(error.message)
  }

  const row = (Array.isArray(data) ? data[0] : data) as
    | { payment_id?: string; receipt_number?: string }
    | null
  await revalidateFor(supabase, parsed.data.contract_id)
  return { ok: true, id: row?.payment_id, receiptNumber: row?.receipt_number }
}

/**
 * Void a recorded payment (§8.16 undo-toast, manager+). Soft-delete and the
 * un-application of the payment's allocations from EVERY charge it settled are
 * one atomic transaction in public.reverse_payment (migration 0014), so a
 * payment spread across several charges is reversed in full, not just its first
 * charge. The row is never removed (§7, §14 rule 7); the contract balance and
 * audit log follow by trigger. We fetch only contract_id, to revalidate the
 * surfaces the reversal touches.
 */
export async function voidPayment(id: string): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("payments")
    .select("contract_id, deleted_at")
    .eq("id", id)
    .maybeSingle()
  const payment = data as { contract_id: string; deleted_at: string | null } | null
  if (!payment || payment.deleted_at) return { ok: false }

  try {
    await reversePayment(supabase, { paymentId: id })
  } catch (error) {
    console.error("[payments:void]", (error as Error).message)
    return { ok: false }
  }
  await revalidateFor(supabase, payment.contract_id)
  return { ok: true }
}

/**
 * Undo a void (§8.16). public.restore_payment re-applies the exact original
 * allocations across every charge and un-deletes the row atomically; it refuses
 * if a charge the payment settled has since been paid by another payment, so a
 * restore never overpays or silently under-credits.
 */
export async function restoreVoidedPayment(id: string): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  // A manager may SELECT soft-deleted payments (payments_manager_select).
  const { data } = await supabase
    .from("payments")
    .select("contract_id, deleted_at")
    .eq("id", id)
    .maybeSingle()
  const payment = data as { contract_id: string; deleted_at: string | null } | null
  if (!payment || !payment.deleted_at) return { ok: false }

  try {
    await restorePayment(supabase, { paymentId: id })
  } catch (error) {
    console.error("[payments:restore]", (error as Error).message)
    return { ok: false }
  }
  await revalidateFor(supabase, payment.contract_id)
  return { ok: true }
}
