import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * The TypeScript price lists, held to the database (0071).
 *
 * Two mirrors exist, on purpose, and neither may drift from SQL:
 *   • apps/app/src/lib/billing/pricing.ts — the platform's copy, which the
 *     admin's MRR and goal figures, the dialogs and the subscription page read;
 *   • apps/web/src/lib/checkout/plan.ts — the website's checkout, which quotes
 *     a plan and charges for it, so its figure and the first invoice must agree.
 * Each figure is asserted against the database function that bills it, not
 * against a constant this file restates — so a change in one of the three
 * layers fails here.
 *
 * The list these tests lock: Property Sales 29 OMR a month or 290 a year;
 * Property Management 49 or 490; a year is ten months' price for twelve; MRR
 * counts an annual plan at its price ÷ 12; the 800 OMR goal needs 28 offices
 * on sales, 17 on rental, or 21 at the two plans' average.
 */
import {
  ANNUAL_PREPAID_MONTHS,
  MIXED_MONTH_BAISA,
  MRR_GOAL_BAISA,
  PLAN_PRICES_BAISA,
  clientsNeeded,
  cycleMonths,
  monthlyEquivalentBaisa,
  planPriceBaisa,
} from "../../../../apps/app/src/lib/billing/pricing"
import {
  ANNUAL_MONTHS_PAID as WEB_ANNUAL_MONTHS_PAID,
  PLAN_PRICES_BAISA as WEB_PLAN_PRICES_BAISA,
  annualSavingBaisa as webAnnualSavingBaisa,
  baisaToOmr as webBaisaToOmr,
  totalBaisa as webTotalBaisa,
} from "../../../../apps/web/src/lib/checkout/plan"
import { PLAN_PRICES_OMR as WEB_PLAN_PRICES_OMR, YEARLY_PLAN_MONTHS as WEB_YEARLY_PLAN_MONTHS } from "../../../../apps/web/src/lib/pricing"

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

const dbPrice = (plan: string, cycle: string) =>
  sql("select app.plan_price_baisa($1, $2::public.billing_cycle) as v", [plan, cycle])

const PLANS = ["sales", "rental"] as const
const CYCLES = ["monthly", "annual"] as const

describe("the price list", () => {
  it("is the same in the database, on the platform and on the website", async () => {
    for (const plan of PLANS) {
      for (const cycle of CYCLES) {
        const db = await dbPrice(plan, cycle)
        expect(planPriceBaisa(plan, cycle)).toBe(db)
        expect(PLAN_PRICES_BAISA[plan][cycle]).toBe(db)
        expect(webTotalBaisa(plan, cycle)).toBe(db)
        expect(WEB_PLAN_PRICES_BAISA[plan][cycle]).toBe(db)
        // the website's marketing figures are the same prices in OMR
        expect(WEB_PLAN_PRICES_OMR[plan][cycle] * 1000).toBe(db)
      }
    }
  })

  it("prices a year at ten months, everywhere", async () => {
    expect(ANNUAL_PREPAID_MONTHS).toBe(10)
    expect(WEB_ANNUAL_MONTHS_PAID).toBe(10)
    expect(WEB_YEARLY_PLAN_MONTHS).toBe(10)
    for (const plan of PLANS) {
      expect(await dbPrice(plan, "annual")).toBe((await dbPrice(plan, "monthly")) * 10)
      // two months free, said as a saving: twelve monthly invoices less the year
      expect(webAnnualSavingBaisa(plan)).toBe((await dbPrice(plan, "monthly")) * 2)
    }
  })

  it("prints a price as the invoice does: three decimals, Western digits", () => {
    expect(webBaisaToOmr(webTotalBaisa("sales", "monthly"))).toBe("29.000")
    expect(webBaisaToOmr(webTotalBaisa("rental", "annual"))).toBe("490.000")
  })

  it("prices no other plan — the subscription row's own check refuses one", async () => {
    const rows = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ v: unknown }>("select app.plan_price_baisa('both', 'monthly') as v")
    )
    expect(rows[0].v).toBeNull()
  })
})

describe("monthly recurring revenue", () => {
  it("counts a monthly plan at its price and an annual one at its price ÷ 12, as SQL rounds", async () => {
    for (const plan of PLANS) {
      for (const cycle of CYCLES) {
        const price = await dbPrice(plan, cycle)
        const months = await sql("select app.subscription_cycle_months($1::public.billing_cycle) as v", [cycle])
        expect(cycleMonths(cycle)).toBe(months)
        const db = await sql("select round($1::numeric / $2)::bigint as v", [price, months])
        expect(monthlyEquivalentBaisa(price, cycle)).toBe(db)
      }
    }
    // 490 a year is 40.833 a month; 290 a year 24.167
    expect(monthlyEquivalentBaisa(490_000, "annual")).toBe(40_833)
    expect(monthlyEquivalentBaisa(290_000, "annual")).toBe(24_167)
  })

  it("needs 28 on sales, 17 on rental or 21 mixed to reach 800 OMR from nothing", () => {
    expect(MRR_GOAL_BAISA).toBe(800_000)
    expect(MIXED_MONTH_BAISA).toBe(39_000)
    expect(clientsNeeded(0)).toEqual({ sales: 28, rental: 17, mixed: 21 })
    // part of the way there, and past it
    expect(clientsNeeded(490_000)).toEqual({ sales: 11, rental: 7, mixed: 8 })
    expect(clientsNeeded(900_000)).toEqual({ sales: 0, rental: 0, mixed: 0 })
  })
})
