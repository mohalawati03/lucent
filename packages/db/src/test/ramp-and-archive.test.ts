import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * The ramp-up offer and archive enforcement (0066). What is proved:
 *
 *   1. EVERY HARD BLOCK refuses an archive with its own code — and the ones
 *      that count (cheques, instalments, rent) say how many. The rule lives in
 *      the table: a service-role write past it is refused the same way.
 *   2. A BULK ARCHIVE is all or none: 100 units with one blocked archive none.
 *   3. Every archive and restore is written down; a tenant's portal access can
 *      be removed by the office, which is what lets an ended tenancy archive.
 *   4. THE RAMP-UP: Lucent's admin only, a reason, 1–6 months, once ever. A
 *      monthly invoice bills the earning count (its own bracket, the minimum
 *      and the maximum), never more than full price, and records both counts
 *      and the saving; an annual term is credited at renewal; the owner is
 *      warned at 30, 14 and 3 days; the admin sees every ramp and whether it
 *      kept the client.
 *   5. THE QUIET FLAGS: each raises on its own numbers, a review quiets it,
 *      and it speaks again only when its number doubles.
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
const managerB = (): Who => ({ userId: world.b.manager.authId, email: world.b.manager.email })
const admin = (): Who => ({ userId: world.platformAdmin.authId })

const refusal = async (actor: Who | "service", sql: string, params: unknown[] = []) => {
  try {
    if (actor === "service") await service(sql, params)
    else await as(actor, sql, params)
  } catch (error) {
    const e = error as { message: string; hint?: string; detail?: string }
    return { message: e.message, hint: e.hint, detail: e.detail }
  }
  throw new Error(`expected a refusal: ${sql}`)
}

const scalar = async (sql: string, params: unknown[] = []) =>
  n((await service<{ v: unknown }>(sql, params))[0].v)

const newUnit = async (orgId = world.a.id, buildingId = world.a.buildingId, type = "apartment") => {
  const id = randomUUID()
  await service(
    `insert into public.units (id, org_id, building_id, unit_number, type, status)
     values ($1, $2, $3, $4, $5::public.unit_type, 'vacant')`,
    [id, orgId, buildingId, `R-${id.slice(0, 8)}`, type]
  )
  return id
}

const newTenant = async (orgId = world.a.id) => {
  const id = randomUUID()
  await service("insert into public.tenants (id, org_id, name_en) values ($1, $2, 'Ramp Test Tenant')", [id, orgId])
  return id
}

const contract = async (unitId: string, status: string, tenantId?: string) => {
  const id = randomUUID()
  await service(
    `insert into public.contracts
       (id, org_id, unit_id, tenant_id, contract_number, start_date, end_date, rent_baisa, payment_frequency, status)
     values ($1, $2, $3, $4, $5, current_date - 400, current_date - 35, 300000, 'monthly', $6::public.contract_status)`,
    [id, world.a.id, unitId, tenantId ?? (await newTenant()), `K-${id.slice(0, 8)}`, status]
  )
  return id
}

const archive = (unitId: string, actor: Who = managerA()) =>
  refusal(actor, "select public.archive_unit($1, 'withdrawn by owner')", [unitId])

const isArchived = async (unitId: string) =>
  (await service<{ a: unknown }>("select archived_at as a from public.units where id = $1", [unitId]))[0].a !== null

// ═══════════════════════════════════════════════════════════════════════════
// 1. The hard blocks, one by one
// ═══════════════════════════════════════════════════════════════════════════

describe("the hard blocks — each refuses with its own reason", () => {
  it("1 · an income source on an active contract", async () => {
    const unit = await newUnit(world.a.id, world.a.buildingId, "billboard")
    await service("update public.contracts set status = 'active' where id = $1", [await contract(unit, "draft")])
    expect((await archive(unit)).hint).toBe("ancillary_contract")
  })

  it("2 · an active tenancy", async () => {
    const r = await archive(world.a.unitId)
    expect(r.hint).toBe("live_tenancy")
  })

  it("3 · cheques still to clear, counted", async () => {
    const unit = await newUnit()
    const k = await contract(unit, "expired")
    for (let i = 0; i < 6; i += 1) {
      await service(
        `insert into public.cheques (org_id, contract_id, cheque_number, amount_baisa, due_date, status)
         values ($1, $2, $3, 300000, current_date + $4::integer, 'pending')`,
        [world.a.id, k, `CQ-${k.slice(0, 6)}-${i}`, 30 * (i + 1)]
      )
    }
    const r = await archive(unit)
    expect(r.hint).toBe("scheduled_cheque")
    expect(r.detail).toBe("6")
  })

  it("3 · sale instalments still to collect, counted", async () => {
    const unit = await newUnit()
    const listing = randomUUID()
    await service(
      `insert into public.unit_sale_listings (id, org_id, unit_id, sale_number, asking_price_baisa, status)
       values ($1, $2, $3, $4, 50000000, 'sold')`,
      [listing, world.a.id, unit, `S-${listing.slice(0, 6)}`]
    )
    for (let i = 1; i <= 4; i += 1) {
      await service(
        `insert into public.unit_sale_installments (org_id, listing_id, seq, due_date, amount_baisa)
         values ($1, $2, $3, current_date + $3 * 30, 1000000)`,
        [world.a.id, listing, i]
      )
    }
    const r = await archive(unit)
    expect(r.hint).toBe("scheduled_instalment")
    expect(r.detail).toBe("4")
  })

  it("3 · rent still scheduled or owed, counted", async () => {
    const unit = await newUnit()
    const k = await contract(unit, "expired")
    await service(
      `insert into public.rent_charges (org_id, contract_id, due_date, period_start, period_end, amount_baisa, status)
       values ($1, $2, current_date - 70, current_date - 70, current_date - 40, 300000, 'overdue')`,
      [world.a.id, k]
    )
    const r = await archive(unit)
    expect(r.hint).toBe("scheduled_payment")
    expect(r.detail).toBe("1")
  })

  it("4 · a charge raised this month", async () => {
    const unit = await newUnit()
    const k = await contract(unit, "expired")
    await service(
      `insert into public.rent_charges
         (org_id, contract_id, due_date, period_start, period_end, amount_baisa, amount_paid_baisa, status)
       values ($1, $2, current_date, current_date, current_date + 30, 300000, 300000, 'paid')`,
      [world.a.id, k]
    )
    expect((await archive(unit)).hint).toBe("charge_this_month")
  })

  it("5 · on the office's public listings site, and listed but not published", async () => {
    const published = await newUnit()
    await service(
      `insert into public.unit_sale_listings (org_id, unit_id, sale_number, asking_price_baisa, published)
       values ($1, $2, $3, 60000000, true)`,
      [world.a.id, published, `P-${published.slice(0, 6)}`]
    )
    expect((await archive(published)).hint).toBe("published_listing")

    const listed = await newUnit()
    await service(
      `insert into public.unit_sale_listings (org_id, unit_id, sale_number, asking_price_baisa)
       values ($1, $2, $3, 60000000)`,
      [world.a.id, listed, `L-${listed.slice(0, 6)}`]
    )
    expect((await archive(listed)).hint).toBe("open_listing")
  })

  it("6 · reserved, for rent or for sale", async () => {
    const rental = await newUnit()
    await service("update public.units set status = 'reserved' where id = $1", [rental])
    expect((await archive(rental)).hint).toBe("reserved")

    const sale = await newUnit()
    await service("update public.units set availability = 'reserved' where id = $1", [sale])
    expect((await archive(sale)).hint).toBe("reserved")
  })

  it("7 · its last tenant still signs in to the portal — until the office removes the access", async () => {
    const unit = await newUnit()
    const tenant = await newTenant()
    // the world tenant's login moves to the test tenant for the length of the test
    await service("update public.tenants set portal_user_id = null where id = $1", [world.a.tenant.entityId])
    await service("update public.tenants set portal_user_id = $2 where id = $1", [tenant, world.a.tenant.authId])
    try {
      await contract(unit, "expired", tenant)
      expect((await archive(unit)).hint).toBe("tenant_portal")

      // staff may not remove it, another office may not reach it
      expect((await refusal(staffA(), "select public.revoke_tenant_portal($1)", [tenant])).message).toMatch(/not permitted/)
      expect((await refusal(managerB(), "select public.revoke_tenant_portal($1)", [tenant])).message).toMatch(
        /not available to this caller/
      )
      await as(managerA(), "select public.revoke_tenant_portal($1)", [tenant])
      await as(managerA(), "select public.archive_unit($1, 'tenancy over, portal closed')", [unit])
      expect(await isArchived(unit)).toBe(true)
    } finally {
      await service("update public.tenants set portal_user_id = null where id = $1", [tenant])
      await service("update public.tenants set portal_user_id = $2 where id = $1", [
        world.a.tenant.entityId,
        world.a.tenant.authId,
      ])
    }
  })

  it("lives in the table: a service-role write past a block is refused the same way", async () => {
    const r = await refusal("service", "update public.units set archived_at = now() where id = $1", [world.a.unitId])
    expect(r.hint).toBe("live_tenancy")
    expect(await isArchived(world.a.unitId)).toBe(false)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 2. A bulk archive is all or none
// ═══════════════════════════════════════════════════════════════════════════

describe("a bulk archive", () => {
  it("archives none of 100 units when one of them is blocked, and all of them when none is", async () => {
    const units: string[] = []
    for (let i = 0; i < 99; i += 1) units.push(await newUnit())
    const blocked = await newUnit()
    await contract(blocked, "draft")
    await service("update public.contracts set status = 'active' where unit_id = $1", [blocked])

    const r = await refusal(managerA(), "select public.archive_units($1::uuid[], 'old stock')", [[...units, blocked]])
    expect(r.hint).toBe("live_tenancy")
    expect(r.message).toMatch(/^unit R-/)
    const archived = await scalar("select count(*) as v from public.units where id = any($1::uuid[]) and archived_at is not null", [
      units,
    ])
    expect(archived).toBe(0)

    const extra = await newUnit()
    const done = await as<{ v: unknown }>(managerA(), "select public.archive_units($1::uuid[], 'old stock') as v", [
      [...units, extra],
    ])
    expect(n(done[0].v)).toBe(100)
  })

  it("is a manager's, needs a reason, and never reaches another office", async () => {
    const unit = await newUnit()
    expect((await refusal(staffA(), "select public.archive_units($1::uuid[], 'x')", [[unit]])).message).toMatch(/not permitted/)
    expect((await refusal(managerA(), "select public.archive_units($1::uuid[], ' ')", [[unit]])).hint).toBe("reason_required")
    expect((await refusal(managerB(), "select public.archive_units($1::uuid[], 'x')", [[unit]])).message).toMatch(
      /not available/
    )
  })

  it("writes every archive and restore down, with its reason", async () => {
    const unit = await newUnit()
    await as(managerA(), "select public.archive_unit($1, 'exclusivity lapsed')", [unit])
    await as(managerA(), "select public.unarchive_unit($1)", [unit])
    const trail = await service<{ action: string; reason: string | null; actor: string | null }>(
      "select action, reason, actor from public.unit_archive_events where unit_id = $1 order by created_at, action desc",
      [unit]
    )
    expect(trail.map((t) => t.action)).toEqual(["archived", "restored"])
    expect(trail[0].reason).toBe("exclusivity lapsed")
    expect(trail[0].actor).toBe(world.a.manager.authId)
    // the office's managers read their own trail, never another's
    expect(await as(managerB(), "select id from public.unit_archive_events where unit_id = $1", [unit])).toHaveLength(0)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 3. Sign-ins, for the quiet flags
// ═══════════════════════════════════════════════════════════════════════════

describe("sign-ins", () => {
  it("records a workspace sign-in once a minute, and never a portal identity's", async () => {
    const count = () => scalar("select count(*) as v from public.sign_in_events where user_id = $1", [world.a.staff.authId])
    const before = await count()
    await as(staffA(), "select public.record_sign_in()")
    await as(staffA(), "select public.record_sign_in()")
    expect(await count()).toBe(before + 1)
    await as({ userId: world.a.tenant.authId, email: world.a.tenant.email }, "select public.record_sign_in()")
    expect(await scalar("select count(*) as v from public.sign_in_events where user_id = $1", [world.a.tenant.authId])).toBe(0)
    expect(await as(staffA(), "select id from public.sign_in_events")).toHaveLength(0)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 4. The ramp-up offer
// ═══════════════════════════════════════════════════════════════════════════

describe("granting a ramp-up", () => {
  it("is Lucent's admin's alone, never without a reason, 1–6 months, once ever", async () => {
    for (const org of [world.a.id, world.b.id]) {
      expect((await refusal(ownerA(), "select public.admin_grant_ramp_up($1, 3, 'closing', null)", [org])).message).toMatch(
        /platform admin only/
      )
    }
    expect((await refusal(admin(), "select public.admin_grant_ramp_up($1, 3, '  ', null)", [world.a.id])).hint).toBe(
      "reason_required"
    )
    expect((await refusal(admin(), "select public.admin_grant_ramp_up($1, 7, 'long', null)", [world.a.id])).hint).toBe("months")

    await as(admin(), "select public.admin_grant_ramp_up($1, 3, 'hesitating on 40 vacant units', '2026-01-10')", [world.a.id])
    const [op] = await service<{ months: unknown; started: string; ends: string; reason: string }>(
      `select ramp_up_months as months, ramp_up_started_at::text as started, ramp_up_ends_at::text as ends, ramp_up_reason as reason
         from public.org_products where org_id = $1 and product = 'property'`,
      [world.a.id]
    )
    expect(n(op.months)).toBe(3)
    expect(op.started).toBe("2026-01-10")
    expect(op.ends).toBe("2026-04-09")
    expect(op.reason).toBe("hesitating on 40 vacant units")

    expect((await refusal(admin(), "select public.admin_grant_ramp_up($1, 3, 'again', null)", [world.a.id])).hint).toBe(
      "already_granted"
    )
    const trail = await scalar(
      "select count(*) as v from public.audit_log where org_id = $1 and action = 'subscription_ramp_up_granted'",
      [world.a.id]
    )
    expect(trail).toBe(1)
  })
})

describe("a monthly ramp-up invoice", () => {
  // Org A, granted from 2026-01-10 for 3 months: full price from 2026-05-01.
  const count = async (active: number, earning: number) => {
    await service("delete from public.unit_count_snapshots where org_id = $1", [world.a.id])
    await service(
      `insert into public.unit_count_snapshots (org_id, counted_at, unit_count, archived_count, earning_count, note)
       values ($1, now() - interval '1 hour', $2, 0, $3, 'monthly')`,
      [world.a.id, active, earning]
    )
  }

  const line = async (period: string) => {
    const [{ id }] = await service<{ id: string }>("select public.generate_subscription_invoice($1, $2) as id", [
      world.a.id,
      period,
    ])
    return (
      await service<{
        quantity: unknown
        unit_rate_baisa: unknown
        amount_baisa: unknown
        ramp_up_active: boolean
        earning_units: unknown
        total_active_units: unknown
        ramp_up_saving_baisa: unknown
        description: string
      }>(
        `select quantity, unit_rate_baisa, amount_baisa, ramp_up_active, earning_units, total_active_units,
                ramp_up_saving_baisa, description
           from public.subscription_invoice_lines where invoice_id = $1 and line_kind = 'subscription'`,
        [id]
      )
    )[0]
  }

  beforeAll(async () => {
    await service(
      "update public.org_products set billing_cycle = 'monthly', activated_at = now() - interval '400 days' where org_id = $1 and product = 'property'",
      [world.a.id]
    )
  })

  it("bills only the earning units, records both counts and the saving", async () => {
    await count(60, 20)
    const l = await line("2026-02-01")
    expect(l.ramp_up_active).toBe(true)
    expect(n(l.quantity)).toBe(20)
    expect(n(l.earning_units)).toBe(20)
    expect(n(l.total_active_units)).toBe(60)
    // 20 × 950 = 19.000, above the 15 OMR minimum (0068); full price would be 57.000
    expect(n(l.amount_baisa)).toBe(19_000)
    expect(n(l.ramp_up_saving_baisa)).toBe(57_000 - 19_000)
    expect(l.description).toMatch(/ramp-up offer, saving 38\.000 OMR/)
  })

  it("prices the bracket of the BILLED count, and never more than full price", async () => {
    await count(120, 90)
    const l = await line("2026-03-01")
    // 90 earning units bill at 950 (85.500), not 120's 850 — and that is less than 102.000
    expect(n(l.unit_rate_baisa)).toBe(950)
    expect(n(l.amount_baisa)).toBe(85_500)
    expect(n(l.ramp_up_saving_baisa)).toBe(102_000 - 85_500)

    await count(101, 100)
    const cliff = await line("2026-04-01")
    // 100 earning units would cost 95.000, more than 101 units' 85.850: full price wins
    expect(n(cliff.amount_baisa)).toBe(85_850)
    expect(n(cliff.ramp_up_saving_baisa)).toBe(0)
  })

  it("returns to full price on the 1st after the ramp's last day", async () => {
    await count(60, 20)
    const l = await line("2026-05-01")
    expect(l.ramp_up_active).toBe(false)
    expect(n(l.amount_baisa)).toBe(57_000)
    expect(l.ramp_up_saving_baisa).toBeNull()
  })
})

describe("an annual ramp-up, credited at renewal", () => {
  beforeAll(async () => {
    await service("update public.organizations set subscription_status = 'active' where id = $1", [world.b.id])
    await service(
      `update public.org_products
          set billing_cycle = 'annual', status = 'active', activated_at = now() - interval '400 days'
        where org_id = $1 and product = 'property'`,
      [world.b.id]
    )
    await service("delete from public.unit_count_snapshots where org_id = $1", [world.b.id])
    await service(
      `insert into public.unit_count_snapshots (org_id, counted_at, unit_count, archived_count, earning_count, note)
       values ($1, now() - interval '1 hour', 60, 0, 20, 'monthly')`,
      [world.b.id]
    )
    await as(admin(), "select public.admin_grant_ramp_up($1, 3, 'annual close', current_date - 5)", [world.b.id])
  })

  it("credits each ramp month's saving once, and takes it off the renewal", async () => {
    const credits = await scalar("select public.run_ramp_credits(now()) as v")
    expect(credits).toBe(1)
    expect(await scalar("select public.run_ramp_credits(now()) as v")).toBe(0)
    const [credit] = await service<{ amount_baisa: unknown }>(
      "select amount_baisa from public.subscription_adjustments where org_id = $1 and kind = 'ramp_credit'",
      [world.b.id]
    )
    expect(n(credit.amount_baisa)).toBe(57_000 - 19_000)

    const [{ id }] = await service<{ id: string }>("select public.generate_subscription_invoice($1, '2037-01-01') as id", [
      world.b.id,
    ])
    const [invoice] = await service<{ subtotal_baisa: unknown; discount_baisa: unknown; total_baisa: unknown }>(
      "select subtotal_baisa, discount_baisa, total_baisa from public.subscription_invoices where id = $1",
      [id]
    )
    // the term itself is billed whole: ten months of 57.000
    expect(n(invoice.discount_baisa)).toBe(38_000)
    expect(n(invoice.total_baisa)).toBe(n(invoice.subtotal_baisa) - 38_000)
    expect(n(invoice.subtotal_baisa)).toBeGreaterThanOrEqual(570_000)
  })

  it("is a billing job", async () => {
    expect((await refusal(ownerA(), "select public.run_ramp_credits()")).message).toMatch(/billing job/)
  })
})

describe("the warning before a ramp ends", () => {
  const ORG = () => world.readOnly.id
  const ownerC = (): Who => ({ userId: world.readOnly.owner.authId, email: world.readOnly.owner.email })

  beforeAll(async () => {
    await service("update public.organizations set subscription_status = 'active' where id = $1", [ORG()])
    await service(
      "update public.org_products set billing_cycle = 'monthly', status = 'active' where org_id = $1 and product = 'property'",
      [ORG()]
    )
    // from 2027-01-05 for 3 months: the last day is 2027-04-04, full price 2027-05-01
    await as(admin(), "select public.admin_grant_ramp_up($1, 3, 'pilot', '2027-01-05')", [ORG()])
  })

  const notices = () =>
    service<{ dedupe_key: string; body_ar: string; user_id: string }>(
      "select dedupe_key, body_ar, user_id from public.notifications where org_id = $1 and type = 'billing_ramp_ending' order by dedupe_key",
      [ORG()]
    )

  it("says nothing 31 days out, then warns at 30, 14 and 3 days, once each", async () => {
    expect(await scalar("select public.generate_billing_notices('2027-03-31T09:00:00+04:00') as v")).toBe(0)
    expect((await notices()).length).toBe(0)

    await scalar("select public.generate_billing_notices('2027-04-02T09:00:00+04:00') as v")
    await scalar("select public.generate_billing_notices('2027-04-03T09:00:00+04:00') as v")
    await scalar("select public.generate_billing_notices('2027-04-20T09:00:00+04:00') as v")
    await scalar("select public.generate_billing_notices('2027-04-29T09:00:00+04:00') as v")
    const sent = await notices()
    expect(new Set(sent.map((s) => s.dedupe_key))).toEqual(
      new Set(["billing_ramp_ending:2027-05-01:30", "billing_ramp_ending:2027-05-01:14", "billing_ramp_ending:2027-05-01:3"])
    )
    expect(sent.every((s) => s.user_id === world.readOnly.owner.authId)).toBe(true)
    expect(sent[0].body_ar).toMatch(/^ينتهي عرض البداية في 2027-05-01 — ستصبح فاتورتك \d+\.\d{3} ر\.ع\. بدلًا من \d+\.\d{3} ر\.ع\.$/)
  })

  it("shows the owner the ramp on the meter", async () => {
    const [{ v }] = await as<{ v: Record<string, unknown> }>(ownerC(), "select public.subscription_meter() as v")
    expect(v.ramp_granted).toBe(true)
    expect(v.ramp_full_price_from).toBe("2027-05-01")
  })
})

describe("Lucent's admin sees every ramp-up", () => {
  it("lists them with their state, and whether an ended one kept the client at full price", async () => {
    // an ended ramp on org C would need dates in the past; org A's ended 2026-05-01
    await service(
      `insert into public.subscription_invoices (org_id, period_start, period_end, subtotal_baisa, total_baisa, status, paid_at)
       values ($1, '2026-06-01', '2026-07-01', 57000, 57000, 'paid', now())`,
      [world.a.id]
    )
    await service("update public.organizations set subscription_status = 'active' where id = $1", [world.a.id])
    const rows = await as<{ org_id: string; state: string; full_price_from: string; retained: boolean | null }>(
      admin(),
      "select org_id, state, full_price_from::text, retained from public.admin_ramp_ups()"
    )
    const a = rows.find((r) => r.org_id === world.a.id)!
    expect(a.state).toBe("ended")
    expect(a.full_price_from).toBe("2026-05-01")
    expect(a.retained).toBe(true)
    const c = rows.find((r) => r.org_id === world.readOnly.id)!
    expect(c.state).toBe("upcoming")
    expect(c.retained).toBeNull()
    await expectDenied(world.db, ownerA(), "select * from public.admin_ramp_ups()")
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 5. The quiet flags
// ═══════════════════════════════════════════════════════════════════════════

describe("the quiet review flags", () => {
  const ORG = () => world.readOnly.id
  const flags = () =>
    as<{ org_id: string; flag: string; metric: unknown }>(admin(), "select org_id, flag, metric from public.admin_account_flags()").then(
      (rows) => rows.filter((r) => r.org_id === ORG())
    )

  const archivedUnits = async (count: number) => {
    for (let i = 0; i < count; i += 1) {
      await service(
        `insert into public.units (org_id, building_id, unit_number, type, status, archived_at, archive_reason)
         values ($1, $2, $3, 'apartment', 'vacant', now(), 'history')`,
        [ORG(), world.readOnly.buildingId, `H-${randomUUID().slice(0, 8)}`]
      )
    }
  }

  it("raises the archive ratio and the bulk archive on their own numbers", async () => {
    await archivedUnits(60)
    const raised = await flags()
    expect(raised.map((f) => f.flag)).toEqual(expect.arrayContaining(["archive_ratio", "bulk_archive"]))
  })

  it("goes quiet when reviewed, and speaks again when the number doubles", async () => {
    const ratio = (await flags()).find((f) => f.flag === "archive_ratio")!
    await as(admin(), "select public.admin_review_account_flag($1, 'archive_ratio', $2)", [ORG(), n(ratio.metric)])
    expect((await flags()).map((f) => f.flag)).not.toContain("archive_ratio")
    await archivedUnits(n(ratio.metric))
    expect((await flags()).map((f) => f.flag)).toContain("archive_ratio")
  })

  it("raises a unit archived and restored more than twice in six months", async () => {
    const unit = await newUnit(ORG(), world.readOnly.buildingId)
    for (let i = 0; i < 3; i += 1) {
      await service("update public.units set archived_at = now(), archive_reason = 'cycle' where id = $1", [unit])
      await service("update public.units set archived_at = null where id = $1", [unit])
    }
    expect((await flags()).map((f) => f.flag)).toContain("relisting")
  })

  it("raises heavy use of an account whose units are nearly all archived", async () => {
    for (let i = 0; i < 15; i += 1) {
      await service("insert into public.sign_in_events (user_id, signed_in_at) values ($1, now() - ($2::integer * interval '1 day'))", [
        world.readOnly.owner.authId,
        i,
      ])
    }
    expect((await flags()).map((f) => f.flag)).toContain("dormant_heavy_use")
  })

  it("raises a document added to an archived unit", async () => {
    const [unit] = await service<{ id: string }>(
      "select id from public.units where org_id = $1 and archived_at is not null limit 1",
      [ORG()]
    )
    await service(
      `insert into public.documents (org_id, entity_type, entity_id, file_url, file_name)
       values ($1, 'unit', $2, 'org/x.pdf', 'x.pdf')`,
      [ORG(), unit.id]
    )
    expect((await flags()).map((f) => f.flag)).toContain("archived_activity")
  })

  it("raises billing at the minimum while holding 200+ archived units", async () => {
    await archivedUnits(80)
    await service(
      "update public.org_products set billing_cycle = 'monthly', status = 'active', ramp_up_months = 0, ramp_up_started_at = null, ramp_up_ends_at = null, ramp_up_reason = null, activated_at = now() - interval '400 days' where org_id = $1 and product = 'property'",
      [ORG()]
    )
    await service("delete from public.unit_count_snapshots where org_id = $1", [ORG()])
    await service("select public.take_unit_snapshot(now())")
    await service("select public.generate_subscription_invoice($1, '2038-01-01')", [ORG()])
    expect((await flags()).map((f) => f.flag)).toContain("floor_with_scale")
  })

  it("is Lucent's admin's alone", async () => {
    await expectDenied(world.db, ownerA(), "select * from public.admin_account_flags()")
    expect(
      (await refusal(ownerA(), "select public.admin_review_account_flag($1, 'archive_ratio', 1)", [world.b.id])).message
    ).toMatch(/platform admin only/)
    expect(await as(ownerA(), "select id from public.account_flag_reviews")).toHaveLength(0)
  })
})
