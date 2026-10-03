import { performance } from "node:perf_hooks"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * 0067 — the map's performance budget, proven before anything is drawn (the
 * founder's build order, step 1: "seed 50,000 fake pins and prove the budget").
 *
 * 50,000 pins laid over Oman the way a survey would actually fall — most of
 * them in Muscat, towns along the Batinah coast, Salalah, Nizwa and Sur, the
 * rest scattered — and every query the map makes timed against them: the
 * country at zoom 7 (first paint), Muscat at 11 and 13 (pan and zoom), a
 * street at 15 (pins), with and without filters, the 25 m duplicate guard,
 * search, the research list and the coverage table.
 *
 * Timed on PGlite — Postgres compiled to WebAssembly, single-threaded, in the
 * test process — which is slower than the real database, so a pass here is a
 * pessimistic bound. The budget: under 1.5 s for first paint and under 300 ms
 * for a pan or zoom (the brief's numbers, for the whole round trip; the
 * database's share must leave room for the network). Each figure is the
 * median of five runs after a warm-up; the medians are printed.
 */

let world: World
const PINS = 50_000

const aal1Admin = () => ({ userId: world.platformAdmin.authId })

type Viewport = { mode: string; items: { t: string; count?: number }[]; truncated?: boolean }

const viewport = (b: [number, number, number, number], zoom: number, filters: object = {}) =>
  asRole(world.db, aal1Admin(), (tx) =>
    tx.query<{ r: Viewport }>("select public.map_viewport($1, $2, $3, $4, $5, $6::jsonb) as r", [
      ...b,
      zoom,
      JSON.stringify(filters),
    ])
  ).then((rows) => rows[0].r)

const timed = async <T,>(run: () => Promise<T>): Promise<{ ms: number; result: T }> => {
  await run() // warm-up
  const samples: number[] = []
  let result: T | undefined
  for (let i = 0; i < 5; i += 1) {
    const t0 = performance.now()
    result = await run()
    samples.push(performance.now() - t0)
  }
  samples.sort((a, b) => a - b)
  return { ms: samples[2], result: result as T }
}

const figures: string[] = []
const record = (label: string, ms: number, extra = "") => {
  figures.push(`${label.padEnd(44)} ${ms.toFixed(1).padStart(7)} ms${extra ? `  ${extra}` : ""}`)
}

// [west, south, east, north]
const OMAN: [number, number, number, number] = [51.5, 16.5, 60.5, 26.5]
const MUSCAT_11: [number, number, number, number] = [58.05, 23.45, 58.75, 23.75]
const MUSCAT_13: [number, number, number, number] = [58.35, 23.56, 58.53, 23.64]
const STREET_15: [number, number, number, number] = [58.4, 23.58, 58.422, 23.592]

beforeAll(async () => {
  world = await createWorld()
  // Seeded as the database itself: the per-row triggers (status machine, visit
  // trail) are the capture path's cost, not the map's, and are tested in
  // oman-map.test.ts.
  await world.db.exec("set session_replication_role = replica")
  await world.db.query(
    `with spots(weight, lat0, lng0, dlat, dlng) as (
       values (0.55::float8, 23.53::float8, 58.05::float8, 0.13::float8, 0.62::float8), -- Muscat
              (0.10, 24.20, 56.60, 0.25, 0.25),   -- Sohar
              (0.07, 23.65, 57.40, 0.35, 0.60),   -- the Batinah coast
              (0.08, 17.00, 54.03, 0.05, 0.15),   -- Salalah
              (0.05, 22.90, 57.48, 0.06, 0.08),   -- Nizwa
              (0.05, 22.54, 59.48, 0.05, 0.08),   -- Sur
              (0.10, 17.00, 52.00, 9.00, 7.80)    -- everywhere else
     ),
     cum as (
       select lat0, lng0, dlat, dlng,
              sum(weight) over (order by lat0, lng0) - weight as lo,
              sum(weight) over (order by lat0, lng0) as hi
         from spots
     ),
     g as (
       select n, (hashtext('p' || n) & 2147483647) / 2147483647.0 * 0.999999 as r0,
                 (hashtext('a' || n) & 2147483647) / 2147483647.0 as r1,
                 (hashtext('b' || n) & 2147483647) / 2147483647.0 as r2,
                 (hashtext('c' || n) & 2147483647) / 2147483647.0 as r3
         from generate_series(1, ${PINS}) n
     )
     insert into public.map_buildings
       (lat, lng, kind, offers, units_estimate, floors, sign_present, sign_phone, status,
        quality, has_shops, governorate, wilayat, area, needs_review, next_action_date)
     select c.lat0 + g.r1 * c.dlat, c.lng0 + g.r2 * c.dlng,
            (array['residential','commercial','mixed','villa_compound','office_building',
                   'standalone_shops','under_construction','unknown'])[1 + (g.n % 8)],
            (array['rent','sale','both','unknown'])[1 + (g.n % 4)],
            case when g.n % 7 = 0 then null else (g.r3 * 80)::int end,
            1 + (g.n % 12),
            g.n % 3 <> 0,
            case when g.n % 3 = 0 then null else '9' || lpad((g.n % 10000000)::text, 7, '0') end,
            case when g.n % 3 = 0 then 'no_contact_info'
                 else (array['not_contacted','not_contacted','not_contacted','contacted_no_answer',
                             'contacted_refused','contacted_interested','meeting_booked','client',
                             'not_relevant'])[1 + (g.n % 9)] end,
            (array['hot','warm','cold','unqualified', null])[1 + (g.n % 5)],
            g.n % 4 = 0,
            'مسقط', 'ولاية ' || (g.n % 11), 'منطقة ' || (g.n % 97),
            g.n % 50 = 0,
            current_date + ((g.n % 30) - 15)
       from g
       join cum c on g.r0 >= c.lo and g.r0 < c.hi`
  )
  await world.db.exec("set session_replication_role = origin")
  await world.db.exec("analyze public.map_buildings")
}, 300_000)

afterAll(async () => {
  // eslint-disable-next-line no-console
  console.log(`\nThe map at ${PINS.toLocaleString("en")} pins (PGlite, median of 5):\n  ${figures.join("\n  ")}\n`)
  await world?.db.close()
})

describe(`the map at ${PINS.toLocaleString("en")} pins`, () => {
  it("holds the pins it was given", async () => {
    const n = await world.db.query<{ n: number }>("select count(*)::int as n from public.map_buildings")
    expect(n.rows[0].n).toBeGreaterThanOrEqual(PINS)
  })

  it("paints the whole country well inside 1.5 s, as clusters and never rows", async () => {
    const { ms, result } = await timed(() => viewport(OMAN, 7))
    const payload = JSON.stringify(result).length
    record("Oman, zoom 7 (first paint)", ms, `${result.items.length} clusters, ${(payload / 1024).toFixed(1)} KB`)
    expect(result.mode).toBe("clusters")
    const total = result.items.reduce((s, c) => s + (c.t === "c" ? Number(c.count) : 1), 0)
    expect(total).toBe(PINS)
    expect(result.items.length).toBeLessThan(400)
    expect(payload).toBeLessThan(150_000)
    expect(ms).toBeLessThan(1500)
  })

  it("pans and zooms over Muscat inside 300 ms", async () => {
    const z11 = await timed(() => viewport(MUSCAT_11, 11))
    record("Muscat, zoom 11 (clusters)", z11.ms, `${z11.result.items.length} clusters`)
    const z13 = await timed(() => viewport(MUSCAT_13, 13))
    record("Muscat, zoom 13 (clusters)", z13.ms, `${z13.result.items.length} clusters`)
    expect(z11.result.mode).toBe("clusters")
    expect(z13.result.mode).toBe("clusters")
    expect(z11.ms).toBeLessThan(300)
    expect(z13.ms).toBeLessThan(300)
  })

  it("draws a street at zoom 15 as at most 500 pins, inside 300 ms", async () => {
    const { ms, result } = await timed(() => viewport(STREET_15, 15))
    record("a street, zoom 15 (pins)", ms, `${result.items.length} pins${result.truncated ? ", capped" : ""}`)
    expect(result.mode).toBe("pins")
    expect(result.items.length).toBeLessThanOrEqual(700)
    expect(result.items.filter((p) => p.t === "b").length).toBeLessThanOrEqual(500)
    expect(ms).toBeLessThan(300)
  })

  it("filters without leaving the budget", async () => {
    const heather = await timed(() => viewport(OMAN, 7, { status: ["no_contact_info"] }))
    record("Oman, zoom 7, Heather only", heather.ms)
    const hot = await timed(() =>
      viewport(MUSCAT_11, 11, { has_phone: true, quality: ["hot", "warm"], offers: ["rent", "both"] })
    )
    record("Muscat, zoom 11, phone + hot/warm + rent", hot.ms)
    const big = await timed(() => viewport(MUSCAT_13, 13, { units_min: 40, has_shops: true, overdue: true }))
    record("Muscat, zoom 13, 40+ units, shops, overdue", big.ms)
    expect(heather.ms).toBeLessThan(1500)
    expect(hot.ms).toBeLessThan(300)
    expect(big.ms).toBeLessThan(300)
  })

  it("reads a street through the (lat, lng) index, not the whole table", async () => {
    const plan = await world.db.query<{ "QUERY PLAN": string }>(
      `explain select id from public.map_buildings
        where deleted_at is null and lat between $1 and $2 and lng between $3 and $4`,
      [STREET_15[1], STREET_15[3], STREET_15[0], STREET_15[2]]
    )
    const text = plan.rows.map((r) => r["QUERY PLAN"]).join("\n")
    expect(text).toMatch(/map_buildings_lat_lng_idx/)
  })

  it("answers the duplicate guard, search, the research list and coverage quickly", async () => {
    const nearby = await timed(() =>
      asRole(world.db, aal1Admin(), (tx) => tx.query("select public.map_nearby(23.59, 58.41, 25)"))
    )
    record("duplicate guard (25 m)", nearby.ms)
    const search = await timed(() =>
      asRole(world.db, aal1Admin(), (tx) => tx.query("select public.map_search('912345')"))
    )
    record("search by phone digits", search.ms)
    const research = await timed(() =>
      asRole(world.db, aal1Admin(), (tx) => tx.query("select public.map_research_list(200)"))
    )
    record("research list (200 biggest, no number)", research.ms)
    const coverage = await timed(() =>
      asRole(world.db, aal1Admin(), (tx) => tx.query("select public.map_coverage()"))
    )
    record("coverage table", coverage.ms)
    expect(nearby.ms).toBeLessThan(100)
    expect(search.ms).toBeLessThan(1000)
    expect(research.ms).toBeLessThan(500)
    expect(coverage.ms).toBeLessThan(2000)
  })
})
