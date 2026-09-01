import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { monthKey, receivedAtBounds, type Period } from "../period"
import { contractIdsForBuilding } from "./scope"

/**
 * COLLECTIONS (§8.9): expected rent versus rent actually collected, over a
 * period, broken down by month and by building. This mirrors the dashboard
 * aggregate's own honest definition (0015): EXPECTED is the sum of rent_charges
 * due in the period (waived charges excluded, since the office has decided they
 * are not owed), and COLLECTED is the sum of payments received in the period.
 * The two are answered from different tables, so a month can collect more than
 * it expected (arrears paid) or less (arrears owed); the report states this.
 *
 * Payments carry no building_id, so building attribution walks
 * payment → contract → unit → building, the same join 0015 uses. The by-month
 * and by-building breakdowns are summed from the same rows, so both reconcile to
 * one pair of totals. Manager+ only (0011/0015); the page and export gate first.
 */

export type CollectionsBucket = {
  key: string
  label: string
  expectedBaisa: number
  collectedBaisa: number
}

export type CollectionsData = {
  byMonth: CollectionsBucket[]
  byBuilding: CollectionsBucket[]
  totals: { expectedBaisa: number; collectedBaisa: number }
}

type ChargeRow = {
  amount_baisa: number | string
  due_date: string
  contracts: {
    units: {
      building_id: string
      buildings: { name_en: string; name_ar: string | null } | null
    } | null
  } | null
}

type PaymentRow = {
  amount_baisa: number | string
  received_at: string
  contracts: {
    units: {
      building_id: string
      buildings: { name_en: string; name_ar: string | null } | null
    } | null
  } | null
}

const num = (v: number | string | null | undefined): number => {
  if (v === null || v === undefined) return 0
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

type MutableBucket = {
  key: string
  nameEn: string
  nameAr: string | null
  expectedBaisa: number
  collectedBaisa: number
}

export const loadCollections = async (
  supabase: SupabaseClient,
  filters: { building?: string | null } & Period,
  locale: "en" | "ar"
): Promise<CollectionsData> => {
  const scope = await contractIdsForBuilding(supabase, filters.building)
  if (scope !== null && scope.length === 0) {
    return { byMonth: [], byBuilding: [], totals: { expectedBaisa: 0, collectedBaisa: 0 } }
  }

  const bounds = receivedAtBounds(filters)

  let chargesQuery = supabase
    .from("rent_charges")
    .select(
      "amount_baisa, due_date, contracts(units(building_id, buildings(name_en, name_ar)))"
    )
    .gte("due_date", filters.from)
    .lte("due_date", filters.to)
    .neq("status", "waived")
    .is("deleted_at", null)

  let paymentsQuery = supabase
    .from("payments")
    .select(
      "amount_baisa, received_at, contracts(units(building_id, buildings(name_en, name_ar)))"
    )
    .gte("received_at", bounds.gte)
    .lt("received_at", bounds.lt)
    .is("deleted_at", null)

  if (scope) {
    chargesQuery = chargesQuery.in("contract_id", scope)
    paymentsQuery = paymentsQuery.in("contract_id", scope)
  }

  const [chargesRes, paymentsRes] = await Promise.all([chargesQuery, paymentsQuery])
  const charges = (chargesRes.data ?? []) as unknown as ChargeRow[]
  const payments = (paymentsRes.data ?? []) as unknown as PaymentRow[]

  const months = new Map<string, MutableBucket>()
  const buildings = new Map<string, MutableBucket>()

  const monthBucket = (key: string): MutableBucket => {
    const existing = months.get(key)
    if (existing) return existing
    const fresh: MutableBucket = { key, nameEn: key, nameAr: key, expectedBaisa: 0, collectedBaisa: 0 }
    months.set(key, fresh)
    return fresh
  }
  const buildingBucket = (
    id: string,
    nameEn: string,
    nameAr: string | null
  ): MutableBucket => {
    const existing = buildings.get(id)
    if (existing) return existing
    const fresh: MutableBucket = { key: id, nameEn, nameAr, expectedBaisa: 0, collectedBaisa: 0 }
    buildings.set(id, fresh)
    return fresh
  }

  const UNASSIGNED = "—"

  for (const c of charges) {
    const amt = num(c.amount_baisa)
    monthBucket(monthKey(c.due_date)).expectedBaisa += amt
    const u = c.contracts?.units
    const b = buildingBucket(u?.building_id ?? UNASSIGNED, u?.buildings?.name_en ?? "", u?.buildings?.name_ar ?? null)
    b.expectedBaisa += amt
  }

  for (const p of payments) {
    const amt = num(p.amount_baisa)
    monthBucket(monthKey(p.received_at.slice(0, 10))).collectedBaisa += amt
    const u = p.contracts?.units
    const b = buildingBucket(u?.building_id ?? UNASSIGNED, u?.buildings?.name_en ?? "", u?.buildings?.name_ar ?? null)
    b.collectedBaisa += amt
  }

  // Month labels: a Gregorian "MMM YYYY" in the reader's language, Western digits.
  const monthLabel = (key: string): string => {
    const [y, m] = key.split("-").map(Number)
    if (!y || !m) return key
    const date = new Date(Date.UTC(y, m - 1, 1))
    return new Intl.DateTimeFormat(locale === "ar" ? "ar-OM-u-nu-latn-ca-gregory" : "en-GB", {
      year: "numeric",
      month: "short",
      timeZone: "UTC",
    }).format(date)
  }

  const byMonth: CollectionsBucket[] = [...months.values()]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((m) => ({
      key: m.key,
      label: monthLabel(m.key),
      expectedBaisa: m.expectedBaisa,
      collectedBaisa: m.collectedBaisa,
    }))

  const pick = (b: MutableBucket): string =>
    (locale === "ar" ? b.nameAr || b.nameEn : b.nameEn) || b.nameEn || UNASSIGNED

  const byBuilding: CollectionsBucket[] = [...buildings.values()]
    .sort((a, b) => b.collectedBaisa - a.collectedBaisa)
    .map((b) => ({
      key: b.key,
      label: pick(b),
      expectedBaisa: b.expectedBaisa,
      collectedBaisa: b.collectedBaisa,
    }))

  const totals = byMonth.reduce(
    (a, m) => ({
      expectedBaisa: a.expectedBaisa + m.expectedBaisa,
      collectedBaisa: a.collectedBaisa + m.collectedBaisa,
    }),
    { expectedBaisa: 0, collectedBaisa: 0 }
  )

  return { byMonth, byBuilding, totals }
}
