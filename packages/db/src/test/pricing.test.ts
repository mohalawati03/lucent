import { describe, expect, it } from "vitest"

/**
 * Unit tests for the TypeScript pricing mirror (apps/app/src/lib/billing/pricing.ts),
 * the dependency-free arithmetic the invoice PDF, the dunning cron and the admin
 * surface use to DISPLAY what the SQL billing engine BILLS. Every figure here is
 * an exact baisa integer, and billing.test.ts pins the same numbers against the
 * database functions (0027 as re-priced by 0038), so the two layers are proven
 * to agree rather than trusted to. The module has no imports, so it is loaded
 * directly by relative path from the one test runner in the repo (packages/db's
 * vitest).
 *
 * The founder's terms these tests lock:
 *   • monthly: units × 650 baisa;
 *   • annual: pay for 10 months, get 12 — units × 6500 baisa per YEAR, never
 *     542 × 12 = 6504;
 *   • mid-term add: units × 650 × whole months remaining, partials rounded UP,
 *     capped at the annual deal's 10 months, nothing invoiced in the final
 *     month, billed only above 10 units OR 20 OMR.
 */
import {
  ANNUAL_PREPAID_MONTHS,
  ANNUAL_UNIT_YEAR_BAISA,
  MIDTERM_CAP_MONTHS,
  MONTHLY_RATE_BAISA,
  invoiceTotals,
  midtermChargeBaisa,
  midtermIsBillable,
  monthsRemaining,
  prorateIncreaseBaisa,
  subscriptionLineBaisa,
} from "../../../../apps/app/src/lib/billing/pricing"

/** ISO date-only strings parse as UTC midnight, matching the UTC date maths. */
const d = (iso: string) => new Date(iso)

describe("a full-term product line, exact to the baisa", () => {
  it("bills 650 baisa per unit per month on a monthly cycle", () => {
    expect(MONTHLY_RATE_BAISA).toBe(650)
    expect(subscriptionLineBaisa(24, "monthly")).toBe(24 * 650) // 15,600
    expect(subscriptionLineBaisa(1, "monthly")).toBe(650)
    expect(subscriptionLineBaisa(100, "monthly")).toBe(65_000)
  })

  it("bills the founder's 6500 baisa per unit per YEAR on an annual cycle", () => {
    // Pay for 10 months, get 12: the year is 650 × 10 = 6500 — derived, and
    // never the 542 × 12 = 6504 the engine billed before 0038.
    expect(ANNUAL_PREPAID_MONTHS).toBe(10)
    expect(ANNUAL_UNIT_YEAR_BAISA).toBe(MONTHLY_RATE_BAISA * ANNUAL_PREPAID_MONTHS)
    expect(ANNUAL_UNIT_YEAR_BAISA).toBe(6_500)
    expect(subscriptionLineBaisa(1, "annual")).toBe(6_500)
    expect(subscriptionLineBaisa(24, "annual")).toBe(24 * 6_500) // 156,000
    // The founder's worked example: a year for 100 units is 650 OMR flat.
    expect(subscriptionLineBaisa(100, "annual")).toBe(650_000)
  })

  it("bills nothing for a non-positive unit count", () => {
    expect(subscriptionLineBaisa(0, "monthly")).toBe(0)
    expect(subscriptionLineBaisa(-5, "annual")).toBe(0)
  })
})

describe("one invoice, one line per product, gross and net", () => {
  it("sums lines and keeps a tax column that computes zero", () => {
    const totals = invoiceTotals([
      { units: 24, cycle: "monthly" }, // 15,600
      { units: 40, cycle: "annual" }, // 40 × 6500 = 260,000
    ])
    expect(totals.subtotalBaisa).toBe(15_600 + 260_000)
    expect(totals.taxBaisa).toBe(0)
    expect(totals.discountBaisa).toBe(0)
    // total is gross; net = total − tax = total while VAT is out of scope.
    expect(totals.totalBaisa).toBe(275_600)
    expect(totals.totalBaisa - totals.taxBaisa).toBe(275_600)
  })

  it("is empty-safe", () => {
    expect(invoiceTotals([]).totalBaisa).toBe(0)
  })
})

describe("monthsRemaining — whole months, partials rounded UP", () => {
  it("counts exact month boundaries exactly", () => {
    // The founder's worked example's clock: May 1st to a Jan 1st renewal is
    // exactly 8 months, no rounding involved.
    expect(monthsRemaining(d("2026-05-01"), d("2027-01-01"))).toBe(8)
    expect(monthsRemaining(d("2026-01-01"), d("2027-01-01"))).toBe(12)
  })

  it("rounds any partial month up, never down", () => {
    // Apr 15 → Jan 1: eight whole months land on Dec 15, and the sixteen days
    // to renewal are a ninth month.
    expect(monthsRemaining(d("2026-04-15"), d("2027-01-01"))).toBe(9)
    // A partial month inside a single calendar month is one month.
    expect(monthsRemaining(d("2026-12-10"), d("2026-12-25"))).toBe(1)
    // Dec 2 → Jan 1: under one calendar month, so one month.
    expect(monthsRemaining(d("2026-12-02"), d("2027-01-01"))).toBe(1)
    // A month-end start against a shorter month-end still spans one month.
    expect(monthsRemaining(d("2026-01-31"), d("2026-02-28"))).toBe(1)
  })

  it("is zero on or after the renewal date", () => {
    expect(monthsRemaining(d("2027-01-01"), d("2027-01-01"))).toBe(0)
    expect(monthsRemaining(d("2027-03-15"), d("2027-01-01"))).toBe(0)
  })
})

describe("mid-term unit increase — 650 baisa per unit per month, month-granular", () => {
  it("charges units × 650 × the months remaining, exactly", () => {
    // The founder's worked example: 40 units added with 8 months to renewal.
    expect(prorateIncreaseBaisa(40, 8)).toBe(40 * 650 * 8) // 208,000
    expect(prorateIncreaseBaisa(40, 8)).toBe(208_000)
    // Two months left: two 650-per-unit months.
    expect(prorateIncreaseBaisa(11, 2)).toBe(14_300)
    expect(prorateIncreaseBaisa(8, 2)).toBe(10_400)
  })

  it("caps the charge at the annual deal's 10 months", () => {
    // A month-1 add with a full year left bills 10 months, not 12 — exactly
    // the annual deal itself, so adding units early never costs more than
    // having had them from day one.
    expect(MIDTERM_CAP_MONTHS).toBe(ANNUAL_PREPAID_MONTHS)
    expect(prorateIncreaseBaisa(40, 12)).toBe(40 * 650 * 10) // 260,000
    expect(prorateIncreaseBaisa(40, 12)).toBe(subscriptionLineBaisa(40, "annual"))
    // Ten months remaining sits exactly on the cap: 8 × 650 × 10 = 52,000.
    expect(prorateIncreaseBaisa(8, 10)).toBe(52_000)
  })

  it("charges nothing in the final month — the renewal invoice counts the units", () => {
    // One month or less to renewal: no small mid-term invoice lands days
    // before the renewal invoice picks the new units up anyway.
    expect(prorateIncreaseBaisa(40, 1)).toBe(0)
    expect(prorateIncreaseBaisa(40, 0.2)).toBe(0)
    expect(prorateIncreaseBaisa(11, 0.5)).toBe(0)
  })

  it("ceils a fractional month count defensively", () => {
    // monthsRemaining() already rounds up; a raw fractional argument is still
    // never billed at less than the whole month it falls in.
    expect(prorateIncreaseBaisa(11, 1.5)).toBe(11 * 650 * 2)
  })

  it("charges nothing for a non-positive increase or once the term has renewed", () => {
    expect(prorateIncreaseBaisa(0, 8)).toBe(0)
    expect(prorateIncreaseBaisa(5, 0)).toBe(0)
    expect(prorateIncreaseBaisa(5, -3)).toBe(0)
  })
})

describe("the §11 threshold — bill above 10 units OR 20 OMR, else absorb", () => {
  it("invoices the founder's worked example on the UNIT rule", () => {
    // 40 > 10 → billable: the whole 208,000 baisa is invoiced, not absorbed.
    expect(midtermIsBillable(40, 208_000)).toBe(true)
    expect(midtermChargeBaisa(40, 8)).toBe(208_000)
  })

  it("invoices an 11-unit increase on the UNIT rule, whatever the amount", () => {
    // 11 > 10 → billable even though two months of it are only 14,300 baisa.
    expect(midtermIsBillable(11, 14_300)).toBe(true)
    expect(midtermChargeBaisa(11, 2)).toBe(14_300)
  })

  it("absorbs an 8-unit increase that is also under 20 OMR", () => {
    // 8 ≤ 10 AND 10,400 ≤ 20,000 → absorbed.
    expect(midtermIsBillable(8, 10_400)).toBe(false)
    expect(midtermChargeBaisa(8, 2)).toBe(0)
  })

  it("invoices an 8-unit increase on the AMOUNT rule when it exceeds 20 OMR", () => {
    // A year left is capped at 10 months: 8 ≤ 10 but 52,000 > 20,000 →
    // billable on the OR.
    expect(midtermIsBillable(8, 52_000)).toBe(true)
    expect(midtermChargeBaisa(8, 12)).toBe(52_000)
  })

  it("never bills a final-month add, however large", () => {
    // 40 units would clear the unit rule, but a final-month add prorates to 0
    // and 0 is what the ledger books — the renewal invoice counts the units.
    expect(midtermChargeBaisa(40, 1)).toBe(0)
  })

  it("treats exactly 10 units and exactly 20 OMR as absorbed (strictly exceeds)", () => {
    expect(midtermIsBillable(10, 20_000)).toBe(false)
    expect(midtermIsBillable(11, 20_000)).toBe(true)
    expect(midtermIsBillable(10, 20_001)).toBe(true)
  })

  it("wires the calendar into the charge end to end", () => {
    // Added 2026-05-01 against a 2027-01-01 renewal: 8 months, 40 units —
    // the founder's example, computed from the dates rather than handed the 8.
    const months = monthsRemaining(d("2026-05-01"), d("2027-01-01"))
    expect(midtermChargeBaisa(40, months)).toBe(208_000)
    // The same 40 units on Dec 2 fall in the final month: charge 0, and the
    // renewal invoice a month later counts them.
    const finalMonth = monthsRemaining(d("2026-12-02"), d("2027-01-01"))
    expect(midtermChargeBaisa(40, finalMonth)).toBe(0)
  })
})
