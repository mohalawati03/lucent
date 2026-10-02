-- 0061_public_listings.sql
--
-- THE PUBLIC LISTINGS WEBSITE (the website's /sales page: "Public, bilingual
-- and open without a login, in your logo and colours, and shareable on
-- WhatsApp with a proper preview. Owner details are never shown: buyers reach
-- the agent handling that property, by WhatsApp or by form.")
--
-- The site is served by the platform app on the office's own address. A
-- visitor holds no database credential at all — anon keeps its single grant
-- (the marketing lead form) — so the site's server reads through three
-- service-role doors, each projecting only what a stranger may see:
--
--   public.public_listings(org)          the office's published, open listings
--   public.public_listing(org, number)   one listing, with its photos
--   public.submit_listing_enquiry(...)   a visitor's question: it finds or
--                                        files the customer (by phone), writes
--                                        the enquiry into their history, and
--                                        tells the listing's agent — or, with
--                                        no agent, the office's managers
--
-- What none of them ever returns: the owner, the buyer, offers, commission,
-- notes, the unit's internal accounts, the exact address. The agent's name,
-- photo and phone ARE returned — reaching the agent is the point.
--
-- Idempotent throughout.

-- The price a tenanted listing earns, as a yield: a year of its current
-- contract's rent (rent_baisa is monthly) over the asking price. Null when it
-- is not let on a recurring contract.
create or replace function app.listing_yield_percent(p_unit_id uuid, p_price bigint)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select case
           when coalesce(p_price, 0) <= 0 then null
           else round(c.rent_baisa * 12 * 100.0 / p_price, 1)
         end
    from public.contracts c
   where c.unit_id = p_unit_id
     and c.deleted_at is null
     and c.status in ('active', 'expiring')
     and c.payment_frequency in ('monthly', 'quarterly', 'semi_annual', 'annual')
   order by c.start_date desc
   limit 1
$fn$;

revoke all on function app.listing_yield_percent(uuid, bigint) from public, anon, authenticated;
grant execute on function app.listing_yield_percent(uuid, bigint) to service_role;

create or replace function public.public_listings(p_org_id uuid)
returns table (
  listing_id         uuid,
  sale_number        text,
  status             text,
  title_en           text,
  title_ar           text,
  asking_price_baisa bigint,
  unit_type          text,
  bedrooms           integer,
  bathrooms          integer,
  area_sqm           numeric,
  area               text,
  governorate        text,
  cover_path         text,
  photo_count        integer,
  yield_percent      numeric,
  published_at       timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select l.id, l.sale_number, l.status, l.title_en, l.title_ar, l.asking_price_baisa,
         u.type::text,
         coalesce(u.bedrooms::integer,
                  case when (u.attributes ->> 'bedrooms') ~ '^[0-9]{1,2}$'
                       then (u.attributes ->> 'bedrooms')::integer end),
         coalesce(u.bathrooms::integer,
                  case when (u.attributes ->> 'bathrooms') ~ '^[0-9]{1,2}$'
                       then (u.attributes ->> 'bathrooms')::integer end),
         u.area_sqm,
         b.area, b.governorate,
         (select p.path from public.unit_photos p where p.unit_id = u.id
           order by p.position, p.created_at limit 1),
         (select count(*)::integer from public.unit_photos p where p.unit_id = u.id),
         app.listing_yield_percent(u.id, l.asking_price_baisa),
         l.published_at
    from public.unit_sale_listings l
    join public.units u     on u.id = l.unit_id and u.deleted_at is null
    join public.buildings b on b.id = u.building_id and b.deleted_at is null
    join public.organizations o on o.id = l.org_id
   where l.org_id = p_org_id
     and l.published
     and l.deleted_at is null
     and l.status in ('for_sale', 'under_offer')
     and u.availability <> 'sold'
   order by l.published_at desc nulls last, l.created_at desc
$fn$;

revoke all on function public.public_listings(uuid) from public, anon, authenticated;
grant execute on function public.public_listings(uuid) to service_role;

create or replace function public.public_listing(p_org_id uuid, p_sale_number text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_row jsonb;
begin
  select jsonb_build_object(
           'listing_id', l.id,
           'sale_number', l.sale_number,
           'status', l.status,
           'title_en', l.title_en,
           'title_ar', l.title_ar,
           'description_en', l.description_en,
           'description_ar', l.description_ar,
           'asking_price_baisa', l.asking_price_baisa,
           'unit_type', u.type::text,
           'bedrooms', u.bedrooms,
           'bathrooms', u.bathrooms,
           'area_sqm', u.area_sqm,
           'floor', u.floor,
           'furnished', u.furnished,
           'attributes', u.attributes,
           'area', b.area,
           'governorate', b.governorate,
           'yield_percent', app.listing_yield_percent(u.id, l.asking_price_baisa),
           'published_at', l.published_at,
           'photos', coalesce((
             select jsonb_agg(jsonb_build_object('path', p.path, 'width', p.width, 'height', p.height)
                              order by p.position, p.created_at)
               from public.unit_photos p where p.unit_id = u.id
           ), '[]'::jsonb),
           'agent', case when a.id is null then null else jsonb_build_object(
             'name', a.name,
             'name_ar', a.name_ar,
             'phone', a.phone,
             'avatar_url', a.avatar_url
           ) end
         )
    into v_row
    from public.unit_sale_listings l
    join public.units u     on u.id = l.unit_id and u.deleted_at is null
    join public.buildings b on b.id = u.building_id and b.deleted_at is null
    left join public.users a on a.id = l.agent_user_id and a.is_active
   where l.org_id = p_org_id
     and l.sale_number = p_sale_number
     and l.published
     and l.deleted_at is null
     and l.status in ('for_sale', 'under_offer')
     and u.availability <> 'sold';
  return v_row;
end
$fn$;

revoke all on function public.public_listing(uuid, text) from public, anon, authenticated;
grant execute on function public.public_listing(uuid, text) to service_role;

-- A visitor's enquiry. The phone is the customer's identity here: a returning
-- visitor (same office, same digits) is found rather than duplicated. The
-- enquiry is a line in their history; the notification goes to the listing's
-- agent, or to the office's managers when the listing has none.
create or replace function public.submit_listing_enquiry(
  p_org_id     uuid,
  p_listing_id uuid,
  p_name       text,
  p_phone      text,
  p_message    text
) returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_listing  public.unit_sale_listings;
  v_digits   text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_name     text := left(btrim(coalesce(p_name, '')), 200);
  v_message  text := left(btrim(coalesce(p_message, '')), 2000);
  v_buyer    uuid;
  v_title_en text;
  v_title_ar text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'an enquiry arrives through the listings site''s server'
      using errcode = 'insufficient_privilege';
  end if;
  if v_name = '' or length(v_digits) < 7 then
    raise exception 'an enquiry needs a name and a phone number'
      using errcode = 'check_violation';
  end if;

  select * into v_listing
    from public.unit_sale_listings
   where id = p_listing_id
     and org_id = p_org_id
     and published
     and deleted_at is null
     and status in ('for_sale', 'under_offer');
  if not found then
    raise exception 'listing % is not open for enquiries', p_listing_id
      using errcode = 'check_violation';
  end if;

  select b.id into v_buyer
    from public.buyers b
   where b.org_id = p_org_id
     and b.deleted_at is null
     and regexp_replace(coalesce(b.phone, ''), '[^0-9]', '', 'g') = v_digits
   order by b.created_at
   limit 1;

  if v_buyer is null then
    insert into public.buyers (org_id, name, phone, source, agent_user_id)
    values (p_org_id, v_name, left(btrim(p_phone), 40), 'website', v_listing.agent_user_id)
    returning id into v_buyer;
  end if;

  insert into public.buyer_activities (org_id, buyer_id, kind, listing_id, body)
  values (p_org_id, v_buyer, 'enquiry', p_listing_id, nullif(v_message, ''));

  v_title_en := coalesce(v_listing.title_en, v_listing.sale_number);
  v_title_ar := coalesce(v_listing.title_ar, v_listing.title_en, v_listing.sale_number);

  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select p_org_id, r.id, 'listing_enquiry',
         'New enquiry: ' || v_title_en,
         'استفسار جديد: ' || v_title_ar,
         v_name || ' · ' || left(btrim(p_phone), 40),
         v_name || ' · ' || left(btrim(p_phone), 40),
         'buyer', v_buyer,
         null
    from public.users r
   where r.org_id = p_org_id
     and r.is_active
     and (
       r.id = v_listing.agent_user_id
       or (v_listing.agent_user_id is null and exists (
             select 1 from public.user_product_roles upr
              where upr.user_id = r.id and upr.org_id = p_org_id
                and upr.product = 'property' and upr.role in ('owner', 'manager')
           ))
     );

  return v_buyer;
end
$fn$;

revoke all on function public.submit_listing_enquiry(uuid, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.submit_listing_enquiry(uuid, uuid, text, text, text) to service_role;

select public.assert_security_invariants();
