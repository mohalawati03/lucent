import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * The public listings website's three doors (0061). What is proved:
 *
 *   1. Only the office's own published, open listings are shown — never a
 *      draft, a withdrawn or sold listing, or another office's.
 *   2. Nothing about the owner, the buyer, offers or commission leaves: the
 *      columns are named, so a new one cannot slip out.
 *   3. A tenanted listing shows its yield; the agent is shown so a buyer can
 *      reach them.
 *   4. An enquiry files the customer once (by phone, however typed), writes the
 *      enquiry into their history and tells the listing's agent — or the
 *      managers when it has none — and is refused for a listing not open.
 *   5. No client token, signed in or not, can call any of them.
 */

let world: World

const service = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  asRole(world.db, { role: "service_role" }, (tx) => tx.query<R>(sql, params))

const building = randomUUID()
const tenanted = { unit: randomUUID(), listing: randomUUID() }
const vacant = { unit: randomUUID(), listing: randomUUID() }
const draft = { unit: randomUUID(), listing: randomUUID() }
const withdrawn = { unit: randomUUID(), listing: randomUUID() }
const noAgent = { unit: randomUUID(), listing: randomUUID() }

const numberOf = async (listing: string) =>
  (await service<{ sale_number: string }>("select sale_number from public.unit_sale_listings where id = $1", [listing]))[0]
    .sale_number

beforeAll(async () => {
  world = await createWorld()
  const org = world.a.id
  await service("insert into public.buildings (id, org_id, name_en, area, governorate) values ($1, $2, 'Qurum Heights', 'Qurum', 'Muscat')", [
    building,
    org,
  ])
  for (const [u, beds] of [
    [tenanted.unit, 2],
    [vacant.unit, 3],
    [draft.unit, 1],
    [withdrawn.unit, 1],
    [noAgent.unit, 4],
  ] as const) {
    await service(
      `insert into public.units (id, org_id, building_id, unit_number, type, bedrooms, status)
       values ($1, $2, $3, $4, 'apartment', $5, 'vacant')`,
      [u, org, building, `Q-${u.slice(0, 4)}`, beds]
    )
  }
  // the tenanted one is let at 500 OMR a month
  const tenant = randomUUID()
  await service("insert into public.tenants (id, org_id, name_en) values ($1, $2, 'Sitting Tenant')", [tenant, org])
  await service(
    `insert into public.contracts (org_id, unit_id, tenant_id, start_date, end_date, rent_baisa, status)
     values ($1, $2, $3, current_date - 100, current_date + 265, 500000, 'active')`,
    [org, tenanted.unit, tenant]
  )
  const list = (l: { unit: string; listing: string }, extra: { published: boolean; agent: string | null; price: number }) =>
    service(
      `insert into public.unit_sale_listings
         (id, org_id, unit_id, asking_price_baisa, agent_user_id, published, title_en, title_ar, commission_percent, notes)
       values ($1, $2, $3, $4, $5, $6, 'A flat in Qurum', 'شقة في القرم', 2.5, 'Owner wants a quick sale')`,
      [l.listing, org, l.unit, extra.price, extra.agent, extra.published]
    )
  await list(tenanted, { published: true, agent: world.a.staff.authId, price: 100_000_000 })
  await list(vacant, { published: true, agent: world.a.staff.authId, price: 72_000_000 })
  await list(draft, { published: false, agent: world.a.staff.authId, price: 50_000_000 })
  await list(withdrawn, { published: true, agent: world.a.staff.authId, price: 50_000_000 })
  await list(noAgent, { published: true, agent: null, price: 90_000_000 })
  await service("update public.unit_sale_listings set status = 'withdrawn' where id = $1", [withdrawn.listing])
  await service(
    "insert into public.unit_photos (org_id, unit_id, path, position) values ($1, $2, $3, 1), ($1, $2, $4, 0)",
    [org, vacant.unit, `${org}/${vacant.unit}/second.jpg`, `${org}/${vacant.unit}/cover.jpg`]
  )
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

describe("the listings page", () => {
  it("shows the office's published, open listings and nothing else", async () => {
    const rows = await service<{ listing_id: string }>("select listing_id from public.public_listings($1)", [world.a.id])
    const ids = rows.map((r) => r.listing_id)
    expect(ids).toEqual(expect.arrayContaining([tenanted.listing, vacant.listing, noAgent.listing]))
    expect(ids).not.toContain(draft.listing)
    expect(ids).not.toContain(withdrawn.listing)
    const other = await service<{ listing_id: string }>("select listing_id from public.public_listings($1)", [world.b.id])
    expect(other.map((r) => r.listing_id)).not.toContain(vacant.listing)
  })

  it("names exactly the columns a stranger may see", async () => {
    const [row] = await service<Record<string, unknown>>("select * from public.public_listings($1) limit 1", [world.a.id])
    expect(Object.keys(row).sort()).toEqual(
      [
        "listing_id", "sale_number", "status", "title_en", "title_ar", "asking_price_baisa", "unit_type",
        "bedrooms", "bathrooms", "area_sqm", "area", "governorate", "cover_path", "photo_count",
        "yield_percent", "published_at",
      ].sort()
    )
  })

  it("shows a tenanted listing's yield, and the cover photo first", async () => {
    const rows = await service<{ listing_id: string; yield_percent: string | null; cover_path: string | null }>(
      "select listing_id, yield_percent::text, cover_path from public.public_listings($1)",
      [world.a.id]
    )
    const byId = new Map(rows.map((r) => [r.listing_id, r]))
    // 500 OMR x 12 over 100,000 OMR
    expect(Number(byId.get(tenanted.listing)?.yield_percent)).toBe(6)
    expect(byId.get(vacant.listing)?.yield_percent).toBeNull()
    expect(byId.get(vacant.listing)?.cover_path).toBe(`${world.a.id}/${vacant.unit}/cover.jpg`)
  })
})

describe("one listing", () => {
  it("carries its photos and its agent, and never the owner, offers, commission or notes", async () => {
    const [row] = await service<{ public_listing: Record<string, unknown> }>(
      "select public.public_listing($1, $2)",
      [world.a.id, await numberOf(vacant.listing)]
    )
    const listing = row.public_listing
    expect((listing.photos as { path: string }[]).map((p) => p.path)).toEqual([
      `${world.a.id}/${vacant.unit}/cover.jpg`,
      `${world.a.id}/${vacant.unit}/second.jpg`,
    ])
    expect((listing.agent as { name: string }).name).toBe(world.a.staff.name)
    const text = JSON.stringify(listing)
    expect(text).not.toMatch(/Owner wants a quick sale|commission|buyer_owner|offer/i)
  })

  it("is nothing for a draft, or for another office's number", async () => {
    const [row] = await service<{ public_listing: unknown }>("select public.public_listing($1, $2)", [
      world.a.id,
      await numberOf(draft.listing),
    ])
    expect(row.public_listing).toBeNull()
    const [foreign] = await service<{ public_listing: unknown }>("select public.public_listing($1, $2)", [
      world.b.id,
      await numberOf(vacant.listing),
    ])
    expect(foreign.public_listing).toBeNull()
  })
})

describe("an enquiry", () => {
  const enquire = (listing: string, name: string, phone: string) =>
    service<{ submit_listing_enquiry: string }>(
      "select public.submit_listing_enquiry($1, $2, $3, $4, 'Is it still available?')",
      [world.a.id, listing, name, phone]
    ).then((rows) => rows[0].submit_listing_enquiry)

  it("files the customer, writes the enquiry, and tells the listing's agent", async () => {
    const buyerId = await enquire(vacant.listing, "Khalfan Al Harthy", "+968 9123 4567")
    const [buyer] = await service<{ source: string; agent_user_id: string }>(
      "select source, agent_user_id from public.buyers where id = $1",
      [buyerId]
    )
    expect(buyer).toEqual({ source: "website", agent_user_id: world.a.staff.authId })
    const history = await service<{ kind: string; listing_id: string }>(
      "select kind, listing_id from public.buyer_activities where buyer_id = $1",
      [buyerId]
    )
    expect(history).toEqual([{ kind: "enquiry", listing_id: vacant.listing }])
    const told = await service<{ user_id: string }>(
      "select user_id from public.notifications where type = 'listing_enquiry' and entity_id = $1",
      [buyerId]
    )
    expect(told.map((r) => r.user_id)).toEqual([world.a.staff.authId])
  })

  it("finds a returning customer by phone, however it is typed", async () => {
    const first = await enquire(tenanted.listing, "Muna", "9876 5432")
    const second = await enquire(vacant.listing, "Muna Al Kindi", "98765432")
    expect(second).toBe(first)
    const [count] = await service<{ c: number }>(
      "select count(*)::int as c from public.buyer_activities where buyer_id = $1",
      [first]
    )
    expect(n(count.c)).toBe(2)
  })

  it("tells the managers when the listing has no agent", async () => {
    const buyerId = await enquire(noAgent.listing, "Walk-in Buyer", "+968 9555 0000")
    const told = await service<{ user_id: string }>(
      "select user_id from public.notifications where type = 'listing_enquiry' and entity_id = $1",
      [buyerId]
    )
    expect(told.map((r) => r.user_id).sort()).toEqual([world.a.owner.authId, world.a.manager.authId].sort())
  })

  it("is refused for a listing that is not open, and without a name and phone", async () => {
    expect(
      await expectDenied(world.db, { role: "service_role" }, "select public.submit_listing_enquiry($1, $2, 'A', '91234567', null)", [
        world.a.id,
        draft.listing,
      ])
    ).toMatch(/not open for enquiries/)
    expect(
      await expectDenied(world.db, { role: "service_role" }, "select public.submit_listing_enquiry($1, $2, '', '91234567', null)", [
        world.a.id,
        vacant.listing,
      ])
    ).toMatch(/name and a phone/)
  })
})

describe("who may call the doors", () => {
  it("is the site's server alone: no client token, signed in or not", async () => {
    for (const actor of [{ role: "anon" as const }, { userId: world.a.manager.authId, email: world.a.manager.email }]) {
      for (const sql of [
        "select * from public.public_listings($1)",
        "select public.public_listing($1, 'SALE-0001')",
        "select public.submit_listing_enquiry($1, $1, 'A', '91234567', null)",
      ]) {
        expect(await expectDenied(world.db, actor, sql, [world.a.id])).toMatch(/permission denied/i)
      }
    }
  })
})
