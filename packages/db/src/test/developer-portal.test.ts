import { createHash, randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * The developer portal (0062), on the website's own story: a ten-floor tower,
 * the office selling and the developer selling too. What is proved:
 *
 *   1. A developer's login is a portal invitation a property manager issues
 *      and the addressee alone redeems — and it adds a login, never replaces
 *      one. Staff cannot issue it.
 *   2. The developer sees the buildings shared with them and nothing else:
 *      unit availability, and the asking price only when the office says so.
 *      They hold no row access to any table.
 *   3. Their move lands on the grid at once, logged as theirs; a sale withdraws
 *      the office's open listing and tells its agent.
 *   4. A unit the office sold through Lucent stays sold; a building not shared
 *      — or another office's — is refused; a revoked login sees nothing.
 */

let world: World

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex")
const service = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  asRole(world.db, { role: "service_role" }, (tx) => tx.query<R>(sql, params))
const managerA = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const staffA = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const as = <R = Record<string, unknown>>(actor: { userId: string; email: string }, sql: string, params: unknown[] = []) =>
  asRole(world.db, actor, (tx) => tx.query<R>(sql, params))

const tower = randomUUID()
const notShared = randomUUID()
const developerId = randomUUID()
const dev = { authId: randomUUID(), email: "site.engineer@burjdevelopers.om" }
const devActor = () => ({ userId: dev.authId, email: dev.email })
const flat304 = randomUUID()
const flat305 = randomUUID()
const soldThroughOffice = randomUUID()
const hiddenFlat = randomUUID()
const listing304 = randomUUID()

beforeAll(async () => {
  world = await createWorld()
  const org = world.a.id
  await service("insert into public.buildings (id, org_id, name_en, area) values ($1, $2, 'Burj Al Rayyan', 'Al Khuwair'), ($3, $2, 'Not Shared Tower', 'Ruwi')", [
    tower,
    org,
    notShared,
  ])
  await service(
    `insert into public.units (id, org_id, building_id, unit_number, floor, type, bedrooms)
     values ($1, $5, $6, '304', 3, 'apartment', 2), ($2, $5, $6, '305', 3, 'apartment', 3),
            ($3, $5, $6, '306', 3, 'apartment', 3), ($4, $5, $7, '101', 1, 'apartment', 2)`,
    [flat304, flat305, soldThroughOffice, hiddenFlat, org, tower, notShared]
  )
  await service(
    `insert into public.unit_sale_listings (id, org_id, unit_id, asking_price_baisa, agent_user_id)
     values ($1, $2, $3, 72000000, $4)`,
    [listing304, org, flat304, world.a.staff.authId]
  )
  await service(
    "update public.units set sold_at = now(), availability = 'sold' where id = $1",
    [soldThroughOffice]
  )

  // The manager adds the developer, shares the tower, and invites the engineer.
  await as(managerA(), "insert into public.developers (id, org_id, name_en) values ($1, $2, 'Burj Developers')", [
    developerId,
    org,
  ])
  await as(managerA(), "insert into public.developer_buildings (org_id, developer_id, building_id) values ($1, $2, $3)", [
    org,
    developerId,
    tower,
  ])
  const [minted] = await as<{ token: string }>(
    managerA(),
    "select token from public.create_invitation('developer_portal', $1, null, $2)",
    [dev.email, developerId]
  )
  await world.db.query("insert into auth.users (id, email) values ($1, $2)", [dev.authId, dev.email])
  await service("select public.accept_invitation($1, $2, 'Hilal, site engineer')", [sha256(minted.token), dev.authId])
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

describe("the developer's login", () => {
  it("is added by redeeming the manager's invitation", async () => {
    const rows = await service<{ developer_id: string; name: string }>(
      "select developer_id, name from public.developer_members where portal_user_id = $1",
      [dev.authId]
    )
    expect(rows).toEqual([{ developer_id: developerId, name: "Hilal, site engineer" }])
  })

  it("cannot be issued by staff", async () => {
    const message = await expectDenied(
      world.db,
      staffA(),
      "select public.create_invitation('developer_portal', 'someone@x.om', null, $1)",
      [developerId]
    )
    expect(message).toMatch(/you may not issue/i)
  })

  it("adds a second person's login without touching the first", async () => {
    const second = { authId: randomUUID(), email: "sales@burjdevelopers.om" }
    const [minted] = await as<{ token: string }>(
      managerA(),
      "select token from public.create_invitation('developer_portal', $1, null, $2)",
      [second.email, developerId]
    )
    await world.db.query("insert into auth.users (id, email) values ($1, $2)", [second.authId, second.email])
    await service("select public.accept_invitation($1, $2, 'Sales desk')", [sha256(minted.token), second.authId])
    const [count] = await service<{ c: number }>(
      "select count(*)::int as c from public.developer_members where developer_id = $1",
      [developerId]
    )
    expect(n(count.c)).toBe(2)
  })
})

describe("what the developer sees", () => {
  it("is the shared tower and its counts, and no other building", async () => {
    const [row] = await as<{ developer_portal_home: { buildings: { id: string; units: number; sold: number }[] } }>(
      devActor(),
      "select public.developer_portal_home()"
    )
    const buildings = row.developer_portal_home.buildings
    expect(buildings.map((b) => b.id)).toEqual([tower])
    expect(buildings[0]).toMatchObject({ units: 3, sold: 1 })
  })

  it("is availability without prices, until the office shows them", async () => {
    const grid = () =>
      as<{ unit_number: string; availability: string; asking_price_baisa: number | null }>(
        devActor(),
        "select unit_number, availability, asking_price_baisa from public.developer_grid($1)",
        [tower]
      )
    const before = await grid()
    expect(before.map((r) => [r.unit_number, r.availability])).toEqual([
      ["304", "available"],
      ["305", "available"],
      ["306", "sold"],
    ])
    expect(before.every((r) => r.asking_price_baisa === null)).toBe(true)

    await as(managerA(), "update public.developers set show_prices = true where id = $1", [developerId])
    const after = await grid()
    expect(n(after.find((r) => r.unit_number === "304")?.asking_price_baisa)).toBe(72000000)
    await as(managerA(), "update public.developers set show_prices = false where id = $1", [developerId])
  })

  it("never includes a row of any table", async () => {
    for (const table of ["units", "buildings", "unit_sale_listings", "buyers", "tenants", "developers"]) {
      const rows = await as(devActor(), `select id from public.${table}`)
      expect(rows, table).toHaveLength(0)
    }
  })

  it("is refused for a building not shared, and to someone who is no developer", async () => {
    expect(await expectDenied(world.db, devActor(), "select * from public.developer_grid($1)", [notShared])).toMatch(
      /not shared with this login/
    )
    expect(
      await expectDenied(world.db, devActor(), "select * from public.developer_grid($1)", [world.b.buildingId])
    ).toMatch(/not shared with this login/)
    expect(await expectDenied(world.db, managerA(), "select public.developer_portal_home()")).toMatch(
      /not a developer/
    )
  })
})

describe("a move the developer makes", () => {
  it("is logged as theirs, withdraws the office's listing and tells its agent", async () => {
    await as(devActor(), "select public.developer_set_availability($1, 'sold', 'Sold to a walk-in last week')", [
      flat304,
    ])
    const [unit] = await service<{ availability: string }>("select availability from public.units where id = $1", [
      flat304,
    ])
    expect(unit.availability).toBe("sold")

    const [log] = await service<{ changed_by: string; changed_by_kind: string; developer_id: string }>(
      "select changed_by, changed_by_kind, developer_id from public.unit_availability_log where unit_id = $1",
      [flat304]
    )
    expect(log).toEqual({ changed_by: dev.authId, changed_by_kind: "developer", developer_id: developerId })

    const [listing] = await service<{ status: string }>("select status from public.unit_sale_listings where id = $1", [
      listing304,
    ])
    expect(listing.status).toBe("withdrawn")

    const told = await service<{ user_id: string }>(
      "select user_id from public.notifications where type = 'availability_changed' and entity_id = $1",
      [flat304]
    )
    expect(told.map((r) => r.user_id)).toEqual([world.a.staff.authId])
  })

  it("shows up in the record, with who made it", async () => {
    const rows = await as<{ unit_number: string; changed_by_name: string; to_status: string }>(
      devActor(),
      "select unit_number, changed_by_name, to_status from public.developer_recent_changes($1)",
      [tower]
    )
    expect(rows[0]).toEqual({ unit_number: "304", changed_by_name: "Hilal, site engineer", to_status: "sold" })
  })

  it("cannot unsell a unit the office sold through Lucent, or touch a building not shared", async () => {
    expect(
      await expectDenied(world.db, devActor(), "select public.developer_set_availability($1, 'available', null)", [
        soldThroughOffice,
      ])
    ).toMatch(/stays sold/)
    expect(
      await expectDenied(world.db, devActor(), "select public.developer_set_availability($1, 'reserved', null)", [
        hiddenFlat,
      ])
    ).toMatch(/not in a building shared/)
    expect(
      await expectDenied(world.db, managerA(), "select public.developer_set_availability($1, 'reserved', null)", [
        flat305,
      ])
    ).toMatch(/not in a building shared/)
    expect(
      await expectDenied(world.db, devActor(), "select public.developer_set_availability($1, 'gone', null)", [flat305])
    ).toMatch(/available, reserved or sold/)
  })
})

describe("a revoked login", () => {
  it("sees nothing at all", async () => {
    await as(managerA(), "delete from public.developer_members where portal_user_id = $1", [dev.authId])
    expect(await expectDenied(world.db, devActor(), "select public.developer_portal_home()")).toMatch(/not a developer/)
    expect(await expectDenied(world.db, devActor(), "select * from public.developer_grid($1)", [tower])).toMatch(
      /not shared with this login/
    )
  })
})
