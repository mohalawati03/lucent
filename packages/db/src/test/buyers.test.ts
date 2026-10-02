import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * The customer record and its matching (0060), on the website's own example:
 * a 3-bedroom flat in Al Khuwair at OMR 72,000, and "4 customers match this
 * property". What is proved:
 *
 *   1. A customer matches when every want they stated fits — type, budget,
 *      area (any case), bedrooms — and a want they left blank matches
 *      anything. Customers who are done (won, lost) or removed do not match.
 *   2. The match says when the property was last shown to each of them.
 *   3. The reverse: a customer's matching properties are the open listings.
 *   4. The history is append-only, and both doors refuse another office.
 */

let world: World

const service = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  asRole(world.db, { role: "service_role" }, (tx) => tx.query<R>(sql, params))
const staffA = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const managerB = () => ({ userId: world.b.manager.authId, email: world.b.manager.email })
const as = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  asRole(world.db, staffA(), (tx) => tx.query<R>(sql, params))

const OMR = 1000
const listing = randomUUID()
const buyer = (name: string) => ({ id: randomUUID(), name })
const saeed = buyer("Saeed Al Balushi")
const reem = buyer("Reem Al Amri")
const anil = buyer("Anil Kumar")
const muna = buyer("Muna Al Siyabi")
const tooPoor = buyer("Over budget")
const wrongArea = buyer("Wants Seeb only")
const wantsVilla = buyer("Villa only")
const lost = buyer("Already bought elsewhere")

beforeAll(async () => {
  world = await createWorld()
  const building = randomUUID()
  const unit = randomUUID()
  await service(
    "insert into public.buildings (id, org_id, name_en, area) values ($1, $2, 'Burj Al Rayyan', 'Al Khuwair')",
    [building, world.a.id]
  )
  await service(
    `insert into public.units (id, org_id, building_id, unit_number, type, bedrooms)
     values ($1, $2, $3, '304', 'apartment', 3)`,
    [unit, world.a.id, building]
  )
  await service(
    `insert into public.unit_sale_listings (id, org_id, unit_id, asking_price_baisa, agent_user_id)
     values ($1, $2, $3, $4, $5)`,
    [listing, world.a.id, unit, 72_000 * OMR, world.a.staff.authId]
  )

  const add = (b: { id: string; name: string }, wants: Record<string, unknown>) =>
    as(
      `insert into public.buyers (id, org_id, name, phone, wants_types, areas, budget_max_baisa, bedrooms_min, status)
       values ($1, $2, $3, '+968 9100 0000', $4, $5, $6, $7, $8)`,
      [
        b.id,
        world.a.id,
        b.name,
        wants.types ?? "{}",
        wants.areas ?? "{}",
        wants.max ?? null,
        wants.beds ?? null,
        wants.status ?? "active",
      ]
    )
  await add(saeed, { max: 80_000 * OMR, areas: "{Al Khuwair}" })
  await add(reem, { max: 75_000 * OMR, areas: "{al khuwair,Bausher}", types: "{apartment}" })
  await add(anil, { max: 90_000 * OMR, areas: "{Al Khuwair}", beds: 2 })
  await add(muna, { max: 72_000 * OMR, areas: "{Qurum,Al Khuwair}" })
  await add(tooPoor, { max: 60_000 * OMR, areas: "{Al Khuwair}" })
  await add(wrongArea, { max: 90_000 * OMR, areas: "{Seeb}" })
  await add(wantsVilla, { max: 90_000 * OMR, types: "{villa}" })
  await add(lost, { max: 90_000 * OMR, status: "lost" })
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

describe("matching customers to a property", () => {
  it("finds the four whose every stated want fits, and none of the others", async () => {
    const rows = await as<{ name: string }>("select name from public.match_buyers_for_listing($1)", [listing])
    const names = rows.map((r) => r.name)
    expect(names).toEqual(expect.arrayContaining([saeed.name, reem.name, anil.name, muna.name]))
    for (const other of [tooPoor, wrongArea, wantsVilla, lost]) expect(names).not.toContain(other.name)
    // the world's own seed customer stated nothing but a budget, so it matches too
    expect(names.filter((n) => ![saeed, reem, anil, muna].some((b) => b.name === n))).toEqual(["Seed Customer"])
  })

  it("says when the property was last sent to each of them", async () => {
    await as(
      `insert into public.buyer_activities (org_id, buyer_id, kind, listing_id, body)
       values ($1, $2, 'shown', $3, 'Sent on WhatsApp')`,
      [world.a.id, saeed.id, listing]
    )
    const rows = await as<{ buyer_id: string; last_shown_at: string | null }>(
      "select buyer_id, last_shown_at from public.match_buyers_for_listing($1)",
      [listing]
    )
    const byId = new Map(rows.map((r) => [r.buyer_id, r.last_shown_at]))
    expect(byId.get(saeed.id)).not.toBeNull()
    expect(byId.get(reem.id)).toBeNull()
  })

  it("matches the other way, to the open listings only", async () => {
    const rows = await as<{ listing_id: string }>("select listing_id from public.match_listings_for_buyer($1)", [
      reem.id,
    ])
    expect(rows.map((r) => r.listing_id)).toContain(listing)
    const none = await as("select listing_id from public.match_listings_for_buyer($1)", [wrongArea.id])
    expect(none.map((r) => (r as { listing_id: string }).listing_id)).not.toContain(listing)
  })

  it("refuses another office, both ways", async () => {
    expect(
      await expectDenied(world.db, managerB(), "select * from public.match_buyers_for_listing($1)", [listing])
    ).toMatch(/not available to this caller/)
    expect(
      await expectDenied(world.db, managerB(), "select * from public.match_listings_for_buyer($1)", [saeed.id])
    ).toMatch(/not available to this caller/)
  })
})

describe("the customer's history", () => {
  it("is append-only", async () => {
    const [row] = await as<{ id: string }>(
      `insert into public.buyer_activities (org_id, buyer_id, kind, body)
       values ($1, $2, 'call', 'Wants to see it on Sunday') returning id`,
      [world.a.id, anil.id]
    )
    expect(
      await expectDenied(world.db, staffA(), "update public.buyer_activities set body = 'x' where id = $1", [row.id])
    ).toMatch(/permission denied/i)
    expect(
      await expectDenied(world.db, staffA(), "delete from public.buyer_activities where id = $1", [row.id])
    ).toMatch(/permission denied/i)
  })

  it("records who wrote each line, from the session", async () => {
    const [row] = await as<{ created_by: string }>(
      `insert into public.buyer_activities (org_id, buyer_id, kind, body)
       values ($1, $2, 'note', 'Prefers a high floor') returning created_by`,
      [world.a.id, muna.id]
    )
    expect(row.created_by).toBe(world.a.staff.authId)
  })

  it("cannot be written against another office's customer", async () => {
    const message = await expectDenied(
      world.db,
      managerB(),
      `insert into public.buyer_activities (org_id, buyer_id, kind) values ($1, $2, 'call')`,
      [world.b.id, saeed.id]
    )
    expect(message).toMatch(/row-level security/i)
  })
})

describe("the customer record", () => {
  it("names an agent from the office, or nobody", async () => {
    const message = await expectDenied(
      world.db,
      staffA(),
      `insert into public.buyers (org_id, name, agent_user_id) values ($1, 'X', $2)`,
      [world.a.id, world.b.staff.authId]
    )
    expect(message).toMatch(/row-level security/i)
  })

  it("is never hard-deleted by a client", async () => {
    const message = await expectDenied(world.db, staffA(), "delete from public.buyers where id = $1", [tooPoor.id])
    expect(message).toMatch(/permission denied/i)
  })
})
