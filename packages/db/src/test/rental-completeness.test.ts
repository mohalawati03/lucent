import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * The rental page, made true (0055 + 0056). What is proved here:
 *
 *   1. Contracts are announced at 90, 60, 30 and 7 days — and one entered late
 *      lands at the stage it fits, titled with its real days left.
 *   2. A shop's CR (on the tenant), its municipality licence (on the lease) and
 *      a unit's permit are each announced before they expire, and once more if
 *      they lapse; a CR is only chased while its holder is a current tenant.
 *   3. Income sources (billboards, parking, antennas, ATM and vending space)
 *      are let like units but are not units: they leave the building's count,
 *      the monthly bill's count, the Overview's occupancy and the vacancy alert.
 *   4. A recurring expense writes each occurrence on its date, anchored to the
 *      template (31 Jan, 28 Feb, 31 Mar), never twice, never past its end, and
 *      never again once the office removed it.
 *   5. The office writes the new terms through the ordinary grants; only the
 *      generator decides which template an occurrence came from.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const service = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  asRole(world.db, { role: "service_role" }, (tx) => tx.query<R>(sql, params))

const as = (actor: { authId: string; email: string }) => ({ userId: actor.authId, email: actor.email })

const generate = () => service("select public.generate_notifications()")

const isoDate = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10)

const forEntity = (entityId: string, type?: string) =>
  service<{ type: string; title_en: string; title_ar: string; dedupe_key: string }>(
    `select type, title_en, title_ar, dedupe_key
       from public.notifications
      where entity_id = $1 and ($2::text is null or type = $2)
      order by dedupe_key`,
    [entityId, type ?? null]
  )

const newBuilding = async (): Promise<string> => {
  const id = randomUUID()
  await service(
    "insert into public.buildings (id, org_id, name_en) values ($1, $2, $3)",
    [id, world.a.id, `Test building ${id.slice(0, 6)}`]
  )
  return id
}

const newUnit = async (
  opts: { type?: string; buildingId?: string; status?: string; vacantSince?: string | null } = {}
): Promise<string> => {
  const id = randomUUID()
  await service(
    `insert into public.units (id, org_id, building_id, unit_number, type, status, vacant_since)
     values ($1, $2, $3, $4, $5::public.unit_type, $6::public.unit_status, $7)`,
    [
      id,
      world.a.id,
      opts.buildingId ?? world.a.buildingId,
      `T-${id.slice(0, 8)}`,
      opts.type ?? "apartment",
      opts.status ?? "vacant",
      opts.vacantSince ?? null,
    ]
  )
  return id
}

const newTenant = async (cr?: { number: string; expiry: string }): Promise<string> => {
  const id = randomUUID()
  await service(
    `insert into public.tenants (id, org_id, name_en, cr_number, cr_expiry_date)
     values ($1, $2, $3, $4, $5)`,
    [id, world.a.id, `Trading LLC ${id.slice(0, 4)}`, cr?.number ?? null, cr?.expiry ?? null]
  )
  return id
}

const newContract = async (
  unitId: string,
  tenantId: string,
  endOffsetDays: number,
  extra: { licenceNumber?: string; licenceExpiry?: string; status?: string } = {}
): Promise<string> => {
  const id = randomUUID()
  await service(
    `insert into public.contracts
       (id, org_id, unit_id, tenant_id, start_date, end_date, rent_baisa, status,
        licence_number, licence_expiry_date)
     values ($1, $2, $3, $4, $5, $6, 300000, $7::public.contract_status, $8, $9)`,
    [
      id,
      world.a.id,
      unitId,
      tenantId,
      isoDate(endOffsetDays - 365),
      isoDate(endOffsetDays),
      extra.status ?? "active",
      extra.licenceNumber ?? null,
      extra.licenceExpiry ?? null,
    ]
  )
  return id
}

// ─────────────────────────────────────────────────────────────────────────────

describe("contract expiry alerts", () => {
  it("announces a contract 90 days out, once", async () => {
    const contractId = await newContract(await newUnit(), await newTenant(), 90)
    await generate()
    const first = await forEntity(contractId, "contract_expiring")
    expect(first.length).toBeGreaterThan(0)
    expect(first.every((r) => r.dedupe_key === `contract_expiring:${contractId}:90d`)).toBe(true)
    expect(first[0].title_en).toBe("Contract expiring in 90 days")
    expect(first[0].title_ar).toBe("عقد ينتهي خلال 90 يومًا")

    await generate()
    expect(await forEntity(contractId, "contract_expiring")).toHaveLength(first.length)
  })

  it("puts a contract entered late at the stage it fits, titled with its real days left", async () => {
    const contractId = await newContract(await newUnit(), await newTenant(), 20)
    await generate()
    const rows = await forEntity(contractId, "contract_expiring")
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((r) => r.dedupe_key.endsWith(":30d"))).toBe(true)
    expect(rows[0].title_en).toBe("Contract expiring in 20 days")
    expect(rows[0].title_ar).toBe("عقد ينتهي خلال 20 يومًا")
  })

  it("says tomorrow, not 'in 1 days'", async () => {
    const contractId = await newContract(await newUnit(), await newTenant(), 1)
    await generate()
    const rows = await forEntity(contractId, "contract_expiring")
    expect(rows[0].title_en).toBe("Contract expiring tomorrow")
    expect(rows[0].title_ar).toBe("عقد ينتهي غدًا")
    expect(rows[0].dedupe_key.endsWith(":7d")).toBe(true)
  })

  it("leaves a contract four months out alone", async () => {
    const contractId = await newContract(await newUnit(), await newTenant(), 120)
    await generate()
    expect(await forEntity(contractId, "contract_expiring")).toHaveLength(0)
  })
})

describe("a shop's CR, licence and permit", () => {
  it("chases a current tenant's CR at 60 days", async () => {
    const tenantId = await newTenant({ number: "1234567", expiry: isoDate(45) })
    await newContract(await newUnit({ type: "shop" }), tenantId, 200)
    await generate()
    const rows = await forEntity(tenantId, "cr_expiring")
    expect(rows.length).toBeGreaterThan(0)
    expect(rows[0].dedupe_key).toBe(`cr_expiring:${tenantId}:${isoDate(45)}:60d`)
    expect(rows[0].title_en).toBe("Tenant CR expiring in 45 days")
  })

  it("says so once more when a CR has lapsed", async () => {
    const tenantId = await newTenant({ number: "7654321", expiry: isoDate(-10) })
    await newContract(await newUnit({ type: "shop" }), tenantId, 200)
    await generate()
    const rows = await forEntity(tenantId, "cr_expiring")
    expect(rows[0].title_en).toBe("Tenant CR expired")
    expect(rows[0].dedupe_key.endsWith(":lapsed")).toBe(true)
  })

  it("does not chase the CR of someone who is no longer a tenant", async () => {
    const tenantId = await newTenant({ number: "1111111", expiry: isoDate(20) })
    await newContract(await newUnit({ type: "shop" }), tenantId, 200, { status: "terminated" })
    await generate()
    expect(await forEntity(tenantId, "cr_expiring")).toHaveLength(0)
  })

  it("chases the municipality licence on a live lease at 30 days", async () => {
    const contractId = await newContract(await newUnit({ type: "shop" }), await newTenant(), 300, {
      licenceNumber: "LIC-88",
      licenceExpiry: isoDate(25),
    })
    await generate()
    const rows = await forEntity(contractId, "licence_expiring")
    expect(rows.length).toBeGreaterThan(0)
    expect(rows[0].dedupe_key).toBe(`licence_expiring:${contractId}:${isoDate(25)}:30d`)
    expect(rows[0].title_en).toBe("Shop licence expiring in 25 days")
  })

  it("chases a billboard's permit, but not on an archived unit", async () => {
    const live = await newUnit({ type: "billboard" })
    const archived = await newUnit({ type: "billboard" })
    await service(
      "update public.units set permit_number = 'P-1', permit_expiry_date = $2 where id = $1",
      [live, isoDate(60)]
    )
    await service(
      "update public.units set permit_number = 'P-2', permit_expiry_date = $2, archived_at = now() where id = $1",
      [archived, isoDate(60)]
    )
    await generate()
    const rows = await forEntity(live, "permit_expiring")
    expect(rows.length).toBeGreaterThan(0)
    expect(rows[0].dedupe_key).toBe(`permit_expiring:${live}:${isoDate(60)}:60d`)
    expect(await forEntity(archived, "permit_expiring")).toHaveLength(0)
  })
})

describe("income sources are not units", () => {
  it("are left out of the vacancy alert", async () => {
    const billboard = await newUnit({ type: "billboard", vacantSince: isoDate(-45) })
    const flat = await newUnit({ type: "apartment", vacantSince: isoDate(-45) })
    await generate()
    expect(await forEntity(billboard, "unit_vacant")).toHaveLength(0)
    expect((await forEntity(flat, "unit_vacant")).length).toBeGreaterThan(0)
  })

  it("are left out of the building's own count, and re-counted when a type changes", async () => {
    const buildingId = await newBuilding()
    await newUnit({ buildingId, type: "apartment" })
    const parking = await newUnit({ buildingId, type: "parking" })
    await newUnit({ buildingId, type: "antenna" })
    const totals = () =>
      service<{ total_units: number; vacant_units: number }>(
        "select total_units, vacant_units from public.buildings where id = $1",
        [buildingId]
      ).then((rows) => rows[0])

    expect(await totals()).toEqual({ total_units: 1, vacant_units: 1 })

    await service("update public.units set type = 'apartment' where id = $1", [parking])
    expect(await totals()).toEqual({ total_units: 2, vacant_units: 2 })
  })

  it("are left out of the monthly count the bill is raised from", async () => {
    await newUnit({ type: "atm" })
    await newUnit({ type: "vending" })
    const future = new Date(Date.now() + 70 * 86_400_000).toISOString()
    await service("select public.take_unit_snapshot($1::timestamptz)", [future])

    const [snapshot] = await service<{ unit_count: number }>(
      `select unit_count from public.unit_count_snapshots
        where org_id = $1 and counted_at = $2::timestamptz`,
      [world.a.id, future]
    )
    const [expected] = await service<{ c: number }>(
      `select count(*)::int as c from public.units
        where org_id = $1 and deleted_at is null and archived_at is null
          and type::text not in ('billboard', 'parking', 'antenna', 'atm', 'vending')`,
      [world.a.id]
    )
    expect(n(snapshot.unit_count)).toBe(n(expected.c))
  })

  it("are left out of the Overview's occupancy", async () => {
    await newUnit({ type: "billboard", status: "occupied" })
    await service("select public.refresh_dashboard_metrics($1)", [world.a.id])
    const [metrics] = await service<{ total_units: number }>(
      "select total_units from public.dashboard_org_metrics where org_id = $1",
      [world.a.id]
    )
    const [expected] = await service<{ c: number }>(
      `select count(*)::int as c from public.units
        where org_id = $1 and deleted_at is null and archived_at is null
          and type::text not in ('billboard', 'parking', 'antenna', 'atm', 'vending')`,
      [world.a.id]
    )
    expect(n(metrics.total_units)).toBe(n(expected.c))
  })
})

describe("recurring expenses", () => {
  const template = async (opts: {
    date: string
    recurrence: string
    until?: string
    amount?: number
  }): Promise<string> => {
    const id = randomUUID()
    await service(
      `insert into public.expenses
         (id, org_id, building_id, category, amount_baisa, expense_date, vendor,
          recurrence, recurs_until)
       values ($1, $2, $3, 'cleaning', $4, $5, 'Shine Co', $6, $7)`,
      [id, world.a.id, world.a.buildingId, opts.amount ?? 120000, opts.date, opts.recurrence, opts.until ?? null]
    )
    return id
  }

  const occurrences = (parentId: string) =>
    service<{ expense_date: string; amount_baisa: number; recurrence: string }>(
      `select expense_date::text, amount_baisa, recurrence from public.expenses
        where recurrence_parent_id = $1 and deleted_at is null order by expense_date`,
      [parentId]
    )

  const run = (today: string) =>
    service<{ generate_recurring_expenses: number }>(
      "select public.generate_recurring_expenses($1::date, $2)",
      [today, world.a.id]
    ).then((rows) => n(rows[0].generate_recurring_expenses))

  it("writes each monthly occurrence on its date, anchored to the template", async () => {
    const id = await template({ date: "2026-01-31", recurrence: "monthly" })
    await run("2026-04-30")
    expect((await occurrences(id)).map((r) => r.expense_date)).toEqual([
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
    ])
    expect((await occurrences(id)).every((r) => n(r.amount_baisa) === 120000 && r.recurrence === "none")).toBe(true)
  })

  it("never writes an occurrence twice", async () => {
    const id = await template({ date: "2026-02-10", recurrence: "monthly" })
    await run("2026-05-15")
    const before = (await occurrences(id)).length
    expect(before).toBe(3)
    await run("2026-05-15")
    expect(await occurrences(id)).toHaveLength(before)
  })

  it("stops at its end date, and steps by the quarter", async () => {
    const id = await template({ date: "2026-01-15", recurrence: "quarterly", until: "2026-08-01" })
    await run("2027-01-01")
    expect((await occurrences(id)).map((r) => r.expense_date)).toEqual(["2026-04-15", "2026-07-15"])
  })

  it("does not put back an occurrence the office removed", async () => {
    const id = await template({ date: "2026-03-01", recurrence: "monthly" })
    await run("2026-05-01")
    await service(
      "update public.expenses set deleted_at = now() where recurrence_parent_id = $1 and expense_date = '2026-04-01'",
      [id]
    )
    await run("2026-06-01")
    expect((await occurrences(id)).map((r) => r.expense_date)).toEqual(["2026-05-01", "2026-06-01"])
  })

  it("stops when the template is removed", async () => {
    const id = await template({ date: "2026-01-05", recurrence: "monthly" })
    await service("update public.expenses set deleted_at = now() where id = $1", [id])
    await run("2026-06-01")
    expect(await occurrences(id)).toHaveLength(0)
  })

  it("is the generator's to run, not a client's", async () => {
    const message = await expectDenied(
      world.db,
      as(world.a.manager),
      "select public.generate_recurring_expenses(current_date, null)"
    )
    expect(message).toMatch(/permission denied/i)
  })

  it("lets a manager set how often, but never which template an occurrence came from", async () => {
    const id = randomUUID()
    await asRole(world.db, as(world.a.manager), (tx) =>
      tx.query(
        `insert into public.expenses
           (id, org_id, building_id, category, amount_baisa, expense_date, recurrence, recurs_until)
         values ($1, $2, $3, 'lifts', 45000, '2026-01-01', 'monthly', '2026-12-31')`,
        [id, world.a.id, world.a.buildingId]
      )
    )
    const message = await expectDenied(
      world.db,
      as(world.a.manager),
      "update public.expenses set recurrence_parent_id = $1 where id = $1",
      [id]
    )
    expect(message).toMatch(/permission denied/i)
  })

  it("refuses an occurrence that would itself recur", async () => {
    const id = await template({ date: "2026-01-01", recurrence: "monthly" })
    const message = await expectDenied(
      world.db,
      { role: "service_role" },
      `insert into public.expenses
         (org_id, building_id, category, amount_baisa, expense_date, recurrence, recurrence_parent_id)
       values ($1, $2, 'cleaning', 1000, '2026-02-01', 'monthly', $3)`,
      [world.a.id, world.a.buildingId, id]
    )
    expect(message).toMatch(/expenses_occurrence_does_not_recur/)
  })
})

describe("the terms of a commercial lease", () => {
  it("are written by the office through the ordinary contract grants", async () => {
    const unitId = await newUnit({ type: "shop" })
    const tenantId = await newTenant()
    const id = randomUUID()
    await asRole(world.db, as(world.a.manager), (tx) =>
      tx.query(
        `insert into public.contracts
           (id, org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
            licence_number, licence_expiry_date, permitted_activity, signage_rights, fit_out_until)
         values ($1, $2, $3, $4, '2026-01-01', '2026-12-31', 450000,
                 'MUN-2231', '2026-11-30', 'Retail of mobile phones', 'One façade sign, 4 m by 1 m', '2026-02-28')`,
        [id, world.a.id, unitId, tenantId]
      )
    )
    const [row] = await asRole(world.db, as(world.a.staff), (tx) =>
      tx.query<{ permitted_activity: string; fit_out_until: string }>(
        "select permitted_activity, fit_out_until::text from public.contracts where id = $1",
        [id]
      )
    )
    expect(row).toEqual({ permitted_activity: "Retail of mobile phones", fit_out_until: "2026-02-28" })
  })

  it("refuse a fit-out that runs past the lease", async () => {
    const message = await expectDenied(
      world.db,
      { role: "service_role" },
      `insert into public.contracts
         (org_id, unit_id, tenant_id, start_date, end_date, rent_baisa, fit_out_until)
       values ($1, $2, $3, '2026-01-01', '2026-06-30', 100000, '2026-07-15')`,
      [world.a.id, await newUnit({ type: "shop" }), await newTenant()]
    )
    expect(message).toMatch(/contracts_fit_out_within_term/)
  })

  it("let staff record a tenant's CR", async () => {
    const tenantId = await newTenant()
    await asRole(world.db, as(world.a.staff), (tx) =>
      tx.query("update public.tenants set cr_number = '9988776', cr_expiry_date = '2027-03-01' where id = $1", [
        tenantId,
      ])
    )
    const [row] = await service<{ cr_number: string }>("select cr_number from public.tenants where id = $1", [
      tenantId,
    ])
    expect(row.cr_number).toBe("9988776")
  })
})
