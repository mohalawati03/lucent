import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * 0043 — the demo quarantine: the showroom workspace stops counting as a
 * customer.
 *
 * organizations.is_demo joins the unconditional Lucent-only tuple in the
 * platform-columns guard, and the three admin aggregate readers — 0026's
 * admin_metrics_summary and admin_units_growth, 0042's admin_revenue_summary
 * — exclude the flagged org everywhere organisations or their invoices are
 * read. What these tests defend is that the quarantine moves EVERY number the
 * founder steers by, that only Lucent can raise the flag, and that a flag
 * never set changes nothing: the fixture world starts with is_demo false
 * everywhere, so the baselines below are also the proof that 0043 is inert
 * for real customers.
 *
 * Two pins ride along at the end: at_risk stays a per-organisation
 * intersection (bucket subtraction would read 0 where money is plainly at
 * risk), and the metrics money retires a cancelled org through the same
 * organisation filter the revenue fleet uses — so the founder's units tile
 * and the fleet donut agree by construction.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

/** On the roster and NOT stepped up — the 0026 convention, aal1 suffices. */
const admin = () => ({ userId: world.platformAdmin.authId })
/** An ordinary office owner — the most powerful NON-admin identity there is. */
const orgAOwner = () => ({ userId: world.a.owner.authId, email: world.a.owner.email })

const svc = <T,>(run: Parameters<typeof asRole<T>>[2]) =>
  asRole(world.db, { role: "service_role" }, run)

const summaryRow = async <R extends Record<string, unknown>>(fn: string) => {
  const rows = await asRole(world.db, admin(), (tx) => tx.query<R>(`select * from ${fn}`))
  expect(rows).toHaveLength(1)
  return rows[0]
}

describe("the is_demo flag is Lucent's alone", () => {
  it("withholds is_demo from the client column grant", async () => {
    const message = await expectDenied(
      world.db,
      orgAOwner(),
      "update public.organizations set is_demo = true where id = $1",
      [world.a.id]
    )
    expect(message, "an owner could write organizations.is_demo").toMatch(/permission denied/i)
  })

  /**
   * The column grant is the first lock and the restated guard is the second,
   * so the second is proven with the first one open — the platform-boundary
   * idiom, restoring the exact column grants captured beforehand rather than
   * a hand-copied list a later migration would silently outdate.
   */
  it("is guarded by trigger as well as by grant", async () => {
    const granted = await world.db.query<{ column_name: string }>(
      `select distinct column_name from information_schema.column_privileges
        where table_schema = 'public' and table_name = 'organizations'
          and grantee = 'authenticated' and privilege_type = 'UPDATE'`
    )
    const columns = granted.rows.map((r) => r.column_name)
    expect(columns.length, "no update column grants to restore").toBeGreaterThan(0)
    expect(columns, "is_demo must never be client-writable").not.toContain("is_demo")

    await world.db.exec("grant update on public.organizations to authenticated")
    try {
      const message = await expectDenied(
        world.db,
        orgAOwner(),
        "update public.organizations set is_demo = true where id = $1",
        [world.a.id]
      )
      expect(message, "the trigger let is_demo through").toMatch(
        /set by Lucent, not by the organisation/i
      )
    } finally {
      await world.db.exec("revoke update on public.organizations from authenticated")
      await world.db.exec(
        `grant update (${columns.join(", ")}) on public.organizations to authenticated`
      )
    }
  })
})

describe("the quarantine, before and after the flag", () => {
  it("counts the unflagged fixture world in full — 0043 is inert for customers", async () => {
    const metrics = await summaryRow("public.admin_metrics_summary()")
    expect(n(metrics.orgs_total)).toBe(3)
    expect(n(metrics.units_under_management)).toBe(72)
    // 24 units each bill 24 × 950 = 22.800, above the 15 OMR minimum (0068)
    expect(n(metrics.mrr_baisa)).toBe(3 * 22_800)

    const revenue = await summaryRow("public.admin_revenue_summary()")
    expect(n(revenue.monthly_orgs)).toBe(3)
    expect(n(revenue.monthly_units)).toBe(72)
    expect(n(revenue.new_orgs_month)).toBe(3)

    // One seed snapshot of 24 per org, all counted this month.
    const growth = await asRole(world.db, admin(), (tx) =>
      tx.query<{ bucket_month: string; units: unknown }>(
        "select * from public.admin_units_growth()"
      )
    )
    expect(growth).toHaveLength(1)
    expect(n(growth[0].units)).toBe(72)
  })

  it("lets a platform writer raise the flag — the guard bails out for service_role", async () => {
    const flipped = await svc((tx) =>
      tx.query<{ id: string; is_demo: boolean }>(
        "update public.organizations set is_demo = true where slug = 'alpha-estates' returning id, is_demo",
        []
      )
    )
    expect(flipped).toHaveLength(1)
    expect(flipped[0].id).toBe(world.a.id)
    expect(flipped[0].is_demo).toBe(true)
  })

  it("drops the demo org from admin_metrics_summary — counts, units, money and the churn denominator", async () => {
    const metrics = await summaryRow("public.admin_metrics_summary()")
    expect(n(metrics.orgs_total)).toBe(2)
    expect(n(metrics.units_under_management)).toBe(48)
    expect(n(metrics.mrr_baisa)).toBe(2 * 22_800)
    expect(n(metrics.arr_baisa)).toBe(2 * 22_800 * 12)
    // Org A was the 'active' third; the status counts move with the total.
    expect(n(metrics.orgs_active)).toBe(1)
    expect(n(metrics.orgs_read_only)).toBe(1)
    expect(n(metrics.orgs_cancelled)).toBe(0)
  })

  it("drops the demo fleet and the demo org's invoices from admin_revenue_summary", async () => {
    // The demo org's fixture invoice becomes money that LANDED this month, a
    // SECOND demo invoice is left open and due today, and org B's open fixture
    // invoice comes due inside the month — so without the quarantine,
    // collected would read 15 600 and due (and at_risk with it) 31 200. The
    // open demo invoice is what makes the due and at_risk joins earn their
    // keep: with the paid one alone, unquarantined due would read 15 600 too.
    await svc(async (tx) => {
      await tx.query(
        `update public.subscription_invoices
            set status = 'paid', paid_at = now()
          where org_id = $1 and status = 'sent'`,
        [world.a.id]
      )
      await tx.query(
        `insert into public.subscription_invoices
           (org_id, period_start, period_end, subtotal_baisa, total_baisa, status, due_at)
         values ($1, current_date, current_date + 30, 15600, 15600, 'sent', now())`,
        [world.a.id]
      )
      await tx.query(
        `update public.subscription_invoices
            set due_at = now()
          where org_id = $1 and status = 'sent'`,
        [world.b.id]
      )
    })

    const revenue = await summaryRow("public.admin_revenue_summary()")
    // The demo org's paid invoice is not cash, its open invoice is neither due
    // nor at risk, and its fleet row is not fleet.
    expect(n(revenue.collected_month_baisa)).toBe(0)
    expect(n(revenue.due_month_baisa)).toBe(15_600)
    expect(n(revenue.expected_month_baisa)).toBe(15_600)
    expect(n(revenue.locked_in_month_baisa)).toBe(0)
    // Org B holds no paid-covered annual term, so its open invoice stays at
    // risk in full — the per-org probe is untouched by the quarantine.
    expect(n(revenue.at_risk_month_baisa)).toBe(15_600)
    expect(n(revenue.monthly_orgs)).toBe(2)
    expect(n(revenue.monthly_units)).toBe(48)
    expect(n(revenue.annual_orgs)).toBe(0)
    expect(n(revenue.annual_units)).toBe(0)
    // A showroom is never a new customer either.
    expect(n(revenue.new_orgs_month)).toBe(2)
    expect(n(revenue.pending_cancellations)).toBe(0)
    expect(n(revenue.cancelled_month)).toBe(0)
  })

  it("drops the demo org's snapshots from admin_units_growth, keeping everyone else's", async () => {
    const growth = await asRole(world.db, admin(), (tx) =>
      tx.query<{ bucket_month: string; units: unknown }>(
        "select * from public.admin_units_growth()"
      )
    )
    // 48, not 72 and not 0: the flagged org's snapshot left the series and the
    // two keepers' snapshots stayed — the same month bucket as the baseline.
    expect(growth).toHaveLength(1)
    expect(n(growth[0].units)).toBe(48)
  })

  it("keeps at_risk per organisation — one org's prepaid year never hides another org's unpaid invoice", async () => {
    // Org C becomes the paid-covered annual term locked_in reads: cycle
    // flipped, the period still ahead, and a PAID invoice covering today whose
    // payment landed LAST month — so collected stays 0 and the lock is the
    // annual arm alone. Org B keeps its open 15 600, with no annual term to
    // its name. This must run AFTER the fleet-drop test above, whose
    // annual_orgs = 0 and annual_units = 0 assertions this flip would break.
    await svc(async (tx) => {
      await tx.query(
        `update public.org_products
            set billing_cycle = 'annual',
                current_period_start = now() - interval '3 months',
                current_period_end = now() + interval '9 months'
          where org_id = $1 and product = 'property'`,
        [world.readOnly.id]
      )
      await tx.query(
        `insert into public.subscription_invoices
           (org_id, period_start, period_end, subtotal_baisa, total_baisa, status, paid_at)
         values ($1, current_date - 90, current_date + 275, 156000, 156000, 'paid',
                 date_trunc('month', now()) - interval '10 days')`,
        [world.readOnly.id]
      )
    })

    const revenue = await summaryRow("public.admin_revenue_summary()")
    expect(n(revenue.collected_month_baisa)).toBe(0)
    expect(n(revenue.due_month_baisa)).toBe(15_600)
    // Org C's 24 annual units: 22,800 a month for ten paid months of
    // twelve, so 22,800 × 10 / 12 = 19 000 a month is banked, locked in (0068).
    expect(n(revenue.locked_in_month_baisa)).toBe(19_000)
    // THE PIN: bucket subtraction — expected (15 600) minus locked_in
    // (19 000) — would read 0 here, letting org C's prepaid year hide org B's
    // unpaid invoice. The per-org intersection keeps the whole 15 600 at risk.
    expect(n(revenue.at_risk_month_baisa)).toBe(15_600)
  })

  it("retires a leaver from MRR and units — both readers agree through the same organisation filter", async () => {
    const before = await summaryRow("public.admin_metrics_summary()")
    const [product] = await svc((tx) =>
      tx.query<{ billed_quantity: number }>(
        "select billed_quantity from public.org_products where org_id = $1 and product = 'property'",
        [world.b.id]
      )
    )
    const billed = n(product.billed_quantity)

    // 0027's cancel_subscription() flips subscription_status and never touches
    // org_products, so org B's product row stays 'active' — the organisation
    // filter is the only thing that retires the leaver from the money.
    await svc((tx) =>
      tx.query("select public.cancel_subscription($1, $2)", [
        world.b.id,
        "left for a spreadsheet",
      ])
    )

    const after = await summaryRow("public.admin_metrics_summary()")
    expect(n(after.units_under_management)).toBe(n(before.units_under_management) - billed)
    // org B's monthly 24 units bill 24 × 950 = 22.800 (0068)
    expect(billed).toBe(24)
    expect(n(after.mrr_baisa)).toBe(n(before.mrr_baisa) - 22_800)
    expect(n(after.orgs_cancelled)).toBe(n(before.orgs_cancelled) + 1)

    // The tile and the donut agree BY CONSTRUCTION: the summary's units and the
    // revenue summary's fleet retire the same leaver through the same filter.
    const revenue = await summaryRow("public.admin_revenue_summary()")
    expect(n(after.units_under_management)).toBe(
      n(revenue.monthly_units) + n(revenue.annual_units)
    )
  })
})
