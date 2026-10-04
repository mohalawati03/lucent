import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * Two flat plans (0071). What is proved:
 *
 *   1. THE PRICE LIST: selling 29 a month or 290 a year, managing rentals 49
 *      or 490 — and the subscription row's price follows its plan and cycle.
 *   2. THE FOUNDER'S FIGURES: clients by plan, MRR with an annual plan at its
 *      price ÷ 12, new and churned this month, the 800 OMR goal and how many
 *      clients still reach it on each plan, the trials and their conversion.
 *   3. ONE FLAT LINE: an invoice is the plan, the period and the amount —
 *      nothing counted — and asking twice gives the same invoice.
 *   4. AN OLD PER-UNIT PRICE (§7) holds until its date and never above the
 *      new list; after that the list.
 *   5. A NEGOTIATED PRICE is Lucent's admin's alone, with two factors and a
 *      reason, and the next invoice bills it.
 *   6. A PLAN CHANGE switches the module now and the price on the next
 *      invoice; a change of cycle ends any negotiated or old price.
 *   7. THE FREE WEEK: seven days, no invoice, once per email; it turns
 *      read-only when it runs out; the owner's first invoice starts today and
 *      paying it is the conversion. The founder extends a trial and records
 *      the decision call; the call date is Lucent's alone.
 *   8. THE ARCHIVE has ONE guardrail — a live tenancy, an open listing or
 *      payments still scheduled — that says what it would hide and never
 *      mentions money; nothing else blocks, and a reason is the office's own.
 *   9. SOLD UNITS still archive themselves (0064's rules, kept).
 *  10. A PROSPECT carries the plan it was asked about.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

type Who = { userId: string; email?: string; claims?: Record<string, unknown> }

const service = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  asRole(world.db, { role: "service_role" }, (tx) => tx.query<R>(sql, params))
const as = <R = Record<string, unknown>>(actor: Who, sql: string, params: unknown[] = []) =>
  asRole(world.db, actor, (tx) => tx.query<R>(sql, params))

const ownerA = (): Who => ({ userId: world.a.owner.authId, email: world.a.owner.email })
const managerA = (): Who => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const staffA = (): Who => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const ownerB = (): Who => ({ userId: world.b.owner.authId, email: world.b.owner.email })
const managerB = (): Who => ({ userId: world.b.manager.authId, email: world.b.manager.email })
const aal1Admin = (): Who => ({ userId: world.platformAdmin.authId })
const aal2Admin = (): Who => ({ userId: world.platformAdmin.authId, claims: { aal: "aal2" } })

/** The refusal's message, code, hint and detail — the hint is how the app names a guard. */
const refusal = async (actor: Who | "service", sql: string, params: unknown[] = []) => {
  try {
    if (actor === "service") await service(sql, params)
    else await as(actor, sql, params)
  } catch (error) {
    const e = error as { message: string; code?: string; hint?: string; detail?: string }
    return { message: e.message, code: e.code, hint: e.hint, detail: e.detail }
  }
  throw new Error(`expected a refusal: ${sql}`)
}

const scalar = async (sql: string, params: unknown[] = []) =>
  n((await service<{ v: unknown }>(sql, params))[0].v)

// ── a new office, the way the website and the admin make one ────────────────

type Plan = "sales" | "rental"
type Cycle = "monthly" | "annual"

const request = async (email: string, slug: string, plan: Plan, cycle: Cycle, trial = false) => {
  const id = randomUUID()
  await asRole(world.db, { role: "anon" }, (tx) =>
    tx.query(
      `insert into public.checkout_requests
         (id, requested_slug, office_name, contact_name, email, phone, plan_cycle, plan, trial, locale)
       values ($1, $2, $3, 'Test Owner', $4, '+96890000000', $5, $6, $7, 'en')`,
      [id, slug, `Office ${slug}`, email, cycle, plan, trial]
    )
  )
  return id
}

const provision = async (opts: { slug: string; plan: Plan; cycle: Cycle; trial?: boolean; email?: string }) => {
  const email = opts.email ?? `${opts.slug}@client.test`
  const req = await request(email, opts.slug, opts.plan, opts.cycle, opts.trial ?? false)
  const rows = await service<{ r: { org_id: string } }>(
    `select public.provision_subscription($1, $2, 'Office EN', 'مكتب', $3, $4,
            $5::public.billing_cycle, 'en'::public.language_code, $6, $7) as r`,
    [req, opts.slug, email, opts.plan, opts.cycle, opts.trial ? null : `chg_${opts.slug}`, opts.trial ?? false]
  )
  return rows[0].r.org_id
}

const subscription = async (orgId: string) =>
  (
    await service<{
      status: string
      plan: string
      billing_cycle: string
      price_baisa: unknown
      custom_price_baisa: unknown
      legacy_price_baisa: unknown
      trial_started_at: string | null
      converted_at: string | null
      activated_at: string | null
      both_modules: boolean
    }>(
      `select status, plan, billing_cycle, price_baisa, custom_price_baisa, legacy_price_baisa,
              trial_started_at, converted_at, activated_at, both_modules
         from public.org_products where org_id = $1 and product = 'property'`,
      [orgId]
    )
  )[0]

const office = async (orgId: string) =>
  (
    await service<{ subscription_status: string; trial_ends_at: string | null; current_period_end: string | null }>(
      "select subscription_status, trial_ends_at, current_period_end from public.organizations where id = $1",
      [orgId]
    )
  )[0]

const invoice = (orgId: string, periodStart: string) =>
  service<{ v: string }>("select public.generate_subscription_invoice($1, $2::date) as v", [orgId, periodStart]).then(
    (rows) => rows[0].v
  )

const lines = (invoiceId: string) =>
  service<{ quantity: unknown; amount_baisa: unknown; plan: string; billing_cycle: string; description: string }>(
    "select quantity, amount_baisa, plan, billing_cycle::text as billing_cycle, description from public.subscription_invoice_lines where invoice_id = $1",
    [invoiceId]
  )

const today = async () => (await service<{ d: string }>("select ((now() at time zone 'Asia/Muscat')::date)::text as d"))[0].d
const dayOffset = async (days: number) =>
  (await service<{ d: string }>("select ((now() at time zone 'Asia/Muscat')::date + $1::integer)::text as d", [days]))[0].d

// ═══════════════════════════════════════════════════════════════════════════
// 1. The price list
// ═══════════════════════════════════════════════════════════════════════════

describe("the price list", () => {
  it("is 29 / 290 for an office that sells and 49 / 490 for one that manages rentals", async () => {
    const rows = await world.db.query<{ v: unknown }>(
      `select app.plan_price_baisa(p, c::public.billing_cycle) as v
         from (values ('sales','monthly',1), ('sales','annual',2), ('rental','monthly',3), ('rental','annual',4)) x(p, c, o)
        order by o`
    )
    expect(rows.rows.map((r) => n(r.v))).toEqual([29000, 290000, 49000, 490000])
    // a year is ten months' price for twelve — never a rate
    const [{ v }] = (await world.db.query<{ v: unknown }>("select app.plan_price_baisa('nothing', 'monthly') as v")).rows
    expect(v).toBeNull()
  })

  it("puts the plan's price on the subscription row, whoever writes the plan", async () => {
    expect(n((await subscription(world.a.id)).price_baisa)).toBe(49000)
    const org = await provision({ slug: "price-follows", plan: "sales", cycle: "monthly" })
    expect(n((await subscription(org)).price_baisa)).toBe(29000)
    await service(
      "update public.org_products set billing_cycle = 'annual' where org_id = $1 and product = 'property'",
      [org]
    )
    expect(n((await subscription(org)).price_baisa)).toBe(290000)
    // a hand-written price never sticks: the plan decides it
    await service("update public.org_products set price_baisa = 1 where org_id = $1 and product = 'property'", [org])
    await service("update public.org_products set plan = 'rental' where org_id = $1 and product = 'property'", [org])
    expect(n((await subscription(org)).price_baisa)).toBe(490000)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 2. The founder's figures — first, while the world is known
// ═══════════════════════════════════════════════════════════════════════════

describe("the founder's figures", () => {
  type Summary = {
    clients: { sales: number; rental: number; total: number }
    mrr_baisa: number
    arr_baisa: number
    mrr_by_plan: { sales: number; rental: number }
    new_month: number
    churned_month: number
    net_month: number
    goal_baisa: number
    goal_pct: number
    needed: { sales: number; rental: number; mixed: number }
    trials: { running: number; ending_soon: number; without_call: number; converted: number; finished: number; conversion_pct: number | null }
  }
  const summary = async () =>
    (await as<{ s: Summary }>(aal1Admin(), "select public.admin_business_summary() as s"))[0].s

  it("is Lucent's admin's alone", async () => {
    expect((await refusal(ownerA(), "select public.admin_business_summary()")).message).toMatch(/platform admin only/)
  })

  it("counts paying clients by plan, an annual plan at its price ÷ 12, and what is still needed for 800 OMR", async () => {
    const before = await summary()
    // one annual sales office joins and pays: 290.000 ÷ 12 = 24.167 a month
    await provision({ slug: "figures-sales", plan: "sales", cycle: "annual" })
    const after = await summary()
    expect(after.clients.sales).toBe(before.clients.sales + 1)
    expect(after.clients.rental).toBe(before.clients.rental)
    expect(after.mrr_baisa).toBe(before.mrr_baisa + 24167)
    expect(after.mrr_by_plan.sales).toBe(before.mrr_by_plan.sales + 24167)
    expect(after.arr_baisa).toBe(after.mrr_baisa * 12)
    expect(after.new_month).toBe(before.new_month + 1)
    expect(after.goal_baisa).toBe(800000)

    const left = Math.max(800000 - after.mrr_baisa, 0)
    expect(after.needed).toEqual({
      sales: Math.ceil(left / 29000),
      rental: Math.ceil(left / 49000),
      mixed: Math.ceil(left / 39000),
    })
  })

  it("starts from 28 on sales, 17 on rental and 21 mixed with nothing paying", async () => {
    // the doc's "16 on rental" is 784 OMR — one short of the goal
    const zero = { sales: Math.ceil(800000 / 29000), rental: Math.ceil(800000 / 49000), mixed: Math.ceil(800000 / 39000) }
    expect(zero).toEqual({ sales: 28, rental: 17, mixed: 21 })
  })

  it("leaves a trial and a read-only office out of the money, and counts a cancellation as churn", async () => {
    const before = await summary()
    await provision({ slug: "figures-trial", plan: "rental", cycle: "monthly", trial: true })
    const withTrial = await summary()
    expect(withTrial.mrr_baisa).toBe(before.mrr_baisa)
    expect(withTrial.trials.running).toBe(before.trials.running + 1)
    expect(withTrial.trials.without_call).toBe(before.trials.without_call + 1)

    const leaving = await provision({ slug: "figures-leaver", plan: "rental", cycle: "monthly" })
    const joined = await summary()
    await service("select public.cancel_subscription($1, 'closing the office')", [leaving])
    const left = await summary()
    expect(left.churned_month).toBe(joined.churned_month + 1)
    expect(left.net_month).toBe(left.new_month - left.churned_month)
    expect(left.mrr_baisa).toBe(joined.mrr_baisa - 49000)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 3. One flat line per invoice
// ═══════════════════════════════════════════════════════════════════════════

describe("an invoice", () => {
  it("is one line — the plan, the period, the amount — for each plan and cycle", async () => {
    const cases: [Plan, Cycle, number][] = [
      ["sales", "monthly", 29000],
      ["sales", "annual", 290000],
      ["rental", "monthly", 49000],
      ["rental", "annual", 490000],
    ]
    for (const [plan, cycle, amount] of cases) {
      const org = await provision({ slug: `flat-${plan}-${cycle}`, plan, cycle })
      const invoices = await service<{ id: string; total_baisa: unknown; status: string; months: unknown }>(
        `select id, total_baisa, status,
                (extract(year from age(period_end, period_start)) * 12 + extract(month from age(period_end, period_start))) as months
           from public.subscription_invoices where org_id = $1`,
        [org]
      )
      expect(invoices).toHaveLength(1)
      expect(n(invoices[0].total_baisa)).toBe(amount)
      expect(invoices[0].status).toBe("paid")
      expect(n(invoices[0].months)).toBe(cycle === "annual" ? 12 : 1)
      const [line, ...more] = await lines(invoices[0].id)
      expect(more).toHaveLength(0)
      expect(n(line.quantity)).toBe(1)
      expect(n(line.amount_baisa)).toBe(amount)
      expect(line.plan).toBe(plan)
      expect(line.billing_cycle).toBe(cycle)
      expect(line.description).toContain(plan === "sales" ? "Property Sales" : "Property Management")
      expect(line.description).not.toMatch(/unit|baisa|minimum|maximum|ramp/i)
    }
  })

  it("is the same invoice when asked for the same period twice", async () => {
    const org = await provision({ slug: "flat-twice", plan: "rental", cycle: "monthly" })
    const start = await dayOffset(40)
    const first = await invoice(org, start)
    const second = await invoice(org, start)
    expect(second).toBe(first)
    expect(await scalar("select count(*) as v from public.subscription_invoice_lines where invoice_id = $1", [first])).toBe(1)
  })

  it("is drawn only by billing — an owner cannot invoice another office", async () => {
    const r = await refusal(ownerA(), "select public.generate_subscription_invoice($1, current_date)", [world.b.id])
    expect(r.message).toMatch(/billing job/)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 4. An office signed under per-unit pricing (§7)
// ═══════════════════════════════════════════════════════════════════════════

describe("an old per-unit price", () => {
  it("holds until its date, never above the new list, then the list", async () => {
    const org = await provision({ slug: "legacy-low", plan: "rental", cycle: "monthly" })
    await service(
      `update public.org_products set legacy_price_baisa = 15000, legacy_price_until = current_date + 60
        where org_id = $1 and product = 'property'`,
      [org]
    )
    expect(n((await lines(await invoice(org, await dayOffset(30))))[0].amount_baisa)).toBe(15000)
    expect(n((await lines(await invoice(org, await dayOffset(61))))[0].amount_baisa)).toBe(49000)

    // an office that paid MORE per unit than the new list pays the new list
    const big = await provision({ slug: "legacy-high", plan: "rental", cycle: "monthly" })
    await service(
      `update public.org_products set legacy_price_baisa = 95000, legacy_price_until = current_date + 60
        where org_id = $1 and product = 'property'`,
      [big]
    )
    expect(n((await lines(await invoice(big, await dayOffset(30))))[0].amount_baisa)).toBe(49000)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 5. A negotiated price
// ═══════════════════════════════════════════════════════════════════════════

describe("a negotiated price", () => {
  it("is Lucent's admin's alone, with two factors", async () => {
    for (const org of [world.a.id, world.b.id]) {
      const r = await refusal(ownerA(), "select public.admin_set_custom_price($1, 1000, 'mates rates')", [org])
      expect(r.code).toBe("42501")
    }
    const aal1 = await refusal(aal1Admin(), "select public.admin_set_custom_price($1, 1000, 'reference client')", [world.a.id])
    expect(aal1.message).toMatch(/two-factor/)
    expect((await subscription(world.a.id)).custom_price_baisa).toBeNull()
  })

  it("is never without its reason, and the next invoice bills it until it is cleared", async () => {
    const org = await provision({ slug: "negotiated", plan: "rental", cycle: "annual" })
    const noReason = await refusal(aal2Admin(), "select public.admin_set_custom_price($1, 390000, '  ')", [org])
    expect(noReason.message).toMatch(/reason/)

    await as(aal2Admin(), "select public.admin_set_custom_price($1, 390000, 'reference client, testimonial agreed')", [org])
    expect(n((await subscription(org)).custom_price_baisa)).toBe(390000)
    expect(n((await lines(await invoice(org, await dayOffset(365))))[0].amount_baisa)).toBe(390000)

    await as(aal2Admin(), "select public.admin_set_custom_price($1, null, null)", [org])
    expect((await subscription(org)).custom_price_baisa).toBeNull()
    expect(n((await lines(await invoice(org, await dayOffset(730))))[0].amount_baisa)).toBe(490000)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 6. Changing plan
// ═══════════════════════════════════════════════════════════════════════════

describe("a plan change", () => {
  it("is Lucent's admin's alone, with two factors, a reason and a real plan", async () => {
    for (const org of [world.a.id, world.b.id]) {
      const r = await refusal(ownerA(), "select public.admin_set_plan($1, 'sales', 'monthly', false, 'cheaper')", [org])
      expect(r.code).toBe("42501")
    }
    expect((await refusal(aal1Admin(), "select public.admin_set_plan($1, 'sales', 'monthly', false, 'x')", [world.a.id])).message).toMatch(
      /two-factor/
    )
    expect((await refusal(aal2Admin(), "select public.admin_set_plan($1, 'sales', 'monthly', false, '')", [world.a.id])).message).toMatch(
      /reason/
    )
    expect((await refusal(aal2Admin(), "select public.admin_set_plan($1, 'gym', 'monthly', false, 'x')", [world.a.id])).message).toMatch(
      /sales or rental/
    )
    expect((await subscription(world.a.id)).plan).toBe("rental")
    expect((await subscription(world.b.id)).plan).toBe("rental")
  })

  it("switches the module at once and the price on the next invoice, never mid-period", async () => {
    const org = await provision({ slug: "switcher", plan: "sales", cycle: "monthly" })
    const paid = await service<{ total_baisa: unknown }>("select total_baisa from public.subscription_invoices where org_id = $1", [org])
    expect(n(paid[0].total_baisa)).toBe(29000)

    await as(aal2Admin(), "select public.admin_set_plan($1, 'rental', 'monthly', true, 'they manage buildings too')", [org])
    const after = await subscription(org)
    expect(after.plan).toBe("rental")
    expect(after.both_modules).toBe(true)
    // the month already paid stays paid at its price; the next one is the new plan's
    const again = await service<{ total_baisa: unknown }>("select total_baisa from public.subscription_invoices where org_id = $1", [org])
    expect(again.map((r) => n(r.total_baisa))).toEqual([29000])
    expect(n((await lines(await invoice(org, await dayOffset(31))))[0].amount_baisa)).toBe(49000)
  })

  it("ends a negotiated and an old price when the cycle changes", async () => {
    const org = await provision({ slug: "cycle-change", plan: "rental", cycle: "monthly" })
    await as(aal2Admin(), "select public.admin_set_custom_price($1, 40000, 'early adopter')", [org])
    await service("update public.org_products set legacy_price_baisa = 15000, legacy_price_until = current_date + 90 where org_id = $1", [org])
    await as(aal2Admin(), "select public.admin_set_plan($1, 'rental', 'annual', null, 'moving to annual')", [org])
    const after = await subscription(org)
    expect(after.billing_cycle).toBe("annual")
    expect(n(after.price_baisa)).toBe(490000)
    expect(after.custom_price_baisa).toBeNull()
    expect(after.legacy_price_baisa).toBeNull()
    expect((await office(org)).subscription_status).toBe("active")
    const [{ c }] = await service<{ c: string }>("select billing_cycle::text as c from public.organizations where id = $1", [org])
    expect(c).toBe("annual")
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 7. The free week
// ═══════════════════════════════════════════════════════════════════════════

describe("the free week", () => {
  it("is seven days on the chosen plan, with no invoice and an owner invitation", async () => {
    const org = await provision({ slug: "free-week", plan: "sales", cycle: "monthly", trial: true })
    const o = await office(org)
    expect(o.subscription_status).toBe("trial")
    expect(o.current_period_end).toBeNull()
    const days = (new Date(String(o.trial_ends_at)).getTime() - Date.now()) / 86_400_000
    expect(days).toBeGreaterThan(6.9)
    expect(days).toBeLessThanOrEqual(7)
    const sub = await subscription(org)
    expect(sub).toMatchObject({ status: "trial", plan: "sales" })
    expect(sub.trial_started_at).not.toBeNull()
    expect(sub.activated_at).toBeNull()
    expect(await scalar("select count(*) as v from public.subscription_invoices where org_id = $1", [org])).toBe(0)
    expect(await scalar("select count(*) as v from public.invitations where org_id = $1 and role = 'owner'", [org])).toBe(1)
  })

  it("is given once per email address", async () => {
    await provision({ slug: "once-a", plan: "rental", cycle: "monthly", trial: true, email: "same@office.test" })
    const second = await request("same@office.test", "once-b", "rental", "monthly", true)
    const r = await refusal(
      "service",
      `select public.provision_subscription($1, 'once-b', 'Office', 'مكتب', 'same@office.test', 'rental',
              'monthly'::public.billing_cycle, 'en'::public.language_code, null, true)`,
      [second]
    )
    expect(r.hint).toBe("trial_used")
    expect(await scalar("select count(*) as v from public.organizations where slug = 'once-b'")).toBe(0)
  })

  it("turns read-only when it runs out — readable, never locked out", async () => {
    const org = await provision({ slug: "ran-out", plan: "rental", cycle: "monthly", trial: true })
    await service("update public.organizations set trial_ends_at = now() - interval '1 minute' where id = $1", [org])
    await service("select public.run_billing_grace_sweep()")
    expect((await office(org)).subscription_status).toBe("read_only")
    expect((await subscription(org)).status).toBe("read_only")
    const trail = await service<{ after_json: { reason: string } }>(
      "select after_json from public.audit_log where org_id = $1 and action = 'subscription_read_only'",
      [org]
    )
    expect(trail[0].after_json.reason).toBe("trial_ended")
  })

  it("converts when the owner's first invoice — starting today — is paid", async () => {
    // world B's office becomes a free week for this test
    await service(
      `update public.organizations set subscription_status = 'trial', trial_ends_at = now() + interval '3 days',
              current_period_start = null, current_period_end = null where id = $1`,
      [world.b.id]
    )
    await service(
      "update public.org_products set status = 'trial', trial_started_at = now() - interval '4 days' where org_id = $1 and product = 'property'",
      [world.b.id]
    )
    const made = await as<{ r: { invoice_id: string } }>(ownerB(), "select public.owner_generate_renewal_invoice() as r")
    const invoiceId = made[0].r.invoice_id
    const [inv] = await service<{ period_start: string; total_baisa: unknown }>(
      "select period_start::text as period_start, total_baisa from public.subscription_invoices where id = $1",
      [invoiceId]
    )
    expect(inv.period_start).toBe(await today())
    expect(n(inv.total_baisa)).toBe(49000)

    await service("select public.mark_subscription_invoice_paid($1, 'chg_first')", [invoiceId])
    expect((await office(world.b.id)).subscription_status).toBe("active")
    const sub = await subscription(world.b.id)
    expect(sub.status).toBe("active")
    expect(sub.converted_at).not.toBeNull()
    expect(sub.activated_at).not.toBeNull()
  })

  it("can be extended by the founder — and revived once it has run out — but never past a payment", async () => {
    const r = await refusal(ownerA(), "select public.admin_extend_trial($1, 3, 'decision call moved')", [world.b.id])
    expect(r.code).toBe("42501")
    expect((await refusal(aal1Admin(), "select public.admin_extend_trial($1, 3, 'x')", [world.a.id])).message).toMatch(/two-factor/)

    const org = await provision({ slug: "extended", plan: "rental", cycle: "monthly", trial: true })
    expect((await refusal(aal2Admin(), "select public.admin_extend_trial($1, 0, 'x')", [org])).message).toMatch(/1 to 60 days/)
    expect((await refusal(aal2Admin(), "select public.admin_extend_trial($1, 61, 'x')", [org])).message).toMatch(/1 to 60 days/)
    expect((await refusal(aal2Admin(), "select public.admin_extend_trial($1, 3, ' ')", [org])).message).toMatch(/reason/)

    await service("update public.organizations set trial_ends_at = now() - interval '1 day' where id = $1", [org])
    await service("select public.run_billing_grace_sweep()")
    expect((await office(org)).subscription_status).toBe("read_only")
    await as(aal2Admin(), "select public.admin_extend_trial($1, 3, 'decision call on Thursday')", [org])
    const o = await office(org)
    expect(o.subscription_status).toBe("trial")
    expect((new Date(String(o.trial_ends_at)).getTime() - Date.now()) / 86_400_000).toBeGreaterThan(2.9)
    expect((await subscription(org)).status).toBe("trial")

    // an office that has paid has a subscription, not a trial
    expect((await refusal(aal2Admin(), "select public.admin_extend_trial($1, 3, 'x')", [world.b.id])).message).toMatch(
      /has a subscription/
    )
  })

  it("tells the founder it started, and reminds him on day 5 and day 7 — once each", async () => {
    const org = await provision({ slug: "reminded", plan: "sales", cycle: "monthly", trial: true })
    const notes = () =>
      service<{ kind: string; title_en: string; body_en: string; body_ar: string; link: string }>(
        "select kind, title_en, body_en, body_ar, link from public.admin_notifications where link = $1 order by created_at, kind",
        [`/admin/organizations/${org}`]
      )
    const started = await notes()
    expect(started).toHaveLength(1)
    expect(started[0]).toMatchObject({ kind: "trial_started", title_en: "New free week: Office EN" })
    expect(started[0].body_en).toMatch(/Property Sales · reminded@client\.test · Book the decision call/)

    // the week as it runs: four days in, nothing; day 5, the first reminder
    const sweepAt = (days: number) =>
      service("select public.run_billing_grace_sweep(now() + make_interval(days => $1::integer))", [days])
    await sweepAt(3)
    expect(await notes()).toHaveLength(1)
    await sweepAt(4)
    await sweepAt(4)
    const day5 = (await notes()).filter((r) => r.kind === "trial_day_5")
    expect(day5).toHaveLength(1)
    expect(day5[0].body_en).toBe("Two days left. No decision call booked yet.")

    // the call booked, then day 7 says so
    await as(aal2Admin(), "select public.admin_set_decision_call($1, current_date + 6)", [org])
    await sweepAt(6)
    await sweepAt(6)
    const day7 = (await notes()).filter((r) => r.kind === "trial_day_7")
    expect(day7).toHaveLength(1)
    expect(day7[0].title_en).toBe("Free week, last day: Office EN")
    expect(day7[0].body_en).toMatch(/^The office turns read-only when the week ends unless its first invoice is paid\. Decision call: /)
    expect(day7[0].body_ar).toMatch(/اتصال القرار: \d{4}-\d{2}-\d{2}\.$/)

    // a paying office is never reminded
    const paid = await provision({ slug: "paid-no-reminder", plan: "rental", cycle: "monthly" })
    await sweepAt(6)
    expect(
      await scalar("select count(*) as v from public.admin_notifications where link = $1", [`/admin/organizations/${paid}`])
    ).toBe(0)
  })

  it("carries the founder's decision call, which only Lucent reads", async () => {
    for (const org of [world.a.id, world.b.id]) {
      const r = await refusal(ownerA(), "select public.admin_set_decision_call($1, current_date + 2)", [org])
      expect(r.code).toBe("42501")
    }
    await as(aal2Admin(), "select public.admin_set_decision_call($1, current_date + 2)", [world.a.id])
    const adminRead = await as<{ d: string | null }>(
      aal2Admin(),
      "select decision_call_on::text as d from public.org_product_billing where org_id = $1",
      [world.a.id]
    )
    expect(adminRead[0].d).toBe(await dayOffset(2))
    const ownerRead = await as<{ d: string | null }>(
      ownerA(),
      "select decision_call_on::text as d from public.org_product_billing where org_id = $1",
      [world.a.id]
    )
    expect(ownerRead[0].d).toBeNull()
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 8. The archive: one guardrail, organisational
// ═══════════════════════════════════════════════════════════════════════════

const newUnit = async (orgId = world.a.id, buildingId = world.a.buildingId, type = "apartment") => {
  const id = randomUUID()
  await service(
    `insert into public.units (id, org_id, building_id, unit_number, type, status)
     values ($1, $2, $3, $4, $5::public.unit_type, 'vacant')`,
    [id, orgId, buildingId, `T-${id.slice(0, 8)}`, type]
  )
  return id
}

const newTenant = async (orgId = world.a.id) => {
  const id = randomUUID()
  await service("insert into public.tenants (id, org_id, name_en) values ($1, $2, 'Plan Test Tenant')", [id, orgId])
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

const archive = (unitId: string, actor: Who = managerA(), reason: string | null = "withdrawn by owner") =>
  refusal(actor, "select public.archive_unit($1, $2)", [unitId, reason])

const unitRow = async (unitId: string) =>
  (
    await service<{ archived_at: string | null; archived_by_rule: string | null; archive_reason: string | null }>(
      "select archived_at, archived_by_rule, archive_reason from public.units where id = $1",
      [unitId]
    )
  )[0]

describe("the archive's one guardrail", () => {
  it("refuses a live tenancy — a flat's or an income source's — and says what it would hide", async () => {
    const r = await archive(world.a.unitId)
    expect(r.hint).toBe("live_tenancy")
    expect(r.message).toMatch(/hide a live contract/)

    const billboard = await newUnit(world.a.id, world.a.buildingId, "billboard")
    await service("update public.contracts set status = 'active' where id = $1", [await contract(billboard, "draft")])
    expect((await archive(billboard)).hint).toBe("live_tenancy")
  })

  it("refuses an open sale listing, published or not", async () => {
    for (const published of [true, false]) {
      const unit = await newUnit()
      await service(
        `insert into public.unit_sale_listings (org_id, unit_id, sale_number, asking_price_baisa, published)
         values ($1, $2, $3, 60000000, $4)`,
        [world.a.id, unit, `L-${unit.slice(0, 6)}`, published]
      )
      expect((await archive(unit)).hint).toBe("open_listing")
    }
  })

  it("refuses payments still scheduled — cheques, instalments, rent — and counts them", async () => {
    const chequeUnit = await newUnit()
    const k = await contract(chequeUnit, "expired")
    for (let i = 0; i < 6; i += 1) {
      await service(
        `insert into public.cheques (org_id, contract_id, cheque_number, amount_baisa, due_date, status)
         values ($1, $2, $3, 300000, current_date + $4::integer, 'pending')`,
        [world.a.id, k, `CQ-${k.slice(0, 6)}-${i}`, 30 * (i + 1)]
      )
    }
    const cheques = await archive(chequeUnit)
    expect(cheques).toMatchObject({ hint: "scheduled_cheque", detail: "6" })

    const saleUnit = await newUnit()
    const listing = randomUUID()
    await service(
      `insert into public.unit_sale_listings (id, org_id, unit_id, sale_number, asking_price_baisa, status)
       values ($1, $2, $3, $4, 50000000, 'sold')`,
      [listing, world.a.id, saleUnit, `S-${listing.slice(0, 6)}`]
    )
    for (let i = 1; i <= 4; i += 1) {
      await service(
        `insert into public.unit_sale_installments (org_id, listing_id, seq, due_date, amount_baisa)
         values ($1, $2, $3, current_date + $3 * 30, 1000000)`,
        [world.a.id, listing, i]
      )
    }
    expect(await archive(saleUnit)).toMatchObject({ hint: "scheduled_instalment", detail: "4" })

    const rentUnit = await newUnit()
    const rk = await contract(rentUnit, "expired")
    await service(
      `insert into public.rent_charges (org_id, contract_id, due_date, period_start, period_end, amount_baisa, status)
       values ($1, $2, current_date - 70, current_date - 70, current_date - 40, 300000, 'overdue')`,
      [world.a.id, rk]
    )
    expect(await archive(rentUnit)).toMatchObject({ hint: "scheduled_payment", detail: "1" })
  })

  it("never speaks of money: every refusal names what it would hide from the office", async () => {
    for (const code of ["live_tenancy", "open_listing", "scheduled_cheque", "scheduled_instalment", "scheduled_payment"]) {
      const [{ m }] = (await world.db.query<{ m: string }>("select app.unit_archive_blocker_message($1) as m", [code])).rows
      expect(m).toMatch(/hide/)
      expect(m).not.toMatch(/bill|charge|price|pay Lucent|subscription/i)
    }
  })

  it("lets everything else through: a reserved unit, one charged this month, one whose tenant still signs in", async () => {
    const reserved = await newUnit()
    await service("update public.units set status = 'reserved' where id = $1", [reserved])
    await as(managerA(), "select public.archive_unit($1, null)", [reserved])
    expect((await unitRow(reserved)).archived_at).not.toBeNull()

    const charged = await newUnit()
    const k = await contract(charged, "expired")
    await service(
      `insert into public.rent_charges
         (org_id, contract_id, due_date, period_start, period_end, amount_baisa, amount_paid_baisa, status)
       values ($1, $2, current_date, current_date, current_date + 30, 300000, 300000, 'paid')`,
      [world.a.id, k]
    )
    await as(managerA(), "select public.archive_unit($1, 'handed back')", [charged])
    expect((await unitRow(charged)).archived_at).not.toBeNull()

    const portal = await newUnit()
    const tenant = await newTenant()
    await service("update public.tenants set portal_user_id = null where id = $1", [world.a.tenant.entityId])
    await service("update public.tenants set portal_user_id = $2 where id = $1", [tenant, world.a.tenant.authId])
    try {
      await contract(portal, "expired", tenant)
      await as(managerA(), "select public.archive_unit($1, null)", [portal])
      expect((await unitRow(portal)).archived_at).not.toBeNull()
    } finally {
      await service("update public.tenants set portal_user_id = null where id = $1", [tenant])
      await service("update public.tenants set portal_user_id = $2 where id = $1", [world.a.tenant.entityId, world.a.tenant.authId])
    }
  })

  it("keeps a reason when the office gives one, needs none, and restores at once", async () => {
    const unit = await newUnit()
    await as(managerA(), "select public.archive_unit($1, $2)", [unit, "office no longer manages it"])
    expect(await unitRow(unit)).toMatchObject({ archive_reason: "office no longer manages it", archived_by_rule: null })
    await as(managerA(), "select public.unarchive_unit($1)", [unit])
    expect(await unitRow(unit)).toMatchObject({ archived_at: null, archive_reason: null })

    const plain = await newUnit()
    await as(managerA(), "select public.archive_unit($1, '   ')", [plain])
    expect(await unitRow(plain)).toMatchObject({ archive_reason: null })
    expect((await archive(await newUnit(), managerA(), "x".repeat(501))).hint).toBe("reason_too_long")
  })

  it("is a manager's, and never reaches another office's unit", async () => {
    const unit = await newUnit()
    expect((await archive(unit, staffA())).message).toMatch(/not permitted/)
    const r = await archive(unit, managerB(), "not ours")
    expect(r.message).toMatch(/not available to this caller/)
    expect((await unitRow(unit)).archived_at).toBeNull()
  })

  it("lives in the table: a service-role write past it is refused the same way", async () => {
    const r = await refusal("service", "update public.units set archived_at = now() where id = $1", [world.a.unitId])
    expect(r.hint).toBe("live_tenancy")
    expect((await unitRow(world.a.unitId)).archived_at).toBeNull()
  })

  it("archives a batch all or none, naming the unit that stopped it", async () => {
    const units: string[] = []
    for (let i = 0; i < 40; i += 1) units.push(await newUnit())
    const blocked = await newUnit()
    await contract(blocked, "draft")
    await service("update public.contracts set status = 'active' where unit_id = $1", [blocked])

    const r = await refusal(managerA(), "select public.archive_units($1::uuid[], null)", [[...units, blocked]])
    expect(r.hint).toBe("live_tenancy")
    expect(r.message).toMatch(/^unit T-/)
    expect(await scalar("select count(*) as v from public.units where id = any($1::uuid[]) and archived_at is not null", [units])).toBe(0)

    const done = await as<{ v: unknown }>(managerA(), "select public.archive_units($1::uuid[], 'old stock') as v", [units])
    expect(n(done[0].v)).toBe(40)
    expect((await refusal(staffA(), "select public.archive_units($1::uuid[], 'x')", [[await newUnit()]])).message).toMatch(/not permitted/)
    expect((await refusal(managerB(), "select public.archive_units($1::uuid[], 'x')", [[await newUnit()]])).message).toMatch(
      /not available/
    )
  })

  it("lets the office close a tenant's portal — its manager's call, in its own office", async () => {
    const tenant = await newTenant()
    expect((await refusal(staffA(), "select public.revoke_tenant_portal($1)", [tenant])).message).toMatch(/not permitted/)
    expect((await refusal(managerB(), "select public.revoke_tenant_portal($1)", [tenant])).message).toMatch(
      /not available to this caller/
    )
    await as(managerA(), "select public.revoke_tenant_portal($1)", [tenant])
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 9. Sold units archive themselves (0064's rules, kept)
// ═══════════════════════════════════════════════════════════════════════════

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
  as(managerA(), "select public.complete_unit_sale($1, 58000000, null, null, $2)", [listingId, keepManaging])

const runRules = (at: string) => scalar("select public.run_unit_archive_rules($1::timestamptz) as v", [at])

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

describe("sold units archive themselves", () => {
  it("keeps the office's answer on the listing, and refuses another office's sale", async () => {
    const { listingId } = await newListing()
    const r = await refusal(managerB(), "select public.complete_unit_sale($1, 1, null, null, true)", [listingId])
    expect(r.message).toMatch(/not open to complete/)
    const open = await service<{ status: string; management_continues: boolean | null }>(
      "select status, management_continues from public.unit_sale_listings where id = $1",
      [listingId]
    )
    expect(open[0]).toMatchObject({ status: "for_sale", management_continues: null })

    await sell(listingId, true)
    const sold = await service<{ status: string; management_continues: boolean | null }>(
      "select status, management_continues from public.unit_sale_listings where id = $1",
      [listingId]
    )
    expect(sold[0]).toMatchObject({ status: "sold", management_continues: true })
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
    expect((await unitRow(unitId)).archived_by_rule).toBe("management_ended")
  })

  it("waits for the guardrail: a tenancy still running holds the unit", async () => {
    const { unitId, listingId } = await newListing()
    const k = randomUUID()
    await service(
      `insert into public.contracts
         (id, org_id, unit_id, tenant_id, contract_number, start_date, end_date, rent_baisa, payment_frequency, status)
       values ($1, $2, $3, $4, $5, current_date - 30, current_date + 300, 300000, 'monthly', 'active')`,
      [k, world.a.id, unitId, await newTenant(), `W-${k.slice(0, 8)}`]
    )
    await sell(listingId, false)
    await runRules(await muscatFirst(1))
    expect((await unitRow(unitId)).archived_at).toBeNull()
    await service("update public.contracts set status = 'terminated' where id = $1", [k])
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
    await runRules(await muscatFirst(6))
    expect((await unitRow(unitId)).archived_at).toBeNull()
    await as(staffA(), "select public.record_sale_installment_payment($1, 1000)", [plan[1].id])
    await runRules(await muscatFirst(1))
    expect((await unitRow(unitId)).archived_by_rule).toBe("instalments_cleared")
  })

  it("gives a sale paid in full the rest of its month and one more, once collected — or 60 days regardless", async () => {
    const paid = await newListing()
    await sell(paid.listingId, null)
    await service("update public.unit_sale_listings set sold_at = '2026-01-10T10:00:00+04:00' where id = $1", [paid.listingId])
    await service("update public.sale_commissions set status = 'collected', collected_at = now() where listing_id = $1", [
      paid.listingId,
    ])
    await runRules("2026-02-28T19:00:00Z") // 23:00 on 28 Feb in Muscat
    expect((await unitRow(paid.unitId)).archived_at).toBeNull()
    await runRules("2026-02-28T20:00:00Z") // 00:00 on 1 March in Muscat
    expect((await unitRow(paid.unitId)).archived_by_rule).toBe("sold_paid")

    const pending = await newListing()
    await sell(pending.listingId, null)
    await service("update public.unit_sale_listings set sold_at = '2026-01-10T10:00:00+04:00' where id = $1", [pending.listingId])
    await runRules("2026-03-05T20:00:00Z")
    expect((await unitRow(pending.unitId)).archived_at).toBeNull()
    await runRules("2026-03-10T20:00:00Z") // 10 January + 60 days = 11 March
    expect((await unitRow(pending.unitId)).archived_by_rule).toBe("sale_60_days")
  })

  it("shows the office when a unit will archive itself, and what stops it now", async () => {
    const { unitId, listingId } = await newListing()
    const [{ v: listed }] = await as<{ v: Record<string, unknown> }>(staffA(), "select public.unit_archive_outlook($1) as v", [unitId])
    expect(listed.blocker).toBe("open_listing")
    await sell(listingId, null)
    await service("update public.unit_sale_listings set sold_at = '2026-01-10T10:00:00+04:00' where id = $1", [listingId])
    const [{ v }] = await as<{ v: Record<string, unknown> }>(staffA(), "select public.unit_archive_outlook($1) as v", [unitId])
    expect(v).toMatchObject({ auto_archive_on: "2026-03-11", auto_archive_rule: "sale_60_days", archived: false, blocker: null })
    expect((await refusal(managerB(), "select public.unit_archive_outlook($1)", [unitId])).message).toMatch(/not available to this caller/)
  })

  it("leaves a demo office exactly as it is, and is a scheduled job", async () => {
    const { unitId, listingId } = await newListing()
    await sell(listingId, false)
    await service("update public.organizations set is_demo = true where id = $1", [world.a.id])
    try {
      await runRules(await muscatFirst(1))
      expect((await unitRow(unitId)).archived_at).toBeNull()
    } finally {
      await service("update public.organizations set is_demo = false where id = $1", [world.a.id])
    }
    expect((await refusal(ownerA(), "select public.run_unit_archive_rules()")).message).toMatch(/scheduled job/)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 10. The prospect's plan
// ═══════════════════════════════════════════════════════════════════════════

describe("a prospect's plan", () => {
  const submit = (p: Record<string, unknown>) =>
    service<{ r: { id: string } }>("select public.prospect_submit($1::jsonb) as r", [JSON.stringify(p)]).then((rows) => rows[0].r.id)
  const planOf = async (id: string) =>
    (await service<{ p: string }>("select plan_interest as p from public.prospects where id = $1", [id]))[0].p

  it("is the answer to the one qualifying question, or not asked yet", async () => {
    expect(await planOf(await submit({ name: "A", phone: "+968 9111 0001", plan_interest: "sales" }))).toBe("sales")
    expect(await planOf(await submit({ name: "B", phone: "+968 9111 0002", interest: "rental" }))).toBe("rental")
    // an office that does both is a conversation, not a plan
    expect(await planOf(await submit({ name: "C", phone: "+968 9111 0003", interest: "both" }))).toBe("unknown")
    expect(await planOf(await submit({ name: "D", phone: "+968 9111 0004", plan_interest: "gym" }))).toBe("unknown")
    const bad = await refusal(
      "service",
      "insert into public.prospects (name, phone, plan_interest) values ('E', '+968 9111 0005', 'both')"
    )
    expect(bad.message).toMatch(/plan_interest/)
  })

  it("is set by the admin's form", async () => {
    const [{ id }] = await as<{ id: string }>(
      aal2Admin(),
      "select public.admin_prospect_save(null, $1::jsonb) as id",
      [JSON.stringify({ name: "Walk-in office", phone: "+968 9222 0001", source: "walk_in", plan_interest: "rental" })]
    )
    expect(await planOf(id)).toBe("rental")
  })
})
