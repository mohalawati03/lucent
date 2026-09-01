import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { OWNER_PORTAL_VIEWS, createWorld, type World } from "./world"

/**
 * Spec §4: "a tenant cannot read another tenant's contract, and a landlord
 * cannot see another landlord's building."
 *
 * Portal users have no public.users row, so app.current_org_id() is null for
 * every actor in this file. Their whole reach comes from tenants.portal_user_id
 * and an active building_owners row.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const tenantOne = () => ({ userId: world.a.tenant.authId, email: world.a.tenant.email })
const tenantTwo = () => ({ userId: world.tenantTwo.authId, email: world.tenantTwo.email })
const tenantOtherOrg = () => ({ userId: world.b.tenant.authId, email: world.b.tenant.email })

const majorLandlord = () => ({ userId: world.a.landlord.authId, email: world.a.landlord.email })
const minorLandlord = () => ({
  userId: world.a.coLandlord?.authId,
  email: world.a.coLandlord?.email,
})
const landlordOtherOrg = () => ({ userId: world.b.landlord.authId, email: world.b.landlord.email })

const ids = (rows: { id: string }[]) => rows.map((r) => r.id)

describe("tenant portal", () => {
  it("reads its own contract and no other", async () => {
    const mine = await asRole(world.db, tenantTwo(), (tx) =>
      tx.query<{ id: string }>("select id from public.contracts")
    )
    expect(ids(mine)).toEqual([world.contractTwoId])
  })

  it("cannot reach another tenant's contract by id", async () => {
    const rows = await asRole(world.db, tenantTwo(), (tx) =>
      tx.query("select id, rent_baisa from public.contracts where id = $1", [world.a.contractId])
    )
    expect(rows).toHaveLength(0)
  })

  it("reads only its own payments and rent charges", async () => {
    const payments = await asRole(world.db, tenantTwo(), (tx) =>
      tx.query<{ id: string }>("select id from public.payments")
    )
    expect(ids(payments)).toEqual([world.paymentTwoId])

    const charges = await asRole(world.db, tenantTwo(), (tx) =>
      tx.query<{ id: string }>("select id from public.rent_charges")
    )
    expect(ids(charges)).toEqual([world.rentChargeTwoId])
  })

  it("reads only documents the office shared on something of theirs", async () => {
    const docs = await asRole(world.db, tenantOne(), (tx) =>
      tx.query<{ id: string }>("select id from public.documents")
    )
    expect(ids(docs)).toEqual([world.a.documentId])
    // Their own contract, but the office did not tick visible_to_tenant.
    expect(ids(docs)).not.toContain(world.documentPrivateId)
    expect(ids(docs)).not.toContain(world.documentTwoId)
  })

  it("reads only utility bills covering a period they actually rented", async () => {
    const bills = await asRole(world.db, tenantTwo(), (tx) =>
      tx.query<{ id: string }>("select id from public.utility_bills")
    )
    expect(ids(bills)).toEqual([world.utilityBillTwoId])
    // Same unit, billed before they moved in: that is the previous tenant's.
    expect(ids(bills)).not.toContain(world.utilityBillBeforeTenancyId)
  })

  it("reads only its own unit, building and maintenance requests", async () => {
    const units = await asRole(world.db, tenantTwo(), (tx) =>
      tx.query<{ id: string }>("select id from public.units")
    )
    expect(ids(units)).toEqual([world.unitTwoId])

    const requests = await asRole(world.db, tenantTwo(), (tx) =>
      tx.query<{ id: string }>("select id from public.maintenance_requests")
    )
    expect(ids(requests)).toEqual([world.maintenanceTwoId])

    const buildings = await asRole(world.db, tenantTwo(), (tx) =>
      tx.query<{ id: string }>("select id from public.buildings")
    )
    expect(ids(buildings)).toEqual([world.a.buildingId])
  })

  it("reads no other tenant's identity row", async () => {
    const tenants = await asRole(world.db, tenantTwo(), (tx) =>
      tx.query<{ id: string }>("select id from public.tenants")
    )
    expect(ids(tenants)).toEqual([world.tenantTwo.entityId])
  })

  it("reaches nothing at all in another organisation", async () => {
    for (const table of ["contracts", "payments", "documents", "utility_bills", "units"]) {
      const rows = await asRole(world.db, tenantOtherOrg(), (tx) =>
        tx.query<{ org_id: string }>(`select org_id from public.${table}`)
      )
      const foreign = rows.filter((r) => r.org_id !== world.b.id)
      expect(foreign, `${table} leaked across orgs to a tenant`).toHaveLength(0)
    }
  })

  it("cannot read the cheque and expense surfaces at all", async () => {
    // §10 lists what a tenant sees, and neither is on it.
    for (const table of ["cheques", "expenses"]) {
      const rows = await asRole(world.db, tenantOne(), (tx) =>
        tx.query(`select id from public.${table}`)
      )
      expect(rows, `${table} was readable by a tenant`).toHaveLength(0)
    }
  })

  it("may raise a maintenance request on its own unit and nowhere else", async () => {
    const created = await asRole(world.db, tenantTwo(), (tx) =>
      tx.query<{ id: string }>(
        `insert into public.maintenance_requests (org_id, unit_id, tenant_id, title, status)
         values ($1, $2, $3, 'Lift is stuck', 'open') returning id`,
        [world.a.id, world.unitTwoId, world.tenantTwo.entityId]
      )
    )
    expect(created).toHaveLength(1)

    await expectDenied(
      world.db,
      tenantTwo(),
      `insert into public.maintenance_requests (org_id, unit_id, tenant_id, title, status)
       values ($1, $2, $3, 'Not my unit', 'open')`,
      [world.a.id, world.a.unitId, world.tenantTwo.entityId]
    )
  })

  it("cannot edit anything the office owns", async () => {
    const updated = await asRole(world.db, tenantTwo(), (tx) =>
      tx.query("update public.contracts set rent_baisa = 1 where id = $1 returning id", [
        world.contractTwoId,
      ])
    )
    expect(updated).toHaveLength(0)

    await expectDenied(
      world.db,
      tenantTwo(),
      `insert into public.payments (org_id, contract_id, amount_baisa, method)
       values ($1, $2, 999, 'cash')`,
      [world.a.id, world.contractTwoId]
    )
  })
})

describe("landlord portal", () => {
  it("sees only buildings it currently holds a share of", async () => {
    const minor = await asRole(world.db, minorLandlord(), (tx) =>
      tx.query<{ id: string }>("select id from public.buildings")
    )
    expect(ids(minor)).toEqual([world.a.buildingId])
    expect(ids(minor)).not.toContain(world.soleBuildingId)

    const major = await asRole(world.db, majorLandlord(), (tx) =>
      tx.query<{ id: string }>("select id from public.buildings order by name_en")
    )
    expect(ids(major).sort()).toEqual(
      [world.a.buildingId, world.soleBuildingId, world.legacyBuildingId].sort()
    )
  })

  it("cannot reach another landlord's building by id", async () => {
    const rows = await asRole(world.db, minorLandlord(), (tx) =>
      tx.query("select id from public.buildings where id = $1", [world.soleBuildingId])
    )
    expect(rows).toHaveLength(0)
  })

  it("cannot reach the units of another landlord's building", async () => {
    const units = await asRole(world.db, minorLandlord(), (tx) =>
      tx.query<{ id: string }>("select id from public.units")
    )
    expect(ids(units).sort()).toEqual([world.a.unitId, world.unitTwoId].sort())
    expect(ids(units)).not.toContain(world.soleUnitId)
  })

  it("cannot reach another landlord's expenses through the portal view", async () => {
    const rows = await asRole(world.db, minorLandlord(), (tx) =>
      tx.query<{ building_id: string }>("select building_id from public.owner_portal_expenses")
    )
    expect(rows.map((r) => r.building_id)).toEqual([world.a.buildingId])
  })

  it("reads no expense, payment, cheque, contract or tenant row directly", async () => {
    // By design: a policy cannot multiply a column by a share, so the only
    // route to a money figure is the share-adjusted views (§9).
    for (const table of ["expenses", "payments", "cheques", "contracts", "rent_charges", "tenants"]) {
      const rows = await asRole(world.db, majorLandlord(), (tx) =>
        tx.query(`select id from public.${table}`)
      )
      expect(rows, `${table} handed a landlord unadjusted rows`).toHaveLength(0)
    }
  })

  it("sees its own share and not a co-owner's", async () => {
    const rows = await asRole(world.db, minorLandlord(), (tx) =>
      tx.query<{ owner_id: string; share_percent: string }>(
        "select owner_id, share_percent from public.building_owners"
      )
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].owner_id).toBe(world.a.coLandlord?.entityId)
  })

  it("reads only documents the office shared on something it owns", async () => {
    const minorDocs = await asRole(world.db, minorLandlord(), (tx) =>
      tx.query<{ id: string }>("select id from public.documents")
    )
    expect(minorDocs).toHaveLength(0)

    const majorDocs = await asRole(world.db, majorLandlord(), (tx) =>
      tx.query<{ id: string }>("select id from public.documents")
    )
    expect(ids(majorDocs)).toEqual([world.documentSoleBuildingId])
  })

  it("reaches nothing at all in another organisation", async () => {
    for (const view of OWNER_PORTAL_VIEWS) {
      const rows = await asRole(world.db, landlordOtherOrg(), (tx) =>
        tx.query<{ org_id: string }>(`select org_id from public.${view}`)
      )
      const foreign = rows.filter((r) => r.org_id !== world.b.id)
      expect(foreign, `${view} leaked across orgs to a landlord`).toHaveLength(0)
    }

    const buildings = await asRole(world.db, landlordOtherOrg(), (tx) =>
      tx.query<{ id: string }>("select id from public.buildings")
    )
    expect(ids(buildings)).toEqual([world.b.buildingId])
  })

  it("cannot write anything, the portal being read-only", async () => {
    const updated = await asRole(world.db, majorLandlord(), (tx) =>
      tx.query("update public.buildings set name_en = 'Renamed' where id = $1 returning id", [
        world.a.buildingId,
      ])
    )
    expect(updated).toHaveLength(0)

    await expectDenied(
      world.db,
      majorLandlord(),
      `insert into public.expenses (org_id, building_id, category, amount_baisa)
       values ($1, $2, 'other', 1000)`,
      [world.a.id, world.a.buildingId]
    )
  })
})
