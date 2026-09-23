/**
 * The checkout's pricing truth, held in INTEGER BAISA so no floating point
 * ever touches a figure a customer reads (1 OMR = 1000 baisa).
 *
 * - Monthly plan: units x 650 baisa, billed each month. The unit count is
 *   snapshotted on the 1st of the month; there is no proration.
 * - Annual plan: units x 650 x 10 months, paid upfront for 12 months of
 *   service — "pay for 10 months, use it for 12", two months free. One
 *   renewal date. That is 6500 baisa per unit per year.
 * - A MINIMUM CHARGE under both: 5 OMR a month, 50 OMR a year. See below.
 *
 * The annual plan's blended per-unit monthly figure is deliberately not
 * exported and never displayed: customer-facing copy shows 0.650 and 6.500
 * only, nothing in between.
 */

export const UNIT_PRICE_BAISA = 650

/** The yearly plan bills 10 of the 12 months (two months free). */
export const ANNUAL_MONTHS_PAID = 10

/**
 * The floor, monthly: 5.000 OMR. Once the unit range opened to a single unit,
 * a one-unit office billed 0.650 a month — less than the payment fees on
 * collecting it. The founder set a 5 OMR floor, so the smallest office still
 * pays for the cost of being served.
 */
export const MIN_MONTHLY_BAISA = 5_000

/**
 * The floor, annual: 50.000 OMR. The annual cycle charges TEN months, so the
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
 * True when this count is small enough that the FLOOR — not the per-unit rate
 * — decides the price. The boundary is the same for both cycles because both
 * scale by the same ten: 7 units pay the floor, 8 units (5.200 a month) pay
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
