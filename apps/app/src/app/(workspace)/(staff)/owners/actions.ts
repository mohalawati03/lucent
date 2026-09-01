"use server"

import { revalidatePath } from "next/cache"

import {
  OWNER_SENSITIVE_FIELDS,
  ownerFormSchema,
  type OwnerFieldErrors,
  type OwnerFormState,
  type OwnerFormValues,
} from "@/components/property/owners/schema"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

const SENSITIVE = new Set<string>(OWNER_SENSITIVE_FIELDS)

/** Empty text becomes NULL; a stored NULL reads cleaner than an empty string. */
const nullable = (value: string): string | null => {
  const trimmed = value.trim()
  return trimmed === "" ? null : trimmed
}

/**
 * Create or update one owner. Staff may do both (§2 data entry), and the insert
 * grant in 0006 lets them write civil_id/bank_account/iban even though the
 * manager-gated view is the only way to read them back, recording an ID at
 * intake is data entry, reading it is not.
 *
 * The org is taken from the session, never the client (§15); RLS scopes the
 * insert to it a second time.
 */
export async function saveOwner(
  _prev: OwnerFormState,
  formData: FormData
): Promise<OwnerFormState> {
  const user = await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, formError: "server" }

  const id = (formData.get("id") as string | null)?.trim() || null
  const parsed = ownerFormSchema.safeParse(Object.fromEntries(formData))

  if (!parsed.success) {
    const fieldErrors: OwnerFieldErrors = {}
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as keyof OwnerFormValues
      if (key && !fieldErrors[key]) fieldErrors[key] = issue.message
    }
    return { ok: false, fieldErrors }
  }

  const values = parsed.data
  // A manager reads the sensitive columns back, so a blank field from them is a
  // deliberate clear. Staff never see them, so a blank field is "leave as is",
  // otherwise saving a name would silently wipe the civil ID they cannot see.
  const canClearSensitive = hasProductRole(user, "property", "manager")

  const base: Record<string, unknown> = {
    name_en: values.name_en,
    name_ar: nullable(values.name_ar),
    phone: nullable(values.phone),
    email: nullable(values.email),
    cr_number: nullable(values.cr_number),
    nationality: nullable(values.nationality),
    bank_name: nullable(values.bank_name),
    management_fee_percent: values.management_fee_percent,
    notes: nullable(values.notes),
  }

  const supabase = await createServerSupabase()

  if (id) {
    const payload = { ...base }
    for (const field of SENSITIVE) {
      const raw = (values[field as keyof OwnerFormValues] as string) ?? ""
      if (raw.trim() !== "" || canClearSensitive) payload[field] = nullable(raw)
    }
    const { error } = await supabase.from("owners").update(payload).eq("id", id)
    if (error) {
      console.error("[owners:update]", error.message)
      return { ok: false, formError: "server" }
    }
    revalidatePath("/owners")
    revalidatePath(`/owners/${id}`)
    return { ok: true, savedId: id }
  }

  const payload: Record<string, unknown> = { ...base, org_id: user.orgId }
  for (const field of SENSITIVE) {
    payload[field] = nullable((values[field as keyof OwnerFormValues] as string) ?? "")
  }
  const { data, error } = await supabase
    .from("owners")
    .insert(payload)
    .select("id")
    .single()
  if (error || !data) {
    console.error("[owners:insert]", error?.message)
    return { ok: false, formError: "server" }
  }
  revalidatePath("/owners")
  return { ok: true, savedId: data.id }
}

/**
 * Soft-delete (§7): the row is never removed, only marked. Manager+ only, the
 * owners_manager_update policy is the one path allowed to set deleted_at, and
 * staff have no delete affordance in the UI to match. deleted_by is stamped from
 * the session by trigger, so it is not set here.
 */
export async function deleteOwner(id: string): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("owners")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id)
  if (error) {
    console.error("[owners:delete]", error.message)
    return { ok: false }
  }
  revalidatePath("/owners")
  return { ok: true }
}

/** The Undo half of the delete toast (§8.16): clear deleted_at, restoring the row. */
export async function restoreOwner(id: string): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("owners")
    .update({ deleted_at: null })
    .eq("id", id)
  if (error) {
    console.error("[owners:restore]", error.message)
    return { ok: false }
  }
  revalidatePath("/owners")
  return { ok: true }
}
