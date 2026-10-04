/**
 * The single source of the Property & Rentals price: 0.950 OMR per active
 * unit per month, set natively in OMR (the billing currency). The shared
 * OMR-based rate table converts it into every display currency. Archived
 * units are free, so they have no figure here at all.
 */
export const PROPERTY_PRICE_OMR = 0.95

/**
 * The yearly plan bills 10 of the 12 months (two months free), so a year
 * costs 10 x the monthly figure.
 */
export const YEARLY_PLAN_MONTHS = 10

/**
 * The least and the most any month of Lucent costs, whatever the unit count:
 * 15.000 and 250.000 OMR (migrations 0064 and 0068). These are the OMR faces of the
 * billing truth — lib/checkout/plan.ts and SQL's app.subscription_floor_baisa
 * / app.subscription_cap_baisa carry the same figures — so the marketing
 * pages, the checkout and the invoice quote one number.
 */
export const MIN_MONTHLY_OMR = 15
export const MAX_MONTHLY_OMR = 250

/**
 * Above this many active units the price is a conversation, not a quote: the
 * site shows the list figure and invites a large-portfolio offer.
 */
export const LARGE_PORTFOLIO_UNITS = 100
