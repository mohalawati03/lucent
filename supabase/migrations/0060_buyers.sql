-- 0060_buyers.sql
--
-- THE CUSTOMER RECORD (the website's /sales page: "The customer record holds
-- what they want, their budget and areas, every property shown to them, every
-- call, and the outcome. Lucent matches them to new properties — four
-- customers match this property — and one tap sends it to them on WhatsApp.")
--
--   public.buyers           a customer looking to buy: what they want (types,
--                           areas, bedrooms, a budget), the agent looking after
--                           them, where they came from, and where it ended
--   public.buyer_activities what happened with them, in order: calls,
--                           viewings, properties shown or sent, enquiries from
--                           the website, offers, outcomes — append-only
--   match_buyers_for_listing / match_listings_for_buyer
--                           the matching, both ways, inside the office
--
-- A customer is the office's own record of a person who is not (yet) anybody
-- in the rental ledger, so no portal reaches either table; staff work them.
--
-- Idempotent throughout.

-- ═══════════════════════════════════════════════════════════════════════════
--  1. buyers
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.buyers (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations(id) on delete cascade,
  name             text not null check (char_length(name) between 1 and 200),
  phone            text check (phone is null or char_length(phone) <= 40),
  email            text check (email is null or char_length(email) <= 200),
  -- to live in, or as an investment (a tenanted unit's yield matters then)
  purpose          text not null default 'live' check (purpose in ('live', 'invest')),
  wants_types      text[] not null default '{}' check (cardinality(wants_types) <= 16),
  areas            text[] not null default '{}' check (cardinality(areas) <= 20),
  budget_min_baisa bigint check (budget_min_baisa is null or budget_min_baisa >= 0),
  budget_max_baisa bigint check (budget_max_baisa is null or budget_max_baisa >= 0),
  bedrooms_min     smallint check (bedrooms_min is null or bedrooms_min between 0 and 20),
  agent_user_id    uuid references public.users(id) on delete set null,
  source           text not null default 'office'
                     check (source in ('office', 'walk_in', 'phone', 'whatsapp', 'website',
                                       'referral', 'instagram')),
  status           text not null default 'active' check (status in ('active', 'won', 'lost')),
  notes            text check (notes is null or char_length(notes) <= 4000),
  deleted_at       timestamptz,
  deleted_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (budget_min_baisa is null or budget_max_baisa is null or budget_min_baisa <= budget_max_baisa)
);

create index if not exists buyers_org_idx on public.buyers (org_id, created_at desc) where deleted_at is null;
create index if not exists buyers_agent_idx on public.buyers (agent_user_id) where deleted_at is null;
-- the website's enquiries find a returning customer by phone
create index if not exists buyers_org_phone_idx on public.buyers (org_id, phone) where deleted_at is null;

drop trigger if exists buyers_stamp_deleted_by on public.buyers;
create trigger buyers_stamp_deleted_by
  before insert or update on public.buyers
  for each row execute function public.stamp_deleted_by();

alter table public.buyers enable row level security;
alter table public.buyers force row level security;

drop policy if exists buyers_staff_select on public.buyers;
create policy buyers_staff_select on public.buyers
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
    and (deleted_at is null or app.has_product_role('property', 'manager'))
  );

drop policy if exists buyers_platform_select on public.buyers;
create policy buyers_platform_select on public.buyers
  for select to authenticated
  using (app.has_support_session(org_id));

drop policy if exists buyers_staff_insert on public.buyers;
create policy buyers_staff_insert on public.buyers
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and (agent_user_id is null or app.is_colleague(agent_user_id))
    and deleted_at is null
  );

drop policy if exists buyers_staff_update on public.buyers;
create policy buyers_staff_update on public.buyers
  for update to authenticated
  using (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and deleted_at is null
  )
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and (agent_user_id is null or app.is_colleague(agent_user_id))
  );

drop policy if exists buyers_manager_update on public.buyers;
create policy buyers_manager_update on public.buyers
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and (agent_user_id is null or app.is_colleague(agent_user_id))
  );

revoke all on public.buyers from anon, authenticated;
grant select (
  id, org_id, name, phone, email, purpose, wants_types, areas, budget_min_baisa,
  budget_max_baisa, bedrooms_min, agent_user_id, source, status, notes,
  deleted_at, deleted_by, created_at, updated_at
) on public.buyers to authenticated;
grant insert (
  id, org_id, name, phone, email, purpose, wants_types, areas, budget_min_baisa,
  budget_max_baisa, bedrooms_min, agent_user_id, source, status, notes,
  created_at, updated_at
) on public.buyers to authenticated;
grant update (
  name, phone, email, purpose, wants_types, areas, budget_min_baisa,
  budget_max_baisa, bedrooms_min, agent_user_id, source, status, notes,
  deleted_at, deleted_by, updated_at
) on public.buyers to authenticated;
grant all on public.buyers to service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  2. buyer_activities
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Append-only: a call that went differently is a new line, not an edit, so the
-- record of what the office did with a customer stays the record.
create table if not exists public.buyer_activities (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  buyer_id    uuid not null references public.buyers(id) on delete cascade,
  kind        text not null
                check (kind in ('call', 'viewing', 'shown', 'note', 'enquiry', 'offer', 'outcome')),
  -- the property it was about, when it was about one
  listing_id  uuid references public.unit_sale_listings(id) on delete set null,
  body        text check (body is null or char_length(body) <= 2000),
  outcome     text check (outcome is null or outcome in
                ('interested', 'not_interested', 'follow_up', 'offer_made', 'bought')),
  occurred_at timestamptz not null default now(),
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);

create index if not exists buyer_activities_buyer_idx on public.buyer_activities (buyer_id, occurred_at desc);
create index if not exists buyer_activities_listing_idx on public.buyer_activities (listing_id);

drop trigger if exists buyer_activities_stamp_created_by on public.buyer_activities;
create trigger buyer_activities_stamp_created_by
  before insert or update on public.buyer_activities
  for each row execute function public.stamp_actor_column('created_by');

alter table public.buyer_activities enable row level security;
alter table public.buyer_activities force row level security;

drop policy if exists buyer_activities_staff_select on public.buyer_activities;
create policy buyer_activities_staff_select on public.buyer_activities
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_product_role('property', 'staff'));

drop policy if exists buyer_activities_platform_select on public.buyer_activities;
create policy buyer_activities_platform_select on public.buyer_activities
  for select to authenticated
  using (app.has_support_session(org_id));

-- The buyer (and the listing, when named) must be the office's own; the
-- subqueries read both tables under their own RLS, so a foreign row is
-- invisible and matches nothing.
drop policy if exists buyer_activities_staff_insert on public.buyer_activities;
create policy buyer_activities_staff_insert on public.buyer_activities
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and buyer_id in (
      select b.id from public.buyers b
       where b.org_id = app.current_org_id() and b.deleted_at is null
    )
    and (listing_id is null or listing_id in (
      select l.id from public.unit_sale_listings l
       where l.org_id = app.current_org_id() and l.deleted_at is null
    ))
  );

revoke all on public.buyer_activities from anon, authenticated;
grant select (
  id, org_id, buyer_id, kind, listing_id, body, outcome, occurred_at, created_by, created_at
) on public.buyer_activities to authenticated;
-- created_by is stamped from the session (the trigger above); it is on no
-- write list, the rule every attribution column but two keeps (0006).
grant insert (
  id, org_id, buyer_id, kind, listing_id, body, outcome, occurred_at, created_at
) on public.buyer_activities to authenticated;
grant all on public.buyer_activities to service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  3. Matching
-- ═══════════════════════════════════════════════════════════════════════════
--
-- A customer matches a property when every want they stated fits it, and a
-- want they left blank matches anything: the type is one they listed, the
-- price is within their budget, the area is one they named (the building's
-- area, compared without case), and it has at least the bedrooms they asked
-- for (the unit's own count, or its attributes' for a villa or a whole
-- building). Active customers and open listings only. Both functions answer
-- inside the caller's own office and refuse an id from another.

create or replace function app.listing_fits_buyer(
  p_type      text,
  p_price     bigint,
  p_area      text,
  p_bedrooms  integer,
  p_buyer     public.buyers
) returns boolean
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select (cardinality(p_buyer.wants_types) = 0 or p_type = any (p_buyer.wants_types))
     and (p_buyer.budget_max_baisa is null or p_price <= p_buyer.budget_max_baisa)
     and (p_buyer.budget_min_baisa is null or p_price >= p_buyer.budget_min_baisa)
     and (cardinality(p_buyer.areas) = 0
          or lower(btrim(coalesce(p_area, ''))) = any (
               select lower(btrim(a)) from unnest(p_buyer.areas) a
             ))
     and (p_buyer.bedrooms_min is null or coalesce(p_bedrooms, 0) >= p_buyer.bedrooms_min)
$fn$;

revoke all on function app.listing_fits_buyer(text, bigint, text, integer, public.buyers) from public, anon;
grant execute on function app.listing_fits_buyer(text, bigint, text, integer, public.buyers)
  to authenticated, service_role;

create or replace function public.match_buyers_for_listing(p_listing_id uuid)
returns table (
  buyer_id         uuid,
  name             text,
  phone            text,
  budget_max_baisa bigint,
  areas            text[],
  agent_user_id    uuid,
  last_shown_at    timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org      uuid := app.current_org_id();
  v_type     text;
  v_price    bigint;
  v_area     text;
  v_bedrooms integer;
begin
  if v_org is null or not app.has_product_role('property', 'staff') then
    raise exception 'not permitted to match customers for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  select u.type::text, l.asking_price_baisa, b.area,
         coalesce(u.bedrooms, case when (u.attributes ->> 'bedrooms') ~ '^[0-9]{1,2}$' then (u.attributes ->> 'bedrooms')::integer end)
    into v_type, v_price, v_area, v_bedrooms
    from public.unit_sale_listings l
    join public.units u     on u.id = l.unit_id
    join public.buildings b on b.id = u.building_id
   where l.id = p_listing_id
     and l.org_id = v_org
     and l.deleted_at is null;
  if not found then
    raise exception 'sale listing % is not available to this caller', p_listing_id
      using errcode = 'check_violation';
  end if;

  return query
  select x.id, x.name, x.phone, x.budget_max_baisa, x.areas, x.agent_user_id,
         (select max(a.occurred_at) from public.buyer_activities a
           where a.buyer_id = x.id and a.listing_id = p_listing_id and a.kind = 'shown')
    from public.buyers x
   where x.org_id = v_org
     and x.deleted_at is null
     and x.status = 'active'
     and app.listing_fits_buyer(v_type, v_price, v_area, v_bedrooms, x)
   order by x.created_at desc;
end
$fn$;

revoke all on function public.match_buyers_for_listing(uuid) from public;
grant execute on function public.match_buyers_for_listing(uuid) to authenticated, service_role;

create or replace function public.match_listings_for_buyer(p_buyer_id uuid)
returns table (
  listing_id         uuid,
  sale_number        text,
  unit_id            uuid,
  unit_number        text,
  unit_type          text,
  building_name_en   text,
  building_name_ar   text,
  area               text,
  asking_price_baisa bigint,
  last_shown_at      timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org   uuid := app.current_org_id();
  v_buyer public.buyers;
begin
  if v_org is null or not app.has_product_role('property', 'staff') then
    raise exception 'not permitted to match properties for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_buyer
    from public.buyers
   where id = p_buyer_id and org_id = v_org and deleted_at is null;
  if not found then
    raise exception 'customer % is not available to this caller', p_buyer_id
      using errcode = 'check_violation';
  end if;

  return query
  select l.id, l.sale_number, u.id, u.unit_number, u.type::text, b.name_en, b.name_ar,
         b.area, l.asking_price_baisa,
         (select max(a.occurred_at) from public.buyer_activities a
           where a.buyer_id = p_buyer_id and a.listing_id = l.id and a.kind = 'shown')
    from public.unit_sale_listings l
    join public.units u     on u.id = l.unit_id and u.deleted_at is null
    join public.buildings b on b.id = u.building_id and b.deleted_at is null
   where l.org_id = v_org
     and l.deleted_at is null
     and l.status = 'for_sale'
     and app.listing_fits_buyer(
           u.type::text, l.asking_price_baisa, b.area,
           coalesce(u.bedrooms, case when (u.attributes ->> 'bedrooms') ~ '^[0-9]{1,2}$' then (u.attributes ->> 'bedrooms')::integer end), v_buyer)
   order by l.created_at desc;
end
$fn$;

revoke all on function public.match_listings_for_buyer(uuid) from public;
grant execute on function public.match_listings_for_buyer(uuid) to authenticated, service_role;

select public.install_updated_at_triggers();
select public.assert_security_invariants();
