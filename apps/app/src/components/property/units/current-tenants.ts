import type { Locale } from "@/i18n/config"
import type { createServerSupabase } from "@/lib/supabase/server"

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>

type ContractTenant = {
  unit_id: string
  tenants: { name_en: string; name_ar: string | null } | null
}

/**
 * The current tenant for each of a set of units, in one query, the active
 * contract's tenant. Read-only: the contract module is step 3, so this reads
 * what is there and adds nothing. No N+1 (§13): the whole list resolves from a
 * single `in` clause rather than a query per unit.
 */
export const currentTenantsFor = async (
  supabase: Supabase,
  unitIds: string[],
  locale: Locale
): Promise<Map<string, string>> => {
  const map = new Map<string, string>()
  if (unitIds.length === 0) return map

  const { data, error } = await supabase
    .from("contracts")
    .select("unit_id, tenants(name_en, name_ar)")
    .in("unit_id", unitIds)
    .eq("status", "active")
    .is("deleted_at", null)

  if (error) {
    console.error("[units:current-tenants]", error.message)
    return map
  }

  for (const row of (data ?? []) as unknown as ContractTenant[]) {
    if (!row.tenants || map.has(row.unit_id)) continue
    const name =
      locale === "ar" ? row.tenants.name_ar || row.tenants.name_en : row.tenants.name_en
    if (name) map.set(row.unit_id, name)
  }
  return map
}
