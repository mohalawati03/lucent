"use server"

import { revalidatePath } from "next/cache"

import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The office side of the bank-transfer flow (§8.5.1): confirm or reject a tenant's
 * pending submission. Confirming APPLIES the money through the SAME step-5 path —
 * public.confirm_payment_submission (0020) calls record_payment in one transaction,
 * so the receipt number, the oldest-first allocation, the overpayment rejection and
 * the payments/contract audit triggers all fire exactly as a hand-recorded payment,
 * and the submission is stamped confirmed and pointed at the payment it produced.
 * A submission can never be double-confirmed (the RPC locks it and re-checks
 * 'pending' under the lock). Rejecting records a reason and moves no money.
 *
 * Staff is the floor (§2), matching record_payment: a self-managing landlord is an
 * org owner and confirms here through the workspace, which is exactly why the
 * landlord portal stays read-only (step 9). The read-only write lock is restated by
 * the RPC and checked here for a clean message.
 */

export type ConfirmResult =
  | { ok: true; receiptNumber?: string }
  | { ok: false; message: "readOnly" | "notEligible" | "overpaid" | "server" }

const mapError = (message: string): ConfirmResult => {
  if (/exceeds the outstanding/i.test(message)) return { ok: false, message: "overpaid" }
  if (/not available|not permitted/i.test(message)) return { ok: false, message: "notEligible" }
  return { ok: false, message: "server" }
}

export async function confirmSubmission(id: string): Promise<ConfirmResult> {
  await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("confirm_payment_submission", {
    p_submission_id: id,
  })
  if (error) {
    console.error("[confirm-submission]", error.message)
    return mapError(error.message)
  }

  const row = (Array.isArray(data) ? data[0] : data) as
    | { payment_id?: string; receipt_number?: string }
    | null
  revalidatePath("/payments/confirm")
  revalidatePath("/payments")
  return { ok: true, receiptNumber: row?.receipt_number }
}

export async function rejectSubmission(
  id: string,
  reason: string
): Promise<{ ok: boolean }> {
  await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("reject_payment_submission", {
    p_submission_id: id,
    p_reason: reason.trim().slice(0, 500),
  })
  if (error) {
    console.error("[reject-submission]", error.message)
    return { ok: false }
  }
  revalidatePath("/payments/confirm")
  return { ok: true }
}
