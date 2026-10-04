-- ROLLBACK for 0070_map_contacts.sql
--
-- Run BY HAND, only if 0070 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- RESTORED VERBATIM (0067): map_viewport, map_coverage, map_route_candidates,
-- map_detail, map_search, map_capture_building, map_capture_office,
-- map_convert_to_prospect — the versions that read the sign's numbers only.
--
-- DROPPED (0070 created them): map_contact_upsert, map_contact_delete, the
-- contacts trigger and its function, app.map_insert_contacts and
-- app.map_pin_numbers.
--
-- LEFT IN PLACE, on purpose: the table map_contacts and the
-- contact_phone_count columns — the people the founder recorded are survey
-- data; nothing restored here reads them, and no client can write them.
--
-- BEFORE RUNNING: deploy the platform without the contacts section and quick
-- capture's extra numbers in the same release.

drop trigger if exists map_contacts_sync on public.map_contacts;
drop function if exists app.map_contacts_sync();
drop function if exists public.map_contact_upsert(jsonb);
drop function if exists public.map_contact_delete(uuid);

-- 0067, verbatim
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

drop function if exists app.map_insert_contacts(uuid, uuid, jsonb);
drop function if exists app.map_pin_numbers(text, uuid);

select public.assert_security_invariants();
