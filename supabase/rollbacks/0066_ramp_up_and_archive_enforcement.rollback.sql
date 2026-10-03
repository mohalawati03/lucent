-- ROLLBACK for 0066_ramp_up_and_archive_enforcement.sql
--
-- Run BY HAND, only if 0066 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- RESTORED VERBATIM: the archive blocker, its message and archive_unit (0064);
-- take_unit_snapshot (0056); product_mrr_baisa and the invoice core (0065);
-- record_unit_restored, subscription_outlook and generate_billing_notices()
-- (0064 — the no-argument signature); the owner-portal readers (0057, on the
-- database's own date again).
--
-- DROPPED (0066 created them): the archive trigger and its event trigger,
-- archive_units, revoke_tenant_portal, record_sign_in, the earning/ramp
-- helpers, run_ramp_credits, admin_grant_ramp_up, admin_ramp_ups,
-- admin_account_flags, admin_review_account_flag, unit_archive_blocker_count,
-- app.muscat_today, and the ramp-up constraint.
--
-- LEFT IN PLACE, on purpose (history, and nothing older reads them): the
-- tables unit_archive_events, sign_in_events and account_flag_reviews; the
-- ramp-up and earning columns; the invoice lines' ramp columns; and the wider
-- subscription_adjustments kind check (ramp_credit rows may exist).
--
-- BEFORE RUNNING: deploy the app and website without the 0066 surfaces (the
-- ramp-up dialog, review flags, archive codes, the sign-in call) in the same
-- release.

drop trigger if exists units_guard_archive on public.units;
drop function if exists app.guard_unit_archive();
drop trigger if exists units_record_archive_event on public.units;
drop function if exists app.record_unit_archive_event();
drop function if exists public.archive_units(uuid[], text);
drop function if exists public.revoke_tenant_portal(uuid);
drop function if exists public.record_sign_in();
drop function if exists public.run_ramp_credits(timestamptz);
drop function if exists public.admin_grant_ramp_up(uuid, integer, text, date);
drop function if exists public.admin_ramp_ups();
drop function if exists public.admin_account_flags();
drop function if exists public.admin_review_account_flag(uuid, text, numeric);
drop function if exists public.generate_billing_notices(timestamptz);

-- from 0064_pricing_950_brackets.sql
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

-- from 0064_pricing_950_brackets.sql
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

-- from 0064_pricing_950_brackets.sql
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

drop function if exists app.unit_archive_blocker_count(uuid, text);

-- from 0056_rental_completeness.sql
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

  insert into public.unit_count_snapshots (org_id, counted_at, unit_count, archived_count, note)
  select o.id, p_now, coalesce(u.active, 0), coalesce(u.archived, 0), 'monthly'
    from public.organizations o
    left join (
      select org_id,
             count(*) filter (where archived_at is null)::integer     as active,
             count(*) filter (where archived_at is not null)::integer as archived
        from public.units
       where deleted_at is null
         -- 0056: a billboard, a parking space or an antenna is income, not a
         -- unit (the pricing page's own definition of one)
         and not app.is_income_source(type)
       group by org_id
    ) u on u.org_id = o.id
   where not exists (
     select 1
       from public.unit_count_snapshots s
      where s.org_id = o.id
        and date_trunc('month', s.counted_at at time zone 'Asia/Muscat')
          = date_trunc('month', p_now at time zone 'Asia/Muscat')
   );

  get diagnostics v_inserted = row_count;
  return v_inserted;
end
$fn$;

revoke all on function public.take_unit_snapshot(timestamptz) from public, anon;
grant execute on function public.take_unit_snapshot(timestamptz) to authenticated, service_role;

-- from 0065_demo_shows_list_price.sql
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

-- from 0065_demo_shows_list_price.sql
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

-- from 0064_pricing_950_brackets.sql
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

-- from 0064_pricing_950_brackets.sql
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

-- from 0064_pricing_950_brackets.sql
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

drop function if exists app.ramp_applies(public.org_products, date);
drop function if exists app.ramp_full_price_from(public.org_products);
drop function if exists app.unit_is_earning(uuid);
alter table public.org_products drop constraint if exists org_products_ramp_up_complete;

-- from 0057_unit_ownership.sql
create or replace function app.owned_unit_ids() returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select uo.unit_id
    from public.unit_owners uo
   where uo.owner_id in (select app.owner_ids_for_current_user())
     and uo.started_at <= current_date
     and (uo.ended_at is null or uo.ended_at > current_date)
$fn$;

revoke all on function app.owned_unit_ids() from public, anon;
grant execute on function app.owned_unit_ids() to authenticated, service_role;

-- from 0057_unit_ownership.sql
create or replace function app.owner_visible_unit_ids() returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select u.id
    from public.units u
   where u.building_id in (select app.owned_building_ids())
     and not exists (
       select 1 from public.unit_owners x
        where x.unit_id = u.id
          and x.started_at <= current_date
          and (x.ended_at is null or x.ended_at > current_date)
     )
  union
  select app.owned_unit_ids()
$fn$;

revoke all on function app.owner_visible_unit_ids() from public, anon;
grant execute on function app.owner_visible_unit_ids() to authenticated, service_role;

-- from 0057_unit_ownership.sql
create or replace view public.owner_portal_buildings
with (security_barrier = true, security_invoker = false) as
select
  bo.org_id,
  bo.owner_id,
  b.id                            as building_id,
  b.name_en                       as building_name_en,
  b.name_ar                       as building_name_ar,
  b.address_en,
  b.address_ar,
  b.area,
  b.governorate,
  b.latitude,
  b.longitude,
  b.total_units,
  b.vacant_units,
  b.total_units - b.vacant_units  as occupied_units,
  bo.share_percent,
  bo.is_primary,
  bo.started_at                   as share_started_at,
  o.management_fee_percent,
  null::integer                   as units_held
from public.building_owners bo
join public.buildings b on b.id = bo.building_id and b.deleted_at is null
join public.owners    o on o.id = bo.owner_id    and o.deleted_at is null
where bo.ended_at is null
  and bo.started_at <= current_date
  and app.can_read_owner_scope(bo.org_id, bo.owner_id)
union all
-- Units held in an owner's own name, grouped by their building. The counts are
-- the owner's units, not the building's.
select
  h.org_id,
  h.owner_id,
  b.id,
  b.name_en,
  b.name_ar,
  b.address_en,
  b.address_ar,
  b.area,
  b.governorate,
  b.latitude,
  b.longitude,
  h.held,
  h.vacant,
  h.held - h.vacant,
  h.share_percent,
  false,
  h.started_at,
  o.management_fee_percent,
  h.held
from (
  select uo.org_id, uo.owner_id, u.building_id,
         count(*)::integer                                    as held,
         count(*) filter (where u.status = 'vacant')::integer as vacant,
         max(uo.share_percent)::numeric(6, 3)                 as share_percent,
         min(uo.started_at)                                   as started_at
    from public.unit_owners uo
    join public.units u on u.id = uo.unit_id and u.deleted_at is null
   where uo.started_at <= current_date
     and (uo.ended_at is null or uo.ended_at > current_date)
   group by uo.org_id, uo.owner_id, u.building_id
) h
join public.buildings b on b.id = h.building_id and b.deleted_at is null
join public.owners    o on o.id = h.owner_id    and o.deleted_at is null
where app.can_read_owner_scope(h.org_id, h.owner_id)
  -- an owner who also holds the whole building is shown once, as its owner
  and not exists (
    select 1 from public.building_owners bo2
     where bo2.building_id = h.building_id
       and bo2.owner_id = h.owner_id
       and bo2.ended_at is null
       and bo2.started_at <= current_date
  );

-- from 0057_unit_ownership.sql
create or replace view public.owner_portal_units
with (security_barrier = true, security_invoker = false) as
select
  own.org_id,
  own.owner_id,
  b.id                as building_id,
  b.name_en           as building_name_en,
  b.name_ar           as building_name_ar,
  u.id                as unit_id,
  u.unit_number,
  u.floor,
  u.type,
  u.bedrooms,
  u.area_sqm,
  u.status,
  u.vacant_since,
  own.share_percent,
  c.id                as contract_id,
  c.start_date        as contract_start_date,
  c.end_date          as contract_end_date,
  c.rent_baisa,
  c.payment_frequency,
  t.name_en           as tenant_name_en,
  t.name_ar           as tenant_name_ar
from public.units u
join public.buildings b on b.id = u.building_id and b.deleted_at is null
cross join lateral (
  select uo.org_id, uo.owner_id, uo.share_percent
    from public.unit_owners uo
   where uo.unit_id = u.id
     and uo.started_at <= current_date
     and (uo.ended_at is null or uo.ended_at > current_date)
  union all
  select bo.org_id, bo.owner_id, bo.share_percent
    from public.building_owners bo
   where bo.building_id = b.id
     and bo.started_at <= current_date
     and bo.ended_at is null
     and not exists (
       select 1 from public.unit_owners x
        where x.unit_id = u.id
          and x.started_at <= current_date
          and (x.ended_at is null or x.ended_at > current_date)
     )
) own
left join lateral (
  select cc.*
    from public.contracts cc
   where cc.unit_id = u.id
     and cc.deleted_at is null
     and cc.status in ('active', 'expiring')
   order by cc.start_date desc
   limit 1
) c on true
left join public.tenants t on t.id = c.tenant_id and t.deleted_at is null
where u.deleted_at is null
  and app.can_read_owner_scope(own.org_id, own.owner_id);

drop function if exists app.muscat_today();

select public.assert_security_invariants();
