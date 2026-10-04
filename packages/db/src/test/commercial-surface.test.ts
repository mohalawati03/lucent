import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * §11 and §6 divide the organizations row in two, and a table-wide select grant
 * did not. Everything Lucent sells the office — the subscription, the unit rate,
 * the billing period, the grace period — and everything that routes a browser to
 * it — slug, custom_domain — sat on the same row as the logo, and the portals
 * were inside the select policy. A TENANT of a property office was reading
 * billed_units, unit_rate_baisa, the subscription status, the slug and the
 * custom domain: Lucent's commercial relationship with its customer, leaking to
 * the customer's customers. org_products carried the same leak per product.
 *
 * A policy cannot hide a column, so the fix is a column grant plus two gated
 * views, and this suite is written against the grant.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const staff = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const manager = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const owner = () => ({ userId: world.a.owner.authId, email: world.a.owner.email })
const tenant = () => ({ userId: world.a.tenant.authId, email: world.a.tenant.email })
const landlord = () => ({ userId: world.a.landlord.authId, email: world.a.landlord.email })
const platformAdmin = () => ({
  userId: world.platformAdmin.authId,
  email: world.platformAdmin.email,
  claims: { app_metadata: { lucent_platform_admin: true } },
})

const EVERY_CLIENT = () => [staff(), manager(), owner(), tenant(), landlord()]

/** What Lucent sells this office, and where a browser resolves it. */
const ORG_COMMERCIAL = [
  "slug",
  "custom_domain",
  "subscription_status",
  "billing_cycle",
  "trial_ends_at",
  "current_period_start",
  "current_period_end",
  "grace_period_ends_at",
] as const

const PRODUCT_COMMERCIAL = [
  "plan",
  "price_baisa",
  "custom_price_baisa",
  "discount_reason",
  "legacy_price_baisa",
  "legacy_price_until",
  "trial_started_at",
  "decision_call_on",
  "converted_at",
  "both_modules",
  "billing_cycle",
  "activated_at",
  "current_period_start",
  "current_period_end",
  "cancelled_at",
] as const

describe("the commercial half of the organisation row", () => {
  it("is refused to every client token, portal or staff, at the grant", async () => {
    for (const column of ORG_COMMERCIAL) {
      for (const actor of EVERY_CLIENT()) {
        const message = await expectDenied(
          world.db,
          actor,
          `select ${column} from public.organizations where id = $1`,
          [world.a.id]
        )
        expect(message, `organizations.${column} was readable`).toMatch(/permission denied/i)
      }
    }
  })

  it("takes `select *` down with it, which is how it reached the portal", async () => {
    for (const actor of EVERY_CLIENT()) {
      const message = await expectDenied(
        world.db,
        actor,
        "select * from public.organizations where id = $1",
        [world.a.id]
      )
      expect(message).toMatch(/permission denied/i)
    }
  })

  it("is refused per product too", async () => {
    for (const column of PRODUCT_COMMERCIAL) {
      for (const actor of EVERY_CLIENT()) {
        const message = await expectDenied(
          world.db,
          actor,
          `select ${column} from public.org_products where org_id = $1`,
          [world.a.id]
        )
        expect(message, `org_products.${column} was readable`).toMatch(/permission denied/i)
      }

      const wildcard = await expectDenied(
        world.db,
        manager(),
        "select * from public.org_products where org_id = $1",
        [world.a.id]
      )
      expect(wildcard).toMatch(/permission denied/i)
    }
  })

  it("leaves the office its own identity, which §6 says is theirs", async () => {
    // cr_number and vat_number stay on the member grant on purpose: §6 lists the
    // registration numbers among what the office customises about itself. What
    // the auditor caught was a TENANT reading them, and the tenant now reaches
    // no column of this row at all — the assertion below.
    const [row] = await asRole(world.db, staff(), (tx) =>
      tx.query<{ name_en: string; cr_number: string }>(
        `select id, name_en, name_ar, logo_url, primary_color, cr_number, vat_number,
                phone, email, governorate, default_language, currency, currency_exponent
           from public.organizations where id = $1`,
        [world.a.id]
      )
    )
    expect(row.name_en).toBe("Alpha Estates")
    expect(row.cr_number).toBe("CR-orga-1001")
  })
})

describe("a landlord and a tenant", () => {
  it("reach no column of the organisation row at all", async () => {
    for (const actor of [tenant(), landlord()]) {
      const rows = await asRole(world.db, actor, (tx) =>
        tx.query("select id, name_en, cr_number, vat_number from public.organizations")
      )
      expect(rows).toHaveLength(0)
    }
  })

  it("reach no row of org_products either", async () => {
    for (const actor of [tenant(), landlord()]) {
      const rows = await asRole(world.db, actor, (tx) =>
        tx.query("select id, org_id, product, status from public.org_products")
      )
      expect(rows).toHaveLength(0)
    }
  })

  it("still render the brand the office pays Lucent to look professional in", async () => {
    for (const actor of [tenant(), landlord()]) {
      const rows = await asRole(world.db, actor, (tx) =>
        tx.query<{ id: string; name_en: string; default_language: string }>(
          "select id, name_en, name_ar, logo_url, primary_color, accent_color, default_language, timezone from public.org_branding"
        )
      )
      expect(rows).toHaveLength(1)
      expect(rows[0].id).toBe(world.a.id)
      expect(rows[0].name_en).toBe("Alpha Estates")
    }
  })

  it("find no commercial column on the branding view to ask for", async () => {
    for (const column of ["slug", "custom_domain", "subscription_status", "trial_ends_at"]) {
      const message = await expectDenied(
        world.db,
        tenant(),
        `select ${column} from public.org_branding`
      )
      expect(message, `org_branding exposed ${column}`).toMatch(/does not exist/i)
    }
  })

  it("read nothing through the billing views", async () => {
    for (const actor of [tenant(), landlord()]) {
      for (const view of ["org_billing", "org_product_billing"]) {
        const rows = await asRole(world.db, actor, (tx) =>
          tx.query(`select id from public.${view}`)
        )
        expect(rows, `${view} was readable by a portal user`).toHaveLength(0)
      }
    }
  })
})

describe("the gated billing views", () => {
  it("give the org owner their own subscription back", async () => {
    const [row] = await asRole(world.db, owner(), (tx) =>
      tx.query<{ slug: string; subscription_status: string; billing_cycle: string }>(
        `select id, slug, custom_domain, subscription_status, billing_cycle
           from public.org_billing where id = $1`,
        [world.a.id]
      )
    )
    expect(row.slug).toBe("alpha-estates")
    expect(row.subscription_status).toBe("active")
    expect(row.billing_cycle).toBe("monthly")

    const products = await asRole(world.db, owner(), (tx) =>
      tx.query<{ product: string; plan: string; price_baisa: unknown; current_price_baisa: unknown; decision_call_on: unknown }>(
        "select product, plan, price_baisa, current_price_baisa, decision_call_on from public.org_product_billing where org_id = $1",
        [world.a.id]
      )
    )
    expect(products).toHaveLength(1)
    expect(products[0].plan).toBe("rental")
    expect(Number(products[0].price_baisa)).toBe(49000)
    expect(Number(products[0].current_price_baisa)).toBe(49000)
    // the founder's own note about the office is Lucent's alone
    expect(products[0].decision_call_on).toBeNull()
  })

  it("give a manager and a staff member nothing", async () => {
    for (const actor of [manager(), staff()]) {
      for (const view of ["org_billing", "org_product_billing"]) {
        const rows = await asRole(world.db, actor, (tx) =>
          tx.query(`select id from public.${view}`)
        )
        expect(rows, `${view} was readable below owner`).toHaveLength(0)
      }
    }
  })

  it("stop at the organisation boundary", async () => {
    const rows = await asRole(world.db, owner(), (tx) =>
      tx.query("select id from public.org_billing where id = $1", [world.b.id])
    )
    expect(rows).toHaveLength(0)
  })

  it("keep Lucent's own level-1 surface, which is what §11 describes", async () => {
    // The admin app is a client token like any other: without this clause the
    // fix would have taken Lucent's own billing screen dark.
    const rows = await asRole(world.db, platformAdmin(), (tx) =>
      tx.query<{ id: string }>("select id, slug, billing_cycle from public.org_billing")
    )
    expect(rows.length).toBeGreaterThanOrEqual(3)
  })

  it("are read-only to a client, subscription and all", async () => {
    for (const view of ["org_billing", "org_product_billing", "org_branding"]) {
      const message = await expectDenied(
        world.db,
        owner(),
        `update public.${view} set id = id`
      )
      expect(message, `${view} was writable`).toMatch(/permission denied|cannot|not updatable/i)
    }
  })

  it("give anon nothing to ask", async () => {
    for (const view of ["org_billing", "org_product_billing", "org_branding"]) {
      const message = await expectDenied(
        world.db,
        { role: "anon" },
        `select id from public.${view}`
      )
      expect(message).toMatch(/permission denied/i)
    }
  })
})
