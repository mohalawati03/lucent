import { createServerSupabase } from "@/lib/supabase/server"

import { getDashboardMetrics } from "./metrics"
import type { AnalyticsData, DashboardFilters } from "./types"

/**
 * Band 3, the analytics (§8.1): the twelve-month collections comparison, the
 * occupancy trend, and income by building. All three come from the one 15-minute
 * precompute (public.dashboard_org_metrics, migration 0015) rather than three
 * live rollups, so the band stays inside the <1s budget (§13). Manager-or-owner
 * only, by the same RLS that gates the summary — the band is mounted for those
 * roles alone.
 *
 * ── what the filters do here ─────────────────────────────────────────────────
 *
 * §8.1's global filters apply to all four bands, but not identically:
 *
 *   • The PERIOD (from/to) windows the collections and occupancy series. Both are
 *     precomputed as the trailing twelve months, one point per month; the period
 *     preset selects which of those monthly points to show (thisMonth → the one
 *     current bar, last3Months → three, last12Months → all twelve, thisYear →
 *     this year's months). It is a filter of the precomputed array against the
 *     month-start each point carries, never a new rollup, so the band stays inside
 *     its budget (§13).
 *
 *   • The BUILDING narrows the income-by-building breakdown, which the precompute
 *     already holds per building, so it is a filter of the precomputed array too.
 *
 * Income by building is NOT re-scoped by the date range: an arbitrary date-range
 * re-scoping of income is a live aggregate that belongs with the exportable
 * collections report (step 11), not step 6, so `from`/`to` leave income at the
 * precomputed trailing twelve months and only the building filter touches it.
 *
 * The occupancy series is flagged approximated in the precompute (no per-month
 * occupancy snapshot exists yet), surfaced honestly as source "derived" so the
 * chart can label it rather than present a fabricated history.
 *
 * Money stays integer baisa throughout (§7); the ISO month key is normalised to a
 * first-of-month date so the chart can parse it.
 */

const EMPTY: AnalyticsData = {
  collections: [],
  occupancy: { points: [], source: "derived" },
  incomeByBuilding: [],
}

/** "YYYY-MM" from the precompute → "YYYY-MM-01", the first-of-month the chart keys on. */
const toMonthStart = (month: string): string => (/^\d{4}-\d{2}$/.test(month) ? `${month}-01` : month)

export const getDashboardAnalytics = async (
  filters: DashboardFilters = {}
): Promise<AnalyticsData> => {
  const supabase = await createServerSupabase()
  const m = await getDashboardMetrics(supabase)
  if (!m) return EMPTY

  // The period preset selects which precomputed monthly points to show. Both
  // bounds are inclusive local ISO days ("YYYY-MM-DD"); a point's month-start
  // ("YYYY-MM-01") is an ISO day too, so a lexical compare is a date compare.
  const inWindow = (monthStart: string): boolean =>
    (!filters.from || monthStart >= filters.from) && (!filters.to || monthStart <= filters.to)

  const collections = m.collectionsSeries
    .map((p) => ({
      month: toMonthStart(p.month),
      expectedBaisa: Number(p.expected_baisa),
      collectedBaisa: Number(p.collected_baisa),
    }))
    .filter((p) => inWindow(p.month))

  const occupancy = {
    points: m.occupancySeries
      .map((p) => ({
        month: toMonthStart(p.month),
        occupancyPercent: Number(p.occupancy_percent),
      }))
      .filter((p) => inWindow(p.month)),
    source: (m.occupancySeriesApproximated ? "derived" : "snapshot") as "derived" | "snapshot",
  }

  const incomeByBuilding = m.incomeByBuilding
    .filter((b) => !filters.building || b.building_id === filters.building)
    .map((b) => ({
      buildingId: b.building_id,
      nameEn: b.name_en,
      nameAr: b.name_ar ?? null,
      collectedBaisa: Number(b.collected_baisa),
    }))

  return { collections, occupancy, incomeByBuilding }
}
