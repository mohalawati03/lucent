-- 0065_demo_shows_list_price.sql
--
-- THE DEMO NEVER SHOWS THE PRIVATE LADDER. 0064 priced every subscription by
-- the bracket of its count, and the demo office — a public showroom anyone can
-- open as its Owner — holds 142 units, so its Subscription tab read "0.850 a
-- unit". The update is explicit: the brackets are never published, and 0.850
-- in writing anywhere public is every 60-unit office's opening line. A demo
-- office (organizations.is_demo: the template and every visitor's copy) is
-- now priced at the LIST rate whatever its count — on the meter, on any
-- invoice a sandbox raises, and in the bracket column such an invoice stores.
-- Real offices are untouched: their rate is still the bracket of their count,
-- or their agreed rate.
--
-- Idempotent: create or replace throughout; grants restated.

-- The ladder rate a subscription's count falls on: the private bracket, or —
-- for a demo office — the list rate, so no surface can read the ladder off it.
create or replace function app.product_ladder_rate_baisa(
  p_op     public.org_products,
  p_active integer
) returns bigint
language sql
stable
set search_path = public, pg_temp
as $fn$
  select case
           when exists (
             select 1 from public.organizations o
              where o.id = (p_op).org_id and o.is_demo
           )
             then app.subscription_unit_rate_baisa('monthly')
           else app.subscription_bracket_rate_baisa(p_active)
         end
$fn$;

revoke all on function app.product_ladder_rate_baisa(public.org_products, integer) from public, anon, authenticated;
grant execute on function app.product_ladder_rate_baisa(public.org_products, integer) to service_role;

-- 0064's rate, its month and its MRR, now reading the ladder above (and so
-- STABLE, not immutable: the demo flag is a table read).
create or replace function app.product_rate_baisa(
  p_op     public.org_products,
  p_active integer,
  p_on     date
) returns bigint
language sql
stable
set search_path = public, pg_temp
as $fn$
  select case
           when app.custom_rate_applies((p_op).custom_rate_baisa, (p_op).custom_rate_until, p_on)
             then (p_op).custom_rate_baisa
           else app.product_ladder_rate_baisa(p_op, p_active)
         end
$fn$;

revoke all on function app.product_rate_baisa(public.org_products, integer, date) from public, anon, authenticated;
grant execute on function app.product_rate_baisa(public.org_products, integer, date) to service_role;

create or replace function app.product_month_baisa(
  p_op     public.org_products,
  p_active integer,
  p_on     date
) returns bigint
language sql
stable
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

create or replace function app.product_mrr_baisa(
  p_op public.org_products,
  p_on date
) returns bigint
language sql
stable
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

-- 0064's invoice core, verbatim but for one column: the bracket a line stores
-- is the ladder rate above, so a demo office's invoice never carries the ladder.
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
               app.product_ladder_rate_baisa(op, op.billed_quantity) as bracket,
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

select public.assert_security_invariants();
