/**
 * Short-term lets (phase 3, founder item #9): hourly, daily and weekly terms
 * beside the recurring engine in ./generate — which this module deliberately
 * does NOT touch or import from beyond its row types. Short lets are paid
 * upfront, so a short-term contract produces exactly ONE charge:
 *
 *     amount_baisa = rate_baisa x count      (exact integer arithmetic, §7)
 *
 * never a float, never a proration, never the monthly scheduler. rent_baisa on
 * a short-term contract stores the RATE PER PERIOD (per hour / day / week),
 * mirroring how the recurring engine stores the monthly rent.
 *
 * Dates follow the same UTC discipline as generate.ts. end_date is the
 * CHECKOUT DAY, the day the unit is handed back:
 *
 *   - daily : start + count days          (1 night booked on the 12th ends the 13th)
 *   - weekly: start + 7 x count days
 *   - hourly: start + 1 day, with check-in/check-out times carried on the
 *             contract row (a run past midnight simply wraps the clock)
 *
 * so even the shortest let satisfies both DB CHECKs — contracts
 * (end_date > start_date) and rent_charges (period_end > period_start), with
 * period_end = end_date. No cheques: a short let never carries a cheque book.
 *
 * Pure, no I/O, no app imports: the form previews with it, the server action
 * commits with it, and the PGlite suite pins its arithmetic by relative path.
 */

import type { GeneratedCharge, GeneratedSchedule } from "./generate"

export type ShortTermFrequency = "hourly" | "daily" | "weekly"

export const SHORT_TERM_FREQUENCIES = ["hourly", "daily", "weekly"] as const

export const isShortTermFrequency = (value: string): value is ShortTermFrequency =>
  (SHORT_TERM_FREQUENCIES as readonly string[]).includes(value)

/** Days of occupancy each period spans; hourly occupies within a single day. */
const DAYS_PER_PERIOD: Record<ShortTermFrequency, number> = {
  hourly: 0,
  daily: 1,
  weekly: 7,
}

export type ShortTermInput = {
  /** Check-in day, inclusive, "YYYY-MM-DD". */
  startDate: string
  /** The rate PER PERIOD (per hour/day/week) in integer baisa. */
  rateBaisa: number
  frequency: ShortTermFrequency
  /** How many hours/days/weeks are booked. */
  count: number
  /** Hourly only: check-in time "HH:MM". */
  startTime?: string | null
}

/** The recurring engine's schedule shape plus the derived contract term, so the
 *  preview panel and the commit path treat both engines as one vocabulary. */
export type ShortTermSchedule = GeneratedSchedule & {
  /** The checkout day, what contracts.end_date stores. */
  endDate: string
  /** Hourly only, else null: check-in time as given. */
  startTime: string | null
  /** Hourly only, else null: startTime + count hours, wrapping midnight. */
  endTime: string | null
}

// ── UTC date arithmetic, local so the module stays dependency-free ───────────

const DAY_MS = 86_400_000

const parseIso = (value: string): Date => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) throw new RangeError(`not a YYYY-MM-DD date: ${value}`)
  const [, y, m, d] = match
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)))
  if (
    date.getUTCFullYear() !== Number(y) ||
    date.getUTCMonth() !== Number(m) - 1 ||
    date.getUTCDate() !== Number(d)
  ) {
    throw new RangeError(`not a real calendar date: ${value}`)
  }
  return date
}

const toIso = (date: Date): string => date.toISOString().slice(0, 10)

const addDays = (date: Date, days: number): Date =>
  new Date(date.getTime() + days * DAY_MS)

const parseTime = (value: string): number => {
  const match = /^(\d{2}):(\d{2})$/.exec(value)
  if (!match) throw new RangeError(`not a HH:MM time: ${value}`)
  const minutes = Number(match[1]) * 60 + Number(match[2])
  if (Number(match[1]) > 23 || Number(match[2]) > 59) {
    throw new RangeError(`not a real time of day: ${value}`)
  }
  return minutes
}

const toTime = (minutes: number): string => {
  const clock = ((minutes % 1440) + 1440) % 1440
  const h = String(Math.floor(clock / 60)).padStart(2, "0")
  const m = String(clock % 60).padStart(2, "0")
  return `${h}:${m}`
}

/**
 * The single upfront charge a short let implies. Throws RangeError on inputs
 * the contract table would reject anyway (a non-positive or non-integer rate
 * or count, an hourly let without a check-in time), so a caller that skipped
 * Zod still cannot mint a nonsense ledger.
 */
export const generateShortTermSchedule = (input: ShortTermInput): ShortTermSchedule => {
  const start = parseIso(input.startDate)
  const { rateBaisa, count, frequency } = input

  if (!Number.isInteger(rateBaisa) || rateBaisa <= 0) {
    throw new RangeError("rateBaisa must be a positive integer")
  }
  if (!Number.isInteger(count) || count <= 0) {
    throw new RangeError("count must be a positive integer")
  }
  if (!isShortTermFrequency(frequency)) {
    throw new RangeError(`not a short-term frequency: ${frequency}`)
  }

  let startTime: string | null = null
  let endTime: string | null = null
  if (frequency === "hourly") {
    if (!input.startTime) {
      throw new RangeError("an hourly let requires a check-in time")
    }
    const startMinutes = parseTime(input.startTime)
    startTime = toTime(startMinutes)
    endTime = toTime(startMinutes + count * 60)
  }

  // Checkout day: hourly is same-day occupancy handed back by the next day.
  const occupancyDays = frequency === "hourly" ? 1 : DAYS_PER_PERIOD[frequency] * count
  const end = addDays(start, occupancyDays)

  // The exact upfront total. Integer x integer stays exact well past any
  // realistic rent; the guard keeps a typo from silently losing precision.
  const totalBaisa = rateBaisa * count
  if (!Number.isSafeInteger(totalBaisa)) {
    throw new RangeError("rate x count exceeds exact integer range")
  }

  const charge: GeneratedCharge = {
    index: 0,
    periodStart: toIso(start),
    periodEnd: toIso(end),
    dueDate: toIso(start),
    amountBaisa: totalBaisa,
    chequeIndex: null,
  }

  return {
    charges: [charge],
    cheques: [],
    totalBaisa,
    periodCount: 1,
    chequeCount: 0,
    endDate: toIso(end),
    startTime,
    endTime,
  }
}
