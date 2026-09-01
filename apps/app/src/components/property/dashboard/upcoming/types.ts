/**
 * The Band 4 (upcoming) data contract. The next 30 days of dated obligations,
 * grouped by day, read LIVE (not from the precompute) so a resolved item drops
 * off immediately (§8.1, §13). Money stays baisa; the component formats it.
 *
 * `@/lib/dashboard` must export:
 *   getUpcoming(filters: DashboardFilters): Promise<UpcomingData>
 */

import type { DashboardFilters } from "../analytics/types"

export type { DashboardFilters }

/** The three things that fall due in the window. Cheques and rent carry a
 *  money total; a contract ending does not, so its amount is null. */
export type UpcomingKind = "cheque" | "contract" | "rent"

export type UpcomingEntry = {
  kind: UpcomingKind
  count: number
  amountBaisa: number | string | null
}

/** One calendar day that has at least one obligation. `date` is ISO
 *  ("2026-08-12"). Days with nothing due are omitted, not rendered empty. */
export type UpcomingDay = {
  date: string
  entries: UpcomingEntry[]
}

export type UpcomingData = {
  /** Ascending by date, only days with items, within the next 30 days. */
  days: UpcomingDay[]
}
