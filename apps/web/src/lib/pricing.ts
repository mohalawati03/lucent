/**
 * The single source of the Property & Rentals price: 0.650 OMR per active
 * unit per month, set natively in OMR (the billing currency). The shared
 * OMR-based rate table converts it into every display currency.
 */
export const PROPERTY_PRICE_OMR = 0.65

/**
 * The yearly plan bills 10 of the 12 months (two months free), so a year
 * costs 10 x the monthly figure.
 */
export const YEARLY_PLAN_MONTHS = 10

/**
 * The floor under any month of Lucent: 5.000 OMR, whatever the unit count.
 * Below 8 units the per-unit arithmetic falls under the cost of collecting
 * it, so the founder set a minimum. This is the OMR face of the billing
 * truth — lib/checkout/plan.ts MIN_MONTHLY_BAISA, apps/app's
 * MIN_MONTHLY_BAISA and SQL's app.subscription_floor_baisa (migration 0045)
 * are the same 5 OMR — so the marketing explorer and the checkout funnel
 * quote the same number, and the yearly figure derived from it (x 10) lands
 * on the same 50 OMR annual floor the invoice carries.
 */
export const MIN_MONTHLY_OMR = 5
