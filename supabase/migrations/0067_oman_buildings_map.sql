-- 0067_oman_buildings_map.sql
--
-- THE OMAN BUILDINGS MAP (founder, 2026-10-04): Lucent's own field survey of
-- every building the founder drives past — rental and sale stock across Oman,
-- and the core prospecting asset of the business. Platform admin only; no
-- organisation owns a row here, so there is no org_id anywhere in it.
--
-- Built for 50,000+ pins from the first line:
--   • every read is a viewport: a bounding box on a compound (lat, lng)
--     index. PostGIS is not used — the founder's brief allows the btree
--     instead, the test database cannot load the extension, and at this scale
--     the bounding box plus plain arithmetic answer well inside the budget
--     (proven at 50,000 pins in map-scale.test.ts).
--   • below zoom 15 the map receives CLUSTERS computed here — a zoom-scaled
--     grid snapped in SQL (floor(lng / cell), floor(lat / cell)), each cell's
--     centroid, count and status breakdown — never the rows. From zoom 15 the
--     map receives at most 500 pins.
--   • every write is idempotent by the id the phone generates, so the offline
--     queue can resend a capture as often as the network makes it.
--
-- The status machine: a pin is captured as no_contact_info (Heather — research
-- work) and becomes not_contacted (Dusty — the call list) the moment a sign
-- phone or a contact name is saved on it, by trigger, never by hand. Every
-- status change writes a map_visits row; nothing overwrites history.
--
-- Idempotent throughout.

-- ═══════════════════════════════════════════════════════════════════════════
--  1. The tables
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.map_offices (
  id               uuid primary key default gen_random_uuid(),
  lat              double precision not null check (lat between -90 and 90),
  lng              double precision not null check (lng between -180 and 180),
  gps_accuracy_m   real check (gps_accuracy_m is null or gps_accuracy_m >= 0),
  name             text check (name is null or char_length(name) <= 200),
  phone            text check (phone is null or char_length(phone) <= 40),
  phone_2          text check (phone_2 is null or char_length(phone_2) <= 40),
  contact_name     text check (contact_name is null or char_length(contact_name) <= 200),
  governorate      text check (governorate is null or char_length(governorate) <= 120),
  wilayat          text check (wilayat is null or char_length(wilayat) <= 120),
  area             text check (area is null or char_length(area) <= 120),
  address_note     text check (address_note is null or char_length(address_note) <= 500),
  business_type    text not null default 'unknown'
                     check (business_type in ('rental', 'sales', 'both', 'unknown')),
  buildings_claimed integer check (buildings_claimed is null or buildings_claimed >= 0),
  status           text not null default 'no_contact_info' check (status in (
                     'no_contact_info', 'not_contacted', 'contacted_no_answer',
                     'contacted_refused', 'contacted_interested', 'meeting_booked',
                     'client', 'not_relevant')),
  quality          text check (quality is null or quality in ('hot', 'warm', 'cold', 'unqualified')),
  prospect_id      uuid references public.prospects(id) on delete set null,
  next_action      text check (next_action is null or char_length(next_action) <= 300),
  next_action_date date,
  notes            text check (notes is null or char_length(notes) <= 4000),
  photos           jsonb not null default '[]'::jsonb check (jsonb_typeof(photos) = 'array'),
  phone_norm       text generated always as (
                     nullif(right(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), 8), '')
                   ) stored,
  created_by       uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz
);

create table if not exists public.map_buildings (
  id                   uuid primary key default gen_random_uuid(),
  -- location: the only truly required data
  lat                  double precision not null check (lat between -90 and 90),
  lng                  double precision not null check (lng between -180 and 180),
  gps_accuracy_m       real check (gps_accuracy_m is null or gps_accuracy_m >= 0),
  governorate          text check (governorate is null or char_length(governorate) <= 120),
  wilayat              text check (wilayat is null or char_length(wilayat) <= 120),
  area                 text check (area is null or char_length(area) <= 120),
  address_note         text check (address_note is null or char_length(address_note) <= 500),
  -- identity
  name                 text check (name is null or char_length(name) <= 200),
  kind                 text not null default 'unknown' check (kind in (
                         'residential', 'commercial', 'mixed', 'villa_compound',
                         'office_building', 'standalone_shops', 'under_construction', 'unknown')),
  -- what it offers
  offers               text not null default 'unknown'
                         check (offers in ('rent', 'sale', 'both', 'unknown')),
  has_apartments       boolean,
  has_shops            boolean,
  has_offices          boolean,
  units_estimate       integer check (units_estimate is null or units_estimate between 0 and 100000),
  shops_estimate       integer check (shops_estimate is null or shops_estimate between 0 and 100000),
  floors               integer check (floors is null or floors between 0 and 300),
  -- the lead
  sign_present         boolean,
  sign_phone           text check (sign_phone is null or char_length(sign_phone) <= 40),
  sign_phone_2         text check (sign_phone_2 is null or char_length(sign_phone_2) <= 40),
  sign_text            text check (sign_text is null or char_length(sign_text) <= 1000),
  contact_name         text check (contact_name is null or char_length(contact_name) <= 200),
  contact_role         text check (contact_role is null
                         or contact_role in ('owner', 'office', 'caretaker', 'unknown')),
  managed_by_office_id uuid references public.map_offices(id) on delete set null,
  company_name         text check (company_name is null or char_length(company_name) <= 200),
  cr_number            text check (cr_number is null or char_length(cr_number) <= 40),
  -- pipeline
  status               text not null default 'no_contact_info' check (status in (
                         'no_contact_info', 'not_contacted', 'contacted_no_answer',
                         'contacted_refused', 'contacted_interested', 'meeting_booked',
                         'client', 'not_relevant')),
  quality              text check (quality is null or quality in ('hot', 'warm', 'cold', 'unqualified')),
  prospect_id          uuid references public.prospects(id) on delete set null,
  next_action          text check (next_action is null or char_length(next_action) <= 300),
  next_action_date     date,
  notes                text check (notes is null or char_length(notes) <= 4000),
  -- capture metadata
  capture_method       text not null default 'quick'
                         check (capture_method in ('voice', 'quick', 'manual', 'import', 'photo')),
  voice_note_path      text check (voice_note_path is null or char_length(voice_note_path) <= 300),
  voice_transcript     text check (voice_transcript is null or char_length(voice_transcript) <= 4000),
  transcript_status    text not null default 'none'
                         check (transcript_status in ('none', 'pending', 'done', 'failed', 'unavailable')),
  photos               jsonb not null default '[]'::jsonb check (jsonb_typeof(photos) = 'array'),
  needs_review         boolean not null default false,
  -- the phone as digits, the last eight (Omani numbers): what de-duplication matches on
  sign_phone_norm      text generated always as (
                         nullif(right(regexp_replace(coalesce(sign_phone, ''), '[^0-9]', '', 'g'), 8), '')
                       ) stored,
  sign_phone_2_norm    text generated always as (
                         nullif(right(regexp_replace(coalesce(sign_phone_2, ''), '[^0-9]', '', 'g'), 8), '')
                       ) stored,
  created_by           uuid references auth.users(id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  deleted_at           timestamptz
);

create table if not exists public.map_visits (
  id          uuid primary key default gen_random_uuid(),
  building_id uuid references public.map_buildings(id) on delete cascade,
  office_id   uuid references public.map_offices(id) on delete cascade,
  kind        text not null check (kind in (
                'drive_by', 'call', 'whatsapp', 'walk_in', 'meeting', 'note', 'status')),
  occurred_at timestamptz not null default now(),
  outcome     text check (outcome is null
                or outcome in ('positive', 'neutral', 'negative', 'no_answer', 'closed')),
  note        text check (note is null or char_length(note) <= 2000),
  photo       text check (photo is null or char_length(photo) <= 300),
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint map_visits_one_subject check ((building_id is null) <> (office_id is null))
);

-- Reverse-geocoding, by rounded coordinate: one spot is never asked twice.
create table if not exists public.map_geocode_cache (
  key         text primary key check (char_length(key) <= 40),
  governorate text,
  wilayat     text,
  area        text,
  raw         jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ── the indexes that matter at 50,000 rows ──────────────────────────────────

create index if not exists map_buildings_lat_lng_idx
  on public.map_buildings (lat, lng) where deleted_at is null;
create index if not exists map_buildings_status_quality_idx
  on public.map_buildings (status, quality) where deleted_at is null;
create index if not exists map_buildings_research_idx
  on public.map_buildings (units_estimate desc nulls last)
  where status = 'no_contact_info' and deleted_at is null;
create index if not exists map_buildings_place_idx
  on public.map_buildings (wilayat, area) where deleted_at is null;
create index if not exists map_buildings_next_action_idx
  on public.map_buildings (next_action_date) where deleted_at is null;
create index if not exists map_buildings_phone_idx
  on public.map_buildings (sign_phone_norm) where sign_phone_norm is not null;
create index if not exists map_buildings_phone_2_idx
  on public.map_buildings (sign_phone_2_norm) where sign_phone_2_norm is not null;
create index if not exists map_buildings_review_idx
  on public.map_buildings (created_at desc) where needs_review and deleted_at is null;
create index if not exists map_offices_lat_lng_idx
  on public.map_offices (lat, lng) where deleted_at is null;
create index if not exists map_offices_phone_idx
  on public.map_offices (phone_norm) where phone_norm is not null;
create index if not exists map_visits_building_idx
  on public.map_visits (building_id, occurred_at desc);
create index if not exists map_visits_office_idx
  on public.map_visits (office_id, occurred_at desc);

-- ── access: Lucent's admin only ─────────────────────────────────────────────

alter table public.map_buildings enable row level security;
alter table public.map_buildings force row level security;
alter table public.map_offices enable row level security;
alter table public.map_offices force row level security;
alter table public.map_visits enable row level security;
alter table public.map_visits force row level security;
alter table public.map_geocode_cache enable row level security;
alter table public.map_geocode_cache force row level security;

drop policy if exists map_buildings_platform_select on public.map_buildings;
create policy map_buildings_platform_select on public.map_buildings
  for select to authenticated using (app.is_platform_admin());
drop policy if exists map_offices_platform_select on public.map_offices;
create policy map_offices_platform_select on public.map_offices
  for select to authenticated using (app.is_platform_admin());
drop policy if exists map_visits_platform_select on public.map_visits;
create policy map_visits_platform_select on public.map_visits
  for select to authenticated using (app.is_platform_admin());
drop policy if exists map_geocode_cache_platform_select on public.map_geocode_cache;
create policy map_geocode_cache_platform_select on public.map_geocode_cache
  for select to authenticated using (app.is_platform_admin());

-- Reads through RLS (Lucent's admin); every write through the definer
-- functions below, which check the admin again.
revoke all on public.map_buildings from anon, authenticated;
revoke all on public.map_offices from anon, authenticated;
revoke all on public.map_visits from anon, authenticated;
revoke all on public.map_geocode_cache from anon, authenticated;
grant select (
  id, lat, lng, gps_accuracy_m, governorate, wilayat, area, address_note, name, kind,
  offers, has_apartments, has_shops, has_offices, units_estimate, shops_estimate, floors,
  sign_present, sign_phone, sign_phone_2, sign_text, contact_name, contact_role,
  managed_by_office_id, company_name, cr_number, status, quality, prospect_id,
  next_action, next_action_date, notes, capture_method, voice_note_path,
  voice_transcript, transcript_status, photos, needs_review, sign_phone_norm,
  sign_phone_2_norm, created_by, created_at, updated_at, deleted_at
) on public.map_buildings to authenticated;
grant select (
  id, lat, lng, gps_accuracy_m, name, phone, phone_2, contact_name, governorate, wilayat,
  area, address_note, business_type, buildings_claimed, status, quality, prospect_id,
  next_action, next_action_date, notes, photos, phone_norm, created_by, created_at,
  updated_at, deleted_at
) on public.map_offices to authenticated;
grant select (
  id, building_id, office_id, kind, occurred_at, outcome, note, photo, created_by,
  created_at, updated_at
) on public.map_visits to authenticated;
grant select (key, governorate, wilayat, area, raw, created_at, updated_at)
  on public.map_geocode_cache to authenticated;
grant all on public.map_buildings, public.map_offices, public.map_visits,
  public.map_geocode_cache to service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  2. The status machine and the visit trail
-- ═══════════════════════════════════════════════════════════════════════════

-- A pin with a phone or a contact is call-list work, not research: saving a
-- number moves it, without anyone touching the status.
create or replace function app.map_promote_on_contact() returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if new.status = 'no_contact_info'
     and (nullif(btrim(coalesce(
            case tg_table_name when 'map_buildings' then new.sign_phone else null end, '')), '') is not null
          or nullif(btrim(coalesce(new.contact_name, '')), '') is not null) then
    new.status := 'not_contacted';
  end if;
  return new;
end
$fn$;

revoke all on function app.map_promote_on_contact() from public, anon, authenticated;

create or replace function app.map_office_promote_on_contact() returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if new.status = 'no_contact_info'
     and (nullif(btrim(coalesce(new.phone, '')), '') is not null
          or nullif(btrim(coalesce(new.contact_name, '')), '') is not null) then
    new.status := 'not_contacted';
  end if;
  return new;
end
$fn$;

revoke all on function app.map_office_promote_on_contact() from public, anon, authenticated;

drop trigger if exists map_buildings_promote on public.map_buildings;
create trigger map_buildings_promote
  before insert or update on public.map_buildings
  for each row execute function app.map_promote_on_contact();

drop trigger if exists map_offices_promote on public.map_offices;
create trigger map_offices_promote
  before insert or update on public.map_offices
  for each row execute function app.map_office_promote_on_contact();

-- Every status change, and every capture, is a visit on the record.
create or replace function app.map_record_status_visit() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is not null and not exists (select 1 from auth.users au where au.id = v_actor) then
    v_actor := null;
  end if;
  if tg_op = 'INSERT' then
    insert into public.map_visits (building_id, office_id, kind, note, created_by)
    values (
      case when tg_table_name = 'map_buildings' then new.id end,
      case when tg_table_name = 'map_offices' then new.id end,
      'drive_by', 'pinned', v_actor);
  elsif old.status is distinct from new.status then
    insert into public.map_visits (building_id, office_id, kind, note, created_by)
    values (
      case when tg_table_name = 'map_buildings' then new.id end,
      case when tg_table_name = 'map_offices' then new.id end,
      'status', old.status || ' → ' || new.status, v_actor);
  end if;
  return null;
end
$fn$;

revoke all on function app.map_record_status_visit() from public, anon, authenticated;

drop trigger if exists map_buildings_status_visit on public.map_buildings;
create trigger map_buildings_status_visit
  after insert or update of status on public.map_buildings
  for each row execute function app.map_record_status_visit();

drop trigger if exists map_offices_status_visit on public.map_offices;
create trigger map_offices_status_visit
  after insert or update of status on public.map_offices
  for each row execute function app.map_record_status_visit();

-- ═══════════════════════════════════════════════════════════════════════════
--  3. Reading the map
-- ═══════════════════════════════════════════════════════════════════════════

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
             m.sign_phone_norm is not null as has_phone, m.needs_review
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
         and (v_phone is null or (m.sign_phone_norm is not null) = v_phone)
         and (v_umin is null or m.units_estimate >= v_umin)
         and (v_umax is null or m.units_estimate <= v_umax)
         and (v_review is null or m.needs_review = v_review)
         and (not v_overdue or m.next_action_date < v_today)
       order by m.units_estimate desc nulls last, m.id
       limit 501
    ),
    o as (
      select m.id, m.lat, m.lng, m.status, m.name, m.phone_norm is not null as has_phone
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
         and (v_phone is null or (m.phone_norm is not null) = v_phone)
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
                 m.needs_review, m.sign_phone_norm is not null as has_phone,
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
             and (v_phone is null or (m.sign_phone_norm is not null) = v_phone)
             and (v_umin is null or m.units_estimate >= v_umin)
             and (v_umax is null or m.units_estimate <= v_umax)
             and (v_review is null or m.needs_review = v_review)
             and (not v_overdue or m.next_action_date < v_today)
          union all
          select 'o', m.id, m.lat, m.lng, m.status, null, null, false,
                 m.phone_norm is not null, null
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
             and (v_phone is null or (m.phone_norm is not null) = v_phone)
             and (not v_overdue or m.next_action_date < v_today)
        ) p
       group by floor(p.lng / v_cell), floor(p.lat / v_cell)
    ) c;

  return jsonb_build_object('mode', 'clusters', 'items', v_items, 'cell', v_cell);
end
$fn$;

revoke all on function public.map_viewport(double precision, double precision, double precision, double precision, integer, jsonb) from public, anon;
grant execute on function public.map_viewport(double precision, double precision, double precision, double precision, integer, jsonb) to authenticated, service_role;

-- What is already pinned within a radius (the duplicate guard: 25 m).
create or replace function public.map_nearby(
  p_lat      double precision,
  p_lng      double precision,
  p_radius_m integer default 25
) returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_r    double precision := least(greatest(coalesce(p_radius_m, 25), 1), 2000);
  v_dlat double precision := v_r / 111320.0;
  v_dlng double precision := v_r / (111320.0 * greatest(cos(radians(p_lat)), 0.01));
begin
  perform app.require_affiliate_admin(false);
  return coalesce((
    select jsonb_agg(jsonb_build_object('t', t, 'id', id, 'name', name, 'status', status,
                                        'distance_m', round(d)::integer) order by d)
      from (
        select 'b' as t, m.id, m.name, m.status,
               2 * 6371000 * asin(sqrt(
                 power(sin(radians(m.lat - p_lat) / 2), 2)
                 + cos(radians(p_lat)) * cos(radians(m.lat)) * power(sin(radians(m.lng - p_lng) / 2), 2)
               )) as d
          from public.map_buildings m
         where m.deleted_at is null
           and m.lat between p_lat - v_dlat and p_lat + v_dlat
           and m.lng between p_lng - v_dlng and p_lng + v_dlng
        union all
        select 'o', m.id, m.name, m.status,
               2 * 6371000 * asin(sqrt(
                 power(sin(radians(m.lat - p_lat) / 2), 2)
                 + cos(radians(p_lat)) * cos(radians(m.lat)) * power(sin(radians(m.lng - p_lng) / 2), 2)
               ))
          from public.map_offices m
         where m.deleted_at is null
           and m.lat between p_lat - v_dlat and p_lat + v_dlat
           and m.lng between p_lng - v_dlng and p_lng + v_dlng
      ) x
     where d <= v_r
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.map_nearby(double precision, double precision, integer) from public, anon;
grant execute on function public.map_nearby(double precision, double precision, integer) to authenticated, service_role;

-- One pin, whole: its fields, its office, its visits, and every other building
-- carrying the same phone number — one owner with five buildings is worth far
-- more than five separate pins, so the sheet says so.
create or replace function public.map_detail(p_kind text, p_id uuid)
  returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_row   jsonb;
  v_phone text;
  v_phone2 text;
begin
  perform app.require_affiliate_admin(false);
  if p_kind = 'office' then
    select to_jsonb(o) - 'phone_norm', o.phone_norm, null
      into v_row, v_phone, v_phone2
      from public.map_offices o where o.id = p_id and o.deleted_at is null;
  else
    select to_jsonb(b) - 'sign_phone_norm' - 'sign_phone_2_norm', b.sign_phone_norm, b.sign_phone_2_norm
      into v_row, v_phone, v_phone2
      from public.map_buildings b where b.id = p_id and b.deleted_at is null;
  end if;
  if v_row is null then
    return null;
  end if;

  return jsonb_build_object(
    'kind', coalesce(p_kind, 'building'),
    'row', v_row,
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
    'same_phone', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'status', b.status,
                                          'area', b.area, 'units', b.units_estimate,
                                          'lat', b.lat, 'lng', b.lng)
                       order by b.created_at)
        from public.map_buildings b
       where b.deleted_at is null and b.id <> p_id
         and ((v_phone is not null and (b.sign_phone_norm = v_phone or b.sign_phone_2_norm = v_phone))
              or (v_phone2 is not null and (b.sign_phone_norm = v_phone2 or b.sign_phone_2_norm = v_phone2)))), '[]'::jsonb)
  );
end
$fn$;

revoke all on function public.map_detail(text, uuid) from public, anon;
grant execute on function public.map_detail(text, uuid) to authenticated, service_role;

-- Search: a building's name, a phone number, an area, an office's name.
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
begin
  perform app.require_affiliate_admin(false);
  if v_q is null or char_length(v_q) < 2 then
    return '[]'::jsonb;
  end if;
  v_like := '%' || replace(replace(v_q, '%', ''), '_', '') || '%';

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
                 or (v_digits is not null and char_length(v_digits) >= 3
                     and (b.sign_phone_norm like '%' || v_digits || '%'
                          or b.sign_phone_2_norm like '%' || v_digits || '%')))
          order by b.created_at desc
          limit 20)
        union all
        (select jsonb_build_object('t', 'o', 'id', o.id, 'lat', o.lat, 'lng', o.lng,
                                   'name', o.name, 'area', o.area, 'wilayat', o.wilayat,
                                   'status', o.status, 'phone', o.phone)
           from public.map_offices o
          where o.deleted_at is null
            and (o.name ilike v_like or o.area ilike v_like or o.contact_name ilike v_like
                 or (v_digits is not null and char_length(v_digits) >= 3
                     and o.phone_norm like '%' || v_digits || '%'))
          order by o.created_at desc
          limit 10)
      ) s
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.map_search(text) from public, anon;
grant execute on function public.map_search(text) to authenticated, service_role;

-- The review queue: voice and photo captures waiting to be confirmed, newest first.
create or replace function public.map_review_queue(p_limit integer default 100)
  returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
begin
  perform app.require_affiliate_admin(false);
  return coalesce((
    select jsonb_agg(to_jsonb(b) - 'sign_phone_norm' - 'sign_phone_2_norm' order by b.created_at desc)
      from (select * from public.map_buildings
             where needs_review and deleted_at is null
             order by created_at desc
             limit least(greatest(coalesce(p_limit, 100), 1), 500)) b
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.map_review_queue(integer) from public, anon;
grant execute on function public.map_review_queue(integer) to authenticated, service_role;

-- "بحث عن رقم": Heather pins — pinned, no number, no contact — biggest first,
-- so the largest buildings are chased first.
create or replace function public.map_research_list(p_limit integer default 200)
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
             'id', b.id, 'lat', b.lat, 'lng', b.lng, 'name', b.name, 'kind', b.kind,
             'units', b.units_estimate, 'floors', b.floors, 'governorate', b.governorate,
             'wilayat', b.wilayat, 'area', b.area, 'address_note', b.address_note,
             'sign_present', b.sign_present, 'created_at', b.created_at)
           order by b.units_estimate desc nulls last, b.created_at)
      from (select * from public.map_buildings
             where status = 'no_contact_info' and deleted_at is null
             order by units_estimate desc nulls last, created_at
             limit least(greatest(coalesce(p_limit, 200), 1), 1000)) b
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.map_research_list(integer) from public, anon;
grant execute on function public.map_research_list(integer) to authenticated, service_role;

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
               count(*) filter (where b.sign_phone_norm is not null) as with_phone,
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
             'phone', b.sign_phone, 'area', b.area, 'units', b.units_estimate))
      from (select * from public.map_buildings m
             where m.deleted_at is null
               and (v_status is null or m.status = any(v_status))
               and (v_gov is null or m.governorate = v_gov)
               and (v_wil is null or m.wilayat = v_wil)
               and (v_area is null or m.area = v_area)
               and (v_phone is null or (m.sign_phone_norm is not null) = v_phone)
             order by m.units_estimate desc nulls last
             limit least(greatest(coalesce(p_limit, 200), 1), 500)) b
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.map_route_candidates(jsonb, integer) from public, anon;
grant execute on function public.map_route_candidates(jsonb, integer) to authenticated, service_role;

-- The places pins have been filed under, for the filter and route pickers.
create or replace function public.map_places()
  returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
begin
  perform app.require_affiliate_admin(false);
  return coalesce((
    select jsonb_agg(jsonb_build_object('governorate', governorate, 'wilayat', wilayat,
                                        'area', area, 'pins', n)
                     order by governorate nulls last, wilayat nulls last, area nulls last)
      from (
        select governorate, wilayat, area, count(*) as n
          from public.map_buildings
         where deleted_at is null
         group by governorate, wilayat, area
      ) p
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.map_places() from public, anon;
grant execute on function public.map_places() to authenticated, service_role;

-- The admin overview's map pills, counts only: captures waiting for review,
-- buildings waiting for a number to be found (the "بحث عن رقم" list), pins
-- with a number waiting to be called, and next steps gone past their date.
create or replace function public.map_summary()
  returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
begin
  perform app.require_affiliate_admin(false);
  return (
    select jsonb_build_object(
             'pinned', count(*),
             'review', count(*) filter (where b.needs_review),
             'research', count(*) filter (where b.status = 'no_contact_info'),
             'to_call', count(*) filter (where b.status = 'not_contacted'),
             'overdue', count(*) filter (where b.next_action_date < (now() at time zone 'Asia/Muscat')::date
                                          and b.status not in ('client', 'not_relevant', 'contacted_refused')))
      from public.map_buildings b
     where b.deleted_at is null
  );
end
$fn$;

revoke all on function public.map_summary() from public, anon;
grant execute on function public.map_summary() to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  4. Writing the map (all idempotent by the phone's own ids)
-- ═══════════════════════════════════════════════════════════════════════════

-- text, trimmed and capped; null when empty
create or replace function app.map_text(p jsonb, p_key text, p_max integer)
  returns text
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select nullif(left(btrim(coalesce(p ->> p_key, '')), p_max), '')
$fn$;

revoke all on function app.map_text(jsonb, text, integer) from public, anon, authenticated;
grant execute on function app.map_text(jsonb, text, integer) to service_role;

-- A capture: the pin, saved the moment GPS locks. Sent again (an offline
-- queue's retry), it changes nothing. Returns what is already pinned within
-- 25 m so the phone can ask "the same building?" — never refusing the save.
create or replace function public.map_capture_building(p jsonb)
  returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_id     uuid := coalesce((p ->> 'id')::uuid, gen_random_uuid());
  v_lat    double precision := (p ->> 'lat')::double precision;
  v_lng    double precision := (p ->> 'lng')::double precision;
  v_new    boolean;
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

  return jsonb_build_object(
    'id', v_id,
    'created', v_new,
    'nearby', (select coalesce(jsonb_agg(n), '[]'::jsonb)
                 from jsonb_array_elements(public.map_nearby(v_lat, v_lng, 25)) n
                where n ->> 'id' <> v_id::text),
    -- one number on several buildings is one owner: say how many others carry it
    'same_phone', (select count(*)
                     from public.map_buildings me
                     join public.map_buildings x
                       on x.id <> me.id and x.deleted_at is null
                      and (x.sign_phone_norm in (me.sign_phone_norm, me.sign_phone_2_norm)
                           or x.sign_phone_2_norm in (me.sign_phone_norm, me.sign_phone_2_norm))
                    where me.id = v_id));
end
$fn$;

revoke all on function public.map_capture_building(jsonb) from public, anon;
grant execute on function public.map_capture_building(jsonb) to authenticated, service_role;

-- An office: a real estate shopfront (square pin, the highest-value find).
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
  return jsonb_build_object('id', v_id, 'created', found);
end
$fn$;

revoke all on function public.map_capture_office(jsonb) from public, anon;
grant execute on function public.map_capture_office(jsonb) to authenticated, service_role;

-- An edit from the detail sheet or the review queue: only the keys sent are
-- written (a key sent as null clears it). 'reviewed' true confirms a capture.
-- A pin dragged to where the building really stands sends lat and lng
-- together; its GPS accuracy no longer describes it, so it is cleared.
create or replace function public.map_update_building(p_id uuid, p jsonb)
  returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_move boolean := p ? 'lat' and p ? 'lng'
                    and jsonb_typeof(p -> 'lat') = 'number' and jsonb_typeof(p -> 'lng') = 'number';
begin
  perform app.require_affiliate_admin(true);
  update public.map_buildings b set
    lat              = case when v_move then (p ->> 'lat')::double precision else b.lat end,
    lng              = case when v_move then (p ->> 'lng')::double precision else b.lng end,
    gps_accuracy_m   = case when v_move then null else b.gps_accuracy_m end,
    photos           = case when jsonb_typeof(p -> 'photos') = 'array' then p -> 'photos' else b.photos end,
    name             = case when p ? 'name' then app.map_text(p, 'name', 200) else b.name end,
    kind             = case when p ? 'kind' then coalesce(app.map_text(p, 'kind', 40), 'unknown') else b.kind end,
    offers           = case when p ? 'offers' then coalesce(app.map_text(p, 'offers', 20), 'unknown') else b.offers end,
    has_apartments   = case when p ? 'has_apartments' then (p ->> 'has_apartments')::boolean else b.has_apartments end,
    has_shops        = case when p ? 'has_shops' then (p ->> 'has_shops')::boolean else b.has_shops end,
    has_offices      = case when p ? 'has_offices' then (p ->> 'has_offices')::boolean else b.has_offices end,
    units_estimate   = case when p ? 'units_estimate' then (p ->> 'units_estimate')::integer else b.units_estimate end,
    shops_estimate   = case when p ? 'shops_estimate' then (p ->> 'shops_estimate')::integer else b.shops_estimate end,
    floors           = case when p ? 'floors' then (p ->> 'floors')::integer else b.floors end,
    sign_present     = case when p ? 'sign_present' then (p ->> 'sign_present')::boolean else b.sign_present end,
    sign_phone       = case when p ? 'sign_phone' then app.map_text(p, 'sign_phone', 40) else b.sign_phone end,
    sign_phone_2     = case when p ? 'sign_phone_2' then app.map_text(p, 'sign_phone_2', 40) else b.sign_phone_2 end,
    sign_text        = case when p ? 'sign_text' then app.map_text(p, 'sign_text', 1000) else b.sign_text end,
    contact_name     = case when p ? 'contact_name' then app.map_text(p, 'contact_name', 200) else b.contact_name end,
    contact_role     = case when p ? 'contact_role' then app.map_text(p, 'contact_role', 20) else b.contact_role end,
    company_name     = case when p ? 'company_name' then app.map_text(p, 'company_name', 200) else b.company_name end,
    cr_number        = case when p ? 'cr_number' then app.map_text(p, 'cr_number', 40) else b.cr_number end,
    managed_by_office_id = case when p ? 'managed_by_office_id'
                                then (nullif(p ->> 'managed_by_office_id', ''))::uuid
                                else b.managed_by_office_id end,
    status           = case when p ? 'status' then coalesce(app.map_text(p, 'status', 40), b.status) else b.status end,
    quality          = case when p ? 'quality' then app.map_text(p, 'quality', 20) else b.quality end,
    next_action      = case when p ? 'next_action' then app.map_text(p, 'next_action', 300) else b.next_action end,
    next_action_date = case when p ? 'next_action_date' then (nullif(p ->> 'next_action_date', ''))::date else b.next_action_date end,
    notes            = case when p ? 'notes' then app.map_text(p, 'notes', 4000) else b.notes end,
    address_note     = case when p ? 'address_note' then app.map_text(p, 'address_note', 500) else b.address_note end,
    governorate      = case when p ? 'governorate' then app.map_text(p, 'governorate', 120) else b.governorate end,
    wilayat          = case when p ? 'wilayat' then app.map_text(p, 'wilayat', 120) else b.wilayat end,
    area             = case when p ? 'area' then app.map_text(p, 'area', 120) else b.area end,
    voice_transcript = case when p ? 'voice_transcript' then app.map_text(p, 'voice_transcript', 4000) else b.voice_transcript end,
    needs_review     = case when (p ->> 'reviewed')::boolean then false else b.needs_review end,
    updated_at       = now()
   where b.id = p_id and b.deleted_at is null;
  if not found then
    raise exception 'pin % is not on the map', p_id using errcode = 'foreign_key_violation';
  end if;
end
$fn$;

revoke all on function public.map_update_building(uuid, jsonb) from public, anon;
grant execute on function public.map_update_building(uuid, jsonb) to authenticated, service_role;

create or replace function public.map_update_office(p_id uuid, p jsonb)
  returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_move boolean := p ? 'lat' and p ? 'lng'
                    and jsonb_typeof(p -> 'lat') = 'number' and jsonb_typeof(p -> 'lng') = 'number';
begin
  perform app.require_affiliate_admin(true);
  update public.map_offices o set
    lat               = case when v_move then (p ->> 'lat')::double precision else o.lat end,
    lng               = case when v_move then (p ->> 'lng')::double precision else o.lng end,
    gps_accuracy_m    = case when v_move then null else o.gps_accuracy_m end,
    photos            = case when jsonb_typeof(p -> 'photos') = 'array' then p -> 'photos' else o.photos end,
    name              = case when p ? 'name' then app.map_text(p, 'name', 200) else o.name end,
    phone             = case when p ? 'phone' then app.map_text(p, 'phone', 40) else o.phone end,
    phone_2           = case when p ? 'phone_2' then app.map_text(p, 'phone_2', 40) else o.phone_2 end,
    contact_name      = case when p ? 'contact_name' then app.map_text(p, 'contact_name', 200) else o.contact_name end,
    business_type     = case when p ? 'business_type' then coalesce(app.map_text(p, 'business_type', 20), 'unknown') else o.business_type end,
    buildings_claimed = case when p ? 'buildings_claimed' then (p ->> 'buildings_claimed')::integer else o.buildings_claimed end,
    status            = case when p ? 'status' then coalesce(app.map_text(p, 'status', 40), o.status) else o.status end,
    quality           = case when p ? 'quality' then app.map_text(p, 'quality', 20) else o.quality end,
    next_action       = case when p ? 'next_action' then app.map_text(p, 'next_action', 300) else o.next_action end,
    next_action_date  = case when p ? 'next_action_date' then (nullif(p ->> 'next_action_date', ''))::date else o.next_action_date end,
    notes             = case when p ? 'notes' then app.map_text(p, 'notes', 4000) else o.notes end,
    address_note      = case when p ? 'address_note' then app.map_text(p, 'address_note', 500) else o.address_note end,
    governorate       = case when p ? 'governorate' then app.map_text(p, 'governorate', 120) else o.governorate end,
    wilayat           = case when p ? 'wilayat' then app.map_text(p, 'wilayat', 120) else o.wilayat end,
    area              = case when p ? 'area' then app.map_text(p, 'area', 120) else o.area end,
    updated_at        = now()
   where o.id = p_id and o.deleted_at is null;
  if not found then
    raise exception 'office % is not on the map', p_id using errcode = 'foreign_key_violation';
  end if;
end
$fn$;

revoke all on function public.map_update_office(uuid, jsonb) from public, anon;
grant execute on function public.map_update_office(uuid, jsonb) to authenticated, service_role;

-- A photo or a voice note, attached once uploaded. A voice note waits for its
-- transcript; a photo joins the pin's photos.
create or replace function public.map_attach_media(p_kind text, p_id uuid, p_media jsonb)
  returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_path text := app.map_text(p_media, 'path', 300);
begin
  perform app.require_affiliate_admin(true);
  if v_path is null then
    raise exception 'media needs its stored path' using errcode = 'check_violation';
  end if;
  if p_kind = 'voice' then
    -- a NEW note (not a resend of the same one) is heard again, and whatever
    -- it says goes past a person before it counts: back to the review queue
    update public.map_buildings
       set transcript_status = case when voice_note_path = v_path then transcript_status else 'pending' end,
           needs_review = case when voice_note_path = v_path then needs_review else true end,
           voice_note_path = v_path,
           updated_at = now()
     where id = p_id and deleted_at is null;
  elsif p_kind = 'office_photo' then
    update public.map_offices
       set photos = case when photos @> jsonb_build_array(v_path) then photos
                         else photos || jsonb_build_array(v_path) end,
           updated_at = now()
     where id = p_id and deleted_at is null;
  else
    update public.map_buildings
       set photos = case when photos @> jsonb_build_array(v_path) then photos
                         else photos || jsonb_build_array(v_path) end,
           updated_at = now()
     where id = p_id and deleted_at is null;
  end if;
  if not found then
    raise exception 'pin % is not on the map', p_id using errcode = 'foreign_key_violation';
  end if;
end
$fn$;

revoke all on function public.map_attach_media(text, uuid, jsonb) from public, anon;
grant execute on function public.map_attach_media(text, uuid, jsonb) to authenticated, service_role;

-- A touch: a call, a WhatsApp, a walk-in, a meeting, a note. Idempotent by id.
create or replace function public.map_log_visit(p jsonb)
  returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
begin
  perform app.require_affiliate_admin(true);
  insert into public.map_visits (id, building_id, office_id, kind, occurred_at, outcome, note, created_by)
  values (
    coalesce((p ->> 'id')::uuid, gen_random_uuid()),
    (nullif(p ->> 'building_id', ''))::uuid,
    (nullif(p ->> 'office_id', ''))::uuid,
    coalesce(app.map_text(p, 'kind', 20), 'note'),
    coalesce((p ->> 'occurred_at')::timestamptz, now()),
    app.map_text(p, 'outcome', 20),
    app.map_text(p, 'note', 2000),
    auth.uid())
  on conflict (id) do nothing;
end
$fn$;

revoke all on function public.map_log_visit(jsonb) from public, anon;
grant execute on function public.map_log_visit(jsonb) to authenticated, service_role;

-- Off the map (kept, never erased: the survey is a record).
create or replace function public.map_delete(p_kind text, p_id uuid)
  returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
begin
  perform app.require_affiliate_admin(true);
  if p_kind = 'office' then
    update public.map_offices set deleted_at = now(), updated_at = now()
     where id = p_id and deleted_at is null;
  else
    update public.map_buildings set deleted_at = now(), updated_at = now()
     where id = p_id and deleted_at is null;
  end if;
end
$fn$;

revoke all on function public.map_delete(text, uuid) from public, anon;
grant execute on function public.map_delete(text, uuid) to authenticated, service_role;

-- ── prospects: a pin becomes a lead, with nothing retyped ───────────────────

alter table public.prospects drop constraint if exists prospects_source_check;
alter table public.prospects add constraint prospects_source_check check (source in (
  'website', 'instagram', 'call_in', 'whatsapp', 'referral', 'walk_in', 'other', 'field_map'));

-- 0052's editor, restated only to accept the new source: a prospect that
-- came off the map stays editable from /admin/prospects.
create or replace function public.admin_prospect_save(p_id uuid, p jsonb) returns uuid
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_name     text := app.prospect_text(p, 'name', 200);
  v_phone    text := app.prospect_text(p, 'phone', 40);
  v_email    text := lower(app.prospect_text(p, 'email', 320));
  v_units    integer;
  v_interest text := app.prospect_text(p, 'interest', 20);
  v_system   text := app.prospect_text(p, 'current_system', 20);
  v_source   text := coalesce(app.prospect_text(p, 'source', 20), 'other');
  v_stage    text := coalesce(app.prospect_text(p, 'stage', 20), 'lead');
  v_next     date;
  v_id       uuid;
begin
  perform app.require_affiliate_admin(true);

  if v_name is null then
    raise exception 'a name is required' using errcode = 'check_violation';
  end if;
  if v_phone is null and v_email is null then
    raise exception 'a phone number or an email is required' using errcode = 'check_violation';
  end if;
  if v_email is not null and v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'that email address is not valid' using errcode = 'check_violation';
  end if;
  if (p ->> 'unit_count') ~ '^\s*\d{1,7}\s*$' then
    v_units := least(btrim(p ->> 'unit_count')::integer, 1000000);
  end if;
  if (p ->> 'next_action_date') ~ '^\d{4}-\d{2}-\d{2}$' then
    v_next := (p ->> 'next_action_date')::date;
  end if;
  if v_interest not in ('rental', 'sales', 'both') then v_interest := null; end if;
  if v_system not in ('excel', 'notebook', 'software', 'nothing') then v_system := null; end if;
  if v_source not in ('website', 'instagram', 'call_in', 'whatsapp', 'referral', 'walk_in', 'other', 'field_map') then
    raise exception 'unknown source' using errcode = 'check_violation';
  end if;
  if v_stage not in ('lead', 'contacted', 'demo', 'proposal', 'won', 'lost') then
    raise exception 'unknown stage' using errcode = 'check_violation';
  end if;

  if p_id is null then
    insert into public.prospects
      (name, office_name, phone, email, area, unit_count, interest, current_system,
       message, source, stage, next_action_date, notes)
    values
      (v_name, app.prospect_text(p, 'office_name', 200), v_phone, v_email,
       app.prospect_text(p, 'area', 120), v_units, v_interest, v_system,
       app.prospect_text(p, 'message', 2000), v_source, v_stage,
       coalesce(v_next, (now() at time zone 'Asia/Muscat')::date + 1),
       app.prospect_text(p, 'notes', 4000))
    returning id into v_id;
    return v_id;
  end if;

  update public.prospects
     set name             = v_name,
         office_name      = app.prospect_text(p, 'office_name', 200),
         phone            = v_phone,
         email            = v_email,
         area             = app.prospect_text(p, 'area', 120),
         unit_count       = v_units,
         interest         = v_interest,
         current_system   = v_system,
         source           = v_source,
         stage            = v_stage,
         next_action_date = v_next,
         notes            = app.prospect_text(p, 'notes', 4000)
   where id = p_id
  returning id into v_id;

  if v_id is null then
    raise exception 'no such prospect' using errcode = 'foreign_key_violation';
  end if;
  return v_id;
end
$fn$;

revoke all on function public.admin_prospect_save(uuid, jsonb) from public, anon;
grant execute on function public.admin_prospect_save(uuid, jsonb) to authenticated, service_role;

-- A pin becomes a lead with nothing retyped. A number already in the pipeline
-- is one owner, not a second prospect: the pin joins that prospect and the
-- prospect's notes gain the building. Returns { id, linked }.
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
  v_label    text;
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
    v_phone := o.phone;
    v_label := concat_ws(' — ', coalesce(o.name, 'مكتب عقاري'), coalesce(o.area, o.wilayat));
  else
    select * into b from public.map_buildings where id = p_id and deleted_at is null for update;
    if b.id is null then
      raise exception 'pin % is not on the map', p_id using errcode = 'foreign_key_violation';
    end if;
    if b.prospect_id is not null then
      return jsonb_build_object('id', b.prospect_id, 'linked', true);
    end if;
    v_phone := b.sign_phone;
    v_label := concat_ws(' — ', coalesce(b.name, 'مبنى بدون اسم'), coalesce(b.area, b.wilayat),
                         case when b.units_estimate is not null then b.units_estimate || ' وحدة' end);
  end if;

  if v_phone is null then
    raise exception 'a prospect needs a number to reach' using errcode = 'check_violation', hint = 'no_phone';
  end if;

  if char_length(app.phone_digits(v_phone)) >= 7 then
    select p.id into v_prospect
      from public.prospects p
     where p.phone is not null
       and app.phone_digits(p.phone) = app.phone_digits(v_phone)
     order by p.created_at
     limit 1;
  end if;

  if v_prospect is not null then
    v_linked := true;
    update public.prospects
       set notes = left(concat_ws(E'\n', notes, '+ ' || v_label), 4000)
     where id = v_prospect;
  elsif p_kind = 'office' then
    insert into public.prospects
      (name, office_name, phone, area, unit_count, interest, source, stage, next_action_date, notes, locale)
    values (
      coalesce(o.contact_name, o.name, 'مكتب عقاري'), o.name, o.phone,
      left(coalesce(o.area, o.wilayat), 120), o.buildings_claimed,
      case o.business_type when 'rental' then 'rental' when 'sales' then 'sales'
                           when 'both' then 'both' end,
      'field_map', 'lead', (now() at time zone 'Asia/Muscat')::date + 1,
      left(concat_ws(E'\n', v_label, o.address_note, o.notes), 4000), 'ar')
    returning id into v_prospect;
  else
    insert into public.prospects
      (name, office_name, phone, area, unit_count, interest, source, stage, next_action_date, notes, locale)
    values (
      coalesce(b.contact_name, b.company_name, b.name, 'مبنى بدون اسم'), b.company_name, b.sign_phone,
      left(coalesce(b.area, b.wilayat), 120), b.units_estimate,
      case b.offers when 'rent' then 'rental' when 'sale' then 'sales' when 'both' then 'both' end,
      'field_map', 'lead', (now() at time zone 'Asia/Muscat')::date + 1,
      left(concat_ws(E'\n', v_label, b.address_note, b.sign_text, b.notes), 4000), 'ar')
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

-- ── the server's own writes (service role only) ─────────────────────────────

-- The transcript, and what was heard in it, written into EMPTY fields only:
-- what the admin has already typed wins, and the capture stays in review.
create or replace function public.map_set_transcript(
  p_id         uuid,
  p_transcript text,
  p_fields     jsonb,
  p_status     text
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  f jsonb := coalesce(p_fields, '{}'::jsonb);
begin
  update public.map_buildings b set
    voice_transcript  = coalesce(left(nullif(btrim(coalesce(p_transcript, '')), ''), 4000), b.voice_transcript),
    transcript_status = coalesce(p_status, 'done'),
    sign_phone        = coalesce(b.sign_phone, app.map_text(f, 'sign_phone', 40)),
    -- a second number heard on a pin that already has one becomes its second number
    sign_phone_2      = coalesce(b.sign_phone_2,
                                 case when app.map_text(f, 'sign_phone', 40) is not null
                                       and b.sign_phone_norm is not null
                                       and app.phone_digits(app.map_text(f, 'sign_phone', 40)) <> b.sign_phone_norm
                                      then app.map_text(f, 'sign_phone', 40) end,
                                 app.map_text(f, 'sign_phone_2', 40)),
    sign_present      = coalesce(b.sign_present, (f ->> 'sign_present')::boolean),
    offers            = case when b.offers = 'unknown' then coalesce(app.map_text(f, 'offers', 20), 'unknown') else b.offers end,
    has_shops         = coalesce(b.has_shops, (f ->> 'has_shops')::boolean),
    has_apartments    = coalesce(b.has_apartments, (f ->> 'has_apartments')::boolean),
    has_offices       = coalesce(b.has_offices, (f ->> 'has_offices')::boolean),
    units_estimate    = coalesce(b.units_estimate, (f ->> 'units_estimate')::integer),
    floors            = coalesce(b.floors, (f ->> 'floors')::integer),
    updated_at        = now()
   where b.id = p_id and b.deleted_at is null;
end
$fn$;

revoke all on function public.map_set_transcript(uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.map_set_transcript(uuid, text, jsonb, text) to service_role;

-- Governorate, wilayat and area from the reverse geocoder, into empty fields
-- only (the admin's own correction is never overwritten), and the answer kept
-- by rounded coordinate so the same spot is never asked twice.
create or replace function public.map_set_place(
  p_kind        text,
  p_id          uuid,
  p_key         text,
  p_governorate text,
  p_wilayat     text,
  p_area        text,
  p_raw         jsonb
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
begin
  if p_key is not null then
    insert into public.map_geocode_cache (key, governorate, wilayat, area, raw)
    values (left(p_key, 40), left(p_governorate, 120), left(p_wilayat, 120), left(p_area, 120), p_raw)
    on conflict (key) do update
      set governorate = excluded.governorate, wilayat = excluded.wilayat,
          area = excluded.area, raw = excluded.raw, updated_at = now();
  end if;
  if p_id is null then
    return;
  end if;
  if p_kind = 'office' then
    update public.map_offices
       set governorate = coalesce(governorate, left(p_governorate, 120)),
           wilayat     = coalesce(wilayat, left(p_wilayat, 120)),
           area        = coalesce(area, left(p_area, 120)),
           updated_at  = now()
     where id = p_id;
  else
    update public.map_buildings
       set governorate = coalesce(governorate, left(p_governorate, 120)),
           wilayat     = coalesce(wilayat, left(p_wilayat, 120)),
           area        = coalesce(area, left(p_area, 120)),
           updated_at  = now()
     where id = p_id;
  end if;
end
$fn$;

revoke all on function public.map_set_place(text, uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.map_set_place(text, uuid, text, text, text, text, jsonb) to service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  5. The media bucket (photos and voice notes) — private, admin only
-- ═══════════════════════════════════════════════════════════════════════════

do $do$
begin
  if not exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    raise notice '0067: storage schema absent (PGlite test harness); skipping the map-media bucket.';
    return;
  end if;

  execute $sql$
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('map-media', 'map-media', false, 15728640,
            array['image/jpeg', 'image/png', 'image/webp', 'image/heic',
                  'audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/x-m4a', 'audio/aac'])
    on conflict (id) do update
      set public = excluded.public,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types
  $sql$;

  execute 'drop policy if exists map_media_select on storage.objects';
  execute $sql$
    create policy map_media_select on storage.objects
      for select to authenticated
      using (bucket_id = 'map-media' and app.is_platform_admin())
  $sql$;
  execute 'drop policy if exists map_media_insert on storage.objects';
  execute $sql$
    create policy map_media_insert on storage.objects
      for insert to authenticated
      with check (bucket_id = 'map-media' and app.is_platform_admin())
  $sql$;
  execute 'drop policy if exists map_media_update on storage.objects';
  execute $sql$
    create policy map_media_update on storage.objects
      for update to authenticated
      using (bucket_id = 'map-media' and app.is_platform_admin())
      with check (bucket_id = 'map-media' and app.is_platform_admin())
  $sql$;
end
$do$;

select public.install_updated_at_triggers();
select public.assert_security_invariants();
