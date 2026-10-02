/**
 * The checkout's pricing truth, held in INTEGER BAISA so no floating point
 * ever touches a figure a customer reads (1 OMR = 1000 baisa).
 *
 * - Monthly plan: units x 650 baisa, billed each month. The unit count is
 *   snapshotted on the 1st of the month; there is no proration.
 * - Annual plan: units x 650 x 10 months, paid upfront for 12 months of
 *   service — "pay for 10 months, use it for 12", two months free. One
 *   renewal date. That is 6500 baisa per unit per year.
 * - A MINIMUM CHARGE under both: 25 OMR a month, 250 OMR a year. See below.
 * - Archived units (0051): 100 baisa a month each, the same ten months a year.
 *
 * The annual plan's blended per-unit monthly figure is deliberately not
 * exported and never displayed: customer-facing copy shows 0.650 and 6.500
 * only, nothing in between.
 */

export const UNIT_PRICE_BAISA = 650

/** The yearly plan bills 10 of the 12 months (two months free). */
export const ANNUAL_MONTHS_PAID = 10

/** An archived unit (sold or ended, kept for its record): 100 baisa a month. */
export const ARCHIVED_PRICE_BAISA = 100

/**
 * The floor, monthly: 25.000 OMR (0051, the website spec) — the least a
 * month of Lucent costs, whatever the unit count.
 */
export const MIN_MONTHLY_BAISA = 25_000

/**
 * The floor, annual: 250.000 OMR. The annual cycle charges TEN months, so the
 * yearly floor is ten monthly floors — never twelve. A visitor who does the
 * arithmetic finds the same "pay for 10 months, use it for 12" deal at the
 * floor as at every count above it.
 */
export const MIN_ANNUAL_BAISA = MIN_MONTHLY_BAISA * ANNUAL_MONTHS_PAID

export const UNITS_MIN = 1
export const UNITS_MAX = 10000

export const PLAN_CYCLES = ["monthly", "annual"] as const
export type PlanCycle = (typeof PLAN_CYCLES)[number]

export const isPlanCycle = (value: unknown): value is PlanCycle =>
  PLAN_CYCLES.some((cycle) => cycle === value)

export const clampUnits = (value: number) =>
  Math.min(UNITS_MAX, Math.max(UNITS_MIN, Math.round(value)))

/** The minimum one period of the given cycle can ever cost, in baisa. */
export const floorBaisa = (cycle: PlanCycle) =>
  cycle === "monthly" ? MIN_MONTHLY_BAISA : MIN_ANNUAL_BAISA

/** What the per-unit arithmetic alone would charge, before the floor. */
const perUnitBaisa = (cycle: PlanCycle, units: number) => {
  const monthly = Math.max(0, Math.trunc(units)) * UNIT_PRICE_BAISA
  return cycle === "monthly" ? monthly : monthly * ANNUAL_MONTHS_PAID
}

/**
 * One billing period of the given cycle, in integer baisa — the SAME figure
 * the invoice carries (app.subscription_line_baisa, migration 0045), floor
 * included, so the quote on this site and the invoice can never disagree.
 * A non-positive count is not a subscription at all and bills nothing.
 */
export function totalBaisa(cycle: PlanCycle, units: number) {
  const raw = perUnitBaisa(cycle, units)
  return raw === 0 ? 0 : Math.max(raw, floorBaisa(cycle))
}

/**
 * A period with archived units too — the pricing page's calculator. The same
 * figure as 0051's app.subscription_amount_baisa: (active × 650 + archived ×
 * 100) × the months charged, never under the floor, nothing for no units.
 */
export function quoteBaisa(cycle: PlanCycle, active: number, archived: number) {
  const a = Math.max(0, Math.trunc(active))
  const r = Math.max(0, Math.trunc(archived))
  if (a + r === 0) return 0
  const months = cycle === "monthly" ? 1 : ANNUAL_MONTHS_PAID
  const raw = (a * UNIT_PRICE_BAISA + r * ARCHIVED_PRICE_BAISA) * months
  return Math.max(raw, floorBaisa(cycle))
}

/** True when the minimum, not the per-unit arithmetic, decides this quote. */
export const quoteIsAtMinimum = (cycle: PlanCycle, active: number, archived: number) => {
  const a = Math.max(0, Math.trunc(active))
  const r = Math.max(0, Math.trunc(archived))
  const months = cycle === "monthly" ? 1 : ANNUAL_MONTHS_PAID
  const raw = (a * UNIT_PRICE_BAISA + r * ARCHIVED_PRICE_BAISA) * months
  return raw > 0 && raw < floorBaisa(cycle)
}

/**
 * True when this count is small enough that the FLOOR — not the per-unit rate
 * — decides the price. The boundary is the same for both cycles because both
 * scale by the same ten: 38 units pay the floor, 39 units (25.350 a month) pay
 * per unit. The surfaces that quote "0.650 OMR per unit" ask this so they can
 * say the minimum out loud instead of surprising a small office at payment.
 */
export const isBelowMinimum = (cycle: PlanCycle, units: number) => {
  const raw = perUnitBaisa(cycle, units)
  return raw > 0 && raw < floorBaisa(cycle)
}

/**
 * "487.500" — Western digits, always three decimals, in BOTH locales (the
 * messages files' first rule). Integer division only, so the string can
 * never pick up float noise like 487.49999.
 */
export function baisaToOmr(baisa: number) {
  const whole = Math.trunc(baisa / 1000)
  const rem = Math.abs(baisa % 1000)
  return `${whole}.${String(rem).padStart(3, "0")}`
}

/**
 * "1,075.000" — baisaToOmr with the thousands grouped, for figures a reader
 * scans down a column (the pricing page's examples and calculator). Western
 * digits and a comma in both locales, like every other price on the site.
 */
export function formatBaisa(baisa: number) {
  const [whole, decimals] = baisaToOmr(baisa).split(".")
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${decimals}`
}
