import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * §14 rule 6: an audit log on every create, update and delete of contracts,
 * cheques, payments and expenses.
 *
 * Both halves of that rule were missing. Nothing wrote the rows — the table held
 * whatever the application remembered to insert, which was nothing — and the one
 * writer that existed was the client, so a staff member could fabricate a
 * 'payment.deleted' row with a spoofed actor and a platform admin could mint the
 * support-session row that gates every customer table. A log anyone can write
 * proves nothing.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const manager = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const staff = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const platformAdmin = () => ({
  userId: world.platformAdmin.authId,
  email: world.platformAdmin.email,
  claims: { app_metadata: { lucent_platform_admin: true } },
})

type AuditRow = {
  action: string
  entity_type: string
  entity_id: string
  user_id: string | null
  before_json: unknown
  after_json: unknown
}

const auditFor = async (entityId: string) =>
  asRole(world.db, manager(), (tx) =>
    tx.query<AuditRow>(
      `select action, entity_type, entity_id, user_id, before_json, after_json
         from public.audit_log
        where entity_id = $1
        order by created_at, action`,
      [entityId]
    )
  )

describe("the audit log", () => {
  it("takes no write from any client token", async () => {
    for (const actor of [staff(), manager(), platformAdmin()]) {
      const message = await expectDenied(
        world.db,
        actor,
        `insert into public.audit_log (org_id, user_id, action, entity_type, entity_id)
         values ($1, $2, 'payment.deleted', 'payment', $3)`,
        [world.a.id, null, world.a.paymentId]
      )
      expect(message).toMatch(/permission denied/i)
    }
  })

  it("takes no forged support session, which is the gate on every customer table", async () => {
    const message = await expectDenied(
      world.db,
      platformAdmin(),
      `insert into public.audit_log (org_id, action, entity_type, entity_id)
       values ($1, 'platform_support_session_started', 'organization', $1)`,
      [world.a.id]
    )
    expect(message).toMatch(/permission denied/i)

    const rows = await asRole(world.db, platformAdmin(), (tx) =>
      tx.query("select id from public.buildings where org_id = $1", [world.a.id])
    )
    expect(rows).toHaveLength(0)
  })

  it("is still append only: no update policy and no delete policy exists", async () => {
    const [seed] = await asRole(world.db, manager(), (tx) =>
      tx.query<{ id: string }>("select id from public.audit_log where org_id = $1 limit 1", [
        world.a.id,
      ])
    )

    const updated = await expectDenied(
      world.db,
      manager(),
      "update public.audit_log set action = 'rewritten' where id = $1",
      [seed.id]
    )
    expect(updated).toMatch(/permission denied/i)

    const deleted = await expectDenied(
      world.db,
      manager(),
      "delete from public.audit_log where id = $1",
      [seed.id]
    )
    expect(deleted).toMatch(/permission denied/i)
  })
})

/**
 * One lifecycle per table §14 names: create, amend, remove, restore, purge. The
 * row is read back through the manager's own select policy, so the office can
 * actually prove what happened rather than merely having it stored somewhere.
 */
const lifecycles = [
  {
    table: "contracts",
    insert: () => [
      `insert into public.contracts
         (org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
          payment_frequency, deposit_baisa, status)
       values ($1, $2, $3, current_date + 500, current_date + 800, 250000,
               'monthly', 250000, 'draft') returning id`,
      [world.a.id, world.soleUnitId, world.a.tenant.entityId],
    ],
    amend: "update public.contracts set rent_baisa = 260000 where id = $1",
  },
  {
    table: "cheques",
    insert: () => [
      `insert into public.cheques
         (org_id, contract_id, cheque_number, bank_name, amount_baisa, due_date, status)
       values ($1, $2, 'orga-CHQ-AUDIT', 'Bank Muscat', 500000, current_date + 30, 'pending')
       returning id`,
      [world.a.id, world.a.contractId],
    ],
    amend: "update public.cheques set status = 'deposited' where id = $1",
  },
  {
    table: "payments",
    insert: () => [
      `insert into public.payments (org_id, contract_id, amount_baisa, method)
       values ($1, $2, 75000, 'cash') returning id`,
      [world.a.id, world.a.contractId],
    ],
    amend: "update public.payments set notes = 'corrected' where id = $1",
  },
  {
    table: "expenses",
    insert: () => [
      `insert into public.expenses (org_id, building_id, category, amount_baisa, vendor)
       values ($1, $2, 'utilities', 45000, 'Nama Electricity') returning id`,
      [world.a.id, world.a.buildingId],
    ],
    amend: "update public.expenses set amount_baisa = 47000 where id = $1",
  },
] as const

describe.each(lifecycles)("$table", ({ table, insert, amend }) => {
  it("records every create, amend, remove, restore and purge", async () => {
    const [sql, params] = insert()
    const [row] = await asRole(world.db, manager(), (tx) =>
      tx.query<{ id: string }>(sql as string, params as unknown[])
    )

    const created = await auditFor(row.id)
    expect(created.map((r) => r.action)).toEqual([`${table}.created`])
    expect(created[0].entity_type).toBe(table)
    expect(created[0].before_json).toBeNull()
    expect(created[0].after_json).not.toBeNull()
    expect(created[0].user_id).toBe(world.a.manager.authId)

    await asRole(world.db, manager(), (tx) => tx.query(amend, [row.id]))
    await asRole(world.db, manager(), (tx) =>
      tx.query(`update public.${table} set deleted_at = now(), deleted_by = $2 where id = $1`, [
        row.id,
        world.a.manager.authId,
      ])
    )
    await asRole(world.db, manager(), (tx) =>
      tx.query(`update public.${table} set deleted_at = null, deleted_by = null where id = $1`, [
        row.id,
      ])
    )
    await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query(`delete from public.${table} where id = $1`, [row.id])
    )

    const actions = (await auditFor(row.id)).map((r) => r.action)
    expect(new Set(actions)).toEqual(
      new Set([
        `${table}.created`,
        `${table}.updated`,
        `${table}.deleted`,
        `${table}.restored`,
        `${table}.purged`,
      ])
    )

    const purged = (await auditFor(row.id)).find((r) => r.action === `${table}.purged`)
    expect(purged?.after_json).toBeNull()
    expect(purged?.before_json).not.toBeNull()

    const amended = (await auditFor(row.id)).find((r) => r.action === `${table}.updated`)
    expect(amended?.before_json).not.toBeNull()
    expect(amended?.after_json).not.toBeNull()

    // The evidence survives the row it is about: §11 keeps the trail after the
    // record is gone.
    const [remaining] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ id: string }>(`select id from public.${table} where id = $1`, [row.id])
    )
    expect(remaining).toBeUndefined()
    expect(actions.length).toBe(5)
  })
})

describe("an audit row written by the trigger", () => {
  it("names the organisation of the row it witnessed, and nobody else's", async () => {
    const [payment] = await asRole(world.db, { userId: world.b.staff.authId }, (tx) =>
      tx.query<{ id: string }>(
        `insert into public.payments (org_id, contract_id, amount_baisa, method)
         values ($1, $2, 5000, 'cash') returning id`,
        [world.b.id, world.b.contractId]
      )
    )

    const orgA = await asRole(world.db, manager(), (tx) =>
      tx.query("select id from public.audit_log where entity_id = $1", [payment.id])
    )
    expect(orgA).toHaveLength(0)

    const orgB = await asRole(world.db, { userId: world.b.manager.authId }, (tx) =>
      tx.query<{ action: string }>("select action from public.audit_log where entity_id = $1", [
        payment.id,
      ])
    )
    expect(orgB.map((r) => r.action)).toEqual(["payments.created"])
  })

  it("records no actor rather than failing the write it witnesses", async () => {
    const [expense] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ id: string }>(
        `insert into public.expenses (org_id, building_id, category, amount_baisa, vendor)
         values ($1, $2, 'other', 1000, 'Background job') returning id`,
        [world.a.id, world.a.buildingId]
      )
    )

    const rows = await auditFor(expense.id)
    expect(rows.map((r) => r.action)).toEqual(["expenses.created"])
    expect(rows[0].user_id).toBeNull()
  })

  it("does not leave the flag it raises usable by the session that follows", async () => {
    const message = await expectDenied(
      world.db,
      manager(),
      `insert into public.audit_log (org_id, action, entity_type, entity_id)
       values ($1, 'payments.purged', 'payments', $2)`,
      [world.a.id, world.a.paymentId]
    )
    expect(message).toMatch(/permission denied/i)
  })
})
