import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import type { Period } from "../period"

/**
 * EXPENSE SUMMARY (§8.9): expenses over a period, summed two ways, by category
 * and by building, with the tax and the billable-to-owner split each summary
 * carries. An expense is a charge against a landlord's money and the input to
 * the owner statement (§8.6), so it is manager+/owner only (0006); the page and
 * export gate on the role and every read is the caller's session client.
 *
 * The two summaries are built from the same rows, so the by-category total and
 * the by-building total are the same grand total, reconciled by construction.
 */

export type ExpenseGroup = {
  key: string
  /** For a building group, its display names; empty for a category group. */
  nameEn: string
  nameAr: string | null
  count: number
  amountBaisa: number
  taxBaisa: number
  billableBaisa: number
}

export type ExpenseSummaryData = {
  byCategory: ExpenseGroup[]
  byBuilding: ExpenseGroup[]
  totals: {
    count: number
    amountBaisa: number
    taxBaisa: number
    billableBaisa: number
  }
}

type Row = {
  category: string
  amount_baisa: number | string
  tax_baisa: number | string
  billable_to_owner: boolean
  building_id: string
  buildings: { name_en: string; name_ar: string | null } | null
}

const num = (v: number | string | null | undefined): number => {
  if (v === null || v === undefined) return 0
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

export const loadExpenseSummary = async (
  supabase: SupabaseClient,
  filters: { building?: string | null } & Period
): Promise<ExpenseSummaryData> => {
  let query = supabase
    .from("expenses")
    .select(
      "category, amount_baisa, tax_baisa, billable_to_owner, building_id, buildings(name_en, name_ar)"
    )
    .gte("expense_date", filters.from)
    .lte("expense_date", filters.to)
    .is("deleted_at", null)
  if (filters.building) query = query.eq("building_id", filters.building)

  const { data } = await query
  const rows = (data ?? []) as unknown as Row[]

  const catMap = new Map<string, ExpenseGroup>()
  const bldMap = new Map<string, ExpenseGroup>()

  const add = (
    map: Map<string, ExpenseGroup>,
    key: string,
    nameEn: string,
    nameAr: string | null,
    r: Row
  ) => {
    const g =
      map.get(key) ??
      ({ key, nameEn, nameAr, count: 0, amountBaisa: 0, taxBaisa: 0, billableBaisa: 0 } as ExpenseGroup)
    g.count += 1
    g.amountBaisa += num(r.amount_baisa)
    g.taxBaisa += num(r.tax_baisa)
    if (r.billable_to_owner) g.billableBaisa += num(r.amount_baisa)
    map.set(key, g)
  }

  for (const r of rows) {
    add(catMap, r.category, "", null, r)
    add(bldMap, r.building_id, r.buildings?.name_en ?? "", r.buildings?.name_ar ?? null, r)
  }

  const byCategory = [...catMap.values()].sort((a, b) => b.amountBaisa - a.amountBaisa)
  const byBuilding = [...bldMap.values()].sort((a, b) => b.amountBaisa - a.amountBaisa)

  const totals = byCategory.reduce(
    (a, g) => ({
      count: a.count + g.count,
      amountBaisa: a.amountBaisa + g.amountBaisa,
      taxBaisa: a.taxBaisa + g.taxBaisa,
      billableBaisa: a.billableBaisa + g.billableBaisa,
    }),
    { count: 0, amountBaisa: 0, taxBaisa: 0, billableBaisa: 0 }
  )

  return { byCategory, byBuilding, totals }
}
