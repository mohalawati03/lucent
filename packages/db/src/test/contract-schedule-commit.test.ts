import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

import { generateSchedule } from "../../../../apps/app/src/lib/contracts/generate"

/**
 * The commit half of step 3: public.insert_contract_schedule (migration 0009)
 * writes a contract's generated cheque + rent-charge ledger in ONE transaction
 * under the caller's own session (§8.2, §8.3, §14 rules 6, 9). The contract row
 * is created first by the server action; this function hangs its schedule off it.
 * The pure generator is pinned separately in schedule-generation.test.ts; here
 * the rows it produces are driven through the real function, proving the RLS
 * ordering, the audit trail, the balance recompute, and that a failure rolls back
 * every child rather than stranding a half-written ledger.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const staff = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const foreignStaff = () => ({ userId: world.b.staff.authId, email: world.b.staff.email })
const readOnlyStaff = () => ({
  userId: world.readOnly.staff.authId,
  email: world.readOnly.staff.email,
})

type ChargePayload = {
  due_date: string
  period_start: string
  period_end: string
  amount_baisa: number
  status: string
  cheque:
    | {
        cheque_number: string
        bank_name: string | null
        account_name: string | null
        amount_baisa: number
        due_date: string
      }
    | null
}

/** Turn a generated schedule into the RPC's charges-with-inline-cheque payload,
 *  exactly as commitSchedule() in the app builds it. */
const chargesPayload = (schedule: ReturnType<typeof generateSchedule>): ChargePayload[] =>
  schedule.charges.map((charge) => {
    const cheque =
      charge.chequeIndex === null ? null : schedule.cheques[charge.chequeIndex]
    return {
      due_date: charge.dueDate,
      period_start: charge.periodStart,
      period_end: charge.periodEnd,
      amount_baisa: charge.amountBaisa,
      status: "upcoming",
      cheque: cheque
        ? {
            cheque_number: cheque.chequeNumber,
            bank_name: cheque.bankName,
            account_name: cheque.accountName,
            amount_baisa: cheque.amountBaisa,
            due_date: cheque.dueDate,
          }
        : null,
    }
  })

/** Create a contract the way the server action does (contract first, number by
 *  trigger), returning its id, so the schedule has a parent to hang off. */
const createContract = (
  actor: ReturnType<typeof staff>,
  over: { start_date?: string; end_date?: string; frequency?: string; rent?: number } = {}
) =>
  asRole(world.db, actor, (tx) =>
    tx.query<{ id: string }>(
      `insert into public.contracts
         (org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
          payment_frequency, deposit_baisa, status)
       values ($1, $2, $3, $4, $5, $6, $7, $8, 'active')
       returning id`,
      [
        world.a.id,
        world.soleUnitId,
        world.a.tenant.entityId,
        over.start_date ?? "2026-02-01",
        over.end_date ?? "2027-01-31",
        over.rent ?? 300_000,
        over.frequency ?? "quarterly",
        over.rent ?? 300_000,
      ]
    )
  )

const insertSchedule = (
  actor: ReturnType<typeof staff>,
  contractId: string,
  charges: ChargePayload[]
) =>
  asRole(world.db, actor, (tx) =>
    tx.query(`select public.insert_contract_schedule($1::uuid, $2::jsonb)`, [
      contractId,
      JSON.stringify(charges),
    ])
  )

describe("a staff member commits a contract's generated ledger", () => {
  it("writes the cheques and charges, linked, and the balance recomputes", async () => {
    const [contract] = await createContract(staff())
    const schedule = generateSchedule({
      startDate: "2026-02-01",
      endDate: "2027-01-31",
      rentBaisa: 300_000,
      frequency: "quarterly",
      cheque: {
        bankName: "Bank Muscat",
        accountName: "Yusuf Al Amri",
        firstChequeNumber: "700100",
      },
    })

    await insertSchedule(staff(), contract.id, chargesPayload(schedule))

    const [{ cheque_count, charge_count, linked_count, balance }] = await asRole(
      world.db,
      { role: "service_role" },
      (tx) =>
        tx.query<{
          cheque_count: string
          charge_count: string
          linked_count: string
          balance: string
        }>(
          `select
             (select count(*) from public.cheques where contract_id = $1)::text as cheque_count,
             (select count(*) from public.rent_charges where contract_id = $1)::text as charge_count,
             (select count(*) from public.rent_charges
               where contract_id = $1 and cheque_id is not null)::text as linked_count,
             (select balance_baisa from public.contracts where id = $1)::text as balance`,
          [contract.id]
        )
    )
    expect(n(cheque_count)).toBe(4)
    expect(n(charge_count)).toBe(4)
    expect(n(linked_count)).toBe(4)
    // balance_baisa is recomputed by trigger from the ledger, not written here:
    // a full year of unpaid quarterly rent, 300,000 x 12.
    expect(n(balance)).toBe(300_000 * 12)

    const cheques = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ cheque_number: string; status: string }>(
        `select cheque_number, status from public.cheques
           where contract_id = $1 order by due_date`,
        [contract.id]
      )
    )
    expect(cheques.map((c) => c.cheque_number)).toEqual([
      "700100",
      "700101",
      "700102",
      "700103",
    ])
    expect(cheques.every((c) => c.status === "pending")).toBe(true)

    const links = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ amount_baisa: string; cheque_amount: string }>(
        `select rc.amount_baisa, c.amount_baisa as cheque_amount
           from public.rent_charges rc
           join public.cheques c on c.id = rc.cheque_id
          where rc.contract_id = $1`,
        [contract.id]
      )
    )
    expect(links).toHaveLength(4)
    for (const link of links) expect(n(link.cheque_amount)).toBe(n(link.amount_baisa))
  })

  it("generates only rent_charges when the tenant pays by transfer (no cheques)", async () => {
    const [contract] = await createContract(staff(), { frequency: "monthly" })
    const schedule = generateSchedule({
      startDate: "2026-02-01",
      endDate: "2027-01-31",
      rentBaisa: 300_000,
      frequency: "monthly",
      cheque: null,
    })
    await insertSchedule(staff(), contract.id, chargesPayload(schedule))

    const [{ cheque_count, charge_count }] = await asRole(
      world.db,
      { role: "service_role" },
      (tx) =>
        tx.query<{ cheque_count: string; charge_count: string }>(
          `select
             (select count(*) from public.cheques where contract_id = $1)::text as cheque_count,
             (select count(*) from public.rent_charges where contract_id = $1)::text as charge_count`,
          [contract.id]
        )
    )
    expect(n(cheque_count)).toBe(0)
    expect(n(charge_count)).toBe(12)
  })

  it("records each cheque in the audit trail (§14 rule 6)", async () => {
    const [contract] = await createContract(staff(), {
      frequency: "semi_annual",
      start_date: "2026-03-01",
      end_date: "2027-02-28",
      rent: 250_000,
    })
    const schedule = generateSchedule({
      startDate: "2026-03-01",
      endDate: "2027-02-28",
      rentBaisa: 250_000,
      frequency: "semi_annual",
      cheque: { bankName: "NBO", accountName: "Yusuf Al Amri", firstChequeNumber: "800200" },
    })
    await insertSchedule(staff(), contract.id, chargesPayload(schedule))

    const audit = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ action: string; user_id: string }>(
        `select action, user_id from public.audit_log
          where entity_type = 'cheques'
            and entity_id in (select id from public.cheques where contract_id = $1)`,
        [contract.id]
      )
    )
    expect(audit).toHaveLength(2)
    expect(audit.every((a) => a.action === "cheques.created")).toBe(true)
    expect(audit.every((a) => a.user_id === world.a.staff.authId)).toBe(true)
  })
})

describe("the commit is atomic and RLS still applies", () => {
  it("rolls back every child when a cheque number collides", async () => {
    const [contract] = await createContract(staff(), {
      start_date: "2030-06-01",
      end_date: "2031-05-31",
    })
    // orga-CHQ-0001 already exists in org A, so its unique index (org_id,
    // cheque_number) trips on the second cheque and must undo the first cheque
    // and the first charge with it.
    const charges: ChargePayload[] = [
      {
        due_date: "2030-06-01",
        period_start: "2030-06-01",
        period_end: "2030-08-31",
        amount_baisa: 300_000,
        status: "upcoming",
        cheque: {
          cheque_number: "700900",
          bank_name: "Bank Muscat",
          account_name: "Yusuf Al Amri",
          amount_baisa: 300_000,
          due_date: "2030-06-01",
        },
      },
      {
        due_date: "2030-09-01",
        period_start: "2030-09-01",
        period_end: "2030-11-30",
        amount_baisa: 300_000,
        status: "upcoming",
        cheque: {
          cheque_number: "orga-CHQ-0001",
          bank_name: "Bank Muscat",
          account_name: "Yusuf Al Amri",
          amount_baisa: 300_000,
          due_date: "2030-09-01",
        },
      },
    ]

    await expectDenied(
      world.db,
      staff(),
      `select public.insert_contract_schedule($1::uuid, $2::jsonb)`,
      [contract.id, JSON.stringify(charges)]
    )

    // Nothing survived: no charge, and no orphan first cheque.
    const [{ charges: chargeCount, orphan }] = await asRole(
      world.db,
      { role: "service_role" },
      (tx) =>
        tx.query<{ charges: string; orphan: string }>(
          `select
             (select count(*) from public.rent_charges where contract_id = $1)::text as charges,
             (select count(*) from public.cheques
               where org_id = $2 and cheque_number = '700900')::text as orphan`,
          [contract.id, world.a.id]
        )
    )
    expect(n(chargeCount)).toBe(0)
    expect(n(orphan)).toBe(0)
  })

  it("refuses a caller hanging a schedule off another organisation's contract", async () => {
    const [contract] = await createContract(staff())
    // Org B's staff cannot even see org A's contract, so the org lookup finds
    // no row and the function refuses before writing anything.
    const message = await expectDenied(
      world.db,
      foreignStaff(),
      `select public.insert_contract_schedule($1::uuid, $2::jsonb)`,
      [
        contract.id,
        JSON.stringify([
          {
            due_date: "2026-02-01",
            period_start: "2026-02-01",
            period_end: "2026-04-30",
            amount_baisa: 300_000,
            status: "upcoming",
            cheque: null,
          } satisfies ChargePayload,
        ]),
      ]
    )
    expect(message).toMatch(/is not available to this caller/i)
  })

  it("refuses a read-only organisation (§11 read-only mode)", async () => {
    // The contract is visible to read-only staff (reads survive read-only), so
    // the org lookup passes; the child insert is what can_write_product denies.
    const message = await expectDenied(
      world.db,
      readOnlyStaff(),
      `select public.insert_contract_schedule($1::uuid, $2::jsonb)`,
      [
        world.readOnly.contractId,
        JSON.stringify([
          {
            due_date: "2026-02-01",
            period_start: "2026-02-01",
            period_end: "2026-04-30",
            amount_baisa: 300_000,
            status: "upcoming",
            cheque: null,
          } satisfies ChargePayload,
        ]),
      ]
    )
    expect(message).toMatch(/row-level security/i)
  })
})
