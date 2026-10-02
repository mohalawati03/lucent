import type { PGlite } from "@electric-sql/pglite"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, createTestDb } from "../migrations"
import { createPgliteTarget } from "../seed/pglite-target"
import { writeWorld } from "../seed/writer"
import { buildDemoWorld } from "../seed/world"
import { n } from "./world"

/**
 * The demo office shows what the website describes (W13). Not a census of
 * rows — a walk through the pages a visitor opens, asked of the database the
 * way those pages ask it: the public listings site, a listing's matching
 * buyers, the developer's grid, the commission book, the Overview, and the
 * shop, billboard and recurring-expense details on the rental side.
 */

let db: PGlite
let orgId: string
const TODAY = "2026-10-02"

const svc = <T,>(sql: string, params: unknown[] = []) =>
  asRole(db, { role: "service_role" }, (tx) => tx.query<T>(sql, params))

const staff = async (name: string) =>
  (
    await svc<{ id: string; email: string }>("select id, email from public.users where org_id = $1 and name = $2", [
      orgId,
      name,
    ])
  )[0]

beforeAll(async () => {
  db = await createTestDb()
  const world = buildDemoWorld({ today: TODAY })
  orgId = world.orgIds[0]
  const target = await createPgliteTarget(db)
  try {
    await writeWorld(target, world)
  } finally {
    await target.close()
  }
}, 240_000)

afterAll(async () => {
  await db?.close()
})

describe("the public listings site", () => {
  it("shows every published open listing, the owner nowhere", async () => {
    const rows = await svc<{ status: string; unit_type: string; yield_percent: string | null; title_en: string }>(
      "select status, unit_type, yield_percent, title_en from public.public_listings($1)",
      [orgId]
    )
    expect(rows.length).toBe(6)
    expect(rows.filter((r) => r.status === "under_offer")).toHaveLength(1)
    expect(new Set(rows.map((r) => r.unit_type))).toEqual(new Set(["villa", "land", "farm", "building", "apartment"]))
    // The whole building's yield comes from its own rent roll (0063).
    const ruwi = rows.find((r) => r.unit_type === "building")
    expect(Number(ruwi?.yield_percent)).toBe(7.5)
    // The tenanted flats show theirs from the lease.
    expect(rows.filter((r) => r.unit_type === "apartment").every((r) => Number(r.yield_percent) > 5)).toBe(true)
  })
})

describe("the sales workspace", () => {
  it("matches the villa to the buyer looking for one", async () => {
    const sultan = await staff("Sultan Al Farsi")
    const [villa] = await svc<{ id: string }>(
      `select l.id from public.unit_sale_listings l join public.units u on u.id = l.unit_id
        where l.org_id = $1 and u.type = 'villa'`,
      [orgId]
    )
    const matches = await asRole(db, { userId: sultan.id, email: sultan.email }, (tx) =>
      tx.query<{ name: string }>("select name from public.match_buyers_for_listing($1)", [villa.id])
    )
    expect(matches.map((m) => m.name)).toContain("Hilal bin Saif Al Battashi")
  })

  it("books the completed sale's commission between the two agents, to the baisa", async () => {
    const [sale] = await svc<{ sold_price_baisa: string; commission_percent: string; total: string; collected: number }>(
      `select l.sold_price_baisa, l.commission_percent,
              (select sum(c.amount_baisa) from public.sale_commissions c where c.listing_id = l.id) as total,
              (select count(*)::int from public.sale_commissions c where c.listing_id = l.id and c.status = 'collected') as collected
         from public.unit_sale_listings l where l.org_id = $1 and l.status = 'sold'`,
      [orgId]
    )
    expect(n(sale.total)).toBe(Math.round((n(sale.sold_price_baisa) * Number(sale.commission_percent)) / 100))
    expect(sale.collected).toBe(1)
  })

  it("gives the sold flat to its buyer, tenancy and all", async () => {
    const [unit] = await svc<{ availability: string; owner: string; live: number }>(
      `select u.availability,
              (select o.name_en from public.unit_owners uo join public.owners o on o.id = uo.owner_id
                where uo.unit_id = u.id and uo.ended_at is null) as owner,
              (select count(*)::int from public.contracts c where c.unit_id = u.id and c.status in ('active', 'expiring')) as live
         from public.units u where u.org_id = $1 and u.sold_at is not null`,
      [orgId]
    )
    expect(unit).toEqual({ availability: "sold", owner: "Rashid bin Hamed Al Harthy", live: 1 })
  })

  it("lets the developer's grid show the building it shares", async () => {
    const [shared] = await svc<{ c: number; changes: number }>(
      `select (select count(*)::int from public.developer_buildings where org_id = $1) as c,
              (select count(*)::int from public.unit_availability_log where org_id = $1 and changed_by_kind = 'developer') as changes`,
      [orgId]
    )
    expect(shared).toEqual({ c: 1, changes: 1 })
  })
})

describe("the rental side", () => {
  it("keeps sale sites and income sources out of the Overview's occupancy", async () => {
    await svc("select public.refresh_dashboard_metrics($1)", [orgId])
    const [m] = await svc<{ total_units: number }>("select total_units from public.dashboard_org_metrics where org_id = $1", [
      orgId,
    ])
    const [expected] = await svc<{ c: number }>(
      `select count(*)::int as c from public.units u join public.buildings b on b.id = u.building_id
        where u.org_id = $1 and u.deleted_at is null and u.archived_at is null and b.kind = 'building'
          and u.type::text not in ('billboard', 'parking', 'antenna', 'atm', 'vending')`,
      [orgId]
    )
    expect(n(m.total_units)).toBe(n(expected.c))
  })

  it("announces the billboard permit, the shop licence and the CR without repeating the seed's own", async () => {
    await svc("select public.generate_notifications()")
    const rows = await svc<{ type: string; c: number }>(
      `select type, count(*)::int as c from public.notifications
        where org_id = $1 and type in ('permit_expiring', 'licence_expiring', 'cr_expiring')
        group by type order by type`,
      [orgId]
    )
    const byType = Object.fromEntries(rows.map((r) => [r.type, r.c]))
    expect(byType.permit_expiring).toBeGreaterThan(0)
    expect(byType.licence_expiring).toBeGreaterThan(0)
    expect(byType.cr_expiring).toBeGreaterThan(0)
  })

  it("never calls a plot or a farm for sale a vacancy", async () => {
    const [row] = await svc<{ c: number }>(
      `select count(*)::int as c from public.notifications n
         join public.units u on u.id = n.entity_id
         join public.buildings b on b.id = u.building_id
        where n.org_id = $1 and n.type = 'unit_vacant' and b.kind = 'standalone'`,
      [orgId]
    )
    expect(row.c).toBe(0)
  })

  it("has recurring expenses written on their dates", async () => {
    const [row] = await svc<{ templates: number; occurrences: number }>(
      `select count(*) filter (where recurrence <> 'none')::int as templates,
              count(*) filter (where recurrence_parent_id is not null)::int as occurrences
         from public.expenses where org_id = $1`,
      [orgId]
    )
    expect(row.templates).toBe(5)
    expect(row.occurrences).toBeGreaterThan(20)
    // The generator finds nothing missing: the seed wrote what it would.
    const [gen] = await svc<{ n: number }>("select public.generate_recurring_expenses($1::date, $2) as n", [TODAY, orgId])
    expect(n(gen.n)).toBe(0)
  })
})
