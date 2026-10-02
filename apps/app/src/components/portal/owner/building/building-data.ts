import { cache } from "react"

import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The single-building view's read surface (§9). Everything here comes from the
 * share-adjusted, period-correct owner_portal_* views (0007), scoped to one
 * building. The building id arrives from the URL, but it is never trusted for
 * authorisation: every view filters by app.can_read_owner_scope, so a building
 * the signed-in owner does not hold returns zero rows, and this loader reports
 * that as "not found" rather than showing a stranger's money.
 *
 * No share or date arithmetic happens here. Money columns are read already
 * multiplied by the owner's share for the share in force on each row's own date;
 * `rent_baisa` on a unit is the full contract rent, a fact of the tenancy (§9),
 * and is labelled as such in the UI, never mistaken for the owner's income.
 */

export type OwnerBuildingHeader = {
  buildingId: string
  nameEn: string
  nameAr: string | null
  addressEn: string | null
  addressAr: string | null
  area: string | null
  governorate: string | null
  totalUnits: number
  occupiedUnits: number
  vacantUnits: number
  sharePercent: number
  /** Units held here rather than the building (0057); null for a building owner. */
  unitsHeld: number | null
  isPrimary: boolean
  managementFeePercent: number
}

export type OwnerBuildingUnit = {
  unitId: string
  unitNumber: string
  floor: number | null
  type: string
  status: string
  bedrooms: number | null
  tenantNameEn: string | null
  tenantNameAr: string | null
  contractEndDate: string | null
  rentBaisa: number | null
  paymentFrequency: string | null
}

export type OwnerBuildingExpense = {
  expenseId: string
  category: string
  expenseDate: string
  vendor: string | null
  billableToOwner: boolean
  unitNumber: string | null
  shareBaisa: number
}

export type OwnerBuildingSummary = {
  /** Collected this calendar month, the owner's share. */
  collectedThisMonthBaisa: number
  /** Expenses this calendar month, the owner's share. */
  expensesThisMonthBaisa: number
  /** All outstanding rent for the building, the owner's share. */
  outstandingBaisa: number
}

export type OwnerBuildingView = {
  header: OwnerBuildingHeader
  units: OwnerBuildingUnit[]
  expenses: OwnerBuildingExpense[]
  summary: OwnerBuildingSummary
}

type HeaderRow = {
  building_id: string
  building_name_en: string
  building_name_ar: string | null
  address_en: string | null
  address_ar: string | null
  area: string | null
  governorate: string | null
  total_units: number | string
  occupied_units: number | string
  vacant_units: number | string
  share_percent: number | string
  units_held: number | string | null
  is_primary: boolean
  management_fee_percent: number | string
}

type UnitRow = {
  unit_id: string
  unit_number: string
  floor: number | null
  type: string
  status: string
  bedrooms: number | null
  tenant_name_en: string | null
  tenant_name_ar: string | null
  contract_end_date: string | null
  rent_baisa: number | string | null
  payment_frequency: string | null
}

type ExpenseRow = {
  expense_id: string
  category: string
  expense_date: string
  vendor: string | null
  billable_to_owner: boolean
  unit_number: string | null
  share_amount_baisa: number | string
}

type MonthlyRow = {
  collected_share_baisa: number | string
  expenses_share_baisa: number | string
}

type ChargeRow = { share_outstanding_baisa: number | string }

const num = (v: number | string | null | undefined): number => {
  if (v === null || v === undefined) return 0
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const firstOfMonth = (): string => {
  const now = new Date()
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
    .toISOString()
    .slice(0, 10)
}

/**
 * Load one building for the signed-in owner, or null when they hold no active
 * share in it. Cached per request so the page and its metadata resolve it once.
 */
export const loadOwnerBuilding = cache(
  async (ownerId: string, buildingId: string): Promise<OwnerBuildingView | null> => {
    const supabase = await createServerSupabase()
    const month = firstOfMonth()

    const { data: headerData } = await supabase
      .from("owner_portal_buildings")
      .select(
        "building_id, building_name_en, building_name_ar, address_en, address_ar, " +
          "area, governorate, total_units, occupied_units, vacant_units, " +
          "share_percent, units_held, is_primary, management_fee_percent"
      )
      .eq("owner_id", ownerId)
      .eq("building_id", buildingId)
      .maybeSingle()

    const headerRow = headerData as HeaderRow | null
    if (!headerRow) return null

    const [unitsRes, expenseRes, monthlyRes, chargeRes] = await Promise.all([
      supabase
        .from("owner_portal_units")
        .select(
          "unit_id, unit_number, floor, type, status, bedrooms, tenant_name_en, " +
            "tenant_name_ar, contract_end_date, rent_baisa, payment_frequency"
        )
        .eq("owner_id", ownerId)
        .eq("building_id", buildingId)
        .order("unit_number", { ascending: true }),
      supabase
        .from("owner_portal_expenses")
        .select(
          "expense_id, category, expense_date, vendor, billable_to_owner, " +
            "unit_number, share_amount_baisa"
        )
        .eq("owner_id", ownerId)
        .eq("building_id", buildingId)
        .order("expense_date", { ascending: false })
        .limit(12),
      supabase
        .from("owner_portal_monthly")
        .select("collected_share_baisa, expenses_share_baisa")
        .eq("owner_id", ownerId)
        .eq("building_id", buildingId)
        .eq("month", month)
        .maybeSingle(),
      supabase
        .from("owner_portal_rent_charges")
        .select("share_outstanding_baisa")
        .eq("owner_id", ownerId)
        .eq("building_id", buildingId),
    ])

    const units = ((unitsRes.data ?? []) as unknown as UnitRow[]).map((u) => ({
      unitId: u.unit_id,
      unitNumber: u.unit_number,
      floor: u.floor,
      type: u.type,
      status: u.status,
      bedrooms: u.bedrooms,
      tenantNameEn: u.tenant_name_en,
      tenantNameAr: u.tenant_name_ar,
      contractEndDate: u.contract_end_date,
      rentBaisa: u.rent_baisa === null ? null : num(u.rent_baisa),
      paymentFrequency: u.payment_frequency,
    }))

    const expenses = ((expenseRes.data ?? []) as unknown as ExpenseRow[]).map((e) => ({
      expenseId: e.expense_id,
      category: e.category,
      expenseDate: e.expense_date,
      vendor: e.vendor,
      billableToOwner: e.billable_to_owner,
      unitNumber: e.unit_number,
      shareBaisa: num(e.share_amount_baisa),
    }))

    const monthly = (monthlyRes.data as MonthlyRow | null) ?? null
    const outstanding = ((chargeRes.data ?? []) as ChargeRow[]).reduce(
      (sum, r) => sum + num(r.share_outstanding_baisa),
      0
    )

    return {
      header: {
        buildingId: headerRow.building_id,
        nameEn: headerRow.building_name_en,
        nameAr: headerRow.building_name_ar,
        addressEn: headerRow.address_en,
        addressAr: headerRow.address_ar,
        area: headerRow.area,
        governorate: headerRow.governorate,
        totalUnits: num(headerRow.total_units),
        occupiedUnits: num(headerRow.occupied_units),
        vacantUnits: num(headerRow.vacant_units),
        sharePercent: num(headerRow.share_percent),
        unitsHeld: headerRow.units_held == null ? null : num(headerRow.units_held),
        isPrimary: headerRow.is_primary,
        managementFeePercent: num(headerRow.management_fee_percent),
      },
      units,
      expenses,
      summary: {
        collectedThisMonthBaisa: num(monthly?.collected_share_baisa),
        expensesThisMonthBaisa: num(monthly?.expenses_share_baisa),
        outstandingBaisa: outstanding,
      },
    }
  }
)
