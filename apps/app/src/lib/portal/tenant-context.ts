import { cache } from "react"

import {
  getPortalTenant as getPortalIdentity,
  requirePortalTenant as requirePortalIdentity,
} from "@/lib/auth"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The tenant portal's "current context" seam (§10, step 8). This is the module
 * the FEATURE builders import — the bank-transfer submission and the maintenance
 * request — as well as this step's own read-only pages. The identity itself
 * (auth.uid() to the tenants row, cross-checked against the host org) is resolved
 * in lib/auth.ts by getPortalTenant()/requirePortalTenant(); this module wraps
 * that with the tenant's tenancies so a page or action never has to re-derive who
 * the caller is, and never reads a tenant, unit or contract id off the URL.
 *
 * Two shapes, one identity:
 *   - getPortalTenant() here returns the tenant plus the UNITS they hold, which a
 *     maintenance request needs (the tenant picks which unit to raise against).
 *   - getPortalContext() adds the CURRENT contract and unit, which the account
 *     views and a bank-transfer submission attach to.
 * Both read only under the tenant's own RLS (contracts_tenant_portal_select in
 * 0006), so every unit and contract they surface is already the caller's own.
 */

/** One unit the tenant holds or held, with the contract that most recently put
 *  them there. `current` is true while a live tenancy (active/expiring) covers it. */
export type PortalUnitRef = {
  id: string
  unitNumber: string
  floor: number | null
  type: string
  buildingId: string
  buildingNameEn: string | null
  buildingNameAr: string | null
  contractId: string
  current: boolean
}

/** The signed-in tenant, their organisation, and the units they hold. */
export type PortalTenant = {
  id: string
  orgId: string
  nameEn: string
  nameAr: string | null
  units: PortalUnitRef[]
}

export type PortalContract = {
  id: string
  contractNumber: string
  status: string
  startDate: string
  endDate: string
  rentBaisa: number
  paymentFrequency: string
  depositBaisa: number
  balanceBaisa: number
}

export type PortalContext = {
  tenant: PortalTenant
  /** The tenant's current contract, or null before the office has added one. */
  contract: PortalContract | null
  /** The unit that current contract is on. Null when there is no contract. */
  unit: PortalUnitRef | null
  /** How many non-deleted contracts the tenant holds, current and historic. A
   *  renewed tenancy leaves the prior contract readable (§10: history does not
   *  end when the tenancy does), so this can be more than one. */
  contractCount: number
}

type ContractRow = {
  id: string
  contract_number: string
  status: string
  start_date: string
  end_date: string
  rent_baisa: number | string
  payment_frequency: string
  deposit_baisa: number | string
  balance_baisa: number | string
  unit_id: string
  units: {
    id: string
    unit_number: string
    floor: number | null
    type: string
    building_id: string
    buildings: { name_en: string | null; name_ar: string | null } | null
  } | null
}

const num = (v: number | string | null | undefined): number => {
  if (v === null || v === undefined) return 0
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const CURRENT = new Set(["active", "expiring"])

/**
 * "Current" is not simply the latest row. A renewed tenancy leaves the superseded
 * contract behind as status 'renewed', and a live one sits at 'active' or
 * 'expiring'; the tenant's home must open on the one they are living under, not
 * the one it replaced. So a live tenancy outranks a renewed one outranks anything
 * expired or terminated, and end_date breaks a tie in favour of the later period.
 */
const STATUS_RANK: Record<string, number> = {
  active: 5,
  expiring: 5,
  draft: 4,
  renewed: 3,
  expired: 2,
  terminated: 1,
}

const CONTRACT_SELECT =
  "id, contract_number, status, start_date, end_date, rent_baisa, " +
  "payment_frequency, deposit_baisa, balance_baisa, unit_id, " +
  "units(id, unit_number, floor, type, building_id, buildings(name_en, name_ar))"

/** The tenant's contracts, newest period first, under their own RLS. */
const loadContracts = async (): Promise<ContractRow[]> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("contracts")
    .select(CONTRACT_SELECT)
    .is("deleted_at", null)
    .order("end_date", { ascending: false })
  if (error) console.error("[portal:context]", error.message)
  return (data ?? []) as unknown as ContractRow[]
}

const toUnitRef = (row: ContractRow): PortalUnitRef | null =>
  row.units
    ? {
        id: row.units.id,
        unitNumber: row.units.unit_number,
        floor: row.units.floor,
        type: row.units.type,
        buildingId: row.units.building_id,
        buildingNameEn: row.units.buildings?.name_en ?? null,
        buildingNameAr: row.units.buildings?.name_ar ?? null,
        contractId: row.id,
        current: CURRENT.has(row.status),
      }
    : null

/** One entry per unit, keeping the most recent contract (rows are end_date desc)
 *  and marking a unit current if any live tenancy still covers it. */
const unitsFrom = (rows: ContractRow[]): PortalUnitRef[] => {
  const byUnit = new Map<string, PortalUnitRef>()
  for (const row of rows) {
    const ref = toUnitRef(row)
    if (!ref) continue
    const existing = byUnit.get(ref.id)
    if (existing) {
      existing.current = existing.current || ref.current
      continue
    }
    byUnit.set(ref.id, ref)
  }
  return [...byUnit.values()].sort((a, b) => Number(b.current) - Number(a.current))
}

const toContract = (row: ContractRow): PortalContract => ({
  id: row.id,
  contractNumber: row.contract_number,
  status: row.status,
  startDate: row.start_date,
  endDate: row.end_date,
  rentBaisa: num(row.rent_baisa),
  paymentFrequency: row.payment_frequency,
  depositBaisa: num(row.deposit_baisa),
  balanceBaisa: num(row.balance_baisa),
})

/**
 * The tenant plus the units they hold, or null when the session is not a tenant
 * of this host's office. The shape a maintenance request builds on. Cached per
 * request.
 */
export const getPortalTenant = cache(async (): Promise<PortalTenant | null> => {
  const identity = await getPortalIdentity()
  if (!identity) return null

  const rows = await loadContracts()
  return {
    id: identity.id,
    orgId: identity.orgId,
    nameEn: identity.nameEn,
    nameAr: identity.nameAr,
    units: unitsFrom(rows),
  }
})

/** Guard for a feature that needs the tenant and their units, or a redirect. */
export const requirePortalTenant = async (): Promise<PortalTenant> => {
  const tenant = await getPortalTenant()
  if (tenant) return tenant
  await requirePortalIdentity()
  throw new Error("unreachable")
}

/**
 * The full context the account views and a bank-transfer submission open on: the
 * tenant, their units, and the CURRENT contract and unit. Cached per request. The
 * "current" choice is made in TypeScript over the RLS-scoped set, so no
 * client-supplied id is ever trusted.
 */
export const getPortalContext = cache(async (): Promise<PortalContext | null> => {
  const identity = await getPortalIdentity()
  if (!identity) return null

  const rows = await loadContracts()

  const current = rows.reduce<ContractRow | null>((best, row) => {
    if (!best) return row
    const a = STATUS_RANK[row.status] ?? 0
    const b = STATUS_RANK[best.status] ?? 0
    if (a !== b) return a > b ? row : best
    return row.end_date > best.end_date ? row : best
  }, null)

  return {
    tenant: {
      id: identity.id,
      orgId: identity.orgId,
      nameEn: identity.nameEn,
      nameAr: identity.nameAr,
      units: unitsFrom(rows),
    },
    contract: current ? toContract(current) : null,
    unit: current ? toUnitRef(current) : null,
    contractCount: rows.length,
  }
})

/** The seam every account page opens on: the current context, or a redirect. */
export const requirePortalContext = async (): Promise<PortalContext> => {
  const context = await getPortalContext()
  if (context) return context
  await requirePortalIdentity()
  throw new Error("unreachable")
}
