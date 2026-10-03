-- ROLLBACK for 0064_pricing_950_brackets.sql
--
-- Run BY HAND, only if 0064 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- RESTORED VERBATIM (each sliced from the migration it last came from):
--   app.subscription_unit_rate_baisa(billing_cycle)       — 0038 (650)
--   app.subscription_archived_rate_baisa()                — 0051 (100)
--   app.subscription_amount_baisa(integer, integer, cycle) — 0051
--   app.subscription_floor_baisa(billing_cycle)           — 0051 (25 / 250 OMR)
--   app.subscription_line_baisa(integer, billing_cycle)   — 0051
--   app.generate_subscription_invoice_core(uuid, date)    — 0051
--   public.provision_subscription(...)                    — 0041 (stamps 650)
--   app.prorate_increase_baisa / public.prorate_unit_increase — 0038
--   public.admin_metrics_summary(), admin_revenue_summary() — 0043
--   public.complete_unit_sale(uuid, bigint, uuid, uuid)   — 0059 (the definer)
--   public.archive_unit(uuid), public.unarchive_unit(uuid) — 0051
--   view public.org_product_billing                       — 0046 (dropped and
--                                                            recreated: a view
--                                                            cannot lose columns)
--
-- DROPPED OUTRIGHT (0064 created them; nothing older to restore): the bracket,
-- cap, month and product meter functions, the archive guard, outlook and rule
-- functions, public.complete_unit_sale(..., boolean), run_midterm_billing,
-- subscription_meter, generate_billing_notices, admin_set_custom_rate,
-- admin_subscription_meters, and the two org_products check constraints.
--
-- LEFT IN PLACE, on purpose — they hold history, nothing older reads them, and
-- dropping a column is the one step that cannot be undone: the org_products
-- columns custom_rate_baisa / discount_reason / custom_rate_until / floor_baisa
-- / cap_baisa, the invoice-line working columns, units.archive_reason /
-- archived_by_rule, unit_sale_listings.management_continues, and the
-- subscription_adjustments table. The invoice lines keep quantity >= 0: a
-- floor-only line (no active unit) may already exist, and quantity > 0 would
-- refuse it.
--
-- BEFORE RUNNING: put the TS mirrors and the website copy back to the 0051
-- figures in the same deploy (apps/app/src/lib/billing/pricing.ts,
-- apps/web/src/lib/checkout/plan.ts, apps/web/src/lib/pricing.ts, the pricing
-- and refund-policy text), and the archive dialog back to one argument.

-- from 0038_founder_pricing_and_checkout.sql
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

-- from 0051_spec_pricing_archived_units.sql
create or replace function app.subscription_floor_baisa(p_cycle public.billing_cycle)
  returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case p_cycle
           when 'annual' then 250000::bigint  -- ten monthly minimums: a year charges ten months
           else 25000::bigint                 -- 25.000 OMR, the least a month of Lucent costs
         end
$fn$;

revoke all on function app.subscription_floor_baisa(public.billing_cycle) from public, anon;
grant execute on function app.subscription_floor_baisa(public.billing_cycle) to authenticated, service_role;

-- from 0051_spec_pricing_archived_units.sql
create or replace function app.subscription_archived_rate_baisa()
  returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select 100::bigint  -- an archived unit, per month: its history kept, searchable, exportable
$fn$;

revoke all on function app.subscription_archived_rate_baisa() from public, anon;
grant execute on function app.subscription_archived_rate_baisa() to authenticated, service_role;

-- from 0051_spec_pricing_archived_units.sql
create or replace function app.subscription_amount_baisa(
  p_active   integer,
  p_archived integer,
  p_cycle    public.billing_cycle
) returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case
           when greatest(p_active, 0) + greatest(p_archived, 0) = 0 then 0::bigint
           else greatest(
                  (greatest(p_active, 0)::bigint * app.subscription_unit_rate_baisa(p_cycle)
                     + greatest(p_archived, 0)::bigint * app.subscription_archived_rate_baisa())
                    * app.subscription_paid_months(p_cycle),
                  app.subscription_floor_baisa(p_cycle)
                )
         end
$fn$;

revoke all on function app.subscription_amount_baisa(integer, integer, public.billing_cycle) from public, anon;
grant execute on function app.subscription_amount_baisa(integer, integer, public.billing_cycle) to authenticated, service_role;

-- from 0051_spec_pricing_archived_units.sql
create or replace function app.subscription_line_baisa(
  p_units integer,
  p_cycle public.billing_cycle
) returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select app.subscription_amount_baisa(p_units, 0, p_cycle)
$fn$;

revoke all on function app.subscription_line_baisa(integer, public.billing_cycle) from public, anon;
grant execute on function app.subscription_line_baisa(integer, public.billing_cycle) to authenticated, service_role;

-- from 0051_spec_pricing_archived_units.sql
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
  -- The two doors, and no third: both callers already prove one of these
  -- before delegating, so the raise is unreachable today — it exists so the
  -- core stays safe even if a future definer forgets its own guard. Each arm
  -- is coalesced, R4-9's lesson verbatim: with no session at all,
  -- is_billing_caller() and the owner arm both evaluate to NULL rather than
  -- false, and `if not NULL` is a guard that never fires.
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

  -- 0051 · THE COUNT DECIDES THE QUANTITIES. Once a monthly unit count exists
  -- for this office from after the product went live, the invoice bills what
  -- that latest count found — active and archived — rather than the figure
  -- declared at checkout (spec: "counted on the 1st of each month; the count
  -- appears on the invoice"; units removed take effect from the next cycle).
  -- A brand-new subscription has no such count yet, so its first invoice (the
  -- one provisioning raises) still bills the declared quantity.
  update public.org_products op
     set billed_quantity   = s.unit_count,
         archived_quantity = s.archived_count
    from (
      select distinct on (org_id) org_id, counted_at, unit_count, archived_count
        from public.unit_count_snapshots
       where org_id = p_org_id
         and counted_at <= now()  -- a count already taken, never a future one
       order by org_id, counted_at desc
    ) s
   where op.org_id = p_org_id
     and op.status = 'active'
     and s.counted_at >= coalesce(op.activated_at, '-infinity'::timestamptz)
     and (op.billed_quantity, op.archived_quantity)
         is distinct from (s.unit_count, s.archived_count);

  -- The invoice period spans the longest product term on it (annual lines run 12
  -- months, monthly lines 1), so a mixed-cycle org's invoice covers to the last
  -- expiry. Compute the totals and the far period end before inserting.
  for r in
    select op.product,
           op.billed_quantity,
           op.archived_quantity,
           op.billing_cycle,
           app.subscription_unit_rate_baisa(op.billing_cycle) as rate,
           app.subscription_cycle_months(op.billing_cycle)    as months,
           app.subscription_amount_baisa(op.billed_quantity, op.archived_quantity,
                                         op.billing_cycle) as amount,
           (op.billed_quantity::bigint * app.subscription_unit_rate_baisa(op.billing_cycle)
              + op.archived_quantity::bigint * app.subscription_archived_rate_baisa())
             * app.subscription_paid_months(op.billing_cycle) as per_unit_amount
      from public.org_products op
     where op.org_id = p_org_id
       and op.status = 'active'
       and op.billed_quantity + op.archived_quantity > 0
     order by op.product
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

  -- The header. invoice_number omitted → trigger assigns it. gross-and-net:
  -- tax_baisa 0, total_baisa = subtotal − discount (no discount today).
  insert into public.subscription_invoices
    (org_id, period_start, period_end, subtotal_baisa, discount_baisa,
     tax_baisa, total_baisa, status, issued_at, due_at)
  values
    (p_org_id, p_period_start, v_period_end, v_subtotal, 0,
     0, v_subtotal, 'sent', now(), p_period_start::timestamptz)
  returning id into v_invoice_id;

  -- One line per active product, denormalised org_id like every customer table.
  for r in
    select op.product,
           op.billed_quantity,
           op.archived_quantity,
           op.billing_cycle,
           app.subscription_unit_rate_baisa(op.billing_cycle) as rate,
           app.subscription_cycle_months(op.billing_cycle)    as months,
           app.subscription_amount_baisa(op.billed_quantity, op.archived_quantity,
                                         op.billing_cycle) as amount,
           (op.billed_quantity::bigint * app.subscription_unit_rate_baisa(op.billing_cycle)
              + op.archived_quantity::bigint * app.subscription_archived_rate_baisa())
             * app.subscription_paid_months(op.billing_cycle) as per_unit_amount
      from public.org_products op
     where op.org_id = p_org_id
       and op.status = 'active'
       and op.billed_quantity + op.archived_quantity > 0
     order by op.product
  loop
    insert into public.subscription_invoice_lines
      (org_id, invoice_id, product, quantity, unit_rate_baisa,
       period_start, period_end, amount_baisa, tax_baisa, description)
    values
      (p_org_id, v_invoice_id, r.product, r.billed_quantity, r.rate,
       p_period_start, (p_period_start + make_interval(months => r.months))::date,
       r.amount, 0,
       -- The counts and both rates on the line (0051), and the minimum named
       -- when it is what was charged, so an office reading a 25 OMR invoice for
       -- twenty units sees why.
       'Lucent ' || initcap(r.product::text)
         || ' - ' || r.billed_quantity || ' active units × ' || r.rate || ' baisa/mo'
         || case when r.archived_quantity > 0
                 then ' + ' || r.archived_quantity || ' archived units × '
                      || app.subscription_archived_rate_baisa() || ' baisa/mo'
                 else '' end
         || case when r.months > 1
                 then ' × ' || app.subscription_paid_months(r.billing_cycle)
                      || ' months paid for ' || r.months
                 else '' end
         || case when r.amount > r.per_unit_amount
                 then ' (minimum charge applied)'
                 else '' end);
  end loop;

  return v_invoice_id;
end
$fn$;

revoke all on function app.generate_subscription_invoice_core(uuid, date)
  from public, anon, authenticated;
grant execute on function app.generate_subscription_invoice_core(uuid, date) to service_role;

-- from 0041_customer_lifecycle.sql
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
       'active', p_cycle, p_units, 650,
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
    (v_org, 'property', 'active', p_units, 650, p_cycle,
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

-- from 0038_founder_pricing_and_checkout.sql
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

-- from 0038_founder_pricing_and_checkout.sql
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

-- from 0043_demo_quarantine.sql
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
      coalesce(sum(op.billed_quantity::bigint
                   * app.subscription_unit_rate_baisa(op.billing_cycle)), 0) as mrr,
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

-- from 0043_demo_quarantine.sql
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
    select coalesce(sum(op.billed_quantity::bigint
                        * app.subscription_unit_rate_baisa('annual')), 0)::bigint as amount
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

-- from 0059_sales_module.sql
create or replace function public.complete_unit_sale(
  p_listing_id       uuid,
  p_sold_price_baisa bigint,
  p_buyer_owner_id   uuid,
  p_closing_agent_id uuid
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

revoke all on function public.complete_unit_sale(uuid, bigint, uuid, uuid) from public;
grant execute on function public.complete_unit_sale(uuid, bigint, uuid, uuid)
  to authenticated, service_role;

drop function if exists public.complete_unit_sale(uuid, bigint, uuid, uuid, boolean);

drop function if exists public.archive_unit(uuid, text);

-- from 0051_spec_pricing_archived_units.sql
create or replace function public.archive_unit(p_unit_id uuid)
  returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org         uuid := app.current_org_id();
  v_month_start date := date_trunc('month', now() at time zone 'Asia/Muscat')::date;
  v_unit        public.units;
begin
  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to archive units for this organisation'
      using errcode = 'insufficient_privilege';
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

  -- The spec's rule, in the order an office would meet it.
  if exists (
    select 1 from public.contracts
     where unit_id = p_unit_id and deleted_at is null
       and status in ('active', 'expiring')
  ) then
    raise exception 'a unit with a live tenancy cannot be archived'
      using errcode = 'check_violation', hint = 'live_tenancy';
  end if;
  if exists (
    select 1 from public.unit_sale_listings
     where unit_id = p_unit_id and deleted_at is null
       and status in ('for_sale', 'under_offer')
  ) then
    raise exception 'a unit with an open sale listing cannot be archived'
      using errcode = 'check_violation', hint = 'open_listing';
  end if;
  if exists (
    select 1 from public.rent_charges rc
      join public.contracts c on c.id = rc.contract_id
     where c.unit_id = p_unit_id and rc.deleted_at is null
       and (rc.due_date >= v_month_start
            or (rc.created_at at time zone 'Asia/Muscat')::date >= v_month_start)
  ) then
    raise exception 'a unit with a charge this month cannot be archived'
      using errcode = 'check_violation', hint = 'charge_this_month';
  end if;

  update public.units set archived_at = now() where id = p_unit_id;
end
$fn$;

revoke all on function public.archive_unit(uuid) from public, anon;
grant execute on function public.archive_unit(uuid) to authenticated;

-- from 0051_spec_pricing_archived_units.sql
create or replace function public.unarchive_unit(p_unit_id uuid)
  returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org uuid := app.current_org_id();
begin
  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to restore units for this organisation'
      using errcode = 'insufficient_privilege';
  end if;
  update public.units set archived_at = null
   where id = p_unit_id and org_id = v_org and deleted_at is null
     and archived_at is not null;
  if not found and not exists (
    select 1 from public.units where id = p_unit_id and org_id = v_org and deleted_at is null
  ) then
    raise exception 'unit % is not available to this caller', p_unit_id
      using errcode = 'foreign_key_violation';
  end if;
end
$fn$;

revoke all on function public.unarchive_unit(uuid) from public, anon;
grant execute on function public.unarchive_unit(uuid) to authenticated;

drop function if exists public.run_unit_archive_rules(timestamptz);
drop function if exists public.unit_archive_outlook(uuid);
drop function if exists public.run_midterm_billing(timestamptz);
drop function if exists public.subscription_meter();
drop function if exists public.generate_billing_notices();
drop function if exists public.admin_set_custom_rate(uuid, bigint, text, date);
drop function if exists public.admin_subscription_meters();
drop function if exists app.subscription_outlook(uuid, timestamptz);
drop function if exists app.unit_auto_archive_due(uuid, timestamptz, boolean);
drop function if exists app.record_unit_restored(uuid, timestamptz, timestamptz);
drop function if exists app.unit_archive_blocker_message(text);
drop function if exists app.unit_archive_blocker(uuid, date);
drop function if exists app.product_mrr_baisa(public.org_products, date);
drop function if exists app.product_month_baisa(public.org_products, integer, date);
drop function if exists app.product_rate_baisa(public.org_products, integer, date);
drop function if exists app.custom_rate_applies(bigint, date, date);
drop function if exists app.subscription_month_baisa(integer, bigint, bigint, bigint);
drop function if exists app.subscription_cap_baisa(public.billing_cycle);
drop function if exists app.subscription_bracket_rate_baisa(integer);

drop view if exists public.org_product_billing;

-- from 0046_demo_sandboxes.sql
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
         p.cancelled_at
    from public.org_products p
   where (p.org_id = app.current_org_id() and app.has_org_role('owner'::public.product_role))
      or (app.is_platform_admin()
          and not exists (
            select 1 from public.organizations o where o.id = p.org_id and o.demo_sandbox
          ));

revoke all on public.org_product_billing from anon, authenticated;
grant select on public.org_product_billing to authenticated, service_role;

alter table public.org_products drop constraint if exists org_products_discount_reason_required;
alter table public.org_products drop constraint if exists org_products_floor_within_cap;
alter table public.org_products alter column unit_rate_baisa set default 0;
update public.org_products set unit_rate_baisa = 650 where unit_rate_baisa = 950;
update public.organizations set unit_rate_baisa = 650 where unit_rate_baisa = 950;

select public.assert_security_invariants();
