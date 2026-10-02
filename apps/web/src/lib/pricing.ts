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
 * The floor under any month of Lucent: 25.000 OMR, whatever the unit count
 * (0051, the website spec). This is the OMR face of the billing truth —
 * lib/checkout/plan.ts MIN_MONTHLY_BAISA, apps/app's MIN_MONTHLY_BAISA and
 * SQL's app.subscription_floor_baisa are the same 25 OMR — so the marketing
 * pages and the checkout quote the same number, and the yearly figure derived
 * from it (x 10) lands on the same 250 OMR annual floor the invoice carries.
 */
export const MIN_MONTHLY_OMR = 25

/** An archived unit: 0.100 OMR a month (0051) — sold or ended, record kept. */
export const ARCHIVED_PRICE_OMR = 0.1
