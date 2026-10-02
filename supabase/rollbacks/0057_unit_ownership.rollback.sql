-- ROLLBACK for 0057_unit_ownership.sql
--
-- Run BY HAND, only if 0057 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- RESTORED VERBATIM: the six owner_portal_* views (0007; owner_portal_units
-- from 0031), the buildings/units owner-portal policies and
-- app.document_visible_to_owner (0006), public.complete_unit_sale (0044).
-- The views are dropped and recreated rather than replaced: 0057 appended a
-- column to two of them, and a view cannot lose a column in place.
--
-- DROPPED: public.unit_owners and its trigger function, app.hand_unit_to,
-- public.set_unit_owner, app.owned_unit_ids, app.owner_visible_unit_ids,
-- app.owner_visible_building_ids.
--
-- WHAT IS LOST: every holding recorded apart from a building — including the
-- buyers of units sold since 0057 — and with it the money those units have
-- earned since: it returns to the building owners' statements. Export the
-- table first if anyone may need it (select * from public.unit_owners).
--
-- BEFORE RUNNING: deploy app code from before 0057 (it reads unit_owners,
-- units_held and unit_type).

begin;

drop view if exists public.owner_portal_monthly;
drop view if exists public.owner_portal_expenses;
drop view if exists public.owner_portal_rent_charges;
drop view if exists public.owner_portal_income;
drop view if exists public.owner_portal_units;
drop view if exists public.owner_portal_buildings;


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
  o.management_fee_percent
from public.building_owners bo
join public.buildings b on b.id = bo.building_id and b.deleted_at is null
join public.owners    o on o.id = bo.owner_id    and o.deleted_at is null
where bo.ended_at is null
  and bo.started_at <= current_date
  and app.can_read_owner_scope(bo.org_id, bo.owner_id);

create or replace view public.owner_portal_units
with (security_barrier = true, security_invoker = false) as
select
  bo.org_id,
  bo.owner_id,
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
  bo.share_percent,
  c.id                as contract_id,
  c.start_date        as contract_start_date,
  c.end_date          as contract_end_date,
  c.rent_baisa,
  c.payment_frequency,
  t.name_en           as tenant_name_en,
  t.name_ar           as tenant_name_ar
from public.building_owners bo
join public.buildings b on b.id = bo.building_id and b.deleted_at is null
join public.units     u on u.building_id = b.id  and u.deleted_at is null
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
where bo.ended_at is null
  and bo.started_at <= current_date
  and app.can_read_owner_scope(bo.org_id, bo.owner_id);

create or replace view public.owner_portal_income
with (security_barrier = true, security_invoker = false) as
select
  bo.org_id,
  bo.owner_id,
  b.id           as building_id,
  b.name_en      as building_name_en,
  b.name_ar      as building_name_ar,
  u.id           as unit_id,
  u.unit_number,
  p.id           as payment_id,
  p.received_at,
  p.method,
  p.receipt_number,
  bo.share_percent,
  round(p.amount_baisa * bo.share_percent / 100)::bigint as share_amount_baisa
from public.payments p
join public.contracts  c on c.id = p.contract_id  and c.deleted_at is null
join public.units      u on u.id = c.unit_id      and u.deleted_at is null
join public.buildings  b on b.id = u.building_id  and b.deleted_at is null
join public.building_owners bo
  on bo.building_id = b.id
 and bo.started_at <= p.received_at::date
 and (bo.ended_at is null or bo.ended_at > p.received_at::date)
where p.deleted_at is null
  and app.can_read_owner_scope(bo.org_id, bo.owner_id);

create or replace view public.owner_portal_rent_charges
with (security_barrier = true, security_invoker = false) as
select
  bo.org_id,
  bo.owner_id,
  b.id      as building_id,
  b.name_en as building_name_en,
  b.name_ar as building_name_ar,
  u.id      as unit_id,
  u.unit_number,
  rc.id     as rent_charge_id,
  rc.due_date,
  rc.period_start,
  rc.period_end,
  rc.status,
  bo.share_percent,
  round(rc.amount_baisa * bo.share_percent / 100)::bigint      as share_amount_baisa,
  round(rc.amount_paid_baisa * bo.share_percent / 100)::bigint as share_paid_baisa,
  round((rc.amount_baisa - rc.amount_paid_baisa) * bo.share_percent / 100)::bigint
                                                               as share_outstanding_baisa
from public.rent_charges rc
join public.contracts c on c.id = rc.contract_id and c.deleted_at is null
join public.units     u on u.id = c.unit_id      and u.deleted_at is null
join public.buildings b on b.id = u.building_id  and b.deleted_at is null
join public.building_owners bo
  on bo.building_id = b.id
 and bo.started_at <= rc.due_date
 and (bo.ended_at is null or bo.ended_at > rc.due_date)
where rc.deleted_at is null
  and rc.status <> 'waived'
  and app.can_read_owner_scope(bo.org_id, bo.owner_id);

create or replace view public.owner_portal_expenses
with (security_barrier = true, security_invoker = false) as
select
  bo.org_id,
  bo.owner_id,
  b.id      as building_id,
  b.name_en as building_name_en,
  b.name_ar as building_name_ar,
  u.id      as unit_id,
  u.unit_number,
  e.id      as expense_id,
  e.category,
  e.expense_date,
  e.vendor,
  e.invoice_number,
  e.billable_to_owner,
  bo.share_percent,
  round(e.amount_baisa * bo.share_percent / 100)::bigint as share_amount_baisa
from public.expenses e
join public.buildings b on b.id = e.building_id and b.deleted_at is null
left join public.units u on u.id = e.unit_id and u.deleted_at is null
join public.building_owners bo
  on bo.building_id = b.id
 and bo.started_at <= e.expense_date
 and (bo.ended_at is null or bo.ended_at > e.expense_date)
where e.deleted_at is null
  and app.can_read_owner_scope(bo.org_id, bo.owner_id);

create or replace view public.owner_portal_monthly
with (security_barrier = true, security_invoker = false) as
select
  x.org_id,
  x.owner_id,
  x.building_id,
  x.month,
  sum(x.collected_share_baisa)::bigint   as collected_share_baisa,
  sum(x.expected_share_baisa)::bigint    as expected_share_baisa,
  sum(x.outstanding_share_baisa)::bigint as outstanding_share_baisa,
  sum(x.expenses_share_baisa)::bigint    as expenses_share_baisa
from (
  select org_id, owner_id, building_id,
         date_trunc('month', received_at)::date as month,
         share_amount_baisa as collected_share_baisa,
         0::bigint          as expected_share_baisa,
         0::bigint          as outstanding_share_baisa,
         0::bigint          as expenses_share_baisa
    from public.owner_portal_income
  union all
  select org_id, owner_id, building_id,
         date_trunc('month', due_date)::date,
         0::bigint,
         share_amount_baisa,
         share_outstanding_baisa,
         0::bigint
    from public.owner_portal_rent_charges
  union all
  select org_id, owner_id, building_id,
         date_trunc('month', expense_date)::date,
         0::bigint,
         0::bigint,
         0::bigint,
         share_amount_baisa
    from public.owner_portal_expenses
) x
group by x.org_id, x.owner_id, x.building_id, x.month;

do $do$
declare
  v_view  text;
  v_views text[] := array[
    'owner_portal_buildings', 'owner_portal_units', 'owner_portal_income',
    'owner_portal_rent_charges', 'owner_portal_expenses', 'owner_portal_monthly'
  ];
begin
  foreach v_view in array v_views loop
    execute format('revoke all on public.%I from anon, authenticated', v_view);
    execute format('grant select on public.%I to authenticated, service_role', v_view);
  end loop;
end
$do$;

drop policy if exists buildings_owner_portal_select on public.buildings;
create policy buildings_owner_portal_select on public.buildings
  for select to authenticated
  using (id in (select app.owned_building_ids()) and deleted_at is null);

drop policy if exists units_owner_portal_select on public.units;
create policy units_owner_portal_select on public.units
  for select to authenticated
  using (building_id in (select app.owned_building_ids()) and deleted_at is null);

create or replace function app.document_visible_to_owner(
  p_entity_type public.document_entity_type,
  p_entity_id   uuid
) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select case p_entity_type
    when 'owner'    then p_entity_id in (select app.owner_ids_for_current_user())
    when 'building' then p_entity_id in (select app.owned_building_ids())
    when 'unit'     then exists (
                           select 1 from public.units u
                            where u.id = p_entity_id
                              and u.deleted_at is null
                              and u.building_id in (select app.owned_building_ids())
                         )
    when 'expense'  then exists (
                           select 1 from public.expenses e
                            where e.id = p_entity_id
                              and e.deleted_at is null
                              and e.building_id in (select app.owned_building_ids())
                         )
    when 'contract' then exists (
                           select 1
                             from public.contracts c
                             join public.units u on u.id = c.unit_id and u.deleted_at is null
                            where c.id = p_entity_id
                              and c.deleted_at is null
                              and u.building_id in (select app.owned_building_ids())
                         )
    when 'maintenance' then exists (
                           select 1
                             from public.maintenance_requests m
                             join public.units u on u.id = m.unit_id and u.deleted_at is null
                            where m.id = p_entity_id
                              and m.deleted_at is null
                              and u.building_id in (select app.owned_building_ids())
                         )
    else false
  end
$fn$;

create or replace function public.complete_unit_sale(
  p_listing_id      uuid,
  p_sold_price_baisa bigint,
  p_buyer_owner_id  uuid
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org  uuid := app.current_org_id();
  v_unit uuid;
begin
  if p_sold_price_baisa is null or p_sold_price_baisa < 0 then
    raise exception 'a sold price must be a non-negative number of baisa'
      using errcode = 'check_violation';
  end if;

  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to complete a sale for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  select unit_id into v_unit
    from public.unit_sale_listings
   where id = p_listing_id
     and org_id = v_org
     and deleted_at is null
     -- completing is a one-way move out of an OPEN listing: a withdrawn or
     -- already-sold listing must not be (re-)completed, which would overwrite
     -- the recorded sold price on both the listing and the unit.
     and status in ('for_sale', 'under_offer')
   for update;
  if not found then
    raise exception 'sale listing % is not open to complete', p_listing_id
      using errcode = 'check_violation';
  end if;

  -- A named buyer must be one of the caller's own owners.
  if p_buyer_owner_id is not null then
    perform 1 from public.owners
     where id = p_buyer_owner_id and org_id = v_org and deleted_at is null;
    if not found then
      raise exception 'owner % is not available to this caller', p_buyer_owner_id
        using errcode = 'check_violation';
    end if;
  end if;

  update public.unit_sale_listings
     set status = 'sold',
         sold_price_baisa = p_sold_price_baisa,
         sold_at = now(),
         buyer_owner_id = p_buyer_owner_id,
         updated_at = now()
   where id = p_listing_id and org_id = v_org;

  -- Flag the unit, no cascade: unit_status is untouched on purpose.
  update public.units
     set sold_at = now(),
         sold_price_baisa = p_sold_price_baisa,
         sale_listing_id = p_listing_id
   where id = v_unit and org_id = v_org;
end
$fn$;

revoke all on function public.complete_unit_sale(uuid, bigint, uuid) from public;
grant execute on function public.complete_unit_sale(uuid, bigint, uuid)
  to authenticated, service_role;

drop function if exists public.set_unit_owner(uuid, uuid, date);
drop function if exists app.hand_unit_to(uuid, uuid, date, uuid);
drop function if exists app.owner_visible_building_ids();
drop function if exists app.owner_visible_unit_ids();
drop function if exists app.owned_unit_ids();
drop table if exists public.unit_owners;
drop function if exists public.check_unit_owner_shares();

select public.assert_security_invariants();

commit;
