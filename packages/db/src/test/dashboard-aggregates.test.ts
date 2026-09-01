import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * Step 6's aggregate/data layer (migration 0015, §8.1 dashboard, §13 performance).
 *
 * Three things are proved here:
 *
 *   1. RECONCILIATION. The precomputed summary is not a second source of truth —
 *      every figure in public.dashboard_org_metrics equals a direct sum over the
 *      live rows it summarises, computed here with the SAME predicate the refresh
 *      function uses. Collected-this-month equals the sum of this month's
 *      payments; outstanding equals the sum of unpaid charge remainders; occupancy
 *      equals occupied / total units. Money is integer baisa throughout (§7).
 *
 *   2. ISOLATION. One organisation cannot read another's summary. The table
 *      carries forced RLS and a manager-gated policy, so a manager of org B reads
 *      org B's row and never org A's, and a staff session — no financial totals
 *      (§8.1) — reads no row at all.
 *
 *   3. THE STAFF-SAFE QUEUE COUNTER. After 0011 a staff token cannot SELECT
 *      cheques or rent_charges, so public.dashboard_queue_counts() (SECURITY
 *      DEFINER) is how the staff queue gets those counts: it returns a NUMBER
 *      scoped to the caller's org, never a row and never a baisa figure, and it
 *      refuses a caller who holds no property role. The money totals and the
 *      Band 4 upcoming list are manager-gated and refuse staff.
 *
 * The refresh itself is client-unreachable (granted to service_role only), so it
 * is absent from the catalogue's id-taking client probe; the foreign-scope
 * guarantees it needs are the isolation and role tests below.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const service = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  asRole(world.db, { role: "service_role" }, (tx) => tx.query<R>(sql, params))

const managerA = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const ownerA = () => ({ userId: world.a.owner.authId, email: world.a.owner.email })
const staffA = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const managerB = () => ({ userId: world.b.manager.authId, email: world.b.manager.email })

const refresh = (orgId?: string) =>
  service<{ refreshed: number }>(
    "select public.refresh_dashboard_metrics($1) as refreshed",
    [orgId ?? null]
  ).then((rows) => n(rows[0].refreshed))

type MetricsRow = Record<string, unknown>
const metricsRow = (orgId: string) =>
  service<MetricsRow>("select * from public.dashboard_org_metrics where org_id = $1", [
    orgId,
  ]).then((rows) => rows[0])

const scalar = (sql: string, params: unknown[] = []) =>
  service<{ v: string }>(sql, params).then((rows) => n(rows[0].v))

// ─────────────────────────────────────────────────────────────────────────────

describe("the Band 1 KPIs reconcile to the underlying rows", () => {
  it("collected-this-month equals the sum of this month's payments", async () => {
    await refresh(world.a.id)
    const row = await metricsRow(world.a.id)

    const expected = await scalar(
      `select coalesce(sum(amount_baisa), 0)::text as v
         from public.payments
        where org_id = $1 and deleted_at is null
          and received_at >= date_trunc('month', current_date)
          and received_at <  date_trunc('month', current_date) + interval '1 month'`,
      [world.a.id]
    )
    expect(n(row.collected_this_month_baisa)).toBe(expected)
  })

  it("collected last month and the same month last year each reconcile to their window", async () => {
    // A payment landing in each comparison window, so the buckets are non-zero
    // and provably the sum of exactly those rows.
    await service(
      `insert into public.payments (org_id, contract_id, amount_baisa, method, received_at, received_by)
       values ($1, $2, 111000, 'cash', date_trunc('month', current_date) - interval '10 days', $3)`,
      [world.a.id, world.a.contractId, world.a.staff.authId]
    )
    await service(
      `insert into public.payments (org_id, contract_id, amount_baisa, method, received_at, received_by)
       values ($1, $2, 222000, 'cash', date_trunc('month', current_date) - interval '1 year' + interval '5 days', $3)`,
      [world.a.id, world.a.contractId, world.a.staff.authId]
    )
    await refresh(world.a.id)
    const row = await metricsRow(world.a.id)

    const lastMonth = await scalar(
      `select coalesce(sum(amount_baisa), 0)::text as v
         from public.payments
        where org_id = $1 and deleted_at is null
          and received_at >= date_trunc('month', current_date) - interval '1 month'
          and received_at <  date_trunc('month', current_date)`,
      [world.a.id]
    )
    const prevYear = await scalar(
      `select coalesce(sum(amount_baisa), 0)::text as v
         from public.payments
        where org_id = $1 and deleted_at is null
          and received_at >= date_trunc('month', current_date) - interval '1 year'
          and received_at <  date_trunc('month', current_date) - interval '1 year' + interval '1 month'`,
      [world.a.id]
    )
    expect(n(row.collected_last_month_baisa)).toBe(lastMonth)
    expect(n(row.collected_prev_year_month_baisa)).toBe(prevYear)
    expect(lastMonth).toBeGreaterThanOrEqual(111000)
    expect(prevYear).toBeGreaterThanOrEqual(222000)
  })

  it("outstanding equals the sum of unpaid charge remainders that owe", async () => {
    await refresh(world.a.id)
    const row = await metricsRow(world.a.id)

    const expected = await scalar(
      `select coalesce(sum(amount_baisa - amount_paid_baisa), 0)::text as v
         from public.rent_charges
        where org_id = $1 and deleted_at is null
          and status in ('due', 'overdue', 'partially_paid')`,
      [world.a.id]
    )
    expect(n(row.outstanding_baisa)).toBe(expected)
    // Not vacant: the fixture has a partially_paid and an overdue charge in org A.
    expect(expected).toBeGreaterThan(0)
  })

  it("occupancy equals occupied over total live units", async () => {
    await refresh(world.a.id)
    const row = await metricsRow(world.a.id)

    const occupied = await scalar(
      `select count(*)::text as v from public.units
        where org_id = $1 and deleted_at is null and status = 'occupied'`,
      [world.a.id]
    )
    const total = await scalar(
      `select count(*)::text as v from public.units
        where org_id = $1 and deleted_at is null`,
      [world.a.id]
    )
    expect(n(row.occupied_units)).toBe(occupied)
    expect(n(row.total_units)).toBe(total)
    expect(total).toBeGreaterThan(0)
  })

  it("due-this-week counts and totals both cheques and owing rent in the next seven days", async () => {
    await refresh(world.a.id)
    const row = await metricsRow(world.a.id)

    // Seven days: today..today+6, the window the due-week sparkline also spans
    // (generate_series(0,6)). Migration 0016 narrowed it from the earlier
    // today..today+7 (eight days) so count and sparkline agree.
    const count = await scalar(
      `select (
         (select count(*) from public.cheques
           where org_id = $1 and deleted_at is null and status in ('pending','deposited')
             and due_date between current_date and current_date + 6)
         + (select count(*) from public.rent_charges
             where org_id = $1 and deleted_at is null and status in ('due','overdue','partially_paid')
               and due_date between current_date and current_date + 6)
       )::text as v`,
      [world.a.id]
    )
    expect(n(row.due_week_count)).toBe(count)
  })

  it("collected-last-month-to-date reconciles to last month through the same day (0016)", async () => {
    await refresh(world.a.id)
    const row = await metricsRow(world.a.id)

    // The same window the refresh uses: from last month's first day up to the
    // same day-of-month as today, capped at last month's final day.
    const expected = await scalar(
      `with b as (
         select date_trunc('month', current_date)::date as m_start,
                (date_trunc('month', current_date) - interval '1 month')::date as lm_start
       )
       select coalesce(sum(amount_baisa), 0)::text as v
         from public.payments, b
        where org_id = $1 and deleted_at is null
          and received_at >= b.lm_start
          and received_at <  least(b.lm_start + (current_date - b.m_start), b.m_start - 1) + 1`,
      [world.a.id]
    )
    expect(n(row.collected_last_month_to_date_baisa)).toBe(expected)
  })
})

describe("the Band 3 series", () => {
  it("carries twelve months of collections, expected and collected, summing to the ledger", async () => {
    await refresh(world.a.id)
    const row = await metricsRow(world.a.id)
    const series = row.collections_series as {
      month: string
      expected_baisa: number
      collected_baisa: number
    }[]
    expect(series).toHaveLength(12)

    // The collected side of the series sums to every payment in the last 12
    // months — the same rows, bucketed by month rather than totalled.
    const seriesCollected = series.reduce((s, m) => s + n(m.collected_baisa), 0)
    const ledgerCollected = await scalar(
      `select coalesce(sum(amount_baisa), 0)::text as v
         from public.payments
        where org_id = $1 and deleted_at is null
          and received_at >= date_trunc('month', current_date) - interval '11 months'`,
      [world.a.id]
    )
    expect(seriesCollected).toBe(ledgerCollected)
  })

  it("carries a twelve-month occupancy line, flagged as approximated", async () => {
    await refresh(world.a.id)
    const row = await metricsRow(world.a.id)
    const series = row.occupancy_series as { month: string; occupancy_percent: number }[]
    expect(series).toHaveLength(12)
    expect(row.occupancy_series_approximated).toBe(true)
    expect(series.every((p) => n(p.occupancy_percent) >= 0 && n(p.occupancy_percent) <= 100)).toBe(true)
  })

  it("carries income by building, and every baisa ties to a payment walked to its building", async () => {
    await refresh(world.a.id)
    const row = await metricsRow(world.a.id)
    const series = row.income_by_building as { building_id: string; collected_baisa: number }[]

    const seriesTotal = series.reduce((s, b) => s + n(b.collected_baisa), 0)
    const walked = await scalar(
      `select coalesce(sum(p.amount_baisa), 0)::text as v
         from public.payments p
         join public.contracts c on c.id = p.contract_id and c.deleted_at is null
         join public.units u     on u.id = c.unit_id     and u.deleted_at is null
        where p.org_id = $1 and p.deleted_at is null
          and p.received_at >= date_trunc('month', current_date) - interval '11 months'`,
      [world.a.id]
    )
    expect(seriesTotal).toBe(walked)
  })
})

describe("the point-in-time history behind the deltas", () => {
  it("picks up the outstanding and occupancy figures from ~30 days ago", async () => {
    // The fixture seeded a dashboard_metric_daily row a month back (outstanding
    // 300000, occupied 1), which is what the deltas compare against.
    await refresh(world.a.id)
    const row = await metricsRow(world.a.id)
    expect(n(row.outstanding_prev_baisa)).toBe(300000)
    expect(n(row.occupied_units_prev)).toBe(1)
  })

  it("writes today's snapshot so tomorrow's run has a basis", async () => {
    await refresh(world.a.id)
    const [today] = await service<{ occupied_units: number; outstanding_baisa: string }>(
      "select occupied_units, outstanding_baisa from public.dashboard_metric_daily where org_id = $1 and metric_date = current_date",
      [world.a.id]
    )
    expect(today).toBeDefined()
    const row = await metricsRow(world.a.id)
    expect(n(today.outstanding_baisa)).toBe(n(row.outstanding_baisa))
  })
})

describe("the refresh is idempotent (§14 rule 11)", () => {
  it("lands the same figures when run twice", async () => {
    await refresh(world.a.id)
    const first = await metricsRow(world.a.id)
    await refresh(world.a.id)
    const second = await metricsRow(world.a.id)
    expect(n(second.collected_this_month_baisa)).toBe(n(first.collected_this_month_baisa))
    expect(n(second.outstanding_baisa)).toBe(n(first.outstanding_baisa))
    expect(n(second.occupied_units)).toBe(n(first.occupied_units))
  })

  it("is not callable by a client role: an org-wide sweep is not a client action", async () => {
    const message = await expectDenied(
      world.db,
      managerA(),
      "select public.refresh_dashboard_metrics()"
    )
    expect(message).toMatch(/permission denied for function/i)
  })
})

describe("the summary is isolated per organisation", () => {
  it("shows a manager only their own organisation's row, never another's", async () => {
    await refresh() // every org

    const seenByB = await asRole(world.db, managerB(), (tx) =>
      tx.query<{ org_id: string }>("select org_id from public.dashboard_org_metrics")
    )
    expect(seenByB.length).toBeGreaterThan(0)
    expect(seenByB.every((r) => r.org_id === world.b.id)).toBe(true)
    expect(seenByB.some((r) => r.org_id === world.a.id)).toBe(false)

    const seenByA = await asRole(world.db, ownerA(), (tx) =>
      tx.query<{ org_id: string }>("select org_id from public.dashboard_org_metrics")
    )
    expect(seenByA.every((r) => r.org_id === world.a.id)).toBe(true)
  })

  it("shows a manager of one office nothing of another's, even asking for it by id", async () => {
    await refresh()
    const rows = await asRole(world.db, managerB(), (tx) =>
      tx.query("select org_id from public.dashboard_org_metrics where org_id = $1", [world.a.id])
    )
    expect(rows).toHaveLength(0)
  })

  it("shows a staff session no financial summary at all (§8.1)", async () => {
    await refresh(world.a.id)
    const rows = await asRole(world.db, staffA(), (tx) =>
      tx.query("select org_id from public.dashboard_org_metrics")
    )
    expect(rows).toHaveLength(0)

    // The daily history is the same manager+ rung.
    const daily = await asRole(world.db, staffA(), (tx) =>
      tx.query("select org_id from public.dashboard_metric_daily")
    )
    expect(daily).toHaveLength(0)
  })
})

describe("the staff-safe live queue counter", () => {
  const counts = (actor: { userId: string; email: string }) =>
    asRole(world.db, actor, (tx) =>
      tx.query<{
        bounced_cheques: number
        overdue_rent: number
        ready_to_deposit: number
        contracts_expiring: number
        maintenance_open: number
        units_vacant: number
      }>("select * from public.dashboard_queue_counts()")
    ).then((rows) => rows[0])

  it("returns numbers to a staff session for counts staff cannot read off the tables", async () => {
    // A bounced cheque in org A: staff hold no SELECT on cheques after 0011, so
    // this count is one they cannot obtain any other way.
    await service(
      `insert into public.cheques (org_id, contract_id, cheque_number, bank_name, amount_baisa, due_date, status, bounced_at, bounce_reason)
       values ($1, $2, 'ORGA-BOUNCE-1', 'Bank Muscat', 500000, current_date - 5, 'bounced', now(), 'insufficient funds')`,
      [world.a.id, world.a.contractId]
    )

    // The premise: staff genuinely cannot read the table the count comes from.
    const visible = await asRole(world.db, staffA(), (tx) =>
      tx.query("select id from public.cheques where org_id = $1 and status = 'bounced'", [world.a.id])
    )
    expect(visible, "staff can suddenly read cheques: the premise is gone").toHaveLength(0)

    const row = await counts(staffA())
    const bouncedByService = await scalar(
      `select count(*)::text as v from public.cheques
        where org_id = $1 and deleted_at is null and status = 'bounced'`,
      [world.a.id]
    )
    const overdueByService = await scalar(
      `select count(*)::text as v from public.rent_charges
        where org_id = $1 and deleted_at is null and status = 'overdue'`,
      [world.a.id]
    )
    expect(n(row.bounced_cheques)).toBe(bouncedByService)
    expect(n(row.overdue_rent)).toBe(overdueByService)
    expect(bouncedByService).toBeGreaterThan(0)
    // Never a money figure: the return type carries only counts.
    expect(Object.keys(row).some((k) => /baisa/.test(k))).toBe(false)
  })

  it("counts only the caller's own organisation, not another's", async () => {
    // Two bounced cheques in org B; org A's staff count must not see them.
    await service(
      `insert into public.cheques (org_id, contract_id, cheque_number, bank_name, amount_baisa, due_date, status, bounced_at)
       values ($1, $2, 'ORGB-BOUNCE-1', 'NBO', 400000, current_date - 3, 'bounced', now()),
              ($1, $2, 'ORGB-BOUNCE-2', 'NBO', 400000, current_date - 4, 'bounced', now())`,
      [world.b.id, world.b.contractId]
    )
    const staffCount = await counts(staffA())
    const orgABounced = await scalar(
      `select count(*)::text as v from public.cheques
        where org_id = $1 and deleted_at is null and status = 'bounced'`,
      [world.a.id]
    )
    expect(n(staffCount.bounced_cheques)).toBe(orgABounced)

    // Org B's own manager sees org B's own count, a different number, proving the
    // function scopes to the session and not to the cluster.
    const bCount = await counts(managerB())
    const orgBBounced = await scalar(
      `select count(*)::text as v from public.cheques
        where org_id = $1 and deleted_at is null and status = 'bounced'`,
      [world.b.id]
    )
    expect(n(bCount.bounced_cheques)).toBe(orgBBounced)
  })

  it("refuses a caller who holds no property role for the organisation", async () => {
    // A tenant-portal identity: it has no public.users row, so app.current_org_id()
    // is null and the function refuses rather than answering about anyone's org.
    const message = await expectDenied(
      world.db,
      { userId: world.a.tenant.authId },
      "select * from public.dashboard_queue_counts()"
    )
    expect(message).toMatch(/not permitted/i)
  })
})

describe("the manager-only money totals and the Band 4 upcoming list", () => {
  it("hands a manager the money behind the money-bearing queue rows, summed in baisa", async () => {
    const [row] = await asRole(world.db, managerA(), (tx) =>
      tx.query<{ bounced_baisa: string; overdue_baisa: string; ready_to_deposit_baisa: string }>(
        "select * from public.dashboard_queue_totals()"
      )
    )
    const bounced = await scalar(
      `select coalesce(sum(amount_baisa), 0)::text as v from public.cheques
        where org_id = $1 and deleted_at is null and status = 'bounced'`,
      [world.a.id]
    )
    expect(n(row.bounced_baisa)).toBe(bounced)
  })

  it("refuses the money totals to a staff session (§8.1 no financial totals)", async () => {
    const message = await expectDenied(
      world.db,
      staffA(),
      "select * from public.dashboard_queue_totals()"
    )
    expect(message).toMatch(/not permitted/i)
  })

  it("gives a manager the upcoming list, scoped to their org, and refuses staff", async () => {
    const rows = await asRole(world.db, managerA(), (tx) =>
      tx.query<{ on_date: string; cheque_count: number; cheque_baisa: string }>(
        "select * from public.dashboard_upcoming(30)"
      )
    )
    const upcomingCheques = rows.reduce((s, r) => s + n(r.cheque_baisa), 0)
    const expectedCheques = await scalar(
      `select coalesce(sum(amount_baisa), 0)::text as v from public.cheques
        where org_id = $1 and deleted_at is null and status in ('pending','deposited')
          and due_date between current_date and current_date + 30`,
      [world.a.id]
    )
    expect(upcomingCheques).toBe(expectedCheques)

    const message = await expectDenied(
      world.db,
      staffA(),
      "select * from public.dashboard_upcoming(30)"
    )
    expect(message).toMatch(/not permitted/i)
  })

  it("shows one office's upcoming nothing of another's", async () => {
    const rowsB = await asRole(world.db, managerB(), (tx) =>
      tx.query<{ cheque_baisa: string }>("select * from public.dashboard_upcoming(30)")
    )
    const bTotal = rowsB.reduce((s, r) => s + n(r.cheque_baisa), 0)
    const expectedB = await scalar(
      `select coalesce(sum(amount_baisa), 0)::text as v from public.cheques
        where org_id = $1 and deleted_at is null and status in ('pending','deposited')
          and due_date between current_date and current_date + 30`,
      [world.b.id]
    )
    expect(bTotal).toBe(expectedB)
  })

  it("narrows the upcoming list by building, and a FOREIGN building id reaches nothing", async () => {
    // The building filter respects the caller's own building.
    const own = await asRole(world.db, managerA(), (tx) =>
      tx.query<{ cheque_baisa: string }>("select * from public.dashboard_upcoming(30, $1)", [
        world.a.buildingId,
      ])
    )
    const ownTotal = own.reduce((s, r) => s + n(r.cheque_baisa), 0)
    const expectedOwn = await scalar(
      `select coalesce(sum(ch.amount_baisa), 0)::text as v
         from public.cheques ch
         join public.contracts c on c.id = ch.contract_id and c.deleted_at is null
         join public.units u     on u.id = c.unit_id     and u.deleted_at is null
        where ch.org_id = $1 and ch.deleted_at is null
          and ch.status in ('pending','deposited')
          and ch.due_date between current_date and current_date + 30
          and u.building_id = $2`,
      [world.a.id, world.a.buildingId]
    )
    expect(ownTotal).toBe(expectedOwn)

    // The foreign-scope probe catalogue-invariants.test.ts names for
    // dashboard_upcoming(integer,uuid): org A's manager hands it org B's building
    // id. Everything is scoped to app.current_org_id() = org A, so org B's
    // building matches none of org A's rows and the list is empty — never org B's.
    const foreign = await asRole(world.db, managerA(), (tx) =>
      tx.query("select * from public.dashboard_upcoming(30, $1)", [world.b.buildingId])
    )
    expect(foreign).toHaveLength(0)
  })
})
