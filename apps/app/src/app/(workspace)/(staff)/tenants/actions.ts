"use server"

import { revalidatePath } from "next/cache"

import {
  TENANT_SENSITIVE_FIELDS,
  tenantFormSchema,
  type TenantFieldErrors,
  type TenantFormState,
  type TenantFormValues,
} from "@/components/property/tenants/schema"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

const SENSITIVE = new Set<string>(TENANT_SENSITIVE_FIELDS)

const nullable = (value: string): string | null => {
  const trimmed = value.trim()
  return trimmed === "" ? null : trimmed
}

/**
 * Create or update one tenant. Staff may do both; the insert grant lets them
 * record civil_id/passport_number at intake even though only the manager-gated
 * view reads them back (§15).
 */
export async function saveTenant(
  _prev: TenantFormState,
  formData: FormData
): Promise<TenantFormState> {
  const user = await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, formError: "server" }

  const id = (formData.get("id") as string | null)?.trim() || null
  const parsed = tenantFormSchema.safeParse(Object.fromEntries(formData))

  if (!parsed.success) {
    const fieldErrors: TenantFieldErrors = {}
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as keyof TenantFormValues
      if (key && !fieldErrors[key]) fieldErrors[key] = issue.message
    }
    return { ok: false, fieldErrors }
  }

  const values = parsed.data
  // A manager reads the sensitive columns back, so a blank is a deliberate
  // clear; staff never see them, so a blank means "leave as is".
  const canClearSensitive = hasProductRole(user, "property", "manager")

  const base: Record<string, unknown> = {
    name_en: values.name_en,
    name_ar: nullable(values.name_ar),
    phone: nullable(values.phone),
    email: nullable(values.email),
    nationality: nullable(values.nationality),
    employer: nullable(values.employer),
    employer_phone: nullable(values.employer_phone),
    emergency_contact_name: nullable(values.emergency_contact_name),
    emergency_contact_phone: nullable(values.emergency_contact_phone),
    cr_number: nullable(values.cr_number),
    cr_expiry_date: nullable(values.cr_expiry_date),
    notes: nullable(values.notes),
  }

  const supabase = await createServerSupabase()

  if (id) {
    const payload = { ...base }
    for (const field of SENSITIVE) {
      const raw = (values[field as keyof TenantFormValues] as string) ?? ""
      if (raw.trim() !== "" || canClearSensitive) payload[field] = nullable(raw)
    }
    const { error } = await supabase.from("tenants").update(payload).eq("id", id)
    if (error) {
      console.error("[tenants:update]", error.message)
      return { ok: false, formError: "server" }
    }
    revalidatePath("/tenants")
    revalidatePath(`/tenants/${id}`)
    return { ok: true, savedId: id }
  }

  const payload: Record<string, unknown> = { ...base, org_id: user.orgId }
  for (const field of SENSITIVE) {
    payload[field] = nullable((values[field as keyof TenantFormValues] as string) ?? "")
  }
  const { data, error } = await supabase
    .from("tenants")
    .insert(payload)
    .select("id")
    .single()
  if (error || !data) {
    console.error("[tenants:insert]", error?.message)
    return { ok: false, formError: "server" }
  }
  revalidatePath("/tenants")
  return { ok: true, savedId: data.id }
}

/** Soft-delete (§7), manager+ only; deleted_by is stamped from the session. */
export async function deleteTenant(id: string): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("tenants")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id)
  if (error) {
    console.error("[tenants:delete]", error.message)
    return { ok: false }
  }
  revalidatePath("/tenants")
  return { ok: true }
}

/** The Undo half of the delete toast (§8.16). */
export async function restoreTenant(id: string): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("tenants")
    .update({ deleted_at: null })
    .eq("id", id)
  if (error) {
    console.error("[tenants:restore]", error.message)
    return { ok: false }
  }
  revalidatePath("/tenants")
  return { ok: true }
}
