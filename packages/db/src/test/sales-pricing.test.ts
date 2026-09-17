import { describe, expect, it } from "vitest"

/**
 * Unit tests for the unit-sale arithmetic mirror
 * (apps/app/src/lib/sales/pricing.ts), the dependency-free module the sale form
 * uses to preview a deal's yield and its instalment plan. Every money figure is
 * an exact baisa integer; the two ratio figures are exponent-safe quotients. The
 * instalment rows it produces are what public.generate_sale_installments() in
 * 0044 stores verbatim, so the split MUST tie out to the financed amount to the
 * baisa. The module has no imports, so it is loaded directly by relative path
 * from packages/db's vitest, exactly like pricing.test.ts.
 */
import {
  annualRentFromMonthly,
  generateInstallmentPlan,
  priceToRent,
} from "../../../../apps/app/src/lib/sales/pricing"

describe("price-to-rent and gross yield", () => {
  it("reads the price as a multiple of the annual rent", () => {
    // 120,000 OMR sale, 6,000 OMR/year rent → 20 years of rent, 5% gross yield.
    const { yearsEquivalent, grossYieldPct } = priceToRent({
      salePriceBaisa: 120_000_000,
      annualRentBaisa: 6_000_000,
    })
    expect(yearsEquivalent).toBe(20)
    expect(grossYieldPct).toBe(5)
  })

  it("is exponent-safe: the same ratio in baisa or in OMR", () => {
    // The 1000 factor cancels, so baisa figures and OMR figures agree.
    const inBaisa = priceToRent({ salePriceBaisa: 90_000_000, annualRentBaisa: 7_200_000 })
    const inOmr = priceToRent({ salePriceBaisa: 90_000, annualRentBaisa: 7_200 })
    expect(inBaisa.yearsEquivalent).toBe(inOmr.yearsEquivalent)
    expect(inBaisa.grossYieldPct).toBeCloseTo(inOmr.grossYieldPct, 9)
    expect(inBaisa.yearsEquivalent).toBeCloseTo(12.5, 9)
    expect(inBaisa.grossYieldPct).toBeCloseTo(8, 9)
  })

  it("guards a zero annual rent without dividing by zero", () => {
    const { yearsEquivalent, grossYieldPct } = priceToRent({
      salePriceBaisa: 50_000_000,
      annualRentBaisa: 0,
    })
    expect(yearsEquivalent).toBe(0)
    expect(grossYieldPct).toBe(0)
  })

  it("guards a zero sale price for the yield", () => {
    const { yearsEquivalent, grossYieldPct } = priceToRent({
      salePriceBaisa: 0,
      annualRentBaisa: 6_000_000,
    })
    expect(grossYieldPct).toBe(0)
    expect(yearsEquivalent).toBe(0)
  })

  it("annualises a monthly rent as a plain integer product", () => {
    expect(annualRentFromMonthly(500_000)).toBe(6_000_000)
    expect(annualRentFromMonthly(0)).toBe(0)
  })
})

describe("the instalment split ties out to the baisa", () => {
  it("splits an evenly divisible financed amount into equal rows", () => {
    const plan = generateInstallmentPlan({
      salePriceBaisa: 100_000,
      downPaymentBaisa: 10_000,
      months: 3,
      startDate: "2026-01-15",
    })
    expect(plan.monthlyBaisa).toBe(30_000)
    expect(plan.rows.map((r) => r.amountBaisa)).toEqual([30_000, 30_000, 30_000])
    expect(plan.rows.reduce((s, r) => s + r.amountBaisa, 0)).toBe(90_000)
  })

  it("folds the rounding remainder onto the LAST row", () => {
    // 100,000 financed over 3 → 33,333 each, remainder 1 lands on the last row.
    const plan = generateInstallmentPlan({
      salePriceBaisa: 100_000,
      downPaymentBaisa: 0,
      months: 3,
      startDate: "2026-01-01",
    })
    expect(plan.monthlyBaisa).toBe(33_333)
    expect(plan.rows.map((r) => r.amountBaisa)).toEqual([33_333, 33_333, 33_334])
    // The whole point: nothing lost or invented.
    expect(plan.rows.reduce((s, r) => s + r.amountBaisa, 0)).toBe(100_000)
  })

  it("ties out exactly for a spread of awkward amounts and terms", () => {
    const cases = [
      { sale: 1_000_000, down: 0, months: 7 },
      { sale: 999_997, down: 33_333, months: 11 },
      { sale: 25_000_000, down: 5_000_000, months: 24 },
      { sale: 123_457, down: 1, months: 6 },
    ]
    for (const c of cases) {
      const plan = generateInstallmentPlan({
        salePriceBaisa: c.sale,
        downPaymentBaisa: c.down,
        months: c.months,
        startDate: "2026-03-31",
      })
      expect(plan.rows).toHaveLength(c.months)
      const sum = plan.rows.reduce((s, r) => s + r.amountBaisa, 0)
      expect(sum, `sum of ${JSON.stringify(c)}`).toBe(c.sale - c.down)
      // Every row but the last carries the even figure; the last carries >= it.
      for (const row of plan.rows.slice(0, -1)) {
        expect(row.amountBaisa).toBe(plan.monthlyBaisa)
      }
      expect(plan.rows.at(-1)!.amountBaisa).toBeGreaterThanOrEqual(plan.monthlyBaisa)
    }
  })

  it("tiles due dates one whole month apart, clamping month-ends", () => {
    const plan = generateInstallmentPlan({
      salePriceBaisa: 90_000,
      downPaymentBaisa: 0,
      months: 3,
      startDate: "2026-01-31",
    })
    // Down payment sits at the sale date; instalment 1 is one month later, and
    // 31 Jan + 1 month clamps to 28 Feb.
    expect(plan.rows.map((r) => [r.seq, r.dueDate])).toEqual([
      [1, "2026-02-28"],
      [2, "2026-03-31"],
      [3, "2026-04-30"],
    ])
  })

  it("rejects nonsense inputs a caller should have caught", () => {
    expect(() =>
      generateInstallmentPlan({ salePriceBaisa: 100, downPaymentBaisa: 0, months: 0, startDate: "2026-01-01" })
    ).toThrow(/months/)
    expect(() =>
      generateInstallmentPlan({ salePriceBaisa: 100, downPaymentBaisa: 200, months: 3, startDate: "2026-01-01" })
    ).toThrow(/downPaymentBaisa/)
    expect(() =>
      generateInstallmentPlan({ salePriceBaisa: 100.5, downPaymentBaisa: 0, months: 3, startDate: "2026-01-01" })
    ).toThrow(/integer/)
  })
})
