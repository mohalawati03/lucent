import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * §10 enumerates what a tenant sees in their portal, and the office's private
 * commentary about them is not on the list. Both portals read units, buildings,
 * contracts, rent_charges, payments and utility_bills; a landlord reads their
 * own owners and building_owners rows and a tenant reads their own tenants row.
 * A policy cannot hide a column, so a TENANT read units.notes = "INTERNAL:
 * tenant always pays late, do not renew", buildings.notes = "INTERNAL: owner is
 * disputing our fee" and contracts.notes = "INTERNAL: chasing via lawyer",
 * verbatim, inside the portal the office pays Lucent to look professional in.
 *
 * One rule, so it survives the next table: `notes` is never readable by a client
 * token, on any table. The office's utility and municipality account numbers
 * travel with it, and so do the two search_tsv columns 0005 builds out of them —
 * a tsvector prints its lexemes in plain text.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()

  // The office writing down what it actually thinks. Nothing in the base
  // fixture fills these in, and a column that is always null cannot leak.
  await asRole(world.db, { role: "service_role" }, async (tx) => {
    await tx.query(
      `update public.units
          set notes = 'INTERNAL: tenant always pays late, do not renew',
              electricity_account = 'MZ-ELEC-88213',
              water_account = 'PAEW-40021'
        where id = $1`,
      [world.a.unitId]
    )
    await tx.query(
      `update public.buildings
          set notes = 'INTERNAL: owner is disputing our fee',
              municipality_number = 'MUN-2211',
              plot_number = 'PLOT-31/4'
        where id = $1`,
      [world.a.buildingId]
    )
    await tx.query("update public.contracts set notes = 'INTERNAL: chasing via lawyer' where id = $1", [
      world.a.contractId,
    ])
    await tx.query("update public.tenants set notes = 'INTERNAL: two bounced cheques' where id = $1", [
      world.a.tenant.entityId,
    ])
    await tx.query("update public.owners set notes = 'INTERNAL: slow to approve repairs' where id = $1", [
      world.a.landlord.entityId,
    ])
    await tx.query("update public.payments set notes = 'INTERNAL: paid in person, argued' where id = $1", [
      world.a.paymentId,
    ])
    await tx.query("update public.rent_charges set notes = 'INTERNAL: waive the late fee once' where id = $1", [
      world.a.rentChargeId,
    ])
    await tx.query("update public.utility_bills set notes = 'INTERNAL: meter reading disputed' where id = $1", [
      world.a.utilityBillId,
    ])
    await tx.query(
      "update public.building_owners set notes = 'INTERNAL: fee renegotiation pending' where building_id = $1",
      [world.a.buildingId]
    )
  })
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const staff = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const manager = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const owner = () => ({ userId: world.a.owner.authId, email: world.a.owner.email })
const tenant = () => ({ userId: world.a.tenant.authId, email: world.a.tenant.email })
const landlord = () => ({ userId: world.a.landlord.authId, email: world.a.landlord.email })

const WITHHELD: readonly [string, readonly string[]][] = [
  ["units", ["notes", "electricity_account", "water_account", "search_tsv"]],
  ["buildings", ["notes", "municipality_number", "plot_number", "search_tsv"]],
  ["contracts", ["notes"]],
  ["owners", ["notes"]],
  ["tenants", ["notes"]],
  ["building_owners", ["notes"]],
  ["rent_charges", ["notes"]],
  ["payments", ["notes"]],
  ["utility_bills", ["notes"]],
]

describe("what the office says to itself", () => {
  it("is refused to every client token at the grant, portal or staff", async () => {
    for (const [table, columns] of WITHHELD) {
      for (const column of columns) {
        for (const actor of [tenant(), landlord(), staff(), manager(), owner()]) {
          const message = await expectDenied(
            world.db,
            actor,
            `select ${column} from public.${table} where org_id = $1`,
            [world.a.id]
          )
          expect(message, `${table}.${column} was readable`).toMatch(/permission denied/i)
        }
      }
    }
  })

  it("takes `select *` down with it on every one of those tables", async () => {
    for (const [table] of WITHHELD) {
      for (const actor of [tenant(), landlord(), manager()]) {
        const message = await expectDenied(
          world.db,
          actor,
          `select * from public.${table} where org_id = $1`,
          [world.a.id]
        )
        expect(message, `${table} was readable with a wildcard`).toMatch(/permission denied/i)
      }
    }
  })

  it("cannot be reached through a RETURNING clause on a write either", async () => {
    const message = await expectDenied(
      world.db,
      staff(),
      `insert into public.tenants (org_id, name_en, name_ar, phone, notes)
       values ($1, 'Maryam Al Zadjali', 'مريم الزدجالي', '+968 9900 0011', 'INTERNAL: watch this one')
       returning notes`,
      [world.a.id]
    )
    expect(message).toMatch(/permission denied/i)
  })
})

describe("the staff-gated internal views", () => {
  const INTERNAL = [
    "owners_internal",
    "tenants_internal",
    "buildings_internal",
    "units_internal",
    "building_owners_internal",
    "contracts_internal",
    "rent_charges_internal",
    "payments_internal",
    "utility_bills_internal",
  ] as const

  it("hand the columns back to the office, at staff level, because recording a note is data entry", async () => {
    for (const actor of [staff(), manager(), owner()]) {
      const [unit] = await asRole(world.db, actor, (tx) =>
        tx.query<{ notes: string; electricity_account: string; water_account: string }>(
          "select notes, electricity_account, water_account from public.units_internal where id = $1",
          [world.a.unitId]
        )
      )
      expect(unit.notes).toBe("INTERNAL: tenant always pays late, do not renew")
      expect(unit.electricity_account).toBe("MZ-ELEC-88213")
      expect(unit.water_account).toBe("PAEW-40021")

      const [building] = await asRole(world.db, actor, (tx) =>
        tx.query<{ notes: string; municipality_number: string; plot_number: string }>(
          "select notes, municipality_number, plot_number from public.buildings_internal where id = $1",
          [world.a.buildingId]
        )
      )
      expect(building.notes).toBe("INTERNAL: owner is disputing our fee")
      expect(building.municipality_number).toBe("MUN-2211")
      expect(building.plot_number).toBe("PLOT-31/4")

      const [contract] = await asRole(world.db, actor, (tx) =>
        tx.query<{ notes: string }>("select notes from public.contracts_internal where id = $1", [
          world.a.contractId,
        ])
      )
      expect(contract.notes).toBe("INTERNAL: chasing via lawyer")
    }
  })

  it("give a landlord and a tenant nothing, on any of them", async () => {
    for (const view of INTERNAL) {
      for (const actor of [tenant(), landlord()]) {
        const rows = await asRole(world.db, actor, (tx) =>
          tx.query(`select id from public.${view}`)
        )
        expect(rows, `${view} was readable by a portal user`).toHaveLength(0)
      }
    }
  })

  it("stop at the organisation boundary like everything else", async () => {
    const foreign = { userId: world.b.manager.authId, email: world.b.manager.email }
    for (const view of INTERNAL) {
      const rows = await asRole(world.db, foreign, (tx) =>
        tx.query(`select id from public.${view} where org_id = $1`, [world.a.id])
      )
      expect(rows, `${view} crossed the org boundary`).toHaveLength(0)
    }
  })

  it("give anon nothing to ask", async () => {
    for (const view of INTERNAL) {
      const message = await expectDenied(
        world.db,
        { role: "anon" },
        `select id from public.${view}`
      )
      expect(message).toMatch(/permission denied/i)
    }
  })
})

describe("the accepted exception", () => {
  it("leaves the landlord the asking rent on their own units", async () => {
    // §9 shows a landlord what their property should let for. market_rent_baisa
    // stays on the base table on purpose, and this asserts the exception rather
    // than letting a later "tighten everything" sweep take it away silently.
    const rows = await asRole(world.db, landlord(), (tx) =>
      tx.query<{ market_rent_baisa: number }>(
        "select id, unit_number, status, market_rent_baisa from public.units where org_id = $1",
        [world.a.id]
      )
    )
    expect(rows.length).toBeGreaterThan(0)
    expect(Number(rows[0].market_rent_baisa)).toBeGreaterThan(0)
  })

  it("leaves both portals everything §10 and §9 do promise them", async () => {
    const contracts = await asRole(world.db, tenant(), (tx) =>
      tx.query<{ rent_baisa: number }>(
        "select id, rent_baisa, start_date, end_date, status from public.contracts where org_id = $1",
        [world.a.id]
      )
    )
    expect(contracts).toHaveLength(1)
    expect(Number(contracts[0].rent_baisa)).toBe(500_000)

    const bills = await asRole(world.db, tenant(), (tx) =>
      tx.query("select id, type, amount_baisa, status from public.utility_bills where org_id = $1", [
        world.a.id,
      ])
    )
    expect(bills.length).toBeGreaterThan(0)
  })
})
