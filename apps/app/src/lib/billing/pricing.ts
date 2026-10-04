/**
 * Lucent's OWN subscription pricing (§11), in pure baisa integers.
 *
 * This module is the TypeScript mirror of the meter the billing engine runs in
 * SQL (supabase/migrations/0064_pricing_950_brackets.sql:
 * app.subscription_bracket_rate_baisa, app.subscription_month_baisa,
 * app.subscription_line_baisa, public.run_midterm_billing). The database is the
 * source of truth — it is what actually issues an invoice — and these
 * functions exist so the subscription page, the invoice PDF and the admin
 * surface can compute and DISPLAY the same figures without a round-trip. They
 * are dependency-free (no imports) so the arithmetic is unit tested in
 * isolation against the SQL (packages/db pricing.test.ts / billing.test.ts).
 *
 * The October 2026 price list, stated once:
 *   • An ACTIVE unit: 950 baisa a month — the one figure the website shows.
 *   • An ARCHIVED unit: free. Never billed, never counted toward a bracket.
 *   • A month never costs less than 15 OMR, nor more than 250 OMR, whatever
 *     the count. The minimum applies even with no active unit at all.
 *   • Annual: pay ten months, use twelve — the two free months live in the
 *     number of months charged, never in a lower rate.
 *   • The PRIVATE brackets (never published: the website shows 0.950 and
 *     "contact us" above 100 units): the bracket of the WHOLE active count
 *     prices every unit — 1–100 at 950, 101–250 at 850, 251–500 at 750, 501+
 *     at 650. 100 units bill 95.000 and 101 bill 85.850; that cliff is the
 *     sales gift, on purpose.
 *   • A negotiated rate, when Lucent's admin sets one, replaces the bracket.
 *   • Mid-term additions on an annual term: what the extra units add to one
 *     month (bracket, minimum and maximum respected) × the whole months to
 *     renewal, at most ten; invoiced only above 20 OMR, else rolled to the
 *     renewal. Removals take effect from the next 1st.
 *
 * Every amount is integer baisa (1 OMR = 1000 baisa, §7). There is no division
 * anywhere in the meter, so TS and Postgres agree to the baisa by construction.
 *
 * NOT FOR THE WEBSITE OR ANY CLIENT BUNDLE: the bracket table is here. The
 * marketing site carries its own list-price-only copy (apps/web lib/pricing.ts
 * and lib/checkout/plan.ts).
 */

export type BillingCycle = "monthly" | "annual"

/** 950 baisa per active unit per month — the ONE customer-facing rate. */
export const LIST_RATE_BAISA = 950
/** Months an annual term CHARGES: pay ten, use twelve. */
export const ANNUAL_PREPAID_MONTHS = 10
/** Months of SERVICE an annual term covers. */
export const ANNUAL_MONTHS = 12
/** The least a month of Lucent costs: 15.000 OMR (0068). */
export const MIN_MONTHLY_BAISA = 15_000
/** The most a month of Lucent costs, whatever the count: 250.000 OMR. */
export const MAX_MONTHLY_BAISA = 250_000
/** The annual minimum: ten monthly minimums, never twelve. */
export const MIN_ANNUAL_BAISA = MIN_MONTHLY_BAISA * ANNUAL_PREPAID_MONTHS
/** The annual maximum: ten monthly maximums. */
export const MAX_ANNUAL_BAISA = MAX_MONTHLY_BAISA * ANNUAL_PREPAID_MONTHS
/** A mid-term addition is invoiced only ABOVE this amount; at or below it rolls to renewal. */
export const MIDTERM_AMOUNT_THRESHOLD_BAISA = 20_000
/** A mid-term addition is charged for at most this many months — the annual deal itself. */
export const MIDTERM_CAP_MONTHS = ANNUAL_PREPAID_MONTHS

/**
 * The private ladder, highest count first-matched from the top. Internal:
 * the admin surface reads it to show where each client sits; nothing public
 * ever renders a rate below the list.
 */
export const BRACKETS: readonly { upTo: number; rateBaisa: number }[] = [
  { upTo: 100, rateBaisa: 950 },
  { upTo: 250, rateBaisa: 850 },
  { upTo: 500, rateBaisa: 750 },
  { upTo: Number.POSITIVE_INFINITY, rateBaisa: 650 },
]

const count = (units: number): number => Math.max(0, Math.trunc(Number(units) || 0))

/** The bracket rate for an active count (0064's app.subscription_bracket_rate_baisa). */
export const bracketRateBaisa = (active: number): number => {
  const a = count(active)
  return (BRACKETS.find((b) => a <= b.upTo) ?? BRACKETS[BRACKETS.length - 1]).rateBaisa
}

/** The list rate for a cycle: 950 for BOTH — the annual advantage is free months. */
export const unitRateBaisa = (cycle: BillingCycle): number =>
  ({ monthly: LIST_RATE_BAISA, annual: LIST_RATE_BAISA })[cycle]

/** Months of service a cycle covers per invoice: 12 annual, 1 monthly. */
export const cycleMonths = (cycle: BillingCycle): number =>
  cycle === "annual" ? ANNUAL_MONTHS : 1

/** Months a cycle charges per invoice: 10 annual, 1 monthly. */
export const paidMonths = (cycle: BillingCycle): number =>
  cycle === "annual" ? ANNUAL_PREPAID_MONTHS : 1

/** The minimum under one full term: 15 OMR monthly, 150 OMR annual. */
export const subscriptionFloorBaisa = (cycle: BillingCycle): number =>
  cycle === "annual" ? MIN_ANNUAL_BAISA : MIN_MONTHLY_BAISA

/** The maximum over one full term: 250 OMR monthly, 2,500 OMR annual. */
export const subscriptionCapBaisa = (cycle: BillingCycle): number =>
  cycle === "annual" ? MAX_ANNUAL_BAISA : MAX_MONTHLY_BAISA

export type MonthMeter = {
  /** Active units the month bills. */
  active: number
  /** The rate applied to every one of them. */
  rateBaisa: number
  /** Where the rate came from: the ladder, or a negotiated rate. */
  rateSource: "bracket" | "custom"
  /** What the ladder alone would have charged per unit (kept for history). */
  bracketRateBaisa: number
  /** active × rate, before the minimum and the maximum. */
  subtotalBaisa: number
  floorBaisa: number
  capBaisa: number
  /** The month billed: min(max(subtotal, floor), cap). */
  amountBaisa: number
  floorApplied: boolean
  capApplied: boolean
}

/**
 * One month of a subscription — the whole meter (0064's
 * app.subscription_month_baisa with app.product_rate_baisa in front of it).
 * The floor applies even at no active unit: an all-archived office keeps its
 * record for the minimum.
 */
export const meterMonth = (
  active: number,
  options: { customRateBaisa?: number | null; floorBaisa?: number; capBaisa?: number } = {}
): MonthMeter => {
  const a = count(active)
  const bracket = bracketRateBaisa(a)
  const custom = options.customRateBaisa
  const rateBaisa = custom != null ? Math.trunc(custom) : bracket
  const floorBaisa = options.floorBaisa ?? MIN_MONTHLY_BAISA
  const capBaisa = Math.max(options.capBaisa ?? MAX_MONTHLY_BAISA, floorBaisa)
  const subtotalBaisa = a * rateBaisa
  const amountBaisa = Math.min(Math.max(subtotalBaisa, floorBaisa), capBaisa)
  return {
    active: a,
    rateBaisa,
    rateSource: custom != null ? "custom" : "bracket",
    bracketRateBaisa: bracket,
    subtotalBaisa,
    floorBaisa,
    capBaisa,
    amountBaisa,
    floorApplied: subtotalBaisa < floorBaisa,
    capApplied: subtotalBaisa > capBaisa,
  }
}

/**
 * A full term at LIST terms (bracket rate, 25 floor, 250 cap):
 * 0064's app.subscription_line_baisa, digit for digit.
 *   monthly: min(max(active × bracket(active), 25,000), 250,000)
 *   annual:  the same month × 10
 */
export const subscriptionLineBaisa = (units: number, cycle: BillingCycle): number =>
  meterMonth(units).amountBaisa * paidMonths(cycle)

/**
 * Whole months remaining from `from` to `renewal`, any partial month rounded
 * UP. On or after the renewal date the answer is 0. Calendar months on the UTC
 * date parts — public.run_midterm_billing restates it digit for digit on the
 * Muscat dates it reads.
 */
export const monthsRemaining = (from: Date, renewal: Date): number => {
  if (from.getTime() >= renewal.getTime()) return 0
  const whole =
    (renewal.getUTCFullYear() - from.getUTCFullYear()) * 12 +
    (renewal.getUTCMonth() - from.getUTCMonth())
  return whole + (renewal.getUTCDate() > from.getUTCDate() ? 1 : 0)
}

/** Strictly above 20 OMR is invoiced mid-term; at or below it rolls to the renewal. */
export const midtermIsBillable = (amountBaisa: number): boolean =>
  amountBaisa > MIDTERM_AMOUNT_THRESHOLD_BAISA

/**
 * What an annual term's count rising from `billedUnits` to `newUnits` costs
 * mid-term (public.run_midterm_billing): what the extra units add to one month
 * — bracket, minimum and maximum all respected, so an office at the maximum,
 * or crossing the 100/101 cliff, adds nothing — times the whole months to
 * renewal, at most ten. Nothing in the final month (the renewal counts the
 * units), and nothing at or under 20 OMR.
 */
export const midtermChargeBaisa = (
  billedUnits: number,
  newUnits: number,
  monthsToRenewal: number,
  options: { customRateBaisa?: number | null; floorBaisa?: number; capBaisa?: number } = {}
): number => {
  const months = Math.ceil(monthsToRenewal)
  if (count(newUnits) <= count(billedUnits) || months <= 1) return 0
  const delta =
    meterMonth(newUnits, options).amountBaisa - meterMonth(billedUnits, options).amountBaisa
  const charge = Math.max(delta, 0) * Math.min(months, MIDTERM_CAP_MONTHS)
  return midtermIsBillable(charge) ? charge : 0
}

export type InvoiceLineInput = { units: number; cycle: BillingCycle }
export type InvoiceTotals = {
  subtotalBaisa: number
  discountBaisa: number
  taxBaisa: number
  totalBaisa: number
}

/**
 * Roll a set of product lines at list terms into an invoice's money,
 * gross-and-net-capable (§7): tax is modelled and computes 0, total is gross,
 * net = total − tax. One invoice per org, one line per product.
 */
export const invoiceTotals = (lines: InvoiceLineInput[]): InvoiceTotals => {
  const subtotalBaisa = lines.reduce(
    (sum, l) => sum + subscriptionLineBaisa(l.units, l.cycle),
    0
  )
  return { subtotalBaisa, discountBaisa: 0, taxBaisa: 0, totalBaisa: subtotalBaisa }
}

/**
 * One month at the LIST price — 950 baisa a unit within the 25 / 250 OMR
 * minimum and maximum, brackets left out: the figure the website quotes, and
 * the one the admin's pipeline forecast is stated at (the update, §7).
 */
export const listMonthBaisa = (units: number): number =>
  Math.min(Math.max(count(units) * LIST_RATE_BAISA, MIN_MONTHLY_BAISA), MAX_MONTHLY_BAISA)
