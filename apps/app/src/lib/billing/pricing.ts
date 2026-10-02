/**
 * Lucent's OWN subscription pricing (§11), in pure baisa integers.
 *
 * This module is the TypeScript mirror of the money rules the billing engine
 * enforces in SQL (supabase/migrations/0027_billing_engine.sql as re-priced by
 * 0038_founder_pricing_and_checkout.sql and floored by
 * 0045_subscription_minimum_charge.sql: app.subscription_line_baisa,
 * app.subscription_floor_baisa, app.prorate_increase_baisa,
 * app.midterm_is_billable). The database is the source of truth — it is what
 * actually issues an invoice — and these functions exist so the invoice PDF,
 * the dunning cron and the admin surface can compute and DISPLAY the same
 * figures without a round-trip. They are deliberately dependency-free (no
 * imports) so the same arithmetic can be unit tested in isolation and can
 * never disagree with the ledger.
 *
 * IMPORTANT: migrations 0038 AND 0045 MUST be applied before any real
 * invoicing runs. Until 0038 is, the SQL engine still bills the pre-founder
 * arithmetic (542 × 12 = 6504 annual, day-prorated adds); until 0045 is, it
 * bills a one-unit office 0.650 a month where this file computes the 5 OMR
 * floor — and the two layers would disagree by real baisa on every annual
 * line, every mid-term add and every small office.
 *
 * The founder's terms, stated once:
 *   • ONE customer-facing rate: 650 baisa per unit per month. There is no
 *     second figure, and nothing ever renders as "0.542" anywhere.
 *   • Monthly: units × 650 baisa each month, unit count snapshotted on the 1st,
 *     no proration.
 *   • Annual: pay for 10 months, get 12 — units × 650 × 10 = 6500 baisa per
 *     unit per YEAR, paid upfront, ONE renewal date. The annual advantage is
 *     months 11 and 12 free, not a lower rate.
 *   • Mid-term unit ADD on annual: new units × 650 baisa × the whole months
 *     remaining to renewal, partial months rounded UP, capped at 10 months —
 *     so an early add never costs more than the annual deal itself. In the
 *     FINAL month (one month or less to renewal) nothing is invoiced mid-term:
 *     the imminent renewal invoice simply counts the new units. When invoiced
 *     at all, only above 10 units OR 20 OMR; otherwise absorbed until renewal.
 *     Added units expire on the same renewal date.
 *   • Unit drops: no mid-term refund; credited at renewal.
 *   • A MINIMUM CHARGE under every subscription line: 5 OMR a month, 50 OMR a
 *     year. Once the unit range opened to a single unit, a one-unit office
 *     billed 0.650 a month — less than the fees on collecting it. Below 8
 *     units the floor decides the price; at 8 units (5.200) and above the
 *     per-unit rate does.
 *
 * Every amount is bigint-safe integer baisa (1 OMR = 1000 baisa, §7). A unit
 * count and a term of months are small integers, and the 650-baisa rate keeps
 * every product line far below 2^53, so a JS number is exact here. There is no
 * division anywhere in this file: month-granular proration is a plain product
 * of integers, so TS and Postgres agree to the exact baisa by construction.
 */

export type BillingCycle = "monthly" | "annual"

/** 650 baisa per unit per month — the ONE customer-facing rate (§11). */
export const MONTHLY_RATE_BAISA = 650
/**
 * The founder's annual deal: pay for 10 months, get 12. This is the number of
 * months an annual term actually CHARGES — the two months free live here, not
 * in a discounted rate.
 */
export const ANNUAL_PREPAID_MONTHS = 10
/**
 * Annual charge for one unit for one full year: 650 × 10 = 6500 baisa,
 * derived from the founder's "pay for 10 months" rule.
 */
export const ANNUAL_UNIT_YEAR_BAISA = MONTHLY_RATE_BAISA * ANNUAL_PREPAID_MONTHS
/**
 * A mid-term add is billed for at most this many months — the same 10 the
 * annual deal charges, so adding units early never costs more than having had
 * them from day one.
 */
export const MIDTERM_CAP_MONTHS = ANNUAL_PREPAID_MONTHS
/** Months of SERVICE an annual term covers (the charge is 10, the term is 12). */
export const ANNUAL_MONTHS = 12
/**
 * 100 baisa per ARCHIVED unit per month (0051): a unit sold or ended, kept
 * for its record — searchable and exportable — at a fraction of the active
 * rate.
 */
export const ARCHIVED_RATE_BAISA = 100
/**
 * The floor under a MONTHLY subscription: 25.000 OMR (0051, the website
 * spec). Not a per-unit figure — the least a month of Lucent costs at all.
 */
export const MIN_MONTHLY_BAISA = 25_000
/**
 * The floor under an ANNUAL subscription: 250.000 OMR — TEN monthly floors,
 * never twelve, because the annual cycle charges ten months
 * (ANNUAL_PREPAID_MONTHS). The floor keeps the same pay-10-use-12 deal the
 * per-unit arithmetic gives at every count above it.
 */
export const MIN_ANNUAL_BAISA = MIN_MONTHLY_BAISA * ANNUAL_PREPAID_MONTHS
/**
 * A mid-term increase is invoiced only above this prorated amount (20 OMR);
 * at or below it, Lucent absorbs it. 0051 retired the old "more than 10
 * units" rule: the spec invoices an add on its amount alone.
 */
export const MIDTERM_AMOUNT_THRESHOLD_BAISA = 20_000

/**
 * Per-unit-per-MONTH rate for a cycle: 650 for BOTH. There is one rate — an
 * annual term simply bills 10 of them for 12 months of service — so the map
 * below carries the same figure under either key on purpose. Any surface
 * explaining the annual advantage says "months 11 and 12 free", never a lower
 * number here.
 */
export const unitRateBaisa = (cycle: BillingCycle): number =>
  ({ monthly: MONTHLY_RATE_BAISA, annual: MONTHLY_RATE_BAISA })[cycle]

/** Months of service a cycle covers per invoice: 12 annual, 1 monthly. */
export const cycleMonths = (cycle: BillingCycle): number =>
  cycle === "annual" ? ANNUAL_MONTHS : 1

/** The floor under one full term of a cycle: 25 OMR monthly, 250 OMR annual. */
export const subscriptionFloorBaisa = (cycle: BillingCycle): number =>
  cycle === "annual" ? MIN_ANNUAL_BAISA : MIN_MONTHLY_BAISA

/**
 * One product line's charge for a full term, active and archived units
 * together (0051's app.subscription_amount_baisa, digit for digit):
 *   monthly: max(active × 650 + archived × 100, 25000)
 *   annual:  max((active × 650 + archived × 100) × 10, 250000)
 * With no archived units the floor bites below 39 active units (38 × 650 =
 * 24.700) and is invisible from 39 up — the same boundary in both cycles,
 * since both scale by the same ten.
 *
 * No units of either kind bills NOTHING, floor included: there is no
 * subscription to put a minimum under, and a trial workspace carrying 0
 * billed units must read "0.000", not a phantom 25 OMR period amount.
 */
export const subscriptionAmountBaisa = (
  active: number,
  archived: number,
  cycle: BillingCycle
): number => {
  const a = Math.max(0, Math.trunc(active))
  const r = Math.max(0, Math.trunc(archived))
  if (a + r === 0) return 0
  const months = cycle === "annual" ? ANNUAL_PREPAID_MONTHS : 1
  const perUnit = (a * MONTHLY_RATE_BAISA + r * ARCHIVED_RATE_BAISA) * months
  return Math.max(perUnit, subscriptionFloorBaisa(cycle))
}

/** Active units only — the line every caller before 0051 priced. */
export const subscriptionLineBaisa = (units: number, cycle: BillingCycle): number =>
  subscriptionAmountBaisa(units, 0, cycle)

/**
 * Whole months remaining from `from` to `renewal`, any partial month rounded
 * UP — the granularity every mid-term add is billed at (§11). On or after the
 * renewal date the answer is 0. Calendar months, computed on the UTC date
 * parts, so "2026-05-01 to 2027-01-01" is exactly 8 and "2026-04-15 to
 * 2027-01-01" rounds up to 9. This is the one function 0038's SQL restates
 * digit for digit (public.prorate_unit_increase); change them together.
 */
export const monthsRemaining = (from: Date, renewal: Date): number => {
  if (from.getTime() >= renewal.getTime()) return 0
  const whole =
    (renewal.getUTCFullYear() - from.getUTCFullYear()) * 12 +
    (renewal.getUTCMonth() - from.getUTCMonth())
  // Any leftover days past the whole months are a partial month, rounded up.
  return whole + (renewal.getUTCDate() > from.getUTCDate() ? 1 : 0)
}

/**
 * The prorated charge for a mid-term unit increase, month-granular (§11):
 * added units × 650 baisa × the whole months remaining to renewal (partial
 * months already rounded up by monthsRemaining; a fractional argument is
 * defensively ceiled), capped at MIDTERM_CAP_MONTHS. The added units expire
 * with the rest of the term. Added on or after renewal, or a non-positive
 * count, charges nothing. No division, so nothing to round.
 *
 * The 25 OMR minimum deliberately does NOT apply here: a mid-term add is an
 * INCREMENT on a subscription that already pays the floor, not a subscription
 * line of its own, and flooring it would charge 25 OMR to add one unit. The
 * 20 OMR threshold below is what keeps small adds off an invoice.
 */
export const prorateIncreaseBaisa = (
  addedUnits: number,
  monthsToRenewal: number
): number => {
  if (addedUnits <= 0) return 0
  const months = Math.ceil(monthsToRenewal)
  // Final month: the renewal invoice is days away and simply counts the new
  // units, so no small mid-term invoice lands just before it.
  if (months <= 1) return 0
  // The cap: 10 months × 650 is exactly the annual deal, so an early add never
  // costs more than having had the units from day one.
  return Math.trunc(addedUnits) * MONTHLY_RATE_BAISA * Math.min(months, MIDTERM_CAP_MONTHS)
}

/**
 * The threshold (0051, the website spec): bill a mid-term increase only if
 * its prorated charge exceeds 20,000 baisa. Strictly exceeds — exactly 20 OMR
 * is still absorbed. The unit count no longer decides; the parameter stays so
 * every caller keeps its shape.
 */
export const midtermIsBillable = (
  _addedUnits: number,
  proratedBaisa: number
): boolean => proratedBaisa > MIDTERM_AMOUNT_THRESHOLD_BAISA

/**
 * What Lucent actually invoices for a mid-term increase: the month-granular
 * prorated charge when it clears the threshold, otherwise 0 (absorbed). A
 * final-month add prorates to 0 above, so whatever its unit count, nothing is
 * invoiced here — the renewal invoice counts those units instead. This is the
 * single number the admin surface shows and the ledger books.
 */
export const midtermChargeBaisa = (
  addedUnits: number,
  monthsToRenewal: number
): number => {
  const prorated = prorateIncreaseBaisa(addedUnits, monthsToRenewal)
  return midtermIsBillable(addedUnits, prorated) ? prorated : 0
}

export type InvoiceLineInput = { units: number; cycle: BillingCycle }
export type InvoiceTotals = {
  subtotalBaisa: number
  discountBaisa: number
  taxBaisa: number
  totalBaisa: number
}

/**
 * Roll a set of product lines into an invoice's money, gross-and-net-capable
 * (§7): tax is modelled and computes 0 (residential rent is VAT-exempt in Oman),
 * total is gross, net = total − tax. One invoice per org, one line per product.
 */
export const invoiceTotals = (lines: InvoiceLineInput[]): InvoiceTotals => {
  const subtotalBaisa = lines.reduce(
    (sum, l) => sum + subscriptionLineBaisa(l.units, l.cycle),
    0
  )
  const discountBaisa = 0
  const taxBaisa = 0
  return {
    subtotalBaisa,
    discountBaisa,
    taxBaisa,
    totalBaisa: subtotalBaisa - discountBaisa,
  }
}
