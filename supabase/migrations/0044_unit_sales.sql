-- 0044_unit_sales.sql
--
-- Unit sales, Phase 1: the SQL foundation. Some offices do not only LET units —
-- they sell individual units of a building on the owner's behalf and take a
-- commission. This file adds the office-side machinery for that: a per-unit sale
-- listing, the offers logged against it, an optional instalment plan, and the
-- act of completing a sale, which FLAGS the unit sold without disturbing the
-- letting side of the schema at all.
--
-- ── the "flag sold, no cascade" rule ────────────────────────────────────────
--
-- Completing a sale sets units.sold_at / sold_price_baisa / sale_listing_id and
-- NOTHING ELSE. It deliberately leaves unit_status untouched: the sale side and
-- the occupancy side answer different questions (§7's occupancy rule reads a
-- live contract, never unit_status), and ALTER TYPE ... ADD VALUE cannot run in
-- the same transaction as the rest of a migration anyway, so there is no 'sold'
-- unit_status to reach for. The sold_* columns on units are the marker; the
-- listing carries the money and the paperwork.
--
-- ── office-only, and unaudited in THIS phase ────────────────────────────────
--
-- The three sale tables are office-side workflow: there is no portal policy on
-- any of them, so a landlord or a tenant never sees a commission, an agent's
-- phone number or a buyer's offer. They are NOT put under the audit trigger in
-- this phase — a deliberate Phase-2 / follow-up, recorded in
-- catalogue-invariants.test.ts's AUDIT_EXEMPT as a residual with its
-- compensating control, because a sale creates no rent-ledger effect: it never
-- touches contracts, rent_charges or payments, and the one act with a money
-- consequence (marking the unit sold) runs through a SECURITY DEFINER RPC.
--
-- ── money (§7) ──────────────────────────────────────────────────────────────
--
-- Every amount is bigint baisa, never a float. The instalment split MATH lives
-- in apps/app/src/lib/sales/pricing.ts (generateInstallmentPlan), unit-tested,
-- and public.generate_sale_installments() only WRITES the rows that math
-- produced — the same division of labour insert_contract_schedule (0009) has
-- with contracts/generate.ts. This file and that module mirror each other where
-- they overlap.
--
-- MUST BE APPLIED TO LIVE. It adds three tables, six columns across buildings
-- and units, two org_settings numbering columns, a per-org sale-number counter
-- with its assign/freeze triggers, four client-callable RPCs and column grants,
-- and it re-runs public.assert_security_invariants() at the end. Idempotent
-- throughout (add column if not exists, create table if not exists, create or
-- replace, drop policy if exists).

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. buildings: the gate that turns the sell action on
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Some buildings allow selling individual units and most do not, so the sell
-- action is gated per building rather than shown everywhere. A plain boolean the
-- office authors — not a computed figure, not identity, not commercial terms —
-- so it joins the buildings SELECT/INSERT/UPDATE grants beside the rest.
alter table public.buildings
  add column if not exists sale_enabled boolean not null default false;

grant select (sale_enabled) on public.buildings to authenticated;
grant insert (sale_enabled) on public.buildings to authenticated;
grant update (sale_enabled) on public.buildings to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. org_settings: a per-org sale-number counter
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Sale listings carry a human-facing number (SALE-0001, …) from a per-org
-- counter, exactly like receipts and contracts (0003, §14 rule 10). The counter
-- sits on org_settings beside the other two; it is never client-writable and is
-- advanced only by the definer numbering function below under the settings-row
-- lock, so two listings created in the same instant can never share a number.
alter table public.org_settings
  add column if not exists sale_prefix text not null default 'SALE-'
    check (char_length(sale_prefix) <= 16),
  add column if not exists sale_next_number bigint not null default 1
    check (sale_next_number > 0);

-- Copied digit for digit from public.next_receipt_number() (0003): definer so
-- staff may number a listing without holding write access to org_settings,
-- pinned search_path, guarded so an anon/authenticated caller can only number
-- their OWN organisation, and revoked from every client role — only the assign
-- trigger (also definer) and server-side roles reach it.
create or replace function public.next_sale_number(p_org_id uuid) returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_prefix text;
  v_number bigint;
begin
  if p_org_id is null then
    raise exception 'next_sale_number requires an organisation';
  end if;

  if coalesce(auth.role(), '') in ('anon', 'authenticated')
     and p_org_id is distinct from app.current_org_id() then
    raise exception 'next_sale_number: % is not the caller''s organisation', p_org_id
      using errcode = 'insufficient_privilege';
  end if;

  insert into public.org_settings (org_id) values (p_org_id)
    on conflict (org_id) do nothing;

  update public.org_settings
     set sale_next_number = sale_next_number + 1
   where org_id = p_org_id
   returning sale_prefix, sale_next_number - 1
    into v_prefix, v_number;

  if v_number is null then
    raise exception 'no org_settings row for organisation %', p_org_id;
  end if;

  return v_prefix || to_char(v_number, 'FM0000');
end
$fn$;

revoke all on function public.next_sale_number(uuid) from public, anon, authenticated;
grant execute on function public.next_sale_number(uuid) to service_role;

create or replace function public.assign_sale_number() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
  new.sale_number := public.next_sale_number(new.org_id);
  return new;
end
$fn$;

-- A sale number, once issued, is on the paperwork and is immutable — binds every
-- role including service_role, the same rule freeze_receipt_number keeps.
create or replace function public.freeze_sale_number() returns trigger
language plpgsql
as $fn$
begin
  if new.sale_number is distinct from old.sale_number then
    raise exception 'sale_number is immutable once issued (% -> %)',
      old.sale_number, new.sale_number
      using errcode = 'check_violation';
  end if;
  return new;
end
$fn$;

revoke all on function public.assign_sale_number() from public, anon, authenticated;
revoke all on function public.freeze_sale_number() from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. THE SALE LISTING
-- ─────────────────────────────────────────────────────────────────────────────
--
-- One row per unit put up for sale. The buyer, when a sale completes, is an
-- owners row (buyer_owner_id) rather than identity columns on this table: a
-- buyer's civil ID, IBAN and bank live on owners_sensitive behind the manager
-- gate (§15), and putting them here would be a §15 leak the census forbids.
create table if not exists public.unit_sale_listings (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organizations(id) on delete cascade,
  unit_id            uuid not null references public.units(id) on delete cascade,
  -- per-org, trigger-assigned, immutable, off every client grant
  sale_number        text not null,
  status             text not null default 'for_sale'
                       check (status in ('for_sale', 'under_offer', 'sold', 'withdrawn')),
  asking_price_baisa bigint not null check (asking_price_baisa >= 0),
  sold_price_baisa   bigint check (sold_price_baisa is null or sold_price_baisa >= 0),
  sold_at            timestamptz,
  -- the buyer is an owners row; identity columns stay on owners_sensitive (§15)
  buyer_owner_id     uuid references public.owners(id) on delete set null,
  agent_name         text check (agent_name is null or char_length(agent_name) <= 200),
  agent_phone        text check (agent_phone is null or char_length(agent_phone) <= 40),
  commission_percent numeric(5, 2)
                       check (commission_percent is null
                              or (commission_percent >= 0 and commission_percent <= 100)),
  notes              text,
  deleted_at         timestamptz,
  deleted_by         uuid,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create unique index if not exists unit_sale_listings_org_number_idx
  on public.unit_sale_listings (org_id, sale_number);
create index if not exists unit_sale_listings_org_status_idx
  on public.unit_sale_listings (org_id, status) where deleted_at is null;
create index if not exists unit_sale_listings_unit_idx
  on public.unit_sale_listings (unit_id);

drop trigger if exists unit_sale_listings_assign_number on public.unit_sale_listings;
create trigger unit_sale_listings_assign_number
  before insert on public.unit_sale_listings
  for each row execute function public.assign_sale_number();

drop trigger if exists unit_sale_listings_freeze_number on public.unit_sale_listings;
create trigger unit_sale_listings_freeze_number
  before update on public.unit_sale_listings
  for each row execute function public.freeze_sale_number();

drop trigger if exists unit_sale_listings_stamp_deleted_by on public.unit_sale_listings;
create trigger unit_sale_listings_stamp_deleted_by
  before insert or update on public.unit_sale_listings
  for each row execute function public.stamp_deleted_by();

alter table public.unit_sale_listings enable row level security;
alter table public.unit_sale_listings force row level security;

-- staff read their org's listings; a manager also sees removed ones (§2 mirror
-- of units_staff_select).
drop policy if exists unit_sale_listings_staff_select on public.unit_sale_listings;
create policy unit_sale_listings_staff_select on public.unit_sale_listings
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
    and (deleted_at is null or app.has_product_role('property', 'manager'))
  );

drop policy if exists unit_sale_listings_platform_select on public.unit_sale_listings;
create policy unit_sale_listings_platform_select on public.unit_sale_listings
  for select to authenticated
  using (app.has_support_session(org_id));

-- staff create a listing directly (like payment_submissions' tenant insert): the
-- workflow columns are pinned to their just-listed values, and everything the
-- RPCs own — the sold_* fields, buyer_owner_id, the sale number — is off the
-- INSERT grant below and so cannot arrive already sold.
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
  );

drop policy if exists unit_sale_listings_staff_update on public.unit_sale_listings;
create policy unit_sale_listings_staff_update on public.unit_sale_listings
  for update to authenticated
  using (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and deleted_at is null
  )
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.parent_in_current_org('unit', unit_id)
  );

drop policy if exists unit_sale_listings_manager_update on public.unit_sale_listings;
create policy unit_sale_listings_manager_update on public.unit_sale_listings
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and app.parent_in_current_org('unit', unit_id)
  );

-- Strip the table-wide privileges a new Supabase table inherits before granting
-- only the columns the office authors. sale_number, sold_*, buyer_owner_id and
-- deleted_by are all withheld from the write grants: the numbering trigger, the
-- complete-sale RPC and the deleted_by stamp own them.
revoke all on public.unit_sale_listings from anon, authenticated;
grant select (
  id, org_id, unit_id, sale_number, status, asking_price_baisa, sold_price_baisa,
  sold_at, buyer_owner_id, agent_name, agent_phone, commission_percent, notes,
  deleted_at, deleted_by, created_at, updated_at
) on public.unit_sale_listings to authenticated;
grant insert (
  org_id, unit_id, asking_price_baisa, agent_name, agent_phone,
  commission_percent, notes
) on public.unit_sale_listings to authenticated;
grant update (
  asking_price_baisa, agent_name, agent_phone, commission_percent, notes,
  deleted_at, updated_at
) on public.unit_sale_listings to authenticated;
grant all on public.unit_sale_listings to service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. units: the sold marker
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Added AFTER unit_sale_listings exists so sale_listing_id can carry a real FK.
-- These three columns are the whole of what completing a sale writes on a unit;
-- unit_status is deliberately not among them. They are on the units SELECT grant
-- (a sold price is a fact about the asset, in the same class as market_rent_baisa
-- which units_owner_portal_select already carries) but OFF the units write grant:
-- public.complete_unit_sale() sets them under definer rights, never a client.
alter table public.units
  add column if not exists sold_at timestamptz,
  add column if not exists sold_price_baisa bigint
    check (sold_price_baisa is null or sold_price_baisa >= 0),
  add column if not exists sale_listing_id uuid
    references public.unit_sale_listings(id) on delete set null;

grant select (sold_at, sold_price_baisa, sale_listing_id) on public.units to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. THE OFFERS
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Offers logged against a listing. Staff log them directly; accepting one is the
-- one transition that must fan out (accept this, reject the siblings, move the
-- listing to under_offer), so it runs through the RPC in section 7.
create table if not exists public.unit_sale_offers (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations(id) on delete cascade,
  listing_id        uuid not null references public.unit_sale_listings(id) on delete cascade,
  offer_amount_baisa bigint not null check (offer_amount_baisa > 0),
  offered_at        date not null,
  buyer_name        text check (buyer_name is null or char_length(buyer_name) <= 200),
  buyer_phone       text check (buyer_phone is null or char_length(buyer_phone) <= 40),
  status            text not null default 'pending'
                      check (status in ('pending', 'accepted', 'rejected', 'withdrawn')),
  notes             text,
  deleted_at        timestamptz,
  deleted_by        uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists unit_sale_offers_org_listing_idx
  on public.unit_sale_offers (org_id, listing_id);
create index if not exists unit_sale_offers_listing_idx
  on public.unit_sale_offers (listing_id);

drop trigger if exists unit_sale_offers_stamp_deleted_by on public.unit_sale_offers;
create trigger unit_sale_offers_stamp_deleted_by
  before insert or update on public.unit_sale_offers
  for each row execute function public.stamp_deleted_by();

alter table public.unit_sale_offers enable row level security;
alter table public.unit_sale_offers force row level security;

-- The parent listing is asserted in-org inline rather than through a new
-- parent_in_current_org branch: the subquery reads unit_sale_listings under its
-- own RLS, so a foreign listing is invisible and matches nothing. Each policy
-- still names the property ladder so it is never bare membership.
drop policy if exists unit_sale_offers_staff_select on public.unit_sale_offers;
create policy unit_sale_offers_staff_select on public.unit_sale_offers
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
    and (deleted_at is null or app.has_product_role('property', 'manager'))
  );

drop policy if exists unit_sale_offers_platform_select on public.unit_sale_offers;
create policy unit_sale_offers_platform_select on public.unit_sale_offers
  for select to authenticated
  using (app.has_support_session(org_id));

drop policy if exists unit_sale_offers_staff_insert on public.unit_sale_offers;
create policy unit_sale_offers_staff_insert on public.unit_sale_offers
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and listing_id in (
      select l.id from public.unit_sale_listings l
       where l.org_id = app.current_org_id() and l.deleted_at is null
    )
    and status = 'pending'
    and deleted_at is null
  );

drop policy if exists unit_sale_offers_manager_update on public.unit_sale_offers;
create policy unit_sale_offers_manager_update on public.unit_sale_offers
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and listing_id in (
      select l.id from public.unit_sale_listings l
       where l.org_id = app.current_org_id() and l.deleted_at is null
    )
  );

revoke all on public.unit_sale_offers from anon, authenticated;
grant select (
  id, org_id, listing_id, offer_amount_baisa, offered_at, buyer_name,
  buyer_phone, status, notes, deleted_at, deleted_by, created_at, updated_at
) on public.unit_sale_offers to authenticated;
grant insert (
  org_id, listing_id, offer_amount_baisa, offered_at, buyer_name, buyer_phone, notes
) on public.unit_sale_offers to authenticated;
-- status stays off the client UPDATE list: accepted/rejected is fanned out by
-- accept_sale_offer(); a manager may edit the details of an offer or remove it.
grant update (
  offer_amount_baisa, offered_at, buyer_name, buyer_phone, notes,
  deleted_at, updated_at
) on public.unit_sale_offers to authenticated;
grant all on public.unit_sale_offers to service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. THE INSTALMENT PLAN
-- ─────────────────────────────────────────────────────────────────────────────
--
-- A financed sale's instalment schedule. Like payment_allocations (0014) it is
-- RPC-managed money: the client holds no insert, update or delete grant on it —
-- generate_sale_installments() writes the plan atomically and
-- record_sale_installment_payment() applies a payment — so a client can neither
-- forge a schedule row nor move one by hand. Staff (and the platform session)
-- read it.
create table if not exists public.unit_sale_installments (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations(id) on delete cascade,
  listing_id        uuid not null references public.unit_sale_listings(id) on delete cascade,
  seq               int not null,
  due_date          date not null,
  amount_baisa      bigint not null check (amount_baisa > 0),
  amount_paid_baisa bigint not null default 0 check (amount_paid_baisa >= 0),
  tax_baisa         bigint not null default 0 check (tax_baisa >= 0),
  status            text not null default 'due'
                      check (status in ('due', 'partially_paid', 'paid', 'waived')),
  deleted_at        timestamptz,
  deleted_by        uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists unit_sale_installments_org_listing_idx
  on public.unit_sale_installments (org_id, listing_id);
create index if not exists unit_sale_installments_listing_idx
  on public.unit_sale_installments (listing_id);

drop trigger if exists unit_sale_installments_stamp_deleted_by on public.unit_sale_installments;
create trigger unit_sale_installments_stamp_deleted_by
  before insert or update on public.unit_sale_installments
  for each row execute function public.stamp_deleted_by();

alter table public.unit_sale_installments enable row level security;
alter table public.unit_sale_installments force row level security;

drop policy if exists unit_sale_installments_staff_select on public.unit_sale_installments;
create policy unit_sale_installments_staff_select on public.unit_sale_installments
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
    and (deleted_at is null or app.has_product_role('property', 'manager'))
  );

drop policy if exists unit_sale_installments_platform_select on public.unit_sale_installments;
create policy unit_sale_installments_platform_select on public.unit_sale_installments
  for select to authenticated
  using (app.has_support_session(org_id));

-- No insert/update/delete policy and no such grant below: the two definer RPCs
-- are the only writers.
revoke all on public.unit_sale_installments from anon, authenticated;
grant select (
  id, org_id, listing_id, seq, due_date, amount_baisa, amount_paid_baisa,
  tax_baisa, status, deleted_at, deleted_by, created_at, updated_at
) on public.unit_sale_installments to authenticated;
grant all on public.unit_sale_installments to service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. THE RPCs
-- ─────────────────────────────────────────────────────────────────────────────
--
-- All SECURITY DEFINER with a pinned search_path, each restating in the body the
-- guard the RLS they bypass would enforce: the organisation is app.current_org_id()
-- (never trusted from an argument) and the caller can_write_product on property.
-- PUBLIC execute is revoked and the grant named, exactly as record_payment (0014).

-- Accept one offer: it becomes accepted, its siblings on the same listing are
-- rejected, and the listing moves to under_offer. All-uuid, so the catalogue's
-- generic foreign-scope probe calls it automatically.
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
     and status in ('for_sale', 'under_offer');
end
$fn$;

revoke all on function public.accept_sale_offer(uuid) from public;
grant execute on function public.accept_sale_offer(uuid) to authenticated, service_role;

-- Replace a listing's live instalment plan with the rows the pure module
-- produced. Modelled on insert_contract_schedule (0009): the whole plan arrives
-- as one jsonb array and is written atomically, so a run that failed part-way
-- never leaves a half-plan. Takes a non-uuid argument (jsonb), so it is probed by
-- hand in unit-sales.test.ts (named in catalogue-invariants PROBED_BY_HAND).
create or replace function public.generate_sale_installments(
  p_listing_id   uuid,
  p_installments jsonb
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org uuid := app.current_org_id();
begin
  if v_org is null or not app.can_write_product('property', 'staff') then
    raise exception 'not permitted to plan sale instalments for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  perform 1 from public.unit_sale_listings
   where id = p_listing_id and org_id = v_org and deleted_at is null;
  if not found then
    raise exception 'sale listing % is not available to this caller', p_listing_id
      using errcode = 'check_violation';
  end if;

  -- Retire the current plan before writing the new one, so regenerating never
  -- doubles the schedule.
  update public.unit_sale_installments
     set deleted_at = now()
   where listing_id = p_listing_id and org_id = v_org and deleted_at is null;

  insert into public.unit_sale_installments (org_id, listing_id, seq, due_date, amount_baisa)
  select v_org,
         p_listing_id,
         (e->>'seq')::int,
         (e->>'due_date')::date,
         (e->>'amount_baisa')::bigint
    from jsonb_array_elements(coalesce(p_installments, '[]'::jsonb)) as e;
end
$fn$;

revoke all on function public.generate_sale_installments(uuid, jsonb) from public;
grant execute on function public.generate_sale_installments(uuid, jsonb)
  to authenticated, service_role;

-- Apply a payment to one instalment: it moves to partially_paid or paid, and an
-- amount that would take it past its total is refused rather than allowed to
-- overpay. Takes a non-uuid argument (bigint) → probed by hand.
create or replace function public.record_sale_installment_payment(
  p_installment_id uuid,
  p_amount_baisa   bigint
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org      uuid := app.current_org_id();
  v_amount   bigint;
  v_paid     bigint;
  v_due      date;
  v_new_paid bigint;
begin
  if p_amount_baisa is null or p_amount_baisa <= 0 then
    raise exception 'a sale instalment payment must be a positive number of baisa'
      using errcode = 'check_violation';
  end if;

  if v_org is null or not app.can_write_product('property', 'staff') then
    raise exception 'not permitted to record a sale instalment payment for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  select amount_baisa, amount_paid_baisa, due_date
    into v_amount, v_paid, v_due
    from public.unit_sale_installments
   where id = p_installment_id
     and org_id = v_org
     and status <> 'waived'
     and deleted_at is null
   for update;
  if not found then
    raise exception 'sale instalment % is not available to receive a payment', p_installment_id
      using errcode = 'check_violation';
  end if;

  v_new_paid := v_paid + p_amount_baisa;
  if v_new_paid > v_amount then
    raise exception
      'payment of % baisa exceeds the % baisa outstanding on this instalment',
      p_amount_baisa, v_amount - v_paid
      using errcode = 'check_violation';
  end if;

  update public.unit_sale_installments
     set amount_paid_baisa = v_new_paid,
         status = case when v_new_paid >= v_amount then 'paid'
                       when v_new_paid > 0         then 'partially_paid'
                       else 'due' end,
         updated_at = now()
   where id = p_installment_id and org_id = v_org;
end
$fn$;

revoke all on function public.record_sale_installment_payment(uuid, bigint) from public;
grant execute on function public.record_sale_installment_payment(uuid, bigint)
  to authenticated, service_role;

-- Complete a sale: the listing is marked sold with its price and buyer, and the
-- unit is FLAGGED sold (sold_at / sold_price_baisa / sale_listing_id) with NO
-- cascade — unit_status is left exactly as it was. Manager+, because completing a
-- sale is the transaction that changes what the office is holding. The definer
-- rights are what let it write the sold_* columns, which are off every client
-- units write grant. Takes a non-uuid argument (bigint) → probed by hand.
create or replace function public.complete_unit_sale(
  p_listing_id      uuid,
  p_sold_price_baisa bigint,
  p_buyer_owner_id  uuid
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org  uuid := app.current_org_id();
  v_unit uuid;
begin
  if p_sold_price_baisa is null or p_sold_price_baisa < 0 then
    raise exception 'a sold price must be a non-negative number of baisa'
      using errcode = 'check_violation';
  end if;

  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to complete a sale for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  select unit_id into v_unit
    from public.unit_sale_listings
   where id = p_listing_id
     and org_id = v_org
     and deleted_at is null
     -- completing is a one-way move out of an OPEN listing: a withdrawn or
     -- already-sold listing must not be (re-)completed, which would overwrite
     -- the recorded sold price on both the listing and the unit.
     and status in ('for_sale', 'under_offer')
   for update;
  if not found then
    raise exception 'sale listing % is not open to complete', p_listing_id
      using errcode = 'check_violation';
  end if;

  -- A named buyer must be one of the caller's own owners.
  if p_buyer_owner_id is not null then
    perform 1 from public.owners
     where id = p_buyer_owner_id and org_id = v_org and deleted_at is null;
    if not found then
      raise exception 'owner % is not available to this caller', p_buyer_owner_id
        using errcode = 'check_violation';
    end if;
  end if;

  update public.unit_sale_listings
     set status = 'sold',
         sold_price_baisa = p_sold_price_baisa,
         sold_at = now(),
         buyer_owner_id = p_buyer_owner_id,
         updated_at = now()
   where id = p_listing_id and org_id = v_org;

  -- Flag the unit, no cascade: unit_status is untouched on purpose.
  update public.units
     set sold_at = now(),
         sold_price_baisa = p_sold_price_baisa,
         sale_listing_id = p_listing_id
   where id = v_unit and org_id = v_org;
end
$fn$;

revoke all on function public.complete_unit_sale(uuid, bigint, uuid) from public;
grant execute on function public.complete_unit_sale(uuid, bigint, uuid)
  to authenticated, service_role;

-- Install the touch trigger on the three new tables (idempotent, catalogue-
-- driven) and re-run 0006's whole self-check with them in place: forced RLS and
-- policies, no table-wide client write grant, every new definer PUBLIC-revoked
-- with a pinned search_path, and no portal path reaching the org-wide ladder.
select public.install_updated_at_triggers();
select public.assert_security_invariants();
