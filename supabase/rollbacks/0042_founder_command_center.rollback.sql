-- ROLLBACK for 0042_founder_command_center.sql
--
-- Run BY HAND, only if 0042 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- What this file does, object by object:
--
-- DROPPED OUTRIGHT (0042 created them; nothing older to restore):
--   public.admin_owner_directory
--   public.admin_revenue_summary()
--
-- RESTORED TO ITS PRE-0042 DEFINITION (pasted verbatim from 0041):
--   public.org_billing — DROPPED and re-created rather than create-or-replace,
--     because a replace cannot remove the cancellation_reason column 0042
--     appended; a view holds no data, so the drop loses nothing, and the
--     grants are restated right after.
--   app.generate_subscription_invoice_core() — re-created from 0041 §4's text,
--     which is 0042 §4's body minus the in-body caller guard 0042 added. The
--     guard was defense in depth (both callers guard before delegating), so
--     removing it restores 0041's behaviour exactly.
--
-- LEFT IN PLACE, DELIBERATELY:
--   organizations.cancellation_reason and the '<code> — <free text>'
--     convention written into it — the column is 0041's, not 0042's, and the
--     values are customer data. With the view back to 0041's shape the reason
--     simply stops being readable from the admin surface, which is the
--     pre-0042 state exactly.

-- ── the objects 0042 created ────────────────────────────────────────────────

drop view if exists public.admin_owner_directory;
drop function if exists public.admin_revenue_summary();

-- ── org_billing: 0041's definition ──────────────────────────────────────────

drop view if exists public.org_billing;

create view public.org_billing
with (security_barrier = true, security_invoker = false) as
select
  o.id, o.slug, o.custom_domain, o.subscription_status, o.billing_cycle,
  o.billed_units, o.unit_rate_baisa, o.trial_ends_at, o.current_period_start,
  o.current_period_end, o.grace_period_ends_at,
  o.cancel_at_period_end, o.cancellation_requested_at
from public.organizations o
where (o.id = app.current_org_id() and app.has_org_role('owner'))
   or app.is_platform_admin();

revoke all on public.org_billing from anon, authenticated;
grant select on public.org_billing to authenticated, service_role;

-- ── generate_subscription_invoice_core: 0041 §4's definition, verbatim ──────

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

revoke all on function app.generate_subscription_invoice_core(uuid, date)
  from public, anon, authenticated;
grant execute on function app.generate_subscription_invoice_core(uuid, date) to service_role;

-- ── self-check ──────────────────────────────────────────────────────────────
select public.assert_security_invariants();
