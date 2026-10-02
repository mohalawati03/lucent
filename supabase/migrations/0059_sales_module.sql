-- 0059_sales_module.sql
--
-- THE SALES MODULE, office side (the website's /sales page, 2026-10). 0044
-- gave a unit a sale listing, offers and an instalment plan; this file adds
-- what the page promises around them:
--
--   1. Properties that stand alone. A villa, a plot or a farm is sold on its
--      own, not as a flat in a managed building. It is held the way every
--      property is — a unit, inside a buildings row — with buildings.kind =
--      'standalone' saying the "building" is just the site of one property.
--      That keeps one rule for the bill ("one unit is one billable record")
--      and for every list, owner statement and portal that reads units.
--   2. Every kind of property, each with its own fields: units.attributes, a
--      JSON object whose keys depend on the unit's type (bedrooms and a view
--      for a flat, plot area and zoning for land, water source for a farm…).
--      The app validates the shape per type; the database keeps it an object.
--   3. Availability — available, reserved, sold — on every unit, changed only
--      through definer functions so that every change lands in
--      unit_availability_log: who, when, from what to what. The developer
--      portal (0062) reads and writes the same field.
--   4. Agents. A listing names its agent (agent_user_id): everyone in the
--      office sees it; only that agent, or a manager, edits it. The agent who
--      closes the sale is recorded at completion.
--   5. Photos for every property (public, for the listings site) in
--      unit_photos and the public 'unit-photos' bucket. The kroki and the
--      title deed are documents (0058's categories), private as ever.
--   6. Commissions: completing a sale books the listing's commission, split
--      between the agent who listed and the agent who closed, each share
--      pending until a manager marks it collected.
--
-- Idempotent throughout.

-- ═══════════════════════════════════════════════════════════════════════════
--  1. A property that stands alone
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.buildings
  add column if not exists kind text not null default 'building'
    check (kind in ('building', 'standalone'));

grant select (kind) on public.buildings to authenticated;
grant insert (kind) on public.buildings to authenticated;
grant update (kind) on public.buildings to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
--  2. Each type's own fields
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.units
  add column if not exists attributes jsonb not null default '{}'::jsonb;

alter table public.units drop constraint if exists units_attributes_is_object;
alter table public.units add constraint units_attributes_is_object
  check (jsonb_typeof(attributes) = 'object' and pg_column_size(attributes) <= 8192);

grant select (attributes) on public.units to authenticated;
grant insert (attributes) on public.units to authenticated;
grant update (attributes) on public.units to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
--  3. Availability, and its record
-- ═══════════════════════════════════════════════════════════════════════════
--
-- On no client write list: a change goes through set_unit_availability (the
-- office), the sale RPCs, or the developer's door (0062), each of which writes
-- the log row in the same statement.
alter table public.units
  add column if not exists availability text not null default 'available'
    check (availability in ('available', 'reserved', 'sold'));

grant select (availability) on public.units to authenticated;

-- What the sale side already knows, so the grid opens true.
update public.units
   set availability = 'sold'
 where sold_at is not null
   and availability <> 'sold';

update public.units u
   set availability = 'reserved'
  from public.unit_sale_listings l
 where l.unit_id = u.id
   and l.status = 'under_offer'
   and l.deleted_at is null
   and u.availability = 'available';

create table if not exists public.unit_availability_log (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  unit_id         uuid not null references public.units(id) on delete cascade,
  from_status     text not null check (from_status in ('available', 'reserved', 'sold')),
  to_status       text not null check (to_status in ('available', 'reserved', 'sold')),
  -- who made the change: an office user, a developer's login, or Lucent itself
  changed_by      uuid references auth.users(id) on delete set null,
  changed_by_kind text not null check (changed_by_kind in ('office', 'developer', 'system')),
  -- the developer whose login made it (0062 adds the reference)
  developer_id    uuid,
  note            text check (note is null or char_length(note) <= 500),
  created_at      timestamptz not null default now()
);

create index if not exists unit_availability_log_unit_idx
  on public.unit_availability_log (unit_id, created_at desc);
create index if not exists unit_availability_log_org_idx
  on public.unit_availability_log (org_id, created_at desc);

alter table public.unit_availability_log enable row level security;
alter table public.unit_availability_log force row level security;

drop policy if exists unit_availability_log_staff_select on public.unit_availability_log;
create policy unit_availability_log_staff_select on public.unit_availability_log
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_product_role('property', 'staff'));

drop policy if exists unit_availability_log_platform_select on public.unit_availability_log;
create policy unit_availability_log_platform_select on public.unit_availability_log
  for select to authenticated
  using (app.has_support_session(org_id));

-- A record of what happened is never written or edited by a client.
revoke all on public.unit_availability_log from anon, authenticated;
grant select (
  id, org_id, unit_id, from_status, to_status, changed_by, changed_by_kind,
  developer_id, note, created_at
) on public.unit_availability_log to authenticated;
grant all on public.unit_availability_log to service_role;

-- The one writer of availability: moves the unit and records the move, or
-- does nothing when the unit is already there. Callable by no client — the
-- doors below check the caller first. The office is the unit's own.
create or replace function app.record_availability(
  p_unit_id      uuid,
  p_to           text,
  p_kind         text,
  p_developer_id uuid,
  p_note         text
) returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org  uuid;
  v_from text;
begin
  select org_id, availability into v_org, v_from
    from public.units
   where id = p_unit_id
   for update;
  if v_org is null then
    raise exception 'unit % does not exist', p_unit_id using errcode = 'check_violation';
  end if;
  if v_from = p_to then
    return false;
  end if;

  update public.units set availability = p_to where id = p_unit_id;
  insert into public.unit_availability_log
    (org_id, unit_id, from_status, to_status, changed_by, changed_by_kind, developer_id, note)
  values
    (v_org, p_unit_id, v_from, p_to, auth.uid(), p_kind, p_developer_id,
     nullif(btrim(coalesce(p_note, '')), ''));
  return true;
end
$fn$;

revoke all on function app.record_availability(uuid, text, text, uuid, text)
  from public, anon, authenticated, service_role;

-- The office's door. Staff and up, own office. Marking a unit sold here
-- (sold by someone else — the developer, another agency) withdraws any open
-- listing on it, because the whole point is that nobody goes on selling it.
-- A unit Lucent itself recorded as sold (units.sold_at) stays sold.
create or replace function public.set_unit_availability(
  p_unit_id uuid,
  p_status  text,
  p_note    text default null
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org  uuid := app.current_org_id();
  v_sold timestamptz;
begin
  if v_org is null or not app.can_write_product('property', 'staff') then
    raise exception 'not permitted to change availability for this organisation'
      using errcode = 'insufficient_privilege';
  end if;
  if p_status is null or p_status not in ('available', 'reserved', 'sold') then
    raise exception 'availability is available, reserved or sold'
      using errcode = 'check_violation';
  end if;

  select sold_at into v_sold
    from public.units
   where id = p_unit_id and org_id = v_org and deleted_at is null;
  if not found then
    raise exception 'unit % is not available to this caller', p_unit_id
      using errcode = 'check_violation';
  end if;
  if v_sold is not null and p_status <> 'sold' then
    raise exception 'this unit was sold through Lucent and stays sold'
      using errcode = 'check_violation';
  end if;

  perform app.record_availability(p_unit_id, p_status, 'office', null, p_note);

  if p_status = 'sold' then
    update public.unit_sale_listings
       set status = 'withdrawn', updated_at = now()
     where unit_id = p_unit_id and org_id = v_org
       and status in ('for_sale', 'under_offer') and deleted_at is null;
  end if;
end
$fn$;

revoke all on function public.set_unit_availability(uuid, text, text) from public;
grant execute on function public.set_unit_availability(uuid, text, text) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  4. Agents, and what a listing shows the public
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.unit_sale_listings
  -- the agent responsible: sees it like everyone, and is the one who edits it
  add column if not exists agent_user_id uuid references public.users(id) on delete set null,
  -- the agent who closed the sale, recorded by complete_unit_sale
  add column if not exists closing_agent_user_id uuid references public.users(id) on delete set null,
  -- the listing agent's share of the commission when another agent closes
  add column if not exists listing_share_percent numeric(5, 2) not null default 50
    check (listing_share_percent >= 0 and listing_share_percent <= 100),
  -- the public listings site (0061) shows a listing only once it is published
  add column if not exists published boolean not null default false,
  add column if not exists published_at timestamptz,
  add column if not exists title_en text check (title_en is null or char_length(title_en) <= 140),
  add column if not exists title_ar text check (title_ar is null or char_length(title_ar) <= 140),
  add column if not exists description_en text
    check (description_en is null or char_length(description_en) <= 4000),
  add column if not exists description_ar text
    check (description_ar is null or char_length(description_ar) <= 4000);

create index if not exists unit_sale_listings_agent_idx
  on public.unit_sale_listings (agent_user_id) where deleted_at is null;
create index if not exists unit_sale_listings_published_idx
  on public.unit_sale_listings (org_id) where published and deleted_at is null;

-- published_at follows published: stamped when it goes live, cleared when not.
create or replace function public.stamp_listing_published_at() returns trigger
language plpgsql
as $fn$
begin
  if new.published and (tg_op = 'INSERT' or not old.published) then
    new.published_at := now();
  elsif not new.published then
    new.published_at := null;
  end if;
  return new;
end
$fn$;

revoke all on function public.stamp_listing_published_at() from public, anon, authenticated;

drop trigger if exists unit_sale_listings_stamp_published on public.unit_sale_listings;
create trigger unit_sale_listings_stamp_published
  before insert or update on public.unit_sale_listings
  for each row execute function public.stamp_listing_published_at();

-- A colleague, in the caller's own office. The users table's own policies
-- decide what the subquery sees, so a foreign id matches nothing.
create or replace function app.is_colleague(p_user_id uuid) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select p_user_id is not null
     and exists (
       select 1 from public.users u
        where u.id = p_user_id
          and u.org_id = app.current_org_id()
     )
$fn$;

revoke all on function app.is_colleague(uuid) from public, anon;
grant execute on function app.is_colleague(uuid) to authenticated, service_role;

-- Staff list a property for themselves; a manager may name any colleague.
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
    and (
      agent_user_id = auth.uid()
      or (app.has_product_role('property', 'manager')
          and (agent_user_id is null or app.is_colleague(agent_user_id)))
    )
  );

-- Everyone sees a listing; only its agent edits it (a manager edits any,
-- through the policy below). The agent cannot hand it to someone else.
drop policy if exists unit_sale_listings_staff_update on public.unit_sale_listings;
create policy unit_sale_listings_staff_update on public.unit_sale_listings
  for update to authenticated
  using (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and deleted_at is null
    and agent_user_id = auth.uid()
  )
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.parent_in_current_org('unit', unit_id)
    and agent_user_id = auth.uid()
  );

drop policy if exists unit_sale_listings_manager_update on public.unit_sale_listings;
create policy unit_sale_listings_manager_update on public.unit_sale_listings
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and app.parent_in_current_org('unit', unit_id)
    and (agent_user_id is null or app.is_colleague(agent_user_id))
  );

-- closing_agent_user_id is complete_unit_sale's to set; it is on no write list.
grant select (
  agent_user_id, closing_agent_user_id, listing_share_percent, published,
  published_at, title_en, title_ar, description_en, description_ar
) on public.unit_sale_listings to authenticated;
grant insert (
  agent_user_id, listing_share_percent, published, title_en, title_ar,
  description_en, description_ar
) on public.unit_sale_listings to authenticated;
grant update (
  agent_user_id, listing_share_percent, published, title_en, title_ar,
  description_en, description_ar
) on public.unit_sale_listings to authenticated;

-- A listing that is withdrawn or removed gives back a reservation it held:
-- the unit is available again (unless it sold).
create or replace function public.release_listing_reservation() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
  if app.demo_cloning() then
    return new;
  end if;
  if (new.status = 'withdrawn' and old.status is distinct from 'withdrawn')
     or (new.deleted_at is not null and old.deleted_at is null) then
    if exists (
      select 1 from public.units u
       where u.id = new.unit_id and u.availability = 'reserved' and u.sold_at is null
    ) then
      perform app.record_availability(new.unit_id, 'available', 'system', null, null);
    end if;
  end if;
  return new;
end
$fn$;

revoke all on function public.release_listing_reservation() from public, anon, authenticated;

drop trigger if exists unit_sale_listings_release_reservation on public.unit_sale_listings;
create trigger unit_sale_listings_release_reservation
  after update on public.unit_sale_listings
  for each row execute function public.release_listing_reservation();

-- ═══════════════════════════════════════════════════════════════════════════
--  5. Photos
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Marketing photos, public by design (the listings site shows them to anyone),
-- so they live in a public bucket under ${org_id}/${unit_id}/…; no personal
-- data belongs in them. The kroki and the deed are documents, private.
--
-- Who may change a property's photos: a manager, or any staff member while no
-- open listing on the unit belongs to another agent — the listing's agent
-- owns its presentation.
create or replace function app.can_edit_unit_listing(p_unit_id uuid) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  -- the unit is the caller's own office's, whatever else is true
  select exists (
           select 1 from public.units u
            where u.id = p_unit_id and u.org_id = app.current_org_id()
         )
     and (
      app.can_write_product('property', 'manager')
      or (app.can_write_product('property', 'staff')
          and not exists (
            select 1 from public.unit_sale_listings l
             where l.unit_id = p_unit_id
               and l.org_id = app.current_org_id()
               and l.deleted_at is null
               and l.status in ('for_sale', 'under_offer')
               and l.agent_user_id is not null
               and l.agent_user_id <> auth.uid()
          ))
     )
$fn$;

revoke all on function app.can_edit_unit_listing(uuid) from public, anon;
grant execute on function app.can_edit_unit_listing(uuid) to authenticated, service_role;

create table if not exists public.unit_photos (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  unit_id     uuid not null references public.units(id) on delete cascade,
  -- the object key in the unit-photos bucket: ${org_id}/${unit_id}/${uuid}.jpg
  path        text not null check (char_length(path) between 1 and 300),
  position    integer not null default 0 check (position >= 0),
  width       integer check (width is null or width > 0),
  height      integer check (height is null or height > 0),
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create unique index if not exists unit_photos_path_idx on public.unit_photos (path);

-- uploaded_by is recorded from the session, and a forged one is refused
-- loudly: the stamp every other attribution column carries (0006).
drop trigger if exists unit_photos_stamp_uploaded_by on public.unit_photos;
create trigger unit_photos_stamp_uploaded_by
  before insert or update on public.unit_photos
  for each row execute function public.stamp_actor_column('uploaded_by');
create index if not exists unit_photos_unit_idx on public.unit_photos (unit_id, position);

alter table public.unit_photos enable row level security;
alter table public.unit_photos force row level security;

drop policy if exists unit_photos_staff_select on public.unit_photos;
create policy unit_photos_staff_select on public.unit_photos
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_product_role('property', 'staff'));

drop policy if exists unit_photos_platform_select on public.unit_photos;
create policy unit_photos_platform_select on public.unit_photos
  for select to authenticated
  using (app.has_support_session(org_id));

drop policy if exists unit_photos_staff_insert on public.unit_photos;
create policy unit_photos_staff_insert on public.unit_photos
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.parent_in_current_org('unit', unit_id)
    and app.can_edit_unit_listing(unit_id)
    and split_part(path, '/', 1) = org_id::text
    and split_part(path, '/', 2) = unit_id::text
  );

drop policy if exists unit_photos_staff_update on public.unit_photos;
create policy unit_photos_staff_update on public.unit_photos
  for update to authenticated
  using (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.can_edit_unit_listing(unit_id)
  )
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.can_edit_unit_listing(unit_id)
  );

-- A photo has no history worth keeping: removing one removes it.
drop policy if exists unit_photos_staff_delete on public.unit_photos;
create policy unit_photos_staff_delete on public.unit_photos
  for delete to authenticated
  using (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.can_edit_unit_listing(unit_id)
  );

revoke all on public.unit_photos from anon, authenticated;
grant select (
  id, org_id, unit_id, path, position, width, height, uploaded_by, created_at, updated_at
) on public.unit_photos to authenticated;
grant insert (
  id, org_id, unit_id, path, position, width, height, uploaded_by, created_at, updated_at
) on public.unit_photos to authenticated;
grant update (position, updated_at) on public.unit_photos to authenticated;
grant delete on public.unit_photos to authenticated;
grant all on public.unit_photos to service_role;

do $do$
begin
  if not exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    raise notice '0059: storage schema absent (PGlite test harness); skipping the unit-photos bucket.';
    return;
  end if;

  execute $sql$
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('unit-photos', 'unit-photos', true, 5242880,
            array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update
      set public             = excluded.public,
          file_size_limit    = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types
  $sql$;

  execute 'drop policy if exists unit_photos_public_select on storage.objects';
  execute $sql$
    create policy unit_photos_public_select on storage.objects
      for select to anon, authenticated
      using (bucket_id = 'unit-photos')
  $sql$;

  execute 'drop policy if exists unit_photos_staff_insert on storage.objects';
  execute $sql$
    create policy unit_photos_staff_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'unit-photos'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and app.can_write_product('property', 'staff')
      )
  $sql$;

  execute 'drop policy if exists unit_photos_staff_delete on storage.objects';
  execute $sql$
    create policy unit_photos_staff_delete on storage.objects
      for delete to authenticated
      using (
        bucket_id = 'unit-photos'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and app.can_write_product('property', 'staff')
      )
  $sql$;
end
$do$;

-- ═══════════════════════════════════════════════════════════════════════════
--  6. Commissions
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Booked by complete_unit_sale, never by a client; a manager marks a share
-- collected (or back to pending) through set_commission_status. An agent sees
-- their own shares; a manager sees the office's.
create table if not exists public.sale_commissions (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  listing_id     uuid not null references public.unit_sale_listings(id) on delete cascade,
  agent_user_id  uuid references public.users(id) on delete set null,
  role           text not null check (role in ('listing', 'closing', 'both')),
  share_percent  numeric(5, 2) not null check (share_percent >= 0 and share_percent <= 100),
  amount_baisa   bigint not null check (amount_baisa >= 0),
  status         text not null default 'pending' check (status in ('pending', 'collected')),
  collected_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists sale_commissions_org_idx on public.sale_commissions (org_id, created_at desc);
create index if not exists sale_commissions_agent_idx on public.sale_commissions (agent_user_id);
create index if not exists sale_commissions_listing_idx on public.sale_commissions (listing_id);

alter table public.sale_commissions enable row level security;
alter table public.sale_commissions force row level security;

drop policy if exists sale_commissions_manager_select on public.sale_commissions;
create policy sale_commissions_manager_select on public.sale_commissions
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_product_role('property', 'manager'));

drop policy if exists sale_commissions_agent_select on public.sale_commissions;
create policy sale_commissions_agent_select on public.sale_commissions
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
    and agent_user_id = auth.uid()
  );

drop policy if exists sale_commissions_platform_select on public.sale_commissions;
create policy sale_commissions_platform_select on public.sale_commissions
  for select to authenticated
  using (app.has_support_session(org_id));

revoke all on public.sale_commissions from anon, authenticated;
grant select (
  id, org_id, listing_id, agent_user_id, role, share_percent, amount_baisa,
  status, collected_at, created_at, updated_at
) on public.sale_commissions to authenticated;
grant all on public.sale_commissions to service_role;

create or replace function public.set_commission_status(
  p_commission_id uuid,
  p_status        text
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org uuid := app.current_org_id();
begin
  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to settle commissions for this organisation'
      using errcode = 'insufficient_privilege';
  end if;
  if p_status is null or p_status not in ('pending', 'collected') then
    raise exception 'a commission is pending or collected' using errcode = 'check_violation';
  end if;

  update public.sale_commissions
     set status = p_status,
         collected_at = case when p_status = 'collected' then now() else null end,
         updated_at = now()
   where id = p_commission_id and org_id = v_org;
  if not found then
    raise exception 'commission % is not available to this caller', p_commission_id
      using errcode = 'check_violation';
  end if;
end
$fn$;

revoke all on function public.set_commission_status(uuid, text) from public;
grant execute on function public.set_commission_status(uuid, text) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  7. The sale RPCs, extended
-- ═══════════════════════════════════════════════════════════════════════════

-- Accepting an offer reserves the unit (0044's function plus the last step).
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
  v_unit    uuid;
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
     and status in ('for_sale', 'under_offer')
  returning unit_id into v_unit;

  -- 0059: an accepted offer reserves the unit on the availability grid.
  if v_unit is not null then
    perform app.record_availability(v_unit, 'reserved', 'office', null, null);
  end if;
end
$fn$;

revoke all on function public.accept_sale_offer(uuid) from public;
grant execute on function public.accept_sale_offer(uuid) to authenticated, service_role;

-- Taking a listing off the market: its agent, or a manager. Status is on no
-- client write list (the sale RPCs own it), so this is the door. The unit's
-- reservation, if the listing held one, is given back by the release trigger.
create or replace function public.withdraw_sale_listing(p_listing_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org uuid := app.current_org_id();
begin
  if v_org is null or not app.can_write_product('property', 'staff') then
    raise exception 'not permitted to withdraw a listing for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  update public.unit_sale_listings
     set status = 'withdrawn', updated_at = now()
   where id = p_listing_id
     and org_id = v_org
     and deleted_at is null
     and status in ('for_sale', 'under_offer')
     and (agent_user_id = auth.uid() or app.can_write_product('property', 'manager'));
  if not found then
    raise exception 'sale listing % is not open, or not yours to withdraw', p_listing_id
      using errcode = 'check_violation';
  end if;

  update public.unit_sale_offers
     set status = 'withdrawn', updated_at = now()
   where listing_id = p_listing_id and org_id = v_org and status = 'pending';
end
$fn$;

revoke all on function public.withdraw_sale_listing(uuid) from public;
grant execute on function public.withdraw_sale_listing(uuid) to authenticated, service_role;

-- Completing a sale, with the closing agent named. 0057's body, then: the
-- closing agent is recorded, the unit is sold on the availability grid, and
-- the commission is booked — split between the listing agent
-- (listing_share_percent) and the closing agent, or wholly to one agent when
-- they are the same person or only one is known. The split is exact: the
-- closing share is the total less the listing share, so no baisa is lost.
create or replace function public.complete_unit_sale(
  p_listing_id       uuid,
  p_sold_price_baisa bigint,
  p_buyer_owner_id   uuid,
  p_closing_agent_id uuid
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org     uuid := app.current_org_id();
  v_listing public.unit_sale_listings;
  v_on      date := (now() at time zone 'Asia/Muscat')::date;
  v_closer  uuid;
  v_total   bigint;
  v_first   bigint;
begin
  if p_sold_price_baisa is null or p_sold_price_baisa < 0 then
    raise exception 'a sold price must be a non-negative number of baisa'
      using errcode = 'check_violation';
  end if;

  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to complete a sale for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_listing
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

  if p_closing_agent_id is not null and not app.is_colleague(p_closing_agent_id) then
    raise exception 'user % is not a colleague of this caller', p_closing_agent_id
      using errcode = 'check_violation';
  end if;
  v_closer := coalesce(p_closing_agent_id, v_listing.agent_user_id);

  update public.unit_sale_listings
     set status = 'sold',
         sold_price_baisa = p_sold_price_baisa,
         sold_at = now(),
         buyer_owner_id = p_buyer_owner_id,
         closing_agent_user_id = v_closer,
         updated_at = now()
   where id = p_listing_id and org_id = v_org;

  update public.units
     set sold_at = now(),
         sold_price_baisa = p_sold_price_baisa,
         sale_listing_id = p_listing_id
   where id = v_listing.unit_id and org_id = v_org;

  if p_buyer_owner_id is not null then
    perform app.hand_unit_to(v_listing.unit_id, p_buyer_owner_id, v_on, p_listing_id);
  end if;

  perform app.record_availability(v_listing.unit_id, 'sold', 'office', null, null);

  if coalesce(v_listing.commission_percent, 0) > 0 then
    v_total := round(p_sold_price_baisa * v_listing.commission_percent / 100)::bigint;
    if v_listing.agent_user_id is not null
       and v_closer is not null
       and v_listing.agent_user_id <> v_closer then
      v_first := round(v_total * v_listing.listing_share_percent / 100)::bigint;
      insert into public.sale_commissions
        (org_id, listing_id, agent_user_id, role, share_percent, amount_baisa)
      values
        (v_org, p_listing_id, v_listing.agent_user_id, 'listing',
         v_listing.listing_share_percent, v_first),
        (v_org, p_listing_id, v_closer, 'closing',
         100 - v_listing.listing_share_percent, v_total - v_first);
    else
      insert into public.sale_commissions
        (org_id, listing_id, agent_user_id, role, share_percent, amount_baisa)
      values
        (v_org, p_listing_id, coalesce(v_listing.agent_user_id, v_closer), 'both', 100, v_total);
    end if;
  end if;
end
$fn$;

revoke all on function public.complete_unit_sale(uuid, bigint, uuid, uuid) from public;
grant execute on function public.complete_unit_sale(uuid, bigint, uuid, uuid)
  to authenticated, service_role;

-- 0044's three-argument call keeps working: the closing agent is then the
-- listing's own agent. Not a definer: it adds no right of its own. It checks
-- the caller itself, so it never answers for whoever happens to call it, and
-- the four-argument function checks again.
create or replace function public.complete_unit_sale(
  p_listing_id       uuid,
  p_sold_price_baisa bigint,
  p_buyer_owner_id   uuid
) returns void
language plpgsql
volatile
set search_path = public, pg_temp
as $fn$
begin
  if app.current_org_id() is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to complete a sale for this organisation'
      using errcode = 'insufficient_privilege';
  end if;
  perform public.complete_unit_sale(p_listing_id, p_sold_price_baisa, p_buyer_owner_id, null::uuid);
end
$fn$;

revoke all on function public.complete_unit_sale(uuid, bigint, uuid) from public;
grant execute on function public.complete_unit_sale(uuid, bigint, uuid)
  to authenticated, service_role;

select public.install_updated_at_triggers();
select public.assert_security_invariants();
