import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * The October 2026 price list (0064), beyond the plain arithmetic that
 * billing.test.ts pins. What is proved:
 *
 *   1. THE PRIVATE BRACKETS. The bracket of the WHOLE active count prices
 *      every unit — the cliff at 100/101 left exactly as it is.
 *   2. A NEGOTIATED RATE. Only Lucent's admin sets one, never without a
 *      reason; the invoice bills it until its end date, then the list.
 *   3. THE ARCHIVE'S GUARDS. A unit with a tenancy, an open listing, a
 *      scheduled instalment, cheque or rent, or a charge this month cannot be
 *      archived, and the refusal says which; a manual archive needs a reason.
 *   4. SOLD UNITS ARCHIVE THEMSELVES — after the last instalment, after the
 *      paperwork grace of a sale paid in full (or 60 days if a commission is
 *      never collected), or from the next 1st when the office stops managing
 *      the unit; never when it keeps managing it; never past a guard.
 *   5. A RESTORED UNIT pays the rest of the month, pro rata, on the next
 *      invoice — unless the month's count already included it.
 *   6. AN ANNUAL TERM'S ADDITIONS are invoiced over 20 OMR at the bracket,
 *      floor and cap, else rolled to the renewal.
 *   7. THE WARNING. When the live count falls into a dearer bracket, the owner
 *      is told before the 1st prices it.
 *   8. Lucent's admin reads every client's meter; MRR is the meter's.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

type Who = { userId: string; email?: string }

const service = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  asRole(world.db, { role: "service_role" }, (tx) => tx.query<R>(sql, params))
const as = <R = Record<string, unknown>>(actor: Who, sql: string, params: unknown[] = []) =>
  asRole(world.db, actor, (tx) => tx.query<R>(sql, params))

const ownerA = (): Who => ({ userId: world.a.owner.authId, email: world.a.owner.email })
const managerA = (): Who => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const staffA = (): Who => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const ownerB = (): Who => ({ userId: world.b.owner.authId, email: world.b.owner.email })
const managerB = (): Who => ({ userId: world.b.manager.authId, email: world.b.manager.email })
const admin = (): Who => ({ userId: world.platformAdmin.authId })

/** The refusal's message, code and hint — the hint is how the app names a guard. */
const refusal = async (actor: Who, sql: string, params: unknown[] = []) => {
  try {
    await as(actor, sql, params)
  } catch (error) {
    const e = error as { message: string; code?: string; hint?: string }
    return { message: e.message, code: e.code, hint: e.hint }
  }
  throw new Error(`expected a refusal: ${sql}`)
}

const scalar = async (sql: string, params: unknown[] = []) =>
  n((await service<{ v: unknown }>(sql, params))[0].v)

const newUnit = async (orgId = world.a.id, buildingId = world.a.buildingId): Promise<string> => {
  const id = randomUUID()
  await service(
    `insert into public.units (id, org_id, building_id, unit_number, type, status)
     values ($1, $2, $3, $4, 'apartment', 'vacant')`,
    [id, orgId, buildingId, `P-${id.slice(0, 6)}`]
  )
  return id
}

/** A listing on a fresh unit of org A, with a commission so a sale books one. */
const newListing = async (unitId?: string): Promise<{ unitId: string; listingId: string }> => {
  const unit = unitId ?? (await newUnit())
  const listingId = randomUUID()
  await service(
    `insert into public.unit_sale_listings
       (id, org_id, unit_id, sale_number, asking_price_baisa, agent_user_id, commission_percent)
     values ($1, $2, $3, $4, 60000000, $5, 2)`,
    [listingId, world.a.id, unit, `SALE-T-${listingId.slice(0, 6)}`, world.a.manager.authId]
  )
  return { unitId: unit, listingId }
}

const sell = (listingId: string, keepManaging: boolean | null) =>
  as(managerA(), "select public.complete_unit_sale($1, 58000000, null, null, $2)", [
    listingId,
    keepManaging,
  ])

const runRules = (at: string) =>
  scalar("select public.run_unit_archive_rules($1::timestamptz) as v", [at])

const unitRow = async (unitId: string) =>
  (
    await service<{ archived_at: string | null; archived_by_rule: string | null; archive_reason: string | null }>(
      "select archived_at, archived_by_rule, archive_reason from public.units where id = $1",
      [unitId]
    )
  )[0]

/** 00:00 Asia/Muscat on the 1st of the month `ahead` months from now, as an ISO instant. */
const muscatFirst = async (ahead: number) =>
  (
    await service<{ v: string }>(
      `select to_char(((date_trunc('month', now() at time zone 'Asia/Muscat')
                         + make_interval(months => $1)) at time zone 'Asia/Muscat') at time zone 'UTC',
                      'YYYY-MM-DD"T"HH24:MI:SS"Z"') as v`,
      [ahead]
    )
  )[0].v

// ═══════════════════════════════════════════════════════════════════════════
// 1. The private brackets
// ═══════════════════════════════════════════════════════════════════════════

describe("the private brackets", () => {
  const bracket = (active: number | null) =>
    scalar("select app.subscription_bracket_rate_baisa($1::integer) as v", [active])
  const month = (active: number) =>
    scalar("select app.subscription_line_baisa($1::integer, 'monthly') as v", [active])

  it("prices 1–100 at 950, 101–250 at 850, 251–500 at 750 and 501+ at 650", async () => {
    expect(await bracket(null)).toBe(950)
    expect(await bracket(0)).toBe(950)
    expect(await bracket(1)).toBe(950)
    expect(await bracket(100)).toBe(950)
    expect(await bracket(101)).toBe(850)
    expect(await bracket(250)).toBe(850)
    expect(await bracket(251)).toBe(750)
    expect(await bracket(500)).toBe(750)
    expect(await bracket(501)).toBe(650)
    expect(await bracket(5_000)).toBe(650)
  })

  it("applies the bracket to EVERY active unit, so the cliff at 100/101 stays", async () => {
    // "Add one more unit and your bill goes down" — the sales gift, unsmoothed.
    expect(await month(100)).toBe(95_000)
    expect(await month(101)).toBe(85_850)
    // 120 units: 120 × 850, never 100 × 950 + 20 × 850.
    expect(await month(120)).toBe(102_000)
    expect(await month(250)).toBe(212_500)
    expect(await month(251)).toBe(188_250)
    // at 750 the cap binds from 334 units (333 × 750 = 249,750)
    expect(await month(333)).toBe(249_750)
    expect(await month(334)).toBe(250_000)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 2. A negotiated rate
// ═══════════════════════════════════════════════════════════════════════════

describe("a negotiated rate", () => {
  const terms = async () =>
    (
      await service<{ custom_rate_baisa: unknown; discount_reason: string | null; custom_rate_until: string | null }>(
        "select custom_rate_baisa, discount_reason, custom_rate_until::text from public.org_products where org_id = $1 and product = 'property'",
        [world.a.id]
      )
    )[0]

  it("is Lucent's admin's alone: an owner is refused for their own office and another", async () => {
    for (const org of [world.a.id, world.b.id]) {
      const r = await refusal(ownerA(), "select public.admin_set_custom_rate($1, 500, 'cheaper', null)", [org])
      expect(r.message).toMatch(/platform admin only/)
    }
    expect((await terms()).custom_rate_baisa).toBeNull()
  })

  it("is refused without its reason", async () => {
    const r = await refusal(admin(), "select public.admin_set_custom_rate($1, 700, '  ', null)", [world.a.id])
    expect(r.hint).toBe("reason_required")
    // and the table refuses one too, whoever writes it
    const raw = await service("select 1").then(async () =>
      service("update public.org_products set custom_rate_baisa = 700 where org_id = $1 and product = 'property'", [
        world.a.id,
      ]).then(
        () => "written",
        (e: Error) => e.message
      )
    )
    expect(raw).toMatch(/org_products_discount_reason_required/)
  })

  it("bills the negotiated rate until its end, then the list", async () => {
    await as(admin(), "select public.admin_set_custom_rate($1, 700, $2, '2031-01-01')", [
      world.a.id,
      "three-year agreement, 2028",
    ])
    const set = await terms()
    expect(n(set.custom_rate_baisa)).toBe(700)
    expect(set.discount_reason).toBe("three-year agreement, 2028")

    // the owner reads the rate, never Lucent's note about why
    const ownerView = await as<{ custom_rate_baisa: unknown; discount_reason: string | null }>(
      ownerA(),
      "select custom_rate_baisa, discount_reason from public.org_product_billing where org_id = $1",
      [world.a.id]
    )
    expect(n(ownerView[0].custom_rate_baisa)).toBe(700)
    expect(ownerView[0].discount_reason).toBeNull()
    const adminView = await as<{ discount_reason: string | null }>(
      admin(),
      "select discount_reason from public.org_product_billing where org_id = $1",
      [world.a.id]
    )
    expect(adminView[0].discount_reason).toBe("three-year agreement, 2028")

    // 60 units at the negotiated 700, the bracket kept on the line for history
    await service(
      "update public.org_products set billed_quantity = 60, activated_at = now() where org_id = $1 and product = 'property'",
      [world.a.id]
    )
    const line = async (period: string) => {
      const [{ id }] = await service<{ id: string }>(
        "select public.generate_subscription_invoice($1, $2) as id",
        [world.a.id, period]
      )
      return (
        await service<{ unit_rate_baisa: unknown; bracket_rate_baisa: unknown; rate_source: string; amount_baisa: unknown }>(
          "select unit_rate_baisa, bracket_rate_baisa, rate_source, amount_baisa from public.subscription_invoice_lines where invoice_id = $1 and line_kind = 'subscription'",
          [id]
        )
      )[0]
    }
    const during = await line("2030-06-01")
    expect(n(during.unit_rate_baisa)).toBe(700)
    expect(n(during.bracket_rate_baisa)).toBe(950)
    expect(during.rate_source).toBe("custom")
    expect(n(during.amount_baisa)).toBe(42_000)

    const after = await line("2031-01-01")
    expect(n(after.unit_rate_baisa)).toBe(950)
    expect(after.rate_source).toBe("bracket")
    expect(n(after.amount_baisa)).toBe(57_000)

    // the change is in the trail
    const trail = await service<{ c: string }>(
      "select count(*)::text as c from public.audit_log where org_id = $1 and action = 'subscription_rate_set'",
      [world.a.id]
    )
    expect(trail[0].c).toBe("1")
  })

  it("refuses an end date that is already past, and clears with a null rate", async () => {
    const r = await refusal(admin(), "select public.admin_set_custom_rate($1, 700, 'x', '2020-01-01')", [world.a.id])
    expect(r.message).toMatch(/future day/)
    await as(admin(), "select public.admin_set_custom_rate($1, null, null, null)", [world.a.id])
    const cleared = await terms()
    expect(cleared.custom_rate_baisa).toBeNull()
    expect(cleared.discount_reason).toBeNull()
    expect(cleared.custom_rate_until).toBeNull()
    await service(
      "update public.org_products set billed_quantity = 24 where org_id = $1 and product = 'property'",
      [world.a.id]
    )
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 3. The archive's guards
// ═══════════════════════════════════════════════════════════════════════════

describe("the archive's guards — no money moving and no work happening", () => {
  const archive = (actor: Who, unitId: string, reason: string | null = "withdrawn by owner") =>
    refusal(actor, "select public.archive_unit($1, $2)", [unitId, reason])

  /** A tenancy that has ENDED on a fresh unit — so the tenancy guard is not the one speaking. */
  const endedContract = async (unitId: string) => {
    const id = randomUUID()
    await service(
      `insert into public.contracts
         (id, org_id, unit_id, tenant_id, contract_number, start_date, end_date, rent_baisa, payment_frequency, status)
       values ($1, $2, $3, $4, $5, current_date - 400, current_date - 35, 300000, 'monthly', 'expired')`,
      [id, world.a.id, unitId, world.a.tenant.entityId, `G-${id.slice(0, 8)}`]
    )
    return id
  }

  it("needs a reason, and a manager", async () => {
    const unit = await newUnit()
    expect((await archive(managerA(), unit, "   ")).hint).toBe("reason_required")
    expect((await archive(managerA(), unit, null)).hint).toBe("reason_required")
    expect((await archive(staffA(), unit)).message).toMatch(/not permitted/)
  })

  it("never reaches another office's unit", async () => {
    const unit = await newUnit()
    const r = await archive(managerB(), unit, "not ours")
    expect(r.message).toMatch(/not available to this caller/)
    expect((await unitRow(unit)).archived_at).toBeNull()
  })

  it("refuses a live tenancy, and says so", async () => {
    const r = await archive(managerA(), world.a.unitId)
    expect(r.hint).toBe("live_tenancy")
    expect(r.message).toMatch(/live tenancy/)
  })

  it("refuses an open sale listing", async () => {
    const { unitId } = await newListing()
    const r = await archive(managerA(), unitId)
    expect(r.hint).toBe("open_listing")
  })

  it("refuses sale instalments still to collect", async () => {
    const { unitId, listingId } = await newListing()
    await sell(listingId, null)
    await as(managerA(), "select public.generate_sale_installments($1, $2::jsonb)", [
      listingId,
      JSON.stringify([
        { seq: 1, due_date: "2031-01-01", amount_baisa: 29000000 },
        { seq: 2, due_date: "2031-07-01", amount_baisa: 29000000 },
      ]),
    ])
    const r = await archive(managerA(), unitId)
    expect(r.hint).toBe("scheduled_instalment")
    expect(r.message).toMatch(/instalments still to collect/)
  })

  it("refuses a cheque still to clear", async () => {
    const unit = await newUnit()
    const contract = await endedContract(unit)
    await service(
      `insert into public.cheques (org_id, contract_id, cheque_number, amount_baisa, due_date, status)
       values ($1, $2, $3, 300000, current_date + 20, 'pending')`,
      [world.a.id, contract, `CHQ-${contract.slice(0, 6)}`]
    )
    const r = await archive(managerA(), unit)
    expect(r.hint).toBe("scheduled_cheque")
  })

  it("refuses rent still owed or scheduled", async () => {
    const unit = await newUnit()
    const contract = await endedContract(unit)
    await service(
      `insert into public.rent_charges (org_id, contract_id, due_date, period_start, period_end, amount_baisa, status)
       values ($1, $2, current_date - 70, current_date - 70, current_date - 40, 300000, 'overdue')`,
      [world.a.id, contract]
    )
    const r = await archive(managerA(), unit)
    expect(r.hint).toBe("scheduled_payment")
  })

  it("refuses a unit charged this month, even once it is paid", async () => {
    const unit = await newUnit()
    const contract = await endedContract(unit)
    await service(
      `insert into public.rent_charges
         (org_id, contract_id, due_date, period_start, period_end, amount_baisa, amount_paid_baisa, status)
       values ($1, $2, current_date, current_date, current_date + 30, 300000, 300000, 'paid')`,
      [world.a.id, contract]
    )
    const r = await archive(managerA(), unit)
    expect(r.hint).toBe("charge_this_month")
  })

  it("archives a quiet unit, keeps its reason, and restores it at once", async () => {
    const unit = await newUnit()
    await as(managerA(), "select public.archive_unit($1, $2)", [unit, "office no longer manages it"])
    const archived = await unitRow(unit)
    expect(archived.archived_at).not.toBeNull()
    expect(archived.archive_reason).toBe("office no longer manages it")
    expect(archived.archived_by_rule).toBeNull()

    await as(managerA(), "select public.unarchive_unit($1)", [unit])
    const restored = await unitRow(unit)
    expect(restored.archived_at).toBeNull()
    expect(restored.archive_reason).toBeNull()
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 4. Sold units archive themselves
// ═══════════════════════════════════════════════════════════════════════════

describe("sold units archive themselves", () => {
  it("keeps the office's answer on the listing, and refuses another office's sale", async () => {
    const { listingId } = await newListing()
    const r = await refusal(managerB(), "select public.complete_unit_sale($1, 1, null, null, true)", [listingId])
    expect(r.message).toMatch(/not open to complete/)
    const open = await service<{ status: string; management_continues: boolean | null }>(
      "select status, management_continues from public.unit_sale_listings where id = $1",
      [listingId]
    )
    expect(open[0].status).toBe("for_sale")
    expect(open[0].management_continues).toBeNull()

    await sell(listingId, true)
    const sold = await service<{ status: string; management_continues: boolean | null }>(
      "select status, management_continues from public.unit_sale_listings where id = $1",
      [listingId]
    )
    expect(sold[0].status).toBe("sold")
    expect(sold[0].management_continues).toBe(true)

    // 0059's four-argument call still completes a sale, the question unanswered
    const other = await newListing()
    await as(managerA(), "select public.complete_unit_sale($1, 1, null, null)", [other.listingId])
    const unanswered = await service<{ management_continues: boolean | null }>(
      "select management_continues from public.unit_sale_listings where id = $1",
      [other.listingId]
    )
    expect(unanswered[0].management_continues).toBeNull()
  })

  it("never archives a unit the office keeps managing for its new owner", async () => {
    const { unitId, listingId } = await newListing()
    await sell(listingId, true)
    await runRules(await muscatFirst(6))
    expect((await unitRow(unitId)).archived_at).toBeNull()
  })

  it("archives from the 1st of next month when the office stops managing it", async () => {
    const { unitId, listingId } = await newListing()
    await sell(listingId, false)
    await runRules(new Date().toISOString())
    expect((await unitRow(unitId)).archived_at).toBeNull()

    await runRules(await muscatFirst(1))
    const row = await unitRow(unitId)
    expect(row.archived_at).not.toBeNull()
    expect(row.archived_by_rule).toBe("management_ended")
  })

  it("waits for a guard: a tenancy still running holds the unit active", async () => {
    const { unitId, listingId } = await newListing()
    const contract = randomUUID()
    // a tenant with no portal access, so the tenancy is the only guard (0066)
    const tenant = randomUUID()
    await service(
      "insert into public.tenants (id, org_id, name_en) values ($1, $2, 'Guard Test Tenant')",
      [tenant, world.a.id]
    )
    await service(
      `insert into public.contracts
         (id, org_id, unit_id, tenant_id, contract_number, start_date, end_date, rent_baisa, payment_frequency, status)
       values ($1, $2, $3, $4, $5, current_date - 30, current_date + 300, 300000, 'monthly', 'active')`,
      [contract, world.a.id, unitId, tenant, `W-${contract.slice(0, 8)}`]
    )
    await sell(listingId, false)
    await runRules(await muscatFirst(1))
    expect((await unitRow(unitId)).archived_at).toBeNull()

    // the tenancy ends; the next morning's sweep archives it
    await service("update public.contracts set status = 'terminated' where id = $1", [contract])
    await runRules(await muscatFirst(1))
    expect((await unitRow(unitId)).archived_by_rule).toBe("management_ended")
  })

  it("archives a sale paid by instalments on the 1st after the last one clears", async () => {
    const { unitId, listingId } = await newListing()
    await sell(listingId, null)
    await as(managerA(), "select public.generate_sale_installments($1, $2::jsonb)", [
      listingId,
      JSON.stringify([
        { seq: 1, due_date: "2031-01-01", amount_baisa: 1000 },
        { seq: 2, due_date: "2031-02-01", amount_baisa: 1000 },
      ]),
    ])
    const plan = await service<{ id: string }>(
      "select id from public.unit_sale_installments where listing_id = $1 and deleted_at is null order by seq",
      [listingId]
    )
    await as(staffA(), "select public.record_sale_installment_payment($1, 1000)", [plan[0].id])
    // one instalment still open: the buyer is still paying, the office still working
    await runRules(await muscatFirst(6))
    expect((await unitRow(unitId)).archived_at).toBeNull()

    await as(staffA(), "select public.record_sale_installment_payment($1, 1000)", [plan[1].id])
    await runRules(new Date().toISOString())
    expect((await unitRow(unitId)).archived_at).toBeNull()
    await runRules(await muscatFirst(1))
    expect((await unitRow(unitId)).archived_by_rule).toBe("instalments_cleared")
  })

  it("gives a sale paid in full the rest of its month and one more, once collected", async () => {
    const { unitId, listingId } = await newListing()
    await sell(listingId, null)
    // sold on 10 January 2026 (Muscat), every commission collected
    await service("update public.unit_sale_listings set sold_at = '2026-01-10T10:00:00+04:00' where id = $1", [
      listingId,
    ])
    await service("update public.sale_commissions set status = 'collected', collected_at = now() where listing_id = $1", [
      listingId,
    ])
    await runRules("2026-02-28T19:00:00Z") // 23:00 on 28 Feb in Muscat
    expect((await unitRow(unitId)).archived_at).toBeNull()
    await runRules("2026-02-28T20:00:00Z") // 00:00 on 1 March in Muscat
    expect((await unitRow(unitId)).archived_by_rule).toBe("sold_paid")
  })

  it("archives a sale whose commission is never collected 60 days on, regardless", async () => {
    const { unitId, listingId } = await newListing()
    await sell(listingId, null)
    await service("update public.unit_sale_listings set sold_at = '2026-01-10T10:00:00+04:00' where id = $1", [
      listingId,
    ])
    // the grace has run out (1 March), but the commission is still pending
    await runRules("2026-03-05T20:00:00Z")
    expect((await unitRow(unitId)).archived_at).toBeNull()
    // 10 January + 60 days = 11 March
    await runRules("2026-03-10T20:00:00Z")
    expect((await unitRow(unitId)).archived_by_rule).toBe("sale_60_days")
  })

  it("shows the office when a unit will archive itself, and why", async () => {
    const { unitId, listingId } = await newListing()
    await sell(listingId, null)
    await service("update public.unit_sale_listings set sold_at = '2026-01-10T10:00:00+04:00' where id = $1", [
      listingId,
    ])
    const [{ v }] = await as<{ v: Record<string, unknown> }>(
      staffA(),
      "select public.unit_archive_outlook($1) as v",
      [unitId]
    )
    expect(v.auto_archive_on).toBe("2026-03-11")
    expect(v.auto_archive_rule).toBe("sale_60_days")
    expect(v.archived).toBe(false)
    const r = await refusal(managerB(), "select public.unit_archive_outlook($1)", [unitId])
    expect(r.message).toMatch(/not available to this caller/)
  })

  it("leaves a demo office exactly as it is", async () => {
    const { unitId, listingId } = await newListing()
    await sell(listingId, false)
    await service("update public.organizations set is_demo = true where id = $1", [world.a.id])
    try {
      await runRules(await muscatFirst(1))
      expect((await unitRow(unitId)).archived_at).toBeNull()
    } finally {
      await service("update public.organizations set is_demo = false where id = $1", [world.a.id])
    }
  })

  it("is a billing job", async () => {
    expect((await refusal(ownerA(), "select public.run_unit_archive_rules()")).message).toMatch(/billing job/)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 5. A unit restored from the archive
// ═══════════════════════════════════════════════════════════════════════════

describe("a unit restored from the archive", () => {
  const adjustments = () =>
    service<{ kind: string; units: unknown; rate_baisa: unknown; amount_baisa: unknown; invoice_id: string | null; unit_id: string }>(
      "select kind, units, rate_baisa, amount_baisa, invoice_id, unit_id from public.subscription_adjustments where org_id = $1 and invoice_id is null order by created_at",
      [world.a.id]
    )

  /** The month's remaining share (today included), Muscat, as the SQL computes it. */
  const proRata = async (monthly: number) =>
    scalar(
      `select round($1::numeric
                    * (((date_trunc('month', now() at time zone 'Asia/Muscat') + interval '1 month')::date)
                       - (now() at time zone 'Asia/Muscat')::date)
                    / (((date_trunc('month', now() at time zone 'Asia/Muscat') + interval '1 month')::date)
                       - date_trunc('month', now() at time zone 'Asia/Muscat')::date)) as v`,
      [monthly]
    )

  const archivedLastMonth = async () => {
    const unit = await newUnit()
    await service(
      "update public.units set archived_at = now() - interval '45 days', archive_reason = 'sold' where id = $1",
      [unit]
    )
    return unit
  }

  beforeAll(async () => {
    // This month's count: 40 active, so a restore moves the month 38.000 → 38.950.
    await service("delete from public.unit_count_snapshots where org_id = $1", [world.a.id])
    await service(
      "insert into public.unit_count_snapshots (org_id, counted_at, unit_count, archived_count, note) values ($1, now(), 40, 3, 'monthly')",
      [world.a.id]
    )
    await service(
      "update public.org_products set billing_cycle = 'monthly', status = 'active' where org_id = $1 and product = 'property'",
      [world.a.id]
    )
  })

  it("bills the rest of the month for a unit the 1st's count did not include", async () => {
    const unit = await archivedLastMonth()
    await as(managerA(), "select public.unarchive_unit($1)", [unit])
    const [first] = await adjustments()
    expect(first.kind).toBe("restored")
    expect(first.unit_id).toBe(unit)
    expect(n(first.units)).toBe(1)
    expect(n(first.rate_baisa)).toBe(950)
    expect(n(first.amount_baisa)).toBe(await proRata(950))
  })

  it("bills nothing for a unit archived and restored inside the month — it was counted on the 1st", async () => {
    const before = (await adjustments()).length
    const unit = await newUnit()
    await as(managerA(), "select public.archive_unit($1, $2)", [unit, "mistake"])
    await as(managerA(), "select public.unarchive_unit($1)", [unit])
    expect((await adjustments()).length).toBe(before)
  })

  it("puts the restored units on the next invoice, once", async () => {
    const pending = await adjustments()
    const owed = pending.reduce((sum, a) => sum + n(a.amount_baisa), 0)
    expect(owed).toBeGreaterThan(0)

    await service(
      "update public.org_products set activated_at = now() - interval '40 days' where org_id = $1 and product = 'property'",
      [world.a.id]
    )
    const [{ id }] = await service<{ id: string }>(
      "select public.generate_subscription_invoice($1, '2032-02-01') as id",
      [world.a.id]
    )
    const lines = await service<{ line_kind: string; amount_baisa: unknown }>(
      "select line_kind, amount_baisa from public.subscription_invoice_lines where invoice_id = $1 order by line_kind",
      [id]
    )
    expect(lines.filter((l) => l.line_kind === "restored").reduce((s, l) => s + n(l.amount_baisa), 0)).toBe(owed)
    const subscription = lines.find((l) => l.line_kind === "subscription")!
    const [invoice] = await service<{ total_baisa: unknown }>(
      "select total_baisa from public.subscription_invoices where id = $1",
      [id]
    )
    expect(n(invoice.total_baisa)).toBe(n(subscription.amount_baisa) + owed)
    expect(await adjustments()).toHaveLength(0)
  })

  it("adds nothing inside the minimum — and an annual term settles restores on the 1st instead", async () => {
    await service(
      "update public.unit_count_snapshots set unit_count = 10 where org_id = $1",
      [world.a.id]
    )
    const inside = await archivedLastMonth()
    await as(managerA(), "select public.unarchive_unit($1)", [inside])
    const [floor] = await adjustments()
    expect(n(floor.amount_baisa)).toBe(0) // 10 → 11 units: both bill the 15 OMR minimum

    await service(
      "update public.org_products set billing_cycle = 'annual' where org_id = $1 and product = 'property'",
      [world.a.id]
    )
    const annual = await archivedLastMonth()
    await as(managerA(), "select public.unarchive_unit($1)", [annual])
    expect(await adjustments()).toHaveLength(1)
    await service(
      "update public.org_products set billing_cycle = 'monthly' where org_id = $1 and product = 'property'",
      [world.a.id]
    )
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 6. An annual term's mid-term additions
// ═══════════════════════════════════════════════════════════════════════════

describe("an annual term's mid-term additions", () => {
  const ORG = () => world.b.id

  const term = (billed: number) =>
    service(
      `update public.org_products
          set billing_cycle = 'annual', status = 'active', billed_quantity = $2,
              activated_at = '2026-01-01T00:00:00+04:00',
              current_period_start = '2026-01-01T00:00:00+04:00',
              current_period_end = '2027-01-01T00:00:00+04:00',
              custom_rate_baisa = null, discount_reason = null, custom_rate_until = null
        where org_id = $1 and product = 'property'`,
      [ORG(), billed]
    )

  const count = (at: string, active: number) =>
    service(
      "insert into public.unit_count_snapshots (org_id, counted_at, unit_count, archived_count, note) values ($1, $2::timestamptz, $3, 0, 'monthly')",
      [ORG(), at, active]
    )

  const run = (at: string) =>
    service<{ invoice_id: string; org_id: string }>("select * from public.run_midterm_billing($1::timestamptz)", [at])

  const billed = async () =>
    n(
      (
        await service<{ billed_quantity: unknown }>(
          "select billed_quantity from public.org_products where org_id = $1 and product = 'property'",
          [ORG()]
        )
      )[0].billed_quantity
    )

  beforeAll(async () => {
    await service("update public.organizations set subscription_status = 'active' where id = $1", [ORG()])
    await service("delete from public.unit_count_snapshots where org_id = $1", [ORG()])
  })

  it("invoices 40 → 80 units with eight months left: 38.000 more a month × 8", async () => {
    await term(40)
    await count("2026-04-30T20:00:00Z", 80) // 00:00, 1 May, Muscat
    const raised = await run("2026-04-30T20:05:00Z")
    expect(raised).toHaveLength(1)
    const [invoice] = await service<{ total_baisa: unknown; period_start: string; period_end: string; status: string }>(
      "select total_baisa, period_start::text, period_end::text, status from public.subscription_invoices where id = $1",
      [raised[0].invoice_id]
    )
    // month(80) − month(40) = 76,000 − 38,000; 1 May → 1 January is 8 months
    expect(n(invoice.total_baisa)).toBe(38_000 * 8)
    expect(invoice.period_start).toBe("2026-05-01")
    expect(invoice.period_end).toBe("2027-01-01")
    expect(invoice.status).toBe("sent")
    const [line] = await service<{ line_kind: string; quantity: unknown; unit_rate_baisa: unknown }>(
      "select line_kind, quantity, unit_rate_baisa from public.subscription_invoice_lines where invoice_id = $1",
      [raised[0].invoice_id]
    )
    expect(line.line_kind).toBe("midterm")
    expect(n(line.quantity)).toBe(40)
    expect(n(line.unit_rate_baisa)).toBe(950)
    expect(await billed()).toBe(80)

    // the same morning again raises nothing
    expect(await run("2026-04-30T20:10:00Z")).toHaveLength(0)
  })

  it("rolls a small addition to the renewal", async () => {
    // 80 → 82 a month later: 1,900 × 7 = 13,300, under 20 OMR
    await count("2026-05-31T20:00:00Z", 82)
    expect(await run("2026-05-31T20:05:00Z")).toHaveLength(0)
    expect(await billed()).toBe(80)
  })

  it("respects the cap, the cliff and the floor — an addition that adds nothing costs nothing", async () => {
    // already at the cap: 400 → 450 units both bill 250 OMR a month
    await term(400)
    await count("2026-06-30T20:00:00Z", 450)
    expect(await run("2026-06-30T20:05:00Z")).toHaveLength(0)

    // the cliff: 100 → 101 units bills LESS (85.850 < 95.000)
    await term(100)
    await count("2026-07-31T20:00:00Z", 101)
    expect(await run("2026-07-31T20:05:00Z")).toHaveLength(0)

    // under the floor: 10 → 15 units both bill the 15 OMR minimum (0068)
    await term(10)
    await count("2026-08-31T20:00:00Z", 15)
    expect(await run("2026-08-31T20:05:00Z")).toHaveLength(0)
  })

  it("invoices nothing in the final month, and never more than ten months", async () => {
    await term(40)
    await count("2026-11-30T20:00:00Z", 200) // 1 December: one month to renewal
    expect(await run("2026-11-30T20:05:00Z")).toHaveLength(0)

    // 1 January 2026 → 1 January 2027 is twelve months; the charge stops at ten
    await term(40)
    await service("delete from public.unit_count_snapshots where org_id = $1", [ORG()])
    await count("2025-12-31T20:00:00Z", 80)
    const raised = await run("2025-12-31T20:05:00Z")
    expect(raised).toHaveLength(1)
    const [invoice] = await service<{ total_baisa: unknown }>(
      "select total_baisa from public.subscription_invoices where id = $1",
      [raised[0].invoice_id]
    )
    expect(n(invoice.total_baisa)).toBe(38_000 * 10)
  })

  it("is a billing job", async () => {
    expect((await refusal(ownerB(), "select * from public.run_midterm_billing()")).message).toMatch(/billing job/)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 7. The meter, and the warning before a rate rises
// ═══════════════════════════════════════════════════════════════════════════

describe("the warning before a rate rises", () => {
  const ORG = () => world.readOnly.id
  const ownerC = (): Who => ({ userId: world.readOnly.owner.authId, email: world.readOnly.owner.email })

  const thisMonthsCount = async (active: number) => {
    await service("delete from public.unit_count_snapshots where org_id = $1", [ORG()])
    await service(
      "insert into public.unit_count_snapshots (org_id, counted_at, unit_count, archived_count, note) values ($1, now(), $2, 0, 'monthly')",
      [ORG(), active]
    )
  }

  beforeAll(async () => {
    await service("update public.organizations set subscription_status = 'active' where id = $1", [ORG()])
    await service(
      "update public.org_products set billing_cycle = 'monthly', status = 'active', custom_rate_baisa = null, discount_reason = null where org_id = $1 and product = 'property'",
      [ORG()]
    )
  })

  it("warns when the live count has fallen into a dearer bracket", async () => {
    // billed this month on 101 units (0.850); the office holds a handful now
    await thisMonthsCount(101)
    const [{ v }] = await as<{ v: Record<string, unknown> }>(ownerC(), "select public.subscription_meter() as v")
    expect(n(v.basis_active)).toBe(101)
    expect(n(v.rate_baisa)).toBe(850)
    expect(n(v.next_rate_baisa)).toBe(950)
    expect(v.rate_rise).toBe(true)
    expect(n(v.live_active)).toBeLessThan(101)
    expect(n(v.floor_baisa)).toBe(15_000)
    expect(n(v.cap_baisa)).toBe(250_000)

    const sent = await scalar("select public.generate_billing_notices() as v")
    expect(sent).toBeGreaterThan(0)
    const notes = await service<{ body_ar: string; body_en: string; user_id: string }>(
      "select body_ar, body_en, user_id from public.notifications where org_id = $1 and type = 'billing_rate_rise'",
      [ORG()]
    )
    expect(notes.map((x) => x.user_id)).toContain(world.readOnly.owner.authId)
    expect(notes.map((x) => x.user_id)).not.toContain(world.readOnly.staff.authId)
    expect(notes[0].body_ar).toMatch(/تنبيه: عدد وحداتك النشطة انخفض إلى \d+ — سيُعاد حساب السعر إلى 950 بيسة/)
    expect(notes[0].body_en).toMatch(/recalculated to 950 baisa/)
    // once per coming 1st, not every morning
    expect(await scalar("select public.generate_billing_notices() as v")).toBe(0)
  })

  it("stays quiet inside the same bracket, and under a negotiated rate", async () => {
    await thisMonthsCount(50)
    let [{ v }] = await as<{ v: Record<string, unknown> }>(ownerC(), "select public.subscription_meter() as v")
    expect(v.rate_rise).toBe(false)

    await thisMonthsCount(101)
    await as(admin(), "select public.admin_set_custom_rate($1, 800, 'pilot office', null)", [ORG()])
    ;[{ v }] = await as<{ v: Record<string, unknown> }>(ownerC(), "select public.subscription_meter() as v")
    expect(v.rate_source).toBe("custom")
    expect(v.rate_rise).toBe(false)
    await as(admin(), "select public.admin_set_custom_rate($1, null, null, null)", [ORG()])
  })

  it("is the owner's alone", async () => {
    const r = await refusal(
      { userId: world.readOnly.manager.authId, email: world.readOnly.manager.email },
      "select public.subscription_meter()"
    )
    expect(r.message).toMatch(/owner's alone/)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 8. Lucent's admin: every client's meter, and MRR from it
// ═══════════════════════════════════════════════════════════════════════════

describe("Lucent's admin reads every client's meter", () => {
  it("lists each client with its bracket and month, and agrees with MRR", async () => {
    const meters = await as<{ org_id: string; rate_baisa: unknown; month_baisa: unknown; mrr_baisa: unknown }>(
      admin(),
      "select * from public.admin_subscription_meters()"
    )
    expect(meters.length).toBeGreaterThan(0)
    for (const m of meters) {
      expect(n(m.month_baisa)).toBeGreaterThanOrEqual(15_000)
      expect(n(m.month_baisa)).toBeLessThanOrEqual(250_000)
    }
    const [metrics] = await as<{ mrr_baisa: unknown }>(admin(), "select * from public.admin_metrics_summary()")
    expect(n(metrics.mrr_baisa)).toBe(meters.reduce((sum, m) => sum + n(m.mrr_baisa), 0))
  })

  it("refuses an office owner", async () => {
    await expectDenied(world.db, ownerA(), "select * from public.admin_subscription_meters()")
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 9. A demo office never shows the ladder (0065)
// ═══════════════════════════════════════════════════════════════════════════

describe("a demo office, a public showroom, shows the list price only", () => {
  const ORG = () => world.readOnly.id
  const ownerC = (): Who => ({ userId: world.readOnly.owner.authId, email: world.readOnly.owner.email })

  it("prices 142 units at 0.950 on the meter and on an invoice, and never warns", async () => {
    await service("update public.organizations set is_demo = true, subscription_status = 'active' where id = $1", [ORG()])
    await service("delete from public.unit_count_snapshots where org_id = $1", [ORG()])
    await service(
      "insert into public.unit_count_snapshots (org_id, counted_at, unit_count, archived_count, note) values ($1, now(), 142, 0, 'monthly')",
      [ORG()]
    )
    await service(
      "update public.org_products set billing_cycle = 'monthly', status = 'active', billed_quantity = 142, custom_rate_baisa = null, discount_reason = null, activated_at = now() - interval '40 days' where org_id = $1 and product = 'property'",
      [ORG()]
    )
    try {
      const [{ v }] = await as<{ v: Record<string, unknown> }>(ownerC(), "select public.subscription_meter() as v")
      expect(n(v.rate_baisa)).toBe(950)
      expect(n(v.next_rate_baisa)).toBe(950)
      expect(n(v.month_baisa)).toBe(142 * 950)
      expect(v.rate_rise).toBe(false)

      const [{ id }] = await service<{ id: string }>(
        "select public.generate_subscription_invoice($1, '2036-01-01') as id",
        [ORG()]
      )
      const [line] = await service<{ unit_rate_baisa: unknown; bracket_rate_baisa: unknown }>(
        "select unit_rate_baisa, bracket_rate_baisa from public.subscription_invoice_lines where invoice_id = $1 and line_kind = 'subscription'",
        [id]
      )
      expect(n(line.unit_rate_baisa)).toBe(950)
      expect(n(line.bracket_rate_baisa)).toBe(950)
    } finally {
      await service("update public.organizations set is_demo = false where id = $1", [ORG()])
    }
  })
})
