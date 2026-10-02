-- 0051_spec_pricing_archived_units.sql
--
-- THE PRICE IN THE WEBSITE SPEC, MADE TRUE ON THE INVOICE (founder,
-- 2026-10-02: "Change billing to the spec"). The marketing site now quotes:
--
--   • active units   650 baisa per unit per month
--   • archived units 100 baisa per unit per month — sold or ended, kept for
--                    the record (searchable, exportable)
--   • a minimum bill of 25 OMR a month; yearly is ten months for twelve, so
--                    the yearly minimum is 250 OMR
--   • units counted on the 1st of each month; the count is on the invoice
--   • a mid-term add is invoiced only when it exceeds 20 OMR
--
-- and this migration makes every one of those the arithmetic the platform
-- actually bills by. Live had no real subscriber when it was written (only
-- demo offices), so nobody is re-priced under their feet; the website and the
-- refund policy carry the same figures, and the TS mirrors
-- (apps/app/src/lib/billing/pricing.ts, apps/web/src/lib/checkout/plan.ts,
-- apps/web/src/lib/pricing.ts) move with it — packages/db proves they agree.
--
-- ── what changes ────────────────────────────────────────────────────────────
--   1. app.subscription_floor_baisa      5 / 50 OMR  ->  25 / 250 OMR
--   2. app.subscription_archived_rate_baisa()  new: 100 baisa
--      app.subscription_paid_months(cycle)     new: 1 monthly, 10 annual
--      app.subscription_amount_baisa(active, archived, cycle)  new: the line
--      app.subscription_line_baisa(units, cycle) now delegates (archived 0)
--   3. units.archived_at, and public.archive_unit / public.unarchive_unit —
--      the only way to set it, with the spec's rule: a unit with a live
--      tenancy, an open sale listing, or a charge this month cannot be
--      archived. A contract or an open listing on an archived unit is refused.
--   4. unit_count_snapshots.archived_count; take_unit_snapshot counts active
--      and archived apart
--   5. org_products.archived_quantity; the invoice core bills the latest
--      count's quantities once one exists after the product went live
--   6. an archived unit is history, not stock: building totals, the
--      dashboard's occupancy and the vacant-30-days queue leave it out
--   7. app.midterm_is_billable: 20 OMR only (the 10-unit rule retired)
--
-- Idempotent: add column if not exists, create or replace, drop trigger if
-- exists; grants restated beside each function.

-- ═══════════════════════════════════════════════════════════════════════════
--  1–2. The figures
-- ═══════════════════════════════════════════════════════════════════════════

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

-- Months CHARGED per term: one monthly, ten for a year of twelve (the two free
-- months live here, never in a lower rate — the spec forbids publishing one).
create or replace function app.subscription_paid_months(p_cycle public.billing_cycle)
  returns integer
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case p_cycle when 'annual' then 10 else 1 end
$fn$;

revoke all on function app.subscription_paid_months(public.billing_cycle) from public, anon;
grant execute on function app.subscription_paid_months(public.billing_cycle) to authenticated, service_role;

-- One product line for a full term: (active × 650 + archived × 100) × months
-- paid, never below the cycle's minimum. No units at all is no line, so it is
-- not floored (a trial workspace's 0 must read 0.000).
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

-- The old two-argument line, kept for every caller that prices active units
-- only; signature, volatility and grants exactly 0045's.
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

-- 7. A mid-term add is invoiced only when it exceeds 20 OMR (spec 7.7 #4);
-- the 10-unit rule is retired. Signature and grants exactly 0027's.
create or replace function app.midterm_is_billable(
  p_added_units integer,
  p_prorated_baisa bigint
) returns boolean
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select coalesce(p_prorated_baisa, 0) > 20000
$fn$;

revoke all on function app.midterm_is_billable(integer, bigint) from public, anon;
grant execute on function app.midterm_is_billable(integer, bigint) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  3. Archived units
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.units add column if not exists archived_at timestamptz;
-- Read with the rest of the row; written ONLY by the two definer functions
-- below (no client update grant), so the archive rule cannot be stepped round.
grant select (archived_at) on public.units to authenticated;

create index if not exists units_org_archived_idx
  on public.units (org_id) where archived_at is not null and deleted_at is null;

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

-- A contract or an OPEN listing on an archived unit is refused — restore the
-- unit first. Stands down inside the demo clone (0046), which copies rows as
-- they are.
create or replace function app.refuse_archived_unit() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
  if app.demo_cloning() then
    return new;
  end if;
  -- status compared as TEXT: this one body serves two tables whose status
  -- columns are different types, and plpgsql types both sides of the test.
  if tg_table_name = 'unit_sale_listings'
     and new.status::text not in ('for_sale', 'under_offer') then
    return new;
  end if;
  if exists (select 1 from public.units where id = new.unit_id and archived_at is not null) then
    raise exception 'unit % is archived; restore it first', new.unit_id
      using errcode = 'check_violation', hint = 'archived_unit';
  end if;
  return new;
end
$fn$;

revoke all on function app.refuse_archived_unit() from public, anon, authenticated;

drop trigger if exists contracts_refuse_archived_unit on public.contracts;
create trigger contracts_refuse_archived_unit
  before insert on public.contracts
  for each row execute function app.refuse_archived_unit();

drop trigger if exists unit_sale_listings_refuse_archived_unit on public.unit_sale_listings;
create trigger unit_sale_listings_refuse_archived_unit
  before insert or update of status, unit_id on public.unit_sale_listings
  for each row execute function app.refuse_archived_unit();

-- ═══════════════════════════════════════════════════════════════════════════
--  4. The monthly count: active and archived apart
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.unit_count_snapshots
  add column if not exists archived_count integer not null default 0
    check (archived_count >= 0);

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
--  5. The invoice bills the count
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.org_products
  add column if not exists archived_quantity integer not null default 0
    check (archived_quantity >= 0);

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

-- ═══════════════════════════════════════════════════════════════════════════
--  6. An archived unit is history, not stock
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.sync_building_unit_counts() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_ids uuid[];
  v_id  uuid;
begin
  if app.demo_cloning() then
    return null;
  end if;

  if tg_op = 'INSERT' then
    v_ids := array[new.building_id];
  elsif tg_op = 'DELETE' then
    v_ids := array[old.building_id];
  else
    v_ids := array[old.building_id, new.building_id];
  end if;

  foreach v_id in array v_ids loop
    update public.buildings b
       set total_units  = c.total,
           vacant_units = c.vacant
      from (
        select count(*) filter (where deleted_at is null and archived_at is null) as total,
               count(*) filter (where deleted_at is null and archived_at is null
                                  and status = 'vacant') as vacant
          from public.units
         where building_id = v_id
      ) c
     where b.id = v_id
       and (b.total_units, b.vacant_units) is distinct from (c.total::integer, c.vacant::integer);
  end loop;

  return null;
end
$fn$;

revoke all on function public.sync_building_unit_counts() from public, anon, authenticated;

drop trigger if exists units_sync_building_counts_upd on public.units;
create trigger units_sync_building_counts_upd
  after update on public.units
  for each row
  when (old.status is distinct from new.status
        or old.deleted_at is distinct from new.deleted_at
        or old.archived_at is distinct from new.archived_at
        or old.building_id is distinct from new.building_id)
  execute function public.sync_building_unit_counts();

create or replace function public.refresh_dashboard_metrics(p_org_id uuid default null)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org record;
  v_count integer := 0;

  v_month_start date := date_trunc('month', current_date)::date;
  v_last_month_start date := (date_trunc('month', current_date) - interval '1 month')::date;

  v_collected_month      bigint;
  v_collected_last_month bigint;
  v_collected_prev_year  bigint;
  v_collected_last_month_to_date bigint;
  v_lm_same_day          date;
  v_outstanding          bigint;
  v_occupied             integer;
  v_total                integer;
  v_due_week_count       integer;
  v_due_week_baisa       bigint;

  v_occupied_prev        integer;
  v_outstanding_prev     bigint;

  v_collections_series jsonb;
  v_occupancy_series   jsonb;
  v_income_by_building jsonb;
  v_due_week_series    jsonb;
begin
  for v_org in
    select o.id from public.organizations o
     where p_org_id is null or o.id = p_org_id
  loop
    -- Band 1 · Collected this month, last month, same month last year.
    -- Method-agnostic (do not filter method); soft-deleted reversals excluded.
    select coalesce(sum(amount_baisa), 0) into v_collected_month
      from public.payments
     where org_id = v_org.id and deleted_at is null
       and received_at >= v_month_start
       and received_at <  (v_month_start + interval '1 month');

    select coalesce(sum(amount_baisa), 0) into v_collected_last_month
      from public.payments
     where org_id = v_org.id and deleted_at is null
       and received_at >= (v_month_start - interval '1 month')
       and received_at <  v_month_start;

    select coalesce(sum(amount_baisa), 0) into v_collected_prev_year
      from public.payments
     where org_id = v_org.id and deleted_at is null
       and received_at >= (v_month_start - interval '1 year')
       and received_at <  (v_month_start - interval '1 year' + interval '1 month');

    -- Band 1 · Outstanding now: unpaid remainders on charges that owe.
    select coalesce(sum(amount_baisa - amount_paid_baisa), 0) into v_outstanding
      from public.rent_charges
     where org_id = v_org.id and deleted_at is null
       and status in ('due', 'overdue', 'partially_paid');

    -- Band 1 · Occupancy from live units. 0051: an ARCHIVED unit (sold or
    -- ended, kept for its record) is history, not stock, so it is neither a
    -- property the office manages nor a vacancy.
    select count(*) filter (where status = 'occupied'), count(*)
      into v_occupied, v_total
      from public.units
     where org_id = v_org.id and deleted_at is null and archived_at is null;

    -- Band 1 · Collected LAST MONTH TO THE SAME DAY, a fair like-for-like basis
    -- for the collected-this-month delta (which is itself month-to-date). Capped
    -- at last month's final day so a 31st never spills into this month (§8.1).
    v_lm_same_day := least(
      v_last_month_start + (current_date - v_month_start),
      v_month_start - 1
    );
    select coalesce(sum(amount_baisa), 0) into v_collected_last_month_to_date
      from public.payments
     where org_id = v_org.id and deleted_at is null
       and received_at >= v_last_month_start
       and received_at <  (v_lm_same_day + 1);

    -- Band 1 · Due this week: open cheques + owing rent charges, next 7 days.
    select
      (select count(*) from public.cheques
        where org_id = v_org.id and deleted_at is null
          and status in ('pending', 'deposited')
          and due_date between current_date and current_date + 6)
      + (select count(*) from public.rent_charges
          where org_id = v_org.id and deleted_at is null
            and status in ('due', 'overdue', 'partially_paid')
            and due_date between current_date and current_date + 6),
      (select coalesce(sum(amount_baisa), 0) from public.cheques
        where org_id = v_org.id and deleted_at is null
          and status in ('pending', 'deposited')
          and due_date between current_date and current_date + 6)
      + (select coalesce(sum(amount_baisa - amount_paid_baisa), 0) from public.rent_charges
          where org_id = v_org.id and deleted_at is null
            and status in ('due', 'overdue', 'partially_paid')
            and due_date between current_date and current_date + 6)
      into v_due_week_count, v_due_week_baisa;

    -- Band 3 · Collections, expected vs collected, last 12 months (genuine).
    with months as (
      select (v_month_start - (interval '1 month' * gs))::date as m
        from generate_series(0, 11) gs
    ),
    expected as (
      select date_trunc('month', due_date)::date as m, sum(amount_baisa) as expected
        from public.rent_charges
       where org_id = v_org.id and deleted_at is null and status <> 'waived'
         and due_date >= (v_month_start - interval '11 months')
       group by 1
    ),
    collected as (
      select date_trunc('month', received_at)::date as m, sum(amount_baisa) as collected
        from public.payments
       where org_id = v_org.id and deleted_at is null
         and received_at >= (v_month_start - interval '11 months')
       group by 1
    )
    select coalesce(jsonb_agg(
             jsonb_build_object(
               'month', to_char(months.m, 'YYYY-MM'),
               'expected_baisa', coalesce(expected.expected, 0),
               'collected_baisa', coalesce(collected.collected, 0)
             ) order by months.m
           ), '[]'::jsonb)
      into v_collections_series
      from months
      left join expected  on expected.m  = months.m
      left join collected on collected.m = months.m;

    -- Band 3 · Occupancy trend, last 12 months (APPROXIMATED). No per-month
    -- occupancy snapshot exists, so this counts units that held a contract
    -- overlapping each month against the CURRENT total unit count. Labelled
    -- occupancy_series_approximated so the UI states it honestly.
    with months as (
      select (v_month_start - (interval '1 month' * gs))::date as m
        from generate_series(0, 11) gs
    ),
    occ as (
      select months.m,
             (select count(distinct c.unit_id)
                from public.contracts c
               where c.org_id = v_org.id and c.deleted_at is null
                 and c.start_date <  (months.m + interval '1 month')
                 and c.end_date   >= months.m) as occupied
        from months
    )
    select coalesce(jsonb_agg(
             jsonb_build_object(
               'month', to_char(occ.m, 'YYYY-MM'),
               'occupancy_percent',
                 case when v_total > 0
                      then round(100.0 * least(occ.occupied, v_total) / v_total)
                      else 0 end
             ) order by occ.m
           ), '[]'::jsonb)
      into v_occupancy_series
      from occ;

    -- Band 3 · Income by building, trailing 12 months (genuine). Payments carry
    -- no building_id, so the join walks contract -> unit -> building once.
    select coalesce(jsonb_agg(
             jsonb_build_object(
               'building_id', t.building_id,
               'name_en', b.name_en,
               'name_ar', b.name_ar,
               'collected_baisa', t.collected
             ) order by t.collected desc
           ), '[]'::jsonb)
      into v_income_by_building
      from (
        select u.building_id, sum(p.amount_baisa) as collected
          from public.payments p
          join public.contracts c on c.id = p.contract_id and c.deleted_at is null
          join public.units u     on u.id = c.unit_id     and u.deleted_at is null
         where p.org_id = v_org.id and p.deleted_at is null
           and p.received_at >= (v_month_start - interval '11 months')
         group by u.building_id
      ) t
      join public.buildings b on b.id = t.building_id and b.deleted_at is null;

    -- Band 1 · the "due this week" sparkline, one point per day for 7 days.
    with days as (
      select (current_date + gs)::date as d from generate_series(0, 6) gs
    )
    select coalesce(jsonb_agg(
             jsonb_build_object(
               'date', to_char(days.d, 'YYYY-MM-DD'),
               'baisa',
                 coalesce((select sum(amount_baisa) from public.cheques ch
                            where ch.org_id = v_org.id and ch.deleted_at is null
                              and ch.status in ('pending', 'deposited')
                              and ch.due_date = days.d), 0)
               + coalesce((select sum(amount_baisa - amount_paid_baisa) from public.rent_charges rc
                            where rc.org_id = v_org.id and rc.deleted_at is null
                              and rc.status in ('due', 'overdue', 'partially_paid')
                              and rc.due_date = days.d), 0)
             ) order by days.d
           ), '[]'::jsonb)
      into v_due_week_series
      from days;

    -- The two point-in-time comparisons come from history written on earlier
    -- runs: the row nearest to a month ago. Null when the job has not run that
    -- long yet, which the UI reads as "no comparison available" rather than 0%.
    select occupied_units, outstanding_baisa
      into v_occupied_prev, v_outstanding_prev
      from public.dashboard_metric_daily
     where org_id = v_org.id and metric_date <= current_date - 28
     order by metric_date desc
     limit 1;

    -- Today's point-in-time row, upserted so a second run in the same day just
    -- restates it (idempotent).
    insert into public.dashboard_metric_daily
      (org_id, metric_date, occupied_units, total_units, outstanding_baisa)
    values
      (v_org.id, current_date, v_occupied, v_total, v_outstanding)
    on conflict (org_id, metric_date) do update
      set occupied_units    = excluded.occupied_units,
          total_units       = excluded.total_units,
          outstanding_baisa = excluded.outstanding_baisa;

    -- The summary row, upserted. Running the whole function again lands exactly
    -- these values: idempotent by construction (§14 rule 11).
    insert into public.dashboard_org_metrics (
      org_id,
      collected_this_month_baisa, collected_last_month_baisa, collected_prev_year_month_baisa,
      collected_last_month_to_date_baisa,
      outstanding_baisa, outstanding_prev_baisa,
      occupied_units, total_units, occupied_units_prev,
      due_week_count, due_week_baisa,
      collections_series, occupancy_series, occupancy_series_approximated,
      income_by_building, due_week_series, refreshed_at
    ) values (
      v_org.id,
      v_collected_month, v_collected_last_month, v_collected_prev_year,
      v_collected_last_month_to_date,
      v_outstanding, v_outstanding_prev,
      v_occupied, v_total, v_occupied_prev,
      v_due_week_count, v_due_week_baisa,
      v_collections_series, v_occupancy_series, true,
      v_income_by_building, v_due_week_series, now()
    )
    on conflict (org_id) do update set
      collected_this_month_baisa      = excluded.collected_this_month_baisa,
      collected_last_month_baisa      = excluded.collected_last_month_baisa,
      collected_prev_year_month_baisa = excluded.collected_prev_year_month_baisa,
      collected_last_month_to_date_baisa = excluded.collected_last_month_to_date_baisa,
      outstanding_baisa               = excluded.outstanding_baisa,
      outstanding_prev_baisa          = excluded.outstanding_prev_baisa,
      occupied_units                  = excluded.occupied_units,
      total_units                     = excluded.total_units,
      occupied_units_prev             = excluded.occupied_units_prev,
      due_week_count                  = excluded.due_week_count,
      due_week_baisa                  = excluded.due_week_baisa,
      collections_series              = excluded.collections_series,
      occupancy_series                = excluded.occupancy_series,
      occupancy_series_approximated   = excluded.occupancy_series_approximated,
      income_by_building              = excluded.income_by_building,
      due_week_series                 = excluded.due_week_series,
      refreshed_at                    = excluded.refreshed_at;

    v_count := v_count + 1;
  end loop;

  return v_count;
end
$fn$;

revoke all on function public.refresh_dashboard_metrics(uuid) from public, anon, authenticated;
grant execute on function public.refresh_dashboard_metrics(uuid) to service_role;

create or replace function public.dashboard_queue_counts()
returns table (
  bounced_cheques    integer,
  overdue_rent       integer,
  ready_to_deposit   integer,
  contracts_expiring integer,
  maintenance_open   integer,
  units_vacant       integer
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org uuid := app.current_org_id();
begin
  if v_org is null or not app.has_product_role('property', 'staff') then
    raise exception 'not permitted to read the dashboard queue for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  return query
  select
    (select count(*)::integer from public.cheques
      where org_id = v_org and deleted_at is null and status = 'bounced'),
    (select count(*)::integer from public.rent_charges
      where org_id = v_org and deleted_at is null and status = 'overdue'),
    (select count(*)::integer from public.cheques
      where org_id = v_org and deleted_at is null
        and status = 'pending' and due_date <= current_date),
    (select count(*)::integer from public.contracts
      where org_id = v_org and deleted_at is null
        and (status = 'expiring'
             or (status = 'active'
                 and end_date >= current_date
                 and end_date <= current_date + 30))),
    (select count(*)::integer from public.maintenance_requests
      where org_id = v_org and deleted_at is null
        and status in ('open', 'assigned', 'in_progress')),
    (select count(*)::integer from public.units
      where org_id = v_org and deleted_at is null and archived_at is null
        and status = 'vacant' and vacant_since <= current_date - 30);
end
$fn$;

revoke all on function public.dashboard_queue_counts() from public, anon;
grant execute on function public.dashboard_queue_counts() to authenticated, service_role;

select public.assert_security_invariants();
