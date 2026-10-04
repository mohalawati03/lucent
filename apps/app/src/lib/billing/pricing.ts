/**
 * Lucent's OWN subscription prices (§11, migration 0071), in pure baisa
 * integers: two flat plans, nothing counted.
 *
 *   بيع العقارات  sales   an office that sells property            29 OMR a month · 290 a year
 *   إدارة الأملاك rental  an office that manages rentals for owners 49 OMR a month · 490 a year
 *
 * Everything is unlimited on both. A year is ten months' price for twelve —
 * shown only as "two months free", never as a rate. This module is the
 * TypeScript mirror of app.plan_price_baisa; the database is the source of
 * truth (it issues the invoice) and packages/db pricing.test.ts proves the two
 * agree. Dependency-free, so it is safe anywhere.
 */

export type BillingCycle = "monthly" | "annual"
export type Plan = "sales" | "rental"

export const PLANS = ["sales", "rental"] as const
export const BILLING_CYCLES = ["monthly", "annual"] as const

export const PLAN_PRICES_BAISA: Record<Plan, Record<BillingCycle, number>> = {
  sales: { monthly: 29_000, annual: 290_000 },
  rental: { monthly: 49_000, annual: 490_000 },
}

/** A year charges ten months — the two free months live in the price, never in a rate. */
export const ANNUAL_PREPAID_MONTHS = 10
export const ANNUAL_MONTHS = 12

export const isPlan = (value: unknown): value is Plan => value === "sales" || value === "rental"
export const isBillingCycle = (value: unknown): value is BillingCycle =>
  value === "monthly" || value === "annual"

/** One period's list price for a plan and cycle. */
export const planPriceBaisa = (plan: Plan, cycle: BillingCycle): number => PLAN_PRICES_BAISA[plan][cycle]

/** How many months one period covers: an annual plan twelve, a monthly one. */
export const cycleMonths = (cycle: BillingCycle): number => (cycle === "annual" ? ANNUAL_MONTHS : 1)

/**
 * A period's price as recurring monthly revenue (§6): an annual plan
 * contributes its price ÷ 12. Rounded like SQL's round() — half away from zero
 * — so the admin's figures and app.subscription_mrr_baisa agree to the baisa.
 */
export const monthlyEquivalentBaisa = (priceBaisa: number, cycle: BillingCycle): number =>
  Math.round(priceBaisa / cycleMonths(cycle))

/** The founder's first goal: 800 OMR of monthly recurring revenue. */
export const MRR_GOAL_BAISA = 800_000

/** "Mixed": a client priced at the two plans' average monthly price, 39 OMR. */
export const MIXED_MONTH_BAISA = (PLAN_PRICES_BAISA.sales.monthly + PLAN_PRICES_BAISA.rental.monthly) / 2

/**
 * How many more clients reach the goal from where MRR stands: on sales, on
 * rental, and mixed. 28 / 17 / 21 from nothing (17 on rental, not 16: sixteen
 * clients at 49 OMR make 784).
 */
export const clientsNeeded = (mrrBaisa: number): Record<Plan | "mixed", number> => {
  const left = Math.max(MRR_GOAL_BAISA - mrrBaisa, 0)
  return {
    sales: Math.ceil(left / PLAN_PRICES_BAISA.sales.monthly),
    rental: Math.ceil(left / PLAN_PRICES_BAISA.rental.monthly),
    mixed: Math.ceil(left / MIXED_MONTH_BAISA),
  }
}

/**
 * THE INTERNAL FLOOR (doc §3.4) — 390 OMR a year, for the first three
 * reference clients only, in exchange for a testimonial. Lucent's admin dialog
 * warns below it; it is never shown to a client, never published.
 */
export const REFERENCE_FLOOR_ANNUAL_BAISA = 390_000
