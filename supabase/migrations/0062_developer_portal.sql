-- 0062_developer_portal.sql
--
-- THE DEVELOPER PORTAL (the website's /developers page: "A live availability
-- grid for every unit: available, reserved, sold. The office and the developer
-- can both change a unit's status. Every change is logged: who, when, from what
-- to what. The developer sees only unit availability — not your prices, not
-- your buyers, not your customers, not your commissions — unless you choose to
-- show them. Several buildings, one login.")
--
--   public.developers           a developer the office sells alongside, with
--                               show_prices: the office's choice to let them
--                               see asking prices on the grid
--   public.developer_buildings  which of the office's buildings (projects) that
--                               developer shares
--   public.developer_members    the developer's logins. Written by exactly one
--                               function — public.accept_invitation(), on a
--                               'developer_portal' invitation (0058's value),
--                               which binds redemption to the invited address
--                               like every portal login. portal_user_id is on
--                               no client write list.
--
-- A developer holds no row access to any table. Everything they see and do
-- goes through four definer doors that check, every time, that the building
-- is one shared with a developer they log in for:
--
--   developer_portal_home()          the offices and buildings they can see
--   developer_grid(building)         the units: number, floor, type, size and
--                                    availability — and the asking price only
--                                    when the office chose to show it
--   developer_set_availability(...)  a move, logged as the developer's; a sale
--                                    withdraws the office's open listing and
--                                    tells its agent at once
--   developer_recent_changes(...)    the record: who, when, from what to what
--
-- Idempotent throughout.

-- ═══════════════════════════════════════════════════════════════════════════
--  1. Developers, what they share, and who logs in for them
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.developers (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  name_en     text not null check (char_length(name_en) between 1 and 200),
  name_ar     text check (name_ar is null or char_length(name_ar) <= 200),
  phone       text check (phone is null or char_length(phone) <= 40),
  email       text check (email is null or char_length(email) <= 200),
  show_prices boolean not null default false,
  deleted_at  timestamptz,
  deleted_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists developers_org_idx on public.developers (org_id) where deleted_at is null;

drop trigger if exists developers_stamp_deleted_by on public.developers;
create trigger developers_stamp_deleted_by
  before insert or update on public.developers
  for each row execute function public.stamp_deleted_by();

create table if not exists public.developer_buildings (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  developer_id uuid not null references public.developers(id) on delete cascade,
  building_id  uuid not null references public.buildings(id) on delete cascade,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (developer_id, building_id)
);

create index if not exists developer_buildings_building_idx on public.developer_buildings (building_id);

create table if not exists public.developer_members (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  developer_id   uuid not null references public.developers(id) on delete cascade,
  portal_user_id uuid not null references auth.users(id) on delete cascade,
  email          text check (email is null or char_length(email) <= 200),
  name           text check (name is null or char_length(name) <= 200),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (developer_id, portal_user_id)
);

create index if not exists developer_members_user_idx on public.developer_members (portal_user_id);

-- The availability record names the developer whose login made a move.
alter table public.unit_availability_log
  drop constraint if exists unit_availability_log_developer_fk;
alter table public.unit_availability_log
  add constraint unit_availability_log_developer_fk
  foreign key (developer_id) references public.developers(id) on delete set null;

alter table public.developers enable row level security;
alter table public.developers force row level security;
alter table public.developer_buildings enable row level security;
alter table public.developer_buildings force row level security;
alter table public.developer_members enable row level security;
alter table public.developer_members force row level security;

-- The office sees its developers, what each shares and who logs in for them;
-- a manager decides all three (sharing a project is a commercial decision).
drop policy if exists developers_staff_select on public.developers;
create policy developers_staff_select on public.developers
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
    and (deleted_at is null or app.has_product_role('property', 'manager'))
  );

drop policy if exists developers_platform_select on public.developers;
create policy developers_platform_select on public.developers
  for select to authenticated
  using (app.has_support_session(org_id));

drop policy if exists developers_manager_insert on public.developers;
create policy developers_manager_insert on public.developers
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and deleted_at is null
  );

drop policy if exists developers_manager_update on public.developers;
create policy developers_manager_update on public.developers
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (org_id = app.current_org_id() and app.can_write_product('property', 'manager'));

drop policy if exists developer_buildings_staff_select on public.developer_buildings;
create policy developer_buildings_staff_select on public.developer_buildings
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_product_role('property', 'staff'));

drop policy if exists developer_buildings_platform_select on public.developer_buildings;
create policy developer_buildings_platform_select on public.developer_buildings
  for select to authenticated
  using (app.has_support_session(org_id));

drop policy if exists developer_buildings_manager_insert on public.developer_buildings;
create policy developer_buildings_manager_insert on public.developer_buildings
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and app.parent_in_current_org('building', building_id)
    and developer_id in (
      select d.id from public.developers d
       where d.org_id = app.current_org_id() and d.deleted_at is null
    )
  );

-- Unsharing a project removes the row: it has no history worth keeping, and
-- the availability log keeps what happened while it was shared.
drop policy if exists developer_buildings_manager_delete on public.developer_buildings;
create policy developer_buildings_manager_delete on public.developer_buildings
  for delete to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'));

drop policy if exists developer_members_staff_select on public.developer_members;
create policy developer_members_staff_select on public.developer_members
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_product_role('property', 'staff'));

drop policy if exists developer_members_platform_select on public.developer_members;
create policy developer_members_platform_select on public.developer_members
  for select to authenticated
  using (app.has_support_session(org_id));

-- Revoking a login removes it; re-granting is a fresh invitation.
drop policy if exists developer_members_manager_delete on public.developer_members;
create policy developer_members_manager_delete on public.developer_members
  for delete to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'));

revoke all on public.developers from anon, authenticated;
grant select (
  id, org_id, name_en, name_ar, phone, email, show_prices, deleted_at, deleted_by,
  created_at, updated_at
) on public.developers to authenticated;
grant insert (
  id, org_id, name_en, name_ar, phone, email, show_prices, created_at, updated_at
) on public.developers to authenticated;
grant update (
  name_en, name_ar, phone, email, show_prices, deleted_at, deleted_by, updated_at
) on public.developers to authenticated;
grant all on public.developers to service_role;

revoke all on public.developer_buildings from anon, authenticated;
grant select (id, org_id, developer_id, building_id, created_at, updated_at)
  on public.developer_buildings to authenticated;
grant insert (id, org_id, developer_id, building_id, created_at, updated_at)
  on public.developer_buildings to authenticated;
grant delete on public.developer_buildings to authenticated;
grant all on public.developer_buildings to service_role;

-- portal_user_id is on no write list: accept_invitation() is its only writer.
revoke all on public.developer_members from anon, authenticated;
grant select (id, org_id, developer_id, portal_user_id, email, name, created_at, updated_at)
  on public.developer_members to authenticated;
grant delete on public.developer_members to authenticated;
grant all on public.developer_members to service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  2. Who the developer is
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function app.developer_ids_for_current_user() returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select d.id
    from public.developers d
    join public.developer_members m on m.developer_id = d.id
   where m.portal_user_id = auth.uid()
     and auth.uid() is not null
     and d.deleted_at is null
$fn$;

revoke all on function app.developer_ids_for_current_user() from public, anon;
grant execute on function app.developer_ids_for_current_user() to authenticated, service_role;

create or replace function app.developer_building_ids() returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select db.building_id
    from public.developer_buildings db
    join public.buildings b on b.id = db.building_id and b.deleted_at is null
   where db.developer_id in (select app.developer_ids_for_current_user())
$fn$;

revoke all on function app.developer_building_ids() from public, anon;
grant execute on function app.developer_building_ids() to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  3. The developer's four doors
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.developer_portal_home()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_out jsonb;
begin
  if auth.uid() is null or not exists (select 1 from app.developer_ids_for_current_user()) then
    raise exception 'this login is not a developer''s' using errcode = 'insufficient_privilege';
  end if;

  select jsonb_build_object(
    'developers', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', d.id,
               'org_id', d.org_id,
               'name_en', d.name_en,
               'name_ar', d.name_ar,
               'show_prices', d.show_prices,
               'office_name_en', o.name_en,
               'office_name_ar', o.name_ar
             ) order by d.name_en)
        from public.developers d
        join public.organizations o on o.id = d.org_id
       where d.id in (select app.developer_ids_for_current_user())
    ), '[]'::jsonb),
    'buildings', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', b.id,
               'org_id', b.org_id,
               'name_en', b.name_en,
               'name_ar', b.name_ar,
               'area', b.area,
               'units', s.units,
               'available', s.available,
               'reserved', s.reserved,
               'sold', s.sold
             ) order by b.name_en)
        from public.buildings b
        cross join lateral (
          select count(*)::integer as units,
                 count(*) filter (where u.availability = 'available')::integer as available,
                 count(*) filter (where u.availability = 'reserved')::integer as reserved,
                 count(*) filter (where u.availability = 'sold')::integer as sold
            from public.units u
           where u.building_id = b.id and u.deleted_at is null
             and not app.is_income_source(u.type)
        ) s
       where b.id in (select app.developer_building_ids())
    ), '[]'::jsonb)
  ) into v_out;
  return v_out;
end
$fn$;

revoke all on function public.developer_portal_home() from public, anon;
grant execute on function public.developer_portal_home() to authenticated, service_role;

create or replace function public.developer_grid(p_building_id uuid)
returns table (
  unit_id            uuid,
  unit_number        text,
  floor              smallint,
  unit_type          text,
  bedrooms           smallint,
  area_sqm           numeric,
  availability       text,
  asking_price_baisa bigint,
  changed_at         timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_show boolean;
begin
  if auth.uid() is null
     or p_building_id is null
     or p_building_id not in (select app.developer_building_ids()) then
    raise exception 'building % is not shared with this login', p_building_id
      using errcode = 'insufficient_privilege';
  end if;

  -- Prices only when a developer this login speaks for, and who shares this
  -- building, was given them by the office.
  select bool_or(d.show_prices) into v_show
    from public.developers d
    join public.developer_buildings db on db.developer_id = d.id
   where db.building_id = p_building_id
     and d.id in (select app.developer_ids_for_current_user());

  return query
  select u.id, u.unit_number, u.floor, u.type::text, u.bedrooms, u.area_sqm, u.availability,
         case when coalesce(v_show, false) then (
           select l.asking_price_baisa from public.unit_sale_listings l
            where l.unit_id = u.id and l.deleted_at is null
              and l.status in ('for_sale', 'under_offer')
            order by l.created_at desc limit 1
         ) end,
         (select max(g.created_at) from public.unit_availability_log g where g.unit_id = u.id)
    from public.units u
   where u.building_id = p_building_id
     and u.deleted_at is null
     and not app.is_income_source(u.type)
   order by u.floor nulls first, u.unit_number;
end
$fn$;

revoke all on function public.developer_grid(uuid) from public, anon;
grant execute on function public.developer_grid(uuid) to authenticated, service_role;

create or replace function public.developer_set_availability(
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
  v_unit      public.units;
  v_developer uuid;
  v_moved     boolean;
  v_listing   record;
  v_told      integer := 0;
begin
  if p_status is null or p_status not in ('available', 'reserved', 'sold') then
    raise exception 'availability is available, reserved or sold' using errcode = 'check_violation';
  end if;

  select * into v_unit from public.units
   where id = p_unit_id and deleted_at is null;
  if auth.uid() is null
     or v_unit.id is null
     or v_unit.building_id not in (select app.developer_building_ids()) then
    raise exception 'unit % is not in a building shared with this login', p_unit_id
      using errcode = 'insufficient_privilege';
  end if;
  if v_unit.sold_at is not null and p_status <> 'sold' then
    raise exception 'this unit was sold through the office and stays sold'
      using errcode = 'check_violation';
  end if;

  select d.id into v_developer
    from public.developers d
    join public.developer_buildings db on db.developer_id = d.id
   where db.building_id = v_unit.building_id
     and d.id in (select app.developer_ids_for_current_user())
   order by d.created_at
   limit 1;

  v_moved := app.record_availability(p_unit_id, p_status, 'developer', v_developer, p_note);
  if not v_moved then
    return;
  end if;

  -- The office hears about it at once: each open listing's agent (or, for a
  -- listing with none, the office's managers). A sale also takes the office's
  -- listing off the market — nobody goes on selling a sold flat.
  for v_listing in
    select l.id, l.agent_user_id, l.sale_number
      from public.unit_sale_listings l
     where l.unit_id = p_unit_id and l.org_id = v_unit.org_id
       and l.deleted_at is null and l.status in ('for_sale', 'under_offer')
  loop
    insert into public.notifications
      (org_id, user_id, type, title_en, title_ar, body_en, body_ar, entity_type, entity_id)
    select v_unit.org_id, r.id, 'availability_changed',
           'Developer marked ' || v_unit.unit_number || ' ' || p_status,
           'المطوّر غيّر حالة ' || v_unit.unit_number || ' إلى ' ||
             case p_status when 'sold' then 'مباعة' when 'reserved' then 'محجوزة' else 'متاحة' end,
           coalesce(nullif(btrim(coalesce(p_note, '')), ''), v_listing.sale_number),
           coalesce(nullif(btrim(coalesce(p_note, '')), ''), v_listing.sale_number),
           'unit', p_unit_id
      from public.users r
     where r.org_id = v_unit.org_id and r.is_active
       and (
         r.id = v_listing.agent_user_id
         or (v_listing.agent_user_id is null and exists (
               select 1 from public.user_product_roles upr
                where upr.user_id = r.id and upr.org_id = v_unit.org_id
                  and upr.product = 'property' and upr.role in ('owner', 'manager')))
       );
    get diagnostics v_told = row_count;

    if p_status = 'sold' then
      update public.unit_sale_listings
         set status = 'withdrawn', updated_at = now()
       where id = v_listing.id;
    end if;
  end loop;
end
$fn$;

revoke all on function public.developer_set_availability(uuid, text, text) from public, anon;
grant execute on function public.developer_set_availability(uuid, text, text) to authenticated, service_role;

create or replace function public.developer_recent_changes(p_building_id uuid)
returns table (
  unit_number     text,
  from_status     text,
  to_status       text,
  changed_by_kind text,
  changed_by_name text,
  note            text,
  created_at      timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
begin
  if auth.uid() is null
     or p_building_id is null
     or p_building_id not in (select app.developer_building_ids()) then
    raise exception 'building % is not shared with this login', p_building_id
      using errcode = 'insufficient_privilege';
  end if;

  return query
  select u.unit_number, g.from_status, g.to_status, g.changed_by_kind,
         coalesce(
           (select su.name from public.users su where su.id = g.changed_by),
           (select m.name from public.developer_members m
             where m.portal_user_id = g.changed_by and m.developer_id = g.developer_id limit 1),
           (select d.name_en from public.developers d where d.id = g.developer_id)
         ),
         g.note, g.created_at
    from public.unit_availability_log g
    join public.units u on u.id = g.unit_id
   where u.building_id = p_building_id
   order by g.created_at desc
   limit 100;
end
$fn$;

revoke all on function public.developer_recent_changes(uuid) from public, anon;
grant execute on function public.developer_recent_changes(uuid) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  4. The developer's login is an invitation like every portal login
-- ═══════════════════════════════════════════════════════════════════════════

-- 0006's function, with developer_portal a property invitation like the other
-- two portals (so only a property manager may issue one).
create or replace function app.invitation_product(p_role public.invitation_role)
  returns public.product
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case p_role::text
           when 'owner_portal'     then 'property'::public.product
           when 'tenant_portal'    then 'property'::public.product
           when 'developer_portal' then 'property'::public.product
           else null::public.product
         end
$fn$;

-- 0006's function, with the developer branch: the invitation points at one of
-- the caller's own office's developers.
create or replace function app.invitation_link_valid(
  p_role      public.invitation_role,
  p_entity_id uuid,
  p_product   public.product
) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select case p_role::text
    when 'owner_portal' then app.can_reach_invitation(p_role, p_product) and exists (
      select 1 from public.owners o
       where o.id = p_entity_id
         and o.org_id = app.current_org_id()
         and o.deleted_at is null
    )
    when 'tenant_portal' then app.can_reach_invitation(p_role, p_product) and exists (
      select 1 from public.tenants t
       where t.id = p_entity_id
         and t.org_id = app.current_org_id()
         and t.deleted_at is null
    )
    when 'developer_portal' then app.can_reach_invitation(p_role, p_product) and exists (
      select 1 from public.developers d
       where d.id = p_entity_id
         and d.org_id = app.current_org_id()
         and d.deleted_at is null
    )
    else p_entity_id is null
  end
$fn$;

-- 0041's function, with ONE new branch: a developer_portal invitation adds a
-- login for the developer it points at. Every guard 0006 and 0041 shipped —
-- email binding, row lock, subscription and product locks, the owner
-- provenance check, the no-eviction rules — is kept byte for byte, and the
-- tenant branch is now named rather than reached by "anything else".
create or replace function public.accept_invitation(
  p_token_hash text,
  p_user_id    uuid,
  p_name       text default null
) returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_inv        public.invitations;
  v_auth_email text;
  v_holder     uuid;
begin
  if coalesce(auth.role(), '') in ('anon', 'authenticated')
     or current_user in ('anon', 'authenticated') then
    raise exception 'accept_invitation runs server-side, never from a client token'
      using errcode = 'insufficient_privilege';
  end if;

  if p_token_hash is null or btrim(p_token_hash) = '' or p_user_id is null then
    raise exception 'accept_invitation needs a token and an identity'
      using errcode = 'check_violation';
  end if;

  select * into v_inv
    from public.invitations i
   where i.token_hash = p_token_hash
     and i.accepted_at is null
     and i.revoked_at is null
     and i.expires_at > now()
     for update;

  if v_inv.id is null then
    raise exception 'no open invitation for that token'
      using errcode = 'invalid_authorization_specification';
  end if;

  select au.email into v_auth_email from auth.users au where au.id = p_user_id;
  if not found then
    raise exception 'no such identity %', p_user_id using errcode = 'foreign_key_violation';
  end if;

  if v_inv.email is null or btrim(v_inv.email) = '' then
    raise exception 'this invitation names no email address, so nothing can be bound to it'
      using errcode = 'invalid_authorization_specification';
  end if;

  if v_auth_email is null
     or lower(btrim(v_auth_email)) <> lower(btrim(v_inv.email)) then
    raise exception 'this invitation was addressed to somebody else'
      using errcode = 'invalid_authorization_specification';
  end if;

  if not exists (
    select 1 from public.organizations o
     where o.id = v_inv.org_id
       and o.subscription_status not in ('read_only', 'cancelled')
  ) then
    raise exception 'this organisation may not be written to'
      using errcode = 'insufficient_privilege';
  end if;

  if app.invitation_product(v_inv.role) is not null and not exists (
    select 1 from public.org_products op
     where op.org_id = v_inv.org_id
       and op.product = app.invitation_product(v_inv.role)
       and op.status not in ('read_only', 'cancelled')
  ) then
    raise exception 'this product may not be written to'
      using errcode = 'insufficient_privilege';
  end if;

  if v_inv.role in ('manager', 'staff', 'owner') then
    insert into public.users (id, org_id, name, email, phone)
    values (
      p_user_id,
      v_inv.org_id,
      coalesce(nullif(btrim(p_name), ''), v_inv.email, v_inv.phone, 'New member'),
      v_inv.email,
      v_inv.phone
    )
    on conflict (id) do nothing;

    if not exists (
      select 1 from public.users u where u.id = p_user_id and u.org_id = v_inv.org_id
    ) then
      raise exception 'identity % already belongs to another organisation', p_user_id
        using errcode = 'unique_violation';
    end if;

    if v_inv.role = 'owner' then
      if v_inv.product is not null or v_inv.invited_by is not null then
        raise exception 'an owner invitation is minted by provisioning alone'
          using errcode = 'insufficient_privilege';
      end if;

      insert into public.user_product_roles (org_id, user_id, product, role)
      values (v_inv.org_id, p_user_id, 'property', 'owner')
      on conflict (org_id, user_id, product) do nothing;
    end if;

  elsif v_inv.role = 'owner_portal' then
    select o.portal_user_id into v_holder
      from public.owners o
     where o.id = v_inv.linked_entity_id
       and o.org_id = v_inv.org_id
       and o.deleted_at is null
       for update;
    if not found then
      raise exception 'the landlord this invitation points at is gone'
        using errcode = 'foreign_key_violation';
    end if;
    if v_holder is not null and v_holder <> p_user_id then
      raise exception 'this landlord already has a portal identity; revoke it before re-inviting'
        using errcode = 'unique_violation';
    end if;

    update public.owners
       set portal_user_id = p_user_id
     where id = v_inv.linked_entity_id;

  elsif v_inv.role::text = 'developer_portal' then
    -- 0062: a developer may have several logins (one per person on site), so
    -- accepting ADDS one — it never replaces another person's. The same
    -- identity accepting twice is a no-op.
    perform 1
      from public.developers d
     where d.id = v_inv.linked_entity_id
       and d.org_id = v_inv.org_id
       and d.deleted_at is null
       for update;
    if not found then
      raise exception 'the developer this invitation points at is gone'
        using errcode = 'foreign_key_violation';
    end if;

    insert into public.developer_members (org_id, developer_id, portal_user_id, email, name)
    values (
      v_inv.org_id,
      v_inv.linked_entity_id,
      p_user_id,
      v_inv.email,
      coalesce(nullif(btrim(p_name), ''), v_inv.email)
    )
    on conflict (developer_id, portal_user_id) do nothing;

  elsif v_inv.role = 'tenant_portal' then
    select t.portal_user_id into v_holder
      from public.tenants t
     where t.id = v_inv.linked_entity_id
       and t.org_id = v_inv.org_id
       and t.deleted_at is null
       for update;
    if not found then
      raise exception 'the tenant this invitation points at is gone'
        using errcode = 'foreign_key_violation';
    end if;
    if v_holder is not null and v_holder <> p_user_id then
      raise exception 'this tenant already has a portal identity; revoke it before re-inviting'
        using errcode = 'unique_violation';
    end if;

    update public.tenants
       set portal_user_id = p_user_id
     where id = v_inv.linked_entity_id;

  else
    raise exception 'an invitation of kind % cannot be accepted', v_inv.role
      using errcode = 'check_violation';
  end if;

  update public.invitations set accepted_at = now() where id = v_inv.id;

  return v_inv.org_id;
end
$fn$;

revoke all on function public.accept_invitation(text, uuid, text) from public, anon, authenticated;
grant execute on function public.accept_invitation(text, uuid, text) to service_role;

select public.install_updated_at_triggers();
select public.assert_security_invariants();
