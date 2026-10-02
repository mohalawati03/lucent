import { cache } from "react"

import {
  getPortalOwner as getPortalOwnerIdentity,
  requirePortalOwner as requirePortalOwnerIdentity,
} from "@/lib/auth"
import type { PortalOwner } from "@/lib/auth"
import { createServerSupabase } from "@/lib/supabase/server"

// The identity guards are re-exported from the seam so a caller that only needs
// the owner (the statement route authorises the PDF with the owner id and org,
// then reads the period into the views itself) imports from one place, while a
// caller that needs the buildings too reaches for the *Context pair below.
export { getPortalOwner, requirePortalOwner } from "@/lib/auth"
export type { PortalOwner } from "@/lib/auth"

/**
 * The owner portal's "current context" seam (§9, step 9). This is the module the
 * other portal agents import — the single-building view and the owner statement
 * PDF — as well as this step's own portfolio page. The identity itself
 * (auth.uid() to the owners row, cross-checked against the host org) is resolved
 * in lib/auth.ts by getPortalOwner()/requirePortalOwner(); this module wraps that
 * with the buildings the landlord holds, so a page or action never has to
 * re-derive who the caller is and never reads a building id off the URL.
 *
 * The buildings come from owner_portal_buildings (0007), which lists what the
 * owner holds TODAY (active share) with the raw share_percent alongside the
 * building's own facts. Both directions of ownership are already resolved by that
 * view: one owner holding several buildings, and one building held by several
 * owners, each seeing only their own row. share_percent is the RAW share, not a
 * money figure — it is exposed so the UI can label "your 50%" and so the
 * single-building agent knows the share in force; every actual amount stays inside
 * the money views (income/rent_charges/expenses/monthly), which apply the
 * period-correct share themselves. No share arithmetic happens in this module or
 * its callers.
 *
 * Everything here reads under the owner's own scope: owner_portal_buildings is a
 * security_barrier view filtered by app.can_read_owner_scope, so a foreign
 * building can never appear even though no building id is ever supplied.
 */

/** One building the landlord holds today, with their current share and the
 *  building's share-neutral facts (units and occupancy are facts about the
 *  building, never multiplied by a share). */
export type PortalBuilding = {
  buildingId: string
  nameEn: string
  nameAr: string | null
  addressEn: string | null
  addressAr: string | null
  area: string | null
  governorate: string | null
  totalUnits: number
  vacantUnits: number
  occupiedUnits: number
  /** The raw ownership share, 0–100. Applied to money only by the views. */
  sharePercent: number
  /** Set when the landlord holds units here rather than the building (0057):
   *  how many, and the unit counts above are theirs, not the building's. */
  unitsHeld: number | null
  isPrimary: boolean
  shareStartedAt: string
  managementFeePercent: number
}

/** The signed-in landlord, their organisation, and the buildings they hold. The
 *  shape the portfolio, the single-building view and the statement all open on. */
export type PortalOwnerContext = {
  owner: PortalOwner
  buildings: PortalBuilding[]
}

type BuildingRow = {
  building_id: string
  building_name_en: string
  building_name_ar: string | null
  address_en: string | null
  address_ar: string | null
  area: string | null
  governorate: string | null
  total_units: number | string | null
  vacant_units: number | string | null
  occupied_units: number | string | null
  share_percent: number | string | null
  units_held: number | string | null
  is_primary: boolean
  share_started_at: string
  management_fee_percent: number | string | null
}

const num = (v: number | string | null | undefined): number => {
  if (v === null || v === undefined) return 0
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const BUILDING_SELECT =
  "building_id, building_name_en, building_name_ar, address_en, address_ar, " +
  "area, governorate, total_units, vacant_units, occupied_units, " +
  "share_percent, units_held, is_primary, share_started_at, management_fee_percent"

/** The buildings this owner holds today, primary first. Read under the owner's
 *  own scope through owner_portal_buildings; the eq(owner_id) is belt-and-braces
 *  over the view's own can_read_owner_scope predicate. */
const loadBuildings = async (ownerId: string): Promise<PortalBuilding[]> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("owner_portal_buildings")
    .select(BUILDING_SELECT)
    .eq("owner_id", ownerId)
    .order("is_primary", { ascending: false })
    .order("building_name_en", { ascending: true })

  if (error) console.error("[portal:owner-context]", error.message)

  return ((data ?? []) as unknown as BuildingRow[]).map((row) => ({
    buildingId: row.building_id,
    nameEn: row.building_name_en,
    nameAr: row.building_name_ar,
    addressEn: row.address_en,
    addressAr: row.address_ar,
    area: row.area,
    governorate: row.governorate,
    totalUnits: num(row.total_units),
    vacantUnits: num(row.vacant_units),
    occupiedUnits: num(row.occupied_units),
    sharePercent: num(row.share_percent),
    unitsHeld: row.units_held == null ? null : num(row.units_held),
    isPrimary: row.is_primary,
    shareStartedAt: row.share_started_at,
    managementFeePercent: num(row.management_fee_percent),
  }))
}

/**
 * The landlord and the buildings they hold, or null when the session is not a
 * landlord of this host's office. Cached per request so the layout guard, the
 * portfolio page and any feature builder share one resolution.
 */
export const getPortalOwnerContext = cache(
  async (): Promise<PortalOwnerContext | null> => {
    const owner = await getPortalOwnerIdentity()
    if (!owner) return null
    return { owner, buildings: await loadBuildings(owner.id) }
  }
)

/** The seam every owner-portal page opens on: the context, or a redirect. */
export const requirePortalOwnerContext = async (): Promise<PortalOwnerContext> => {
  const context = await getPortalOwnerContext()
  if (context) return context
  await requirePortalOwnerIdentity()
  throw new Error("unreachable")
}
