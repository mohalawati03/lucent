import type { SupabaseClient } from "@supabase/supabase-js"

/**
 * The tenant bank-transfer submission seam (§8.5.1, step 8). Lucent never moves
 * money: a "bank transfer" shows the tenant a CONFIGURABLE PAYEE's bank details and
 * takes a receipt image as proof. The resulting row is a PENDING submission
 * (public.payment_submissions, 0020) that is NOT applied to the ledger until the
 * office CONFIRMS it, at which point public.confirm_payment_submission reuses the
 * step-5 record_payment path in one transaction. This module is the small shared
 * surface the tenant action, the office queue and the payee UI read through.
 */

/** The resolved payee for a contract, as returned by public.portal_payee_for_contract. */
export type ResolvedPayee = {
  payeeKind: "org" | "owner"
  payeeOwnerId: string | null
  bankName: string | null
  accountName: string | null
  accountNumber: string | null
  iban: string | null
}

type PayeeRow = {
  payee_kind: "org" | "owner"
  payee_owner_id: string | null
  bank_name: string | null
  account_name: string | null
  account_number: string | null
  iban: string | null
}

/** True when the payee has at least an account number or IBAN to pay into. */
export const payeeIsPayable = (payee: ResolvedPayee | null): boolean =>
  Boolean(payee && (payee.accountNumber || payee.iban))

/**
 * Resolve the payee a tenant should transfer to for one of their own contracts.
 * Runs the definer RPC under the caller's session, so the RPC's own gate (the
 * contract must be one of the tenant's) is the boundary; the owner's bank details
 * never reach the tenant except as the display fields this returns. Null on any
 * error or when the contract is not the caller's.
 */
export const resolvePayeeForContract = async (
  supabase: SupabaseClient,
  contractId: string
): Promise<ResolvedPayee | null> => {
  const { data, error } = await supabase.rpc("portal_payee_for_contract", {
    p_contract_id: contractId,
  })
  if (error) {
    console.error("[submissions:payee]", error.message)
    return null
  }
  const row = (Array.isArray(data) ? data[0] : data) as PayeeRow | undefined
  if (!row) return null
  return {
    payeeKind: row.payee_kind,
    payeeOwnerId: row.payee_owner_id,
    bankName: row.bank_name,
    accountName: row.account_name,
    accountNumber: row.account_number,
    iban: row.iban,
  }
}

/** The tenant-facing status of one submission. */
export type SubmissionStatus = "pending" | "confirmed" | "rejected"
