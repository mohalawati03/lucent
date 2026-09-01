-- Lucent Property — FOUNDER PRICING and the public CHECKOUT FUNNEL.
--
-- ── the founder's terms, stated once and locked ─────────────────────────────
--
--   • MONTHLY: units × 650 baisa each month. The unit count is snapshotted on
--     the 1st (take_unit_snapshot, 0027) and there is no proration.
--   • ANNUAL: pay for 10 months, get 12 — units × 650 × 10 = 6500 baisa per
--     unit per YEAR, paid upfront, ONE renewal date. This replaces 0027's
--     542 × 12 = 6504, which overshot the founder's "two months free" promise
--     by 4 baisa per unit per year. 6504 must never be billed again.
--   • MID-TERM UNIT ADD on an annual term: new units × 650 baisa × the whole
--     MONTHS remaining to renewal, partial months rounded UP, capped at 10
--     months — the same 10 the annual deal charges, so an early add never
--     costs more than having had the units from day one. With one month or
--     less remaining, nothing is invoiced mid-term: the imminent renewal
--     invoice simply counts the new units. When invoiced at all, only when
--     the increase exceeds 10 units OR 20 OMR (20,000 baisa); otherwise
--     absorbed until renewal. Added units expire on the same renewal date.
--   • UNIT DROPS: no refund; credited at renewal.
--   • ONE rate, customer-facing and internal alike: 650. 0027's separate 542
--     annual basis is retired below, so nothing can surface "0.542" anywhere.
--
-- The TypeScript mirror of this arithmetic is apps/app/src/lib/billing/
-- pricing.ts. This migration MUST be applied before any real invoicing runs,
-- or SQL bills the old figures while every surface displays the new ones.
--
-- ── what this migration does ────────────────────────────────────────────────
--
--   1. Makes 650 the ONE per-unit-per-month rate for BOTH cycles
--      (app.subscription_unit_rate_baisa), re-prices the annual term line
--      (app.subscription_line_baisa) and moves mid-term proration to month
--      granularity with the 10-month cap and the final-month skip
--      (app.prorate_increase_baisa, public.prorate_unit_increase). Only the
--      arithmetic changes: guards, grants and the §11 threshold
--      (app.midterm_is_billable) stay as 0027 shipped them.
--   2. Creates public.checkout_requests — the marketing site's checkout
--      funnel. Like public.leads (0001) it predates any organisation: an
--      anonymous visitor asks to buy, Lucent follows up under service_role.
--      anon may ONLY insert, column by column; no client reads it.
--
-- Idempotent throughout: create-or-replace functions, create-if-not-exists
-- table and index, drop-and-recreate policies. Payment collection itself is
-- Tap Payments, stubbed until TAP_SECRET_KEY exists — nothing here touches a
-- gateway.

-- ═══════════════════════════════════════════════════════════════════════════
--  1. One rate — 650 — and the annual year price it derives
-- ═══════════════════════════════════════════════════════════════════════════
--
-- 650 baisa per unit per month, for BOTH cycles. 0027 shipped a second figure
-- — 542 for 'annual', the old add basis — but under the founder's locked terms
-- there is one rate and the annual term simply bills 10 of it, so the 'annual'
-- figure collapses into 650 and every reader of this function (the invoice
-- line's rate column, the admin MRR) shows the one number a customer knows.
-- The signature is 0027's, so every caller picks the new figure up untouched.
create or replace function app.subscription_unit_rate_baisa(p_cycle public.billing_cycle)
  returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select 650::bigint
$fn$;

revoke all on function app.subscription_unit_rate_baisa(public.billing_cycle) from public, anon;
grant execute on function app.subscription_unit_rate_baisa(public.billing_cycle) to authenticated, service_role;

-- One immutable definition of "a unit's year", derived from the monthly rate
-- so a future re-price moves one number: the founder's deal is "pay for 10
-- months, get 12", so the year is the MONTHLY rate times ten — 6500 baisa —
-- and the two months free are months nobody is charged for, not a discounted
-- per-month rate.
create or replace function app.annual_unit_year_baisa()
  returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select app.subscription_unit_rate_baisa('monthly') * 10  -- pay for 10 months → 6500
$fn$;

revoke all on function app.annual_unit_year_baisa() from public, anon;
grant execute on function app.annual_unit_year_baisa() to authenticated, service_role;

-- One product line's charge for a full term, re-priced to the founder's terms:
--   monthly: units × 650
--   annual:  units × 6500  (650 × 10 — never 542 × 12)
-- Signature unchanged from 0027, so generate_subscription_invoice picks the
-- new arithmetic up without being touched.
create or replace function app.subscription_line_baisa(
  p_units integer,
  p_cycle public.billing_cycle
) returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case p_cycle
           when 'annual' then greatest(p_units, 0)::bigint * app.annual_unit_year_baisa()
           else greatest(p_units, 0)::bigint
                * app.subscription_unit_rate_baisa(p_cycle)
                * app.subscription_cycle_months(p_cycle)
         end
$fn$;

revoke all on function app.subscription_line_baisa(integer, public.billing_cycle) from public, anon;
grant execute on function app.subscription_line_baisa(integer, public.billing_cycle) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  2. Mid-term proration — month-granular, capped, quiet in the final month
-- ═══════════════════════════════════════════════════════════════════════════
--
-- The founder's formula: added units × 650 baisa × the whole months remaining
-- to renewal, partial months rounded UP, capped at 10 — the same 10 months the
-- annual deal charges, so an early add never costs more than having had the
-- units from day one. With one month or less remaining the charge is 0: the
-- renewal invoice is days away and simply counts the new units, so no small
-- invoice lands just before it. 0027's second parameter was a day count
-- apportioned over 365; the parameter is now a month count, so the old
-- signature is dropped by name (create-or-replace cannot rename a parameter)
-- and nothing that passed days can silently pass them into a months slot.
-- The 650 basis is app.subscription_unit_rate_baisa, the one place the rate
-- lives. A pure product of integers: exact baisa, nothing to round, and the
-- TS mirror (pricing.ts prorateIncreaseBaisa) agrees by construction.
drop function if exists app.prorate_increase_baisa(integer, integer);

create function app.prorate_increase_baisa(
  p_added_units       integer,
  p_months_to_renewal integer
) returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case
           when p_added_units <= 0 or p_months_to_renewal <= 1 then 0::bigint  -- final month: renewal counts it
           else p_added_units::bigint
                * app.subscription_unit_rate_baisa('monthly')  -- 650, the one rate
                * least(p_months_to_renewal, 10)               -- never past the annual deal itself
         end
$fn$;

revoke all on function app.prorate_increase_baisa(integer, integer) from public, anon;
grant execute on function app.prorate_increase_baisa(integer, integer) to authenticated, service_role;

-- The billing-caller RPC over it, recreated to hand months rather than days.
-- The month count restates pricing.ts monthsRemaining() digit for digit:
-- whole calendar months from the add date to the renewal, plus one when the
-- renewal's day-of-month passes the add's (a partial month rounds up); zero on
-- or after renewal. The cap and the final-month zero live in
-- app.prorate_increase_baisa above, so this stays a calendar computation plus
-- the §11 threshold. Guard, threshold and grants exactly as 0027 shipped them.
create or replace function public.prorate_unit_increase(
  p_org_id      uuid,
  p_added_units integer,
  p_added_on    date default current_date
) returns bigint
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_renewal   date;
  v_months    integer;
  v_prorated  bigint;
begin
  if not app.is_billing_caller() then
    raise exception 'proration is a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  select current_period_end::date into v_renewal
    from public.organizations
   where id = p_org_id;
  if not found then
    raise exception 'no such organisation %', p_org_id using errcode = 'foreign_key_violation';
  end if;
  if v_renewal is null then
    raise exception 'organisation % has no renewal date to prorate against', p_org_id
      using errcode = 'check_violation';
  end if;

  if p_added_on >= v_renewal then
    v_months := 0;
  else
    v_months :=
        (extract(year  from v_renewal)::integer - extract(year  from p_added_on)::integer) * 12
      + (extract(month from v_renewal)::integer - extract(month from p_added_on)::integer)
      + case when extract(day from v_renewal)::integer > extract(day from p_added_on)::integer
             then 1 else 0 end;
  end if;

  v_prorated := app.prorate_increase_baisa(p_added_units, v_months);

  if app.midterm_is_billable(p_added_units, v_prorated) then
    return v_prorated;
  end if;
  return 0;  -- absorbed
end
$fn$;

revoke all on function public.prorate_unit_increase(uuid, integer, date) from public, anon;
grant execute on function public.prorate_unit_increase(uuid, integer, date) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  3. checkout_requests — the marketing site's checkout funnel
-- ═══════════════════════════════════════════════════════════════════════════
--
-- An anonymous visitor on the marketing site asks to buy: which plan cycle,
-- how many units, how to reach them. No organisation exists yet — like leads
-- (0001), this row precedes every customer relationship — so there is no
-- org_id and no ladder; Lucent works the request under service_role and the
-- row's status is Lucent's to advance. Payment is NOT taken here: Tap stays
-- stubbed until keys exist, and this table is deliberately inert data.
create table if not exists public.checkout_requests (
  id           uuid primary key default gen_random_uuid(),
  office_name  text not null check (char_length(office_name) between 1 and 200),
  contact_name text not null check (char_length(contact_name) between 1 and 200),
  email        text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 320),
  phone        text check (char_length(phone) <= 40),
  plan_cycle   text not null check (plan_cycle in ('monthly', 'annual')),
  units        integer not null check (units > 0),
  locale       text not null default 'en' check (locale in ('en', 'ar')),
  status       text not null default 'requested',
  created_at   timestamptz not null default now()
);

-- The follow-up queue Lucent reads under service_role: open requests, oldest
-- first.
create index if not exists checkout_requests_status_created_idx
  on public.checkout_requests (status, created_at);

-- ── grants: revoke the inherited default BEFORE granting anything back ──────
--
-- A new public table inherits Supabase's default grants for anon and
-- authenticated; strip them first or assert_security_invariants() refuses the
-- table. anon then gets a COLUMN-named INSERT of exactly the fields a visitor
-- authors — never table-wide, and never id/status/created_at, which the
-- defaults fill. No client role reads, updates or deletes anything here:
-- with no select/update/delete policy, RLS denies all three outright.
revoke all on public.checkout_requests from public, anon, authenticated;

alter table public.checkout_requests enable row level security;
alter table public.checkout_requests force row level security;

grant insert (
  office_name, contact_name, email, phone, plan_cycle, units, locale
) on public.checkout_requests to anon;

grant all on public.checkout_requests to service_role;

-- Insert-only, and only a row in its just-requested shape: the status a
-- default writes, a valid cycle, a positive unit count. (Restating the checks
-- also keeps the policy's predicate meaningful — no bare `true` here.)
drop policy if exists checkout_requests_anon_insert on public.checkout_requests;
create policy checkout_requests_anon_insert on public.checkout_requests
  for insert to anon
  with check (
    status = 'requested'
    and plan_cycle in ('monthly', 'annual')
    and units > 0
  );

-- ── self-check ──────────────────────────────────────────────────────────────
-- Forced RLS on every table, a policy on each, PUBLIC execute revoked from
-- every definer, no table-wide client write grant (checkout_requests' anon
-- INSERT is column-named), the schema owner still bypasses row security.
select public.assert_security_invariants();
