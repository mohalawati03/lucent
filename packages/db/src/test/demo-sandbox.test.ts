import { randomUUID, createHash } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * 0046 — the private demo.
 *
 * Org A plays the demo TEMPLATE here (is_demo, not a sandbox). What these
 * tests defend is the founder's three promises, one at a time:
 *
 *   1. A visitor's edits never reach the demo: the template refuses every
 *      client write (office AND portal), and the visitor only ever holds a
 *      session in their own copy.
 *   2. No visitor sees another's copy: a sandbox is an ordinary organisation,
 *      so the office ladder isolates it like any paying office.
 *   3. The copy is faithful: every table the office owns arrives with fresh
 *      ids, re-pointed references, the SAME contract and receipt numbers, the
 *      template's own audit trail and no invented one.
 *
 * Plus the plumbing that makes (1) and (2) hold: only the service role can
 * clone, only a sandbox can be deleted, Lucent's admin lists skip sandboxes,
 * and `demo` / `partners` are reserved addresses.
 */

let world: World
let sandboxId: string
let userMap: Record<string, string>
let sandboxOwner: string
let sandboxTenant: string
let sandboxLandlord: string

const svc = <T,>(run: Parameters<typeof asRole<T>>[2]) =>
  asRole(world.db, { role: "service_role" }, run)

const secretHash = (secret: string) => createHash("sha256").update(secret).digest("hex")

/** Mint auth users for a sandbox the way the app does, and return the map. */
const mintUsers = async (templateUserIds: string[]) => {
  const map: Record<string, string> = {}
  for (const templateId of templateUserIds) {
    const fresh = randomUUID()
    await world.db.query("insert into auth.users (id, email) values ($1, $2)", [
      fresh,
      `sbx-${fresh.slice(0, 8)}@demo.lucentsuite.test`,
    ])
    map[templateId] = fresh
  }
  return map
}

const clone = (org: string, users: Record<string, string>, opts?: { template?: string; slug?: string }) =>
  svc((tx) =>
    tx.query<{ result: { org_id: string; rows: number } }>(
      `select public.demo_clone_organization($1, $2, $3, $4::jsonb, $5::jsonb,
                now() + interval '3 hours', $6, 'iphash') as result`,
      [
        opts?.template ?? world.a.id,
        org,
        opts?.slug ?? `demo-${org.replace(/-/g, "").slice(0, 16)}`,
        JSON.stringify(users),
        JSON.stringify({ owner: users[world.a.owner.authId] }),
        secretHash(`secret-${org}`),
      ]
    )
  )

const countIn = async (table: string, org: string) => {
  const rows = await svc((tx) =>
    tx.query<{ c: string }>(`select count(*) as c from public.${table} where org_id = $1`, [org])
  )
  return n(rows[0].c)
}

beforeAll(async () => {
  world = await createWorld()

  // Org A becomes the demo template.
  await svc((tx) => tx.query("update public.organizations set is_demo = true where id = $1", [world.a.id]))

  const officeUsers = await svc((tx) =>
    tx.query<{ id: string }>("select id from public.users where org_id = $1", [world.a.id])
  )
  userMap = await mintUsers([
    ...officeUsers.map((u) => u.id),
    world.a.landlord.authId,
    world.a.tenant.authId,
  ])
  sandboxOwner = userMap[world.a.owner.authId]
  sandboxTenant = userMap[world.a.tenant.authId]
  sandboxLandlord = userMap[world.a.landlord.authId]

  sandboxId = randomUUID()
  await clone(sandboxId, userMap)
}, 180_000)

afterAll(async () => {
  await world.db.close()
})

describe("the clone is the service role's alone", () => {
  it("refuses a signed-in client, even the template's own owner", async () => {
    const message = await expectDenied(
      world.db,
      { userId: world.a.owner.authId },
      `select public.demo_clone_organization($1, $2, 'demo-0123456789abcdef', '{}'::jsonb, '{}'::jsonb,
              now() + interval '1 hour', $3)`,
      [world.a.id, randomUUID(), secretHash("x")]
    )
    expect(message).toMatch(/permission denied|not by a client/i)
  })

  it("refuses to copy an organisation that is not a demo template", async () => {
    const users = await mintUsers([world.b.owner.authId])
    await expect(clone(randomUUID(), users, { template: world.b.id })).rejects.toThrow(
      /not a demo template/
    )
  })

  it("refuses to copy a sandbox (copies are made of templates only)", async () => {
    const users = await mintUsers([world.a.owner.authId])
    await expect(clone(randomUUID(), users, { template: sandboxId })).rejects.toThrow(
      /not a demo template/
    )
  })

  it("refuses a slug outside the demo-<hex> shape", async () => {
    const users = await mintUsers([world.a.owner.authId])
    await expect(clone(randomUUID(), users, { slug: "al-manara-copy" })).rejects.toThrow(/demo-<hex>/)
  })

  it("keeps the row-copier and id-mapper out of every role's reach", async () => {
    for (const actor of [{ role: "service_role" as const }, { userId: world.a.owner.authId }]) {
      const message = await expectDenied(
        world.db,
        actor,
        "select app.demo_clone_rows('tenants', 'org_id', $1, '{}'::jsonb, null)",
        [world.a.id]
      )
      expect(message).toMatch(/permission denied/i)
    }
  })
})

describe("the copy is faithful", () => {
  const copied = [
    "org_settings", "org_products", "owners", "tenants", "buildings", "building_owners",
    "units", "contracts", "cheques", "rent_charges", "payments", "payment_allocations",
    "payment_submissions", "expenses", "utility_bills", "maintenance_requests",
    "unit_sale_listings", "unit_sale_offers", "unit_sale_installments", "documents",
    "invitations", "share_links", "unit_count_snapshots", "subscription_invoices",
    "subscription_invoice_lines", "dashboard_org_metrics", "dashboard_metric_daily",
    // 0063: the unit holdings, the sales side and the developers
    "unit_owners", "unit_availability_log", "unit_photos", "sale_commissions",
    "buyers", "buyer_activities", "developers", "developer_buildings",
  ]

  it("copies every row the office owns", async () => {
    for (const table of copied) {
      expect(await countIn(table, sandboxId), `${table} count`).toBe(await countIn(table, world.a.id))
    }
  })

  it("copies the users it was given, and their roles", async () => {
    expect(await countIn("users", sandboxId)).toBe(await countIn("users", world.a.id))
    expect(await countIn("user_product_roles", sandboxId)).toBe(
      await countIn("user_product_roles", world.a.id)
    )
  })

  it("gives every copied row a fresh id", async () => {
    const shared = await svc((tx) =>
      tx.query<{ c: string }>(
        `select count(*) as c from public.contracts s
          join public.contracts t on t.id = s.id
         where s.org_id = $1 and t.org_id = $2`,
        [sandboxId, world.a.id]
      )
    )
    expect(n(shared[0].c)).toBe(0)
  })

  it("keeps every contract, receipt and sale number exactly as the template had it", async () => {
    for (const [table, column] of [
      ["contracts", "contract_number"],
      ["payments", "receipt_number"],
      ["unit_sale_listings", "sale_number"],
    ] as const) {
      const [template, copy] = await Promise.all([world.a.id, sandboxId].map((org) =>
        svc((tx) =>
          tx.query<{ v: string }>(`select ${column} as v from public.${table} where org_id = $1 order by 1`, [org])
        )
      ))
      expect(copy.map((r) => r.v), `${table}.${column}`).toEqual(template.map((r) => r.v))
    }
  })

  it("does not advance the office's numbering counters", async () => {
    const [template, copy] = await Promise.all([world.a.id, sandboxId].map((org) =>
      svc((tx) =>
        tx.query(
          "select receipt_next_number, contract_next_number, sale_next_number from public.org_settings where org_id = $1",
          [org]
        )
      )
    ))
    expect(copy[0]).toEqual(template[0])
  })

  it("carries the template's own audit trail and writes none of its own", async () => {
    expect(await countIn("audit_log", sandboxId)).toBe(await countIn("audit_log", world.a.id))
  })

  it("re-points references at the copy's own rows", async () => {
    const orphans = await svc((tx) =>
      tx.query<{ c: string }>(
        `select count(*) as c from public.contracts c
          where c.org_id = $1
            and (not exists (select 1 from public.units u where u.id = c.unit_id and u.org_id = $1)
              or not exists (select 1 from public.tenants t where t.id = c.tenant_id and t.org_id = $1))`,
        [sandboxId]
      )
    )
    expect(n(orphans[0].c)).toBe(0)

    const payments = await svc((tx) =>
      tx.query<{ c: string }>(
        `select count(*) as c from public.payments p
          where p.org_id = $1
            and not exists (select 1 from public.contracts c where c.id = p.contract_id and c.org_id = $1)`,
        [sandboxId]
      )
    )
    expect(n(payments[0].c)).toBe(0)
  })

  it("keeps the derived counters and balances the template carries", async () => {
    const [template, copy] = await Promise.all([world.a.id, sandboxId].map((org) =>
      svc((tx) =>
        tx.query(
          `select sum(total_units) as total, sum(vacant_units) as vacant,
                  (select sum(balance_baisa) from public.contracts where org_id = $1) as balance
             from public.buildings where org_id = $1`,
          [org]
        )
      )
    ))
    expect(copy[0]).toEqual(template[0])
  })

  it("mints fresh invitation and share-link tokens, never the template's", async () => {
    for (const table of ["invitations", "share_links"]) {
      const shared = await svc((tx) =>
        tx.query<{ c: string }>(
          `select count(*) as c from public.${table} s
            join public.${table} t on t.token_hash = s.token_hash
           where s.org_id = $1 and t.org_id = $2`,
          [sandboxId, world.a.id]
        )
      )
      expect(n(shared[0].c), table).toBe(0)
    }
  })

  it("suffixes the copy's Lucent invoice numbers, which are unique across all offices", async () => {
    const rows = await svc((tx) =>
      tx.query<{ invoice_number: string }>(
        "select invoice_number from public.subscription_invoices where org_id = $1",
        [sandboxId]
      )
    )
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) expect(row.invoice_number).toMatch(/-D[0-9A-F]{6}$/)
  })

  it("links the persona portals to the copy and clears every other portal login", async () => {
    const tenants = await svc((tx) =>
      tx.query<{ portal_user_id: string | null }>(
        "select portal_user_id from public.tenants where org_id = $1 and portal_user_id is not null",
        [sandboxId]
      )
    )
    expect(tenants.map((t) => t.portal_user_id)).toEqual([sandboxTenant])

    const owners = await svc((tx) =>
      tx.query<{ portal_user_id: string | null }>(
        "select portal_user_id from public.owners where org_id = $1 and portal_user_id is not null",
        [sandboxId]
      )
    )
    expect(owners.map((o) => o.portal_user_id)).toEqual([sandboxLandlord])
  })

  it("copies the developers and what each may see, but never a developer's login (0063)", async () => {
    expect(await countIn("developer_members", world.a.id)).toBeGreaterThan(0)
    expect(await countIn("developer_members", sandboxId)).toBe(0)
    expect(await countIn("developer_buildings", sandboxId)).toBe(await countIn("developer_buildings", world.a.id))
  })

  it("registers the sandbox with its auth users, personas and hashed secret", async () => {
    const rows = await svc((tx) =>
      tx.query<{ template_org_id: string; auth_user_ids: string[]; personas: Record<string, string>; entry_secret_hash: string }>(
        "select template_org_id, auth_user_ids, personas, entry_secret_hash from public.demo_sandboxes where sandbox_org_id = $1",
        [sandboxId]
      )
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].template_org_id).toBe(world.a.id)
    expect([...rows[0].auth_user_ids].sort()).toEqual(Object.values(userMap).sort())
    expect(rows[0].personas.owner).toBe(sandboxOwner)
    expect(rows[0].entry_secret_hash).toBe(secretHash(`secret-${sandboxId}`))
  })

  it("marks the copy a sandbox with a demo-<hex> address and no custom domain", async () => {
    const rows = await svc((tx) =>
      tx.query<{ slug: string; custom_domain: string | null; is_demo: boolean; demo_sandbox: boolean }>(
        "select slug, custom_domain, is_demo, demo_sandbox from public.organizations where id = $1",
        [sandboxId]
      )
    )
    expect(rows[0]).toMatchObject({ custom_domain: null, is_demo: true, demo_sandbox: true })
    expect(rows[0].slug).toMatch(/^demo-[0-9a-f]{16}$/)
  })
})

describe("the visitor's copy is theirs to change", () => {
  it("lets the sandbox owner read their copy and nothing of the template", async () => {
    const own = await asRole(world.db, { userId: sandboxOwner }, (tx) =>
      tx.query("select id from public.tenants where org_id = $1", [sandboxId])
    )
    expect(own.length).toBeGreaterThan(0)

    const template = await asRole(world.db, { userId: sandboxOwner }, (tx) =>
      tx.query("select id from public.tenants where org_id = $1", [world.a.id])
    )
    expect(template).toHaveLength(0)
  })

  it("lets the sandbox owner edit their copy", async () => {
    const updated = await asRole(world.db, { userId: sandboxOwner }, (tx) =>
      tx.query<{ c: string }>(
        `with u as (update public.tenants set notes = 'edited in the demo' where org_id = $1 returning 1)
         select count(*) as c from u`,
        [sandboxId]
      )
    )
    expect(n(updated[0].c)).toBeGreaterThan(0)
  })

  it("lets the sandbox owner repaint their copy's brand", async () => {
    const updated = await asRole(world.db, { userId: sandboxOwner }, (tx) =>
      tx.query<{ c: string }>(
        `with u as (update public.organizations set primary_color = '#123456' where id = $1 returning 1)
         select count(*) as c from u`,
        [sandboxId]
      )
    )
    expect(n(updated[0].c)).toBe(1)
  })

  it("never lets the visitor clear the sandbox flag", async () => {
    const message = await expectDenied(
      world.db,
      { userId: sandboxOwner },
      "update public.organizations set demo_sandbox = false where id = $1",
      [sandboxId]
    )
    expect(message).toMatch(/permission denied|set by Lucent/i)
  })

  it("lets the sandbox tenant raise a maintenance request in their copy", async () => {
    const unit = await svc((tx) =>
      tx.query<{ unit_id: string; tenant_id: string }>(
        `select c.unit_id, c.tenant_id from public.contracts c
           join public.tenants t on t.id = c.tenant_id
          where c.org_id = $1 and t.portal_user_id = $2 limit 1`,
        [sandboxId, sandboxTenant]
      )
    )
    const created = await asRole(world.db, { userId: sandboxTenant }, (tx) =>
      tx.query(
        `insert into public.maintenance_requests (org_id, unit_id, tenant_id, title, status)
         values ($1, $2, $3, 'Tap drips', 'open') returning id`,
        [sandboxId, unit[0].unit_id, unit[0].tenant_id]
      )
    )
    expect(created).toHaveLength(1)
  })
})

describe("the template is frozen", () => {
  it("refuses the template owner's edits", async () => {
    const updated = await asRole(world.db, { userId: world.a.owner.authId }, (tx) =>
      tx.query<{ c: string }>(
        `with u as (update public.tenants set notes = 'defaced' where org_id = $1 returning 1)
         select count(*) as c from u`,
        [world.a.id]
      )
    )
    expect(n(updated[0].c)).toBe(0)
  })

  it("refuses a template tenant's portal write", async () => {
    await expectDenied(
      world.db,
      { userId: world.tenantTwo.authId },
      `insert into public.maintenance_requests (org_id, unit_id, tenant_id, title, status)
       values ($1, $2, $3, 'Lift is stuck', 'open')`,
      [world.a.id, world.unitTwoId, world.tenantTwo.entityId]
    )
  })

  it("leaves every real office writable", async () => {
    const updated = await asRole(world.db, { userId: world.b.owner.authId }, (tx) =>
      tx.query<{ c: string }>(
        `with u as (update public.tenants set notes = 'ordinary work' where org_id = $1 returning 1)
         select count(*) as c from u`,
        [world.b.id]
      )
    )
    expect(n(updated[0].c)).toBeGreaterThan(0)
  })

  it("still lets Lucent's service role refresh the template", async () => {
    const updated = await svc((tx) =>
      tx.query<{ c: string }>(
        `with u as (update public.tenants set notes = 'seed refresh' where org_id = $1 returning 1)
         select count(*) as c from u`,
        [world.a.id]
      )
    )
    expect(n(updated[0].c)).toBeGreaterThan(0)
  })
})

describe("visitors cannot see each other", () => {
  it("isolates one sandbox from another", async () => {
    const otherMap = await mintUsers([world.a.owner.authId])
    const otherId = randomUUID()
    await clone(otherId, otherMap)

    const crossRead = await asRole(world.db, { userId: otherMap[world.a.owner.authId] }, (tx) =>
      tx.query("select id from public.tenants where org_id = $1", [sandboxId])
    )
    expect(crossRead).toHaveLength(0)

    const crossWrite = await asRole(world.db, { userId: otherMap[world.a.owner.authId] }, (tx) =>
      tx.query<{ c: string }>(
        `with u as (update public.tenants set notes = 'not mine' where org_id = $1 returning 1)
         select count(*) as c from u`,
        [sandboxId]
      )
    )
    expect(n(crossWrite[0].c)).toBe(0)
  })
})

describe("Lucent's admin lists skip sandboxes", () => {
  const admin = () => ({ userId: world.platformAdmin.authId })

  it("drops sandboxes from org_billing and the owner directory for the admin", async () => {
    const billing = await asRole(world.db, admin(), (tx) =>
      tx.query("select id from public.org_billing where id = $1", [sandboxId])
    )
    expect(billing).toHaveLength(0)

    const directory = await asRole(world.db, admin(), (tx) =>
      tx.query("select org_id from public.admin_owner_directory where org_id = $1", [sandboxId])
    )
    expect(directory).toHaveLength(0)

    const template = await asRole(world.db, admin(), (tx) =>
      tx.query("select id from public.org_billing where id = $1", [world.a.id])
    )
    expect(template).toHaveLength(1)
  })

  it("still shows the visitor their own copy's plan", async () => {
    const own = await asRole(world.db, { userId: sandboxOwner }, (tx) =>
      tx.query("select id from public.org_billing where id = $1", [sandboxId])
    )
    expect(own).toHaveLength(1)
  })
})

describe("the reaper", () => {
  it("lists a sandbox only once it has expired or said goodbye ten minutes ago", async () => {
    const listed = async () =>
      (await svc((tx) => tx.query<{ sandbox_org_id: string }>("select * from public.demo_expired_sandboxes(200)")))
        .map((r) => r.sandbox_org_id)

    expect(await listed()).not.toContain(sandboxId)

    await svc((tx) => tx.query("select public.demo_touch_sandbox($1, 'closing')", [sandboxId]))
    expect(await listed()).not.toContain(sandboxId)

    await svc((tx) =>
      tx.query("update public.demo_sandboxes set closing_at = now() - interval '11 minutes' where sandbox_org_id = $1", [sandboxId])
    )
    expect(await listed()).toContain(sandboxId)

    await svc((tx) => tx.query("select public.demo_touch_sandbox($1, 'alive')", [sandboxId]))
    expect(await listed()).not.toContain(sandboxId)
  })

  it("refuses to delete anything that is not a sandbox", async () => {
    for (const org of [world.a.id, world.b.id]) {
      const rows = await svc((tx) => tx.query<{ deleted: boolean }>("select public.demo_delete_sandbox($1) as deleted", [org]))
      expect(rows[0].deleted).toBe(false)
      expect(await countIn("tenants", org)).toBeGreaterThan(0)
    }
  })

  it("keeps the reaper's doors shut to clients", async () => {
    for (const sql of [
      "select public.demo_delete_sandbox($1)",
      "select public.demo_touch_sandbox($1, 'alive')",
    ]) {
      const message = await expectDenied(world.db, { userId: sandboxOwner }, sql, [sandboxId])
      expect(message).toMatch(/permission denied/i)
    }
  })

  it("deletes a sandbox and everything it owns", async () => {
    const doomed = randomUUID()
    const map = await mintUsers([world.a.owner.authId])
    await clone(doomed, map)
    expect(await countIn("payments", doomed)).toBeGreaterThan(0)

    const rows = await svc((tx) => tx.query<{ deleted: boolean }>("select public.demo_delete_sandbox($1) as deleted", [doomed]))
    expect(rows[0].deleted).toBe(true)
    for (const table of ["payments", "tenants", "audit_log", "users"]) {
      expect(await countIn(table, doomed), table).toBe(0)
    }
    const registry = await svc((tx) =>
      tx.query("select 1 from public.demo_sandboxes where sandbox_org_id = $1", [doomed])
    )
    expect(registry).toHaveLength(0)
  })
})

describe("reserved addresses", () => {
  it("keeps demo and partners from ever becoming an office's address", async () => {
    for (const slug of ["demo", "partners"]) {
      const rows = await asRole(world.db, { role: "anon" }, (tx) =>
        tx.query<{ r: { available: boolean; reason: string } }>("select public.subdomain_is_available($1) as r", [slug])
      )
      expect(rows[0].r).toEqual({ available: false, reason: "reserved" })
    }
  })
})
