import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"
import { generateInstallmentPlan } from "../../../../apps/app/src/lib/sales/pricing"

/**
 * Unit sales (0044, Phase 1), end to end against PGlite. Proven here: a staff
 * member lists one of their own units; accepting an offer transitions the offer,
 * its siblings and the listing; an instalment plan is generated and paid down
 * with overpayment refused; completing a sale flags the unit's sold_* markers
 * and leaves unit_status alone; and every RPC refuses another office's ids
 * (the hand-written foreign-scope probes catalogue-invariants.test.ts's
 * PROBED_BY_HAND points at).
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const staffA = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const managerA = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const staffB = () => ({ userId: world.b.staff.authId, email: world.b.staff.email })
const managerB = () => ({ userId: world.b.manager.authId, email: world.b.manager.email })

const service = <T>(run: (tx: {
  query: <R = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<R[]>
}) => Promise<T>) => asRole(world.db, { role: "service_role" }, run)

/** List a unit as staff of org A — as its own agent (0059: staff list for
 *  themselves) — and hand back the new listing id. */
const listUnit = async (unitId: string, askingBaisa = 30_000_000) => {
  const [row] = await asRole(world.db, staffA(), (tx) =>
    tx.query<{ id: string }>(
      `insert into public.unit_sale_listings (org_id, unit_id, asking_price_baisa, agent_user_id)
       values ($1, $2, $3, $4) returning id`,
      [world.a.id, unitId, askingBaisa, world.a.staff.authId]
    )
  )
  return row.id
}

describe("listing a unit for sale", () => {
  it("mints a sale number and starts the listing for_sale", async () => {
    const id = await listUnit(world.soleUnitId)
    const [row] = await asRole(world.db, staffA(), (tx) =>
      tx.query<{ sale_number: string; status: string; asking_price_baisa: number }>(
        `select sale_number, status, asking_price_baisa
           from public.unit_sale_listings where id = $1`,
        [id]
      )
    )
    expect(row.status).toBe("for_sale")
    expect(row.sale_number).toMatch(/^SALE-\d+$/)
    expect(n(row.asking_price_baisa)).toBe(30_000_000)
  })

  it("refuses a listing on another office's unit", async () => {
    // Org B staff cannot hang a listing off org A's unit: the parent check finds
    // the unit invisible.
    const message = await expectDenied(
      world.db,
      staffB(),
      `insert into public.unit_sale_listings (org_id, unit_id, asking_price_baisa)
       values ($1, $2, 1000000)`,
      [world.b.id, world.soleUnitId]
    )
    expect(message).toMatch(/row-level security/i)
  })

  it("never lets a client author the sale number", async () => {
    // sale_number is off the INSERT grant, so naming it is a permission error.
    const message = await expectDenied(
      world.db,
      staffA(),
      `insert into public.unit_sale_listings (org_id, unit_id, asking_price_baisa, sale_number)
       values ($1, $2, 1000000, 'FORGED-1')`,
      [world.a.id, world.soleUnitId]
    )
    expect(message).toMatch(/permission denied|column/i)
  })
})

describe("accepting an offer", () => {
  it("accepts one offer, rejects its siblings and moves the listing under offer", async () => {
    const listingId = await listUnit(world.unitTwoId)

    const offerIds = await asRole(world.db, staffA(), async (tx) => {
      const ids: string[] = []
      for (const amount of [24_000_000, 25_000_000]) {
        const [row] = await tx.query<{ id: string }>(
          `insert into public.unit_sale_offers
             (org_id, listing_id, offer_amount_baisa, offered_at, buyer_name)
           values ($1, $2, $3, current_date, 'Buyer') returning id`,
          [world.a.id, listingId, amount]
        )
        ids.push(row.id)
      }
      return ids
    })

    await asRole(world.db, staffA(), (tx) =>
      tx.query("select public.accept_sale_offer($1)", [offerIds[0]])
    )

    const offers = await service((tx) =>
      tx.query<{ id: string; status: string }>(
        "select id, status from public.unit_sale_offers where listing_id = $1",
        [listingId]
      )
    )
    const byId = new Map(offers.map((o) => [o.id, o.status]))
    expect(byId.get(offerIds[0])).toBe("accepted")
    expect(byId.get(offerIds[1])).toBe("rejected")

    const [listing] = await service((tx) =>
      tx.query<{ status: string }>(
        "select status from public.unit_sale_listings where id = $1",
        [listingId]
      )
    )
    expect(listing.status).toBe("under_offer")
  })
})

describe("the instalment plan", () => {
  it("generates the pure module's plan and pays it down, refusing overpayment", async () => {
    const listingId = await listUnit(world.soleUnitId)

    const plan = generateInstallmentPlan({
      salePriceBaisa: 30_000_000,
      downPaymentBaisa: 6_000_000,
      months: 3,
      startDate: "2026-01-01",
    })
    const payload = JSON.stringify(
      plan.rows.map((r) => ({ seq: r.seq, due_date: r.dueDate, amount_baisa: r.amountBaisa }))
    )

    await asRole(world.db, staffA(), (tx) =>
      tx.query("select public.generate_sale_installments($1, $2::jsonb)", [listingId, payload])
    )

    const rows = await asRole(world.db, staffA(), (tx) =>
      tx.query<{ id: string; seq: number; amount_baisa: number; status: string }>(
        `select id, seq, amount_baisa, status from public.unit_sale_installments
          where listing_id = $1 and deleted_at is null order by seq`,
        [listingId]
      )
    )
    expect(rows).toHaveLength(3)
    expect(rows.reduce((s, r) => s + n(r.amount_baisa), 0)).toBe(24_000_000)
    const first = rows[0]

    // A partial payment moves it to partially_paid.
    await asRole(world.db, staffA(), (tx) =>
      tx.query("select public.record_sale_installment_payment($1, $2)", [first.id, 4_000_000])
    )
    // Overpayment past the instalment total is refused.
    const denied = await expectDenied(
      world.db,
      staffA(),
      "select public.record_sale_installment_payment($1, $2)",
      [first.id, n(first.amount_baisa)]
    )
    expect(denied).toMatch(/exceeds/i)
    // The rest of it closes the instalment.
    await asRole(world.db, staffA(), (tx) =>
      tx.query("select public.record_sale_installment_payment($1, $2)", [
        first.id,
        n(first.amount_baisa) - 4_000_000,
      ])
    )

    const [after] = await service((tx) =>
      tx.query<{ amount_paid_baisa: number; status: string }>(
        "select amount_paid_baisa, status from public.unit_sale_installments where id = $1",
        [first.id]
      )
    )
    expect(n(after.amount_paid_baisa)).toBe(n(first.amount_baisa))
    expect(after.status).toBe("paid")
  })

  it("replaces a prior plan rather than doubling it", async () => {
    const listingId = await listUnit(world.legacyUnitId)
    const plan = (months: number) =>
      JSON.stringify(
        generateInstallmentPlan({
          salePriceBaisa: 12_000_000,
          downPaymentBaisa: 0,
          months,
          startDate: "2026-01-01",
        }).rows.map((r) => ({ seq: r.seq, due_date: r.dueDate, amount_baisa: r.amountBaisa }))
      )

    await asRole(world.db, staffA(), (tx) =>
      tx.query("select public.generate_sale_installments($1, $2::jsonb)", [listingId, plan(4)])
    )
    await asRole(world.db, staffA(), (tx) =>
      tx.query("select public.generate_sale_installments($1, $2::jsonb)", [listingId, plan(2)])
    )

    const [{ live }] = await service((tx) =>
      tx.query<{ live: number }>(
        `select count(*)::int as live from public.unit_sale_installments
          where listing_id = $1 and deleted_at is null`,
        [listingId]
      )
    )
    expect(n(live)).toBe(2)
  })
})

describe("completing a sale", () => {
  it("flags the unit's sold markers and leaves unit_status untouched", async () => {
    const listingId = await listUnit(world.soleUnitId)

    const [before] = await service((tx) =>
      tx.query<{ status: string }>("select status from public.units where id = $1", [
        world.soleUnitId,
      ])
    )

    await asRole(world.db, managerA(), (tx) =>
      tx.query("select public.complete_unit_sale($1, $2, $3)", [listingId, 28_500_000, null])
    )

    const [listing] = await service((tx) =>
      tx.query<{ status: string; sold_price_baisa: number; sold_at: string | null }>(
        "select status, sold_price_baisa, sold_at from public.unit_sale_listings where id = $1",
        [listingId]
      )
    )
    expect(listing.status).toBe("sold")
    expect(n(listing.sold_price_baisa)).toBe(28_500_000)
    expect(listing.sold_at).not.toBeNull()

    const [unit] = await service((tx) =>
      tx.query<{
        status: string
        sold_at: string | null
        sold_price_baisa: number | null
        sale_listing_id: string | null
      }>(
        "select status, sold_at, sold_price_baisa, sale_listing_id from public.units where id = $1",
        [world.soleUnitId]
      )
    )
    expect(unit.sold_at).not.toBeNull()
    expect(n(unit.sold_price_baisa)).toBe(28_500_000)
    expect(unit.sale_listing_id).toBe(listingId)
    // The whole point of "flag sold, no cascade": occupancy is not the sale side.
    expect(unit.status).toBe(before.status)
  })

  it("refuses a staff member: completing a sale is manager+", async () => {
    const listingId = await listUnit(world.unitTwoId)
    const message = await expectDenied(
      world.db,
      staffA(),
      "select public.complete_unit_sale($1, $2, $3)",
      [listingId, 1_000_000, null]
    )
    expect(message).toMatch(/not permitted/i)
  })
})

describe("cross-org isolation on every sale RPC (PROBED_BY_HAND)", () => {
  it("refuses another office's ids and moves nothing in org A", async () => {
    // accept_sale_offer against org A's pending fixture offer.
    await expectDenied(world.db, managerB(), "select public.accept_sale_offer($1)", [
      world.a.saleOfferId,
    ])
    // generate_sale_installments against org A's fixture listing.
    await expectDenied(
      world.db,
      staffB(),
      "select public.generate_sale_installments($1, $2::jsonb)",
      [world.a.saleListingId, JSON.stringify([{ seq: 1, due_date: "2026-06-01", amount_baisa: 1000 }])]
    )
    // record_sale_installment_payment against org A's fixture instalment.
    await expectDenied(
      world.db,
      staffB(),
      "select public.record_sale_installment_payment($1, $2)",
      [world.a.saleInstallmentId, 1000]
    )
    // complete_unit_sale against org A's fixture listing.
    await expectDenied(world.db, managerB(), "select public.complete_unit_sale($1, $2, $3)", [
      world.a.saleListingId,
      1_000_000,
      null,
    ])

    // Org A's fixtures are exactly as seeded.
    const [offer] = await service((tx) =>
      tx.query<{ status: string }>(
        "select status from public.unit_sale_offers where id = $1",
        [world.a.saleOfferId]
      )
    )
    expect(offer.status).toBe("pending")

    const [listing] = await service((tx) =>
      tx.query<{ status: string; sold_at: string | null }>(
        "select status, sold_at from public.unit_sale_listings where id = $1",
        [world.a.saleListingId]
      )
    )
    expect(listing.status).toBe("for_sale")
    expect(listing.sold_at).toBeNull()

    const [installments] = await service((tx) =>
      tx.query<{ live: number }>(
        `select count(*)::int as live from public.unit_sale_installments
          where listing_id = $1 and deleted_at is null`,
        [world.a.saleListingId]
      )
    )
    expect(n(installments.live)).toBe(1)
  })

  it("shows org B's owner no org A sale rows", async () => {
    const orgBOwner = () => ({ userId: world.b.owner.authId, email: world.b.owner.email })
    for (const table of ["unit_sale_listings", "unit_sale_offers", "unit_sale_installments"]) {
      const rows = await asRole(world.db, orgBOwner(), (tx) =>
        tx.query<{ org_id: string }>(`select org_id from public.${table} where org_id = $1`, [
          world.a.id,
        ])
      )
      expect(rows, `${table} leaked org A rows to org B`).toHaveLength(0)
    }
  })
})
