-- ROLLBACK for 0053_muscat_unit_count.sql
--
-- Run BY HAND, only if 0053 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- RESTORED VERBATIM: public.take_unit_snapshot (0051) and
-- public.admin_units_growth (0043), both back to UTC months.
--
-- BEFORE RUNNING: put the unit-snapshots cron back to "0 1 1 * *" in
-- apps/app/vercel.json — with UTC months, a 20:00 UTC run on the last day of
-- a month would land in the month it closes and the next 1st would be skipped.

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
        and date_trunc('month', s.counted_at) = date_trunc('month', p_now)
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
    select distinct on (s.org_id, date_trunc('month', s.counted_at))
           s.org_id,
           date_trunc('month', s.counted_at)::date as m,
           s.unit_count
      from public.unit_count_snapshots s
      join public.organizations o on o.id = s.org_id
     where s.counted_at >= date_trunc('month', now())
                           - make_interval(months => greatest(p_months, 1) - 1)
       and not o.is_demo
     order by s.org_id, date_trunc('month', s.counted_at), s.counted_at desc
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
