import { describe, expect, it } from "vitest"

/**
 * The money math of the step-3 schedule generator (§8.2, §8.3, §14 rule 2). The
 * generator is a pure module in the app with no app imports, so the runner here
 * reaches it directly by path. apps/app ships no test runner of its own; this
 * suite is where the generator's arithmetic is pinned.
 *
 * What is proven: a whole-term contract's charges reconcile to rent x periods to
 * the baisa; a term that is not a whole number of periods yields the right split
 * with the remainder carried on the LAST charge and nothing lost or invented;
 * the cheque run matches the charge periods one-for-one with the office's own
 * numbers; and every emitted period satisfies the rent_charges period_end >
 * period_start CHECK.
 */

import {
  chequeNumberAt,
  generateSchedule,
  MONTHS_PER_PERIOD,
  rentStartDate,
  type PaymentFrequency,
  type GenerateInput,
} from "../../../../apps/app/src/lib/contracts/generate"

const DAY_MS = 86_400_000
const daysBetween = (from: string, to: string): number =>
  Math.round(
    (new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / DAY_MS
  )

/** A term of exactly `months` calendar months from `start`, expressed as the
 *  inclusive last day the contract table stores (the day before the anniversary). */
const termEnd = (start: string, months: number): string => {
  const d = new Date(`${start}T00:00:00Z`)
  const anniversary = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, d.getUTCDate())
  )
  return new Date(anniversary.getTime() - DAY_MS).toISOString().slice(0, 10)
}

const input = (over: Partial<GenerateInput>): GenerateInput => ({
  startDate: "2026-01-01",
  endDate: "2026-12-31",
  rentBaisa: 250_000,
  frequency: "monthly",
  cheque: null,
  ...over,
})

describe("a whole-term contract reconciles to rent x periods exactly", () => {
  const cases: { frequency: PaymentFrequency; periods: number }[] = [
    { frequency: "monthly", periods: 12 },
    { frequency: "quarterly", periods: 4 },
    { frequency: "semi_annual", periods: 2 },
    { frequency: "annual", periods: 1 },
  ]

  for (const { frequency, periods } of cases) {
    it(`12-month ${frequency}: ${periods} charges, each rent x months, exact total`, () => {
      const rentBaisa = 250_000
      const schedule = generateSchedule(input({ frequency, rentBaisa }))

      expect(schedule.periodCount).toBe(periods)
      expect(schedule.charges).toHaveLength(periods)

      const months = MONTHS_PER_PERIOD[frequency]
      for (const charge of schedule.charges) {
        expect(charge.amountBaisa).toBe(rentBaisa * months)
      }

      // No baisa lost or invented: the ledger sums to a full 12 months of rent.
      const sum = schedule.charges.reduce((t, c) => t + c.amountBaisa, 0)
      expect(sum).toBe(rentBaisa * 12)
      expect(schedule.totalBaisa).toBe(rentBaisa * 12)
    })
  }

  it("tiles periods end-to-end with no gap and no overlap, due on the period start", () => {
    const schedule = generateSchedule(input({ frequency: "quarterly" }))
    expect(schedule.charges[0].periodStart).toBe("2026-01-01")
    expect(schedule.charges.at(-1)?.periodEnd).toBe("2026-12-31")

    for (let i = 0; i < schedule.charges.length; i += 1) {
      const charge = schedule.charges[i]
      expect(charge.dueDate).toBe(charge.periodStart)
      // rent_charges CHECK (period_end > period_start): never a zero-width row.
      expect(daysBetween(charge.periodStart, charge.periodEnd)).toBeGreaterThan(0)
      const next = schedule.charges[i + 1]
      if (next) {
        // period_end is the day before the next period_start: contiguous cover.
        expect(daysBetween(charge.periodEnd, next.periodStart)).toBe(1)
      }
    }
  })
})

/**
 * addMonths with end-of-month clamping, mirroring the generator, so a term can be
 * expressed as a clean whole number of anchored months from an end-of-month start
 * (the day before the N-month anniversary). termEnd() above uses raw Date
 * overflow, which disagrees with the generator's clamp on these starts and would
 * describe a term one day longer than N whole months.
 */
const addMonthsClamped = (iso: string, months: number): string => {
  const d = new Date(`${iso}T00:00:00Z`)
  const year = d.getUTCFullYear()
  const month = d.getUTCMonth() + months
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return new Date(
    Date.UTC(year, month, Math.min(d.getUTCDate(), lastDay))
  ).toISOString().slice(0, 10)
}

/** The inclusive last day of a whole `months`-month term from an end-of-month
 *  start: the day before the anchored anniversary the generator steps to. */
const eomTermEnd = (start: string, months: number): string =>
  new Date(new Date(`${addMonthsClamped(start, months)}T00:00:00Z`).getTime() - DAY_MS)
    .toISOString()
    .slice(0, 10)

describe("end-of-month starts bill every full period exactly (§14 rule 2)", () => {
  // The interior-period bug: a Jan-30 monthly contract's [28 Feb .. 29 Mar]
  // period once measured a whole month plus a spurious two-day stub (441.774
  // instead of 415.000 at 415 OMR), and the inflation flowed into the cheque run
  // and the PDF total. Every one of these starts on a day the following months
  // clamp (>= 29), so a full period MUST still be exactly rent x months_in_period.
  const cases: {
    label: string
    start: string
    frequency: PaymentFrequency
    termMonths: number
    rentBaisa: number
  }[] = [
    { label: "Jan-30 monthly, one year", start: "2026-01-30", frequency: "monthly", termMonths: 12, rentBaisa: 415_000 },
    { label: "Jan-30 quarterly, one year", start: "2026-01-30", frequency: "quarterly", termMonths: 12, rentBaisa: 415_000 },
    { label: "Jan-31 monthly, one year", start: "2026-01-31", frequency: "monthly", termMonths: 12, rentBaisa: 500_000 },
    { label: "Jan-31 quarterly, 18 months", start: "2026-01-31", frequency: "quarterly", termMonths: 18, rentBaisa: 333_000 },
    { label: "Aug-31 semi-annual, one year", start: "2026-08-31", frequency: "semi_annual", termMonths: 12, rentBaisa: 275_000 },
    { label: "Feb-29 leap monthly, one year", start: "2024-02-29", frequency: "monthly", termMonths: 12, rentBaisa: 300_000 },
    { label: "Feb-29 leap quarterly, one year", start: "2024-02-29", frequency: "quarterly", termMonths: 12, rentBaisa: 300_000 },
  ]

  for (const { label, start, frequency, termMonths, rentBaisa } of cases) {
    it(`${label}: every full period is rent x months, total reconciles`, () => {
      const perPeriod = MONTHS_PER_PERIOD[frequency]
      const expectedPeriods = termMonths / perPeriod
      const schedule = generateSchedule({
        startDate: start,
        endDate: eomTermEnd(start, termMonths),
        rentBaisa,
        frequency,
        cheque: { bankName: "Bank Muscat", accountName: "Tenant", firstChequeNumber: "900100" },
      })

      // A whole-month term is a whole number of full periods, no partial stub.
      expect(schedule.periodCount).toBe(expectedPeriods)

      // The regression: NO period may be inflated by an interior clamp. Every
      // period here is full, so each is exactly one period's rent.
      for (const charge of schedule.charges) {
        expect(charge.amountBaisa, `${label} period ${charge.index}`).toBe(rentBaisa * perPeriod)
      }

      // No baisa invented or lost: the ledger and the cheque run both reconcile
      // to rent x total months.
      const sum = schedule.charges.reduce((t, c) => t + c.amountBaisa, 0)
      expect(sum).toBe(rentBaisa * termMonths)
      expect(schedule.totalBaisa).toBe(rentBaisa * termMonths)
      const chequeTotal = schedule.cheques.reduce((t, c) => t + c.amountBaisa, 0)
      expect(chequeTotal).toBe(rentBaisa * termMonths)

      // The periods tile contiguously with no gap or overlap.
      for (let i = 0; i < schedule.charges.length - 1; i += 1) {
        expect(daysBetween(schedule.charges[i].periodEnd, schedule.charges[i + 1].periodStart)).toBe(1)
      }
    })
  }

  it("the exact §14 repro: Jan-30 monthly at 415 OMR bills 415.000 on the Feb-crossing period", () => {
    // 2026-01-30 to 2027-01-29 at 415.000 OMR/month. The old generator billed the
    // [2026-02-28 .. 2026-03-29] period 441.774 and totalled 5006.774; both are now
    // exact.
    const schedule = generateSchedule({
      startDate: "2026-01-30",
      endDate: "2027-01-29",
      rentBaisa: 415_000,
      frequency: "monthly",
      cheque: null,
    })
    const febCrossing = schedule.charges.find((c) => c.periodStart === "2026-02-28")
    expect(febCrossing).toBeDefined()
    expect(febCrossing?.periodEnd).toBe("2026-03-29")
    expect(febCrossing?.amountBaisa).toBe(415_000)
    expect(schedule.totalBaisa).toBe(415_000 * 12)
  })

  it("a partial final stub on an end-of-month start still carries the only rounding", () => {
    // Jan-31 monthly, then a mid-March end: eleven whole anchored months are
    // exact and only the trailing part-month is day-prorated.
    const rentBaisa = 310_000
    const schedule = generateSchedule({
      startDate: "2026-01-31",
      endDate: "2026-03-15",
      rentBaisa,
      frequency: "monthly",
      cheque: null,
    })
    // Period 0: [Jan-31 .. Feb-27] is a full anchored month (Jan-31 -> Feb-28), exact.
    expect(schedule.charges[0].amountBaisa).toBe(rentBaisa)
    // Period 1: [Feb-28 .. Mar-15] is the partial stub, 16 days of the Feb-28->Mar-31
    // anniversary month (31 days): round(310000 * 16 / 31) = 160000.
    expect(schedule.charges[1].amountBaisa).toBe(Math.round((rentBaisa * 16) / 31))
    const sum = schedule.charges.reduce((t, c) => t + c.amountBaisa, 0)
    expect(sum).toBe(schedule.totalBaisa)
  })
})

describe("a term that is not a whole number of periods", () => {
  it("14-month quarterly yields 5 charges (4 full + 1 two-month partial), exact pro-rata", () => {
    const rentBaisa = 300_000
    const start = "2026-01-01"
    const schedule = generateSchedule({
      startDate: start,
      endDate: termEnd(start, 14),
      rentBaisa,
      frequency: "quarterly",
      cheque: null,
    })

    expect(schedule.periodCount).toBe(5)
    // Four full quarters at three months each.
    for (let i = 0; i < 4; i += 1) {
      expect(schedule.charges[i].amountBaisa).toBe(rentBaisa * 3)
    }
    // The partial fifth period is the two leftover whole months, exact.
    expect(schedule.charges[4].amountBaisa).toBe(rentBaisa * 2)

    const sum = schedule.charges.reduce((t, c) => t + c.amountBaisa, 0)
    expect(sum).toBe(rentBaisa * 14)
    expect(schedule.charges.at(-1)?.periodEnd).toBe(termEnd(start, 14))
  })
})

describe("a mid-month stub is day-prorated and the last charge carries the rounding", () => {
  it("a single sub-month term prorates by days", () => {
    // 2026-01-01 to 2026-01-20 inclusive: 20 days of a 31-day month.
    const rentBaisa = 100_000
    const schedule = generateSchedule({
      startDate: "2026-01-01",
      endDate: "2026-01-20",
      rentBaisa,
      frequency: "monthly",
      cheque: null,
    })
    expect(schedule.periodCount).toBe(1)
    // round(100000 * 20 / 31) = round(64516.13) = 64516.
    expect(schedule.charges[0].amountBaisa).toBe(64_516)
    expect(schedule.totalBaisa).toBe(64_516)
  })

  it("full months are exact and only the final partial period rounds", () => {
    // Two full months, then a 20-day stub of a 31-day month.
    const rentBaisa = 100_000
    const schedule = generateSchedule({
      startDate: "2026-01-01",
      endDate: "2026-03-20",
      rentBaisa,
      frequency: "monthly",
      cheque: null,
    })
    expect(schedule.periodCount).toBe(3)
    expect(schedule.charges[0].amountBaisa).toBe(100_000)
    expect(schedule.charges[1].amountBaisa).toBe(100_000)
    // The stub, and the only rounding in the schedule, sits on the last charge.
    expect(schedule.charges[2].amountBaisa).toBe(64_516)
    expect(schedule.totalBaisa).toBe(264_516)
  })

  it("never emits a zero-width period when a boundary lands on the end date", () => {
    // 2026-01-01 to 2026-02-01: the second monthly boundary is a lone day and
    // must fold into the period before it, not become a [x, x] row.
    const schedule = generateSchedule({
      startDate: "2026-01-01",
      endDate: "2026-02-01",
      rentBaisa: 100_000,
      frequency: "monthly",
      cheque: null,
    })
    expect(schedule.periodCount).toBe(1)
    expect(schedule.charges[0].periodStart).toBe("2026-01-01")
    expect(schedule.charges[0].periodEnd).toBe("2026-02-01")
    expect(daysBetween(schedule.charges[0].periodStart, schedule.charges[0].periodEnd)).toBeGreaterThan(0)
  })
})

describe("the cheque run matches the charge periods", () => {
  it("quarterly with a cheque book generates four cheques on the correct due dates", () => {
    const rentBaisa = 300_000
    const schedule = generateSchedule(
      input({
        frequency: "quarterly",
        rentBaisa,
        cheque: {
          bankName: "Bank Muscat",
          accountName: "Ahmed Al Balushi",
          firstChequeNumber: "100200",
        },
      })
    )

    // §8.2: four periods, four cheques.
    expect(schedule.chequeCount).toBe(4)
    expect(schedule.cheques).toHaveLength(4)

    schedule.cheques.forEach((cheque, i) => {
      const charge = schedule.charges[i]
      // One cheque per period, linked both ways.
      expect(cheque.chargeIndex).toBe(i)
      expect(charge.chequeIndex).toBe(i)
      // Correct due date: the period it covers.
      expect(cheque.dueDate).toBe(charge.dueDate)
      // The cheque clears the period's rent to the baisa.
      expect(cheque.amountBaisa).toBe(charge.amountBaisa)
      expect(cheque.bankName).toBe("Bank Muscat")
      expect(cheque.accountName).toBe("Ahmed Al Balushi")
    })

    // The office's own book, sequential from the number they gave.
    expect(schedule.cheques.map((c) => c.chequeNumber)).toEqual([
      "100200",
      "100201",
      "100202",
      "100203",
    ])

    // The cheque run reconciles to the same total as the rent ledger.
    const chequeTotal = schedule.cheques.reduce((t, c) => t + c.amountBaisa, 0)
    expect(chequeTotal).toBe(schedule.totalBaisa)
  })

  it("invents no cheque numbers when the tenant pays by transfer", () => {
    const schedule = generateSchedule(input({ frequency: "monthly", cheque: null }))
    expect(schedule.chequeCount).toBe(0)
    expect(schedule.cheques).toHaveLength(0)
    for (const charge of schedule.charges) expect(charge.chequeIndex).toBeNull()
  })
})

describe("chequeNumberAt", () => {
  it("increments and preserves zero-padding width", () => {
    expect(chequeNumberAt("000045", 0)).toBe("000045")
    expect(chequeNumberAt("000045", 1)).toBe("000046")
    expect(chequeNumberAt("100200", 3)).toBe("100203")
  })
  it("lets a value grow past its width on overflow", () => {
    expect(chequeNumberAt("998", 3)).toBe("1001")
  })
  it("carries a leading non-digit part untouched", () => {
    expect(chequeNumberAt("A-100", 5)).toBe("A-105")
  })
})

describe("reconciliation holds across many shapes (no baisa lost or invented)", () => {
  const frequencies: PaymentFrequency[] = ["monthly", "quarterly", "semi_annual", "annual"]
  const rents = [125_000, 250_000, 333_000, 1_000_000, 7_777]
  const termsInMonths = [1, 2, 3, 6, 11, 12, 13, 14, 18, 24, 25]

  for (const frequency of frequencies) {
    for (const rentBaisa of rents) {
      for (const months of termsInMonths) {
        it(`${frequency} rent=${rentBaisa} term=${months}mo reconciles`, () => {
          const start = "2026-01-01"
          const schedule = generateSchedule({
            startDate: start,
            endDate: termEnd(start, months),
            rentBaisa,
            frequency,
            cheque: {
              bankName: null,
              accountName: null,
              firstChequeNumber: "500000",
            },
          })

          // A whole-month term always bills exactly rent x total months.
          const sum = schedule.charges.reduce((t, c) => t + c.amountBaisa, 0)
          expect(sum).toBe(rentBaisa * months)
          expect(schedule.totalBaisa).toBe(rentBaisa * months)

          // Every full period is exact; only a final short period may differ,
          // and here (whole-month terms) it is still exact.
          const perPeriod = MONTHS_PER_PERIOD[frequency]
          const fullPeriods = Math.floor(months / perPeriod)
          for (let i = 0; i < fullPeriods; i += 1) {
            expect(schedule.charges[i].amountBaisa).toBe(rentBaisa * perPeriod)
          }

          // The cheque run equals the ledger, one per period, and reconciles.
          expect(schedule.chequeCount).toBe(schedule.periodCount)
          const chequeTotal = schedule.cheques.reduce((t, c) => t + c.amountBaisa, 0)
          expect(chequeTotal).toBe(sum)

          // Every period obeys the DB CHECK period_end > period_start.
          for (const charge of schedule.charges) {
            expect(daysBetween(charge.periodStart, charge.periodEnd)).toBeGreaterThan(0)
          }
        })
      }
    }
  }
})

describe("a rent-free fit-out (0056)", () => {
  it("starts rent the day after the fit-out ends", () => {
    expect(rentStartDate("2026-01-01", "2026-02-28")).toBe("2026-03-01")
    expect(rentStartDate("2026-01-15", "2026-01-31")).toBe("2026-02-01")
  })

  it("leaves the lease start alone when there is no fit-out, or a nonsense one", () => {
    expect(rentStartDate("2026-01-01", null)).toBe("2026-01-01")
    expect(rentStartDate("2026-01-01", "")).toBe("2026-01-01")
    expect(rentStartDate("2026-03-01", "2026-02-01")).toBe("2026-03-01")
    expect(rentStartDate("2026-01-01", "2026-02-31")).toBe("2026-01-01")
  })

  it("bills the lease from the rent start, so the fit-out months carry no charge", () => {
    const schedule = generateSchedule({
      startDate: rentStartDate("2026-01-01", "2026-03-31"),
      endDate: "2026-12-31",
      rentBaisa: 500_000,
      frequency: "monthly",
      cheque: null,
    })
    expect(schedule.charges[0].periodStart).toBe("2026-04-01")
    expect(schedule.periodCount).toBe(9)
    expect(schedule.totalBaisa).toBe(9 * 500_000)
  })
})
