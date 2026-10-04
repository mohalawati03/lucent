/**
 * The two plans' prices in OMR, the billing currency (migration 0071) — the
 * OMR faces of lib/checkout/plan.ts, which holds the same figures in baisa.
 * The shared OMR-based rate table converts them into every display currency.
 *
 *   بيع العقارات  Property Sales       29 OMR a month · 290 a year
 *   إدارة الأملاك Property Management  49 OMR a month · 490 a year
 *
 * Everything is unlimited on both; archived units are free.
 */
export const PLAN_PRICES_OMR = {
  sales: { monthly: 29, annual: 290 },
  rental: { monthly: 49, annual: 490 },
} as const

/**
 * The yearly plan bills 10 of the 12 months (two months free), so a year
 * costs 10 x the monthly figure.
 */
export const YEARLY_PLAN_MONTHS = 10

/** The free week before anything is paid: seven days, no card. */
export const TRIAL_DAYS = 7
