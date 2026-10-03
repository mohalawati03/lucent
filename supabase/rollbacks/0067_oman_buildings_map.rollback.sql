-- ROLLBACK for 0067_oman_buildings_map.sql
--
-- Run BY HAND, only if 0067 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- RESTORED VERBATIM: public.admin_prospect_save (0052), and the prospects
-- source check without 'field_map' — any prospect that came off the map is
-- filed as 'other' first (its notes still say which building it was), or the
-- old check could not be put back.
--
-- DROPPED (0067 created them): every map function, the status-machine and
-- visit-trail triggers, and the map-media storage policies.
--
-- LEFT IN PLACE, on purpose: the tables map_buildings, map_offices,
-- map_visits and map_geocode_cache, and the map-media bucket with its files.
-- They are the founder's field survey — pins, numbers, photos, voice notes —
-- and nothing older reads them. With the functions gone no client can reach
-- them (no client grant writes them; the read policy is the admin's alone).
-- Drop them by hand only if the survey itself is to be destroyed.
--
-- BEFORE RUNNING: deploy the platform without /admin/map in the same release.

drop function if exists public.map_viewport(double precision, double precision, double precision, double precision, integer, jsonb);
drop function if exists public.map_nearby(double precision, double precision, integer);
drop function if exists public.map_detail(text, uuid);
drop function if exists public.map_search(text);
drop function if exists public.map_review_queue(integer);
drop function if exists public.map_research_list(integer);
drop function if exists public.map_coverage();
drop function if exists public.map_route_candidates(jsonb, integer);
drop function if exists public.map_places();
drop function if exists public.map_summary();
drop function if exists public.map_capture_building(jsonb);
drop function if exists public.map_capture_office(jsonb);
drop function if exists public.map_update_building(uuid, jsonb);
drop function if exists public.map_update_office(uuid, jsonb);
drop function if exists public.map_attach_media(text, uuid, jsonb);
drop function if exists public.map_log_visit(jsonb);
drop function if exists public.map_delete(text, uuid);
drop function if exists public.map_convert_to_prospect(text, uuid);
drop function if exists public.map_set_transcript(uuid, text, jsonb, text);
drop function if exists public.map_set_place(text, uuid, text, text, text, text, jsonb);
drop function if exists app.map_text(jsonb, text, integer);

drop trigger if exists map_buildings_promote on public.map_buildings;
drop trigger if exists map_offices_promote on public.map_offices;
drop trigger if exists map_buildings_status_visit on public.map_buildings;
drop trigger if exists map_offices_status_visit on public.map_offices;
drop function if exists app.map_promote_on_contact();
drop function if exists app.map_office_promote_on_contact();
drop function if exists app.map_record_status_visit();

update public.prospects set source = 'other' where source = 'field_map';
alter table public.prospects drop constraint if exists prospects_source_check;
alter table public.prospects add constraint prospects_source_check check (source in (
  'website', 'instagram', 'call_in', 'whatsapp', 'referral', 'walk_in', 'other'));

-- 0052, verbatim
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
  if v_source not in ('website', 'instagram', 'call_in', 'whatsapp', 'referral', 'walk_in', 'other') then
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

do $do$
begin
  if not exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    return;
  end if;
  execute 'drop policy if exists map_media_select on storage.objects';
  execute 'drop policy if exists map_media_insert on storage.objects';
  execute 'drop policy if exists map_media_update on storage.objects';
end
$do$;

select public.assert_security_invariants();
