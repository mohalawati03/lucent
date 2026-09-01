-- Lucent Property: short-term rental terms (phase 3, founder item #9).
--
-- Some apartments in Oman rent by the hour, the day or the week. Contracts gain
-- three new payment_frequency values — 'hourly', 'daily', 'weekly' — plus the
-- columns a short let needs: how many periods were booked (term_count) and, for
-- hourly lets, the check-in/check-out times. A short-term contract posts ONE
-- upfront charge (rate x count, exact bigint baisa) through the same
-- insert_contract_schedule RPC (0009), which needs no change: a charge is a
-- charge, so receipts, the ledger, the balance trigger and both portals inherit
-- the whole flow untouched.
--
-- WHY THE COLUMN BECOMES TEXT. payment_frequency was a true enum
-- (0003_platform_core.sql). Postgres cannot use a value added to an existing
-- enum inside the same transaction that added it, and the PGlite test harness
-- applies each migration file in exactly one transaction — so "alter type ...
-- add value" is banned here. The sanctioned pattern is text + a CHECK naming
-- the full vocabulary, which this file converts to. The old enum type remains
-- defined and unused, which is harmless (0003's create_enum_if_missing is a
-- no-op on re-run).
--
-- Idempotent throughout: guarded type change, add-column-if-not-exists,
-- drop-constraint-if-exists before re-add, and the view recreate + its
-- revoke-before-grant block re-run verbatim.

-- ── 1. the one dependent view comes down first ──────────────────────────────
-- public.owner_portal_units selects c.payment_frequency, which blocks the
-- column type change. It is recreated verbatim (step 5) after the change.

drop view if exists public.owner_portal_units;

-- ── 2. payment_frequency: enum -> text, default preserved ───────────────────

do $do$
begin
  if exists (
    select 1
      from information_schema.columns
     where table_schema = 'public'
       and table_name   = 'contracts'
       and column_name  = 'payment_frequency'
       and data_type    <> 'text'
  ) then
    alter table public.contracts alter column payment_frequency drop default;
    alter table public.contracts
      alter column payment_frequency type text
      using payment_frequency::text;
    alter table public.contracts alter column payment_frequency set default 'monthly';
  end if;
end
$do$;

-- The full vocabulary, recurring and short-term, as a CHECK the same way other
-- text-with-vocabulary columns are modelled.
alter table public.contracts
  drop constraint if exists contracts_payment_frequency_check;
alter table public.contracts
  add constraint contracts_payment_frequency_check check (
    payment_frequency in (
      'monthly', 'quarterly', 'semi_annual', 'annual',
      'hourly', 'daily', 'weekly'
    )
  );

-- ── 3. the short-term columns ───────────────────────────────────────────────
-- term_count: how many hours/days/weeks were booked. rent_baisa is the rate PER
-- PERIOD for a short-term contract (per hour/day/week), so the single upfront
-- charge is rent_baisa x term_count, computed in application code and pinned by
-- tests. The times are hourly-only: check-in and check-out on the start day
-- (a run past midnight simply wraps; end_date is the checkout day).

alter table public.contracts add column if not exists term_count      integer;
alter table public.contracts add column if not exists term_start_time time;
alter table public.contracts add column if not exists term_end_time   time;

-- A recurring contract carries none of the short-term columns; a short-term
-- contract must carry a positive count, and only an hourly one carries times
-- (both of them).
alter table public.contracts
  drop constraint if exists contracts_short_term_check;
alter table public.contracts
  add constraint contracts_short_term_check check (
    (
      payment_frequency in ('monthly', 'quarterly', 'semi_annual', 'annual')
      and term_count is null
      and term_start_time is null
      and term_end_time is null
    )
    or (
      payment_frequency in ('daily', 'weekly')
      and term_count is not null and term_count > 0
      and term_start_time is null
      and term_end_time is null
    )
    or (
      payment_frequency = 'hourly'
      and term_count is not null and term_count > 0
      and term_start_time is not null
      and term_end_time is not null
    )
  );

-- ── 4. column grants for the new columns ────────────────────────────────────
-- 0006 grants contracts column-by-column, and its lists predate these columns:
-- without an explicit grant every insert naming term_count would be refused.
-- service_role already holds a table-wide `grant all` from 0006's loop.

grant select (term_count, term_start_time, term_end_time)
  on public.contracts to authenticated;
grant insert (term_count, term_start_time, term_end_time)
  on public.contracts to authenticated;
grant update (term_count, term_start_time, term_end_time)
  on public.contracts to authenticated;

-- ── 5. owner_portal_units, recreated verbatim from 0007 ─────────────────────
-- Same columns, same security_barrier/security_invoker settings, same scope
-- predicate. c.payment_frequency now projects the text column.

create or replace view public.owner_portal_units
with (security_barrier = true, security_invoker = false) as
select
  bo.org_id,
  bo.owner_id,
  b.id                as building_id,
  b.name_en           as building_name_en,
  b.name_ar           as building_name_ar,
  u.id                as unit_id,
  u.unit_number,
  u.floor,
  u.type,
  u.bedrooms,
  u.area_sqm,
  u.status,
  u.vacant_since,
  bo.share_percent,
  c.id                as contract_id,
  c.start_date        as contract_start_date,
  c.end_date          as contract_end_date,
  c.rent_baisa,
  c.payment_frequency,
  t.name_en           as tenant_name_en,
  t.name_ar           as tenant_name_ar
from public.building_owners bo
join public.buildings b on b.id = bo.building_id and b.deleted_at is null
join public.units     u on u.building_id = b.id  and u.deleted_at is null
left join lateral (
  select cc.*
    from public.contracts cc
   where cc.unit_id = u.id
     and cc.deleted_at is null
     and cc.status in ('active', 'expiring')
   order by cc.start_date desc
   limit 1
) c on true
left join public.tenants t on t.id = c.tenant_id and t.deleted_at is null
where bo.ended_at is null
  and bo.started_at <= current_date
  and app.can_read_owner_scope(bo.org_id, bo.owner_id);

-- Revoke-before-grant, exactly as 0007 does for this view.
revoke all on public.owner_portal_units from anon, authenticated;
grant select on public.owner_portal_units to authenticated, service_role;

-- ── the invariants, re-asserted over everything this file touched ───────────

select public.assert_security_invariants();
