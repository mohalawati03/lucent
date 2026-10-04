import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * Step 13 — the level-1 platform-admin surface (spec §11, §2, §4, §15).
 *
 * The one thing this whole file is defending is the §4 rule: a platform admin is
 * the single role that crosses the org boundary, so the crossing must be narrow
 * and every access logged. The properties below are the concrete form of that:
 *
 *   1. Every cross-org RPC refuses a caller who is not on the roster table.
 *   2. The metrics surface returns AGGREGATES ONLY — a count or a sum leaks, a
 *      customer row never does.
 *   3. Impersonation needs a stated reason, is time-boxed, and writes the audit
 *      row IN THE SAME TRANSACTION as the session, so a session without a trail
 *      cannot exist. It cannot be forged: no impersonation row => no cross-org
 *      context, and the row is unwritable from any client token.
 *   4. Ordinary cross-org RLS is UNCHANGED — org A still cannot read org B by the
 *      normal client path, which is what makes the admin path the only crossing.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

/**
 * On the roster (seeded into public.platform_admins by world.ts) AND stepped up
 * to aal2. Since 0029 the six admin MUTATION RPCs assert app.session_is_aal2()
 * in-body as well as app.is_platform_admin(), so a roster membership alone is no
 * longer enough to call them — the session has to carry the verified second
 * factor. The aal claim is what the real Supabase JWT carries after mfa.verify;
 * the harness merges actor.claims last (migrations.ts asRole), so this is the
 * exact shape of a stepped-up admin request.
 */
const admin = () => ({ userId: world.platformAdmin.authId, claims: { aal: "aal2" } })
/** An ordinary office owner — the most powerful NON-admin identity there is. */
const orgAOwner = () => ({ userId: world.a.owner.authId, email: world.a.owner.email })
const orgBOwner = () => ({ userId: world.b.owner.authId, email: world.b.owner.email })
/** A signed-in token that belongs to no organisation and no roster. */
const noOrg = () => ({ role: "authenticated" as const })

const svc = <T>(run: Parameters<typeof asRole<T>>[2]) =>
  asRole(world.db, { role: "service_role" }, run)

// ═══════════════════════════════════════════════════════════════════════════
// 1. The roster gates every cross-org RPC
// ═══════════════════════════════════════════════════════════════════════════

describe("a caller who is not a platform admin", () => {
  const callFrom = async (
    actor: ReturnType<typeof orgAOwner> | ReturnType<typeof noOrg>,
    sql: string,
    params: unknown[]
  ) => expectDenied(world.db, actor, sql, params)

  it("cannot open an impersonation session, whoever they are", async () => {
    for (const actor of [orgAOwner(), noOrg()]) {
      const message = await callFrom(
        actor,
        "select public.start_impersonation($1, $2, null)",
        ["support ticket", world.b.id]
      )
      expect(message).toMatch(/platform admin|insufficient/i)
    }
  })

  it("cannot end one either", async () => {
    for (const actor of [orgAOwner(), noOrg()]) {
      const message = await callFrom(actor, "select public.end_impersonation($1)", [world.a.id])
      expect(message).toMatch(/platform admin|insufficient/i)
    }
  })

  it("cannot read the aggregate metrics", async () => {
    for (const actor of [orgAOwner(), noOrg()]) {
      const summary = await callFrom(actor, "select * from public.admin_metrics_summary()", [])
      expect(summary).toMatch(/platform admin|insufficient/i)
      const growth = await callFrom(actor, "select * from public.admin_units_growth($1)", [12])
      expect(growth).toMatch(/platform admin|insufficient/i)
    }
  })

  it("cannot create, suspend, reactivate, or re-price an organisation", async () => {
    for (const actor of [orgAOwner(), noOrg()]) {
      expect(
        await callFrom(actor, "select public.admin_create_organization($1, $2, $3)", [
          "Ghost Estates",
          "شركة",
          "ghost-estates",
        ])
      ).toMatch(/platform admin|insufficient/i)
      expect(
        await callFrom(actor, "select public.admin_suspend_organization($1, $2)", [
          world.b.id,
          "unpaid",
        ])
      ).toMatch(/platform admin|insufficient/i)
      expect(
        await callFrom(actor, "select public.admin_reactivate_organization($1, $2)", [
          world.b.id,
          "paid",
        ])
      ).toMatch(/platform admin|insufficient/i)
      expect(
        await callFrom(actor, "select public.admin_set_product_status($1, 'property', 'read_only', $2)", [
          world.b.id,
          "toggle",
        ])
      ).toMatch(/platform admin|insufficient/i)
    }

    // …and none of those refusals moved anything.
    const [org] = await svc((tx) =>
      tx.query<{ subscription_status: string }>(
        "select subscription_status from public.organizations where id = $1",
        [world.b.id]
      )
    )
    expect(org.subscription_status).toBe("active")
    const ghost = await svc((tx) =>
      tx.query("select 1 from public.organizations where slug = 'ghost-estates'")
    )
    expect(ghost).toHaveLength(0)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 2. The metrics surface is aggregates only
// ═══════════════════════════════════════════════════════════════════════════

describe("the metrics an admin may read", () => {
  it("returns MRR, ARR, units and status counts — numbers, not rows", async () => {
    const [row] = await asRole(world.db, admin(), (tx) =>
      tx.query<Record<string, unknown>>("select * from public.admin_metrics_summary()")
    )
    expect(row).toBeDefined()

    // Every returned column is a scalar aggregate — there is no org id, slug or
    // name anywhere in the shape, so a guard bug here cannot spill a tenant.
    expect(Object.keys(row).sort()).toEqual(
      [
        "arr_baisa",
        "churn_rate_pct",
        "mrr_baisa",
        "orgs_active",
        "orgs_cancelled",
        "orgs_past_due",
        "orgs_read_only",
        "orgs_total",
        "orgs_trial",
        "units_under_management",
      ].sort()
    )

    // The money now comes from public.org_products (the §4 billing source of
    // truth), not organizations.billed_units: each of the three world orgs holds
    // one ACTIVE 'property' product billing 24 units on the monthly cycle.
    // 24 × 950 = 22.800 sits above the 15 OMR monthly minimum (0068), so each
    // bills 22.800 and MRR = 3 × 22,800; units under management = 3 × 24.
    // Sourcing it here is what makes it reconcile with what invoicing prices.
    expect(n(row.mrr_baisa)).toBe(3 * 22_800)
    expect(n(row.arr_baisa)).toBe(n(row.mrr_baisa) * 12)
    expect(n(row.units_under_management)).toBe(72)
    expect(n(row.orgs_total)).toBe(3)
    expect(n(row.orgs_active)).toBe(2)
    expect(n(row.orgs_read_only)).toBe(1)
  })

  it("returns the units-under-management growth series across all orgs", async () => {
    const rows = await asRole(world.db, admin(), (tx) =>
      tx.query<{ bucket_month: string; units: unknown }>(
        "select * from public.admin_units_growth($1)",
        [12]
      )
    )
    expect(rows.length).toBeGreaterThan(0)
    // One snapshot per org this month, summed: 3 × 24.
    expect(rows.reduce((sum, r) => sum + n(r.units), 0)).toBe(72)
  })

  it("recomputes MRR from org_products, so it reconciles with what is invoiced", async () => {
    // The proof the money is now sourced from public.org_products (what
    // generate_subscription_invoice prices from) and NOT organizations.billed_units,
    // which nothing keeps in sync: move one active property row's billed_quantity
    // under service_role and the headline figures move by exactly what the
    // invoice would: 24 units bill 24 × 950 = 22.800, 30 bill 30 × 950 = 28.500
    // (0064, 0068), so the month moves by 5.700.
    const addedUnits = 6
    const monthDelta = 30 * 950 - 24 * 950

    const before = await asRole(world.db, admin(), (tx) =>
      tx.query<Record<string, unknown>>("select * from public.admin_metrics_summary()")
    ).then((r) => r[0])

    await svc((tx) =>
      tx.query(
        "update public.org_products set billed_quantity = $2 where org_id = $1 and product = 'property'",
        [world.a.id, 24 + addedUnits]
      )
    )
    try {
      const after = await asRole(world.db, admin(), (tx) =>
        tx.query<Record<string, unknown>>("select * from public.admin_metrics_summary()")
      ).then((r) => r[0])

      // MRR up by the month's delta, ARR by 12× that, units 1-for-1.
      expect(n(after.mrr_baisa) - n(before.mrr_baisa)).toBe(monthDelta)
      expect(n(after.arr_baisa) - n(before.arr_baisa)).toBe(monthDelta * 12)
      expect(n(after.units_under_management) - n(before.units_under_management)).toBe(addedUnits)
    } finally {
      // Restore the fixture so later suites see the untouched world.
      await svc((tx) =>
        tx.query(
          "update public.org_products set billed_quantity = 24 where org_id = $1 and product = 'property'",
          [world.a.id]
        )
      )
    }
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 3. Impersonation: reason, bound, audit — and unforgeable
// ═══════════════════════════════════════════════════════════════════════════

describe("opening an impersonation session", () => {
  it("refuses a blank reason and an unknown organisation", async () => {
    expect(
      await expectDenied(world.db, admin(), "select public.start_impersonation($1, $2, null)", [
        "   ",
        world.b.id,
      ])
    ).toMatch(/reason/i)

    expect(
      await expectDenied(world.db, admin(), "select public.start_impersonation($1, $2, null)", [
        "valid reason",
        "00000000-0000-0000-0000-000000000000",
      ])
    ).toMatch(/no such organisation/i)
  })

  it("refuses a target user who is not in the target org", async () => {
    // orgA's owner is not a member of orgB.
    expect(
      await expectDenied(world.db, admin(), "select public.start_impersonation($1, $2, $3)", [
        "wrong org",
        world.b.id,
        world.a.owner.authId,
      ])
    ).toMatch(/not a member/i)
  })

  it("writes the session, the audit row and the owner notification in one go", async () => {
    const sessionId = await asRole(world.db, admin(), (tx) =>
      tx
        .query<{ id: string }>("select public.start_impersonation($1, $2, $3) as id", [
          "customer reported a missing receipt",
          world.b.id,
          world.b.owner.authId,
        ])
        .then((r) => r[0].id)
    )
    expect(sessionId).toBeTruthy()

    try {
      const [session] = await svc((tx) =>
        tx.query<{
          admin_user_id: string
          target_org_id: string
          reason: string
          started_at: string
          expires_at: string
          ended_at: string | null
        }>("select * from public.impersonation_sessions where id = $1", [sessionId])
      )
      expect(session.admin_user_id).toBe(world.platformAdmin.authId)
      expect(session.target_org_id).toBe(world.b.id)
      expect(session.reason).toBe("customer reported a missing receipt")
      expect(session.ended_at).toBeNull()
      expect(new Date(session.expires_at).getTime()).toBeGreaterThan(
        new Date(session.started_at).getTime()
      )

      const audit = await svc((tx) =>
        tx.query<{ action: string; after_json: { reason: string } }>(
          `select action, after_json from public.audit_log
            where org_id = $1 and action = 'platform_impersonation_started'`,
          [world.b.id]
        )
      )
      expect(audit.length).toBeGreaterThan(0)
      expect(audit[0].after_json.reason).toBe("customer reported a missing receipt")

      const notes = await svc((tx) =>
        tx.query(
          `select 1 from public.notifications
            where org_id = $1 and user_id = $2 and type = 'platform_impersonation'`,
          [world.b.id, world.b.owner.authId]
        )
      )
      expect(notes.length).toBeGreaterThan(0)
    } finally {
      await asRole(world.db, admin(), (tx) =>
        tx.query("select public.end_impersonation($1)", [sessionId])
      )
    }
  })
})

describe("impersonation cannot be forged", () => {
  it("gives an admin with no live session no org context and no customer read", async () => {
    const [ctx] = await asRole(world.db, admin(), (tx) =>
      tx.query<{ org: string | null }>("select app.current_org_id() as org")
    )
    expect(ctx.org).toBeNull()

    const owners = await asRole(world.db, admin(), (tx) =>
      tx.query("select id from public.owners where org_id = $1", [world.b.id])
    )
    expect(owners, "an admin with no session read customer rows").toHaveLength(0)
  })

  it("lets no client token write the impersonation table directly", async () => {
    // The only writer is public.start_impersonation(). A hand-rolled row is the
    // whole forgery this defends against, and it is refused at the grant.
    for (const actor of [admin(), orgAOwner(), noOrg()]) {
      const message = await expectDenied(
        world.db,
        actor,
        `insert into public.impersonation_sessions
           (admin_user_id, target_org_id, reason, expires_at)
         values ($1, $2, 'forged', now() + interval '1 hour')`,
        [world.platformAdmin.authId, world.b.id]
      )
      expect(message).toMatch(/permission denied|row-level security/i)
    }
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 4. A live impersonation: sees the target, still cannot write, and ends
// ═══════════════════════════════════════════════════════════════════════════

describe("acting under a live impersonation", () => {
  it("resolves the admin to the target org, opens READ, keeps WRITE shut, and ends", async () => {
    const sessionId = await asRole(world.db, admin(), (tx) =>
      tx
        .query<{ id: string }>("select public.start_impersonation($1, $2, $3) as id", [
          "reproducing a dashboard bug",
          world.b.id,
          world.b.owner.authId,
        ])
        .then((r) => r[0].id)
    )

    try {
      // Org context is now the target org, derived only from the live row.
      const [ctx] = await asRole(world.db, admin(), (tx) =>
        tx.query<{ org: string | null }>("select app.current_org_id() as org")
      )
      expect(ctx.org).toBe(world.b.id)

      // The admin can now SEE org B's account (the support-session chokepoint),
      // and only org B — never org A, which they hold no session for.
      const ownersB = await asRole(world.db, admin(), (tx) =>
        tx.query<{ org_id: string }>("select org_id from public.owners where org_id = $1", [
          world.b.id,
        ])
      )
      expect(ownersB.length).toBeGreaterThan(0)

      const ownersA = await asRole(world.db, admin(), (tx) =>
        tx.query("select id from public.owners where org_id = $1", [world.a.id])
      )
      expect(ownersA, "the session for org B leaked org A's customers").toHaveLength(0)

      // …but cannot WRITE the customer's data — §11's read-only-support boundary.
      await expectDenied(
        world.db,
        admin(),
        "insert into public.owners (org_id, name_en) values ($1, 'Injected')",
        [world.b.id]
      )
    } finally {
      await asRole(world.db, admin(), (tx) =>
        tx.query("select public.end_impersonation($1)", [sessionId])
      )
    }

    // Ended: the context and the read both close again.
    const [ctx] = await asRole(world.db, admin(), (tx) =>
      tx.query<{ org: string | null }>("select app.current_org_id() as org")
    )
    expect(ctx.org).toBeNull()
    const [session] = await svc((tx) =>
      tx.query<{ ended_at: string | null }>(
        "select ended_at from public.impersonation_sessions where id = $1",
        [sessionId]
      )
    )
    expect(session.ended_at).not.toBeNull()
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 5. Ordinary cross-org RLS is unchanged by any of this
// ═══════════════════════════════════════════════════════════════════════════

describe("the normal client boundary", () => {
  it("still refuses org A's owner org B's rows and vice-versa", async () => {
    const aReadsB = await asRole(world.db, orgAOwner(), (tx) =>
      tx.query("select id from public.owners where org_id = $1", [world.b.id])
    )
    expect(aReadsB).toHaveLength(0)

    const bReadsA = await asRole(world.db, orgBOwner(), (tx) =>
      tx.query("select id from public.owners where org_id = $1", [world.a.id])
    )
    expect(bReadsA).toHaveLength(0)

    // And a normal owner has no platform reach at all.
    const [isAdmin] = await asRole(world.db, orgAOwner(), (tx) =>
      tx.query<{ v: boolean }>("select app.is_platform_admin() as v")
    )
    expect(isAdmin.v).toBe(false)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 6. Organisation management (create / suspend / reactivate / product toggle)
// ═══════════════════════════════════════════════════════════════════════════

describe("organisation management", () => {
  it("suspends to read_only, which the customer app already enforces, and audits it", async () => {
    await asRole(world.db, admin(), (tx) =>
      tx.query("select public.admin_suspend_organization($1, $2)", [world.a.id, "payment failed"])
    )

    const [org] = await svc((tx) =>
      tx.query<{ subscription_status: string }>(
        "select subscription_status from public.organizations where id = $1",
        [world.a.id]
      )
    )
    expect(org.subscription_status).toBe("read_only")

    // The read-only integration the brief asks us to verify: setting the state
    // is all it takes — org A's owner can no longer write, with zero UI work.
    const blocked = await asRole(world.db, orgAOwner(), (tx) =>
      tx.query("update public.buildings set name_en = 'Renamed' where id = $1 returning id", [
        world.a.buildingId,
      ])
    )
    expect(blocked).toHaveLength(0)

    const audit = await svc((tx) =>
      tx.query(
        `select 1 from public.audit_log
          where org_id = $1 and action = 'platform_org_suspended'`,
        [world.a.id]
      )
    )
    expect(audit.length).toBeGreaterThan(0)

    // …and the office still READS its own records while suspended (§11).
    const stillReads = await asRole(world.db, orgAOwner(), (tx) =>
      tx.query("select id from public.buildings where org_id = $1", [world.a.id])
    )
    expect(stillReads.length).toBeGreaterThan(0)
  })

  it("reactivates back to active", async () => {
    await asRole(world.db, admin(), (tx) =>
      tx.query("select public.admin_reactivate_organization($1, $2)", [world.a.id, "payment cleared"])
    )
    const [org] = await svc((tx) =>
      tx.query<{ subscription_status: string }>(
        "select subscription_status from public.organizations where id = $1",
        [world.a.id]
      )
    )
    expect(org.subscription_status).toBe("active")

    const restored = await asRole(world.db, orgAOwner(), (tx) =>
      tx.query("update public.buildings set name_en = 'Alpha Estates Tower' where id = $1 returning id", [
        world.a.buildingId,
      ])
    )
    expect(restored).toHaveLength(1)
  })

  it("toggles a product on and off (§11 one-click switch) and audits it", async () => {
    await asRole(world.db, admin(), (tx) =>
      tx.query("select public.admin_set_product_status($1, 'property', 'read_only', $2)", [
        world.b.id,
        "billing hold",
      ])
    )
    const [disabled] = await svc((tx) =>
      tx.query<{ status: string; cancelled_at: string | null }>(
        "select status, cancelled_at from public.org_products where org_id = $1 and product = 'property'",
        [world.b.id]
      )
    )
    expect(disabled.status).toBe("read_only")

    await asRole(world.db, admin(), (tx) =>
      tx.query("select public.admin_set_product_status($1, 'property', 'active', $2)", [
        world.b.id,
        "resumed",
      ])
    )
    const [enabled] = await svc((tx) =>
      tx.query<{ status: string; activated_at: string | null }>(
        "select status, activated_at from public.org_products where org_id = $1 and product = 'property'",
        [world.b.id]
      )
    )
    expect(enabled.status).toBe("active")
    expect(enabled.activated_at).not.toBeNull()

    const audit = await svc((tx) =>
      tx.query(
        `select 1 from public.audit_log
          where org_id = $1 and action = 'platform_product_status_set'`,
        [world.b.id]
      )
    )
    expect(audit.length).toBeGreaterThan(0)
  })

  it("creates an organisation with its settings row and an audit trail", async () => {
    const orgId = await asRole(world.db, admin(), (tx) =>
      tx
        .query<{ id: string }>("select public.admin_create_organization($1, $2, $3) as id", [
          "Nizwa Estates",
          "نزوى العقارية",
          "nizwa-estates",
        ])
        .then((r) => r[0].id)
    )
    expect(orgId).toBeTruthy()

    const [org] = await svc((tx) =>
      tx.query<{ slug: string }>("select slug from public.organizations where id = $1", [orgId])
    )
    expect(org.slug).toBe("nizwa-estates")

    const settings = await svc((tx) =>
      tx.query("select 1 from public.org_settings where org_id = $1", [orgId])
    )
    expect(settings).toHaveLength(1)

    const audit = await svc((tx) =>
      tx.query(
        "select 1 from public.audit_log where org_id = $1 and action = 'platform_org_created'",
        [orgId]
      )
    )
    expect(audit.length).toBeGreaterThan(0)
  })
})
