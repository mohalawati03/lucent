"use server"

import { revalidatePath } from "next/cache"

import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The payee configuration (§8.5.1): the org's own collection account, and the
 * per-building override that points a self-managed building at its owner's own
 * account. Both are written through the definer RPCs in 0020 (set_org_collection_
 * account, set_building_payee), which restate the manager gate and validate the
 * owner is a current owner of the building, so no raw column write reaches the
 * bank fields. Manager+ (§2/§8.15: the office configures this).
 */

export type PayeeState = {
  ok: boolean
  message?: "readOnly" | "invalidIban" | "server"
}

export async function saveCollectionAccount(
  _prev: PayeeState,
  formData: FormData
): Promise<PayeeState> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("set_org_collection_account", {
    p_bank_name: String(formData.get("bank_name") ?? ""),
    p_account_name: String(formData.get("account_name") ?? ""),
    p_account_number: String(formData.get("account_number") ?? ""),
    p_iban: String(formData.get("iban") ?? ""),
  })
  if (error) {
    if (/iban/i.test(error.message)) return { ok: false, message: "invalidIban" }
    console.error("[settings:payee:collection]", error.message)
    return { ok: false, message: "server" }
  }
  revalidatePath("/settings/payee")
  return { ok: true }
}

export async function saveBuildingPayee(
  buildingId: string,
  ownerId: string | null
): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("set_building_payee", {
    p_building_id: buildingId,
    p_owner_id: ownerId,
  })
  if (error) {
    console.error("[settings:payee:building]", error.message)
    return { ok: false }
  }
  revalidatePath("/settings/payee")
  return { ok: true }
}
