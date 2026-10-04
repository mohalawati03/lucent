import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * 0052 — prospects, Lucent's own sales pipeline (the Oct 2026 website spec §10).
 *
 * What the spec asks of it, rule by rule: a demo request from the website lands
 * as a LEAD due TOMORROW and tells the founder; the founder adds calls and
 * Instagram enquiries by hand with their source; and — like every other table of
 * Lucent's own — no office, no visitor and no signed-in customer reads or writes
 * a prospect except through the doors below.
 */

let world: World

const svc = <T,>(run: Parameters<typeof asRole<T>>[2]) =>
  asRole(world.db, { role: "service_role" }, run)

const aal2Admin = () => ({ userId: world.platformAdmin.authId, claims: { aal: "aal2" } })
const aal1Admin = () => ({ userId: world.platformAdmin.authId })

type Submitted = { id: string; duplicate: boolean }

const submit = (payload: Record<string, unknown>) =>
  svc((tx) =>
    tx.query<{ r: Submitted }>("select public.prospect_submit($1::jsonb) as r", [
      JSON.stringify(payload),
    ])
  ).then((rows) => rows[0].r)

const row = (id: string) =>
  svc((tx) =>
    tx.query<Record<string, unknown>>(
      `select *, next_action_date::text as next_action_text from public.prospects where id = $1`,
      [id]
    )
  ).then((rows) => rows[0])

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world?.db.close()
})

describe("the website's demo request", () => {
  let first: Submitted

  it("files a lead due tomorrow in Muscat, with everything the form asked", async () => {
    first = await submit({
      name: "Khalid Al Rawahi",
      office_name: "Al Noor Real Estate",
      phone: "+968 9123 4567",
      area: "Al Khuwair",
      unit_count: "140",
      plan_interest: "rental",
      current_system: "excel",
      message: "We manage four buildings.",
      source: "website",
      locale: "ar",
      source_page: "/ar/demo",
    })
    expect(first.duplicate).toBe(false)

    const p = await row(first.id)
    expect(p).toMatchObject({
      name: "Khalid Al Rawahi",
      office_name: "Al Noor Real Estate",
      unit_count: 140,
      plan_interest: "rental",
      current_system: "excel",
      source: "website",
      stage: "lead",
      locale: "ar",
    })
    const tomorrow = await world.db.query<{ d: string }>(
      "select ((now() at time zone 'Asia/Muscat')::date + 1)::text as d"
    )
    expect(p.next_action_text).toBe(tomorrow.rows[0].d)
  })

  it("tells the founder once, with a link straight to the prospect", async () => {
    const notes = await svc((tx) =>
      tx.query<{ kind: string; title_en: string; link: string }>(
        "select kind, title_en, link from public.admin_notifications where dedupe_key = $1",
        [`prospect:${first.id}`]
      )
    )
    expect(notes).toHaveLength(1)
    expect(notes[0].kind).toBe("prospect_new")
    expect(notes[0].title_en).toContain("Khalid Al Rawahi")
    expect(notes[0].link).toBe(`/admin/prospects?open=${first.id}`)
  })

  it("treats the same phone inside a day as the same person pressing twice", async () => {
    const again = await submit({
      name: "Khalid",
      phone: "0096891234567",
      message: "Also interested in the developer portal.",
    })
    expect(again).toEqual({ id: first.id, duplicate: true })
    const p = await row(first.id)
    expect(String(p.message)).toContain("We manage four buildings.")
    expect(String(p.message)).toContain("developer portal")
    const count = await svc((tx) =>
      tx.query<{ n: number }>(
        "select count(*)::int as n from public.admin_notifications where kind = 'prospect_new'"
      )
    )
    expect(count[0].n).toBe(1)
  })

  it("keeps only the sources the website may claim", async () => {
    const r = await submit({ name: "Sara", phone: "+968 9555 0101", source: "call_in" })
    expect((await row(r.id)).source).toBe("website")
    const ig = await submit({ name: "Huda", phone: "+968 9555 0202", source: "instagram" })
    expect((await row(ig.id)).source).toBe("instagram")
  })

  it("refuses a nameless or unreachable enquiry", async () => {
    await expect(submit({ phone: "+968 9555 0303" })).rejects.toThrow(/name is required/)
    await expect(submit({ name: "Nobody" })).rejects.toThrow(/phone number or an email/)
    await expect(submit({ name: "Nobody", email: "not-an-email" })).rejects.toThrow(
      /phone number or an email/
    )
  })

  it("is the server's door only: no visitor and no customer may call it", async () => {
    const payload = JSON.stringify({ name: "Spam", phone: "+968 9000 0000" })
    for (const actor of [
      { role: "anon" as const },
      { userId: world.a.owner.authId },
      aal2Admin(),
    ]) {
      await expectDenied(world.db, actor, "select public.prospect_submit($1::jsonb)", [payload])
    }
  })
})

describe("the pipeline's privacy", () => {
  it("is unreadable and unwritable to every client role", async () => {
    for (const actor of [
      { role: "anon" as const },
      { userId: world.a.owner.authId },
      { userId: world.b.manager.authId },
    ]) {
      await expectDenied(world.db, actor, "select * from public.prospects")
      await expectDenied(
        world.db,
        actor,
        "insert into public.prospects (name, phone) values ('x', '+96890000000')"
      )
    }
  })

  it("lists only for Lucent's own admin", async () => {
    await expectDenied(world.db, { userId: world.a.owner.authId }, "select public.admin_prospects_list()")
    await expectDenied(world.db, { role: "anon" }, "select public.admin_prospects_list()")
    const list = await asRole(world.db, aal1Admin(), (tx) =>
      tx.query<{ l: { name: string }[] }>("select public.admin_prospects_list() as l")
    )
    expect(list[0].l.map((p) => p.name)).toContain("Khalid Al Rawahi")
  })
})

describe("working the pipeline", () => {
  let manual: string

  it("needs a two-factor session to write, and refuses everyone else", async () => {
    const payload = JSON.stringify({ name: "Walk-in", phone: "+968 9777 1111", source: "walk_in" })
    await expectDenied(world.db, aal1Admin(), "select public.admin_prospect_save(null, $1::jsonb)", [payload])
    await expectDenied(
      world.db,
      { userId: world.a.owner.authId },
      "select public.admin_prospect_save(null, $1::jsonb)",
      [payload]
    )
  })

  it("adds a call by hand with its source, due tomorrow by default", async () => {
    const rows = await asRole(world.db, aal2Admin(), (tx) =>
      tx.query<{ id: string }>("select public.admin_prospect_save(null, $1::jsonb) as id", [
        JSON.stringify({ name: "Ahmed Al Busaidi", phone: "+968 9888 2222", source: "call_in", unit_count: 30 }),
      ])
    )
    manual = rows[0].id
    const p = await row(manual)
    expect(p).toMatchObject({ source: "call_in", stage: "lead", unit_count: 30 })
    expect(p.next_action_date).not.toBeNull()
  })

  it("moves a prospect along its stages", async () => {
    await asRole(world.db, aal2Admin(), (tx) =>
      tx.query("select public.admin_prospect_save($1, $2::jsonb)", [
        manual,
        JSON.stringify({
          name: "Ahmed Al Busaidi",
          phone: "+968 9888 2222",
          source: "call_in",
          stage: "demo",
          next_action_date: "2034-03-01",
          notes: "Demo booked for Sunday.",
        }),
      ])
    )
    const p = await row(manual)
    expect(p).toMatchObject({ stage: "demo", notes: "Demo booked for Sunday.", next_action_text: "2034-03-01" })
  })

  it("refuses an unknown stage and a prospect that does not exist", async () => {
    const bad = JSON.stringify({ name: "X", phone: "+968 9888 2222", source: "call_in", stage: "maybe" })
    await expectDenied(world.db, aal2Admin(), "select public.admin_prospect_save($1, $2::jsonb)", [manual, bad])
    const ok = JSON.stringify({ name: "X", phone: "+968 9888 2222", source: "call_in" })
    await expectDenied(world.db, aal2Admin(), "select public.admin_prospect_save($1, $2::jsonb)", [
      "00000000-0000-4000-8000-000000000000",
      ok,
    ])
  })

  it("deletes with two-factor only, and takes the notification with it", async () => {
    const spam = await submit({ name: "Spam Bot", phone: "+968 9999 9999" })
    await expectDenied(world.db, aal1Admin(), "select public.admin_prospect_delete($1)", [spam.id])
    await expectDenied(world.db, { userId: world.a.owner.authId }, "select public.admin_prospect_delete($1)", [spam.id])
    await asRole(world.db, aal2Admin(), (tx) => tx.query("select public.admin_prospect_delete($1)", [spam.id]))
    expect(await row(spam.id)).toBeUndefined()
    const notes = await svc((tx) =>
      tx.query("select 1 from public.admin_notifications where dedupe_key = $1", [`prospect:${spam.id}`])
    )
    expect(notes).toHaveLength(0)
  })
})
