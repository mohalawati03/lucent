-- ROLLBACK for 0056_rental_completeness.sql
--
-- Run BY HAND, only if 0056 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- RESTORED VERBATIM: public.generate_notifications (0024),
-- public.sync_building_unit_counts, public.refresh_dashboard_metrics and
-- public.dashboard_queue_counts (0051), public.take_unit_snapshot (0053), and
-- 0051's units_sync_building_counts_upd trigger.
--
-- DROPPED: app.is_income_source, app.days_phrase,
-- public.generate_recurring_expenses, and the columns 0056 added — tenants
-- cr_number / cr_expiry_date; contracts licence_number, licence_expiry_date,
-- permitted_activity, signage_rights, fit_out_until; units permit_number /
-- permit_expiry_date; expenses recurrence / recurs_until /
-- recurrence_parent_id. Recurring occurrences already written stay as
-- ordinary expenses (their link to the template is what is dropped).
--
-- BEFORE RUNNING: deploy app code from before 0056 (it reads these columns),
-- and remove the generate_recurring_expenses call from
-- apps/app/src/app/api/cron/contract-transitions/route.ts.
--
-- 0055 (new enum values) has no rollback: Postgres cannot drop an enum value,
-- and an unused value is harmless. Units already given one of the new types
-- must be changed back to an older type by hand first if 0055's values are to
-- be retired by recreating the type.

begin;


create or replace function public.generate_notifications()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_cheque_due_7   bigint := 0;
  v_cheque_due_1   bigint := 0;
  v_cheque_bounced bigint := 0;
  v_contract_exp   bigint := 0;
  v_unit_vacant    bigint := 0;
  v_maintenance    bigint := 0;
  v_payment        bigint := 0;
begin
  -- Trigger 1: cheque due in 7 days.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select c.org_id, r.id, 'cheque_due',
         'Cheque due in 7 days', 'شيك مستحق خلال 7 أيام',
         'Cheque ' || c.cheque_number || ' is due on ' || c.due_date,
         'الشيك ' || c.cheque_number || ' مستحق بتاريخ ' || c.due_date,
         'cheque', c.id,
         'cheque_due:' || c.id || ':7d'
    from public.cheques c
    join public.user_product_roles upr
      on upr.org_id = c.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = c.org_id and r.is_active
   where c.deleted_at is null
     and c.status in ('pending', 'deposited')
     and c.due_date = current_date + 7
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_cheque_due_7 = row_count;

  -- Trigger 2: cheque due tomorrow.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select c.org_id, r.id, 'cheque_due',
         'Cheque due tomorrow', 'شيك مستحق غدا',
         'Cheque ' || c.cheque_number || ' is due on ' || c.due_date,
         'الشيك ' || c.cheque_number || ' مستحق بتاريخ ' || c.due_date,
         'cheque', c.id,
         'cheque_due:' || c.id || ':1d'
    from public.cheques c
    join public.user_product_roles upr
      on upr.org_id = c.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = c.org_id and r.is_active
   where c.deleted_at is null
     and c.status in ('pending', 'deposited')
     and c.due_date = current_date + 1
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_cheque_due_1 = row_count;

  -- Trigger 3: cheque bounced. Recent window bounds the scan; dedupe_key makes
  -- correctness independent of the window (a bounce is announced exactly once).
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select c.org_id, r.id, 'cheque_bounced',
         'Cheque bounced', 'شيك مرتجع',
         'Cheque ' || c.cheque_number || ' has bounced',
         'الشيك ' || c.cheque_number || ' ارتد',
         'cheque', c.id,
         'cheque_bounced:' || c.id
    from public.cheques c
    join public.user_product_roles upr
      on upr.org_id = c.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = c.org_id and r.is_active
   where c.deleted_at is null
     and c.status = 'bounced'
     and c.bounced_at is not null
     and c.bounced_at >= now() - interval '7 days'
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_cheque_bounced = row_count;

  -- Trigger 4: contract expiring at 60 / 30 / 7 days. One insert; the stage the
  -- row is at drives both the message and the dedupe suffix, so each stage is a
  -- distinct once-only notification.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select c.org_id, r.id, 'contract_expiring',
         'Contract expiring in ' || c.stage || ' days',
         'عقد ينتهي خلال ' || c.stage || ' أيام',
         'Contract ' || c.contract_number || ' expires on ' || c.end_date,
         'العقد ' || c.contract_number || ' ينتهي بتاريخ ' || c.end_date,
         'contract', c.id,
         'contract_expiring:' || c.id || ':' || c.stage || 'd'
    from (
      select ct.id, ct.org_id, ct.contract_number, ct.end_date,
             case ct.end_date - current_date
               when 60 then 60 when 30 then 30 when 7 then 7 end as stage
        from public.contracts ct
       where ct.deleted_at is null
         and ct.status in ('active', 'expiring')
         and ct.end_date in (current_date + 60, current_date + 30, current_date + 7)
    ) c
    join public.user_product_roles upr
      on upr.org_id = c.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = c.org_id and r.is_active
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_contract_exp = row_count;

  -- Trigger 5: unit vacant beyond 30 days. vacant_since is in the dedupe key so a
  -- unit that is re-let and falls vacant again earns a fresh notification.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select u.org_id, r.id, 'unit_vacant',
         'Unit vacant over 30 days', 'وحدة شاغرة لأكثر من 30 يوما',
         'Unit ' || u.unit_number || ' has been vacant since ' || u.vacant_since,
         'الوحدة ' || u.unit_number || ' شاغرة منذ ' || u.vacant_since,
         'unit', u.id,
         'unit_vacant:' || u.id || ':' || u.vacant_since
    from public.units u
    join public.user_product_roles upr
      on upr.org_id = u.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = u.org_id and r.is_active
   where u.deleted_at is null
     and u.status = 'vacant'
     and u.vacant_since is not null
     and u.vacant_since <= current_date - 30
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_unit_vacant = row_count;

  -- Trigger 6: maintenance request raised. Recent window bounds the scan.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select m.org_id, r.id, 'maintenance_raised',
         'New maintenance request', 'طلب صيانة جديد',
         m.title, m.title,
         'maintenance', m.id,
         'maintenance_raised:' || m.id
    from public.maintenance_requests m
    join public.user_product_roles upr
      on upr.org_id = m.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = m.org_id and r.is_active
   where m.deleted_at is null
     and m.created_at >= now() - interval '7 days'
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_maintenance = row_count;

  -- Trigger 7: payment received. Recent window bounds the scan.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select p.org_id, r.id, 'payment_received',
         'Payment received', 'تم استلام دفعة',
         'Receipt ' || p.receipt_number,
         'إيصال ' || p.receipt_number,
         'payment', p.id,
         'payment_received:' || p.id
    from public.payments p
    join public.user_product_roles upr
      on upr.org_id = p.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = p.org_id and r.is_active
   where p.deleted_at is null
     and p.created_at >= now() - interval '7 days'
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_payment = row_count;

  return jsonb_build_object(
    'cheque_due_7', v_cheque_due_7,
    'cheque_due_1', v_cheque_due_1,
    'cheque_bounced', v_cheque_bounced,
    'contract_expiring', v_contract_exp,
    'unit_vacant', v_unit_vacant,
    'maintenance_raised', v_maintenance,
    'payment_received', v_payment,
    'ran_at', now()
  );
end
$fn$;

revoke all on function public.generate_notifications() from public, anon, authenticated;
grant execute on function public.generate_notifications() to service_role;

create or replace function public.sync_building_unit_counts() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_ids uuid[];
  v_id  uuid;
begin
  if app.demo_cloning() then
    return null;
  end if;

  if tg_op = 'INSERT' then
    v_ids := array[new.building_id];
  elsif tg_op = 'DELETE' then
    v_ids := array[old.building_id];
  else
    v_ids := array[old.building_id, new.building_id];
  end if;

  foreach v_id in array v_ids loop
    update public.buildings b
       set total_units  = c.total,
           vacant_units = c.vacant
      from (
        select count(*) filter (where deleted_at is null and archived_at is null) as total,
               count(*) filter (where deleted_at is null and archived_at is null
                                  and status = 'vacant') as vacant
          from public.units
         where building_id = v_id
      ) c
     where b.id = v_id
       and (b.total_units, b.vacant_units) is distinct from (c.total::integer, c.vacant::integer);
  end loop;

  return null;
end
$fn$;

revoke all on function public.sync_building_unit_counts() from public, anon, authenticated;

drop trigger if exists units_sync_building_counts_upd on public.units;
create trigger units_sync_building_counts_upd
  after update on public.units
  for each row
  when (old.status is distinct from new.status
        or old.deleted_at is distinct from new.deleted_at
        or old.archived_at is distinct from new.archived_at
        or old.building_id is distinct from new.building_id)
  execute function public.sync_building_unit_counts();

create or replace function public.take_unit_snapshot(p_now timestamptz default now())
  returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_inserted integer;
begin
  if not app.is_billing_caller() then
    raise exception 'unit snapshots are a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  insert into public.unit_count_snapshots (org_id, counted_at, unit_count, archived_count, note)
  select o.id, p_now, coalesce(u.active, 0), coalesce(u.archived, 0), 'monthly'
    from public.organizations o
    left join (
      select org_id,
             count(*) filter (where archived_at is null)::integer     as active,
             count(*) filter (where archived_at is not null)::integer as archived
        from public.units
       where deleted_at is null
       group by org_id
    ) u on u.org_id = o.id
   where not exists (
     select 1
       from public.unit_count_snapshots s
      where s.org_id = o.id
        -- 0053: the client's month, not UTC's — a count taken at 00:00 in
        -- Muscat on the 1st (20:00 UTC the evening before) opens ITS month
        and date_trunc('month', s.counted_at at time zone 'Asia/Muscat')
          = date_trunc('month', p_now at time zone 'Asia/Muscat')
   );

  get diagnostics v_inserted = row_count;
  return v_inserted;
end
$fn$;

revoke all on function public.take_unit_snapshot(timestamptz) from public, anon;
grant execute on function public.take_unit_snapshot(timestamptz) to authenticated, service_role;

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

    -- Band 1 · Occupancy from live units. 0051: an ARCHIVED unit (sold or
    -- ended, kept for its record) is history, not stock, so it is neither a
    -- property the office manages nor a vacancy.
    select count(*) filter (where status = 'occupied'), count(*)
      into v_occupied, v_total
      from public.units
     where org_id = v_org.id and deleted_at is null and archived_at is null;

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

revoke all on function public.refresh_dashboard_metrics(uuid) from public, anon, authenticated;
grant execute on function public.refresh_dashboard_metrics(uuid) to service_role;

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
      where org_id = v_org and deleted_at is null and archived_at is null
        and status = 'vacant' and vacant_since <= current_date - 30);
end
$fn$;

revoke all on function public.dashboard_queue_counts() from public, anon;
grant execute on function public.dashboard_queue_counts() to authenticated, service_role;

-- Building totals as 0051 counted them (income sources back in).
update public.buildings b
   set total_units  = c.total,
       vacant_units = c.vacant
  from (
    select building_id,
           count(*) filter (where deleted_at is null and archived_at is null)::integer as total,
           count(*) filter (where deleted_at is null and archived_at is null
                              and status = 'vacant')::integer as vacant
      from public.units
     group by building_id
  ) c
 where b.id = c.building_id
   and (b.total_units, b.vacant_units) is distinct from (c.total, c.vacant);

drop function if exists public.generate_recurring_expenses(date, uuid);
drop function if exists app.days_phrase(integer, text);
drop function if exists app.is_income_source(public.unit_type);

drop index if exists public.expenses_recurrence_occurrence_idx;
drop index if exists public.expenses_recurring_templates_idx;
alter table public.expenses drop constraint if exists expenses_occurrence_does_not_recur;
alter table public.expenses drop constraint if exists expenses_recurs_until_after_start;
alter table public.expenses
  drop column if exists recurrence_parent_id,
  drop column if exists recurs_until,
  drop column if exists recurrence;

alter table public.units
  drop column if exists permit_expiry_date,
  drop column if exists permit_number;

alter table public.contracts drop constraint if exists contracts_fit_out_within_term;
alter table public.contracts
  drop column if exists fit_out_until,
  drop column if exists signage_rights,
  drop column if exists permitted_activity,
  drop column if exists licence_expiry_date,
  drop column if exists licence_number;

alter table public.tenants
  drop column if exists cr_expiry_date,
  drop column if exists cr_number;

select public.assert_security_invariants();

commit;
