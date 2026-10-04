import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * 0043 — the demo quarantine: the showroom workspace stops counting as a
 * customer.
 *
 * organizations.is_demo joins the unconditional Lucent-only tuple in the
 * platform-columns guard, and the three admin aggregate readers — 0026's
 * admin_metrics_summary, 0042's admin_revenue_summary and 0071's
 * admin_business_summary — exclude the flagged org everywhere organisations or their invoices are
 * read. What these tests defend is that the quarantine moves EVERY number the
 * founder steers by, that only Lucent can raise the flag, and that a flag
 * never set changes nothing: the fixture world starts with is_demo false
 * everywhere, so the baselines below are also the proof that 0043 is inert
 * for real customers.
 *
 * Two pins ride along at the end: at_risk stays a per-organisation
 * intersection (bucket subtraction would read 0 where money is plainly at
 * risk), and the metrics money retires a cancelled org through the same
 * organisation filter the revenue fleet uses — so the founder's clients and
 * the fleet donut agree by construction.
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
  // Every fixture office is on the rental plan, monthly: 49.000 a month. A
  // paying client is active or in its grace weeks (0071) — the read-only
  // office has stopped paying and is in no money figure.
  it("counts the unflagged fixture world in full — 0043 is inert for customers", async () => {
    const metrics = await summaryRow("public.admin_metrics_summary()")
    expect(n(metrics.orgs_total)).toBe(3)
    expect(n(metrics.mrr_baisa)).toBe(2 * 49_000)

    const revenue = await summaryRow("public.admin_revenue_summary()")
    expect(n(revenue.monthly_orgs)).toBe(2)
    expect(n(revenue.new_orgs_month)).toBe(3)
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

  it("drops the demo org from admin_metrics_summary — counts, money and the churn denominator", async () => {
    const metrics = await summaryRow("public.admin_metrics_summary()")
    expect(n(metrics.orgs_total)).toBe(2)
    expect(n(metrics.mrr_baisa)).toBe(49_000)
    expect(n(metrics.arr_baisa)).toBe(49_000 * 12)
    // Org A was the 'active' third; the status counts move with the total.
    expect(n(metrics.orgs_active)).toBe(1)
    expect(n(metrics.orgs_read_only)).toBe(1)
    expect(n(metrics.orgs_cancelled)).toBe(0)
  })

  it("drops the demo org from the founder's business figures", async () => {
    const [{ s: figures }] = await asRole(world.db, admin(), (tx) =>
      tx.query<{ s: { clients: { total: number; rental: number }; mrr_baisa: number } }>(
        "select public.admin_business_summary() as s"
      )
    )
    expect(figures.clients).toMatchObject({ total: 1, rental: 1 })
    expect(figures.mrr_baisa).toBe(49_000)
  })

  it("drops the demo fleet and the demo org's invoices from admin_revenue_summary", async () => {
    // The demo org's fixture invoice becomes money that LANDED this month, a
    // SECOND demo invoice is left open and due today, and org B's open fixture
    // invoice comes due inside the month — so without the quarantine,
    // collected would read 15 600 and due (and at_risk with it) 31 200.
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
    expect(n(revenue.collected_month_baisa)).toBe(0)
    expect(n(revenue.due_month_baisa)).toBe(15_600)
    expect(n(revenue.expected_month_baisa)).toBe(15_600)
    expect(n(revenue.locked_in_month_baisa)).toBe(0)
    expect(n(revenue.at_risk_month_baisa)).toBe(15_600)
    expect(n(revenue.monthly_orgs)).toBe(1)
    expect(n(revenue.annual_orgs)).toBe(0)
    // A showroom is never a new customer either.
    expect(n(revenue.new_orgs_month)).toBe(2)
    expect(n(revenue.pending_cancellations)).toBe(0)
    expect(n(revenue.cancelled_month)).toBe(0)
  })

  it("keeps at_risk per organisation — one org's prepaid year never hides another org's unpaid invoice", async () => {
    // Org C becomes a paid-covered annual rental term: 490.000 a year, so
    // 490.000 ÷ 12 = 40.833 a month locked in; its payment landed LAST month,
    // so collected stays 0. Org B keeps its open 15 600 and has no annual term.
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
         values ($1, current_date - 90, current_date + 275, 490000, 490000, 'paid',
                 date_trunc('month', now()) - interval '10 days')`,
        [world.readOnly.id]
      )
    })

    const revenue = await summaryRow("public.admin_revenue_summary()")
    expect(n(revenue.collected_month_baisa)).toBe(0)
    expect(n(revenue.due_month_baisa)).toBe(15_600)
    expect(n(revenue.locked_in_month_baisa)).toBe(40_833)
    // THE PIN: bucket subtraction — expected (15 600) minus locked_in
    // (40 833) — would read 0 here, letting org C's prepaid year hide org B's
    // unpaid invoice. The per-org intersection keeps the whole 15 600 at risk.
    expect(n(revenue.at_risk_month_baisa)).toBe(15_600)
  })

  it("retires a leaver from MRR — the money and the fleet agree through the same organisation filter", async () => {
    const before = await summaryRow("public.admin_metrics_summary()")

    // cancel_subscription() flips subscription_status and never touches
    // org_products, so org B's product row stays 'active' — the organisation
    // filter is the only thing that retires the leaver from the money.
    await svc((tx) =>
      tx.query("select public.cancel_subscription($1, $2)", [world.b.id, "left for a spreadsheet"])
    )

    const after = await summaryRow("public.admin_metrics_summary()")
    expect(n(after.mrr_baisa)).toBe(n(before.mrr_baisa) - 49_000)
    expect(n(after.orgs_cancelled)).toBe(n(before.orgs_cancelled) + 1)

    const revenue = await summaryRow("public.admin_revenue_summary()")
    const [{ s: figures }] = await asRole(world.db, admin(), (tx) =>
      tx.query<{ s: { clients: { total: number } } }>("select public.admin_business_summary() as s")
    )
    expect(figures.clients.total).toBe(n(revenue.monthly_orgs) + n(revenue.annual_orgs))
  })
})
