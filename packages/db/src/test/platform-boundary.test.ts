import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * Two separate promises live on public.organizations, and a table-wide update
 * grant confused them. §6 lists what an office customises: its name, logo,
 * colours, registration numbers, contact details and locale. Everything else on
 * that row is Lucent's: the subscription, the unit rate, the currency, and the
 * slug and custom domain a browser resolves an office by.
 *
 * An org Owner in past_due set subscription_status back to 'active', zeroed
 * billed_units and unit_rate_baisa, and rewrote slug and custom_domain to squat
 * another client's hostname — all from a browser token.
 *
 * §11 is the other half: read_only and cancelled both stop writes, and neither
 * ever locks the customer out of reading their own records, because the export
 * §11 promises them has to keep working after they leave.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const owner = () => ({ userId: world.a.owner.authId, email: world.a.owner.email })
const readOnlyOwner = () => ({
  userId: world.readOnly.owner.authId,
  email: world.readOnly.owner.email,
})
const cancelledOwner = () => ({ userId: world.b.owner.authId, email: world.b.owner.email })
const cancelledManager = () => ({ userId: world.b.manager.authId, email: world.b.manager.email })
const cancelledStaff = () => ({ userId: world.b.staff.authId, email: world.b.staff.email })

const PLATFORM_COLUMNS: readonly [string, string][] = [
  ["subscription_status", "'trial'"],
  ["current_period_end", "now() + interval '10 years'"],
  ["slug", "'beta-estates'"],
  ["custom_domain", "'portal.alpha.test'"],
  ["currency", "'AED'"],
  ["currency_exponent", "2"],
  ["billing_cycle", "'annual'"],
  ["trial_ends_at", "now()"],
  ["grace_period_ends_at", "now()"],
]

const CUSTOMER_COLUMNS: readonly [string, string][] = [
  ["name_en", "'Alpha Estates LLC'"],
  ["name_ar", "'ألفا العقارية ش.م.م'"],
  ["logo_url", "'https://files.test/orga/logo.svg'"],
  ["primary_color", "'#0a3d62'"],
  ["accent_color", "'#e58e26'"],
  ["cr_number", "'CR-orga-2002'"],
  ["vat_number", "'OM1100000000'"],
  ["phone", "'+968 2400 1111'"],
  ["email", "'hello@orga.test'"],
  ["address", "'Way 3021, Al Khuwair'"],
  ["governorate", "'Dhofar'"],
  ["default_language", "'ar'"],
  ["timezone", "'Asia/Muscat'"],
]

describe("the organisation row", () => {
  it("withholds every platform column from the client update grant", async () => {
    for (const [column, value] of PLATFORM_COLUMNS) {
      const message = await expectDenied(
        world.db,
        owner(),
        `update public.organizations set ${column} = ${value} where id = $1`,
        [world.a.id]
      )
      expect(message, `an owner could write organizations.${column}`).toMatch(
        /permission denied/i
      )
    }
  })

  it("still lets the owner customise everything §6 lists", async () => {
    for (const [column, value] of CUSTOMER_COLUMNS) {
      const rows = await asRole(world.db, owner(), (tx) =>
        tx.query(`update public.organizations set ${column} = ${value} where id = $1 returning id`, [
          world.a.id,
        ])
      )
      expect(rows, `an owner could not write organizations.${column}`).toHaveLength(1)
    }

    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ name_en: string; primary_color: string; slug: string }>(
        "select name_en, primary_color, slug from public.organizations where id = $1",
        [world.a.id]
      )
    )
    expect(row.name_en).toBe("Alpha Estates LLC")
    expect(row.primary_color).toBe("#0a3d62")
    expect(row.slug).toBe("alpha-estates")
  })

  /**
   * The column grant is the first lock and the trigger is the second, so the
   * second is proven with the first one open: a grant is one `grant all` away
   * from being undone, and service_role holds every column anyway.
   */
  it("is guarded by trigger as well as by grant", async () => {
    await world.db.exec("grant update on public.organizations to authenticated")
    try {
      for (const column of ["subscription_status", "slug", "trial_ends_at", "custom_domain"]) {
        const value = PLATFORM_COLUMNS.find(([name]) => name === column)?.[1]
        const message = await expectDenied(
          world.db,
          owner(),
          `update public.organizations set ${column} = ${value} where id = $1`,
          [world.a.id]
        )
        expect(message, `the trigger let ${column} through`).toMatch(
          /set by Lucent, not by the organisation/i
        )
      }

      // The same statement from the platform side is the legitimate one.
      const billed = await asRole(world.db, { role: "service_role" }, (tx) =>
        tx.query(
          `update public.organizations set trial_ends_at = now() + interval '3 days', subscription_status = 'past_due'
            where id = $1 returning id`,
          [world.a.id]
        )
      )
      expect(billed).toHaveLength(1)

      // And branding still moves from a browser token with the trigger armed.
      const branding = await asRole(world.db, owner(), (tx) =>
        tx.query("update public.organizations set accent_color = '#111111' where id = $1 returning id", [
          world.a.id,
        ])
      )
      expect(branding).toHaveLength(1)
    } finally {
      await world.db.exec("revoke update on public.organizations from authenticated")
      await world.db.exec(`grant update (
        name_en, name_ar, logo_url, primary_color, accent_color, cr_number,
        vat_number, phone, email, address, governorate, default_language, timezone
      ) on public.organizations to authenticated`)
      await asRole(world.db, { role: "service_role" }, (tx) =>
        tx.query("update public.organizations set subscription_status = 'active' where id = $1", [
          world.a.id,
        ])
      )
    }
  })
})

describe("a cancelled organisation", () => {
  beforeAll(async () => {
    await asRole(world.db, { role: "service_role" }, async (tx) => {
      await tx.query("update public.organizations set subscription_status = 'cancelled' where id = $1", [
        world.b.id,
      ])
      await tx.query("update public.org_products set status = 'cancelled' where org_id = $1", [
        world.b.id,
      ])
    })
  })

  afterAll(async () => {
    await asRole(world.db, { role: "service_role" }, async (tx) => {
      await tx.query("update public.organizations set subscription_status = 'active' where id = $1", [
        world.b.id,
      ])
      await tx.query("update public.org_products set status = 'active' where org_id = $1", [world.b.id])
    })
  })

  /**
   * The whole point of the finding. Cancellation used to go dark: has_product_role
   * refused a cancelled product, so the office lost sight of its own contracts,
   * cheques and payments the moment it stopped paying — and §11 promises an
   * export, and Oman keeps tenancy records enforceable for years after the
   * tenancy ends.
   */
  it("still reads every record it owns", async () => {
    for (const table of [
      "buildings",
      "units",
      "tenants",
      "owners",
      "contracts",
      "payments",
      "utility_bills",
      "maintenance_requests",
      "documents",
    ]) {
      const rows = await asRole(world.db, cancelledStaff(), (tx) =>
        tx.query(`select id from public.${table} where org_id = $1`, [world.b.id])
      )
      expect(rows.length, `${table} went dark on cancellation`).toBeGreaterThan(0)
    }

    // The rent-charge and cheque figures are manager+ (§2, 0011), so the office's
    // continued access to them on cancellation is proven at that role, not at
    // staff — a cancelled org keeps full READ of its financial history (§11),
    // read-only is about writes, not about widening who sees the money.
    for (const table of ["cheques", "rent_charges"]) {
      const rows = await asRole(world.db, cancelledManager(), (tx) =>
        tx.query(`select id from public.${table} where org_id = $1`, [world.b.id])
      )
      expect(rows.length, `${table} went dark on cancellation`).toBeGreaterThan(0)
    }

    const expenses = await asRole(world.db, cancelledOwner(), (tx) =>
      tx.query("select id from public.expenses where org_id = $1", [world.b.id])
    )
    expect(expenses.length).toBeGreaterThan(0)
  })

  it("writes nothing at all", async () => {
    await expectDenied(
      world.db,
      cancelledStaff(),
      "insert into public.tenants (org_id, name_en) values ($1, 'Blocked')",
      [world.b.id]
    )
    await expectDenied(
      world.db,
      cancelledStaff(),
      `insert into public.payments (org_id, contract_id, amount_baisa, method)
       values ($1, $2, 1000, 'cash')`,
      [world.b.id, world.b.contractId]
    )

    const renamed = await asRole(world.db, cancelledStaff(), (tx) =>
      tx.query("update public.buildings set name_en = 'Renamed' where id = $1 returning id", [
        world.b.buildingId,
      ])
    )
    expect(renamed).toHaveLength(0)

    const branding = await asRole(world.db, cancelledOwner(), (tx) =>
      tx.query("update public.organizations set primary_color = '#000000' where id = $1 returning id", [
        world.b.id,
      ])
    )
    expect(branding).toHaveLength(0)
  })

  it("cannot lift its own cancellation", async () => {
    const message = await expectDenied(
      world.db,
      cancelledOwner(),
      "update public.organizations set subscription_status = 'active' where id = $1",
      [world.b.id]
    )
    expect(message).toMatch(/permission denied/i)

    const products = await asRole(world.db, cancelledOwner(), (tx) =>
      tx.query("update public.org_products set status = 'active' where org_id = $1 returning id", [
        world.b.id,
      ])
    )
    expect(products).toHaveLength(0)
  })
})

describe("a read_only organisation", () => {
  it("cannot post itself a notification", async () => {
    await expectDenied(
      world.db,
      readOnlyOwner(),
      `insert into public.notifications (org_id, user_id, type, title_en, title_ar)
       values ($1, $2, 'cheque_due', 'Blocked', 'محظور')`,
      [world.readOnly.id, world.readOnly.owner.authId]
    )

    // The same insert is what a writable organisation does every day.
    const allowed = await asRole(world.db, { userId: world.a.owner.authId }, (tx) =>
      tx.query(
        `insert into public.notifications (org_id, user_id, type, title_en, title_ar)
         values ($1, $2, 'cheque_due', 'Cheque due', 'شيك مستحق') returning id`,
        [world.a.id, world.a.owner.authId]
      )
    )
    expect(allowed).toHaveLength(1)
  })

  it("cannot edit its own user profile either", async () => {
    const blocked = await asRole(world.db, readOnlyOwner(), (tx) =>
      tx.query("update public.users set name = 'Renamed' where id = $1 returning id", [
        world.readOnly.owner.authId,
      ])
    )
    expect(blocked).toHaveLength(0)

    const allowed = await asRole(world.db, owner(), (tx) =>
      tx.query("update public.users set name = 'Salim Al Hinai' where id = $1 returning id", [
        world.a.owner.authId,
      ])
    )
    expect(allowed).toHaveLength(1)

    // service_role is the sign-in path, and it is unaffected: a read_only
    // organisation is not locked out of its own account.
    const server = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query("update public.users set last_seen_at = now() where id = $1 returning id", [
        world.readOnly.owner.authId,
      ])
    )
    expect(server).toHaveLength(1)
  })
})
