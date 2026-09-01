/**
 * The Band 3 (analytics) data contract. These charts read from the dashboard
 * aggregate layer (`@/lib/dashboard`, built alongside this) rather than issuing
 * their own queries: the heavy 12-month rollups are precomputed and refreshed
 * on a schedule (§13), the chart only draws what it is handed. Money stays as
 * bigint baisa the whole way and is only ever turned into text through
 * `lib/format.ts` (§7); nothing here divides by 1000 or rounds.
 *
 * `@/lib/dashboard` must export:
 *   getDashboardAnalytics(filters: DashboardFilters): Promise<AnalyticsData>
 * returning exactly this shape (or a structurally-identical one).
 */

/** The global dashboard filters, applied to all four bands (§8.1). The 12-month
 *  collections and occupancy series ignore the date range (they are fixed
 *  trailing windows); the building filter and the income period narrow the
 *  income-by-building breakdown. */
export type DashboardFilters = {
  building?: string
  from?: string
  to?: string
}

/** One month of the collections comparison. `month` is the ISO first-of-month
 *  ("2026-08-01"), used to key and sort; both figures are baisa. */
export type CollectionsPoint = {
  month: string
  expectedBaisa: number | string
  collectedBaisa: number | string
}

/** One month of the occupancy trend. `occupancyPercent` is a whole 0–100. */
export type OccupancyPoint = {
  month: string
  occupancyPercent: number
}

/**
 * Where the occupancy history genuinely comes from, stated honestly (§8.1: do
 * not fabricate history that does not exist). "snapshot" = real per-month
 * occupancy captured by the precompute job; "derived" = approximated from
 * contract start/end overlap against the unit count. The chart labels which.
 */
export type OccupancySource = "snapshot" | "derived"

export type OccupancyTrend = {
  points: OccupancyPoint[]
  source: OccupancySource
}

/** Collected income for one building over the chosen period (baisa). */
export type BuildingIncome = {
  buildingId: string
  nameEn: string
  nameAr: string | null
  collectedBaisa: number | string
}

export type AnalyticsData = {
  /** Trailing 12 months, ascending by month. Earlier months may be thin. */
  collections: CollectionsPoint[]
  occupancy: OccupancyTrend
  /** Descending by collected income. */
  incomeByBuilding: BuildingIncome[]
}
