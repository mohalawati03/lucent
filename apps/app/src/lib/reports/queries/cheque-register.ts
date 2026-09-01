import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { contractIdsForBuilding } from "./scope"

/**
 * CHEQUE REGISTER (§8.9): every cheque by status and due date, filterable by
 * status, building and a due-date range. Cheques are legally actionable in Oman
 * and nothing in a replacement chain is ever hard-deleted (§8.2), so the register
 * is the office's audit trail: it groups by status, sub-totals each status, and
 * reconciles those sub-totals to a grand total.
 *
 * Manager+ only, after 0011 staff hold no SELECT on cheques at all (§2). The page
 * and export gate on the role and every read runs under the caller's session.
 */

export type ChequeRegisterRow = {
  id: string
  chequeNumber: string
  bankName: string | null
  accountName: string | null
  amountBaisa: number
  dueDate: string
  status: string
  depositedAt: string | null
  clearedAt: string | null
  bouncedAt: string | null
  bounceReason: string | null
  contractNumber: string | null
  tenantNameEn: string | null
  tenantNameAr: string | null
  unitNumber: string | null
  buildingNameEn: string | null
  buildingNameAr: string | null
}

export type ChequeStatusGroup = {
  status: string
  rows: ChequeRegisterRow[]
  countInGroup: number
  amountBaisa: number
}

export type ChequeRegisterData = {
  groups: ChequeStatusGroup[]
  totals: { count: number; amountBaisa: number }
}

type Row = {
  id: string
  cheque_number: string
  bank_name: string | null
  account_name: string | null
  amount_baisa: number | string
  due_date: string
  status: string
  deposited_at: string | null
  cleared_at: string | null
  bounced_at: string | null
  bounce_reason: string | null
  contracts: {
    contract_number: string
    tenants: { name_en: string; name_ar: string | null } | null
    units: {
      unit_number: string
      buildings: { name_en: string; name_ar: string | null } | null
    } | null
  } | null
}

const num = (v: number | string | null | undefined): number => {
  if (v === null || v === undefined) return 0
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

// The order statuses are grouped and drawn in: the live states first, then the
// closed and exceptional ones. Any status not listed sorts to the end.
const STATUS_ORDER = [
  "pending",
  "deposited",
  "cleared",
  "bounced",
  "replaced",
  "returned",
  "cancelled",
]

export const loadChequeRegister = async (
  supabase: SupabaseClient,
  filters: {
    building?: string | null
    status?: string | null
    from?: string | null
    to?: string | null
  }
): Promise<ChequeRegisterData> => {
  const scope = await contractIdsForBuilding(supabase, filters.building)
  if (scope !== null && scope.length === 0) {
    return { groups: [], totals: { count: 0, amountBaisa: 0 } }
  }

  let query = supabase
    .from("cheques")
    .select(
      "id, cheque_number, bank_name, account_name, amount_baisa, due_date, status, deposited_at, cleared_at, bounced_at, bounce_reason, contracts(contract_number, tenants(name_en, name_ar), units(unit_number, buildings(name_en, name_ar)))"
    )
    .is("deleted_at", null)

  if (scope) query = query.in("contract_id", scope)
  if (filters.status) query = query.eq("status", filters.status)
  if (filters.from) query = query.gte("due_date", filters.from)
  if (filters.to) query = query.lte("due_date", filters.to)

  const { data } = await query.order("due_date", { ascending: true }).order("id")

  const rows = (data ?? []) as unknown as Row[]

  const mapped: ChequeRegisterRow[] = rows.map((c) => ({
    id: c.id,
    chequeNumber: c.cheque_number,
    bankName: c.bank_name,
    accountName: c.account_name,
    amountBaisa: num(c.amount_baisa),
    dueDate: c.due_date,
    status: c.status,
    depositedAt: c.deposited_at,
    clearedAt: c.cleared_at,
    bouncedAt: c.bounced_at,
    bounceReason: c.bounce_reason,
    contractNumber: c.contracts?.contract_number ?? null,
    tenantNameEn: c.contracts?.tenants?.name_en ?? null,
    tenantNameAr: c.contracts?.tenants?.name_ar ?? null,
    unitNumber: c.contracts?.units?.unit_number ?? null,
    buildingNameEn: c.contracts?.units?.buildings?.name_en ?? null,
    buildingNameAr: c.contracts?.units?.buildings?.name_ar ?? null,
  }))

  const byStatus = new Map<string, ChequeRegisterRow[]>()
  for (const r of mapped) {
    const list = byStatus.get(r.status) ?? []
    list.push(r)
    byStatus.set(r.status, list)
  }

  const statuses = [...byStatus.keys()].sort((a, b) => {
    const ai = STATUS_ORDER.indexOf(a)
    const bi = STATUS_ORDER.indexOf(b)
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi)
  })

  const groups: ChequeStatusGroup[] = statuses.map((status) => {
    const list = byStatus.get(status) ?? []
    const amountBaisa = list.reduce((a, r) => a + r.amountBaisa, 0)
    return { status, rows: list, countInGroup: list.length, amountBaisa }
  })

  const totals = groups.reduce(
    (a, g) => ({ count: a.count + g.countInGroup, amountBaisa: a.amountBaisa + g.amountBaisa }),
    { count: 0, amountBaisa: 0 }
  )

  return { groups, totals }
}
