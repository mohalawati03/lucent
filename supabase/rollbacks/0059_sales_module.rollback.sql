-- ROLLBACK for 0059_sales_module.sql
--
-- Run BY HAND, only if 0059_sales_module has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- RESTORED VERBATIM: the unit_sale_listings insert/update policies and
-- public.accept_sale_offer (0044), public.complete_unit_sale (0057).
-- DROPPED: the four-argument complete_unit_sale, withdraw_sale_listing,
-- set_unit_availability, set_commission_status, app.record_availability,
-- app.can_edit_unit_listing, app.is_colleague, the two listing triggers; the
-- tables sale_commissions, unit_photos (the photo files stay in the
-- unit-photos bucket) and unit_availability_log; the columns 0059 added to
-- units (attributes, availability), buildings (kind) and unit_sale_listings.
-- Run the 0062, 0061 and 0060 rollbacks first, in that order.
--
-- BEFORE RUNNING: deploy app code from before 0059.
--
begin;


drop function if exists public.complete_unit_sale(uuid, bigint, uuid, uuid);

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

create or replace function public.accept_sale_offer(p_offer_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org     uuid := app.current_org_id();
  v_listing uuid;
begin
  if v_org is null or not app.can_write_product('property', 'staff') then
    raise exception 'not permitted to accept a sale offer for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  select listing_id into v_listing
    from public.unit_sale_offers
   where id = p_offer_id
     and org_id = v_org
     and status = 'pending'
     and deleted_at is null
   for update;
  if not found then
    raise exception 'sale offer % is not available to accept', p_offer_id
      using errcode = 'check_violation';
  end if;

  update public.unit_sale_offers
     set status = 'accepted', updated_at = now()
   where id = p_offer_id and org_id = v_org;

  update public.unit_sale_offers
     set status = 'rejected', updated_at = now()
   where listing_id = v_listing
     and org_id = v_org
     and id <> p_offer_id
     and status = 'pending'
     and deleted_at is null;

  update public.unit_sale_listings
     set status = 'under_offer', updated_at = now()
   where id = v_listing
     and org_id = v_org
     and status in ('for_sale', 'under_offer');
end
$fn$;

revoke all on function public.accept_sale_offer(uuid) from public;
grant execute on function public.accept_sale_offer(uuid) to authenticated, service_role;

drop policy if exists unit_sale_listings_staff_insert on public.unit_sale_listings;
create policy unit_sale_listings_staff_insert on public.unit_sale_listings
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.parent_in_current_org('unit', unit_id)
    and status = 'for_sale'
    and sold_at is null
    and sold_price_baisa is null
    and buyer_owner_id is null
    and deleted_at is null
  );

drop policy if exists unit_sale_listings_staff_update on public.unit_sale_listings;
create policy unit_sale_listings_staff_update on public.unit_sale_listings
  for update to authenticated
  using (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and deleted_at is null
  )
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.parent_in_current_org('unit', unit_id)
  );

drop policy if exists unit_sale_listings_manager_update on public.unit_sale_listings;
create policy unit_sale_listings_manager_update on public.unit_sale_listings
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and app.parent_in_current_org('unit', unit_id)
  );

drop trigger if exists unit_sale_listings_release_reservation on public.unit_sale_listings;
drop trigger if exists unit_sale_listings_stamp_published on public.unit_sale_listings;
drop function if exists public.release_listing_reservation();
drop function if exists public.stamp_listing_published_at();
drop function if exists public.withdraw_sale_listing(uuid);
drop function if exists public.set_unit_availability(uuid, text, text);
drop function if exists public.set_commission_status(uuid, text);
drop function if exists app.record_availability(uuid, text, text, uuid, text);
drop table if exists public.sale_commissions;
drop table if exists public.unit_photos;
drop table if exists public.unit_availability_log;
drop function if exists app.can_edit_unit_listing(uuid);
drop function if exists app.is_colleague(uuid);

drop index if exists public.unit_sale_listings_agent_idx;
drop index if exists public.unit_sale_listings_published_idx;
alter table public.unit_sale_listings
  drop column if exists description_ar,
  drop column if exists description_en,
  drop column if exists title_ar,
  drop column if exists title_en,
  drop column if exists published_at,
  drop column if exists published,
  drop column if exists listing_share_percent,
  drop column if exists closing_agent_user_id,
  drop column if exists agent_user_id;
alter table public.units drop constraint if exists units_attributes_is_object;
alter table public.units drop column if exists availability, drop column if exists attributes;
alter table public.buildings drop column if exists kind;

do $do$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    execute 'drop policy if exists unit_photos_public_select on storage.objects';
    execute 'drop policy if exists unit_photos_staff_insert on storage.objects';
    execute 'drop policy if exists unit_photos_staff_delete on storage.objects';
  end if;
end
$do$;

select public.assert_security_invariants();

commit;
