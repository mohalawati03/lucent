-- ROLLBACK for 0043_demo_quarantine.sql
--
-- Run BY HAND, only if 0043 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- What this file does, object by object:
--
-- RESTORED TO THEIR PRE-0043 DEFINITIONS (pasted verbatim from the migration
-- files that last shipped them):
--   public.guard_organization_platform_columns() — 0041 §7's definition
--     (is_demo removed from the unconditional tuple; the currency and
--     cancellation exemptions kept), trigger re-created on it.
--   public.admin_metrics_summary()  — 0026's definition.
--   public.admin_units_growth()     — 0026's definition.
--   public.admin_revenue_summary()  — 0042's definition.
--
-- LEFT IN PLACE, DELIBERATELY (the 0041 rollback convention):
--   organizations.is_demo and the stamps on the seed showrooms ('al-manara',
--     'stress-test'), plus the flag the seed scripts now write at birth — the
--     column is harmless data at rest with the readers back to their
--     pre-0043 bodies: no client grant ever named it, the restored 0041
--     guard no longer lists it (and service_role, the only writer, bypasses
--     the guard anyway), and dropping it would destroy the one fact a
--     re-apply of 0043 needs. With this file run, the demo workspace simply
--     counts as a customer again, which is the pre-0043 state exactly.

-- ── guard_organization_platform_columns: 0041 §7's definition ───────────────

create or replace function public.guard_organization_platform_columns() returns trigger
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

  -- The hostname and the whole subscription/billing block are Lucent's, always.
  -- A client that could write slug or custom_domain could point a browser's
  -- hostname resolution at itself; the rest is Lucent's revenue.
  if (new.slug, new.custom_domain,
      new.subscription_status, new.billing_cycle, new.billed_units,
      new.unit_rate_baisa, new.trial_ends_at, new.current_period_start,
      new.current_period_end, new.grace_period_ends_at)
     is distinct from
     (old.slug, old.custom_domain,
      old.subscription_status, old.billing_cycle, old.billed_units,
      old.unit_rate_baisa, old.trial_ends_at, old.current_period_start,
      old.current_period_end, old.grace_period_ends_at) then
    raise exception 'subscription and hostname are set by Lucent, not by the organisation'
      using errcode = 'insufficient_privilege';
  end if;

  -- The currency pair moves only through public.set_org_currency(), which sets
  -- this transaction-local flag after proving the caller is the org owner, the
  -- workspace is writable, and the ledger is empty. A direct client UPDATE —
  -- which would also have to get past the column grant, where currency is still
  -- absent — never has the flag set and is refused here.
  if (new.currency, new.currency_exponent)
     is distinct from (old.currency, old.currency_exponent)
     and coalesce(current_setting('app.currency_change', true), '') <> 'on' then
    raise exception 'the ledger currency is changed through set_org_currency(), not by a direct update'
      using errcode = 'insufficient_privilege';
  end if;

  -- The cancellation trio moves only through request_subscription_cancellation()
  -- and resume_subscription(), which set this flag after proving the caller is
  -- the org owner — the same one-narrow-door shape as the currency exemption
  -- above, and no wider.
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

revoke all on function public.guard_organization_platform_columns() from public, anon, authenticated;

drop trigger if exists organizations_guard_platform_columns on public.organizations;
create trigger organizations_guard_platform_columns
  before update on public.organizations
  for each row execute function public.guard_organization_platform_columns();

-- ── admin_metrics_summary: 0026's definition ────────────────────────────────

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
    select
      coalesce(sum(op.billed_quantity::bigint
                   * app.subscription_unit_rate_baisa(op.billing_cycle)), 0) as mrr,
      -- Units under management is a PROPERTY concept, so it sums billed_quantity
      -- over the 'property' product only — the same basis admin_units_growth
      -- reconciles to through the unit_count_snapshots it reads.
      coalesce(sum(op.billed_quantity::bigint)
                 filter (where op.product = 'property'), 0)                  as units
      from public.org_products op
     where op.status in ('active', 'past_due', 'read_only')
  ),
  orgs as (
    select
      count(*)                                                            as total,
      count(*) filter (where subscription_status = 'trial')              as t_trial,
      count(*) filter (where subscription_status = 'active')             as t_active,
      count(*) filter (where subscription_status = 'past_due')           as t_past_due,
      count(*) filter (where subscription_status = 'read_only')          as t_read_only,
      count(*) filter (where subscription_status = 'cancelled')          as t_cancelled
    from public.organizations o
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

-- ── admin_units_growth: 0026's definition ───────────────────────────────────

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
     where s.counted_at >= date_trunc('month', now())
                           - make_interval(months => greatest(p_months, 1) - 1)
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

-- ── admin_revenue_summary: 0042's definition ────────────────────────────────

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
    select coalesce(sum(si.total_baisa), 0)::bigint as amount
      from public.subscription_invoices si
     where si.status = 'paid'
       and si.paid_at >= v_month
  ),
  due as (
    -- due_month: open invoices (sent/overdue) due before next month begins.
    -- No lower bound on purpose — an overdue invoice from March is still
    -- money expected in September.
    select coalesce(sum(si.total_baisa), 0)::bigint as amount
      from public.subscription_invoices si
     where si.status in ('sent', 'overdue')
       and si.due_at < (v_month + interval '1 month')
  ),
  locked_annual as (
    -- The prepaid-annual arm of locked_in_month: live annual property terms
    -- at their monthly equivalent, admitted only when a PAID invoice actually
    -- covers today — an annual row whose year was never settled is a promise,
    -- not a lock. The rate comes from app.subscription_unit_rate_baisa so a
    -- re-price moves this number the day it moves the invoices.
    select coalesce(sum(op.billed_quantity::bigint
                        * app.subscription_unit_rate_baisa('annual')), 0)::bigint as amount
      from public.org_products op
     where op.product = 'property'
       and op.billing_cycle = 'annual'
       and op.status in ('active', 'past_due', 'read_only')
       and op.current_period_end > now()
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
    -- due by construction, so the sum needs no clamp.
    select coalesce(sum(si.total_baisa), 0)::bigint as amount
      from public.subscription_invoices si
     where si.status in ('sent', 'overdue')
       and si.due_at < (v_month + interval '1 month')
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
    -- still-'active' product row would sit in these counts forever.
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
  ),
  orgs as (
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

-- ── self-check ──────────────────────────────────────────────────────────────
select public.assert_security_invariants();
