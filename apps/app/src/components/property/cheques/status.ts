/**
 * The cheque lifecycle, shared by the list, the calendar and the detail (§8.2).
 * The seven states are the live `cheque_status` enum (0003); this module owns
 * the ordered set for filters and, crucially, the DERIVED signals the raw status
 * cannot carry on its own: a `pending`/`deposited` cheque whose due date has
 * passed is money the office has not collected (overdue), and one due within the
 * week is the 7-day alert (§8.2). Those are computed here, never stored, so the
 * list, calendar and detail all read the same rule.
 *
 * Kept free of "use client" and of any React import so a server page and a
 * client table can both import the constants and the helpers.
 */

export const chequeStatuses = [
  "pending",
  "deposited",
  "cleared",
  "bounced",
  "replaced",
  "returned",
  "cancelled",
] as const

export type ChequeStatus = (typeof chequeStatuses)[number]

/** The two states in which a cheque is still expected to clear (0004 partial index). */
export const OPEN_STATUSES: readonly ChequeStatus[] = ["pending", "deposited"]

const startOfToday = (): number => {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
}

/** A local YYYY-MM-DD, no timezone shift, for date comparisons and cursors. */
export const isoDay = (date: Date): string => {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, "0")
  const d = String(date.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

/** Whole days from today to a due date; negative once the date is past. Mirrors
 *  lib/format.daysUntil but pinned to local midnight so "due tomorrow" is exact. */
export const daysToDue = (dueDate: string): number => {
  const due = new Date(`${dueDate}T00:00:00`)
  if (Number.isNaN(due.getTime())) return Number.NaN
  return Math.round((due.getTime() - startOfToday()) / 86_400_000)
}

/**
 * The one derived signal every surface marks on. `open` means still expected to
 * clear; `overdue` is an open cheque past its due date (uncollected money, the
 * real risk); `bounced` speaks for itself. These three, plus a plain `cleared`
 * and the terminal states, decide colour and icon everywhere. "Only problems get
 * colour" (§8.4.1): a healthy cheque stays quiet.
 */
export type ChequeSignal =
  | "overdue"
  | "bounced"
  | "dueTomorrow"
  | "dueSoon"
  | "cleared"
  | "open"
  | "quiet"

export const chequeSignal = (status: string, dueDate: string): ChequeSignal => {
  if (status === "bounced") return "bounced"
  if (status === "cleared") return "cleared"
  if ((OPEN_STATUSES as readonly string[]).includes(status)) {
    const d = daysToDue(dueDate)
    if (!Number.isNaN(d)) {
      if (d < 0) return "overdue"
      if (d === 1 || d === 0) return "dueTomorrow"
      if (d <= 7) return "dueSoon"
    }
    return "open"
  }
  // replaced / returned / cancelled: history, no action.
  return "quiet"
}

/** Does this cheque need a person to act? Drives the alerts band and the calendar mark. */
export const isAttention = (status: string, dueDate: string): boolean => {
  const s = chequeSignal(status, dueDate)
  return s === "bounced" || s === "overdue"
}

/** The alerts buckets (§8.2). A cheque falls in at most one, most-urgent first. */
export type DueBucket = "overdue" | "tomorrow" | "week" | null

export const dueBucket = (status: string, dueDate: string): DueBucket => {
  if (!(OPEN_STATUSES as readonly string[]).includes(status)) return null
  const d = daysToDue(dueDate)
  if (Number.isNaN(d)) return null
  if (d < 0) return "overdue"
  if (d <= 1) return "tomorrow"
  if (d <= 7) return "week"
  return null
}
