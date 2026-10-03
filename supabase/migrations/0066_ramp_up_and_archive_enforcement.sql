-- 0066_ramp_up_and_archive_enforcement.sql
--
-- The founder's "Ramp-Up Offer + Archive Enforcement" (2026-10-04), on top of
-- 0064/0065's price list.
--
-- PART B FIRST — ARCHIVING IS A CONSEQUENCE, NOT A CHOICE. A unit is archived
-- only when nothing is happening in it, and the rule now lives in the table
-- itself: a trigger on units refuses archived_at being set past any of the
-- hard blocks, so no endpoint, import or bulk action can step round it — not
-- archive_unit, not the nightly rules, not a service-role script. Each block
-- answers with its own code (the hint) and, where it counts something, how
-- many (the detail), so the office reads the exact reason:
--
--   ancillary_contract  an income source (billboard, parking…) on an active contract
--   live_tenancy        an active tenancy
--   scheduled_cheque    cheques still to clear            (detail: how many)
--   scheduled_instalment sale instalments still to collect (detail: how many)
--   scheduled_payment   rent still scheduled or owed       (detail: how many)
--   charge_this_month   a charge raised this month
--   published_listing   on the office's public listings site
--   open_listing        listed for sale
--   reserved            reserved (rent or sale)
--   tenant_portal       its tenant still signs in to the portal
--
-- archive_units archives many at once, all or none. Every archive and restore
-- is written to unit_archive_events, which the admin's quiet review flags read.
--
-- WHY THE LOOPHOLE MOSTLY CLOSES ITSELF (keep this; do not "harden" past it):
-- to fake an archive an office must not enter its tenancies at all — no
-- contracts, no cheque schedules, no tenant records — which costs it cheque
-- tracking, expiry alerts, owner statements, the tenant portal and the
-- dashboard. It would pay 25 OMR a month for an empty database while running
-- the business in Excel, the problem it bought Lucent to solve. The product is
-- the enforcement: these blocks stop the casual attempt, the uselessness of a
-- hollow account stops the serious one. So the blocks are strict and the flags
-- quiet: no surveillance, no accusatory email, no automatic suspension. A
-- false accusation costs more than any underbilling.
--
-- PART A — THE RAMP-UP OFFER (عرض البداية). Granted by Lucent's admin only,
-- with a reason, once per office ever, 1–6 months (3 by default): while it
-- runs a MONTHLY invoice bills only the units actually EARNING — let, sold
-- with instalments still being collected, or reserved — with the bracket of
-- that count and the 25 OMR minimum and 250 OMR maximum as always, and the
-- line carries both counts and the saving. An ANNUAL term still pays its ten
-- months up front; each ramp month's saving is credited to the renewal. Full
-- price returns on the 1st after the ramp's last day, and the owner is warned
-- at 30, 14 and 3 days before.
--
-- Idempotent throughout.

-- ═══════════════════════════════════════════════════════════════════════════
--  B1. The hard blocks
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function app.unit_archive_blocker(
  p_unit_id     uuid,
  p_month_start date
) returns text
language sql
stable
set search_path = public, pg_temp
as $fn$
  select case
    when exists (
      select 1
        from public.units u
        join public.contracts c on c.unit_id = u.id
       where u.id = p_unit_id
         and app.is_income_source(u.type)
         and c.deleted_at is null
         and c.status in ('active', 'expiring')
    ) then 'ancillary_contract'
    when exists (
      select 1 from public.contracts c
       where c.unit_id = p_unit_id and c.deleted_at is null
         and c.status in ('active', 'expiring')
    ) then 'live_tenancy'
    when exists (
      select 1
        from public.cheques ch
        join public.contracts c on c.id = ch.contract_id
       where c.unit_id = p_unit_id and ch.deleted_at is null
         and ch.status in ('pending', 'deposited')
    ) then 'scheduled_cheque'
    when exists (
      select 1
        from public.unit_sale_installments i
        join public.unit_sale_listings l on l.id = i.listing_id
       where l.unit_id = p_unit_id and l.deleted_at is null
         and i.deleted_at is null
         and i.status in ('due', 'partially_paid')
    ) then 'scheduled_instalment'
    when exists (
      select 1
        from public.rent_charges rc
        join public.contracts c on c.id = rc.contract_id
       where c.unit_id = p_unit_id and rc.deleted_at is null
         and rc.status in ('upcoming', 'due', 'partially_paid', 'overdue')
    ) then 'scheduled_payment'
    when exists (
      select 1
        from public.rent_charges rc
        join public.contracts c on c.id = rc.contract_id
       where c.unit_id = p_unit_id and rc.deleted_at is null
         and (rc.due_date >= p_month_start
              or (rc.created_at at time zone 'Asia/Muscat')::date >= p_month_start)
    ) then 'charge_this_month'
    when exists (
      select 1 from public.unit_sale_listings l
       where l.unit_id = p_unit_id and l.deleted_at is null
         and l.published
         and l.status in ('for_sale', 'under_offer')
    ) then 'published_listing'
    when exists (
      select 1 from public.unit_sale_listings l
       where l.unit_id = p_unit_id and l.deleted_at is null
         and l.status in ('for_sale', 'under_offer')
    ) then 'open_listing'
    when exists (
      select 1 from public.units u
       where u.id = p_unit_id
         and (u.status = 'reserved' or u.availability = 'reserved')
    ) then 'reserved'
    -- the unit's last tenant still signs in to the portal to read it: a tenant
    -- with portal access whose most recent tenancy is this unit's
    when exists (
      select 1
        from public.contracts c
        join public.tenants t on t.id = c.tenant_id
       where c.unit_id = p_unit_id and c.deleted_at is null
         and t.deleted_at is null and t.portal_user_id is not null
         and not exists (
           select 1 from public.contracts c2
            where c2.tenant_id = t.id and c2.deleted_at is null
              and c2.unit_id <> p_unit_id and c2.start_date > c.start_date
         )
    ) then 'tenant_portal'
  end
$fn$;

revoke all on function app.unit_archive_blocker(uuid, date) from public, anon, authenticated;
grant execute on function app.unit_archive_blocker(uuid, date) to service_role;

-- How many things a counting block found (6 cheques, 4 instalments…), for the
-- message; 0 for the blocks that are a yes or a no.
create or replace function app.unit_archive_blocker_count(
  p_unit_id uuid,
  p_code    text
) returns integer
language sql
stable
set search_path = public, pg_temp
as $fn$
  select case p_code
    when 'scheduled_cheque' then (
      select count(*)::integer
        from public.cheques ch
        join public.contracts c on c.id = ch.contract_id
       where c.unit_id = p_unit_id and ch.deleted_at is null
         and ch.status in ('pending', 'deposited'))
    when 'scheduled_instalment' then (
      select count(*)::integer
        from public.unit_sale_installments i
        join public.unit_sale_listings l on l.id = i.listing_id
       where l.unit_id = p_unit_id and l.deleted_at is null
         and i.deleted_at is null and i.status in ('due', 'partially_paid'))
    when 'scheduled_payment' then (
      select count(*)::integer
        from public.rent_charges rc
        join public.contracts c on c.id = rc.contract_id
       where c.unit_id = p_unit_id and rc.deleted_at is null
         and rc.status in ('upcoming', 'due', 'partially_paid', 'overdue'))
    else 0
  end
$fn$;

revoke all on function app.unit_archive_blocker_count(uuid, text) from public, anon, authenticated;
grant execute on function app.unit_archive_blocker_count(uuid, text) to service_role;

create or replace function app.unit_archive_blocker_message(p_code text)
  returns text
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case p_code
    when 'ancillary_contract'   then 'a unit with an active ancillary contract cannot be archived'
    when 'live_tenancy'         then 'a unit with a live tenancy cannot be archived'
    when 'scheduled_cheque'     then 'a unit with cheques still to clear cannot be archived'
    when 'scheduled_instalment' then 'a unit with sale instalments still to collect cannot be archived'
    when 'scheduled_payment'    then 'a unit with rent still scheduled or owed cannot be archived'
    when 'charge_this_month'    then 'a unit with a charge this month cannot be archived'
    when 'published_listing'    then 'a unit on the office''s public listings site cannot be archived'
    when 'open_listing'         then 'a unit listed for sale cannot be archived'
    when 'reserved'             then 'a reserved unit cannot be archived'
    when 'tenant_portal'        then 'a unit whose tenant still has portal access cannot be archived'
    else 'this unit cannot be archived'
  end
$fn$;

revoke all on function app.unit_archive_blocker_message(text) from public, anon, authenticated;
grant execute on function app.unit_archive_blocker_message(text) to service_role;

-- The rule, in the table. Archiving (archived_at going from empty to set, or a
-- unit arriving already archived) passes only when nothing blocks it. The demo
-- clone copies rows as they are and stands outside it.
create or replace function app.guard_unit_archive() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_code text;
begin
  if app.demo_cloning() then
    return new;
  end if;
  if new.archived_at is null
     or (tg_op = 'UPDATE' and old.archived_at is not null) then
    return new;
  end if;

  v_code := app.unit_archive_blocker(
              new.id,
              date_trunc('month', now() at time zone 'Asia/Muscat')::date);
  if v_code is not null then
    raise exception '%', app.unit_archive_blocker_message(v_code)
      using errcode = 'check_violation',
            hint    = v_code,
            detail  = app.unit_archive_blocker_count(new.id, v_code)::text;
  end if;
  return new;
end
$fn$;

revoke all on function app.guard_unit_archive() from public, anon, authenticated;

drop trigger if exists units_guard_archive on public.units;
create trigger units_guard_archive
  before insert or update of archived_at on public.units
  for each row execute function app.guard_unit_archive();

-- ── the record of every archive and restore ─────────────────────────────────

create table if not exists public.unit_archive_events (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  unit_id    uuid not null references public.units(id) on delete cascade,
  action     text not null check (action in ('archived', 'restored')),
  -- the office's reason, or the automatic rule that archived it
  reason     text check (reason is null or char_length(reason) <= 500),
  rule       text,
  actor      uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists unit_archive_events_org_time_idx
  on public.unit_archive_events (org_id, created_at desc);
create index if not exists unit_archive_events_unit_idx
  on public.unit_archive_events (unit_id, created_at desc);

alter table public.unit_archive_events enable row level security;
alter table public.unit_archive_events force row level security;

drop policy if exists unit_archive_events_manager_select on public.unit_archive_events;
create policy unit_archive_events_manager_select on public.unit_archive_events
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_product_role('property', 'manager'));

drop policy if exists unit_archive_events_platform_select on public.unit_archive_events;
create policy unit_archive_events_platform_select on public.unit_archive_events
  for select to authenticated
  using (app.has_support_session(org_id));

revoke all on public.unit_archive_events from anon, authenticated;
grant select (id, org_id, unit_id, action, reason, rule, actor, created_at, updated_at)
  on public.unit_archive_events to authenticated;
grant all on public.unit_archive_events to service_role;

create or replace function app.record_unit_archive_event() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := auth.uid();
begin
  if app.demo_cloning() then
    return null;
  end if;
  if v_actor is not null and not exists (select 1 from auth.users au where au.id = v_actor) then
    v_actor := null;
  end if;
  if tg_op = 'INSERT' then
    if new.archived_at is not null then
      insert into public.unit_archive_events (org_id, unit_id, action, reason, rule, actor)
      values (new.org_id, new.id, 'archived', new.archive_reason, new.archived_by_rule, v_actor);
    end if;
  elsif old.archived_at is null and new.archived_at is not null then
    insert into public.unit_archive_events (org_id, unit_id, action, reason, rule, actor)
    values (new.org_id, new.id, 'archived', new.archive_reason, new.archived_by_rule, v_actor);
  elsif old.archived_at is not null and new.archived_at is null then
    insert into public.unit_archive_events (org_id, unit_id, action, actor)
    values (new.org_id, new.id, 'restored', v_actor);
  end if;
  return null;
end
$fn$;

revoke all on function app.record_unit_archive_event() from public, anon, authenticated;

drop trigger if exists units_record_archive_event on public.units;
create trigger units_record_archive_event
  after insert or update of archived_at on public.units
  for each row execute function app.record_unit_archive_event();

-- The manual archive (0064's, its refusal now carrying the count).
create or replace function public.archive_unit(p_unit_id uuid, p_reason text)
  returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org         uuid := app.current_org_id();
  v_month_start date := date_trunc('month', now() at time zone 'Asia/Muscat')::date;
  v_reason      text := nullif(btrim(coalesce(p_reason, '')), '');
  v_unit        public.units;
  v_blocker     text;
begin
  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to archive units for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  if v_reason is null then
    raise exception 'archiving a unit needs a reason'
      using errcode = 'check_violation', hint = 'reason_required';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'an archive reason is at most 500 characters'
      using errcode = 'check_violation', hint = 'reason_too_long';
  end if;

  select * into v_unit from public.units
   where id = p_unit_id and org_id = v_org and deleted_at is null
   for update;
  if v_unit.id is null then
    raise exception 'unit % is not available to this caller', p_unit_id
      using errcode = 'foreign_key_violation';
  end if;
  if v_unit.archived_at is not null then
    return;  -- already archived: nothing to do
  end if;

  v_blocker := app.unit_archive_blocker(p_unit_id, v_month_start);
  if v_blocker is not null then
    raise exception '%', app.unit_archive_blocker_message(v_blocker)
      using errcode = 'check_violation',
            hint    = v_blocker,
            detail  = app.unit_archive_blocker_count(p_unit_id, v_blocker)::text;
  end if;

  update public.units
     set archived_at = now(), archive_reason = v_reason, archived_by_rule = null
   where id = p_unit_id;
end
$fn$;

revoke all on function public.archive_unit(uuid, text) from public, anon;
grant execute on function public.archive_unit(uuid, text) to authenticated;

-- Many at once, ALL OR NONE: one unit that may not be archived refuses the
-- whole batch, and the refusal names that unit and its reason. Returns how
-- many it archived (an already-archived unit is skipped, not counted).
create or replace function public.archive_units(p_unit_ids uuid[], p_reason text)
  returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org         uuid := app.current_org_id();
  v_month_start date := date_trunc('month', now() at time zone 'Asia/Muscat')::date;
  v_reason      text := nullif(btrim(coalesce(p_reason, '')), '');
  v_count       integer := 0;
  v_blocker     text;
  r             record;
begin
  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to archive units for this organisation'
      using errcode = 'insufficient_privilege';
  end if;
  if v_reason is null then
    raise exception 'archiving units needs a reason'
      using errcode = 'check_violation', hint = 'reason_required';
  end if;
  if coalesce(array_length(p_unit_ids, 1), 0) = 0 then
    return 0;
  end if;
  if exists (
    select 1 from unnest(p_unit_ids) as x(id)
     where not exists (
       select 1 from public.units u
        where u.id = x.id and u.org_id = v_org and u.deleted_at is null)
  ) then
    raise exception 'a unit in the batch is not available to this caller'
      using errcode = 'foreign_key_violation';
  end if;

  for r in
    select u.id, u.unit_number
      from public.units u
     where u.id = any(p_unit_ids) and u.org_id = v_org
       and u.deleted_at is null and u.archived_at is null
     order by u.unit_number
       for update
  loop
    v_blocker := app.unit_archive_blocker(r.id, v_month_start);
    if v_blocker is not null then
      raise exception 'unit %: %', r.unit_number, app.unit_archive_blocker_message(v_blocker)
        using errcode = 'check_violation',
              hint    = v_blocker,
              detail  = r.unit_number;
    end if;
    update public.units
       set archived_at = now(), archive_reason = v_reason, archived_by_rule = null
     where id = r.id;
    v_count := v_count + 1;
  end loop;

  return v_count;
end
$fn$;

revoke all on function public.archive_units(uuid[], text) from public, anon;
grant execute on function public.archive_units(uuid[], text) to authenticated;

-- A tenant's portal access, removed by the office (manager and up): the one
-- thing that stands between an ended tenancy and its archive. The audit
-- trigger on tenants records it; a fresh invitation restores it.
create or replace function public.revoke_tenant_portal(p_tenant_id uuid)
  returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org uuid := app.current_org_id();
begin
  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to change portal access for this organisation'
      using errcode = 'insufficient_privilege';
  end if;
  update public.tenants
     set portal_user_id = null
   where id = p_tenant_id and org_id = v_org and deleted_at is null;
  if not found then
    raise exception 'tenant % is not available to this caller', p_tenant_id
      using errcode = 'foreign_key_violation';
  end if;
end
$fn$;

revoke all on function public.revoke_tenant_portal(uuid) from public, anon;
grant execute on function public.revoke_tenant_portal(uuid) to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
--  B3 (support). Sign-ins, counted for the dormant-account flag
-- ═══════════════════════════════════════════════════════════════════════════
--
-- One row per workspace sign-in (at most one a minute per person). Keyed to
-- the person, not to an office: it is Lucent's own reading of how an account
-- is used. No client reads or writes it; record_sign_in() writes the caller's
-- own, and only Lucent's admin functions count it.
create table if not exists public.sign_in_events (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.users(id) on delete cascade,
  signed_in_at timestamptz not null default now()
);

create index if not exists sign_in_events_user_time_idx
  on public.sign_in_events (user_id, signed_in_at desc);

alter table public.sign_in_events enable row level security;
alter table public.sign_in_events force row level security;

drop policy if exists sign_in_events_platform_select on public.sign_in_events;
create policy sign_in_events_platform_select on public.sign_in_events
  for select to authenticated
  using (app.is_platform_admin());

revoke all on public.sign_in_events from anon, authenticated;
grant select (id, user_id, signed_in_at) on public.sign_in_events to authenticated;
grant all on public.sign_in_events to service_role;

create or replace function public.record_sign_in()
  returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or not exists (select 1 from public.users where id = v_user) then
    return;  -- a portal identity or no session: not a workspace sign-in
  end if;
  if exists (
    select 1 from public.sign_in_events
     where user_id = v_user and signed_in_at > now() - interval '1 minute'
  ) then
    return;
  end if;
  insert into public.sign_in_events (user_id) values (v_user);
end
$fn$;

revoke all on function public.record_sign_in() from public, anon;
grant execute on function public.record_sign_in() to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
--  A3. The ramp-up on the subscription record
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.org_products
  add column if not exists ramp_up_months integer not null default 0
    check (ramp_up_months between 0 and 6),
  add column if not exists ramp_up_started_at date,
  -- the ramp's LAST day; full price returns on the 1st after it
  add column if not exists ramp_up_ends_at date,
  add column if not exists ramp_up_granted_by uuid references auth.users(id) on delete set null,
  add column if not exists ramp_up_reason text
    check (ramp_up_reason is null or char_length(ramp_up_reason) <= 500),
  -- the count of EARNING units the latest monthly count found (null until one has)
  add column if not exists earning_quantity integer
    check (earning_quantity is null or earning_quantity >= 0);

alter table public.org_products drop constraint if exists org_products_ramp_up_complete;
alter table public.org_products add constraint org_products_ramp_up_complete
  check (ramp_up_months = 0
         or (ramp_up_started_at is not null
             and ramp_up_ends_at is not null
             and ramp_up_ends_at >= ramp_up_started_at
             and ramp_up_reason is not null
             and btrim(ramp_up_reason) <> ''));

alter table public.unit_count_snapshots
  add column if not exists earning_count integer
    check (earning_count is null or earning_count >= 0);

-- A2: what counts as EARNING during a ramp-up — a live tenancy, a sale whose
-- instalments are still being collected, or a reservation (an accepted offer,
-- or a unit held as reserved). Vacant-and-listed and for-sale-without-a-buyer
-- are not; archived units are free always.
create or replace function app.unit_is_earning(p_unit_id uuid)
  returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select exists (
           select 1 from public.contracts c
            where c.unit_id = p_unit_id and c.deleted_at is null
              and c.status in ('active', 'expiring'))
      or exists (
           select 1
             from public.unit_sale_installments i
             join public.unit_sale_listings l on l.id = i.listing_id
            where l.unit_id = p_unit_id and l.deleted_at is null and l.status = 'sold'
              and i.deleted_at is null and i.status in ('due', 'partially_paid'))
      or exists (
           select 1 from public.unit_sale_listings l
            where l.unit_id = p_unit_id and l.deleted_at is null
              and l.status = 'under_offer')
      or exists (
           select 1 from public.units u
            where u.id = p_unit_id
              and (u.status = 'reserved' or u.availability = 'reserved'))
$fn$;

revoke all on function app.unit_is_earning(uuid) from public, anon, authenticated;
grant execute on function app.unit_is_earning(uuid) to service_role;

-- 0056's monthly count, which now also counts the earning units.
create or replace function public.take_unit_snapshot(p_now timestamptz default now())
  returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_inserted integer;
begin
  if not app.is_billing_caller() then
    raise exception 'unit snapshots are a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  insert into public.unit_count_snapshots
    (org_id, counted_at, unit_count, archived_count, earning_count, note)
  select o.id, p_now, coalesce(u.active, 0), coalesce(u.archived, 0),
         coalesce(u.earning, 0), 'monthly'
    from public.organizations o
    left join (
      select org_id,
             count(*) filter (where archived_at is null)::integer     as active,
             count(*) filter (where archived_at is not null)::integer as archived,
             count(*) filter (where archived_at is null
                                and app.unit_is_earning(id))::integer as earning
        from public.units
       where deleted_at is null
         -- 0056: a billboard, a parking space or an antenna is income, not a
         -- unit (the pricing page's own definition of one)
         and not app.is_income_source(type)
       group by org_id
    ) u on u.org_id = o.id
   where not exists (
     select 1
       from public.unit_count_snapshots s
      where s.org_id = o.id
        and date_trunc('month', s.counted_at at time zone 'Asia/Muscat')
          = date_trunc('month', p_now at time zone 'Asia/Muscat')
   );

  get diagnostics v_inserted = row_count;
  return v_inserted;
end
$fn$;

revoke all on function public.take_unit_snapshot(timestamptz) from public, anon;
grant execute on function public.take_unit_snapshot(timestamptz) to authenticated, service_role;

-- The first day full price applies again: the 1st after the ramp's last day.
create or replace function app.ramp_full_price_from(p_op public.org_products)
  returns date
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case
           when (p_op).ramp_up_months > 0 and (p_op).ramp_up_ends_at is not null
             then (date_trunc('month', (p_op).ramp_up_ends_at) + interval '1 month')::date
         end
$fn$;

revoke all on function app.ramp_full_price_from(public.org_products) from public, anon, authenticated;
grant execute on function app.ramp_full_price_from(public.org_products) to service_role;

-- Whether a ramp-up prices a billing period (or a month) starting on p_on:
-- from the month the ramp began, until full price returns.
create or replace function app.ramp_applies(p_op public.org_products, p_on date)
  returns boolean
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select coalesce(
           (p_op).ramp_up_months > 0
           and (p_op).ramp_up_started_at is not null
           and p_on >= date_trunc('month', (p_op).ramp_up_started_at)::date
           and p_on < app.ramp_full_price_from(p_op),
           false)
$fn$;

revoke all on function app.ramp_applies(public.org_products, date) from public, anon, authenticated;
grant execute on function app.ramp_applies(public.org_products, date) to service_role;

-- MRR is what actually arrives: during a monthly ramp, the month at the
-- earning count (0065's function otherwise).
create or replace function app.product_mrr_baisa(
  p_op public.org_products,
  p_on date
) returns bigint
language sql
stable
set search_path = public, pg_temp
as $fn$
  select round(
           (case
              when (p_op).billing_cycle = 'monthly' and app.ramp_applies(p_op, p_on)
                then least(
                       app.product_month_baisa(
                         p_op,
                         least(coalesce((p_op).earning_quantity, (p_op).billed_quantity),
                               (p_op).billed_quantity),
                         p_on),
                       app.product_month_baisa(p_op, (p_op).billed_quantity, p_on))
              else app.product_month_baisa(p_op, (p_op).billed_quantity, p_on)
            end)::numeric
             * app.subscription_paid_months((p_op).billing_cycle)
             / app.subscription_cycle_months((p_op).billing_cycle)
         )::bigint
$fn$;

revoke all on function app.product_mrr_baisa(public.org_products, date) from public, anon, authenticated;
grant execute on function app.product_mrr_baisa(public.org_products, date) to service_role;

-- ── the invoice carries the ramp ───────────────────────────────────────────

alter table public.subscription_invoice_lines
  add column if not exists ramp_up_active boolean not null default false,
  add column if not exists earning_units integer check (earning_units is null or earning_units >= 0),
  add column if not exists total_active_units integer check (total_active_units is null or total_active_units >= 0),
  add column if not exists ramp_up_saving_baisa bigint check (ramp_up_saving_baisa is null or ramp_up_saving_baisa >= 0);

-- An annual ramp's monthly saving waits for the renewal as a credit.
alter table public.subscription_adjustments drop constraint if exists subscription_adjustments_kind_check;
alter table public.subscription_adjustments add constraint subscription_adjustments_kind_check
  check (kind in ('restored', 'midterm', 'ramp_credit'));

create or replace function app.generate_subscription_invoice_core(
  p_org_id       uuid,
  p_period_start date
) returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_invoice_id  uuid;
  v_subtotal    bigint := 0;
  v_credit      bigint := 0;
  v_period_end  date := p_period_start;
  v_has_line    boolean := false;
  r             record;
begin
  -- The two doors, and no third (0041's guard, unchanged).
  if not (
    coalesce(app.is_billing_caller(), false)
    or coalesce(app.current_org_id() = p_org_id and app.has_org_role('owner'), false)
  ) then
    raise exception 'invoice generation is a billing job or the org owner''s own renewal'
      using errcode = 'insufficient_privilege';
  end if;

  if not exists (select 1 from public.organizations where id = p_org_id) then
    raise exception 'no such organisation %', p_org_id using errcode = 'foreign_key_violation';
  end if;

  select id into v_invoice_id
    from public.subscription_invoices
   where org_id = p_org_id
     and period_start = p_period_start
     and status <> 'void'
   limit 1;
  if v_invoice_id is not null then
    return v_invoice_id;
  end if;

  -- THE COUNT DECIDES THE QUANTITIES (0051), the earning count with them (0066).
  update public.org_products op
     set billed_quantity   = s.unit_count,
         archived_quantity = s.archived_count,
         earning_quantity  = s.earning_count
    from (
      select distinct on (org_id) org_id, counted_at, unit_count, archived_count, earning_count
        from public.unit_count_snapshots
       where org_id = p_org_id
         and counted_at <= now()
       order by org_id, counted_at desc
    ) s
   where op.org_id = p_org_id
     and op.status = 'active'
     and s.counted_at >= coalesce(op.activated_at, '-infinity'::timestamptz)
     and (op.billed_quantity, op.archived_quantity, op.earning_quantity)
         is distinct from (s.unit_count, s.archived_count, s.earning_count);

  -- One line per active product, with its whole working. A MONTHLY ramp bills
  -- the earning count (never more than the full count would cost); an annual
  -- term is billed whole and its ramp saving credited at the renewal.
  for r in
    select x.*,
           x.billed::bigint * x.rate                                         as subtotal,
           app.subscription_month_baisa(x.billed, x.rate, x.floor_b, x.cap_b) as month_amount
      from (
        select y.*,
               app.product_rate_baisa(y.op, y.billed, p_period_start)        as rate,
               app.product_ladder_rate_baisa(y.op, y.billed)                 as bracket,
               app.custom_rate_applies((y.op).custom_rate_baisa, (y.op).custom_rate_until,
                                       p_period_start)                      as custom,
               app.product_month_baisa(y.op, y.total, p_period_start)        as full_month
          from (
            select op                                                         as op,
                   op.product,
                   op.billing_cycle,
                   op.billed_quantity                                         as total,
                   op.archived_quantity                                       as archived,
                   op.floor_baisa                                             as floor_b,
                   op.cap_baisa                                               as cap_b,
                   app.subscription_paid_months(op.billing_cycle)             as paid,
                   app.subscription_cycle_months(op.billing_cycle)            as months,
                   (op.billing_cycle = 'monthly'
                      and app.ramp_applies(op, p_period_start))               as ramp,
                   case
                     when op.billing_cycle = 'monthly' and app.ramp_applies(op, p_period_start)
                          and app.product_month_baisa(
                                op, least(coalesce(op.earning_quantity, op.billed_quantity),
                                          op.billed_quantity), p_period_start)
                              < app.product_month_baisa(op, op.billed_quantity, p_period_start)
                       then least(coalesce(op.earning_quantity, op.billed_quantity), op.billed_quantity)
                     else op.billed_quantity
                   end                                                        as billed,
                   (select max(s.counted_at)
                      from public.unit_count_snapshots s
                     where s.org_id = op.org_id
                       and s.counted_at <= now()
                       and s.counted_at >= coalesce(op.activated_at, '-infinity'::timestamptz)
                   )                                                          as counted_at
              from public.org_products op
             where op.org_id = p_org_id
               and op.status = 'active'
          ) y
      ) x
     order by x.product
  loop
    if not v_has_line then
      insert into public.subscription_invoices
        (org_id, period_start, period_end, subtotal_baisa, discount_baisa,
         tax_baisa, total_baisa, status, issued_at, due_at)
      values
        (p_org_id, p_period_start, p_period_start + 1, 0, 0,
         0, 0, 'sent', now(), p_period_start::timestamptz)
      returning id into v_invoice_id;
      v_has_line := true;
    end if;

    v_subtotal := v_subtotal + r.month_amount * r.paid;
    v_period_end := greatest(v_period_end, (p_period_start + make_interval(months => r.months))::date);

    insert into public.subscription_invoice_lines
      (org_id, invoice_id, product, quantity, unit_rate_baisa,
       period_start, period_end, amount_baisa, tax_baisa, description,
       line_kind, active_units, archived_units, counted_at, bracket_rate_baisa,
       rate_source, monthly_subtotal_baisa, floor_baisa, cap_baisa,
       floor_applied, cap_applied, paid_months,
       ramp_up_active, earning_units, total_active_units, ramp_up_saving_baisa)
    values
      (p_org_id, v_invoice_id, r.product, r.billed, r.rate,
       p_period_start, (p_period_start + make_interval(months => r.months))::date,
       r.month_amount * r.paid, 0,
       'Lucent ' || initcap(r.product::text)
         || ' - ' || r.billed
         || case when r.ramp and r.billed < r.total
                 then ' earning units of ' || r.total || ' active' else ' active units' end
         || ' × ' || r.rate || ' baisa/mo'
         || case when r.archived > 0
                 then ' · ' || r.archived || ' archived units free' else '' end
         || case when r.months > 1
                 then ' × ' || r.paid || ' months paid for ' || r.months else '' end
         || case when r.subtotal < r.floor_b
                 then ' (monthly minimum applied: ' || to_char(r.floor_b / 1000.0, 'FM999999990.000') || ' OMR)'
                 when r.subtotal > r.cap_b
                 then ' (monthly maximum applied: ' || to_char(r.cap_b / 1000.0, 'FM999999990.000') || ' OMR)'
                 else '' end
         || case when r.ramp
                 then ' · ramp-up offer, saving '
                      || to_char(greatest(r.full_month - r.month_amount, 0) / 1000.0, 'FM999999990.000') || ' OMR'
                 else '' end,
       'subscription', r.total, r.archived, r.counted_at, r.bracket,
       case when r.custom then 'custom' else 'bracket' end,
       r.subtotal, r.floor_b, r.cap_b,
       r.subtotal < r.floor_b, r.subtotal > r.cap_b, r.paid,
       r.ramp,
       case when r.ramp then r.billed end,
       case when r.ramp then r.total end,
       case when r.ramp then greatest(r.full_month - r.month_amount, 0) end);
  end loop;

  if not v_has_line then
    return null;  -- nothing active to bill
  end if;

  -- Money owed since the last invoice rides on this one (restored units, an
  -- annual addition); an annual ramp's saving comes off it.
  for r in
    select a.*
      from public.subscription_adjustments a
     where a.org_id = p_org_id
       and a.invoice_id is null
     order by a.created_at
  loop
    if r.kind = 'ramp_credit' then
      v_credit := v_credit + r.amount_baisa;
    elsif r.amount_baisa > 0 then
      insert into public.subscription_invoice_lines
        (org_id, invoice_id, product, quantity, unit_rate_baisa,
         period_start, period_end, amount_baisa, tax_baisa, description, line_kind)
      values
        (p_org_id, v_invoice_id, 'property', r.units, r.rate_baisa,
         r.period_from, r.period_to, r.amount_baisa, 0,
         case r.kind
           when 'restored' then 'Restored from the archive mid-month: ' || r.units
                                || ' unit(s), ' || r.period_from || ' to ' || r.period_to || ' (pro rata)'
           else 'Units added mid-term: ' || r.units || ' unit(s), '
                || r.period_from || ' to ' || r.period_to
         end,
         r.kind);
      v_subtotal := v_subtotal + r.amount_baisa;
    end if;
    update public.subscription_adjustments
       set invoice_id = v_invoice_id, updated_at = now()
     where id = r.id;
  end loop;

  v_credit := least(v_credit, v_subtotal);
  update public.subscription_invoices
     set period_end     = v_period_end,
         subtotal_baisa = v_subtotal,
         discount_baisa = v_credit,
         total_baisa    = v_subtotal - v_credit
   where id = v_invoice_id;

  return v_invoice_id;
end
$fn$;

revoke all on function app.generate_subscription_invoice_core(uuid, date)
  from public, anon, authenticated;
grant execute on function app.generate_subscription_invoice_core(uuid, date) to service_role;

-- A4.7: an ANNUAL ramp's saving, month by month, waiting for the renewal. Run
-- on the 1st after the count (the unit-snapshots cron): for every annual term
-- in a ramp month, what the earning count saves against the full count that
-- month, recorded once. Returns how many credits it wrote.
create or replace function public.run_ramp_credits(p_now timestamptz default now())
  returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_month   date := date_trunc('month', p_now at time zone 'Asia/Muscat')::date;
  v_next    date := (date_trunc('month', p_now at time zone 'Asia/Muscat') + interval '1 month')::date;
  v_count   integer := 0;
  v_total   integer;
  v_earning integer;
  v_saving  bigint;
  r         public.org_products;
begin
  if not app.is_billing_caller() then
    raise exception 'ramp-up credits are a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  for r in
    select op.*
      from public.org_products op
      join public.organizations o on o.id = op.org_id
     where op.product = 'property'
       and op.status = 'active'
       and op.billing_cycle = 'annual'
       and not o.is_demo
       and not o.demo_sandbox
       and o.subscription_status in ('active', 'past_due')
  loop
    continue when not app.ramp_applies(r, v_month);
    continue when exists (
      select 1 from public.subscription_adjustments a
       where a.org_id = r.org_id and a.kind = 'ramp_credit' and a.period_from = v_month
    );

    select s.unit_count, coalesce(s.earning_count, s.unit_count)
      into v_total, v_earning
      from public.unit_count_snapshots s
     where s.org_id = r.org_id
       and date_trunc('month', s.counted_at at time zone 'Asia/Muscat') = v_month
     order by s.counted_at desc
     limit 1;
    continue when v_total is null;

    v_saving := greatest(
                  app.product_month_baisa(r, v_total, v_month)
                    - app.product_month_baisa(r, least(v_earning, v_total), v_month),
                  0);
    continue when v_saving = 0;

    insert into public.subscription_adjustments
      (org_id, kind, units, rate_baisa, amount_baisa, period_from, period_to)
    values
      (r.org_id, 'ramp_credit', greatest(v_total - least(v_earning, v_total), 1),
       app.product_rate_baisa(r, v_total, v_month), v_saving, v_month, v_next);
    v_count := v_count + 1;
  end loop;

  return v_count;
end
$fn$;

revoke all on function public.run_ramp_credits(timestamptz) from public, anon;
grant execute on function public.run_ramp_credits(timestamptz) to authenticated, service_role;

-- 0064's restore charge stands down while a ramp prices the month: a unit back
-- from the archive is not earning, and the ramp bills only what earns.
create or replace function app.record_unit_restored(
  p_unit_id     uuid,
  p_archived_at timestamptz,
  p_now         timestamptz
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_today       date := (p_now at time zone 'Asia/Muscat')::date;
  v_month_start date := date_trunc('month', v_today)::date;
  v_next_month  date := (date_trunc('month', v_today) + interval '1 month')::date;
  v_org         uuid;
  v_op          public.org_products;
  v_base        integer;
  v_before      bigint;
  v_after       bigint;
  v_amount      bigint;
begin
  select org_id into v_org from public.units where id = p_unit_id;
  if v_org is null
     or p_archived_at is null
     or (p_archived_at at time zone 'Asia/Muscat')::date >= v_month_start then
    return;  -- counted on the 1st: this month is paid for already
  end if;
  if exists (select 1 from public.organizations o
              where o.id = v_org and (o.is_demo or o.demo_sandbox)) then
    return;  -- a showroom is never billed
  end if;

  select * into v_op from public.org_products
   where org_id = v_org and product = 'property'
     and status = 'active' and billing_cycle = 'monthly';
  if v_op.id is null or app.ramp_applies(v_op, v_month_start) then
    return;
  end if;

  select coalesce(
           (select s.unit_count
              from public.unit_count_snapshots s
             where s.org_id = v_org
               and s.counted_at >= (v_month_start::timestamp at time zone 'Asia/Muscat')
             order by s.counted_at desc
             limit 1),
           v_op.billed_quantity)
         + coalesce((select sum(a.units)::integer
                       from public.subscription_adjustments a
                      where a.org_id = v_org and a.kind = 'restored'
                        and a.period_from >= v_month_start), 0)
    into v_base;

  v_before := app.product_month_baisa(v_op, v_base, v_today);
  v_after  := app.product_month_baisa(v_op, v_base + 1, v_today);
  v_amount := round(
                greatest(v_after - v_before, 0)::numeric
                  * (v_next_month - v_today) / (v_next_month - v_month_start)
              )::bigint;

  insert into public.subscription_adjustments
    (org_id, kind, unit_id, units, rate_baisa, amount_baisa, period_from, period_to)
  values
    (v_org, 'restored', p_unit_id, 1,
     app.product_rate_baisa(v_op, v_base + 1, v_today), v_amount, v_today, v_next_month);
end
$fn$;

revoke all on function app.record_unit_restored(uuid, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;

-- ── the meter, with the ramp ────────────────────────────────────────────────

create or replace function app.subscription_outlook(p_org_id uuid, p_now timestamptz)
  returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $fn$
declare
  v_today        date := (p_now at time zone 'Asia/Muscat')::date;
  v_month_start  date := date_trunc('month', v_today)::date;
  v_next_count   date := (date_trunc('month', v_today) + interval '1 month')::date;
  v_op           public.org_products;
  v_snap         public.unit_count_snapshots;
  v_this_month   boolean;
  v_total_basis  integer;
  v_earn_basis   integer;
  v_basis        integer;
  v_live         integer;
  v_live_arch    integer;
  v_live_earning integer;
  v_ramp_now     boolean;
  v_ramp_next    boolean;
  v_full_from    date;
  v_next_basis   integer;
  v_rate_now     bigint;
  v_rate_next    bigint;
  v_custom_now   boolean;
  v_custom_next  boolean;
  v_month_now    bigint;
begin
  select * into v_op from public.org_products
   where org_id = p_org_id and product = 'property';
  if v_op.id is null then
    return null;
  end if;

  select * into v_snap from public.unit_count_snapshots
   where org_id = p_org_id and counted_at <= p_now
   order by counted_at desc
   limit 1;
  v_this_month := v_snap.id is not null
                  and (v_snap.counted_at at time zone 'Asia/Muscat')::date >= v_month_start;

  v_total_basis := case when v_this_month then v_snap.unit_count else v_op.billed_quantity end;
  v_earn_basis  := least(
                     coalesce(case when v_this_month then v_snap.earning_count end,
                              v_op.earning_quantity, v_total_basis),
                     v_total_basis);

  select count(*) filter (where archived_at is null)::integer,
         count(*) filter (where archived_at is not null)::integer,
         count(*) filter (where archived_at is null and app.unit_is_earning(id))::integer
    into v_live, v_live_arch, v_live_earning
    from public.units
   where org_id = p_org_id and deleted_at is null
     and not app.is_income_source(type);

  v_full_from := app.ramp_full_price_from(v_op);
  v_ramp_now  := v_op.billing_cycle = 'monthly' and app.ramp_applies(v_op, v_month_start);
  v_ramp_next := v_op.billing_cycle = 'monthly' and app.ramp_applies(v_op, v_next_count);

  v_basis      := case when v_ramp_now then v_earn_basis else v_total_basis end;
  v_next_basis := case when v_ramp_next then v_live_earning else v_live end;

  v_custom_now  := app.custom_rate_applies(v_op.custom_rate_baisa, v_op.custom_rate_until, v_today);
  v_custom_next := app.custom_rate_applies(v_op.custom_rate_baisa, v_op.custom_rate_until, v_next_count);
  v_rate_now    := app.product_rate_baisa(v_op, v_basis, v_today);
  v_rate_next   := app.product_rate_baisa(v_op, v_next_basis, v_next_count);
  v_month_now   := app.product_month_baisa(v_op, v_basis, v_today);

  return jsonb_build_object(
    'status', v_op.status,
    'cycle', v_op.billing_cycle,
    'list_rate_baisa', app.subscription_unit_rate_baisa(v_op.billing_cycle),
    'counted_at', v_snap.counted_at,
    'counted_active', v_snap.unit_count,
    'counted_archived', v_snap.archived_count,
    'counted_earning', v_snap.earning_count,
    'basis_active', v_basis,
    'billed_active', v_op.billed_quantity,
    'billed_archived', v_op.archived_quantity,
    'live_active', v_live,
    'live_archived', v_live_arch,
    'live_earning', v_live_earning,
    'rate_baisa', v_rate_now,
    'rate_source', case when v_custom_now then 'custom' else 'bracket' end,
    'next_rate_baisa', v_rate_next,
    'next_rate_source', case when v_custom_next then 'custom' else 'bracket' end,
    'custom_rate_baisa', v_op.custom_rate_baisa,
    'custom_rate_until', v_op.custom_rate_until,
    'floor_baisa', v_op.floor_baisa,
    'cap_baisa', v_op.cap_baisa,
    'paid_months', app.subscription_paid_months(v_op.billing_cycle),
    'month_baisa', v_month_now,
    'next_month_baisa', app.product_month_baisa(v_op, v_next_basis, v_next_count),
    'next_count_on', v_next_count,
    -- the cliff in reverse, within the same pricing: never across the ramp's end
    'rate_rise', (not v_custom_now and not v_custom_next
                  and v_ramp_now = v_ramp_next and v_rate_next > v_rate_now),
    -- the ramp-up (granted, running, and what full price will be)
    'ramp_granted', v_op.ramp_up_months > 0,
    'ramp_active', app.ramp_applies(v_op, v_month_start),
    'ramp_months', v_op.ramp_up_months,
    'ramp_started_at', v_op.ramp_up_started_at,
    'ramp_full_price_from', v_full_from,
    'ramp_days_left', case when app.ramp_applies(v_op, v_month_start) then v_full_from - v_today end,
    'ramp_month_now', case when app.ramp_applies(v_op, v_month_start)
                           then app.product_month_baisa(v_op, least(v_live_earning, v_live), v_today) end,
    'ramp_month_after', case when app.ramp_applies(v_op, v_month_start)
                             then app.product_month_baisa(v_op, v_live, coalesce(v_full_from, v_today)) end,
    'ramp_saving_baisa', case when app.ramp_applies(v_op, v_month_start)
                              then greatest(app.product_month_baisa(v_op, v_live, v_today)
                                            - app.product_month_baisa(v_op, least(v_live_earning, v_live), v_today), 0) end
  );
end
$fn$;

revoke all on function app.subscription_outlook(uuid, timestamptz) from public, anon, authenticated;
grant execute on function app.subscription_outlook(uuid, timestamptz) to service_role;

-- The owner's notices: the rate rising (0064), and the ramp ending at 30, 14
-- and 3 days — the warning that keeps a bill that doubles from losing a client.
drop function if exists public.generate_billing_notices();

create or replace function public.generate_billing_notices(p_now timestamptz default now())
  returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_count integer := 0;
  v_rows  integer;
  v_out   jsonb;
  v_stage integer;
  v_days  integer;
  r       record;
begin
  if not app.is_billing_caller() then
    raise exception 'billing notices are a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  for r in
    select op.org_id
      from public.org_products op
      join public.organizations o on o.id = op.org_id
     where op.product = 'property'
       and op.status in ('active', 'past_due')
       and o.subscription_status in ('active', 'past_due')
       and not o.is_demo
       and not o.demo_sandbox
  loop
    v_out := app.subscription_outlook(r.org_id, p_now);
    continue when v_out is null;

    if coalesce((v_out ->> 'rate_rise')::boolean, false) then
      insert into public.notifications
        (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
         entity_type, entity_id, dedupe_key)
      select r.org_id, u.id, 'billing_rate_rise',
             'Your per-unit rate changes on ' || (v_out ->> 'next_count_on'),
             'سعر الوحدة يتغير في ' || (v_out ->> 'next_count_on'),
             'Your active units dropped to ' || (v_out ->> 'live_active')
               || ' — the rate will be recalculated to ' || (v_out ->> 'next_rate_baisa')
               || ' baisa on ' || (v_out ->> 'next_count_on') || '.',
             'تنبيه: عدد وحداتك النشطة انخفض إلى ' || (v_out ->> 'live_active')
               || ' — سيُعاد حساب السعر إلى ' || (v_out ->> 'next_rate_baisa')
               || ' بيسة في ' || (v_out ->> 'next_count_on'),
             'organization', r.org_id,
             'billing_rate_rise:' || (v_out ->> 'next_count_on') || ':' || (v_out ->> 'next_rate_baisa')
        from public.user_product_roles upr
        join public.users u on u.id = upr.user_id and u.org_id = upr.org_id and u.is_active
       where upr.org_id = r.org_id and upr.product = 'property' and upr.role = 'owner'
      on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
      do nothing;
      get diagnostics v_rows = row_count;
      v_count := v_count + v_rows;
    end if;

    v_days := (v_out ->> 'ramp_days_left')::integer;
    if coalesce((v_out ->> 'ramp_active')::boolean, false) and v_days is not null and v_days <= 30 then
      v_stage := case when v_days <= 3 then 3 when v_days <= 14 then 14 else 30 end;
      insert into public.notifications
        (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
         entity_type, entity_id, dedupe_key)
      select r.org_id, u.id, 'billing_ramp_ending',
             'Your ramp-up offer ends on ' || (v_out ->> 'ramp_full_price_from'),
             'ينتهي عرض البداية في ' || (v_out ->> 'ramp_full_price_from'),
             'Your ramp-up offer ends on ' || (v_out ->> 'ramp_full_price_from')
               || ' — your bill will be '
               || to_char(coalesce((v_out ->> 'ramp_month_after')::bigint, 0) / 1000.0, 'FM999999990.000')
               || ' OMR instead of '
               || to_char(coalesce((v_out ->> 'ramp_month_now')::bigint, 0) / 1000.0, 'FM999999990.000')
               || ' OMR.',
             'ينتهي عرض البداية في ' || (v_out ->> 'ramp_full_price_from')
               || ' — ستصبح فاتورتك '
               || to_char(coalesce((v_out ->> 'ramp_month_after')::bigint, 0) / 1000.0, 'FM999999990.000')
               || ' ر.ع. بدلًا من '
               || to_char(coalesce((v_out ->> 'ramp_month_now')::bigint, 0) / 1000.0, 'FM999999990.000')
               || ' ر.ع.',
             'organization', r.org_id,
             'billing_ramp_ending:' || (v_out ->> 'ramp_full_price_from') || ':' || v_stage
        from public.user_product_roles upr
        join public.users u on u.id = upr.user_id and u.org_id = upr.org_id and u.is_active
       where upr.org_id = r.org_id and upr.product = 'property' and upr.role = 'owner'
      on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
      do nothing;
      get diagnostics v_rows = row_count;
      v_count := v_count + v_rows;
    end if;
  end loop;

  return v_count;
end
$fn$;

revoke all on function public.generate_billing_notices(timestamptz) from public, anon, authenticated;
grant execute on function public.generate_billing_notices(timestamptz) to service_role;

-- ── granting it ─────────────────────────────────────────────────────────────

-- A4.1–4: Lucent's admin only, with a reason, 1–6 months (3 by default), once
-- per office EVER — a renewal does not reset it, and a permanent discount is
-- an agreed rate, not a ramp-up in disguise.
create or replace function public.admin_grant_ramp_up(
  p_org_id uuid,
  p_months integer,
  p_reason text,
  p_start  date default null
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_start  date := coalesce(p_start, (now() at time zone 'Asia/Muscat')::date);
  v_months integer := coalesce(p_months, 3);
  v_op     public.org_products;
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;
  if v_months < 1 or v_months > 6 then
    raise exception 'a ramp-up runs 1 to 6 months; longer is an agreed rate'
      using errcode = 'check_violation', hint = 'months';
  end if;
  if v_reason is null then
    raise exception 'a ramp-up needs its reason'
      using errcode = 'check_violation', hint = 'reason_required';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'a reason is at most 500 characters' using errcode = 'check_violation';
  end if;

  select * into v_op from public.org_products
   where org_id = p_org_id and product = 'property'
   for update;
  if v_op.id is null then
    raise exception 'organisation % has no property subscription', p_org_id
      using errcode = 'foreign_key_violation';
  end if;
  if v_op.ramp_up_months > 0 or v_op.ramp_up_started_at is not null then
    raise exception 'this office has had its ramp-up; it is granted once'
      using errcode = 'check_violation', hint = 'already_granted';
  end if;

  update public.org_products
     set ramp_up_months     = v_months,
         ramp_up_started_at = v_start,
         ramp_up_ends_at    = (v_start + make_interval(months => v_months) - interval '1 day')::date,
         ramp_up_granted_by = auth.uid(),
         ramp_up_reason     = v_reason,
         updated_at         = now()
   where id = v_op.id;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    p_org_id, auth.uid(), 'subscription_ramp_up_granted', 'organization', p_org_id,
    jsonb_build_object('months', v_months, 'start', v_start, 'reason', v_reason),
    app.request_ip(), app.request_user_agent()
  );
end
$fn$;

revoke all on function public.admin_grant_ramp_up(uuid, integer, text, date) from public, anon;
grant execute on function public.admin_grant_ramp_up(uuid, integer, text, date) to authenticated, service_role;

-- A4.8: every ramp-up ever granted — running, upcoming or ended — with what it
-- defers this month and, for an ended one, whether the office stayed at full
-- price (still subscribed, with a paid invoice from after the ramp).
create or replace function public.admin_ramp_ups()
  returns table (
    org_id          uuid,
    slug            text,
    name_en         text,
    name_ar         text,
    cycle           text,
    months          integer,
    started_at      date,
    full_price_from date,
    reason          text,
    state           text,
    saving_baisa    bigint,
    retained        boolean
  )
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_today date := (now() at time zone 'Asia/Muscat')::date;
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  return query
  select o.id,
         o.slug,
         o.name_en,
         o.name_ar,
         op.billing_cycle::text,
         op.ramp_up_months,
         op.ramp_up_started_at,
         app.ramp_full_price_from(op),
         op.ramp_up_reason,
         case
           when v_today >= app.ramp_full_price_from(op) then 'ended'
           when v_today < op.ramp_up_started_at then 'upcoming'
           else 'active'
         end,
         case
           when v_today < app.ramp_full_price_from(op) and v_today >= op.ramp_up_started_at
             then (app.subscription_outlook(o.id, now()) ->> 'ramp_saving_baisa')::bigint
         end,
         case
           when v_today >= app.ramp_full_price_from(op)
             then o.subscription_status not in ('cancelled', 'read_only')
                  and exists (
                    select 1 from public.subscription_invoices si
                     where si.org_id = o.id and si.status = 'paid'
                       and si.period_start >= app.ramp_full_price_from(op))
         end
    from public.org_products op
    join public.organizations o on o.id = op.org_id
   where op.product = 'property'
     and op.ramp_up_months > 0
     and not o.is_demo
     and not o.demo_sandbox
   order by app.ramp_full_price_from(op), o.slug;
end
$fn$;

revoke all on function public.admin_ramp_ups() from public, anon;
grant execute on function public.admin_ramp_ups() to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  B3. The quiet flags — a question, never an accusation
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Lucent's notes ABOUT an office, so keyed by subject_org_id rather than
-- org_id (the demo_sandboxes precedent): not the office's data, never theirs
-- to read. A reviewed flag stays quiet until its number at least doubles.
create table if not exists public.account_flag_reviews (
  id               uuid primary key default gen_random_uuid(),
  subject_org_id   uuid not null references public.organizations(id) on delete cascade,
  flag             text not null check (flag in (
                     'archive_ratio', 'bulk_archive', 'archived_activity',
                     'dormant_heavy_use', 'floor_with_scale', 'relisting')),
  metric_at_review numeric not null default 0,
  reviewed_by      uuid references auth.users(id) on delete set null,
  reviewed_at      timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (subject_org_id, flag)
);

alter table public.account_flag_reviews enable row level security;
alter table public.account_flag_reviews force row level security;

drop policy if exists account_flag_reviews_platform_select on public.account_flag_reviews;
create policy account_flag_reviews_platform_select on public.account_flag_reviews
  for select to authenticated
  using (app.is_platform_admin());

revoke all on public.account_flag_reviews from anon, authenticated;
grant select (id, subject_org_id, flag, metric_at_review, reviewed_by, reviewed_at, created_at, updated_at)
  on public.account_flag_reviews to authenticated;
grant all on public.account_flag_reviews to service_role;

-- Every flag that is raised and not reviewed (or has doubled since), with its
-- number and the figures behind it. Demo offices and cancelled ones are out.
create or replace function public.admin_account_flags()
  returns table (
    org_id  uuid,
    slug    text,
    name_en text,
    name_ar text,
    flag    text,
    metric  numeric,
    detail  jsonb
  )
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  return query
  with orgs as (
    select o.id, o.slug, o.name_en, o.name_ar
      from public.organizations o
     where not o.is_demo and not o.demo_sandbox
       and o.subscription_status <> 'cancelled'
  ),
  counts as (
    select u.org_id,
           count(*) filter (where u.archived_at is null)::numeric     as active,
           count(*) filter (where u.archived_at is not null)::numeric as archived
      from public.units u
     where u.deleted_at is null and not app.is_income_source(u.type)
     group by u.org_id
  ),
  raised as (
    -- archived > 10 × active, and archived > 50
    select o.id as oid, 'archive_ratio'::text as f, c.archived as m,
           jsonb_build_object('active', c.active, 'archived', c.archived) as d
      from orgs o join counts c on c.org_id = o.id
     where c.archived > 50 and c.archived > 10 * c.active
    union all
    -- 20+ units archived within 24 hours
    select o.id, 'bulk_archive', count(*)::numeric,
           jsonb_build_object('archived_24h', count(*))
      from orgs o join public.unit_archive_events e on e.org_id = o.id
     where e.action = 'archived' and e.created_at > now() - interval '24 hours'
     group by o.id
    having count(*) >= 20
    union all
    -- documents uploaded, or owner/tenant records edited, on archived units in 30 days
    select o.id, 'archived_activity', (coalesce(dd.n, 0) + coalesce(ee.n, 0))::numeric,
           jsonb_build_object('documents', coalesce(dd.n, 0), 'record_edits', coalesce(ee.n, 0))
      from orgs o
      left join lateral (
        select count(*) as n
          from public.documents doc
          join public.units au on au.id = doc.entity_id and au.archived_at is not null
         where doc.org_id = o.id and doc.entity_type = 'unit' and doc.deleted_at is null
           and doc.created_at > now() - interval '30 days'
      ) dd on true
      left join lateral (
        select count(*) as n
          from public.audit_log al
         where al.org_id = o.id and al.action = 'updated'
           and al.created_at > now() - interval '30 days'
           and (
             (al.entity_type = 'tenants' and exists (
                select 1 from public.contracts c join public.units au on au.id = c.unit_id
                 where c.tenant_id = al.entity_id and au.archived_at is not null))
             or (al.entity_type = 'owners' and exists (
                select 1 from public.unit_owners uo join public.units au on au.id = uo.unit_id
                 where uo.owner_id = al.entity_id and au.archived_at is not null))
           )
      ) ee on true
     where coalesce(dd.n, 0) + coalesce(ee.n, 0) > 0
    union all
    -- 15+ sign-ins in 30 days while 95%+ of units are archived
    select o.id, 'dormant_heavy_use', s.n::numeric,
           jsonb_build_object('sign_ins_30d', s.n, 'active', c.active, 'archived', c.archived)
      from orgs o
      join counts c on c.org_id = o.id
      join lateral (
        select count(*) as n
          from public.sign_in_events se
          join public.users usr on usr.id = se.user_id
         where usr.org_id = o.id and se.signed_in_at > now() - interval '30 days'
      ) s on true
     where s.n >= 15 and c.archived + c.active > 0
       and c.archived >= 0.95 * (c.archived + c.active)
    union all
    -- billed at the minimum while holding 200+ archived units
    select o.id, 'floor_with_scale', c.archived,
           jsonb_build_object('archived', c.archived, 'active', c.active)
      from orgs o join counts c on c.org_id = o.id
     where c.archived >= 200
       and exists (
         select 1 from public.subscription_invoice_lines l
          where l.org_id = o.id and l.line_kind = 'subscription' and l.floor_applied
            and l.created_at = (select max(l2.created_at) from public.subscription_invoice_lines l2
                                 where l2.org_id = o.id and l2.line_kind = 'subscription'))
    union all
    -- a unit archived and restored more than twice in 6 months
    select o.id, 'relisting', count(*)::numeric,
           jsonb_build_object('units', count(*))
      from orgs o
      join lateral (
        select e.unit_id
          from public.unit_archive_events e
         where e.org_id = o.id and e.action = 'restored'
           and e.created_at > now() - interval '6 months'
         group by e.unit_id
        having count(*) > 2
      ) rl on true
     group by o.id
  )
  select o.id, o.slug, o.name_en, o.name_ar, r.f, r.m, r.d
    from raised r
    join orgs o on o.id = r.oid
    left join public.account_flag_reviews fr on fr.subject_org_id = r.oid and fr.flag = r.f
   where fr.id is null or r.m >= 2 * greatest(fr.metric_at_review, 1)
   order by o.slug, r.f;
end
$fn$;

revoke all on function public.admin_account_flags() from public, anon;
grant execute on function public.admin_account_flags() to authenticated, service_role;

-- "تمت المراجعة": the flag goes quiet at today's number.
create or replace function public.admin_review_account_flag(
  p_org_id uuid,
  p_flag   text,
  p_metric numeric
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;
  insert into public.account_flag_reviews (subject_org_id, flag, metric_at_review, reviewed_by)
  values (p_org_id, p_flag, coalesce(p_metric, 0), auth.uid())
  on conflict (subject_org_id, flag) do update
    set metric_at_review = excluded.metric_at_review,
        reviewed_by      = excluded.reviewed_by,
        reviewed_at      = now(),
        updated_at       = now();
end
$fn$;

revoke all on function public.admin_review_account_flag(uuid, text, numeric) from public, anon;
grant execute on function public.admin_review_account_flag(uuid, text, numeric) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  Who holds a unit TODAY is a Muscat question (found 2026-10-04)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- 0057 records a sale on the Muscat date but its portal readers compared with
-- the database's own date, which is UTC. Between midnight and 04:00 in Muscat
-- the two disagree by a day, so a flat sold in those hours stayed with its
-- seller in the owner portal — and away from its buyer — until UTC midnight.
-- The readers now ask the Muscat date; a holding written on the UTC date (a
-- default) is never later than it, so nothing that showed before is hidden.
create or replace function app.muscat_today()
  returns date
language sql
stable
set search_path = public, pg_temp
as $fn$
  select (now() at time zone 'Asia/Muscat')::date
$fn$;

revoke all on function app.muscat_today() from public, anon;
grant execute on function app.muscat_today() to authenticated, service_role;

-- 0057's four readers, verbatim but for the date.
create or replace function app.owned_unit_ids() returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select uo.unit_id
    from public.unit_owners uo
   where uo.owner_id in (select app.owner_ids_for_current_user())
     and uo.started_at <= app.muscat_today()
     and (uo.ended_at is null or uo.ended_at > app.muscat_today())
$fn$;

revoke all on function app.owned_unit_ids() from public, anon;
grant execute on function app.owned_unit_ids() to authenticated, service_role;

create or replace function app.owner_visible_unit_ids() returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select u.id
    from public.units u
   where u.building_id in (select app.owned_building_ids())
     and not exists (
       select 1 from public.unit_owners x
        where x.unit_id = u.id
          and x.started_at <= app.muscat_today()
          and (x.ended_at is null or x.ended_at > app.muscat_today())
     )
  union
  select app.owned_unit_ids()
$fn$;

revoke all on function app.owner_visible_unit_ids() from public, anon;
grant execute on function app.owner_visible_unit_ids() to authenticated, service_role;

create or replace view public.owner_portal_buildings
with (security_barrier = true, security_invoker = false) as
select
  bo.org_id,
  bo.owner_id,
  b.id                            as building_id,
  b.name_en                       as building_name_en,
  b.name_ar                       as building_name_ar,
  b.address_en,
  b.address_ar,
  b.area,
  b.governorate,
  b.latitude,
  b.longitude,
  b.total_units,
  b.vacant_units,
  b.total_units - b.vacant_units  as occupied_units,
  bo.share_percent,
  bo.is_primary,
  bo.started_at                   as share_started_at,
  o.management_fee_percent,
  null::integer                   as units_held
from public.building_owners bo
join public.buildings b on b.id = bo.building_id and b.deleted_at is null
join public.owners    o on o.id = bo.owner_id    and o.deleted_at is null
where bo.ended_at is null
  and bo.started_at <= app.muscat_today()
  and app.can_read_owner_scope(bo.org_id, bo.owner_id)
union all
-- Units held in an owner's own name, grouped by their building. The counts are
-- the owner's units, not the building's.
select
  h.org_id,
  h.owner_id,
  b.id,
  b.name_en,
  b.name_ar,
  b.address_en,
  b.address_ar,
  b.area,
  b.governorate,
  b.latitude,
  b.longitude,
  h.held,
  h.vacant,
  h.held - h.vacant,
  h.share_percent,
  false,
  h.started_at,
  o.management_fee_percent,
  h.held
from (
  select uo.org_id, uo.owner_id, u.building_id,
         count(*)::integer                                    as held,
         count(*) filter (where u.status = 'vacant')::integer as vacant,
         max(uo.share_percent)::numeric(6, 3)                 as share_percent,
         min(uo.started_at)                                   as started_at
    from public.unit_owners uo
    join public.units u on u.id = uo.unit_id and u.deleted_at is null
   where uo.started_at <= app.muscat_today()
     and (uo.ended_at is null or uo.ended_at > app.muscat_today())
   group by uo.org_id, uo.owner_id, u.building_id
) h
join public.buildings b on b.id = h.building_id and b.deleted_at is null
join public.owners    o on o.id = h.owner_id    and o.deleted_at is null
where app.can_read_owner_scope(h.org_id, h.owner_id)
  -- an owner who also holds the whole building is shown once, as its owner
  and not exists (
    select 1 from public.building_owners bo2
     where bo2.building_id = h.building_id
       and bo2.owner_id = h.owner_id
       and bo2.ended_at is null
       and bo2.started_at <= app.muscat_today()
  );

create or replace view public.owner_portal_units
with (security_barrier = true, security_invoker = false) as
select
  own.org_id,
  own.owner_id,
  b.id                as building_id,
  b.name_en           as building_name_en,
  b.name_ar           as building_name_ar,
  u.id                as unit_id,
  u.unit_number,
  u.floor,
  u.type,
  u.bedrooms,
  u.area_sqm,
  u.status,
  u.vacant_since,
  own.share_percent,
  c.id                as contract_id,
  c.start_date        as contract_start_date,
  c.end_date          as contract_end_date,
  c.rent_baisa,
  c.payment_frequency,
  t.name_en           as tenant_name_en,
  t.name_ar           as tenant_name_ar
from public.units u
join public.buildings b on b.id = u.building_id and b.deleted_at is null
cross join lateral (
  select uo.org_id, uo.owner_id, uo.share_percent
    from public.unit_owners uo
   where uo.unit_id = u.id
     and uo.started_at <= app.muscat_today()
     and (uo.ended_at is null or uo.ended_at > app.muscat_today())
  union all
  select bo.org_id, bo.owner_id, bo.share_percent
    from public.building_owners bo
   where bo.building_id = b.id
     and bo.started_at <= app.muscat_today()
     and bo.ended_at is null
     and not exists (
       select 1 from public.unit_owners x
        where x.unit_id = u.id
          and x.started_at <= app.muscat_today()
          and (x.ended_at is null or x.ended_at > app.muscat_today())
     )
) own
left join lateral (
  select cc.*
    from public.contracts cc
   where cc.unit_id = u.id
     and cc.deleted_at is null
     and cc.status in ('active', 'expiring')
   order by cc.start_date desc
   limit 1
) c on true
left join public.tenants t on t.id = c.tenant_id and t.deleted_at is null
where u.deleted_at is null
  and app.can_read_owner_scope(own.org_id, own.owner_id);

-- ═══════════════════════════════════════════════════════════════════════════
--  Self-check
-- ═══════════════════════════════════════════════════════════════════════════

select public.install_updated_at_triggers();
select public.assert_security_invariants();
