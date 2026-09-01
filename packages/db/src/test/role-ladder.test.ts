import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { OWNER_PORTAL_VIEWS, createWorld, type World } from "./world"

/**
 * Spec §2: Owner has full access including billing, settings and branding;
 * Manager has everything except billing and branding; Staff is data entry only,
 * with no delete, no exports and no financial reports.
 *
 * §11: read_only means the data is fully visible and nothing is editable. The
 * customer is never locked out of their own records.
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
const readOnlyOwner = () => ({
  userId: world.readOnly.owner.authId,
  email: world.readOnly.owner.email,
})

const ABOVE_STAFF = [
  "expenses",
  "audit_log",
  "subscription_invoices",
  "subscription_invoice_lines",
  "unit_count_snapshots",
  "payment_webhook_events",
  "payment_gateway_connections",
  "invitations",
  // §2: rent-charge and cheque FIGURES are a financial surface. Staff create the
  // schedule but do not read its amounts (0011 raised the SELECT to manager+).
  "rent_charges",
  "cheques",
] as const

describe("staff", () => {
  it("does the data entry the role exists for", async () => {
    const tenant = await asRole(world.db, staff(), (tx) =>
      tx.query<{ id: string }>(
        `insert into public.tenants (org_id, name_en, name_ar, phone)
         values ($1, 'Maryam Al Zadjali', 'مريم الزدجالي', '+968 9900 0007') returning id`,
        [world.a.id]
      )
    )
    expect(tenant).toHaveLength(1)

    const payment = await asRole(world.db, staff(), (tx) =>
      tx.query<{ receipt_number: string }>(
        `insert into public.payments (org_id, contract_id, amount_baisa, method)
         values ($1, $2, 100000, 'cash') returning receipt_number`,
        [world.a.id, world.a.contractId]
      )
    )
    expect(payment[0].receipt_number).toMatch(/^ORGA-REC-/)
  })

  it("cannot delete, which here means cannot set deleted_at", async () => {
    const message = await expectDenied(
      world.db,
      staff(),
      "update public.tenants set deleted_at = now() where id = $1",
      [world.a.tenant.entityId]
    )
    expect(message).toMatch(/row-level security/i)
  })

  it("cannot hard-delete a financial or identity row", async () => {
    for (const table of ["tenants", "payments", "contracts", "cheques"]) {
      const message = await expectDenied(
        world.db,
        staff(),
        `delete from public.${table} where org_id = $1`,
        [world.a.id]
      )
      expect(message, `${table} was deletable`).toMatch(/permission denied/i)
    }
  })

  it("cannot delete an ownership share even where the grant exists", async () => {
    const deleted = await asRole(world.db, staff(), (tx) =>
      tx.query("delete from public.building_owners where org_id = $1 returning id", [world.a.id])
    )
    expect(deleted).toHaveLength(0)
  })

  it("reads none of the surfaces above its level", async () => {
    for (const table of ABOVE_STAFF) {
      const rows = await asRole(world.db, staff(), (tx) =>
        tx.query(`select org_id from public.${table} where org_id = $1`, [world.a.id])
      )
      expect(rows, `${table} was readable by staff`).toHaveLength(0)
    }
  })

  it("cannot run an owner statement", async () => {
    for (const view of OWNER_PORTAL_VIEWS) {
      const rows = await asRole(world.db, staff(), (tx) => tx.query(`select org_id from public.${view}`))
      expect(rows, `${view} was readable by staff`).toHaveLength(0)
    }
  })

  it("cannot promote itself", async () => {
    await expectDenied(
      world.db,
      staff(),
      `insert into public.user_product_roles (org_id, user_id, product, role)
       values ($1, $2, 'gym', 'owner')`,
      [world.a.id, world.a.staff.authId]
    )
  })
})

describe("the rent-charge and cheque figures (§2, 0011)", () => {
  it("are read by a manager but not by staff at the RLS layer", async () => {
    for (const table of ["rent_charges", "cheques"]) {
      const staffRows = await asRole(world.db, staff(), (tx) =>
        tx.query(`select id, amount_baisa from public.${table} where org_id = $1`, [world.a.id])
      )
      expect(staffRows, `${table} amounts leaked to staff`).toHaveLength(0)

      const managerRows = await asRole(world.db, manager(), (tx) =>
        tx.query(`select id, amount_baisa from public.${table} where org_id = $1`, [world.a.id])
      )
      expect(managerRows.length, `${table} hidden from manager`).toBeGreaterThan(0)
    }
  })

  it("are still created by staff even though staff cannot read them back", async () => {
    // The whole point of raising the SELECT and dropping the RETURNING in the
    // commit function: a staff member commits a contract's schedule, the rows
    // land, and the balance recomputes, all without staff ever reading an amount.
    const [contract] = await asRole(world.db, staff(), (tx) =>
      tx.query<{ id: string }>(
        `insert into public.contracts
           (org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
            payment_frequency, deposit_baisa, status)
         values ($1, $2, $3, '2028-01-01', '2028-12-31', 250000, 'quarterly', 250000, 'active')
         returning id`,
        [world.a.id, world.soleUnitId, world.a.tenant.entityId]
      )
    )

    await asRole(world.db, staff(), (tx) =>
      tx.query(`select public.insert_contract_schedule($1::uuid, $2::jsonb)`, [
        contract.id,
        JSON.stringify([
          {
            due_date: "2028-01-01",
            period_start: "2028-01-01",
            period_end: "2028-03-31",
            amount_baisa: 750000,
            status: "upcoming",
            cheque: {
              cheque_number: "911001",
              bank_name: "Bank Muscat",
              account_name: "Tenant",
              amount_baisa: 750000,
              due_date: "2028-01-01",
            },
          },
        ]),
      ])
    )

    // Staff sees nothing it wrote; the service role confirms it all landed and
    // the balance recomputed from the ledger.
    const staffCheques = await asRole(world.db, staff(), (tx) =>
      tx.query(`select id from public.cheques where contract_id = $1`, [contract.id])
    )
    expect(staffCheques).toHaveLength(0)

    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ cheques: string; charges: string; balance: string }>(
        `select
           (select count(*) from public.cheques where contract_id = $1)::text as cheques,
           (select count(*) from public.rent_charges where contract_id = $1)::text as charges,
           (select balance_baisa from public.contracts where id = $1)::text as balance`,
        [contract.id]
      )
    )
    expect(Number(row.cheques)).toBe(1)
    expect(Number(row.charges)).toBe(1)
    expect(Number(row.balance)).toBe(750000)
  })
})

describe("manager", () => {
  it("reads and writes the financial surfaces staff cannot", async () => {
    const expenses = await asRole(world.db, manager(), (tx) =>
      tx.query("select id from public.expenses where org_id = $1", [world.a.id])
    )
    expect(expenses.length).toBeGreaterThan(0)

    const audit = await asRole(world.db, manager(), (tx) =>
      tx.query("select id from public.audit_log where org_id = $1", [world.a.id])
    )
    expect(audit.length).toBeGreaterThan(0)

    const created = await asRole(world.db, manager(), (tx) =>
      tx.query<{ id: string }>(
        `insert into public.expenses (org_id, building_id, category, amount_baisa, vendor)
         values ($1, $2, 'security', 50000, 'Gulf Guards') returning id`,
        [world.a.id, world.a.buildingId]
      )
    )
    expect(created).toHaveLength(1)
  })

  it("cannot change branding", async () => {
    const updated = await asRole(world.db, manager(), (tx) =>
      tx.query("update public.organizations set primary_color = '#ff0000' where id = $1 returning id", [
        world.a.id,
      ])
    )
    expect(updated).toHaveLength(0)

    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ primary_color: string | null }>(
        "select primary_color from public.organizations where id = $1",
        [world.a.id]
      )
    )
    expect(row.primary_color).toBeNull()
  })

  it("cannot change billing", async () => {
    // Billing columns are withheld from the client update grant, so this dies
    // at the grant before RLS is consulted at all.
    const message = await expectDenied(
      world.db,
      manager(),
      `update public.organizations set billed_units = 0, subscription_status = 'active'
        where id = $1`,
      [world.a.id]
    )
    expect(message).toMatch(/permission denied/i)

    for (const table of ["subscription_invoices", "subscription_invoice_lines", "unit_count_snapshots"]) {
      const rows = await asRole(world.db, manager(), (tx) =>
        tx.query(`select org_id from public.${table} where org_id = $1`, [world.a.id])
      )
      expect(rows, `${table} was readable by a manager`).toHaveLength(0)
    }
  })

  it("cannot see or change the payment gateway settings", async () => {
    const rows = await asRole(world.db, manager(), (tx) =>
      tx.query("select id from public.payment_gateway_connections where org_id = $1", [world.a.id])
    )
    expect(rows).toHaveLength(0)

    const updated = await asRole(world.db, manager(), (tx) =>
      tx.query(
        "update public.payment_gateway_connections set is_enabled = false where id = $1 returning id",
        [world.a.gatewayId]
      )
    )
    expect(updated).toHaveLength(0)
  })

  it("may build a team on its own product but not mint another owner", async () => {
    // The product is 'property' because that is the one this manager runs. The
    // cross-product half of the rule — and the escalation that came out of
    // getting it wrong — lives in cross-product.test.ts.
    const colleagueId = randomUUID()
    await world.db.query("insert into auth.users (id, email) values ($1, $2)", [
      colleagueId,
      "colleague@orga.test",
    ])
    await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query(
        "insert into public.users (id, org_id, name, email) values ($1, $2, 'Amal Al Harthy', $3)",
        [colleagueId, world.a.id, "colleague@orga.test"]
      )
    )

    const granted = await asRole(world.db, manager(), (tx) =>
      tx.query<{ id: string }>(
        `insert into public.user_product_roles (org_id, user_id, product, role)
         values ($1, $2, 'property', 'staff') returning id`,
        [world.a.id, colleagueId]
      )
    )
    expect(granted).toHaveLength(1)

    // Granting 'owner' hands over billing and branding, which §2 keeps for the
    // Owner alone. Asserted as a promotion so the unique constraint on
    // (org_id, user_id, product) cannot be what does the refusing.
    await expectDenied(
      world.db,
      manager(),
      `update public.user_product_roles set role = 'owner'
        where user_id = $1 and product = 'property'`,
      [colleagueId]
    )

    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ role: string }>(
        "select role from public.user_product_roles where user_id = $1 and product = 'property'",
        [colleagueId]
      )
    )
    expect(row.role).toBe("staff")
  })
})

describe("owner", () => {
  it("changes branding", async () => {
    const updated = await asRole(world.db, owner(), (tx) =>
      tx.query<{ primary_color: string }>(
        `update public.organizations set primary_color = '#0a3d62', accent_color = '#e58e26'
          where id = $1 returning primary_color`,
        [world.a.id]
      )
    )
    expect(updated[0].primary_color).toBe("#0a3d62")
  })

  it("reads the billing surface", async () => {
    for (const table of ["subscription_invoices", "subscription_invoice_lines", "unit_count_snapshots"]) {
      const rows = await asRole(world.db, owner(), (tx) =>
        tx.query(`select org_id from public.${table} where org_id = $1`, [world.a.id])
      )
      expect(rows.length, `${table} was not readable by the owner`).toBeGreaterThan(0)
    }
  })

  it("manages the payment gateway but never reads its secrets", async () => {
    const rows = await asRole(world.db, owner(), (tx) =>
      tx.query<{ credentials_fingerprint: string }>(
        "select credentials_fingerprint from public.payment_gateway_connections where org_id = $1",
        [world.a.id]
      )
    )
    expect(rows[0].credentials_fingerprint).toBe("fp-orga")

    const updated = await asRole(world.db, owner(), (tx) =>
      tx.query("update public.payment_gateway_connections set display_name = 'Thawani live' where id = $1 returning id", [
        world.a.gatewayId,
      ])
    )
    expect(updated).toHaveLength(1)

    // §8.5.1: secret keys are write-only from the UI. This is a column grant,
    // not a convention, so no client token can select them at all.
    const message = await expectDenied(
      world.db,
      owner(),
      "select credentials_encrypted from public.payment_gateway_connections where id = $1",
      [world.a.gatewayId]
    )
    expect(message).toMatch(/permission denied/i)
  })

  it("cannot lift its own subscription lock", async () => {
    const updated = await asRole(world.db, owner(), (tx) =>
      tx.query("update public.org_products set status = 'active' where org_id = $1 returning id", [
        world.a.id,
      ])
    )
    expect(updated).toHaveLength(0)
  })
})

describe("an organisation in read_only", () => {
  it("still reads everything it owns", async () => {
    for (const table of ["buildings", "units", "tenants", "contracts", "payments", "documents"]) {
      const rows = await asRole(world.db, readOnlyOwner(), (tx) =>
        tx.query(`select org_id from public.${table} where org_id = $1`, [world.readOnly.id])
      )
      expect(rows.length, `${table} was hidden from a read_only org`).toBeGreaterThan(0)
    }
  })

  it("refuses every insert", async () => {
    await expectDenied(
      world.db,
      readOnlyOwner(),
      "insert into public.tenants (org_id, name_en) values ($1, 'Blocked')",
      [world.readOnly.id]
    )
    await expectDenied(
      world.db,
      readOnlyOwner(),
      `insert into public.payments (org_id, contract_id, amount_baisa, method)
       values ($1, $2, 1000, 'cash')`,
      [world.readOnly.id, world.readOnly.contractId]
    )
  })

  it("refuses every update, including its own branding", async () => {
    const building = await asRole(world.db, readOnlyOwner(), (tx) =>
      tx.query("update public.buildings set name_en = 'Renamed' where id = $1 returning id", [
        world.readOnly.buildingId,
      ])
    )
    expect(building).toHaveLength(0)

    const branding = await asRole(world.db, readOnlyOwner(), (tx) =>
      tx.query("update public.organizations set primary_color = '#000000' where id = $1 returning id", [
        world.readOnly.id,
      ])
    )
    expect(branding).toHaveLength(0)

    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ name_en: string }>("select name_en from public.buildings where id = $1", [
        world.readOnly.buildingId,
      ])
    )
    expect(row.name_en).toBe("Gamma Estates Tower")
  })
})
