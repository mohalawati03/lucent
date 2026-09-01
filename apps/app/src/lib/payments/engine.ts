import type { createServerSupabase } from "@/lib/supabase/server"

import { recordPaymentSchema, type RecordPaymentArgs } from "./schema"

/**
 * The record-payment engine (§8.5), the money core of step 5. Every function
 * here is a thin, typed wrapper over one atomic, race-safe RPC in migration 0014,
 * called through the CALLER'S OWN session client so RLS, the receipt-number
 * trigger, the received_by / deleted_by attribution triggers, the payments audit
 * trigger and the trigger-maintained contract balance all apply exactly as 0006
 * / 0004 wrote them. The service role is never used, and no money arithmetic
 * lives here — the RPC owns it (insert the payment, let the trigger assign the
 * receipt number, apply the amount to the rent charge(s) oldest-first, record the
 * split, reject an overpayment) so it is one transaction that cannot half-happen.
 *
 * The caller passes its Supabase server client (bound to the request session) and
 * is responsible for the auth / org / read-only checks and for turning OMR into
 * integer baisa (§7) before calling in. On failure these throw with the Postgres
 * message, which the calling action maps to a user-facing outcome.
 */

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>

/**
 * Record a payment and apply it to the charge(s) it settles. Returns the new
 * payment id and its trigger-assigned receipt number (§8.5, §14 rule 10), which
 * the office prints and the toast names. receipt_number and received_by are NEVER
 * supplied — the database assigns both.
 */
export const recordPayment = async (
  supabase: Supabase,
  args: RecordPaymentArgs
): Promise<{ id: string; receiptNumber: string }> => {
  const input = recordPaymentSchema.parse(args)

  const { data, error } = await supabase.rpc("record_payment", {
    p_contract_id: input.contractId,
    p_amount_baisa: input.amountBaisa,
    p_method: input.method,
    p_rent_charge_id: input.rentChargeId ?? null,
    p_reference: input.reference ?? null,
    p_cheque_id: input.chequeId ?? null,
    p_received_at: input.receivedAt ?? null,
    p_notes: input.notes ?? null,
  })
  if (error) throw new Error(error.message)

  const row = (Array.isArray(data) ? data[0] : data) as
    | { payment_id?: string; receipt_number?: string }
    | null
  if (!row?.payment_id || !row.receipt_number) {
    throw new Error("record_payment returned no row")
  }
  return { id: row.payment_id, receiptNumber: row.receipt_number }
}

/**
 * Reverse (void) a recorded payment (§8.16 undo, manager+). The RPC un-applies
 * the payment's allocations from the charge(s), soft-deletes the row and its
 * allocations, and lets the contract balance and audit log follow by trigger.
 * Never a hard delete: a payment is financial history (§7, §14 rule 7).
 */
export const reversePayment = async (
  supabase: Supabase,
  args: { paymentId: string; userId?: string }
): Promise<{ ok: boolean }> => {
  const { error } = await supabase.rpc("reverse_payment", { p_payment_id: args.paymentId })
  if (error) throw new Error(error.message)
  return { ok: true }
}

/**
 * Restore a reversed payment (§8.16, the undo of the undo). The RPC re-applies
 * the exact original allocations and un-deletes the row; it refuses if a charge
 * the payment settled has since been paid by another payment, so a restore never
 * overpays a charge or silently vanishes.
 */
export const restorePayment = async (
  supabase: Supabase,
  args: { paymentId: string; userId?: string }
): Promise<{ ok: boolean }> => {
  const { error } = await supabase.rpc("restore_payment", { p_payment_id: args.paymentId })
  if (error) throw new Error(error.message)
  return { ok: true }
}
