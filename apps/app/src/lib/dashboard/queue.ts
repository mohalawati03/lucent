import type { createServerSupabase } from "@/lib/supabase/server"

import type { QueueKey, QueueRow } from "./types"

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>

/**
 * Band 2, the task queue (§8.1) — "the most important thing on the page", read
 * LIVE on every load so a row leaves the queue the moment the work is done, never
 * from the 15-minute snapshot (§13 "the task queue read live").
 *
 * ── the staff read boundary, and why the counts come from an RPC ─────────────
 *
 * After migration 0011 a staff token cannot SELECT cheques or rent_charges at
 * all, so a direct client query for bounced cheques / overdue rent / ready-to-
 * deposit returns zero rows to staff, silently. So the counts come from
 * public.dashboard_queue_counts() (migration 0015): a SECURITY DEFINER function
 * that reads those tables as its owner and returns only the six integer counts,
 * scoped to app.current_org_id() and gated to a property staff-or-above role. It
 * returns a number, never a row and never a baisa figure, which is §8.1's "no
 * financial totals" for staff kept while the staff queue still works.
 *
 * The money total per money-bearing row is a separate manager-only call,
 * public.dashboard_queue_totals(), so a staff session is handed no money at all.
 * The caller passes isManager (from hasProductRole) and the totals are fetched
 * only then.
 *
 * The rows are returned in the urgency order §8.1 fixes: bounced cheques and
 * overdue rent always above expiring contracts and vacancies.
 */

/**
 * Urgency order, top to bottom (§8.1) — the rows the counts RPC answers; the
 * owner's rate warning (0064) is placed among them apart, after the money rows.
 */
const ORDER: Exclude<QueueKey, "rate_rise" | "ramp_ending">[] = [
  "bounced_cheques",
  "overdue_rent",
  "ready_to_deposit",
  "contracts_expiring",
  "maintenance_open",
  "units_vacant",
]

/**
 * Each row's filtered list (§8.1 "Every number is clickable and opens the
 * filtered list behind it" — and it opens EXACTLY the counted set, not a
 * superset).
 *
 * overdue_rent opens the contracts list narrowed to contracts carrying overdue
 * charges (?overdue=1, the phase-3 lists filter) — for MANAGERS only: that
 * filtered view surfaces which contracts are behind, a financial reading the
 * table denies staff, so a staff session gets the count with no link (the same
 * RLS-honesty rule the money totals follow), applied in getTaskQueue below.
 *
 * Three links carry an extra filter so the destination matches the count exactly,
 * because the raw status alone is a superset of what the queue counts:
 *
 *   • ready_to_deposit counts pending cheques already DUE (due_date <= today), so
 *     the link adds ?ready=1 — a plain ?status=pending also lists future
 *     post-dated cheques that are not yet ready.
 *   • units_vacant counts units vacant for OVER 30 days (vacant_since <=
 *     today - 30), so the link adds ?over30=1 — a plain ?status=vacant lists every
 *     vacancy including yesterday's.
 *   • contracts_expiring counts status='expiring' OR still-active contracts ending
 *     within 30 days (the count leads the daily transition job so it never lags),
 *     so the link uses ?expiring=soon — the list applies that same OR, where a
 *     plain ?status=expiring shows only rows the job has already transitioned.
 */
const HREF: Record<QueueKey, string | null> = {
  // 0064/0066: the owner's Subscription tab, where the meter and the warnings live
  rate_rise: "/settings/subscription",
  ramp_ending: "/settings/subscription",
  bounced_cheques: "/cheques?status=bounced",
  overdue_rent: "/contracts?overdue=1",
  ready_to_deposit: "/cheques?status=pending&ready=1",
  contracts_expiring: "/contracts?expiring=soon",
  // maintenance_open counts status in (open, assigned, in_progress) (0015:516),
  // so the link carries ?status=active — the list resolves that to exactly those
  // three, per the "opens exactly the counted set" rule above.
  maintenance_open: "/maintenance?status=active",
  units_vacant: "/units?status=vacant&over30=1",
}

type CountsRow = {
  bounced_cheques: number
  overdue_rent: number
  ready_to_deposit: number
  contracts_expiring: number
  maintenance_open: number
  units_vacant: number
}

type TotalsRow = {
  bounced_baisa: number | string
  overdue_baisa: number | string
  ready_to_deposit_baisa: number | string
}

/** Which queue rows carry money, and where that money lives in the totals row. */
const TOTAL_OF: Partial<Record<QueueKey, keyof TotalsRow>> = {
  bounced_cheques: "bounced_baisa",
  overdue_rent: "overdue_baisa",
  ready_to_deposit: "ready_to_deposit_baisa",
}

/** 0064/0066's public.subscription_meter(), the fields the warnings need. */
type MeterRow = {
  rate_rise: boolean
  live_active: number
  next_rate_baisa: number
  next_count_on: string
  ramp_active?: boolean
  ramp_days_left?: number | null
  ramp_full_price_from?: string | null
  ramp_month_now?: number | null
  ramp_month_after?: number | null
}

/**
 * The owner's billing warnings, read from one meter: the rate about to rise
 * (0064 §3.3 — the live count has fallen into a dearer bracket) and the
 * ramp-up offer ending within 30 days (0066 — a bill that doubles without
 * warning is how a client is lost in month four). Owner only — the
 * subscription is the owner's — and a failed or older read adds no row.
 * Amounts travel as baisa strings; the surface formats them.
 */
const ownerBillingRows = async (supabase: Supabase): Promise<QueueRow[]> => {
  const { data, error } = await supabase.rpc("subscription_meter")
  const meter = (data as MeterRow | null) ?? null
  if (error || !meter) return []
  const rows: QueueRow[] = []
  if (meter.ramp_active && meter.ramp_full_price_from && Number(meter.ramp_days_left) <= 30) {
    rows.push({
      key: "ramp_ending",
      count: 1,
      totalBaisa: null,
      href: HREF.ramp_ending,
      params: {
        date: meter.ramp_full_price_from,
        afterBaisa: String(Number(meter.ramp_month_after ?? 0)),
        nowBaisa: String(Number(meter.ramp_month_now ?? 0)),
      },
    })
  }
  if (meter.rate_rise) {
    rows.push({
      key: "rate_rise",
      count: 1,
      totalBaisa: null,
      href: HREF.rate_rise,
      params: {
        units: String(Number(meter.live_active)),
        rate: String(Number(meter.next_rate_baisa)),
        date: meter.next_count_on,
      },
    })
  }
  return rows
}

export const getTaskQueue = async (
  supabase: Supabase,
  options: { isManager: boolean; isOwner?: boolean }
): Promise<QueueRow[]> => {
  const { data: countsData, error: countsError } = await supabase.rpc("dashboard_queue_counts")
  if (countsError) throw new Error(countsError.message)

  const counts = (Array.isArray(countsData) ? countsData[0] : countsData) as CountsRow | null
  if (!counts) return []

  let totals: TotalsRow | null = null
  if (options.isManager) {
    const { data: totalsData, error: totalsError } = await supabase.rpc("dashboard_queue_totals")
    if (totalsError) throw new Error(totalsError.message)
    totals = (Array.isArray(totalsData) ? totalsData[0] : totalsData) as TotalsRow | null
  }

  const rows: QueueRow[] = ORDER.map((key) => {
    const totalKey = TOTAL_OF[key]
    const totalBaisa =
      options.isManager && totals && totalKey ? Number(totals[totalKey] ?? 0) : null
    // Money-bearing destinations are financial views staff cannot open:
    // /cheques is manager+ outright (staff hold no SELECT on cheques
    // after 0011) and the overdue contracts view is a financial reading. So for
    // every money-bearing row (exactly the TOTAL_OF keys) staff keep the count
    // with no link, managers get the link — the same RLS-honesty rule the money
    // totals follow.
    const href = totalKey && !options.isManager ? null : HREF[key]
    return {
      key,
      count: Number(counts[key] ?? 0),
      totalBaisa,
      href,
    }
  })

  // The owner's warnings rank after the two problems already costing money
  // (bounced cheques, overdue rent): each is a deadline, not yet a loss.
  if (options.isOwner) {
    rows.splice(2, 0, ...(await ownerBillingRows(supabase)))
  }
  return rows
}
