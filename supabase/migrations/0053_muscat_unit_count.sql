-- 0053 · The monthly count at midnight, Muscat time
--
-- The Subscription, Cancellation & Refund Policy (Oct 2026) says units are
-- counted "on the 1st of each month at 00:00, Muscat time". Until now the
-- count ran at 01:00 UTC on the 1st — 05:00 in Muscat — and the database's
-- idea of a month was a UTC month. This makes the database's month the
-- client's month:
--
--   • take_unit_snapshot's once-a-month guard compares MUSCAT months, so a
--     count taken at 00:00 in Muscat on the 1st (20:00 UTC the evening before)
--     belongs to the month it opens, not to the UTC month it closes. The
--     function is 0051's, verbatim but for that comparison.
--   • admin_units_growth buckets by Muscat month for the same reason. 0043's
--     function, verbatim but for the bucket and the window.
--
-- The cron moves to 20:00 UTC daily (apps/app/vercel.json) and acts on the
-- 1st in Muscat, with the 2nd and 3rd as a catch-up for any office the 1st
-- missed — which cannot double-count, because the guard writes each office's
-- row once a month.
--
-- Invoices are untouched: they bill the latest count taken at or before the
-- moment they are raised (0051), and the renewal job runs at 06:00 Muscat.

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

create or replace function public.admin_units_growth(p_months integer default 12)
returns table (
  bucket_month date,
  units        bigint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  return query
  with latest as (
    select distinct on (s.org_id, date_trunc('month', s.counted_at at time zone 'Asia/Muscat'))
           s.org_id,
           date_trunc('month', s.counted_at at time zone 'Asia/Muscat')::date as m,
           s.unit_count
      from public.unit_count_snapshots s
      join public.organizations o on o.id = s.org_id
     where s.counted_at >= (date_trunc('month', now() at time zone 'Asia/Muscat')
                            - make_interval(months => greatest(p_months, 1) - 1)) at time zone 'Asia/Muscat'
       and not o.is_demo
     order by s.org_id, date_trunc('month', s.counted_at at time zone 'Asia/Muscat'), s.counted_at desc
  )
  select m, sum(unit_count)::bigint
    from latest
   group by m
   order by m;
end
$fn$;

revoke all on function public.admin_units_growth(integer) from public, anon;
grant execute on function public.admin_units_growth(integer) to authenticated, service_role;

select public.assert_security_invariants();
