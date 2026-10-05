import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * 0047 — the referral programme, on 0072's offer.
 *
 * The founder's offer, defended rule by rule: 50 OMR per referred client, the
 * same on either plan; yearly subscriptions only; payable a month after the
 * yearly payment clears and never inside its 30-day refund window; once per
 * client, never again on a renewal; cancelled when the client is refunded; no
 * self-referrals; void on fraud; every state change in the trail. And the
 * privacy promise: a partner sees a client as a first name and an office —
 * never an email, a phone, a unit count or what they pay — and nobody but
 * Lucent reads the programme's tables at all.
 */

let world: World

const svc = <T,>(run: Parameters<typeof asRole<T>>[2]) =>
  asRole(world.db, { role: "service_role" }, run)

const aal2Admin = () => ({ userId: world.platformAdmin.authId, claims: { aal: "aal2" } })
const aal1Admin = () => ({ userId: world.platformAdmin.authId })

type Registered = { affiliateId: string; code: string; userId: string; email: string; phone: string }

let partner: Registered
let rival: Registered

const register = async (label: string, opts?: { ip?: string; device?: string }): Promise<Registered> => {
  const userId = randomUUID()
  const email = `${label}@partner.test`
  const phone = `+9689${String(1000000 + Math.floor(Math.random() * 8999999)).slice(0, 7)}`
  await world.db.query("insert into auth.users (id, email) values ($1, $2)", [userId, email])
  const rows = await svc((tx) =>
    tx.query<{ r: { affiliate_id: string; code: string } }>(
      `select public.affiliate_register($1, $2, $3, $4, '12345678', 'Bank Muscat',
              'OM810180000001299123456', 'en', $5, $6) as r`,
      [userId, `Partner ${label}`, email, phone, opts?.ip ?? `ip-${label}`, opts?.device ?? `dev-${label}`]
    )
  )
  return { affiliateId: rows[0].r.affiliate_id, code: rows[0].r.code, userId, email, phone }
}

/** A checkout request as the website records it (anon, column-named insert). */
const checkoutRequest = async (opts: {
  email: string
  phone?: string
  cycle: "monthly" | "annual"
  plan: "sales" | "rental"
  slug: string
  referralCode?: string
}) => {
  const id = randomUUID()
  await asRole(world.db, { role: "anon" }, (tx) =>
    tx.query(
      `insert into public.checkout_requests
         (id, requested_slug, office_name, contact_name, email, phone, plan_cycle, plan, locale,
          referral_code, referral_source)
       values ($1, $2, $3, 'Ahmed Al Balushi', $4, $5, $6, $7, 'en', $8, $9)`,
      [
        id, opts.slug, `Office ${opts.slug}`, opts.email, opts.phone ?? "+96890000000",
        opts.cycle, opts.plan, opts.referralCode ?? null, opts.referralCode ? "code" : null,
      ]
    )
  )
  return id
}

const attach = (requestId: string, code: string, extra?: { ip?: string; device?: string }) =>
  svc((tx) =>
    tx.query<{ r: Record<string, unknown> }>(
      `select public.affiliate_attach_checkout($1, $2, 'link', now() - interval '2 days', $3, $4) as r`,
      [requestId, code, extra?.ip ?? "ip-prospect", extra?.device ?? "dev-prospect"]
    )
  ).then((rows) => rows[0].r)

const provision = (requestId: string, slug: string, cycle: "monthly" | "annual", plan: "sales" | "rental", ref: string) =>
  svc((tx) =>
    tx.query<{ r: { org_id: string } }>(
      `select public.provision_subscription($1, $2, 'Referred EN', 'مُحال', $3, $4,
              $5::public.billing_cycle, 'en'::public.language_code, $6) as r`,
      [requestId, slug, `${slug}@client.test`, plan, cycle, ref]
    )
  ).then((rows) => rows[0].r.org_id)

const referralFor = (requestId: string) =>
  svc((tx) =>
    tx.query<Record<string, unknown>>(
      "select * from public.affiliate_referrals where checkout_request_id = $1",
      [requestId]
    )
  ).then((rows) => rows[0])

const commissionFor = (referralId: unknown) =>
  svc((tx) =>
    tx.query<Record<string, unknown>>("select * from public.affiliate_commissions where referral_id = $1", [referralId])
  ).then((rows) => rows[0])

const events = (affiliateId: string) =>
  svc((tx) =>
    tx.query<{ action: string; reason: string | null }>(
      "select action, reason from public.affiliate_events where affiliate_id = $1 order by id",
      [affiliateId]
    )
  )

beforeAll(async () => {
  world = await createWorld()
  partner = await register("salma")
  rival = await register("khalid")
}, 180_000)

afterAll(async () => {
  await world.db.close()
})

describe("partner accounts", () => {
  it("are created by Lucent's server only", async () => {
    const message = await expectDenied(
      world.db,
      { userId: world.a.owner.authId },
      `select public.affiliate_register($1, 'X', 'x@x.test', '+96891234567', '1234567', 'B', 'OM810180000001299123456', 'en', null, null)`,
      [world.a.owner.authId]
    )
    expect(message).toMatch(/permission denied|Lucent's server/i)
  })

  it("mint a readable, unique code and tell Lucent", async () => {
    expect(partner.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/)
    expect(partner.code).not.toBe(rival.code)
    const note = await svc((tx) =>
      tx.query("select kind from public.admin_notifications where dedupe_key = $1", [
        `affiliate_signup:${partner.affiliateId}`,
      ])
    )
    expect(note).toHaveLength(1)
  })

  it("are idempotent per auth user", async () => {
    const again = await svc((tx) =>
      tx.query<{ r: { already: boolean; code: string } }>(
        `select public.affiliate_register($1, 'Partner salma', $2, $3, '12345678', 'Bank Muscat',
                'OM810180000001299123456', 'en', null, null) as r`,
        [partner.userId, partner.email, partner.phone]
      )
    )
    expect(again[0].r).toMatchObject({ already: true, code: partner.code })
  })

  it("flag several signups from one network as suspicious", async () => {
    const first = await register("farm1", { ip: "ip-farm", device: "dev-farm-1" })
    await register("farm2", { ip: "ip-farm", device: "dev-farm-2" })
    const notes = await svc((tx) =>
      tx.query<{ dedupe_key: string }>(
        "select dedupe_key from public.admin_notifications where kind = 'affiliate_suspicious'"
      )
    )
    expect(notes.map((x) => x.dedupe_key).some((k) => k.startsWith("affiliate_twins:"))).toBe(true)
    expect(first.code).toBeTruthy()
  })
})

describe("clicks", () => {
  const click = (code: string, ip: string, visitor: string) =>
    svc((tx) =>
      tx.query<{ counted: boolean }>(
        "select public.affiliate_record_click($1, $2, $3, '/?ref=x', 'wa.me') as counted",
        [code, ip, visitor]
      )
    ).then((rows) => rows[0].counted)

  it("count a visit once per network or device every thirty minutes", async () => {
    expect(await click(partner.code, "ip-c1", "vis-c1")).toBe(true)
    expect(await click(partner.code, "ip-c1", "vis-c2")).toBe(false)
    expect(await click(partner.code, "ip-c2", "vis-c1")).toBe(false)
    expect(await click(partner.code.toLowerCase(), "ip-c3", "vis-c3")).toBe(true)
  })

  it("ignore an unknown code", async () => {
    expect(await click("ZZZZZZZZ", "ip-c9", "vis-c9")).toBe(false)
  })

  it("are counted by Lucent's server only", async () => {
    await expectDenied(
      world.db,
      { role: "anon" },
      "select public.affiliate_record_click('ABCDEFGH', 'ip', 'v', '/', 'x')"
    )
  })
})

describe("referrals", () => {
  it("appear the moment a client reaches checkout with the code", async () => {
    const req = await checkoutRequest({ email: "client1@office.test", cycle: "monthly", plan: "sales", slug: "ref-monthly" })
    const result = await attach(req, partner.code)
    expect(result.attached).toBe(true)
    const ref = await referralFor(req)
    expect(ref).toMatchObject({ status: "signed_up", source: "link", contact_first_name: "Ahmed", office_name: "Office ref-monthly" })
  })

  it("count a retried checkout as the same client, not a second referral", async () => {
    const first = await checkoutRequest({ email: "retry@office.test", cycle: "monthly", plan: "sales", slug: "retry-one" })
    await attach(first, partner.code)
    const second = await checkoutRequest({ email: "retry@office.test", cycle: "monthly", plan: "sales", slug: "retry-two" })
    await attach(second, partner.code)
    const rows = await svc((tx) =>
      tx.query("select id from public.affiliate_referrals where prospect_email = 'retry@office.test'")
    )
    expect(rows).toHaveLength(1)
  })

  it("record a self-referral as void and tell Lucent", async () => {
    const req = await checkoutRequest({ email: partner.email, cycle: "annual", plan: "sales", slug: "self-ref" })
    const result = await attach(req, partner.code)
    expect(result.void).toBe(true)
    const ref = await referralFor(req)
    expect(ref).toMatchObject({ status: "void", void_reason: "self_referral" })
    const note = await svc((tx) =>
      tx.query("select 1 from public.admin_notifications where dedupe_key = $1", [`self_referral:${ref.id}`])
    )
    expect(note).toHaveLength(1)
  })

  it("catch a self-referral by phone as well as email", async () => {
    const req = await checkoutRequest({
      email: "someone-else@office.test",
      phone: partner.phone.replace("+968", "00968"),
      cycle: "annual",
      plan: "sales",
      slug: "self-ref-phone",
    })
    expect((await attach(req, partner.code)).void).toBe(true)
  })

  it("flag a referral from the partner's own network", async () => {
    const req = await checkoutRequest({ email: "neighbour@office.test", cycle: "monthly", plan: "sales", slug: "same-net" })
    await attach(req, partner.code, { ip: "ip-salma" })
    const ref = await referralFor(req)
    expect(ref.flags).toContain("same_network")
  })

  it("are attached by Lucent's server only", async () => {
    await expectDenied(
      world.db,
      { userId: world.a.owner.authId },
      "select public.affiliate_attach_checkout($1, 'ABCDEFGH', 'code', now(), null, null)",
      [randomUUID()]
    )
  })
})

describe("the commission", () => {
  it("is never earned on a monthly subscription", async () => {
    const req = await checkoutRequest({ email: "monthly@office.test", cycle: "monthly", plan: "sales", slug: "monthly-client" })
    await attach(req, partner.code)
    await provision(req, "monthly-client", "monthly", "sales", "chg_monthly_1")
    const ref = await referralFor(req)
    expect(ref).toMatchObject({ status: "subscribed" })
    expect(await commissionFor(ref.id)).toBeUndefined()
  })

  it("is 50 OMR on either plan, payable a month after the yearly payment and never inside its refund window", async () => {
    // The sales plan, annual (290 OMR) and the rental plan, annual (490 OMR): the same 50.
    const small = await checkoutRequest({ email: "small@office.test", cycle: "annual", plan: "sales", slug: "annual-small" })
    await attach(small, partner.code)
    await provision(small, "annual-small", "annual", "sales", "chg_annual_small")
    const smallRef = await referralFor(small)
    const smallCom = await commissionFor(smallRef.id)
    expect(smallRef.status).toBe("converted")
    expect(n(smallCom.amount_baisa)).toBe(50000)
    expect(smallCom.status).toBe("pending")
    const cleared = new Date(String(smallCom.payment_cleared_at)).getTime()
    const windowEnds = new Date(String(smallCom.refund_window_ends_at)).getTime()
    const payable = new Date(String(smallCom.eligible_at)).getTime()
    expect((payable - cleared) / 86_400_000).toBeGreaterThanOrEqual(28)
    // the refund window is the term's first 30 days, and nothing is payable inside it
    expect(Math.round((windowEnds - cleared) / 86_400_000)).toBe(30)
    expect(payable).toBeGreaterThanOrEqual(windowEnds)

    const big = await checkoutRequest({ email: "big@office.test", cycle: "annual", plan: "rental", slug: "annual-big" })
    await attach(big, partner.code)
    await provision(big, "annual-big", "annual", "rental", "chg_annual_big")
    const bigCom = await commissionFor((await referralFor(big)).id)
    expect(n(bigCom.amount_baisa)).toBe(50000)
  })

  it("is paid once per client, ever — a renewal earns nothing more", async () => {
    const req = await checkoutRequest({ email: "renews@office.test", cycle: "annual", plan: "rental", slug: "annual-renews" })
    await attach(req, partner.code)
    const org = await provision(req, "annual-renews", "annual", "rental", "chg_annual_renews")
    const ref = await referralFor(req)
    const first = await commissionFor(ref.id)

    // the next year, invoiced and paid
    const next = await svc((tx) =>
      tx.query<{ v: string }>(
        "select public.generate_subscription_invoice($1, (current_date + interval '12 months')::date) as v",
        [org]
      )
    )
    await svc((tx) => tx.query("select public.mark_subscription_invoice_paid($1, 'chg_renewal')", [next[0].v]))

    const all = await svc((tx) =>
      tx.query<{ id: string }>("select id from public.affiliate_commissions where referral_id = $1", [ref.id])
    )
    expect(all).toHaveLength(1)
    expect(all[0].id).toBe(first.id)
  })

  it("is attached from the request row itself when the server-to-server call never landed", async () => {
    const req = await checkoutRequest({
      email: "fallback@office.test", cycle: "annual", plan: "sales", slug: "annual-fallback", referralCode: partner.code,
    })
    await provision(req, "annual-fallback", "annual", "sales", "chg_fallback")
    const ref = await referralFor(req)
    expect(ref).toMatchObject({ status: "converted", source: "code" })
    expect(n((await commissionFor(ref.id)).amount_baisa)).toBe(50000)
  })

  it("becomes payable only once its month and refund window have passed, and only for an active partner and office", async () => {
    await svc((tx) => tx.query("select public.affiliate_promote_eligible()"))
    const before = await svc((tx) =>
      tx.query("select id from public.affiliate_commissions where affiliate_id = $1 and status = 'eligible'", [partner.affiliateId])
    )
    expect(before).toHaveLength(0)

    // a month on, but the refund window still open: nothing moves
    await svc((tx) =>
      tx.query("update public.affiliate_commissions set eligible_at = now() - interval '1 day' where affiliate_id = $1", [partner.affiliateId])
    )
    const early = await svc((tx) => tx.query<{ c: number }>("select public.affiliate_promote_eligible() as c"))
    expect(n(early[0].c)).toBe(0)

    await svc((tx) =>
      tx.query(
        "update public.affiliate_commissions set refund_window_ends_at = now() - interval '1 day' where affiliate_id = $1",
        [partner.affiliateId]
      )
    )
    const moved = await svc((tx) => tx.query<{ c: number }>("select public.affiliate_promote_eligible() as c"))
    expect(n(moved[0].c)).toBeGreaterThan(0)
    const after = await svc((tx) =>
      tx.query("select id from public.affiliate_commissions where affiliate_id = $1 and status = 'eligible'", [partner.affiliateId])
    )
    expect(after.length).toBe(n(moved[0].c))
  })

  it("is cancelled when the client is refunded inside its 30 days", async () => {
    const req = await checkoutRequest({ email: "refunded@office.test", cycle: "annual", plan: "sales", slug: "annual-refunded" })
    await attach(req, partner.code)
    const org = await provision(req, "annual-refunded", "annual", "sales", "chg_annual_refunded")
    const ref = await referralFor(req)

    // only Lucent's admin, with two factors and a reason
    await expectDenied(world.db, { userId: world.a.owner.authId }, "select public.admin_cancel_with_refund($1, 'asked')", [org])
    await expectDenied(world.db, aal1Admin(), "select public.admin_cancel_with_refund($1, 'asked')", [org])
    expect(await expectDenied(world.db, aal2Admin(), "select public.admin_cancel_with_refund($1, ' ')", [org])).toMatch(/reason/)

    const result = await asRole(world.db, aal2Admin(), (tx) =>
      tx.query<{ r: { refund_due: boolean; refund_baisa: number } }>(
        "select public.admin_cancel_with_refund($1, 'changed their mind on day 10') as r",
        [org]
      )
    )
    expect(result[0].r.refund_due).toBe(true)
    expect(n(result[0].r.refund_baisa)).toBe(290000)
    const com = await commissionFor(ref.id)
    expect(com).toMatchObject({ status: "void", void_reason: "client_refunded" })
    const office = await svc((tx) =>
      tx.query<{ subscription_status: string }>("select subscription_status from public.organizations where id = $1", [org])
    )
    expect(office[0].subscription_status).toBe("cancelled")
    // a refunded client never earns its partner a second time: the invoice
    // trigger re-evaluates the office on a later payment, and finds the
    // cancelled payout already written
    const again = await svc((tx) =>
      tx.query<{ id: string }>("select id from public.subscription_invoices where org_id = $1 and status = 'paid'", [org])
    )
    await svc((tx) => tx.query("update public.subscription_invoices set status = 'paid' where id = $1", [again[0].id]))
    const all = await svc((tx) =>
      tx.query<{ status: string }>("select status from public.affiliate_commissions where referral_id = $1", [ref.id])
    )
    expect(all.map((row) => row.status)).toEqual(["void"])
  })

  it("refunds only a yearly subscription inside its window", async () => {
    const monthly = await checkoutRequest({ email: "monthly-refund@office.test", cycle: "monthly", plan: "sales", slug: "monthly-refund" })
    const monthlyOrg = await provision(monthly, "monthly-refund", "monthly", "sales", "chg_monthly_refund")
    const late = await checkoutRequest({ email: "late-refund@office.test", cycle: "annual", plan: "rental", slug: "late-refund" })
    await attach(late, partner.code)
    const lateOrg = await provision(late, "late-refund", "annual", "rental", "chg_late_refund")
    await svc((tx) =>
      tx.query("update public.organizations set current_period_start = now() - interval '31 days' where id = $1", [lateOrg])
    )
    for (const org of [monthlyOrg, lateOrg]) {
      const message = await expectDenied(world.db, aal2Admin(), "select public.admin_cancel_with_refund($1, 'asked')", [org])
      expect(message).toMatch(/first 30 days/)
    }
    // the payout outlived the window, so it stands
    expect((await commissionFor((await referralFor(late)).id)).status).toBe("pending")
  })

  it("waits for Lucent when the office asked to cancel while it could still be refunded", async () => {
    const req = await checkoutRequest({ email: "wavering@office.test", cycle: "annual", plan: "sales", slug: "annual-wavering" })
    await attach(req, partner.code)
    const org = await provision(req, "annual-wavering", "annual", "sales", "chg_annual_wavering")
    const ref = await referralFor(req)
    const com = await commissionFor(ref.id)
    // the window closed yesterday; the office asked to cancel five days ago,
    // inside it — and the daily step runs
    await svc((tx) =>
      tx.query(
        "update public.affiliate_commissions set eligible_at = now() - interval '1 day', refund_window_ends_at = now() - interval '1 day' where id = $1",
        [com.id]
      )
    )
    await svc((tx) =>
      tx.query(
        "update public.organizations set cancel_at_period_end = true, cancellation_requested_at = now() - interval '5 days' where id = $1",
        [org]
      )
    )
    await svc((tx) => tx.query("select public.affiliate_promote_eligible()"))
    expect((await commissionFor(ref.id)).status).toBe("pending")
  })
})

describe("what a partner sees", () => {
  it("is their own dashboard, masked", async () => {
    const rows = await asRole(world.db, { userId: partner.userId }, (tx) =>
      tx.query<{ p: Record<string, unknown> }>("select public.affiliate_portal() as p")
    )
    const portal = rows[0].p as {
      profile: { code: string }
      stats: { clicks: number; signups: number; converted: number }
      referrals: Record<string, unknown>[]
      balances: Record<string, number>
    }
    expect(portal.profile.code).toBe(partner.code)
    expect(portal.stats.clicks).toBeGreaterThanOrEqual(2)
    expect(portal.stats.converted).toBeGreaterThanOrEqual(3)
    expect(portal.balances.eligible_baisa).toBeGreaterThan(0)

    const text = JSON.stringify(portal.referrals)
    for (const leak of ["@office.test", "@client.test", "+9689", "units", "gross", "net_baisa", "prospect"]) {
      expect(text, `the partner's referral list mentions ${leak}`).not.toContain(leak)
    }
    const statuses = new Set(portal.referrals.map((r) => r.status))
    for (const status of statuses) expect(["pending", "ready", "paid", "void"]).toContain(status)
  })

  it("is nothing at all to anyone who is not a partner", async () => {
    const rows = await asRole(world.db, { userId: world.a.owner.authId }, (tx) =>
      tx.query<{ p: unknown }>("select public.affiliate_portal() as p")
    )
    expect(rows[0].p).toBeNull()
  })

  it("lets a partner edit their payout details, with a line in the trail", async () => {
    await asRole(world.db, { userId: partner.userId }, (tx) =>
      tx.query("select public.affiliate_update_profile('Salma Al Hinai', '+96891112222', 'Bank Dhofar', 'om81 0180 0000 0129 9123 999')")
    )
    const row = await svc((tx) =>
      tx.query<{ iban: string; bank_name: string }>("select iban, bank_name from public.affiliates where id = $1", [partner.affiliateId])
    )
    expect(row[0]).toEqual({ iban: "OM810180000001299123999", bank_name: "Bank Dhofar" })
    expect((await events(partner.affiliateId)).map((e) => e.action)).toContain("affiliate.profile_updated")
  })

  it("never opens the programme's tables to a client", async () => {
    for (const table of [
      "affiliates", "affiliate_clicks", "affiliate_referrals", "affiliate_commissions",
      "affiliate_payouts", "affiliate_events", "admin_notifications",
    ]) {
      for (const actor of [{ userId: partner.userId }, { userId: world.a.owner.authId }, { role: "anon" as const }]) {
        const message = await expectDenied(world.db, actor, `select * from public.${table} limit 1`)
        expect(message, `${table} readable`).toMatch(/permission denied/i)
      }
    }
  })
})

describe("Lucent's admin", () => {
  const eligibleIds = async (affiliateId: string) =>
    (await svc((tx) =>
      tx.query<{ id: string }>(
        "select id from public.affiliate_commissions where affiliate_id = $1 and status = 'eligible' order by created_at",
        [affiliateId]
      )
    )).map((r) => r.id)

  it("reads the whole programme", async () => {
    const list = await asRole(world.db, aal1Admin(), (tx) => tx.query<{ l: unknown[] }>("select public.admin_affiliates_list() as l"))
    expect((list[0].l as unknown[]).length).toBeGreaterThanOrEqual(2)
    const detail = await asRole(world.db, aal1Admin(), (tx) =>
      tx.query<{ d: { referrals: { prospect_email: string }[] } }>("select public.admin_affiliate_detail($1) as d", [partner.affiliateId])
    )
    expect(detail[0].d.referrals.some((r) => r.prospect_email === "small@office.test")).toBe(true)
  })

  it("is the only one who can", async () => {
    for (const actor of [{ userId: partner.userId }, { userId: world.a.owner.authId }]) {
      await expectDenied(world.db, actor, "select public.admin_affiliates_list()")
      await expectDenied(world.db, actor, "select public.admin_affiliate_detail($1)", [partner.affiliateId])
      await expectDenied(world.db, actor, "select public.admin_notifications_feed(10)")
    }
  })

  it("refuses every admin action to a partner and to an office owner", async () => {
    const [com] = await eligibleIds(partner.affiliateId)
    const [ref] = await svc((tx) =>
      tx.query<{ id: string }>("select id from public.affiliate_referrals where affiliate_id = $1 limit 1", [partner.affiliateId])
    )
    const probes: [string, unknown[]][] = [
      ["select public.admin_affiliate_set_status($1, 'suspended', 'probe reason')", [partner.affiliateId]],
      ["select public.admin_referral_void($1, 'probe reason')", [ref.id]],
      ["select public.admin_commission_approve($1, 'probe reason')", [com]],
      ["select public.admin_commission_void($1, 'probe reason')", [com]],
      ["select public.admin_cancel_with_refund($1, 'probe reason')", [world.a.id]],
      [
        "select public.admin_affiliate_record_payout($1, $2::uuid[], 'bank_transfer', 'x', 'probe reason')",
        [partner.affiliateId, [com]],
      ],
    ]
    for (const actor of [{ userId: partner.userId }, { userId: world.a.owner.authId }]) {
      for (const [sql, params] of probes) {
        const message = await expectDenied(world.db, actor, sql, params)
        expect(message, sql).toMatch(/platform admin only|permission denied/i)
      }
    }
    const status = await svc((tx) =>
      tx.query<{ status: string }>("select status from public.affiliates where id = $1", [partner.affiliateId])
    )
    expect(status[0].status).toBe("active")
  })

  it("approves a pending commission early, with a reason", async () => {
    const req = await checkoutRequest({ email: "early@office.test", cycle: "annual", plan: "sales", slug: "annual-early" })
    await attach(req, partner.code)
    await provision(req, "annual-early", "annual", "sales", "chg_annual_early")
    const com = await commissionFor((await referralFor(req)).id)
    expect(com.status).toBe("pending")
    await asRole(world.db, aal2Admin(), (tx) =>
      tx.query("select public.admin_commission_approve($1, 'long-standing client, refund window waived')", [com.id])
    )
    expect((await commissionFor((await referralFor(req)).id)).status).toBe("eligible")
  })

  it("needs two-factor for every action, and a reason", async () => {
    const [first] = await eligibleIds(partner.affiliateId)
    await expectDenied(world.db, aal1Admin(), "select public.admin_commission_void($1, 'duplicate client')", [first])
    const noReason = await expectDenied(world.db, aal2Admin(), "select public.admin_commission_void($1, '')", [first])
    expect(noReason).toMatch(/reason/)
  })

  it("records a payout that covers only this partner's ready commissions", async () => {
    const ids = await eligibleIds(partner.affiliateId)
    const foreign = await expectDenied(
      world.db,
      aal2Admin(),
      "select public.admin_affiliate_record_payout($1, $2::uuid[], 'bank_transfer', 'TRX-1', 'October payout')",
      [rival.affiliateId, ids]
    )
    expect(foreign).toMatch(/this partner/)

    const payout = await asRole(world.db, aal2Admin(), (tx) =>
      tx.query<{ id: string }>(
        "select public.admin_affiliate_record_payout($1, $2::uuid[], 'bank_transfer', 'TRX-1', 'October payout') as id",
        [partner.affiliateId, ids]
      )
    )
    expect(payout[0].id).toBeTruthy()
    const paid = await svc((tx) =>
      tx.query("select id from public.affiliate_commissions where id = any($1::uuid[]) and status = 'paid'", [ids])
    )
    expect(paid).toHaveLength(ids.length)

    const portal = await asRole(world.db, { userId: partner.userId }, (tx) =>
      tx.query<{
        p: {
          payouts: { id: string; reference: string; amount_baisa: number }[]
          balances: { paid_baisa: number }
          referrals: { status: string; commission_baisa: number | null; payout_id: string | null }[]
        }
      }>("select public.affiliate_portal() as p")
    )
    expect(portal[0].p.payouts[0].reference).toBe("TRX-1")
    expect(portal[0].p.balances.paid_baisa).toBeGreaterThan(0)

    // 0049: the partner can see WHICH referrals a transfer paid, and those
    // referrals' commissions are exactly the transfer — the 50 OMR cap is per
    // client, so a transfer covering several clients adds up to more.
    const transfer = portal[0].p.payouts.find((p) => p.id === payout[0].id)!
    const covered = portal[0].p.referrals.filter((r) => r.payout_id === payout[0].id)
    expect(covered).toHaveLength(ids.length)
    for (const r of covered) expect(r.status).toBe("paid")
    expect(covered.reduce((sum, r) => sum + n(r.commission_baisa ?? 0), 0)).toBe(n(transfer.amount_baisa))
    for (const r of portal[0].p.referrals.filter((x) => x.status !== "paid")) expect(r.payout_id).toBeNull()
  })

  it("voids a referral with its unpaid commission, and suspends a partner", async () => {
    const req = await checkoutRequest({ email: "fraud@office.test", cycle: "annual", plan: "sales", slug: "annual-fraud" })
    await attach(req, rival.code)
    await provision(req, "annual-fraud", "annual", "sales", "chg_fraud")
    const ref = await referralFor(req)
    await asRole(world.db, aal2Admin(), (tx) =>
      tx.query("select public.admin_referral_void($1, 'charge-back from the card issuer')", [ref.id])
    )
    expect((await commissionFor(ref.id)).status).toBe("void")

    await asRole(world.db, aal2Admin(), (tx) =>
      tx.query("select public.admin_affiliate_set_status($1, 'suspended', 'fraud under review')", [rival.affiliateId])
    )
    const clicks = await svc((tx) =>
      tx.query<{ c: boolean }>("select public.affiliate_record_click($1, 'ip-z', 'vis-z', '/', '') as c", [rival.code])
    )
    expect(clicks[0].c).toBe(false)
  })

  it("keeps every state change in the trail, with its reason", async () => {
    const trail = await events(partner.affiliateId)
    const actions = trail.map((e) => e.action)
    for (const action of [
      "affiliate.registered", "referral.signed_up", "referral.subscribed", "commission.created",
      "commission.eligible", "commission.voided", "payout.recorded",
    ]) {
      expect(actions, action).toContain(action)
    }
    expect(trail.find((e) => e.action === "commission.voided")?.reason).toBe("client_refunded")
    const rivalTrail = await events(rival.affiliateId)
    expect(rivalTrail.find((e) => e.action === "affiliate.suspended")?.reason).toBe("fraud under review")
  })

  it("reads and clears its notification centre", async () => {
    const feed = await asRole(world.db, aal1Admin(), (tx) =>
      tx.query<{ f: { unread: number; items: { kind: string }[] } }>("select public.admin_notifications_feed(100) as f")
    )
    const kinds = new Set(feed[0].f.items.map((i) => i.kind))
    for (const kind of ["affiliate_signup", "referral_signup", "referral_converted", "commission_eligible", "affiliate_suspicious", "payout_recorded"]) {
      expect(kinds, kind).toContain(kind)
    }
    expect(feed[0].f.unread).toBeGreaterThan(0)
    await asRole(world.db, aal1Admin(), (tx) => tx.query("select public.admin_notifications_mark_read(null)"))
    const after = await asRole(world.db, aal1Admin(), (tx) =>
      tx.query<{ f: { unread: number } }>("select public.admin_notifications_feed(1) as f")
    )
    expect(after[0].f.unread).toBe(0)
  })
})
