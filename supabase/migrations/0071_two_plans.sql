-- ═══════════════════════════════════════════════════════════════════════════
--  0071 — TWO FLAT PLANS (founder doc "Lucent — New Pricing: Two Flat Plans",
--  2026-10-04). This REPLACES every earlier pricing model; it does not layer
--  on top of one.
-- ═══════════════════════════════════════════════════════════════════════════
--
-- The price list:
--
--   بيع العقارات  sales   offices that sell property            29 OMR a month · 290 a year
--   إدارة الأملاك rental  offices that manage rentals for owners  49 OMR a month · 490 a year
--
-- Everything unlimited in both. A year is ten months' price for twelve —
-- presented only as "two months free", never as a rate. No setup, import or
-- training fee. One flat charge per period: nothing is counted, ever.
--
-- What this migration DELETES, outright (doc §2, "delete it, don't disable it"):
-- the unit meter (unit_count_snapshots, take_unit_snapshot and every count it
-- fed), the per-unit, bracket, floor and cap arithmetic, negotiated per-unit
-- rates, the vacancy ramp-up offer and its credits, mid-term additions and
-- restored-unit charges (subscription_adjustments), the owner's meter and its
-- rate-rise and ramp-ending notices, the invoice line's working columns, the
-- quiet archive-abuse flags (account_flag_reviews, sign_in_events,
-- unit_archive_events) and the unit-growth report the meter fed.
--
-- What it KEEPS, organisational: archiving, the automatic archive of sold and
-- finished units, and ONE guardrail — a unit with an active tenancy, an open
-- listing or payments still scheduled cannot be archived, because archiving it
-- would hide live obligations from the office. Nothing about it is billing.
--
-- The subscription record stays the office's one org_products row (product
-- 'property', the invisible constant since 0034), now carrying exactly the
-- doc's §3 fields: plan, billing cycle, list price, negotiated price + its
-- reason, trial start, the founder's decision-call date, conversion, and — for
-- an office signed under per-unit pricing — its old price and until when it
-- holds (§7). The subscription STATUS stays where every write gate already
-- reads it (organizations.subscription_status, mirrored on the row): 'past_due'
-- is the doc's 'grace' — fourteen days of full access — under its old name, so
-- no gate anywhere changes meaning.
--
-- Plan gating (§3): the plan decides which module the office SEES. 'sales'
-- shows the sales side (listings, buyers, commissions, developers, the public
-- site); 'rental' shows the rental side (tenants, owners, contracts, cheques,
-- payments, expenses, utilities, maintenance, income sources). Buildings and
-- units serve both. both_modules is Lucent's own switch for the FAQ's "we
-- arrange both" — and for the demo office, which shows everything.
--
-- Trials (§3): seven days, no card, full access to the plan's module. The
-- founder records a decision-call date; day five and day seven surface in the
-- admin's task queue; at the end the office turns read-only — never locked
-- out, everything exportable — until the first invoice is paid.

-- ═══════════════════════════════════════════════════════════════════════════
--  1. The price list
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function app.plan_price_baisa(p_plan text, p_cycle public.billing_cycle)
  returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select (case p_plan
            when 'sales'  then case p_cycle when 'annual' then 290000 else 29000 end
            when 'rental' then case p_cycle when 'annual' then 490000 else 49000 end
          end)::bigint
$fn$;

revoke all on function app.plan_price_baisa(text, public.billing_cycle) from public, anon;
grant execute on function app.plan_price_baisa(text, public.billing_cycle) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  2. The subscription record
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.org_products
  add column if not exists plan               text,
  add column if not exists price_baisa        bigint,
  add column if not exists custom_price_baisa bigint,
  add column if not exists both_modules       boolean not null default false,
  add column if not exists trial_started_at   timestamptz,
  add column if not exists decision_call_on   date,
  add column if not exists converted_at       timestamptz,
  add column if not exists legacy_price_baisa bigint,
  add column if not exists legacy_price_until date;

-- §7 — an office signed under per-unit pricing keeps its terms until its term
-- ends, then moves to the flat plan with sixty days' written notice. Its old
-- price for one period of its own cycle is read off the old engine ONCE, here,
-- before that engine is deleted below: what it last billed, at the count it
-- last billed. It holds until the later of the term's end and sixty days from
-- today, and it never makes the office pay MORE than the new list
-- (app.subscription_price_baisa takes the lesser) — the notice protects an
-- office from a rise; it was never meant to keep one above the public price.
-- Only offices that have actually paid Lucent are on terms at all: a trial,
-- expired or not, moves to the flat plan with nothing to protect.
do $do$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'org_products'
                and column_name = 'billed_quantity')
     and exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'app' and p.proname = 'product_month_baisa') then
    execute $sql$
      update public.org_products op
         set legacy_price_baisa = app.product_month_baisa(op, op.billed_quantity, current_date)
                                  * app.subscription_paid_months(op.billing_cycle),
             legacy_price_until = greatest(coalesce(o.current_period_end::date, current_date),
                                           current_date + 60)
        from public.organizations o
       where o.id = op.org_id
         and op.product = 'property'
         and op.legacy_price_baisa is null
         and not o.is_demo
         and not o.demo_sandbox
         and o.subscription_status in ('active', 'past_due', 'read_only')
         and exists (select 1 from public.subscription_invoices si
                      where si.org_id = o.id and si.status = 'paid')
    $sql$;
  end if;
end
$do$;

-- Every office the per-unit model knew managed rentals: that is the plan it
-- matches. The founder moves any that sell from the client page.
update public.org_products set plan = 'rental' where plan is null;

-- The demo office shows the whole product, both sides.
update public.org_products op
   set both_modules = true
  from public.organizations o
 where o.id = op.org_id and o.is_demo and not op.both_modules;

-- A trial already running started when its office did.
update public.org_products op
   set trial_started_at = o.created_at
  from public.organizations o
 where o.id = op.org_id
   and op.trial_started_at is null
   and o.subscription_status = 'trial';

-- The list price follows the plan and the cycle; nothing else ever writes it.
create or replace function app.org_products_price()
  returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  new.price_baisa := app.plan_price_baisa(new.plan, new.billing_cycle);
  return new;
end
$fn$;

revoke all on function app.org_products_price() from public, anon, authenticated;

drop trigger if exists org_products_price on public.org_products;
create trigger org_products_price
  before insert or update of plan, billing_cycle on public.org_products
  for each row execute function app.org_products_price();

update public.org_products
   set price_baisa = app.plan_price_baisa(plan, billing_cycle)
 where price_baisa is distinct from app.plan_price_baisa(plan, billing_cycle);

alter table public.org_products
  alter column plan set default 'rental',
  alter column plan set not null,
  alter column price_baisa set not null;

alter table public.org_products drop constraint if exists org_products_plan_check;
alter table public.org_products
  add constraint org_products_plan_check check (plan in ('sales', 'rental'));
alter table public.org_products drop constraint if exists org_products_price_baisa_check;
alter table public.org_products
  add constraint org_products_price_baisa_check check (price_baisa >= 0);
alter table public.org_products drop constraint if exists org_products_custom_price_baisa_check;
alter table public.org_products
  add constraint org_products_custom_price_baisa_check
  check (custom_price_baisa is null or custom_price_baisa >= 0);
alter table public.org_products drop constraint if exists org_products_legacy_price_check;
alter table public.org_products
  add constraint org_products_legacy_price_check
  check (legacy_price_baisa is null or (legacy_price_baisa >= 0 and legacy_price_until is not null));

-- ═══════════════════════════════════════════════════════════════════════════
--  3. The old engine, deleted
-- ═══════════════════════════════════════════════════════════════════════════

drop function if exists public.subscription_meter();
drop function if exists app.subscription_outlook(uuid, timestamptz);
drop function if exists public.admin_subscription_meters();
drop function if exists public.admin_set_custom_rate(uuid, bigint, text, date);
drop function if exists public.admin_grant_ramp_up(uuid, integer, text, date);
drop function if exists public.admin_ramp_ups();
drop function if exists public.run_ramp_credits(timestamptz);
drop function if exists public.run_midterm_billing(timestamptz);
drop function if exists public.take_unit_snapshot(timestamptz);
drop function if exists public.admin_units_growth(integer);
drop function if exists public.generate_billing_notices(timestamptz);
drop function if exists public.admin_account_flags();
drop function if exists public.admin_review_account_flag(uuid, text, numeric);
drop function if exists public.record_sign_in();
drop function if exists public.admin_metrics_summary();
drop function if exists public.admin_revenue_summary();
drop function if exists public.provision_subscription(
  uuid, text, text, text, text, integer, public.billing_cycle, public.language_code, text);
drop function if exists app.generate_subscription_invoice_core(uuid, date);
drop function if exists app.product_mrr_baisa(public.org_products, date);
drop function if exists app.product_month_baisa(public.org_products, integer, date);
drop function if exists app.product_rate_baisa(public.org_products, integer, date);
drop function if exists app.product_ladder_rate_baisa(public.org_products, integer);
drop function if exists app.ramp_applies(public.org_products, date);
drop function if exists app.ramp_full_price_from(public.org_products);
drop function if exists app.custom_rate_applies(bigint, date, date);
drop function if exists app.subscription_line_baisa(integer, public.billing_cycle);
drop function if exists app.subscription_month_baisa(integer, bigint, bigint, bigint);
drop function if exists app.subscription_bracket_rate_baisa(integer);
drop function if exists app.subscription_floor_baisa(public.billing_cycle);
drop function if exists app.subscription_cap_baisa(public.billing_cycle);
drop function if exists app.subscription_unit_rate_baisa(public.billing_cycle);
drop function if exists app.subscription_paid_months(public.billing_cycle);
drop function if exists app.annual_unit_year_baisa();
drop function if exists app.midterm_is_billable(integer, bigint);
drop function if exists app.record_unit_restored(uuid, timestamptz, timestamptz);
drop function if exists app.unit_is_earning(uuid);
drop function if exists app.unit_archive_blocker(uuid, date);

drop trigger if exists units_record_archive_event on public.units;
drop function if exists app.record_unit_archive_event();

-- Recreated in §5 without the per-unit columns.
drop view if exists public.org_billing;
drop view if exists public.org_product_billing;

alter table public.org_products
  drop column if exists unit_rate_baisa,
  drop column if exists billed_quantity,
  drop column if exists archived_quantity,
  drop column if exists earning_quantity,
  drop column if exists custom_rate_baisa,
  drop column if exists custom_rate_until,
  drop column if exists floor_baisa,
  drop column if exists cap_baisa,
  drop column if exists ramp_up_months,
  drop column if exists ramp_up_started_at,
  drop column if exists ramp_up_ends_at,
  drop column if exists ramp_up_granted_by,
  drop column if exists ramp_up_reason;

alter table public.organizations
  drop column if exists billed_units,
  drop column if exists unit_rate_baisa;

-- Old invoices keep their amounts and their description, which always spelled
-- the working out in words; only the columns that fed the per-unit PDF go.
alter table public.subscription_invoice_lines
  drop column if exists line_kind,
  drop column if exists active_units,
  drop column if exists archived_units,
  drop column if exists counted_at,
  drop column if exists bracket_rate_baisa,
  drop column if exists rate_source,
  drop column if exists monthly_subtotal_baisa,
  drop column if exists floor_baisa,
  drop column if exists cap_baisa,
  drop column if exists floor_applied,
  drop column if exists cap_applied,
  drop column if exists paid_months,
  drop column if exists ramp_up_active,
  drop column if exists earning_units,
  drop column if exists total_active_units,
  drop column if exists ramp_up_saving_baisa;

-- Money owed for restored units, mid-term additions and ramp credits that no
-- invoice ever drew is simply not owed any more: nothing is ever re-invoiced.
drop table if exists public.subscription_adjustments;
drop table if exists public.unit_count_snapshots;
drop table if exists public.unit_archive_events;
drop table if exists public.account_flag_reviews;
drop table if exists public.sign_in_events;

-- A "your rate rises" or "your ramp-up ends" notice is about a price list that
-- no longer exists.
delete from public.notifications where type in ('billing_rate_rise', 'billing_ramp_ending');

-- The negotiated price is never without its reason — 0064's rule, moved from
-- the per-unit rate (whose constraint left with its column) to the price.
alter table public.org_products drop constraint if exists org_products_discount_reason_required;
alter table public.org_products
  add constraint org_products_discount_reason_required
  check (custom_price_baisa is null or (discount_reason is not null and btrim(discount_reason) <> ''));

-- ═══════════════════════════════════════════════════════════════════════════
--  4. One flat line per invoice
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.subscription_invoice_lines
  add column if not exists plan          text,
  add column if not exists billing_cycle public.billing_cycle;
alter table public.subscription_invoice_lines drop constraint if exists subscription_invoice_lines_plan_check;
alter table public.subscription_invoice_lines
  add constraint subscription_invoice_lines_plan_check check (plan is null or plan in ('sales', 'rental'));
grant select (plan, billing_cycle) on public.subscription_invoice_lines to authenticated;

-- What one period starting on p_on costs this office: the negotiated price
-- when there is one, else the list price — and, while an office's old
-- per-unit terms still hold (§7), the lesser of those and its old price.
create or replace function app.subscription_price_baisa(p_op public.org_products, p_on date)
  returns bigint
language sql
stable
set search_path = public, pg_temp
as $fn$
  select case
           when (p_op).legacy_price_baisa is not null and p_on < (p_op).legacy_price_until
             then least((p_op).legacy_price_baisa, coalesce((p_op).custom_price_baisa, (p_op).price_baisa))
           else coalesce((p_op).custom_price_baisa, (p_op).price_baisa)
         end
$fn$;

revoke all on function app.subscription_price_baisa(public.org_products, date) from public, anon;
grant execute on function app.subscription_price_baisa(public.org_products, date) to authenticated, service_role;

-- MRR: the period's price spread over its months — an annual plan contributes
-- its price ÷ 12 (§6).
create or replace function app.subscription_mrr_baisa(p_op public.org_products, p_on date)
  returns bigint
language sql
stable
set search_path = public, pg_temp
as $fn$
  select round(app.subscription_price_baisa(p_op, p_on)::numeric
               / app.subscription_cycle_months((p_op).billing_cycle))::bigint
$fn$;

revoke all on function app.subscription_mrr_baisa(public.org_products, date) from public, anon;
grant execute on function app.subscription_mrr_baisa(public.org_products, date) to authenticated, service_role;

-- THE INVOICE (§3.5): one flat line — the plan, the period, the amount. No
-- counts, no arithmetic, nothing to dispute. The two doors are 0041's: a
-- billing job, or the office's owner invoicing their own renewal.
create or replace function app.generate_subscription_invoice_core(p_org_id uuid, p_period_start date)
  returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_invoice_id uuid;
  v_op         public.org_products;
  v_amount     bigint;
  v_end        date;
begin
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

  select id into v_invoice_id
    from public.subscription_invoices
   where org_id = p_org_id
     and period_start = p_period_start
     and status <> 'void'
   limit 1;
  if v_invoice_id is not null then
    return v_invoice_id;
  end if;

  select * into v_op
    from public.org_products
   where org_id = p_org_id
     and product = 'property'
     and status in ('trial', 'active', 'past_due', 'read_only');
  if v_op.id is null then
    return null;  -- nothing to bill
  end if;

  v_amount := app.subscription_price_baisa(v_op, p_period_start);
  v_end := (p_period_start + make_interval(months => app.subscription_cycle_months(v_op.billing_cycle)))::date;

  insert into public.subscription_invoices
    (org_id, period_start, period_end, subtotal_baisa, discount_baisa,
     tax_baisa, total_baisa, status, issued_at, due_at)
  values
    (p_org_id, p_period_start, v_end, v_amount, 0,
     0, v_amount, 'sent', now(), p_period_start::timestamptz)
  returning id into v_invoice_id;

  insert into public.subscription_invoice_lines
    (org_id, invoice_id, product, quantity, unit_rate_baisa,
     period_start, period_end, amount_baisa, tax_baisa, description,
     plan, billing_cycle)
  values
    (p_org_id, v_invoice_id, 'property', 1, v_amount,
     p_period_start, v_end, v_amount, 0,
     'Lucent — ' || case v_op.plan when 'sales' then 'Property Sales' else 'Property Management' end
       || ' · ' || case v_op.billing_cycle when 'annual' then 'annual, two months free' else 'monthly' end
       || ' · ' || p_period_start || ' to ' || v_end,
     v_op.plan, v_op.billing_cycle);

  return v_invoice_id;
end
$fn$;

revoke all on function app.generate_subscription_invoice_core(uuid, date)
  from public, anon, authenticated;
grant execute on function app.generate_subscription_invoice_core(uuid, date) to service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  5. What the owner (and Lucent's admin) read about the subscription
-- ═══════════════════════════════════════════════════════════════════════════

create view public.org_billing
  with (security_barrier = true, security_invoker = false) as
  select o.id,
         o.slug,
         o.custom_domain,
         o.subscription_status,
         o.billing_cycle,
         o.trial_ends_at,
         o.current_period_start,
         o.current_period_end,
         o.grace_period_ends_at,
         o.cancel_at_period_end,
         o.cancellation_requested_at,
         o.cancellation_reason
    from public.organizations o
   where (o.id = app.current_org_id() and app.has_org_role('owner'::public.product_role))
      or (app.is_platform_admin() and not o.demo_sandbox);

revoke all on public.org_billing from anon, authenticated;
grant select on public.org_billing to authenticated, service_role;

-- The negotiated price's REASON and the founder's decision-call date are
-- Lucent's own notes, so only Lucent's admin is handed them.
create view public.org_product_billing
  with (security_barrier = true, security_invoker = false) as
  select p.id,
         p.org_id,
         p.product,
         p.status,
         p.plan,
         p.both_modules,
         p.billing_cycle,
         p.price_baisa,
         p.custom_price_baisa,
         p.legacy_price_baisa,
         p.legacy_price_until,
         app.subscription_price_baisa(p, (now() at time zone 'Asia/Muscat')::date) as current_price_baisa,
         app.subscription_price_baisa(
           p, coalesce(p.current_period_end::date, (now() at time zone 'Asia/Muscat')::date)
         ) as renewal_price_baisa,
         p.activated_at,
         p.current_period_start,
         p.current_period_end,
         p.cancelled_at,
         p.trial_started_at,
         p.converted_at,
         case when app.is_platform_admin() then p.discount_reason end as discount_reason,
         case when app.is_platform_admin() then p.decision_call_on end as decision_call_on
    from public.org_products p
   where (p.org_id = app.current_org_id() and app.has_org_role('owner'::public.product_role))
      or (app.is_platform_admin()
          and not exists (
            select 1 from public.organizations o where o.id = p.org_id and o.demo_sandbox
          ));

revoke all on public.org_product_billing from anon, authenticated;
grant select on public.org_product_billing to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  6. Signing up: a plan, a cycle, and the free week
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.checkout_requests
  add column if not exists plan  text,
  add column if not exists trial boolean not null default false;
alter table public.checkout_requests drop constraint if exists checkout_requests_plan_check;
alter table public.checkout_requests
  add constraint checkout_requests_plan_check check (plan is null or plan in ('sales', 'rental'));
-- A request from before this migration named units; one from after names a plan.
alter table public.checkout_requests alter column units drop not null;

-- The anon INSERT grant, re-issued with the two new columns. Column-named as
-- always; status and created_at stay the defaults' alone.
grant insert (
  id, requested_slug, office_name, contact_name, email, phone, plan_cycle, units, locale,
  referral_code, referral_source, payment_provider, payment_order_id, plan, trial
) on public.checkout_requests to anon;
grant select (plan, trial) on public.checkout_requests to authenticated;

-- The website's anonymous row (0038) now names a plan instead of a unit count.
drop policy if exists checkout_requests_anon_insert on public.checkout_requests;
create policy checkout_requests_anon_insert on public.checkout_requests
  for insert to anon
  with check (
    status = 'requested'
    and plan_cycle in ('monthly', 'annual')
    and plan in ('sales', 'rental')
  );

-- A request becomes a live office. p_trial: the free week — no money moved,
-- no invoice, read-only in seven days unless the first invoice is paid by
-- then. Otherwise the money already moved at checkout and the first invoice
-- is issued paid, exactly as 0041 did. One free week per email address.
create or replace function public.provision_subscription(
  p_request_id        uuid,
  p_slug              text,
  p_name_en           text,
  p_name_ar           text,
  p_owner_email       text,
  p_plan              text,
  p_cycle             public.billing_cycle,
  p_language          public.language_code,
  p_payment_reference text default null,
  p_trial             boolean default false
) returns jsonb
language plpgsql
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

  if p_plan is null or p_plan not in ('sales', 'rental') then
    raise exception 'a subscription needs a plan: sales or rental'
      using errcode = 'check_violation';
  end if;
  if v_email = '' then
    raise exception 'a subscription needs the owner email that will redeem the invitation'
      using errcode = 'check_violation';
  end if;

  if coalesce(p_trial, false) and exists (
    select 1 from public.checkout_requests r
     where r.id <> p_request_id
       and r.trial
       and r.status = 'provisioned'
       and lower(r.email) = v_email
  ) then
    raise exception 'this email has already had its free week'
      using errcode = 'check_violation', hint = 'trial_used';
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
    if coalesce(p_trial, false) then
      insert into public.organizations
        (name_en, name_ar, slug, default_language,
         subscription_status, billing_cycle, trial_ends_at)
      values
        (btrim(p_name_en), btrim(p_name_ar), v_slug, p_language,
         'trial', p_cycle, now() + interval '7 days')
      returning id into v_org;
    else
      insert into public.organizations
        (name_en, name_ar, slug, default_language,
         subscription_status, billing_cycle, current_period_start, current_period_end)
      values
        (btrim(p_name_en), btrim(p_name_ar), v_slug, p_language,
         'active', p_cycle, current_date, v_end)
      returning id into v_org;
    end if;
  exception when unique_violation then
    raise exception 'subdomain % was claimed while this request was being provisioned', v_slug
      using errcode = 'unique_violation';
  end;

  insert into public.org_settings (org_id) values (v_org)
    on conflict (org_id) do nothing;

  if coalesce(p_trial, false) then
    insert into public.org_products
      (org_id, product, status, plan, billing_cycle, trial_started_at)
    values
      (v_org, 'property', 'trial', p_plan, p_cycle, now());
  else
    insert into public.org_products
      (org_id, product, status, plan, billing_cycle,
       activated_at, current_period_start, current_period_end)
    values
      (v_org, 'property', 'active', p_plan, p_cycle,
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
  end if;

  -- The owner invitation, minted exactly the way create_invitation() mints one
  -- (0041): two gen_random_uuid()s, hyphens stripped, sha256 hex stored, raw
  -- token returned once. Fourteen days, so an onboarding email delayed over a
  -- weekend never strands an office.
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
         processed_at       = now(),
         plan               = coalesce(plan, p_plan),
         trial              = coalesce(p_trial, false)
   where id = p_request_id;

  -- §3: every free week starts with a decision call for the founder to book.
  if coalesce(p_trial, false) then
    perform app.notify_admin(
      'trial_started',
      'New free week: ' || btrim(p_name_en),
      'أسبوع مجاني جديد: ' || btrim(p_name_ar),
      concat_ws(' · ',
        case p_plan when 'sales' then 'Property Sales' else 'Property Management' end,
        v_email, 'Book the decision call.'),
      concat_ws(' · ',
        case p_plan when 'sales' then 'بيع العقارات' else 'إدارة الأملاك' end,
        v_email, 'احجز اتصال القرار.'),
      '/admin/organizations/' || v_org,
      'trial_started:' || v_org
    );
  end if;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    v_org, v_admin, 'subscription_provisioned', 'organization', v_org,
    jsonb_build_object(
      'request_id', p_request_id,
      'slug', v_slug,
      'plan', p_plan,
      'cycle', p_cycle,
      'trial', coalesce(p_trial, false),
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
  uuid, text, text, text, text, text, public.billing_cycle, public.language_code, text, boolean
) from public, anon;
grant execute on function public.provision_subscription(
  uuid, text, text, text, text, text, public.billing_cycle, public.language_code, text, boolean
) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  7. The free week, and how it ends
-- ═══════════════════════════════════════════════════════════════════════════

-- The founder's free-week reminders (§3) go where his other tasks arrive:
-- 0047's notification centre, which is also emailed. A week opens with a
-- decision call to book; day 5 and day 7 put it back in front of him.
alter table public.admin_notifications drop constraint if exists admin_notifications_kind_check;
alter table public.admin_notifications add constraint admin_notifications_kind_check
  check (kind in (
    'affiliate_signup', 'referral_signup', 'referral_converted',
    'commission_eligible', 'affiliate_suspicious', 'payout_recorded',
    'prospect_new', 'trial_started', 'trial_day_5', 'trial_day_7'));

-- The grace sweep (0027, 14 days) gains the trial's end: a free week that ran
-- out turns the office read-only — readable and exportable, never locked out.
-- It also queues the day-5 and day-7 reminders, counted back from the week's
-- end in Muscat days — so a week Lucent extended reminds again before its new
-- end, and the daily run (07:00 Muscat) lands each one on the morning of its day.
create or replace function public.run_billing_grace_sweep(p_now timestamptz default now())
  returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := auth.uid();
  v_count integer := 0;
  r       record;
begin
  if not app.is_billing_caller() then
    raise exception 'the grace sweep is a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  for r in
    update public.organizations
       set subscription_status = 'read_only'
     where subscription_status = 'past_due'
       and grace_period_ends_at is not null
       and grace_period_ends_at <= p_now
    returning id
  loop
    v_count := v_count + 1;
    insert into public.audit_log
      (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
    values (
      r.id, v_admin, 'subscription_read_only', 'organization', r.id,
      jsonb_build_object('reason', 'grace_period_elapsed'),
      app.request_ip(), app.request_user_agent()
    );
  end loop;

  for r in
    update public.organizations
       set subscription_status = 'read_only'
     where subscription_status = 'trial'
       and trial_ends_at is not null
       and trial_ends_at <= p_now
       and not is_demo
       and not demo_sandbox
    returning id
  loop
    v_count := v_count + 1;
    update public.org_products
       set status = 'read_only'
     where org_id = r.id and product = 'property' and status = 'trial';
    insert into public.audit_log
      (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
    values (
      r.id, v_admin, 'subscription_read_only', 'organization', r.id,
      jsonb_build_object('reason', 'trial_ended'),
      app.request_ip(), app.request_user_agent()
    );
  end loop;

  -- Day 5 (two days left) and day 7 (the last day) of every running week.
  for r in
    select o.id, o.name_en, o.name_ar, p.decision_call_on,
           (o.trial_ends_at at time zone 'Asia/Muscat')::date as ends_on,
           (o.trial_ends_at at time zone 'Asia/Muscat')::date
             - (p_now at time zone 'Asia/Muscat')::date - 1 as days_left
      from public.organizations o
      left join public.org_products p on p.org_id = o.id and p.product = 'property'
     where o.subscription_status = 'trial'
       and o.trial_ends_at > p_now
       and not o.is_demo
       and not o.demo_sandbox
  loop
    continue when r.days_left > 2;
    perform app.notify_admin(
      case when r.days_left <= 0 then 'trial_day_7' else 'trial_day_5' end,
      case when r.days_left <= 0 then 'Free week, last day: ' else 'Free week, day 5: ' end || r.name_en,
      case when r.days_left <= 0 then 'الأسبوع المجاني، اليوم الأخير: ' else 'الأسبوع المجاني، اليوم الخامس: ' end || r.name_ar,
      case when r.days_left <= 0
           then 'The office turns read-only when the week ends unless its first invoice is paid. '
           else 'Two days left. ' end
        || case when r.decision_call_on is null then 'No decision call booked yet.'
                else 'Decision call: ' || to_char(r.decision_call_on, 'FMDD Mon YYYY') || '.' end,
      case when r.days_left <= 0
           then 'تصبح مساحة العمل للقراءة فقط عند انتهاء الأسبوع ما لم تُدفع فاتورتها الأولى. '
           else 'بقي يومان. ' end
        || case when r.decision_call_on is null then 'لم يُحجز اتصال القرار بعد.'
                else 'اتصال القرار: ' || to_char(r.decision_call_on, 'YYYY-MM-DD') || '.' end,
      '/admin/organizations/' || r.id,
      case when r.days_left <= 0 then 'trial_day_7:' else 'trial_day_5:' end || r.id || ':' || r.ends_on
    );
  end loop;

  return v_count;
end
$fn$;

-- The owner's own invoice. For a running subscription, the renewal (0041). For
-- a free week — running or run out — the first invoice, starting today: paying
-- it is what turns the trial into a subscription. A subscription that lapsed
-- long ago restarts today too, rather than billing months already gone.
create or replace function public.owner_generate_renewal_invoice()
  returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_user    uuid := auth.uid();
  v_org_id  uuid := app.current_org_id();
  v_org     public.organizations;
  v_today   date := (now() at time zone 'Asia/Muscat')::date;
  v_start   date;
  v_invoice uuid;
begin
  if v_org_id is null or not app.has_org_role('owner') then
    raise exception 'renewal invoicing is the org owner''s alone'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_org
    from public.organizations
   where id = v_org_id
     for update;

  if v_org.cancel_at_period_end then
    raise exception 'a cancellation is pending; resume the subscription before renewing'
      using errcode = 'check_violation';
  end if;
  if v_org.subscription_status not in ('trial', 'active', 'past_due', 'read_only') then
    raise exception 'a % subscription is renewed through Lucent, not self-service',
      v_org.subscription_status using errcode = 'check_violation';
  end if;
  if v_org.is_demo then
    raise exception 'the demo office is never invoiced'
      using errcode = 'check_violation';
  end if;

  if v_org.current_period_end is null then
    v_start := v_today;
  elsif v_org.current_period_end::date >= v_today
        or exists (
          select 1 from public.subscription_invoices si
           where si.org_id = v_org_id
             and si.period_start = v_org.current_period_end::date
             and si.status in ('sent', 'overdue')
        ) then
    v_start := v_org.current_period_end::date;
  else
    v_start := v_today;
  end if;

  v_invoice := app.generate_subscription_invoice_core(v_org_id, v_start);

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    v_org_id, v_user, 'subscription_renewal_invoiced', 'subscription_invoice', v_invoice,
    jsonb_build_object('period_start', v_start),
    app.request_ip(), app.request_user_agent()
  );

  return jsonb_build_object('invoice_id', v_invoice);
end
$fn$;

-- A paid invoice rolls the period (0041). The first one paid after a free week
-- is the conversion, and the subscription's start.
create or replace function public.mark_subscription_invoice_paid(p_invoice_id uuid, p_reference text default null)
  returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin   uuid := auth.uid();
  v_inv     public.subscription_invoices;
  v_org_end timestamptz;
  v_renewed boolean := false;
begin
  if not app.is_billing_caller() then
    raise exception 'invoice settlement is a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_inv
    from public.subscription_invoices
   where id = p_invoice_id
     for update;
  if v_inv.id is null then
    raise exception 'no such invoice %', p_invoice_id using errcode = 'foreign_key_violation';
  end if;

  if v_inv.status = 'paid' then
    return jsonb_build_object('invoice_id', v_inv.id, 'already', true, 'renewed', false);
  end if;
  if v_inv.status = 'void' then
    raise exception 'invoice % is void; a payment against it needs a human, not a status flip',
      p_invoice_id using errcode = 'check_violation';
  end if;

  update public.subscription_invoices
     set status            = 'paid',
         paid_at           = now(),
         payment_reference = coalesce(nullif(btrim(coalesce(p_reference, '')), ''),
                                      payment_reference)
   where id = v_inv.id;

  select current_period_end into v_org_end
    from public.organizations
   where id = v_inv.org_id
     for update;

  if v_org_end is null or v_inv.period_start >= v_org_end::date then
    update public.organizations
       set current_period_start = v_inv.period_start,
           current_period_end   = v_inv.period_end,
           subscription_status  = 'active',
           grace_period_ends_at = null
     where id = v_inv.org_id;

    update public.org_products
       set current_period_start = v_inv.period_start,
           current_period_end   = v_inv.period_end,
           status               = 'active',
           activated_at         = coalesce(activated_at, now()),
           converted_at         = case
                                    when trial_started_at is not null and converted_at is null then now()
                                    else converted_at
                                  end
     where org_id = v_inv.org_id
       and product = 'property';

    v_renewed := true;
  end if;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    v_inv.org_id, v_admin, 'subscription_invoice_paid', 'subscription_invoice', v_inv.id,
    jsonb_build_object(
      'reference', nullif(btrim(coalesce(p_reference, '')), ''),
      'renewed', v_renewed,
      'period_start', v_inv.period_start,
      'period_end', v_inv.period_end
    ),
    app.request_ip(), app.request_user_agent()
  );

  return jsonb_build_object('invoice_id', v_inv.id, 'already', false, 'renewed', v_renewed);
end
$fn$;

-- More days for a trial (a decision call moved, a holiday): from today or from
-- its end, whichever is later. A trial that already ran out comes back to life
-- — unless the office has paid since, which makes it a subscription instead.
create or replace function public.admin_extend_trial(p_org_id uuid, p_days integer, p_reason text)
  returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := auth.uid();
  v_org   public.organizations;
  v_ends  timestamptz;
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;
  if not app.session_is_aal2() then
    raise exception 'two-factor authentication required' using errcode = 'insufficient_privilege';
  end if;
  if p_days is null or p_days < 1 or p_days > 60 then
    raise exception 'a trial is extended by 1 to 60 days' using errcode = 'check_violation';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'an extension needs a stated reason' using errcode = 'check_violation';
  end if;

  select * into v_org from public.organizations where id = p_org_id for update;
  if v_org.id is null then
    raise exception 'no such organisation %', p_org_id using errcode = 'foreign_key_violation';
  end if;
  if v_org.subscription_status not in ('trial', 'read_only') or v_org.current_period_end is not null then
    raise exception 'only a free week is extended; this office has a subscription'
      using errcode = 'check_violation';
  end if;

  v_ends := greatest(now(), coalesce(v_org.trial_ends_at, now())) + make_interval(days => p_days);
  update public.organizations
     set subscription_status = 'trial',
         trial_ends_at       = v_ends
   where id = p_org_id;
  update public.org_products
     set status           = 'trial',
         trial_started_at = coalesce(trial_started_at, v_org.created_at)
   where org_id = p_org_id and product = 'property';

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    p_org_id, v_admin, 'trial_extended', 'organization', p_org_id,
    jsonb_build_object('days', p_days, 'ends_at', v_ends, 'reason', btrim(p_reason)),
    app.request_ip(), app.request_user_agent()
  );
  return v_ends;
end
$fn$;

revoke all on function public.admin_extend_trial(uuid, integer, text) from public, anon;
grant execute on function public.admin_extend_trial(uuid, integer, text) to authenticated, service_role;

-- The founder's call with a trial office, the day the decision is made (§3).
create or replace function public.admin_set_decision_call(p_org_id uuid, p_on date)
  returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := auth.uid();
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;
  if not app.session_is_aal2() then
    raise exception 'two-factor authentication required' using errcode = 'insufficient_privilege';
  end if;

  update public.org_products
     set decision_call_on = p_on
   where org_id = p_org_id and product = 'property';
  if not found then
    raise exception 'organisation % has no subscription row', p_org_id
      using errcode = 'foreign_key_violation';
  end if;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    p_org_id, v_admin, 'trial_decision_call_set', 'organization', p_org_id,
    jsonb_build_object('on', p_on),
    app.request_ip(), app.request_user_agent()
  );
end
$fn$;

revoke all on function public.admin_set_decision_call(uuid, date) from public, anon;
grant execute on function public.admin_set_decision_call(uuid, date) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  8. Changing plan, and a negotiated price
-- ═══════════════════════════════════════════════════════════════════════════

-- §3.3: plan changes run from Lucent's admin. The module the office sees
-- switches at once (an office that starts selling wants the sales side today);
-- the PRICE moves with the next invoice, because an invoice is only ever drawn
-- for a period that has not started — nothing is pro-rated, nothing re-billed.
-- A change of cycle ends any negotiated or old per-unit price: both were
-- prices for one period of the old cycle.
create or replace function public.admin_set_plan(
  p_org_id       uuid,
  p_plan         text,
  p_cycle        public.billing_cycle,
  p_both_modules boolean,
  p_reason       text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin  uuid := auth.uid();
  v_before public.org_products;
  v_after  public.org_products;
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;
  if not app.session_is_aal2() then
    raise exception 'two-factor authentication required' using errcode = 'insufficient_privilege';
  end if;
  if p_plan is null or p_plan not in ('sales', 'rental') then
    raise exception 'a plan is sales or rental' using errcode = 'check_violation';
  end if;
  if p_cycle is null then
    raise exception 'a plan needs its billing cycle' using errcode = 'check_violation';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'a plan change needs a stated reason' using errcode = 'check_violation';
  end if;

  select * into v_before from public.org_products
   where org_id = p_org_id and product = 'property'
   for update;
  if v_before.id is null then
    raise exception 'organisation % has no subscription row', p_org_id
      using errcode = 'foreign_key_violation';
  end if;

  update public.org_products
     set plan               = p_plan,
         billing_cycle      = p_cycle,
         both_modules       = coalesce(p_both_modules, both_modules),
         custom_price_baisa = case when p_cycle <> v_before.billing_cycle then null else custom_price_baisa end,
         discount_reason    = case when p_cycle <> v_before.billing_cycle then null else discount_reason end,
         legacy_price_baisa = case when p_cycle <> v_before.billing_cycle then null else legacy_price_baisa end,
         legacy_price_until = case when p_cycle <> v_before.billing_cycle then null else legacy_price_until end
   where id = v_before.id
  returning * into v_after;

  update public.organizations
     set billing_cycle = p_cycle
   where id = p_org_id and billing_cycle is distinct from p_cycle;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, before_json, after_json, ip_address, user_agent)
  values (
    p_org_id, v_admin, 'subscription_plan_set', 'organization', p_org_id,
    jsonb_build_object('plan', v_before.plan, 'cycle', v_before.billing_cycle,
                       'both_modules', v_before.both_modules, 'price_baisa', v_before.price_baisa),
    jsonb_build_object('plan', v_after.plan, 'cycle', v_after.billing_cycle,
                       'both_modules', v_after.both_modules, 'price_baisa', v_after.price_baisa,
                       'reason', btrim(p_reason)),
    app.request_ip(), app.request_user_agent()
  );

  return jsonb_build_object(
    'plan', v_after.plan,
    'cycle', v_after.billing_cycle,
    'both_modules', v_after.both_modules,
    'price_baisa', v_after.price_baisa,
    'next_invoice_on', v_after.current_period_end
  );
end
$fn$;

revoke all on function public.admin_set_plan(uuid, text, public.billing_cycle, boolean, text) from public, anon;
grant execute on function public.admin_set_plan(uuid, text, public.billing_cycle, boolean, text) to authenticated, service_role;

-- §3.4: a negotiated price, for one period of the office's cycle, never
-- without its reason. Null clears it. (The internal floor for reference
-- clients lives in the admin's dialog, never on any page a client sees.)
create or replace function public.admin_set_custom_price(p_org_id uuid, p_price_baisa bigint, p_reason text)
  returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin  uuid := auth.uid();
  v_before public.org_products;
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;
  if not app.session_is_aal2() then
    raise exception 'two-factor authentication required' using errcode = 'insufficient_privilege';
  end if;
  if p_price_baisa is not null and p_price_baisa < 0 then
    raise exception 'a price is never negative' using errcode = 'check_violation';
  end if;
  if p_price_baisa is not null and (p_reason is null or btrim(p_reason) = '') then
    raise exception 'a negotiated price needs its reason' using errcode = 'check_violation';
  end if;

  select * into v_before from public.org_products
   where org_id = p_org_id and product = 'property'
   for update;
  if v_before.id is null then
    raise exception 'organisation % has no subscription row', p_org_id
      using errcode = 'foreign_key_violation';
  end if;

  update public.org_products
     set custom_price_baisa = p_price_baisa,
         discount_reason    = case when p_price_baisa is null then null else btrim(p_reason) end
   where id = v_before.id;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, before_json, after_json, ip_address, user_agent)
  values (
    p_org_id, v_admin, 'subscription_custom_price_set', 'organization', p_org_id,
    jsonb_build_object('custom_price_baisa', v_before.custom_price_baisa),
    jsonb_build_object('custom_price_baisa', p_price_baisa,
                       'reason', nullif(btrim(coalesce(p_reason, '')), '')),
    app.request_ip(), app.request_user_agent()
  );
end
$fn$;

revoke all on function public.admin_set_custom_price(uuid, bigint, text) from public, anon;
grant execute on function public.admin_set_custom_price(uuid, bigint, text) to authenticated, service_role;

-- A status set by hand: activated_at is the subscription's START, so only an
-- active status stamps it; a trial set by hand starts its trial clock.
create or replace function public.admin_set_product_status(
  p_org_id  uuid,
  p_product public.product,
  p_status  public.subscription_status,
  p_reason  text
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := auth.uid();
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  if not app.session_is_aal2() then
    raise exception 'two-factor authentication required' using errcode = 'insufficient_privilege';
  end if;

  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'a product-status change needs a stated reason' using errcode = 'check_violation';
  end if;

  update public.org_products
     set status           = p_status,
         activated_at     = case
                              when p_status = 'active' and activated_at is null then now()
                              else activated_at
                            end,
         trial_started_at = case
                              when p_status = 'trial' and trial_started_at is null then now()
                              else trial_started_at
                            end,
         cancelled_at     = case when p_status = 'cancelled' then now() else null end
   where org_id = p_org_id
     and product = p_product;
  if not found then
    raise exception 'organisation % has no % product row', p_org_id, p_product
      using errcode = 'foreign_key_violation';
  end if;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    p_org_id, v_admin, 'platform_product_status_set', 'organization', p_org_id,
    jsonb_build_object('product', p_product, 'status', p_status, 'reason', btrim(p_reason)),
    app.request_ip(), app.request_user_agent()
  );
end
$fn$;

-- ═══════════════════════════════════════════════════════════════════════════
--  9. The founder's figures
-- ═══════════════════════════════════════════════════════════════════════════

-- A PAYING client is an office whose subscription is active or in its grace
-- weeks; a trial is not revenue yet and a read-only office has stopped paying.
-- MRR is each paying office's price for the period it is in, spread over the
-- period's months (§6). Demo offices count in nothing (0043).
create or replace function public.admin_metrics_summary()
  returns table(
    mrr_baisa        bigint,
    arr_baisa        bigint,
    orgs_total       bigint,
    orgs_trial       bigint,
    orgs_active      bigint,
    orgs_past_due    bigint,
    orgs_read_only   bigint,
    orgs_cancelled   bigint,
    churn_rate_pct   numeric
  )
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_today date := (now() at time zone 'Asia/Muscat')::date;
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  return query
  with money as (
    select coalesce(sum(app.subscription_mrr_baisa(op, v_today)), 0) as mrr
      from public.org_products op
      join public.organizations o on o.id = op.org_id
     where op.product = 'property'
       and o.subscription_status in ('active', 'past_due')
       and not o.is_demo
       and not o.demo_sandbox
  ),
  orgs as (
    select
      count(*)                                                       as total,
      count(*) filter (where subscription_status = 'trial')         as t_trial,
      count(*) filter (where subscription_status = 'active')        as t_active,
      count(*) filter (where subscription_status = 'past_due')      as t_past_due,
      count(*) filter (where subscription_status = 'read_only')     as t_read_only,
      count(*) filter (where subscription_status = 'cancelled')     as t_cancelled
    from public.organizations o
    where not o.is_demo
      and not o.demo_sandbox
  )
  select
    money.mrr::bigint,
    (money.mrr * 12)::bigint,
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

-- The money this month (0042), with the per-unit fleet columns gone: cash in,
-- money due, what a prepaid year already locks in, and what is at risk.
create or replace function public.admin_revenue_summary()
  returns table(
    collected_month_baisa bigint,
    due_month_baisa       bigint,
    expected_month_baisa  bigint,
    locked_in_month_baisa bigint,
    at_risk_month_baisa   bigint,
    monthly_orgs          bigint,
    annual_orgs           bigint,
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
  v_today date := (now() at time zone 'Asia/Muscat')::date;
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  return query
  with collected as (
    select coalesce(sum(si.total_baisa), 0)::bigint as amount
      from public.subscription_invoices si
      join public.organizations o on o.id = si.org_id
     where si.status = 'paid'
       and si.paid_at >= v_month
       and not o.is_demo
  ),
  due as (
    select coalesce(sum(si.total_baisa), 0)::bigint as amount
      from public.subscription_invoices si
      join public.organizations o on o.id = si.org_id
     where si.status in ('sent', 'overdue')
       and si.due_at < (v_month + interval '1 month')
       and not o.is_demo
  ),
  locked_annual as (
    -- live annual terms at their monthly equivalent, admitted only when a PAID
    -- invoice actually covers today
    select coalesce(sum(app.subscription_mrr_baisa(op, v_today)), 0)::bigint as amount
      from public.org_products op
      join public.organizations o on o.id = op.org_id
     where op.product = 'property'
       and op.billing_cycle = 'annual'
       and o.subscription_status in ('active', 'past_due', 'read_only')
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
    select
      count(distinct op.org_id) filter (where op.billing_cycle = 'monthly') as m_orgs,
      count(distinct op.org_id) filter (where op.billing_cycle = 'annual')  as a_orgs
      from public.org_products op
      join public.organizations o on o.id = op.org_id
     where op.product = 'property'
       and o.subscription_status in ('active', 'past_due')
       and not o.is_demo
       and not o.demo_sandbox
  ),
  orgs as (
    select
      count(*) filter (where o.created_at >= v_month) as new_month,
      count(*) filter (where o.cancel_at_period_end
                         and o.subscription_status <> 'cancelled') as pending,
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
       and not o.demo_sandbox
  )
  select
    collected.amount,
    due.amount,
    (collected.amount + due.amount)::bigint,
    (collected.amount + locked_annual.amount)::bigint,
    at_risk.amount,
    fleet.m_orgs::bigint,
    fleet.a_orgs::bigint,
    orgs.new_month::bigint,
    orgs.pending::bigint,
    orgs.cancelled::bigint
  from collected, due, locked_annual, at_risk, fleet, orgs;
end
$fn$;

revoke all on function public.admin_revenue_summary() from public, anon;
grant execute on function public.admin_revenue_summary() to authenticated, service_role;

-- THE BUSINESS DASHBOARD (§6): clients by plan, MRR and ARR, new and churned
-- this month and the net, MRR against the 800 OMR goal and — the number that
-- matters right now — how many more clients reach it, on each plan and mixed.
-- "Mixed" prices a client at the two plans' average (39 OMR). The trials:
-- running, ending, and how many of the finished ones became subscriptions.
create or replace function public.admin_business_summary(p_now timestamptz default now())
  returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_today  date := (p_now at time zone 'Asia/Muscat')::date;
  v_month  date := date_trunc('month', (p_now at time zone 'Asia/Muscat'))::date;
  v_month_ts timestamptz := (date_trunc('month', (p_now at time zone 'Asia/Muscat'))
                             at time zone 'Asia/Muscat');
  v_goal   bigint := 800000;
  v_sales  bigint := app.plan_price_baisa('sales', 'monthly');
  v_rental bigint := app.plan_price_baisa('rental', 'monthly');
  v_mixed  bigint := (app.plan_price_baisa('sales', 'monthly') + app.plan_price_baisa('rental', 'monthly')) / 2;
  v_out    jsonb;
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  with live as (
    select o.id, o.subscription_status as status, o.trial_ends_at, o.created_at,
           op.plan, op.billing_cycle, op.activated_at, op.trial_started_at,
           op.converted_at, op.decision_call_on, op
      from public.organizations o
      join public.org_products op on op.org_id = o.id and op.product = 'property'
     where not o.is_demo
       and not o.demo_sandbox
  ),
  paying as (
    select l.plan, app.subscription_mrr_baisa(l.op, v_today) as mrr
      from live l
     where l.status in ('active', 'past_due')
  ),
  churned as (
    select count(*) as n
      from public.organizations o
     where not o.is_demo
       and not o.demo_sandbox
       and o.subscription_status = 'cancelled'
       and exists (
         select 1 from public.audit_log al
          where al.org_id = o.id
            and al.action = 'subscription_cancelled'
            and al.created_at >= v_month_ts
       )
  ),
  figures as (
    select
      count(*) filter (where p.plan = 'sales')                        as sales_clients,
      count(*) filter (where p.plan = 'rental')                       as rental_clients,
      coalesce(sum(p.mrr) filter (where p.plan = 'sales'), 0)         as sales_mrr,
      coalesce(sum(p.mrr) filter (where p.plan = 'rental'), 0)        as rental_mrr,
      coalesce(sum(p.mrr), 0)                                         as mrr
      from paying p
  ),
  trials as (
    select
      count(*) filter (where l.status = 'trial')                                        as running,
      count(*) filter (where l.status = 'trial'
                         and l.trial_ends_at <= p_now + interval '2 days')               as ending,
      count(*) filter (where l.status = 'trial' and l.decision_call_on is null)         as no_call,
      count(*) filter (where l.trial_started_at is not null and l.converted_at is not null) as converted,
      count(*) filter (where l.trial_started_at is not null
                         and (l.converted_at is not null
                              or (l.status <> 'trial' and l.trial_ends_at <= p_now)))   as finished
      from live l
  ),
  fresh as (
    select count(*) as n
      from live l
     where l.status in ('active', 'past_due')
       and l.activated_at >= v_month_ts
  )
  select jsonb_build_object(
    'as_of', v_today,
    'clients', jsonb_build_object(
      'sales', f.sales_clients,
      'rental', f.rental_clients,
      'total', f.sales_clients + f.rental_clients),
    'mrr_baisa', f.mrr,
    'arr_baisa', f.mrr * 12,
    'mrr_by_plan', jsonb_build_object('sales', f.sales_mrr, 'rental', f.rental_mrr),
    'new_month', fr.n,
    'churned_month', c.n,
    'net_month', fr.n - c.n,
    'goal_baisa', v_goal,
    'goal_pct', round(least(f.mrr::numeric * 100 / v_goal, 100), 1),
    'needed', jsonb_build_object(
      'sales',  ceil(greatest(v_goal - f.mrr, 0)::numeric / v_sales)::integer,
      'rental', ceil(greatest(v_goal - f.mrr, 0)::numeric / v_rental)::integer,
      'mixed',  ceil(greatest(v_goal - f.mrr, 0)::numeric / v_mixed)::integer),
    'trials', jsonb_build_object(
      'running', t.running,
      'ending_soon', t.ending,
      'without_call', t.no_call,
      'converted', t.converted,
      'finished', t.finished,
      'conversion_pct', case when t.finished = 0 then null
                             else round(t.converted::numeric * 100 / t.finished, 1) end)
  )
  into v_out
  from figures f, trials t, churned c, fresh fr;

  return v_out;
end
$fn$;

revoke all on function public.admin_business_summary(timestamptz) from public, anon;
grant execute on function public.admin_business_summary(timestamptz) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  10. Cancelling (§4.4)
-- ═══════════════════════════════════════════════════════════════════════════

-- A monthly plan ends at the end of its paid month and is never refunded in
-- part; an annual term has a full refund window of thirty days from the day
-- it started, and nothing after. Access runs to the end of the paid term
-- either way; the data is kept ninety days, exportable, after that.
create or replace function public.cancel_subscription(p_org_id uuid, p_reason text, p_now timestamptz default now())
  returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin        uuid := auth.uid();
  v_cycle        public.billing_cycle;
  v_started      timestamptz;
  v_access_until timestamptz;
  v_refund       boolean;
  v_retain_until timestamptz := p_now + interval '90 days';
  v_result       jsonb;
begin
  if not app.is_billing_caller() then
    raise exception 'cancellation is a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'a cancellation needs a stated reason' using errcode = 'check_violation';
  end if;

  select o.billing_cycle, o.current_period_start, o.current_period_end
    into v_cycle, v_started, v_access_until
    from public.organizations o
   where o.id = p_org_id;
  if not found then
    raise exception 'no such organisation %', p_org_id using errcode = 'foreign_key_violation';
  end if;

  v_refund := v_cycle = 'annual'
              and v_started is not null
              and (p_now - v_started) <= interval '30 days';

  update public.organizations
     set subscription_status = 'cancelled'
   where id = p_org_id;

  v_result := jsonb_build_object(
    'reason',        btrim(p_reason),
    'refund_due',    v_refund,
    'access_until',  v_access_until,
    'retain_until',  v_retain_until
  );

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    p_org_id, v_admin, 'subscription_cancelled', 'organization', p_org_id,
    v_result, app.request_ip(), app.request_user_agent()
  );

  return v_result;
end
$fn$;

-- ═══════════════════════════════════════════════════════════════════════════
--  11. Archiving is organisational
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Billing no longer depends on whether a unit is archived, so archiving has no
-- financial effect at all and nothing is policed. ONE guardrail stays, for the
-- office's own sake: a unit with an active tenancy (a flat or a billboard
-- alike), an open sale listing, or payments still scheduled — cheques to
-- clear, instalments to collect, rent to come — cannot be archived, because
-- archiving it would hide a live obligation from the office's working view.

create or replace function app.unit_archive_blocker(p_unit_id uuid)
  returns text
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
        from public.cheques ch
        join public.contracts c on c.id = ch.contract_id
       where c.unit_id = p_unit_id and ch.deleted_at is null
         and ch.status in ('pending', 'deposited')
    ) then 'scheduled_cheque'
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
        from public.rent_charges rc
        join public.contracts c on c.id = rc.contract_id
       where c.unit_id = p_unit_id and rc.deleted_at is null
         and rc.status in ('upcoming', 'due', 'partially_paid', 'overdue')
    ) then 'scheduled_payment'
  end
$fn$;

revoke all on function app.unit_archive_blocker(uuid) from public, anon, authenticated;
grant execute on function app.unit_archive_blocker(uuid) to service_role;

create or replace function app.unit_archive_blocker_message(p_code text)
  returns text
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case p_code
    when 'live_tenancy'         then 'this unit has an active tenancy; archiving it would hide a live contract from the office'
    when 'open_listing'         then 'this unit is listed for sale; archiving it would hide an open listing from the office'
    when 'scheduled_cheque'     then 'this unit has cheques still to clear; archiving it would hide them from the office'
    when 'scheduled_instalment' then 'this unit has sale instalments still to collect; archiving it would hide them from the office'
    when 'scheduled_payment'    then 'this unit has rent still scheduled or owed; archiving it would hide it from the office'
    else 'this unit cannot be archived yet'
  end
$fn$;

create or replace function app.guard_unit_archive()
  returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_code text;
begin
  if app.demo_cloning() then
    return new;
  end if;
  if new.archived_at is null
     or (tg_op = 'UPDATE' and old.archived_at is not null) then
    return new;
  end if;

  v_code := app.unit_archive_blocker(new.id);
  if v_code is not null then
    raise exception '%', app.unit_archive_blocker_message(v_code)
      using errcode = 'check_violation',
            hint    = v_code,
            detail  = app.unit_archive_blocker_count(new.id, v_code)::text;
  end if;
  return new;
end
$fn$;

-- Archive one unit. A reason is the office's own note, kept if given.
create or replace function public.archive_unit(p_unit_id uuid, p_reason text)
  returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org     uuid := app.current_org_id();
  v_reason  text := nullif(btrim(coalesce(p_reason, '')), '');
  v_unit    public.units;
  v_blocker text;
begin
  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to archive units for this organisation'
      using errcode = 'insufficient_privilege';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'an archive note is at most 500 characters'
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

  v_blocker := app.unit_archive_blocker(p_unit_id);
  if v_blocker is not null then
    raise exception '%', app.unit_archive_blocker_message(v_blocker)
      using errcode = 'check_violation',
            hint    = v_blocker,
            detail  = app.unit_archive_blocker_count(p_unit_id, v_blocker)::text;
  end if;

  update public.units
     set archived_at = now(), archive_reason = v_reason, archived_by_rule = null
   where id = p_unit_id;
end
$fn$;

-- Archive several, all or none: a refusal names the unit that stopped it.
create or replace function public.archive_units(p_unit_ids uuid[], p_reason text)
  returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org     uuid := app.current_org_id();
  v_reason  text := nullif(btrim(coalesce(p_reason, '')), '');
  v_count   integer := 0;
  v_blocker text;
  r         record;
begin
  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to archive units for this organisation'
      using errcode = 'insufficient_privilege';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'an archive note is at most 500 characters'
      using errcode = 'check_violation', hint = 'reason_too_long';
  end if;
  if coalesce(array_length(p_unit_ids, 1), 0) = 0 then
    return 0;
  end if;
  if exists (
    select 1 from unnest(p_unit_ids) as x(id)
     where not exists (
       select 1 from public.units u
        where u.id = x.id and u.org_id = v_org and u.deleted_at is null)
  ) then
    raise exception 'a unit in the batch is not available to this caller'
      using errcode = 'foreign_key_violation';
  end if;

  for r in
    select u.id, u.unit_number
      from public.units u
     where u.id = any(p_unit_ids) and u.org_id = v_org
       and u.deleted_at is null and u.archived_at is null
     order by u.unit_number
       for update
  loop
    v_blocker := app.unit_archive_blocker(r.id);
    if v_blocker is not null then
      raise exception 'unit %: %', r.unit_number, app.unit_archive_blocker_message(v_blocker)
        using errcode = 'check_violation',
              hint    = v_blocker,
              detail  = r.unit_number;
    end if;
    update public.units
       set archived_at = now(), archive_reason = v_reason, archived_by_rule = null
     where id = r.id;
    v_count := v_count + 1;
  end loop;

  return v_count;
end
$fn$;

-- Restoring a unit is organisational too: nothing is charged for it.
create or replace function public.unarchive_unit(p_unit_id uuid)
  returns void
language plpgsql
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
end
$fn$;

-- The unit page's view of the archive: archived or not, when a sold unit will
-- archive itself, and what (if anything) stops it being archived now.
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
    'blocker', case when v_unit.archived_at is null then app.unit_archive_blocker(p_unit_id) end
  );
end
$fn$;

-- Sold and finished units archive themselves (0064's rules, kept), past the
-- one guardrail. A scheduled job, run daily.
create or replace function public.run_unit_archive_rules(p_now timestamptz default now())
  returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_today date := (p_now at time zone 'Asia/Muscat')::date;
  v_count integer := 0;
  r       record;
begin
  if not app.is_billing_caller() then
    raise exception 'the archive rules are a scheduled job (platform admin or service role)'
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
    if app.unit_archive_blocker(r.id) is null then
      update public.units
         set archived_at = p_now, archived_by_rule = r.rule, archive_reason = null
       where id = r.id and archived_at is null;
      v_count := v_count + found::integer;
    end if;
  end loop;

  return v_count;
end
$fn$;

-- ═══════════════════════════════════════════════════════════════════════════
--  12. Guards that named the per-unit columns
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.guard_organization_platform_columns()
  returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  -- Lucent's own admin surface writes billing under service_role, and the
  -- migration owner writes it during a data fix. Neither is a PostgREST client
  -- role. Both signals are read and either one is enough to stay guarded: this
  -- trigger is not security definer, so current_user is the real invoking role,
  -- and auth.role() still reports the client if a definer function ever calls
  -- in. Bailing out needs both to say "not a client".
  if current_user not in ('anon', 'authenticated')
     and coalesce(auth.role(), '') not in ('anon', 'authenticated') then
    return new;
  end if;

  if app.is_platform_admin() then
    return new;
  end if;

  -- The hostname and the whole subscription block are Lucent's, always.
  if (new.slug, new.custom_domain,
      new.subscription_status, new.billing_cycle, new.trial_ends_at,
      new.current_period_start, new.current_period_end, new.grace_period_ends_at,
      new.is_demo, new.demo_sandbox)
     is distinct from
     (old.slug, old.custom_domain,
      old.subscription_status, old.billing_cycle, old.trial_ends_at,
      old.current_period_start, old.current_period_end, old.grace_period_ends_at,
      old.is_demo, old.demo_sandbox) then
    raise exception 'subscription and hostname are set by Lucent, not by the organisation'
      using errcode = 'insufficient_privilege';
  end if;

  -- The currency pair moves only through public.set_org_currency().
  if (new.currency, new.currency_exponent)
     is distinct from (old.currency, old.currency_exponent)
     and coalesce(current_setting('app.currency_change', true), '') <> 'on' then
    raise exception 'the ledger currency is changed through set_org_currency(), not by a direct update'
      using errcode = 'insufficient_privilege';
  end if;

  -- The cancellation trio moves only through request_subscription_cancellation()
  -- and resume_subscription().
  if (new.cancel_at_period_end, new.cancellation_requested_at, new.cancellation_reason)
     is distinct from
     (old.cancel_at_period_end, old.cancellation_requested_at, old.cancellation_reason)
     and coalesce(current_setting('app.cancellation_change', true), '') <> 'on' then
    raise exception 'cancellation moves through its own RPCs, not by a direct update'
      using errcode = 'insufficient_privilege';
  end if;

  return new;
end
$fn$;

-- The audit trail's reader (0006): the meter's rows no longer exist to read.
CREATE OR REPLACE FUNCTION app.can_read_audit_entity(p_entity_type text, p_row jsonb)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case
    when p_entity_type in (
      'owners', 'tenants', 'buildings', 'building_owners', 'units', 'contracts',
      'cheques', 'rent_charges', 'payments', 'expenses', 'utility_bills',
      'maintenance_requests', 'documents'
    ) then app.has_product_role('property', 'manager')

    -- Gateway credentials, the events that gateway sends, and Lucent's own
    -- billing are the owner's surface on the base tables (§8.5.1, §2), and a
    -- copy of the row is still the row.
    when p_entity_type in (
      'payment_gateway_connections', 'payment_webhook_events',
      'subscription_invoices', 'subscription_invoice_lines'
    ) then app.has_org_role('owner')

    -- The row-dependent ladders, each delegating to the same helper its base
    -- table's SELECT policy calls.
    when p_entity_type = 'invitations' then
      p_row is not null
      and app.can_reach_invitation(
            (p_row ->> 'role')::public.invitation_role,
            (p_row ->> 'product')::public.product
          )

    when p_entity_type = 'user_product_roles' then
      p_row is not null
      and app.can_read_product_roles((p_row ->> 'product')::public.product)

    -- ── where the trail is NARROWER than the base table, deliberately ────────
    --
    -- Two of these base tables hand a row to its own SUBJECT and to nobody else
    -- below the manager rung: user_product_roles_self_select gives you sight of
    -- your own role, notifications_self_select gives you your own notifications.
    -- Read as "exactly the actors who may read the row", that would put a slice
    -- of audit_log in front of every member of the office — and it did: with the
    -- subject admitted, a property STAFF member read the audit row of their own
    -- role grant, and a user whose one role was ('gym', 'owner') on a product the
    -- office has not bought — who ranks as nothing, holds no credential anywhere,
    -- and is the subject of the whole cross-product suite — read one out of
    -- audit_log. Both are surfaces the role ladder has asserted closed since
    -- round 1.
    --
    -- The rule this function enforces is a CEILING, not an equality: an audit row
    -- may never be readable by somebody the witnessed row is not. Narrower is
    -- always safe, and it is right here — audit_log is §14 rule 6's record of
    -- what the OFFICE did, held for the office to inspect and to prove things
    -- with. It is not a per-person feed, and nobody loses anything they need:
    -- the current row is still theirs to read on the base table.
    --
    -- So user_product_roles above stops at app.can_read_product_roles(), which
    -- is that product's managers and the org owner, and notifications is closed
    -- outright rather than left to fall through to the org-manager branch below,
    -- which is what it used to do (R6-3). It carries no trigger today; the entry
    -- is here so that adding one is not the day this reopens.
    when p_entity_type = 'notifications' then false

    -- Shared across products (§4): the organisation, its people and its
    -- settings. 'organization' is what app.begin_support_session records.
    when p_entity_type in (
      'organization', 'organizations', 'org_settings', 'org_products', 'users'
    ) then app.has_org_role('manager')

    else false
  end
$function$;

-- ═══════════════════════════════════════════════════════════════════════════
--  13. The prospect's plan (§6): "أنتم تبيعون ولا تديرون؟"
-- ═══════════════════════════════════════════════════════════════════════════
--
-- One qualifying question decides which price a prospect is forecast at:
-- sales, rental, or not asked yet. It replaces 0052's rental/sales/both
-- "interest" — an office doing both is a conversation (the FAQ's "we arrange
-- both"), kept as a note on the prospect.

alter table public.prospects
  add column if not exists plan_interest text not null default 'unknown';

do $do$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'prospects'
                and column_name = 'interest') then
    execute $sql$
      update public.prospects
         set plan_interest = case interest when 'rental' then 'rental'
                                           when 'sales'  then 'sales'
                                           else 'unknown' end,
             notes = case when interest = 'both'
                          then left(concat_ws(E'\n', 'Sells and manages rentals (both).', notes), 4000)
                          else notes end
       where plan_interest = 'unknown'
         and interest is not null
    $sql$;
  end if;
end
$do$;

alter table public.prospects drop column if exists interest;
alter table public.prospects drop constraint if exists prospects_plan_interest_check;
alter table public.prospects
  add constraint prospects_plan_interest_check check (plan_interest in ('sales', 'rental', 'unknown'));

-- The website's enquiry (0052), now naming the plan it asked about.
CREATE OR REPLACE FUNCTION public.prospect_submit(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_name     text := app.prospect_text(p, 'name', 200);
  v_office   text := app.prospect_text(p, 'office_name', 200);
  v_phone    text := app.prospect_text(p, 'phone', 40);
  v_email    text := lower(app.prospect_text(p, 'email', 320));
  v_area     text := app.prospect_text(p, 'area', 120);
  v_message  text := app.prospect_text(p, 'message', 2000);
  v_units    integer;
  v_plan     text := coalesce(app.prospect_text(p, 'plan_interest', 20), app.prospect_text(p, 'interest', 20));
  v_system   text := app.prospect_text(p, 'current_system', 20);
  v_source   text := coalesce(app.prospect_text(p, 'source', 20), 'website');
  v_locale   text := app.prospect_text(p, 'locale', 2);
  v_page     text := app.prospect_text(p, 'source_page', 200);
  v_existing uuid;
  v_id       uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'prospects arrive through the website''s server only'
      using errcode = 'insufficient_privilege';
  end if;

  if v_name is null then
    raise exception 'a name is required' using errcode = 'check_violation';
  end if;
  if v_phone is null and v_email is null then
    raise exception 'a phone number or an email is required' using errcode = 'check_violation';
  end if;

  if (p ->> 'unit_count') ~ '^\s*\d{1,7}\s*$' then
    v_units := least(btrim(p ->> 'unit_count')::integer, 1000000);
  end if;
  v_plan := case v_plan when 'rental' then 'rental' when 'sales' then 'sales' else 'unknown' end;
  if v_system not in ('excel', 'notebook', 'software', 'nothing') then v_system := null; end if;
  -- the website names only these two; anything else is the website itself
  if v_source not in ('website', 'instagram') then v_source := 'website'; end if;
  if v_locale not in ('en', 'ar') then v_locale := null; end if;
  if v_email is not null and v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then v_email := null; end if;
  if v_phone is null and v_email is null then
    raise exception 'a phone number or an email is required' using errcode = 'check_violation';
  end if;

  if v_phone is not null and char_length(app.phone_digits(v_phone)) >= 7 then
    select id into v_existing
      from public.prospects
     where phone is not null
       and app.phone_digits(phone) = app.phone_digits(v_phone)
       and created_at > now() - interval '24 hours'
     order by created_at desc
     limit 1;
  end if;

  if v_existing is not null then
    update public.prospects
       set office_name    = coalesce(office_name, v_office),
           email          = coalesce(email, v_email),
           area           = coalesce(area, v_area),
           unit_count     = coalesce(unit_count, v_units),
           plan_interest  = case when plan_interest = 'unknown' then v_plan else plan_interest end,
           current_system = coalesce(current_system, v_system),
           message        = case
                              when v_message is null or v_message = message then message
                              when message is null then v_message
                              else left(message || E'\n\n' || v_message, 2000)
                            end
     where id = v_existing;
    return jsonb_build_object('id', v_existing, 'duplicate', true);
  end if;

  insert into public.prospects
    (name, office_name, phone, email, area, unit_count, plan_interest, current_system,
     message, source, stage, next_action_date, locale, source_page)
  values
    (v_name, v_office, v_phone, v_email, v_area, v_units, v_plan, v_system,
     v_message, v_source, 'lead', (now() at time zone 'Asia/Muscat')::date + 1, v_locale, v_page)
  returning id into v_id;

  perform app.notify_admin(
    'prospect_new',
    'New demo request: ' || v_name || coalesce(' — ' || v_office, ''),
    'طلب عرض توضيحي جديد: ' || v_name || coalesce(' — ' || v_office, ''),
    concat_ws(' · ',
      v_phone, v_email,
      case when v_units is not null then v_units || ' units' end,
      case v_plan when 'rental' then 'Property Management plan' when 'sales' then 'Property Sales plan' end,
      v_area),
    concat_ws(' · ',
      v_phone, v_email,
      case when v_units is not null then v_units || ' وحدة' end,
      case v_plan when 'rental' then 'باقة إدارة الأملاك' when 'sales' then 'باقة بيع العقارات' end,
      v_area),
    '/admin/prospects?open=' || v_id,
    'prospect:' || v_id
  );

  return jsonb_build_object('id', v_id, 'duplicate', false);
end
$function$;

-- The admin's prospect form (0052/0067), with the qualifying answer.
CREATE OR REPLACE FUNCTION public.admin_prospect_save(p_id uuid, p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_name     text := app.prospect_text(p, 'name', 200);
  v_phone    text := app.prospect_text(p, 'phone', 40);
  v_email    text := lower(app.prospect_text(p, 'email', 320));
  v_units    integer;
  v_plan     text := coalesce(app.prospect_text(p, 'plan_interest', 20), 'unknown');
  v_system   text := app.prospect_text(p, 'current_system', 20);
  v_source   text := coalesce(app.prospect_text(p, 'source', 20), 'other');
  v_stage    text := coalesce(app.prospect_text(p, 'stage', 20), 'lead');
  v_next     date;
  v_id       uuid;
begin
  perform app.require_affiliate_admin(true);

  if v_name is null then
    raise exception 'a name is required' using errcode = 'check_violation';
  end if;
  if v_phone is null and v_email is null then
    raise exception 'a phone number or an email is required' using errcode = 'check_violation';
  end if;
  if v_email is not null and v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'that email address is not valid' using errcode = 'check_violation';
  end if;
  if (p ->> 'unit_count') ~ '^\s*\d{1,7}\s*$' then
    v_units := least(btrim(p ->> 'unit_count')::integer, 1000000);
  end if;
  if (p ->> 'next_action_date') ~ '^\d{4}-\d{2}-\d{2}$' then
    v_next := (p ->> 'next_action_date')::date;
  end if;
  if v_plan not in ('sales', 'rental', 'unknown') then v_plan := 'unknown'; end if;
  if v_system not in ('excel', 'notebook', 'software', 'nothing') then v_system := null; end if;
  if v_source not in ('website', 'instagram', 'call_in', 'whatsapp', 'referral', 'walk_in', 'other', 'field_map') then
    raise exception 'unknown source' using errcode = 'check_violation';
  end if;
  if v_stage not in ('lead', 'contacted', 'demo', 'proposal', 'won', 'lost') then
    raise exception 'unknown stage' using errcode = 'check_violation';
  end if;

  if p_id is null then
    insert into public.prospects
      (name, office_name, phone, email, area, unit_count, plan_interest, current_system,
       message, source, stage, next_action_date, notes)
    values
      (v_name, app.prospect_text(p, 'office_name', 200), v_phone, v_email,
       app.prospect_text(p, 'area', 120), v_units, v_plan, v_system,
       app.prospect_text(p, 'message', 2000), v_source, v_stage,
       coalesce(v_next, (now() at time zone 'Asia/Muscat')::date + 1),
       app.prospect_text(p, 'notes', 4000))
    returning id into v_id;
    return v_id;
  end if;

  update public.prospects
     set name             = v_name,
         office_name      = app.prospect_text(p, 'office_name', 200),
         phone            = v_phone,
         email            = v_email,
         area             = app.prospect_text(p, 'area', 120),
         unit_count       = v_units,
         plan_interest    = v_plan,
         current_system   = v_system,
         source           = v_source,
         stage            = v_stage,
         next_action_date = v_next,
         notes            = app.prospect_text(p, 'notes', 4000)
   where id = p_id
  returning id into v_id;

  if v_id is null then
    raise exception 'no such prospect' using errcode = 'foreign_key_violation';
  end if;
  return v_id;
end
$function$;

-- A map pin becomes a lead (0070): an office's or a building's business names its plan.
CREATE OR REPLACE FUNCTION public.map_convert_to_prospect(p_kind text, p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_prospect uuid;
  v_linked   boolean := false;
  v_phone    text;
  v_email    text;
  v_person   text;
  v_label    text;
  v_people   text;
  b          public.map_buildings;
  o          public.map_offices;
begin
  perform app.require_affiliate_admin(true);

  if p_kind = 'office' then
    select * into o from public.map_offices where id = p_id and deleted_at is null for update;
    if o.id is null then
      raise exception 'office % is not on the map', p_id using errcode = 'foreign_key_violation';
    end if;
    if o.prospect_id is not null then
      return jsonb_build_object('id', o.prospect_id, 'linked', true);
    end if;
    v_phone := coalesce(o.phone, o.phone_2);
    v_label := concat_ws(' — ', coalesce(o.name, 'مكتب عقاري'), coalesce(o.area, o.wilayat));
  else
    select * into b from public.map_buildings where id = p_id and deleted_at is null for update;
    if b.id is null then
      raise exception 'pin % is not on the map', p_id using errcode = 'foreign_key_violation';
    end if;
    if b.prospect_id is not null then
      return jsonb_build_object('id', b.prospect_id, 'linked', true);
    end if;
    v_phone := coalesce(b.sign_phone, b.sign_phone_2);
    v_label := concat_ws(' — ', coalesce(b.name, 'مبنى بدون اسم'), coalesce(b.area, b.wilayat),
                         case when b.units_estimate is not null then b.units_estimate || ' وحدة' end);
  end if;

  -- the pin's contacts: the first number and the first email, the first
  -- name, and everyone listed for the notes
  select coalesce(v_phone, (array_agg(coalesce(c.phone, c.phone_2) order by c.created_at)
                              filter (where coalesce(c.phone, c.phone_2) is not null))[1]),
         (array_agg(c.email order by c.created_at) filter (where c.email is not null))[1],
         (array_agg(c.name order by c.created_at) filter (where c.name is not null))[1],
         string_agg(concat_ws(' · ', c.name, nullif(c.role, 'unknown'), c.phone, c.phone_2, c.email),
                    E'\n' order by c.created_at)
    into v_phone, v_email, v_person, v_people
    from public.map_contacts c
   where c.deleted_at is null
     and ((p_kind = 'office' and c.office_id = p_id) or (coalesce(p_kind, 'building') <> 'office' and c.building_id = p_id));

  if v_phone is null and v_email is null then
    raise exception 'a prospect needs a number or an email to reach' using errcode = 'check_violation', hint = 'no_phone';
  end if;

  if v_phone is not null and char_length(app.phone_digits(v_phone)) >= 7 then
    select p.id into v_prospect
      from public.prospects p
     where p.phone is not null
       and app.phone_digits(p.phone) = app.phone_digits(v_phone)
     order by p.created_at
     limit 1;
  end if;
  if v_prospect is null and v_email is not null then
    select p.id into v_prospect from public.prospects p where lower(p.email) = v_email order by p.created_at limit 1;
  end if;

  if v_prospect is not null then
    v_linked := true;
    update public.prospects
       set notes = left(concat_ws(E'\n', notes, '+ ' || v_label), 4000)
     where id = v_prospect;
  elsif p_kind = 'office' then
    insert into public.prospects
      (name, office_name, phone, email, area, unit_count, plan_interest, source, stage, next_action_date, notes, locale)
    values (
      coalesce(o.contact_name, v_person, o.name, 'مكتب عقاري'), o.name, v_phone, v_email,
      left(coalesce(o.area, o.wilayat), 120), o.buildings_claimed,
      case o.business_type when 'rental' then 'rental' when 'sales' then 'sales' else 'unknown' end,
      'field_map', 'lead', (now() at time zone 'Asia/Muscat')::date + 1,
      left(concat_ws(E'\n', v_label, o.address_note, o.notes, v_people), 4000), 'ar')
    returning id into v_prospect;
  else
    insert into public.prospects
      (name, office_name, phone, email, area, unit_count, plan_interest, source, stage, next_action_date, notes, locale)
    values (
      coalesce(b.contact_name, v_person, b.company_name, b.name, 'مبنى بدون اسم'), b.company_name, v_phone, v_email,
      left(coalesce(b.area, b.wilayat), 120), b.units_estimate,
      case b.offers when 'rent' then 'rental' when 'sale' then 'sales' else 'unknown' end,
      'field_map', 'lead', (now() at time zone 'Asia/Muscat')::date + 1,
      left(concat_ws(E'\n', v_label, b.address_note, b.sign_text, b.notes, v_people), 4000), 'ar')
    returning id into v_prospect;
  end if;

  if p_kind = 'office' then
    update public.map_offices set prospect_id = v_prospect, updated_at = now() where id = p_id;
  else
    update public.map_buildings set prospect_id = v_prospect, updated_at = now() where id = p_id;
  end if;
  return jsonb_build_object('id', v_prospect, 'linked', v_linked);
end
$function$;

-- ═══════════════════════════════════════════════════════════════════════════
--  14. The demo's copies: no meter to copy
-- ═══════════════════════════════════════════════════════════════════════════

-- A visitor's copy of the demo (0063), without the deleted meter.
CREATE OR REPLACE FUNCTION public.demo_clone_organization(p_template uuid, p_org uuid, p_slug text, p_users jsonb, p_personas jsonb, p_expires_at timestamp with time zone, p_entry_secret_hash text, p_ip_hash text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_tpl    public.organizations;
  v_rows   integer := 0;
  v_suffix text := upper(substr(replace(p_org::text, '-', ''), 1, 6));
  v_mapped text := 'exists (select 1 from pg_temp.demo_map mm where mm.old = s.%I)';
  v_token  text := 'encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, ''utf8'')), ''hex'')';
  v_portal text := '(select mm.new from pg_temp.demo_map mm where mm.old = s.portal_user_id)';
  v_table  text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'the demo clone is started by Lucent''s server, not by a client'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_tpl from public.organizations where id = p_template;
  if v_tpl.id is null or not v_tpl.is_demo or v_tpl.demo_sandbox then
    raise exception 'organisation % is not a demo template', p_template
      using errcode = 'check_violation';
  end if;
  if p_org is null or exists (select 1 from public.organizations where id = p_org) then
    raise exception 'the sandbox needs a fresh organisation id' using errcode = 'check_violation';
  end if;
  if coalesce(p_slug, '') !~ '^demo-[a-f0-9]{8,32}$' then
    raise exception 'a sandbox slug reads demo-<hex>' using errcode = 'check_violation';
  end if;
  if p_expires_at is null or p_expires_at <= now() or p_expires_at > now() + interval '1 day' then
    raise exception 'a sandbox lives between now and one day from now' using errcode = 'check_violation';
  end if;
  if coalesce(p_entry_secret_hash, '') !~ '^[a-f0-9]{64}$' then
    raise exception 'the entry secret arrives hashed (sha256 hex)' using errcode = 'check_violation';
  end if;
  if jsonb_typeof(p_users) is distinct from 'object' or p_users = '{}'::jsonb then
    raise exception 'the sandbox needs its users' using errcode = 'check_violation';
  end if;

  perform set_config('lucent.demo_clone', 'on', true);

  create temp table if not exists demo_map (old uuid primary key, new uuid not null) on commit drop;
  truncate pg_temp.demo_map;

  insert into pg_temp.demo_map (old, new) values (p_template, p_org);
  -- Only the users the app minted an auth user for. A users row IS an auth
  -- user (users.id references auth.users), so an unmapped one cannot be copied.
  insert into pg_temp.demo_map (old, new)
    select key::uuid, value::uuid from jsonb_each_text(p_users);

  foreach v_table in array array[
    'org_products', 'user_product_roles', 'owners', 'tenants', 'buildings',
    'building_owners', 'units', 'contracts', 'cheques', 'rent_charges',
    'payments', 'payment_allocations', 'payment_submissions', 'expenses',
    'utility_bills', 'maintenance_requests', 'unit_sale_listings',
    'unit_sale_offers', 'unit_sale_installments', 'documents', 'notifications',
    'invitations', 'share_links', 'saved_views',
    'subscription_invoices', 'subscription_invoice_lines', 'audit_log',
    -- 0057-0062: the unit holdings, the sales side and the developers
    'unit_owners', 'unit_availability_log', 'unit_photos', 'sale_commissions',
    'buyers', 'buyer_activities', 'developers', 'developer_buildings'
  ] loop
    perform app.demo_map_ids(v_table, p_template);
  end loop;

  -- The office itself: a fresh address, no custom domain, marked a sandbox.
  v_rows := v_rows + app.demo_clone_rows('organizations', 'id', p_template, jsonb_build_object(
    'slug', quote_literal(p_slug),
    'custom_domain', 'null',
    'is_demo', 'true',
    'demo_sandbox', 'true'
  ));
  v_rows := v_rows + app.demo_clone_rows('org_settings', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('org_products', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('users', 'org_id', p_template, '{}'::jsonb,
    format(v_mapped, 'id'));
  v_rows := v_rows + app.demo_clone_rows('user_product_roles', 'org_id', p_template, '{}'::jsonb,
    format(v_mapped, 'user_id'));
  v_rows := v_rows + app.demo_clone_rows('owners', 'org_id', p_template,
    jsonb_build_object('portal_user_id', v_portal));
  v_rows := v_rows + app.demo_clone_rows('tenants', 'org_id', p_template,
    jsonb_build_object('portal_user_id', v_portal));
  v_rows := v_rows + app.demo_clone_rows('buildings', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('building_owners', 'org_id', p_template);
  -- 0062: the developers and the buildings each may see. Their logins are
  -- auth accounts of their own and are never copied, so no developer's
  -- session can resolve into a visitor's copy.
  v_rows := v_rows + app.demo_clone_rows('developers', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('developer_buildings', 'org_id', p_template);
  -- Three references point forward (or at their own table), so they land in a
  -- second pass once every row they could name exists.
  v_rows := v_rows + app.demo_clone_rows('units', 'org_id', p_template,
    jsonb_build_object('sale_listing_id', 'null'));
  v_rows := v_rows + app.demo_clone_rows('contracts', 'org_id', p_template,
    jsonb_build_object('renewed_from_contract_id', 'null'));
  v_rows := v_rows + app.demo_clone_rows('cheques', 'org_id', p_template,
    jsonb_build_object('replaced_by_cheque_id', 'null'));
  v_rows := v_rows + app.demo_clone_rows('rent_charges', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('payments', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('payment_allocations', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('payment_submissions', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('expenses', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('utility_bills', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('maintenance_requests', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('unit_sale_listings', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('unit_sale_offers', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('unit_sale_installments', 'org_id', p_template);
  -- 0057/0059/0060: who holds each unit, its photos (the copy shows the
  -- template's files; the bucket's delete policy keys on the caller's own
  -- office folder, so a visitor can never remove them), the availability
  -- record, the commission book, and the buyers with their history.
  v_rows := v_rows + app.demo_clone_rows('unit_owners', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('unit_photos', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('unit_availability_log', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('sale_commissions', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('buyers', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('buyer_activities', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('documents', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('notifications', 'org_id', p_template,
    jsonb_build_object('dedupe_key', 'app.demo_remap_text(s.dedupe_key)'),
    format(v_mapped, 'user_id'));
  -- Tokens are never copied: each gets a fresh random hash, so no link minted
  -- for the template (or for another sandbox) opens anything in this one.
  v_rows := v_rows + app.demo_clone_rows('invitations', 'org_id', p_template,
    jsonb_build_object('token_hash', v_token));
  v_rows := v_rows + app.demo_clone_rows('share_links', 'org_id', p_template,
    jsonb_build_object('token_hash', v_token));
  v_rows := v_rows + app.demo_clone_rows('saved_views', 'org_id', p_template, '{}'::jsonb,
    format(v_mapped, 'user_id'));
  -- Invoice numbers are unique across ALL of Lucent, so the copy's carry a
  -- suffix naming the sandbox.
  v_rows := v_rows + app.demo_clone_rows('subscription_invoices', 'org_id', p_template,
    jsonb_build_object('invoice_number', format('s.invoice_number || %L', '-D' || v_suffix)));
  v_rows := v_rows + app.demo_clone_rows('subscription_invoice_lines', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('dashboard_org_metrics', 'org_id', p_template, jsonb_build_object(
    'collections_series', 'app.demo_remap_text(s.collections_series::text)::jsonb',
    'occupancy_series', 'app.demo_remap_text(s.occupancy_series::text)::jsonb',
    'income_by_building', 'app.demo_remap_text(s.income_by_building::text)::jsonb',
    'due_week_series', 'app.demo_remap_text(s.due_week_series::text)::jsonb'
  ));
  v_rows := v_rows + app.demo_clone_rows('dashboard_metric_daily', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('audit_log', 'org_id', p_template);

  -- The second pass: the forward and self references, re-pointed at the twins.
  update public.units d
     set sale_listing_id = ml.new
    from public.units s
    join pg_temp.demo_map mi on mi.old = s.id
    join pg_temp.demo_map ml on ml.old = s.sale_listing_id
   where s.org_id = p_template
     and d.id = mi.new;

  update public.contracts d
     set renewed_from_contract_id = mr.new
    from public.contracts s
    join pg_temp.demo_map mi on mi.old = s.id
    join pg_temp.demo_map mr on mr.old = s.renewed_from_contract_id
   where s.org_id = p_template
     and d.id = mi.new;

  update public.cheques d
     set replaced_by_cheque_id = mr.new
    from public.cheques s
    join pg_temp.demo_map mi on mi.old = s.id
    join pg_temp.demo_map mr on mr.old = s.replaced_by_cheque_id
   where s.org_id = p_template
     and d.id = mi.new;

  insert into public.demo_sandboxes
    (sandbox_org_id, template_org_id, auth_user_ids, personas, entry_secret_hash,
     ip_hash, expires_at)
  values (
    p_org,
    p_template,
    (select coalesce(array_agg(value::uuid), '{}') from jsonb_each_text(p_users)),
    coalesce(p_personas, '{}'::jsonb),
    p_entry_secret_hash,
    nullif(btrim(coalesce(p_ip_hash, '')), ''),
    p_expires_at
  );

  perform set_config('lucent.demo_clone', 'off', true);

  return jsonb_build_object('org_id', p_org, 'rows', v_rows);
end
$function$;

-- ── self-check ──────────────────────────────────────────────────────────────
select public.assert_security_invariants();
