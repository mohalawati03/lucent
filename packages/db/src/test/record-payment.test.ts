import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * Step 5's client-callable RPC public.record_payment (migration 0014): the money
 * core of §8.5. It records a payment the office received and applies it to the
 * rent charge(s) it settles, in one transaction under the caller's own session,
 * so the receipt-number trigger, the received_by attribution trigger, the
 * payments audit trigger and the trigger-maintained contract balance all fire as
 * they would for a hand-written statement.
 *
 * It is SECURITY DEFINER on purpose: after 0011 a staff member may UPDATE a rent
 * charge but not SELECT one, and applying a payment across charges (oldest-first)
 * and deciding overpayment both need to READ the charges. The function therefore
 * reads them as its owner and RESTATES the guards RLS would have enforced —
 * org scope, can_write_product('property','staff') (which is also the read-only
 * write lock), and cross-org parentage.
 *
 * This file carries the HAND-WRITTEN foreign-scope probe that
 * catalogue-invariants.test.ts requires for record_payment (its arguments are a
 * uuid plus bigint/text/timestamptz, so the generic all-uuid probe there cannot
 * construct a call). The staff-of-another-office case below is that probe:
 * PROBED_BY_HAND names this file, and the invariant fails if the probe stops
 * mentioning record_payment.
 *
 * Allocation policy proved here: oldest-first across the contract's outstanding
 * charges, the named charge first when one is given. Overpayment policy: reject
 * the whole payment, so no baisa is invented or lost.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const staffA = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const managerA = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })

const service = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  asRole(world.db, { role: "service_role" }, (tx) => tx.query<R>(sql, params))

const isoDate = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10)

type ChargeSpec = { amount: number; paid?: number; status?: string; dueOffset: number }

/**
 * A dedicated contract in org A on its existing unit and tenant, with a set of
 * charges of known amounts and due dates. Built through the service role so the
 * scenario is deterministic and isolated from the shared fixture rows other
 * suites read. The rent-charge inserts fire sync_contract_balance(), so the
 * contract's balance_baisa starts at the sum of the outstanding it was handed.
 */
const makeContract = async (charges: ChargeSpec[]) => {
  const contractId = randomUUID()
  const rent = charges.reduce((sum, c) => sum + c.amount, 0) || 500_000
  await service(
    `insert into public.contracts
       (id, org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
        payment_frequency, deposit_baisa, status)
     values ($1, $2, $3, $4, $5, $6, $7, 'monthly', 0, 'active')`,
    [contractId, world.a.id, world.a.unitId, world.a.tenant.entityId, isoDate(-200), isoDate(200), rent]
  )

  const chargeIds: string[] = []
  for (const c of charges) {
    const id = randomUUID()
    chargeIds.push(id)
    await service(
      `insert into public.rent_charges
         (id, org_id, contract_id, due_date, period_start, period_end,
          amount_baisa, amount_paid_baisa, status)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id,
        world.a.id,
        contractId,
        isoDate(c.dueOffset),
        isoDate(c.dueOffset - 30),
        isoDate(c.dueOffset),
        c.amount,
        c.paid ?? 0,
        c.status ?? "due",
      ]
    )
  }
  return { contractId, chargeIds }
}

type ChargeRow = { amount_baisa: string; amount_paid_baisa: string; status: string }

const chargeById = (id: string) =>
  service<ChargeRow>(
    "select amount_baisa, amount_paid_baisa, status from public.rent_charges where id = $1",
    [id]
  ).then((rows) => rows[0])

const contractBalance = (id: string) =>
  service<{ balance_baisa: string }>(
    "select balance_baisa from public.contracts where id = $1",
    [id]
  ).then((rows) => n(rows[0].balance_baisa))

const recordAsStaff = (params: {
  contract: string
  amount: number
  method: string
  charge?: string | null
  reference?: string | null
  cheque?: string | null
}) =>
  asRole(world.db, staffA(), (tx) =>
    tx.query<{ payment_id: string; receipt_number: string }>(
      `select payment_id, receipt_number
         from public.record_payment($1, $2, $3, $4, $5, $6)`,
      [
        params.contract,
        params.amount,
        params.method,
        params.charge ?? null,
        params.reference ?? null,
        params.cheque ?? null,
      ]
    )
  )

type AllocationRow = { rent_charge_id: string; amount_baisa: string; deleted_at: string | null }

const allocationsFor = (paymentId: string) =>
  service<AllocationRow>(
    `select rent_charge_id, amount_baisa, deleted_at
       from public.payment_allocations
      where payment_id = $1
      order by created_at, amount_baisa desc`,
    [paymentId]
  )

const paymentDeletedAt = (id: string) =>
  service<{ deleted_at: string | null; deleted_by: string | null }>(
    "select deleted_at, deleted_by from public.payments where id = $1",
    [id]
  ).then((rows) => rows[0])

// ─────────────────────────────────────────────────────────────────────────────

describe("a full payment", () => {
  it("marks the charge paid and drops the contract balance by exactly the amount", async () => {
    const { contractId, chargeIds } = await makeContract([{ amount: 500_000, dueOffset: -10 }])
    expect(await contractBalance(contractId)).toBe(500_000)

    const [{ payment_id, receipt_number }] = await recordAsStaff({
      contract: contractId,
      amount: 500_000,
      method: "cash",
      charge: chargeIds[0],
    })

    expect(payment_id).toBeTruthy()
    // The receipt number is trigger-assigned from org A's prefix, never supplied.
    expect(receipt_number).toMatch(/^ORGA-REC-\d{4}$/)

    const charge = await chargeById(chargeIds[0])
    expect(n(charge.amount_paid_baisa)).toBe(500_000)
    expect(charge.status).toBe("paid")

    // The balance follows the ledger via sync_contract_balance(), not this RPC.
    expect(await contractBalance(contractId)).toBe(0)

    // The payment row: staff-recorded, attributed to the session by trigger, and
    // pointing at the charge it settled.
    const [payment] = await service<{
      amount_baisa: string
      method: string
      rent_charge_id: string
      received_by: string
    }>(
      "select amount_baisa, method, rent_charge_id, received_by from public.payments where id = $1",
      [payment_id]
    )
    expect(n(payment.amount_baisa)).toBe(500_000)
    expect(payment.method).toBe("cash")
    expect(payment.rent_charge_id).toBe(chargeIds[0])
    expect(payment.received_by).toBe(world.a.staff.authId)
  })
})

describe("a partial payment", () => {
  it("sets the charge partially_paid and the arithmetic reconciles", async () => {
    const { contractId, chargeIds } = await makeContract([{ amount: 500_000, dueOffset: -10 }])

    await recordAsStaff({
      contract: contractId,
      amount: 200_000,
      method: "bank_transfer",
      charge: chargeIds[0],
      reference: "FT-2026-0001",
    })

    const charge = await chargeById(chargeIds[0])
    expect(n(charge.amount_paid_baisa)).toBe(200_000)
    expect(charge.status).toBe("partially_paid")
    // outstanding = amount - paid, and the balance is that outstanding.
    expect(n(charge.amount_baisa) - n(charge.amount_paid_baisa)).toBe(300_000)
    expect(await contractBalance(contractId)).toBe(300_000)
  })
})

describe("a payment spanning two charges", () => {
  it("allocates oldest-first and loses no baisa", async () => {
    // Two charges of 300,000; the older is due -30, the newer due -10.
    const { contractId, chargeIds } = await makeContract([
      { amount: 300_000, dueOffset: -30 },
      { amount: 300_000, dueOffset: -10 },
    ])
    const [older, newer] = chargeIds
    expect(await contractBalance(contractId)).toBe(600_000)

    // 400,000 with no named charge: fills the oldest, spills onto the next.
    const [{ payment_id }] = await recordAsStaff({
      contract: contractId,
      amount: 400_000,
      method: "cash",
    })

    const oldCharge = await chargeById(older)
    const newCharge = await chargeById(newer)
    expect(n(oldCharge.amount_paid_baisa)).toBe(300_000)
    expect(oldCharge.status).toBe("paid")
    expect(n(newCharge.amount_paid_baisa)).toBe(100_000)
    expect(newCharge.status).toBe("partially_paid")

    // Every baisa of the payment landed on a charge: nothing invented, nothing
    // dropped.
    expect(n(oldCharge.amount_paid_baisa) + n(newCharge.amount_paid_baisa)).toBe(400_000)
    expect(await contractBalance(contractId)).toBe(200_000)

    // The payment row records the first (oldest) charge it touched.
    const [payment] = await service<{ rent_charge_id: string }>(
      "select rent_charge_id from public.payments where id = $1",
      [payment_id]
    )
    expect(payment.rent_charge_id).toBe(older)

    // The split is recorded exactly, one allocation per charge, summing to the
    // payment — this is what a later reversal un-applies to the baisa.
    const allocations = await allocationsFor(payment_id)
    expect(allocations).toHaveLength(2)
    const byCharge = new Map(allocations.map((a) => [a.rent_charge_id, n(a.amount_baisa)]))
    expect(byCharge.get(older)).toBe(300_000)
    expect(byCharge.get(newer)).toBe(100_000)
    expect([...byCharge.values()].reduce((s, v) => s + v, 0)).toBe(400_000)
  })
})

describe("two payments landing on the same charge", () => {
  it("do not lose an update: the increments compound", async () => {
    // PGlite is a single connection, so true simultaneity cannot be staged here.
    // What is proved instead is the property that makes concurrency safe in
    // Postgres: record_payment applies a RELATIVE increment under a FOR UPDATE
    // row lock, so two applications sum rather than one overwriting the other.
    // Were the function to read-then-write an absolute value, the second of two
    // 150,000 payments would land 150,000, not 300,000.
    const { contractId, chargeIds } = await makeContract([{ amount: 500_000, dueOffset: -10 }])

    await recordAsStaff({ contract: contractId, amount: 150_000, method: "cash", charge: chargeIds[0] })
    await recordAsStaff({ contract: contractId, amount: 150_000, method: "cash", charge: chargeIds[0] })

    const charge = await chargeById(chargeIds[0])
    expect(n(charge.amount_paid_baisa)).toBe(300_000)
    expect(charge.status).toBe("partially_paid")
    expect(await contractBalance(contractId)).toBe(200_000)
  })
})

describe("a staff member who cannot even read the charge", () => {
  it("still records the payment and applies it to the charge", async () => {
    const { contractId, chargeIds } = await makeContract([{ amount: 400_000, dueOffset: -10 }])

    // The premise: after 0011 staff hold no SELECT on rent_charges, so the charge
    // is invisible to them even though it is their own office's.
    const visible = await asRole(world.db, staffA(), (tx) =>
      tx.query("select id from public.rent_charges where id = $1", [chargeIds[0]])
    )
    expect(visible, "staff can suddenly read rent_charges: the premise is gone").toHaveLength(0)

    // And yet the record-and-apply succeeds, because the RPC reads the charge as
    // its definer owner and writes under the caller's identity.
    const [{ receipt_number }] = await recordAsStaff({
      contract: contractId,
      amount: 400_000,
      method: "card",
      charge: chargeIds[0],
      reference: "AUTH-77012",
    })
    expect(receipt_number).toMatch(/^ORGA-REC-\d{4}$/)

    const charge = await chargeById(chargeIds[0])
    expect(n(charge.amount_paid_baisa)).toBe(400_000)
    expect(charge.status).toBe("paid")
  })
})

describe("the receipt number", () => {
  it("is trigger-assigned, consecutive across payments, and immutable once issued", async () => {
    const { contractId, chargeIds } = await makeContract([
      { amount: 100_000, dueOffset: -20 },
      { amount: 100_000, dueOffset: -10 },
    ])

    const [{ payment_id: firstId, receipt_number: first }] = await recordAsStaff({
      contract: contractId,
      amount: 100_000,
      method: "cash",
      charge: chargeIds[0],
    })
    const [{ receipt_number: second }] = await recordAsStaff({
      contract: contractId,
      amount: 100_000,
      method: "cash",
      charge: chargeIds[1],
    })

    // Distinct, sequential, never reused (§14 rule 10).
    expect(first).not.toBe(second)
    const firstN = Number(first.replace(/\D/g, ""))
    const secondN = Number(second.replace(/\D/g, ""))
    expect(secondN).toBe(firstN + 1)

    // Immutable: even the service role cannot renumber an issued receipt, because
    // freeze_receipt_number() binds every role.
    const message = await expectDenied(
      world.db,
      { role: "service_role" },
      "update public.payments set receipt_number = 'ORGA-REC-9999' where id = $1",
      [firstId]
    )
    expect(message).toMatch(/immutable/i)
  })
})

describe("an overpayment", () => {
  it("is refused whole, leaving the charge and the balance untouched", async () => {
    const { contractId, chargeIds } = await makeContract([{ amount: 500_000, dueOffset: -10 }])

    const message = await expectDenied(
      world.db,
      staffA(),
      "select public.record_payment($1, $2, $3, $4)",
      [contractId, 600_000, "cash", chargeIds[0]]
    )
    expect(message).toMatch(/exceeds the outstanding balance/i)

    // Nothing partial survived the rollback: the charge is as it was and no
    // payment row was written.
    const charge = await chargeById(chargeIds[0])
    expect(n(charge.amount_paid_baisa)).toBe(0)
    expect(charge.status).toBe("due")
    expect(await contractBalance(contractId)).toBe(500_000)

    const [{ count }] = await service<{ count: string }>(
      "select count(*)::text as count from public.payments where contract_id = $1",
      [contractId]
    )
    expect(n(count)).toBe(0)
  })
})

describe("a read-only organisation", () => {
  it("cannot record a payment, because the write lock is restated inside the definer RPC", async () => {
    // The read-only org's own staff, its own contract and its own charge: the
    // only thing wrong is the subscription state (§11). can_write_product returns
    // false, which an INVOKER function would get from RLS and this DEFINER one
    // checks by hand.
    const message = await expectDenied(
      world.db,
      { userId: world.readOnly.staff.authId, email: world.readOnly.staff.email },
      "select public.record_payment($1, $2, $3, $4)",
      [world.readOnly.contractId, 100_000, "cash", world.readOnly.rentChargeId]
    )
    expect(message).toMatch(/not permitted/i)
  })
})

describe("a staff member of another office", () => {
  it("is refused when handing record_payment a foreign contract, leaving org B untouched", async () => {
    // The foreign-scope probe catalogue-invariants.test.ts names. Staff A hands
    // record_payment org B's contract and its own charge. The contract resolves
    // against app.current_org_id() = org A, so org B's contract is no row and the
    // whole transaction raises before anything is written.
    const before = await chargeById(world.b.rentChargeId)
    const countPayments = () =>
      service<{ count: string }>(
        "select count(*)::text as count from public.payments where contract_id = $1",
        [world.b.contractId]
      ).then((rows) => n(rows[0].count))
    const paymentsBefore = await countPayments()

    const message = await expectDenied(
      world.db,
      staffA(),
      "select public.record_payment($1, $2, $3, $4)",
      [world.b.contractId, 100_000, "cash", world.b.rentChargeId]
    )
    expect(message).toMatch(/not available to this caller/i)

    // Org B's charge is exactly as it was, and no payment was written into org B.
    const after = await chargeById(world.b.rentChargeId)
    expect(after.amount_paid_baisa).toBe(before.amount_paid_baisa)
    expect(after.status).toBe(before.status)

    // No NEW payment row landed in org B: its one seeded payment is all there is.
    expect(await countPayments()).toBe(paymentsBefore)
  })

  it("cannot smuggle a foreign charge or cheque onto its own contract", async () => {
    // Org A's contract, but org B's charge named as the one to settle: the charge
    // must belong to the same contract in the same org, so this is refused rather
    // than reaching across the boundary to touch org B's ledger.
    const { contractId } = await makeContract([{ amount: 300_000, dueOffset: -10 }])

    const chargeMsg = await expectDenied(
      world.db,
      staffA(),
      "select public.record_payment($1, $2, $3, $4)",
      [contractId, 100_000, "cash", world.b.rentChargeId]
    )
    expect(chargeMsg).toMatch(/not available to receive a payment/i)

    const chequeMsg = await expectDenied(
      world.db,
      staffA(),
      "select public.record_payment($1, $2, $3, $4, $5, $6)",
      [contractId, 100_000, "cheque", null, null, world.b.chequeId]
    )
    expect(chequeMsg).toMatch(/not available to this caller/i)
  })
})

describe("a manager", () => {
  it("may also record a payment (the role floor is staff-or-above)", async () => {
    const { contractId, chargeIds } = await makeContract([{ amount: 250_000, dueOffset: -10 }])
    const [{ receipt_number }] = await asRole(world.db, managerA(), (tx) =>
      tx.query<{ payment_id: string; receipt_number: string }>(
        "select payment_id, receipt_number from public.record_payment($1, $2, $3, $4)",
        [contractId, 250_000, "online", chargeIds[0]]
      )
    )
    expect(receipt_number).toMatch(/^ORGA-REC-\d{4}$/)
    const charge = await chargeById(chargeIds[0])
    expect(charge.status).toBe("paid")
  })
})

const reverseAsManager = (paymentId: string) =>
  asRole(world.db, managerA(), (tx) =>
    tx.query("select public.reverse_payment($1)", [paymentId])
  )

const restoreAsManager = (paymentId: string) =>
  asRole(world.db, managerA(), (tx) =>
    tx.query("select public.restore_payment($1)", [paymentId])
  )

describe("reversing a recorded payment", () => {
  it("un-applies the split exactly, soft-deletes the row, and restores the balance", async () => {
    // A payment that spans two charges, so the reversal has a real split to undo.
    const { contractId, chargeIds } = await makeContract([
      { amount: 300_000, dueOffset: -30 },
      { amount: 300_000, dueOffset: -10 },
    ])
    const [older, newer] = chargeIds
    const [{ payment_id }] = await recordAsStaff({
      contract: contractId,
      amount: 400_000,
      method: "cash",
    })
    expect(await contractBalance(contractId)).toBe(200_000)

    await reverseAsManager(payment_id)

    // Each charge is back exactly where it started; the balance is whole again.
    const oldCharge = await chargeById(older)
    const newCharge = await chargeById(newer)
    expect(n(oldCharge.amount_paid_baisa)).toBe(0)
    expect(oldCharge.status).toBe("overdue") // due -30, empty again → date-driven base
    expect(n(newCharge.amount_paid_baisa)).toBe(0)
    expect(newCharge.status).toBe("overdue")
    expect(await contractBalance(contractId)).toBe(600_000)

    // The payment is soft-deleted (never removed: financial history, §7), its
    // deleted_by stamped from the session, and its allocations soft-deleted too.
    const payment = await paymentDeletedAt(payment_id)
    expect(payment.deleted_at).not.toBeNull()
    expect(payment.deleted_by).toBe(world.a.manager.authId)
    const allocations = await allocationsFor(payment_id)
    expect(allocations.every((a) => a.deleted_at !== null)).toBe(true)
  })

  it("is refused to staff: changing a recorded payment is a manager's job", async () => {
    const { contractId, chargeIds } = await makeContract([{ amount: 200_000, dueOffset: -10 }])
    const [{ payment_id }] = await recordAsStaff({
      contract: contractId,
      amount: 200_000,
      method: "cash",
      charge: chargeIds[0],
    })

    const message = await expectDenied(
      world.db,
      staffA(),
      "select public.reverse_payment($1)",
      [payment_id]
    )
    expect(message).toMatch(/not permitted/i)

    // Nothing moved: the payment is still live and the charge still paid.
    expect((await paymentDeletedAt(payment_id)).deleted_at).toBeNull()
    expect((await chargeById(chargeIds[0])).status).toBe("paid")
  })
})

describe("restoring a reversed payment", () => {
  it("re-applies the exact split and un-deletes the row (§8.16 undo)", async () => {
    const { contractId, chargeIds } = await makeContract([{ amount: 500_000, dueOffset: -10 }])
    const [{ payment_id }] = await recordAsStaff({
      contract: contractId,
      amount: 300_000,
      method: "cash",
      charge: chargeIds[0],
    })
    await reverseAsManager(payment_id)
    expect(n((await chargeById(chargeIds[0])).amount_paid_baisa)).toBe(0)

    await restoreAsManager(payment_id)

    const charge = await chargeById(chargeIds[0])
    expect(n(charge.amount_paid_baisa)).toBe(300_000)
    expect(charge.status).toBe("partially_paid")
    expect(await contractBalance(contractId)).toBe(200_000)

    const payment = await paymentDeletedAt(payment_id)
    expect(payment.deleted_at).toBeNull()
    expect(payment.deleted_by).toBeNull() // cleared when deleted_at goes null
    const allocations = await allocationsFor(payment_id)
    expect(allocations.every((a) => a.deleted_at === null)).toBe(true)
  })

  it("refuses when a charge it settled has since been paid by another payment", async () => {
    const { contractId, chargeIds } = await makeContract([{ amount: 400_000, dueOffset: -10 }])
    // Pay half, then void it.
    const [{ payment_id: first }] = await recordAsStaff({
      contract: contractId,
      amount: 200_000,
      method: "cash",
      charge: chargeIds[0],
    })
    await reverseAsManager(first)
    // While it is voided, the charge is settled in full by another payment.
    await recordAsStaff({
      contract: contractId,
      amount: 400_000,
      method: "bank_transfer",
      charge: chargeIds[0],
      reference: "FT-9",
    })
    expect((await chargeById(chargeIds[0])).status).toBe("paid")

    // Restoring the first would push the charge to 600,000 of a 400,000 charge:
    // refused, rather than overpaying or silently dropping the restore.
    const message = await expectDenied(
      world.db,
      managerA(),
      "select public.restore_payment($1)",
      [first]
    )
    expect(message).toMatch(/has since been paid/i)

    // The charge is untouched by the failed restore, and the payment stays voided.
    expect(n((await chargeById(chargeIds[0])).amount_paid_baisa)).toBe(400_000)
    expect((await paymentDeletedAt(first)).deleted_at).not.toBeNull()
  })
})
