import { createServerSupabase } from "@/lib/supabase/server"

import type { DashboardFilters, UpcomingData, UpcomingEntry } from "./types"

/**
 * Band 4, "Upcoming — next 30 days, by date" (§8.1). Read LIVE through
 * public.dashboard_upcoming() (migration 0015): one row per day in the window
 * that has any activity, which this groups into the per-day entry list the band
 * renders (a cheque line, a contract-ending line, a rent line — each present only
 * when its count is non-zero; a contract ending carries no money).
 *
 * Manager-or-owner only — Band 4 is not part of the staff view — which the RPC
 * enforces by restating the role gate in its definer body; the band is mounted
 * for managers and owners alone. The global building filter (§8.1) is passed
 * through to the RPC, which scopes it inside the caller's own organisation. The
 * bigint baisa figures arrive as strings and go to format.ts untouched (§7).
 *
 * Takes only the filters (this owns its request-scoped client), matching the band.
 */
export const getUpcoming = async (filters: DashboardFilters = {}): Promise<UpcomingData> => {
  const supabase = await createServerSupabase()

  const { data, error } = await supabase.rpc("dashboard_upcoming", {
    p_days: 30,
    p_building_id: filters.building ?? null,
  })
  if (error) throw new Error(error.message)

  const rows = (Array.isArray(data) ? data : []) as {
    on_date: string
    cheque_count: number
    cheque_baisa: number | string
    contract_ends_count: number
    rent_count: number
    rent_baisa: number | string
  }[]

  const days = rows
    .map((r) => {
      const entries: UpcomingEntry[] = []
      if (Number(r.cheque_count) > 0) {
        entries.push({ kind: "cheque", count: Number(r.cheque_count), amountBaisa: r.cheque_baisa })
      }
      if (Number(r.contract_ends_count) > 0) {
        entries.push({ kind: "contract", count: Number(r.contract_ends_count), amountBaisa: null })
      }
      if (Number(r.rent_count) > 0) {
        entries.push({ kind: "rent", count: Number(r.rent_count), amountBaisa: r.rent_baisa })
      }
      return { date: r.on_date, entries }
    })
    .filter((day) => day.entries.length > 0)

  return { days }
}
