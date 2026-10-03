import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * Step 13 — the subscription BILLING ENGINE (spec §11, §7, §14), migration 0027
 * as re-priced by 0064 to the October 2026 price list.
 *
 * What this file pins:
 *   1. Money is exact to the baisa — 950 baisa per active unit a month, an
 *      annual term ten months for twelve — and the invoice is one row per
 *      active product, gross-and-net-capable, each line carrying its working.
 *   2. take_unit_snapshot() is idempotent per org per month.
 *   3. The 14-day grace machine sets read_only — the exact state the customer app
 *      already refuses writes for — and never locks out or deletes.
 *   4. Invoice numbers are race-safe unique (sequence-backed trigger).
 *   5. RLS holds: an org owner reads only THEIR subscription invoices; a platform
 *      admin reads across; a non-billing caller cannot run any engine RPC.
 *   6. The 25 OMR monthly minimum and the 250 OMR monthly maximum.
 *   7. Archived units are free, and the archive keeps them that way only when
 *      nothing is happening in them.
 *
 * The private brackets, negotiated rates, the archive's guards and automatic
 * rules, restored units, annual mid-term additions and the rate-rise warning
 * are pinned in price-list.test.ts.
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
type Line = {
  product: string
  quantity: unknown
  unit_rate_baisa: unknown
  amount_baisa: unknown
  active_units: unknown
  archived_units: unknown
  bracket_rate_baisa: unknown
  rate_source: string | null
  monthly_subtotal_baisa: unknown
  floor_applied: boolean
  cap_applied: boolean
  paid_months: unknown
  description: string
}

const invoiceById = (id: string) =>
  svc((tx) =>
    tx.query<Invoice>("select * from public.subscription_invoices where id = $1", [id])
  ).then((r) => r[0])

const linesFor = (id: string) =>
  svc((tx) =>
    tx.query<Line>(
      `select product, quantity, unit_rate_baisa, amount_baisa, active_units,
              archived_units, bracket_rate_baisa, rate_source, monthly_subtotal_baisa,
              floor_applied, cap_applied, paid_months, description
         from public.subscription_invoice_lines where invoice_id = $1 order by product`,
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

  it("bills a monthly product at 950 baisa per active unit per month", async () => {
    // Org A: property, monthly (the world default), at 60 units — above the
    // 25 OMR minimum, inside the first bracket.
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
    expect(n(lines[0].unit_rate_baisa)).toBe(950)
    expect(n(lines[0].amount_baisa)).toBe(60 * 950) // 57,000
    expect(n(invoice.subtotal_baisa)).toBe(57_000)
    expect(n(invoice.total_baisa)).toBe(57_000)
    // gross-and-net-capable: the tax column exists and computes zero.
    expect(n(invoice.tax_baisa)).toBe(0)
    expect(n(invoice.total_baisa) - n(invoice.tax_baisa)).toBe(57_000)
    expect(invoice.invoice_number).toMatch(/^LC-\d{4}-\d{5}$/)

    // The line carries its working, so the invoice can explain itself.
    expect(n(lines[0].active_units)).toBe(60)
    expect(n(lines[0].bracket_rate_baisa)).toBe(950)
    expect(lines[0].rate_source).toBe("bracket")
    expect(n(lines[0].monthly_subtotal_baisa)).toBe(57_000)
    expect(lines[0].floor_applied).toBe(false)
    expect(lines[0].cap_applied).toBe(false)
    expect(n(lines[0].paid_months)).toBe(1)

    await svc((tx) =>
      tx.query(
        "update public.org_products set billed_quantity = 24 where org_id = $1 and product = 'property'",
        [world.a.id]
      )
    )
  })

  it("bills an annual product at ten months for twelve", async () => {
    // Move org B's property product to annual at 60 units: the month is
    // 60 × 950 = 57,000 and the year charges ten of them — 570,000.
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
    // The rate column records the ONE customer-facing rate — 950 for both
    // cycles; the annual advantage is two months free, not a lower rate.
    expect(n(lines[0].unit_rate_baisa)).toBe(950)
    expect(n(lines[0].paid_months)).toBe(10)
    expect(n(lines[0].amount_baisa)).toBe(60 * 950 * 10) // 570,000
    expect(n(invoice.total_baisa)).toBe(570_000)
    expect(lines[0].description).toMatch(/10 months paid for 12/)
  })

  it("puts one line per active product on a single invoice", async () => {
    // Give org B a second active product (daycare, 50 units, monthly) and bill a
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
    // daycare: 50 × 950 = 47,500 (monthly). property: 570,000 (annual).
    expect(n(lines.find((l) => l.product === "daycare")!.amount_baisa)).toBe(47_500)
    expect(n(lines.find((l) => l.product === "property")!.amount_baisa)).toBe(570_000)
    expect(n(invoice.subtotal_baisa)).toBe(47_500 + 570_000)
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
// 2. Snapshot idempotency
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
// 3. The 14-day grace machine → read_only (the state the app already enforces)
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
// 4. Race-safe unique invoice numbers under concurrent generation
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
// 5. RLS — owner reads only their own; admin reads across; others cannot run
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
      ["select public.run_midterm_billing()", []],
      ["select public.run_unit_archive_rules()", []],
      ["select public.generate_billing_notices()", []],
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
// 6. The 25 OMR monthly minimum, and the 250 OMR monthly maximum (0064)
// ═══════════════════════════════════════════════════════════════════════════
//
// The floor keeps the smallest office's bill above the cost of collecting it;
// the cap means no office ever pays more than 250 OMR a month, whatever its
// count. An annual term charges ten months, so both scale by ten — never
// twelve, which would quietly withdraw the two free months. The two TS mirrors
// (apps/web/src/lib/checkout/plan.ts, apps/app/src/lib/billing/pricing.ts)
// land on these same figures, which pricing.test.ts proves.

describe("the 25 OMR minimum and the 250 OMR maximum (0064)", () => {
  const scalar = (sql: string, params: unknown[] = []) =>
    svc((tx) => tx.query<{ v: string }>(sql, params).then((r) => n(r[0].v)))

  const lineBaisa = (units: number, cycle: "monthly" | "annual") =>
    scalar("select app.subscription_line_baisa($1::integer, $2::public.billing_cycle) as v", [
      units,
      cycle,
    ])

  it("states the figures: 25 OMR / 250 OMR a month, ten months a year", async () => {
    expect(await scalar("select app.subscription_floor_baisa('monthly') as v")).toBe(25_000)
    expect(await scalar("select app.subscription_floor_baisa('annual') as v")).toBe(250_000)
    expect(await scalar("select app.subscription_cap_baisa('monthly') as v")).toBe(250_000)
    expect(await scalar("select app.subscription_cap_baisa('annual') as v")).toBe(2_500_000)
    expect(await scalar("select app.subscription_unit_rate_baisa('monthly') as v")).toBe(950)
    expect(await scalar("select app.subscription_unit_rate_baisa('annual') as v")).toBe(950)
  })

  it("floors a MONTHLY line up to 26 units and prices per unit from 27", async () => {
    // A one-unit office: 950 baisa of arithmetic, 25,000 baisa of invoice.
    expect(await lineBaisa(1, "monthly")).toBe(25_000)
    // The boundary, from below: 26 × 950 = 24,700 → still the floor.
    expect(await lineBaisa(26, "monthly")).toBe(25_000)
    // The boundary, from above: 27 × 950 = 25,650 → the floor is invisible.
    expect(await lineBaisa(27, "monthly")).toBe(25_650)
    expect(await lineBaisa(40, "monthly")).toBe(38_000)
  })

  it("floors an ANNUAL line up to 26 units and prices per unit from 27", async () => {
    expect(await lineBaisa(1, "annual")).toBe(250_000)
    expect(await lineBaisa(26, "annual")).toBe(250_000)
    expect(await lineBaisa(27, "annual")).toBe(256_500)
    expect(await lineBaisa(40, "annual")).toBe(380_000)
  })

  it("bills the floor even with no active unit — an all-archived office keeps its record", async () => {
    // The update's own worked example: 0 active, 100 archived → 15.000 in the
    // document, 25.000 since the founder kept the minimum at 25. A negative
    // count is no count.
    expect(await lineBaisa(0, "monthly")).toBe(25_000)
    expect(await lineBaisa(0, "annual")).toBe(250_000)
    expect(await lineBaisa(-5, "monthly")).toBe(25_000)
  })

  it("caps a month at 250 OMR whatever the count", async () => {
    // The update's very large office: 600 active at 650 would be 390.000.
    expect(await lineBaisa(600, "monthly")).toBe(250_000)
    expect(await lineBaisa(600, "annual")).toBe(2_500_000)
    expect(await lineBaisa(10_000, "monthly")).toBe(250_000)
  })

  it("binds the cap above 263 units at 0.950 and from 385 at 0.650", async () => {
    // The bare meter, at a flat rate — the negotiated rate a client keeps
    // regardless of the brackets (§8's 0.650 clients among them).
    const month = (units: number, rate: number) =>
      scalar("select app.subscription_month_baisa($1, $2, 25000, 250000) as v", [units, rate])
    expect(await month(263, 950)).toBe(249_850) // 263 × 950, under the cap
    expect(await month(264, 950)).toBe(250_000) // 250,800 → capped
    expect(await month(384, 650)).toBe(249_600) // 384 × 650, under the cap
    expect(await month(385, 650)).toBe(250_000) // 250,250 → capped
  })

  it("carries the floor and the cap onto real invoice lines, and says so", async () => {
    // Org B's daycare product shrinks to 2 units (the floor), and its property
    // product grows to 600 (the cap), for one period.
    await svc(async (tx) => {
      await tx.query(
        "update public.org_products set billed_quantity = 2 where org_id = $1 and product = 'daycare'",
        [world.b.id]
      )
      await tx.query(
        "update public.org_products set billed_quantity = 600, billing_cycle = 'monthly' where org_id = $1 and product = 'property'",
        [world.b.id]
      )
    })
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
    const property = lines.find((l) => l.product === "property")!

    // The quantity and the rate say what they always said — 2 units at 950 —
    // and the AMOUNT is the floor, flagged, so the reader sees why.
    expect(n(daycare.quantity)).toBe(2)
    expect(n(daycare.unit_rate_baisa)).toBe(950)
    expect(n(daycare.monthly_subtotal_baisa)).toBe(1_900)
    expect(n(daycare.amount_baisa)).toBe(25_000)
    expect(daycare.floor_applied).toBe(true)
    expect(daycare.cap_applied).toBe(false)
    expect(daycare.description).toMatch(/monthly minimum applied: 25\.000 OMR/)

    // 600 units fall in the private 501+ bracket: 600 × 650 = 390,000 before
    // the cap, 250,000 billed.
    expect(n(property.unit_rate_baisa)).toBe(650)
    expect(n(property.bracket_rate_baisa)).toBe(650)
    expect(n(property.monthly_subtotal_baisa)).toBe(390_000)
    expect(n(property.amount_baisa)).toBe(250_000)
    expect(property.cap_applied).toBe(true)
    expect(property.floor_applied).toBe(false)
    expect(property.description).toMatch(/monthly maximum applied: 250\.000 OMR/)

    // Restore the world for anything that runs after this.
    await svc(async (tx) => {
      await tx.query(
        "update public.org_products set billed_quantity = 50 where org_id = $1 and product = 'daycare'",
        [world.b.id]
      )
      await tx.query(
        "update public.org_products set billed_quantity = 60, billing_cycle = 'annual' where org_id = $1 and product = 'property'",
        [world.b.id]
      )
    })
  })

  it("retired the old rules rather than leaving them beside the new ones", async () => {
    const [{ c }] = await svc((tx) =>
      tx.query<{ c: string }>(
        `select count(*)::text as c from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
          where (ns.nspname, p.proname) in (('app', 'subscription_archived_rate_baisa'),
                                            ('app', 'subscription_amount_baisa'),
                                            ('app', 'prorate_increase_baisa'),
                                            ('public', 'prorate_unit_increase'))`
      )
    )
    expect(c).toBe("0")
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 7. Archived units are free (0064), and the invoice bills the count (0051)
// ═══════════════════════════════════════════════════════════════════════════

describe("archived units — free, counted, history kept", () => {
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

  const month = (active: number) =>
    svc((tx) =>
      tx
        .query<{ v: string }>(
          "select app.subscription_line_baisa($1::integer, 'monthly') as v",
          [active]
        )
        .then((r) => n(r[0].v))
    )

  it("prices the update's worked examples exactly — archived units never move the bill", async () => {
    // [active, archived, monthly]: the archived count is in the table because
    // it is on the invoice; it is free, so the meter never reads it.
    const examples: [number, number, number][] = [
      [8, 0, 25_000], // a small landlord: the minimum
      [0, 100, 25_000], // a fully sold building, all paid: the minimum
      [40, 60, 38_000], // 40 still paying instalments
      [20, 80, 25_000], // 20 rented, 80 sold and paid: 19.000, so the minimum
      [50, 50, 47_500], // 20 rented, 30 on instalments
      [50, 500, 47_500], // an old office with a long history
      [150, 100, 127_500], // mid-size: the 0.850 bracket
      [300, 200, 225_000], // large: the 0.750 bracket
      [600, 400, 250_000], // very large: the cap (would be 390.000)
    ]
    for (const [active, archived, expected] of examples) {
      expect(await month(active), `${active} active / ${archived} archived`).toBe(expected)
    }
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

  it("archives a free unit with a reason, and refuses one with a live tenancy", async () => {
    const free = await freshUnit(world.a.id, world.a.buildingId, "ARC-1")
    await asRole(world.db, orgAOwner(), (tx) =>
      tx.query("select public.archive_unit($1, $2)", [free, "withdrawn by the owner"])
    )
    const row = await svc((tx) =>
      tx.query<{ archived_at: unknown; archive_reason: string }>(
        "select archived_at, archive_reason from public.units where id = $1",
        [free]
      )
    )
    expect(row[0].archived_at).not.toBeNull()
    expect(row[0].archive_reason).toBe("withdrawn by the owner")

    // the world's unit 101 carries a live contract
    const refused = await expectDenied(world.db, orgAOwner(), "select public.archive_unit($1, $2)", [
      world.a.unitId,
      "no longer managed",
    ])
    expect(refused).toMatch(/live tenancy/)
  })

  it("refuses a contract on an archived unit until it is restored", async () => {
    const unit = await freshUnit(world.a.id, world.a.buildingId, "ARC-2")
    await asRole(world.db, orgAOwner(), (tx) =>
      tx.query("select public.archive_unit($1, $2)", [unit, "exclusivity lapsed"])
    )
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
    await expectDenied(world.db, orgBOwner(), "select public.archive_unit($1, $2)", [
      unit,
      "not ours",
    ])
  })

  it("counts archived apart, leaves them out of building totals, and invoices them as free", async () => {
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

    // … and the next invoice bills exactly that count, not the checkout
    // figure, with the archived unit on the line and free.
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
    const lines = await linesFor(id)
    const property = lines.find((l) => l.product === "property")!
    expect(n(property.quantity)).toBe(n(snap[0].unit_count))
    expect(n(property.active_units)).toBe(n(snap[0].unit_count))
    expect(n(property.archived_units)).toBe(1)
    expect(property.description).toMatch(/1 archived units free/)
    // a handful of active units: the annual minimum, whatever is archived
    expect(n(property.amount_baisa)).toBe(250_000)
  })
})
