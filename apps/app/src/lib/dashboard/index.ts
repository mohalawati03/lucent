/**
 * The step-6 dashboard data layer (§8.1), over the aggregates and RPCs in
 * migration 0015. Server-only query helpers: the UI bands import these and
 * render; none of this rounds money or scopes by org_id, RLS and the definer
 * RPCs do both.
 *
 *   getDashboardMetrics — Band 1 (KPI strip) + Band 3 (analytics), one cheap read
 *                         of the 15-minute precompute, manager+ (§13).
 *   getTaskQueue        — Band 2, the live task queue, staff-safe counts + a
 *                         manager's money totals (§8.1).
 *   getUpcoming         — Band 4, the live next-30-days list, manager+.
 */
export { getDashboardMetrics } from "./metrics"
export { getDashboardMetricsCached, getTaskQueueCached } from "./cached"
export { getDashboardAnalytics } from "./analytics"
export { getTaskQueue } from "./queue"
export { getUpcoming } from "./upcoming"
export type {
  AnalyticsBuildingIncome,
  AnalyticsData,
  AnalyticsOccupancyPoint,
  BuildingIncome,
  CollectionsPoint,
  DashboardFilters,
  DashboardMetrics,
  MonthlyCollection,
  OccupancyPoint,
  OccupancySource,
  OccupancyTrend,
  QueueKey,
  QueueRow,
  SparklinePoint,
  UpcomingData,
  UpcomingDay,
  UpcomingEntry,
  UpcomingKind,
} from "./types"
