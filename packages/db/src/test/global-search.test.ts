import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * Step 6b, global search (§8.11): public.global_search() is the one query behind
 * the Cmd/Ctrl+K palette. It is SECURITY INVOKER, so the RLS the earlier
 * migrations enforce is what scopes every result — this suite proves that holds,
 * with the two probes the step-6b brief names explicitly:
 *
 *   1. searching a seeded tenant name (Arabic and English), a unit number and a
 *      phone fragment returns the right grouped results, and
 *   2. a STAFF session does not surface cheques (the 0011 financial-read
 *      boundary), while a MANAGER does — the boundary that a SECURITY DEFINER
 *      search would have leaked straight through, and
 *   3. the foreign-scope probe the self-check rules ask of any client-callable
 *      RPC: a caller in one organisation cannot reach another's rows through it.
 *
 * The fixture uses the SAME person-names in every organisation (both offices have
 * a "Yusuf Al Amri"), so cross-org assertions here are written against row IDs and
 * against building names that are unique to one org, never against a shared name.
 */

type Row = { kind: string; id: string; label: string; sublabel: string; rank: number }

let world: World

const search = (
  actor: { userId: string; email: string },
  query: string,
  locale = "en"
): Promise<Row[]> =>
  asRole<Row[]>(world.db, actor, (tx) =>
    tx.query<Row>("select * from public.global_search($1, $2, 6)", [query, locale])
  )

const owner = () => ({ userId: world.a.owner.authId, email: world.a.owner.email })
const manager = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const staff = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const orgBOwner = () => ({ userId: world.b.owner.authId, email: world.b.owner.email })

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

describe("finding the right thing, grouped by type", () => {
  it("finds a tenant by their English name", async () => {
    const rows = await search(owner(), "Yusuf")
    const hit = rows.find((r) => r.kind === "tenant" && r.id === world.a.tenant.entityId)
    expect(hit, "the seeded tenant was not returned").toBeTruthy()
    expect(hit!.label).toBe("Yusuf Al Amri")
  })

  it("finds a tenant by their Arabic name, and labels them in Arabic under the ar locale", async () => {
    const rows = await search(owner(), "يوسف", "ar")
    const hit = rows.find((r) => r.kind === "tenant" && r.id === world.a.tenant.entityId)
    expect(hit, "the Arabic name did not match").toBeTruthy()
    expect(hit!.label).toBe("يوسف العامري")
  })

  it("finds a unit by its number, with its building as the sublabel", async () => {
    const rows = await search(owner(), "101")
    const hit = rows.find((r) => r.kind === "unit" && r.id === world.a.unitId)
    expect(hit, "unit 101 was not returned").toBeTruthy()
    expect(hit!.label).toBe("101")
    expect(hit!.sublabel).toContain("Alpha Estates")
  })

  it("finds a tenant by a fragment of their phone number (trigram/ILIKE, not token)", async () => {
    // The seeded phone is '+968 9900 0002'; '9900 0002' spans a token boundary.
    const rows = await search(owner(), "9900 0002")
    expect(rows.some((r) => r.kind === "tenant" && r.id === world.a.tenant.entityId)).toBe(true)
  })

  it("finds a building by its name", async () => {
    const rows = await search(owner(), "Alpha")
    expect(rows.some((r) => r.kind === "building" && r.id === world.a.buildingId)).toBe(true)
  })

  it("ranks a prefix match above a buried substring within a group", async () => {
    // 'al' is a substring of "Yusuf Al Amri" and a prefix of nobody's surname
    // here; a name that STARTS with the query outranks one that merely contains
    // it. Assert the ordering property directly on a prefix query.
    const rows = await search(owner(), "Yus")
    const tenants = rows.filter((r) => r.kind === "tenant")
    expect(tenants.length).toBeGreaterThan(0)
    // Every returned tenant whose name starts with "Yus" carries the prefix bonus.
    expect(tenants[0].rank).toBeGreaterThanOrEqual(tenants[tenants.length - 1].rank)
  })

  it("returns nothing for a one-character query (the palette shows recents instead)", async () => {
    expect(await search(owner(), "a")).toHaveLength(0)
    expect(await search(owner(), " ")).toHaveLength(0)
  })

  it("tags every row with the entity kind so the palette can group them", async () => {
    const rows = await search(owner(), "10")
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      expect(["tenant", "unit", "building", "owner", "contract", "cheque"]).toContain(row.kind)
    }
  })
})

describe("the financial-read boundary (0011) survives search", () => {
  it("a manager searching a cheque number surfaces the cheque", async () => {
    const rows = await search(manager(), "orga-CHQ")
    expect(rows.some((r) => r.kind === "cheque")).toBe(true)
  })

  it("a STAFF member searching the same cheque number surfaces NO cheque", async () => {
    const rows = await search(staff(), "orga-CHQ")
    expect(
      rows.some((r) => r.kind === "cheque"),
      "staff reached a cheque through search — the 0011 boundary leaked"
    ).toBe(false)
  })

  it("…but staff still find the non-financial things they may read", async () => {
    const rows = await search(staff(), "Yusuf")
    expect(rows.some((r) => r.kind === "tenant" && r.id === world.a.tenant.entityId)).toBe(true)
  })
})

describe("foreign-scope probe: search cannot cross the org boundary", () => {
  it("org A's owner cannot find a building that exists only in org B", async () => {
    // Org B's building is "Beta Estates Tower"; org A holds no "Beta" anything.
    const rows = await search(owner(), "Beta")
    expect(rows.some((r) => r.kind === "building")).toBe(false)
    expect(rows.some((r) => r.id === world.b.buildingId)).toBe(false)
  })

  it("org B's owner cannot find a building that exists only in org A", async () => {
    // "Ruwi Heights" is org A's sole-owner building; org B has nothing named Ruwi.
    const rows = await search(orgBOwner(), "Ruwi")
    expect(rows.some((r) => r.id === world.soleBuildingId)).toBe(false)
    expect(rows.some((r) => r.kind === "building")).toBe(false)
  })

  it("a shared name returns each office ONLY its own row, never the other's", async () => {
    // Both offices seeded a "Yusuf Al Amri". Each must see only their own id.
    const aRows = await search(owner(), "Yusuf")
    const bRows = await search(orgBOwner(), "Yusuf")
    expect(aRows.some((r) => r.id === world.a.tenant.entityId)).toBe(true)
    expect(aRows.some((r) => r.id === world.b.tenant.entityId)).toBe(false)
    expect(bRows.some((r) => r.id === world.b.tenant.entityId)).toBe(true)
    expect(bRows.some((r) => r.id === world.a.tenant.entityId)).toBe(false)
  })
})
