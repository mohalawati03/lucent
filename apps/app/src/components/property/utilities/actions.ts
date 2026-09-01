"use server"

import { revalidatePath } from "next/cache"

import { getOrgContext } from "@/lib/org"
import { requireProductRole } from "@/lib/auth"
import { omrToBaisa } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"

import { utilityBillSchema, type UtilityBillFieldErrors, type UtilityBillFormState } from "./schema"

const flatten = (
  issues: readonly { path: PropertyKey[] }[]
): UtilityBillFieldErrors => {
  const out: UtilityBillFieldErrors = {}
  for (const issue of issues) {
    const key = issue.path[0]
    if (typeof key === "string" && !(key in out)) {
      out[key as keyof UtilityBillFieldErrors] = "invalid"
    }
  }
  return out
}

const readForm = (formData: FormData) => ({
  unit_id: String(formData.get("unit_id") ?? ""),
  type: String(formData.get("type") ?? "electricity"),
  period_start: String(formData.get("period_start") ?? ""),
  period_end: String(formData.get("period_end") ?? ""),
  previous_reading: String(formData.get("previous_reading") ?? ""),
  current_reading: String(formData.get("current_reading") ?? ""),
  amount_omr: String(formData.get("amount_omr") ?? ""),
  tax_omr: String(formData.get("tax_omr") ?? ""),
  due_date: String(formData.get("due_date") ?? ""),
  status: String(formData.get("status") ?? "unpaid"),
  responsible: String(formData.get("responsible") ?? "tenant"),
  bill_number: String(formData.get("bill_number") ?? ""),
  notes: String(formData.get("notes") ?? ""),
})

/**
 * The stored row from the parsed form. Money is baisa here, never the typed
 * string (§7). paid_at is kept honest with status by the callers: a bill marked
 * paid carries the moment it was settled, a bill that is not paid carries none.
 */
const toRow = (
  input: ReturnType<typeof utilityBillSchema.parse>,
  amountBaisa: number,
  taxBaisa: number
) => ({
  unit_id: input.unit_id,
  type: input.type,
  period_start: input.period_start,
  period_end: input.period_end,
  previous_reading: input.previous_reading,
  current_reading: input.current_reading,
  amount_baisa: amountBaisa,
  tax_baisa: taxBaisa,
  due_date: input.due_date,
  status: input.status,
  responsible: input.responsible,
  bill_number: input.bill_number,
  notes: input.notes,
})

const revalidateFor = (unitId: string) => {
  revalidatePath("/utilities")
  revalidatePath(`/units/${unitId}`)
}

export async function createUtilityBill(
  _prev: UtilityBillFormState,
  formData: FormData
): Promise<UtilityBillFormState> {
  const user = await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const parsed = utilityBillSchema.safeParse(readForm(formData))
  if (!parsed.success) {
    return { ok: false, message: "invalid", fieldErrors: flatten(parsed.error.issues) }
  }

  const amountBaisa = omrToBaisa(parsed.data.amount_omr)
  if (amountBaisa == null) {
    return { ok: false, message: "invalid", fieldErrors: { amount_omr: "invalid" } }
  }
  const taxBaisa = omrToBaisa(parsed.data.tax_omr) ?? 0

  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("utility_bills")
    .insert({
      org_id: user.orgId,
      ...toRow(parsed.data, amountBaisa, taxBaisa),
      paid_at: parsed.data.status === "paid" ? new Date().toISOString() : null,
    })
    .select("id")
    .single()

  if (error || !data) {
    console.error("[utility-bills:create]", error?.message)
    return { ok: false, message: "server" }
  }

  revalidateFor(parsed.data.unit_id)
  return { ok: true, id: data.id as string }
}

export async function updateUtilityBill(
  id: string,
  _prev: UtilityBillFormState,
  formData: FormData
): Promise<UtilityBillFormState> {
  await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const parsed = utilityBillSchema.safeParse(readForm(formData))
  if (!parsed.success) {
    return { ok: false, message: "invalid", fieldErrors: flatten(parsed.error.issues) }
  }

  const amountBaisa = omrToBaisa(parsed.data.amount_omr)
  if (amountBaisa == null) {
    return { ok: false, message: "invalid", fieldErrors: { amount_omr: "invalid" } }
  }
  const taxBaisa = omrToBaisa(parsed.data.tax_omr) ?? 0

  const supabase = await createServerSupabase()
  // The paid moment survives an edit that leaves the bill paid, and is stamped
  // fresh only when this edit is the one that settles it.
  const { data: current } = await supabase
    .from("utility_bills")
    .select("status, paid_at")
    .eq("id", id)
    .maybeSingle()

  const wasPaidAt = (current?.paid_at as string | null) ?? null
  const paidAt =
    parsed.data.status === "paid" ? wasPaidAt ?? new Date().toISOString() : null

  const { error } = await supabase
    .from("utility_bills")
    .update({ ...toRow(parsed.data, amountBaisa, taxBaisa), paid_at: paidAt })
    .eq("id", id)
    .is("deleted_at", null)

  if (error) {
    console.error("[utility-bills:update]", error.message)
    return { ok: false, message: "server" }
  }

  revalidateFor(parsed.data.unit_id)
  return { ok: true, id }
}

/**
 * Mark a bill paid or unpaid without opening the form (§8.7). Data entry, so
 * staff and up. Setting paid stamps the moment; clearing it drops the stamp so
 * paid_at never lingers on an unpaid bill.
 */
export async function setUtilityBillPaid(
  id: string,
  paid: boolean
): Promise<{ ok: boolean }> {
  await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("utility_bills")
    .update({
      status: paid ? "paid" : "unpaid",
      paid_at: paid ? new Date().toISOString() : null,
    })
    .eq("id", id)
    .is("deleted_at", null)
    .select("unit_id")
    .maybeSingle()

  if (error) {
    console.error("[utility-bills:set-paid]", error.message)
    return { ok: false }
  }

  if (data?.unit_id) revalidateFor(data.unit_id as string)
  return { ok: true }
}

/**
 * Soft delete behind the Undo toast (§8.16, §7), paired with restore. Manager
 * and up: the staff update policy pins deleted_at null on both sides, so only a
 * manager can move a bill into or out of the deleted state (0006).
 */
export async function softDeleteUtilityBill(id: string): Promise<{ ok: boolean }> {
  const user = await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("utility_bills")
    .update({ deleted_at: new Date().toISOString(), deleted_by: user.id })
    .eq("id", id)
    .select("unit_id")
    .maybeSingle()

  if (error) {
    console.error("[utility-bills:delete]", error.message)
    return { ok: false }
  }

  if (data?.unit_id) revalidateFor(data.unit_id as string)
  return { ok: true }
}

export async function restoreUtilityBill(id: string): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("utility_bills")
    .update({ deleted_at: null, deleted_by: null })
    .eq("id", id)
    .select("unit_id")
    .maybeSingle()

  if (error) {
    console.error("[utility-bills:restore]", error.message)
    return { ok: false }
  }

  if (data?.unit_id) revalidateFor(data.unit_id as string)
  return { ok: true }
}
