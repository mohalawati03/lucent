import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * The TypeScript pricing mirrors, held to the SQL meter (0064).
 *
 * Two mirrors exist, on purpose, and neither may drift from the database:
 *   • apps/app/src/lib/billing/pricing.ts — the platform's copy, brackets and
 *     all, which the subscription page, the invoice PDF and the admin read;
 *   • apps/web/src/lib/checkout/plan.ts — the website's checkout quote, LIST
 *     price only (the brackets are never published), and self-serve stops at
 *     100 units, inside the first bracket, so the quote and the first invoice
 *     can never disagree.
 * Each figure below is asserted against the database function that bills it,
 * not against a constant this file restates — so a change in one of the three
 * layers fails here.
 *
 * The October 2026 price list these tests lock:
 *   • 950 baisa per active unit a month; archived units free;
 *   • a 15 OMR monthly minimum (0068) and a 250 OMR monthly maximum (× 10 a year);
 *   • annual: ten months charged for twelve;
 *   • the private brackets, 950 / 850 / 750 / 650, on the WHOLE count;
 *   • annual mid-term additions: the month's increase × months left (≤ 10),
 *     invoiced only above 20 OMR, nothing in the final month.
 */
import {
  ANNUAL_PREPAID_MONTHS,
  LIST_RATE_BAISA,
  MAX_ANNUAL_BAISA,
  MAX_MONTHLY_BAISA,
  MIDTERM_CAP_MONTHS,
  MIN_ANNUAL_BAISA,
  MIN_MONTHLY_BAISA,
  bracketRateBaisa,
  invoiceTotals,
  meterMonth,
  midtermChargeBaisa,
  midtermIsBillable,
  monthsRemaining,
  subscriptionCapBaisa,
  subscriptionFloorBaisa,
  subscriptionLineBaisa,
} from "../../../../apps/app/src/lib/billing/pricing"
import {
  MAX_MONTHLY_BAISA as WEB_MAX_MONTHLY_BAISA,
  MIN_ANNUAL_BAISA as WEB_MIN_ANNUAL_BAISA,
  MIN_MONTHLY_BAISA as WEB_MIN_MONTHLY_BAISA,
  UNITS_MAX as WEB_UNITS_MAX,
  UNIT_PRICE_BAISA as WEB_UNIT_PRICE_BAISA,
  clampUnits as webClampUnits,
  isAboveMaximum as webIsAboveMaximum,
  isBelowMinimum as webIsBelowMinimum,
  totalBaisa as webTotalBaisa,
} from "../../../../apps/web/src/lib/checkout/plan"

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const sql = async (query: string, params: unknown[] = []) =>
  n(
    (
      await asRole(world.db, { role: "service_role" }, (tx) =>
        tx.query<{ v: unknown }>(query, params)
      )
    )[0].v
  )

const dbLine = (units: number, cycle: "monthly" | "annual") =>
  sql("select app.subscription_line_baisa($1::integer, $2::public.billing_cycle) as v", [units, cycle])

/** ISO date-only strings parse as UTC midnight, matching the UTC date maths. */
const d = (iso: string) => new Date(iso)

describe("the price list, as constants", () => {
  it("states 950, 15 / 250 OMR a month and ten months a year in both mirrors", async () => {
    expect(LIST_RATE_BAISA).toBe(950)
    expect(WEB_UNIT_PRICE_BAISA).toBe(950)
    expect(await sql("select app.subscription_unit_rate_baisa('monthly') as v")).toBe(LIST_RATE_BAISA)

    expect(MIN_MONTHLY_BAISA).toBe(15_000)
    expect(WEB_MIN_MONTHLY_BAISA).toBe(15_000)
    expect(await sql("select app.subscription_floor_baisa('monthly') as v")).toBe(MIN_MONTHLY_BAISA)
    expect(await sql("select app.subscription_floor_baisa('annual') as v")).toBe(MIN_ANNUAL_BAISA)
    expect(WEB_MIN_ANNUAL_BAISA).toBe(MIN_ANNUAL_BAISA)

    expect(MAX_MONTHLY_BAISA).toBe(250_000)
    expect(WEB_MAX_MONTHLY_BAISA).toBe(250_000)
    expect(await sql("select app.subscription_cap_baisa('monthly') as v")).toBe(MAX_MONTHLY_BAISA)
    expect(await sql("select app.subscription_cap_baisa('annual') as v")).toBe(MAX_ANNUAL_BAISA)

    expect(ANNUAL_PREPAID_MONTHS).toBe(10)
    expect(subscriptionFloorBaisa("annual")).toBe(MIN_MONTHLY_BAISA * 10)
    expect(subscriptionCapBaisa("annual")).toBe(MAX_MONTHLY_BAISA * 10)
  })
})

describe("the platform mirror agrees with the database, count for count", () => {
  // Every boundary the meter has: the floor (15/16), the brackets (100/101,
  // 250/251, 500/501), the cap at 750 (333/334) and far past it.
  const COUNTS = [0, 1, 8, 15, 16, 20, 26, 27, 40, 50, 60, 99, 100, 101, 120, 150, 250, 251, 300, 333, 334, 500, 501, 600, 10_000]

  it("bills every boundary to the same baisa, both cycles", async () => {
    for (const units of COUNTS) {
      for (const cycle of ["monthly", "annual"] as const) {
        expect(subscriptionLineBaisa(units, cycle), `${units} units, ${cycle}`).toBe(await dbLine(units, cycle))
      }
    }
  })

  it("prices the bracket of the whole count", async () => {
    for (const units of COUNTS) {
      expect(bracketRateBaisa(units), `${units} units`).toBe(
        await sql("select app.subscription_bracket_rate_baisa($1::integer) as v", [units])
      )
    }
    expect(subscriptionLineBaisa(100, "monthly")).toBe(95_000)
    expect(subscriptionLineBaisa(101, "monthly")).toBe(85_850) // the cliff, kept
  })

  it("names the floor and the cap when they decide", () => {
    expect(meterMonth(8)).toMatchObject({ amountBaisa: 15_000, floorApplied: true, capApplied: false })
    expect(meterMonth(16)).toMatchObject({ amountBaisa: 15_200, floorApplied: false, capApplied: false })
    expect(meterMonth(600)).toMatchObject({
      rateBaisa: 650,
      subtotalBaisa: 390_000,
      amountBaisa: 250_000,
      capApplied: true,
      floorApplied: false,
    })
    // a negotiated rate replaces the bracket; the bracket is kept for history
    expect(meterMonth(120, { customRateBaisa: 700 })).toMatchObject({
      rateBaisa: 700,
      rateSource: "custom",
      bracketRateBaisa: 850,
      amountBaisa: 84_000,
    })
  })

  it("agrees with the database meter at a negotiated rate, floor and cap", async () => {
    for (const [units, rate] of [
      [263, 950],
      [264, 950],
      [384, 650],
      [385, 650],
      [10, 700],
    ] as const) {
      expect(meterMonth(units, { customRateBaisa: rate }).amountBaisa, `${units} × ${rate}`).toBe(
        await sql("select app.subscription_month_baisa($1, $2, 15000, 250000) as v", [units, rate])
      )
    }
  })

  it("rolls lines into an invoice", () => {
    expect(
      invoiceTotals([
        { units: 60, cycle: "monthly" },
        { units: 40, cycle: "annual" },
      ])
    ).toEqual({ subtotalBaisa: 57_000 + 380_000, discountBaisa: 0, taxBaisa: 0, totalBaisa: 437_000 })
  })
})

describe("the website quote agrees with the invoice it leads to", () => {
  it("quotes every self-serve count exactly as the first invoice bills it", async () => {
    expect(WEB_UNITS_MAX).toBe(100)
    for (let units = 1; units <= WEB_UNITS_MAX; units += 1) {
      for (const cycle of ["monthly", "annual"] as const) {
        const quote = webTotalBaisa(cycle, units)
        expect(quote, `${units} units, ${cycle}`).toBe(subscriptionLineBaisa(units, cycle))
      }
    }
    // and the database, at the edges of that range
    for (const units of [1, 15, 16, 100]) {
      expect(webTotalBaisa("monthly", units)).toBe(await dbLine(units, "monthly"))
      expect(webTotalBaisa("annual", units)).toBe(await dbLine(units, "annual"))
    }
  })

  it("never takes a self-serve order above 100 units", () => {
    expect(webClampUnits(101)).toBe(100)
    expect(webClampUnits(5_000)).toBe(100)
    expect(webClampUnits(0)).toBe(1)
  })

  it("says the minimum out loud below 16 units and the maximum from 264", () => {
    expect(webIsBelowMinimum("monthly", 15)).toBe(true)
    expect(webIsBelowMinimum("monthly", 16)).toBe(false)
    expect(webIsBelowMinimum("annual", 15)).toBe(true)
    expect(webIsAboveMaximum("monthly", 263)).toBe(false)
    expect(webIsAboveMaximum("monthly", 264)).toBe(true)
    // the list figure the site would show above the self-serve range
    expect(webTotalBaisa("monthly", 300)).toBe(250_000)
  })
})

describe("an annual term's mid-term additions", () => {
  it("counts whole months, partial months rounded up", () => {
    expect(monthsRemaining(d("2026-05-01"), d("2027-01-01"))).toBe(8)
    expect(monthsRemaining(d("2026-04-15"), d("2027-01-01"))).toBe(9)
    expect(monthsRemaining(d("2027-01-01"), d("2027-01-01"))).toBe(0)
  })

  it("charges what the extra units add to a month, × the months left", () => {
    // 40 → 80 with 8 months left: (76,000 − 38,000) × 8
    expect(midtermChargeBaisa(40, 80, 8)).toBe(304_000)
    // capped at the annual deal's ten months
    expect(MIDTERM_CAP_MONTHS).toBe(10)
    expect(midtermChargeBaisa(40, 80, 12)).toBe(380_000)
  })

  it("rolls small additions, the final month, and additions that add nothing", () => {
    expect(midtermChargeBaisa(80, 82, 7)).toBe(0) // 13,300: under 20 OMR
    expect(midtermIsBillable(20_000)).toBe(false) // exactly 20 OMR is still absorbed
    expect(midtermIsBillable(20_001)).toBe(true)
    expect(midtermChargeBaisa(40, 200, 1)).toBe(0) // the renewal counts them
    expect(midtermChargeBaisa(400, 450, 8)).toBe(0) // already at the cap
    expect(midtermChargeBaisa(100, 101, 8)).toBe(0) // the cliff: the month goes DOWN
    expect(midtermChargeBaisa(10, 15, 8)).toBe(0) // both under the floor
    // crossing the floor charges only what the month rises ABOVE it:
    // 10 units bill the 15.000 minimum, 20 bill 19.000 → 4.000 × 8
    expect(midtermChargeBaisa(10, 20, 8)).toBe(32_000)
    expect(midtermChargeBaisa(80, 40, 8)).toBe(0) // removals wait for the renewal
  })
})
