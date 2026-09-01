-- 0010_contract_transitions.sql
--
-- Step 3, §8.3 / §14 rule 11: the daily, idempotent status transitions for
-- contracts and rent charges. No such job existed before this migration (the
-- only prior `expiring` references are the enum label and a partial index), so
-- "who is expiring" — a dashboard input in step 6 — would never have been true
-- without it.
--
-- The whole job is one SECURITY DEFINER function of four bounded UPDATEs. It is
-- the single source of truth: pg_cron calls it here (self-contained, runs even
-- if the web app is down), and the Vercel-cron route
-- apps/app/src/app/api/cron/contract-transitions/route.ts calls the same
-- function through the service role as a documented fallback. Running it twice
-- in a day changes nothing the second time — every predicate is on the status
-- it is leaving, so a row already moved is no longer selected.
--
-- It must be applied to the live database (the schema there is real and seeded).

create or replace function public.run_contract_transitions()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_expired  bigint;
  v_expiring bigint;
  v_due      bigint;
  v_overdue  bigint;
begin
  -- active / expiring -> expired, once the end date is behind us (§8.3). Taken
  -- first so a contract that ran out is never re-flagged "expiring" below.
  update public.contracts
     set status = 'expired'
   where status in ('active', 'expiring')
     and end_date < current_date
     and deleted_at is null;
  get diagnostics v_expired = row_count;

  -- active -> expiring, within 60 days of the end date (§8.3, §8.1 "at risk").
  update public.contracts
     set status = 'expiring'
   where status = 'active'
     and end_date <= current_date + 60
     and end_date >= current_date
     and deleted_at is null;
  get diagnostics v_expiring = row_count;

  -- upcoming -> due, once the due date has arrived. The daily job below only
  -- specifies due -> overdue, but a charge whose date has come is genuinely due,
  -- and leaving it "upcoming" would understate what is owed today. Ordered
  -- before the overdue pass so a charge whose date is already past lands in the
  -- right terminal state in one run.
  update public.rent_charges
     set status = 'due'
   where status = 'upcoming'
     and due_date <= current_date
     and deleted_at is null;
  get diagnostics v_due = row_count;

  -- due -> overdue, once the due date has passed (§8.3).
  update public.rent_charges
     set status = 'overdue'
   where status = 'due'
     and due_date < current_date
     and deleted_at is null;
  get diagnostics v_overdue = row_count;

  return jsonb_build_object(
    'expired', v_expired,
    'expiring', v_expiring,
    'due', v_due,
    'overdue', v_overdue,
    'ran_at', now()
  );
end
$fn$;

-- §14 rule 9 / the security invariants: a SECURITY DEFINER function must never
-- be executable by PUBLIC. Only the service role (the cron caller) may run it;
-- staff and portal roles have no business triggering an org-wide sweep.
revoke all on function public.run_contract_transitions() from public, anon, authenticated;
grant execute on function public.run_contract_transitions() to service_role;

-- Schedule it in-database when pg_cron is present. Guarded so the migration
-- still applies on an instance without the extension, where the Vercel-cron
-- route drives the same function instead. cron.schedule upserts by job name, so
-- re-running this migration re-points the one job rather than duplicating it.
do $do$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    begin
      perform cron.schedule(
        'lucent-contract-transitions',
        '5 0 * * *',
        'select public.run_contract_transitions();'
      );
    exception when others then
      raise notice 'pg_cron present but scheduling failed: %', sqlerrm;
    end;
  else
    raise notice 'pg_cron not installed; drive run_contract_transitions() from the app cron route';
  end if;
end
$do$;

-- Every migration from 0006 on ends here: the check fails the migration if this
-- file left a definer function executable by PUBLIC, a table without RLS, or a
-- grant widened past its column list.
select public.assert_security_invariants();
