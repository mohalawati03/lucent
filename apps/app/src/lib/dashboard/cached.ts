import { cache } from "react"

import { createServerSupabase } from "@/lib/supabase/server"

import { getDashboardMetrics } from "./metrics"
import { getTaskQueue } from "./queue"
import type { DashboardMetrics, QueueRow } from "./types"

/**
 * Request-scoped memoisation for the two reads the dashboard now makes from more
 * than one place (§13: the page's budget is < 1.5s, and a warm greeting is not
 * worth a second round trip).
 *
 * Phase 6 gave the Overview a greeting band that names what needs attention
 * today. It wants the same live queue Band 2 renders, and the same precomputed
 * metrics Band 1 renders — but each band streams behind its OWN Suspense
 * boundary, so they cannot simply pass props to each other. React's `cache`
 * dedupes across those boundaries within a single request: the RPC is issued
 * once and both bands read the same promise.
 *
 * The arguments are the whole cache key, which is why `isManager` is a plain
 * boolean here rather than the options object getTaskQueue takes — an object
 * literal is a new identity on every call and would defeat the memo.
 *
 * Nothing here widens what a role sees: both helpers call the same RLS-scoped
 * readers as before, under the caller's own session.
 */

export const getDashboardMetricsCached = cache(
  async (): Promise<DashboardMetrics | null> => {
    const supabase = await createServerSupabase()
    return getDashboardMetrics(supabase)
  }
)

export const getTaskQueueCached = cache(
  async (isManager: boolean, isOwner = false): Promise<QueueRow[]> => {
    const supabase = await createServerSupabase()
    return getTaskQueue(supabase, { isManager, isOwner })
  }
)
