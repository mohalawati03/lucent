/**
 * The checkout's pricing truth, held in INTEGER BAISA so no floating point
 * ever touches a figure a customer reads (1 OMR = 1000 baisa).
 *
 * - Monthly plan: units x 650 baisa, billed each month. The unit count is
 *   snapshotted on the 1st of the month; there is no proration.
 * - Annual plan: units x 650 x 10 months, paid upfront for 12 months of
 *   service — "pay for 10 months, use it for 12", two months free. One
 *   renewal date. That is 6500 baisa per unit per year.
 *
 * The annual plan's blended per-unit monthly figure is deliberately not
 * exported and never displayed: customer-facing copy shows 0.650 and 6.500
 * only, nothing in between.
 */

export const UNIT_PRICE_BAISA = 650

/** The yearly plan bills 10 of the 12 months (two months free). */
export const ANNUAL_MONTHS_PAID = 10

export const UNITS_MIN = 1
export const UNITS_MAX = 10000

export const PLAN_CYCLES = ["monthly", "annual"] as const
export type PlanCycle = (typeof PLAN_CYCLES)[number]

export const isPlanCycle = (value: unknown): value is PlanCycle =>
  PLAN_CYCLES.some((cycle) => cycle === value)

export const clampUnits = (value: number) =>
  Math.min(UNITS_MAX, Math.max(UNITS_MIN, Math.round(value)))

/** One billing period of the given cycle, in integer baisa. */
export function totalBaisa(cycle: PlanCycle, units: number) {
  const monthly = units * UNIT_PRICE_BAISA
  return cycle === "monthly" ? monthly : monthly * ANNUAL_MONTHS_PAID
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
