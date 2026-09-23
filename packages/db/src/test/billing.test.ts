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
  it("bills a monthly product at 650 baisa per unit per month", async () => {
    // Org A: property, 24 units, monthly (the world default).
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
    expect(n(lines[0].quantity)).toBe(24)
    expect(n(lines[0].unit_rate_baisa)).toBe(650)
    expect(n(lines[0].amount_baisa)).toBe(24 * 650) // 15,600
    expect(n(invoice.subtotal_baisa)).toBe(15_600)
    expect(n(invoice.total_baisa)).toBe(15_600)
    // gross-and-net-capable: the tax column exists and computes zero.
    expect(n(invoice.tax_baisa)).toBe(0)
    expect(n(invoice.total_baisa) - n(invoice.tax_baisa)).toBe(15_600)
    expect(invoice.invoice_number).toMatch(/^LC-\d{4}-\d{5}$/)
  })

  it("bills an annual product at the founder's 6500 baisa per unit per YEAR", async () => {
    // Move org B's property product to annual, same 24 units. Pay for 10
    // months, get 12: 24 × 6500 = 156,000 — never 24 × 542 × 12 = 156,096.
    await svc((tx) =>
      tx.query(
        "update public.org_products set billing_cycle = 'annual' where org_id = $1 and product = 'property'",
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
    expect(n(lines[0].amount_baisa)).toBe(24 * 6_500) // 156,000
    expect(n(invoice.total_baisa)).toBe(156_000)
  })

  it("puts one line per active product on a single invoice", async () => {
    // Give org B a second active product (daycare, 10 units, monthly) and bill a
    // fresh period: property (annual) + daycare (monthly) = two lines.
    await svc((tx) =>
      tx.query(
        `insert into public.org_products
           (org_id, product, status, billed_quantity, unit_rate_baisa, billing_cycle, activated_at)
         values ($1, 'daycare', 'active', 10, 0, 'monthly', now())`,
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
    // daycare: 10 × 650 = 6,500 (monthly). property: 24 × 6500 = 156,000 (annual).
    expect(n(lines.find((l) => l.product === "daycare")!.amount_baisa)).toBe(6_500)
    expect(n(lines.find((l) => l.product === "property")!.amount_baisa)).toBe(156_000)
    expect(n(invoice.subtotal_baisa)).toBe(6_500 + 156_000)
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

  it("invoices an 11-unit increase on the UNIT rule, rounding the part-month up", async () => {
    // Nov 2 → Jan 1 spans a part-month, billed as 2: 11 × 650 × 2 = 14,300.
    expect(await prorate(11, "2026-11-02")).toBe(14_300)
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

describe("the 5 OMR minimum monthly charge", () => {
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

  it("states the founder's two figures: 5 OMR a month, 50 OMR a year", async () => {
    expect(await floorBaisa("monthly")).toBe(5_000)
    // Ten monthly floors, not twelve — the same pay-10-use-12 deal the
    // per-unit arithmetic gives at every count above the floor.
    expect(await floorBaisa("annual")).toBe(50_000)
    expect(await floorBaisa("annual")).toBe((await floorBaisa("monthly")) * 10)
  })

  it("floors a MONTHLY line at 7 units and prices per unit from 8", async () => {
    // A one-unit office: 650 baisa of arithmetic, 5,000 baisa of invoice.
    expect(await lineBaisa(1, "monthly")).toBe(5_000)
    // The boundary, from below: 7 × 650 = 4,550 → still the floor.
    expect(await lineBaisa(7, "monthly")).toBe(5_000)
    // The boundary, from above: 8 × 650 = 5,200 → the floor is invisible.
    expect(await lineBaisa(8, "monthly")).toBe(5_200)
    // Well above it, nothing has changed at all.
    expect(await lineBaisa(24, "monthly")).toBe(15_600)
  })

  it("floors an ANNUAL line at 7 units and prices per unit from 8", async () => {
    // 6,500 baisa of arithmetic, 50,000 baisa of invoice.
    expect(await lineBaisa(1, "annual")).toBe(50_000)
    // The boundary, from below: 7 × 6,500 = 45,500 → still the floor.
    expect(await lineBaisa(7, "annual")).toBe(50_000)
    // The boundary, from above: 8 × 6,500 = 52,000 → the floor is invisible.
    expect(await lineBaisa(8, "annual")).toBe(52_000)
    // The founder's worked example is untouched: 24 units, 156,000 a year.
    expect(await lineBaisa(24, "annual")).toBe(156_000)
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
    // the floor, and flooring the increment would charge 5 OMR to add one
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
    expect(n(daycare.amount_baisa)).toBe(5_000)

    // Restore the world for anything that runs after this.
    await svc((tx) =>
      tx.query(
        "update public.org_products set billed_quantity = 10 where org_id = $1 and product = 'daycare'",
        [world.b.id]
      )
    )
  })
})
