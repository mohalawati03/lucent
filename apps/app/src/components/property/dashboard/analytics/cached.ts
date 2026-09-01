import { cache } from "react"

import { getDashboardAnalytics } from "@/lib/dashboard"

import type { AnalyticsData } from "./types"

/**
 * ONE READ, TWO CARDS.
 *
 * The three analytics cards used to be one component emitting three siblings
 * into one grid, which is what kept them on a single read of the precompute.
 * The founder's layout separates them: the bar chart and the donut are row 2,
 * and the occupancy trend now sits a row below the list cards — two grids, so
 * two components, so two calls.
 *
 * React's request-scoped `cache` makes that free again: both cards await the
 * same promise within one request and the precompute is read exactly once (§13),
 * exactly as `getDashboardMetricsCached` already does for the stat cards and the
 * greeting band.
 *
 * The arguments are the whole cache key, which is why the filters arrive as
 * three primitives rather than the object the reader takes — an object literal
 * is a new identity on every call and would defeat the memo.
 *
 * Nothing here widens what a role sees: it calls the same RLS-scoped reader,
 * under the caller's own session, with the same filters.
 */
export const getAnalyticsCached = cache(
  async (
    from?: string,
    to?: string,
    building?: string
  ): Promise<AnalyticsData> => getDashboardAnalytics({ from, to, building })
)
