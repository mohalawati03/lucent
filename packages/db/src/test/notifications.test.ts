import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * Step 12's notification engine (migration 0024, §8.13).
 *
 * Two halves are proved here. First the STANDING guarantees on the existing
 * notifications table: a member reads only their own rows, never a colleague's
 * and never another office's, and the generation function is an org-wide sweep
 * no client may call. Second the ENGINE 0024 adds: the seven triggers each
 * produce the right row for the right recipients, and — the property the whole
 * design turns on — running the sweep twice produces no duplicate and no
 * re-send, because dedupe_key + the partial unique index catch the second write.
 *
 * The per-user email preferences are proved two ways: a person may edit their
 * own preference row and no one else's, and the digest's selection query (unread,
 * un-emailed, and of a type the user has not switched off) honours that column.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const service = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  asRole(world.db, { role: "service_role" }, (tx) => tx.query<R>(sql, params))

const generate = () =>
  service<{ generate_notifications: Record<string, number> }>(
    "select public.generate_notifications()"
  ).then((rows) => rows[0].generate_notifications)

const isoDate = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10)

/** Notifications addressed to a given entity, read past RLS as the service role. */
const forEntity = (entityId: string) =>
  service<{
    user_id: string
    type: string
    title_en: string
    title_ar: string
    dedupe_key: string
    org_id: string
  }>(
    `select user_id, type, title_en, title_ar, dedupe_key, org_id
       from public.notifications where entity_id = $1 order by user_id, dedupe_key`,
    [entityId]
  )

/** The three active property-team recipients of org A (owner, manager, staff). */
const teamA = () =>
  [world.a.owner.authId, world.a.manager.authId, world.a.staff.authId].sort()

// ─────────────────────────────────────────────────────────────────────────────

describe("reading the notification centre", () => {
  it("returns only the reader's own rows, never a colleague's", async () => {
    const rows = await asRole(world.db, staffActor(world.a.staff), (tx) =>
      tx.query<{ user_id: string }>("select user_id from public.notifications")
    )
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((r) => r.user_id === world.a.staff.authId)).toBe(true)
  })

  it("cannot name a colleague's notification by id", async () => {
    // The owner has a seeded notification (world.a.notificationId). Staff, handed
    // that exact id, still reads nothing: the self-select policy is on user_id.
    const rows = await asRole(world.db, staffActor(world.a.staff), (tx) =>
      tx.query("select id from public.notifications where id = $1", [world.a.notificationId])
    )
    expect(rows).toHaveLength(0)
  })

  it("cannot read another office's notifications", async () => {
    // Org B's manager sees nothing addressed into org A, even after generation
    // has filled org A with rows.
    await generate()
    const rows = await asRole(world.db, staffActor(world.b.manager), (tx) =>
      tx.query("select id from public.notifications where org_id = $1", [world.a.id])
    )
    expect(rows).toHaveLength(0)
  })
})

describe("who may run the generation sweep", () => {
  it("is refused to an ordinary member — it is a service_role job", async () => {
    const message = await expectDenied(
      world.db,
      staffActor(world.a.manager),
      "select public.generate_notifications()"
    )
    expect(message).toMatch(/permission denied|not.*function/i)
  })
})

describe("each of the seven triggers", () => {
  it("cheque due in 7 days addresses the whole property team once", async () => {
    const chequeId = randomUUID()
    await service(
      `insert into public.cheques
         (id, org_id, contract_id, cheque_number, amount_baisa, due_date, status)
       values ($1, $2, $3, $4, 500000, $5, 'pending')`,
      [chequeId, world.a.id, world.a.contractId, "CHQ-DUE7", isoDate(7)]
    )
    await generate()

    const rows = await forEntity(chequeId)
    expect(rows.map((r) => r.user_id).sort()).toEqual(teamA())
    expect(rows.every((r) => r.type === "cheque_due")).toBe(true)
    expect(rows.every((r) => r.dedupe_key === `cheque_due:${chequeId}:7d`)).toBe(true)
    // Bilingual, Western digits, no em dash.
    expect(rows[0].title_en).toBe("Cheque due in 7 days")
    expect(rows[0].title_ar).toContain("7")
  })

  it("cheque due tomorrow is a distinct notification from the 7-day one", async () => {
    const chequeId = randomUUID()
    await service(
      `insert into public.cheques
         (id, org_id, contract_id, cheque_number, amount_baisa, due_date, status)
       values ($1, $2, $3, $4, 500000, $5, 'deposited')`,
      [chequeId, world.a.id, world.a.contractId, "CHQ-DUE1", isoDate(1)]
    )
    await generate()
    const rows = await forEntity(chequeId)
    expect(rows).toHaveLength(3)
    expect(rows.every((r) => r.dedupe_key === `cheque_due:${chequeId}:1d`)).toBe(true)
  })

  it("cheque bounced", async () => {
    const chequeId = randomUUID()
    await service(
      `insert into public.cheques
         (id, org_id, contract_id, cheque_number, amount_baisa, due_date, status, bounced_at)
       values ($1, $2, $3, $4, 500000, $5, 'bounced', now())`,
      [chequeId, world.a.id, world.a.contractId, "CHQ-BOUNCE", isoDate(-2)]
    )
    await generate()
    const rows = await forEntity(chequeId)
    expect(rows).toHaveLength(3)
    expect(rows.every((r) => r.type === "cheque_bounced")).toBe(true)
    expect(rows.every((r) => r.dedupe_key === `cheque_bounced:${chequeId}`)).toBe(true)
  })

  it("contract expiring produces one row per stage the contract passes through", async () => {
    const contractId = randomUUID()
    // end_date exactly 30 days out → the 30-day stage fires, and only that one.
    await service(
      `insert into public.contracts
         (id, org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
          payment_frequency, deposit_baisa, status)
       values ($1, $2, $3, $4, $5, $6, 500000, 'monthly', 0, 'active')`,
      [contractId, world.a.id, world.a.unitId, world.a.tenant.entityId, isoDate(-300), isoDate(30)]
    )
    await generate()
    const rows = await forEntity(contractId)
    expect(rows).toHaveLength(3)
    expect(rows.every((r) => r.type === "contract_expiring")).toBe(true)
    expect(rows.every((r) => r.dedupe_key === `contract_expiring:${contractId}:30d`)).toBe(true)
    expect(rows[0].title_en).toBe("Contract expiring in 30 days")
  })

  it("unit vacant beyond 30 days, keyed by the vacancy date", async () => {
    const unitId = randomUUID()
    const vacantSince = isoDate(-45)
    await service(
      `insert into public.units
         (id, org_id, building_id, unit_number, status, vacant_since)
       values ($1, $2, $3, 'V-401', 'vacant', $4)`,
      [unitId, world.a.id, world.a.buildingId, vacantSince]
    )
    await generate()
    const rows = await forEntity(unitId)
    expect(rows).toHaveLength(3)
    expect(rows.every((r) => r.type === "unit_vacant")).toBe(true)
    expect(rows.every((r) => r.dedupe_key === `unit_vacant:${unitId}:${vacantSince}`)).toBe(true)
  })

  it("maintenance request raised", async () => {
    const requestId = randomUUID()
    await service(
      `insert into public.maintenance_requests
         (id, org_id, unit_id, title, priority, status)
       values ($1, $2, $3, 'Leaking pipe', 'urgent', 'open')`,
      [requestId, world.a.id, world.a.unitId]
    )
    await generate()
    const rows = await forEntity(requestId)
    expect(rows).toHaveLength(3)
    expect(rows.every((r) => r.type === "maintenance_raised")).toBe(true)
  })

  it("payment received", async () => {
    const paymentId = randomUUID()
    await service(
      `insert into public.payments
         (id, org_id, contract_id, amount_baisa, method, received_by)
       values ($1, $2, $3, 250000, 'cash', $4)`,
      [paymentId, world.a.id, world.a.contractId, world.a.staff.authId]
    )
    await generate()
    const rows = await forEntity(paymentId)
    expect(rows).toHaveLength(3)
    expect(rows.every((r) => r.type === "payment_received")).toBe(true)
    expect(rows.every((r) => r.dedupe_key === `payment_received:${paymentId}`)).toBe(true)
  })
})

describe("idempotency — the property the whole engine turns on", () => {
  it("running the sweep twice writes no second row and no re-send", async () => {
    const chequeId = randomUUID()
    await service(
      `insert into public.cheques
         (id, org_id, contract_id, cheque_number, amount_baisa, due_date, status)
       values ($1, $2, $3, $4, 500000, $5, 'pending')`,
      [chequeId, world.a.id, world.a.contractId, "CHQ-IDEMP", isoDate(7)]
    )

    await generate()
    const [{ count: after1 }] = await service<{ count: string }>(
      "select count(*)::text as count from public.notifications"
    )
    await generate()
    const [{ count: after2 }] = await service<{ count: string }>(
      "select count(*)::text as count from public.notifications"
    )

    expect(n(after2)).toBe(n(after1))
    // And the one cheque still has exactly its three rows, not six.
    expect(await forEntity(chequeId)).toHaveLength(3)
  })
})

describe("per-user email preferences", () => {
  it("a person may edit their own preferences", async () => {
    await asRole(world.db, staffActor(world.a.staff), (tx) =>
      tx.query(
        `update public.users set notification_email_prefs = $1 where id = $2`,
        [JSON.stringify({ payment_received: false }), world.a.staff.authId]
      )
    )
    const [row] = await service<{ notification_email_prefs: Record<string, boolean> }>(
      "select notification_email_prefs from public.users where id = $1",
      [world.a.staff.authId]
    )
    expect(row.notification_email_prefs.payment_received).toBe(false)
  })

  it("a person may not edit a colleague's preferences", async () => {
    // users_self_update's USING is `id = auth.uid()`, so a write aimed at a
    // colleague's row matches nothing and touches nothing — RETURNING proves the
    // update reached zero rows rather than the manager's.
    const affected = await asRole(world.db, staffActor(world.a.staff), (tx) =>
      tx.query(
        `update public.users set notification_email_prefs = $1 where id = $2 returning id`,
        [JSON.stringify({ payment_received: true }), world.a.manager.authId]
      )
    )
    expect(affected).toHaveLength(0)
  })

  it("the digest selection honours a switched-off type and the emailed_at flag", async () => {
    // A dedicated user with one type turned off, holding two fresh notifications.
    const userId = world.a.manager.authId
    await service("update public.users set notification_email_prefs = $1 where id = $2", [
      JSON.stringify({ payment_received: false }),
      userId,
    ])

    const keep = randomUUID()
    const drop = randomUUID()
    await service(
      `insert into public.notifications (id, org_id, user_id, type, title_en, title_ar, dedupe_key)
       values ($1, $2, $3, 'cheque_bounced', 'x', 'x', $4),
              ($5, $2, $3, 'payment_received', 'y', 'y', $6)`,
      [keep, world.a.id, userId, `digest-keep:${keep}`, drop, `digest-drop:${drop}`]
    )

    // Mirror the digest's selection: unread, un-emailed, and NOT switched off.
    const selectable = await service<{ id: string; type: string }>(
      `select nfy.id, nfy.type
         from public.notifications nfy
         join public.users u on u.id = nfy.user_id
        where nfy.user_id = $1
          and nfy.read_at is null
          and nfy.emailed_at is null
          and coalesce((u.notification_email_prefs ->> nfy.type)::boolean, true) = true
          and nfy.id in ($2, $3)`,
      [userId, keep, drop]
    )
    expect(selectable.map((r) => r.id)).toEqual([keep])

    // Once stamped emailed_at, the digest does not pick it again (no re-send).
    await service("update public.notifications set emailed_at = now() where id = $1", [keep])
    const again = await service<{ id: string }>(
      `select id from public.notifications
        where user_id = $1 and read_at is null and emailed_at is null and id = $2`,
      [userId, keep]
    )
    expect(again).toHaveLength(0)
  })
})

// Helper kept at the foot so the describes above read top-down.
function staffActor(actor: { authId: string; email: string }) {
  return { userId: actor.authId, email: actor.email }
}
