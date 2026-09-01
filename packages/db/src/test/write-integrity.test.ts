import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * The suites that came before this one all ask the same question: can this
 * actor READ a row that is not theirs. These ask the other one. A write policy
 * that checks each foreign key against the caller instead of against the row
 * lets a caller assemble a row out of parts of two tenancies, and a parent
 * check that ignores deleted_at lets a child attach to a row the office has
 * already removed.
 *
 * §10 (tenant portal: raise a maintenance request, nothing else), §14 rule 9
 * (invitations), §7 (soft delete is the only delete this schema has), §2 (staff
 * do data entry, not disclosure decisions).
 */

let world: World

/** Org B tenant row belonging to org A's tenant: one person, two offices. */
let dualTenantId: string

beforeAll(async () => {
  world = await createWorld()

  const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
    tx.query<{ id: string }>(
      `insert into public.tenants
         (org_id, name_en, name_ar, phone, civil_id, portal_user_id)
       values ($1, 'Yusuf Al Amri', 'يوسف العامري', '+968 9900 0002', 'CI-orgb-T9', $2)
       returning id`,
      [world.b.id, world.a.tenant.authId]
    )
  )
  dualTenantId = row.id
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const staff = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const manager = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const dualTenant = () => ({ userId: world.a.tenant.authId, email: world.a.tenant.email })
const readOnlyTenant = () => ({
  userId: world.readOnly.tenant.authId,
  email: world.readOnly.tenant.email,
})
const landlord = () => ({ userId: world.a.landlord.authId, email: world.a.landlord.email })

const softDelete = async (table: string, rowId: string) => {
  const rows = await asRole(world.db, manager(), (tx) =>
    tx.query(
      `update public.${table} set deleted_at = now(), deleted_by = $2 where id = $1 returning id`,
      [rowId, world.a.manager.authId]
    )
  )
  expect(rows, `a manager could not soft-delete from ${table}`).toHaveLength(1)
}

const restore = async (table: string, rowId: string) => {
  const rows = await asRole(world.db, manager(), (tx) =>
    tx.query(
      `update public.${table} set deleted_at = null, deleted_by = null where id = $1 returning id`,
      [rowId]
    )
  )
  expect(rows, `a manager could not restore into ${table}`).toHaveLength(1)
}

describe("a tenant who rents from two offices", () => {
  it("holds a portal identity in both, so the pieces are all genuinely theirs", async () => {
    const orgs = await asRole(world.db, dualTenant(), (tx) =>
      tx.query<{ org_id: string }>("select * from app.portal_org_ids() as t(org_id)")
    )
    expect(orgs.map((o) => o.org_id).sort()).toEqual([world.a.id, world.b.id].sort())
  })

  it("cannot file a request into org B pointing at org A's unit", async () => {
    await expectDenied(
      world.db,
      dualTenant(),
      `insert into public.maintenance_requests (org_id, unit_id, tenant_id, title)
       values ($1, $2, $3, 'Smuggled into the wrong office')`,
      [world.b.id, world.a.unitId, world.a.tenant.entityId]
    )
  })

  it("cannot mix org B's tenant row with org A's unit in either direction", async () => {
    await expectDenied(
      world.db,
      dualTenant(),
      `insert into public.maintenance_requests (org_id, unit_id, tenant_id, title)
       values ($1, $2, $3, 'B tenant, A unit')`,
      [world.b.id, world.a.unitId, dualTenantId]
    )

    await expectDenied(
      world.db,
      dualTenant(),
      `insert into public.maintenance_requests (org_id, unit_id, tenant_id, title)
       values ($1, $2, $3, 'B tenant, A org')`,
      [world.a.id, world.a.unitId, dualTenantId]
    )
  })

  it("still raises the one request §10 grants them", async () => {
    const rows = await asRole(world.db, dualTenant(), (tx) =>
      tx.query<{ id: string }>(
        `insert into public.maintenance_requests (org_id, unit_id, tenant_id, title)
         values ($1, $2, $3, 'Bathroom extractor fan noisy') returning id`,
        [world.a.id, world.a.unitId, world.a.tenant.entityId]
      )
    )
    expect(rows).toHaveLength(1)
  })
})

describe("a tenant of a read_only organisation", () => {
  it("cannot raise a request at all", async () => {
    await expectDenied(
      world.db,
      readOnlyTenant(),
      `insert into public.maintenance_requests (org_id, unit_id, tenant_id, title)
       values ($1, $2, $3, 'Blocked by the subscription lock')`,
      [world.readOnly.id, world.readOnly.unitId, world.readOnly.tenant.entityId]
    )
  })

  it("still reads its own tenancy, because §11 never locks a customer out", async () => {
    const rows = await asRole(world.db, readOnlyTenant(), (tx) =>
      tx.query("select id from public.contracts where id = $1", [world.readOnly.contractId])
    )
    expect(rows).toHaveLength(1)
  })
})

describe("an invitation", () => {
  /**
   * These two used to be direct INSERTs naming token_hash, and they would still
   * "pass" written that way — on `permission denied for table invitations`,
   * because R5-1a took token_hash off the client grant and Postgres checks
   * grants before policies. That is a denial for a reason that has nothing to do
   * with what these tests are about. app.invitation_link_valid() is still the
   * only thing standing between a manager and another office's landlord, so both
   * go through the one door that reaches it.
   */
  const invitationCount = async (email: string) => {
    const rows = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query("select id from public.invitations where email = $1", [email])
    )
    return rows.length
  }

  it("cannot point a portal role at another office's client", async () => {
    const owner = await expectDenied(
      world.db,
      manager(),
      "select public.create_invitation('owner_portal', 'attacker@orga.test', null, $1)",
      [world.b.landlord.entityId]
    )
    expect(owner).toMatch(/does not point at a record you may reach/i)

    const tenant = await expectDenied(
      world.db,
      manager(),
      "select public.create_invitation('tenant_portal', 'attacker@orga.test', null, $1)",
      [world.b.tenant.entityId]
    )
    expect(tenant).toMatch(/does not point at a record you may reach/i)

    expect(await invitationCount("attacker@orga.test")).toBe(0)
  })

  it("cannot smuggle a linked entity onto an office role, or omit one from a portal role", async () => {
    const smuggled = await expectDenied(
      world.db,
      manager(),
      "select public.create_invitation('staff', 'smuggler@orga.test', 'property', $1)",
      [world.a.landlord.entityId]
    )
    expect(smuggled).toMatch(/does not point at a record you may reach/i)

    const dangling = await expectDenied(
      world.db,
      manager(),
      "select public.create_invitation('owner_portal', 'nobody@orga.test', null, null)"
    )
    expect(dangling).toMatch(/does not point at a record you may reach/i)

    expect(await invitationCount("smuggler@orga.test")).toBe(0)
    expect(await invitationCount("nobody@orga.test")).toBe(0)
  })

  it("cannot be repointed across the boundary after it is issued", async () => {
    // The USING clause admits this row — a property manager reaches a property
    // office invitation — so the WITH CHECK is what refuses, and it raises. The
    // state is read back under service_role anyway: if a later change ever moves
    // the refusal into the USING clause, the UPDATE stops raising and starts
    // matching nothing, and only this second assertion would still be true.
    await expectDenied(
      world.db,
      manager(),
      `update public.invitations set role = 'owner_portal', linked_entity_id = $2 where id = $1`,
      [world.a.invitationId, world.b.landlord.entityId]
    )

    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ role: string; linked_entity_id: string | null }>(
        "select role, linked_entity_id from public.invitations where id = $1",
        [world.a.invitationId]
      )
    )
    expect(row.role).toBe("staff")
    expect(row.linked_entity_id).toBeNull()
  })

  it("is still issued normally to the office's own landlord", async () => {
    // R5-1a: minting goes through public.create_invitation() now. The control on
    // every denial above is that this one statement still works, and it returns
    // the raw token exactly once — the only moment it exists in readable form.
    const rows = await asRole(world.db, manager(), (tx) =>
      tx.query<{ invitation_id: string; token: string }>(
        "select invitation_id, token from public.create_invitation('owner_portal', 'khalid@orga.test', null, $1)",
        [world.a.landlord.entityId]
      )
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].token).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe("a soft-deleted parent", () => {
  it("cannot take a new child", async () => {
    const [building] = await asRole(world.db, manager(), (tx) =>
      tx.query<{ id: string }>(
        `insert into public.buildings (org_id, name_en, name_ar, address_en, area, governorate)
         values ($1, 'Ghost Tower', 'برج الشبح', 'Way 9000, Ghala', 'Ghala', 'Muscat')
         returning id`,
        [world.a.id]
      )
    )
    // The control: the same statement against the same building, alive.
    const alive = await asRole(world.db, manager(), (tx) =>
      tx.query<{ id: string }>(
        `insert into public.units (org_id, building_id, unit_number, type, status)
         values ($1, $2, '998', 'apartment', 'vacant') returning id`,
        [world.a.id, building.id]
      )
    )
    expect(alive).toHaveLength(1)

    await softDelete("buildings", building.id)

    await expectDenied(
      world.db,
      manager(),
      `insert into public.units (org_id, building_id, unit_number, type, status)
       values ($1, $2, '999', 'apartment', 'vacant')`,
      [world.a.id, building.id]
    )
  })

  it("cannot take a new child two levels down either", async () => {
    const utilityBill = `insert into public.utility_bills
        (org_id, unit_id, type, period_start, period_end, amount_baisa, status)
      values ($1, $2, 'water', current_date - 10, current_date, 5000, 'unpaid')`
    const request = `insert into public.maintenance_requests (org_id, unit_id, title)
      values ($1, $2, 'Attached to a removed unit')`

    for (const sql of [utilityBill, request]) {
      const alive = await asRole(world.db, manager(), (tx) =>
        tx.query<{ id: string }>(`${sql} returning id`, [world.a.id, world.soleUnitId])
      )
      expect(alive).toHaveLength(1)
    }

    await softDelete("units", world.soleUnitId)
    try {
      await expectDenied(world.db, manager(), utilityBill, [world.a.id, world.soleUnitId])
      await expectDenied(world.db, manager(), request, [world.a.id, world.soleUnitId])
    } finally {
      await restore("units", world.soleUnitId)
    }
  })
})

describe("document visibility", () => {
  const shareWith = async (
    entityType: string,
    entityId: string,
    column: "visible_to_owner" | "visible_to_tenant",
    fileName: string
  ) => {
    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ id: string }>(
        `insert into public.documents
           (org_id, entity_type, entity_id, file_url, file_name, category, ${column}, uploaded_by)
         values ($1, $2, $3, $4, $5, 'other', true, $6) returning id`,
        [
          world.a.id,
          entityType,
          entityId,
          `https://files.test/orga/${fileName}`,
          fileName,
          world.a.staff.authId,
        ]
      )
    )
    return row.id
  }

  const visibleTo = async (
    actor: { userId?: string; email?: string },
    documentId: string
  ) =>
    (
      await asRole(world.db, actor, (tx) =>
        tx.query("select id from public.documents where id = $1", [documentId])
      )
    ).length

  it("is a manager decision, not data entry", async () => {
    const insert = await expectDenied(
      world.db,
      staff(),
      `insert into public.documents
         (org_id, entity_type, entity_id, file_url, file_name, category, visible_to_tenant, uploaded_by)
       values ($1, 'contract', $2, 'https://files.test/orga/leak.pdf', 'leak.pdf', 'other', true, $3)`,
      [world.a.id, world.a.contractId, world.a.staff.authId]
    )
    expect(insert).toMatch(/manager decision/i)

    const owner = await expectDenied(
      world.db,
      staff(),
      `insert into public.documents
         (org_id, entity_type, entity_id, file_url, file_name, category, visible_to_owner, uploaded_by)
       values ($1, 'contract', $2, 'https://files.test/orga/leak2.pdf', 'leak2.pdf', 'other', true, $3)`,
      [world.a.id, world.a.contractId, world.a.staff.authId]
    )
    expect(owner).toMatch(/manager decision/i)

    // Uploading the file is still staff work; ticking the box is not.
    const [uploaded] = await asRole(world.db, staff(), (tx) =>
      tx.query<{ id: string }>(
        `insert into public.documents
           (org_id, entity_type, entity_id, file_url, file_name, category, uploaded_by)
         values ($1, 'contract', $2, 'https://files.test/orga/scan.pdf', 'scan.pdf', 'other', $3)
         returning id`,
        [world.a.id, world.a.contractId, world.a.staff.authId]
      )
    )

    const flipped = await expectDenied(
      world.db,
      staff(),
      "update public.documents set visible_to_tenant = true where id = $1",
      [uploaded.id]
    )
    expect(flipped).toMatch(/manager decision/i)

    const allowed = await asRole(world.db, manager(), (tx) =>
      tx.query("update public.documents set visible_to_tenant = true where id = $1 returning id", [
        uploaded.id,
      ])
    )
    expect(allowed).toHaveLength(1)
  })

  it("does not survive the soft delete of the row it hangs off", async () => {
    const documentId = await shareWith(
      "maintenance",
      world.a.maintenanceId,
      "visible_to_tenant",
      "ac-report.pdf"
    )
    const tenant = { userId: world.a.tenant.authId, email: world.a.tenant.email }
    expect(await visibleTo(tenant, documentId)).toBe(1)

    await softDelete("maintenance_requests", world.a.maintenanceId)
    expect(await visibleTo(tenant, documentId)).toBe(0)
    await restore("maintenance_requests", world.a.maintenanceId)

    const expenseDoc = await shareWith(
      "expense",
      world.soleExpenseId,
      "visible_to_owner",
      "cleaning-invoice.pdf"
    )
    expect(await visibleTo(landlord(), expenseDoc)).toBe(1)

    await softDelete("expenses", world.soleExpenseId)
    expect(await visibleTo(landlord(), expenseDoc)).toBe(0)
    await restore("expenses", world.soleExpenseId)
  })

  it("does not leak through a soft-deleted intermediate", async () => {
    const documentId = await shareWith(
      "contract",
      world.a.contractId,
      "visible_to_owner",
      "tenancy-copy.pdf"
    )
    expect(await visibleTo(landlord(), documentId)).toBe(1)

    // The contract is untouched; the unit it sits in is the removed row, and
    // the landlord reaches the contract only through that unit.
    await softDelete("units", world.a.unitId)
    expect(await visibleTo(landlord(), documentId)).toBe(0)
    await restore("units", world.a.unitId)
  })
})

describe("a manager", () => {
  it("cannot deactivate the org owner", async () => {
    const deactivated = await asRole(world.db, manager(), (tx) =>
      tx.query("update public.users set is_active = false where id = $1 returning id", [
        world.a.owner.authId,
      ])
    )
    expect(deactivated).toHaveLength(0)

    const renamed = await asRole(world.db, manager(), (tx) =>
      tx.query("update public.users set name = 'Demoted' where id = $1 returning id", [
        world.a.owner.authId,
      ])
    )
    expect(renamed).toHaveLength(0)

    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ is_active: boolean }>("select is_active from public.users where id = $1", [
        world.a.owner.authId,
      ])
    )
    expect(row.is_active).toBe(true)
  })

  it("still manages a colleague who is not the owner", async () => {
    const deactivated = await asRole(world.db, manager(), (tx) =>
      tx.query("update public.users set is_active = false where id = $1 returning id", [
        world.a.staff.authId,
      ])
    )
    expect(deactivated).toHaveLength(1)

    await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query("update public.users set is_active = true where id = $1", [world.a.staff.authId])
    )
  })
})
