import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * The sales module, office side (0059). What is proved:
 *
 *   1. AGENTS. Staff list a property for themselves; a manager may name any
 *      colleague but no one from another office. Everyone sees a listing; only
 *      its agent (or a manager) edits it, and an agent cannot hand it away.
 *   2. AVAILABILITY. Every move — the office's own, an accepted offer, a sale,
 *      a withdrawn listing — lands in unit_availability_log, from what to
 *      what and by whom. A unit sold elsewhere withdraws the office's open
 *      listing; one sold through Lucent stays sold.
 *   3. COMMISSIONS. Completing a sale books the commission, split exactly
 *      between the listing and the closing agent, or wholly to one agent; an
 *      agent sees their own shares, a manager the office's; only a manager
 *      settles them.
 *   4. PHOTOS. A photo is pinned under its own office and unit, its uploader
 *      is recorded from the session, and a listed property's photos are its
 *      agent's (or a manager's) to change.
 *   5. Every door refuses another office.
 */

let world: World

const service = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  asRole(world.db, { role: "service_role" }, (tx) => tx.query<R>(sql, params))

const staffA = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const managerA = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const managerB = () => ({ userId: world.b.manager.authId, email: world.b.manager.email })
const as = <R = Record<string, unknown>>(
  actor: { userId: string; email: string },
  sql: string,
  params: unknown[] = []
) => asRole(world.db, actor, (tx) => tx.query<R>(sql, params))

const newUnit = async (): Promise<string> => {
  const id = randomUUID()
  await service(
    `insert into public.units (id, org_id, building_id, unit_number, type, status)
     values ($1, $2, $3, $4, 'apartment', 'vacant')`,
    [id, world.a.id, world.a.buildingId, `S-${id.slice(0, 6)}`]
  )
  return id
}

const availabilityOf = async (unitId: string) =>
  (await service<{ availability: string }>("select availability from public.units where id = $1", [unitId]))[0]
    .availability

const logOf = (unitId: string) =>
  service<{ from_status: string; to_status: string; changed_by: string | null; changed_by_kind: string }>(
    `select from_status, to_status, changed_by, changed_by_kind
       from public.unit_availability_log where unit_id = $1 order by created_at, id`,
    [unitId]
  )

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

describe("agents", () => {
  it("lets staff list a property for themselves, and only for themselves", async () => {
    const unitId = await newUnit()
    const [row] = await as<{ agent_user_id: string }>(
      staffA(),
      `insert into public.unit_sale_listings (org_id, unit_id, asking_price_baisa, agent_user_id)
       values ($1, $2, 50000000, $3) returning agent_user_id`,
      [world.a.id, unitId, world.a.staff.authId]
    )
    expect(row.agent_user_id).toBe(world.a.staff.authId)

    const message = await expectDenied(
      world.db,
      staffA(),
      `insert into public.unit_sale_listings (org_id, unit_id, asking_price_baisa, agent_user_id)
       values ($1, $2, 50000000, $3)`,
      [world.a.id, await newUnit(), world.a.manager.authId]
    )
    expect(message).toMatch(/row-level security/i)
  })

  it("lets a manager name a colleague, but nobody from another office", async () => {
    await as(
      managerA(),
      `insert into public.unit_sale_listings (org_id, unit_id, asking_price_baisa, agent_user_id)
       values ($1, $2, 50000000, $3)`,
      [world.a.id, await newUnit(), world.a.staff.authId]
    )
    const message = await expectDenied(
      world.db,
      managerA(),
      `insert into public.unit_sale_listings (org_id, unit_id, asking_price_baisa, agent_user_id)
       values ($1, $2, 50000000, $3)`,
      [world.a.id, await newUnit(), world.b.staff.authId]
    )
    expect(message).toMatch(/row-level security/i)
  })

  it("shows everyone a listing, lets only its agent edit it, and never hand it away", async () => {
    const listing = randomUUID()
    await service(
      `insert into public.unit_sale_listings (id, org_id, unit_id, asking_price_baisa, agent_user_id)
       values ($1, $2, $3, 60000000, $4)`,
      [listing, world.a.id, await newUnit(), world.a.manager.authId]
    )
    // staff see it…
    expect(await as(staffA(), "select id from public.unit_sale_listings where id = $1", [listing])).toHaveLength(1)
    // …but their edit reaches no row (the update policy admits only its agent)
    await as(staffA(), "update public.unit_sale_listings set asking_price_baisa = 1 where id = $1", [listing])
    const [after] = await service<{ asking_price_baisa: number }>(
      "select asking_price_baisa from public.unit_sale_listings where id = $1",
      [listing]
    )
    expect(n(after.asking_price_baisa)).toBe(60000000)

    // The agent edits their own; reassigning it is refused.
    const mine = randomUUID()
    await service(
      `insert into public.unit_sale_listings (id, org_id, unit_id, asking_price_baisa, agent_user_id)
       values ($1, $2, $3, 60000000, $4)`,
      [mine, world.a.id, await newUnit(), world.a.staff.authId]
    )
    await as(staffA(), "update public.unit_sale_listings set asking_price_baisa = 58000000 where id = $1", [mine])
    const handAway = await expectDenied(
      world.db,
      staffA(),
      "update public.unit_sale_listings set agent_user_id = $2 where id = $1",
      [mine, world.a.manager.authId]
    )
    expect(handAway).toMatch(/row-level security/i)
  })
})

describe("availability", () => {
  it("records the office's own move, by whom", async () => {
    const unitId = await newUnit()
    await as(staffA(), "select public.set_unit_availability($1, 'reserved', 'Deposit taken')", [unitId])
    expect(await availabilityOf(unitId)).toBe("reserved")
    expect(await logOf(unitId)).toEqual([
      { from_status: "available", to_status: "reserved", changed_by: world.a.staff.authId, changed_by_kind: "office" },
    ])
  })

  it("is refused to another office, and for a status that does not exist", async () => {
    const unitId = await newUnit()
    const foreign = await expectDenied(world.db, managerB(), "select public.set_unit_availability($1, 'sold', null)", [
      unitId,
    ])
    expect(foreign).toMatch(/not available to this caller/)
    const unknown = await expectDenied(world.db, staffA(), "select public.set_unit_availability($1, 'gone', null)", [
      unitId,
    ])
    expect(unknown).toMatch(/available, reserved or sold/)
    expect(await availabilityOf(unitId)).toBe("available")
    expect(await logOf(unitId)).toHaveLength(0)
  })

  it("withdraws the office's open listing when the unit is sold elsewhere", async () => {
    const unitId = await newUnit()
    const listing = randomUUID()
    await service(
      `insert into public.unit_sale_listings (id, org_id, unit_id, asking_price_baisa, agent_user_id)
       values ($1, $2, $3, 45000000, $4)`,
      [listing, world.a.id, unitId, world.a.staff.authId]
    )
    await as(staffA(), "select public.set_unit_availability($1, 'sold', 'Sold by the developer')", [unitId])
    const [row] = await service<{ status: string }>("select status from public.unit_sale_listings where id = $1", [
      listing,
    ])
    expect(row.status).toBe("withdrawn")
  })

  it("reserves on an accepted offer, and gives the reservation back when the listing is withdrawn", async () => {
    const unitId = await newUnit()
    const listing = randomUUID()
    const offer = randomUUID()
    await service(
      `insert into public.unit_sale_listings (id, org_id, unit_id, asking_price_baisa, agent_user_id)
       values ($1, $2, $3, 45000000, $4)`,
      [listing, world.a.id, unitId, world.a.staff.authId]
    )
    await service(
      `insert into public.unit_sale_offers (id, org_id, listing_id, offer_amount_baisa, offered_at)
       values ($1, $2, $3, 44000000, current_date)`,
      [offer, world.a.id, listing]
    )
    await as(staffA(), "select public.accept_sale_offer($1)", [offer])
    expect(await availabilityOf(unitId)).toBe("reserved")

    // staff who are not its agent cannot take it off the market; its agent can
    expect(
      await expectDenied(world.db, managerB(), 'select public.withdraw_sale_listing($1)', [listing])
    ).toMatch(/not open, or not yours/)
    await as(staffA(), 'select public.withdraw_sale_listing($1)', [listing])
    expect(await availabilityOf(unitId)).toBe("available")
    expect((await logOf(unitId)).map((r) => `${r.to_status}:${r.changed_by_kind}`)).toEqual([
      "reserved:office",
      "available:system",
    ])
  })
})

describe("commissions", () => {
  const sellWith = async (opts: { agent: string; closer: string | null; commission: number; price: number }) => {
    const unitId = await newUnit()
    const listing = randomUUID()
    await service(
      `insert into public.unit_sale_listings
         (id, org_id, unit_id, asking_price_baisa, agent_user_id, commission_percent, listing_share_percent)
       values ($1, $2, $3, $4, $5, $6, 40)`,
      [listing, world.a.id, unitId, opts.price, opts.agent, opts.commission]
    )
    await as(managerA(), "select public.complete_unit_sale($1, $2, null, $3)", [listing, opts.price, opts.closer])
    return { unitId, listing }
  }

  const sharesOf = (listing: string) =>
    service<{ agent_user_id: string; role: string; amount_baisa: number }>(
      `select agent_user_id, role, amount_baisa from public.sale_commissions where listing_id = $1 order by role`,
      [listing]
    )

  it("splits exactly between the agent who listed and the agent who closed", async () => {
    // 2.5% of 40,000.001 OMR is 1,000,000.025 baisa, booked as 1,000,000;
    // 40% of that to the lister, the rest to the closer, nothing lost.
    const { unitId, listing } = await sellWith({
      agent: world.a.staff.authId,
      closer: world.a.manager.authId,
      commission: 2.5,
      price: 40_000_001,
    })
    const shares = await sharesOf(listing)
    expect(shares.map((s) => [s.role, s.agent_user_id, n(s.amount_baisa)])).toEqual([
      ["closing", world.a.manager.authId, 600_000],
      ["listing", world.a.staff.authId, 400_000],
    ])
    expect(await availabilityOf(unitId)).toBe("sold")
    const [row] = await service<{ closing_agent_user_id: string }>(
      "select closing_agent_user_id from public.unit_sale_listings where id = $1",
      [listing]
    )
    expect(row.closing_agent_user_id).toBe(world.a.manager.authId)
  })

  it("books it wholly to one agent who listed and closed", async () => {
    const { listing } = await sellWith({ agent: world.a.staff.authId, closer: null, commission: 2, price: 30_000_000 })
    expect((await sharesOf(listing)).map((s) => [s.role, n(s.amount_baisa)])).toEqual([["both", 600_000]])
  })

  it("refuses a closing agent from another office, and another office's listing", async () => {
    const unitId = await newUnit()
    const listing = randomUUID()
    await service(
      `insert into public.unit_sale_listings (id, org_id, unit_id, asking_price_baisa, agent_user_id, commission_percent)
       values ($1, $2, $3, 1000000, $4, 2)`,
      [listing, world.a.id, unitId, world.a.staff.authId]
    )
    const stranger = await expectDenied(world.db, managerA(), "select public.complete_unit_sale($1, 1000000, null, $2)", [
      listing,
      world.b.staff.authId,
    ])
    expect(stranger).toMatch(/not a colleague/)
    const foreign = await expectDenied(world.db, managerB(), "select public.complete_unit_sale($1, 1000000, null, null)", [
      listing,
    ])
    expect(foreign).toMatch(/not open to complete/)
    expect(await sharesOf(listing)).toHaveLength(0)
  })

  it("keeps working through 0044's three-argument call", async () => {
    const unitId = await newUnit()
    const listing = randomUUID()
    await service(
      `insert into public.unit_sale_listings (id, org_id, unit_id, asking_price_baisa, agent_user_id, commission_percent)
       values ($1, $2, $3, 20000000, $4, 1)`,
      [listing, world.a.id, unitId, world.a.staff.authId]
    )
    await as(managerA(), "select public.complete_unit_sale($1, 20000000, null)", [listing])
    expect((await sharesOf(listing)).map((s) => s.role)).toEqual(["both"])
  })

  it("shows an agent their own shares and a manager the office's", async () => {
    const mine = await as<{ agent_user_id: string }>(staffA(), "select agent_user_id from public.sale_commissions")
    expect(mine.length).toBeGreaterThan(0)
    expect(mine.every((r) => r.agent_user_id === world.a.staff.authId)).toBe(true)
    const all = await as<{ agent_user_id: string }>(managerA(), "select agent_user_id from public.sale_commissions")
    expect(new Set(all.map((r) => r.agent_user_id)).has(world.a.manager.authId)).toBe(true)
  })

  it("is settled by a manager of the office only", async () => {
    const [share] = await service<{ id: string }>(
      "select id from public.sale_commissions where org_id = $1 and status = 'pending' limit 1",
      [world.a.id]
    )
    expect(
      await expectDenied(world.db, staffA(), "select public.set_commission_status($1, 'collected')", [share.id])
    ).toMatch(/not permitted/)
    expect(
      await expectDenied(world.db, managerB(), "select public.set_commission_status($1, 'collected')", [share.id])
    ).toMatch(/not available to this caller/)
    expect(
      await expectDenied(world.db, managerA(), "select public.set_commission_status($1, 'paid')", [share.id])
    ).toMatch(/pending or collected/)

    await as(managerA(), "select public.set_commission_status($1, 'collected')", [share.id])
    const [row] = await service<{ status: string; collected_at: string | null }>(
      "select status, collected_at from public.sale_commissions where id = $1",
      [share.id]
    )
    expect(row.status).toBe("collected")
    expect(row.collected_at).not.toBeNull()
  })

  it("is never written by a client", async () => {
    const message = await expectDenied(
      world.db,
      managerA(),
      "update public.sale_commissions set amount_baisa = 1 where org_id = $1",
      [world.a.id]
    )
    expect(message).toMatch(/permission denied/i)
  })
})

describe("photos", () => {
  it("are pinned under their own office and unit, with the uploader taken from the session", async () => {
    const unitId = await newUnit()
    const [row] = await as<{ uploaded_by: string }>(
      staffA(),
      `insert into public.unit_photos (org_id, unit_id, path) values ($1, $2, $3) returning uploaded_by`,
      [world.a.id, unitId, `${world.a.id}/${unitId}/front.jpg`]
    )
    expect(row.uploaded_by).toBe(world.a.staff.authId)

    const elsewhere = await expectDenied(
      world.db,
      staffA(),
      `insert into public.unit_photos (org_id, unit_id, path) values ($1, $2, $3)`,
      [world.a.id, unitId, `${world.b.id}/${unitId}/front.jpg`]
    )
    expect(elsewhere).toMatch(/row-level security/i)
  })

  it("belong to the listing's agent once the property is listed by someone else", async () => {
    const unitId = await newUnit()
    await service(
      `insert into public.unit_sale_listings (org_id, unit_id, asking_price_baisa, agent_user_id)
       values ($1, $2, 50000000, $3)`,
      [world.a.id, unitId, world.a.manager.authId]
    )
    const message = await expectDenied(
      world.db,
      staffA(),
      `insert into public.unit_photos (org_id, unit_id, path) values ($1, $2, $3)`,
      [world.a.id, unitId, `${world.a.id}/${unitId}/kitchen.jpg`]
    )
    expect(message).toMatch(/row-level security/i)
    // the manager (the agent here) adds one
    await as(managerA(), `insert into public.unit_photos (org_id, unit_id, path) values ($1, $2, $3)`, [
      world.a.id,
      unitId,
      `${world.a.id}/${unitId}/kitchen.jpg`,
    ])
  })
})
