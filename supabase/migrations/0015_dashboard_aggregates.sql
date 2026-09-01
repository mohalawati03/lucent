-- 0015_dashboard_aggregates.sql
--
-- Step 6 (dashboard, §8.1). The performance spine the dashboard reads, and the
-- live queue/upcoming readers that must reflect resolved work immediately.
--
-- §8.1 opens "This screen is the product" and §13 gives it a hard budget: the
-- dashboard loads under one second and is opened dozens of times a day, so the
-- heavy Band 1 KPIs and the Band 3 twelve-month analytics are PRECOMPUTED
-- "…refreshed by scheduled job every 15 minutes, with the task queue read live"
-- (§13). This file is that precompute plus the live readers.
--
-- ── precompute shape: a summary TABLE, not a materialised view ───────────────
--
-- §13 offers "materialised view or summary table". A matview IGNORES row level
-- security entirely — there is no such thing as a policy on one — so a
-- client-readable matview holding one office's collections beside another's is a
-- cross-org leak by construction, and assert_security_invariants() (0006) fails
-- the migration over exactly that. The alternative it names is a matview read
-- only through a definer/invoker reader that re-applies the org scope.
--
-- This file takes the OTHER road §13 offers, because it is the simpler one to
-- prove: a real TABLE, public.dashboard_org_metrics, keyed by org_id, carrying
-- forced row level security and a manager-gated policy like every other table in
-- this schema. RLS then scopes the read the same way it scopes cheques and
-- rent_charges — one office's session reads one office's row, and the isolation
-- is the same isolation the whole system already proves, not a new mechanism.
-- The refresh is an idempotent SECURITY DEFINER function that RECOMPUTES the row
-- from the live tables; running it twice lands the same numbers.
--
-- Because it is a table and not a view, there is no ungranted-matview to hide and
-- no reader function to route through: the UI does supabase.from(
-- 'dashboard_org_metrics').select() and RLS does the rest. Staff hold no manager
-- role, so the policy returns them no row — which is the §8.1 rule "Staff see
-- Band 2 only, no financial totals" enforced at the database, not in markup.
--
-- ── the point-in-time history, and why the KPI deltas need it ────────────────
--
-- §8.1 "Every KPI carries a comparison". Collected-this-month vs last month vs
-- the same month last year is answerable from payments.received_at directly, and
-- it is computed inline below. But "Outstanding ▼12%" and "Occupancy ▲2 units"
-- compare a POINT-IN-TIME figure to its value ~30 days ago, and nothing in the
-- live schema stores yesterday's outstanding or last month's occupied count
-- (unit_count_snapshots is owner-only and carries only a total unit count, no
-- occupied/vacant split). public.dashboard_metric_daily is that missing history:
-- the refresh writes one row per org per day, and the summary reads the row
-- nearest to 30 days ago for the two deltas. History starts empty, so the deltas
-- are null until the job has run for a month — reported honestly by the UI rather
-- than invented.
--
-- ── the live readers (Band 2 queue, Band 4 upcoming) ─────────────────────────
--
-- §8.1 "the task queue read live" — a row leaves the queue the moment the work is
-- done, so these never read the 15-minute snapshot. Three functions:
--
--   * public.dashboard_queue_counts()  — the six queue COUNTS, integers only, no
--     money. staff+. THIS IS THE STAFF-SAFE COUNTER. After 0011 a staff token
--     cannot SELECT cheques or rent_charges at all, so a direct client query for
--     "bounced cheques" / "overdue rent" / "ready to deposit" returns zero rows
--     to staff, silently. This SECURITY DEFINER function reads those tables as
--     its owner and returns only a NUMBER scoped to app.current_org_id(), never a
--     row and never a baisa figure — which is the §8.1 "no financial totals" rule
--     kept while still giving staff a working queue.
--
--   * public.dashboard_queue_totals()  — the money total per money-bearing queue
--     row. manager+ only (the money is the financial surface staff do not see).
--
--   * public.dashboard_upcoming(int)   — Band 4, the next N days grouped by day.
--     manager+ only (Band 4 is not part of the staff view).
--
-- All three derive the organisation from the session and restate the role gate
-- in the body, exactly as record_payment (0014) does: a definer function reads
-- as its owner, so the guard RLS would have applied has to be written by hand.
--
-- ── refresh cadence ──────────────────────────────────────────────────────────
--
-- pg_cron every 15 minutes when the extension is present (guarded so the
-- migration still applies on an instance without it), else the documented
-- Vercel-cron route apps/app/src/app/api/cron/refresh-dashboard/route.ts drives
-- the same idempotent function. The queue and upcoming readers are NOT scheduled
-- — they run on every dashboard load, live.
--
-- Must go to live: the step-6 dashboard reads this table and calls these RPCs;
-- the migration ends by refreshing every existing organisation once so the
-- screen has data the moment it ships.

-- ── the 15-minute summary, one row per organisation ──────────────────────────

create table if not exists public.dashboard_org_metrics (
  org_id uuid primary key references public.organizations(id) on delete cascade,

  -- Band 1 · KPI strip (baisa is bigint, never a float, summed in SQL) ─────────
  -- "Collected this month" and its two comparison windows (§8.1).
  collected_this_month_baisa      bigint  not null default 0,
  collected_last_month_baisa      bigint  not null default 0,
  collected_prev_year_month_baisa bigint  not null default 0,
  -- "Outstanding now": the sum of unpaid remainders on charges that actually owe
  -- (due / overdue / partially_paid). NOT contracts.balance_baisa, which also
  -- counts 'upcoming' and would overstate what is outstanding today.
  outstanding_baisa               bigint  not null default 0,
  -- ~30 days ago, from dashboard_metric_daily. Null until history exists.
  outstanding_prev_baisa          bigint,
  -- "Occupancy rate": occupied / total over live units.
  occupied_units                  integer not null default 0,
  total_units                     integer not null default 0,
  occupied_units_prev             integer,
  -- "Due this week (cheques + rent)": count of items and their total.
  due_week_count                  integer not null default 0,
  due_week_baisa                  bigint  not null default 0,

  -- Band 3 · analytics, precomputed twelve-month series (§8.1) ─────────────────
  -- [{ month:'YYYY-MM', expected_baisa, collected_baisa }] — genuine, from the
  -- rent-charge ledger and from payments.
  collections_series   jsonb   not null default '[]'::jsonb,
  -- [{ month:'YYYY-MM', occupancy_percent }] — an APPROXIMATION derived from
  -- contract overlap against the current unit count, because no per-month
  -- occupancy snapshot exists in the live schema. Flagged so the UI can label it.
  occupancy_series     jsonb   not null default '[]'::jsonb,
  occupancy_series_approximated boolean not null default true,
  -- [{ building_id, name_en, name_ar, collected_baisa }] — genuine, trailing 12
  -- months, walking payment -> contract -> unit -> building.
  income_by_building   jsonb   not null default '[]'::jsonb,
  -- [{ date:'YYYY-MM-DD', baisa }] — the 7-day "due this week" sparkline (§8.1).
  due_week_series      jsonb   not null default '[]'::jsonb,

  refreshed_at         timestamptz not null default now()
);

-- The point-in-time history that makes the outstanding/occupancy deltas real.
create table if not exists public.dashboard_metric_daily (
  org_id            uuid not null references public.organizations(id) on delete cascade,
  metric_date       date not null,
  occupied_units    integer not null default 0,
  total_units       integer not null default 0,
  outstanding_baisa bigint  not null default 0,
  created_at        timestamptz not null default now(),
  primary key (org_id, metric_date)
);

create index if not exists dashboard_metric_daily_org_date_idx
  on public.dashboard_metric_daily (org_id, metric_date desc);

alter table public.dashboard_org_metrics  enable row level security;
alter table public.dashboard_org_metrics  force  row level security;
alter table public.dashboard_metric_daily enable row level security;
alter table public.dashboard_metric_daily force  row level security;

-- §8.1 "Managers and Owners see everything. Staff see Band 2 only, no financial
-- totals." The summary is nothing BUT financial totals, so it sits on the same
-- rung 0011 put cheques and rent_charges on: manager+ read, never staff. A staff
-- session passes the org check and fails the role check, so it reads no row —
-- the UI never renders empty money cards for staff because the data is not there
-- to render. The client never writes this table (no insert/update/delete grant
-- below); only the refresh function and the service role populate it.
drop policy if exists dashboard_org_metrics_manager_select on public.dashboard_org_metrics;
create policy dashboard_org_metrics_manager_select on public.dashboard_org_metrics
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'manager')
  );

drop policy if exists dashboard_org_metrics_platform_select on public.dashboard_org_metrics;
create policy dashboard_org_metrics_platform_select on public.dashboard_org_metrics
  for select to authenticated
  using (app.has_support_session(org_id));

drop policy if exists dashboard_metric_daily_manager_select on public.dashboard_metric_daily;
create policy dashboard_metric_daily_manager_select on public.dashboard_metric_daily
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'manager')
  );

drop policy if exists dashboard_metric_daily_platform_select on public.dashboard_metric_daily;
create policy dashboard_metric_daily_platform_select on public.dashboard_metric_daily
  for select to authenticated
  using (app.has_support_session(org_id));

-- Read only, column-named, manager-gated by the policies above. No insert/update
-- grant: a client cannot forge or move a precomputed figure, which also keeps
-- both tables off the table-wide-write self-check trivially. service_role holds
-- everything, as it does on every table (0006's grant loop covered the tables
-- that existed then; these new ones join them here).
grant select (
  org_id,
  collected_this_month_baisa, collected_last_month_baisa, collected_prev_year_month_baisa,
  outstanding_baisa, outstanding_prev_baisa,
  occupied_units, total_units, occupied_units_prev,
  due_week_count, due_week_baisa,
  collections_series, occupancy_series, occupancy_series_approximated,
  income_by_building, due_week_series, refreshed_at
) on public.dashboard_org_metrics to authenticated;
grant all on public.dashboard_org_metrics to service_role;

grant select (
  org_id, metric_date, occupied_units, total_units, outstanding_baisa, created_at
) on public.dashboard_metric_daily to authenticated;
grant all on public.dashboard_metric_daily to service_role;

-- ── the idempotent refresh (§13, every 15 minutes) ───────────────────────────
--
-- Recomputes the summary for one organisation or, when handed null, for every
-- one. Every figure is summed in SQL in baisa (bigint), so no float and no
-- client rounding ever touches the ledger (§7, §14 rule 2). The whole body reads
-- as its definer owner; it is granted to service_role ONLY (the cron/route
-- caller), never to a client role — an org-wide sweep is not a client action —
-- so it is absent from the client-callable id-taking surface the catalogue
-- invariants probe.
create or replace function public.refresh_dashboard_metrics(p_org_id uuid default null)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org record;
  v_count integer := 0;

  v_month_start date := date_trunc('month', current_date)::date;

  v_collected_month      bigint;
  v_collected_last_month bigint;
  v_collected_prev_year  bigint;
  v_outstanding          bigint;
  v_occupied             integer;
  v_total                integer;
  v_due_week_count       integer;
  v_due_week_baisa       bigint;

  v_occupied_prev        integer;
  v_outstanding_prev     bigint;

  v_collections_series jsonb;
  v_occupancy_series   jsonb;
  v_income_by_building jsonb;
  v_due_week_series    jsonb;
begin
  for v_org in
    select o.id from public.organizations o
     where p_org_id is null or o.id = p_org_id
  loop
    -- Band 1 · Collected this month, last month, same month last year.
    -- Method-agnostic (do not filter method); soft-deleted reversals excluded.
    select coalesce(sum(amount_baisa), 0) into v_collected_month
      from public.payments
     where org_id = v_org.id and deleted_at is null
       and received_at >= v_month_start
       and received_at <  (v_month_start + interval '1 month');

    select coalesce(sum(amount_baisa), 0) into v_collected_last_month
      from public.payments
     where org_id = v_org.id and deleted_at is null
       and received_at >= (v_month_start - interval '1 month')
       and received_at <  v_month_start;

    select coalesce(sum(amount_baisa), 0) into v_collected_prev_year
      from public.payments
     where org_id = v_org.id and deleted_at is null
       and received_at >= (v_month_start - interval '1 year')
       and received_at <  (v_month_start - interval '1 year' + interval '1 month');

    -- Band 1 · Outstanding now: unpaid remainders on charges that owe.
    select coalesce(sum(amount_baisa - amount_paid_baisa), 0) into v_outstanding
      from public.rent_charges
     where org_id = v_org.id and deleted_at is null
       and status in ('due', 'overdue', 'partially_paid');

    -- Band 1 · Occupancy from live units.
    select count(*) filter (where status = 'occupied'), count(*)
      into v_occupied, v_total
      from public.units
     where org_id = v_org.id and deleted_at is null;

    -- Band 1 · Due this week: open cheques + owing rent charges, next 7 days.
    select
      (select count(*) from public.cheques
        where org_id = v_org.id and deleted_at is null
          and status in ('pending', 'deposited')
          and due_date between current_date and current_date + 7)
      + (select count(*) from public.rent_charges
          where org_id = v_org.id and deleted_at is null
            and status in ('due', 'overdue', 'partially_paid')
            and due_date between current_date and current_date + 7),
      (select coalesce(sum(amount_baisa), 0) from public.cheques
        where org_id = v_org.id and deleted_at is null
          and status in ('pending', 'deposited')
          and due_date between current_date and current_date + 7)
      + (select coalesce(sum(amount_baisa - amount_paid_baisa), 0) from public.rent_charges
          where org_id = v_org.id and deleted_at is null
            and status in ('due', 'overdue', 'partially_paid')
            and due_date between current_date and current_date + 7)
      into v_due_week_count, v_due_week_baisa;

    -- Band 3 · Collections, expected vs collected, last 12 months (genuine).
    with months as (
      select (v_month_start - (interval '1 month' * gs))::date as m
        from generate_series(0, 11) gs
    ),
    expected as (
      select date_trunc('month', due_date)::date as m, sum(amount_baisa) as expected
        from public.rent_charges
       where org_id = v_org.id and deleted_at is null and status <> 'waived'
         and due_date >= (v_month_start - interval '11 months')
       group by 1
    ),
    collected as (
      select date_trunc('month', received_at)::date as m, sum(amount_baisa) as collected
        from public.payments
       where org_id = v_org.id and deleted_at is null
         and received_at >= (v_month_start - interval '11 months')
       group by 1
    )
    select coalesce(jsonb_agg(
             jsonb_build_object(
               'month', to_char(months.m, 'YYYY-MM'),
               'expected_baisa', coalesce(expected.expected, 0),
               'collected_baisa', coalesce(collected.collected, 0)
             ) order by months.m
           ), '[]'::jsonb)
      into v_collections_series
      from months
      left join expected  on expected.m  = months.m
      left join collected on collected.m = months.m;

    -- Band 3 · Occupancy trend, last 12 months (APPROXIMATED). No per-month
    -- occupancy snapshot exists, so this counts units that held a contract
    -- overlapping each month against the CURRENT total unit count. Labelled
    -- occupancy_series_approximated so the UI states it honestly.
    with months as (
      select (v_month_start - (interval '1 month' * gs))::date as m
        from generate_series(0, 11) gs
    ),
    occ as (
      select months.m,
             (select count(distinct c.unit_id)
                from public.contracts c
               where c.org_id = v_org.id and c.deleted_at is null
                 and c.start_date <  (months.m + interval '1 month')
                 and c.end_date   >= months.m) as occupied
        from months
    )
    select coalesce(jsonb_agg(
             jsonb_build_object(
               'month', to_char(occ.m, 'YYYY-MM'),
               'occupancy_percent',
                 case when v_total > 0
                      then round(100.0 * least(occ.occupied, v_total) / v_total)
                      else 0 end
             ) order by occ.m
           ), '[]'::jsonb)
      into v_occupancy_series
      from occ;

    -- Band 3 · Income by building, trailing 12 months (genuine). Payments carry
    -- no building_id, so the join walks contract -> unit -> building once.
    select coalesce(jsonb_agg(
             jsonb_build_object(
               'building_id', t.building_id,
               'name_en', b.name_en,
               'name_ar', b.name_ar,
               'collected_baisa', t.collected
             ) order by t.collected desc
           ), '[]'::jsonb)
      into v_income_by_building
      from (
        select u.building_id, sum(p.amount_baisa) as collected
          from public.payments p
          join public.contracts c on c.id = p.contract_id and c.deleted_at is null
          join public.units u     on u.id = c.unit_id     and u.deleted_at is null
         where p.org_id = v_org.id and p.deleted_at is null
           and p.received_at >= (v_month_start - interval '11 months')
         group by u.building_id
      ) t
      join public.buildings b on b.id = t.building_id and b.deleted_at is null;

    -- Band 1 · the "due this week" sparkline, one point per day for 7 days.
    with days as (
      select (current_date + gs)::date as d from generate_series(0, 6) gs
    )
    select coalesce(jsonb_agg(
             jsonb_build_object(
               'date', to_char(days.d, 'YYYY-MM-DD'),
               'baisa',
                 coalesce((select sum(amount_baisa) from public.cheques ch
                            where ch.org_id = v_org.id and ch.deleted_at is null
                              and ch.status in ('pending', 'deposited')
                              and ch.due_date = days.d), 0)
               + coalesce((select sum(amount_baisa - amount_paid_baisa) from public.rent_charges rc
                            where rc.org_id = v_org.id and rc.deleted_at is null
                              and rc.status in ('due', 'overdue', 'partially_paid')
                              and rc.due_date = days.d), 0)
             ) order by days.d
           ), '[]'::jsonb)
      into v_due_week_series
      from days;

    -- The two point-in-time comparisons come from history written on earlier
    -- runs: the row nearest to a month ago. Null when the job has not run that
    -- long yet, which the UI reads as "no comparison available" rather than 0%.
    select occupied_units, outstanding_baisa
      into v_occupied_prev, v_outstanding_prev
      from public.dashboard_metric_daily
     where org_id = v_org.id and metric_date <= current_date - 28
     order by metric_date desc
     limit 1;

    -- Today's point-in-time row, upserted so a second run in the same day just
    -- restates it (idempotent).
    insert into public.dashboard_metric_daily
      (org_id, metric_date, occupied_units, total_units, outstanding_baisa)
    values
      (v_org.id, current_date, v_occupied, v_total, v_outstanding)
    on conflict (org_id, metric_date) do update
      set occupied_units    = excluded.occupied_units,
          total_units       = excluded.total_units,
          outstanding_baisa = excluded.outstanding_baisa;

    -- The summary row, upserted. Running the whole function again lands exactly
    -- these values: idempotent by construction (§14 rule 11).
    insert into public.dashboard_org_metrics (
      org_id,
      collected_this_month_baisa, collected_last_month_baisa, collected_prev_year_month_baisa,
      outstanding_baisa, outstanding_prev_baisa,
      occupied_units, total_units, occupied_units_prev,
      due_week_count, due_week_baisa,
      collections_series, occupancy_series, occupancy_series_approximated,
      income_by_building, due_week_series, refreshed_at
    ) values (
      v_org.id,
      v_collected_month, v_collected_last_month, v_collected_prev_year,
      v_outstanding, v_outstanding_prev,
      v_occupied, v_total, v_occupied_prev,
      v_due_week_count, v_due_week_baisa,
      v_collections_series, v_occupancy_series, true,
      v_income_by_building, v_due_week_series, now()
    )
    on conflict (org_id) do update set
      collected_this_month_baisa      = excluded.collected_this_month_baisa,
      collected_last_month_baisa      = excluded.collected_last_month_baisa,
      collected_prev_year_month_baisa = excluded.collected_prev_year_month_baisa,
      outstanding_baisa               = excluded.outstanding_baisa,
      outstanding_prev_baisa          = excluded.outstanding_prev_baisa,
      occupied_units                  = excluded.occupied_units,
      total_units                     = excluded.total_units,
      occupied_units_prev             = excluded.occupied_units_prev,
      due_week_count                  = excluded.due_week_count,
      due_week_baisa                  = excluded.due_week_baisa,
      collections_series              = excluded.collections_series,
      occupancy_series                = excluded.occupancy_series,
      occupancy_series_approximated   = excluded.occupancy_series_approximated,
      income_by_building              = excluded.income_by_building,
      due_week_series                 = excluded.due_week_series,
      refreshed_at                    = excluded.refreshed_at;

    v_count := v_count + 1;
  end loop;

  return v_count;
end
$fn$;

-- §14 rule 9 / the security invariants: a SECURITY DEFINER function must never be
-- executable by PUBLIC. Only service_role (the cron/route caller) runs it.
revoke all on function public.refresh_dashboard_metrics(uuid) from public, anon, authenticated;
grant execute on function public.refresh_dashboard_metrics(uuid) to service_role;

-- ── Band 2 · the live task-queue COUNTS (staff-safe, no money) ───────────────
--
-- The six queue counts, as integers only. staff+ may call it — a staff session
-- gets a working queue even though it holds no SELECT on cheques or rent_charges
-- after 0011 — because the function reads those tables as its definer owner and
-- returns only a count scoped to app.current_org_id(). It NEVER returns a baisa
-- figure and NEVER returns a row: §8.1's "no financial totals" for staff is a
-- property of the return type, not of a caller's discipline. The organisation is
-- the session's; it is never taken from an argument, so a caller cannot ask about
-- another office's queue.
create or replace function public.dashboard_queue_counts()
returns table (
  bounced_cheques    integer,
  overdue_rent       integer,
  ready_to_deposit   integer,
  contracts_expiring integer,
  maintenance_open   integer,
  units_vacant       integer
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org uuid := app.current_org_id();
begin
  if v_org is null or not app.has_product_role('property', 'staff') then
    raise exception 'not permitted to read the dashboard queue for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  return query
  select
    (select count(*)::integer from public.cheques
      where org_id = v_org and deleted_at is null and status = 'bounced'),
    (select count(*)::integer from public.rent_charges
      where org_id = v_org and deleted_at is null and status = 'overdue'),
    (select count(*)::integer from public.cheques
      where org_id = v_org and deleted_at is null
        and status = 'pending' and due_date <= current_date),
    (select count(*)::integer from public.contracts
      where org_id = v_org and deleted_at is null
        and (status = 'expiring'
             or (status = 'active'
                 and end_date >= current_date
                 and end_date <= current_date + 30))),
    (select count(*)::integer from public.maintenance_requests
      where org_id = v_org and deleted_at is null
        and status in ('open', 'assigned', 'in_progress')),
    (select count(*)::integer from public.units
      where org_id = v_org and deleted_at is null
        and status = 'vacant' and vacant_since <= current_date - 30);
end
$fn$;

revoke all on function public.dashboard_queue_counts() from public, anon;
grant execute on function public.dashboard_queue_counts() to authenticated, service_role;

-- ── Band 2 · the money total per money-bearing queue row (manager+) ──────────
--
-- The three queue rows that carry money: bounced cheques, overdue rent, and
-- cheques ready to deposit. Manager+ only — the total is the financial surface
-- §8.1 keeps off the staff view — and the gate is restated in the body because a
-- definer reads past the RLS that would otherwise apply it. Summed in baisa.
create or replace function public.dashboard_queue_totals()
returns table (
  bounced_baisa          bigint,
  overdue_baisa          bigint,
  ready_to_deposit_baisa bigint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org uuid := app.current_org_id();
begin
  if v_org is null or not app.has_product_role('property', 'manager') then
    raise exception 'not permitted to read dashboard totals for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  -- sum() over bigint returns numeric; the declared return is bigint, so each is
  -- cast back explicitly (a partial baisa cannot exist, so no precision is lost).
  return query
  select
    (select coalesce(sum(amount_baisa), 0)::bigint from public.cheques
      where org_id = v_org and deleted_at is null and status = 'bounced'),
    (select coalesce(sum(amount_baisa - amount_paid_baisa), 0)::bigint from public.rent_charges
      where org_id = v_org and deleted_at is null and status = 'overdue'),
    (select coalesce(sum(amount_baisa), 0)::bigint from public.cheques
      where org_id = v_org and deleted_at is null
        and status = 'pending' and due_date <= current_date);
end
$fn$;

revoke all on function public.dashboard_queue_totals() from public, anon;
grant execute on function public.dashboard_queue_totals() to authenticated, service_role;

-- ── Band 4 · upcoming, the next N days grouped by day (manager+) ─────────────
--
-- One row per day in the window that has any activity, with the cheque / contract
-- / rent breakdown §8.1 shows. Read live so it reflects resolved work at once.
-- Manager+ only: Band 4 is not part of the staff view.
--
-- p_building_id is the global building filter (§8.1 "filters apply to all four
-- bands"). It is the office's OWN building, but it is still never trusted from the
-- argument: every source is already scoped to org_id = app.current_org_id(), so a
-- foreign building id simply matches none of this organisation's rows and the list
-- comes back empty rather than reaching across the boundary. p_days is an integer
-- and p_building_id an org-local id; the organisation itself is always the
-- session's, never an argument. (This is why the catalogue's id-taking probe names
-- dashboard-aggregates.test.ts as its hand-written foreign-scope probe.)
create or replace function public.dashboard_upcoming(
  p_days        integer default 30,
  p_building_id uuid    default null
)
returns table (
  on_date             date,
  cheque_count        integer,
  cheque_baisa        bigint,
  contract_ends_count integer,
  rent_count          integer,
  rent_baisa          bigint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org uuid := app.current_org_id();
  v_end date := current_date + greatest(coalesce(p_days, 30), 0);
begin
  if v_org is null or not app.has_product_role('property', 'manager') then
    raise exception 'not permitted to read the dashboard upcoming list for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  return query
  -- The building filter, resolved once to the set of this org's contract ids in
  -- the named building (cheques and rent charges carry only contract_id). Null
  -- building means every contract of the org.
  with scoped_contracts as (
    select c.id
      from public.contracts c
      join public.units u on u.id = c.unit_id and u.deleted_at is null
     where c.org_id = v_org and c.deleted_at is null
       and (p_building_id is null or u.building_id = p_building_id)
  ),
  ch as (
    select due_date as d, count(*)::integer as cnt,
           coalesce(sum(amount_baisa), 0)::bigint as baisa
      from public.cheques
     where org_id = v_org and deleted_at is null
       and status in ('pending', 'deposited')
       and due_date between current_date and v_end
       and (p_building_id is null or contract_id in (select id from scoped_contracts))
     group by due_date
  ),
  ct as (
    select c.end_date as d, count(*)::integer as cnt
      from public.contracts c
      join public.units u on u.id = c.unit_id and u.deleted_at is null
     where c.org_id = v_org and c.deleted_at is null
       and c.status in ('active', 'expiring')
       and c.end_date between current_date and v_end
       and (p_building_id is null or u.building_id = p_building_id)
     group by c.end_date
  ),
  rc as (
    select due_date as d, count(*)::integer as cnt,
           coalesce(sum(amount_baisa - amount_paid_baisa), 0)::bigint as baisa
      from public.rent_charges
     where org_id = v_org and deleted_at is null
       and status in ('upcoming', 'due', 'partially_paid')
       and due_date between current_date and v_end
       and (p_building_id is null or contract_id in (select id from scoped_contracts))
     group by due_date
  ),
  days as (
    select d from ch
    union select d from ct
    union select d from rc
  )
  select days.d,
         coalesce(ch.cnt, 0)::integer, coalesce(ch.baisa, 0)::bigint,
         coalesce(ct.cnt, 0)::integer,
         coalesce(rc.cnt, 0)::integer, coalesce(rc.baisa, 0)::bigint
    from days
    left join ch on ch.d = days.d
    left join ct on ct.d = days.d
    left join rc on rc.d = days.d
   order by days.d;
end
$fn$;

revoke all on function public.dashboard_upcoming(integer, uuid) from public, anon;
grant execute on function public.dashboard_upcoming(integer, uuid) to authenticated, service_role;

-- ── schedule the refresh in-database when pg_cron is present (§13, §14 r11) ───
-- Guarded so the migration still applies without the extension, where the
-- Vercel-cron route drives the same function. cron.schedule upserts by job name.
do $do$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    begin
      perform cron.schedule(
        'lucent-dashboard-refresh',
        '*/15 * * * *',
        'select public.refresh_dashboard_metrics();'
      );
    exception when others then
      raise notice 'pg_cron present but scheduling failed: %', sqlerrm;
    end;
  else
    raise notice 'pg_cron not installed; drive refresh_dashboard_metrics() from the app cron route';
  end if;
end
$do$;

-- Populate every existing organisation once, so the dashboard has data the
-- moment this migration reaches an already-seeded instance. On a fresh database
-- there are no organisations yet and this is a harmless no-op; the cron/route
-- fills the table on its first run after seeding.
select public.refresh_dashboard_metrics();

-- Re-run 0006's whole self-check with the two new tables and four new functions
-- in the catalogue: forced RLS and a policy on both tables, no table-wide write
-- grant, every definer function has PUBLIC execute revoked and a pinned
-- search_path, and no client-readable matview exists (there is none).
select public.assert_security_invariants();
