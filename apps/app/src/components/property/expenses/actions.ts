"use server"

import { randomUUID } from "crypto"
import { revalidatePath } from "next/cache"

import { getOrgContext } from "@/lib/org"
import { createAdminClient } from "@/lib/supabase/admin"
import { requireProductRole } from "@/lib/auth"
import { omrToBaisa } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"
import {
  documentFileUrl,
  expenseInvoiceKey,
  prepareInvoice,
  putDocument,
  removeDocuments,
} from "@/lib/storage/documents"

import { expenseSchema, type ExpenseFieldErrors } from "./schema"

/**
 * Expenses are manager+ everywhere (0006, §2): recording one is not staff data
 * entry, because it charges a landlord's money and feeds the owner statement
 * (§8.6). Money is converted to baisa here, on the server (§7). The invoice is
 * attached through the documents table (entity_type='expense', category='invoice')
 * and the private documents bucket (0022), signed on read (§15) — never a public
 * URL. The audit trigger on expenses fires automatically (0006), so nothing here
 * writes the audit row.
 */

export type ExpenseFormState = {
  ok: boolean
  id?: string
  message?: "invalid" | "readOnly" | "server"
  fieldErrors?: ExpenseFieldErrors
}

/** The refine codes the form has its own words for; everything else is "invalid". */
const OWN_CODES = new Set(["untilBeforeStart"])

const flatten = (
  issues: readonly { path: PropertyKey[]; message?: string }[]
): ExpenseFieldErrors => {
  const out: ExpenseFieldErrors = {}
  for (const issue of issues) {
    const key = issue.path[0]
    if (typeof key === "string" && !(key in out)) {
      out[key as keyof ExpenseFieldErrors] =
        issue.message && OWN_CODES.has(issue.message) ? issue.message : "invalid"
    }
  }
  return out
}

const readForm = (formData: FormData) => ({
  building_id: String(formData.get("building_id") ?? ""),
  unit_id: String(formData.get("unit_id") ?? ""),
  category: String(formData.get("category") ?? "other"),
  amount_omr: String(formData.get("amount_omr") ?? ""),
  tax_omr: String(formData.get("tax_omr") ?? ""),
  expense_date: String(formData.get("expense_date") ?? ""),
  vendor: String(formData.get("vendor") ?? ""),
  invoice_number: String(formData.get("invoice_number") ?? ""),
  billable_to_owner: String(formData.get("billable_to_owner") ?? ""),
  recurrence: String(formData.get("recurrence") ?? "none"),
  recurs_until: String(formData.get("recurs_until") ?? ""),
  notes: String(formData.get("notes") ?? ""),
})

/**
 * Attach an invoice file to an already-created expense: sniff and size-cap it,
 * upload under the org prefix in the caller's session, then record the metadata
 * row. A failure here does not undo the expense — the charge is recorded, which
 * is the point (§8.6) — it just leaves it without the scan and logs, mirroring
 * the tenant maintenance-photo path. Returns true when a file was attached.
 */
const attachInvoice = async (
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  file: File,
  orgId: string,
  expenseId: string,
  uploadedBy: string
): Promise<boolean> => {
  const prepared = prepareInvoice(Buffer.from(await file.arrayBuffer()))
  if (!prepared) return false

  const key = expenseInvoiceKey(orgId, expenseId, randomUUID(), prepared.ext)
  const put = await putDocument(supabase, key, prepared.body, prepared.mime)
  if (!put.ok) {
    console.error("[expenses:invoice:upload]", put.error)
    return false
  }

  const { error } = await supabase.from("documents").insert({
    org_id: orgId,
    entity_type: "expense",
    entity_id: expenseId,
    file_url: documentFileUrl(key),
    file_name: file.name.slice(0, 200) || `invoice.${prepared.ext}`,
    file_size: prepared.body.length,
    mime_type: prepared.mime,
    category: "invoice",
    uploaded_by: uploadedBy,
  })
  if (error) {
    console.error("[expenses:invoice:metadata]", error.message)
    await removeDocuments(supabase, [key])
    return false
  }
  return true
}

const toRow = (
  input: ReturnType<typeof expenseSchema.parse>,
  amountBaisa: number,
  taxBaisa: number
) => ({
  building_id: input.building_id,
  unit_id: input.unit_id,
  category: input.category,
  amount_baisa: amountBaisa,
  tax_baisa: taxBaisa,
  expense_date: input.expense_date,
  vendor: input.vendor,
  invoice_number: input.invoice_number,
  billable_to_owner: input.billable_to_owner,
  recurrence: input.recurrence,
  recurs_until: input.recurrence === "none" ? null : (input.recurs_until ?? null),
  notes: input.notes,
})

/**
 * Write any occurrence of a recurring expense that has already come due, for
 * this office only, straight after a save — so a template dated in the past
 * shows its repeats now rather than after tonight's job. The generator is a
 * service-role function (0056); a failure here is logged and left to the
 * nightly run, which catches up on its own.
 */
const catchUpRecurring = async (orgId: string) => {
  try {
    const admin = createAdminClient()
    const { error } = await admin.rpc("generate_recurring_expenses", { p_org_id: orgId })
    if (error) console.error("[expenses:recurring]", error.message)
  } catch (cause) {
    console.error("[expenses:recurring]", (cause as Error).message)
  }
}

/** Validate money and parse the form once, shared by create and update. */
const parseExpense = (formData: FormData) => {
  const parsed = expenseSchema.safeParse(readForm(formData))
  if (!parsed.success) {
    return { error: { ok: false as const, message: "invalid" as const, fieldErrors: flatten(parsed.error.issues) } }
  }
  const amountBaisa = omrToBaisa(parsed.data.amount_omr)
  if (amountBaisa == null) {
    return { error: { ok: false as const, message: "invalid" as const, fieldErrors: { amount_omr: "invalid" } } }
  }
  const taxBaisa = omrToBaisa(parsed.data.tax_omr) ?? 0
  return { data: parsed.data, amountBaisa, taxBaisa }
}

export async function createExpense(
  _prev: ExpenseFormState,
  formData: FormData
): Promise<ExpenseFormState> {
  const user = await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const result = parseExpense(formData)
  if (result.error) return result.error
  const { data, amountBaisa, taxBaisa } = result

  const supabase = await createServerSupabase()
  const { data: inserted, error } = await supabase
    .from("expenses")
    .insert({ org_id: user.orgId, ...toRow(data, amountBaisa, taxBaisa) })
    .select("id")
    .single()

  if (error || !inserted) {
    console.error("[expenses:create]", error?.message)
    return { ok: false, message: "server" }
  }
  const id = inserted.id as string

  const file = formData.get("invoice")
  if (file instanceof File && file.size > 0) {
    await attachInvoice(supabase, file, user.orgId, id, user.id)
  }
  if (data.recurrence !== "none") await catchUpRecurring(user.orgId)

  revalidatePath("/expenses")
  revalidatePath(`/buildings/${data.building_id}`)
  if (data.unit_id) revalidatePath(`/units/${data.unit_id}`)
  return { ok: true, id }
}

export async function updateExpense(
  id: string,
  _prev: ExpenseFormState,
  formData: FormData
): Promise<ExpenseFormState> {
  const user = await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const result = parseExpense(formData)
  if (result.error) return result.error
  const { data, amountBaisa, taxBaisa } = result

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("expenses")
    .update(toRow(data, amountBaisa, taxBaisa))
    .eq("id", id)
    .is("deleted_at", null)

  if (error) {
    console.error("[expenses:update]", error.message)
    return { ok: false, message: "server" }
  }

  // A newly chosen invoice replaces the old: soft-delete the prior invoice rows
  // for this expense, then attach the new one. Leaving the file field empty keeps
  // whatever is already attached.
  const file = formData.get("invoice")
  if (file instanceof File && file.size > 0) {
    await supabase
      .from("documents")
      .update({ deleted_at: new Date().toISOString(), deleted_by: user.id })
      .eq("entity_type", "expense")
      .eq("entity_id", id)
      .eq("category", "invoice")
      .is("deleted_at", null)
    await attachInvoice(supabase, file, user.orgId, id, user.id)
  }
  if (data.recurrence !== "none") await catchUpRecurring(user.orgId)

  revalidatePath("/expenses")
  revalidatePath(`/expenses/${id}`)
  revalidatePath(`/buildings/${data.building_id}`)
  if (data.unit_id) revalidatePath(`/units/${data.unit_id}`)
  return { ok: true, id }
}

/** Soft delete, manager+ (§7, §2), paired with restore for the Undo toast. */
export async function softDeleteExpense(id: string): Promise<{ ok: boolean }> {
  const user = await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("expenses")
    .update({ deleted_at: new Date().toISOString(), deleted_by: user.id })
    .eq("id", id)

  if (error) {
    console.error("[expenses:delete]", error.message)
    return { ok: false }
  }

  revalidatePath("/expenses")
  return { ok: true }
}

export async function restoreExpense(id: string): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("expenses")
    .update({ deleted_at: null, deleted_by: null })
    .eq("id", id)

  if (error) {
    console.error("[expenses:restore]", error.message)
    return { ok: false }
  }

  revalidatePath("/expenses")
  return { ok: true }
}
