-- 0016_dashboard_grants_hardening.sql
--
-- Follows 0015 (step-6 dashboard). Three things, all of which must reach LIVE
-- because 0015 is already applied there:
--
--   1. LEAST PRIVILEGE on three tables. 0015 created
--      public.dashboard_org_metrics and public.dashboard_metric_daily and granted
--      the column-SELECT the dashboard reads, but — unlike every other table in
--      this schema (0006's grant loop) — it never ran
--      `revoke all ... from anon, authenticated` first. So on a hosted Supabase
--      project both tables still carry the TRUNCATE / TRIGGER / REFERENCES /
--      MAINTAIN that a new public table inherits from the project's default
--      privileges. TRUNCATE ignores row-level security, so a direct-Postgres
--      client role could truncate another organisation's metrics. This revokes
--      everything and re-grants only the column-SELECT 0015 intended.
--
--      The extended self-check below then surfaced a THIRD table with the exact
--      same omission: public.payment_allocations (0014) also granted column-SELECT
--      without the preceding revoke, so it too carries anon/authenticated TRUNCATE
--      and TRIGGER on live. It is stripped and re-granted here on the same footing
--      — which is the self-check earning its keep the moment it was widened.
--
--   2. THE SELF-CHECK LEARNS THE CLASS. assert_security_invariants() (0006) failed
--      only on a table-wide INSERT/UPDATE to authenticated. It is re-created here
--      to also fail on TRUNCATE or TRIGGER held by anon or authenticated, and on
--      INSERT/UPDATE held by anon, so this inherited-default class cannot recur.
--      DELETE stays uncovered on purpose (it is an RLS-gated whole-row grant this
--      schema hands out deliberately); the one anon exception, leads.insert, is
--      named. Re-created rather than patched because a live Postgres function can
--      only change through a migration that carries its whole body.
--
--   3. TWO SMALL BAND-1 CORRECTIONS carried in the refresh (§8.1):
--        • "Due this week" now spans 7 days (today..today+6), matching the 7-point
--          due-week sparkline, where it previously spanned 8 (today..today+7).
--        • A new precomputed figure, collected_last_month_to_date_baisa, lets the
--          "collected this month" card compare month-to-date against last month to
--          the SAME day, not against a full prior month (unfair past the 1st).
--
-- The order matters: add the column, fix the grants (the grant list names the new
-- column), re-create the two functions, then refresh every org and run the
-- extended self-check last so it sees the revoked grants and passes.

-- 1a. the like-for-like column (idempotent) ──────────────────────────────────
alter table public.dashboard_org_metrics
  add column if not exists collected_last_month_to_date_baisa bigint not null default 0;

-- 1b. strip the inherited defaults, re-grant only the column-SELECT ───────────
revoke all on public.dashboard_org_metrics  from anon, authenticated;
revoke all on public.dashboard_metric_daily from anon, authenticated;

grant select (
  org_id,
  collected_this_month_baisa, collected_last_month_baisa, collected_prev_year_month_baisa,
  collected_last_month_to_date_baisa,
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

-- 1c. the same fix for payment_allocations (0014 had the identical omission) ───
revoke all on public.payment_allocations from anon, authenticated;
grant select (
  id, org_id, payment_id, rent_charge_id, amount_baisa, deleted_at, created_at
) on public.payment_allocations to authenticated;
grant all on public.payment_allocations to service_role;

-- 3. refresh, re-created with the 7-day window and the last-month-to-date figure ─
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
  v_last_month_start date := (date_trunc('month', current_date) - interval '1 month')::date;

  v_collected_month      bigint;
  v_collected_last_month bigint;
  v_collected_prev_year  bigint;
  v_collected_last_month_to_date bigint;
  v_lm_same_day          date;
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

    -- Band 1 · Collected LAST MONTH TO THE SAME DAY, a fair like-for-like basis
    -- for the collected-this-month delta (which is itself month-to-date). Capped
    -- at last month's final day so a 31st never spills into this month (§8.1).
    v_lm_same_day := least(
      v_last_month_start + (current_date - v_month_start),
      v_month_start - 1
    );
    select coalesce(sum(amount_baisa), 0) into v_collected_last_month_to_date
      from public.payments
     where org_id = v_org.id and deleted_at is null
       and received_at >= v_last_month_start
       and received_at <  (v_lm_same_day + 1);

    -- Band 1 · Due this week: open cheques + owing rent charges, next 7 days.
    select
      (select count(*) from public.cheques
        where org_id = v_org.id and deleted_at is null
          and status in ('pending', 'deposited')
          and due_date between current_date and current_date + 6)
      + (select count(*) from public.rent_charges
          where org_id = v_org.id and deleted_at is null
            and status in ('due', 'overdue', 'partially_paid')
            and due_date between current_date and current_date + 6),
      (select coalesce(sum(amount_baisa), 0) from public.cheques
        where org_id = v_org.id and deleted_at is null
          and status in ('pending', 'deposited')
          and due_date between current_date and current_date + 6)
      + (select coalesce(sum(amount_baisa - amount_paid_baisa), 0) from public.rent_charges
          where org_id = v_org.id and deleted_at is null
            and status in ('due', 'overdue', 'partially_paid')
            and due_date between current_date and current_date + 6)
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
      collected_last_month_to_date_baisa,
      outstanding_baisa, outstanding_prev_baisa,
      occupied_units, total_units, occupied_units_prev,
      due_week_count, due_week_baisa,
      collections_series, occupancy_series, occupancy_series_approximated,
      income_by_building, due_week_series, refreshed_at
    ) values (
      v_org.id,
      v_collected_month, v_collected_last_month, v_collected_prev_year,
      v_collected_last_month_to_date,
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
      collected_last_month_to_date_baisa = excluded.collected_last_month_to_date_baisa,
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

-- service_role only, exactly as 0015 (create-or-replace preserves the ACL; this
-- restates it so an environment that resets it on replace stays closed).
revoke all on function public.refresh_dashboard_metrics(uuid) from public, anon, authenticated;
grant execute on function public.refresh_dashboard_metrics(uuid) to service_role;

-- 2. the extended self-check ─────────────────────────────────────────────────
create or replace function public.assert_security_invariants() returns void
language plpgsql
volatile
set search_path = public, pg_temp
as $do$
declare
  v_unprotected text;
  v_policyless  text;
  v_matviews    text;
  v_apprels     text;
  v_wideopen    text;
  v_definers    text;
  v_ladder      text;
begin
  -- The environmental assumption at the top of this file, asserted rather than
  -- hoped for. Every app.* helper is security definer and every view here and
  -- in 0007 is security_invoker = false, so both run as the role that owns
  -- them, and both are correct only while that role bypasses row security. If
  -- this schema is ever created by an ordinary role, the helpers stop seeing
  -- the users and org_products rows they resolve identity from and the owner
  -- portal views stop seeing the buildings they adjust — every query quietly
  -- returns a different number of rows. Fail here instead, at the one moment
  -- somebody is watching.
  if not exists (
    select 1 from pg_roles r
     where r.rolname = current_user
       and (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception
      'schema owner % neither bypasses row security nor is a superuser: the app.* definer helpers and the security_invoker = false views cannot work',
      current_user;
  end if;

  -- ── every check below covers BOTH schemas, not just public (R6-5) ─────────
  --
  -- All of these read `n.nspname = 'public'` once, and the 355-test catalogue
  -- suite keyed on public in the same way, so between them the two layers could
  -- not see a relation in schema `app` AT ALL. Line 83 of this file grants
  -- `usage on schema app to authenticated`, which means a client token can
  -- reach anything put there by name.
  --
  -- Proven: a table app.zz_shadow with civil_id and secret columns, with
  -- select/insert/update granted to authenticated, passed this function and
  -- passed all 355 tests. Nothing in this file said a table may not live in
  -- `app` — it just happened that none did, and "no defect has been written yet"
  -- is not a control. `app` is where the authorisation helpers live and the one
  -- schema whose contents are trusted by every policy in this file, which makes
  -- it the worst place for an unpoliced relation to appear.
  --
  -- Naming both schemas rather than banning relations in `app` outright: a
  -- helper table in `app` is a legitimate thing to want one day, and this way it
  -- arrives carrying forced row level security, a policy and column-named
  -- grants like every other table here, instead of being refused.
  select string_agg(n.nspname || '.' || c.relname, ', ' order by n.nspname || '.' || c.relname)
    into v_unprotected
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'app')
     and c.relkind in ('r', 'p')
     and not (c.relrowsecurity and c.relforcerowsecurity);

  if v_unprotected is not null then
    raise exception 'tables without forced row level security: %', v_unprotected;
  end if;

  select string_agg(n.nspname || '.' || c.relname, ', ' order by n.nspname || '.' || c.relname)
    into v_policyless
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'app')
     and c.relkind in ('r', 'p')
     and not exists (select 1 from pg_policy p where p.polrelid = c.oid);

  if v_policyless is not null then
    raise exception 'tables with row level security and no policy: %', v_policyless;
  end if;

  select string_agg(n.nspname || '.' || c.relname, ', ' order by n.nspname || '.' || c.relname)
    into v_matviews
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'app')
     and c.relkind = 'm'
     and (has_table_privilege('anon', c.oid, 'select')
          or has_table_privilege('authenticated', c.oid, 'select'));

  if v_matviews is not null then
    raise exception
      'materialised views readable by a client role, which no policy can scope: %',
      v_matviews;
  end if;

  -- ── and nothing in `app` is reachable by a client role at all ─────────────
  --
  -- The three checks above cover relkind 'r', 'p' and 'm'. A VIEW is none of
  -- those, and a view in `app` would be the same finding wearing a different
  -- relkind: this schema's objects are all owned by the role that bypasses row
  -- security, and a view is `security_invoker = false` by default, so
  -- `create view app.zz_shadow as select * from public.owners` plus one grant is
  -- a complete, silent bypass of every policy in this file.
  --
  -- `app` is a schema of FUNCTIONS. authenticated needs `usage` on it to call
  -- them and needs nothing else, so the invariant is the simple one — no client
  -- role holds any privilege on any relation here, whatever its relkind. The
  -- public views this schema does publish (0007's owner and tenant portal
  -- views) live in `public`, where the rest of the file can see them.
  select string_agg(c.relname, ', ' order by c.relname)
    into v_apprels
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'app'
     and c.relkind in ('r', 'p', 'm', 'v', 'f')
     -- has_table_privilege() answers false when the privilege is held column by
     -- column, so `grant select (civil_id) on app.x to authenticated` migrated
     -- cleanly past the first version of this check. Here, unlike the
     -- table-wide-grant check below, a column grant is exactly as fatal as a
     -- table one, so both questions have to be asked.
     and (has_table_privilege('anon', c.oid, 'select')
          or has_table_privilege('authenticated', c.oid, 'select')
          or has_table_privilege('anon', c.oid, 'insert')
          or has_table_privilege('authenticated', c.oid, 'insert')
          or has_table_privilege('anon', c.oid, 'update')
          or has_table_privilege('authenticated', c.oid, 'update')
          or has_table_privilege('anon', c.oid, 'delete')
          or has_table_privilege('authenticated', c.oid, 'delete')
          or has_any_column_privilege('anon', c.oid, 'select')
          or has_any_column_privilege('authenticated', c.oid, 'select')
          or has_any_column_privilege('anon', c.oid, 'insert')
          or has_any_column_privilege('authenticated', c.oid, 'insert')
          or has_any_column_privilege('anon', c.oid, 'update')
          or has_any_column_privilege('authenticated', c.oid, 'update'));

  if v_apprels is not null then
    raise exception
      'relations in schema app reachable by a client role: %. app holds the authorisation helpers every policy in this file trusts; it holds no data a client reads.',
      v_apprels;
  end if;

  -- ── the check that stops this file's oldest defect from coming back ──────
  --
  -- Postgres checks grants BEFORE policies, so a table-wide
  -- `grant insert, update on X to authenticated` makes every column of X
  -- writable from a browser token no matter what the policy on X says — and the
  -- policy never runs to find out. Four rounds of auditing found the same defect
  -- in six different places, every time as "the policy was repaired and the
  -- grant behind it was left open": the trigger-maintained counters, the portal
  -- membership pointers, the numbering counters, the attribution columns, the
  -- workflow fields a portal policy claims to pin, and users.id.
  --
  -- Reviewing each write grant once fixes today. This fails the migration in
  -- build steps 2 to 14, when nobody is reading the conversation that produced
  -- the six, and when the natural way to add a table is to copy the shortest
  -- grant line above it.
  --
  -- has_table_privilege() is exactly the right test and not an approximation of
  -- one: it answers for the TABLE-level privilege only and returns false when
  -- the privilege is held column by column, which is the distinction being
  -- asserted. (has_any_column_privilege() is the function that conflates them.)
  --
  -- SELECT is deliberately not checked here. Withholding a readable column is a
  -- different decision with a different reason each time — §15's PII list, the
  -- office's private notes, Lucent's commercial terms — and those are argued
  -- one at a time above and re-asserted by the isolation suite. A column
  -- somebody can WRITE without being its author has no such case to make.
  -- Round 5 widened this from authenticated-insert/update to the whole class of
  -- table-wide client privileges no policy can narrow, because 0015 shipped two
  -- new public tables (dashboard_org_metrics, dashboard_metric_daily) to live
  -- still carrying the TRUNCATE / TRIGGER (and REFERENCES / MAINTAIN) that a new
  -- table inherits from Supabase's default privileges: it granted column-SELECT
  -- but never ran the `revoke all ... from anon, authenticated` every other
  -- table here runs first. TRUNCATE ignores RLS, so a direct-Postgres client
  -- role holding it could wipe another org's metrics. Not reachable through
  -- PostgREST, but a real least-privilege breach, and the class recurs the next
  -- time someone adds a table and copies the shortest grant line above it.
  --
  -- TRUNCATE and TRIGGER are never a client's on any table in this schema, so
  -- they are checked for both roles with no exception. INSERT and UPDATE keep
  -- their round-4 coverage and gain anon. DELETE is deliberately NOT checked:
  -- it is a whole-row privilege a DELETE policy fully governs, and this schema
  -- grants it table-wide on purpose (building_owners, notifications,
  -- user_product_roles), so failing on it would fail a correct design. The two
  -- deliberate table-wide client grants that DO survive here are named: leads
  -- takes an anon INSERT (the marketing form, 0001).
  select string_agg(n.nspname || '.' || c.relname, ', ' order by n.nspname || '.' || c.relname)
    into v_wideopen
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'app')
     and c.relkind in ('r', 'p')
     and (
          has_table_privilege('anon', c.oid, 'truncate')
       or has_table_privilege('authenticated', c.oid, 'truncate')
       or has_table_privilege('anon', c.oid, 'trigger')
       or has_table_privilege('authenticated', c.oid, 'trigger')
       or has_table_privilege('authenticated', c.oid, 'insert')
       or has_table_privilege('authenticated', c.oid, 'update')
       or has_table_privilege('anon', c.oid, 'update')
       or (has_table_privilege('anon', c.oid, 'insert')
           and (n.nspname || '.' || c.relname) <> 'public.leads')
     );

  if v_wideopen is not null then
    raise exception
      'a client role holds a table-wide write or maintenance privilege (insert/update/truncate/trigger) that no policy can narrow: %. Name the columns a client authors, or revoke the inherited default. The only sanctioned table-wide client grants are leads.insert to anon and the RLS-gated deletes (building_owners, notifications, user_product_roles).',
      v_wideopen;
  end if;

  -- ── the first of round 5's two NEW shapes ─────────────────────────────────
  --
  -- Rounds 1 to 4 all had one shape: a table-wide grant standing behind a
  -- repaired policy, which the check above now catches permanently. Round 5's
  -- findings were not that shape at all. The first of the two:
  --
  --   A NEW OBJECT CREATED WITHOUT THE REVOKE EVERY OLDER OBJECT OF ITS KIND
  --   CARRIES.
  --
  -- 0003 revokes PUBLIC execute on all ten of its definer functions. Round 4
  -- then made public.sync_building_unit_counts() and public.sync_contract_balance()
  -- SECURITY DEFINER and added no revoke at all, so both kept `create function`'s
  -- default EXECUTE to PUBLIC — and app.record_audit_row() got the same through
  -- the blanket `grant execute on all functions in schema app`. A tenant portal
  -- token attached all three to a temp-table trigger and performed cross-org
  -- writes into another organisation's buildings.total_units and
  -- contracts.balance_baisa, and forged rows into that organisation's audit_log
  -- under an entity_type of its own choosing.
  --
  -- The rule this asserts: a SECURITY DEFINER function runs as its owner, so
  -- PUBLIC execute on one is a standing offer of the owner's privileges to every
  -- role in the cluster. Nothing in `public` or `app` may carry it.
  --
  -- Only our two schemas. auth, storage, extensions, graphql and the rest belong
  -- to Supabase, ship definer functions of their own, and are not this file's to
  -- police — failing the migration over them would fail every deploy.
  --
  -- proacl is NULL for a function nobody has touched, which does NOT mean "no
  -- grants": it means the built-in default, which for a function INCLUDES PUBLIC.
  -- acldefault() is what turns that NULL into the ACL it stands for, and reading
  -- proacl without it is how a default-open function reads as closed. Grantee 0
  -- is PUBLIC.
  select string_agg(sig, ', ' order by sig)
    into v_definers
    from (
      select distinct p.oid::regprocedure::text as sig
        from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        cross join lateral aclexplode(
          coalesce(p.proacl, acldefault('f', p.proowner))
        ) as a
       where p.prosecdef
         and n.nspname in ('public', 'app')
         and a.grantee = 0
         and a.privilege_type = 'EXECUTE'
         -- An EVENT trigger function is the one shape that is genuinely
         -- unreachable, and the reason is worth stating because the neighbouring
         -- case is the opposite. A function returning `trigger` is NOT excluded
         -- here: EXECUTE is what CREATE TRIGGER checks, any role may create a
         -- temp table, and that is how a tenant token once drove
         -- sync_contract_balance() across organisations. CREATE EVENT TRIGGER is
         -- superuser-only, so the same move does not exist for `event_trigger`,
         -- and neither kind can be called directly.
         --
         -- Without this, Supabase's own rls_auto_enable() — installed by the
         -- project's "automatic RLS" setting, owned by postgres, PUBLIC execute
         -- by default — fails this check and takes the whole migration with it.
         and p.prorettype <> 'pg_catalog.event_trigger'::regtype
    ) s;

  if v_definers is not null then
    raise exception
      'security definer functions still executable by PUBLIC, which offers the owner''s rights to every role: %. Add an explicit revoke beside each one.',
      v_definers;
  end if;

  -- ── the second of round 5's two NEW shapes ────────────────────────────────
  --
  --   A NARROWING THAT KEPT AN `or app.has_org_role('owner')` ESCAPE HATCH
  --   STANDING BESIDE IT.
  --
  -- Round 4 moved portal invitations off the org-wide ladder onto the property
  -- one and left that disjunct in place. app.max_org_role() ranks a user by the
  -- highest role they hold on ANY product the office runs, so the disjunct IS
  -- the org-wide ladder: a user whose only role was ('daycare', 'owner')
  -- satisfied it, minted an owner_portal invitation pointing at a property
  -- landlord, redeemed it, and read that landlord's income, units, expenses and
  -- buildings. The narrowing narrowed nothing on the path it was written for.
  --
  -- A portal identity reaches a CUSTOMER'S own records — not the office's
  -- settings, not its billing, which is what §2 and §7 give the org owner. So no
  -- helper on a portal code path may consult the org-wide ladder, and this walks
  -- the call graph out of the portal roots to prove it rather than trusting a
  -- reading of the six functions involved.
  --
  -- The roots are the entry points a portal identity is resolved or minted
  -- through. Names that do not exist yet are simply absent from the walk, which
  -- is what lets the same function be called at the foot of 0006 (before 0007
  -- creates app.can_read_owner_scope) and again afterwards.
  --
  -- The edge is "the body of A mentions the name of B", which over-approximates:
  -- it will follow a name that appears in a comment or a string. Over-
  -- approximating is the right direction for a check whose failure mode is a
  -- customer's records — it can only ever walk too far, never stop short.
  with recursive roots as (
    select p.oid
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'app'
       and p.proname = any (array[
         'can_reach_portal_invitation',
         'owner_ids_for_current_user', 'owner_id_for_current_user',
         'owned_building_ids',
         'tenant_ids_for_current_user', 'tenant_id_for_current_user',
         'tenant_contract_ids', 'tenant_unit_ids', 'tenant_building_ids',
         'portal_org_ids', 'portal_product_is_writable',
         'tenant_can_read_utility_bill',
         'document_visible_to_tenant', 'document_visible_to_owner',
         'can_read_owner_scope'
       ])
  ),
  reached as (
    select oid from roots
    union
    select callee.oid
      from reached r
      join pg_catalog.pg_proc caller on caller.oid = r.oid
      -- ── the walk has to be able to leave its own schema (R6-4) ────────────
      --
      -- This join used to read `callee.pronamespace = caller.pronamespace`, so
      -- the walk could never step out of `app`. That is not a narrower version
      -- of the check — it is a hole shaped like the defect the check exists to
      -- catch: a portal root routed through ONE public. definer helper that
      -- consults app.has_org_role() passed this assertion cleanly. The check
      -- written to stop R5-1b would not have caught R5-1b had the disjunct lived
      -- one schema over, and "one schema over" is the ordinary place for a
      -- helper that reads a public table.
      --
      -- Both of our schemas, and only ours, for the same reason the definer
      -- check above names both: auth, storage, extensions and graphql belong to
      -- Supabase, and following proname matches into pg_catalog would walk the
      -- entire built-in call graph on every migration.
      join pg_catalog.pg_proc callee on callee.oid <> caller.oid
      join pg_catalog.pg_namespace cn on cn.oid = callee.pronamespace
     where cn.nspname in ('public', 'app')
       and caller.prosrc ~ ('\m' || callee.proname || '\M')
  )
  select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text)
    into v_ladder
    from reached x
    join pg_catalog.pg_proc p on p.oid = x.oid
   where p.prosrc ~ '\m(has_org_role|max_org_role)\M';

  if v_ladder is not null then
    raise exception
      'these helpers are reachable from a portal code path and consult the org-wide ladder: %. A portal identity reaches a customer''s own records, so it answers to the product ladder and to nothing else.',
      v_ladder;
  end if;
end
$do$;

revoke all on function public.assert_security_invariants() from public, anon, authenticated;

-- Repopulate every organisation with the corrected figures (idempotent, §14 r11)
-- and prove the invariants hold with the two dashboard tables now stripped back.
select public.refresh_dashboard_metrics();
select public.assert_security_invariants();
