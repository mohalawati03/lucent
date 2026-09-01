import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole } from "../migrations"
import { AMOUNTS, createWorld, n, type World } from "./world"

/**
 * Spec §4: "a part-owner never sees more than their share." §9: an heir with
 * 25% of a building sees 25% of its income, 25% of its expenses, and a
 * statement for their portion only.
 *
 * The fixture puts 75% and 25% of one building in two different hands, so
 * every figure below has a second reader whose number must complete it: the
 * two shares of any total must add back up to the total and no further.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const major = () => ({ userId: world.a.landlord.authId, email: world.a.landlord.email })
const minor = () => ({ userId: world.a.coLandlord?.authId, email: world.a.coLandlord?.email })
const former = () => ({ userId: world.formerLandlord.authId, email: world.formerLandlord.email })

const share = AMOUNTS.coLandlordSharePercent

const sumFor = async (
  actor: { userId?: string; email?: string },
  view: string,
  column: string,
  buildingId: string
) => {
  const [row] = await asRole(world.db, actor, (tx) =>
    tx.query<{ total: string | null }>(
      `select coalesce(sum(${column}), 0) as total from public.${view} where building_id = $1`,
      [buildingId]
    )
  )
  return n(row.total)
}

describe("a 25% part-owner", () => {
  const collected = AMOUNTS.paymentOne + AMOUNTS.paymentTwo
  const expected = AMOUNTS.rentChargeOne + AMOUNTS.rentChargeTwo
  const outstanding = expected - AMOUNTS.rentChargeOnePaid

  it("sees a quarter of the income and the 75% owner sees the rest", async () => {
    const minorTotal = await sumFor(minor(), "owner_portal_income", "share_amount_baisa", world.a.buildingId)
    const majorTotal = await sumFor(major(), "owner_portal_income", "share_amount_baisa", world.a.buildingId)

    expect(minorTotal).toBe((collected * share) / 100)
    expect(minorTotal + majorTotal).toBe(collected)
  })

  it("sees a quarter of every individual payment, never the full figure", async () => {
    const rows = await asRole(world.db, minor(), (tx) =>
      tx.query<{ payment_id: string; share_amount_baisa: string }>(
        "select payment_id, share_amount_baisa from public.owner_portal_income where building_id = $1",
        [world.a.buildingId]
      )
    )
    expect(rows).toHaveLength(2)

    for (const row of rows) {
      const [actual] = await asRole(world.db, { role: "service_role" }, (tx) =>
        tx.query<{ amount_baisa: string }>(
          "select amount_baisa from public.payments where id = $1",
          [row.payment_id]
        )
      )
      expect(n(row.share_amount_baisa)).toBe(Math.round((n(actual.amount_baisa) * share) / 100))
      expect(n(row.share_amount_baisa)).toBeLessThan(n(actual.amount_baisa))
    }
  })

  it("sees a quarter of what is expected, paid and outstanding", async () => {
    const expectedShare = await sumFor(
      minor(),
      "owner_portal_rent_charges",
      "share_amount_baisa",
      world.a.buildingId
    )
    const paidShare = await sumFor(
      minor(),
      "owner_portal_rent_charges",
      "share_paid_baisa",
      world.a.buildingId
    )
    const outstandingShare = await sumFor(
      minor(),
      "owner_portal_rent_charges",
      "share_outstanding_baisa",
      world.a.buildingId
    )

    expect(expectedShare).toBe((expected * share) / 100)
    expect(paidShare).toBe((AMOUNTS.rentChargeOnePaid * share) / 100)
    expect(outstandingShare).toBe((outstanding * share) / 100)
  })

  it("sees a quarter of the expenses", async () => {
    const minorTotal = await sumFor(
      minor(),
      "owner_portal_expenses",
      "share_amount_baisa",
      world.a.buildingId
    )
    const majorTotal = await sumFor(
      major(),
      "owner_portal_expenses",
      "share_amount_baisa",
      world.a.buildingId
    )

    expect(minorTotal).toBe((AMOUNTS.expenseOne * share) / 100)
    expect(minorTotal + majorTotal).toBe(AMOUNTS.expenseOne)
  })

  it("sees a quarter in the monthly rollup the statement is built from", async () => {
    const [row] = await asRole(world.db, minor(), (tx) =>
      tx.query<Record<string, string>>(
        `select coalesce(sum(collected_share_baisa), 0)   as collected,
                coalesce(sum(expected_share_baisa), 0)    as expected,
                coalesce(sum(outstanding_share_baisa), 0) as outstanding,
                coalesce(sum(expenses_share_baisa), 0)    as expenses
           from public.owner_portal_monthly
          where building_id = $1`,
        [world.a.buildingId]
      )
    )

    expect(n(row.collected)).toBe((collected * share) / 100)
    expect(n(row.expected)).toBe((expected * share) / 100)
    expect(n(row.outstanding)).toBe((outstanding * share) / 100)
    expect(n(row.expenses)).toBe((AMOUNTS.expenseOne * share) / 100)
  })

  it("reads no figure at all from a building it holds no share of", async () => {
    for (const view of [
      "owner_portal_buildings",
      "owner_portal_units",
      "owner_portal_income",
      "owner_portal_rent_charges",
      "owner_portal_expenses",
      "owner_portal_monthly",
    ]) {
      const rows = await asRole(world.db, minor(), (tx) =>
        tx.query(`select building_id from public.${view} where building_id <> $1`, [
          world.a.buildingId,
        ])
      )
      expect(rows, `${view} showed a part-owner a building they do not hold`).toHaveLength(0)
    }
  })

  it("sees the tenancy but none of the tenant's identity documents", async () => {
    const rows = await asRole(world.db, minor(), (tx) =>
      tx.query<{ tenant_name_en: string | null }>(
        "select tenant_name_en from public.owner_portal_units where building_id = $1 order by unit_number",
        [world.a.buildingId]
      )
    )
    expect(rows.map((r) => r.tenant_name_en)).toEqual([world.a.tenant.name, world.tenantTwo.name])

    const tenants = await asRole(world.db, minor(), (tx) =>
      tx.query("select id from public.tenants")
    )
    expect(tenants, "civil ID and passport reached a landlord").toHaveLength(0)
  })
})

describe("a share that has ended", () => {
  it("stops granting access to the building the day it ends", async () => {
    const buildings = await asRole(world.db, former(), (tx) =>
      tx.query("select id from public.buildings")
    )
    expect(buildings).toHaveLength(0)

    const portfolio = await asRole(world.db, former(), (tx) =>
      tx.query("select building_id from public.owner_portal_buildings")
    )
    expect(portfolio).toHaveLength(0)
  })

  it("still reports the period they owned, at the share in force then", async () => {
    // §9 calls this out as the bug that puts a wrong number in front of a
    // landlord: a statement for a past period must use the shares of that period.
    const [row] = await asRole(world.db, former(), (tx) =>
      tx.query<{ total: string }>(
        "select coalesce(sum(share_amount_baisa), 0) as total from public.owner_portal_income"
      )
    )
    expect(n(row.total)).toBe(
      (AMOUNTS.legacyPayment * AMOUNTS.formerLandlordSharePercent) / 100
    )
  })

  it("does not let today's 100% owner claim the whole of that period", async () => {
    const [row] = await asRole(world.db, major(), (tx) =>
      tx.query<{ total: string }>(
        "select coalesce(sum(share_amount_baisa), 0) as total from public.owner_portal_income where building_id = $1",
        [world.legacyBuildingId]
      )
    )
    expect(n(row.total)).toBe(
      (AMOUNTS.legacyPayment * (100 - AMOUNTS.formerLandlordSharePercent)) / 100
    )
  })
})

describe("the portal views themselves", () => {
  const columnsOf = async (view: string) => {
    const { rows } = await world.db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
        where table_schema = 'public' and table_name = $1
        order by ordinal_position`,
      [view]
    )
    return rows.map((r) => r.column_name)
  }

  it("never puts an unadjusted money column next to a share-adjusted one", async () => {
    for (const view of [
      "owner_portal_income",
      "owner_portal_rent_charges",
      "owner_portal_expenses",
      "owner_portal_monthly",
    ]) {
      const money = (await columnsOf(view)).filter((c) => c.endsWith("_baisa"))
      expect(money.length, `${view} exposes no money at all`).toBeGreaterThan(0)
      for (const column of money) {
        expect(
          column.startsWith("share_") || column.endsWith("_share_baisa"),
          `${view}.${column} is an unadjusted money column`
        ).toBe(true)
      }
    }
  })

  it("exposes exactly one unadjusted figure, the contract rent §9 asks for", async () => {
    const money = (await columnsOf("owner_portal_units")).filter((c) => c.endsWith("_baisa"))
    expect(money).toEqual(["rent_baisa"])

    expect((await columnsOf("owner_portal_buildings")).filter((c) => c.endsWith("_baisa"))).toEqual([])
  })
})
