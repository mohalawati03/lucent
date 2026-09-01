import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

import {
  generateShortTermSchedule,
  type ShortTermInput,
} from "../../../../apps/app/src/lib/contracts/short-term"

/**
 * Short-term lets (phase 3, #9): hourly, daily and weekly terms beside the
 * recurring engine. The engine is a pure module (short-term.ts), reached by
 * relative path exactly as schedule-generation.test.ts reaches generate.ts,
 * and it must NOT touch the monthly/anniversary math — those suites stay
 * untouched and green beside this one.
 *
 * What is proven here:
 *   - the founder's worked examples to the baisa: 45 OMR/day x 5 days is
 *     exactly 225,000 baisa, 8 OMR/hour x 6 hours exactly 48,000, 120 OMR/week
 *     x 2 weeks exactly 240,000 — ONE upfront charge each, never floats;
 *   - the derived checkout day satisfies both DB CHECKs even for a 1-period let;
 *   - the charge commits through the same insert_contract_schedule RPC under a
 *     staff session, the balance trigger reconciles to it, and record_payment
 *     settles it like any other charge (a charge is a charge);
 *   - migration 0031's constraints refuse a mixed-up row (term_count on a
 *     monthly contract, an hourly let without times, a short let without count);
 *   - RLS is unchanged: a foreign org's staff cannot hang a short-term schedule
 *     off another office's contract.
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

const input = (over: Partial<ShortTermInput>): ShortTermInput => ({
  startDate: "2026-08-01",
  rateBaisa: 45_000,
  frequency: "daily",
  count: 5,
  ...over,
})

// ── the pure engine: exact worked examples ───────────────────────────────────

describe("the founder's worked examples, exact to the baisa", () => {
  it("45 OMR/day x 5 days is ONE charge of exactly 225,000 baisa", () => {
    const s = generateShortTermSchedule(input({}))
    expect(s.charges).toHaveLength(1)
    expect(s.periodCount).toBe(1)
    expect(s.chequeCount).toBe(0)
    expect(s.cheques).toHaveLength(0)
    expect(s.charges[0].amountBaisa).toBe(225_000)
    expect(s.totalBaisa).toBe(225_000)
    // checkout is start + 5 days
    expect(s.endDate).toBe("2026-08-06")
    expect(s.charges[0].periodStart).toBe("2026-08-01")
    expect(s.charges[0].periodEnd).toBe("2026-08-06")
    expect(s.charges[0].dueDate).toBe("2026-08-01")
  })

  it("8 OMR/hour x 6 hours is ONE charge of exactly 48,000 baisa with times", () => {
    const s = generateShortTermSchedule(
      input({ frequency: "hourly", rateBaisa: 8_000, count: 6, startTime: "10:00" })
    )
    expect(s.charges).toHaveLength(1)
    expect(s.charges[0].amountBaisa).toBe(48_000)
    expect(s.totalBaisa).toBe(48_000)
    expect(s.startTime).toBe("10:00")
    expect(s.endTime).toBe("16:00")
    // an hourly let occupies within the day; checkout day is the next day so
    // both CHECKs (end_date > start_date, period_end > period_start) hold.
    expect(s.endDate).toBe("2026-08-02")
  })

  it("120 OMR/week x 2 weeks is ONE charge of exactly 240,000 baisa, checkout +14d", () => {
    const s = generateShortTermSchedule(
      input({ frequency: "weekly", rateBaisa: 120_000, count: 2 })
    )
    expect(s.charges).toHaveLength(1)
    expect(s.charges[0].amountBaisa).toBe(240_000)
    expect(s.totalBaisa).toBe(240_000)
    expect(s.endDate).toBe("2026-08-15")
  })
})

describe("edges of the pure engine", () => {
  it("count 1: a single day still yields a strictly positive period", () => {
    const s = generateShortTermSchedule(input({ count: 1 }))
    expect(s.charges[0].amountBaisa).toBe(45_000)
    expect(s.endDate).toBe("2026-08-02")
    expect(s.charges[0].periodEnd > s.charges[0].periodStart).toBe(true)
  })

  it("an hourly run past midnight wraps the clock and stays exact", () => {
    const s = generateShortTermSchedule(
      input({ frequency: "hourly", rateBaisa: 8_000, count: 6, startTime: "22:00" })
    )
    expect(s.endTime).toBe("04:00")
    expect(s.totalBaisa).toBe(48_000)
  })

  it("large counts stay exact integers: 365 days x 45 OMR is 16,425,000 baisa", () => {
    const s = generateShortTermSchedule(input({ count: 365 }))
    expect(s.charges[0].amountBaisa).toBe(16_425_000)
    expect(Number.isSafeInteger(s.totalBaisa)).toBe(true)
    expect(s.endDate).toBe("2027-08-01")
  })

  it("refuses a zero or fractional count, a non-integer rate, and hourly without a time", () => {
    expect(() => generateShortTermSchedule(input({ count: 0 }))).toThrow(RangeError)
    expect(() => generateShortTermSchedule(input({ count: 2.5 }))).toThrow(RangeError)
    expect(() => generateShortTermSchedule(input({ rateBaisa: 45_000.5 }))).toThrow(
      RangeError
    )
    expect(() => generateShortTermSchedule(input({ rateBaisa: 0 }))).toThrow(RangeError)
    expect(() =>
      generateShortTermSchedule(input({ frequency: "hourly", startTime: null }))
    ).toThrow(RangeError)
  })
})

// ── the database: 0031 columns, the commit RPC, the money flows ──────────────

/** Insert a short-term contract the way the server action does (contract row
 *  first, number by trigger), returning its id. */
const createShortContract = (
  actor: ReturnType<typeof staff>,
  over: {
    frequency?: string
    start?: string
    end?: string
    rate?: number
    count?: number | null
    startTime?: string | null
    endTime?: string | null
  } = {}
) =>
  asRole(world.db, actor, (tx) =>
    tx.query<{ id: string }>(
      `insert into public.contracts
         (org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
          payment_frequency, term_count, term_start_time, term_end_time,
          deposit_baisa, status)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, 'active')
       returning id`,
      [
        world.a.id,
        world.soleUnitId,
        world.a.tenant.entityId,
        over.start ?? "2026-08-01",
        over.end ?? "2026-08-06",
        over.rate ?? 45_000,
        over.frequency ?? "daily",
        over.count === undefined ? 5 : over.count,
        over.startTime ?? null,
        over.endTime ?? null,
      ]
    )
  )

const singleChargePayload = (s: ReturnType<typeof generateShortTermSchedule>) =>
  JSON.stringify(
    s.charges.map((charge) => ({
      due_date: charge.dueDate,
      period_start: charge.periodStart,
      period_end: charge.periodEnd,
      amount_baisa: charge.amountBaisa,
      status: "upcoming",
      cheque: null,
    }))
  )

describe("a short-term schedule commits through the same RPC, exactly", () => {
  it("writes ONE charge, no cheques, and the balance trigger reconciles to it", async () => {
    const schedule = generateShortTermSchedule(input({}))
    const [contract] = await createShortContract(staff())

    await asRole(world.db, staff(), (tx) =>
      tx.query(`select public.insert_contract_schedule($1::uuid, $2::jsonb)`, [
        contract.id,
        singleChargePayload(schedule),
      ])
    )

    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{
        charge_count: string
        cheque_count: string
        amount: string
        balance: string
      }>(
        `select
           (select count(*) from public.rent_charges where contract_id = $1)::text as charge_count,
           (select count(*) from public.cheques where contract_id = $1)::text as cheque_count,
           (select sum(amount_baisa) from public.rent_charges where contract_id = $1)::text as amount,
           (select balance_baisa from public.contracts where id = $1)::text as balance`,
        [contract.id]
      )
    )
    // The charge is SINGLE and exact; balance_baisa is trigger-maintained.
    expect(n(row.charge_count)).toBe(1)
    expect(n(row.cheque_count)).toBe(0)
    expect(n(row.amount)).toBe(225_000)
    expect(n(row.balance)).toBe(225_000)
  })

  it("record_payment settles the upfront charge like any other (a charge is a charge)", async () => {
    const schedule = generateShortTermSchedule(
      input({ frequency: "hourly", rateBaisa: 8_000, count: 6, startTime: "10:00" })
    )
    const [contract] = await createShortContract(staff(), {
      frequency: "hourly",
      start: "2026-09-01",
      end: "2026-09-02",
      rate: 8_000,
      count: 6,
      startTime: "10:00",
      endTime: "16:00",
    })
    await asRole(world.db, staff(), (tx) =>
      tx.query(`select public.insert_contract_schedule($1::uuid, $2::jsonb)`, [
        contract.id,
        singleChargePayload(schedule),
      ])
    )

    await asRole(world.db, staff(), (tx) =>
      tx.query(`select payment_id from public.record_payment($1, $2, $3)`, [
        contract.id,
        48_000,
        "cash",
      ])
    )

    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ status: string; paid: string; balance: string }>(
        `select rc.status, rc.amount_paid_baisa::text as paid,
                c.balance_baisa::text as balance
           from public.rent_charges rc
           join public.contracts c on c.id = rc.contract_id
          where rc.contract_id = $1`,
        [contract.id]
      )
    )
    expect(row.status).toBe("paid")
    expect(n(row.paid)).toBe(48_000)
    expect(n(row.balance)).toBe(0)
  })

  it("stores the hourly times on the contract row", async () => {
    const [contract] = await createShortContract(staff(), {
      frequency: "hourly",
      start: "2026-10-01",
      end: "2026-10-02",
      rate: 8_000,
      count: 6,
      startTime: "22:00",
      endTime: "04:00",
    })
    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ term_start_time: string; term_end_time: string; term_count: string }>(
        `select term_start_time::text, term_end_time::text, term_count::text
           from public.contracts where id = $1`,
        [contract.id]
      )
    )
    expect(row.term_start_time).toBe("22:00:00")
    expect(row.term_end_time).toBe("04:00:00")
    expect(n(row.term_count)).toBe(6)
  })
})

describe("migration 0031's constraints hold the vocabulary honest", () => {
  it("refuses term_count on a monthly contract", async () => {
    await expectDenied(
      world.db,
      staff(),
      `insert into public.contracts
         (org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
          payment_frequency, term_count, deposit_baisa, status)
       values ($1, $2, $3, '2026-08-01', '2027-07-31', 250000, 'monthly', 5, 0, 'active')`,
      [world.a.id, world.soleUnitId, world.a.tenant.entityId]
    )
  })

  it("refuses an hourly let without its times", async () => {
    await expectDenied(
      world.db,
      staff(),
      `insert into public.contracts
         (org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
          payment_frequency, term_count, deposit_baisa, status)
       values ($1, $2, $3, '2026-08-01', '2026-08-02', 8000, 'hourly', 6, 0, 'active')`,
      [world.a.id, world.soleUnitId, world.a.tenant.entityId]
    )
  })

  it("refuses a daily let without a count, and a value outside the vocabulary", async () => {
    await expectDenied(
      world.db,
      staff(),
      `insert into public.contracts
         (org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
          payment_frequency, deposit_baisa, status)
       values ($1, $2, $3, '2026-08-01', '2026-08-06', 45000, 'daily', 0, 'active')`,
      [world.a.id, world.soleUnitId, world.a.tenant.entityId]
    )
    await expectDenied(
      world.db,
      staff(),
      `insert into public.contracts
         (org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
          payment_frequency, deposit_baisa, status)
       values ($1, $2, $3, '2026-08-01', '2026-08-06', 45000, 'nightly', 0, 'active')`,
      [world.a.id, world.soleUnitId, world.a.tenant.entityId]
    )
  })
})

describe("RLS is unchanged for short terms", () => {
  it("refuses a foreign org's staff hanging a short-term schedule off org A's contract", async () => {
    const schedule = generateShortTermSchedule(input({ startDate: "2026-11-01" }))
    const [contract] = await createShortContract(staff(), {
      start: "2026-11-01",
      end: "2026-11-06",
    })
    const message = await expectDenied(
      world.db,
      foreignStaff(),
      `select public.insert_contract_schedule($1::uuid, $2::jsonb)`,
      [contract.id, singleChargePayload(schedule)]
    )
    expect(message).toMatch(/is not available to this caller/i)
  })
})
