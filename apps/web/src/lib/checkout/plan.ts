/**
 * The checkout's pricing truth, held in INTEGER BAISA so no floating point
 * ever touches a figure a customer reads (1 OMR = 1000 baisa).
 *
 * The October 2026 price list (migration 0064):
 * - An active unit: 950 baisa a month. Archived units are free.
 * - A month never costs less than 15 OMR, nor more than 250 OMR.
 * - Monthly plan: billed each month on the count taken on the 1st.
 * - Annual plan: ten months charged for twelve of service — two months free.
 *   One renewal date. That is 9500 baisa per unit per year.
 *
 * The website quotes the LIST price only. Larger portfolios are priced by
 * conversation, so the self-serve checkout stops at 100 units; within that
 * range this file and the invoice (app.subscription_line_baisa) agree to the
 * baisa, which packages/db's pricing tests prove.
 */

export const UNIT_PRICE_BAISA = 950

/** The yearly plan bills 10 of the 12 months (two months free). */
export const ANNUAL_MONTHS_PAID = 10

/** The least a month of Lucent costs: 15.000 OMR, whatever the unit count (0068). */
export const MIN_MONTHLY_BAISA = 15_000

/** The most a month of Lucent costs: 250.000 OMR, whatever the unit count. */
export const MAX_MONTHLY_BAISA = 250_000

/**
 * The yearly minimum and maximum: ten monthly figures, never twelve, so the
 * "pay for 10 months, use it for 12" deal holds at both ends too.
 */
export const MIN_ANNUAL_BAISA = MIN_MONTHLY_BAISA * ANNUAL_MONTHS_PAID
export const MAX_ANNUAL_BAISA = MAX_MONTHLY_BAISA * ANNUAL_MONTHS_PAID

export const UNITS_MIN = 1
/**
 * The self-serve ceiling. Above 100 active units an office talks to us for a
 * large-portfolio offer; the checkout never quotes a count it would not bill
 * at exactly this price.
 */
export const UNITS_MAX = 100

export const PLAN_CYCLES = ["monthly", "annual"] as const
export type PlanCycle = (typeof PLAN_CYCLES)[number]

export const isPlanCycle = (value: unknown): value is PlanCycle =>
  PLAN_CYCLES.some((cycle) => cycle === value)

export const clampUnits = (value: number) =>
  Math.min(UNITS_MAX, Math.max(UNITS_MIN, Math.round(value)))

const months = (cycle: PlanCycle) => (cycle === "monthly" ? 1 : ANNUAL_MONTHS_PAID)

/** The minimum one period of the given cycle can ever cost, in baisa. */
export const floorBaisa = (cycle: PlanCycle) =>
  cycle === "monthly" ? MIN_MONTHLY_BAISA : MIN_ANNUAL_BAISA

/** The maximum one period of the given cycle can ever cost, in baisa. */
export const capBaisa = (cycle: PlanCycle) =>
  cycle === "monthly" ? MAX_MONTHLY_BAISA : MAX_ANNUAL_BAISA

/** What the per-unit arithmetic alone would charge for one month. */
const monthlyRaw = (units: number) => Math.max(0, Math.trunc(units)) * UNIT_PRICE_BAISA

/**
 * One billing period of the given cycle at the list price, in integer baisa:
 * min(max(units × 950, 25,000), 250,000) a month, × 10 for a year. Archived
 * units never enter it — they are free.
 */
export function totalBaisa(cycle: PlanCycle, units: number) {
  const month = Math.min(Math.max(monthlyRaw(units), MIN_MONTHLY_BAISA), MAX_MONTHLY_BAISA)
  return month * months(cycle)
}

/**
 * True when the minimum, not the per-unit arithmetic, decides the price: 26
 * units (24.700) pay the minimum, 27 (25.650) pay per unit, in both cycles.
 */
export const isBelowMinimum = (_cycle: PlanCycle, units: number) =>
  monthlyRaw(units) < MIN_MONTHLY_BAISA

/** True when the maximum decides the price: from 264 units at the list price. */
export const isAboveMaximum = (_cycle: PlanCycle, units: number) =>
  monthlyRaw(units) > MAX_MONTHLY_BAISA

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
