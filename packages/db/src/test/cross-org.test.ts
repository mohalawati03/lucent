import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { CUSTOMER_TABLES, OWNER_PORTAL_VIEWS, createWorld, type World } from "./world"

/**
 * Spec §4: "Org A cannot read Org B's rows." The loop below is deliberately
 * driven from the catalog rather than from a hand-kept list, so a table added
 * later — with or without a policy — fails this suite until it is covered.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const tableNames = async (predicate: "all" | "with_org_id") => {
  const sql =
    predicate === "all"
      ? `select c.relname as name
           from pg_class c
           join pg_namespace nsp on nsp.oid = c.relnamespace
          where nsp.nspname = 'public' and c.relkind = 'r'
          order by 1`
      : `select c.relname as name
           from pg_class c
           join pg_namespace nsp on nsp.oid = c.relnamespace
           join pg_attribute a on a.attrelid = c.oid
                              and a.attname = 'org_id'
                              and not a.attisdropped
          where nsp.nspname = 'public' and c.relkind = 'r'
          order by 1`

  const rows = await world.db.query<{ name: string }>(sql)
  return rows.rows.map((r) => r.name)
}

describe("the table list under test", () => {
  it("covers every customer table that exists in the database", async () => {
    expect(await tableNames("with_org_id")).toEqual([...CUSTOMER_TABLES].sort())
  })

  it("accounts for every table in the public schema", async () => {
    // organizations is the tenant itself and carries no org_id; leads is the
    // marketing form from 0001 and holds no customer data. platform_admins and
    // impersonation_sessions (0026) are Lucent's own level-1 surface — the two
    // tables that legitimately cross the org boundary (§4) — and carry no org_id
    // of their own, so they are named here rather than in CUSTOMER_TABLES: they
    // are not a customer's data and the cross-org read loop below does not apply
    // to them (they are exercised by platform-admin.test.ts instead).
    // mfa_recovery_codes (0029) is a per-USER store keyed to auth.users, not a
    // per-org one: it has no org_id, its rows belong to individual accounts
    // (staff, owners, admins) rather than to a tenant, and it is exercised by
    // two-factor.test.ts. So it belongs here beside the other non-org tables.
    // checkout_requests (0038, lifecycle columns 0041) is the marketing site's
    // checkout funnel: like leads, the row precedes every customer relationship
    // — no org_id (provisioned_org_id records what a request BECAME, not whose
    // data it is), anon insert-only, and its one read is Lucent's own
    // platform-admin queue, so the cross-org read loop below has no ladder to
    // exercise on it. Its admin gate is proven by execution in
    // audit-ladder.test.ts and founder-command-center.test.ts.
    // demo_sandboxes (0046) is Lucent's registry of visitors' throwaway demo
    // copies. Its key is sandbox_org_id, deliberately not org_id: the row is
    // Lucent's bookkeeping ABOUT a copy, not the copy's own data (the copy's
    // data lives in the ordinary customer tables, where the loop below proves
    // it isolated). Service-role writes, platform-admin reads; exercised by
    // demo-sandbox.test.ts.
    expect(await tableNames("all")).toEqual(
      [
        ...CUSTOMER_TABLES,
        "organizations",
        "leads",
        "checkout_requests",
        "platform_admins",
        "impersonation_sessions",
        "mfa_recovery_codes",
        "demo_sandboxes",
        // 0047: the referral programme, the settlement record and Lucent's own
        // notification centre. Lucent's rows about partners, visits, payouts,
        // fees and its own alerts — no org_id, no client grant on any of them,
        // every read and write through a definer function that decides who is
        // asking. Exercised by affiliate-program.test.ts.
        "affiliates",
        "affiliate_clicks",
        "affiliate_referrals",
        "affiliate_commissions",
        "affiliate_payouts",
        "affiliate_events",
        "admin_notifications",
        "subscription_settlements",
        // 0052: Lucent's sales pipeline — people who asked for a demo, before
        // they are anybody's office. No org_id, no client grant; every door is
        // a definer function. Exercised by prospects.test.ts.
        "prospects",
        // 0066: a person's workspace sign-ins (keyed to the person, read only
        // by Lucent's admin) and Lucent's own review notes ABOUT an office
        // (subject_org_id, the demo_sandboxes precedent). Exercised by
        // ramp-and-archive.test.ts.
        "sign_in_events",
        "account_flag_reviews",
        // 0067: the Oman buildings map — Lucent's own field survey. No org_id,
        // read only by Lucent's admin, every write a definer function.
        // Exercised by oman-map.test.ts.
        "map_buildings",
        "map_offices",
        "map_visits",
        "map_geocode_cache",
        // 0069: the founder's recorded drives on the same map.
        "map_tracks",
        "map_track_chunks",
        // 0070: the contacts on a surveyed building or office.
        "map_contacts",
      ].sort()
    )
  })

  it("has fixture rows for org A in every customer table", async () => {
    for (const table of CUSTOMER_TABLES) {
      const rows = await asRole(world.db, { role: "service_role" }, (tx) =>
        tx.query(`select org_id from public.${table} where org_id = $1 limit 1`, [world.a.id])
      )
      expect(rows, `${table} has no org A fixture row, so isolation cannot be proven`).toHaveLength(1)
    }
  })
})

describe("cross-org reads", () => {
  // The org owner outranks manager and staff on every policy in 0006, so a
  // reader who sees nothing here means no role in org B sees anything.
  const orgBOwner = () => ({ userId: world.b.owner.authId, email: world.b.owner.email })
  const orgAOwner = () => ({ userId: world.a.owner.authId, email: world.a.owner.email })

  it("org A's owner reads their own rows in every customer table", async () => {
    for (const table of CUSTOMER_TABLES) {
      const rows = await asRole(world.db, orgAOwner(), (tx) =>
        tx.query(`select org_id from public.${table} where org_id = $1 limit 5`, [world.a.id])
      )
      expect(rows.length, `${table} returned nothing to its own org`).toBeGreaterThan(0)
    }
  })

  it("org B's owner reads no org A row in any customer table", async () => {
    for (const table of CUSTOMER_TABLES) {
      const rows = await asRole(world.db, orgBOwner(), (tx) =>
        tx.query(`select org_id from public.${table} where org_id = $1 limit 5`, [world.a.id])
      )
      expect(rows, `${table} leaked org A rows to org B`).toHaveLength(0)
    }
  })

  it("org A's owner reads no org B row in any customer table", async () => {
    for (const table of CUSTOMER_TABLES) {
      const rows = await asRole(world.db, orgAOwner(), (tx) =>
        tx.query(`select org_id from public.${table} where org_id = $1 limit 5`, [world.b.id])
      )
      expect(rows, `${table} leaked org B rows to org A`).toHaveLength(0)
    }
  })

  it("reads no unfiltered row from another org either", async () => {
    // The same query without a WHERE clause, in case a policy is scoped by the
    // client's predicate rather than by the session.
    for (const table of CUSTOMER_TABLES) {
      const rows = await asRole(world.db, orgBOwner(), (tx) =>
        tx.query<{ org_id: string }>(`select org_id from public.${table}`)
      )
      const foreign = rows.filter((r) => r.org_id !== world.b.id)
      expect(foreign, `${table} returned rows from another org`).toHaveLength(0)
    }
  })

  it("does not expose another organisation's own row", async () => {
    const rows = await asRole(world.db, orgBOwner(), (tx) =>
      tx.query("select id from public.organizations where id = $1", [world.a.id])
    )
    expect(rows).toHaveLength(0)

    const own = await asRole(world.db, orgBOwner(), (tx) =>
      tx.query("select id from public.organizations")
    )
    expect(own).toHaveLength(1)
  })

  it("does not expose another org's landlord figures through the portal views", async () => {
    for (const view of OWNER_PORTAL_VIEWS) {
      const rows = await asRole(world.db, orgBOwner(), (tx) =>
        tx.query<{ org_id: string }>(`select org_id from public.${view}`)
      )
      const foreign = rows.filter((r) => r.org_id !== world.b.id)
      expect(foreign, `${view} leaked another org's figures`).toHaveLength(0)
    }
  })
})

describe("cross-org writes", () => {
  const orgBManager = () => ({ userId: world.b.manager.authId, email: world.b.manager.email })

  it("refuses a row stamped with another org's id", async () => {
    const message = await expectDenied(
      world.db,
      orgBManager(),
      `insert into public.units (org_id, building_id, unit_number, status)
       values ($1, $2, '999', 'vacant')`,
      [world.a.id, world.a.buildingId]
    )
    expect(message).toMatch(/row-level security/i)
  })

  it("refuses a row of its own that hangs off another org's building", async () => {
    // The foreign key alone would allow this, and the unit would then surface
    // in org A's landlord portal.
    const message = await expectDenied(
      world.db,
      orgBManager(),
      `insert into public.units (org_id, building_id, unit_number, status)
       values ($1, $2, '998', 'vacant')`,
      [world.b.id, world.a.buildingId]
    )
    expect(message).toMatch(/row-level security/i)
  })

  it("refuses a contract pointed at another org's tenant", async () => {
    await expectDenied(
      world.db,
      orgBManager(),
      `insert into public.contracts
         (org_id, unit_id, tenant_id, start_date, end_date, rent_baisa, status)
       values ($1, $2, $3, current_date, current_date + 365, 500000, 'active')`,
      [world.b.id, world.b.unitId, world.a.tenant.entityId]
    )
  })

  it("updates nothing when it aims at another org's row", async () => {
    const updated = await asRole(world.db, orgBManager(), (tx) =>
      tx.query("update public.tenants set phone = '+968 0000 0000' where id = $1 returning id", [
        world.a.tenant.entityId,
      ])
    )
    expect(updated).toHaveLength(0)

    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ phone: string }>("select phone from public.tenants where id = $1", [
        world.a.tenant.entityId,
      ])
    )
    expect(row.phone).toBe("+968 9900 0002")
  })
})

describe("platform admins", () => {
  // A platform admin has no public.users row in any org. Since 0026 the roster
  // is a table (public.platform_admins, seeded in world.ts) rather than a JWT
  // claim, so identity is the userId; the claim is left here as harmless legacy.
  const admin = () => ({
    userId: world.platformAdmin.authId,
    claims: { app_metadata: { lucent_platform_admin: true } },
  })

  it("reads customer data only after opening a logged support session", async () => {
    const before = await asRole(world.db, admin(), (tx) =>
      tx.query("select id from public.owners where org_id = $1", [world.a.id])
    )
    expect(before, "a platform admin read customer rows with no audit trail").toHaveLength(0)

    const after = await asRole(world.db, admin(), async (tx) => {
      await tx.query("select app.begin_support_session($1, $2)", [
        world.a.id,
        "customer raised a support ticket",
      ])
      return tx.query("select id from public.owners where org_id = $1", [world.a.id])
    })
    expect(after.length).toBeGreaterThan(0)
  })

  it("cannot write customer data even with a session open", async () => {
    await expectDenied(
      world.db,
      admin(),
      `insert into public.owners (org_id, name_en) values ($1, 'Injected')`,
      [world.a.id]
    )
  })
})

describe("anon", () => {
  it("reaches no customer table", async () => {
    for (const table of CUSTOMER_TABLES) {
      const message = await expectDenied(
        world.db,
        { role: "anon" },
        `select * from public.${table} limit 1`
      )
      expect(message, `${table} was readable by anon`).toMatch(/permission denied/i)
    }
  })

  it("reaches neither the organisations table nor the landlord portal views", async () => {
    await expectDenied(world.db, { role: "anon" }, "select * from public.organizations limit 1")
    for (const view of OWNER_PORTAL_VIEWS) {
      const message = await expectDenied(
        world.db,
        { role: "anon" },
        `select * from public.${view} limit 1`
      )
      expect(message, `${view} was readable by anon`).toMatch(/permission denied/i)
    }
  })

  it("cannot call the authorisation helpers", async () => {
    await expectDenied(world.db, { role: "anon" }, "select app.current_org_id()")
  })

  it("still inserts a marketing lead, which is the one thing it may do", async () => {
    await asRole(world.db, { role: "anon" }, (tx) =>
      tx.query(
        `insert into public.leads (name, email, locale, source_page)
         values ('Sami', 'sami@example.com', 'ar', '/ar/contact')`
      )
    )

    // Read back outside the PostgREST roles: 0001 grants leads to anon only,
    // and nothing since has handed service_role a read on it.
    const { rows } = await world.db.query<{ email: string }>("select email from public.leads")
    expect(rows.map((r) => r.email)).toContain("sami@example.com")
  })
})
