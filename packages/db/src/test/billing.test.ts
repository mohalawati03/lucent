import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * Step 13 — the subscription BILLING ENGINE (spec §11, §7, §14), migration 0027
 * as re-priced by 0038 to the founder's locked terms.
 *
 * What this file pins:
 *   1. Money is exact to the baisa — monthly 650 per unit, annual 6500 per unit
 *      per YEAR (pay for 10 months, get 12; never 542 × 12 = 6504) — and the
 *      invoice is one row per active product, gross-and-net-capable.
 *   2. The §11 mid-term threshold bills above 10 units OR 20 OMR and absorbs
 *      otherwise, at 650 baisa per unit per whole MONTH remaining to renewal,
 *      partial months rounded up, capped at the annual deal's 10 months — and
 *      a final-month add is not invoiced mid-term at all.
 *   3. take_unit_snapshot() is idempotent per org per month.
 *   4. The 14-day grace machine sets read_only — the exact state the customer app
 *      already refuses writes for — and never locks out or deletes.
 *   5. Invoice numbers are race-safe unique (sequence-backed trigger).
 *   6. RLS holds: an org owner reads only THEIR subscription invoices; a platform
 *      admin reads across; a non-billing caller cannot run any engine RPC.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const svc = <T>(run: Parameters<typeof asRole<T>>[2]) =>
  asRole(world.db, { role: "service_role" }, run)

const admin = () => ({ userId: world.platformAdmin.authId })
const orgAOwner = () => ({ userId: world.a.owner.authId, email: world.a.owner.email })
const orgBOwner = () => ({ userId: world.b.owner.authId, email: world.b.owner.email })

type Invoice = {
  id: string
  invoice_number: string
  subtotal_baisa: unknown
  discount_baisa: unknown
  tax_baisa: unknown
  total_baisa: unknown
  status: string
}
type Line = { product: string; quantity: unknown; unit_rate_baisa: unknown; amount_baisa: unknown }

const invoiceById = (id: string) =>
  svc((tx) =>
    tx.query<Invoice>("select * from public.subscription_invoices where id = $1", [id])
  ).then((r) => r[0])

const linesFor = (id: string) =>
  svc((tx) =>
    tx.query<Line>(
      "select product, quantity, unit_rate_baisa, amount_baisa from public.subscription_invoice_lines where invoice_id = $1 order by product",
      [id]
    )
  )

// ═══════════════════════════════════════════════════════════════════════════
// 1. Exact money — monthly and annual, one line per product
// ═══════════════════════════════════════════════════════════════════════════

describe("invoice totals, exact to the baisa", () => {
  beforeAll(async () => {
    // A fresh subscription: activated after the world's seed unit count, so
    // (0051) the invoice bills the quantity declared at checkout — the count
    // decides only once one has been taken since the product went live.
    await svc((tx) =>
      tx.query("update public.org_products set activated_at = now() where org_id in ($1, $2)", [
        world.a.id,
        world.b.id,
      ])
    )
  })

  it("bills a monthly product at 650 baisa per unit per month", async () => {
    // Org A: property, monthly (the world default), at 60 units — above the
    // 25 OMR minimum (0051), so the per-unit arithmetic is what decides.
    await svc((tx) =>
      tx.query(
        "update public.org_products set billed_quantity = 60 where org_id = $1 and product = 'property'",
        [world.a.id]
      )
    )
    const id = await svc((tx) =>
      tx
        .query<{ id: string }>(
          "select public.generate_subscription_invoice($1, $2) as id",
          [world.a.id, "2030-01-01"]
        )
        .then((r) => r[0].id)
    )
    const invoice = await invoiceById(id)
    const lines = await linesFor(id)

    expect(lines).toHaveLength(1)
    expect(lines[0].product).toBe("property")
    expect(n(lines[0].quantity)).toBe(60)
    expect(n(lines[0].unit_rate_baisa)).toBe(650)
    expect(n(lines[0].amount_baisa)).toBe(60 * 650) // 39,000
    expect(n(invoice.subtotal_baisa)).toBe(39_000)
    expect(n(invoice.total_baisa)).toBe(39_000)
    // gross-and-net-capable: the tax column exists and computes zero.
    expect(n(invoice.tax_baisa)).toBe(0)
    expect(n(invoice.total_baisa) - n(invoice.tax_baisa)).toBe(39_000)
    expect(invoice.invoice_number).toMatch(/^LC-\d{4}-\d{5}$/)

    await svc((tx) =>
      tx.query(
        "update public.org_products set billed_quantity = 24 where org_id = $1 and product = 'property'",
        [world.a.id]
      )
    )
  })

  it("bills an annual product at the founder's 6500 baisa per unit per YEAR", async () => {
    // Move org B's property product to annual at 60 units. Pay for 10 months,
    // get 12: 60 × 6500 = 390,000 — never 60 × 542 × 12 = 390,240.
    await svc((tx) =>
      tx.query(
        "update public.org_products set billing_cycle = 'annual', billed_quantity = 60 where org_id = $1 and product = 'property'",
        [world.b.id]
      )
    )
    const id = await svc((tx) =>
      tx
        .query<{ id: string }>("select public.generate_subscription_invoice($1, $2) as id", [
          world.b.id,
          "2030-02-01",
        ])
        .then((r) => r[0].id)
    )
    const lines = await linesFor(id)
    const invoice = await invoiceById(id)

    expect(lines).toHaveLength(1)
    // The line's rate column records the ONE customer-facing rate — 650 for
    // both cycles, never 0.542; the AMOUNT is the founder's flat year, so the
    // annual advantage on paper is months 11 and 12 free, not a lower rate.
    expect(n(lines[0].unit_rate_baisa)).toBe(650)
    expect(n(lines[0].amount_baisa)).toBe(60 * 6_500) // 390,000
    expect(n(invoice.total_baisa)).toBe(390_000)
  })

  it("puts one line per active product on a single invoice", async () => {
    // Give org B a second active product (daycare, 10 units, monthly) and bill a
    // fresh period: property (annual) + daycare (monthly) = two lines.
    await svc((tx) =>
      tx.query(
        `insert into public.org_products
           (org_id, product, status, billed_quantity, unit_rate_baisa, billing_cycle, activated_at)
         values ($1, 'daycare', 'active', 50, 0, 'monthly', now())`,
        [world.b.id]
      )
    )
    const id = await svc((tx) =>
      tx
        .query<{ id: string }>("select public.generate_subscription_invoice($1, $2) as id", [
          world.b.id,
          "2030-03-01",
        ])
        .then((r) => r[0].id)
    )
    const lines = await linesFor(id)
    const invoice = await invoiceById(id)

    expect(lines).toHaveLength(2)
    expect([...lines.map((l) => l.product)].sort()).toEqual(["daycare", "property"])
    // daycare: 50 × 650 = 32,500 (monthly). property: 60 × 6500 = 390,000 (annual).
    expect(n(lines.find((l) => l.product === "daycare")!.amount_baisa)).toBe(32_500)
    expect(n(lines.find((l) => l.product === "property")!.amount_baisa)).toBe(390_000)
    expect(n(invoice.subtotal_baisa)).toBe(32_500 + 390_000)
  })

  it("is idempotent per org per period — a second call returns the same invoice", async () => {
    const first = await svc((tx) =>
      tx
        .query<{ id: string }>("select public.generate_subscription_invoice($1, $2) as id", [
          world.a.id,
          "2030-01-01",
        ])
        .then((r) => r[0].id)
    )
    const second = await svc((tx) =>
      tx
        .query<{ id: string }>("select public.generate_subscription_invoice($1, $2) as id", [
          world.a.id,
          "2030-01-01",
        ])
        .then((r) => r[0].id)
    )
    expect(second).toBe(first)
    const count = await svc((tx) =>
      tx.query<{ c: string }>(
        "select count(*)::text as c from public.subscription_invoices where org_id = $1 and period_start = '2030-01-01'",
        [world.a.id]
      )
    )
    expect(count[0].c).toBe("1")
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 2. Mid-term proration threshold — both sides (§11)
// ═══════════════════════════════════════════════════════════════════════════

describe("mid-term unit increase, 650 per unit per whole month remaining, capped at 10", () => {
  beforeAll(async () => {
    // A renewal on a month boundary, so both exact and rounded-up month counts
    // can be pinned from plain add dates.
    await svc((tx) =>
      tx.query(
        "update public.organizations set current_period_end = '2027-01-01' where id = $1",
        [world.a.id]
      )
    )
  })

  const prorate = (units: number, addedOn: string) =>
    svc((tx) =>
      tx
        .query<{ v: string }>("select public.prorate_unit_increase($1, $2, $3::date) as v", [
          world.a.id,
          units,
          addedOn,
        ])
        .then((r) => n(r[0].v))
    )

  it("invoices the founder's worked example: 40 units, 8 months left", async () => {
    // 2026-05-01 → 2027-01-01 is exactly 8 months: 40 × 650 × 8 = 208,000.
    expect(await prorate(40, "2026-05-01")).toBe(208_000)
  })

  it("absorbs an 11-unit increase under 20 OMR — the unit rule is retired (0051)", async () => {
    // Nov 2 → Jan 1 spans a part-month, billed as 2: 11 × 650 × 2 = 14,300,
    // under the 20 OMR threshold. Before 0051 more than ten units was enough
    // to invoice it; the spec invoices a mid-term add only above 20 OMR.
    expect(await prorate(11, "2026-11-02")).toBe(0)
    // 16 units over the same two months: 20,800 > 20,000 → invoiced.
    expect(await prorate(16, "2026-11-02")).toBe(20_800)
  })

  it("absorbs an 8-unit increase that is also under 20 OMR", async () => {
    // Two months: 8 × 650 × 2 = 10,400; 8 ≤ 10 AND ≤ 20,000 → absorbed.
    expect(await prorate(8, "2026-11-02")).toBe(0)
  })

  it("invoices an 8-unit increase on the AMOUNT rule when it exceeds 20 OMR", async () => {
    // A full year of months is capped at the annual deal's 10:
    // 8 × 650 × 10 = 52,000 > 20,000 → billed on the OR.
    expect(await prorate(8, "2026-01-01")).toBe(52_000)
  })

  it("caps a month-1 add at exactly the annual deal", async () => {
    // 12 months left bills 10: 40 × 650 × 10 = 260,000 — the same 40 × 6500
    // the year costs from day one, so adding early is never the worse deal.
    expect(await prorate(40, "2026-01-01")).toBe(260_000)
  })

  it("invoices nothing in the final month, whatever the unit count", async () => {
    // Dec 2 → Jan 1 is one month or less: 40 units clear the unit rule, and
    // still nothing is billed mid-term — the renewal invoice counts them.
    expect(await prorate(40, "2026-12-02")).toBe(0)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 3. Snapshot idempotency
// ═══════════════════════════════════════════════════════════════════════════

describe("take_unit_snapshot", () => {
  it("captures one row per org per month and is idempotent", async () => {
    // A future month with no seeded snapshot: the first run inserts one row for
    // each of the three world orgs, the second inserts nothing.
    const first = await svc((tx) =>
      tx
        .query<{ v: string }>("select public.take_unit_snapshot(now() + interval '2 months') as v")
        .then((r) => n(r[0].v))
    )
    expect(first).toBe(3)

    const second = await svc((tx) =>
      tx
        .query<{ v: string }>("select public.take_unit_snapshot(now() + interval '2 months') as v")
        .then((r) => n(r[0].v))
    )
    expect(second).toBe(0)
  })

  it("counts by the client's month: midnight in Muscat opens the new one (0053)", async () => {
    const take = (at: string) =>
      svc((tx) =>
        tx
          .query<{ v: string }>("select public.take_unit_snapshot($1::timestamptz) as v", [at])
          .then((r) => n(r[0].v))
      )
    // 20:30 UTC on 30 April is 00:30 on 1 May in Muscat — May's count, taken
    // where the refund policy says: at the start of the 1st, Muscat time.
    const may = await take("2035-04-30T20:30:00Z")
    expect(may).toBeGreaterThan(0)
    // 19:00 UTC that same evening is still 30 April in Muscat: April's month,
    // which had no count yet, so it writes April's — a different month.
    expect(await take("2035-04-30T19:00:00Z")).toBe(may)
    // Mid-May writes nothing: May was counted at its Muscat midnight.
    expect(await take("2035-05-15T09:00:00Z")).toBe(0)

    // The admin's growth chart files the same rows under the same months.
    const growth = await asRole(world.db, { userId: world.platformAdmin.authId }, (tx) =>
      tx.query<{ bucket_month: string }>(
        "select bucket_month::text from public.admin_units_growth(12) where bucket_month >= '2035-04-01'"
      )
    )
    expect(growth.map((g) => g.bucket_month)).toEqual(["2035-04-01", "2035-05-01"])
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 4. The 14-day grace machine → read_only (the state the app already enforces)
// ═══════════════════════════════════════════════════════════════════════════

describe("the grace-period state machine", () => {
  it("opens a 14-day window, flips to read_only at day 14, and never locks out", async () => {
    await svc((tx) =>
      tx.query("select public.mark_subscription_past_due($1, $2)", [world.b.id, "card declined"])
    )
    const [pastDue] = await svc((tx) =>
      tx.query<{ subscription_status: string; grace_period_ends_at: string | null }>(
        "select subscription_status, grace_period_ends_at from public.organizations where id = $1",
        [world.b.id]
      )
    )
    expect(pastDue.subscription_status).toBe("past_due")
    expect(pastDue.grace_period_ends_at).not.toBeNull()

    // Before day 14 nothing flips.
    const early = await svc((tx) =>
      tx.query<{ v: string }>("select public.run_billing_grace_sweep(now()) as v").then((r) => n(r[0].v))
    )
    expect(early).toBe(0)

    // At day 14+ the org drops to read_only.
    const flipped = await svc((tx) =>
      tx
        .query<{ v: string }>("select public.run_billing_grace_sweep(now() + interval '15 days') as v")
        .then((r) => n(r[0].v))
    )
    expect(flipped).toBeGreaterThanOrEqual(1)

    const [readOnly] = await svc((tx) =>
      tx.query<{ subscription_status: string }>(
        "select subscription_status from public.organizations where id = $1",
        [world.b.id]
      )
    )
    expect(readOnly.subscription_status).toBe("read_only")

    // The read-only integration the brief asks us to verify: setting the state is
    // all it takes — org B's owner can no longer write, with zero UI work, and
    // still reads everything (never locked out, never deleted).
    const blocked = await asRole(world.db, orgBOwner(), (tx) =>
      tx.query("update public.buildings set name_en = 'Renamed' where id = $1 returning id", [
        world.b.buildingId,
      ])
    )
    expect(blocked).toHaveLength(0)
    const stillReads = await asRole(world.db, orgBOwner(), (tx) =>
      tx.query("select id from public.buildings where org_id = $1", [world.b.id])
    )
    expect(stillReads.length).toBeGreaterThan(0)
  })

  it("cancels with access to term end, a 90-day retention marker and a first-30-days refund flag", async () => {
    const result = await svc((tx) =>
      tx
        .query<{ v: { refund_due: boolean; retain_until: string; access_until: string | null } }>(
          "select public.cancel_subscription($1, $2) as v",
          [world.a.id, "customer request"]
        )
        .then((r) => r[0].v)
    )
    // The world's orgs are created just now, so this cancellation is inside the
    // first 30 days → a full refund is due.
    expect(result.refund_due).toBe(true)
    expect(result.retain_until).toBeTruthy()

    const [org] = await svc((tx) =>
      tx.query<{ subscription_status: string }>(
        "select subscription_status from public.organizations where id = $1",
        [world.a.id]
      )
    )
    expect(org.subscription_status).toBe("cancelled")
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 5. Race-safe unique invoice numbers under concurrent generation
// ═══════════════════════════════════════════════════════════════════════════

describe("invoice numbering", () => {
  it("assigns distinct, sequence-backed numbers to invoices generated concurrently", async () => {
    // Two orgs, one billing period, generated in parallel: the BEFORE INSERT
    // sequence trigger hands each a different nextval(), so they can never collide
    // on the unique index no matter the interleaving.
    const [idA, idB] = await Promise.all([
      svc((tx) =>
        tx
          .query<{ id: string }>("select public.generate_subscription_invoice($1, $2) as id", [
            world.a.id,
            "2031-06-01",
          ])
          .then((r) => r[0].id)
      ),
      svc((tx) =>
        tx
          .query<{ id: string }>("select public.generate_subscription_invoice($1, $2) as id", [
            world.b.id,
            "2031-06-01",
          ])
          .then((r) => r[0].id)
      ),
    ])
    const a = await invoiceById(idA)
    const b = await invoiceById(idB)
    expect(a.invoice_number).not.toBe(b.invoice_number)
    expect(a.invoice_number).toMatch(/^LC-\d{4}-\d{5}$/)
    expect(b.invoice_number).toMatch(/^LC-\d{4}-\d{5}$/)

    // Every invoice number in the database is unique.
    const [dupes] = await svc((tx) =>
      tx.query<{ c: string }>(
        `select count(*)::text as c from (
           select invoice_number from public.subscription_invoices
           group by invoice_number having count(*) > 1
         ) d`
      )
    )
    expect(dupes.c).toBe("0")
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 6. RLS — owner reads only their own; admin reads across; others cannot run
// ═══════════════════════════════════════════════════════════════════════════

describe("billing authorisation and isolation", () => {
  it("lets an org owner read only THEIR subscription invoices", async () => {
    const own = await asRole(world.db, orgAOwner(), (tx) =>
      tx.query<{ org_id: string }>("select org_id from public.subscription_invoices where org_id = $1", [
        world.a.id,
      ])
    )
    expect(own.length).toBeGreaterThan(0)

    const foreign = await asRole(world.db, orgAOwner(), (tx) =>
      tx.query("select id from public.subscription_invoices where org_id = $1", [world.b.id])
    )
    expect(foreign, "org A's owner read org B's invoices").toHaveLength(0)
  })

  it("lets a platform admin read invoices across orgs", async () => {
    const all = await asRole(world.db, admin(), (tx) =>
      tx.query<{ org_id: string }>("select distinct org_id from public.subscription_invoices")
    )
    const orgIds = all.map((r) => r.org_id)
    expect(orgIds).toContain(world.a.id)
    expect(orgIds).toContain(world.b.id)
  })

  it("refuses every engine RPC to a non-billing caller", async () => {
    for (const rpc of [
      ["select public.generate_subscription_invoice($1, '2032-01-01')", [world.a.id]],
      ["select public.take_unit_snapshot()", []],
      ["select public.prorate_unit_increase($1, 5, '2026-06-01'::date)", [world.a.id]],
      ["select public.mark_subscription_past_due($1, 'x')", [world.a.id]],
      ["select public.run_billing_grace_sweep()", []],
      ["select public.cancel_subscription($1, 'x')", [world.a.id]],
    ] as const) {
      const message = await expectDenied(world.db, orgAOwner(), rpc[0], [...rpc[1]])
      expect(message, `${rpc[0]} was callable by an org owner`).toMatch(
        /billing job|platform admin|insufficient|permission denied/i
      )
    }
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 7. The 5 OMR minimum monthly charge (0045)
// ═══════════════════════════════════════════════════════════════════════════
//
// The unit range opened to a single unit, and at 650 baisa a one-unit office
// billed 0.650 a month — less than the fees on collecting it. 0045 puts a
// floor under every subscription line: 5 OMR a month, and 50 OMR a year
// (TEN monthly floors, because the annual cycle charges ten months — twelve
// would quietly withdraw the two free months from the smallest customers).
//
// The boundary is the same in both cycles because both scale by the same ten:
// SEVEN units pay the floor, EIGHT units pay per unit. These tests pin that
// boundary from both sides, in both cycles, because it is the one place the
// two pricing rules meet — and apps/web/src/lib/checkout/plan.ts and
// apps/app/src/lib/billing/pricing.ts have to land on the same figures, which
// pricing.test.ts proves against these same numbers.

describe("the 25 OMR minimum monthly charge (0051)", () => {
  const floorBaisa = (cycle: "monthly" | "annual") =>
    svc((tx) =>
      tx
        .query<{ v: string }>(
          "select app.subscription_floor_baisa($1::public.billing_cycle) as v",
          [cycle]
        )
        .then((r) => n(r[0].v))
    )

  const lineBaisa = (units: number, cycle: "monthly" | "annual") =>
    svc((tx) =>
      tx
        .query<{ v: string }>(
          "select app.subscription_line_baisa($1::integer, $2::public.billing_cycle) as v",
          [units, cycle]
        )
        .then((r) => n(r[0].v))
    )

  it("states the spec's two figures: 25 OMR a month, 250 OMR a year", async () => {
    expect(await floorBaisa("monthly")).toBe(25_000)
    // Ten monthly floors, not twelve — the same pay-10-use-12 deal the
    // per-unit arithmetic gives at every count above the floor.
    expect(await floorBaisa("annual")).toBe(250_000)
    expect(await floorBaisa("annual")).toBe((await floorBaisa("monthly")) * 10)
  })

  it("floors a MONTHLY line at 38 units and prices per unit from 39", async () => {
    // A one-unit office: 650 baisa of arithmetic, 25,000 baisa of invoice.
    expect(await lineBaisa(1, "monthly")).toBe(25_000)
    // The boundary, from below: 38 × 650 = 24,700 → still the floor.
    expect(await lineBaisa(38, "monthly")).toBe(25_000)
    // The boundary, from above: 39 × 650 = 25,350 → the floor is invisible.
    expect(await lineBaisa(39, "monthly")).toBe(25_350)
    // The spec's worked example: 40 units, 26.000 a month.
    expect(await lineBaisa(40, "monthly")).toBe(26_000)
  })

  it("floors an ANNUAL line at 38 units and prices per unit from 39", async () => {
    expect(await lineBaisa(1, "annual")).toBe(250_000)
    expect(await lineBaisa(38, "annual")).toBe(250_000)
    expect(await lineBaisa(39, "annual")).toBe(253_500)
    // The spec's worked example: 40 units, 260.000 a year.
    expect(await lineBaisa(40, "annual")).toBe(260_000)
  })

  it("still bills nothing for a non-positive unit count", async () => {
    // There is no subscription line to put a minimum under: 0027's invoice
    // builder filters billed_quantity > 0, and the app's period-amount
    // display reads a trial workspace's 0 billed units, which must show
    // 0.000 rather than a phantom 5 OMR.
    expect(await lineBaisa(0, "monthly")).toBe(0)
    expect(await lineBaisa(0, "annual")).toBe(0)
    expect(await lineBaisa(-5, "monthly")).toBe(0)
  })

  it("leaves mid-term proration unfloored — an add is an increment, not a line", async () => {
    // A single unit added with 8 months left is 1 × 650 × 8 = 5,200 baisa,
    // NOT floored to 5,000-a-month: the subscription it joins already pays
    // the floor, and flooring the increment would charge 25 OMR to add one
    // unit. The §11 threshold is what keeps small adds off an invoice.
    const prorated = await svc((tx) =>
      tx
        .query<{ v: string }>("select app.prorate_increase_baisa($1, $2) as v", [1, 8])
        .then((r) => n(r[0].v))
    )
    expect(prorated).toBe(5_200)
    // Two months of one unit is 1,300 baisa — far under the floor, and it
    // stays there.
    const small = await svc((tx) =>
      tx
        .query<{ v: string }>("select app.prorate_increase_baisa($1, $2) as v", [1, 2])
        .then((r) => n(r[0].v))
    )
    expect(small).toBe(1_300)
  })

  it("carries the floor onto a real invoice line", async () => {
    // End to end through generate_subscription_invoice, which prices every
    // line through app.subscription_line_baisa: org B's daycare product
    // shrinks to 2 units for one period, and the invoice bills the floor.
    await svc((tx) =>
      tx.query(
        "update public.org_products set billed_quantity = 2 where org_id = $1 and product = 'daycare'",
        [world.b.id]
      )
    )
    const id = await svc((tx) =>
      tx
        .query<{ id: string }>("select public.generate_subscription_invoice($1, $2) as id", [
          world.b.id,
          "2033-01-01",
        ])
        .then((r) => r[0].id)
    )
    const lines = await linesFor(id)
    const daycare = lines.find((l) => l.product === "daycare")!

    // The quantity and the rate on the line still say what they always said —
    // 2 units at 650 baisa — and the AMOUNT is the floor. A customer reading
    // the invoice sees the minimum applied, not a fabricated unit count.
    expect(n(daycare.quantity)).toBe(2)
    expect(n(daycare.unit_rate_baisa)).toBe(650)
    expect(n(daycare.amount_baisa)).toBe(25_000)

    // Restore the world for anything that runs after this.
    await svc((tx) =>
      tx.query(
        "update public.org_products set billed_quantity = 50 where org_id = $1 and product = 'daycare'",
        [world.b.id]
      )
    )
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// Archived units at 100 baisa, and the invoice that bills the count (0051)
// ═══════════════════════════════════════════════════════════════════════════

describe("archived units — 100 baisa a month, history kept (0051)", () => {
  beforeAll(async () => {
    // The grace and cancellation tests above leave both offices unable to
    // write; archiving is an office write, so give them their subscriptions back.
    await svc((tx) =>
      tx.query("update public.organizations set subscription_status = 'active' where id in ($1, $2)", [
        world.a.id,
        world.b.id,
      ])
    )
  })

  const amount = (active: number, archived: number, cycle: "monthly" | "annual") =>
    svc((tx) =>
      tx
        .query<{ v: string }>(
          "select app.subscription_amount_baisa($1::integer, $2::integer, $3::public.billing_cycle) as v",
          [active, archived, cycle]
        )
        .then((r) => n(r[0].v))
    )

  it("prices the spec's worked examples exactly", async () => {
    // spec 7.2 — active, archived → monthly, yearly (two months free)
    expect(await amount(20, 0, "monthly")).toBe(25_000) // the minimum
    expect(await amount(20, 0, "annual")).toBe(250_000)
    expect(await amount(40, 0, "monthly")).toBe(26_000)
    expect(await amount(60, 50, "monthly")).toBe(44_000)
    expect(await amount(60, 50, "annual")).toBe(440_000)
    expect(await amount(60, 200, "monthly")).toBe(59_000)
    expect(await amount(150, 100, "monthly")).toBe(107_500)
    expect(await amount(150, 100, "annual")).toBe(1_075_000)
    expect(await amount(300, 500, "monthly")).toBe(245_000)
    expect(await amount(300, 500, "annual")).toBe(2_450_000)
  })

  it("bills nothing at all when there are no units of either kind", async () => {
    expect(await amount(0, 0, "monthly")).toBe(0)
    // archived-only is still a subscription: floored like any other
    expect(await amount(0, 10, "monthly")).toBe(25_000)
  })

  const freshUnit = async (orgId: string, buildingId: string, number: string) => {
    const rows = await svc((tx) =>
      tx.query<{ id: string }>(
        `insert into public.units (org_id, building_id, unit_number, floor, type, status)
         values ($1, $2, $3, 1, 'apartment', 'vacant') returning id`,
        [orgId, buildingId, number]
      )
    )
    return rows[0].id
  }

  it("archives a free unit, and refuses one with a live tenancy", async () => {
    const free = await freshUnit(world.a.id, world.a.buildingId, "ARC-1")
    await asRole(world.db, orgAOwner(), (tx) => tx.query("select public.archive_unit($1)", [free]))
    const row = await svc((tx) =>
      tx.query<{ archived_at: unknown }>("select archived_at from public.units where id = $1", [free])
    )
    expect(row[0].archived_at).not.toBeNull()

    // the world's unit 101 carries a live contract
    const refused = await expectDenied(world.db, orgAOwner(), "select public.archive_unit($1)", [
      world.a.unitId,
    ])
    expect(refused).toMatch(/live tenancy/)
  })

  it("refuses a contract on an archived unit until it is restored", async () => {
    const unit = await freshUnit(world.a.id, world.a.buildingId, "ARC-2")
    await asRole(world.db, orgAOwner(), (tx) => tx.query("select public.archive_unit($1)", [unit]))
    const insert = `insert into public.contracts
         (org_id, unit_id, tenant_id, start_date, end_date, rent_baisa, payment_frequency, status)
       values ($1, $2, $3, current_date, current_date + 365, 300000, 'monthly', 'draft')`
    const refused = await svc((tx) =>
      tx.query(insert, [world.a.id, unit, world.a.tenant.entityId]).then(
        () => "inserted",
        (error: Error) => error.message
      )
    )
    expect(refused).toMatch(/archived/)

    await asRole(world.db, orgAOwner(), (tx) => tx.query("select public.unarchive_unit($1)", [unit]))
    const restored = await svc((tx) =>
      tx.query(insert, [world.a.id, unit, world.a.tenant.entityId]).then(() => "inserted")
    )
    expect(restored).toBe("inserted")
  })

  it("is refused to a caller outside the org", async () => {
    const unit = await freshUnit(world.a.id, world.a.buildingId, "ARC-3")
    await expectDenied(world.db, orgBOwner(), "select public.archive_unit($1)", [unit])
  })

  it("counts archived apart, leaves them out of building totals, and invoices the count", async () => {
    const before = await svc((tx) =>
      tx.query<{ total_units: number }>("select total_units from public.buildings where id = $1", [
        world.b.buildingId,
      ])
    )
    const unit = await freshUnit(world.b.id, world.b.buildingId, "ARC-B1")
    const mid = await svc((tx) =>
      tx.query<{ total_units: number }>("select total_units from public.buildings where id = $1", [
        world.b.buildingId,
      ])
    )
    expect(n(mid[0].total_units)).toBe(n(before[0].total_units) + 1)
    await svc((tx) => tx.query("update public.units set archived_at = now() where id = $1", [unit]))
    const after = await svc((tx) =>
      tx.query<{ total_units: number }>("select total_units from public.buildings where id = $1", [
        world.b.buildingId,
      ])
    )
    expect(n(after[0].total_units)).toBe(n(before[0].total_units))

    // A count taken now records active and archived apart …
    await svc((tx) => tx.query("delete from public.unit_count_snapshots where org_id = $1", [world.b.id]))
    await svc((tx) => tx.query("select public.take_unit_snapshot(now())"))
    const snap = await svc((tx) =>
      tx.query<{ unit_count: number; archived_count: number }>(
        "select unit_count, archived_count from public.unit_count_snapshots where org_id = $1",
        [world.b.id]
      )
    )
    expect(n(snap[0].archived_count)).toBe(1)

    // … and the next invoice bills exactly that count, not the checkout figure.
    await svc((tx) =>
      tx.query(
        "update public.org_products set activated_at = now() - interval '40 days' where org_id = $1",
        [world.b.id]
      )
    )
    const id = await svc((tx) =>
      tx
        .query<{ id: string }>("select public.generate_subscription_invoice($1, $2) as id", [
          world.b.id,
          "2034-01-01",
        ])
        .then((r) => r[0].id)
    )
    const lines = await svc((tx) =>
      tx.query<{ quantity: number; description: string }>(
        "select quantity, description from public.subscription_invoice_lines where invoice_id = $1",
        [id]
      )
    )
    const property = lines.find((l) => /Property/.test(l.description))!
    expect(n(property.quantity)).toBe(n(snap[0].unit_count))
    expect(property.description).toMatch(/1 archived units × 100 baisa/)
  })
})
