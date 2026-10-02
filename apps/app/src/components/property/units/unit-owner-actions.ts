"use server"

import { revalidatePath } from "next/cache"

import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * Record who holds a unit from a day (0057): a change of hands that did not go
 * through a sale in Lucent — an inheritance, or a flat that was never the
 * building owner's. Manager, because a holding decides whose statement a
 * unit's rent lands on. public.set_unit_owner re-checks all of it; the checks
 * here only give a refusal a name the dialog can show.
 */

export type UnitOwnerResult =
  | { ok: true }
  | { ok: false; error: "forbidden" | "readOnly" | "invalid" | "future" | "server" }

export async function setUnitOwner(
  unitId: string,
  _prev: UnitOwnerResult | null,
  formData: FormData
): Promise<UnitOwnerResult> {
  const user = await requireProductRole("property", "staff")
  if (!hasProductRole(user, "property", "manager")) return { ok: false, error: "forbidden" }
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, error: "readOnly" }

  // "building" hands the unit back to its building's owners; anything else is an owner id.
  const owner = String(formData.get("owner_id") ?? "").trim()
  const from = String(formData.get("from") ?? "").trim()
  if (owner !== "building" && !/^[0-9a-f-]{36}$/i.test(owner)) return { ok: false, error: "invalid" }
  if (from !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(from)) return { ok: false, error: "invalid" }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("set_unit_owner", {
    p_unit_id: unitId,
    p_owner_id: owner === "building" ? null : owner,
    p_from: from === "" ? null : from,
  })
  if (error) {
    if (/future/i.test(error.message)) return { ok: false, error: "future" }
    console.error("[units:set-owner]", error.message)
    return { ok: false, error: "server" }
  }

  revalidatePath(`/units/${unitId}`)
  return { ok: true }
}
