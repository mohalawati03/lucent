-- 0057_unit_ownership.sql
--
-- A UNIT CAN CHANGE HANDS WITHOUT ITS BUILDING (the website's /rental page:
-- "A tenanted unit can be listed as an investment, showing its yield. When it
-- sells, the tenancy moves to the new owner with the cheque schedule intact.")
--
-- Until now ownership lived only on the building (building_owners, shares that
-- sum to 100, dated so a past statement uses the shares then in force), and
-- completing a sale (0044) flagged the unit sold and nothing else — the sold
-- flat's rent kept flowing to the building's owners for ever. This file adds
-- the unit-level layer:
--
--   public.unit_owners — who holds ONE unit, apart from its building, dated the
--   same way (started_at / ended_at), shares summing to 100. For any day D, a
--   unit's money (rent collected, rent expected, its own expenses) belongs to
--   the unit's holders in force on D when there are any, and to the building's
--   owners on D otherwise. Building-level expenses stay with the building.
--
--   public.complete_unit_sale() now hands a sold unit to its buyer: the
--   current holders' rows end on the sale date and the buyer holds 100% from
--   it. The contract and its cheques are not touched — the tenancy carries on,
--   its schedule intact, and every payment from that day reaches the buyer's
--   statement instead of the seller's.
--
-- WHAT CHANGES FOR A LANDLORD
--   • The share-adjusted views (0007) join ownership through the rule above,
--     so the buyer's statement and portal show the unit's income from the sale
--     date, and the seller's stop on the same day. No view exposes anything it
--     did not before; owner_portal_buildings gains units_held (how many units
--     an owner holds in a building they do not own whole) and
--     owner_portal_income gains unit_type (so a statement can say "Rooftop
--     billboard" rather than a bare unit number).
--   • The portal's base-table reach follows the same rule: a landlord sees the
--     units they hold now — the units of their buildings that have not been
--     sold away, and any unit held in their own name — and the documents,
--     contracts and maintenance hanging off those units.
--
-- unit_owners is written by managers (exactly like building_owners, §9) and
-- by the sale RPC. It is not audited, for building_owners' reason, recorded
-- beside it in catalogue-invariants.test.ts: the compensating control is the
-- deferred sum-to-100 constraint trigger below.
--
-- Idempotent throughout.

-- ═══════════════════════════════════════════════════════════════════════════
--  1. unit_owners
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.unit_owners (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  unit_id         uuid not null references public.units(id) on delete cascade,
  owner_id        uuid not null references public.owners(id) on delete cascade,
  share_percent   numeric(6, 3) not null default 100
                    check (share_percent > 0 and share_percent <= 100),
  started_at      date not null default current_date,
  ended_at        date,
  -- the sale this holding came from, when it came from one (set by the RPC)
  sale_listing_id uuid references public.unit_sale_listings(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (ended_at is null or ended_at > started_at)
);

create index if not exists unit_owners_unit_idx  on public.unit_owners (unit_id);
create index if not exists unit_owners_owner_idx on public.unit_owners (owner_id);
create index if not exists unit_owners_org_idx   on public.unit_owners (org_id);

-- The same rule building_owners keeps (0004): a unit's active shares sum to
-- 100, checked at commit so a two-buyer split can be entered row by row.
create or replace function public.check_unit_owner_shares() returns trigger
language plpgsql
as $fn$
declare
  v_ids   uuid[];
  v_id    uuid;
  v_count integer;
  v_total numeric;
begin
  if tg_op = 'INSERT' then
    v_ids := array[new.unit_id];
  elsif tg_op = 'DELETE' then
    v_ids := array[old.unit_id];
  else
    v_ids := array[old.unit_id, new.unit_id];
  end if;

  foreach v_id in array v_ids loop
    select count(*), coalesce(sum(share_percent), 0)
      into v_count, v_total
      from public.unit_owners
     where unit_id = v_id
       and ended_at is null;

    if v_count > 0 and v_total <> 100 then
      raise exception
        'active ownership shares for unit % must sum to 100, found %',
        v_id, v_total
        using errcode = 'check_violation';
    end if;
  end loop;

  return null;
end
$fn$;

revoke all on function public.check_unit_owner_shares() from public, anon, authenticated;

drop trigger if exists unit_owners_shares_sum_100 on public.unit_owners;
create constraint trigger unit_owners_shares_sum_100
  after insert or update or delete on public.unit_owners
  deferrable initially deferred
  for each row execute function public.check_unit_owner_shares();

alter table public.unit_owners enable row level security;
alter table public.unit_owners force row level security;

drop policy if exists unit_owners_staff_select on public.unit_owners;
create policy unit_owners_staff_select on public.unit_owners
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_product_role('property', 'staff'));

-- A landlord sees their own holdings, not a co-holder's (building_owners' rule).
drop policy if exists unit_owners_portal_select on public.unit_owners;
create policy unit_owners_portal_select on public.unit_owners
  for select to authenticated
  using (owner_id in (select app.owner_ids_for_current_user()));

drop policy if exists unit_owners_platform_select on public.unit_owners;
create policy unit_owners_platform_select on public.unit_owners
  for select to authenticated
  using (app.has_support_session(org_id));

drop policy if exists unit_owners_manager_insert on public.unit_owners;
create policy unit_owners_manager_insert on public.unit_owners
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and app.parent_in_current_org('unit', unit_id)
    and app.parent_in_current_org('owner', owner_id)
  );

drop policy if exists unit_owners_manager_update on public.unit_owners;
create policy unit_owners_manager_update on public.unit_owners
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and app.parent_in_current_org('unit', unit_id)
    and app.parent_in_current_org('owner', owner_id)
  );

-- A mistyped holding has no history worth keeping (building_owners' rule); a
-- holding that genuinely ended is closed with ended_at.
drop policy if exists unit_owners_manager_delete on public.unit_owners;
create policy unit_owners_manager_delete on public.unit_owners
  for delete to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'));

-- sale_listing_id is the sale RPC's to set: it is on no client write list.
-- There is no notes column on purpose: a landlord reads their own holding row,
-- and an office note on it would be the office talking to itself in the
-- landlord's portal (the rule 0006 keeps for every notes column).
revoke all on public.unit_owners from anon, authenticated;
grant select (
  id, org_id, unit_id, owner_id, share_percent, started_at, ended_at,
  sale_listing_id, created_at, updated_at
) on public.unit_owners to authenticated;
grant insert (
  id, org_id, unit_id, owner_id, share_percent, started_at, ended_at,
  created_at, updated_at
) on public.unit_owners to authenticated;
grant update (
  unit_id, owner_id, share_percent, started_at, ended_at, updated_at
) on public.unit_owners to authenticated;
grant delete on public.unit_owners to authenticated;
grant all on public.unit_owners to service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  2. What a landlord can reach, unit by unit
-- ═══════════════════════════════════════════════════════════════════════════

-- Units held today in the portal user's own name (not through a building).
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

-- Every unit the portal user holds today: their buildings' units that have not
-- been sold away to someone else, and the units held in their own name.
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

-- The buildings a landlord may see: the ones they own (whole or in share), and
-- the ones that hold a unit they own.
create or replace function app.owner_visible_building_ids() returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select app.owned_building_ids()
  union
  select u.building_id
    from public.units u
   where u.id in (select app.owned_unit_ids())
$fn$;

revoke all on function app.owner_visible_building_ids() from public, anon;
grant execute on function app.owner_visible_building_ids() to authenticated, service_role;

drop policy if exists buildings_owner_portal_select on public.buildings;
create policy buildings_owner_portal_select on public.buildings
  for select to authenticated
  using (id in (select app.owner_visible_building_ids()) and deleted_at is null);

drop policy if exists units_owner_portal_select on public.units;
create policy units_owner_portal_select on public.units
  for select to authenticated
  using (id in (select app.owner_visible_unit_ids()) and deleted_at is null);

-- 0006's function, with the unit-level branches reading the units the landlord
-- holds now. A building-level document or expense stays with the building's
-- owners; a unit's follows whoever holds the unit.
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
                              and u.id in (select app.owner_visible_unit_ids())
                         )
    when 'expense'  then exists (
                           select 1 from public.expenses e
                            where e.id = p_entity_id
                              and e.deleted_at is null
                              and (
                                (e.unit_id is null and e.building_id in (select app.owned_building_ids()))
                                or e.unit_id in (select app.owner_visible_unit_ids())
                              )
                         )
    when 'contract' then exists (
                           select 1
                             from public.contracts c
                             join public.units u on u.id = c.unit_id and u.deleted_at is null
                            where c.id = p_entity_id
                              and c.deleted_at is null
                              and u.id in (select app.owner_visible_unit_ids())
                         )
    when 'maintenance' then exists (
                           select 1
                             from public.maintenance_requests m
                             join public.units u on u.id = m.unit_id and u.deleted_at is null
                            where m.id = p_entity_id
                              and m.deleted_at is null
                              and u.id in (select app.owner_visible_unit_ids())
                         )
    else false
  end
$fn$;

revoke all on function app.document_visible_to_owner(public.document_entity_type, uuid) from public, anon;
grant execute on function app.document_visible_to_owner(public.document_entity_type, uuid) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  3. The share-adjusted views, with ownership resolved per unit
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Each money view resolves a row's holders on the row's own date — received_at,
-- due_date, expense_date — through one lateral: the unit's own holders in force
-- that day, else the building's owners in force that day. The same predicate
-- (can_read_owner_scope) still gates every row, and no view projects anything
-- it did not project before.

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

create or replace view public.owner_portal_income
with (security_barrier = true, security_invoker = false) as
select
  own.org_id,
  own.owner_id,
  b.id           as building_id,
  b.name_en      as building_name_en,
  b.name_ar      as building_name_ar,
  u.id           as unit_id,
  u.unit_number,
  p.id           as payment_id,
  p.received_at,
  p.method,
  p.receipt_number,
  own.share_percent,
  round(p.amount_baisa * own.share_percent / 100)::bigint as share_amount_baisa,
  u.type         as unit_type
from public.payments p
join public.contracts  c on c.id = p.contract_id  and c.deleted_at is null
join public.units      u on u.id = c.unit_id      and u.deleted_at is null
join public.buildings  b on b.id = u.building_id  and b.deleted_at is null
cross join lateral (
  select uo.org_id, uo.owner_id, uo.share_percent
    from public.unit_owners uo
   where uo.unit_id = u.id
     and uo.started_at <= p.received_at::date
     and (uo.ended_at is null or uo.ended_at > p.received_at::date)
  union all
  select bo.org_id, bo.owner_id, bo.share_percent
    from public.building_owners bo
   where bo.building_id = b.id
     and bo.started_at <= p.received_at::date
     and (bo.ended_at is null or bo.ended_at > p.received_at::date)
     and not exists (
       select 1 from public.unit_owners x
        where x.unit_id = u.id
          and x.started_at <= p.received_at::date
          and (x.ended_at is null or x.ended_at > p.received_at::date)
     )
) own
where p.deleted_at is null
  and app.can_read_owner_scope(own.org_id, own.owner_id);

create or replace view public.owner_portal_rent_charges
with (security_barrier = true, security_invoker = false) as
select
  own.org_id,
  own.owner_id,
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
  own.share_percent,
  round(rc.amount_baisa * own.share_percent / 100)::bigint      as share_amount_baisa,
  round(rc.amount_paid_baisa * own.share_percent / 100)::bigint as share_paid_baisa,
  round((rc.amount_baisa - rc.amount_paid_baisa) * own.share_percent / 100)::bigint
                                                                as share_outstanding_baisa
from public.rent_charges rc
join public.contracts c on c.id = rc.contract_id and c.deleted_at is null
join public.units     u on u.id = c.unit_id      and u.deleted_at is null
join public.buildings b on b.id = u.building_id  and b.deleted_at is null
cross join lateral (
  select uo.org_id, uo.owner_id, uo.share_percent
    from public.unit_owners uo
   where uo.unit_id = u.id
     and uo.started_at <= rc.due_date
     and (uo.ended_at is null or uo.ended_at > rc.due_date)
  union all
  select bo.org_id, bo.owner_id, bo.share_percent
    from public.building_owners bo
   where bo.building_id = b.id
     and bo.started_at <= rc.due_date
     and (bo.ended_at is null or bo.ended_at > rc.due_date)
     and not exists (
       select 1 from public.unit_owners x
        where x.unit_id = u.id
          and x.started_at <= rc.due_date
          and (x.ended_at is null or x.ended_at > rc.due_date)
     )
) own
where rc.deleted_at is null
  and rc.status <> 'waived'
  and app.can_read_owner_scope(own.org_id, own.owner_id);

create or replace view public.owner_portal_expenses
with (security_barrier = true, security_invoker = false) as
select
  own.org_id,
  own.owner_id,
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
  own.share_percent,
  round(e.amount_baisa * own.share_percent / 100)::bigint as share_amount_baisa
from public.expenses e
join public.buildings b on b.id = e.building_id and b.deleted_at is null
left join public.units u on u.id = e.unit_id and u.deleted_at is null
cross join lateral (
  select uo.org_id, uo.owner_id, uo.share_percent
    from public.unit_owners uo
   where uo.unit_id = u.id
     and uo.started_at <= e.expense_date
     and (uo.ended_at is null or uo.ended_at > e.expense_date)
  union all
  select bo.org_id, bo.owner_id, bo.share_percent
    from public.building_owners bo
   where bo.building_id = b.id
     and bo.started_at <= e.expense_date
     and (bo.ended_at is null or bo.ended_at > e.expense_date)
     and not exists (
       select 1 from public.unit_owners x
        where x.unit_id = u.id
          and x.started_at <= e.expense_date
          and (x.ended_at is null or x.ended_at > e.expense_date)
     )
) own
where e.deleted_at is null
  and app.can_read_owner_scope(own.org_id, own.owner_id);

-- owner_portal_monthly (0007) reads the three money views above and inherits
-- the rule unchanged; its own text needs no restating.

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

-- ═══════════════════════════════════════════════════════════════════════════
--  4. Handing a unit to a new holder
-- ═══════════════════════════════════════════════════════════════════════════
--
-- One routine, two callers: a completed sale (below) and a manager recording a
-- change of hands that was not a sale through Lucent (an inheritance, a flat
-- that was never the building owner's). The unit's current holders end on the
-- day; the new holder holds 100% from it. A holding that would end on the day
-- it began never held a day, and is removed rather than closed (ended_at must
-- be after started_at). A null owner hands the unit back to its building's
-- owners. Not callable by any client: the two public functions check the
-- caller first.
-- The office is the unit's own, read here, never trusted from an argument.
create or replace function app.hand_unit_to(
  p_unit_id    uuid,
  p_owner_id   uuid,
  p_on         date,
  p_listing_id uuid
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org uuid;
begin
  select org_id into v_org from public.units where id = p_unit_id;
  if v_org is null then
    raise exception 'unit % does not exist', p_unit_id using errcode = 'check_violation';
  end if;
  delete from public.unit_owners
   where unit_id = p_unit_id and org_id = v_org and started_at >= p_on;
  update public.unit_owners
     set ended_at = p_on, updated_at = now()
   where unit_id = p_unit_id and org_id = v_org and ended_at is null;
  if p_owner_id is not null then
    insert into public.unit_owners (org_id, unit_id, owner_id, share_percent, started_at, sale_listing_id)
    values (v_org, p_unit_id, p_owner_id, 100, p_on, p_listing_id);
  end if;
end
$fn$;

revoke all on function app.hand_unit_to(uuid, uuid, date, uuid)
  from public, anon, authenticated, service_role;

-- A manager records who holds a unit from a date (today by default, never in
-- the future: a statement cannot be written ahead of the holding it reflects).
-- A null owner returns the unit to its building's owners from that date.
create or replace function public.set_unit_owner(
  p_unit_id  uuid,
  p_owner_id uuid,
  p_from     date default null
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org uuid := app.current_org_id();
  v_on  date := coalesce(p_from, (now() at time zone 'Asia/Muscat')::date);
begin
  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to record a unit''s owner for this organisation'
      using errcode = 'insufficient_privilege';
  end if;
  if v_on > (now() at time zone 'Asia/Muscat')::date then
    raise exception 'a change of owner is recorded from today or an earlier day, not a future one'
      using errcode = 'check_violation';
  end if;

  perform 1 from public.units
   where id = p_unit_id and org_id = v_org and deleted_at is null;
  if not found then
    raise exception 'unit % is not available to this caller', p_unit_id
      using errcode = 'check_violation';
  end if;

  if p_owner_id is not null then
    perform 1 from public.owners
     where id = p_owner_id and org_id = v_org and deleted_at is null;
    if not found then
      raise exception 'owner % is not available to this caller', p_owner_id
        using errcode = 'check_violation';
    end if;
  end if;

  perform app.hand_unit_to(p_unit_id, p_owner_id, v_on, null);
end
$fn$;

revoke all on function public.set_unit_owner(uuid, uuid, date) from public;
grant execute on function public.set_unit_owner(uuid, uuid, date) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  5. Completing a sale hands the unit to its buyer
-- ═══════════════════════════════════════════════════════════════════════════
--
-- 0044's function, with one addition after the sold markers: when the sale
-- names its buyer, the unit's current holders end on the sale date (Muscat)
-- and the buyer holds 100% from it. A holding that would end on the day it
-- began never held a day and is removed rather than closed (ended_at must be
-- after started_at). The tenancy is untouched: its contract, charges and
-- cheques carry on, and from the sale date every one of them reaches the
-- buyer's statement. A sale without a named buyer changes no ownership.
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
  v_on   date := (now() at time zone 'Asia/Muscat')::date;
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

  update public.unit_sale_listings
     set status = 'sold',
         sold_price_baisa = p_sold_price_baisa,
         sold_at = now(),
         buyer_owner_id = p_buyer_owner_id,
         updated_at = now()
   where id = p_listing_id and org_id = v_org;

  update public.units
     set sold_at = now(),
         sold_price_baisa = p_sold_price_baisa,
         sale_listing_id = p_listing_id
   where id = v_unit and org_id = v_org;

  -- 0057: the unit, its tenancy and its cheques now belong to the buyer.
  if p_buyer_owner_id is not null then
    perform app.hand_unit_to(v_unit, p_buyer_owner_id, v_on, p_listing_id);
  end if;
end
$fn$;

revoke all on function public.complete_unit_sale(uuid, bigint, uuid) from public;
grant execute on function public.complete_unit_sale(uuid, bigint, uuid)
  to authenticated, service_role;

select public.install_updated_at_triggers();
select public.assert_security_invariants();
