-- 0064_pricing_950_brackets.sql
--
-- THE OCTOBER 2026 PRICE LIST (founder, 2026-10-03, "Lucent — Pricing Model
-- Update"). It REPLACES 0051's arithmetic outright — the old rules are
-- deleted, not layered under:
--
--   • an ACTIVE unit       950 baisa a month (was 650)
--   • an ARCHIVED unit     free — never billed, never counted toward a bracket
--                          (was 100 baisa; app.subscription_archived_rate_baisa
--                          and the archived line on the invoice are gone)
--   • a monthly MINIMUM    25 OMR (unchanged: the update proposed 15, and the
--                          founder kept 25 the same day, 2026-10-03)
--   • a monthly MAXIMUM    250 OMR, whatever the unit count (new)
--   • annual               pay 10 months, use 12 (unchanged)
--   • setup, import, training: free, always (nothing here ever charged them)
--
-- and three things the old model did not have:
--
--   1. VOLUME BRACKETS — internal, never published. The bracket rate applies
--      to EVERY active unit (120 units = 120 × 0.850), with the deliberate
--      cliff at 100/101 left exactly as it is:
--          1–100 → 950 · 101–250 → 850 · 251–500 → 750 · 501+ → 650
--   2. A NEGOTIATED RATE on the subscription record (custom_rate_baisa, with a
--      required discount_reason and an optional end date), which is also how a
--      client signed at 0.650 keeps that rate until their term ends (§8 of the
--      update) — never re-priced mid-term, nothing re-invoiced.
--   3. ARCHIVED MEANS "no money moving and no work happening": the archive
--      refuses a unit with a live tenancy, an open sale listing, any scheduled
--      cheque, instalment or rent charge, or a charge this month — and says
--      which. A manual archive needs a reason. Sold units archive themselves
--      (run_unit_archive_rules, daily): after the final instalment clears, or
--      after the paperwork grace of a sale paid in full, or from the next 1st
--      when the office answered "no" to "do you keep managing it for the new
--      owner?". Restoring a unit bills the rest of the month pro rata.
--
-- The meter (per subscription, per month):
--     subtotal = active × rate          rate = negotiated, else bracket(active)
--     month    = min(max(subtotal, floor), cap)        floor 25 OMR, cap 250 OMR
--     term     = month × months paid                   1 monthly, 10 annual
-- and every invoice line now carries its working — the active and archived
-- counts, the count's date, the rate and where it came from, the bracket rate,
-- the floor and the cap, and whether either applied — so the invoice the app
-- renders can explain itself in Arabic and English.
--
-- The TS mirrors (apps/app/src/lib/billing/pricing.ts, the website's
-- lib/checkout/plan.ts and lib/pricing.ts) move with this file, and
-- packages/db's pricing tests hold the three to the same baisa.
--
-- Idempotent throughout: create or replace, add column if not exists, drop …
-- if exists; every grant restated beside its object.

-- ═══════════════════════════════════════════════════════════════════════════
--  1. The price list
-- ═══════════════════════════════════════════════════════════════════════════

-- The LIST rate, the one figure the website shows. Both cycles carry it: the
-- annual advantage is two months free, never a lower number.
create or replace function app.subscription_unit_rate_baisa(p_cycle public.billing_cycle)
  returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select 950::bigint
$fn$;

revoke all on function app.subscription_unit_rate_baisa(public.billing_cycle) from public, anon;
grant execute on function app.subscription_unit_rate_baisa(public.billing_cycle) to authenticated, service_role;

-- The private ladder (§3 of the update). Never published: the website shows
-- 0.950 and "contact us" above 100 units. The rate is the bracket the WHOLE
-- active count falls in, so 101 units bill 101 × 850 = 85.850 — less than 100
-- units' 95.000. That cliff is the sales gift, on purpose; do not smooth it.
create or replace function app.subscription_bracket_rate_baisa(p_active integer)
  returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case
           when coalesce(p_active, 0) <= 100 then 950::bigint
           when p_active <= 250             then 850::bigint
           when p_active <= 500             then 750::bigint
           else                                  650::bigint
         end
$fn$;

revoke all on function app.subscription_bracket_rate_baisa(integer) from public, anon;
grant execute on function app.subscription_bracket_rate_baisa(integer) to authenticated, service_role;

-- The least a TERM costs: 25 OMR a month; a year charges ten months, so 250.
create or replace function app.subscription_floor_baisa(p_cycle public.billing_cycle)
  returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case p_cycle when 'annual' then 250000::bigint else 25000::bigint end
$fn$;

revoke all on function app.subscription_floor_baisa(public.billing_cycle) from public, anon;
grant execute on function app.subscription_floor_baisa(public.billing_cycle) to authenticated, service_role;

-- The most a TERM costs: 250 OMR a month, whatever the count; 2,500 a year.
create or replace function app.subscription_cap_baisa(p_cycle public.billing_cycle)
  returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case p_cycle when 'annual' then 2500000::bigint else 250000::bigint end
$fn$;

revoke all on function app.subscription_cap_baisa(public.billing_cycle) from public, anon;
grant execute on function app.subscription_cap_baisa(public.billing_cycle) to authenticated, service_role;

-- One MONTH of a subscription, given its count, rate, floor and cap — the
-- whole meter in one line. The floor applies even at no active units at all:
-- a fully sold building with every unit archived still pays the minimum to
-- keep its record (0 active, 100 archived → 25.000).
create or replace function app.subscription_month_baisa(
  p_active integer,
  p_rate   bigint,
  p_floor  bigint,
  p_cap    bigint
) returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select least(
           greatest(greatest(coalesce(p_active, 0), 0)::bigint * p_rate, p_floor),
           greatest(p_cap, p_floor)
         )
$fn$;

revoke all on function app.subscription_month_baisa(integer, bigint, bigint, bigint) from public, anon;
grant execute on function app.subscription_month_baisa(integer, bigint, bigint, bigint) to authenticated, service_role;

-- A full term at LIST terms (bracket rate, 25 floor, 250 cap): what the
-- website quotes, and what a subscription with no negotiated rate is billed.
-- Signature, volatility and grants exactly 0045's.
create or replace function app.subscription_line_baisa(
  p_units integer,
  p_cycle public.billing_cycle
) returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select app.subscription_month_baisa(
           p_units,
           app.subscription_bracket_rate_baisa(p_units),
           app.subscription_floor_baisa('monthly'),
           app.subscription_cap_baisa('monthly')
         ) * app.subscription_paid_months(p_cycle)
$fn$;

revoke all on function app.subscription_line_baisa(integer, public.billing_cycle) from public, anon;
grant execute on function app.subscription_line_baisa(integer, public.billing_cycle) to authenticated, service_role;

-- The old rules, deleted rather than left beside the new ones (§2 of the
-- update): an archived unit has no price, and 0051's three-argument amount
-- existed only to charge one. Their one caller, the invoice core, is restated
-- below without them.
drop function if exists app.subscription_amount_baisa(integer, integer, public.billing_cycle);
drop function if exists app.subscription_archived_rate_baisa();

-- 0038's mid-term pair priced an add at the flat list rate with no count to
-- find a bracket in, and nothing in the app ever called it. The mid-term rule
-- now lives in public.run_midterm_billing (section 7), which knows the count.
drop function if exists public.prorate_unit_increase(uuid, integer, date);
drop function if exists app.prorate_increase_baisa(integer, integer);

-- ═══════════════════════════════════════════════════════════════════════════
--  2. The subscription record: list rate, negotiated rate, floor, cap
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.org_products
  add column if not exists custom_rate_baisa bigint
    check (custom_rate_baisa is null or custom_rate_baisa >= 0),
  add column if not exists discount_reason text
    check (discount_reason is null or char_length(discount_reason) <= 500),
  -- the first day the negotiated rate no longer applies (null: open-ended)
  add column if not exists custom_rate_until date,
  -- per MONTH; an annual term multiplies both by its ten paid months
  add column if not exists floor_baisa bigint not null default 25000
    check (floor_baisa >= 0),
  add column if not exists cap_baisa bigint not null default 250000
    check (cap_baisa > 0);

alter table public.org_products drop constraint if exists org_products_discount_reason_required;
alter table public.org_products add constraint org_products_discount_reason_required
  check (custom_rate_baisa is null
         or (discount_reason is not null and btrim(discount_reason) <> ''));

alter table public.org_products drop constraint if exists org_products_floor_within_cap;
alter table public.org_products add constraint org_products_floor_within_cap
  check (floor_baisa <= cap_baisa);

alter table public.org_products alter column unit_rate_baisa set default 950;

-- §8 of the update: a client signed at 0.650 keeps it until the current term
-- ends, then moves to the list price with 60 days' written notice — so the
-- old rate holds to whichever comes later. Stored as a negotiated rate with
-- its reason, so it shows on the admin record and lapses by itself. Demo
-- offices are showrooms, not clients, and simply move to the list.
update public.org_products op
   set custom_rate_baisa = 650,
       discount_reason   = 'Signed at 0.650 before the October 2026 price list; held to the end of the term (60 days'' notice).',
       custom_rate_until = greatest(
                             coalesce(op.current_period_end::date, current_date),
                             current_date + 60
                           )
  from public.organizations o
 where o.id = op.org_id
   and not o.is_demo
   and not o.demo_sandbox
   and op.unit_rate_baisa = 650
   and op.status in ('active', 'past_due', 'read_only')
   and op.custom_rate_baisa is null;

-- Every record now carries the list rate; the negotiated rate, where there is
-- one, sits beside it.
update public.org_products set unit_rate_baisa = 950 where unit_rate_baisa <> 950;
update public.organizations set unit_rate_baisa = 950 where unit_rate_baisa = 650;

-- Whether a negotiated rate is in force on a day.
create or replace function app.custom_rate_applies(
  p_custom_rate bigint,
  p_until       date,
  p_on          date
) returns boolean
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select p_custom_rate is not null and (p_until is null or p_on < p_until)
$fn$;

revoke all on function app.custom_rate_applies(bigint, date, date) from public, anon;
grant execute on function app.custom_rate_applies(bigint, date, date) to authenticated, service_role;

-- The per-unit rate a subscription pays for a count on a day: its negotiated
-- rate while that is in force, else the bracket the count falls in.
create or replace function app.product_rate_baisa(
  p_op     public.org_products,
  p_active integer,
  p_on     date
) returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case
           when app.custom_rate_applies((p_op).custom_rate_baisa, (p_op).custom_rate_until, p_on)
             then (p_op).custom_rate_baisa
           else app.subscription_bracket_rate_baisa(p_active)
         end
$fn$;

revoke all on function app.product_rate_baisa(public.org_products, integer, date) from public, anon, authenticated;
grant execute on function app.product_rate_baisa(public.org_products, integer, date) to service_role;

-- One month of a subscription at a count, on a day.
create or replace function app.product_month_baisa(
  p_op     public.org_products,
  p_active integer,
  p_on     date
) returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select app.subscription_month_baisa(
           p_active,
           app.product_rate_baisa(p_op, p_active, p_on),
           (p_op).floor_baisa,
           (p_op).cap_baisa
         )
$fn$;

revoke all on function app.product_month_baisa(public.org_products, integer, date) from public, anon, authenticated;
grant execute on function app.product_month_baisa(public.org_products, integer, date) to service_role;

-- What a subscription is worth per month, for the founder's MRR: the month at
-- its billed count, with an annual term's two free months spread across the
-- year (month × 10 / 12) — the money that actually arrives, month by month.
create or replace function app.product_mrr_baisa(
  p_op public.org_products,
  p_on date
) returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select round(
           app.product_month_baisa(p_op, (p_op).billed_quantity, p_on)::numeric
             * app.subscription_paid_months((p_op).billing_cycle)
             / app.subscription_cycle_months((p_op).billing_cycle)
         )::bigint
$fn$;

revoke all on function app.product_mrr_baisa(public.org_products, date) from public, anon, authenticated;
grant execute on function app.product_mrr_baisa(public.org_products, date) to service_role;

-- What the owner (and Lucent's admin) read about the subscription: 0046's
-- view, with the meter's settings appended. The negotiated rate's REASON is
-- Lucent's own note, so only Lucent's admin is handed it.
create or replace view public.org_product_billing
  with (security_barrier = true, security_invoker = false) as
  select p.id,
         p.org_id,
         p.product,
         p.status,
         p.billed_quantity,
         p.unit_rate_baisa,
         p.billing_cycle,
         p.activated_at,
         p.current_period_start,
         p.current_period_end,
         p.cancelled_at,
         p.archived_quantity,
         p.custom_rate_baisa,
         p.custom_rate_until,
         p.floor_baisa,
         p.cap_baisa,
         case when app.is_platform_admin() then p.discount_reason end as discount_reason
    from public.org_products p
   where (p.org_id = app.current_org_id() and app.has_org_role('owner'::public.product_role))
      or (app.is_platform_admin()
          and not exists (
            select 1 from public.organizations o where o.id = p.org_id and o.demo_sandbox
          ));

-- ═══════════════════════════════════════════════════════════════════════════
--  3. Every invoice line carries its working
-- ═══════════════════════════════════════════════════════════════════════════

-- A subscription line can now bill no active unit at all (the floor alone,
-- for an office whose units are all archived), so its quantity may be zero.
do $do$
declare
  r record;
begin
  for r in
    select c.conname
      from pg_constraint c
     where c.conrelid = 'public.subscription_invoice_lines'::regclass
       and c.contype = 'c'
       and pg_get_constraintdef(c.oid) ilike '%quantity > 0%'
  loop
    execute format('alter table public.subscription_invoice_lines drop constraint %I', r.conname);
  end loop;
end
$do$;

alter table public.subscription_invoice_lines
  drop constraint if exists subscription_invoice_lines_quantity_nonnegative;
alter table public.subscription_invoice_lines
  add constraint subscription_invoice_lines_quantity_nonnegative check (quantity >= 0);

alter table public.subscription_invoice_lines
  -- 'subscription': the term itself; 'restored': units brought back from the
  -- archive mid-month; 'midterm': units added to an annual term
  add column if not exists line_kind text not null default 'subscription'
    check (line_kind in ('subscription', 'restored', 'midterm')),
  add column if not exists active_units integer check (active_units is null or active_units >= 0),
  add column if not exists archived_units integer check (archived_units is null or archived_units >= 0),
  -- when the count the line bills was taken (the 1st, 00:00 Asia/Muscat)
  add column if not exists counted_at timestamptz,
  -- the ladder's rate for that count, kept even when a negotiated rate won,
  -- so history shows what the list would have charged
  add column if not exists bracket_rate_baisa bigint check (bracket_rate_baisa is null or bracket_rate_baisa >= 0),
  add column if not exists rate_source text check (rate_source is null or rate_source in ('bracket', 'custom')),
  -- active × rate for one month, before the floor and the cap
  add column if not exists monthly_subtotal_baisa bigint check (monthly_subtotal_baisa is null or monthly_subtotal_baisa >= 0),
  add column if not exists floor_baisa bigint check (floor_baisa is null or floor_baisa >= 0),
  add column if not exists cap_baisa bigint check (cap_baisa is null or cap_baisa >= 0),
  add column if not exists floor_applied boolean not null default false,
  add column if not exists cap_applied boolean not null default false,
  add column if not exists paid_months integer check (paid_months is null or paid_months > 0);

-- ═══════════════════════════════════════════════════════════════════════════
--  4. Mid-term adjustments: restored units, annual additions
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Money a subscription owes between its term invoices, recorded the moment it
-- arises and billed by the next invoice (or, for an annual addition over
-- 20 OMR, by its own invoice at once). Written only by the definer functions
-- below; the owner reads their own, Lucent's admin reads every one.
create table if not exists public.subscription_adjustments (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  -- always the property subscription, the one product Lucent bills by the unit
  kind         text not null check (kind in ('restored', 'midterm')),
  unit_id      uuid references public.units(id) on delete set null,
  units        integer not null check (units > 0),
  rate_baisa   bigint not null check (rate_baisa >= 0),
  amount_baisa bigint not null check (amount_baisa >= 0),
  period_from  date not null,
  period_to    date not null,
  invoice_id   uuid references public.subscription_invoices(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (period_to > period_from)
);

create index if not exists subscription_adjustments_org_pending_idx
  on public.subscription_adjustments (org_id) where invoice_id is null;
create index if not exists subscription_adjustments_invoice_idx
  on public.subscription_adjustments (invoice_id);

alter table public.subscription_adjustments enable row level security;
alter table public.subscription_adjustments force row level security;

drop policy if exists subscription_adjustments_owner_select on public.subscription_adjustments;
create policy subscription_adjustments_owner_select on public.subscription_adjustments
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_org_role('owner'));

drop policy if exists subscription_adjustments_platform_select on public.subscription_adjustments;
create policy subscription_adjustments_platform_select on public.subscription_adjustments
  for select to authenticated
  using (app.is_platform_admin());

revoke all on public.subscription_adjustments from anon, authenticated;
grant select (
  id, org_id, kind, unit_id, units, rate_baisa, amount_baisa,
  period_from, period_to, invoice_id, created_at, updated_at
) on public.subscription_adjustments to authenticated;
grant all on public.subscription_adjustments to service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  5. The invoice core bills the meter
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function app.generate_subscription_invoice_core(
  p_org_id       uuid,
  p_period_start date
) returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_invoice_id  uuid;
  v_subtotal    bigint := 0;
  v_period_end  date := p_period_start;
  v_has_line    boolean := false;
  r             record;
begin
  -- The two doors, and no third (0041's guard, unchanged): a billing job, or
  -- the org owner's own renewal. Each arm coalesced — with no session at all
  -- both evaluate to NULL, and `if not NULL` is a guard that never fires.
  if not (
    coalesce(app.is_billing_caller(), false)
    or coalesce(app.current_org_id() = p_org_id and app.has_org_role('owner'), false)
  ) then
    raise exception 'invoice generation is a billing job or the org owner''s own renewal'
      using errcode = 'insufficient_privilege';
  end if;

  if not exists (select 1 from public.organizations where id = p_org_id) then
    raise exception 'no such organisation %', p_org_id using errcode = 'foreign_key_violation';
  end if;

  -- Idempotency: never a second live invoice for the same org and period.
  select id into v_invoice_id
    from public.subscription_invoices
   where org_id = p_org_id
     and period_start = p_period_start
     and status <> 'void'
   limit 1;
  if v_invoice_id is not null then
    return v_invoice_id;
  end if;

  -- THE COUNT DECIDES THE QUANTITIES (0051, unchanged): once a monthly count
  -- exists from after the product went live, the invoice bills what the
  -- latest count found; a brand-new subscription's first invoice bills the
  -- quantity declared at checkout.
  update public.org_products op
     set billed_quantity   = s.unit_count,
         archived_quantity = s.archived_count
    from (
      select distinct on (org_id) org_id, counted_at, unit_count, archived_count
        from public.unit_count_snapshots
       where org_id = p_org_id
         and counted_at <= now()
       order by org_id, counted_at desc
    ) s
   where op.org_id = p_org_id
     and op.status = 'active'
     and s.counted_at >= coalesce(op.activated_at, '-infinity'::timestamptz)
     and (op.billed_quantity, op.archived_quantity)
         is distinct from (s.unit_count, s.archived_count);

  -- The term's money first, so the header is written whole. Every ACTIVE
  -- product is billed — at least its floor, even with no active unit (0064).
  for r in
    select app.product_month_baisa(op, op.billed_quantity, p_period_start)
             * app.subscription_paid_months(op.billing_cycle) as amount,
           app.subscription_cycle_months(op.billing_cycle)    as months
      from public.org_products op
     where op.org_id = p_org_id
       and op.status = 'active'
  loop
    v_subtotal := v_subtotal + r.amount;
    v_period_end := greatest(
      v_period_end,
      (p_period_start + make_interval(months => r.months))::date
    );
    v_has_line := true;
  end loop;

  if not v_has_line then
    return null;  -- nothing active to bill
  end if;

  -- Money owed since the last invoice (units restored from the archive
  -- mid-month) rides on this one.
  v_subtotal := v_subtotal + coalesce((
    select sum(a.amount_baisa)
      from public.subscription_adjustments a
     where a.org_id = p_org_id
       and a.invoice_id is null
  ), 0);

  insert into public.subscription_invoices
    (org_id, period_start, period_end, subtotal_baisa, discount_baisa,
     tax_baisa, total_baisa, status, issued_at, due_at)
  values
    (p_org_id, p_period_start, v_period_end, v_subtotal, 0,
     0, v_subtotal, 'sent', now(), p_period_start::timestamptz)
  returning id into v_invoice_id;

  -- One line per active product, with its whole working.
  for r in
    select x.*,
           x.active::bigint * x.rate                                   as subtotal,
           app.subscription_month_baisa(x.active, x.rate, x.floor_b, x.cap_b) as month_amount
      from (
        select op.product,
               op.billing_cycle,
               op.billed_quantity                                      as active,
               op.archived_quantity                                    as archived,
               app.product_rate_baisa(op, op.billed_quantity, p_period_start) as rate,
               app.subscription_bracket_rate_baisa(op.billed_quantity) as bracket,
               app.custom_rate_applies(op.custom_rate_baisa, op.custom_rate_until,
                                       p_period_start)                 as custom,
               op.floor_baisa                                          as floor_b,
               op.cap_baisa                                            as cap_b,
               app.subscription_paid_months(op.billing_cycle)          as paid,
               app.subscription_cycle_months(op.billing_cycle)         as months,
               (select max(s.counted_at)
                  from public.unit_count_snapshots s
                 where s.org_id = op.org_id
                   and s.counted_at <= now()
                   and s.counted_at >= coalesce(op.activated_at, '-infinity'::timestamptz)
               )                                                       as counted_at
          from public.org_products op
         where op.org_id = p_org_id
           and op.status = 'active'
      ) x
     order by x.product
  loop
    insert into public.subscription_invoice_lines
      (org_id, invoice_id, product, quantity, unit_rate_baisa,
       period_start, period_end, amount_baisa, tax_baisa, description,
       line_kind, active_units, archived_units, counted_at, bracket_rate_baisa,
       rate_source, monthly_subtotal_baisa, floor_baisa, cap_baisa,
       floor_applied, cap_applied, paid_months)
    values
      (p_org_id, v_invoice_id, r.product, r.active, r.rate,
       p_period_start, (p_period_start + make_interval(months => r.months))::date,
       r.month_amount * r.paid, 0,
       -- The English working, for any reader that does not render the columns
       -- (the app's invoice renders them, in the reader's language).
       'Lucent ' || initcap(r.product::text)
         || ' - ' || r.active || ' active units × ' || r.rate || ' baisa/mo'
         || case when r.archived > 0
                 then ' · ' || r.archived || ' archived units free' else '' end
         || case when r.months > 1
                 then ' × ' || r.paid || ' months paid for ' || r.months else '' end
         || case when r.subtotal < r.floor_b
                 then ' (monthly minimum applied: ' || to_char(r.floor_b / 1000.0, 'FM999999990.000') || ' OMR)'
                 when r.subtotal > r.cap_b
                 then ' (monthly maximum applied: ' || to_char(r.cap_b / 1000.0, 'FM999999990.000') || ' OMR)'
                 else '' end,
       'subscription', r.active, r.archived, r.counted_at, r.bracket,
       case when r.custom then 'custom' else 'bracket' end,
       r.subtotal, r.floor_b, r.cap_b,
       r.subtotal < r.floor_b, r.subtotal > r.cap_b, r.paid);
  end loop;

  -- The pending adjustments, one line each, and each one settled onto this
  -- invoice so it is never billed twice.
  for r in
    select a.*
      from public.subscription_adjustments a
     where a.org_id = p_org_id
       and a.invoice_id is null
     order by a.created_at
  loop
    if r.amount_baisa > 0 then
      insert into public.subscription_invoice_lines
        (org_id, invoice_id, product, quantity, unit_rate_baisa,
         period_start, period_end, amount_baisa, tax_baisa, description, line_kind)
      values
        (p_org_id, v_invoice_id, 'property', r.units, r.rate_baisa,
         r.period_from, r.period_to, r.amount_baisa, 0,
         case r.kind
           when 'restored' then 'Restored from the archive mid-month: ' || r.units
                                || ' unit(s), ' || r.period_from || ' to ' || r.period_to || ' (pro rata)'
           else 'Units added mid-term: ' || r.units || ' unit(s), '
                || r.period_from || ' to ' || r.period_to
         end,
         r.kind);
    end if;
    update public.subscription_adjustments
       set invoice_id = v_invoice_id, updated_at = now()
     where id = r.id;
  end loop;

  return v_invoice_id;
end
$fn$;

revoke all on function app.generate_subscription_invoice_core(uuid, date)
  from public, anon, authenticated;
grant execute on function app.generate_subscription_invoice_core(uuid, date) to service_role;

-- Provisioning stamps the list rate (0041's function; only the two 650s are
-- now 950 — the floor and the cap arrive from the column defaults).
create or replace function public.provision_subscription(
  p_request_id        uuid,
  p_slug              text,
  p_name_en           text,
  p_name_ar           text,
  p_owner_email       text,
  p_units             integer,
  p_cycle             public.billing_cycle,
  p_language          public.language_code,
  p_payment_reference text default null
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin   uuid := auth.uid();
  v_req     public.checkout_requests;
  v_avail   jsonb;
  v_slug    text := lower(btrim(coalesce(p_slug, '')));
  v_email   text := lower(btrim(coalesce(p_owner_email, '')));
  v_org     uuid;
  v_end     timestamptz;
  v_invoice uuid;
  v_token   text;
begin
  if not app.is_billing_caller() then
    raise exception 'provisioning is a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  -- The request row first, locked: the idempotency anchor for a retried
  -- payment webhook. Two concurrent retries serialise here and the second one
  -- sees 'provisioned'.
  select * into v_req
    from public.checkout_requests
   where id = p_request_id
     for update;
  if v_req.id is null then
    raise exception 'no such checkout request %', p_request_id
      using errcode = 'foreign_key_violation';
  end if;

  if v_req.status = 'provisioned' and v_req.provisioned_org_id is not null then
    return jsonb_build_object(
      'org_id', v_req.provisioned_org_id, 'invite_token', null, 'already', true
    );
  end if;

  if v_req.status = 'dismissed' then
    raise exception 'checkout request % was dismissed; it is not provisionable', p_request_id
      using errcode = 'check_violation';
  end if;

  if p_units is null or p_units <= 0 then
    raise exception 'a subscription needs a positive unit count'
      using errcode = 'check_violation';
  end if;
  if v_email = '' then
    raise exception 'a subscription needs the owner email that will redeem the invitation'
      using errcode = 'check_violation';
  end if;

  -- Format and reserved re-checked in SQL — the checkout form's own check ran
  -- in a browser and proves nothing here. 'taken' can still race between this
  -- probe and the insert, so the unique index stays the arbiter below.
  v_avail := public.subdomain_is_available(v_slug);
  if not (v_avail ->> 'available')::boolean then
    raise exception 'subdomain % is not available (%)', v_slug, v_avail ->> 'reason'
      using errcode = case when v_avail ->> 'reason' = 'taken'
                           then 'unique_violation' else 'check_violation' end;
  end if;

  v_end := case p_cycle
             when 'annual' then current_date + interval '12 months'
             else current_date + interval '1 month'
           end;

  begin
    insert into public.organizations
      (name_en, name_ar, slug, default_language,
       subscription_status, billing_cycle, billed_units, unit_rate_baisa,
       current_period_start, current_period_end)
    values
      (btrim(p_name_en), btrim(p_name_ar), v_slug, p_language,
       'active', p_cycle, p_units, 950,
       current_date, v_end)
    returning id into v_org;
  exception when unique_violation then
    raise exception 'subdomain % was claimed while this request was being provisioned', v_slug
      using errcode = 'unique_violation';
  end;

  insert into public.org_settings (org_id) values (v_org)
    on conflict (org_id) do nothing;

  insert into public.org_products
    (org_id, product, status, billed_quantity, unit_rate_baisa, billing_cycle,
     activated_at, current_period_start, current_period_end)
  values
    (v_org, 'property', 'active', p_units, 950, p_cycle,
     now(), current_date, v_end);

  -- The first invoice, through the shared core, immediately marked paid: the
  -- money already moved at checkout and p_payment_reference is the gateway's
  -- receipt of that fact.
  v_invoice := app.generate_subscription_invoice_core(v_org, current_date);
  update public.subscription_invoices
     set status            = 'paid',
         paid_at           = now(),
         payment_reference = nullif(btrim(coalesce(p_payment_reference, '')), '')
   where id = v_invoice;

  -- The owner invitation, minted exactly the way create_invitation() mints one
  -- — two gen_random_uuid()s, hyphens stripped (~244 bits, no pgcrypto
  -- dependency), sha256 hex stored, raw token returned once. create_invitation
  -- itself cannot be called here: it reads the org and the inviter from a
  -- session this webhook does not have. invited_by is not named — nobody
  -- invited the owner, the purchase did — and the actor-stamp trigger leaves it
  -- null for a non-client caller. Fourteen days, per the contract: onboarding
  -- email delays should not strand a paying customer over a weekend.
  v_token := replace(gen_random_uuid()::text, '-', '')
          || replace(gen_random_uuid()::text, '-', '');

  insert into public.invitations (org_id, email, role, token_hash, expires_at)
  values (
    v_org,
    v_email,
    'owner',
    encode(sha256(convert_to(v_token, 'utf8')), 'hex'),
    now() + interval '14 days'
  );

  update public.checkout_requests
     set status             = 'provisioned',
         provisioned_org_id = v_org,
         processed_at       = now()
   where id = p_request_id;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    v_org, v_admin, 'subscription_provisioned', 'organization', v_org,
    jsonb_build_object(
      'request_id', p_request_id,
      'slug', v_slug,
      'units', p_units,
      'cycle', p_cycle,
      'owner_email', v_email,
      'invoice_id', v_invoice,
      'payment_reference', nullif(btrim(coalesce(p_payment_reference, '')), '')
    ),
    app.request_ip(), app.request_user_agent()
  );

  return jsonb_build_object('org_id', v_org, 'invite_token', v_token, 'already', false);
end
$fn$;

revoke all on function public.provision_subscription(
  uuid, text, text, text, text, integer, public.billing_cycle, public.language_code, text
) from public, anon;
grant execute on function public.provision_subscription(
  uuid, text, text, text, text, integer, public.billing_cycle, public.language_code, text
) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  6. Archived means: no money moving and no work happening
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.units
  -- why the office archived it (a manual archive must say)
  add column if not exists archive_reason text
    check (archive_reason is null or char_length(archive_reason) <= 500),
  -- which automatic rule archived it, when one did
  add column if not exists archived_by_rule text
    check (archived_by_rule is null
           or archived_by_rule in ('instalments_cleared', 'sold_paid', 'sale_60_days', 'management_ended'));

grant select (archive_reason, archived_by_rule) on public.units to authenticated;

-- The office's answer to "do you keep managing this unit for the new owner?"
-- (asked when a rental unit is sold). true: it stays active under its new
-- owner; false: it archives from the 1st of next month; null: not asked (a
-- unit that was only ever for sale).
alter table public.unit_sale_listings
  add column if not exists management_continues boolean;

grant select (management_continues) on public.unit_sale_listings to authenticated;

-- What stops a unit being archived, first reason first, or null when nothing
-- does. The order is the order an office meets them: the tenancy, the
-- listing, then money still scheduled, then this month's charge.
create or replace function app.unit_archive_blocker(
  p_unit_id     uuid,
  p_month_start date
) returns text
language sql
stable
set search_path = public, pg_temp
as $fn$
  select case
    when exists (
      select 1 from public.contracts c
       where c.unit_id = p_unit_id and c.deleted_at is null
         and c.status in ('active', 'expiring')
    ) then 'live_tenancy'
    when exists (
      select 1 from public.unit_sale_listings l
       where l.unit_id = p_unit_id and l.deleted_at is null
         and l.status in ('for_sale', 'under_offer')
    ) then 'open_listing'
    when exists (
      select 1
        from public.unit_sale_installments i
        join public.unit_sale_listings l on l.id = i.listing_id
       where l.unit_id = p_unit_id and l.deleted_at is null
         and i.deleted_at is null
         and i.status in ('due', 'partially_paid')
    ) then 'scheduled_instalment'
    when exists (
      select 1
        from public.cheques ch
        join public.contracts c on c.id = ch.contract_id
       where c.unit_id = p_unit_id and ch.deleted_at is null
         and ch.status in ('pending', 'deposited')
    ) then 'scheduled_cheque'
    when exists (
      select 1
        from public.rent_charges rc
        join public.contracts c on c.id = rc.contract_id
       where c.unit_id = p_unit_id and rc.deleted_at is null
         and rc.status in ('upcoming', 'due', 'partially_paid', 'overdue')
    ) then 'scheduled_payment'
    when exists (
      select 1
        from public.rent_charges rc
        join public.contracts c on c.id = rc.contract_id
       where c.unit_id = p_unit_id and rc.deleted_at is null
         and (rc.due_date >= p_month_start
              or (rc.created_at at time zone 'Asia/Muscat')::date >= p_month_start)
    ) then 'charge_this_month'
  end
$fn$;

revoke all on function app.unit_archive_blocker(uuid, date) from public, anon, authenticated;
grant execute on function app.unit_archive_blocker(uuid, date) to service_role;

-- The sentence each refusal carries; the app shows its own, in the reader's
-- language, keyed on the hint.
create or replace function app.unit_archive_blocker_message(p_code text)
  returns text
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case p_code
    when 'live_tenancy'         then 'a unit with a live tenancy cannot be archived'
    when 'open_listing'         then 'a unit with an open sale listing cannot be archived'
    when 'scheduled_instalment' then 'a unit with sale instalments still to collect cannot be archived'
    when 'scheduled_cheque'     then 'a unit with a cheque still to clear cannot be archived'
    when 'scheduled_payment'    then 'a unit with rent still scheduled or owed cannot be archived'
    when 'charge_this_month'    then 'a unit with a charge this month cannot be archived'
    else 'this unit cannot be archived'
  end
$fn$;

revoke all on function app.unit_archive_blocker_message(text) from public, anon, authenticated;
grant execute on function app.unit_archive_blocker_message(text) to service_role;

-- The manual archive: manager and up, own office, a reason required, and the
-- rules above enforced here — never only in the screen.
drop function if exists public.archive_unit(uuid);

create or replace function public.archive_unit(p_unit_id uuid, p_reason text)
  returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org         uuid := app.current_org_id();
  v_month_start date := date_trunc('month', now() at time zone 'Asia/Muscat')::date;
  v_reason      text := nullif(btrim(coalesce(p_reason, '')), '');
  v_unit        public.units;
  v_blocker     text;
begin
  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to archive units for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  if v_reason is null then
    raise exception 'archiving a unit needs a reason'
      using errcode = 'check_violation', hint = 'reason_required';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'an archive reason is at most 500 characters'
      using errcode = 'check_violation', hint = 'reason_too_long';
  end if;

  select * into v_unit from public.units
   where id = p_unit_id and org_id = v_org and deleted_at is null
   for update;
  if v_unit.id is null then
    raise exception 'unit % is not available to this caller', p_unit_id
      using errcode = 'foreign_key_violation';
  end if;
  if v_unit.archived_at is not null then
    return;  -- already archived: nothing to do
  end if;

  v_blocker := app.unit_archive_blocker(p_unit_id, v_month_start);
  if v_blocker is not null then
    raise exception '%', app.unit_archive_blocker_message(v_blocker)
      using errcode = 'check_violation', hint = v_blocker;
  end if;

  update public.units
     set archived_at = now(), archive_reason = v_reason, archived_by_rule = null
   where id = p_unit_id;
end
$fn$;

revoke all on function public.archive_unit(uuid, text) from public, anon;
grant execute on function public.archive_unit(uuid, text) to authenticated;

-- A restored unit is active at once, and a monthly subscription pays the rest
-- of the month for it, pro rata, on its next invoice — but only for a unit the
-- month's count did NOT include (one archived mid-month and restored was
-- counted on the 1st and is paid for already). The charge is what the unit
-- adds to the month — a restore inside the floor or above the cap adds
-- nothing — times the share of the month left, today included. An annual
-- term's restores are mid-term additions, settled by the 1st-of-month rule.
create or replace function app.record_unit_restored(
  p_unit_id     uuid,
  p_archived_at timestamptz,
  p_now         timestamptz
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_today       date := (p_now at time zone 'Asia/Muscat')::date;
  v_month_start date := date_trunc('month', v_today)::date;
  v_next_month  date := (date_trunc('month', v_today) + interval '1 month')::date;
  v_org         uuid;
  v_op          public.org_products;
  v_base        integer;
  v_before      bigint;
  v_after       bigint;
  v_amount      bigint;
begin
  select org_id into v_org from public.units where id = p_unit_id;
  if v_org is null
     or p_archived_at is null
     or (p_archived_at at time zone 'Asia/Muscat')::date >= v_month_start then
    return;  -- counted on the 1st: this month is paid for already
  end if;
  if exists (select 1 from public.organizations o
              where o.id = v_org and (o.is_demo or o.demo_sandbox)) then
    return;  -- a showroom is never billed
  end if;

  select * into v_op from public.org_products
   where org_id = v_org and product = 'property'
     and status = 'active' and billing_cycle = 'monthly';
  if v_op.id is null then
    return;
  end if;

  -- The month's billed count: the 1st's count once there is one, plus every
  -- unit already restored this month.
  select coalesce(
           (select s.unit_count
              from public.unit_count_snapshots s
             where s.org_id = v_org
               and s.counted_at >= (v_month_start::timestamp at time zone 'Asia/Muscat')
             order by s.counted_at desc
             limit 1),
           v_op.billed_quantity)
         + coalesce((select sum(a.units)::integer
                       from public.subscription_adjustments a
                      where a.org_id = v_org and a.kind = 'restored'
                        and a.period_from >= v_month_start), 0)
    into v_base;

  v_before := app.product_month_baisa(v_op, v_base, v_today);
  v_after  := app.product_month_baisa(v_op, v_base + 1, v_today);
  v_amount := round(
                greatest(v_after - v_before, 0)::numeric
                  * (v_next_month - v_today) / (v_next_month - v_month_start)
              )::bigint;

  insert into public.subscription_adjustments
    (org_id, kind, unit_id, units, rate_baisa, amount_baisa, period_from, period_to)
  values
    (v_org, 'restored', p_unit_id, 1,
     app.product_rate_baisa(v_op, v_base + 1, v_today), v_amount, v_today, v_next_month);
end
$fn$;

revoke all on function app.record_unit_restored(uuid, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;

create or replace function public.unarchive_unit(p_unit_id uuid)
  returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org  uuid := app.current_org_id();
  v_unit public.units;
begin
  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to restore units for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_unit from public.units
   where id = p_unit_id and org_id = v_org and deleted_at is null
   for update;
  if v_unit.id is null then
    raise exception 'unit % is not available to this caller', p_unit_id
      using errcode = 'foreign_key_violation';
  end if;
  if v_unit.archived_at is null then
    return;  -- already active
  end if;

  update public.units
     set archived_at = null, archive_reason = null, archived_by_rule = null
   where id = p_unit_id;

  perform app.record_unit_restored(p_unit_id, v_unit.archived_at, now());
end
$fn$;

revoke all on function public.unarchive_unit(uuid) from public, anon;
grant execute on function public.unarchive_unit(uuid) to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
--  7. Sold units archive themselves
-- ═══════════════════════════════════════════════════════════════════════════
--
-- When a sold unit stops costing the office work, and the rule that says so:
--   • the office keeps managing it for the new owner      never (stays active)
--   • a sale paid by instalments   the 1st after the FINAL instalment clears
--   • the office stops managing it the 1st of the month after the sale
--   • a sale paid in full          the 1st after the sale month's following
--                                  month (the paperwork and commission grace)
--                                  once every commission is collected — and
--                                  if one never is, 60 days after the sale
--                                  regardless
-- Null while it is not yet due (instalments still open).
create or replace function app.unit_auto_archive_due(
  p_listing_id uuid,
  p_sold_at    timestamptz,
  p_continues  boolean
) returns table (due_on date, rule text)
language plpgsql
stable
set search_path = public, pg_temp
as $fn$
declare
  v_sold_on date := (p_sold_at at time zone 'Asia/Muscat')::date;
  v_cleared timestamptz;
  v_grace   date;
begin
  if p_continues is true or p_sold_at is null then
    return;
  end if;

  if exists (
    select 1 from public.unit_sale_installments
     where listing_id = p_listing_id and deleted_at is null
  ) then
    if exists (
      select 1 from public.unit_sale_installments
       where listing_id = p_listing_id and deleted_at is null
         and status in ('due', 'partially_paid')
    ) then
      return;  -- the buyer is still paying: the office is still working
    end if;
    select max(updated_at) into v_cleared
      from public.unit_sale_installments
     where listing_id = p_listing_id and deleted_at is null;
    due_on := (date_trunc('month', v_cleared at time zone 'Asia/Muscat') + interval '1 month')::date;
    rule := 'instalments_cleared';
    return next;
    return;
  end if;

  if p_continues is false then
    due_on := (date_trunc('month', v_sold_on) + interval '1 month')::date;
    rule := 'management_ended';
    return next;
    return;
  end if;

  v_grace := (date_trunc('month', v_sold_on) + interval '2 months')::date;
  if exists (
    select 1 from public.sale_commissions
     where listing_id = p_listing_id and status = 'pending'
  ) then
    due_on := greatest(v_grace, v_sold_on + 60);
    rule := 'sale_60_days';
  else
    due_on := v_grace;
    rule := 'sold_paid';
  end if;
  return next;
end
$fn$;

revoke all on function app.unit_auto_archive_due(uuid, timestamptz, boolean)
  from public, anon, authenticated;
grant execute on function app.unit_auto_archive_due(uuid, timestamptz, boolean) to service_role;

-- The daily sweep (the unit-snapshots cron, 00:00 Asia/Muscat, BEFORE the
-- 1st's count): every sold unit whose rule is due and that nothing blocks is
-- archived, stamped with the rule. A unit a guard still blocks (its tenancy
-- has not ended, a cheque is still to clear) waits, and is looked at again
-- tomorrow. Demo offices are left exactly as they are. Returns how many
-- units it archived.
create or replace function public.run_unit_archive_rules(p_now timestamptz default now())
  returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_today       date := (p_now at time zone 'Asia/Muscat')::date;
  v_month_start date := date_trunc('month', (p_now at time zone 'Asia/Muscat'))::date;
  v_count       integer := 0;
  r             record;
begin
  if not app.is_billing_caller() then
    raise exception 'the archive rules are a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  for r in
    select u.id, d.due_on, d.rule
      from public.units u
      join public.unit_sale_listings l
        on l.id = u.sale_listing_id and l.unit_id = u.id
      join public.organizations o on o.id = u.org_id
      cross join lateral app.unit_auto_archive_due(l.id, l.sold_at, l.management_continues) d
     where u.deleted_at is null
       and u.archived_at is null
       and u.sold_at is not null
       and l.status = 'sold'
       and l.deleted_at is null
       and not o.is_demo
       and not o.demo_sandbox
       and d.due_on <= v_today
  loop
    if app.unit_archive_blocker(r.id, v_month_start) is null then
      update public.units
         set archived_at = p_now, archived_by_rule = r.rule, archive_reason = null
       where id = r.id and archived_at is null;
      v_count := v_count + found::integer;
    end if;
  end loop;

  return v_count;
end
$fn$;

revoke all on function public.run_unit_archive_rules(timestamptz) from public, anon;
grant execute on function public.run_unit_archive_rules(timestamptz) to authenticated, service_role;

-- When a unit's office sees it will archive itself, and why — for the unit
-- page. Staff and up, own office; null fields when no rule applies.
create or replace function public.unit_archive_outlook(p_unit_id uuid)
  returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org     uuid := app.current_org_id();
  v_unit    public.units;
  v_listing public.unit_sale_listings;
  v_due     date;
  v_rule    text;
begin
  if v_org is null or not app.has_product_role('property', 'staff') then
    raise exception 'not permitted to read units for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_unit from public.units
   where id = p_unit_id and org_id = v_org and deleted_at is null;
  if v_unit.id is null then
    raise exception 'unit % is not available to this caller', p_unit_id
      using errcode = 'foreign_key_violation';
  end if;

  if v_unit.archived_at is null and v_unit.sold_at is not null then
    select * into v_listing from public.unit_sale_listings
     where id = v_unit.sale_listing_id and unit_id = v_unit.id
       and status = 'sold' and deleted_at is null;
    if v_listing.id is not null then
      select d.due_on, d.rule into v_due, v_rule
        from app.unit_auto_archive_due(v_listing.id, v_listing.sold_at,
                                       v_listing.management_continues) d;
    end if;
  end if;

  return jsonb_build_object(
    'archived', v_unit.archived_at is not null,
    'archive_reason', v_unit.archive_reason,
    'archived_by_rule', v_unit.archived_by_rule,
    'auto_archive_on', v_due,
    'auto_archive_rule', v_rule,
    'management_continues', v_listing.management_continues,
    'blocker', case when v_unit.archived_at is null
                    then app.unit_archive_blocker(
                           p_unit_id,
                           date_trunc('month', now() at time zone 'Asia/Muscat')::date)
               end
  );
end
$fn$;

revoke all on function public.unit_archive_outlook(uuid) from public, anon;
grant execute on function public.unit_archive_outlook(uuid) to authenticated;

-- Completing a sale asks one more thing: does the office keep managing the
-- unit for its new owner? 0059's body, with the answer kept on the listing.
create or replace function public.complete_unit_sale(
  p_listing_id        uuid,
  p_sold_price_baisa  bigint,
  p_buyer_owner_id    uuid,
  p_closing_agent_id  uuid,
  p_continue_managing boolean
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org     uuid := app.current_org_id();
  v_listing public.unit_sale_listings;
  v_on      date := (now() at time zone 'Asia/Muscat')::date;
  v_closer  uuid;
  v_total   bigint;
  v_first   bigint;
begin
  if p_sold_price_baisa is null or p_sold_price_baisa < 0 then
    raise exception 'a sold price must be a non-negative number of baisa'
      using errcode = 'check_violation';
  end if;

  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to complete a sale for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_listing
    from public.unit_sale_listings
   where id = p_listing_id
     and org_id = v_org
     and deleted_at is null
     and status in ('for_sale', 'under_offer')
   for update;
  if not found then
    raise exception 'sale listing % is not open to complete', p_listing_id
      using errcode = 'check_violation';
  end if;

  if p_buyer_owner_id is not null then
    perform 1 from public.owners
     where id = p_buyer_owner_id and org_id = v_org and deleted_at is null;
    if not found then
      raise exception 'owner % is not available to this caller', p_buyer_owner_id
        using errcode = 'check_violation';
    end if;
  end if;

  if p_closing_agent_id is not null and not app.is_colleague(p_closing_agent_id) then
    raise exception 'user % is not a colleague of this caller', p_closing_agent_id
      using errcode = 'check_violation';
  end if;
  v_closer := coalesce(p_closing_agent_id, v_listing.agent_user_id);

  update public.unit_sale_listings
     set status = 'sold',
         sold_price_baisa = p_sold_price_baisa,
         sold_at = now(),
         buyer_owner_id = p_buyer_owner_id,
         closing_agent_user_id = v_closer,
         management_continues = p_continue_managing,
         updated_at = now()
   where id = p_listing_id and org_id = v_org;

  update public.units
     set sold_at = now(),
         sold_price_baisa = p_sold_price_baisa,
         sale_listing_id = p_listing_id
   where id = v_listing.unit_id and org_id = v_org;

  if p_buyer_owner_id is not null then
    perform app.hand_unit_to(v_listing.unit_id, p_buyer_owner_id, v_on, p_listing_id);
  end if;

  perform app.record_availability(v_listing.unit_id, 'sold', 'office', null, null);

  if coalesce(v_listing.commission_percent, 0) > 0 then
    v_total := round(p_sold_price_baisa * v_listing.commission_percent / 100)::bigint;
    if v_listing.agent_user_id is not null
       and v_closer is not null
       and v_listing.agent_user_id <> v_closer then
      v_first := round(v_total * v_listing.listing_share_percent / 100)::bigint;
      insert into public.sale_commissions
        (org_id, listing_id, agent_user_id, role, share_percent, amount_baisa)
      values
        (v_org, p_listing_id, v_listing.agent_user_id, 'listing',
         v_listing.listing_share_percent, v_first),
        (v_org, p_listing_id, v_closer, 'closing',
         100 - v_listing.listing_share_percent, v_total - v_first);
    else
      insert into public.sale_commissions
        (org_id, listing_id, agent_user_id, role, share_percent, amount_baisa)
      values
        (v_org, p_listing_id, coalesce(v_listing.agent_user_id, v_closer), 'both', 100, v_total);
    end if;
  end if;
end
$fn$;

revoke all on function public.complete_unit_sale(uuid, bigint, uuid, uuid, boolean) from public;
grant execute on function public.complete_unit_sale(uuid, bigint, uuid, uuid, boolean)
  to authenticated, service_role;

-- 0059's four-argument call keeps working, the question unanswered. Not a
-- definer any more: it adds no right of its own, checks its caller itself,
-- and the five-argument function checks again.
create or replace function public.complete_unit_sale(
  p_listing_id       uuid,
  p_sold_price_baisa bigint,
  p_buyer_owner_id   uuid,
  p_closing_agent_id uuid
) returns void
language plpgsql
volatile
security invoker
set search_path = public, pg_temp
as $fn$
begin
  if app.current_org_id() is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to complete a sale for this organisation'
      using errcode = 'insufficient_privilege';
  end if;
  perform public.complete_unit_sale(
    p_listing_id, p_sold_price_baisa, p_buyer_owner_id, p_closing_agent_id, null::boolean);
end
$fn$;

revoke all on function public.complete_unit_sale(uuid, bigint, uuid, uuid) from public;
grant execute on function public.complete_unit_sale(uuid, bigint, uuid, uuid)
  to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  8. An annual term's mid-term additions
-- ═══════════════════════════════════════════════════════════════════════════
--
-- On the 1st, after the count: an annual subscription whose count rose above
-- what its term invoice billed owes the difference for the months left —
-- what the extra units add to one month (bracket, floor and cap all
-- respected, so an office already at the maximum owes nothing), times the
-- whole months to renewal, at most the ten an annual term charges. Over
-- 20 OMR it is invoiced at once and the term's billed count moves up; at or
-- under 20 OMR it rolls to the renewal, which counts the units anyway. A
-- fall in the count changes nothing until the renewal. Returns the invoices
-- it raised, for the cron to send.
create or replace function public.run_midterm_billing(p_now timestamptz default now())
  returns table (invoice_id uuid, org_id uuid)
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_today   date := (p_now at time zone 'Asia/Muscat')::date;
  v_months  integer;
  v_count   integer;
  v_charge  bigint;
  v_invoice uuid;
  v_renewal date;
  r         public.org_products;
begin
  if not app.is_billing_caller() then
    raise exception 'mid-term billing is a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  for r in
    select op.*
      from public.org_products op
      join public.organizations o on o.id = op.org_id
     where op.product = 'property'
       and op.status = 'active'
       and op.billing_cycle = 'annual'
       and op.current_period_end is not null
       and op.current_period_end > p_now
       and not o.is_demo
       and not o.demo_sandbox
       and o.subscription_status in ('active', 'past_due')
     for update of op
  loop
    -- this month's count, taken after the term began
    select s.unit_count into v_count
      from public.unit_count_snapshots s
     where s.org_id = r.org_id
       and s.counted_at <= p_now
       and s.counted_at >= coalesce(r.current_period_start, r.activated_at, '-infinity'::timestamptz)
       and date_trunc('month', s.counted_at at time zone 'Asia/Muscat')
         = date_trunc('month', p_now at time zone 'Asia/Muscat')
     order by s.counted_at desc
     limit 1;
    continue when v_count is null or v_count <= r.billed_quantity;

    v_renewal := (r.current_period_end at time zone 'Asia/Muscat')::date;
    v_months :=
        (extract(year  from v_renewal)::integer - extract(year  from v_today)::integer) * 12
      + (extract(month from v_renewal)::integer - extract(month from v_today)::integer)
      + case when extract(day from v_renewal)::integer > extract(day from v_today)::integer
             then 1 else 0 end;
    continue when v_months <= 1;  -- the renewal is days away and counts them
    v_months := least(v_months, 10);

    v_charge := greatest(
                  app.product_month_baisa(r, v_count, v_today)
                    - app.product_month_baisa(r, r.billed_quantity, v_today),
                  0) * v_months;
    continue when v_charge <= 20000;  -- rolled to the renewal

    -- never a second mid-term invoice for the same month
    continue when exists (
      select 1 from public.subscription_adjustments a
       where a.org_id = r.org_id and a.kind = 'midterm' and a.period_from = v_today
    );

    insert into public.subscription_invoices
      (org_id, period_start, period_end, subtotal_baisa, discount_baisa,
       tax_baisa, total_baisa, status, issued_at, due_at)
    values
      (r.org_id, v_today, v_renewal, v_charge, 0,
       0, v_charge, 'sent', p_now, p_now + interval '14 days')
    returning id into v_invoice;

    insert into public.subscription_adjustments
      (org_id, kind, units, rate_baisa, amount_baisa, period_from, period_to, invoice_id)
    values
      (r.org_id, 'midterm', v_count - r.billed_quantity,
       app.product_rate_baisa(r, v_count, v_today), v_charge, v_today, v_renewal, v_invoice);

    insert into public.subscription_invoice_lines
      (org_id, invoice_id, product, quantity, unit_rate_baisa,
       period_start, period_end, amount_baisa, tax_baisa, description,
       line_kind, active_units, counted_at, bracket_rate_baisa, rate_source,
       floor_baisa, cap_baisa, paid_months)
    values
      (r.org_id, v_invoice, 'property', v_count - r.billed_quantity,
       app.product_rate_baisa(r, v_count, v_today),
       v_today, v_renewal, v_charge, 0,
       'Units added mid-term: ' || (v_count - r.billed_quantity) || ' unit(s), '
         || r.billed_quantity || ' → ' || v_count || ' active, × '
         || v_months || ' months to renewal',
       'midterm', v_count,
       (select max(s.counted_at) from public.unit_count_snapshots s
         where s.org_id = r.org_id and s.counted_at <= p_now),
       app.subscription_bracket_rate_baisa(v_count),
       case when app.custom_rate_applies(r.custom_rate_baisa, r.custom_rate_until, v_today)
            then 'custom' else 'bracket' end,
       r.floor_baisa, r.cap_baisa, v_months);

    update public.org_products set billed_quantity = v_count where id = r.id;

    invoice_id := v_invoice;
    org_id := r.org_id;
    return next;
  end loop;
end
$fn$;

revoke all on function public.run_midterm_billing(timestamptz) from public, anon;
grant execute on function public.run_midterm_billing(timestamptz) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  9. The meter, as the owner sees it — and the warning before a rate rises
-- ═══════════════════════════════════════════════════════════════════════════
--
-- One subscription's meter: the count this month was billed on, today's live
-- count, the rate each gets, the floor and the cap, and whether the rate is
-- about to RISE — the live count has fallen into a dearer bracket, so the
-- next 1st's count will price every unit higher (the cliff, in reverse).
-- That is the warning the task queue shows before it happens.
create or replace function app.subscription_outlook(p_org_id uuid, p_now timestamptz)
  returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $fn$
declare
  v_today       date := (p_now at time zone 'Asia/Muscat')::date;
  v_month_start date := date_trunc('month', v_today)::date;
  v_next_count  date := (date_trunc('month', v_today) + interval '1 month')::date;
  v_op          public.org_products;
  v_snap        public.unit_count_snapshots;
  v_basis       integer;
  v_live        integer;
  v_live_arch   integer;
  v_rate_now    bigint;
  v_rate_next   bigint;
  v_custom_now  boolean;
  v_custom_next boolean;
begin
  select * into v_op from public.org_products
   where org_id = p_org_id and product = 'property';
  if v_op.id is null then
    return null;
  end if;

  select * into v_snap from public.unit_count_snapshots
   where org_id = p_org_id and counted_at <= p_now
   order by counted_at desc
   limit 1;

  -- this month's basis: the 1st's count once taken, else the billed figure
  v_basis := case
               when v_snap.id is not null
                    and (v_snap.counted_at at time zone 'Asia/Muscat')::date >= v_month_start
                 then v_snap.unit_count
               else v_op.billed_quantity
             end;

  select count(*) filter (where archived_at is null)::integer,
         count(*) filter (where archived_at is not null)::integer
    into v_live, v_live_arch
    from public.units
   where org_id = p_org_id and deleted_at is null
     and not app.is_income_source(type);

  v_custom_now  := app.custom_rate_applies(v_op.custom_rate_baisa, v_op.custom_rate_until, v_today);
  v_custom_next := app.custom_rate_applies(v_op.custom_rate_baisa, v_op.custom_rate_until, v_next_count);
  v_rate_now    := app.product_rate_baisa(v_op, v_basis, v_today);
  v_rate_next   := app.product_rate_baisa(v_op, v_live, v_next_count);

  return jsonb_build_object(
    'status', v_op.status,
    'cycle', v_op.billing_cycle,
    'list_rate_baisa', app.subscription_unit_rate_baisa(v_op.billing_cycle),
    'counted_at', v_snap.counted_at,
    'counted_active', v_snap.unit_count,
    'counted_archived', v_snap.archived_count,
    'basis_active', v_basis,
    'billed_active', v_op.billed_quantity,
    'billed_archived', v_op.archived_quantity,
    'live_active', v_live,
    'live_archived', v_live_arch,
    'rate_baisa', v_rate_now,
    'rate_source', case when v_custom_now then 'custom' else 'bracket' end,
    'next_rate_baisa', v_rate_next,
    'next_rate_source', case when v_custom_next then 'custom' else 'bracket' end,
    'custom_rate_baisa', v_op.custom_rate_baisa,
    'custom_rate_until', v_op.custom_rate_until,
    'floor_baisa', v_op.floor_baisa,
    'cap_baisa', v_op.cap_baisa,
    'paid_months', app.subscription_paid_months(v_op.billing_cycle),
    'month_baisa', app.product_month_baisa(v_op, v_basis, v_today),
    'next_month_baisa', app.product_month_baisa(v_op, v_live, v_next_count),
    'next_count_on', v_next_count,
    'rate_rise', (not v_custom_now and not v_custom_next and v_rate_next > v_rate_now)
  );
end
$fn$;

revoke all on function app.subscription_outlook(uuid, timestamptz) from public, anon, authenticated;
grant execute on function app.subscription_outlook(uuid, timestamptz) to service_role;

-- The owner's own meter (the Subscription tab, the task queue's warning).
create or replace function public.subscription_meter()
  returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org uuid := app.current_org_id();
begin
  if v_org is null or not app.has_org_role('owner') then
    raise exception 'the subscription is the org owner''s alone'
      using errcode = 'insufficient_privilege';
  end if;
  return app.subscription_outlook(v_org, now());
end
$fn$;

revoke all on function public.subscription_meter() from public, anon;
grant execute on function public.subscription_meter() to authenticated;

-- The warning as a notification too, for the owner's bell and daily digest:
-- one per owner per coming 1st per rate, so it is sent once and not daily.
-- Run by the notifications cron beside generate_notifications.
create or replace function public.generate_billing_notices()
  returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_count integer := 0;
  v_rows  integer;
  v_out   jsonb;
  r       record;
begin
  if not app.is_billing_caller() then
    raise exception 'billing notices are a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  for r in
    select op.org_id
      from public.org_products op
      join public.organizations o on o.id = op.org_id
     where op.product = 'property'
       and op.status in ('active', 'past_due')
       and o.subscription_status in ('active', 'past_due')
       and not o.is_demo
       and not o.demo_sandbox
  loop
    v_out := app.subscription_outlook(r.org_id, now());
    continue when v_out is null or not coalesce((v_out ->> 'rate_rise')::boolean, false);

    insert into public.notifications
      (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
       entity_type, entity_id, dedupe_key)
    select r.org_id, u.id, 'billing_rate_rise',
           'Your per-unit rate changes on ' || (v_out ->> 'next_count_on'),
           'سعر الوحدة يتغير في ' || (v_out ->> 'next_count_on'),
           'Your active units dropped to ' || (v_out ->> 'live_active')
             || ' — the rate will be recalculated to ' || (v_out ->> 'next_rate_baisa')
             || ' baisa on ' || (v_out ->> 'next_count_on') || '.',
           'تنبيه: عدد وحداتك النشطة انخفض إلى ' || (v_out ->> 'live_active')
             || ' — سيُعاد حساب السعر إلى ' || (v_out ->> 'next_rate_baisa')
             || ' بيسة في ' || (v_out ->> 'next_count_on'),
           'organization', r.org_id,
           'billing_rate_rise:' || (v_out ->> 'next_count_on') || ':' || (v_out ->> 'next_rate_baisa')
      from public.user_product_roles upr
      join public.users u on u.id = upr.user_id and u.org_id = upr.org_id and u.is_active
     where upr.org_id = r.org_id
       and upr.product = 'property'
       and upr.role = 'owner'
    on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
    do nothing;
    get diagnostics v_rows = row_count;
    v_count := v_count + v_rows;
  end loop;

  return v_count;
end
$fn$;

revoke all on function public.generate_billing_notices() from public, anon, authenticated;
grant execute on function public.generate_billing_notices() to service_role;

-- ═══════════════════════════════════════════════════════════════════════════
-- 10. Lucent's admin: negotiated rates, the meter of every client, the MRR
-- ═══════════════════════════════════════════════════════════════════════════

-- A negotiated rate, or none (a null rate clears it). The reason is required
-- — the record must say why a client pays less than the list — and so is a
-- platform admin.
create or replace function public.admin_set_custom_rate(
  p_org_id     uuid,
  p_rate_baisa bigint,
  p_reason     text,
  p_until      date
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_before jsonb;
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  if p_rate_baisa is not null then
    if p_rate_baisa < 0 then
      raise exception 'a rate is a non-negative number of baisa' using errcode = 'check_violation';
    end if;
    if v_reason is null then
      raise exception 'a negotiated rate needs its reason'
        using errcode = 'check_violation', hint = 'reason_required';
    end if;
    if char_length(v_reason) > 500 then
      raise exception 'a reason is at most 500 characters' using errcode = 'check_violation';
    end if;
    if p_until is not null and p_until <= (now() at time zone 'Asia/Muscat')::date then
      raise exception 'a negotiated rate ends on a future day' using errcode = 'check_violation';
    end if;
  end if;

  select jsonb_build_object(
           'custom_rate_baisa', custom_rate_baisa,
           'discount_reason', discount_reason,
           'custom_rate_until', custom_rate_until)
    into v_before
    from public.org_products
   where org_id = p_org_id and product = 'property';
  if v_before is null then
    raise exception 'organisation % has no property subscription', p_org_id
      using errcode = 'foreign_key_violation';
  end if;

  update public.org_products
     set custom_rate_baisa = p_rate_baisa,
         discount_reason   = case when p_rate_baisa is null then null else v_reason end,
         custom_rate_until = case when p_rate_baisa is null then null else p_until end,
         updated_at        = now()
   where org_id = p_org_id and product = 'property';

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, before_json, after_json, ip_address, user_agent)
  values (
    p_org_id, auth.uid(), 'subscription_rate_set', 'organization', p_org_id,
    v_before,
    jsonb_build_object(
      'custom_rate_baisa', p_rate_baisa,
      'discount_reason', case when p_rate_baisa is null then null else v_reason end,
      'custom_rate_until', case when p_rate_baisa is null then null else p_until end),
    app.request_ip(), app.request_user_agent()
  );
end
$fn$;

revoke all on function public.admin_set_custom_rate(uuid, bigint, text, date) from public, anon;
grant execute on function public.admin_set_custom_rate(uuid, bigint, text, date) to authenticated, service_role;

-- Every client's meter, for the admin's bracket distribution: who sits in
-- which bracket and how near a threshold. Demo offices excluded.
create or replace function public.admin_subscription_meters()
  returns table (
    org_id       uuid,
    slug         text,
    name_en      text,
    name_ar      text,
    status       text,
    cycle        text,
    basis_active integer,
    live_active  integer,
    rate_baisa   bigint,
    rate_source  text,
    month_baisa  bigint,
    mrr_baisa    bigint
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
  select o.id,
         o.slug,
         o.name_en,
         o.name_ar,
         op.status::text,
         op.billing_cycle::text,
         (x.outlook ->> 'basis_active')::integer,
         (x.outlook ->> 'live_active')::integer,
         (x.outlook ->> 'rate_baisa')::bigint,
         x.outlook ->> 'rate_source',
         (x.outlook ->> 'month_baisa')::bigint,
         app.product_mrr_baisa(op, current_date)
    from public.org_products op
    join public.organizations o on o.id = op.org_id
    cross join lateral (select app.subscription_outlook(op.org_id, now()) as outlook) x
   where op.product = 'property'
     and op.status in ('active', 'past_due', 'read_only')
     and o.subscription_status <> 'cancelled'
     and not o.is_demo
     and not o.demo_sandbox
   order by (x.outlook ->> 'live_active')::integer desc, o.slug;
end
$fn$;

revoke all on function public.admin_subscription_meters() from public, anon;
grant execute on function public.admin_subscription_meters() to authenticated, service_role;

-- 0043's admin_metrics_summary, with MRR read off the meter (0064).
create or replace function public.admin_metrics_summary()
returns table (
  mrr_baisa              bigint,
  arr_baisa              bigint,
  units_under_management bigint,
  orgs_total             bigint,
  orgs_trial             bigint,
  orgs_active            bigint,
  orgs_past_due          bigint,
  orgs_read_only         bigint,
  orgs_cancelled         bigint,
  churn_rate_pct         numeric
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
  with money as (
    -- The money reconciles with invoicing BY CONSTRUCTION: it reads the very
    -- org_products rows generate_subscription_invoice() bills, at the SAME
    -- per-unit-per-MONTH rate app.subscription_unit_rate_baisa() charges (650
    -- monthly, 542 annual), so the dashboard MRR cannot drift from what is
    -- actually invoiced. An annual line contributes its monthly rate to MRR and
    -- 12× that to ARR — exactly the 12-months-upfront the invoice draws. "Active"
    -- is every product still owed on: active / past_due / read_only (a read-only
    -- org is unpaid, not unbilled). Never reads organizations.billed_units.
    -- Excluding demo workspaces (0043): a showroom's units are not revenue. The
    -- organisation filter is what retires a leaver, fleet's wording exactly:
    -- cancel_subscription() flips subscription_status and never touches
    -- org_products, so without it a cancelled org's still-'active' product row
    -- would sit in MRR forever.
    select
      -- 0064: each subscription's month from the meter (rate or negotiated
      -- rate, floor, cap), an annual term's two free months spread over the
      -- year — so MRR is what actually arrives, not units × a list rate.
      coalesce(sum(app.product_mrr_baisa(op, current_date)), 0) as mrr,
      -- Units under management is a PROPERTY concept, so it sums billed_quantity
      -- over the 'property' product only — the same basis admin_units_growth
      -- reconciles to through the unit_count_snapshots it reads.
      coalesce(sum(op.billed_quantity::bigint)
                 filter (where op.product = 'property'), 0)                  as units
      from public.org_products op
      join public.organizations o on o.id = op.org_id
     where op.status in ('active', 'past_due', 'read_only')
       and not o.is_demo
       and o.subscription_status <> 'cancelled'
  ),
  orgs as (
    -- Excluding demo workspaces (0043) — from EVERY count, so the churn
    -- denominator moves with the total: a demo that can never cancel was
    -- diluting the rate.
    select
      count(*)                                                            as total,
      count(*) filter (where subscription_status = 'trial')              as t_trial,
      count(*) filter (where subscription_status = 'active')             as t_active,
      count(*) filter (where subscription_status = 'past_due')           as t_past_due,
      count(*) filter (where subscription_status = 'read_only')          as t_read_only,
      count(*) filter (where subscription_status = 'cancelled')          as t_cancelled
    from public.organizations o
    where not o.is_demo
  )
  -- sum() over bigint returns numeric, so the money/unit totals are cast back to
  -- bigint to match the declared result type; the counts are already bigint.
  select
    money.mrr::bigint,
    (money.mrr * 12)::bigint,
    money.units::bigint,
    orgs.total,
    orgs.t_trial,
    orgs.t_active,
    orgs.t_past_due,
    orgs.t_read_only,
    orgs.t_cancelled,
    case when orgs.total = 0 then 0::numeric
         else round(orgs.t_cancelled::numeric * 100 / orgs.total, 2) end
  from money, orgs;
end
$fn$;

revoke all on function public.admin_metrics_summary() from public, anon;
grant execute on function public.admin_metrics_summary() to authenticated, service_role;

-- 0043's admin_revenue_summary, its locked-in annual arm read off the meter
-- (0064): locked_in_month = collected_month + the monthly equivalent
-- (app.product_mrr_baisa: the term's month at its billed count, × 10 / 12)
-- of every prepaid annual property term; every other definition 0043's.
create or replace function public.admin_revenue_summary()
returns table (
  collected_month_baisa bigint,
  due_month_baisa       bigint,
  expected_month_baisa  bigint,
  locked_in_month_baisa bigint,
  at_risk_month_baisa   bigint,
  monthly_orgs          bigint,
  annual_orgs           bigint,
  monthly_units         bigint,
  annual_units          bigint,
  new_orgs_month        bigint,
  pending_cancellations bigint,
  cancelled_month       bigint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_month timestamptz := date_trunc('month', now());
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  return query
  with collected as (
    -- collected_month: paid subscription invoices whose payment landed this
    -- month. paid_at, not period_start — this is cash movement, not coverage.
    -- The organizations join is the 0043 quarantine: a demo invoice is not
    -- cash.
    select coalesce(sum(si.total_baisa), 0)::bigint as amount
      from public.subscription_invoices si
      join public.organizations o on o.id = si.org_id
     where si.status = 'paid'
       and si.paid_at >= v_month
       and not o.is_demo
  ),
  due as (
    -- due_month: open invoices (sent/overdue) due before next month begins.
    -- No lower bound on purpose — an overdue invoice from March is still
    -- money expected in September. Demo excluded: nobody expects a showroom
    -- to pay.
    select coalesce(sum(si.total_baisa), 0)::bigint as amount
      from public.subscription_invoices si
      join public.organizations o on o.id = si.org_id
     where si.status in ('sent', 'overdue')
       and si.due_at < (v_month + interval '1 month')
       and not o.is_demo
  ),
  locked_annual as (
    -- The prepaid-annual arm of locked_in_month: live annual property terms
    -- at their monthly equivalent, admitted only when a PAID invoice actually
    -- covers today — an annual row whose year was never settled is a promise,
    -- not a lock. The rate comes from app.subscription_unit_rate_baisa so a
    -- re-price moves this number the day it moves the invoices. The
    -- organizations join is 0043's symmetry with collected/due — a demo could
    -- never reach here without a paid invoice, but the exclusion does not
    -- lean on that.
    -- 0064: the term's monthly equivalent from the meter (month × 10 / 12).
    select coalesce(sum(app.product_mrr_baisa(op, current_date)), 0)::bigint as amount
      from public.org_products op
      join public.organizations o on o.id = op.org_id
     where op.product = 'property'
       and op.billing_cycle = 'annual'
       and op.status in ('active', 'past_due', 'read_only')
       and op.current_period_end > now()
       and not o.is_demo
       and exists (
         select 1
           from public.subscription_invoices si
          where si.org_id = op.org_id
            and si.status = 'paid'
            and si.period_start <= current_date
            and si.period_end > current_date
       )
  ),
  at_risk as (
    -- at_risk_month, per organisation: the same open invoices as due, kept
    -- only when their org FAILS locked_annual's probe — no live annual
    -- property term with a paid invoice covering today. Intersected per org
    -- rather than subtracted as buckets, because the bucket arithmetic let
    -- one org's prepaid year hide another org's unpaid invoice. A subset of
    -- due by construction, so the sum needs no clamp — and the 0043 join
    -- keeps it one: demo invoices left due, and they leave at_risk with it.
    -- The not-exists probe stays PER ORG, untouched.
    select coalesce(sum(si.total_baisa), 0)::bigint as amount
      from public.subscription_invoices si
      join public.organizations o on o.id = si.org_id
     where si.status in ('sent', 'overdue')
       and si.due_at < (v_month + interval '1 month')
       and not o.is_demo
       and not exists (
         select 1
           from public.org_products op
          where op.org_id = si.org_id
            and op.product = 'property'
            and op.billing_cycle = 'annual'
            and op.status in ('active', 'past_due', 'read_only')
            and op.current_period_end > now()
            and exists (
              select 1
                from public.subscription_invoices paid
               where paid.org_id = op.org_id
                 and paid.status = 'paid'
                 and paid.period_start <= current_date
                 and paid.period_end > current_date
            )
       )
  ),
  fleet as (
    -- The billable property fleet by cycle. Same "still owed on" statuses as
    -- 0026's MRR: a read-only org is unpaid, not unbilled — no
    -- current_period_end guard on purpose. The organisations join is what
    -- retires an org: cancel_subscription() flips subscription_status and
    -- never touches org_products, so without it a cancelled org's
    -- still-'active' product row would sit in these counts forever. The same
    -- join now also drops the demo workspace (0043).
    select
      count(distinct op.org_id) filter (where op.billing_cycle = 'monthly') as m_orgs,
      count(distinct op.org_id) filter (where op.billing_cycle = 'annual')  as a_orgs,
      coalesce(sum(op.billed_quantity::bigint)
                 filter (where op.billing_cycle = 'monthly'), 0)            as m_units,
      coalesce(sum(op.billed_quantity::bigint)
                 filter (where op.billing_cycle = 'annual'), 0)             as a_units
      from public.org_products op
      join public.organizations o on o.id = op.org_id
     where op.product = 'property'
       and op.status in ('active', 'past_due', 'read_only')
       and o.subscription_status <> 'cancelled'
       and not o.is_demo
  ),
  orgs as (
    -- Excluding demo workspaces (0043) from every count: a showroom is never
    -- a new customer, never a pending cancellation, never churn.
    select
      count(*) filter (where o.created_at >= v_month) as new_month,
      count(*) filter (where o.cancel_at_period_end
                         and o.subscription_status <> 'cancelled') as pending,
      -- cancelled_month's single signal, per the definition above: the
      -- cancel_subscription() audit row inside the month, and nothing else —
      -- org_products.cancelled_at is a tidy-up stamp, not a cancellation.
      count(*) filter (
        where o.subscription_status = 'cancelled'
          and exists (
            select 1 from public.audit_log al
             where al.org_id = o.id
               and al.action = 'subscription_cancelled'
               and al.created_at >= v_month
          )
      ) as cancelled
      from public.organizations o
     where not o.is_demo
  )
  -- sum() over bigint returns numeric, so the money/unit totals are cast back
  -- to bigint to match the declared result type, the 0026 precedent.
  select
    collected.amount,
    due.amount,
    (collected.amount + due.amount)::bigint,
    (collected.amount + locked_annual.amount)::bigint,
    at_risk.amount,
    fleet.m_orgs::bigint,
    fleet.a_orgs::bigint,
    fleet.m_units::bigint,
    fleet.a_units::bigint,
    orgs.new_month::bigint,
    orgs.pending::bigint,
    orgs.cancelled::bigint
  from collected, due, locked_annual, at_risk, fleet, orgs;
end
$fn$;

revoke all on function public.admin_revenue_summary() from public, anon;
grant execute on function public.admin_revenue_summary() to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  Self-check
-- ═══════════════════════════════════════════════════════════════════════════

select public.install_updated_at_triggers();
select public.assert_security_invariants();
