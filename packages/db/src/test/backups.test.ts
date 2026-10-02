import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * 0054 — the nightly backup's export. The SLA promises a daily backup kept
 * for 30 days; these are the two functions the job reads through, and the
 * rule that matters about them: the service role, and nobody else, can read
 * a whole table with them — and only a table.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world?.db.close()
})

const svc = <T,>(run: Parameters<typeof asRole<T>>[2]) =>
  asRole(world.db, { role: "service_role" }, run)

describe("the backup export", () => {
  it("lists every public table and exports one whole", async () => {
    const names = await svc((tx) => tx.query<{ t: string[] }>("select public.backup_tables() as t"))
    expect(names[0].t).toEqual(expect.arrayContaining(["organizations", "units", "contracts", "prospects"]))

    const orgs = await svc((tx) =>
      tx.query<{ rows: { id: string }[] }>("select public.backup_table_json('organizations') as rows")
    )
    const ids = orgs[0].rows.map((o) => o.id)
    expect(ids).toEqual(expect.arrayContaining([world.a.id, world.b.id]))
  })

  it("reads only a public table, whatever name it is handed", async () => {
    for (const name of ["pg_authid", "users; drop table units", "auth.users", "nope"]) {
      await expectDenied(world.db, { role: "service_role" }, "select public.backup_table_json($1)", [name])
    }
  })

  it("is the service role's alone", async () => {
    for (const actor of [{ role: "anon" as const }, { userId: world.a.owner.authId }, {
      userId: world.platformAdmin.authId,
      claims: { aal: "aal2" },
    }]) {
      await expectDenied(world.db, actor, "select public.backup_table_json('organizations')")
      await expectDenied(world.db, actor, "select public.backup_tables()")
    }
  })
})
