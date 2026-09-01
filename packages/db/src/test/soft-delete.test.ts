import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole } from "../migrations"
import { AMOUNTS, createWorld, n, type World } from "./world"

/**
 * Spec §7: financial and identity tables are never hard-deleted, and every
 * query filters deleted_at is null by default. §8.16 wants undo rather than
 * confirm, so a soft-deleted row has to stay visible to whoever can restore it
 * — a manager cannot undo a row they cannot see.
 *
 * Each test restores what it deleted, so the file is order-independent.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const staff = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const manager = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const tenantTwo = () => ({ userId: world.tenantTwo.authId, email: world.tenantTwo.email })
const minorLandlord = () => ({
  userId: world.a.coLandlord?.authId,
  email: world.a.coLandlord?.email,
})

const softDelete = async (table: string, rowId: string) => {
  const rows = await asRole(world.db, manager(), (tx) =>
    tx.query(`update public.${table} set deleted_at = now(), deleted_by = $2 where id = $1 returning id`, [
      rowId,
      world.a.manager.authId,
    ])
  )
  expect(rows, `a manager could not soft-delete from ${table}`).toHaveLength(1)
}

const restore = async (table: string, rowId: string) => {
  const rows = await asRole(world.db, manager(), (tx) =>
    tx.query(`update public.${table} set deleted_at = null, deleted_by = null where id = $1 returning id`, [
      rowId,
    ])
  )
  expect(rows, `a manager could not restore into ${table}`).toHaveLength(1)
}

const countAs = async (
  actor: { userId?: string; email?: string },
  sql: string,
  params: unknown[] = []
) => (await asRole(world.db, actor, (tx) => tx.query(sql, params))).length

const landlordIncome = async () => {
  const [row] = await asRole(world.db, minorLandlord(), (tx) =>
    tx.query<{ total: string }>(
      "select coalesce(sum(share_amount_baisa), 0) as total from public.owner_portal_income where building_id = $1",
      [world.a.buildingId]
    )
  )
  return n(row.total)
}

const share = AMOUNTS.coLandlordSharePercent

describe("a soft-deleted payment", () => {
  it("disappears from staff reads and from the landlord's income", async () => {
    expect(await landlordIncome()).toBe(
      ((AMOUNTS.paymentOne + AMOUNTS.paymentTwo) * share) / 100
    )

    await softDelete("payments", world.paymentTwoId)

    expect(await countAs(staff(), "select id from public.payments where id = $1", [world.paymentTwoId])).toBe(0)
    expect(await landlordIncome()).toBe((AMOUNTS.paymentOne * share) / 100)

    // Visible to the manager, which is what makes the undo in §8.16 possible.
    expect(
      await countAs(manager(), "select id from public.payments where id = $1", [world.paymentTwoId])
    ).toBe(1)

    await restore("payments", world.paymentTwoId)
    expect(await countAs(staff(), "select id from public.payments where id = $1", [world.paymentTwoId])).toBe(1)
    expect(await landlordIncome()).toBe(
      ((AMOUNTS.paymentOne + AMOUNTS.paymentTwo) * share) / 100
    )
  })
})

describe("a soft-deleted unit", () => {
  it("disappears from staff reads, the tenant portal and the landlord portal", async () => {
    await softDelete("units", world.unitTwoId)

    expect(await countAs(staff(), "select id from public.units where id = $1", [world.unitTwoId])).toBe(0)
    expect(await countAs(tenantTwo(), "select id from public.units")).toBe(0)
    expect(
      await countAs(minorLandlord(), "select unit_id from public.owner_portal_units where unit_id = $1", [
        world.unitTwoId,
      ])
    ).toBe(0)
    expect(await countAs(manager(), "select id from public.units where id = $1", [world.unitTwoId])).toBe(1)

    await restore("units", world.unitTwoId)
    expect(await countAs(tenantTwo(), "select id from public.units")).toBe(1)
  })
})

describe("a soft-deleted tenant", () => {
  it("takes the whole tenant portal with it", async () => {
    await softDelete("tenants", world.tenantTwo.entityId)

    expect(
      await countAs(staff(), "select id from public.tenants where id = $1", [world.tenantTwo.entityId])
    ).toBe(0)
    for (const table of ["contracts", "payments", "documents", "utility_bills", "units"]) {
      expect(
        await countAs(tenantTwo(), `select id from public.${table}`),
        `${table} still reachable by a deleted tenant`
      ).toBe(0)
    }

    await restore("tenants", world.tenantTwo.entityId)
    expect(await countAs(tenantTwo(), "select id from public.contracts")).toBe(1)
  })
})
