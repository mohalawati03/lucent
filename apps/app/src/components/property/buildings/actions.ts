"use server"

import { revalidatePath } from "next/cache"

import { getOrgContext } from "@/lib/org"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { createServerSupabase } from "@/lib/supabase/server"

import { buildingSchema, type BuildingFieldErrors } from "./schema"

/**
 * The result an office building form waits on. `message` is a code the client
 * turns into a translated line (§5), the action never returns UI text.
 * fieldErrors are keyed by the schema field and carry a code the field maps to
 * its own inline message.
 */
export type BuildingFormState = {
  ok: boolean
  id?: string
  message?: "invalid" | "readOnly" | "server"
  fieldErrors?: BuildingFieldErrors
}

const flatten = (
  issues: readonly { path: PropertyKey[] }[]
): BuildingFieldErrors => {
  const out: BuildingFieldErrors = {}
  for (const issue of issues) {
    const key = issue.path[0]
    // The field only needs to know it is wrong; the message is the same
    // "check this" line whatever the Zod rule was, so it stays one key.
    if (typeof key === "string" && !(key in out)) {
      out[key as keyof BuildingFieldErrors] = "invalid"
    }
  }
  return out
}

const readForm = (formData: FormData) => ({
  name_en: String(formData.get("name_en") ?? ""),
  name_ar: String(formData.get("name_ar") ?? ""),
  address_en: String(formData.get("address_en") ?? ""),
  address_ar: String(formData.get("address_ar") ?? ""),
  area: String(formData.get("area") ?? ""),
  governorate: String(formData.get("governorate") ?? ""),
  municipality_number: String(formData.get("municipality_number") ?? ""),
  plot_number: String(formData.get("plot_number") ?? ""),
  year_built: String(formData.get("year_built") ?? ""),
  latitude: String(formData.get("latitude") ?? ""),
  longitude: String(formData.get("longitude") ?? ""),
  notes: String(formData.get("notes") ?? ""),
})

/**
 * §15: data entry is staff-and-up, and the organisation is derived from the
 * session, a client-supplied org_id is never trusted. A read-only subscription
 * (§11) refuses every write, so the guard is here and not only in the UI.
 */
export async function createBuilding(
  _prev: BuildingFormState,
  formData: FormData
): Promise<BuildingFormState> {
  const [user, org] = [await requireProductRole("property", "staff"), await getOrgContext()]
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const parsed = buildingSchema.safeParse(readForm(formData))
  if (!parsed.success) {
    return { ok: false, message: "invalid", fieldErrors: flatten(parsed.error.issues) }
  }

  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("buildings")
    .insert({ org_id: user.orgId, ...parsed.data })
    .select("id")
    .single()

  if (error || !data) {
    console.error("[buildings:create]", error?.message)
    return { ok: false, message: "server" }
  }

  revalidatePath("/buildings")
  return { ok: true, id: data.id as string }
}

export async function updateBuilding(
  id: string,
  _prev: BuildingFormState,
  formData: FormData
): Promise<BuildingFormState> {
  await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const parsed = buildingSchema.safeParse(readForm(formData))
  if (!parsed.success) {
    return { ok: false, message: "invalid", fieldErrors: flatten(parsed.error.issues) }
  }

  const supabase = await createServerSupabase()
  // RLS scopes the row to the caller's org; no org_id filter to forget here.
  const { error } = await supabase
    .from("buildings")
    .update(parsed.data)
    .eq("id", id)
    .is("deleted_at", null)

  if (error) {
    console.error("[buildings:update]", error.message)
    return { ok: false, message: "server" }
  }

  revalidatePath("/buildings")
  revalidatePath(`/buildings/${id}`)
  return { ok: true, id }
}

/**
 * A soft delete (§7): the row is stamped, never removed, so its units and
 * history survive. Only manager and up may set deleted_at, the manager_update
 * policy in 0006 is what allows it, and staff hold no path to it (§2). Paired
 * with restore behind an Undo toast (§8.16), not an "are you sure" dialog.
 */
export async function softDeleteBuilding(
  id: string
): Promise<{ ok: boolean }> {
  const user = await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("buildings")
    .update({ deleted_at: new Date().toISOString(), deleted_by: user.id })
    .eq("id", id)

  if (error) {
    console.error("[buildings:delete]", error.message)
    return { ok: false }
  }

  revalidatePath("/buildings")
  return { ok: true }
}

/**
 * Turn selling individual units of this building on or off (step: unit sales).
 * Owner/manager only — it decides whether a commercial workflow is even offered
 * — and re-checked here beyond RLS so a staff post is named a refusal. Writes
 * the single boolean buildings.sale_enabled, which is on 0044's buildings client
 * UPDATE grant.
 *
 * DEGRADES PRE-0044: the column ships with 0044, after this code. A write to a
 * column PostgREST does not know yet comes back as PGRST204 (or 42703), which is
 * reported as `unavailable` rather than an error — the toggle simply is not
 * live until the founder applies the migration, and the building edit page hides
 * it in that window anyway.
 */
export async function setBuildingSaleEnabled(
  id: string,
  enabled: boolean
): Promise<{ ok: boolean; error?: "forbidden" | "readOnly" | "unavailable" }> {
  const user = await requireProductRole("property", "staff")
  if (!hasProductRole(user, "property", "manager")) return { ok: false, error: "forbidden" }
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, error: "readOnly" }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("buildings")
    .update({ sale_enabled: enabled })
    .eq("id", id)
    .is("deleted_at", null)

  if (error) {
    if (
      error.code === "42703" ||
      error.code === "PGRST204" ||
      error.code === "PGRST205"
    ) {
      return { ok: false, error: "unavailable" }
    }
    console.error("[buildings:sale-enabled]", error.message)
    return { ok: false }
  }

  revalidatePath(`/buildings/${id}`)
  revalidatePath(`/buildings/${id}/edit`)
  return { ok: true }
}

export async function restoreBuilding(id: string): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("buildings")
    .update({ deleted_at: null, deleted_by: null })
    .eq("id", id)

  if (error) {
    console.error("[buildings:restore]", error.message)
    return { ok: false }
  }

  revalidatePath("/buildings")
  return { ok: true }
}
