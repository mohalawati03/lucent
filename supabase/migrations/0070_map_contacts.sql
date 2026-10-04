-- 0070_map_contacts.sql
--
-- MANY CONTACTS PER PIN (founder, 2026-10-04): "some offices have multiple
-- contacts or email too, and buildings have the same — so when adding I can
-- add multiple." A building or an office now carries any number of contacts,
-- each with a name, a role, two phones, an email and a note. The sign's own
-- numbers (sign_phone / sign_phone_2, an office's phone / phone_2) stay what
-- they were: the number on the board. Contacts are the people behind it.
--
-- Every number a pin holds now counts everywhere a number counts:
--   • the "has a number" flag and filter (فيه رقم فقط), the cluster counts and
--     the coverage table — through contact_phone_count, kept on the pin by
--     trigger so the 50,000-pin viewport never joins a second table;
--   • the status machine — a contact saved on a no-number pin moves it to the
--     call list, exactly as a sign number does (and the move is a visit);
--   • the same-owner link — one number on several buildings (or on an office
--     and the buildings it manages) is one owner, whichever field it is in;
--   • search — a contact's name, number or email finds the pin;
--   • conversion to a prospect — reached by a contact's number or email when
--     the sign has none, with every contact carried into the notes.
-- Quick capture stays keyboard-free: its extra numbers arrive as contacts.
--
-- Same rules as 0067: Lucent's admin only, no org_id, definer writes gated on
-- app.require_affiliate_admin, idempotent by the phone's own ids.

-- ═══════════════════════════════════════════════════════════════════════════
--  1. The contacts
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.map_contacts (
  id           uuid primary key,
  building_id  uuid references public.map_buildings(id) on delete cascade,
  office_id    uuid references public.map_offices(id) on delete cascade,
  name         text check (name is null or char_length(name) <= 200),
  role         text not null default 'unknown'
                 check (role in ('owner', 'office', 'agent', 'caretaker', 'manager', 'other', 'unknown')),
  phone        text check (phone is null or char_length(phone) <= 40),
  phone_2      text check (phone_2 is null or char_length(phone_2) <= 40),
  email        text check (email is null or (char_length(email) <= 320
                                             and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  notes        text check (notes is null or char_length(notes) <= 1000),
  phone_norm   text generated always as (
                 nullif(right(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), 8), '')
               ) stored,
  phone_2_norm text generated always as (
                 nullif(right(regexp_replace(coalesce(phone_2, ''), '[^0-9]', '', 'g'), 8), '')
               ) stored,
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  constraint map_contacts_one_subject check ((building_id is null) <> (office_id is null)),
  constraint map_contacts_something check (name is not null or phone is not null
                                           or phone_2 is not null or email is not null)
);

create index if not exists map_contacts_building_idx
  on public.map_contacts (building_id, created_at) where deleted_at is null;
create index if not exists map_contacts_office_idx
  on public.map_contacts (office_id, created_at) where deleted_at is null;
create index if not exists map_contacts_phone_idx
  on public.map_contacts (phone_norm) where phone_norm is not null and deleted_at is null;
create index if not exists map_contacts_phone_2_idx
  on public.map_contacts (phone_2_norm) where phone_2_norm is not null and deleted_at is null;

alter table public.map_contacts enable row level security;
alter table public.map_contacts force row level security;
drop policy if exists map_contacts_platform_select on public.map_contacts;
create policy map_contacts_platform_select on public.map_contacts
  for select to authenticated using (app.is_platform_admin());

revoke all on public.map_contacts from anon, authenticated;
grant select (id, building_id, office_id, name, role, phone, phone_2, email, notes, phone_norm,
              phone_2_norm, created_by, created_at, updated_at, deleted_at)
  on public.map_contacts to authenticated;
grant all on public.map_contacts to service_role;

-- How many of a pin's live contacts carry a number, kept on the pin itself so
-- the viewport's "has a number" stays a column read at 50,000 pins.
alter table public.map_buildings add column if not exists contact_phone_count integer not null default 0;
alter table public.map_offices add column if not exists contact_phone_count integer not null default 0;
grant select (contact_phone_count) on public.map_buildings to authenticated;
grant select (contact_phone_count) on public.map_offices to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
--  2. Keeping the pin in step with its contacts
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function app.map_contacts_sync() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_building uuid;
  v_office   uuid;
  pass       integer;
begin
  -- the old parent and the new one (a contact never moves, but be exact)
  for pass in 1 .. 2 loop
    if pass = 1 and tg_op in ('UPDATE', 'DELETE') then
      v_building := old.building_id;
      v_office := old.office_id;
    elsif pass = 2 and tg_op in ('INSERT', 'UPDATE') then
      v_building := new.building_id;
      v_office := new.office_id;
    else
      continue;
    end if;

    if v_building is not null then
      update public.map_buildings b
         set contact_phone_count = (select count(*) from public.map_contacts c
                                     where c.building_id = v_building and c.deleted_at is null
                                       and (c.phone_norm is not null or c.phone_2_norm is not null)),
             -- a contact is contact information: the pin leaves the research list
             status = case when b.status = 'no_contact_info'
                             and exists (select 1 from public.map_contacts c
                                          where c.building_id = v_building and c.deleted_at is null)
                           then 'not_contacted' else b.status end
       where b.id = v_building;
    end if;
    if v_office is not null then
      update public.map_offices o
         set contact_phone_count = (select count(*) from public.map_contacts c
                                     where c.office_id = v_office and c.deleted_at is null
                                       and (c.phone_norm is not null or c.phone_2_norm is not null)),
             status = case when o.status = 'no_contact_info'
                             and exists (select 1 from public.map_contacts c
                                          where c.office_id = v_office and c.deleted_at is null)
                           then 'not_contacted' else o.status end
       where o.id = v_office;
    end if;
  end loop;
  return null;
end
$fn$;

revoke all on function app.map_contacts_sync() from public, anon, authenticated;

drop trigger if exists map_contacts_sync on public.map_contacts;
create trigger map_contacts_sync
  after insert or update or delete on public.map_contacts
  for each row execute function app.map_contacts_sync();

-- A list of contacts sent with a capture (quick capture's extra numbers):
-- each inserted once by its own id; malformed entries are skipped, never
-- allowed to lose the pin they arrived with.
create or replace function app.map_insert_contacts(p_building uuid, p_office uuid, p_contacts jsonb)
  returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  c       jsonb;
  v_email text;
  v_n     integer := 0;
  v_actor uuid := auth.uid();
begin
  if jsonb_typeof(p_contacts) is distinct from 'array' then
    return 0;
  end if;
  if v_actor is not null and not exists (select 1 from auth.users au where au.id = v_actor) then
    v_actor := null;
  end if;
  for c in select * from jsonb_array_elements(p_contacts) loop
    continue when jsonb_typeof(c) <> 'object' or (c ->> 'id') is null
               or (c ->> 'id') !~ '^[0-9a-fA-F-]{36}$';
    v_email := lower(app.map_text(c, 'email', 320));
    if v_email is not null and v_email !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
      v_email := null;
    end if;
    continue when app.map_text(c, 'name', 200) is null and app.map_text(c, 'phone', 40) is null
              and app.map_text(c, 'phone_2', 40) is null and v_email is null;
    insert into public.map_contacts (id, building_id, office_id, name, role, phone, phone_2, email, notes, created_by)
    values (
      (c ->> 'id')::uuid, p_building, p_office,
      app.map_text(c, 'name', 200),
      case when app.map_text(c, 'role', 20) in ('owner', 'office', 'agent', 'caretaker', 'manager', 'other')
           then app.map_text(c, 'role', 20) else 'unknown' end,
      app.map_text(c, 'phone', 40), app.map_text(c, 'phone_2', 40), v_email,
      app.map_text(c, 'notes', 1000), v_actor)
    on conflict (id) do nothing;
    if found then
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end
$fn$;

revoke all on function app.map_insert_contacts(uuid, uuid, jsonb) from public, anon, authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
--  3. The contact doors
-- ═══════════════════════════════════════════════════════════════════════════

-- Add or edit one contact: p = { id, building_id | office_id, name, role,
-- phone, phone_2, email, notes }. A resend changes nothing new; an edit
-- replaces the fields it sends. A contact never moves to another pin.
create or replace function public.map_contact_upsert(p jsonb)
  returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_id       uuid := (p ->> 'id')::uuid;
  v_building uuid := (nullif(p ->> 'building_id', ''))::uuid;
  v_office   uuid := (nullif(p ->> 'office_id', ''))::uuid;
  v_email    text := lower(app.map_text(p, 'email', 320));
  v_role     text := coalesce(app.map_text(p, 'role', 20), 'unknown');
  v_actor    uuid := auth.uid();
  v_existing public.map_contacts;
begin
  perform app.require_affiliate_admin(true);
  if v_id is null or ((v_building is null) = (v_office is null)) then
    raise exception 'a contact belongs to one building or one office' using errcode = 'check_violation';
  end if;
  if v_building is not null and not exists (select 1 from public.map_buildings where id = v_building and deleted_at is null)
     or v_office is not null and not exists (select 1 from public.map_offices where id = v_office and deleted_at is null) then
    raise exception 'that pin is not on the map' using errcode = 'foreign_key_violation';
  end if;
  if v_email is not null and v_email !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'that email address is not valid' using errcode = 'check_violation', hint = 'email';
  end if;
  if v_role not in ('owner', 'office', 'agent', 'caretaker', 'manager', 'other', 'unknown') then
    v_role := 'unknown';
  end if;
  if app.map_text(p, 'name', 200) is null and app.map_text(p, 'phone', 40) is null
     and app.map_text(p, 'phone_2', 40) is null and v_email is null then
    raise exception 'a contact needs a name, a number or an email' using errcode = 'check_violation', hint = 'empty';
  end if;

  select * into v_existing from public.map_contacts where id = v_id;
  if v_existing.id is not null
     and (v_existing.building_id is distinct from v_building or v_existing.office_id is distinct from v_office) then
    raise exception 'a contact cannot move to another pin' using errcode = 'check_violation';
  end if;

  if v_actor is not null and not exists (select 1 from auth.users au where au.id = v_actor) then
    v_actor := null;
  end if;

  insert into public.map_contacts (id, building_id, office_id, name, role, phone, phone_2, email, notes, created_by)
  values (v_id, v_building, v_office, app.map_text(p, 'name', 200), v_role,
          app.map_text(p, 'phone', 40), app.map_text(p, 'phone_2', 40), v_email,
          app.map_text(p, 'notes', 1000), v_actor)
  on conflict (id) do update
    set name = excluded.name, role = excluded.role, phone = excluded.phone,
        phone_2 = excluded.phone_2, email = excluded.email, notes = excluded.notes,
        updated_at = now();

  return jsonb_build_object('id', v_id);
end
$fn$;

revoke all on function public.map_contact_upsert(jsonb) from public, anon;
grant execute on function public.map_contact_upsert(jsonb) to authenticated, service_role;

-- Off the pin (kept, never erased: the survey is a record).
create or replace function public.map_contact_delete(p_id uuid)
  returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
begin
  perform app.require_affiliate_admin(true);
  update public.map_contacts set deleted_at = now(), updated_at = now()
   where id = p_id and deleted_at is null;
end
$fn$;

revoke all on function public.map_contact_delete(uuid) from public, anon;
grant execute on function public.map_contact_delete(uuid) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  4. Reading the map: a contact's number counts as a number
-- ═══════════════════════════════════════════════════════════════════════════

-- Restated by 0070: a contact's number is "a number" too (the ring, the
-- filter and the cluster counts read contact_phone_count beside the sign).
--
-- The viewport. Zoom is the standard web-map zoom (256-pixel tiles; MapLibre's
-- own zoom plus one). Below 15: clusters on a zoom-scaled grid of about 64
-- screen pixels a cell, snapped here — the count, the centroid, the status
-- mix, and for a cell holding a single pin that pin itself, so a lone building
-- never shows as a "1". From 15: the pins, at most 500 buildings (largest
-- first) and 200 offices. Filters, all optional: status[], quality[], offers[],
-- kind[], governorate, wilayat, area, has_shops, has_phone ("فيه رقم فقط"),
-- units_min, units_max, needs_review, overdue, offices (false hides them).
create or replace function public.map_viewport(
  p_west    double precision,
  p_south   double precision,
  p_east    double precision,
  p_north   double precision,
  p_zoom    integer,
  p_filters jsonb default '{}'::jsonb
) returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  f           jsonb := coalesce(p_filters, '{}'::jsonb);
  v_status    text[] := case when jsonb_typeof(f -> 'status') = 'array'
                              and jsonb_array_length(f -> 'status') > 0
                              then array(select jsonb_array_elements_text(f -> 'status')) end;
  v_quality   text[] := case when jsonb_typeof(f -> 'quality') = 'array'
                              and jsonb_array_length(f -> 'quality') > 0
                              then array(select jsonb_array_elements_text(f -> 'quality')) end;
  v_offers    text[] := case when jsonb_typeof(f -> 'offers') = 'array'
                              and jsonb_array_length(f -> 'offers') > 0
                              then array(select jsonb_array_elements_text(f -> 'offers')) end;
  v_kind      text[] := case when jsonb_typeof(f -> 'kind') = 'array'
                              and jsonb_array_length(f -> 'kind') > 0
                              then array(select jsonb_array_elements_text(f -> 'kind')) end;
  v_gov       text := nullif(f ->> 'governorate', '');
  v_wil       text := nullif(f ->> 'wilayat', '');
  v_area      text := nullif(f ->> 'area', '');
  v_shops     boolean := case when f ->> 'has_shops' in ('true', 'false') then (f ->> 'has_shops')::boolean end;
  v_phone     boolean := case when f ->> 'has_phone' in ('true', 'false') then (f ->> 'has_phone')::boolean end;
  v_umin      integer := case when f ->> 'units_min' ~ '^\d{1,6}$' then (f ->> 'units_min')::integer end;
  v_umax      integer := case when f ->> 'units_max' ~ '^\d{1,6}$' then (f ->> 'units_max')::integer end;
  v_review    boolean := case when f ->> 'needs_review' in ('true', 'false') then (f ->> 'needs_review')::boolean end;
  v_overdue   boolean := coalesce(f ->> 'overdue' = 'true', false);
  -- an office has no kind, offers, shops, units or review: filtering on any of those hides offices
  v_offices   boolean := coalesce(f ->> 'offices', 'true') <> 'false'
                         and v_offers is null and v_kind is null and v_shops is null
                         and v_umin is null and v_umax is null and v_review is null;
  v_today     date := (now() at time zone 'Asia/Muscat')::date;
  v_cell      double precision;
  v_items     jsonb;
  v_truncated boolean := false;
begin
  perform app.require_affiliate_admin(false);

  if p_west is null or p_south is null or p_east is null or p_north is null then
    return jsonb_build_object('mode', 'clusters', 'items', '[]'::jsonb);
  end if;

  if coalesce(p_zoom, 0) >= 15 then
    with b as (
      select m.id, m.lat, m.lng, m.status, m.kind, m.name, m.sign_present, m.units_estimate,
             (m.sign_phone_norm is not null or m.contact_phone_count > 0) as has_phone, m.needs_review
        from public.map_buildings m
       where m.deleted_at is null
         and m.lat between p_south and p_north
         and m.lng between p_west and p_east
         and (v_status is null or m.status = any(v_status))
         and (v_quality is null or m.quality = any(v_quality))
         and (v_offers is null or m.offers = any(v_offers))
         and (v_kind is null or m.kind = any(v_kind))
         and (v_gov is null or m.governorate = v_gov)
         and (v_wil is null or m.wilayat = v_wil)
         and (v_area is null or m.area = v_area)
         and (v_shops is null or coalesce(m.has_shops, false) = v_shops)
         and (v_phone is null or (m.sign_phone_norm is not null or m.contact_phone_count > 0) = v_phone)
         and (v_umin is null or m.units_estimate >= v_umin)
         and (v_umax is null or m.units_estimate <= v_umax)
         and (v_review is null or m.needs_review = v_review)
         and (not v_overdue or m.next_action_date < v_today)
       order by m.units_estimate desc nulls last, m.id
       limit 501
    ),
    o as (
      select m.id, m.lat, m.lng, m.status, m.name, (m.phone_norm is not null or m.contact_phone_count > 0) as has_phone
        from public.map_offices m
       where v_offices
         and m.deleted_at is null
         and m.lat between p_south and p_north
         and m.lng between p_west and p_east
         and (v_status is null or m.status = any(v_status))
         and (v_quality is null or m.quality = any(v_quality))
         and (v_gov is null or m.governorate = v_gov)
         and (v_wil is null or m.wilayat = v_wil)
         and (v_area is null or m.area = v_area)
         and (v_phone is null or (m.phone_norm is not null or m.contact_phone_count > 0) = v_phone)
         and (not v_overdue or m.next_action_date < v_today)
       order by m.id
       limit 200
    )
    select coalesce((select jsonb_agg(jsonb_build_object(
                       't', 'b', 'id', b5.id, 'lat', b5.lat, 'lng', b5.lng, 's', b5.status,
                       'k', b5.kind, 'n', b5.name, 'sp', b5.sign_present, 'ph', b5.has_phone,
                       'u', b5.units_estimate, 'r', b5.needs_review))
                       from (select * from b order by units_estimate desc nulls last, id limit 500) b5),
                    '[]'::jsonb)
           || coalesce((select jsonb_agg(jsonb_build_object(
                          't', 'o', 'id', o.id, 'lat', o.lat, 'lng', o.lng, 's', o.status,
                          'n', o.name, 'ph', o.has_phone))
                          from o), '[]'::jsonb),
           (select count(*) > 500 from b)
      into v_items, v_truncated;

    return jsonb_build_object('mode', 'pins', 'items', v_items, 'truncated', v_truncated);
  end if;

  -- 360° over 2^zoom tiles of 256px, a quarter tile: about 64px a cell
  v_cell := 360.0 / power(2, greatest(coalesce(p_zoom, 0), 1)) / 4.0;

  select coalesce(jsonb_agg(
           case when c.n = 1 then jsonb_build_object(
                  't', c.only_t, 'id', c.only_id, 'lat', c.clat, 'lng', c.clng, 's', c.only_s,
                  'k', c.only_k, 'sp', c.any_sign, 'ph', c.with_phone > 0, 'u', c.units_one,
                  'r', c.any_review)
                else jsonb_build_object(
                  't', 'c', 'lat', c.clat, 'lng', c.clng, 'count', c.n, 'phone', c.with_phone,
                  'offices', c.offices, 'units', c.units, 'st', c.statuses)
           end), '[]'::jsonb)
    into v_items
    from (
      select avg(p.lat) as clat, avg(p.lng) as clng, count(*) as n,
             count(*) filter (where p.has_phone) as with_phone,
             count(*) filter (where p.t = 'o') as offices,
             coalesce(sum(p.units), 0) as units,
             min(p.units) as units_one,
             min(p.t) as only_t,
             min(p.id::text) as only_id,
             min(p.status) as only_s,
             min(p.kind) as only_k,
             bool_or(p.sign_present) as any_sign,
             bool_or(p.needs_review) as any_review,
             jsonb_strip_nulls(jsonb_build_object(
               'no_contact_info',      nullif(count(*) filter (where p.status = 'no_contact_info'), 0),
               'not_contacted',        nullif(count(*) filter (where p.status = 'not_contacted'), 0),
               'contacted_no_answer',  nullif(count(*) filter (where p.status = 'contacted_no_answer'), 0),
               'contacted_refused',    nullif(count(*) filter (where p.status = 'contacted_refused'), 0),
               'contacted_interested', nullif(count(*) filter (where p.status = 'contacted_interested'), 0),
               'meeting_booked',       nullif(count(*) filter (where p.status = 'meeting_booked'), 0),
               'client',               nullif(count(*) filter (where p.status = 'client'), 0),
               'not_relevant',         nullif(count(*) filter (where p.status = 'not_relevant'), 0)
             )) as statuses
        from (
          select 'b'::text as t, m.id, m.lat, m.lng, m.status, m.kind, m.sign_present,
                 m.needs_review, (m.sign_phone_norm is not null or m.contact_phone_count > 0) as has_phone,
                 m.units_estimate as units
            from public.map_buildings m
           where m.deleted_at is null
             and m.lat between p_south and p_north
             and m.lng between p_west and p_east
             and (v_status is null or m.status = any(v_status))
             and (v_quality is null or m.quality = any(v_quality))
             and (v_offers is null or m.offers = any(v_offers))
             and (v_kind is null or m.kind = any(v_kind))
             and (v_gov is null or m.governorate = v_gov)
             and (v_wil is null or m.wilayat = v_wil)
             and (v_area is null or m.area = v_area)
             and (v_shops is null or coalesce(m.has_shops, false) = v_shops)
             and (v_phone is null or (m.sign_phone_norm is not null or m.contact_phone_count > 0) = v_phone)
             and (v_umin is null or m.units_estimate >= v_umin)
             and (v_umax is null or m.units_estimate <= v_umax)
             and (v_review is null or m.needs_review = v_review)
             and (not v_overdue or m.next_action_date < v_today)
          union all
          select 'o', m.id, m.lat, m.lng, m.status, null, null, false,
                 (m.phone_norm is not null or m.contact_phone_count > 0), null
            from public.map_offices m
           where v_offices
             and m.deleted_at is null
             and m.lat between p_south and p_north
             and m.lng between p_west and p_east
             and (v_status is null or m.status = any(v_status))
             and (v_quality is null or m.quality = any(v_quality))
             and (v_gov is null or m.governorate = v_gov)
             and (v_wil is null or m.wilayat = v_wil)
             and (v_area is null or m.area = v_area)
             and (v_phone is null or (m.phone_norm is not null or m.contact_phone_count > 0) = v_phone)
             and (not v_overdue or m.next_action_date < v_today)
        ) p
       group by floor(p.lng / v_cell), floor(p.lat / v_cell)
    ) c;

  return jsonb_build_object('mode', 'clusters', 'items', v_items, 'cell', v_cell);
end
$fn$;

revoke all on function public.map_viewport(double precision, double precision, double precision, double precision, integer, jsonb) from public, anon;
grant execute on function public.map_viewport(double precision, double precision, double precision, double precision, integer, jsonb) to authenticated, service_role;

-- Coverage, per governorate, wilayat and area: pinned, Heather (no number),
-- with a number, contacted, clients, not yet contacted, and the units.
create or replace function public.map_coverage()
  returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
begin
  perform app.require_affiliate_admin(false);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'governorate', governorate, 'wilayat', wilayat, 'area', area,
             'pinned', pinned, 'no_number', no_number, 'with_phone', with_phone,
             'contacted', contacted, 'clients', clients, 'not_contacted', not_contacted,
             'units', units)
           order by governorate nulls last, wilayat nulls last, pinned desc)
      from (
        select b.governorate, b.wilayat, b.area,
               count(*) as pinned,
               count(*) filter (where b.status = 'no_contact_info') as no_number,
               count(*) filter (where b.sign_phone_norm is not null or b.contact_phone_count > 0) as with_phone,
               count(*) filter (where b.status in ('contacted_no_answer', 'contacted_refused',
                                                   'contacted_interested', 'meeting_booked',
                                                   'client')) as contacted,
               count(*) filter (where b.status = 'client') as clients,
               count(*) filter (where b.status = 'not_contacted') as not_contacted,
               coalesce(sum(b.units_estimate), 0) as units
          from public.map_buildings b
         where b.deleted_at is null
         group by b.governorate, b.wilayat, b.area
      ) c
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.map_coverage() from public, anon;
grant execute on function public.map_coverage() to authenticated, service_role;

-- Route planning's candidates: the pins matching an area and filters, with
-- their numbers. The order (nearest neighbour from where the admin stands) is
-- the page's; this returns the set.
create or replace function public.map_route_candidates(p_filters jsonb default '{}'::jsonb, p_limit integer default 200)
  returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  f        jsonb := coalesce(p_filters, '{}'::jsonb);
  v_status text[] := case when jsonb_typeof(f -> 'status') = 'array'
                           then array(select jsonb_array_elements_text(f -> 'status')) end;
  v_gov    text := nullif(f ->> 'governorate', '');
  v_wil    text := nullif(f ->> 'wilayat', '');
  v_area   text := nullif(f ->> 'area', '');
  v_phone  boolean := (f ->> 'has_phone')::boolean;
begin
  perform app.require_affiliate_admin(false);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', b.id, 'lat', b.lat, 'lng', b.lng, 'name', b.name, 'status', b.status,
             'phone', coalesce(b.sign_phone, b.sign_phone_2,
                              (select coalesce(c.phone, c.phone_2) from public.map_contacts c
                                where c.building_id = b.id and c.deleted_at is null
                                  and coalesce(c.phone, c.phone_2) is not null
                                order by c.created_at limit 1)), 'area', b.area, 'units', b.units_estimate))
      from (select * from public.map_buildings m
             where m.deleted_at is null
               and (v_status is null or m.status = any(v_status))
               and (v_gov is null or m.governorate = v_gov)
               and (v_wil is null or m.wilayat = v_wil)
               and (v_area is null or m.area = v_area)
               and (v_phone is null or (m.sign_phone_norm is not null or m.contact_phone_count > 0) = v_phone)
             order by m.units_estimate desc nulls last
             limit least(greatest(coalesce(p_limit, 200), 1), 500)) b
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.map_route_candidates(jsonb, integer) from public, anon;
grant execute on function public.map_route_candidates(jsonb, integer) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  5. Detail, search, capture and conversion, with contacts
-- ═══════════════════════════════════════════════════════════════════════════

-- Every number a pin holds — its sign's and its contacts' — as 8-digit keys.
create or replace function app.map_pin_numbers(p_kind text, p_id uuid)
  returns text[]
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select coalesce(array_agg(distinct d) filter (where d is not null), '{}'::text[])
    from (
      select b.sign_phone_norm as d from public.map_buildings b where p_kind <> 'office' and b.id = p_id
      union all
      select b.sign_phone_2_norm from public.map_buildings b where p_kind <> 'office' and b.id = p_id
      union all
      select o.phone_norm from public.map_offices o where p_kind = 'office' and o.id = p_id
      union all
      select nullif(right(regexp_replace(coalesce(o.phone_2, ''), '[^0-9]', '', 'g'), 8), '')
        from public.map_offices o where p_kind = 'office' and o.id = p_id
      union all
      select c.phone_norm from public.map_contacts c
       where c.deleted_at is null
         and ((p_kind = 'office' and c.office_id = p_id) or (p_kind <> 'office' and c.building_id = p_id))
      union all
      select c.phone_2_norm from public.map_contacts c
       where c.deleted_at is null
         and ((p_kind = 'office' and c.office_id = p_id) or (p_kind <> 'office' and c.building_id = p_id))
    ) n
$fn$;

revoke all on function app.map_pin_numbers(text, uuid) from public, anon, authenticated;

-- One pin, whole: its fields, its contacts, its office, its visits, and every
-- other building or office carrying any of its numbers — one owner with five
-- buildings is worth far more than five separate pins, and an office whose
-- number is on a building's sign is the office that manages it.
create or replace function public.map_detail(p_kind text, p_id uuid)
  returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_row     jsonb;
  v_numbers text[];
begin
  perform app.require_affiliate_admin(false);
  if p_kind = 'office' then
    select to_jsonb(o) - 'phone_norm' into v_row
      from public.map_offices o where o.id = p_id and o.deleted_at is null;
  else
    select to_jsonb(b) - 'sign_phone_norm' - 'sign_phone_2_norm' into v_row
      from public.map_buildings b where b.id = p_id and b.deleted_at is null;
  end if;
  if v_row is null then
    return null;
  end if;
  v_numbers := app.map_pin_numbers(coalesce(p_kind, 'building'), p_id);

  return jsonb_build_object(
    'kind', coalesce(p_kind, 'building'),
    'row', v_row,
    'contacts', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'role', c.role, 'phone', c.phone,
                                          'phone_2', c.phone_2, 'email', c.email, 'notes', c.notes)
                       order by c.created_at)
        from public.map_contacts c
       where c.deleted_at is null
         and ((p_kind = 'office' and c.office_id = p_id) or (coalesce(p_kind, 'building') <> 'office' and c.building_id = p_id))
    ), '[]'::jsonb),
    'office', (select jsonb_build_object('id', o.id, 'name', o.name, 'phone', o.phone)
                 from public.map_offices o
                where o.id = (v_row ->> 'managed_by_office_id')::uuid and o.deleted_at is null),
    'visits', coalesce((
      select jsonb_agg(jsonb_build_object('id', v.id, 'kind', v.kind, 'occurred_at', v.occurred_at,
                                          'outcome', v.outcome, 'note', v.note)
                       order by v.occurred_at desc)
        from (select * from public.map_visits v
               where (p_kind = 'office' and v.office_id = p_id)
                  or (coalesce(p_kind, 'building') <> 'office' and v.building_id = p_id)
               order by v.occurred_at desc limit 50) v), '[]'::jsonb),
    'same_phone', case when cardinality(v_numbers) = 0 then '[]'::jsonb else coalesce((
      select jsonb_agg(x order by x ->> 'created_at')
        from (
          select jsonb_build_object('t', 'b', 'id', b.id, 'name', b.name, 'status', b.status,
                                    'area', b.area, 'units', b.units_estimate,
                                    'lat', b.lat, 'lng', b.lng, 'created_at', b.created_at) as x
            from public.map_buildings b
           where b.deleted_at is null
             and not (coalesce(p_kind, 'building') <> 'office' and b.id = p_id)
             and (b.sign_phone_norm = any(v_numbers) or b.sign_phone_2_norm = any(v_numbers)
                  or exists (select 1 from public.map_contacts c
                              where c.building_id = b.id and c.deleted_at is null
                                and (c.phone_norm = any(v_numbers) or c.phone_2_norm = any(v_numbers))))
          union all
          select jsonb_build_object('t', 'o', 'id', o.id, 'name', o.name, 'status', o.status,
                                    'area', o.area, 'units', null,
                                    'lat', o.lat, 'lng', o.lng, 'created_at', o.created_at)
            from public.map_offices o
           where o.deleted_at is null
             and not (p_kind = 'office' and o.id = p_id)
             and (o.phone_norm = any(v_numbers)
                  or exists (select 1 from public.map_contacts c
                              where c.office_id = o.id and c.deleted_at is null
                                and (c.phone_norm = any(v_numbers) or c.phone_2_norm = any(v_numbers))))
          limit 100
        ) s), '[]'::jsonb) end
  );
end
$fn$;

revoke all on function public.map_detail(text, uuid) from public, anon;
grant execute on function public.map_detail(text, uuid) to authenticated, service_role;

-- Search: a building's name, a phone number, an area, an office's name — and
-- now any contact's name, number or email.
create or replace function public.map_search(p_q text)
  returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_q      text := nullif(btrim(coalesce(p_q, '')), '');
  v_digits text := nullif(regexp_replace(
                     translate(coalesce(p_q, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '[^0-9]', '', 'g'), '');
  v_like   text;
  v_num    boolean;
begin
  perform app.require_affiliate_admin(false);
  if v_q is null or char_length(v_q) < 2 then
    return '[]'::jsonb;
  end if;
  v_like := '%' || replace(replace(v_q, '%', ''), '_', '') || '%';
  v_num := v_digits is not null and char_length(v_digits) >= 3;

  return coalesce((
    select jsonb_agg(x)
      from (
        (select jsonb_build_object('t', 'b', 'id', b.id, 'lat', b.lat, 'lng', b.lng,
                                   'name', b.name, 'area', b.area, 'wilayat', b.wilayat,
                                   'status', b.status, 'phone', b.sign_phone) as x
           from public.map_buildings b
          where b.deleted_at is null
            and (b.name ilike v_like or b.area ilike v_like or b.wilayat ilike v_like
                 or b.address_note ilike v_like or b.company_name ilike v_like
                 or b.contact_name ilike v_like
                 or (v_num and (b.sign_phone_norm like '%' || v_digits || '%'
                                or b.sign_phone_2_norm like '%' || v_digits || '%'))
                 or exists (select 1 from public.map_contacts c
                             where c.building_id = b.id and c.deleted_at is null
                               and (c.name ilike v_like or c.email ilike v_like
                                    or (v_num and (c.phone_norm like '%' || v_digits || '%'
                                                   or c.phone_2_norm like '%' || v_digits || '%')))))
          order by b.created_at desc
          limit 20)
        union all
        (select jsonb_build_object('t', 'o', 'id', o.id, 'lat', o.lat, 'lng', o.lng,
                                   'name', o.name, 'area', o.area, 'wilayat', o.wilayat,
                                   'status', o.status, 'phone', o.phone)
           from public.map_offices o
          where o.deleted_at is null
            and (o.name ilike v_like or o.area ilike v_like or o.contact_name ilike v_like
                 or (v_num and o.phone_norm like '%' || v_digits || '%')
                 or exists (select 1 from public.map_contacts c
                             where c.office_id = o.id and c.deleted_at is null
                               and (c.name ilike v_like or c.email ilike v_like
                                    or (v_num and (c.phone_norm like '%' || v_digits || '%'
                                                   or c.phone_2_norm like '%' || v_digits || '%')))))
          order by o.created_at desc
          limit 10)
      ) s
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.map_search(text) from public, anon;
grant execute on function public.map_search(text) to authenticated, service_role;

-- A capture: the pin, saved the moment GPS locks, with any contacts sent
-- alongside (quick capture's extra numbers). Sent again, it changes nothing.
-- Returns what is already pinned within 25 m — the phone asks "the same
-- building?" and never refuses the save — and how many other pins share
-- any of its numbers.
create or replace function public.map_capture_building(p jsonb)
  returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_id      uuid := coalesce((p ->> 'id')::uuid, gen_random_uuid());
  v_lat     double precision := (p ->> 'lat')::double precision;
  v_lng     double precision := (p ->> 'lng')::double precision;
  v_new     boolean;
  v_numbers text[];
begin
  perform app.require_affiliate_admin(true);
  if v_lat is null or v_lng is null then
    raise exception 'a pin needs its location' using errcode = 'check_violation';
  end if;

  insert into public.map_buildings (
    id, lat, lng, gps_accuracy_m, name, kind, offers, has_apartments, has_shops,
    has_offices, units_estimate, shops_estimate, floors, sign_present, sign_phone,
    sign_phone_2, sign_text, contact_name, contact_role, address_note, notes,
    capture_method, needs_review, created_by, created_at)
  values (
    v_id, v_lat, v_lng, (p ->> 'gps_accuracy_m')::real,
    app.map_text(p, 'name', 200),
    coalesce(app.map_text(p, 'kind', 40), 'unknown'),
    coalesce(app.map_text(p, 'offers', 20), 'unknown'),
    (p ->> 'has_apartments')::boolean, (p ->> 'has_shops')::boolean,
    (p ->> 'has_offices')::boolean,
    (p ->> 'units_estimate')::integer, (p ->> 'shops_estimate')::integer,
    (p ->> 'floors')::integer, (p ->> 'sign_present')::boolean,
    app.map_text(p, 'sign_phone', 40), app.map_text(p, 'sign_phone_2', 40),
    app.map_text(p, 'sign_text', 1000), app.map_text(p, 'contact_name', 200),
    app.map_text(p, 'contact_role', 20), app.map_text(p, 'address_note', 500),
    app.map_text(p, 'notes', 4000),
    coalesce(app.map_text(p, 'capture_method', 20), 'quick'),
    coalesce((p ->> 'needs_review')::boolean, false),
    auth.uid(),
    coalesce((p ->> 'captured_at')::timestamptz, now()))
  on conflict (id) do nothing;
  v_new := found;

  perform app.map_insert_contacts(v_id, null, p -> 'contacts');
  v_numbers := app.map_pin_numbers('building', v_id);

  return jsonb_build_object(
    'id', v_id,
    'created', v_new,
    'nearby', (select coalesce(jsonb_agg(n), '[]'::jsonb)
                 from jsonb_array_elements(public.map_nearby(v_lat, v_lng, 25)) n
                where n ->> 'id' <> v_id::text),
    -- one number on several buildings is one owner: say how many others carry it
    'same_phone', case when cardinality(v_numbers) = 0 then 0 else (
      select count(*)
        from public.map_buildings x
       where x.id <> v_id and x.deleted_at is null
         and (x.sign_phone_norm = any(v_numbers) or x.sign_phone_2_norm = any(v_numbers)
              or exists (select 1 from public.map_contacts c
                          where c.building_id = x.id and c.deleted_at is null
                            and (c.phone_norm = any(v_numbers) or c.phone_2_norm = any(v_numbers))))) end);
end
$fn$;

revoke all on function public.map_capture_building(jsonb) from public, anon;
grant execute on function public.map_capture_building(jsonb) to authenticated, service_role;

-- An office: a real estate shopfront (square pin, the highest-value find),
-- with any contacts sent alongside.
create or replace function public.map_capture_office(p jsonb)
  returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_id  uuid := coalesce((p ->> 'id')::uuid, gen_random_uuid());
  v_lat double precision := (p ->> 'lat')::double precision;
  v_lng double precision := (p ->> 'lng')::double precision;
  v_new boolean;
begin
  perform app.require_affiliate_admin(true);
  if v_lat is null or v_lng is null then
    raise exception 'a pin needs its location' using errcode = 'check_violation';
  end if;
  insert into public.map_offices (
    id, lat, lng, gps_accuracy_m, name, phone, phone_2, contact_name, address_note,
    business_type, buildings_claimed, notes, created_by, created_at)
  values (
    v_id, v_lat, v_lng, (p ->> 'gps_accuracy_m')::real,
    app.map_text(p, 'name', 200), app.map_text(p, 'phone', 40), app.map_text(p, 'phone_2', 40),
    app.map_text(p, 'contact_name', 200), app.map_text(p, 'address_note', 500),
    coalesce(app.map_text(p, 'business_type', 20), 'unknown'),
    (p ->> 'buildings_claimed')::integer, app.map_text(p, 'notes', 4000),
    auth.uid(), coalesce((p ->> 'captured_at')::timestamptz, now()))
  on conflict (id) do nothing;
  v_new := found;
  perform app.map_insert_contacts(null, v_id, p -> 'contacts');
  return jsonb_build_object('id', v_id, 'created', v_new);
end
$fn$;

revoke all on function public.map_capture_office(jsonb) from public, anon;
grant execute on function public.map_capture_office(jsonb) to authenticated, service_role;

-- A pin becomes a lead with nothing retyped: reached by the sign's number,
-- or else by a contact's number or email. A number already in the pipeline is
-- one owner, not a second prospect: the pin joins that prospect and its notes
-- gain the building. Every contact rides into the notes. Returns { id, linked }.
create or replace function public.map_convert_to_prospect(p_kind text, p_id uuid)
  returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_prospect uuid;
  v_linked   boolean := false;
  v_phone    text;
  v_email    text;
  v_person   text;
  v_label    text;
  v_people   text;
  b          public.map_buildings;
  o          public.map_offices;
begin
  perform app.require_affiliate_admin(true);

  if p_kind = 'office' then
    select * into o from public.map_offices where id = p_id and deleted_at is null for update;
    if o.id is null then
      raise exception 'office % is not on the map', p_id using errcode = 'foreign_key_violation';
    end if;
    if o.prospect_id is not null then
      return jsonb_build_object('id', o.prospect_id, 'linked', true);
    end if;
    v_phone := coalesce(o.phone, o.phone_2);
    v_label := concat_ws(' — ', coalesce(o.name, 'مكتب عقاري'), coalesce(o.area, o.wilayat));
  else
    select * into b from public.map_buildings where id = p_id and deleted_at is null for update;
    if b.id is null then
      raise exception 'pin % is not on the map', p_id using errcode = 'foreign_key_violation';
    end if;
    if b.prospect_id is not null then
      return jsonb_build_object('id', b.prospect_id, 'linked', true);
    end if;
    v_phone := coalesce(b.sign_phone, b.sign_phone_2);
    v_label := concat_ws(' — ', coalesce(b.name, 'مبنى بدون اسم'), coalesce(b.area, b.wilayat),
                         case when b.units_estimate is not null then b.units_estimate || ' وحدة' end);
  end if;

  -- the pin's contacts: the first number and the first email, the first
  -- name, and everyone listed for the notes
  select coalesce(v_phone, (array_agg(coalesce(c.phone, c.phone_2) order by c.created_at)
                              filter (where coalesce(c.phone, c.phone_2) is not null))[1]),
         (array_agg(c.email order by c.created_at) filter (where c.email is not null))[1],
         (array_agg(c.name order by c.created_at) filter (where c.name is not null))[1],
         string_agg(concat_ws(' · ', c.name, nullif(c.role, 'unknown'), c.phone, c.phone_2, c.email),
                    E'\n' order by c.created_at)
    into v_phone, v_email, v_person, v_people
    from public.map_contacts c
   where c.deleted_at is null
     and ((p_kind = 'office' and c.office_id = p_id) or (coalesce(p_kind, 'building') <> 'office' and c.building_id = p_id));

  if v_phone is null and v_email is null then
    raise exception 'a prospect needs a number or an email to reach' using errcode = 'check_violation', hint = 'no_phone';
  end if;

  if v_phone is not null and char_length(app.phone_digits(v_phone)) >= 7 then
    select p.id into v_prospect
      from public.prospects p
     where p.phone is not null
       and app.phone_digits(p.phone) = app.phone_digits(v_phone)
     order by p.created_at
     limit 1;
  end if;
  if v_prospect is null and v_email is not null then
    select p.id into v_prospect from public.prospects p where lower(p.email) = v_email order by p.created_at limit 1;
  end if;

  if v_prospect is not null then
    v_linked := true;
    update public.prospects
       set notes = left(concat_ws(E'\n', notes, '+ ' || v_label), 4000)
     where id = v_prospect;
  elsif p_kind = 'office' then
    insert into public.prospects
      (name, office_name, phone, email, area, unit_count, interest, source, stage, next_action_date, notes, locale)
    values (
      coalesce(o.contact_name, v_person, o.name, 'مكتب عقاري'), o.name, v_phone, v_email,
      left(coalesce(o.area, o.wilayat), 120), o.buildings_claimed,
      case o.business_type when 'rental' then 'rental' when 'sales' then 'sales'
                           when 'both' then 'both' end,
      'field_map', 'lead', (now() at time zone 'Asia/Muscat')::date + 1,
      left(concat_ws(E'\n', v_label, o.address_note, o.notes, v_people), 4000), 'ar')
    returning id into v_prospect;
  else
    insert into public.prospects
      (name, office_name, phone, email, area, unit_count, interest, source, stage, next_action_date, notes, locale)
    values (
      coalesce(b.contact_name, v_person, b.company_name, b.name, 'مبنى بدون اسم'), b.company_name, v_phone, v_email,
      left(coalesce(b.area, b.wilayat), 120), b.units_estimate,
      case b.offers when 'rent' then 'rental' when 'sale' then 'sales' when 'both' then 'both' end,
      'field_map', 'lead', (now() at time zone 'Asia/Muscat')::date + 1,
      left(concat_ws(E'\n', v_label, b.address_note, b.sign_text, b.notes, v_people), 4000), 'ar')
    returning id into v_prospect;
  end if;

  if p_kind = 'office' then
    update public.map_offices set prospect_id = v_prospect, updated_at = now() where id = p_id;
  else
    update public.map_buildings set prospect_id = v_prospect, updated_at = now() where id = p_id;
  end if;
  return jsonb_build_object('id', v_prospect, 'linked', v_linked);
end
$fn$;

revoke all on function public.map_convert_to_prospect(text, uuid) from public, anon;
grant execute on function public.map_convert_to_prospect(text, uuid) to authenticated, service_role;

select public.install_updated_at_triggers();
select public.assert_security_invariants();
