/**
 * The period presets the dashboard filter offers, resolved to a from/to window
 * server-side. Defined HERE, a server-safe module, rather than in the client
 * filter component: a plain const exported from a "use client" module becomes a
 * client reference when a Server Component imports it, so `DASHBOARD_PERIODS.includes`
 * threw "not a function" and every ?period= selection 500'd — which is why the
 * global filter appeared to "drive nothing". The client filter imports it back.
 */
export const DASHBOARD_PERIODS = [
  "thisMonth",
  "lastMonth",
  "last3Months",
  "last12Months",
  "thisYear",
] as const

export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number]

/**
 * WHAT THE DASHBOARD OPENS ON.
 *
 * It used to open on "thisMonth", and that made the collections card look
 * broken on first load: the period windows the precomputed monthly series, so
 * a one-month window is ONE bar standing alone in an 816px chart. The founder's
 * reference draws that card full — seven columns across it — so the dashboard
 * now opens on the trailing twelve months, which is also the widest range the
 * precompute holds and the range the chart's own selector already offers.
 *
 * Only the DEFAULT moved. Every preset still resolves to exactly the window it
 * always did, and a reader who picks "This month" still gets this month.
 */
export const DEFAULT_PERIOD: DashboardPeriod = "last12Months"

const iso = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`

/** Narrow an untrusted ?period= to a known preset, defaulting to DEFAULT_PERIOD. */
export const parsePeriod = (raw: string | undefined): DashboardPeriod =>
  raw && (DASHBOARD_PERIODS as readonly string[]).includes(raw)
    ? (raw as DashboardPeriod)
    : DEFAULT_PERIOD

/**
 * A preset to an inclusive local date window. Deterministic and computed on the
 * server so the dashboard bands and the list pages they link into agree on the
 * boundary regardless of the reader's clock skew.
 */
export const resolvePeriod = (period: DashboardPeriod): { from: string; to: string } => {
  const now = new Date()
  const y = now.getFullYear()
  const m = now.getMonth()
  const endOfMonth = new Date(y, m + 1, 0)

  switch (period) {
    case "lastMonth":
      return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) }
    case "last3Months":
      return { from: iso(new Date(y, m - 2, 1)), to: iso(endOfMonth) }
    case "last12Months":
      return { from: iso(new Date(y, m - 11, 1)), to: iso(endOfMonth) }
    case "thisYear":
      return { from: iso(new Date(y, 0, 1)), to: iso(new Date(y, 11, 31)) }
    case "thisMonth":
    default:
      return { from: iso(new Date(y, m, 1)), to: iso(endOfMonth) }
  }
}

/**
 * The global filter state read from the URL search params (§8.1). `period` and
 * `building` drive the filter UI; `bandFilters` is the shape the analytics and
 * upcoming bands consume (building optional, plus the resolved from/to window).
 * Bands 1 and 2 read the whole-org precompute and are not narrowed by these.
 */
export const resolveFilters = (params: { period?: string; building?: string }) => {
  const period = parsePeriod(params.period)
  const { from, to } = resolvePeriod(period)
  const building = params.building ?? ""
  return {
    period,
    building,
    bandFilters: { from, to, building: building || undefined },
  }
}
