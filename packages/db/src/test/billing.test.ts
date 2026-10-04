import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * Step 13 — the subscription BILLING ENGINE (spec §11, §7, §14), migration 0027
 * as re-priced by 0071 to two flat plans.
 *
 * What this file pins:
 *   1. Money is exact to the baisa and flat: one line, the plan's price for
 *      the period — 49.000 a month or 490.000 a year on the rental plan — and
 *      nothing counted.
 *   2. The 14-day grace machine sets read_only — the exact state the customer
 *      app already refuses writes for — and never locks out or deletes.
 *   3. A cancellation keeps access to the end of the paid term and the data
 *      90 days; an annual term is refundable in full within 30 days of its
 *      start, and a monthly one never in part (§4.4).
 *   4. Invoice numbers are race-safe unique (sequence-backed trigger).
 *   5. RLS holds: an org owner reads only THEIR subscription invoices; a platform
 *      admin reads across; a non-billing caller cannot run any engine RPC.
 *   6. The per-unit engine is GONE — deleted, not disabled.
 *   7. An archived unit is out of the office's working view and its building's
 *      totals, takes no contract until restored, and costs nothing either way.
 *
 * Plans, trials, negotiated and old prices, the founder's figures and the
 * archive's one guardrail are pinned in two-plans.test.ts.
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
  period_start: string
  period_end: string
}
type Line = {
  product: string
  quantity: unknown
  unit_rate_baisa: unknown
  amount_baisa: unknown
  plan: string
  billing_cycle: string
  description: string
}

const invoiceById = (id: string) =>
  svc((tx) =>
    tx.query<Invoice>(
      "select *, period_start::text as period_start, period_end::text as period_end from public.subscription_invoices where id = $1",
      [id]
    )
  ).then((r) => r[0])

const linesFor = (id: string) =>
  svc((tx) =>
    tx.query<Line>(
      `select product, quantity, unit_rate_baisa, amount_baisa, plan, billing_cycle::text as billing_cycle, description
         from public.subscription_invoice_lines where invoice_id = $1 order by product`,
      [id]
    )
  )

const generate = (orgId: string, periodStart: string) =>
  svc((tx) =>
    tx
      .query<{ id: string }>("select public.generate_subscription_invoice($1, $2) as id", [orgId, periodStart])
      .then((r) => r[0].id)
  )

// ═══════════════════════════════════════════════════════════════════════════
// 1. Exact money — flat, monthly and annual
// ═══════════════════════════════════════════════════════════════════════════

describe("invoice totals, exact to the baisa", () => {
  it("bills the rental plan's month at 49.000 — one line, nothing counted", async () => {
    const id = await generate(world.a.id, "2030-01-01")
    const invoice = await invoiceById(id)
    const lines = await linesFor(id)

    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ product: "property", plan: "rental", billing_cycle: "monthly" })
    expect(n(lines[0].quantity)).toBe(1)
    expect(n(lines[0].unit_rate_baisa)).toBe(49_000)
    expect(n(lines[0].amount_baisa)).toBe(49_000)
    expect(n(invoice.subtotal_baisa)).toBe(49_000)
    expect(n(invoice.total_baisa)).toBe(49_000)
    // gross-and-net-capable: the tax column exists and computes zero.
    expect(n(invoice.tax_baisa)).toBe(0)
    expect(invoice.invoice_number).toMatch(/^LC-\d{4}-\d{5}$/)
    expect(invoice).toMatchObject({ period_start: "2030-01-01", period_end: "2030-02-01" })
    expect(lines[0].description).toMatch(/Property Management · monthly · 2030-01-01 to 2030-02-01/)
  })

  it("bills a year at ten months' price for twelve: 490.000, never a rate", async () => {
    await svc((tx) =>
      tx.query(
        "update public.org_products set billing_cycle = 'annual' where org_id = $1 and product = 'property'",
        [world.b.id]
      )
    )
    const id = await generate(world.b.id, "2030-02-01")
    const lines = await linesFor(id)
    const invoice = await invoiceById(id)

    expect(lines).toHaveLength(1)
    expect(n(lines[0].amount_baisa)).toBe(490_000)
    expect(n(invoice.total_baisa)).toBe(490_000)
    expect(invoice).toMatchObject({ period_start: "2030-02-01", period_end: "2031-02-01" })
    expect(lines[0].description).toMatch(/annual, two months free/)
  })

  it("bills only the office's subscription, whatever other product rows it carries", async () => {
    // world A also carries a daycare row from the cross-product suite
    const id = await generate(world.a.id, "2030-03-01")
    const lines = await linesFor(id)
    expect(lines.map((l) => l.product)).toEqual(["property"])
  })

  it("is idempotent per org per period — a second call returns the same invoice", async () => {
    const first = await generate(world.a.id, "2030-01-01")
    const second = await generate(world.a.id, "2030-01-01")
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
// 2. The 14-day grace machine → read_only (the state the app already enforces)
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

    // Setting the state is all it takes — org B's owner can no longer write,
    // with zero UI work, and still reads everything (never locked out).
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

  it("cancels with access to term end and 90 days of data; a refund only inside an annual term's first 30 days", async () => {
    const cancel = (orgId: string) =>
      svc((tx) =>
        tx
          .query<{ v: { refund_due: boolean; retain_until: string; access_until: string | null } }>(
            "select public.cancel_subscription($1, $2) as v",
            [orgId, "customer request"]
          )
          .then((r) => r[0].v)
      )
    const term = (orgId: string, cycle: string, startedDaysAgo: number) =>
      svc((tx) =>
        tx.query(
          `update public.organizations
              set billing_cycle = $2::public.billing_cycle,
                  current_period_start = now() - make_interval(days => $3),
                  current_period_end = now() - make_interval(days => $3) + interval '1 year'
            where id = $1`,
          [orgId, cycle, startedDaysAgo]
        )
      )

    // a monthly plan is never refunded in part, however new
    await term(world.a.id, "monthly", 2)
    const monthly = await cancel(world.a.id)
    expect(monthly.refund_due).toBe(false)
    expect(monthly.retain_until).toBeTruthy()
    expect(monthly.access_until).toBeTruthy()

    // an annual term: in full within 30 days of its start, nothing after
    await term(world.readOnly.id, "annual", 10)
    expect((await cancel(world.readOnly.id)).refund_due).toBe(true)
    await svc((tx) => tx.query("update public.organizations set subscription_status = 'read_only' where id = $1", [world.readOnly.id]))
    await term(world.readOnly.id, "annual", 40)
    expect((await cancel(world.readOnly.id)).refund_due).toBe(false)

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
// 3. Race-safe unique invoice numbers under concurrent generation
// ═══════════════════════════════════════════════════════════════════════════

describe("invoice numbering", () => {
  it("assigns distinct, sequence-backed numbers to invoices generated concurrently", async () => {
    const [idA, idB] = await Promise.all([generate(world.a.id, "2031-06-01"), generate(world.b.id, "2031-06-01")])
    const a = await invoiceById(idA)
    const b = await invoiceById(idB)
    expect(a.invoice_number).not.toBe(b.invoice_number)
    expect(a.invoice_number).toMatch(/^LC-\d{4}-\d{5}$/)
    expect(b.invoice_number).toMatch(/^LC-\d{4}-\d{5}$/)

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
// 4. RLS — owner reads only their own; admin reads across; others cannot run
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
      ["select public.run_unit_archive_rules()", []],
      ["select public.mark_subscription_past_due($1, 'x')", [world.a.id]],
      ["select public.run_billing_grace_sweep()", []],
      ["select public.cancel_subscription($1, 'x')", [world.a.id]],
      ["select public.mark_subscription_invoice_paid($1, 'x')", [world.a.invoiceId]],
    ] as const) {
      const message = await expectDenied(world.db, orgAOwner(), rpc[0], [...rpc[1]])
      expect(message, `${rpc[0]} was callable by an org owner`).toMatch(
        /billing job|scheduled job|platform admin|insufficient|permission denied/i
      )
    }
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 5. The per-unit engine is gone
// ═══════════════════════════════════════════════════════════════════════════

describe("the per-unit engine", () => {
  it("was deleted, not disabled — every function, table and column of it", async () => {
    const [{ c: functions }] = await svc((tx) =>
      tx.query<{ c: string }>(
        `select count(*)::text as c from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
          where ns.nspname in ('public', 'app')
            and p.proname in ('take_unit_snapshot', 'run_midterm_billing', 'run_ramp_credits',
                              'subscription_meter', 'subscription_outlook', 'admin_subscription_meters',
                              'admin_set_custom_rate', 'admin_grant_ramp_up', 'admin_ramp_ups',
                              'admin_units_growth', 'admin_account_flags', 'admin_review_account_flag',
                              'record_sign_in', 'generate_billing_notices', 'subscription_bracket_rate_baisa',
                              'subscription_floor_baisa', 'subscription_cap_baisa', 'subscription_line_baisa',
                              'subscription_month_baisa', 'product_mrr_baisa', 'record_unit_restored',
                              'unit_is_earning', 'ramp_applies')`
      )
    )
    expect(functions).toBe("0")

    const [{ c: tables }] = await svc((tx) =>
      tx.query<{ c: string }>(
        `select count(*)::text as c from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
          where ns.nspname = 'public'
            and c.relname in ('unit_count_snapshots', 'subscription_adjustments', 'unit_archive_events',
                              'account_flag_reviews', 'sign_in_events')`
      )
    )
    expect(tables).toBe("0")

    const columns = await svc((tx) =>
      tx.query<{ col: string }>(
        `select table_name || '.' || column_name as col from information_schema.columns
          where table_schema = 'public'
            and column_name ~ '(billed_units|billed_quantity|unit_rate_baisa|archived_quantity|earning_quantity|custom_rate|floor_baisa|cap_baisa|ramp_up|bracket_rate|active_units|archived_units|paid_months)'
            and table_name in ('organizations', 'org_products', 'subscription_invoice_lines')
            and not (table_name = 'subscription_invoice_lines' and column_name = 'unit_rate_baisa')`
      )
    )
    expect(columns.map((r) => r.col)).toEqual([])
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 6. An archived unit — out of the working view, never billed
// ═══════════════════════════════════════════════════════════════════════════

describe("an archived unit", () => {
  beforeAll(async () => {
    // The grace and cancellation tests above leave the offices unable to
    // write; archiving is an office write, so give them their subscriptions back.
    await svc((tx) =>
      tx.query("update public.organizations set subscription_status = 'active' where id in ($1, $2)", [
        world.a.id,
        world.b.id,
      ])
    )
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

  it("is archived with the office's reason, and a live tenancy refuses it", async () => {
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
    expect(refused).toMatch(/active tenancy/)
  })

  it("takes no contract until it is restored", async () => {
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
    await expectDenied(world.db, orgBOwner(), "select public.archive_unit($1, $2)", [unit, "not ours"])
  })

  it("leaves its building's totals, and the next invoice is the same flat price", async () => {
    const totals = () =>
      svc((tx) =>
        tx.query<{ total_units: number }>("select total_units from public.buildings where id = $1", [
          world.b.buildingId,
        ])
      ).then((r) => n(r[0].total_units))
    const before = await totals()
    const unit = await freshUnit(world.b.id, world.b.buildingId, "ARC-B1")
    expect(await totals()).toBe(before + 1)
    await svc((tx) => tx.query("update public.units set archived_at = now() where id = $1", [unit]))
    expect(await totals()).toBe(before)

    const id = await generate(world.b.id, "2034-01-01")
    const [line] = await linesFor(id)
    expect(n(line.amount_baisa)).toBe(490_000)
  })
})
