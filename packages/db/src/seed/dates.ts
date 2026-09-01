const DAY_MS = 86_400_000

/**
 * Everything is computed in UTC. The demo org lives in Asia/Muscat, but a
 * seed that reads the host machine's timezone produces a different world on a
 * laptop in Muscat than in CI, and "off by one day" bugs in rent schedules are
 * miserable to chase. Presentation converts; the seed does not.
 */
export const utcDay = (value: Date | string): Date => {
  const date = typeof value === "string" ? new Date(`${value}T00:00:00Z`) : value
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  )
}

export const addDays = (date: Date, days: number): Date =>
  new Date(date.getTime() + days * DAY_MS)

/** Clamps to the last day of the target month, so 31 Jan + 1 month is 28 Feb. */
export const addMonths = (date: Date, months: number): Date => {
  const year = date.getUTCFullYear()
  const month = date.getUTCMonth() + months
  const day = date.getUTCDate()
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return new Date(Date.UTC(year, month, Math.min(day, lastDay)))
}

export const daysBetween = (from: Date, to: Date): number =>
  Math.round((utcDay(to).getTime() - utcDay(from).getTime()) / DAY_MS)

/** date column value. */
export const isoDate = (date: Date): string => date.toISOString().slice(0, 10)

/** timestamptz column value, pinned to an office hour so lists read plausibly. */
export const isoStamp = (date: Date, hour = 9, minute = 30): string =>
  new Date(utcDay(date).getTime() + hour * 3_600_000 + minute * 60_000).toISOString()

export const startOfMonth = (date: Date): Date =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1))
