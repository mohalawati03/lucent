import type { createServerSupabase } from "@/lib/supabase/server"

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>

/** A contract_id that matches nothing, so an empty scope returns no cheques
 *  rather than silently dropping the constraint. */
const NONE = "00000000-0000-0000-0000-000000000000"

const intersect = (a: string[] | null, b: string[]): string[] => {
  if (a === null) return b
  const set = new Set(b)
  return a.filter((id) => set.has(id))
}

const contractIdsForUnits = async (
  supabase: Supabase,
  unitIds: string[]
): Promise<string[]> => {
  if (unitIds.length === 0) return []
  const { data } = await supabase
    .from("contracts")
    .select("id")
    .in("unit_id", unitIds)
    .is("deleted_at", null)
  return ((data ?? []) as { id: string }[]).map((c) => c.id)
}

const unitIdsForBuildings = async (
  supabase: Supabase,
  buildingIds: string[]
): Promise<string[]> => {
  if (buildingIds.length === 0) return []
  const { data } = await supabase
    .from("units")
    .select("id")
    .in("building_id", buildingIds)
    .is("deleted_at", null)
  return ((data ?? []) as { id: string }[]).map((u) => u.id)
}

/**
 * Resolve the building / owner / contract filters to the set of contract ids a
 * cheque may belong to. Cheques carry only `contract_id`, so a "building" or
 * "owner" filter is answered by walking building → units → contracts (and
 * owner → building_owners → buildings → units → contracts) ONCE, never per row
 * (§13). Returns null when no scope filter is set (the cheque query is then
 * unconstrained by contract), or an array — possibly `[NONE]` — to intersect
 * with `.in("contract_id", ...)`.
 *
 * The active-share join (`ended_at is null`) is deliberate: filtering cheques by
 * owner uses who owns the building now, matching the owners list; period-correct
 * ownership is a statements concern (§9), not a cheque filter.
 */
export const resolveContractScope = async (
  supabase: Supabase,
  filters: { building?: string; owner?: string; contract?: string }
): Promise<string[] | null> => {
  let scope: string[] | null = null

  if (filters.contract) {
    scope = intersect(scope, [filters.contract])
  }

  if (filters.building) {
    const unitIds = await unitIdsForBuildings(supabase, [filters.building])
    scope = intersect(scope, await contractIdsForUnits(supabase, unitIds))
  }

  if (filters.owner) {
    const { data: shareRows } = await supabase
      .from("building_owners")
      .select("building_id")
      .eq("owner_id", filters.owner)
      .is("ended_at", null)
    const buildingIds = ((shareRows ?? []) as { building_id: string }[]).map(
      (r) => r.building_id
    )
    const unitIds = await unitIdsForBuildings(supabase, buildingIds)
    scope = intersect(scope, await contractIdsForUnits(supabase, unitIds))
  }

  if (scope !== null && scope.length === 0) return [NONE]
  return scope
}
