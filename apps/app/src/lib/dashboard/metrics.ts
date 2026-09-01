import type { createServerSupabase } from "@/lib/supabase/server"

import type {
  BuildingIncome,
  DashboardMetrics,
  MonthlyCollection,
  OccupancyPoint,
  SparklinePoint,
} from "./types"

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>

/**
 * The one cheap read behind Band 1 (KPI strip) and Band 3 (analytics): a single
 * row from the precomputed summary (public.dashboard_org_metrics, migration
 * 0015), instead of six aggregate scans on every dashboard load (§13, budget <1s).
 *
 * Scoped by RLS to the caller's organisation and to a manager-or-owner role, so
 * this returns null for a staff session BY POLICY, not by a check here — the
 * §8.1 rule that staff see no financial totals is the database's, and the caller
 * simply renders Band 2 alone when this is null. It is also null on an
 * organisation the 15-minute job has not populated yet; the caller shows the
 * strip empty rather than failing.
 *
 * No org_id filter is passed: RLS derives it from the session (§4). The bigint
 * baisa columns arrive as strings and are handed to format.ts untouched (§7).
 */
export const getDashboardMetrics = async (
  supabase: Supabase
): Promise<DashboardMetrics | null> => {
  const { data, error } = await supabase
    .from("dashboard_org_metrics")
    .select(
      "collected_this_month_baisa, collected_last_month_baisa, collected_last_month_to_date_baisa, " +
        "collected_prev_year_month_baisa, " +
        "outstanding_baisa, outstanding_prev_baisa, occupied_units, total_units, occupied_units_prev, " +
        "due_week_count, due_week_baisa, collections_series, occupancy_series, " +
        "occupancy_series_approximated, income_by_building, due_week_series, refreshed_at"
    )
    .maybeSingle()

  if (error) {
    // A failed read is not "no data": say nothing and let the caller show the
    // skeleton rather than a wrong zero (§12 errors say what happened; here the
    // band simply does not render).
    console.error("[dashboard:metrics]", error.message)
    return null
  }
  if (!data) return null

  const row = data as unknown as Record<string, unknown>

  return {
    collectedThisMonthBaisa: String(row.collected_this_month_baisa ?? "0"),
    collectedLastMonthBaisa: String(row.collected_last_month_baisa ?? "0"),
    collectedLastMonthToDateBaisa: String(row.collected_last_month_to_date_baisa ?? "0"),
    collectedPrevYearMonthBaisa: String(row.collected_prev_year_month_baisa ?? "0"),
    outstandingBaisa: String(row.outstanding_baisa ?? "0"),
    outstandingPrevBaisa:
      row.outstanding_prev_baisa == null ? null : String(row.outstanding_prev_baisa),
    occupiedUnits: Number(row.occupied_units ?? 0),
    totalUnits: Number(row.total_units ?? 0),
    occupiedUnitsPrev: row.occupied_units_prev == null ? null : Number(row.occupied_units_prev),
    dueWeekCount: Number(row.due_week_count ?? 0),
    dueWeekBaisa: String(row.due_week_baisa ?? "0"),
    collectionsSeries: (row.collections_series as MonthlyCollection[] | null) ?? [],
    occupancySeries: (row.occupancy_series as OccupancyPoint[] | null) ?? [],
    occupancySeriesApproximated: Boolean(row.occupancy_series_approximated ?? true),
    incomeByBuilding: (row.income_by_building as BuildingIncome[] | null) ?? [],
    dueWeekSeries: (row.due_week_series as SparklinePoint[] | null) ?? [],
    refreshedAt: String(row.refreshed_at ?? ""),
  }
}
