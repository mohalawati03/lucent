import type { Locale } from "@/i18n/config"
import { LIVE_CONTRACT_STATUSES } from "@/lib/format"
import type { createServerSupabase } from "@/lib/supabase/server"
import type { UnitStatus } from "@/components/property/units/schema"

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>

/**
 * The floor plan's data, assembled server-side from data step 2 already holds
 * (§8.4.1 "entirely from data you already have"). Two derived facts per unit:
 * the OCCUPANCY state (its own status column) and, for a manager, the PAYMENT
 * state of its active contract.
 *
 * The payment state is a financial surface. After 0011 a staff token holds no
 * SELECT on rent_charges or cheques, so those two queries run only when the
 * caller is a manager (canSeePayments). A staff session is handed no arrears at
 * all, and the Payments view is withheld from the UI in the same breath (§2).
 */

/** The mark a unit carries in the Payments view. `null` = payments not loaded
 *  (a staff viewer). "current" is the calm default: nothing wrong, no colour. */
export type PaymentState = "vacant" | "current" | "dueSoon" | "overdue" | "bounced"

export type FloorPlanUnit = {
  id: string
  unit_number: string
  floor: number | null
  status: UnitStatus
  tenantName: string | null
  /** The active contract's rent, the real figure being paid; null when vacant. */
  rentBaisa: number | null
  /** ISO date of the active contract's end; null when vacant. */
  contractEndDate: string | null
  /** null for a staff viewer, who never loads the financial state. */
  payment: PaymentState | null
}

type ContractRow = {
  id: string
  unit_id: string
  end_date: string
  rent_baisa: number | string
  tenants: { name_en: string; name_ar: string | null } | null
}

/**
 * Every unit's floor-plan facts in at most three queries (no N+1, §13): one for
 * the active contracts, then — for a manager only — one for overdue/due rent and
 * one for bounced cheques. The tenant-name map falls out of the same contracts
 * read the floor plan needs, so the caller reuses it for the units table below
 * rather than issuing a second contracts query.
 */
export const loadFloorPlanUnits = async (
  supabase: Supabase,
  units: {
    id: string
    unit_number: string
    floor: number | null
    status: UnitStatus
    market_rent_baisa: number
  }[],
  canSeePayments: boolean,
  locale: Locale
): Promise<{ units: FloorPlanUnit[]; tenantNames: Map<string, string> }> => {
  const tenantNames = new Map<string, string>()
  const unitIds = units.map((u) => u.id)

  if (unitIds.length === 0) {
    return { units: [], tenantNames }
  }

  // The live contract per unit (active or expiring — the canonical occupancy
  // rule, LIVE_CONTRACT_STATUSES in lib/format): its tenant, rent and end date.
  // This is the same read currentTenantsFor makes, widened by two columns.
  const { data: contractsData, error: contractsError } = await supabase
    .from("contracts")
    .select("id, unit_id, end_date, rent_baisa, tenants(name_en, name_ar)")
    .in("unit_id", unitIds)
    .in("status", [...LIVE_CONTRACT_STATUSES])
    .is("deleted_at", null)

  if (contractsError) {
    console.error("[floor-plan:contracts]", contractsError.message)
  }

  const byUnit = new Map<string, ContractRow>()
  for (const row of (contractsData ?? []) as unknown as ContractRow[]) {
    if (byUnit.has(row.unit_id)) continue
    byUnit.set(row.unit_id, row)
    if (row.tenants) {
      const name =
        locale === "ar" ? row.tenants.name_ar || row.tenants.name_en : row.tenants.name_en
      if (name) tenantNames.set(row.unit_id, name)
    }
  }

  // The financial state, manager-only. contract_id keys both sets.
  const overdueContracts = new Set<string>()
  const dueSoonContracts = new Set<string>()
  const bouncedContracts = new Set<string>()

  if (canSeePayments) {
    const contractIds = Array.from(byUnit.values(), (c) => c.id)
    if (contractIds.length > 0) {
      const [rentRes, chequeRes] = await Promise.all([
        supabase
          .from("rent_charges")
          .select("contract_id, status")
          .in("contract_id", contractIds)
          .in("status", ["overdue", "due", "partially_paid"])
          .is("deleted_at", null),
        supabase
          .from("cheques")
          .select("contract_id")
          .in("contract_id", contractIds)
          .eq("status", "bounced")
          .is("deleted_at", null),
      ])

      if (rentRes.error) console.error("[floor-plan:rent_charges]", rentRes.error.message)
      if (chequeRes.error) console.error("[floor-plan:cheques]", chequeRes.error.message)

      for (const row of (rentRes.data ?? []) as { contract_id: string; status: string }[]) {
        if (row.status === "overdue") overdueContracts.add(row.contract_id)
        else dueSoonContracts.add(row.contract_id)
      }
      for (const row of (chequeRes.data ?? []) as { contract_id: string }[]) {
        bouncedContracts.add(row.contract_id)
      }
    }
  }

  const paymentFor = (status: UnitStatus, contract: ContractRow | undefined): PaymentState => {
    if (status === "vacant" || !contract) return "vacant"
    // Worst first: a bounced cheque and overdue rent both read as attention;
    // due-soon is the lighter warning; everything else is calm and current.
    if (bouncedContracts.has(contract.id)) return "bounced"
    if (overdueContracts.has(contract.id)) return "overdue"
    if (dueSoonContracts.has(contract.id)) return "dueSoon"
    return "current"
  }

  // The canonical occupancy rule (LIVE_CONTRACT_STATUSES, lib/format): the
  // Occupancy view must agree with the Payments view and every report, so a
  // stale status column is corrected against the live-contract fact. Reserved
  // and maintenance are workflow states and pass through untouched.
  const occupancyStatus = (status: UnitStatus, hasContract: boolean): UnitStatus => {
    if (status === "occupied" && !hasContract) return "vacant"
    if (status === "vacant" && hasContract) return "occupied"
    return status
  }

  const enriched: FloorPlanUnit[] = units.map((u) => {
    const contract = byUnit.get(u.id)
    const status = occupancyStatus(u.status, contract !== undefined)
    return {
      id: u.id,
      unit_number: u.unit_number,
      floor: u.floor,
      status,
      tenantName: tenantNames.get(u.id) ?? null,
      rentBaisa: contract ? Number(contract.rent_baisa) : null,
      contractEndDate: contract ? contract.end_date : null,
      payment: canSeePayments ? paymentFor(status, contract) : null,
    }
  })

  return { units: enriched, tenantNames }
}

/**
 * Floors stacked top to bottom the way a person reads a building: the highest
 * floor first, ground in the middle, basements below it, and any unit with no
 * floor recorded in a trailing bucket (null sorts last). Units inside a floor
 * keep the ascending unit-number order the caller already applied.
 */
export const groupByFloor = (
  units: FloorPlanUnit[]
): { floor: number | null; units: FloorPlanUnit[] }[] => {
  const groups = new Map<number | null, FloorPlanUnit[]>()
  for (const u of units) {
    const list = groups.get(u.floor)
    if (list) list.push(u)
    else groups.set(u.floor, [u])
  }
  return Array.from(groups.entries())
    .map(([floor, list]) => ({ floor, units: list }))
    .sort((a, b) => {
      if (a.floor === null) return 1
      if (b.floor === null) return -1
      return b.floor - a.floor
    })
}
