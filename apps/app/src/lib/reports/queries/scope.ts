import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

/**
 * The contract ids belonging to one building, for the reports that scope by
 * building through a table that carries only contract_id (cheques, payments,
 * rent_charges). Walking contract → unit → building once here keeps the report
 * query a single `in (…)` rather than a client-side filter over every row, the
 * same pattern the cheque list uses. Returns null when no building is asked for
 * (meaning "no scope", the whole portfolio), and an empty array when the
 * building has no contracts (meaning "scope matches nothing").
 */
export const contractIdsForBuilding = async (
  supabase: SupabaseClient,
  building: string | null | undefined
): Promise<string[] | null> => {
  if (!building) return null

  const { data: units } = await supabase
    .from("units")
    .select("id")
    .eq("building_id", building)
    .is("deleted_at", null)

  const unitIds = ((units ?? []) as { id: string }[]).map((u) => u.id)
  if (unitIds.length === 0) return []

  const { data: contracts } = await supabase
    .from("contracts")
    .select("id")
    .in("unit_id", unitIds)
    .is("deleted_at", null)

  return ((contracts ?? []) as { id: string }[]).map((c) => c.id)
}
