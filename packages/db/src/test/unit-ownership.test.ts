import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * A unit changes hands without its building (0057). The scene: Ruwi Heights,
 * org A's building held 100% by landlord A. Flat 2B in it is let, with a
 * payment received before the sale and one after. The office sells the flat,
 * naming the buyer — a new landlord with a portal login. What is proved:
 *
 *   1. The buyer holds the flat from the sale date, alone; the sale records
 *      where the holding came from.
 *   2. The money moves with it: the payment before the sale stays on the
 *      building owner's statement, the one after reaches the buyer's, and
 *      neither appears on both. The tenancy itself is untouched.
 *   3. The portal follows: the buyer sees the flat and its building (as one
 *      unit held, not a share of the building); the building owner no longer
 *      sees the sold flat, and still sees the rest of the building.
 *   4. Holdings are a manager's to record, and shares still sum to 100.
 *   5. A sale that names no buyer moves no ownership.
 */

let world: World

const DAY = 86_400_000
const stamp = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString()
const isoDate = (offsetDays: number) => stamp(offsetDays).slice(0, 10)

const service = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  asRole(world.db, { role: "service_role" }, (tx) => tx.query<R>(sql, params))

const managerA = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const staffA = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const landlordA = () => ({ userId: world.a.landlord.authId, email: world.a.landlord.email })

const flat = randomUUID()
const otherFlat = randomUUID()
const tenantId = randomUUID()
const contractId = randomUUID()
const listingId = randomUUID()
const paymentBefore = randomUUID()
const paymentAfter = randomUUID()
const buyer = { ownerId: randomUUID(), authId: randomUUID(), email: "buyer.2b@example.om" }
const buyerActor = () => ({ userId: buyer.authId, email: buyer.email })

beforeAll(async () => {
  world = await createWorld()
  const org = world.a.id
  const building = world.soleBuildingId

  await world.db.query("insert into auth.users (id, email) values ($1, $2)", [buyer.authId, buyer.email])
  await service(
    `insert into public.owners (id, org_id, name_en, portal_user_id, management_fee_percent)
     values ($1, $2, 'Salma Al Harthy', $3, 4)`,
    [buyer.ownerId, org, buyer.authId]
  )
  await service(
    `insert into public.units (id, org_id, building_id, unit_number, type, status, market_rent_baisa)
     values ($1, $2, $3, '2B', 'apartment', 'occupied', 450000),
            ($4, $2, $3, '2C', 'apartment', 'vacant', 450000)`,
    [flat, org, building, otherFlat]
  )
  await service("insert into public.tenants (id, org_id, name_en) values ($1, $2, 'Hamed Al Busaidi')", [
    tenantId,
    org,
  ])
  await service(
    `insert into public.contracts (id, org_id, unit_id, tenant_id, start_date, end_date, rent_baisa, status)
     values ($1, $2, $3, $4, $5, $6, 450000, 'active')`,
    [contractId, org, flat, tenantId, isoDate(-200), isoDate(165)]
  )
  await service(
    `insert into public.payments (id, org_id, contract_id, amount_baisa, method, received_at)
     values ($1, $2, $3, 450000, 'cash', $4), ($5, $2, $3, 450000, 'cash', $6)`,
    [paymentBefore, org, contractId, stamp(-5), paymentAfter, stamp(3)]
  )
  await service(
    `insert into public.unit_sale_listings (id, org_id, unit_id, asking_price_baisa)
     values ($1, $2, $3, 62000000)`,
    [listingId, org, flat]
  )

  await asRole(world.db, managerA(), (tx) =>
    tx.query("select public.complete_unit_sale($1, 60000000, $2)", [listingId, buyer.ownerId])
  )
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

// The share-adjusted views answer the owner themselves or a manager of the
// office (app.can_read_owner_scope) — the office reads them for statements.
const asManager = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  asRole(world.db, managerA(), (tx) => tx.query<R>(sql, params))

const incomeFor = (owner: string, payment: string) =>
  asManager<{ share_amount_baisa: number; unit_type: string }>(
    `select share_amount_baisa, unit_type::text from public.owner_portal_income
      where owner_id = $1 and payment_id = $2`,
    [owner, payment]
  )

describe("the sale", () => {
  it("gives the buyer the flat, alone, from the sale date", async () => {
    const rows = await service<{ owner_id: string; share_percent: string; ended_at: string | null; sale_listing_id: string }>(
      "select owner_id, share_percent::text, ended_at, sale_listing_id from public.unit_owners where unit_id = $1",
      [flat]
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ owner_id: buyer.ownerId, ended_at: null, sale_listing_id: listingId })
    expect(Number(rows[0].share_percent)).toBe(100)
  })

  it("leaves the tenancy exactly as it was", async () => {
    const [row] = await service<{ status: string; tenant_id: string }>(
      "select status::text, tenant_id from public.contracts where id = $1",
      [contractId]
    )
    expect(row).toEqual({ status: "active", tenant_id: tenantId })
  })
})

describe("the money follows the flat", () => {
  it("keeps the payment before the sale on the building owner's statement", async () => {
    expect((await incomeFor(world.a.landlord.entityId, paymentBefore)).map((r) => n(r.share_amount_baisa))).toEqual([
      450000,
    ])
    expect(await incomeFor(buyer.ownerId, paymentBefore)).toHaveLength(0)
  })

  it("puts the payment after the sale on the buyer's statement, and only there", async () => {
    const rows = await incomeFor(buyer.ownerId, paymentAfter)
    expect(rows.map((r) => n(r.share_amount_baisa))).toEqual([450000])
    expect(rows[0].unit_type).toBe("apartment")
    expect(await incomeFor(world.a.landlord.entityId, paymentAfter)).toHaveLength(0)
  })

  it("moves the rent still to come to the buyer too", async () => {
    await service(
      `insert into public.rent_charges (org_id, contract_id, due_date, period_start, period_end, amount_baisa, status)
       values ($1, $2, $3, $3, $4, 450000, 'upcoming')`,
      [world.a.id, contractId, isoDate(20), isoDate(49)]
    )
    const owners = await asManager<{ owner_id: string }>(
      `select distinct owner_id from public.owner_portal_rent_charges where unit_id = $1 and due_date = $2`,
      [flat, isoDate(20)]
    )
    expect(owners.map((r) => r.owner_id)).toEqual([buyer.ownerId])
  })
})

describe("the portal follows the flat", () => {
  it("shows the buyer the flat and its building, as one unit held", async () => {
    const units = await asRole(world.db, buyerActor(), (tx) =>
      tx.query<{ id: string }>("select id from public.units")
    )
    expect(units.map((u) => u.id)).toEqual([flat])

    const buildings = await asRole(world.db, buyerActor(), (tx) =>
      tx.query<{ building_id: string; units_held: number; share_percent: string }>(
        "select building_id, units_held, share_percent::text from public.owner_portal_buildings"
      )
    )
    expect(buildings).toHaveLength(1)
    expect(buildings[0].building_id).toBe(world.soleBuildingId)
    expect(n(buildings[0].units_held)).toBe(1)
  })

  it("no longer shows the building owner the sold flat, but still the rest", async () => {
    const units = await asRole(world.db, landlordA(), (tx) =>
      tx.query<{ id: string }>("select id from public.units where building_id = $1", [world.soleBuildingId])
    )
    const ids = units.map((u) => u.id)
    expect(ids).not.toContain(flat)
    expect(ids).toContain(otherFlat)
  })

  it("lists the flat among the buyer's units with its tenant, not the seller's", async () => {
    const mine = await asRole(world.db, buyerActor(), (tx) =>
      tx.query<{ unit_id: string; tenant_name_en: string }>("select unit_id, tenant_name_en from public.owner_portal_units")
    )
    expect(mine).toEqual([{ unit_id: flat, tenant_name_en: "Hamed Al Busaidi" }])
    const theirs = await asRole(world.db, landlordA(), (tx) =>
      tx.query<{ unit_id: string }>("select unit_id from public.owner_portal_units where unit_id = $1", [flat])
    )
    expect(theirs).toHaveLength(0)
  })
})

describe("recording a holding by hand", () => {
  it("is a manager's to do, and the shares still sum to 100", async () => {
    const unitId = randomUUID()
    await service(
      "insert into public.units (id, org_id, building_id, unit_number, type) values ($1, $2, $3, '2D', 'apartment')",
      [unitId, world.a.id, world.soleBuildingId]
    )
    const staffMessage = await expectDenied(
      world.db,
      staffA(),
      "insert into public.unit_owners (org_id, unit_id, owner_id, share_percent) values ($1, $2, $3, 100)",
      [world.a.id, unitId, buyer.ownerId]
    )
    expect(staffMessage).toMatch(/row-level security|permission denied/i)

    const halfMessage = await expectDenied(
      world.db,
      managerA(),
      "insert into public.unit_owners (org_id, unit_id, owner_id, share_percent) values ($1, $2, $3, 50)",
      [world.a.id, unitId, buyer.ownerId]
    )
    expect(halfMessage).toMatch(/must sum to 100/)

    await asRole(world.db, managerA(), (tx) =>
      tx.query(
        "insert into public.unit_owners (org_id, unit_id, owner_id, share_percent) values ($1, $2, $3, 100)",
        [world.a.id, unitId, buyer.ownerId]
      )
    )
  })

  it("never lets a client say which sale a holding came from", async () => {
    const message = await expectDenied(
      world.db,
      managerA(),
      "update public.unit_owners set sale_listing_id = null where unit_id = $1",
      [flat]
    )
    expect(message).toMatch(/permission denied/i)
  })
})

describe("a sale that names no buyer", () => {
  it("moves no ownership", async () => {
    const unitId = randomUUID()
    const listing = randomUUID()
    await service(
      "insert into public.units (id, org_id, building_id, unit_number, type) values ($1, $2, $3, '2E', 'apartment')",
      [unitId, world.a.id, world.soleBuildingId]
    )
    await service(
      "insert into public.unit_sale_listings (id, org_id, unit_id, asking_price_baisa) values ($1, $2, $3, 40000000)",
      [listing, world.a.id, unitId]
    )
    await asRole(world.db, managerA(), (tx) =>
      tx.query("select public.complete_unit_sale($1, 40000000, null)", [listing])
    )
    const rows = await service("select 1 from public.unit_owners where unit_id = $1", [unitId])
    expect(rows).toHaveLength(0)
  })
})

describe("recording a change of hands that was not a sale", () => {
  const unitId = randomUUID()
  const heir = randomUUID()
  const holders = () =>
    service<{ owner_id: string; ended_at: string | null }>(
      "select owner_id, ended_at::text from public.unit_owners where unit_id = $1 order by started_at, ended_at nulls last",
      [unitId]
    )

  beforeAll(async () => {
    await service(
      "insert into public.units (id, org_id, building_id, unit_number, type) values ($1, $2, $3, '3A', 'apartment')",
      [unitId, world.a.id, world.soleBuildingId]
    )
    await service("insert into public.owners (id, org_id, name_en) values ($1, $2, 'Heir of the 3A owner')", [
      heir,
      world.a.id,
    ])
  })

  it("is refused to staff, to another office, and for a day that has not come", async () => {
    const staff = await expectDenied(world.db, staffA(), "select public.set_unit_owner($1, $2, null)", [unitId, heir])
    expect(staff).toMatch(/not permitted/)

    const foreign = await expectDenied(
      world.db,
      { userId: world.b.manager.authId, email: world.b.manager.email },
      "select public.set_unit_owner($1, null, null)",
      [unitId]
    )
    expect(foreign).toMatch(/not available/)

    const future = await expectDenied(world.db, managerA(), "select public.set_unit_owner($1, $2, $3)", [
      unitId,
      heir,
      isoDate(10),
    ])
    expect(future).toMatch(/not a future one/)
    expect(await holders()).toHaveLength(0)
  })

  it("records the new holder from the day, and can hand the unit back to its building", async () => {
    await asRole(world.db, managerA(), (tx) =>
      tx.query("select public.set_unit_owner($1, $2, $3)", [unitId, heir, isoDate(-30)])
    )
    expect(await holders()).toEqual([{ owner_id: heir, ended_at: null }])

    await asRole(world.db, managerA(), (tx) => tx.query("select public.set_unit_owner($1, null, null)", [unitId]))
    const after = await holders()
    expect(after).toHaveLength(1)
    expect(after[0].owner_id).toBe(heir)
    expect(after[0].ended_at).not.toBeNull()
  })
})
