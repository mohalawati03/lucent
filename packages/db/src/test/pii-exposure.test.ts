import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * §15: civil ID, passport number and bank details are read by the Owner and the
 * Manager, never by Staff. Staff and Manager are the same database role — the
 * ladder lives in the policy, not in the grant — so the only way a column grant
 * can say "not Staff" is to withhold the column from every client token and hand
 * it back through a manager-gated view.
 *
 * The whole table was readable before: any staff token could select civil_id,
 * passport_number, bank_account and iban, and search_tsv printed the same values
 * back as lexemes for anyone who thought to ask 0005 for them.
 *
 * §14 rule 9 is the same shape: token_hash IS the invitation, so nobody who can
 * read it needs to be the person it was addressed to.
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
const owner = () => ({ userId: world.a.owner.authId, email: world.a.owner.email })
const foreignManager = () => ({ userId: world.b.manager.authId, email: world.b.manager.email })

const WITHHELD: readonly [string, readonly string[]][] = [
  ["owners", ["civil_id", "bank_account", "iban", "search_tsv"]],
  ["tenants", ["civil_id", "passport_number", "search_tsv"]],
]

describe("identity columns on the base tables", () => {
  it("are readable by no client token at all", async () => {
    for (const [table, columns] of WITHHELD) {
      for (const column of columns) {
        for (const actor of [staff(), manager(), owner()]) {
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

  it("take `select *` down with them, which is how the leak reached the wire", async () => {
    for (const [table] of WITHHELD) {
      const message = await expectDenied(
        world.db,
        manager(),
        `select * from public.${table} where org_id = $1`,
        [world.a.id]
      )
      expect(message).toMatch(/permission denied/i)
    }
  })

  it("leave the rest of the row perfectly readable", async () => {
    const owners = await asRole(world.db, staff(), (tx) =>
      tx.query<{ name_en: string }>(
        "select id, name_en, phone, email, management_fee_percent from public.owners where org_id = $1",
        [world.a.id]
      )
    )
    expect(owners.length).toBeGreaterThan(0)

    const tenants = await asRole(world.db, staff(), (tx) =>
      tx.query("select id, name_en, phone, employer from public.tenants where org_id = $1", [
        world.a.id,
      ])
    )
    expect(tenants.length).toBeGreaterThan(0)
  })

  it("are still written at intake, because recording an ID is data entry", async () => {
    const tenant = await asRole(world.db, staff(), (tx) =>
      tx.query<{ id: string }>(
        `insert into public.tenants (org_id, name_en, name_ar, phone, civil_id, passport_number)
         values ($1, 'Maryam Al Zadjali', 'مريم الزدجالي', '+968 9900 0008', 'CI-orga-T9', 'P-orga-T9')
         returning id`,
        [world.a.id]
      )
    )
    expect(tenant).toHaveLength(1)

    // RETURNING obeys the select grant like any other read, so the value cannot
    // come straight back out of the statement that wrote it.
    const message = await expectDenied(
      world.db,
      staff(),
      `insert into public.owners (org_id, name_en, name_ar, phone, civil_id)
       values ($1, 'Test Owner', 'مالك', '+968 9900 0009', 'CI-orga-L9') returning civil_id`,
      [world.a.id]
    )
    expect(message).toMatch(/permission denied/i)
  })
})

describe("the manager-gated sensitive views", () => {
  it("give a manager and an owner the values back", async () => {
    for (const actor of [manager(), owner()]) {
      const owners = await asRole(world.db, actor, (tx) =>
        tx.query<{ civil_id: string; iban: string | null }>(
          "select civil_id, bank_account, iban from public.owners_sensitive where id = $1",
          [world.a.landlord.entityId]
        )
      )
      expect(owners).toHaveLength(1)
      expect(owners[0].civil_id).toBe("CI-orga-L1")

      const tenants = await asRole(world.db, actor, (tx) =>
        tx.query<{ civil_id: string; passport_number: string }>(
          "select civil_id, passport_number from public.tenants_sensitive where id = $1",
          [world.a.tenant.entityId]
        )
      )
      expect(tenants).toHaveLength(1)
      expect(tenants[0].passport_number).toBe("P-orga-T1")
    }
  })

  it("give staff nothing", async () => {
    const owners = await asRole(world.db, staff(), (tx) =>
      tx.query("select civil_id from public.owners_sensitive where org_id = $1", [world.a.id])
    )
    expect(owners).toHaveLength(0)

    const tenants = await asRole(world.db, staff(), (tx) =>
      tx.query("select civil_id from public.tenants_sensitive where org_id = $1", [world.a.id])
    )
    expect(tenants).toHaveLength(0)
  })

  it("give anon nothing, and refuse to be read by it", async () => {
    for (const view of ["owners_sensitive", "tenants_sensitive"]) {
      const message = await expectDenied(
        world.db,
        { role: "anon" },
        `select civil_id from public.${view}`
      )
      expect(message).toMatch(/permission denied/i)
    }
  })

  it("stop at the organisation boundary like everything else", async () => {
    const owners = await asRole(world.db, foreignManager(), (tx) =>
      tx.query("select civil_id from public.owners_sensitive where id = $1", [
        world.a.landlord.entityId,
      ])
    )
    expect(owners).toHaveLength(0)

    const tenants = await asRole(world.db, foreignManager(), (tx) =>
      tx.query("select civil_id from public.tenants_sensitive where id = $1", [
        world.a.tenant.entityId,
      ])
    )
    expect(tenants).toHaveLength(0)

    const portal = await asRole(
      world.db,
      { userId: world.a.landlord.authId, email: world.a.landlord.email },
      (tx) => tx.query("select civil_id from public.owners_sensitive")
    )
    expect(portal).toHaveLength(0)
  })
})

describe("an invitation token", () => {
  it("is readable by nobody holding a client token", async () => {
    for (const actor of [staff(), manager(), owner()]) {
      const message = await expectDenied(
        world.db,
        actor,
        "select token_hash from public.invitations where org_id = $1",
        [world.a.id]
      )
      expect(message).toMatch(/permission denied/i)
    }

    const wildcard = await expectDenied(
      world.db,
      manager(),
      "select * from public.invitations where org_id = $1",
      [world.a.id]
    )
    expect(wildcard).toMatch(/permission denied/i)
  })

  it("leaves the rest of the invitation visible to whoever issued it", async () => {
    const rows = await asRole(world.db, manager(), (tx) =>
      tx.query<{ email: string; role: string }>(
        "select id, email, role, expires_at, accepted_at from public.invitations where org_id = $1",
        [world.a.id]
      )
    )
    expect(rows.length).toBeGreaterThan(0)
    expect(rows[0].email).toBe("newhire@orga.test")
  })
})
