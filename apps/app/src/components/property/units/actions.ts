"use server"

import { revalidatePath } from "next/cache"

import { getOrgContext } from "@/lib/org"
import { requireProductRole } from "@/lib/auth"
import { omrToBaisa } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"

import { unitSchema, type UnitFieldErrors } from "./schema"

export type UnitFormState = {
  ok: boolean
  id?: string
  message?: "invalid" | "readOnly" | "server"
  fieldErrors?: UnitFieldErrors
}

const flatten = (
  issues: readonly { path: PropertyKey[] }[]
): UnitFieldErrors => {
  const out: UnitFieldErrors = {}
  for (const issue of issues) {
    const key = issue.path[0]
    if (typeof key === "string" && !(key in out)) {
      out[key as keyof UnitFieldErrors] = "invalid"
    }
  }
  return out
}

const readForm = (formData: FormData) => ({
  building_id: String(formData.get("building_id") ?? ""),
  unit_number: String(formData.get("unit_number") ?? ""),
  floor: String(formData.get("floor") ?? ""),
  type: String(formData.get("type") ?? "apartment"),
  bedrooms: String(formData.get("bedrooms") ?? ""),
  bathrooms: String(formData.get("bathrooms") ?? ""),
  area_sqm: String(formData.get("area_sqm") ?? ""),
  furnished: String(formData.get("furnished") ?? ""),
  status: String(formData.get("status") ?? "vacant"),
  market_rent_omr: String(formData.get("market_rent_omr") ?? ""),
  electricity_account: String(formData.get("electricity_account") ?? ""),
  water_account: String(formData.get("water_account") ?? ""),
  permit_number: String(formData.get("permit_number") ?? ""),
  permit_expiry_date: String(formData.get("permit_expiry_date") ?? ""),
  notes: String(formData.get("notes") ?? ""),
})

/**
 * Money is converted to baisa here, on the server (§7, §14), the form only
 * ever holds an OMR string. vacant_since is kept honest with the status: a unit
 * marked vacant that carries no start date gets today, and a unit that is no
 * longer vacant loses it, so the days-vacant counter on the unit page reads
 * from a date that means what it says.
 */
const toRow = (
  input: ReturnType<typeof unitSchema.parse>,
  marketRentBaisa: number,
  previousStatus?: string,
  previousVacantSince?: string | null
) => {
  const row: Record<string, unknown> = {
    building_id: input.building_id,
    unit_number: input.unit_number,
    floor: input.floor,
    type: input.type,
    bedrooms: input.bedrooms,
    bathrooms: input.bathrooms,
    area_sqm: input.area_sqm,
    furnished: input.furnished,
    status: input.status,
    market_rent_baisa: marketRentBaisa,
    electricity_account: input.electricity_account,
    water_account: input.water_account,
    permit_number: input.permit_number ?? null,
    permit_expiry_date: input.permit_expiry_date ?? null,
    notes: input.notes,
  }

  if (input.status === "vacant") {
    // Keep an existing vacant_since across an edit that leaves it vacant; only
    // stamp one when it becomes vacant or had none.
    const kept = previousStatus === "vacant" ? previousVacantSince ?? null : null
    row.vacant_since = kept ?? new Date().toISOString().slice(0, 10)
  } else {
    row.vacant_since = null
  }

  return row
}

const isDuplicate = (error: { code?: string } | null): boolean =>
  error?.code === "23505"

export async function createUnit(
  _prev: UnitFormState,
  formData: FormData
): Promise<UnitFormState> {
  const user = await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const parsed = unitSchema.safeParse(readForm(formData))
  if (!parsed.success) {
    return { ok: false, message: "invalid", fieldErrors: flatten(parsed.error.issues) }
  }

  const baisa = omrToBaisa(parsed.data.market_rent_omr)
  if (baisa == null) {
    return { ok: false, message: "invalid", fieldErrors: { market_rent_omr: "invalid" } }
  }

  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("units")
    .insert({ org_id: user.orgId, ...toRow(parsed.data, baisa) })
    .select("id")
    .single()

  if (error || !data) {
    if (isDuplicate(error)) {
      return { ok: false, message: "invalid", fieldErrors: { unit_number: "exists" } }
    }
    console.error("[units:create]", error?.message)
    return { ok: false, message: "server" }
  }

  revalidatePath("/units")
  revalidatePath(`/buildings/${parsed.data.building_id}`)
  return { ok: true, id: data.id as string }
}

export async function updateUnit(
  id: string,
  _prev: UnitFormState,
  formData: FormData
): Promise<UnitFormState> {
  await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const parsed = unitSchema.safeParse(readForm(formData))
  if (!parsed.success) {
    return { ok: false, message: "invalid", fieldErrors: flatten(parsed.error.issues) }
  }

  const baisa = omrToBaisa(parsed.data.market_rent_omr)
  if (baisa == null) {
    return { ok: false, message: "invalid", fieldErrors: { market_rent_omr: "invalid" } }
  }

  const supabase = await createServerSupabase()
  const { data: current } = await supabase
    .from("units")
    .select("status, vacant_since")
    .eq("id", id)
    .maybeSingle()

  const row = toRow(
    parsed.data,
    baisa,
    current?.status as string | undefined,
    (current?.vacant_since as string | null) ?? null
  )

  const { error } = await supabase
    .from("units")
    .update(row)
    .eq("id", id)
    .is("deleted_at", null)

  if (error) {
    if (isDuplicate(error)) {
      return { ok: false, message: "invalid", fieldErrors: { unit_number: "exists" } }
    }
    console.error("[units:update]", error.message)
    return { ok: false, message: "server" }
  }

  revalidatePath("/units")
  revalidatePath(`/units/${id}`)
  revalidatePath(`/buildings/${parsed.data.building_id}`)
  return { ok: true, id }
}

/**
 * INLINE RENT EDIT (§7.1) — one field, one statement, no form.
 *
 * It is a NEW action rather than a call into `updateUnit`, and that is the whole
 * point: `updateUnit` takes the complete unit form, so driving it from a list
 * row (which holds six of the unit's columns) would write nulls over the notes,
 * the meter accounts and the furnished flag. Its contract is untouched; nothing
 * that calls it today sees any difference.
 *
 * It grants nothing new: the same `property.staff` role the form requires, the
 * same read-only guard, the same server-side OMR → baisa conversion (§7 — money
 * is never converted in the browser), and RLS underneath all of it. The caller
 * gets the stored baisa back so the row can show exactly what was saved rather
 * than what was typed.
 */
export async function updateUnitRent(
  id: string,
  omr: string
): Promise<{ ok: boolean; baisa?: number; message?: "invalid" | "readOnly" | "server" }> {
  await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const baisa = omrToBaisa(omr)
  if (baisa == null) return { ok: false, message: "invalid" }

  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("units")
    .update({ market_rent_baisa: baisa })
    .eq("id", id)
    .is("deleted_at", null)
    .select("id, building_id")
    .maybeSingle()

  if (error || !data) {
    console.error("[units:rent]", error?.message)
    return { ok: false, message: "server" }
  }

  revalidatePath("/units")
  revalidatePath(`/units/${id}`)
  revalidatePath(`/buildings/${(data as { building_id: string }).building_id}`)
  return { ok: true, baisa }
}

/** Soft delete, manager and up (§7, §2), paired with restore for the Undo toast. */
export async function softDeleteUnit(id: string): Promise<{ ok: boolean }> {
  const user = await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("units")
    .update({ deleted_at: new Date().toISOString(), deleted_by: user.id })
    .eq("id", id)

  if (error) {
    console.error("[units:delete]", error.message)
    return { ok: false }
  }

  revalidatePath("/units")
  return { ok: true }
}

export async function restoreUnit(id: string): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("units")
    .update({ deleted_at: null, deleted_by: null })
    .eq("id", id)

  if (error) {
    console.error("[units:restore]", error.message)
    return { ok: false }
  }

  revalidatePath("/units")
  return { ok: true }
}

/** Why archiving was refused, in the database's own words (0064/0066's hints). */
const ARCHIVE_REFUSALS = [
  "reason_required",
  "ancillary_contract",
  "live_tenancy",
  "scheduled_cheque",
  "scheduled_instalment",
  "scheduled_payment",
  "charge_this_month",
  "published_listing",
  "open_listing",
  "reserved",
  "tenant_portal",
] as const
export type ArchiveRefusal = (typeof ARCHIVE_REFUSALS)[number] | "failed"

/**
 * Archive a unit (0051, re-ruled by 0064): no money moving and no work
 * happening, so it keeps its history and is never billed. A reason is
 * required. The database enforces the rule — no tenancy, no open listing, no
 * scheduled cheque, instalment or rent, no charge this month — and names the
 * one that applies in the error's hint, which is handed back for the dialog.
 */
export async function archiveUnit(
  id: string,
  reason: string
): Promise<{ ok: true } | { ok: false; reason: ArchiveRefusal; count: number }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, reason: "failed", count: 0 }
  const why = String(reason ?? "").trim().slice(0, 500)
  if (!why) return { ok: false, reason: "reason_required", count: 0 }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("archive_unit", { p_unit_id: id, p_reason: why })
  if (error) {
    const hint = error.hint as ArchiveRefusal | undefined
    if (hint && (ARCHIVE_REFUSALS as readonly string[]).includes(hint)) {
      // the database counts what it found (6 cheques, 4 instalments…)
      return { ok: false, reason: hint, count: Number(error.details) || 0 }
    }
    console.error("[units:archive]", error.message)
    return { ok: false, reason: "failed", count: 0 }
  }

  revalidatePath("/units")
  revalidatePath(`/units/${id}`)
  return { ok: true }
}

/**
 * Bring an archived unit back into the active count (0051). 0064: active at
 * once — a unit archived before this month is billed for the rest of it, pro
 * rata, on the next invoice (the database records that, not this action).
 */
export async function unarchiveUnit(id: string): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("unarchive_unit", { p_unit_id: id })
  if (error) {
    console.error("[units:unarchive]", error.message)
    return { ok: false }
  }

  revalidatePath("/units")
  revalidatePath(`/units/${id}`)
  return { ok: true }
}
