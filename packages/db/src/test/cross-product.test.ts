import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { addSecondProduct, createWorld, type CrossProductActors, type World } from "./world"

/**
 * §4: "An accountant may manage property billing and have no access to the gym."
 *
 * Two rounds of auditing tested reads across ORGANISATIONS and found this whole
 * axis untouched, because the fixture had one product: with only 'property'
 * live, holding a role row and holding an org-wide credential are the same
 * thing. They are not. A ('daycare', 'manager') granted themselves
 * ('property', 'manager') off the org-wide ladder and walked out with every
 * tenant, cheque and expense in the office; a role row on a product the office
 * never bought ranked as a live credential on its own; and audit_log, which
 * carries a verbatim copy of every contract, cheque, payment and expense row,
 * was gated by that same org-wide ladder.
 *
 * Denials are asserted without RETURNING and then read back under service_role.
 * An insert that RLS ALLOWS still reports a policy violation when the new row
 * is not selectable by its author, so a test that reads the error message off a
 * RETURNING clause passes against a live hole.
 */

let world: World
let cast: CrossProductActors

beforeAll(async () => {
  world = await createWorld()
  cast = await addSecondProduct(world)
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const asUser = (actor: { authId: string; email: string }) => ({
  userId: actor.authId,
  email: actor.email,
})

const daycareManager = () => asUser(cast.daycareManager)
const ghostOwner = () => asUser(cast.ghostOwner)
const propertyManager = () => asUser(world.a.manager)
const propertyStaff = () => asUser(world.a.staff)
const orgOwner = () => asUser(world.a.owner)
const platformAdmin = () => ({
  userId: world.platformAdmin.authId,
  email: world.platformAdmin.email,
  claims: { app_metadata: { lucent_platform_admin: true } },
})

type RoleRow = { user_id: string; product: string; role: string }

/** The truth, read past every policy, after each denial. */
const rolesOn = (product: string) =>
  asRole(world.db, { role: "service_role" }, (tx) =>
    tx.query<RoleRow>(
      `select user_id, product, role
         from public.user_product_roles
        where org_id = $1 and product = $2
        order by role`,
      [world.a.id, product]
    )
  )

const rolesOf = (userId: string) =>
  asRole(world.db, { role: "service_role" }, (tx) =>
    tx.query<RoleRow>(
      "select user_id, product, role from public.user_product_roles where user_id = $1 order by product",
      [userId]
    )
  )

describe("a manager whose authority is on another product", () => {
  it("cannot mint itself any role at all on the product it does not work on", async () => {
    for (const role of ["staff", "manager", "owner"]) {
      await expectDenied(
        world.db,
        daycareManager(),
        `insert into public.user_product_roles (org_id, user_id, product, role)
         values ($1, $2, 'property', '${role}')`,
        [world.a.id, cast.daycareManager.authId]
      )
    }

    expect(await rolesOf(cast.daycareManager.authId)).toEqual([
      { user_id: cast.daycareManager.authId, product: "daycare", role: "manager" },
    ])
  })

  it("cannot hand the product to somebody else either", async () => {
    await expectDenied(
      world.db,
      daycareManager(),
      `insert into public.user_product_roles (org_id, user_id, product, role)
       values ($1, $2, 'property', 'staff')`,
      [world.a.id, cast.newcomer.authId]
    )

    expect(await rolesOf(cast.newcomer.authId)).toHaveLength(0)
    expect(await rolesOn("property")).toHaveLength(3)
  })

  it("cannot walk one of its own role rows across onto that product", async () => {
    // The USING clause sees the row as it is — daycare, which this manager runs
    // — and only the WITH CHECK sees where it was going.
    await expectDenied(
      world.db,
      daycareManager(),
      `update public.user_product_roles set product = 'property'
        where user_id = $1 and product = 'daycare'`,
      [cast.daycareManager.authId]
    )

    expect(await rolesOf(cast.daycareManager.authId)).toEqual([
      { user_id: cast.daycareManager.authId, product: "daycare", role: "manager" },
    ])
  })

  it("cannot promote, demote or otherwise touch that product's team", async () => {
    const updated = await asRole(world.db, daycareManager(), (tx) =>
      tx.query(
        `update public.user_product_roles set role = 'staff'
          where org_id = $1 and product = 'property' and user_id = $2 returning id`,
        [world.a.id, world.a.manager.authId]
      )
    )
    expect(updated).toHaveLength(0)

    const [row] = await rolesOf(world.a.manager.authId)
    expect(row.role).toBe("manager")
  })

  it("cannot delete that product's team, which is the lockout", async () => {
    const deleted = await asRole(world.db, daycareManager(), (tx) =>
      tx.query(
        "delete from public.user_product_roles where org_id = $1 and product = 'property' returning id",
        [world.a.id]
      )
    )
    expect(deleted).toHaveLength(0)

    const survivors = await rolesOn("property")
    expect(survivors.map((r) => r.role)).toEqual(["owner", "manager", "staff"])
  })

  it("reads none of that product's customer data", async () => {
    for (const table of ["tenants", "owners", "contracts", "payments", "cheques", "expenses"]) {
      const rows = await asRole(world.db, daycareManager(), (tx) =>
        tx.query(`select id from public.${table} where org_id = $1`, [world.a.id])
      )
      expect(rows, `${table} was readable across the product boundary`).toHaveLength(0)
    }
  })

  it("still builds the team on the product it does run", async () => {
    const granted = await asRole(world.db, daycareManager(), (tx) =>
      tx.query<{ id: string }>(
        `insert into public.user_product_roles (org_id, user_id, product, role)
         values ($1, $2, 'daycare', 'staff') returning id`,
        [world.a.id, cast.newcomer.authId]
      )
    )
    expect(granted).toHaveLength(1)

    const promoted = await asRole(world.db, daycareManager(), (tx) =>
      tx.query(
        `update public.user_product_roles set role = 'manager'
          where user_id = $1 and product = 'daycare' returning id`,
        [cast.daycareStaff.authId]
      )
    )
    expect(promoted).toHaveLength(1)
  })

  it("cannot mint an owner even on the product it does run", async () => {
    // Unchanged from the second round and re-asserted here because the new
    // helper rewrote all three policies: granting 'owner' hands over billing and
    // branding, which §2 keeps for the Owner alone.
    await expectDenied(
      world.db,
      daycareManager(),
      `insert into public.user_product_roles (org_id, user_id, product, role)
       values ($1, $2, 'daycare', 'owner')`,
      [world.a.id, cast.ghostOwner.authId]
    )

    expect(await rolesOf(cast.ghostOwner.authId)).toEqual([
      { user_id: cast.ghostOwner.authId, product: "gym", role: "owner" },
    ])
  })

  it("is still an org-wide manager, because the office does own the daycare", async () => {
    // §4 and §7: an org role on ANY product the office holds reaches the shared
    // settings surface. The fix narrows the PRODUCT ladder, not membership.
    //
    // The proxy used to be `select from public.invitations`, and R5-5 took that
    // away: an OFFICE invitation now names the product it is about and answers
    // whoever manages THAT product, or the org owner. org_settings is the right
    // proxy and always was — org_settings_member_select is app.has_org_role
    // ('staff'), the org-wide ladder itself, on the office's own numbering and
    // preferences, which §7 makes shared across every product it runs.
    const settings = await asRole(world.db, daycareManager(), (tx) =>
      tx.query("select org_id from public.org_settings where org_id = $1", [world.a.id])
    )
    expect(settings.length).toBeGreaterThan(0)
  })
})

describe("a role on a product the office does not have", () => {
  it("confers no org-wide credential", async () => {
    const invitations = await asRole(world.db, ghostOwner(), (tx) =>
      tx.query("select id from public.invitations where org_id = $1", [world.a.id])
    )
    expect(invitations).toHaveLength(0)

    const audit = await asRole(world.db, ghostOwner(), (tx) =>
      tx.query("select id from public.audit_log where org_id = $1", [world.a.id])
    )
    expect(audit).toHaveLength(0)

    const billing = await asRole(world.db, ghostOwner(), (tx) =>
      tx.query("select id from public.subscription_invoices where org_id = $1", [world.a.id])
    )
    expect(billing).toHaveLength(0)
  })

  it("cannot renumber every future receipt the office prints", async () => {
    const updated = await asRole(world.db, ghostOwner(), (tx) =>
      tx.query(
        "update public.org_settings set receipt_prefix = 'PWN-' where org_id = $1 returning org_id",
        [world.a.id]
      )
    )
    expect(updated).toHaveLength(0)

    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ receipt_prefix: string }>(
        "select receipt_prefix from public.org_settings where org_id = $1",
        [world.a.id]
      )
    )
    expect(row.receipt_prefix).toBe("ORGA-REC-")
  })

  it("cannot grant a role on that product or on any other", async () => {
    for (const product of ["gym", "property", "daycare"]) {
      await expectDenied(
        world.db,
        ghostOwner(),
        `insert into public.user_product_roles (org_id, user_id, product, role)
         values ($1, $2, '${product}', 'staff')`,
        [world.a.id, cast.newcomer.authId]
      )
    }

    const newcomerRoles = await rolesOf(cast.newcomer.authId)
    expect(newcomerRoles.map((r) => r.product)).toEqual(["daycare"])
  })

  it("sees only its own role row on the roster", async () => {
    const rows = await asRole(world.db, ghostOwner(), (tx) =>
      tx.query<RoleRow>(
        "select user_id, product, role from public.user_product_roles where org_id = $1",
        [world.a.id]
      )
    )
    expect(rows).toEqual([
      { user_id: cast.ghostOwner.authId, product: "gym", role: "owner" },
    ])
  })

  it("survives cancellation, which is existence and not status", async () => {
    // Deliberate, and asserted so a later "tightening" has to argue with it:
    // app.max_org_role() joins org_products on existence. §11 promises the
    // office reads and exports its own data past the end of the term, and the
    // read_only/cancelled lock lives in app.org_is_writable() instead.
    await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query("update public.org_products set status = 'cancelled' where org_id = $1 and product = 'daycare'", [
        world.a.id,
      ])
    )

    // Same proxy swap as above, and for the same reason: org_settings_member_select
    // is app.has_org_role('staff'), which is app.max_org_role(), which is the
    // function this test is actually about.
    const settings = await asRole(world.db, daycareManager(), (tx) =>
      tx.query("select org_id from public.org_settings where org_id = $1", [world.a.id])
    )
    expect(settings.length).toBeGreaterThan(0)

    await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query("update public.org_products set status = 'active' where org_id = $1 and product = 'daycare'", [
        world.a.id,
      ])
    )
  })
})

describe("the org owner's reach across products", () => {
  it("is refused to a manager who only runs one of them", async () => {
    await expectDenied(
      world.db,
      propertyManager(),
      `insert into public.user_product_roles (org_id, user_id, product, role)
       values ($1, $2, 'daycare', 'staff')`,
      [world.a.id, cast.ghostOwner.authId]
    )

    expect(await rolesOf(cast.ghostOwner.authId)).toHaveLength(1)
  })

  it("is the recovery path, so the person who pays keeps it", async () => {
    // §2 gives the Owner full access and delete rights and §7 puts shared
    // settings behind the org 'owner' role. Locking them out of a product they
    // bought would leave nobody able to restore access to it.
    const granted = await asRole(world.db, orgOwner(), (tx) =>
      tx.query<{ id: string }>(
        `insert into public.user_product_roles (org_id, user_id, product, role)
         values ($1, $2, 'daycare', 'staff') returning id`,
        [world.a.id, cast.ghostOwner.authId]
      )
    )
    expect(granted).toHaveLength(1)

    const deleted = await asRole(world.db, orgOwner(), (tx) =>
      tx.query(
        "delete from public.user_product_roles where id = $1 returning id",
        [granted[0].id]
      )
    )
    expect(deleted).toHaveLength(1)
    expect(await rolesOf(cast.ghostOwner.authId)).toHaveLength(1)
  })

  it("does not extend downwards to the product's own staff", async () => {
    await expectDenied(
      world.db,
      propertyStaff(),
      `insert into public.user_product_roles (org_id, user_id, product, role)
       values ($1, $2, 'property', 'staff')`,
      [world.a.id, cast.newcomer.authId]
    )

    expect(await rolesOf(cast.newcomer.authId)).toHaveLength(1)
  })
})

/**
 * An audit row is a verbatim copy of the row it witnessed: the triggers put the
 * whole of contracts, cheques, payments and expenses into before_json and
 * after_json, permanently. Reading that table through the ORG-WIDE ladder handed
 * every rent, deposit, cheque number, bank and expense vendor in the office to
 * anyone who ranked manager on any product — all of it denied to them on the
 * base tables, and expenses kept out of Staff entirely by §2.
 */
describe("the audit trail", () => {
  const PROPERTY_ENTITIES = ["contracts", "cheques", "payments", "expenses"] as const

  const auditCount = async (
    actor: { userId: string; email: string; claims?: Record<string, unknown> },
    entityType: string
  ) => {
    const rows = await asRole(world.db, actor, (tx) =>
      tx.query("select id from public.audit_log where org_id = $1 and entity_type = $2", [
        world.a.id,
        entityType,
      ])
    )
    return rows.length
  }

  it("is gated by the ladder of the table each row came from", async () => {
    for (const entity of PROPERTY_ENTITIES) {
      expect(await auditCount(propertyManager(), entity), `${entity} was hidden from its own manager`)
        .toBeGreaterThan(0)
      expect(await auditCount(daycareManager(), entity), `${entity} leaked across products`).toBe(0)
      expect(await auditCount(ghostOwner(), entity), `${entity} leaked to a dead product`).toBe(0)
      expect(await auditCount(propertyStaff(), entity), `${entity} leaked below manager`).toBe(0)
    }
  })

  it("hands the shared rows to whoever ranks manager anywhere the office trades", async () => {
    expect(await auditCount(daycareManager(), "organization")).toBeGreaterThan(0)
    expect(await auditCount(propertyManager(), "organization")).toBeGreaterThan(0)
    expect(await auditCount(propertyStaff(), "organization")).toBe(0)
    expect(await auditCount(ghostOwner(), "organization")).toBe(0)
  })

  it("keeps the gateway and Lucent's own billing at owner level", async () => {
    await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query(
        `insert into public.audit_log (org_id, action, entity_type, entity_id, after_json)
         values ($1, 'payment_gateway_connections.updated', 'payment_gateway_connections', $2,
                 '{"credentials_fingerprint": "fp-orga"}'::jsonb)`,
        [world.a.id, world.a.gatewayId]
      )
    )

    expect(await auditCount(orgOwner(), "payment_gateway_connections")).toBe(1)
    expect(await auditCount(propertyManager(), "payment_gateway_connections")).toBe(0)
    expect(await auditCount(daycareManager(), "payment_gateway_connections")).toBe(0)
  })

  it("shows an unregistered entity type to nobody holding a client token", async () => {
    // The map is closed on purpose: the next product must register its tables
    // here before their trail becomes readable, because defaulting to the shared
    // ladder is exactly the hole this closed.
    await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query(
        `insert into public.audit_log (org_id, action, entity_type, entity_id, after_json)
         values ($1, 'gym_sessions.created', 'gym_sessions', $2, '{"member": "unknown"}'::jsonb)`,
        [world.a.id, world.a.buildingId]
      )
    )

    for (const actor of [orgOwner(), propertyManager(), daycareManager(), propertyStaff()]) {
      expect(await auditCount(actor, "gym_sessions")).toBe(0)
    }

    // Lucent still sees it: the platform policy is a separate, logged boundary.
    expect(await auditCount(platformAdmin(), "gym_sessions")).toBe(1)
  })
})
