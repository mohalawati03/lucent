-- Lucent Property — the FOUNDER'S COMMAND CENTER: who to call, why they left,
-- and what this month's money actually looks like.
--
-- ── what this migration is ──────────────────────────────────────────────────
--
-- 0041 closed the lifecycle loop: customers now arrive, renew and leave
-- without a founder in the path. What the founder is left holding is the
-- RELATIONSHIP — and the level-1 admin surface, built to 0026's rule that
-- nothing but aggregates leaves it, cannot hold one. The founder can see that
-- an organisation exists and what it owes, and cannot see WHO owns it; can see
-- that a cancellation is pending, and cannot see WHY. Both facts sit one
-- support session away, and a support session is the wrong tool: it is a
-- logged, time-boxed entry into a customer's OWN records, and "what is the
-- owner's phone number" and "what reason did they give for leaving" are not
-- the customer's records. They are Lucent's half of the commercial
-- relationship — the same class of fact as 0041's checkout queue, which
-- already shows the admin a buyer's name, email and phone because a purchase
-- request is addressed TO Lucent. An owner's contact details and a stated
-- cancellation reason are addressed to Lucent in exactly that sense: the owner
-- signs the subscription, receives the invoices, and typed the reason into a
-- dialog whose whole purpose is telling Lucent why.
--
-- So this file WIDENS 0026's aggregates-only rule, deliberately and this far
-- and no further:
--
--   1. public.admin_owner_directory — one row per org owner CONTACT (seated
--      members holding the property 'owner' role, plus open 'owner'
--      invitations still in flight): name, email, phone, and nothing of what
--      the office manages. Admin-gated in the view itself.
--   2. org_billing re-created with cancellation_reason appended — 0041 kept
--      the reason server-side because the OWNER'S billing screen had no use
--      for echoing it back; the admin cancellations tab is the reader it was
--      written for. The owner wrote the value, so the owner arm seeing their
--      own words costs nothing.
--   3. public.admin_revenue_summary() — the month's money in one row:
--      collected, still due, locked in by prepaid annual terms, at risk, and
--      the fleet counts around it. Aggregates only, the 0026 shape, platform
--      admin at aal1 (the 0026/0029 convention: reading sums is not a
--      mutation).
--   4. app.generate_subscription_invoice_core() restated from 0041 §4 with an
--      in-body caller guard — defense in depth demanded by the census, no
--      behaviour change for either legitimate caller (see §4 below).
--
-- Everything else the support-session model protects stays protected: no
-- customer table, no portal record, no tenant, no ledger row is reachable here
-- without the same logged session as before. The widening is three named
-- objects, each WHERE- or guard-gated on app.is_platform_admin(), and each
-- showing only what the commercial relationship itself produced.
--
-- Idempotent throughout: create-or-replace views and function, revoke-before-
-- grant on every object. Ends, like every migration from 0006 on, with
-- select public.assert_security_invariants().

-- ═══════════════════════════════════════════════════════════════════════════
--  1. admin_owner_directory — the person behind each organisation
-- ═══════════════════════════════════════════════════════════════════════════
--
-- One row per owner CONTACT, in two shapes the `kind` column distinguishes:
--
--   'member'  — a seated owner: an active public.users row holding the
--               ('property', 'owner') product role. Name (and the optional
--               Arabic name 0036 added), work email, work phone — the roster
--               columns the office's own colleagues already read, shown to the
--               admin without a support session because the org owner is
--               Lucent's counterparty, not a record the office keeps.
--   'invited' — an owner still in flight: a provisioning-minted 'owner'
--               invitation (0041) that is unaccepted, unrevoked and unexpired.
--               A paying customer who has not clicked their link yet is
--               exactly who the founder needs to call, and the invitation's
--               email/phone are the only contact that exists; name is null
--               because nobody has typed one.
--
-- The whole union is WHERE-gated on app.is_platform_admin() and on NOTHING
-- else — no org arm, no portal arm. security_invoker = false like every view
-- in this schema (the caller holds no grant on users or invitations that
-- would let an invoker view answer), security_barrier so the planner cannot
-- push a leaky function under the gate. A signed-in customer holds the SELECT
-- grant and reads zero rows, the same shape as checkout_requests' admin read.
create or replace view public.admin_owner_directory
with (security_barrier = true, security_invoker = false) as
select d.org_id, d.kind, d.name, d.name_ar, d.email, d.phone
from (
  select u.org_id,
         'member'::text as kind,
         u.name,
         u.name_ar,
         u.email,
         u.phone
    from public.users u
    join public.user_product_roles r
      on r.user_id = u.id
     and r.org_id = u.org_id
     and r.role = 'owner'
   where u.is_active
  union all
  -- role compared AS TEXT, not as the enum literal: 'owner' joined
  -- invitation_role in 0041, and if the founder applies 0041 and 0042 inside
  -- one transaction the literal would trip "unsafe use of new value" at CREATE
  -- VIEW — the same deferral 0041's own SQL-language body used, for the same
  -- reason.
  select i.org_id,
         'invited'::text as kind,
         null::text as name,
         null::text as name_ar,
         i.email,
         i.phone
    from public.invitations i
   where i.role::text = 'owner'
     and i.accepted_at is null
     and i.revoked_at is null
     and i.expires_at > now()
) d
where app.is_platform_admin();

revoke all on public.admin_owner_directory from anon, authenticated;
grant select on public.admin_owner_directory to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  2. org_billing — cancellation_reason joins the view
-- ═══════════════════════════════════════════════════════════════════════════
--
-- 0041 held cancellation_reason back from org_billing because its only reader
-- then was the owner's billing screen, which had no use for echoing the
-- owner's own words at them. The admin cancellations tab is the reader the
-- column was written FOR: why customers leave is the one signal a
-- single-product business steers by. create-or-replace APPENDS the column and
-- preserves the grants; the readers and the WHERE stay byte-identical to
-- 0041's, and the revoke/grant pair is restated anyway per the 0041 precedent
-- so a re-run of this file alone leaves the grants exactly right. The owner
-- arm now sees the reason too — a value they authored, so nothing is leaked.
--
-- THE REASON'S SHAPE IS A CONVENTION, NOT A CONSTRAINT. The workspace cancel
-- dialog stores '<code> — <free text>' or a bare '<code>', with the codes
-- frozen as: price | features | switching | closing | service | other. The
-- admin surface parses with ^(price|features|switching|closing|service|other)( — (.*))?$
-- and treats a non-matching legacy value (0041 accepted free text) as code
-- 'other' carrying the whole string as its text. No CHECK enforces this:
-- request_subscription_cancellation() predates the convention and a
-- constraint would refuse the legacy rows already written.
create or replace view public.org_billing
with (security_barrier = true, security_invoker = false) as
select
  o.id, o.slug, o.custom_domain, o.subscription_status, o.billing_cycle,
  o.billed_units, o.unit_rate_baisa, o.trial_ends_at, o.current_period_start,
  o.current_period_end, o.grace_period_ends_at,
  o.cancel_at_period_end, o.cancellation_requested_at,
  o.cancellation_reason
from public.organizations o
where (o.id = app.current_org_id() and app.has_org_role('owner'))
   or app.is_platform_admin();

revoke all on public.org_billing from anon, authenticated;
grant select on public.org_billing to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  3. admin_revenue_summary() — this month's money, in one row
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Aggregates only, exactly the 0026 admin_metrics_summary shape: platform
-- admin asserted in-body, aal1 suffices (sums and counts, never a row),
-- security definer with search_path pinned. Where 0026's MRR answers "what is
-- the base worth per month", this answers the founder's operational question:
-- "of the money this month should produce, how much has landed, how much is
-- still owed, and how much of the owed could actually walk away?"
--
-- THE METRIC DEFINITIONS — frozen; the admin UI's hint text restates these
-- sentences and must be changed with them:
--
--   collected_month  sum(total_baisa) of subscription_invoices with status
--                    'paid' and paid_at on or after the start of the current
--                    month. Money that landed this month, whatever period it
--                    bought.
--   due_month        sum(total_baisa) of subscription_invoices with status in
--                    ('sent', 'overdue') and due_at before the start of NEXT
--                    month. An overdue invoice from an earlier month still
--                    counts — it is still money expected, and expecting it is
--                    the point.
--   expected_month   collected_month + due_month: everything this month
--                    should end with.
--   locked_in_month  collected_month + the monthly equivalent
--                    (billed_quantity × app.subscription_unit_rate_baisa('annual'))
--                    of every prepaid annual property term: org_products rows
--                    with product 'property', billing_cycle 'annual', status
--                    in ('active', 'past_due', 'read_only') and
--                    current_period_end still ahead, whose org holds a PAID
--                    subscription invoice covering today. Money that cannot
--                    walk away this month because it already arrived or was
--                    already banked for the year.
--   at_risk_month    the open invoice totals of organisations holding no live
--                    paid-covered annual property term — the slice of
--                    due_month only goodwill is holding. Intersected PER
--                    ORGANISATION, not subtracted as buckets: subtracting
--                    locked_in_month from expected_month let one org's
--                    prepaid year hide another org's unpaid invoice. A
--                    subset of due_month by construction, so no clamp.
--   monthly_orgs / annual_orgs, monthly_units / annual_units
--                    the billable property fleet — org_products rows with
--                    product 'property' and status in ('active', 'past_due',
--                    'read_only') whose ORGANISATION is not 'cancelled' —
--                    split by billing_cycle: organisations counted,
--                    billed_quantity summed. The organisation filter is what
--                    retires a cancelled org: cancel_subscription() never
--                    touches org_products, so the product row alone would
--                    stay 'active' forever. No current_period_end guard on
--                    purpose — a past_due or read_only org is still fleet.
--   new_orgs_month   organizations created on or after the start of the month.
--   pending_cancellations
--                    organizations with cancel_at_period_end set whose
--                    subscription_status is not yet 'cancelled' — the 0041
--                    standing intents the sweep has not retired.
--   cancelled_month  organizations now 'cancelled' whose
--                    'subscription_cancelled' audit row landed this month.
--                    ONE SIGNAL, DELIBERATELY: 0027's cancel_subscription()
--                    — the path the 0041 sweep and every self-served
--                    cancellation take — is the only writer of
--                    subscription_status = 'cancelled', and it writes that
--                    audit row in the same transaction, every time.
--                    org_products.cancelled_at is NOT read: 0026/0029's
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

-- ═══════════════════════════════════════════════════════════════════════════
--  4. generate_subscription_invoice_core() — the shared body learns to guard
--     itself
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Defense in depth demanded by the census (invariants.test.ts, "a security-
-- definer helper that takes an organisation id"): 0041 §4 moved the invoice
-- body into this app.-internal core and left the guarding to its doors. Both
-- callers do already guard — public.generate_subscription_invoice() asserts
-- app.is_billing_caller() before delegating (that is the wrapper and every
-- billing cron), and public.owner_generate_renewal_invoice() asserts
-- app.current_org_id() is the org and app.has_org_role('owner') before
-- delegating with that same org id — but a SECURITY DEFINER function that
-- takes an org id and never looks at the session is one forgotten guard in a
-- FUTURE definer away from minting any organisation's invoice. So the core
-- now refuses in-body unless the caller stands in one of exactly the two
-- legitimate doors: the billing caller (wrapper, crons, provisioning), or the
-- org owner invoicing their OWN org (the renewal RPC — a definer call changes
-- neither auth.uid() nor the jwt, so current_org_id() and has_org_role()
-- still answer for the owner's session inside it). Everything below the guard
-- is 0041 §4's body VERBATIM: idempotency, the race-safe trigger-assigned
-- number, the 0038 arithmetic — nothing else moved.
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

-- 0041 §4's grants, restated so a re-run of this file alone leaves them exactly
-- right: no client role calls the core by name, service_role keeps it for
-- server-side jobs, a definer caller reaches it as the owner regardless.
revoke all on function app.generate_subscription_invoice_core(uuid, date)
  from public, anon, authenticated;
grant execute on function app.generate_subscription_invoice_core(uuid, date) to service_role;

-- ── self-check ──────────────────────────────────────────────────────────────
-- Forced RLS on every table, a policy on each, PUBLIC execute revoked from
-- every definer (admin_revenue_summary's revoke above is what the check
-- verifies), no table-wide client write grant, the schema owner still bypasses
-- row security.
select public.assert_security_invariants();
