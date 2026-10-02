import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * 0063 — two rules the demo office surfaced.
 *
 *   1. A property listed on its own (a 'standalone' site, 0059) is stock for
 *      sale, not a rental vacancy: it never raises the vacant-for-30-days
 *      alert, never counts in the Overview's occupancy or the vacancy queue —
 *      and it still counts toward the bill, because the pricing page's active
 *      unit includes "listed for sale".
 *   2. A listing photo's path is unique within an office, not across Lucent:
 *      a visitor's copy of the demo points at the template's files.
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

const isoDate = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10)

const site = async (kind: "building" | "standalone"): Promise<{ buildingId: string; unitId: string }> => {
  const buildingId = randomUUID()
  const unitId = randomUUID()
  await service("insert into public.buildings (id, org_id, name_en, kind) values ($1, $2, $3, $4)", [
    buildingId,
    world.a.id,
    `${kind} ${buildingId.slice(0, 6)}`,
    kind,
  ])
  await service(
    `insert into public.units (id, org_id, building_id, unit_number, type, status, vacant_since)
     values ($1, $2, $3, $4, 'villa', 'vacant', $5)`,
    [unitId, world.a.id, buildingId, `V-${unitId.slice(0, 6)}`, isoDate(-60)]
  )
  return { buildingId, unitId }
}

const vacancyAlerts = (unitId: string) =>
  service<{ c: number }>(
    "select count(*)::int as c from public.notifications where entity_id = $1 and type = 'unit_vacant'",
    [unitId]
  ).then((rows) => n(rows[0].c))

describe("a property listed on its own is not a rental vacancy", () => {
  it("raises no vacancy alert, while a vacant flat in a building still does", async () => {
    const forSale = await site("standalone")
    const rental = await site("building")
    await service("select public.generate_notifications()")
    expect(await vacancyAlerts(forSale.unitId)).toBe(0)
    expect(await vacancyAlerts(rental.unitId)).toBeGreaterThan(0)
  })

  it("stays out of the Overview's occupancy and the vacancy queue", async () => {
    const before = await (async () => {
      await service("select public.refresh_dashboard_metrics($1)", [world.a.id])
      const [m] = await service<{ total_units: number }>(
        "select total_units from public.dashboard_org_metrics where org_id = $1",
        [world.a.id]
      )
      const [q] = await asRole(world.db, { userId: world.a.manager.authId, email: world.a.manager.email }, (tx) =>
        tx.query<{ units_vacant: number }>("select units_vacant from public.dashboard_queue_counts()")
      )
      return { total: n(m.total_units), queue: n(q.units_vacant) }
    })()

    await site("standalone")

    await service("select public.refresh_dashboard_metrics($1)", [world.a.id])
    const [after] = await service<{ total_units: number }>(
      "select total_units from public.dashboard_org_metrics where org_id = $1",
      [world.a.id]
    )
    const [queue] = await asRole(world.db, { userId: world.a.manager.authId, email: world.a.manager.email }, (tx) =>
      tx.query<{ units_vacant: number }>("select units_vacant from public.dashboard_queue_counts()")
    )
    expect(n(after.total_units)).toBe(before.total)
    expect(n(queue.units_vacant)).toBe(before.queue)
  })

  it("still counts toward the bill, as a unit listed for sale", async () => {
    const { unitId } = await site("standalone")
    const future = new Date(Date.now() + 80 * 86_400_000).toISOString()
    await service("select public.take_unit_snapshot($1::timestamptz)", [future])
    const [snapshot] = await service<{ unit_count: number }>(
      "select unit_count from public.unit_count_snapshots where org_id = $1 and counted_at = $2::timestamptz",
      [world.a.id, future]
    )
    const [expected] = await service<{ c: number }>(
      `select count(*)::int as c from public.units
        where org_id = $1 and deleted_at is null and archived_at is null
          and type::text not in ('billboard', 'parking', 'antenna', 'atm', 'vending')`,
      [world.a.id]
    )
    expect(n(snapshot.unit_count)).toBe(n(expected.c))
    const [mine] = await service<{ c: number }>("select count(*)::int as c from public.units where id = $1", [unitId])
    expect(n(mine.c)).toBe(1)
  })
})

describe("a whole building's own rent is its yield", () => {
  it("falls back to the building's annual rent when no single contract covers it", async () => {
    const buildingId = randomUUID()
    const unitId = randomUUID()
    await service("insert into public.buildings (id, org_id, name_en, kind) values ($1, $2, 'Ruwi block', 'standalone')", [
      buildingId,
      world.a.id,
    ])
    await service(
      `insert into public.units (id, org_id, building_id, unit_number, type, status, attributes)
       values ($1, $2, $3, 'Building', 'building', 'occupied', $4::jsonb)`,
      [unitId, world.a.id, buildingId, JSON.stringify({ floors: 4, annual_income_omr: 54000 })]
    )
    const [plain] = await service<{ y: string | null }>("select app.listing_yield_percent($1, $2) as y", [
      unitId,
      720_000_000,
    ])
    expect(Number(plain.y)).toBe(7.5)

    // A villa's stray figure is not a rent roll: only a whole building reads it.
    const villa = randomUUID()
    await service(
      `insert into public.units (id, org_id, building_id, unit_number, type, status, attributes)
       values ($1, $2, $3, 'Villa', 'villa', 'vacant', $4::jsonb)`,
      [villa, world.a.id, buildingId, JSON.stringify({ annual_income_omr: 54000 })]
    )
    const [none] = await service<{ y: string | null }>("select app.listing_yield_percent($1, $2) as y", [
      villa,
      720_000_000,
    ])
    expect(none.y).toBeNull()
  })
})

describe("a listing photo's path is unique within an office", () => {
  it("lets two offices hold the same path, but not one office twice", async () => {
    const path = `${world.a.id}/${world.a.unitId}/${randomUUID()}.jpg`
    await service("insert into public.unit_photos (org_id, unit_id, path) values ($1, $2, $3)", [
      world.a.id,
      world.a.unitId,
      path,
    ])
    await service("insert into public.unit_photos (org_id, unit_id, path) values ($1, $2, $3)", [
      world.b.id,
      world.b.unitId,
      path,
    ])
    await expect(
      service("insert into public.unit_photos (org_id, unit_id, path) values ($1, $2, $3)", [
        world.a.id,
        world.a.unitId,
        path,
      ])
    ).rejects.toThrow(/duplicate key|unique/i)
  })
})
