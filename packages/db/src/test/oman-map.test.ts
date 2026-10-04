import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * 0067 — the Oman buildings map: Lucent's own field survey, pinned from a car.
 *
 * What the founder's brief asks of the database, rule by rule: only Lucent's
 * admin ever sees a pin (an office user gets zero rows, whatever they try); a
 * capture is saved the moment GPS locks and a resend changes nothing (the
 * offline queue retries); a pin with a phone number on it is call-list work,
 * not research, without anyone touching its status; every status change is a
 * visit on the record; a pin 12 m from another is ASKED about, never refused;
 * one phone on several buildings is one owner; the map reads clusters below
 * zoom 15 and at most 500 pins above it; and a pin becomes a prospect with
 * nothing retyped. The 50,000-pin budget is proven in map-scale.test.ts.
 */

let world: World

const svc = <T,>(run: Parameters<typeof asRole<T>>[2]) =>
  asRole(world.db, { role: "service_role" }, run)

const aal2Admin = () => ({ userId: world.platformAdmin.authId, claims: { aal: "aal2" } })
const aal1Admin = () => ({ userId: world.platformAdmin.authId })

const asAdmin = <R,>(sql: string, params: unknown[] = []) =>
  asRole(world.db, aal2Admin(), (tx) => tx.query<{ r: R }>(sql, params)).then((rows) => rows[0].r)

type Capture = { id: string; created: boolean; nearby: { t: string; id: string; distance_m: number }[] }

const capture = (payload: Record<string, unknown>) =>
  asAdmin<Capture>("select public.map_capture_building($1::jsonb) as r", [JSON.stringify(payload)])

const building = (id: string) =>
  svc((tx) => tx.query<Record<string, unknown>>("select * from public.map_buildings where id = $1", [id])).then(
    (rows) => rows[0]
  )

const visits = (id: string) =>
  svc((tx) =>
    tx.query<{ kind: string; note: string | null }>(
      "select kind, note from public.map_visits where building_id = $1 order by occurred_at, created_at",
      [id]
    )
  )

// Al Khuwair, Muscat
const KHUWAIR = { lat: 23.588, lng: 58.4059 }
const metresNorth = (m: number) => m / 111320

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world?.db.close()
})

describe("a capture from the car", () => {
  let first: Capture
  const firstId = randomUUID()

  it("is saved the moment GPS locks, as research work in the review queue", async () => {
    first = await capture({
      id: firstId,
      lat: KHUWAIR.lat,
      lng: KHUWAIR.lng,
      gps_accuracy_m: 8,
      capture_method: "voice",
      needs_review: true,
    })
    expect(first).toMatchObject({ id: firstId, created: true, nearby: [] })
    const b = await building(firstId)
    expect(b).toMatchObject({
      status: "no_contact_info",
      kind: "unknown",
      offers: "unknown",
      capture_method: "voice",
      needs_review: true,
      created_by: world.platformAdmin.authId,
    })
    expect(await visits(firstId)).toEqual([{ kind: "drive_by", note: "pinned" }])
  })

  it("changes nothing when the offline queue sends it again", async () => {
    const again = await capture({ id: firstId, lat: KHUWAIR.lat, lng: KHUWAIR.lng, kind: "commercial" })
    expect(again.created).toBe(false)
    expect((await building(firstId)).kind).toBe("unknown")
    const n = await svc((tx) =>
      tx.query<{ n: number }>("select count(*)::int as n from public.map_buildings where id = $1", [firstId])
    )
    expect(n[0].n).toBe(1)
    expect(await visits(firstId)).toHaveLength(1)
  })

  it("asks about a building 12 m away instead of refusing it", async () => {
    const second = await capture({
      lat: KHUWAIR.lat + metresNorth(12),
      lng: KHUWAIR.lng,
      kind: "residential",
      offers: "rent",
    })
    expect(second.created).toBe(true)
    expect(second.nearby).toHaveLength(1)
    expect(second.nearby[0]).toMatchObject({ t: "b", id: firstId })
    expect(second.nearby[0].distance_m).toBeGreaterThanOrEqual(11)
    expect(second.nearby[0].distance_m).toBeLessThanOrEqual(13)

    // "different building": nothing to do, it is already saved. "Same
    // building": the phone deletes the new pin.
    await asAdmin("select public.map_delete('building', $1::uuid) as r", [second.id])
    expect((await building(second.id)).deleted_at).not.toBeNull()
    const near = await asAdmin<unknown[]>("select public.map_nearby($1, $2, 25) as r", [
      KHUWAIR.lat,
      KHUWAIR.lng,
    ])
    expect(near).toHaveLength(1)
  })

  it("does not call a pin 40 m away the same building", async () => {
    const far = await capture({ lat: KHUWAIR.lat + metresNorth(40), lng: KHUWAIR.lng })
    expect(far.nearby).toEqual([])
    await asAdmin("select public.map_delete('building', $1::uuid) as r", [far.id])
  })

  it("refuses a pin with no location", async () => {
    await expect(capture({ kind: "villa_compound" })).rejects.toThrow(/needs its location/)
  })
})

describe("the status machine", () => {
  it("moves a pin to the call list the moment a phone is saved on it, and records the move", async () => {
    const { id } = await capture({ lat: 23.6, lng: 58.42 })
    expect((await building(id)).status).toBe("no_contact_info")

    await asAdmin("select public.map_update_building($1::uuid, $2::jsonb) as r", [
      id,
      JSON.stringify({ sign_phone: "9123 4567" }),
    ])
    const b = await building(id)
    expect(b.status).toBe("not_contacted")
    expect(b.sign_phone_norm).toBe("91234567")
    expect(await visits(id)).toEqual([
      { kind: "drive_by", note: "pinned" },
      { kind: "status", note: "no_contact_info → not_contacted" },
    ])

    await asAdmin("select public.map_update_building($1::uuid, $2::jsonb) as r", [
      id,
      JSON.stringify({ status: "contacted_interested", quality: "hot" }),
    ])
    const v = await visits(id)
    expect(v.at(-1)).toEqual({ kind: "status", note: "not_contacted → contacted_interested" })
  })

  it("does the same for a contact name, and for a capture that arrives with a number", async () => {
    const named = await capture({ lat: 23.61, lng: 58.43, contact_name: "Abu Salim" })
    expect((await building(named.id)).status).toBe("not_contacted")
    const numbered = await capture({ lat: 23.62, lng: 58.44, sign_phone: "+968 7111 2222" })
    expect((await building(numbered.id)).status).toBe("not_contacted")
  })

  it("only writes the keys it is sent", async () => {
    const { id } = await capture({ lat: 23.63, lng: 58.45, name: "Al Noor Tower", floors: 9 })
    await asAdmin("select public.map_update_building($1::uuid, $2::jsonb) as r", [
      id,
      JSON.stringify({ units_estimate: 36, reviewed: true }),
    ])
    expect(await building(id)).toMatchObject({ name: "Al Noor Tower", floors: 9, units_estimate: 36 })
    await asAdmin("select public.map_update_building($1::uuid, $2::jsonb) as r", [
      id,
      JSON.stringify({ name: null }),
    ])
    expect((await building(id)).name).toBeNull()
  })

  it("moves a pin onto the building only when given both coordinates, dropping the stale accuracy", async () => {
    const { id } = await capture({ lat: 23.65, lng: 58.47, gps_accuracy_m: 80 })
    await asAdmin("select public.map_update_building($1::uuid, $2::jsonb) as r", [id, JSON.stringify({ lat: 23.6503 })])
    expect(await building(id)).toMatchObject({ lat: 23.65, gps_accuracy_m: 80 })
    await asAdmin("select public.map_update_building($1::uuid, $2::jsonb) as r", [
      id,
      JSON.stringify({ lat: 23.6503, lng: 58.4702 }),
    ])
    expect(await building(id)).toMatchObject({ lat: 23.6503, lng: 58.4702, gps_accuracy_m: null })
  })

  it("logs a call once, however often it is sent", async () => {
    const { id } = await capture({ lat: 23.64, lng: 58.46, sign_phone: "92223333" })
    const visitId = randomUUID()
    const call = JSON.stringify({ id: visitId, building_id: id, kind: "call", outcome: "no_answer" })
    await asAdmin("select public.map_log_visit($1::jsonb) as r", [call])
    await asAdmin("select public.map_log_visit($1::jsonb) as r", [call])
    const calls = (await visits(id)).filter((v) => v.kind === "call")
    expect(calls).toHaveLength(1)
  })
})

describe("one phone on several buildings", () => {
  it("is one owner, and the sheet says so", async () => {
    const one = await capture({ lat: 23.57, lng: 58.39, sign_phone: "9944 5566", name: "A" })
    const two = await capture({ lat: 23.575, lng: 58.395, sign_phone: "+96899445566", name: "B" })
    expect((two as Capture & { same_phone: number }).same_phone).toBe(1)
    const three = await capture({ lat: 23.576, lng: 58.396, name: "C" })
    await asAdmin("select public.map_update_building($1::uuid, $2::jsonb) as r", [
      three.id,
      JSON.stringify({ sign_phone_2: "00968 9944 5566" }),
    ])

    const detail = await asAdmin<{ same_phone: { id: string }[]; row: Record<string, unknown> }>(
      "select public.map_detail('building', $1::uuid) as r",
      [one.id]
    )
    expect(detail.row.name).toBe("A")
    expect(detail.row).not.toHaveProperty("sign_phone_norm")
    expect(detail.same_phone.map((b) => b.id).sort()).toEqual([two.id, three.id].sort())
  })
})

describe("reading the map", () => {
  // A neighbourhood of its own, far from the other suites' pins: Sohar.
  const SOHAR = { lat: 24.35, lng: 56.7 }
  const box = { west: 56.6, south: 24.25, east: 56.8, north: 24.45 }

  beforeAll(async () => {
    // 520 pins packed into a few hundred metres, 30 of them with a number
    await world.db.query(
      `insert into public.map_buildings (lat, lng, kind, offers, units_estimate, sign_phone, has_shops)
       select $1 + (g % 26) * 0.0002, $2 + (g / 26) * 0.0002,
              case when g % 2 = 0 then 'residential' else 'commercial' end,
              case when g % 3 = 0 then 'rent' else 'sale' end,
              g % 40,
              case when g < 30 then '9' || lpad(g::text, 7, '0') end,
              g % 5 = 0
         from generate_series(0, 519) g`,
      [SOHAR.lat, SOHAR.lng]
    )
  })

  const viewport = (zoom: number, filters: Record<string, unknown> = {}) =>
    asAdmin<{ mode: string; items: Record<string, unknown>[]; truncated?: boolean }>(
      "select public.map_viewport($1, $2, $3, $4, $5, $6::jsonb) as r",
      [box.west, box.south, box.east, box.north, zoom, JSON.stringify(filters)]
    )

  it("hands back clusters, never rows, below zoom 15", async () => {
    const v = await viewport(12)
    expect(v.mode).toBe("clusters")
    const total = v.items.reduce((sum, c) => sum + (c.t === "c" ? Number(c.count) : 1), 0)
    expect(total).toBe(520)
    expect(v.items.length).toBeLessThan(20)
    const cluster = v.items.find((c) => c.t === "c")!
    expect(cluster.st).toBeTypeOf("object")
  })

  it("shows a lone pin as the pin itself, not as a cluster of one", async () => {
    const { id } = await capture({ lat: 24.44, lng: 56.79, kind: "villa_compound" })
    const v = await viewport(12)
    const lone = v.items.find((c) => c.id === id)
    expect(lone).toMatchObject({ t: "b", s: "no_contact_info", k: "villa_compound" })
    await asAdmin("select public.map_delete('building', $1::uuid) as r", [id])
  })

  it("hands back at most 500 pins from zoom 15, and says when it held some back", async () => {
    const v = await viewport(15)
    expect(v.mode).toBe("pins")
    expect(v.items.filter((p) => p.t === "b")).toHaveLength(500)
    expect(v.truncated).toBe(true)
    // the biggest buildings are the ones shown
    expect(Math.min(...v.items.map((p) => Number(p.u ?? 0)))).toBeGreaterThan(0)
  })

  it("filters: a number on the sign, the status, what it offers", async () => {
    const withPhone = await viewport(15, { has_phone: true })
    expect(withPhone.items).toHaveLength(30)
    expect(withPhone.truncated).toBe(false)
    expect(withPhone.items.every((p) => p.s === "not_contacted")).toBe(true)

    const heather = await viewport(13, { status: ["no_contact_info"] })
    const heatherTotal = heather.items.reduce((s, c) => s + (c.t === "c" ? Number(c.count) : 1), 0)
    expect(heatherTotal).toBe(490)

    const shopsForRent = await viewport(15, { offers: ["rent"], has_shops: true })
    expect(shopsForRent.items.length).toBeGreaterThan(0)
    expect(shopsForRent.items.length).toBeLessThan(60)
  })

  it("leaves a deleted pin off the map", async () => {
    const { id } = await capture({ lat: 24.3, lng: 56.65, sign_phone: "93334444" })
    expect((await viewport(15, { has_phone: true })).items).toHaveLength(31)
    await asAdmin("select public.map_delete('building', $1::uuid) as r", [id])
    expect((await viewport(15, { has_phone: true })).items).toHaveLength(30)
  })
})

describe("search, research and coverage", () => {
  it("finds a pin by its phone in either numerals, and by name", async () => {
    const { id } = await capture({
      lat: 23.5,
      lng: 58.3,
      name: "برج الزهراء",
      sign_phone: "9877 6655",
    })
    const byPhone = await asAdmin<{ id: string }[]>("select public.map_search($1) as r", ["٩٨٧٧٦٦"])
    expect(byPhone.map((r) => r.id)).toContain(id)
    const byName = await asAdmin<{ id: string }[]>("select public.map_search($1) as r", ["الزهراء"])
    expect(byName.map((r) => r.id)).toContain(id)
  })

  it("lists the research work — no number yet — biggest first", async () => {
    const big = await capture({ lat: 23.51, lng: 58.31, units_estimate: 9000 })
    const list = await asAdmin<{ id: string; units: number | null }[]>(
      "select public.map_research_list(50) as r"
    )
    expect(list[0].id).toBe(big.id)
    const statuses = await svc((tx) =>
      tx.query<{ status: string }>(
        "select distinct status from public.map_buildings where id = any($1::uuid[])",
        [list.map((r) => r.id)]
      )
    )
    expect(statuses.map((s) => s.status)).toEqual(["no_contact_info"])
  })

  it("counts coverage per place, Heather apart from the call list", async () => {
    const pins = [
      { lat: 23.4, lng: 58.2 },
      { lat: 23.401, lng: 58.201, sign_phone: "91110000" },
    ]
    for (const p of pins) {
      const { id } = await capture(p)
      await svc((tx) =>
        tx.query("select public.map_set_place('building', $1::uuid, null, $2, $3, $4, null)", [
          id,
          "مسقط",
          "بوشر",
          "الغبرة",
        ])
      )
    }
    const coverage = await asAdmin<Record<string, unknown>[]>("select public.map_coverage() as r")
    expect(coverage.find((c) => c.area === "الغبرة")).toMatchObject({
      governorate: "مسقط",
      wilayat: "بوشر",
      pinned: 2,
      no_number: 1,
      with_phone: 1,
      not_contacted: 1,
      contacted: 0,
    })
  })
})

describe("the admin overview's counts", () => {
  it("counts review, research, the call list and overdue next steps", async () => {
    const s = await asAdmin<Record<string, number>>("select public.map_summary() as r")
    const direct = await svc((tx) =>
      tx.query<Record<string, number>>(
        `select count(*)::int as pinned,
                count(*) filter (where needs_review)::int as review,
                count(*) filter (where status = 'no_contact_info')::int as research,
                count(*) filter (where status = 'not_contacted')::int as to_call
           from public.map_buildings where deleted_at is null`
      )
    )
    expect(s).toMatchObject(direct[0])
    expect(s.pinned).toBeGreaterThan(500)
  })
})

describe("what the server fills in", () => {
  it("writes a transcript's findings into empty fields only, and keeps the admin's own", async () => {
    const { id } = await capture({ lat: 23.45, lng: 58.25, units_estimate: 12, capture_method: "voice" })
    await asAdmin("select public.map_attach_media('voice', $1::uuid, $2::jsonb) as r", [
      id,
      JSON.stringify({ path: `voice/${id}.webm` }),
    ])
    expect(await building(id)).toMatchObject({ voice_note_path: `voice/${id}.webm`, transcript_status: "pending" })

    await svc((tx) =>
      tx.query("select public.map_set_transcript($1::uuid, $2, $3::jsonb, 'done')", [
        id,
        "مبنى للإيجار فيه محلات ٢٠ شقة الرقم ٩٥٥٥١٢٣٤",
        JSON.stringify({ sign_phone: "95551234", offers: "rent", has_shops: true, units_estimate: 20 }),
      ])
    )
    expect(await building(id)).toMatchObject({
      transcript_status: "done",
      sign_phone: "95551234",
      status: "not_contacted",
      offers: "rent",
      has_shops: true,
      units_estimate: 12,
      // a new voice note sends the pin back past a person
      needs_review: true,
    })
  })

  it("files the reverse-geocoded place into empty fields only, and remembers the spot", async () => {
    const { id } = await capture({ lat: 23.46, lng: 58.26 })
    await asAdmin("select public.map_update_building($1::uuid, $2::jsonb) as r", [
      id,
      JSON.stringify({ area: "الموالح الجنوبية" }),
    ])
    await svc((tx) =>
      tx.query("select public.map_set_place('building', $1::uuid, $2, $3, $4, $5, $6::jsonb)", [
        id,
        "23.460,58.260",
        "مسقط",
        "السيب",
        "الموالح",
        JSON.stringify({ display_name: "x" }),
      ])
    )
    expect(await building(id)).toMatchObject({ governorate: "مسقط", wilayat: "السيب", area: "الموالح الجنوبية" })
    const cached = await svc((tx) =>
      tx.query<{ wilayat: string }>("select wilayat from public.map_geocode_cache where key = '23.460,58.260'")
    )
    expect(cached).toEqual([{ wilayat: "السيب" }])
  })

  it("is the server's alone: the admin's own session cannot write a transcript or a place", async () => {
    const { id } = await capture({ lat: 23.47, lng: 58.27 })
    await expectDenied(world.db, aal2Admin(), "select public.map_set_transcript($1::uuid, 'x', '{}'::jsonb, 'done')", [id])
    await expectDenied(
      world.db,
      aal2Admin(),
      "select public.map_set_place('building', $1::uuid, null, 'a', 'b', 'c', null)",
      [id]
    )
  })
})

describe("a pin becomes a prospect", () => {
  it("needs a number to reach", async () => {
    const { id } = await capture({ lat: 23.48, lng: 58.28 })
    await expect(
      asAdmin("select public.map_convert_to_prospect('building', $1::uuid) as r", [id])
    ).rejects.toThrow(/needs a number/)
  })

  it("carries everything across, and a second building of the same owner joins the same prospect", async () => {
    const first = await capture({
      lat: 23.49,
      lng: 58.29,
      name: "بناية الريامي",
      sign_phone: "9600 1122",
      offers: "rent",
      units_estimate: 24,
    })
    await svc((tx) =>
      tx.query("select public.map_set_place('building', $1::uuid, null, 'مسقط', 'السيب', 'الخوض', null)", [first.id])
    )
    const made = await asAdmin<{ id: string; linked: boolean }>(
      "select public.map_convert_to_prospect('building', $1::uuid) as r",
      [first.id]
    )
    expect(made.linked).toBe(false)
    const p = await svc((tx) =>
      tx.query<Record<string, unknown>>("select * from public.prospects where id = $1", [made.id])
    ).then((rows) => rows[0])
    expect(p).toMatchObject({
      phone: "9600 1122",
      area: "الخوض",
      unit_count: 24,
      plan_interest: "rental",
      source: "field_map",
      stage: "lead",
    })
    expect((await building(first.id)).prospect_id).toBe(made.id)

    const again = await asAdmin<{ id: string; linked: boolean }>(
      "select public.map_convert_to_prospect('building', $1::uuid) as r",
      [first.id]
    )
    expect(again).toEqual({ id: made.id, linked: true })

    const second = await capture({ lat: 23.495, lng: 58.295, sign_phone: "+968 96001122", name: "بناية ٢" })
    const joined = await asAdmin<{ id: string; linked: boolean }>(
      "select public.map_convert_to_prospect('building', $1::uuid) as r",
      [second.id]
    )
    expect(joined).toEqual({ id: made.id, linked: true })
    const notes = await svc((tx) =>
      tx.query<{ notes: string }>("select notes from public.prospects where id = $1", [made.id])
    )
    expect(notes[0].notes).toContain("بناية ٢")
  })

  it("stays editable from the prospects board", async () => {
    const { id } = await capture({ lat: 23.52, lng: 58.32, sign_phone: "9700 3344" })
    const made = await asAdmin<{ id: string }>("select public.map_convert_to_prospect('building', $1::uuid) as r", [id])
    const saved = await asAdmin<string>("select public.admin_prospect_save($1::uuid, $2::jsonb) as r", [
      made.id,
      JSON.stringify({ name: "Abu Fahad", phone: "9700 3344", source: "field_map", stage: "contacted" }),
    ])
    expect(saved).toBe(made.id)
  })

  it("works for an office too", async () => {
    const office = await asAdmin<{ id: string; created: boolean }>(
      "select public.map_capture_office($1::jsonb) as r",
      [JSON.stringify({ lat: 23.53, lng: 58.33, name: "مكتب الأمانة العقاري", phone: "2456 7788", business_type: "rental" })]
    )
    expect(office.created).toBe(true)
    const row = await svc((tx) =>
      tx.query<{ status: string }>("select status from public.map_offices where id = $1", [office.id])
    )
    expect(row[0].status).toBe("not_contacted")
    const made = await asAdmin<{ id: string; linked: boolean }>(
      "select public.map_convert_to_prospect('office', $1::uuid) as r",
      [office.id]
    )
    const p = await svc((tx) =>
      tx.query<Record<string, unknown>>("select office_name, plan_interest, source from public.prospects where id = $1", [
        made.id,
      ])
    )
    expect(p[0]).toEqual({ office_name: "مكتب الأمانة العقاري", plan_interest: "rental", source: "field_map" })
  })
})

describe("many contacts per pin (0070)", () => {
  const contact = (fields: Record<string, unknown>) =>
    asAdmin<{ id: string }>("select public.map_contact_upsert($1::jsonb) as r", [
      JSON.stringify({ id: randomUUID(), ...fields }),
    ])

  it("moves a research pin to the call list the moment a contact is saved, and records it", async () => {
    const { id } = await capture({ lat: 22.1, lng: 59.1 })
    expect((await building(id)).status).toBe("no_contact_info")
    await contact({ building_id: id, name: "Abu Khalid", role: "caretaker" })
    const b = await building(id)
    expect(b.status).toBe("not_contacted")
    expect(b.contact_phone_count).toBe(0)
    expect((await visits(id)).at(-1)).toEqual({ kind: "status", note: "no_contact_info → not_contacted" })
  })

  it("counts a contact's number as a number — on the pin, in the filter and on the ring", async () => {
    const { id } = await capture({ lat: 22.2, lng: 59.2, kind: "residential" })
    const c = await contact({ building_id: id, name: "Salim", phone: "9333 1111", email: "Salim@Example.com" })
    expect((await building(id)).contact_phone_count).toBe(1)
    const v = await asAdmin<{ items: { id: string; ph: boolean }[] }>(
      "select public.map_viewport(59.19, 22.19, 59.21, 22.21, 16, $1::jsonb) as r",
      [JSON.stringify({ has_phone: true })]
    )
    expect(v.items.find((i) => i.id === id)?.ph).toBe(true)

    const detail = await asAdmin<{ contacts: { id: string; email: string; role: string }[] }>(
      "select public.map_detail('building', $1::uuid) as r",
      [id]
    )
    expect(detail.contacts).toHaveLength(1)
    expect(detail.contacts[0]).toMatchObject({ id: c.id, email: "salim@example.com", role: "unknown" })

    // off the pin: the count follows, the status does not go backwards
    await asAdmin("select public.map_contact_delete($1::uuid) as r", [c.id])
    const after = await building(id)
    expect(after.contact_phone_count).toBe(0)
    expect(after.status).toBe("not_contacted")
  })

  it("links buildings and offices through any of their numbers, sign or contact", async () => {
    const a = await capture({ lat: 22.3, lng: 59.3, sign_phone: "9444 2222", name: "A" })
    const b = await capture({ lat: 22.31, lng: 59.31, name: "B" })
    await contact({ building_id: b.id, name: "the owner", phone: "+968 9444 2222" })
    const office = await asAdmin<{ id: string }>("select public.map_capture_office($1::jsonb) as r", [
      JSON.stringify({ lat: 22.32, lng: 59.32, name: "مكتب الشروق", phone: "94442222" }),
    ])
    const detail = await asAdmin<{ same_phone: { t: string; id: string }[] }>(
      "select public.map_detail('building', $1::uuid) as r",
      [a.id]
    )
    expect(detail.same_phone.map((s) => `${s.t}:${s.id}`).sort()).toEqual([`b:${b.id}`, `o:${office.id}`].sort())
  })

  it("finds a pin by a contact's name, email or number", async () => {
    const { id } = await capture({ lat: 22.4, lng: 59.4 })
    await contact({ building_id: id, name: "Rashid Al Harthy", phone: "7811 2233", email: "rashid@harthy.om" })
    for (const q of ["Harthy", "rashid@", "781122"]) {
      const hits = await asAdmin<{ id: string }[]>("select public.map_search($1) as r", [q])
      expect(hits.map((h) => h.id), q).toContain(id)
    }
  })

  it("takes a capture's extra numbers as contacts, once each, skipping what is not a contact", async () => {
    const pin = randomUUID()
    const c1 = randomUUID()
    const payload = {
      id: pin,
      lat: 22.5,
      lng: 59.5,
      sign_phone: "91110001",
      sign_phone_2: "91110002",
      contacts: [{ id: c1, phone: "91110003" }, { id: randomUUID() }, { phone: "91110004" }, "nonsense"],
    }
    await capture(payload)
    await capture(payload)
    const rows = await svc((tx) =>
      tx.query<{ phone: string }>("select phone from public.map_contacts where building_id = $1", [pin])
    )
    expect(rows).toEqual([{ phone: "91110003" }])
    expect((await building(pin)).contact_phone_count).toBe(1)
  })

  it("turns a pin with only an emailed contact into a prospect, every contact in its notes", async () => {
    const { id } = await capture({ lat: 22.6, lng: 59.6, name: "برج النور" })
    await contact({ building_id: id, name: "Huda", role: "owner", email: "huda@noor.om" })
    await contact({ building_id: id, name: "Faisal", role: "agent" })
    const made = await asAdmin<{ id: string; linked: boolean }>(
      "select public.map_convert_to_prospect('building', $1::uuid) as r",
      [id]
    )
    const p = await svc((tx) =>
      tx.query<Record<string, string | null>>("select name, phone, email, notes from public.prospects where id = $1", [
        made.id,
      ])
    ).then((r) => r[0])
    expect(p).toMatchObject({ name: "Huda", phone: null, email: "huda@noor.om" })
    expect(p.notes).toContain("Huda · owner · huda@noor.om")
    expect(p.notes).toContain("Faisal · agent")
  })

  it("refuses a bad email, an empty contact, and a contact moved to another pin", async () => {
    const { id } = await capture({ lat: 22.7, lng: 59.7 })
    const other = await capture({ lat: 22.71, lng: 59.71 })
    await expect(contact({ building_id: id, email: "not-an-email" })).rejects.toThrow(/email address is not valid/)
    await expect(contact({ building_id: id, notes: "nothing to reach" })).rejects.toThrow(/name, a number or an email/)
    const c = await contact({ building_id: id, name: "x" })
    await expect(
      asAdmin("select public.map_contact_upsert($1::jsonb) as r", [JSON.stringify({ id: c.id, building_id: other.id, name: "x" })])
    ).rejects.toThrow(/cannot move/)
  })

  it("is Lucent's admin's alone", async () => {
    const { id } = await capture({ lat: 22.8, lng: 59.8 })
    const c = await contact({ building_id: id, name: "private" })
    for (const actor of [{ userId: world.a.owner.authId }, { role: "anon" as const }]) {
      await expectDenied(world.db, actor, "select public.map_contact_upsert($1::jsonb)", [
        JSON.stringify({ id: randomUUID(), building_id: id, name: "x" }),
      ])
      await expectDenied(world.db, actor, "select public.map_contact_delete($1::uuid)", [c.id])
      const rows = await asRole(world.db, actor, (tx) => tx.query("select id from public.map_contacts")).catch(() => [])
      expect(rows).toEqual([])
    }
    await expectDenied(world.db, aal1Admin(), "select public.map_contact_delete($1::uuid)", [c.id])
  })
})

describe("drive tracks (0069)", () => {
  const TRACK = randomUUID()
  const CHUNK_1 = randomUUID()
  const CHUNK_2 = randomUUID()
  // a drive east along a Muscat street, a point every ~20 m
  const street = (from: number, count: number): [number, number][] =>
    Array.from({ length: count }, (_, i) => [58.3 + (from + i) * 0.0002, 23.6] as [number, number])

  const upload = (chunkId: string, seq: number, points: [number, number][]) =>
    asAdmin<{ created: boolean; distance_m: number }>("select public.map_track_upload($1::jsonb) as r", [
      JSON.stringify({
        track_id: TRACK,
        chunk_id: chunkId,
        seq,
        started_at: "2026-10-04T08:00:00Z",
        ended_at: "2026-10-04T08:10:00Z",
        points,
      }),
    ])

  it("records a drive chunk by chunk, once each however often the outbox sends it", async () => {
    const first = await upload(CHUNK_1, 0, street(0, 50))
    expect(first.created).toBe(true)
    // 49 steps of 0.0002° of longitude at 23.6° N ≈ 49 × 20.4 m
    expect(first.distance_m).toBeGreaterThan(950)
    expect(first.distance_m).toBeLessThan(1050)
    expect((await upload(CHUNK_1, 0, street(0, 50))).created).toBe(false)
    // the next chunk starts on the last point of the one before: no gap on the map
    await upload(CHUNK_2, 1, street(49, 51))

    const list = await asAdmin<{ drives: { id: string; distance_m: number; points: number }[]; count: number }>(
      "select public.map_tracks_list(10) as r"
    )
    const drive = list.drives.find((d) => d.id === TRACK)!
    expect(drive.points).toBe(101)
    expect(drive.distance_m).toBeGreaterThan(1950)
    expect(drive.distance_m).toBeLessThan(2100)
  })

  it("draws only the roads crossing the view, thinner when zoomed out", async () => {
    const view = (west: number, zoom: number) =>
      asAdmin<{ lines: [number, number][][] }>("select public.map_tracks_viewport($1, 23.5, $2, 23.7, $3) as r", [
        west,
        west + 0.05,
        zoom,
      ])
    const near = await view(58.29, 15)
    expect(near.lines).toHaveLength(2)
    expect(near.lines.map((l) => l.length).sort((a, b) => a - b)).toEqual([50, 51])
    const far = await view(59.5, 15)
    expect(far.lines).toEqual([])
    const zoomedOut = await view(58.29, 9)
    // every 8th point, plus the last, so the chunks still meet
    expect(zoomedOut.lines.map((l) => l.length).sort((a, b) => a - b)).toEqual([8, 8])
  })

  it("refuses a chunk that is not a path", async () => {
    await expect(upload(randomUUID(), 5, [[58.3, 23.6]])).rejects.toThrow(/2 to 600 points/)
    await expect(upload(randomUUID(), 6, [[58.3, 23.6], [258.3, 23.6]])).rejects.toThrow(/not a position/)
  })

  it("is Lucent's admin's alone, and a drive can come off the map", async () => {
    for (const actor of [{ userId: world.a.owner.authId }, { role: "anon" as const }]) {
      await expectDenied(world.db, actor, "select public.map_tracks_viewport(58, 23, 59, 24, 15)")
      await expectDenied(world.db, actor, "select public.map_track_delete($1::uuid)", [TRACK])
      const rows = await asRole(world.db, actor, (tx) => tx.query("select id from public.map_track_chunks")).catch(
        () => []
      )
      expect(rows).toEqual([])
    }
    await expectDenied(world.db, aal1Admin(), "select public.map_track_delete($1::uuid)", [TRACK])
    await asAdmin("select public.map_track_delete($1::uuid) as r", [TRACK])
    const after = await asAdmin<{ lines: unknown[] }>("select public.map_tracks_viewport(58.29, 23.5, 58.34, 23.7, 15) as r")
    expect(after.lines).toEqual([])
  })
})

describe("Lucent's admin only", () => {
  let pin: string
  let office: string

  beforeAll(async () => {
    pin = (await capture({ lat: 23.7, lng: 58.1, sign_phone: "91239999", name: "سري" })).id
    office = (
      await asAdmin<{ id: string }>("select public.map_capture_office($1::jsonb) as r", [
        JSON.stringify({ lat: 23.701, lng: 58.101, name: "مكتب" }),
      ])
    ).id
  })

  const outsiders = () => [
    { label: "an office owner", actor: { userId: world.a.owner.authId } },
    { label: "an office manager", actor: { userId: world.b.manager.authId } },
    { label: "a tenant", actor: { userId: world.a.tenant.authId } },
    { label: "a visitor", actor: { role: "anon" as const } },
  ]

  it("gives an office user zero rows from every map table, whatever they ask", async () => {
    for (const { label, actor } of outsiders()) {
      for (const table of ["map_buildings", "map_offices", "map_visits", "map_geocode_cache"]) {
        const rows = await asRole(world.db, actor, (tx) =>
          tx.query(`select * from public.${table} limit 5`)
        ).catch(() => [])
        expect(rows, `${label} read ${table}`).toEqual([])
      }
    }
  })

  it("refuses every reading door to anyone but the admin", async () => {
    const reads: [string, unknown[]][] = [
      ["select public.map_viewport(50, 15, 60, 27, 7, '{}'::jsonb)", []],
      ["select public.map_nearby(23.7, 58.1, 25)", []],
      ["select public.map_detail('building', $1::uuid)", [pin]],
      ["select public.map_detail('office', $1::uuid)", [office]],
      ["select public.map_search('سري')", []],
      ["select public.map_review_queue(10)", []],
      ["select public.map_research_list(10)", []],
      ["select public.map_coverage()", []],
      ["select public.map_route_candidates('{}'::jsonb, 10)", []],
      ["select public.map_places()", []],
      ["select public.map_summary()", []],
    ]
    for (const { actor } of outsiders()) {
      for (const [sql, params] of reads) {
        await expectDenied(world.db, actor, sql, params)
      }
    }
  })

  it("refuses every writing door to an office user handed a real pin's id, leaving it untouched", async () => {
    const before = await building(pin)
    const writes: [string, unknown[]][] = [
      ["select public.map_capture_building($1::jsonb)", [JSON.stringify({ lat: 23.7, lng: 58.1 })]],
      ["select public.map_capture_office($1::jsonb)", [JSON.stringify({ lat: 23.7, lng: 58.1 })]],
      ["select public.map_update_building($1::uuid, $2::jsonb)", [pin, JSON.stringify({ name: "x", status: "client" })]],
      ["select public.map_update_office($1::uuid, $2::jsonb)", [office, JSON.stringify({ name: "x" })]],
      ["select public.map_attach_media('photo', $1::uuid, $2::jsonb)", [pin, JSON.stringify({ path: "x.jpg" })]],
      ["select public.map_log_visit($1::jsonb)", [JSON.stringify({ building_id: pin, kind: "call" })]],
      ["select public.map_delete('building', $1::uuid)", [pin]],
      ["select public.map_delete('office', $1::uuid)", [office]],
      ["select public.map_convert_to_prospect('building', $1::uuid)", [pin]],
      ["select public.map_convert_to_prospect('office', $1::uuid)", [office]],
    ]
    for (const { actor } of outsiders()) {
      for (const [sql, params] of writes) {
        await expectDenied(world.db, actor, sql, params)
      }
    }
    const after = await building(pin)
    expect(after).toEqual(before)
  })

  it("lets the admin read without two-factor, but act only with it", async () => {
    const v = await asRole(world.db, aal1Admin(), (tx) =>
      tx.query<{ r: { mode: string } }>("select public.map_viewport(50, 15, 60, 27, 7, '{}'::jsonb) as r")
    )
    expect(v[0].r.mode).toBe("clusters")
    const msg = await expectDenied(world.db, aal1Admin(), "select public.map_update_building($1::uuid, $2::jsonb)", [
      pin,
      JSON.stringify({ name: "x" }),
    ])
    expect(msg).toMatch(/two-factor/)
    const rows = await asRole(world.db, aal1Admin(), (tx) =>
      tx.query("select id from public.map_buildings where id = $1", [pin])
    )
    expect(rows).toHaveLength(1)
  })

  it("never lets a client write a map table directly", async () => {
    for (const actor of [aal2Admin(), { userId: world.a.owner.authId }]) {
      await expectDenied(world.db, actor, "insert into public.map_buildings (lat, lng) values (23, 58)")
      await expectDenied(world.db, actor, "update public.map_buildings set name = 'x' where id = $1", [pin])
      await expectDenied(world.db, actor, "delete from public.map_visits")
    }
  })
})
