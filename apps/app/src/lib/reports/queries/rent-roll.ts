import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

/**
 * RENT ROLL (§8.9): every unit with its current tenant, rent and contract dates,
 * grouped by building. Vacant units are listed too, with a blank tenant, the way
 * a paper rent roll shows the whole portfolio rather than only the let units.
 *
 * The reader is manager+ (a rent roll is financial, §2); the page and the export
 * gate on that before this runs, and every query here is the caller's session
 * client so RLS is the real boundary. The "current" contract for a unit is the
 * live one (active or expiring); if a unit somehow carries more than one, the
 * latest-starting wins, so the roll never double-counts a unit's rent.
 */

export type RentRollRow = {
  buildingId: string
  buildingNameEn: string
  buildingNameAr: string | null
  unitId: string
  unitNumber: string
  floor: number | null
  type: string
  status: string
  marketRentBaisa: number
  /** Live-contract facts, null for a vacant unit. */
  contractNumber: string | null
  tenantNameEn: string | null
  tenantNameAr: string | null
  tenantPhone: string | null
  startDate: string | null
  endDate: string | null
  rentBaisa: number | null
  paymentFrequency: string | null
  balanceBaisa: number | null
}

export type RentRollData = {
  rows: RentRollRow[]
  totals: {
    unitCount: number
    occupiedCount: number
    vacantCount: number
    contractedRentBaisa: number
    marketRentBaisa: number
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
  buildings: { name_en: string; name_ar: string | null } | null
}

type ContractRow = {
  id: string
  unit_id: string
  contract_number: string
  start_date: string
  end_date: string
  rent_baisa: number | string
  payment_frequency: string
  balance_baisa: number | string
  tenants: { name_en: string; name_ar: string | null; phone: string | null } | null
}

const num = (v: number | string | null | undefined): number => {
  if (v === null || v === undefined) return 0
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

export const loadRentRoll = async (
  supabase: SupabaseClient,
  filters: { building?: string | null }
): Promise<RentRollData> => {
  let unitsQuery = supabase
    .from("units")
    .select(
      "id, building_id, unit_number, floor, type, status, market_rent_baisa, buildings(name_en, name_ar)"
    )
    .is("deleted_at", null)
    .is("archived_at", null) // 0051: archived units leave the roll
  if (filters.building) unitsQuery = unitsQuery.eq("building_id", filters.building)

  const [unitsRes, contractsRes] = await Promise.all([
    unitsQuery
      .order("building_id")
      .order("floor", { ascending: true, nullsFirst: true })
      .order("unit_number"),
    supabase
      .from("contracts")
      .select(
        "id, unit_id, contract_number, start_date, end_date, rent_baisa, payment_frequency, balance_baisa, tenants(name_en, name_ar, phone)"
      )
      .in("status", ["active", "expiring"])
      .is("deleted_at", null)
      .order("start_date", { ascending: true }),
  ])

  const units = (unitsRes.data ?? []) as unknown as UnitRow[]
  const contracts = (contractsRes.data ?? []) as unknown as ContractRow[]

  // Latest-starting live contract per unit (the order above means a later row
  // overwrites an earlier one, leaving the most recent).
  const byUnit = new Map<string, ContractRow>()
  for (const c of contracts) byUnit.set(c.unit_id, c)

  const rows: RentRollRow[] = units.map((u) => {
    const c = byUnit.get(u.id) ?? null
    return {
      buildingId: u.building_id,
      buildingNameEn: u.buildings?.name_en ?? "",
      buildingNameAr: u.buildings?.name_ar ?? null,
      unitId: u.id,
      unitNumber: u.unit_number,
      floor: u.floor,
      type: u.type,
      status: u.status,
      marketRentBaisa: num(u.market_rent_baisa),
      contractNumber: c?.contract_number ?? null,
      tenantNameEn: c?.tenants?.name_en ?? null,
      tenantNameAr: c?.tenants?.name_ar ?? null,
      tenantPhone: c?.tenants?.phone ?? null,
      startDate: c?.start_date ?? null,
      endDate: c?.end_date ?? null,
      rentBaisa: c ? num(c.rent_baisa) : null,
      paymentFrequency: c?.payment_frequency ?? null,
      balanceBaisa: c ? num(c.balance_baisa) : null,
    }
  })

  const totals = rows.reduce(
    (a, r) => {
      const occupied = r.contractNumber !== null
      return {
        unitCount: a.unitCount + 1,
        occupiedCount: a.occupiedCount + (occupied ? 1 : 0),
        vacantCount: a.vacantCount + (occupied ? 0 : 1),
        contractedRentBaisa: a.contractedRentBaisa + (r.rentBaisa ?? 0),
        marketRentBaisa: a.marketRentBaisa + r.marketRentBaisa,
      }
    },
    {
      unitCount: 0,
      occupiedCount: 0,
      vacantCount: 0,
      contractedRentBaisa: 0,
      marketRentBaisa: 0,
    }
  )

  return { rows, totals }
}
