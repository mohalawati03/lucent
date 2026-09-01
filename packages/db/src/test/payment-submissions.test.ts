import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * Step 8 (§8.5, §10): the tenant bank-transfer submission, the configurable payee
 * and the office confirmation queue (migration 0020).
 *
 * The founder rule (§8.5.1) is that Lucent never moves money. A tenant is shown a
 * CONFIGURABLE PAYEE and uploads a receipt; the row they create is a PENDING
 * submission that is NOT applied to the ledger until an office CONFIRMS it, at
 * which point confirmation reuses the step-5 money core (public.record_payment) in
 * one transaction. This suite proves:
 *
 *   - a tenant may submit only their OWN charge, and the submission is inert:
 *     nothing lands on the contract balance while it is pending;
 *   - a foreign tenant and a foreign org cannot submit or confirm;
 *   - confirm applies the money EXACTLY once and issues a numbered receipt;
 *   - reject records a reason and moves no money;
 *   - the payee resolves per building (org default, or the owner's own account for
 *     a self-managed building) and never leaks the owner's bank details by RLS.
 *
 * This file also carries the HAND-WRITTEN foreign-scope probe that
 * catalogue-invariants.test.ts requires for reject_payment_submission (its second
 * argument is text, so the generic all-uuid probe cannot construct a call).
 * PROBED_BY_HAND names this file; the "a staff member of another office" block is
 * that probe, and the invariant fails if it stops mentioning
 * reject_payment_submission.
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
const tenantA = () => ({ userId: world.a.tenant.authId, email: world.a.tenant.email })

const service = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  asRole(world.db, { role: "service_role" }, (tx) => tx.query<R>(sql, params))

const isoDate = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10)

/** A fresh contract in org A with one due charge, built through the service role. */
const makeContract = async (amount: number) => {
  const contractId = randomUUID()
  const chargeId = randomUUID()
  await service(
    `insert into public.contracts
       (id, org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
        payment_frequency, deposit_baisa, status)
     values ($1, $2, $3, $4, $5, $6, $7, 'monthly', 0, 'active')`,
    [contractId, world.a.id, world.a.unitId, world.a.tenant.entityId, isoDate(-200), isoDate(200), amount]
  )
  await service(
    `insert into public.rent_charges
       (id, org_id, contract_id, due_date, period_start, period_end,
        amount_baisa, amount_paid_baisa, status)
     values ($1, $2, $3, $4, $5, $6, $7, 0, 'due')`,
    [chargeId, world.a.id, contractId, isoDate(-10), isoDate(-40), isoDate(-10), amount]
  )
  return { contractId, chargeId }
}

/** A pending submission, seeded through the service role (bypasses the tenant RLS). */
const makeSubmission = async (opts: {
  org: string
  contract: string
  charge: string | null
  tenant: string
  amount: number
}) => {
  const id = randomUUID()
  await service(
    `insert into public.payment_submissions
       (id, org_id, contract_id, rent_charge_id, tenant_id, amount_baisa,
        receipt_image_key, payee_kind, status)
     values ($1, $2, $3, $4, $5, $6, $7, 'org', 'pending')`,
    [id, opts.org, opts.contract, opts.charge, opts.tenant, opts.amount, `${opts.org}/${opts.tenant}/r.jpg`]
  )
  return id
}

const contractBalance = (id: string) =>
  service<{ balance_baisa: string }>(
    "select balance_baisa from public.contracts where id = $1",
    [id]
  ).then((rows) => n(rows[0].balance_baisa))

const chargeStatus = (id: string) =>
  service<{ status: string; amount_paid_baisa: string }>(
    "select status, amount_paid_baisa from public.rent_charges where id = $1",
    [id]
  ).then((rows) => rows[0])

const submission = (id: string) =>
  service<{
    status: string
    confirmed_payment_id: string | null
    rejection_reason: string | null
    reviewed_by: string | null
  }>(
    "select status, confirmed_payment_id, rejection_reason, reviewed_by from public.payment_submissions where id = $1",
    [id]
  ).then((rows) => rows[0])

const confirm = (actor: { userId: string; email: string }, id: string) =>
  asRole(world.db, actor, (tx) =>
    tx.query<{ payment_id: string; receipt_number: string }>(
      "select payment_id, receipt_number from public.confirm_payment_submission($1)",
      [id]
    )
  )

// ─────────────────────────────────────────────────────────────────────────────

describe("a tenant submitting a transfer", () => {
  it("may create a pending submission for their own contract, and it touches no ledger", async () => {
    const balanceBefore = await contractBalance(world.a.contractId)

    const rows = await asRole(world.db, tenantA(), (tx) =>
      tx.query<{ id: string; status: string }>(
        `insert into public.payment_submissions
           (org_id, contract_id, rent_charge_id, tenant_id, amount_baisa,
            reference, receipt_image_key, payee_kind)
         values ($1, $2, $3, $4, $5, 'FT-TENANT-1', $6, 'org')
         returning id, status`,
        [
          world.a.id,
          world.a.contractId,
          world.a.rentChargeId,
          world.a.tenant.entityId,
          300_000,
          `${world.a.id}/${world.a.tenant.entityId}/${randomUUID()}.jpg`,
        ]
      )
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].status).toBe("pending")

    // Inert: the contract balance is unchanged and no payment row was written.
    expect(await contractBalance(world.a.contractId)).toBe(balanceBefore)
    const sub = await submission(rows[0].id)
    expect(sub.confirmed_payment_id).toBeNull()
    expect(sub.reviewed_by).toBeNull()
  })

  it("is refused another tenant's contract in the same org", async () => {
    const message = await expectDenied(
      world.db,
      tenantA(),
      `insert into public.payment_submissions
         (org_id, contract_id, tenant_id, amount_baisa, receipt_image_key, payee_kind)
       values ($1, $2, $3, 100000, 'k', 'org')`,
      // tenantTwo's contract, tenantTwo's id: neither is tenant A's.
      [world.a.id, world.contractTwoId, world.tenantTwo.entityId]
    )
    expect(message).toMatch(/row-level security/i)
  })

  it("cannot name their own tenant id against another tenant's contract", async () => {
    // tenant A's own tenant_id, but a contract that is not theirs: the contract
    // predicate refuses it, so no cross-tenant submission can be forged.
    const message = await expectDenied(
      world.db,
      tenantA(),
      `insert into public.payment_submissions
         (org_id, contract_id, tenant_id, amount_baisa, receipt_image_key, payee_kind)
       values ($1, $2, $3, 100000, 'k', 'org')`,
      [world.a.id, world.contractTwoId, world.a.tenant.entityId]
    )
    expect(message).toMatch(/row-level security/i)
  })

  it("is refused a contract in another organisation entirely", async () => {
    const message = await expectDenied(
      world.db,
      tenantA(),
      `insert into public.payment_submissions
         (org_id, contract_id, tenant_id, amount_baisa, receipt_image_key, payee_kind)
       values ($1, $2, $3, 100000, 'k', 'org')`,
      [world.b.id, world.b.contractId, world.b.tenant.entityId]
    )
    expect(message).toMatch(/row-level security/i)
  })

  it("cannot pre-set a confirmed status or a receipt-bearing payment id", async () => {
    // Two locks, and the first is enough: status is absent from the client INSERT
    // column grant, so a crafted insert that tries to arrive already 'confirmed' is
    // refused at the grant before the policy's pinning is even consulted. A
    // submission cannot skip the office.
    const message = await expectDenied(
      world.db,
      tenantA(),
      `insert into public.payment_submissions
         (org_id, contract_id, rent_charge_id, tenant_id, amount_baisa,
          receipt_image_key, payee_kind, status)
       values ($1, $2, $3, $4, 100000, 'k', 'org', 'confirmed')`,
      [world.a.id, world.a.contractId, world.a.rentChargeId, world.a.tenant.entityId]
    )
    expect(message).toMatch(/permission denied|row-level security|violates check constraint/i)
  })

  it("is refused entirely in a read-only organisation", async () => {
    const message = await expectDenied(
      world.db,
      { userId: world.readOnly.tenant.authId, email: world.readOnly.tenant.email },
      `insert into public.payment_submissions
         (org_id, contract_id, tenant_id, amount_baisa, receipt_image_key, payee_kind)
       values ($1, $2, $3, 100000, 'k', 'org')`,
      [world.readOnly.id, world.readOnly.contractId, world.readOnly.tenant.entityId]
    )
    expect(message).toMatch(/row-level security/i)
  })
})

describe("confirming a submission", () => {
  it("applies the money through record_payment exactly once and issues a receipt", async () => {
    const { contractId, chargeId } = await makeContract(500_000)
    const subId = await makeSubmission({
      org: world.a.id,
      contract: contractId,
      charge: chargeId,
      tenant: world.a.tenant.entityId,
      amount: 500_000,
    })

    // Not on the balance while pending.
    expect(await contractBalance(contractId)).toBe(500_000)

    const [{ payment_id, receipt_number }] = await confirm(staffA(), subId)
    expect(payment_id).toBeTruthy()
    expect(receipt_number).toMatch(/^ORGA-REC-\d{4}$/)

    // Now it is on the ledger: the charge is paid and the balance dropped by the
    // exact amount, via the step-5 path (record_payment + balance trigger).
    const charge = await chargeStatus(chargeId)
    expect(charge.status).toBe("paid")
    expect(n(charge.amount_paid_baisa)).toBe(500_000)
    expect(await contractBalance(contractId)).toBe(0)

    // The submission is resolved and points at the payment it produced.
    const sub = await submission(subId)
    expect(sub.status).toBe("confirmed")
    expect(sub.confirmed_payment_id).toBe(payment_id)
    expect(sub.reviewed_by).toBe(world.a.staff.authId)

    // The payment is a real bank_transfer payment attributed to the confirming staff.
    const [payment] = await service<{ method: string; amount_baisa: string; received_by: string }>(
      "select method, amount_baisa, received_by from public.payments where id = $1",
      [payment_id]
    )
    expect(payment.method).toBe("bank_transfer")
    expect(n(payment.amount_baisa)).toBe(500_000)
    expect(payment.received_by).toBe(world.a.staff.authId)

    // A second confirm cannot double-apply: the row is no longer pending.
    const message = await expectDenied(
      world.db,
      staffA(),
      "select public.confirm_payment_submission($1)",
      [subId]
    )
    expect(message).toMatch(/not available to confirm/i)

    // And nothing moved on the second attempt.
    expect(await contractBalance(contractId)).toBe(0)
  })

  it("rolls back and stays pending if the money no longer fits (overpayment)", async () => {
    const { contractId, chargeId } = await makeContract(200_000)
    const subId = await makeSubmission({
      org: world.a.id,
      contract: contractId,
      charge: chargeId,
      tenant: world.a.tenant.entityId,
      amount: 500_000, // more than the contract owes
    })

    const message = await expectDenied(
      world.db,
      staffA(),
      "select public.confirm_payment_submission($1)",
      [subId]
    )
    expect(message).toMatch(/exceeds the outstanding|not available/i)

    // The submission is untouched, still pending, and the charge is unpaid.
    expect((await submission(subId)).status).toBe("pending")
    expect((await chargeStatus(chargeId)).status).toBe("due")
    expect(await contractBalance(contractId)).toBe(200_000)
  })

  it("is refused to a staff member of another office (foreign scope)", async () => {
    const subId = await makeSubmission({
      org: world.a.id,
      contract: world.a.contractId,
      charge: world.a.rentChargeId,
      tenant: world.a.tenant.entityId,
      amount: 100_000,
    })
    const message = await expectDenied(
      world.db,
      { userId: world.b.staff.authId, email: world.b.staff.email },
      "select public.confirm_payment_submission($1)",
      [subId]
    )
    expect(message).toMatch(/not available to confirm/i)
    expect((await submission(subId)).status).toBe("pending")
  })

  it("is refused in a read-only organisation by the restated write lock", async () => {
    const message = await expectDenied(
      world.db,
      { userId: world.readOnly.staff.authId, email: world.readOnly.staff.email },
      "select public.confirm_payment_submission($1)",
      [world.readOnly.paymentSubmissionId]
    )
    expect(message).toMatch(/not permitted/i)
    expect((await submission(world.readOnly.paymentSubmissionId)).status).toBe("pending")
  })
})

describe("rejecting a submission", () => {
  it("records a reason and moves no money", async () => {
    const { contractId, chargeId } = await makeContract(400_000)
    const subId = await makeSubmission({
      org: world.a.id,
      contract: contractId,
      charge: chargeId,
      tenant: world.a.tenant.entityId,
      amount: 400_000,
    })

    await asRole(world.db, staffA(), (tx) =>
      tx.query("select public.reject_payment_submission($1, $2)", [subId, "receipt unreadable"])
    )

    const sub = await submission(subId)
    expect(sub.status).toBe("rejected")
    expect(sub.rejection_reason).toBe("receipt unreadable")
    expect(sub.reviewed_by).toBe(world.a.staff.authId)

    // Nothing landed on the ledger.
    expect((await chargeStatus(chargeId)).status).toBe("due")
    expect(await contractBalance(contractId)).toBe(400_000)

    // A rejected row cannot then be confirmed.
    const message = await expectDenied(
      world.db,
      staffA(),
      "select public.confirm_payment_submission($1)",
      [subId]
    )
    expect(message).toMatch(/not available to confirm/i)
  })

  it("is refused to a staff member of another office (the PROBED_BY_HAND probe for reject_payment_submission)", async () => {
    // catalogue-invariants.test.ts names this file for reject_payment_submission,
    // whose (uuid, text) signature the generic all-uuid probe cannot call. Staff B
    // aims reject_payment_submission at org A's pending submission; it resolves
    // against app.current_org_id() = org B, finds no such pending row, and raises,
    // leaving org A's submission pending.
    const subId = await makeSubmission({
      org: world.a.id,
      contract: world.a.contractId,
      charge: world.a.rentChargeId,
      tenant: world.a.tenant.entityId,
      amount: 100_000,
    })
    const message = await expectDenied(
      world.db,
      { userId: world.b.staff.authId, email: world.b.staff.email },
      "select public.reject_payment_submission($1, $2)",
      [subId, "not mine to touch"]
    )
    expect(message).toMatch(/not available to reject/i)
    expect((await submission(subId)).status).toBe("pending")
  })

  it("is refused in a read-only organisation", async () => {
    const message = await expectDenied(
      world.db,
      { userId: world.readOnly.staff.authId, email: world.readOnly.staff.email },
      "select public.reject_payment_submission($1, $2)",
      [world.readOnly.paymentSubmissionId, "closed"]
    )
    expect(message).toMatch(/not permitted/i)
  })
})

describe("the configurable payee", () => {
  it("resolves to the org's own collection account by default", async () => {
    await asRole(world.db, managerA(), (tx) =>
      tx.query("select public.set_org_collection_account($1, $2, $3, $4)", [
        "Bank Muscat",
        "Alpha Estates LLC",
        "0123456789",
        "OM810180000001234567890",
      ])
    )

    const [payee] = await asRole(world.db, tenantA(), (tx) =>
      tx.query<{
        payee_kind: string
        bank_name: string
        account_name: string
        account_number: string
        iban: string
      }>("select * from public.portal_payee_for_contract($1)", [world.a.contractId])
    )
    expect(payee.payee_kind).toBe("org")
    expect(payee.bank_name).toBe("Bank Muscat")
    expect(payee.account_name).toBe("Alpha Estates LLC")
    expect(payee.iban).toBe("OM810180000001234567890")
  })

  it("resolves to a building owner's own account when the building is set to self-managed", async () => {
    // The owner needs account details to be a usable payee.
    await service(
      "update public.owners set bank_name = 'NBO', bank_account = '9988776655', iban = 'OM990330000009988776655' where id = $1",
      [world.a.landlord.entityId]
    )
    // Point building A's payee at its own owner (a current owner of the building).
    await asRole(world.db, managerA(), (tx) =>
      tx.query("select public.set_building_payee($1, $2)", [
        world.a.buildingId,
        world.a.landlord.entityId,
      ])
    )

    const [payee] = await asRole(world.db, tenantA(), (tx) =>
      tx.query<{ payee_kind: string; payee_owner_id: string; account_number: string; iban: string }>(
        "select * from public.portal_payee_for_contract($1)",
        [world.a.contractId]
      )
    )
    expect(payee.payee_kind).toBe("owner")
    expect(payee.payee_owner_id).toBe(world.a.landlord.entityId)
    expect(payee.account_number).toBe("9988776655")
    expect(payee.iban).toBe("OM990330000009988776655")

    // Clearing the override falls back to the org default.
    await asRole(world.db, managerA(), (tx) =>
      tx.query("select public.set_building_payee($1, null)", [world.a.buildingId])
    )
    const [back] = await asRole(world.db, tenantA(), (tx) =>
      tx.query<{ payee_kind: string }>("select * from public.portal_payee_for_contract($1)", [
        world.a.contractId,
      ])
    )
    expect(back.payee_kind).toBe("org")
  })

  it("never reveals another organisation's payee to a tenant", async () => {
    const message = await expectDenied(
      world.db,
      tenantA(),
      "select * from public.portal_payee_for_contract($1)",
      [world.b.contractId]
    )
    expect(message).toMatch(/not available to this caller/i)
  })

  it("refuses a foreign building to set_building_payee, and a foreign owner to a real building", async () => {
    const foreign = await expectDenied(
      world.db,
      managerA(),
      "select public.set_building_payee($1, $2)",
      [world.b.buildingId, world.b.landlord.entityId]
    )
    expect(foreign).toMatch(/not available to this caller/i)

    const notAnOwner = await expectDenied(
      world.db,
      managerA(),
      "select public.set_building_payee($1, $2)",
      // org A's building, but an owner who holds no current share of it (the tenant id)
      [world.a.buildingId, world.a.tenant.entityId]
    )
    expect(notAnOwner).toMatch(/not a current owner/i)
  })

  it("keeps the collection-account setting to managers and above", async () => {
    const message = await expectDenied(
      world.db,
      staffA(),
      "select public.set_org_collection_account($1, $2, $3, $4)",
      ["X", "Y", "1", "OM000000000000000000001"]
    )
    expect(message).toMatch(/not permitted/i)
  })
})
