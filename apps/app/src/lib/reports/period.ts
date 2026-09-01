/**
 * Period parsing shared by every report page, the PDF route and the Excel
 * action, so a report, its download and its sheet all answer for the same
 * window. A date filter is validated the way the owner-statement route validates
 * its own (§8.9): a malformed value falls back to a sensible default rather than
 * erroring, and a reversed range is a typo to swap, not a query for nothing.
 */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export const isValidDate = (value: string | null | undefined): value is string =>
  !!value && DATE_RE.test(value) && !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime())

/** First and last day of the current calendar month, the default report period. */
export const currentMonth = (): { from: string; to: string } => {
  const now = new Date()
  const y = now.getUTCFullYear()
  const m = now.getUTCMonth()
  const first = new Date(Date.UTC(y, m, 1))
  const last = new Date(Date.UTC(y, m + 1, 0))
  return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) }
}

export type Period = { from: string; to: string }

/** Resolve a from/to pair from raw query values, defaulting to the current month. */
export const resolvePeriod = (
  rawFrom: string | null | undefined,
  rawTo: string | null | undefined
): Period => {
  const fallback = currentMonth()
  let from = isValidDate(rawFrom) ? rawFrom : fallback.from
  let to = isValidDate(rawTo) ? rawTo : fallback.to
  if (from > to) [from, to] = [to, from]
  return { from, to }
}

/**
 * The received_at window for a payments query: received_at is a timestamptz, so
 * a period of dates becomes [from 00:00, to+1 day 00:00). Returned as ISO
 * instants the query hands straight to gte/lt.
 */
export const receivedAtBounds = (period: Period): { gte: string; lt: string } => {
  const start = new Date(`${period.from}T00:00:00Z`)
  const endExclusive = new Date(`${period.to}T00:00:00Z`)
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1)
  return { gte: start.toISOString(), lt: endExclusive.toISOString() }
}

/** The YYYY-MM bucket a date string falls in. */
export const monthKey = (isoDate: string): string => isoDate.slice(0, 7)
