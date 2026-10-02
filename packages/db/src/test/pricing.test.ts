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
 *     month, billed only above 20 OMR (0051 retired the 10-unit rule);
 *   • a MINIMUM of 25 OMR a month / 250 OMR a year (0051, the website spec)
 *     — and the WEB module quotes the identical figure, which is what keeps
 *     the checkout quote and the invoice from disagreeing;
 *   • archived units at 100 baisa a month, the same ten months a year.
 */
import {
  ANNUAL_PREPAID_MONTHS,
  ARCHIVED_RATE_BAISA,
  ANNUAL_UNIT_YEAR_BAISA,
  MIDTERM_CAP_MONTHS,
  MIN_ANNUAL_BAISA,
  MIN_MONTHLY_BAISA,
  MONTHLY_RATE_BAISA,
  invoiceTotals,
  midtermChargeBaisa,
  midtermIsBillable,
  monthsRemaining,
  prorateIncreaseBaisa,
  subscriptionAmountBaisa,
  subscriptionLineBaisa,
  subscriptionFloorBaisa,
} from "../../../../apps/app/src/lib/billing/pricing"
/* The WEBSITE's copy of the same arithmetic — the checkout quote. It is the
   other dependency-free mirror of the SQL, and the reason it is imported here
   is that a floor applied in two of the three layers is worse than no floor at
   all: the visitor would be quoted one figure and invoiced another. */
import {
  MIN_ANNUAL_BAISA as WEB_MIN_ANNUAL_BAISA,
  MIN_MONTHLY_BAISA as WEB_MIN_MONTHLY_BAISA,
  isBelowMinimum as webIsBelowMinimum,
  quoteBaisa as webQuoteBaisa,
  quoteIsAtMinimum as webQuoteIsAtMinimum,
  totalBaisa as webTotalBaisa,
} from "../../../../apps/web/src/lib/checkout/plan"

/** ISO date-only strings parse as UTC midnight, matching the UTC date maths. */
const d = (iso: string) => new Date(iso)

describe("a full-term product line, exact to the baisa", () => {
  it("bills 650 baisa per unit per month on a monthly cycle", () => {
    expect(MONTHLY_RATE_BAISA).toBe(650)
    expect(subscriptionLineBaisa(60, "monthly")).toBe(60 * 650) // 39,000
    // From 39 units up the per-unit rate is the whole story; below it the
    // 25 OMR floor is (0051), and that boundary has its own describe below.
    expect(subscriptionLineBaisa(39, "monthly")).toBe(25_350)
    expect(subscriptionLineBaisa(100, "monthly")).toBe(65_000)
  })

  it("bills the founder's 6500 baisa per unit per YEAR on an annual cycle", () => {
    // Pay for 10 months, get 12: the year is 650 × 10 = 6500 — derived, and
    // never the 542 × 12 = 6504 the engine billed before 0038.
    expect(ANNUAL_PREPAID_MONTHS).toBe(10)
    expect(ANNUAL_UNIT_YEAR_BAISA).toBe(MONTHLY_RATE_BAISA * ANNUAL_PREPAID_MONTHS)
    expect(ANNUAL_UNIT_YEAR_BAISA).toBe(6_500)
    // 39 units is the first count the per-unit year clears the floor at.
    expect(subscriptionLineBaisa(39, "annual")).toBe(253_500)
    expect(subscriptionLineBaisa(60, "annual")).toBe(60 * 6_500) // 390,000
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
      { units: 60, cycle: "monthly" }, // 39,000
      { units: 40, cycle: "annual" }, // 40 × 6500 = 260,000
    ])
    expect(totals.subtotalBaisa).toBe(39_000 + 260_000)
    expect(totals.taxBaisa).toBe(0)
    expect(totals.discountBaisa).toBe(0)
    // total is gross; net = total − tax = total while VAT is out of scope.
    expect(totals.totalBaisa).toBe(299_000)
    expect(totals.totalBaisa - totals.taxBaisa).toBe(299_000)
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

describe("the threshold — bill a mid-term add above 20 OMR, else absorb (0051)", () => {
  it("invoices the founder's worked example on its amount", () => {
    // 208,000 > 20,000 → billable: the whole charge is invoiced, not absorbed.
    expect(midtermIsBillable(40, 208_000)).toBe(true)
    expect(midtermChargeBaisa(40, 8)).toBe(208_000)
  })

  it("absorbs an 11-unit increase under 20 OMR — the unit rule is retired", () => {
    // Two months of 11 units is 14,300 baisa: under 20 OMR, so absorbed,
    // however many units it is.
    expect(midtermIsBillable(11, 14_300)).toBe(false)
    expect(midtermChargeBaisa(11, 2)).toBe(0)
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

  it("treats exactly 20 OMR as absorbed (strictly exceeds)", () => {
    expect(midtermIsBillable(10, 20_000)).toBe(false)
    expect(midtermIsBillable(500, 20_000)).toBe(false)
    expect(midtermIsBillable(1, 20_001)).toBe(true)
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

describe("the 25 OMR minimum — the floor under every subscription (0051)", () => {
  it("states the spec's two figures, the annual one derived from ten months", () => {
    expect(MIN_MONTHLY_BAISA).toBe(25_000)
    // TEN monthly floors, not twelve: the annual cycle charges ten months, so
    // the floor keeps the same pay-10-use-12 deal as every count above it.
    expect(MIN_ANNUAL_BAISA).toBe(MIN_MONTHLY_BAISA * ANNUAL_PREPAID_MONTHS)
    expect(MIN_ANNUAL_BAISA).toBe(250_000)
    expect(subscriptionFloorBaisa("monthly")).toBe(25_000)
    expect(subscriptionFloorBaisa("annual")).toBe(250_000)
  })

  it("pins the boundary exactly: 38 units pay the floor, 39 units pay per unit", () => {
    // Monthly: 38 × 650 = 24,700 is under the floor and bills 25,000;
    // 39 × 650 = 25,350 is over it and bills itself.
    expect(subscriptionLineBaisa(38, "monthly")).toBe(25_000)
    expect(subscriptionLineBaisa(39, "monthly")).toBe(25_350)
    // Annual: the same boundary, because both cycles scale by the same ten.
    expect(subscriptionLineBaisa(38, "annual")).toBe(250_000)
    expect(subscriptionLineBaisa(39, "annual")).toBe(253_500)
  })

  it("floors the smallest office in both cycles", () => {
    expect(subscriptionLineBaisa(1, "monthly")).toBe(25_000)
    expect(subscriptionLineBaisa(1, "annual")).toBe(250_000)
    for (let units = 1; units <= 38; units += 1) {
      expect(subscriptionLineBaisa(units, "monthly")).toBe(MIN_MONTHLY_BAISA)
      expect(subscriptionLineBaisa(units, "annual")).toBe(MIN_ANNUAL_BAISA)
    }
  })

  it("prices archived units at 100 baisa — the spec's worked examples", () => {
    expect(ARCHIVED_RATE_BAISA).toBe(100)
    expect(subscriptionAmountBaisa(20, 0, "monthly")).toBe(25_000)
    expect(subscriptionAmountBaisa(40, 0, "monthly")).toBe(26_000)
    expect(subscriptionAmountBaisa(60, 50, "monthly")).toBe(44_000)
    expect(subscriptionAmountBaisa(60, 200, "monthly")).toBe(59_000)
    expect(subscriptionAmountBaisa(150, 100, "monthly")).toBe(107_500)
    expect(subscriptionAmountBaisa(300, 500, "monthly")).toBe(245_000)
    expect(subscriptionAmountBaisa(300, 500, "annual")).toBe(2_450_000)
    expect(subscriptionAmountBaisa(0, 0, "monthly")).toBe(0)
  })

  it("bills nothing at all for a non-positive count — no line, nothing to floor", () => {
    // A trial workspace carries 0 billed units and its period amount must read
    // 0.000, not a phantom 5 OMR. SQL agrees: 0027's invoice builder only
    // makes a line where billed_quantity > 0.
    expect(subscriptionLineBaisa(0, "monthly")).toBe(0)
    expect(subscriptionLineBaisa(0, "annual")).toBe(0)
    expect(subscriptionLineBaisa(-5, "annual")).toBe(0)
  })

  it("leaves mid-term proration unfloored — an add is an increment, not a line", () => {
    // One unit added with 8 months left is 5,200 baisa, not floored: the
    // subscription it joins already pays the floor, and flooring the increment
    // would charge 25 OMR to add a single unit. The 20 OMR threshold absorbs
    // it instead.
    expect(prorateIncreaseBaisa(1, 8)).toBe(5_200)
    expect(prorateIncreaseBaisa(1, 2)).toBe(1_300)
    expect(midtermChargeBaisa(1, 2)).toBe(0)
  })
})

describe("the website's quote and the invoice are the same number", () => {
  /* apps/web quotes in BAISA through totalBaisa(cycle, units); apps/app bills
     in baisa through subscriptionLineBaisa(units, cycle). Two modules, one
     figure — this is the test that catches a floor changed in one of them. */
  const counts = [1, 2, 7, 8, 9, 24, 38, 39, 40, 100, 1_000, 10_000]

  it("agrees on every count, in both cycles", () => {
    for (const units of counts) {
      expect(webTotalBaisa("monthly", units), `monthly at ${units} units`).toBe(
        subscriptionLineBaisa(units, "monthly")
      )
      expect(webTotalBaisa("annual", units), `annual at ${units} units`).toBe(
        subscriptionLineBaisa(units, "annual")
      )
    }
  })

  it("carries the same two floor figures", () => {
    expect(WEB_MIN_MONTHLY_BAISA).toBe(MIN_MONTHLY_BAISA)
    expect(WEB_MIN_ANNUAL_BAISA).toBe(MIN_ANNUAL_BAISA)
  })

  it("says the minimum out loud on exactly the counts the floor decides", () => {
    // The flag the plan chooser and the order summary render their quiet line
    // from: it must be true wherever the quoted total stopped being units ×
    // rate, and false everywhere else, or the website either hides the floor
    // or announces one that is not applying.
    for (const units of counts) {
      for (const cycle of ["monthly", "annual"] as const) {
        const floorDecided =
          webTotalBaisa(cycle, units) > units * 650 * (cycle === "annual" ? 10 : 1)
        expect(webIsBelowMinimum(cycle, units), `${cycle} at ${units} units`).toBe(
          floorDecided
        )
      }
    }
    expect(webIsBelowMinimum("monthly", 38)).toBe(true)
    expect(webIsBelowMinimum("monthly", 39)).toBe(false)
    expect(webIsBelowMinimum("annual", 38)).toBe(true)
    expect(webIsBelowMinimum("annual", 39)).toBe(false)
    // Nothing to say when there is nothing to bill.
    expect(webIsBelowMinimum("monthly", 0)).toBe(false)
  })

  it("quotes archived units exactly as the invoice bills them", () => {
    const pairs: [number, number][] = [
      [0, 0], [1, 0], [20, 0], [40, 0], [60, 50], [60, 200], [150, 100], [300, 500], [0, 30],
    ]
    for (const [active, archived] of pairs) {
      for (const cycle of ["monthly", "annual"] as const) {
        expect(webQuoteBaisa(cycle, active, archived), `${cycle} ${active}/${archived}`).toBe(
          subscriptionAmountBaisa(active, archived, cycle)
        )
        const raw = (active * 650 + archived * 100) * (cycle === "annual" ? 10 : 1)
        expect(webQuoteIsAtMinimum(cycle, active, archived)).toBe(raw > 0 && raw < MIN_MONTHLY_BAISA * (cycle === "annual" ? 10 : 1))
      }
    }
  })
})
