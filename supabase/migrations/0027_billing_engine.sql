-- Lucent Property — the subscription BILLING ENGINE (spec §11, §7, §14).
--
-- ── what this migration is ──────────────────────────────────────────────────
--
-- Step 13's second half: the MATH that turns a customer's unit count into a
-- Lucent invoice, and the state machine that walks a failed payment through its
-- 14-day grace to read-only without ever locking anyone out. Every table it
-- touches already exists (0003 created subscription_invoices,
-- subscription_invoice_lines, unit_count_snapshots and org_products; 0006 forced
-- RLS and shipped the race-safe invoice-number trigger; 0026 added the platform
-- admin roster and rewired is_platform_admin()/current_org_id()). This file adds
-- NO tables and NO columns — only SECURITY DEFINER functions over them.
--
-- ── the money rules, stated once (§11) ──────────────────────────────────────
--
--   • 650 baisa per unit per month (monthly), no minimum.
--   • 542 baisa per unit per month (annual), billed 12x upfront (≈ 2 months free).
--   • One invoice per org, one line per active product, gross-and-net-capable
--     (tax_baisa modelled, computes 0 — residential rent is VAT-exempt in Oman).
--   • Mid-term unit INCREASE: prorate at the ANNUAL rate (542/unit/month → 6504
--     /unit/year) from the date added to the renewal date, invoice only if the
--     increase exceeds 10 units OR 20 OMR (20,000 baisa); otherwise absorb it.
--   • FAILED PAYMENT: past_due → 14-day grace → read_only at day 14. Never lock,
--     never delete. The read-only flip is the ONLY state change the app needs
--     (0006's app.org_is_writable() already gates every write on this column).
--   • CANCELLATION: access to the end of the paid term, 90-day retention, a full
--     refund inside the first 30 days.
--
-- Money is bigint baisa throughout (§7). Never a float: the one division that
-- proration needs is done in `numeric` and rounded to a whole baisa before it
-- becomes bigint, so no fractional baisa ever reaches a ledger.
--
-- ── who may run it ──────────────────────────────────────────────────────────
--
-- These are Lucent's own back-office jobs, not a customer surface. Each asserts
-- app.is_billing_caller() in-body — a platform admin (the roster table 0026
-- owns) or the service role the crons run under — and every one has PUBLIC
-- EXECUTE revoked, so the security-invariant check at the foot of the file
-- passes. A SECURITY DEFINER function runs as its bypass-RLS owner, which is what
-- lets one invoice-generation call write across the org boundary the customer
-- app holds shut; the in-body guard is the gate that a grant cannot express.

-- ═══════════════════════════════════════════════════════════════════════════
--  1. Pricing primitives — the constants §11 fixes, as immutable functions
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Functions rather than a table so the rates are inlined into the invoice math
-- and cannot drift per-row; immutable so the planner may fold them. If Lucent
-- ever re-prices, these three definitions move together and every call follows.

-- Per-unit-per-MONTH rate for a cycle: 650 monthly, 542 annual (§11).
create or replace function app.subscription_unit_rate_baisa(p_cycle public.billing_cycle)
  returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case p_cycle when 'annual' then 542::bigint else 650::bigint end
$fn$;

-- Months billed upfront for a cycle: 12 annual (the 2-months-free deal is in the
-- rate, not here), 1 monthly.
create or replace function app.subscription_cycle_months(p_cycle public.billing_cycle)
  returns integer
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case p_cycle when 'annual' then 12 else 1 end
$fn$;

-- One product line's charge for a full term: units × rate × months, all baisa.
create or replace function app.subscription_line_baisa(
  p_units integer,
  p_cycle public.billing_cycle
) returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select greatest(p_units, 0)::bigint
       * app.subscription_unit_rate_baisa(p_cycle)
       * app.subscription_cycle_months(p_cycle)
$fn$;

-- Mid-term proration: the annual per-unit-per-YEAR charge (542 × 12 = 6504
-- baisa) apportioned across the days left to renewal, so a unit added mid-term
-- expires with the rest of the term (§11). numeric division, rounded to a whole
-- baisa before it is ever a bigint — the §7 no-float rule at the one place a
-- division exists. Negative or zero days (added on/after renewal) charge nothing.
create or replace function app.prorate_increase_baisa(
  p_added_units integer,
  p_days_to_renewal integer
) returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case
           when p_added_units <= 0 or p_days_to_renewal <= 0 then 0::bigint
           else round(
             p_added_units::numeric
             * (app.subscription_unit_rate_baisa('annual') * 12)  -- 6504 / unit / year
             * p_days_to_renewal
             / 365
           )::bigint
         end
$fn$;

-- The §11 threshold: a mid-term increase is invoiced only if it exceeds 10 units
-- OR 20 OMR (20,000 baisa) of prorated charge; otherwise Lucent absorbs it.
create or replace function app.midterm_is_billable(
  p_added_units integer,
  p_prorated_baisa bigint
) returns boolean
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select p_added_units > 10 or p_prorated_baisa > 20000
$fn$;

revoke all on function app.subscription_unit_rate_baisa(public.billing_cycle) from public, anon;
revoke all on function app.subscription_cycle_months(public.billing_cycle) from public, anon;
revoke all on function app.subscription_line_baisa(integer, public.billing_cycle) from public, anon;
revoke all on function app.prorate_increase_baisa(integer, integer) from public, anon;
revoke all on function app.midterm_is_billable(integer, bigint) from public, anon;
grant execute on function app.subscription_unit_rate_baisa(public.billing_cycle) to authenticated, service_role;
grant execute on function app.subscription_cycle_months(public.billing_cycle) to authenticated, service_role;
grant execute on function app.subscription_line_baisa(integer, public.billing_cycle) to authenticated, service_role;
grant execute on function app.prorate_increase_baisa(integer, integer) to authenticated, service_role;
grant execute on function app.midterm_is_billable(integer, bigint) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  2. is_billing_caller() — the one gate every billing RPC restates in-body
-- ═══════════════════════════════════════════════════════════════════════════
--
-- The billing jobs run either from a Vercel cron under the service role, or from
-- the platform-admin surface as a signed-in admin. Both are legitimate; every
-- other caller is not. This is NOT security definer — it only reads the caller's
-- own role and the roster (through is_platform_admin, which is definer) — so it
-- is exempt from the PUBLIC-execute definer invariant, and it is revoked from
-- public/anon regardless.
create or replace function app.is_billing_caller() returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select auth.role() = 'service_role' or app.is_platform_admin()
$fn$;

revoke all on function app.is_billing_caller() from public, anon;
grant execute on function app.is_billing_caller() to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  3. take_unit_snapshot() — the 1st-of-month capture (§11), idempotent
-- ═══════════════════════════════════════════════════════════════════════════
--
-- One row per org per calendar month into unit_count_snapshots, recording the
-- live units under management. Idempotent by a NOT EXISTS on the month bucket, so
-- the Vercel cron (or a manual re-trigger) may run it any number of times on the
-- 1st and write each org's row exactly once. It captures the metric only — it
-- does not mutate billed_units or org_products, so it can never itself change
-- what an org is charged; the growth series (0026 admin_units_growth) reads what
-- it writes. Returns the number of snapshots inserted.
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

  insert into public.unit_count_snapshots (org_id, counted_at, unit_count, note)
  select o.id, p_now, coalesce(u.cnt, 0), 'monthly'
    from public.organizations o
    left join (
      select org_id, count(*)::integer as cnt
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

-- ═══════════════════════════════════════════════════════════════════════════
--  4. generate_subscription_invoice(org) — one invoice, one line per product
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Builds ONE invoice for an org (§4) covering every ACTIVE product it holds, one
-- line each, priced at 650 (monthly) or 542×12 (annual) per unit from
-- app.subscription_line_baisa. The invoice_number is left null and the 0003
-- BEFORE INSERT trigger assigns it from a sequence — the race-safe path receipts
-- and contracts already use: two concurrent generations draw two different
-- nextval()s and can never collide, and a client cannot forge or squat a number
-- because the trigger overwrites whatever arrives.
--
-- gross/net-capable: tax_baisa is written (0 today) so a tax line can be added
-- later with no historical migration; total_baisa is gross, net = total − tax.
--
-- Idempotent per org per period: a second call for the same period_start returns
-- the invoice already issued rather than minting a duplicate. Returns the invoice
-- id, or null when the org has no active product to bill.
create or replace function public.generate_subscription_invoice(
  p_org_id       uuid,
  p_period_start date default current_date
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
  if not app.is_billing_caller() then
    raise exception 'invoice generation is a billing job (platform admin or service role)'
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

  -- The invoice period spans the longest product term on it (annual lines run 12
  -- months, monthly lines 1), so a mixed-cycle org's invoice covers to the last
  -- expiry. Compute the totals and the far period end before inserting.
  for r in
    select op.product,
           op.billed_quantity,
           op.billing_cycle,
           app.subscription_unit_rate_baisa(op.billing_cycle) as rate,
           app.subscription_cycle_months(op.billing_cycle)    as months,
           app.subscription_line_baisa(op.billed_quantity, op.billing_cycle) as amount
      from public.org_products op
     where op.org_id = p_org_id
       and op.status = 'active'
       and op.billed_quantity > 0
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
           op.billing_cycle,
           app.subscription_unit_rate_baisa(op.billing_cycle) as rate,
           app.subscription_cycle_months(op.billing_cycle)    as months,
           app.subscription_line_baisa(op.billed_quantity, op.billing_cycle) as amount
      from public.org_products op
     where op.org_id = p_org_id
       and op.status = 'active'
       and op.billed_quantity > 0
     order by op.product
  loop
    insert into public.subscription_invoice_lines
      (org_id, invoice_id, product, quantity, unit_rate_baisa,
       period_start, period_end, amount_baisa, tax_baisa, description)
    values
      (p_org_id, v_invoice_id, r.product, r.billed_quantity, r.rate,
       p_period_start, (p_period_start + make_interval(months => r.months))::date,
       r.amount, 0,
       'Lucent ' || initcap(r.product::text)
         || ' - ' || r.billed_quantity || ' units × '
         || r.rate || ' baisa/mo'
         || case when r.months > 1 then ' × ' || r.months || ' months' else '' end);
  end loop;

  return v_invoice_id;
end
$fn$;

revoke all on function public.generate_subscription_invoice(uuid, date) from public, anon;
grant execute on function public.generate_subscription_invoice(uuid, date) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  5. prorate_unit_increase(org, added, on) — the mid-term rule (§11)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Returns the baisa Lucent would invoice for a mid-term unit increase: the
-- annual-rate proration from the add date to the org's renewal (current_period_end),
-- but ZERO when the increase is small enough to absorb (≤ 10 units AND ≤ 20 OMR).
-- Pure decision + amount; the caller (admin surface / a future cron) turns a
-- non-zero result into an invoice line. Kept a query, not a write, so it can be
-- shown as a quote before anything is billed.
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
  v_days      integer;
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

  v_days := v_renewal - p_added_on;
  v_prorated := app.prorate_increase_baisa(p_added_units, v_days);

  if app.midterm_is_billable(p_added_units, v_prorated) then
    return v_prorated;
  end if;
  return 0;  -- absorbed
end
$fn$;

revoke all on function public.prorate_unit_increase(uuid, integer, date) from public, anon;
grant execute on function public.prorate_unit_increase(uuid, integer, date) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  6. The grace-period state machine (§11) — past_due → read_only, never lock
-- ═══════════════════════════════════════════════════════════════════════════
--
-- mark_subscription_past_due() opens the 14-day window: it sets past_due and
-- stamps grace_period_ends_at = now + 14 days. Idempotent — re-marking an org
-- that is already past_due leaves its existing deadline in place, so a repeated
-- payment-failure webhook does not keep pushing the read-only date out.
create or replace function public.mark_subscription_past_due(
  p_org_id uuid,
  p_reason text default 'payment_failed'
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin  uuid := auth.uid();
  v_status public.subscription_status;
begin
  if not app.is_billing_caller() then
    raise exception 'grace transitions are a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  select subscription_status into v_status
    from public.organizations where id = p_org_id;
  if not found then
    raise exception 'no such organisation %', p_org_id using errcode = 'foreign_key_violation';
  end if;

  -- Only open a window from a paying state, and only if one is not already open.
  update public.organizations
     set subscription_status = 'past_due',
         grace_period_ends_at = coalesce(grace_period_ends_at, now() + interval '14 days')
   where id = p_org_id
     and subscription_status in ('active', 'trial', 'past_due');

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    p_org_id, v_admin, 'subscription_past_due', 'organization', p_org_id,
    jsonb_build_object('reason', p_reason),
    app.request_ip(), app.request_user_agent()
  );
end
$fn$;

revoke all on function public.mark_subscription_past_due(uuid, text) from public, anon;
grant execute on function public.mark_subscription_past_due(uuid, text) to authenticated, service_role;

-- run_billing_grace_sweep() is the daily step: every org whose 14-day grace has
-- elapsed drops to read_only (§11 day-14). read_only is the whole of it — the
-- app's app.org_is_writable() already refuses every write for that status, so
-- the data stays fully visible and nothing is locked out or deleted. Idempotent:
-- an org already read_only is not in past_due, so it is not touched again.
-- Returns the number of orgs flipped, and audits each.
create or replace function public.run_billing_grace_sweep(p_now timestamptz default now())
  returns integer
language plpgsql
volatile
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

  return v_count;
end
$fn$;

revoke all on function public.run_billing_grace_sweep(timestamptz) from public, anon;
grant execute on function public.run_billing_grace_sweep(timestamptz) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  7. cancel_subscription(org) — end of term, retention, first-30-days refund
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Records a cancellation (§11): the org keeps access to the end of the paid term
-- (current_period_end is left untouched — the state flip to cancelled is what the
-- app reads), the data is retained 90 days before deletion, and a full refund is
-- due if the cancellation lands inside the first 30 days of the subscription. The
-- refund decision and the retention deadline are returned and written to the
-- audit trail — the money movement itself is a manual, out-of-band act, not
-- something this function performs. Never deletes.
create or replace function public.cancel_subscription(
  p_org_id uuid,
  p_reason text,
  p_now    timestamptz default now()
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin        uuid := auth.uid();
  v_created      timestamptz;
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

  select created_at, current_period_end
    into v_created, v_access_until
    from public.organizations
   where id = p_org_id;
  if not found then
    raise exception 'no such organisation %', p_org_id using errcode = 'foreign_key_violation';
  end if;

  -- Full refund if cancelled inside the first 30 days of the subscription (§11).
  v_refund := (p_now - v_created) <= interval '30 days';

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

revoke all on function public.cancel_subscription(uuid, text, timestamptz) from public, anon;
grant execute on function public.cancel_subscription(uuid, text, timestamptz) to authenticated, service_role;

-- ── self-check ──────────────────────────────────────────────────────────────
-- Forced RLS on every table, a policy on each, PUBLIC execute revoked from every
-- definer, no table-wide client write grant, the schema owner still bypasses
-- row security (§ every migration from 0006 on ends here).
select public.assert_security_invariants();
