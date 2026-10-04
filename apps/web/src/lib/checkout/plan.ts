/**
 * The checkout's pricing truth, held in INTEGER BAISA so no floating point
 * ever touches a figure a customer reads (1 OMR = 1000 baisa).
 *
 * Two flat plans (migration 0071), everything unlimited on both:
 * - بيع العقارات · Property Sales — an office that sells property:
 *   29 OMR a month, or 290 OMR a year.
 * - إدارة الأملاك · Property Management — an office that manages rentals
 *   for owners: 49 OMR a month, or 490 OMR a year.
 * - A year is ten months' price for twelve — shown only as "two months free".
 * - A free week first: seven days, no card.
 *
 * Nothing is counted. This file and the invoice (app.plan_price_baisa) agree
 * to the baisa, which packages/db's pricing tests prove.
 */

export const PLAN_KEYS = ["sales", "rental"] as const
export type PlanKey = (typeof PLAN_KEYS)[number]

export const PLAN_CYCLES = ["monthly", "annual"] as const
export type PlanCycle = (typeof PLAN_CYCLES)[number]

export const PLAN_PRICES_BAISA: Record<PlanKey, Record<PlanCycle, number>> = {
  sales: { monthly: 29_000, annual: 290_000 },
  rental: { monthly: 49_000, annual: 490_000 },
}

/** The yearly plan bills 10 of the 12 months (two months free). */
export const ANNUAL_MONTHS_PAID = 10

/** The free week: seven days on the chosen plan, no card. */
export const TRIAL_DAYS = 7

export const isPlanKey = (value: unknown): value is PlanKey => PLAN_KEYS.some((plan) => plan === value)

export const isPlanCycle = (value: unknown): value is PlanCycle =>
  PLAN_CYCLES.some((cycle) => cycle === value)

/** One billing period of a plan, in integer baisa. */
export const totalBaisa = (plan: PlanKey, cycle: PlanCycle): number => PLAN_PRICES_BAISA[plan][cycle]

/** What a year on the yearly cycle saves against twelve monthly invoices. */
export const annualSavingBaisa = (plan: PlanKey): number =>
  PLAN_PRICES_BAISA[plan].monthly * 12 - PLAN_PRICES_BAISA[plan].annual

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
