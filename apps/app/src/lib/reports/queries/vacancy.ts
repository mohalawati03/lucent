import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { LIVE_CONTRACT_STATUSES, daysSince } from "@/lib/format"

/**
 * VACANCY (§8.9): the units standing empty, how long each has been empty, and
 * the rent lost while it stands empty. "Empty" follows the one canonical rule
 * (LIVE_CONTRACT_STATUSES in lib/format): a unit is vacant exactly when it has
 * no live contract — the same definition the rent roll's Vacant figure uses, so
 * the two exported reports can never disagree on one day. The unit's own status
 * column is carried as a display column (it tells the office WHY a unit stands
 * empty: reserved, under maintenance) but never decides membership here.
 *
 * The lost-revenue figure is the number an office acts on, so it is computed
 * honestly and its formula is stated on the report:
 *
 *   lost revenue = days vacant × (market monthly rent × 12 ÷ 365)
 *
 * market_rent_baisa is a MONTHLY figure, so it is annualised (× 12) and spread
 * across a 365-day year to a daily rate, then multiplied by the days the unit
 * has actually been empty. Everything stays integer baisa; the single rounding
 * is at the end, to whole baisa, never a float carried forward. A unit with no
 * recorded vacant_since contributes no lost revenue (the clock has no start).
 *
 * Manager+ only (financial, §2); the page/export gate before this runs and every
 * read is the caller's session client.
 */

export type VacancyRow = {
  buildingId: string
  buildingNameEn: string
  buildingNameAr: string | null
  unitId: string
  unitNumber: string
  floor: number | null
  type: string
  /** The unit's own workflow status — display only, never the vacancy rule. */
  status: string
  marketRentBaisa: number
  vacantSince: string | null
  daysVacant: number | null
  lostRevenueBaisa: number
}

export type VacancyData = {
  rows: VacancyRow[]
  totals: {
    vacantCount: number
    monthlyMarketRentBaisa: number
    lostRevenueBaisa: number
  }
}

type UnitRow = {
  id: string
  building_id: string
  unit_number: string
  floor: number | null
  type: string
  status: string
  market_rent_baisa: number | string
  vacant_since: string | null
  buildings: { name_en: string; name_ar: string | null } | null
}

const num = (v: number | string | null | undefined): number => {
  if (v === null || v === undefined) return 0
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** days × (monthly rent × 12 ÷ 365), rounded once to whole baisa. */
export const lostRevenueBaisa = (marketRentBaisa: number, daysVacant: number | null): number => {
  if (!daysVacant || daysVacant <= 0 || marketRentBaisa <= 0) return 0
  return Math.round((marketRentBaisa * 12 * daysVacant) / 365)
}

export const loadVacancy = async (
  supabase: SupabaseClient,
  filters: { building?: string | null }
): Promise<VacancyData> => {
  let unitsQuery = supabase
    .from("units")
    .select(
      "id, building_id, unit_number, floor, type, status, market_rent_baisa, vacant_since, buildings(name_en, name_ar)"
    )
    .is("deleted_at", null)
    .is("archived_at", null) // 0051: an archived unit is not a vacancy
  if (filters.building) unitsQuery = unitsQuery.eq("building_id", filters.building)

  // Two round trips, no N+1 (§13): every unit in scope, then the ids of units
  // held by a live contract. The vacancy set is the difference, computed here
  // rather than trusted to the status column.
  const [unitsRes, contractsRes] = await Promise.all([
    unitsQuery
      .order("building_id")
      .order("vacant_since", { ascending: true, nullsFirst: false }),
    supabase
      .from("contracts")
      .select("unit_id")
      .in("status", [...LIVE_CONTRACT_STATUSES])
      .is("deleted_at", null),
  ])

  const units = (unitsRes.data ?? []) as unknown as UnitRow[]
  const occupiedUnitIds = new Set(
    ((contractsRes.data ?? []) as { unit_id: string }[]).map((c) => c.unit_id)
  )

  const rows: VacancyRow[] = units
    .filter((u) => !occupiedUnitIds.has(u.id))
    .map((u) => {
      const marketRent = num(u.market_rent_baisa)
      const days = daysSince(u.vacant_since)
      return {
        buildingId: u.building_id,
        buildingNameEn: u.buildings?.name_en ?? "",
        buildingNameAr: u.buildings?.name_ar ?? null,
        unitId: u.id,
        unitNumber: u.unit_number,
        floor: u.floor,
        type: u.type,
        status: u.status,
        marketRentBaisa: marketRent,
        vacantSince: u.vacant_since,
        daysVacant: days,
        lostRevenueBaisa: lostRevenueBaisa(marketRent, days),
      }
    })

  const totals = rows.reduce(
    (a, r) => ({
      vacantCount: a.vacantCount + 1,
      monthlyMarketRentBaisa: a.monthlyMarketRentBaisa + r.marketRentBaisa,
      lostRevenueBaisa: a.lostRevenueBaisa + r.lostRevenueBaisa,
    }),
    { vacantCount: 0, monthlyMarketRentBaisa: 0, lostRevenueBaisa: 0 }
  )

  return { rows, totals }
}
