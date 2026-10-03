import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * 0042 — the founder's command center, and the boundary it deliberately moves.
 *
 * 0026 ruled that the level-1 surface returns aggregates only; 0042 widens
 * that by exactly three objects, all admin-gated: the owner directory (who to
 * call), cancellation_reason on org_billing (why they left), and the revenue
 * summary (this month's money). What these tests defend is that the widening
 * is EXACTLY that wide — a platform admin reads the three surfaces at aal1
 * with no support session, and every other identity, including the most
 * powerful customer identity there is, reads zero rows or is refused.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

/**
 * On the roster and NOT stepped up: no aal2 claim on purpose. The three 0042
 * surfaces are reads (aggregates and Lucent's own half of the commercial
 * relationship), so they follow the 0026 convention where aal1 suffices —
 * asserting that here is what keeps someone from quietly demanding aal2 and
 * calling it hardening, or dropping the admin gate and calling it convenience.
 */
const admin = () => ({ userId: world.platformAdmin.authId })
/** An ordinary office owner — the most powerful NON-admin identity there is. */
const orgAOwner = () => ({ userId: world.a.owner.authId, email: world.a.owner.email })
/** A signed-in token that belongs to no organisation and no roster. */
const noOrg = () => ({ role: "authenticated" as const })

const svc = <T,>(run: Parameters<typeof asRole<T>>[2]) =>
  asRole(world.db, { role: "service_role" }, run)

// ═══════════════════════════════════════════════════════════════════════════
// 1. admin_owner_directory — who to call
// ═══════════════════════════════════════════════════════════════════════════

describe("admin_owner_directory", () => {
  it("shows the admin every seated owner, across every organisation", async () => {
    const rows = await asRole(world.db, admin(), (tx) =>
      tx.query<{ org_id: string; kind: string; name: string; email: string }>(
        "select org_id, kind, name, email from public.admin_owner_directory where kind = 'member'"
      )
    )

    // One seated ('property', 'owner') member per org in the world fixture.
    for (const org of [world.a, world.b, world.readOnly]) {
      const match = rows.filter((r) => r.org_id === org.id)
      expect(match, `no directory row for ${org.slug}'s owner`).toHaveLength(1)
      expect(match[0].name).toBe(org.owner.name)
      expect(match[0].email).toBe(org.owner.email)
    }
  })

  it("shows an open 'owner' invitation as an 'invited' contact, and lets it lapse", async () => {
    // A provisioning-shaped owner invitation: no product, no inviter, exactly
    // what 0041's provision_subscription() mints for a paying customer who has
    // not clicked their link yet.
    await svc((tx) =>
      tx.query(
        `insert into public.invitations (org_id, email, role, token_hash, expires_at)
         values ($1, 'incoming-owner@orga.test', 'owner', 'token-hash-0042-open', now() + interval '14 days')`,
        [world.a.id]
      )
    )
    // …and one already expired, which is not a contact any more.
    await svc((tx) =>
      tx.query(
        `insert into public.invitations (org_id, email, role, token_hash, expires_at)
         values ($1, 'lapsed-owner@orga.test', 'owner', 'token-hash-0042-lapsed', now() - interval '1 day')`,
        [world.a.id]
      )
    )

    const rows = await asRole(world.db, admin(), (tx) =>
      tx.query<{ email: string; name: string | null }>(
        "select email, name from public.admin_owner_directory where kind = 'invited'"
      )
    )
    expect(rows.map((r) => r.email)).toContain("incoming-owner@orga.test")
    expect(rows.map((r) => r.email)).not.toContain("lapsed-owner@orga.test")
    // Nobody has typed a name yet, and the view does not invent one.
    expect(rows.find((r) => r.email === "incoming-owner@orga.test")?.name).toBeNull()
  })

  it("shows every other identity zero rows — the grant is real, the gate is the WHERE", async () => {
    for (const actor of [orgAOwner(), noOrg()]) {
      const rows = await asRole(world.db, actor, (tx) =>
        tx.query("select * from public.admin_owner_directory")
      )
      expect(rows, "a non-admin read the owner directory").toHaveLength(0)
    }
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 2. org_billing — the cancellation reason reaches the admin arm
// ═══════════════════════════════════════════════════════════════════════════

describe("org_billing.cancellation_reason", () => {
  it("carries the stated reason to the platform admin, unscoped", async () => {
    // Written the shape the 0042 convention freezes: '<code> — <free text>'.
    await svc((tx) =>
      tx.query(
        `update public.organizations
            set cancel_at_period_end = true,
                cancellation_requested_at = now(),
                cancellation_reason = 'price — too expensive for our five flats'
          where id = $1`,
        [world.b.id]
      )
    )

    const rows = await asRole(world.db, admin(), (tx) =>
      tx.query<{ id: string; cancellation_reason: string | null }>(
        "select id, cancellation_reason from public.org_billing where id = $1",
        [world.b.id]
      )
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].cancellation_reason).toBe("price — too expensive for our five flats")
  })

  it("still shows an owner their own row alone — the reason they wrote, nobody else's", async () => {
    const rows = await asRole(world.db, orgAOwner(), (tx) =>
      tx.query<{ id: string; cancellation_reason: string | null }>(
        "select id, cancellation_reason from public.org_billing"
      )
    )
    expect(rows.map((r) => r.id)).toEqual([world.a.id])
    expect(rows[0].cancellation_reason).toBeNull()
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 3. admin_revenue_summary — one row of aggregates, admin-gated
// ═══════════════════════════════════════════════════════════════════════════

describe("admin_revenue_summary", () => {
  it("refuses everybody off the roster", async () => {
    for (const actor of [orgAOwner(), noOrg()]) {
      const message = await expectDenied(
        world.db,
        actor,
        "select * from public.admin_revenue_summary()"
      )
      expect(message).toMatch(/platform admin|insufficient/i)
    }
  })

  it("answers the admin with one sane row over the fixture world", async () => {
    const rows = await asRole(world.db, admin(), (tx) =>
      tx.query<Record<string, unknown>>("select * from public.admin_revenue_summary()")
    )
    expect(rows).toHaveLength(1)
    const summary = rows[0]

    // The fixture world's invoices are 'sent' with no due_at and nothing is
    // 'paid', so the money columns are all zero — asserted rather than skipped,
    // because a definition that counted a dateless invoice as due would be a
    // different definition.
    expect(n(summary.collected_month_baisa)).toBe(0)
    expect(n(summary.due_month_baisa)).toBe(0)
    expect(n(summary.expected_month_baisa)).toBe(0)
    expect(n(summary.locked_in_month_baisa)).toBe(0)
    expect(n(summary.at_risk_month_baisa)).toBe(0)

    // Three orgs, each with an active monthly 'property' row of 24 units.
    expect(n(summary.monthly_orgs)).toBe(3)
    expect(n(summary.annual_orgs)).toBe(0)
    expect(n(summary.monthly_units)).toBe(72)
    expect(n(summary.annual_units)).toBe(0)

    // All three organisations were created inside this month by definition of
    // the fixture, org B carries the standing intent §2 above wrote, and
    // nothing has actually been cancelled.
    expect(n(summary.new_orgs_month)).toBe(3)
    expect(n(summary.pending_cancellations)).toBe(1)
    expect(n(summary.cancelled_month)).toBe(0)
  })

  it("moves collected and locked-in when an annual year is actually paid for", async () => {
    // Org A becomes the prepaid-annual customer the locked_in definition
    // admits: an annual property term with time left, and a PAID invoice
    // whose period covers today.
    await svc(async (tx) => {
      await tx.query(
        `update public.org_products
            set billing_cycle = 'annual',
                current_period_start = now() - interval '1 month',
                current_period_end = now() + interval '11 months'
          where org_id = $1 and product = 'property'`,
        [world.a.id]
      )
      await tx.query(
        `insert into public.subscription_invoices
           (org_id, period_start, period_end, subtotal_baisa, total_baisa,
            status, issued_at, due_at, paid_at)
         values ($1, current_date - 30, current_date + 335, 156000, 156000,
                 'paid', now(), now(), now())`,
        [world.a.id]
      )
    })

    const [summary] = await asRole(world.db, admin(), (tx) =>
      tx.query<Record<string, unknown>>("select * from public.admin_revenue_summary()")
    )

    // The year's payment landed this month, and the term it bought locks in
    // its monthly equivalent: 24 units bill the 25 OMR minimum, ten paid
    // months spread over twelve — 25,000 × 10 / 12 = 20 833 (0064).
    expect(n(summary.collected_month_baisa)).toBe(156_000)
    expect(n(summary.locked_in_month_baisa)).toBe(156_000 + 20_833)
    expect(n(summary.monthly_orgs)).toBe(2)
    expect(n(summary.annual_orgs)).toBe(1)
    expect(n(summary.monthly_units)).toBe(48)
    expect(n(summary.annual_units)).toBe(24)
    // Nothing is due, so no org holds an open invoice to be at risk with.
    expect(n(summary.at_risk_month_baisa)).toBe(0)
  })

  it("keeps a monthly org's unpaid invoice at risk while another org's prepaid year stands", async () => {
    // Move org A's annual payment into last month — the year still covers
    // today, so the term stays locked in, but nothing was collected inside
    // this month — and give org B's open fixture invoice a due date inside
    // this month.
    await svc(async (tx) => {
      await tx.query(
        `update public.subscription_invoices
            set paid_at = now() - interval '1 month'
          where org_id = $1 and status = 'paid'`,
        [world.a.id]
      )
      await tx.query(
        `update public.subscription_invoices
            set due_at = now()
          where org_id = $1 and status = 'sent'`,
        [world.b.id]
      )
    })

    const [summary] = await asRole(world.db, admin(), (tx) =>
      tx.query<Record<string, unknown>>("select * from public.admin_revenue_summary()")
    )

    // Org B holds no paid-covered annual term, so its 15 600 is at risk IN
    // FULL. The bucket subtraction this replaces — expected minus locked —
    // let org A's prepaid year swallow org B's unpaid invoice down to zero,
    // which is why at_risk is intersected per organisation instead.
    expect(n(summary.collected_month_baisa)).toBe(0)
    expect(n(summary.due_month_baisa)).toBe(15_600)
    expect(n(summary.locked_in_month_baisa)).toBe(20_833)
    expect(n(summary.at_risk_month_baisa)).toBe(15_600)
  })

  it("retires a cancelled org from the fleet the moment the sweep runs", async () => {
    // Org B's standing intent (§2 above) comes due: its paid term ends, and
    // the daily sweep — a billing caller, exactly as the cron runs it — turns
    // the intent into a cancellation through 0027's cancel_subscription().
    await svc((tx) =>
      tx.query(
        `update public.organizations
            set current_period_end = now() - interval '1 day'
          where id = $1`,
        [world.b.id]
      )
    )
    const [swept] = await svc((tx) =>
      tx.query<{ v: { cancelled_org_ids: string[] } }>(
        "select public.run_pending_cancellation_sweep() as v"
      )
    )
    expect(swept.v.cancelled_org_ids).toContain(world.b.id)

    const [summary] = await asRole(world.db, admin(), (tx) =>
      tx.query<Record<string, unknown>>("select * from public.admin_revenue_summary()")
    )

    // cancel_subscription() never touches org_products, so org B's product
    // row still says 'active' — the organisations filter is what drops the
    // org from the fleet instead of counting it forever.
    expect(n(summary.monthly_orgs)).toBe(1)
    expect(n(summary.monthly_units)).toBe(24)
    expect(n(summary.annual_orgs)).toBe(1)
    expect(n(summary.annual_units)).toBe(24)
    // The standing intent was retired, and the cancellation landed this month.
    expect(n(summary.pending_cancellations)).toBe(0)
    expect(n(summary.cancelled_month)).toBe(1)
  })

  it("does not count a months-old cancellation again when an admin tidy-up stamps the product row", async () => {
    // Rewind org B's cancellation into last month, then let this month bring
    // the books tidy-up admin_set_product_status performs: product status
    // 'cancelled', cancelled_at re-stamped to now(). The stamp is a tidy-up,
    // not a cancellation — reading it counted the same org into a second
    // month, which is why cancelled_month reads the audit row alone.
    await svc(async (tx) => {
      await tx.query(
        `update public.audit_log
            set created_at = now() - interval '1 month'
          where org_id = $1 and action = 'subscription_cancelled'`,
        [world.b.id]
      )
      await tx.query(
        `update public.org_products
            set status = 'cancelled', cancelled_at = now()
          where org_id = $1 and product = 'property'`,
        [world.b.id]
      )
    })

    const [summary] = await asRole(world.db, admin(), (tx) =>
      tx.query<Record<string, unknown>>("select * from public.admin_revenue_summary()")
    )
    expect(n(summary.cancelled_month)).toBe(0)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 4. 0041's lifecycle doors, probed with a foreign scope
// ═══════════════════════════════════════════════════════════════════════════
//
// The hand-written probes catalogue-invariants.test.ts (PROBED_BY_HAND) and
// invariants.test.ts (KNOWN) name for the 0041 functions their generic probes
// cannot construct a call for: each one is handed a scope the caller does not
// hold — another organisation's invoice, a checkout request, a foreign org id
// — and must refuse before touching anything.

describe("0041's lifecycle doors, probed with a foreign scope", () => {
  it("refuses provision_subscription to everybody but a billing caller, minting nothing", async () => {
    // A real checkout request, the shape an anonymous buyer writes.
    const requestId = crypto.randomUUID()
    await svc((tx) =>
      tx.query(
        `insert into public.checkout_requests (id, office_name, contact_name, email, plan_cycle, units)
         values ($1, 'Probe Office', 'Probe Buyer', 'buyer@probe.test', 'monthly', 5)`,
        [requestId]
      )
    )

    for (const actor of [orgAOwner(), noOrg()]) {
      const message = await expectDenied(
        world.db,
        actor,
        `select public.provision_subscription(
           $1, 'probe-office', 'Probe EN', 'بروب', 'buyer@probe.test',
           5, 'monthly'::public.billing_cycle, 'en'::public.language_code)`,
        [requestId]
      )
      expect(message).toMatch(/billing job|insufficient/i)
    }

    // Refused BEFORE anything was written: the slug is unclaimed, the request
    // untouched, no invitation minted.
    const orgs = await svc((tx) =>
      tx.query("select id from public.organizations where slug = 'probe-office'")
    )
    expect(orgs).toHaveLength(0)
    const [req] = await svc((tx) =>
      tx.query<{ status: string }>(
        "select status from public.checkout_requests where id = $1",
        [requestId]
      )
    )
    expect(req.status).toBe("requested")
  })

  it("refuses mark_subscription_invoice_paid a foreign invoice, leaving it unpaid", async () => {
    // Org B's open fixture invoice, named by org A's OWNER — the most powerful
    // customer identity there is, aimed across the org boundary.
    const [invoice] = await svc((tx) =>
      tx.query<{ id: string }>(
        "select id from public.subscription_invoices where org_id = $1 and status = 'sent' limit 1",
        [world.b.id]
      )
    )
    expect(invoice, "org B has no open fixture invoice to probe with").toBeDefined()

    for (const actor of [orgAOwner(), noOrg()]) {
      const message = await expectDenied(
        world.db,
        actor,
        "select public.mark_subscription_invoice_paid($1, 'probe-ref')",
        [invoice.id]
      )
      expect(message).toMatch(/billing job|insufficient/i)
    }

    const [after] = await svc((tx) =>
      tx.query<{ status: string; paid_at: string | null }>(
        "select status, paid_at from public.subscription_invoices where id = $1",
        [invoice.id]
      )
    )
    expect(after.status).toBe("sent")
    expect(after.paid_at).toBeNull()
  })

  it("keeps the owner's renewal door open through the guarded invoice core (0042 §4)", async () => {
    // The legitimate non-billing door: the owner renews their OWN org. The
    // core's in-body guard has to hold for this exact session —
    // current_org_id() = p_org_id and has_org_role('owner') — or 0042's
    // defense in depth broke the renewal button.
    await svc((tx) =>
      tx.query(
        `update public.organizations
            set current_period_start = now() - interval '11 months',
                current_period_end   = now() + interval '1 month'
          where id = $1`,
        [world.a.id]
      )
    )

    const [renewal] = await asRole(world.db, orgAOwner(), (tx) =>
      tx.query<{ v: { invoice_id: string } }>(
        "select public.owner_generate_renewal_invoice() as v"
      )
    )
    expect(renewal.v.invoice_id).toBeTruthy()
    const [minted] = await svc((tx) =>
      tx.query<{ org_id: string; status: string }>(
        "select org_id, status from public.subscription_invoices where id = $1",
        [renewal.v.invoice_id]
      )
    )
    expect(minted.org_id).toBe(world.a.id)
    expect(minted.status).toBe("sent")
  })

  it("refuses the invoice core itself to an owner by grant and to everybody else by its own guard", async () => {
    // By grant: no client role calls the core by name (0041 §4's revoke).
    const denied = await expectDenied(
      world.db,
      orgAOwner(),
      "select app.generate_subscription_invoice_core($1, current_date)",
      [world.b.id]
    )
    expect(denied).toMatch(/permission denied/i)

    // By the in-body guard, with every grant out of the way: the schema owner
    // holds EXECUTE on its own function and bypasses nothing else, and the raw
    // call still refuses a caller who is neither a billing caller nor the
    // org's own owner — which is the half 0042 §4 added. The claims are set to
    // an explicit empty object first (the harness's session-level default is
    // '', which auth.role() cannot even parse — that refusal would be the
    // harness's, not the guard's) and put back after.
    let refused: string | null = null
    await world.db.query("select set_config('request.jwt.claims', '{}', false)")
    try {
      await world.db.query("select app.generate_subscription_invoice_core($1, current_date)", [
        world.b.id,
      ])
    } catch (error) {
      refused = (error as Error).message
    } finally {
      await world.db.query("select set_config('request.jwt.claims', '', false)")
    }
    expect(refused, "the core answered a caller standing in neither door").toMatch(
      /billing job|org owner/i
    )

    // …and nothing was minted for org B by either attempt.
    const invoices = await svc((tx) =>
      tx.query(
        "select id from public.subscription_invoices where org_id = $1 and period_start = current_date",
        [world.b.id]
      )
    )
    expect(invoices).toHaveLength(0)
  })

  it("answers anon exactly an availability boolean from subdomain_is_available (0041 §2)", async () => {
    // The claim under the anon allow-lists in grant-surface.test.ts and
    // catalogue-invariants.test.ts, run as the caller they excuse: a taken slug
    // says taken, a free one says free, and the payload carries nothing else.
    const [taken] = await asRole(world.db, { role: "anon" }, (tx) =>
      tx.query<{ v: { available: boolean; reason: string | null } }>(
        "select public.subdomain_is_available($1) as v",
        [world.a.slug]
      )
    )
    expect(taken.v).toEqual({ available: false, reason: "taken" })

    const [free] = await asRole(world.db, { role: "anon" }, (tx) =>
      tx.query<{ v: { available: boolean; reason: string | null } }>(
        "select public.subdomain_is_available('entirely-unclaimed-slug') as v"
      )
    )
    expect(free.v).toEqual({ available: true, reason: null })
  })
})
