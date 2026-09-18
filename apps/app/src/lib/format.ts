import type { Locale } from "@/i18n/config"

/**
 * The one money, date and share formatter for the workspace. Money is stored as
 * bigint baisa (§7) and is only ever turned into text here, at the presentation
 * layer, no component divides by 1000 on its own. Numerals stay Western even in
 * Arabic (§5), matching Omani business documents, so every formatter pins the
 * `latn` numbering system rather than trusting the locale's default.
 *
 * PostgREST hands `bigint` and `numeric` columns back as strings once they risk
 * overflowing a JS number, so every input is normalised through Number() rather
 * than assumed numeric.
 */

type Numeric = number | string | bigint | null | undefined

const toNumber = (value: Numeric): number => {
  if (value === null || value === undefined) return 0
  const n = typeof value === "bigint" ? Number(value) : Number(value)
  return Number.isFinite(n) ? n : 0
}

/** Western digits, Gregorian, in the reader's locale. */
const numberLocale = (locale: Locale): string =>
  locale === "ar" ? "ar-OM-u-nu-latn" : "en-OM"

/**
 * Baisa → "OMR 1,250.000". currency_exponent is 3 for OMR, which Intl already
 * knows, so the three decimal places come for free. currencyDisplay "code"
 * keeps the label as the plain "OMR" an Omani invoice uses rather than a symbol.
 */
export const formatMoney = (baisa: Numeric, locale: Locale): string =>
  new Intl.NumberFormat(numberLocale(locale), {
    style: "currency",
    currency: "OMR",
    currencyDisplay: "code",
  }).format(toNumber(baisa) / 1000)

/**
 * Baisa → the bare OMR figure "1,250.000", no currency label. For places that
 * supply their own unit or suffix (a share rendered through the money path, a
 * column already headed "OMR"). Western digits, three decimals.
 */
export const formatBaisa = (baisa: Numeric, locale: Locale = "en"): string =>
  new Intl.NumberFormat(numberLocale(locale), {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  }).format(toNumber(baisa) / 1000)

/**
 * Baisa → an OMR value for a number input: no grouping and no trailing zeros,
 * so the field reads "250" or "250.75" rather than "250.000". The reverse trip,
 * OMR text → baisa, is omrToBaisa below.
 */
export const baisaToOmrInput = (baisa: Numeric): string => {
  if (baisa === null || baisa === undefined) return ""
  const omr = toNumber(baisa) / 1000
  return Number.isFinite(omr) ? String(omr) : ""
}

/**
 * OMR text ("250", "1,250.750") → integer baisa, rounded at the third decimal
 * (currency_exponent 3) so no float error reaches the ledger (§7). Returns null
 * for blank or non-numeric input, which the caller turns into its own error.
 * A rent in baisa is far below 2^53, so a JS number is exact here.
 */
export const omrToBaisa = (input: unknown): number | null => {
  const text = String(input ?? "").trim().replace(/,/g, "")
  if (text === "") return null
  const amount = Number(text)
  if (!Number.isFinite(amount) || amount < 0) return null
  return Math.round(amount * 1000)
}

/**
 * The one canonical occupancy rule: a unit is OCCUPIED exactly when it carries
 * a live contract (status active or expiring). unit.status stays a workflow /
 * display column (reserved, maintenance, a stale "occupied") and never decides
 * an occupancy figure, so the dashboard KPI, the buildings list, the floor
 * plan, the rent roll and the vacancy report can never disagree on one day.
 */
export const LIVE_CONTRACT_STATUSES = ["active", "expiring"] as const

/**
 * Whole-percent occupancy from a unit total and a vacant count — both derived
 * from the canonical rule above (vacant = units without a live contract). A
 * building with no units reads 0 rather than dividing by zero.
 */
export const occupancyPercent = (
  totalUnits: Numeric,
  vacantUnits: Numeric
): number => {
  const total = toNumber(totalUnits)
  if (total <= 0) return 0
  const occupied = total - toNumber(vacantUnits)
  // Clamped: a momentarily stale unit total can never print a share outside 0–100.
  return Math.min(100, Math.max(0, Math.round((occupied / total) * 100)))
}

/** A percentage held as 0–100 (a share or a management fee), not a 0–1 ratio. */
export const formatPercent = (
  value: Numeric,
  locale: Locale,
  fractionDigits = 0
): string =>
  `${new Intl.NumberFormat(numberLocale(locale), {
    minimumFractionDigits: 0,
    maximumFractionDigits: fractionDigits,
  }).format(toNumber(value))}%`

/**
 * A plain number, Western digits, the reader's grouping. For a bare ratio that
 * is neither money nor a percentage — the price-to-rent multiple's "years of
 * rent", say — where the money path would wrongly stamp a currency on it.
 */
export const formatNumber = (
  value: Numeric,
  locale: Locale,
  fractionDigits = 1
): string =>
  new Intl.NumberFormat(numberLocale(locale), {
    minimumFractionDigits: 0,
    maximumFractionDigits: fractionDigits,
  }).format(toNumber(value))

/** A Gregorian date, short form, Western digits. Accepts an ISO string or null. */
export const formatDate = (
  value: string | Date | null | undefined,
  locale: Locale
): string => {
  if (!value) return "–"
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return "–"
  return new Intl.DateTimeFormat(
    locale === "ar" ? "ar-OM-u-nu-latn-ca-gregory" : "en-GB",
    { year: "numeric", month: "short", day: "numeric" }
  ).format(date)
}

/** Whole days between a past date and today, never negative. */
export const daysSince = (value: string | null | undefined): number | null => {
  if (!value) return null
  const then = new Date(value)
  if (Number.isNaN(then.getTime())) return null
  const ms = Date.now() - then.getTime()
  return Math.max(0, Math.floor(ms / 86_400_000))
}

/** Whole days from today to a future date; negative once the date is past. The
 *  "days remaining" on a contract (§8.4.2). */
export const daysUntil = (value: string | null | undefined): number | null => {
  if (!value) return null
  const then = new Date(value)
  if (Number.isNaN(then.getTime())) return null
  return Math.floor((then.getTime() - Date.now()) / 86_400_000)
}

/**
 * The office's own name for a person or place follows the reader's language,
 * falling back to whichever side was filled in. name_en is `not null` on every
 * table, so it is the safe last resort.
 */
export const displayName = (
  nameEn: string | null | undefined,
  nameAr: string | null | undefined,
  locale: Locale
): string => {
  const primary = locale === "ar" ? nameAr : nameEn
  return (primary || nameEn || nameAr || "").trim()
}
