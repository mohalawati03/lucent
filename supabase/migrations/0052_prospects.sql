-- 0052 · Prospects — Lucent's own sales pipeline (the Oct 2026 website spec §10)
--
-- The website's demo-request form lands HERE, directly, as a lead with
-- tomorrow as its next action — "the website feeding the CRM directly is the
-- whole point; don't let a web lead land in an inbox and die there". The
-- founder works the pipeline from /admin/prospects: a call or an Instagram
-- enquiry is added by hand with its source, and every prospect carries a stage
-- and a next-action date.
--
-- Built exactly like the referral programme's tables (0047): Lucent's own
-- data, no org_id, no client grant, forced row security with ONE admin-select
-- policy that opens nothing on its own (there is no client grant for it to
-- open). Every read and write goes through a definer function that decides
-- who is asking:
--
--   public.prospect_submit(jsonb)           the website's door — SERVICE ROLE ONLY
--                                           (reached through the platform's
--                                           /api/internal/prospects, behind the
--                                           shared secret)
--   public.admin_prospects_list()            platform admin
--   public.admin_prospect_save(uuid, jsonb)  platform admin with 2FA (aal2)
--   public.admin_prospect_delete(uuid)       platform admin with 2FA (aal2)
--
-- A new website prospect also raises an admin notification ('prospect_new'),
-- which the existing mailer (flushAdminNotifications) emails to the founder.
--
-- Idempotent throughout: if not exists, drop-and-create, create or replace.

-- ═══════════════════════════════════════════════════════════════════════════
--  1. The table
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.prospects (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  name             text not null check (char_length(btrim(name)) between 1 and 200),
  office_name      text check (office_name is null or char_length(office_name) <= 200),
  phone            text check (phone is null or char_length(phone) <= 40),
  email            text check (email is null or (
                     char_length(email) <= 320 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  area             text check (area is null or char_length(area) <= 120),
  unit_count       integer check (unit_count is null or unit_count between 0 and 1000000),
  interest         text check (interest is null or interest in ('rental', 'sales', 'both')),
  current_system   text check (current_system is null
                     or current_system in ('excel', 'notebook', 'software', 'nothing')),
  message          text check (message is null or char_length(message) <= 2000),
  source           text not null default 'website' check (source in (
                     'website', 'instagram', 'call_in', 'whatsapp', 'referral', 'walk_in', 'other')),
  stage            text not null default 'lead' check (stage in (
                     'lead', 'contacted', 'demo', 'proposal', 'won', 'lost')),
  next_action_date date,
  notes            text check (notes is null or char_length(notes) <= 4000),
  locale           text check (locale is null or locale in ('en', 'ar')),
  source_page      text check (source_page is null or char_length(source_page) <= 200),
  -- a prospect nobody can reach is not a prospect
  constraint prospects_reachable check (phone is not null or email is not null)
);

create index if not exists prospects_pipeline_idx
  on public.prospects (stage, next_action_date);
create index if not exists prospects_recent_idx
  on public.prospects (created_at desc);
create index if not exists prospects_phone_idx
  on public.prospects (app.phone_digits(phone)) where phone is not null;

revoke all on public.prospects from anon, authenticated;
alter table public.prospects enable row level security;
alter table public.prospects force row level security;
grant all on public.prospects to service_role;
drop policy if exists prospects_admin_select on public.prospects;
create policy prospects_admin_select on public.prospects
  for select to authenticated using (app.is_platform_admin());

drop trigger if exists prospects_touch_updated_at on public.prospects;
create trigger prospects_touch_updated_at before update on public.prospects
  for each row execute function public.touch_updated_at();

-- The notification centre learns one more kind of event.
alter table public.admin_notifications drop constraint if exists admin_notifications_kind_check;
alter table public.admin_notifications add constraint admin_notifications_kind_check
  check (kind in (
    'affiliate_signup', 'referral_signup', 'referral_converted',
    'commission_eligible', 'affiliate_suspicious', 'payout_recorded',
    'prospect_new'));

-- ═══════════════════════════════════════════════════════════════════════════
--  2. Reading a payload
-- ═══════════════════════════════════════════════════════════════════════════

-- One text field of a payload: trimmed, empty as null, cut to its column.
create or replace function app.prospect_text(p jsonb, p_key text, p_max integer)
  returns text
language sql immutable set search_path = public, pg_temp
as $fn$
  select left(nullif(btrim(coalesce(p ->> p_key, '')), ''), p_max)
$fn$;

revoke all on function app.prospect_text(jsonb, text, integer) from public, anon, authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
--  3. The website's door (service role only)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Validates, files the enquiry as a lead due tomorrow (Muscat's tomorrow), and
-- tells the founder. The same phone number inside 24 hours is the same person
-- pressing twice — the first row keeps its place, takes any detail it was
-- missing, and no second notification goes out.
create or replace function public.prospect_submit(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_name     text := app.prospect_text(p, 'name', 200);
  v_office   text := app.prospect_text(p, 'office_name', 200);
  v_phone    text := app.prospect_text(p, 'phone', 40);
  v_email    text := lower(app.prospect_text(p, 'email', 320));
  v_area     text := app.prospect_text(p, 'area', 120);
  v_message  text := app.prospect_text(p, 'message', 2000);
  v_units    integer;
  v_interest text := app.prospect_text(p, 'interest', 20);
  v_system   text := app.prospect_text(p, 'current_system', 20);
  v_source   text := coalesce(app.prospect_text(p, 'source', 20), 'website');
  v_locale   text := app.prospect_text(p, 'locale', 2);
  v_page     text := app.prospect_text(p, 'source_page', 200);
  v_existing uuid;
  v_id       uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'prospects arrive through the website''s server only'
      using errcode = 'insufficient_privilege';
  end if;

  if v_name is null then
    raise exception 'a name is required' using errcode = 'check_violation';
  end if;
  if v_phone is null and v_email is null then
    raise exception 'a phone number or an email is required' using errcode = 'check_violation';
  end if;

  if (p ->> 'unit_count') ~ '^\s*\d{1,7}\s*$' then
    v_units := least(btrim(p ->> 'unit_count')::integer, 1000000);
  end if;
  if v_interest not in ('rental', 'sales', 'both') then v_interest := null; end if;
  if v_system not in ('excel', 'notebook', 'software', 'nothing') then v_system := null; end if;
  -- the website names only these two; anything else is the website itself
  if v_source not in ('website', 'instagram') then v_source := 'website'; end if;
  if v_locale not in ('en', 'ar') then v_locale := null; end if;
  if v_email is not null and v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then v_email := null; end if;
  if v_phone is null and v_email is null then
    raise exception 'a phone number or an email is required' using errcode = 'check_violation';
  end if;

  if v_phone is not null and char_length(app.phone_digits(v_phone)) >= 7 then
    select id into v_existing
      from public.prospects
     where phone is not null
       and app.phone_digits(phone) = app.phone_digits(v_phone)
       and created_at > now() - interval '24 hours'
     order by created_at desc
     limit 1;
  end if;

  if v_existing is not null then
    update public.prospects
       set office_name    = coalesce(office_name, v_office),
           email          = coalesce(email, v_email),
           area           = coalesce(area, v_area),
           unit_count     = coalesce(unit_count, v_units),
           interest       = coalesce(interest, v_interest),
           current_system = coalesce(current_system, v_system),
           message        = case
                              when v_message is null or v_message = message then message
                              when message is null then v_message
                              else left(message || E'\n\n' || v_message, 2000)
                            end
     where id = v_existing;
    return jsonb_build_object('id', v_existing, 'duplicate', true);
  end if;

  insert into public.prospects
    (name, office_name, phone, email, area, unit_count, interest, current_system,
     message, source, stage, next_action_date, locale, source_page)
  values
    (v_name, v_office, v_phone, v_email, v_area, v_units, v_interest, v_system,
     v_message, v_source, 'lead', (now() at time zone 'Asia/Muscat')::date + 1, v_locale, v_page)
  returning id into v_id;

  perform app.notify_admin(
    'prospect_new',
    'New demo request: ' || v_name || coalesce(' — ' || v_office, ''),
    'طلب عرض توضيحي جديد: ' || v_name || coalesce(' — ' || v_office, ''),
    concat_ws(' · ',
      v_phone, v_email,
      case when v_units is not null then v_units || ' units' end,
      case v_interest when 'rental' then 'rental' when 'sales' then 'sales' when 'both' then 'rental and sales' end,
      v_area),
    concat_ws(' · ',
      v_phone, v_email,
      case when v_units is not null then v_units || ' وحدة' end,
      case v_interest when 'rental' then 'الإيجارات' when 'sales' then 'المبيعات' when 'both' then 'الإيجارات والمبيعات' end,
      v_area),
    '/admin/prospects?open=' || v_id,
    'prospect:' || v_id
  );

  return jsonb_build_object('id', v_id, 'duplicate', false);
end
$fn$;

revoke all on function public.prospect_submit(jsonb) from public, anon, authenticated;
grant execute on function public.prospect_submit(jsonb) to service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  4. The admin's doors
-- ═══════════════════════════════════════════════════════════════════════════
--
-- They reuse 0047's admin gate, app.require_affiliate_admin(p_act): platform
-- admin to read, platform admin with a two-factor session to write. Despite
-- its name it is the platform desk's gate, and it is the one the security
-- census already recognises as caller-derived.

-- The pipeline: open prospects first, the most overdue next action on top;
-- won and lost at the foot.
create or replace function public.admin_prospects_list() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $fn$
begin
  perform app.require_affiliate_admin(false);
  return coalesce((
    select jsonb_agg(to_jsonb(p) order by
             case when p.stage in ('won', 'lost') then 1 else 0 end,
             p.next_action_date nulls last,
             p.created_at desc)
      from (select * from public.prospects order by created_at desc limit 2000) p
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.admin_prospects_list() from public, anon;
grant execute on function public.admin_prospects_list() to authenticated, service_role;

-- Create (p_id null) or update one prospect. The dialog sends every editable
-- field, so an update replaces them all; a manual entry names its source.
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

-- Remove one (spam through the form, a duplicate entered by hand).
create or replace function public.admin_prospect_delete(p_id uuid) returns void
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
begin
  perform app.require_affiliate_admin(true);
  delete from public.prospects where id = p_id;
  -- its notification points at nothing now
  delete from public.admin_notifications where dedupe_key = 'prospect:' || p_id;
end
$fn$;

revoke all on function public.admin_prospect_delete(uuid) from public, anon;
grant execute on function public.admin_prospect_delete(uuid) to authenticated, service_role;

select public.assert_security_invariants();
