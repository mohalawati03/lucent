-- Lucent Property — the DEMO QUARANTINE: the showroom workspace stops
-- counting as a customer.
--
-- ── what this migration is ──────────────────────────────────────────────────
--
-- The seed demo workspace ('al-manara') is a real organizations row on
-- purpose: every surface renders it exactly as it renders a paying office,
-- which is what makes it a demo. But 0026 and 0042 gave the founder numbers —
-- organisations counted, units summed, invoices totalled — and a showroom
-- that counts as revenue or as a client is a founder steering by a fleet with
-- a mannequin in it. So:
--
--   1. organizations.is_demo — the demo workspace must never count as revenue
--      or a client; the flag, not the slug, is the contract. A renamed demo
--      stays quarantined, and a customer who happens to like the name never
--      falls in.
--   2. The seed showrooms are stamped — 'al-manara' and 'stress-test', the two
--      organisations the seed scripts mint. The seed now writes is_demo at
--      birth, so this UPDATE is the one-time stamp for rows that predate it. A
--      future demo org gets its stamp the same way — a line here in a later
--      migration, or the same UPDATE by hand, service-side.
--   3. guard_organization_platform_columns() restated in full per the 0041 §7
--      precedent, is_demo joining the UNCONDITIONAL Lucent-only tuple:
--      whether a workspace counts as a client is Lucent's call, never the
--      workspace's.
--   4. public.admin_metrics_summary()  — 0026's body, demo excluded from the
--      money and from the org counts (the churn denominator moves with it),
--      and the money's new organisations join also retires a leaver:
--      cancel_subscription() never touches org_products, so the org filter is
--      the only thing that stops a cancelled org's still-'active' product row
--      counting as MRR forever — the 0042 fleet convention.
--   5. public.admin_units_growth()     — 0026's body, demo snapshots excluded.
--   6. public.admin_revenue_summary()  — 0042's body, demo excluded
--      everywhere invoices or organisations are read.
--
-- admin_owner_directory is deliberately NOT filtered: the demo workspace's
-- owner stays a labeled contact in the founder's lists. The quarantine is
-- about counts and money, not about hiding a row the founder planted himself
-- — a directory entry costs the numbers nothing, and a contact the founder
-- cannot see is a contact the founder cannot clean up.
--
-- Idempotent throughout: add-column-if-not-exists, create-or-replace
-- functions, revoke-before-grant, drop-and-recreate trigger. Ends, like every
-- migration from 0006 on, with select public.assert_security_invariants().

-- ═══════════════════════════════════════════════════════════════════════════
--  1. organizations.is_demo — the flag is the contract
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Default false: every existing organisation is a customer until Lucent says
-- otherwise. The column joins no client grant — select or update — so a
-- browser token can neither read nor move it; the restated guard in §3 is the
-- second lock, per the platform-boundary convention.
alter table public.organizations
  add column if not exists is_demo boolean not null default false;

comment on column public.organizations.is_demo is
  'The demo workspace must never count as revenue or a client; the flag, not the slug, is the contract.';

-- ═══════════════════════════════════════════════════════════════════════════
--  2. Stamp the seed showrooms
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Both organisations the seed scripts mint, by the slugs they mint them under:
-- 'al-manara' (the demo world) and 'stress-test' (the §13 performance world).
-- Seeded showrooms, never customers. The seed writes is_demo at birth now, so
-- this UPDATE is the one-time stamp for rows seeded before 0043 — and it is
-- idempotent by construction either way: the second run sets true to true. A
-- NEW demo workspace is flagged the same way: a line here in a later
-- migration, or the same UPDATE by hand from the platform side.
update public.organizations set is_demo = true where slug in ('al-manara', 'stress-test');

-- ═══════════════════════════════════════════════════════════════════════════
--  3. The platform-columns guard learns is_demo
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Restated in full per the 0033/0041 precedent — same bail-outs, same
-- conditional exemptions, ONE column added to the unconditional Lucent-only
-- tuple. is_demo needs no narrow door and gets none: no RPC moves it, so it
-- sits with slug and the billing block, refused to every client session
-- outright.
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
  -- hostname resolution at itself; the rest is Lucent's revenue. is_demo joined
  -- in 0043: whether a workspace counts as a client is Lucent's call, never the
  -- workspace's.
  if (new.slug, new.custom_domain,
      new.subscription_status, new.billing_cycle, new.billed_units,
      new.unit_rate_baisa, new.trial_ends_at, new.current_period_start,
      new.current_period_end, new.grace_period_ends_at, new.is_demo)
     is distinct from
     (old.slug, old.custom_domain,
      old.subscription_status, old.billing_cycle, old.billed_units,
      old.unit_rate_baisa, old.trial_ends_at, old.current_period_start,
      old.current_period_end, old.grace_period_ends_at, old.is_demo) then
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

-- ═══════════════════════════════════════════════════════════════════════════
--  4. admin_metrics_summary() — 0026's body, demo excluded
-- ═══════════════════════════════════════════════════════════════════════════
--
-- 0026's definition verbatim except the quarantine: the money CTE joins
-- organizations and drops demo product rows, and the org counts drop demo
-- organisations — which moves the CHURN DENOMINATOR too, deliberately: a
-- mannequin that can never cancel was diluting the rate. The money's new join
-- also retires a cancelled org, exactly as admin_revenue_summary's fleet does.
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

-- ═══════════════════════════════════════════════════════════════════════════
--  5. admin_units_growth() — 0026's body, demo snapshots excluded
-- ═══════════════════════════════════════════════════════════════════════════
--
-- The headline growth series reconciles to admin_metrics_summary's units, so
-- the two must agree on who counts: the latest CTE joins organizations and
-- drops the demo workspace's snapshots.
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

-- ═══════════════════════════════════════════════════════════════════════════
--  6. admin_revenue_summary() — 0042's body, demo excluded everywhere
-- ═══════════════════════════════════════════════════════════════════════════
--
-- 0042's definition verbatim except the quarantine, applied everywhere
-- invoices or organisations are read: collected, due and at_risk join
-- organizations on the invoice's org (at_risk's per-org not-exists probe
-- stays exactly per-org — the join only drops demo orgs' INVOICES from the
-- sum), locked_annual gets the symmetric join on org_products, the fleet's
-- existing organizations join gains the filter, and the orgs CTE excludes
-- demo from every count. The metric definitions below are 0042's with
-- "excluding demo workspaces" now part of each.
--
-- THE METRIC DEFINITIONS — frozen; the admin UI's hint text restates these
-- sentences and must be changed with them:
--
--   collected_month  sum(total_baisa) of subscription_invoices with status
--                    'paid' and paid_at on or after the start of the current
--                    month, excluding demo workspaces. Money that landed this
--                    month, whatever period it bought.
--   due_month        sum(total_baisa) of subscription_invoices with status in
--                    ('sent', 'overdue') and due_at before the start of NEXT
--                    month, excluding demo workspaces. An overdue invoice
--                    from an earlier month still counts — it is still money
--                    expected, and expecting it is the point.
--   expected_month   collected_month + due_month: everything this month
--                    should end with.
--   locked_in_month  collected_month + the monthly equivalent
--                    (billed_quantity × app.subscription_unit_rate_baisa('annual'))
--                    of every prepaid annual property term: org_products rows
--                    with product 'property', billing_cycle 'annual', status
--                    in ('active', 'past_due', 'read_only') and
--                    current_period_end still ahead, whose org holds a PAID
--                    subscription invoice covering today — excluding demo
--                    workspaces. Money that cannot walk away this month
--                    because it already arrived or was already banked for the
--                    year.
--   at_risk_month    the open invoice totals of organisations holding no live
--                    paid-covered annual property term, excluding demo
--                    workspaces — the slice of due_month only goodwill is
--                    holding. Intersected PER ORGANISATION, not subtracted as
--                    buckets: subtracting locked_in_month from expected_month
--                    let one org's prepaid year hide another org's unpaid
--                    invoice. A subset of due_month by construction, so no
--                    clamp.
--   monthly_orgs / annual_orgs, monthly_units / annual_units
--                    the billable property fleet — org_products rows with
--                    product 'property' and status in ('active', 'past_due',
--                    'read_only') whose ORGANISATION is not 'cancelled' and
--                    not a demo workspace — split by billing_cycle:
--                    organisations counted, billed_quantity summed. The
--                    organisation filter is what retires a cancelled org:
--                    cancel_subscription() never touches org_products, so the
--                    product row alone would stay 'active' forever. No
--                    current_period_end guard on purpose — a past_due or
--                    read_only org is still fleet.
--   new_orgs_month   organizations created on or after the start of the
--                    month, excluding demo workspaces.
--   pending_cancellations
--                    organizations with cancel_at_period_end set whose
--                    subscription_status is not yet 'cancelled', excluding
--                    demo workspaces — the 0041 standing intents the sweep
--                    has not retired.
--   cancelled_month  organizations now 'cancelled' whose
--                    'subscription_cancelled' audit row landed this month,
--                    excluding demo workspaces. ONE SIGNAL, DELIBERATELY:
--                    0027's cancel_subscription() — the path the 0041 sweep
--                    and every self-served cancellation take — is the only
--                    writer of subscription_status = 'cancelled', and it
--                    writes that audit row in the same transaction, every
--                    time. org_products.cancelled_at is NOT read: 0026/0029's
--                    admin_set_product_status() re-stamps it to now() on
--                    every tidy-up, which would count the same org into a
--                    second month, and its path never flips
--                    subscription_status, so the stamp can never stand
--                    alone.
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

-- ── self-check ──────────────────────────────────────────────────────────────
-- Forced RLS on every table, a policy on each, PUBLIC execute revoked from
-- every definer, no table-wide client write grant, the schema owner still
-- bypasses row security.
select public.assert_security_invariants();
