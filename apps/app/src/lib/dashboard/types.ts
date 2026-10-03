/**
 * The typed shapes the step-6 dashboard (§8.1) reads. Money is integer baisa
 * throughout (§7): the top-level KPI figures arrive from PostgREST as strings
 * (bigint columns), and the figures embedded inside the precomputed JSONB series
 * arrive as JSON numbers — both are exact below 2^53, which every baisa figure in
 * this product is, and both are fed to lib/format.ts, which coerces either.
 *
 * Nothing here rounds or divides; formatting happens only at the presentation
 * layer through format.ts (§7, §14 rule 2).
 */

/** One month of Band 3's "expected vs collected" bar chart. Genuine ledger data. */
export type MonthlyCollection = {
  month: string // "YYYY-MM"
  expected_baisa: number
  collected_baisa: number
}

/** One month of Band 3's occupancy line. Approximated, see occupancySeriesApproximated. */
export type OccupancyPoint = {
  month: string // "YYYY-MM"
  occupancy_percent: number
}

/** One bar of Band 3's "income by building". Genuine, trailing twelve months. */
export type BuildingIncome = {
  building_id: string
  name_en: string
  name_ar: string
  collected_baisa: number
}

/** One point of the Band 1 "due this week" sparkline. */
export type SparklinePoint = {
  date: string // "YYYY-MM-DD"
  baisa: number
}

/**
 * The precomputed per-org summary (public.dashboard_org_metrics, migration 0015),
 * refreshed every 15 minutes. Read only by a manager or owner: RLS returns a
 * staff session no row, which is §8.1's "Staff see Band 2 only, no financial
 * totals" enforced at the database. A `_prev` figure is null until the refresh
 * job has kept history for ~30 days, so a comparison with no basis is absent
 * rather than invented.
 */
export type DashboardMetrics = {
  // Band 1 · KPI strip
  collectedThisMonthBaisa: string
  collectedLastMonthBaisa: string
  // Last month up to the same day of the month, the fair basis for the
  // collected-this-month delta (which is itself month-to-date). See migration 0016.
  collectedLastMonthToDateBaisa: string
  collectedPrevYearMonthBaisa: string
  outstandingBaisa: string
  outstandingPrevBaisa: string | null
  occupiedUnits: number
  totalUnits: number
  occupiedUnitsPrev: number | null
  dueWeekCount: number
  dueWeekBaisa: string
  // Band 3 · analytics
  collectionsSeries: MonthlyCollection[]
  occupancySeries: OccupancyPoint[]
  occupancySeriesApproximated: boolean
  incomeByBuilding: BuildingIncome[]
  // Band 1 · sparkline
  dueWeekSeries: SparklinePoint[]
  refreshedAt: string
}

/**
 * The six Band 2 task-queue rows (§8.1), in urgency order top to bottom: bounced
 * cheques and overdue rent always sit above expiring contracts and vacancies.
 */
export type QueueKey =
  | "bounced_cheques"
  | "overdue_rent"
  | "ready_to_deposit"
  | "contracts_expiring"
  | "maintenance_open"
  | "units_vacant"
  // 0064: the owner's own bill — the live count has fallen into a dearer
  // bracket, and the next 1st's count will raise the per-unit rate
  | "rate_rise"
  // 0066: the ramp-up offer ends within 30 days, and the bill goes to full price
  | "ramp_ending"

/**
 * One queue row: a count, the money total behind it when the row carries money
 * and the reader is a manager (null for staff, and null on the rows that have no
 * money), and the filtered list the count links into. `href` is null where the
 * caller's role has no screen for the destination (the overdue-rent filter is a
 * financial view, manager+), which the UI renders as a plain counted row rather
 * than a link the table would refuse.
 */
export type QueueRow = {
  key: QueueKey
  count: number
  totalBaisa: number | null
  href: string | null
  /** Extra message values a row needs beyond its count (rate_rise: units, rate, an ISO date). */
  params?: Record<string, string>
}

/**
 * The global dashboard filters (§8.1 "date range and building, applied to all
 * four bands"). In step 6 the building filter narrows the live Band 4 upcoming
 * list and the Band 3 income-by-building breakdown; the twelve-month collections
 * and occupancy series are fixed trailing windows and ignore the date range, as
 * the analytics contract states.
 */
export type DashboardFilters = {
  building?: string
  from?: string
  to?: string
}

// ── Band 3 · the analytics shape the charts consume ──────────────────────────

/** One month of the collections comparison. `month` is the ISO first-of-month. */
export type CollectionsPoint = {
  month: string // "YYYY-MM-01"
  expectedBaisa: number
  collectedBaisa: number
}

export type AnalyticsOccupancyPoint = {
  month: string // "YYYY-MM-01"
  occupancyPercent: number
}

/** "snapshot" = real per-month occupancy; "derived" = approximated (§8.1, honest). */
export type OccupancySource = "snapshot" | "derived"

export type OccupancyTrend = {
  points: AnalyticsOccupancyPoint[]
  source: OccupancySource
}

export type AnalyticsBuildingIncome = {
  buildingId: string
  nameEn: string
  nameAr: string | null
  collectedBaisa: number
}

export type AnalyticsData = {
  collections: CollectionsPoint[]
  occupancy: OccupancyTrend
  incomeByBuilding: AnalyticsBuildingIncome[]
}

// ── Band 4 · the upcoming shape, grouped by day ──────────────────────────────

export type UpcomingKind = "cheque" | "contract" | "rent"

export type UpcomingEntry = {
  kind: UpcomingKind
  count: number
  amountBaisa: number | string | null
}

/** One calendar day that has at least one obligation, ISO "YYYY-MM-DD". */
export type UpcomingDay = {
  date: string
  entries: UpcomingEntry[]
}

export type UpcomingData = {
  days: UpcomingDay[]
}
