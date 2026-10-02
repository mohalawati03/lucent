import { createHash, randomUUID } from "node:crypto"

import type { PGlite } from "@electric-sql/pglite"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, createTestDb } from "../migrations"
import { createPgliteTarget } from "../seed/pglite-target"
import { writeWorld } from "../seed/writer"
import { buildDemoWorld } from "../seed/world"
import { n } from "./world"

/**
 * The nightly demo refresh: the seed writes the demo office again around
 * today's date, in one transaction (seed/sql-target.ts). What it promises:
 *
 *   1. The office is the new day's: every date moves with it, the numbers are
 *      assigned as on a first seed, and the Overview's cache is restated.
 *   2. A visitor mid-demo keeps their copy: the sandbox registry cascades from
 *      the template, and the refresh puts it back.
 *   3. A refresh that fails changes nothing: the old office stays whole.
 *   4. The reset leaves no trail: deleting the old office writes no audit rows
 *      (which would point at an organisation being removed).
 */

let db: PGlite
let templateId: string
let sandboxId: string

const FIRST_DAY = "2026-08-11"
const NEXT_DAY = "2026-10-02"

const svc = <T,>(run: Parameters<typeof asRole<T>>[2]) => asRole(db, { role: "service_role" }, run)

const seed = async (today: string, corrupt?: (world: ReturnType<typeof buildDemoWorld>) => void) => {
  const world = buildDemoWorld({ today })
  corrupt?.(world)
  const target = await createPgliteTarget(db)
  try {
    await writeWorld(target, world)
  } finally {
    await target.close()
  }
  return world
}

const one = async <T,>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows[0] as T

beforeAll(async () => {
  db = await createTestDb()
  const world = await seed(FIRST_DAY)
  templateId = world.orgIds[0]

  // A visitor starts a demo: fresh accounts for the office, then the copy.
  const office = (
    await db.query<{ id: string }>("select id from public.users where org_id = $1", [templateId])
  ).rows
  const users: Record<string, string> = {}
  for (const { id } of office) {
    const fresh = randomUUID()
    await db.query("insert into auth.users (id, email) values ($1, $2)", [
      fresh,
      `sbx-${fresh.slice(0, 8)}@demo.lucentsuite.test`,
    ])
    users[id] = fresh
  }
  sandboxId = randomUUID()
  await svc((tx) =>
    tx.query(
      `select public.demo_clone_organization($1, $2, $3, $4::jsonb, $5::jsonb,
              now() + interval '3 hours', $6, 'iphash')`,
      [
        templateId,
        sandboxId,
        `demo-${sandboxId.replace(/-/g, "").slice(0, 16)}`,
        JSON.stringify(users),
        JSON.stringify({ owner: Object.values(users)[0] }),
        createHash("sha256").update("secret").digest("hex"),
      ]
    )
  )

  await seed(NEXT_DAY)
}, 240_000)

afterAll(async () => {
  await db?.close()
})

describe("the refreshed office", () => {
  it("is the new day's world, under the same organisation id", async () => {
    const org = await one<{ id: string; born: string }>(
      "select id, (created_at at time zone 'UTC')::date::text as born from public.organizations where slug = 'al-manara'"
    )
    expect(org.id).toBe(templateId)
    // demo.ts dates the office's founding 332 days before its today.
    const expected = await one<{ d: string }>("select ($1::date - 332)::text as d", [NEXT_DAY])
    expect(org.born).toBe(expected.d)
  })

  it("holds exactly the new world, with nothing left over from the old one", async () => {
    const world = buildDemoWorld({ today: NEXT_DAY })
    for (const table of ["contracts", "cheques", "payments", "units", "notifications"] as const) {
      const row = await one<{ c: number }>(`select count(*)::int as c from public.${table} where org_id = $1`, [
        templateId,
      ])
      expect(n(row.c), table).toBe(world.rows[table].length)
    }
  })

  it("has its contract and receipt numbers assigned, as on a first seed", async () => {
    const row = await one<{ contracts: number; receipts: number }>(
      `select (select count(*)::int from public.contracts where org_id = $1 and contract_number is null) as contracts,
              (select count(*)::int from public.payments where org_id = $1 and receipt_number is null) as receipts`,
      [templateId]
    )
    expect(row).toEqual({ contracts: 0, receipts: 0 })
  })

  it("has the Overview's cache restated", async () => {
    const row = await one<{ c: number }>(
      "select count(*)::int as c from public.dashboard_org_metrics where org_id = $1",
      [templateId]
    )
    expect(n(row.c)).toBe(1)
  })

  it("left no trail of the old office's removal", async () => {
    const row = await one<{ c: number }>(
      "select count(*)::int as c from public.audit_log where org_id = $1 and action like '%.purged'",
      [templateId]
    )
    expect(n(row.c)).toBe(0)
  })
})

describe("a visitor mid-demo", () => {
  it("keeps their sandbox, still registered against the template", async () => {
    const row = await one<{ template_org_id: string } | undefined>(
      "select template_org_id from public.demo_sandboxes where sandbox_org_id = $1",
      [sandboxId]
    )
    expect(row?.template_org_id).toBe(templateId)
  })

  it("keeps everything in it", async () => {
    const row = await one<{ c: number }>("select count(*)::int as c from public.contracts where org_id = $1", [
      sandboxId,
    ])
    expect(n(row.c)).toBe(buildDemoWorld({ today: FIRST_DAY }).rows.contracts.length)
  })
})

describe("a refresh that fails", () => {
  it("rolls back whole: the office and the sandbox registry are as they were", async () => {
    const before = await one<{ born: string; cheques: number }>(
      `select created_at::text as born,
              (select count(*)::int from public.cheques where org_id = o.id) as cheques
         from public.organizations o where o.id = $1`,
      [templateId]
    )

    await expect(
      seed("2026-12-01", (world) => {
        // A cheque for a contract that does not exist: the insert fails late,
        // after the old office has already been deleted inside the transaction.
        world.rows.cheques[world.rows.cheques.length - 1].contract_id = randomUUID()
      })
    ).rejects.toThrow()

    const after = await one<{ born: string; cheques: number }>(
      `select created_at::text as born,
              (select count(*)::int from public.cheques where org_id = o.id) as cheques
         from public.organizations o where o.id = $1`,
      [templateId]
    )
    expect(after).toEqual(before)
    const sandbox = await one<{ c: number }>(
      "select count(*)::int as c from public.demo_sandboxes where sandbox_org_id = $1",
      [sandboxId]
    )
    expect(n(sandbox.c)).toBe(1)
  })
})
