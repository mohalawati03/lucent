import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * Spec §8.4 and §14 rule 5: a receipt number is issued once, by the office, and
 * printed on paper the tenant keeps. The regressions guarded here are the two
 * ways that promise was breakable.
 *
 * `create function` grants EXECUTE to PUBLIC, so next_receipt_number,
 * next_contract_number and next_subscription_invoice_number were callable by an
 * unauthenticated request: it could name any organisation, be told that office's
 * receipt prefix, burn a number out of its sequence and create an org_settings
 * row for an office that had none.
 *
 * And the assign triggers only filled a null, so whoever supplied a number chose
 * it: forge one that was never issued, or squat the next legitimate one so the
 * office's own next insert dies on the unique index.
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
const foreignStaff = () => ({ userId: world.b.staff.authId, email: world.b.staff.email })

const REVOKED = [
  ["next_receipt_number", "public.next_receipt_number(uuid)"],
  ["next_contract_number", "public.next_contract_number(uuid)"],
  ["next_subscription_invoice_number", "public.next_subscription_invoice_number()"],
] as const

/**
 * Hand the execute right back to every client role, run the body, then close it
 * again. The guard inside each counter is the second lock, and a second lock is
 * only proven with the first one open.
 */
const withExecuteGranted = async (run: () => Promise<void>) => {
  for (const [, signature] of REVOKED) {
    await world.db.exec(`grant execute on function ${signature} to public, anon, authenticated`)
  }
  try {
    await run()
  } finally {
    for (const [, signature] of REVOKED) {
      await world.db.exec(`revoke all on function ${signature} from public, anon, authenticated`)
    }
  }
}

describe("the numbering functions", () => {
  it("are not executable by anon", async () => {
    for (const [name] of REVOKED) {
      const args = name === "next_subscription_invoice_number" ? "" : "$1"
      const params = args === "" ? [] : [world.a.id]
      const message = await expectDenied(
        world.db,
        { role: "anon" },
        `select public.${name}(${args})`,
        params
      )
      expect(message, `anon could call ${name}`).toMatch(/permission denied for function/i)
    }
  })

  it("are not executable by a signed-in member of any organisation", async () => {
    for (const [name] of REVOKED) {
      const args = name === "next_subscription_invoice_number" ? "" : "$1"
      const params = args === "" ? [] : [world.a.id]

      for (const actor of [staff(), manager(), foreignStaff()]) {
        const message = await expectDenied(
          world.db,
          actor,
          `select public.${name}(${args})`,
          params
        )
        expect(message, `${name} was callable from a browser token`).toMatch(
          /permission denied for function/i
        )
      }
    }
  })

  it("keep the counter and the trigger plumbing closed too", async () => {
    for (const name of [
      "public.touch_updated_at()",
      "public.install_updated_at_triggers()",
      "public.assign_receipt_number()",
      "public.assign_contract_number()",
      "public.assign_subscription_invoice_number()",
      "public.freeze_receipt_number()",
      "public.freeze_contract_number()",
    ]) {
      const message = await expectDenied(world.db, { role: "anon" }, `select ${name}`)
      expect(message, `anon could call ${name}`).toMatch(/permission denied for function/i)
    }
  })

  it("refuse another organisation even when the grant is handed back", async () => {
    await withExecuteGranted(async () => {
      const message = await expectDenied(
        world.db,
        foreignStaff(),
        "select public.next_receipt_number($1)",
        [world.a.id]
      )
      expect(message).toMatch(/is not the caller's organisation/i)

      const contracts = await expectDenied(
        world.db,
        foreignStaff(),
        "select public.next_contract_number($1)",
        [world.a.id]
      )
      expect(contracts).toMatch(/is not the caller's organisation/i)

      const anonymous = await expectDenied(
        world.db,
        { role: "anon" },
        "select public.next_receipt_number($1)",
        [world.a.id]
      )
      expect(anonymous).toMatch(/is not the caller's organisation/i)
    })
  })

  it("cannot conjure an org_settings row for an organisation that has none", async () => {
    const [before] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ count: string }>("select count(*)::text as count from public.org_settings")
    )

    await withExecuteGranted(async () => {
      const message = await expectDenied(
        world.db,
        { role: "anon" },
        "select public.next_receipt_number(gen_random_uuid())"
      )
      expect(message).toMatch(/is not the caller's organisation/i)
    })

    const [after] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ count: string }>("select count(*)::text as count from public.org_settings")
    )
    expect(after.count).toBe(before.count)
  })

  it("still number a receipt and a contract through the insert trigger", async () => {
    const [payment] = await asRole(world.db, staff(), (tx) =>
      tx.query<{ receipt_number: string }>(
        `insert into public.payments (org_id, contract_id, amount_baisa, method)
         values ($1, $2, 125000, 'cash') returning receipt_number`,
        [world.a.id, world.a.contractId]
      )
    )
    expect(payment.receipt_number).toMatch(/^ORGA-REC-\d{4}$/)

    const [contract] = await asRole(world.db, manager(), (tx) =>
      tx.query<{ contract_number: string }>(
        `insert into public.contracts
           (org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
            payment_frequency, deposit_baisa, status)
         values ($1, $2, $3, current_date + 400, current_date + 700, 300000,
                 'monthly', 300000, 'draft')
         returning contract_number`,
        [world.a.id, world.soleUnitId, world.a.tenant.entityId]
      )
    )
    expect(contract.contract_number).toMatch(/^ORGA-CON-\d{4}$/)
  })
})

describe("an issued receipt number", () => {
  it("cannot be supplied on insert", async () => {
    const message = await expectDenied(
      world.db,
      staff(),
      `insert into public.payments (org_id, contract_id, amount_baisa, method, receipt_number)
       values ($1, $2, 1000, 'cash', 'ORGA-REC-9999')`,
      [world.a.id, world.a.contractId]
    )
    expect(message).toMatch(/permission denied/i)
  })

  it("cannot be squatted, because the trigger overwrites whatever arrived", async () => {
    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ receipt_number: string }>(
        `insert into public.payments
           (org_id, contract_id, amount_baisa, method, receipt_number)
         values ($1, $2, 1000, 'cash', 'ORGA-REC-9999') returning receipt_number`,
        [world.a.id, world.a.contractId]
      )
    )
    expect(row.receipt_number).not.toBe("ORGA-REC-9999")
    expect(row.receipt_number).toMatch(/^ORGA-REC-\d{4}$/)

    // The squat used to poison the sequence: the office's next insert collided
    // with the forged row on the unique index.
    const [next] = await asRole(world.db, staff(), (tx) =>
      tx.query<{ receipt_number: string }>(
        `insert into public.payments (org_id, contract_id, amount_baisa, method)
         values ($1, $2, 2000, 'cash') returning receipt_number`,
        [world.a.id, world.a.contractId]
      )
    )
    expect(next.receipt_number).toMatch(/^ORGA-REC-\d{4}$/)
  })

  it("cannot be rewritten afterwards by anybody, service_role included", async () => {
    const client = await expectDenied(
      world.db,
      manager(),
      "update public.payments set receipt_number = 'ORGA-REC-9999' where id = $1",
      [world.a.paymentId]
    )
    expect(client).toMatch(/permission denied/i)

    const server = await expectDenied(
      world.db,
      { role: "service_role" },
      "update public.payments set receipt_number = 'ORGA-REC-9999' where id = $1",
      [world.a.paymentId]
    )
    expect(server).toMatch(/immutable once issued/i)

    const blanked = await expectDenied(
      world.db,
      { role: "service_role" },
      "update public.payments set receipt_number = null where id = $1",
      [world.a.paymentId]
    )
    expect(blanked).toMatch(/immutable once issued/i)
  })
})

describe("an issued contract number", () => {
  it("cannot be supplied on insert", async () => {
    const message = await expectDenied(
      world.db,
      manager(),
      `insert into public.contracts
         (org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
          payment_frequency, deposit_baisa, status, contract_number)
       values ($1, $2, $3, current_date + 800, current_date + 900, 1000,
               'monthly', 1000, 'draft', 'ORGA-CON-9999')`,
      [world.a.id, world.soleUnitId, world.a.tenant.entityId]
    )
    expect(message).toMatch(/permission denied/i)
  })

  it("cannot be squatted, because the trigger overwrites whatever arrived", async () => {
    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ contract_number: string }>(
        `insert into public.contracts
           (org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
            payment_frequency, deposit_baisa, status, contract_number)
         values ($1, $2, $3, current_date + 900, current_date + 1000, 1000,
                 'monthly', 1000, 'draft', 'ORGA-CON-9999')
         returning contract_number`,
        [world.a.id, world.soleUnitId, world.a.tenant.entityId]
      )
    )
    expect(row.contract_number).not.toBe("ORGA-CON-9999")
    expect(row.contract_number).toMatch(/^ORGA-CON-\d{4}$/)
  })

  it("cannot be rewritten afterwards by anybody, service_role included", async () => {
    const client = await expectDenied(
      world.db,
      manager(),
      "update public.contracts set contract_number = 'ORGA-CON-9999' where id = $1",
      [world.a.contractId]
    )
    expect(client).toMatch(/permission denied/i)

    const server = await expectDenied(
      world.db,
      { role: "service_role" },
      "update public.contracts set contract_number = 'ORGA-CON-9999' where id = $1",
      [world.a.contractId]
    )
    expect(server).toMatch(/immutable once issued/i)
  })
})
