-- Lucent Property — people, property, money and operations (spec §7).
--
-- Runs after 0003_platform_core.sql, which defines every enum, the updated_at
-- machinery and the sequential-numbering functions used below.
--
-- Conventions in this file:
--   * money is bigint baisa, never numeric or float
--   * financial and identity tables carry deleted_at / deleted_by and are
--     never hard-deleted; queries and RLS filter deleted_at is null (§7)
--   * amount columns are gross. tax_baisa (default 0) exists so a tax line can
--     be added later without migrating historical rows — VAT itself is out of
--     scope and nothing writes to it yet (§7)

-- ── owners ──────────────────────────────────────────────────────────────────

-- portal_user_id points at auth.users, not public.users: a landlord signs in
-- with a magic link and is never office staff (§9).
create table if not exists public.owners (
  id                     uuid primary key default gen_random_uuid(),
  org_id                 uuid not null references public.organizations(id) on delete cascade,
  name_en                text not null check (char_length(name_en) between 1 and 200),
  name_ar                text check (char_length(name_ar) <= 200),
  phone                  text,
  email                  text,
  civil_id               text,
  cr_number              text,
  nationality            text,
  bank_name              text,
  bank_account           text,
  iban                   text,
  management_fee_percent numeric(5, 2) not null default 0
                           check (management_fee_percent >= 0
                                  and management_fee_percent <= 100),
  portal_user_id         uuid references auth.users(id) on delete set null,
  notes                  text,
  deleted_at             timestamptz,
  deleted_by             uuid,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

-- ── tenants ─────────────────────────────────────────────────────────────────

create table if not exists public.tenants (
  id                      uuid primary key default gen_random_uuid(),
  org_id                  uuid not null references public.organizations(id) on delete cascade,
  name_en                 text not null check (char_length(name_en) between 1 and 200),
  name_ar                 text check (char_length(name_ar) <= 200),
  phone                   text,
  email                   text,
  civil_id                text,
  passport_number         text,
  nationality             text,
  employer                text,
  employer_phone          text,
  emergency_contact_name  text,
  emergency_contact_phone text,
  portal_user_id          uuid references auth.users(id) on delete set null,
  notes                   text,
  deleted_at              timestamptz,
  deleted_by              uuid,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

-- ── buildings ───────────────────────────────────────────────────────────────

-- No owner_id: ownership is a share held in building_owners (§7).
-- total_units and vacant_units are denormalised counters maintained by trigger
-- so the dashboard never counts units on load (§13).
-- latitude/longitude back the map pin in the onboarding wizard (§8.14 step 7).
create table if not exists public.buildings (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references public.organizations(id) on delete cascade,
  name_en              text not null check (char_length(name_en) between 1 and 200),
  name_ar              text check (char_length(name_ar) <= 200),
  address_en           text,
  address_ar           text,
  area                 text,
  governorate          text,
  municipality_number  text,
  plot_number          text,
  latitude             numeric(9, 6) check (latitude between -90 and 90),
  longitude            numeric(9, 6) check (longitude between -180 and 180),
  year_built           smallint check (year_built between 1800 and 2200),
  total_units          integer not null default 0 check (total_units >= 0),
  vacant_units         integer not null default 0 check (vacant_units >= 0),
  notes                text,
  deleted_at           timestamptz,
  deleted_by           uuid,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- ── building_owners ─────────────────────────────────────────────────────────

-- started_at / ended_at keep the history of a sale or inheritance transfer, so
-- a statement for a past period can use the shares in force then (§9).
create table if not exists public.building_owners (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  building_id   uuid not null references public.buildings(id) on delete cascade,
  owner_id      uuid not null references public.owners(id) on delete cascade,
  share_percent numeric(6, 3) not null
                  check (share_percent > 0 and share_percent <= 100),
  is_primary    boolean not null default false,
  started_at    date not null default current_date,
  ended_at      date,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (ended_at is null or ended_at > started_at)
);

-- One office contact per building at a time.
create unique index if not exists building_owners_one_primary_idx
  on public.building_owners (building_id)
  where is_primary and ended_at is null;

-- A check constraint cannot see other rows, so "active shares sum to 100"
-- has to be a constraint trigger. Deferring it to commit is the point: adding
-- a second owner at 50% necessarily passes through a moment where the sum is
-- wrong, and an immediate check would make a two-owner building impossible to
-- enter. A building with no active owners is allowed — the office may manage
-- one whose ownership it has not recorded yet.
create or replace function public.check_building_owner_shares() returns trigger
language plpgsql
as $fn$
declare
  v_ids   uuid[];
  v_id    uuid;
  v_count integer;
  v_total numeric;
begin
  if tg_op = 'INSERT' then
    v_ids := array[new.building_id];
  elsif tg_op = 'DELETE' then
    v_ids := array[old.building_id];
  else
    v_ids := array[old.building_id, new.building_id];
  end if;

  foreach v_id in array v_ids loop
    select count(*), coalesce(sum(share_percent), 0)
      into v_count, v_total
      from public.building_owners
     where building_id = v_id
       and ended_at is null;

    if v_count > 0 and v_total <> 100 then
      raise exception
        'active ownership shares for building % must sum to 100, found %',
        v_id, v_total
        using errcode = 'check_violation';
    end if;
  end loop;

  return null;
end
$fn$;

drop trigger if exists building_owners_shares_sum_100 on public.building_owners;
create constraint trigger building_owners_shares_sum_100
  after insert or update or delete on public.building_owners
  deferrable initially deferred
  for each row execute function public.check_building_owner_shares();

-- ── units ───────────────────────────────────────────────────────────────────

-- floor is numeric so the floor plan can stack floors in order: ground is 0,
-- basements are negative. Render the label at the presentation layer.
create table if not exists public.units (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references public.organizations(id) on delete cascade,
  building_id          uuid not null references public.buildings(id) on delete cascade,
  unit_number          text not null check (char_length(unit_number) between 1 and 40),
  floor                smallint,
  type                 public.unit_type not null default 'apartment',
  bedrooms             smallint check (bedrooms >= 0),
  bathrooms            smallint check (bathrooms >= 0),
  area_sqm             numeric(10, 2) check (area_sqm >= 0),
  furnished            boolean not null default false,
  status               public.unit_status not null default 'vacant',
  market_rent_baisa    bigint not null default 0 check (market_rent_baisa >= 0),
  electricity_account  text,
  water_account        text,
  vacant_since         date,
  notes                text,
  deleted_at           timestamptz,
  deleted_by           uuid,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create unique index if not exists units_building_number_idx
  on public.units (building_id, unit_number)
  where deleted_at is null;

-- security definer, and the reason is the same one that makes total_units and
-- vacant_units worth denormalising at all: they are an answer this database
-- computes, never an input. 0006 withholds both columns from every client write
-- grant — a manager had set total_units = 999 and the §13 dashboard agreed — and
-- an AFTER trigger issues its UPDATE as the INVOKING role, so without definer
-- rights this counter would only work for callers who could also corrupt it.
-- search_path is pinned as that pattern requires.
create or replace function public.sync_building_unit_counts() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_ids uuid[];
  v_id  uuid;
begin
  if tg_op = 'INSERT' then
    v_ids := array[new.building_id];
  elsif tg_op = 'DELETE' then
    v_ids := array[old.building_id];
  else
    v_ids := array[old.building_id, new.building_id];
  end if;

  foreach v_id in array v_ids loop
    update public.buildings b
       set total_units  = c.total,
           vacant_units = c.vacant
      from (
        select count(*) filter (where deleted_at is null) as total,
               count(*) filter (where deleted_at is null and status = 'vacant') as vacant
          from public.units
         where building_id = v_id
      ) c
     where b.id = v_id
       and (b.total_units, b.vacant_units) is distinct from (c.total::integer, c.vacant::integer);
  end loop;

  return null;
end
$fn$;

drop trigger if exists units_sync_building_counts_ins_del on public.units;
create trigger units_sync_building_counts_ins_del
  after insert or delete on public.units
  for each row execute function public.sync_building_unit_counts();

-- Split from the insert/delete trigger only because a WHEN clause may not
-- reference OLD on a trigger that also fires on INSERT.
drop trigger if exists units_sync_building_counts_upd on public.units;
create trigger units_sync_building_counts_upd
  after update on public.units
  for each row
  when (old.status is distinct from new.status
        or old.deleted_at is distinct from new.deleted_at
        or old.building_id is distinct from new.building_id)
  execute function public.sync_building_unit_counts();

-- ── contracts ───────────────────────────────────────────────────────────────

-- balance_baisa is a denormalised outstanding total maintained from
-- rent_charges by trigger (§13).
create table if not exists public.contracts (
  id                       uuid primary key default gen_random_uuid(),
  org_id                   uuid not null references public.organizations(id) on delete cascade,
  unit_id                  uuid not null references public.units(id) on delete cascade,
  tenant_id                uuid not null references public.tenants(id) on delete cascade,
  contract_number          text not null,
  start_date               date not null,
  end_date                 date not null,
  rent_baisa               bigint not null check (rent_baisa >= 0),
  payment_frequency        public.payment_frequency not null default 'monthly',
  deposit_baisa            bigint not null default 0 check (deposit_baisa >= 0),
  deposit_returned_baisa   bigint not null default 0 check (deposit_returned_baisa >= 0),
  deposit_returned_at      timestamptz,
  municipality_attested    boolean not null default false,
  attestation_number       text,
  attested_at              timestamptz,
  status                   public.contract_status not null default 'draft',
  renewed_from_contract_id uuid references public.contracts(id) on delete set null,
  terminated_at            timestamptz,
  termination_reason       text,
  balance_baisa            bigint not null default 0,
  notes                    text,
  deleted_at               timestamptz,
  deleted_by               uuid,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  check (end_date > start_date),
  check (deposit_returned_baisa <= deposit_baisa)
);

create unique index if not exists contracts_org_number_idx
  on public.contracts (org_id, contract_number);

drop trigger if exists contracts_assign_number on public.contracts;
create trigger contracts_assign_number
  before insert on public.contracts
  for each row execute function public.assign_contract_number();

drop trigger if exists contracts_freeze_number on public.contracts;
create trigger contracts_freeze_number
  before update on public.contracts
  for each row execute function public.freeze_contract_number();

-- ── cheques ─────────────────────────────────────────────────────────────────

-- The core table (§8.2). replaced_by_cheque_id preserves the full chain when a
-- bounced cheque is replaced; nothing in the chain is ever hard-deleted,
-- because a bounced cheque is legally actionable in Oman.
create table if not exists public.cheques (
  id                    uuid primary key default gen_random_uuid(),
  org_id                uuid not null references public.organizations(id) on delete cascade,
  contract_id           uuid not null references public.contracts(id) on delete cascade,
  cheque_number         text not null check (char_length(cheque_number) between 1 and 40),
  bank_name             text,
  account_name          text,
  amount_baisa          bigint not null check (amount_baisa > 0),
  due_date              date not null,
  status                public.cheque_status not null default 'pending',
  deposited_at          timestamptz,
  cleared_at            timestamptz,
  bounced_at            timestamptz,
  bounce_reason         text,
  replaced_by_cheque_id uuid references public.cheques(id) on delete set null,
  image_url             text,
  notes                 text,
  deleted_at            timestamptz,
  deleted_by            uuid,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check (replaced_by_cheque_id is null or replaced_by_cheque_id <> id)
);

create unique index if not exists cheques_org_number_idx
  on public.cheques (org_id, cheque_number)
  where deleted_at is null;

-- ── rent_charges ────────────────────────────────────────────────────────────

-- The expected-rent ledger, generated one row per payment period when a
-- contract is created (§8.3). This is what makes "who owes what" answerable.
create table if not exists public.rent_charges (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations(id) on delete cascade,
  contract_id       uuid not null references public.contracts(id) on delete cascade,
  due_date          date not null,
  period_start      date not null,
  period_end        date not null,
  amount_baisa      bigint not null check (amount_baisa >= 0),
  amount_paid_baisa bigint not null default 0 check (amount_paid_baisa >= 0),
  tax_baisa         bigint not null default 0 check (tax_baisa >= 0),
  status            public.rent_charge_status not null default 'upcoming',
  cheque_id         uuid references public.cheques(id) on delete set null,
  notes             text,
  deleted_at        timestamptz,
  deleted_by        uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (period_end > period_start)
);

-- Waived charges are excluded: the office has decided they are not owed, so
-- counting them would overstate every contract balance and every KPI built on it.
-- security definer for the same reason as sync_building_unit_counts() above:
-- contracts.balance_baisa is what the office answers "does this tenant owe us
-- anything" with, so 0006 keeps it off every client write grant, and an AFTER
-- trigger runs its UPDATE as the invoking role.
create or replace function public.sync_contract_balance() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_ids uuid[];
  v_id  uuid;
begin
  if tg_op = 'INSERT' then
    v_ids := array[new.contract_id];
  elsif tg_op = 'DELETE' then
    v_ids := array[old.contract_id];
  else
    v_ids := array[old.contract_id, new.contract_id];
  end if;

  foreach v_id in array v_ids loop
    update public.contracts c
       set balance_baisa = b.balance
      from (
        select coalesce(sum(amount_baisa - amount_paid_baisa), 0) as balance
          from public.rent_charges
         where contract_id = v_id
           and deleted_at is null
           and status <> 'waived'
      ) b
     where c.id = v_id
       and c.balance_baisa is distinct from b.balance;
  end loop;

  return null;
end
$fn$;

drop trigger if exists rent_charges_sync_balance_ins_del on public.rent_charges;
create trigger rent_charges_sync_balance_ins_del
  after insert or delete on public.rent_charges
  for each row execute function public.sync_contract_balance();

drop trigger if exists rent_charges_sync_balance_upd on public.rent_charges;
create trigger rent_charges_sync_balance_upd
  after update on public.rent_charges
  for each row
  when (old.amount_baisa is distinct from new.amount_baisa
        or old.amount_paid_baisa is distinct from new.amount_paid_baisa
        or old.status is distinct from new.status
        or old.deleted_at is distinct from new.deleted_at
        or old.contract_id is distinct from new.contract_id)
  execute function public.sync_contract_balance();

-- ── payments ────────────────────────────────────────────────────────────────

-- receipt_number is written by trigger from next_receipt_number(), which
-- overwrites whatever arrived, and the client holds no column grant on it
-- (0006). A receipt number can never be chosen, forged or renumbered by client
-- code (§14 rule 10).
create table if not exists public.payments (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organizations(id) on delete cascade,
  contract_id        uuid not null references public.contracts(id) on delete cascade,
  rent_charge_id     uuid references public.rent_charges(id) on delete set null,
  cheque_id          uuid references public.cheques(id) on delete set null,
  amount_baisa       bigint not null check (amount_baisa > 0),
  method             public.payment_method not null,
  reference          text,
  gateway_session_id text,
  gateway_status     text,
  received_at        timestamptz not null default now(),
  received_by        uuid references public.users(id) on delete set null,
  receipt_number     text not null,
  receipt_pdf_url    text,
  notes              text,
  deleted_at         timestamptz,
  deleted_by         uuid,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create unique index if not exists payments_org_receipt_idx
  on public.payments (org_id, receipt_number);

drop trigger if exists payments_assign_receipt_number on public.payments;
create trigger payments_assign_receipt_number
  before insert on public.payments
  for each row execute function public.assign_receipt_number();

drop trigger if exists payments_freeze_receipt_number on public.payments;
create trigger payments_freeze_receipt_number
  before update on public.payments
  for each row execute function public.freeze_receipt_number();

-- ── expenses ────────────────────────────────────────────────────────────────

create table if not exists public.expenses (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organizations(id) on delete cascade,
  building_id        uuid not null references public.buildings(id) on delete cascade,
  unit_id            uuid references public.units(id) on delete set null,
  category           public.expense_category not null,
  amount_baisa       bigint not null check (amount_baisa >= 0),
  tax_baisa          bigint not null default 0 check (tax_baisa >= 0),
  expense_date       date not null default current_date,
  vendor             text,
  invoice_number     text,
  document_url       text,
  billable_to_owner  boolean not null default true,
  notes              text,
  deleted_at         timestamptz,
  deleted_by         uuid,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- ── utility_bills ───────────────────────────────────────────────────────────

-- Manual entry only: Omani utility providers expose no third-party API (§8.7).
-- amount_baisa stays editable even when readings are present.
create table if not exists public.utility_bills (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations(id) on delete cascade,
  unit_id          uuid not null references public.units(id) on delete cascade,
  type             public.utility_type not null,
  period_start     date not null,
  period_end       date not null,
  previous_reading numeric(12, 2) check (previous_reading >= 0),
  current_reading  numeric(12, 2) check (current_reading >= 0),
  amount_baisa     bigint not null check (amount_baisa >= 0),
  tax_baisa        bigint not null default 0 check (tax_baisa >= 0),
  due_date         date,
  status           public.utility_bill_status not null default 'unpaid',
  paid_at          timestamptz,
  bill_number      text,
  responsible      public.bill_responsible not null default 'tenant',
  notes            text,
  deleted_at       timestamptz,
  deleted_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (period_end > period_start)
);

-- ── maintenance_requests ────────────────────────────────────────────────────

create table if not exists public.maintenance_requests (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  unit_id         uuid not null references public.units(id) on delete cascade,
  tenant_id       uuid references public.tenants(id) on delete set null,
  title           text not null check (char_length(title) between 1 and 200),
  description     text,
  priority        public.maintenance_priority not null default 'normal',
  category        text,
  status          public.maintenance_status not null default 'open',
  assigned_to     uuid references public.users(id) on delete set null,
  vendor_name     text,
  vendor_phone    text,
  cost_baisa      bigint not null default 0 check (cost_baisa >= 0),
  billable_to     public.maintenance_billable_to not null default 'owner',
  photo_urls      text[] not null default '{}',
  assigned_at     timestamptz,
  resolved_at     timestamptz,
  closed_at       timestamptz,
  resolution_note text,
  deleted_at      timestamptz,
  deleted_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ── documents ───────────────────────────────────────────────────────────────

-- entity_id is untyped because a document may hang off any of nine entities;
-- entity_type says which. Both portals read this table, so the visibility
-- flags default to false — a document is private until the office shares it.
create table if not exists public.documents (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations(id) on delete cascade,
  entity_type       public.document_entity_type not null,
  entity_id         uuid not null,
  file_url          text not null,
  file_name         text not null,
  file_size         bigint check (file_size >= 0),
  mime_type         text,
  category          public.document_category not null default 'other',
  visible_to_tenant boolean not null default false,
  visible_to_owner  boolean not null default false,
  uploaded_by       uuid references public.users(id) on delete set null,
  uploaded_at       timestamptz not null default now(),
  deleted_at        timestamptz,
  deleted_by        uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- ── payment gateway connections ─────────────────────────────────────────────

-- Each organisation connects THEIR OWN merchant account; money never passes
-- through a Lucent account (§8.5). There is deliberately no platform-level
-- credential row here for a session to fall back to.
-- Credentials are envelope-encrypted blobs written server-side and never
-- returned to the browser; only the fingerprint is safe to display (§8.5.1).
create table if not exists public.payment_gateway_connections (
  id                       uuid primary key default gen_random_uuid(),
  org_id                   uuid not null references public.organizations(id) on delete cascade,
  provider                 public.payment_provider not null,
  display_name             text,
  currency                 public.currency_code not null default 'OMR',
  credentials_encrypted    bytea,
  credentials_fingerprint  text,
  webhook_secret_encrypted bytea,
  is_enabled               boolean not null default false,
  is_default               boolean not null default false,
  last_verified_at         timestamptz,
  last_error               text,
  created_by               uuid references public.users(id) on delete set null,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (org_id, provider)
);

create unique index if not exists payment_gateway_connections_one_default_idx
  on public.payment_gateway_connections (org_id)
  where is_default;

-- ── payment webhook events ──────────────────────────────────────────────────

-- The unique (provider, external_event_id) pair is the replay protection: a
-- duplicate event is acknowledged and discarded rather than processed twice
-- (§8.5.1).
create table if not exists public.payment_webhook_events (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organizations(id) on delete cascade,
  provider           public.payment_provider not null,
  external_event_id  text not null,
  payload_json       jsonb not null,
  signature_verified boolean not null default false,
  processed_at       timestamptz,
  payment_id         uuid references public.payments(id) on delete set null,
  error              text,
  received_at        timestamptz not null default now(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (provider, external_event_id)
);

-- ── indexes (§13) ───────────────────────────────────────────────────────────
-- Every index leads with org_id so one 5,000-unit client can never cause a
-- scan that slows a 40-unit client.

-- owners
create index if not exists owners_org_idx on public.owners (org_id);
create index if not exists owners_org_live_idx
  on public.owners (org_id, name_en) where deleted_at is null;
create unique index if not exists owners_org_portal_user_idx
  on public.owners (org_id, portal_user_id)
  where portal_user_id is not null and deleted_at is null;
-- The one index in this file that does not lead with org_id, deliberately.
-- app.owner_ids_for_current_user() resolves a landlord from portal_user_id
-- alone on every single portal request — it has no org_id to lead with,
-- because a portal user has no public.users row to derive one from.
create index if not exists owners_portal_user_idx
  on public.owners (portal_user_id)
  where portal_user_id is not null and deleted_at is null;

-- tenants
create index if not exists tenants_org_idx on public.tenants (org_id);
create index if not exists tenants_org_live_idx
  on public.tenants (org_id, name_en) where deleted_at is null;
create unique index if not exists tenants_org_portal_user_idx
  on public.tenants (org_id, portal_user_id)
  where portal_user_id is not null and deleted_at is null;
-- Same reason as owners_portal_user_idx: app.tenant_ids_for_current_user()
-- filters on this column alone, and it starts every tenant portal request.
create index if not exists tenants_portal_user_idx
  on public.tenants (portal_user_id)
  where portal_user_id is not null and deleted_at is null;

-- buildings
create index if not exists buildings_org_idx on public.buildings (org_id);
create index if not exists buildings_org_live_idx
  on public.buildings (org_id, name_en) where deleted_at is null;

-- building_owners: both directions of the many-to-many, plus the active-share
-- lookup the landlord portal and every owner statement start from.
create index if not exists building_owners_org_owner_idx
  on public.building_owners (org_id, owner_id);
create index if not exists building_owners_building_idx
  on public.building_owners (building_id);
create index if not exists building_owners_owner_idx
  on public.building_owners (owner_id);
create index if not exists building_owners_active_idx
  on public.building_owners (org_id, building_id) where ended_at is null;

-- units
create index if not exists units_org_status_idx on public.units (org_id, status);
create index if not exists units_building_idx on public.units (building_id);
create index if not exists units_org_vacant_idx
  on public.units (org_id, vacant_since)
  where status = 'vacant' and deleted_at is null;

-- contracts
create index if not exists contracts_org_status_end_idx
  on public.contracts (org_id, status, end_date);
create index if not exists contracts_unit_idx on public.contracts (unit_id);
create index if not exists contracts_tenant_idx on public.contracts (tenant_id);
create index if not exists contracts_renewed_from_idx
  on public.contracts (renewed_from_contract_id);
create index if not exists contracts_org_expiring_idx
  on public.contracts (org_id, end_date)
  where status in ('active', 'expiring') and deleted_at is null;

-- cheques: the dashboard hammers the first index on every load, and only ever
-- asks about open items — hence the partial one.
create index if not exists cheques_org_status_due_idx
  on public.cheques (org_id, status, due_date);
create index if not exists cheques_contract_idx on public.cheques (contract_id);
create index if not exists cheques_replaced_by_idx on public.cheques (replaced_by_cheque_id);
create index if not exists cheques_org_open_idx
  on public.cheques (org_id, due_date)
  where status in ('pending', 'deposited') and deleted_at is null;

-- rent_charges
create index if not exists rent_charges_org_status_due_idx
  on public.rent_charges (org_id, status, due_date);
create index if not exists rent_charges_contract_idx on public.rent_charges (contract_id);
create index if not exists rent_charges_cheque_idx on public.rent_charges (cheque_id);
create index if not exists rent_charges_org_open_idx
  on public.rent_charges (org_id, due_date)
  where status in ('due', 'overdue', 'partially_paid') and deleted_at is null;

-- payments
create index if not exists payments_org_received_idx
  on public.payments (org_id, received_at desc);
create index if not exists payments_contract_idx on public.payments (contract_id);
create index if not exists payments_rent_charge_idx on public.payments (rent_charge_id);
create index if not exists payments_cheque_idx on public.payments (cheque_id);
create index if not exists payments_received_by_idx on public.payments (received_by);

-- expenses
create index if not exists expenses_org_building_date_idx
  on public.expenses (org_id, building_id, expense_date desc);
create index if not exists expenses_unit_idx on public.expenses (unit_id);
create index if not exists expenses_org_category_idx
  on public.expenses (org_id, category, expense_date desc);

-- utility_bills
create index if not exists utility_bills_org_unit_idx on public.utility_bills (org_id, unit_id);
create index if not exists utility_bills_unit_idx on public.utility_bills (unit_id);
create index if not exists utility_bills_org_unpaid_idx
  on public.utility_bills (org_id, due_date)
  where status = 'unpaid' and deleted_at is null;

-- maintenance_requests
create index if not exists maintenance_requests_org_status_idx
  on public.maintenance_requests (org_id, status, created_at desc);
create index if not exists maintenance_requests_unit_idx
  on public.maintenance_requests (unit_id);
create index if not exists maintenance_requests_tenant_idx
  on public.maintenance_requests (tenant_id);
create index if not exists maintenance_requests_assigned_to_idx
  on public.maintenance_requests (assigned_to);
create index if not exists maintenance_requests_org_open_idx
  on public.maintenance_requests (org_id, priority, created_at desc)
  where status in ('open', 'assigned', 'in_progress') and deleted_at is null;

-- documents
create index if not exists documents_org_entity_idx
  on public.documents (org_id, entity_type, entity_id);
create index if not exists documents_uploaded_by_idx on public.documents (uploaded_by);

-- ── the two counter functions keep no PUBLIC execute right ──────────────────
--
-- This file used to argue the opposite, and the argument was wrong in a way
-- worth recording rather than quietly deleting. It said: a function RETURNING
-- TRIGGER cannot be invoked directly, Postgres refuses before the body runs, so
-- the default grant to PUBLIC reaches nobody. Both halves of that are true and
-- the conclusion does not follow. EXECUTE on a trigger function is also what
-- CREATE TRIGGER checks, and any role may create a table — a TEMP table — and
-- attach a trigger to it.
--
-- Proven by execution, from a TENANT PORTAL token, which is the lowest-privilege
-- token in the system: create temp table, attach these two as row triggers,
-- insert a row shaped to carry another organisation's building_id and
-- contract_id, and the definer body performs the UPDATE as the OWNER — writing
-- buildings.total_units and contracts.balance_baisa in an organisation the
-- caller has no row on. Those are precisely the columns round 4 removed from
-- every client write grant, on the grounds that a figure the database computes
-- is never an input. The grant put them back.
--
-- Not browser-reachable today: PostgREST exposes no CREATE TRIGGER. It is
-- reachable from any pooled connection and from any SQL-injection foothold in
-- build steps 2 to 14, which is a long time to leave it standing.
--
-- The rule, one line so it survives the next definer function anywhere in this
-- schema: a SECURITY DEFINER function gets an explicit revoke the moment it is
-- created, trigger function or not. public.assert_security_invariants() in 0006
-- fails the migration if any definer function in `public` or `app` is ever left
-- with PUBLIC execute again.
revoke all on function public.sync_building_unit_counts() from public, anon, authenticated;
revoke all on function public.sync_contract_balance()     from public, anon, authenticated;
-- Not a definer function — it runs as the invoking role and so escalates
-- nothing — but a constraint trigger anybody may attach to their own table is
-- still a shape nobody has a use for.
revoke all on function public.check_building_owner_shares() from public, anon, authenticated;

-- payments infrastructure
create index if not exists payment_gateway_connections_org_idx
  on public.payment_gateway_connections (org_id);
create index if not exists payment_gateway_connections_created_by_idx
  on public.payment_gateway_connections (created_by);
create index if not exists payment_webhook_events_org_received_idx
  on public.payment_webhook_events (org_id, received_at desc);
create index if not exists payment_webhook_events_payment_idx
  on public.payment_webhook_events (payment_id);
create index if not exists payment_webhook_events_unprocessed_idx
  on public.payment_webhook_events (provider, received_at)
  where processed_at is null;

select public.install_updated_at_triggers();
