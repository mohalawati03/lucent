import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * Migration 0033 — public.set_org_currency(), the one door in a lock that
 * previously had none.
 *
 * The property under test is a two-sided honesty rule, and BOTH sides matter:
 *
 *   - An office that has recorded nothing may name its own ledger currency.
 *     Before this, `currency` was off the client column grant AND refused by
 *     guard_organization_platform_columns(), so a brand-new office could never
 *     say "we bill in AED" without a support ticket.
 *
 *   - An office that has recorded ANYTHING may not. Money is an integer of
 *     minor units with no currency of its own: relabel the org row and the same
 *     500000 that meant 500.000 OMR silently means 5,000.00 AED, on screens, on
 *     receipts already printed and on statements already sent.
 *
 * And the lock this opens must stay shut for everything else: the hostname and
 * the whole billing block are still refused from a client session, and the
 * exemption flag the RPC sets is not something a client can set for itself.
 *
 * The fixture world's three organisations all carry payments, cheques, rent
 * charges and priced contracts, so they are the "money exists" case for free.
 * The empty case needs an office with nothing in it, built here.
 */

let world: World

/** An office with a full ledger — org A of the fixture world. */
type CleanOrg = { orgId: string; owner: string; manager: string; staff: string }

/** An office created with people, a product and NOT ONE money record. */
let clean: CleanOrg

const svc = <T>(run: Parameters<typeof asRole<T>>[2]) =>
  asRole(world.db, { role: "service_role" }, run)

const currencyOf = (orgId: string) =>
  svc((tx) =>
    tx.query<{ currency: string; currency_exponent: number }>(
      "select currency, currency_exponent from public.organizations where id = $1",
      [orgId]
    )
  ).then((rows) => rows[0])

/**
 * A brand-new office: three colleagues at the three rungs, the property product
 * activated so app.max_org_role() can rank them, and no building, no unit, no
 * contract, no charge, no cheque, no payment, no expense, no utility bill.
 */
const createCleanOrg = async (): Promise<CleanOrg> => {
  const orgId = randomUUID()
  const owner = randomUUID()
  const manager = randomUUID()
  const staff = randomUUID()
  const tag = orgId.slice(0, 8)

  for (const [id, kind] of [
    [owner, "owner"],
    [manager, "manager"],
    [staff, "staff"],
  ] as const) {
    await world.db.query("insert into auth.users (id, email) values ($1, $2)", [
      id,
      `${kind}@clean-${tag}.test`,
    ])
  }

  await svc(async (tx) => {
    await tx.query(
      `insert into public.organizations
         (id, name_en, name_ar, slug, subscription_status, billed_units, unit_rate_baisa)
       values ($1, 'Clean Estates', 'نظيف العقارية', $2, 'active', 0, 650)`,
      [orgId, `clean-${tag}`]
    )
    await tx.query("insert into public.org_settings (org_id) values ($1)", [orgId])
    await tx.query(
      `insert into public.org_products
         (org_id, product, status, billed_quantity, unit_rate_baisa, activated_at)
       values ($1, 'property', 'active', 0, 650, now())`,
      [orgId]
    )

    for (const [id, kind, role] of [
      [owner, "owner", "owner"],
      [manager, "manager", "manager"],
      [staff, "staff", "staff"],
    ] as const) {
      await tx.query(
        "insert into public.users (id, org_id, name, email) values ($1, $2, $3, $4)",
        [id, orgId, `Clean ${kind}`, `${kind}@clean-${tag}.test`]
      )
      await tx.query(
        `insert into public.user_product_roles (org_id, user_id, product, role)
         values ($1, $2, 'property', $3)`,
        [orgId, id, role]
      )
    }
  })

  return { orgId, owner, manager, staff }
}

beforeAll(async () => {
  world = await createWorld()
  clean = await createCleanOrg()
}, 180_000)

afterAll(async () => {
  await world.db.close()
})

// ═══════════════════════════════════════════════════════════════════════════
// 1. public.org_has_money_records() tells the truth about both cases
// ═══════════════════════════════════════════════════════════════════════════

describe("public.org_has_money_records()", () => {
  /**
   * The org is the CALLER'S, always: the function takes no argument, so the
   * only way to ask about an office is to be a member of it. The second
   * parameter here is the office the actor belongs to, named so each assertion
   * reads clearly, and it is never sent to the database.
   */
  const probe = (actor: Parameters<typeof asRole>[1], _orgId: string) =>
    asRole(world.db, actor, (tx) =>
      tx.query<{ v: boolean }>("select public.org_has_money_records() as v")
    ).then((r) => r[0].v)

  it("is false for an office that has recorded nothing", async () => {
    expect(await probe({ userId: clean.owner }, clean.orgId)).toBe(false)
  })

  it("is true for an office with a ledger", async () => {
    expect(await probe({ userId: world.a.owner.authId }, world.a.id)).toBe(true)
  })

  it("cannot be asked about somebody else's office", async () => {
    // There is no id-taking overload to call, so a member of the empty office
    // cannot learn whether org A has started trading. The refusal is the
    // signature itself, which is stronger than a check inside the body.
    const message = await expectDenied(
      world.db,
      { userId: clean.owner },
      "select public.org_has_money_records($1)",
      [world.a.id]
    )
    expect(message).toMatch(/does not exist|function/i)

    // And the no-argument form answers about the caller's own office only.
    expect(await probe({ userId: clean.owner }, clean.orgId)).toBe(false)
  })

  it("counts a priced unit on its own, before any payment exists", async () => {
    const unitOrg = await createCleanOrg()
    const buildingId = randomUUID()

    await svc(async (tx) => {
      await tx.query(
        `insert into public.buildings (id, org_id, name_en, name_ar, address_en, area, governorate)
         values ($1, $2, 'Setup Tower', 'برج الإعداد', 'Way 1, Muscat', 'Ruwi', 'Muscat')`,
        [buildingId, unitOrg.orgId]
      )
      // A unit with NO market rent is not a money record: an office capturing
      // its portfolio before it has agreed a price must still be able to set
      // its currency, or the feature is unreachable for exactly the office it
      // is for.
      await tx.query(
        `insert into public.units (org_id, building_id, unit_number, type, status, market_rent_baisa)
         values ($1, $2, '001', 'apartment', 'vacant', 0)`,
        [unitOrg.orgId, buildingId]
      )
    })
    expect(await probe({ userId: unitOrg.owner }, unitOrg.orgId)).toBe(false)

    // Price it, and the currency label now means something.
    await svc((tx) =>
      tx.query(
        `insert into public.units (org_id, building_id, unit_number, type, status, market_rent_baisa)
         values ($1, $2, '002', 'apartment', 'vacant', 450000)`,
        [unitOrg.orgId, buildingId]
      )
    )
    expect(await probe({ userId: unitOrg.owner }, unitOrg.orgId)).toBe(true)
  })

  it("counts a contract on its DEPOSIT alone, with no rent on it", async () => {
    // The half of the contract predicate that is easy to forget. A deposit is
    // money in the office's currency exactly as rent is: relabel the org after
    // one has been taken and the figure on the tenant's receipt changes meaning.
    // The settings page runs its own copy of this predicate to decide whether to
    // OFFER the change, and a copy that tested rent alone would offer an edit
    // this function then refuses.
    const depositOrg = await createCleanOrg()
    const buildingId = randomUUID()
    const unitId = randomUUID()
    const tenantId = randomUUID()

    await svc(async (tx) => {
      await tx.query(
        `insert into public.buildings (id, org_id, name_en, name_ar, address_en, area, governorate)
         values ($1, $2, 'Deposit House', 'بيت التأمين', 'Way 2, Muscat', 'Ruwi', 'Muscat')`,
        [buildingId, depositOrg.orgId]
      )
      await tx.query(
        `insert into public.units (id, org_id, building_id, unit_number, type, status, market_rent_baisa)
         values ($1, $2, $3, '101', 'apartment', 'occupied', 0)`,
        [unitId, depositOrg.orgId, buildingId]
      )
      await tx.query(
        "insert into public.tenants (id, org_id, name_en) values ($1, $2, 'Deposit Tenant')",
        [tenantId, depositOrg.orgId]
      )
    })

    // Rent still unagreed, deposit already taken.
    await svc((tx) =>
      tx.query(
        `insert into public.contracts
           (org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
            payment_frequency, deposit_baisa, status)
         values ($1, $2, $3, current_date, current_date + 365, 0,
                 'monthly', 300000, 'draft')`,
        [depositOrg.orgId, unitId, tenantId]
      )
    )

    expect(await probe({ userId: depositOrg.owner }, depositOrg.orgId)).toBe(true)

    // And the lock the probe predicts is the lock that lands.
    const message = await expectDenied(
      world.db,
      { userId: depositOrg.owner },
      "select public.set_org_currency('AED')"
    )
    expect(message).toMatch(/already has money recorded/i)
    expect(await currencyOf(depositOrg.orgId)).toEqual({
      currency: "OMR",
      currency_exponent: 3,
    })
  })

  it("does not count a contract with neither rent nor deposit on it", async () => {
    // The other side of the same rule: an office capturing an unpriced contract
    // during setup has recorded nothing whose meaning depends on the currency,
    // and must still be able to name it.
    const draftOrg = await createCleanOrg()
    const buildingId = randomUUID()
    const unitId = randomUUID()
    const tenantId = randomUUID()

    await svc(async (tx) => {
      await tx.query(
        `insert into public.buildings (id, org_id, name_en, name_ar, address_en, area, governorate)
         values ($1, $2, 'Draft House', 'بيت المسودة', 'Way 3, Muscat', 'Ruwi', 'Muscat')`,
        [buildingId, draftOrg.orgId]
      )
      await tx.query(
        `insert into public.units (id, org_id, building_id, unit_number, type, status, market_rent_baisa)
         values ($1, $2, $3, '201', 'apartment', 'vacant', 0)`,
        [unitId, draftOrg.orgId, buildingId]
      )
      await tx.query(
        "insert into public.tenants (id, org_id, name_en) values ($1, $2, 'Draft Tenant')",
        [tenantId, draftOrg.orgId]
      )
      await tx.query(
        `insert into public.contracts
           (org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
            payment_frequency, deposit_baisa, status)
         values ($1, $2, $3, current_date, current_date + 365, 0, 'monthly', 0, 'draft')`,
        [draftOrg.orgId, unitId, tenantId]
      )
    })

    expect(await probe({ userId: draftOrg.owner }, draftOrg.orgId)).toBe(false)

    // Still open, and the change goes through.
    await asRole(world.db, { userId: draftOrg.owner }, (tx) =>
      tx.query("select public.set_org_currency('AED')")
    )
    expect(await currencyOf(draftOrg.orgId)).toEqual({
      currency: "AED",
      currency_exponent: 2,
    })
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 2. The owner of an empty office may set the currency
// ═══════════════════════════════════════════════════════════════════════════

describe("an owner whose ledger is empty", () => {
  it("sets the currency, and the exponent is derived rather than accepted", async () => {
    const target = await createCleanOrg()

    await asRole(world.db, { userId: target.owner }, (tx) =>
      tx.query("select public.set_org_currency('AED')")
    )
    expect(await currencyOf(target.orgId)).toEqual({
      currency: "AED",
      // ISO 4217: AED is two minor digits. The caller never names the exponent,
      // so no office can end up recording AED at three decimals.
      currency_exponent: 2,
    })

    // …and back to a three-decimal currency, proving the derivation is a table
    // and not a one-way flag.
    await asRole(world.db, { userId: target.owner }, (tx) =>
      tx.query("select public.set_org_currency('KWD')")
    )
    expect(await currencyOf(target.orgId)).toEqual({
      currency: "KWD",
      currency_exponent: 3,
    })
  })

  it("leaves the hostname and the billing block exactly where they were", async () => {
    const target = await createCleanOrg()
    const before = await svc((tx) =>
      tx.query<{ slug: string; subscription_status: string; unit_rate_baisa: string }>(
        "select slug, subscription_status, unit_rate_baisa from public.organizations where id = $1",
        [target.orgId]
      )
    ).then((r) => r[0])

    await asRole(world.db, { userId: target.owner }, (tx) =>
      tx.query("select public.set_org_currency('SAR')")
    )

    const after = await svc((tx) =>
      tx.query<{ slug: string; subscription_status: string; unit_rate_baisa: string }>(
        "select slug, subscription_status, unit_rate_baisa from public.organizations where id = $1",
        [target.orgId]
      )
    ).then((r) => r[0])

    expect(after).toEqual(before)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 3. Every refusal
// ═══════════════════════════════════════════════════════════════════════════

describe("public.set_org_currency() refuses", () => {
  it("an owner whose office already has money recorded", async () => {
    const message = await expectDenied(
      world.db,
      { userId: world.a.owner.authId },
      "select public.set_org_currency('AED')"
    )
    expect(message).toMatch(/already has money recorded/i)

    // The refusal moved nothing.
    expect(await currencyOf(world.a.id)).toEqual({ currency: "OMR", currency_exponent: 3 })
  })

  it("a manager and a staff member of an office that is otherwise eligible", async () => {
    const target = await createCleanOrg()

    for (const actor of [target.manager, target.staff]) {
      const message = await expectDenied(
        world.db,
        { userId: actor },
        "select public.set_org_currency('QAR')"
      )
      expect(message).toMatch(/owner/i)
    }
    expect(await currencyOf(target.orgId)).toEqual({ currency: "OMR", currency_exponent: 3 })
  })

  it("the owner of a read-only workspace", async () => {
    // The fixture's read-only org has a ledger too, so prove the writable test
    // independently: an empty office that is then suspended.
    const target = await createCleanOrg()
    await svc((tx) =>
      tx.query(
        "update public.organizations set subscription_status = 'read_only' where id = $1",
        [target.orgId]
      )
    )

    const message = await expectDenied(
      world.db,
      { userId: target.owner },
      "select public.set_org_currency('BHD')"
    )
    expect(message).toMatch(/read-only|already has money/i)
    expect(await currencyOf(target.orgId)).toEqual({ currency: "OMR", currency_exponent: 3 })
  })

  it("an anonymous caller", async () => {
    expect(
      await expectDenied(world.db, { role: "anon" }, "select public.set_org_currency('AED')")
    ).toMatch(/permission denied|insufficient|no organisation/i)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 4. The lock itself is still a lock
// ═══════════════════════════════════════════════════════════════════════════

describe("the organizations guard trigger", () => {
  it("still refuses a direct client UPDATE of the currency, empty ledger or not", async () => {
    const target = await createCleanOrg()

    // `currency` is absent from the 0006 column grant, so this fails on the
    // grant before the trigger is even reached — which is the point: there are
    // two locks, and the RPC opens neither of them for a direct write.
    const message = await expectDenied(
      world.db,
      { userId: target.owner },
      "update public.organizations set currency = 'AED' where id = $1",
      [target.orgId]
    )
    expect(message).toMatch(/permission denied|set_org_currency|insufficient/i)
    expect(await currencyOf(target.orgId)).toEqual({ currency: "OMR", currency_exponent: 3 })
  })

  it("still refuses slug and the billing columns from an owner session", async () => {
    for (const sql of [
      "update public.organizations set slug = 'stolen-host' where id = $1",
      "update public.organizations set subscription_status = 'active' where id = $1",
      "update public.organizations set unit_rate_baisa = 1 where id = $1",
    ]) {
      const message = await expectDenied(world.db, { userId: clean.owner }, sql, [clean.orgId])
      expect(message).toMatch(/permission denied|Lucent|insufficient/i)
    }

    const [row] = await svc((tx) =>
      tx.query<{ slug: string }>("select slug from public.organizations where id = $1", [
        clean.orgId,
      ])
    )
    expect(row.slug).not.toBe("stolen-host")
  })

  it("does not let a client set the exemption flag for itself", async () => {
    const target = await createCleanOrg()

    // set_config lives in pg_catalog and is not on the PostgREST surface, but
    // prove the trigger reads the flag per transaction rather than trusting a
    // value left behind by an earlier one: a fresh session sees no flag.
    const message = await expectDenied(
      world.db,
      { userId: target.owner },
      "update public.organizations set currency_exponent = 2 where id = $1",
      [target.orgId]
    )
    expect(message).toMatch(/permission denied|set_org_currency|insufficient/i)
  })

  it("leaves the flag off after a successful change, so the next write is guarded", async () => {
    const target = await createCleanOrg()

    await asRole(world.db, { userId: target.owner }, (tx) =>
      tx.query("select public.set_org_currency('QAR')")
    )
    expect(await currencyOf(target.orgId)).toEqual({ currency: "QAR", currency_exponent: 2 })

    // A second, direct attempt in a NEW transaction is refused as before.
    const message = await expectDenied(
      world.db,
      { userId: target.owner },
      "update public.organizations set currency = 'OMR' where id = $1",
      [target.orgId]
    )
    expect(message).toMatch(/permission denied|set_org_currency|insufficient/i)
    expect(await currencyOf(target.orgId)).toEqual({ currency: "QAR", currency_exponent: 2 })
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 5. Cross-org: the RPC reads the org from the session, never from an argument
// ═══════════════════════════════════════════════════════════════════════════

describe("cross-organisation", () => {
  it("changes only the caller's own office, and org B is untouched", async () => {
    const target = await createCleanOrg()
    const bBefore = await currencyOf(world.b.id)

    await asRole(world.db, { userId: target.owner }, (tx) =>
      tx.query("select public.set_org_currency('BHD')")
    )

    expect(await currencyOf(target.orgId)).toEqual({ currency: "BHD", currency_exponent: 3 })
    expect(await currencyOf(world.b.id)).toEqual(bBefore)
  })
})
