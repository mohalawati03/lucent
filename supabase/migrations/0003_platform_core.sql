-- Lucent Property — platform, identity and billing tables (spec §7).
--
-- Runs on a virgin Postgres 17 with only the `auth` schema present. No
-- extensions are required here: gen_random_uuid() has been core since
-- Postgres 13, so pgcrypto is deliberately not installed.
--
-- This file also defines EVERY enum in the schema, including the property and
-- money types that 0004 uses. Keeping the type definitions in one place means
-- later migrations only ever add tables, and the idempotency dance below
-- happens exactly once.

-- ── types ───────────────────────────────────────────────────────────────────

-- `create type` has no `if not exists`, and wrapping twenty-odd enums in
-- twenty-odd do-blocks is unreadable. This throwaway helper does it once; it
-- is dropped again at the end of the section.
create or replace function public.create_enum_if_missing(
  p_name text,
  p_labels text[]
) returns void
language plpgsql
as $fn$
begin
  if not exists (
    select 1
      from pg_type t
      join pg_namespace n on n.oid = t.typnamespace
     where t.typname = p_name
       and n.nspname = 'public'
  ) then
    execute format(
      'create type public.%I as enum (%s)',
      p_name,
      (select string_agg(quote_literal(label), ', ') from unnest(p_labels) label)
    );
  end if;
end
$fn$;

-- Platform / billing
select public.create_enum_if_missing('language_code', array['en', 'ar']);

-- The six GCC currencies Lucent may bill or collect in. Minor-unit exponents
-- differ (OMR/KWD/BHD are 1000, the rest 100) and live on organizations.
select public.create_enum_if_missing(
  'currency_code',
  array['OMR', 'AED', 'SAR', 'QAR', 'KWD', 'BHD']
);

-- Lucent's eight systems. `org_products.product` and `user_product_roles.product`
-- both read from this, so a second product needs a new label, not a new table.
select public.create_enum_if_missing(
  'product',
  array['property', 'school', 'daycare', 'gym', 'dental', 'retail', 'furniture', 'training']
);

select public.create_enum_if_missing(
  'subscription_status',
  array['trial', 'active', 'past_due', 'read_only', 'cancelled']
);
select public.create_enum_if_missing('billing_cycle', array['monthly', 'annual']);
select public.create_enum_if_missing(
  'invoice_status',
  array['draft', 'sent', 'paid', 'overdue', 'void']
);
select public.create_enum_if_missing('product_role', array['owner', 'manager', 'staff']);
select public.create_enum_if_missing(
  'invitation_role',
  array['manager', 'staff', 'owner_portal', 'tenant_portal']
);

-- Property
select public.create_enum_if_missing(
  'unit_type',
  array['apartment', 'villa', 'shop', 'office', 'warehouse', 'room', 'land']
);
select public.create_enum_if_missing(
  'unit_status',
  array['vacant', 'occupied', 'reserved', 'maintenance']
);

-- Contracts and money
select public.create_enum_if_missing(
  'payment_frequency',
  array['monthly', 'quarterly', 'semi_annual', 'annual']
);
select public.create_enum_if_missing(
  'contract_status',
  array['draft', 'active', 'expiring', 'expired', 'terminated', 'renewed']
);
select public.create_enum_if_missing(
  'cheque_status',
  array['pending', 'deposited', 'cleared', 'bounced', 'replaced', 'returned', 'cancelled']
);
select public.create_enum_if_missing(
  'rent_charge_status',
  array['upcoming', 'due', 'partially_paid', 'paid', 'overdue', 'waived']
);
select public.create_enum_if_missing(
  'payment_method',
  array['cash', 'cheque', 'bank_transfer', 'card', 'online']
);
select public.create_enum_if_missing(
  'expense_category',
  array['maintenance', 'utilities', 'municipality', 'insurance', 'cleaning',
        'security', 'management_fee', 'other']
);
select public.create_enum_if_missing(
  'utility_type',
  array['electricity', 'water', 'gas', 'internet', 'other']
);
select public.create_enum_if_missing(
  'utility_bill_status',
  array['unpaid', 'paid', 'disputed']
);
select public.create_enum_if_missing('bill_responsible', array['tenant', 'owner']);

-- Operations
select public.create_enum_if_missing(
  'maintenance_priority',
  array['low', 'normal', 'urgent']
);
select public.create_enum_if_missing(
  'maintenance_status',
  array['open', 'assigned', 'in_progress', 'resolved', 'closed']
);
select public.create_enum_if_missing(
  'maintenance_billable_to',
  array['owner', 'tenant', 'office']
);
select public.create_enum_if_missing(
  'document_entity_type',
  array['contract', 'tenant', 'unit', 'building', 'owner', 'cheque',
        'payment', 'expense', 'maintenance']
);
select public.create_enum_if_missing(
  'document_category',
  array['contract', 'id_copy', 'cheque_image', 'receipt', 'invoice', 'photo', 'other']
);

-- Payments
select public.create_enum_if_missing(
  'payment_provider',
  array['thawani', 'tap', 'paymob', 'moyasar', 'paytabs', 'telr', 'network_intl', 'stripe']
);

drop function public.create_enum_if_missing(text, text[]);

-- ── shared triggers ─────────────────────────────────────────────────────────

create or replace function public.touch_updated_at() returns trigger
language plpgsql
as $fn$
begin
  new.updated_at := now();
  return new;
end
$fn$;

-- Attaching the touch trigger by hand to thirty tables invites the one table
-- someone forgets. This installs it on every public table that has an
-- updated_at column and is safe to re-run; later migrations call it again
-- after adding tables.
create or replace function public.install_updated_at_triggers() returns void
language plpgsql
as $fn$
declare
  v_table text;
begin
  for v_table in
    select c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid
     where n.nspname = 'public'
       and c.relkind = 'r'
       and a.attname = 'updated_at'
       and not a.attisdropped
  loop
    execute format('drop trigger if exists %I on public.%I',
                   v_table || '_touch_updated_at', v_table);
    execute format(
      'create trigger %I before update on public.%I
         for each row execute function public.touch_updated_at()',
      v_table || '_touch_updated_at', v_table
    );
  end loop;
end
$fn$;

-- ── organizations ───────────────────────────────────────────────────────────

create table if not exists public.organizations (
  id                   uuid primary key default gen_random_uuid(),
  name_en              text not null check (char_length(name_en) between 1 and 200),
  name_ar              text not null check (char_length(name_ar) between 1 and 200),
  slug                 text not null unique
                         check (slug ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$'
                                and char_length(slug) between 2 and 63),
  custom_domain        text unique
                         check (custom_domain = lower(custom_domain)
                                and char_length(custom_domain) <= 253),
  logo_url             text,
  -- Nullable on purpose: a null colour means "use the Lucent theme". Never
  -- bake a brand hex into the schema (§6).
  primary_color        text check (primary_color ~ '^#[0-9a-fA-F]{6}$'),
  accent_color         text check (accent_color ~ '^#[0-9a-fA-F]{6}$'),
  cr_number            text,
  vat_number           text,
  phone                text,
  email                text,
  address              text,
  governorate          text,
  default_language     public.language_code not null default 'en',
  timezone             text not null default 'Asia/Muscat',
  currency             public.currency_code not null default 'OMR',
  -- 3 for OMR (baisa). Never assume 1000 outside Oman (§8.5) — read this
  -- column at the presentation layer instead.
  currency_exponent    smallint not null default 3 check (currency_exponent between 0 and 4),
  subscription_status  public.subscription_status not null default 'trial',
  billing_cycle        public.billing_cycle not null default 'monthly',
  billed_units         integer not null default 0 check (billed_units >= 0),
  unit_rate_baisa      bigint not null default 650 check (unit_rate_baisa >= 0),
  trial_ends_at        timestamptz,
  current_period_start timestamptz,
  current_period_end   timestamptz,
  grace_period_ends_at timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  check (current_period_end is null
         or current_period_start is null
         or current_period_end > current_period_start)
);

-- ── org_settings ────────────────────────────────────────────────────────────

create table if not exists public.org_settings (
  org_id                        uuid primary key
                                  references public.organizations(id) on delete cascade,
  receipt_prefix                text not null default 'REC-'
                                  check (char_length(receipt_prefix) <= 16),
  receipt_next_number           bigint not null default 1 check (receipt_next_number > 0),
  contract_prefix               text not null default 'CON-'
                                  check (char_length(contract_prefix) <= 16),
  contract_next_number          bigint not null default 1 check (contract_next_number > 0),
  notification_preferences_json jsonb not null default '{}'::jsonb,
  fiscal_year_start_month       smallint not null default 1
                                  check (fiscal_year_start_month between 1 and 12),
  created_at                    timestamptz not null default now(),
  updated_at                    timestamptz not null default now()
);

-- ── sequential numbering (§14 rule 10) ──────────────────────────────────────

-- `update ... returning` takes the org_settings row lock and increments in one
-- statement, so two concurrent sessions can never read the same next number.
-- A client-side counter, or a read-then-write pair, would hand out duplicates
-- the first time two receipts are recorded in the same second.
--
-- security definer because Staff may record payments without holding write
-- access to org_settings once RLS lands; search_path is pinned as that pattern
-- requires.
--
-- The p_org_id guard is the second lock behind the revoke at the end of this
-- file. This function reads another office's receipt prefix, advances its
-- counter and creates an org_settings row for it, so a caller who reached it
-- with an organisation id that is not their own would be reading and writing
-- across the tenant boundary. auth.role() is read rather than current_user
-- because current_user inside a security-definer body is the function owner,
-- never the caller; the server-side callers that legitimately number for any
-- office (service_role jobs, the seed) do not answer to those two names.
create or replace function public.next_receipt_number(p_org_id uuid) returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_prefix text;
  v_number bigint;
begin
  if p_org_id is null then
    raise exception 'next_receipt_number requires an organisation';
  end if;

  if coalesce(auth.role(), '') in ('anon', 'authenticated')
     and p_org_id is distinct from app.current_org_id() then
    raise exception 'next_receipt_number: % is not the caller''s organisation', p_org_id
      using errcode = 'insufficient_privilege';
  end if;

  insert into public.org_settings (org_id) values (p_org_id)
    on conflict (org_id) do nothing;

  update public.org_settings
     set receipt_next_number = receipt_next_number + 1
   where org_id = p_org_id
   returning receipt_prefix, receipt_next_number - 1
    into v_prefix, v_number;

  if v_number is null then
    raise exception 'no org_settings row for organisation %', p_org_id;
  end if;

  return v_prefix || to_char(v_number, 'FM0000');
end
$fn$;

create or replace function public.next_contract_number(p_org_id uuid) returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_prefix text;
  v_number bigint;
begin
  if p_org_id is null then
    raise exception 'next_contract_number requires an organisation';
  end if;

  if coalesce(auth.role(), '') in ('anon', 'authenticated')
     and p_org_id is distinct from app.current_org_id() then
    raise exception 'next_contract_number: % is not the caller''s organisation', p_org_id
      using errcode = 'insufficient_privilege';
  end if;

  insert into public.org_settings (org_id) values (p_org_id)
    on conflict (org_id) do nothing;

  update public.org_settings
     set contract_next_number = contract_next_number + 1
   where org_id = p_org_id
   returning contract_prefix, contract_next_number - 1
    into v_prefix, v_number;

  if v_number is null then
    raise exception 'no org_settings row for organisation %', p_org_id;
  end if;

  return v_prefix || to_char(v_number, 'FM0000');
end
$fn$;

-- Subscription invoices are Lucent's own, numbered across all organisations,
-- so there is no per-org counter row to lock. A sequence is the equivalent
-- race-safe primitive and is cheaper than a lock.
create sequence if not exists public.subscription_invoice_number_seq as bigint start 1;

create or replace function public.next_subscription_invoice_number() returns text
language sql
as $fn$
  select 'LC-' || to_char(now(), 'YYYY') || '-'
         || to_char(nextval('public.subscription_invoice_number_seq'), 'FM00000')
$fn$;

-- The assign functions overwrite rather than fill a gap. A number that is only
-- assigned "when null" is a number the client chooses: whoever supplies one
-- picks where in the office's sequence their receipt appears, can forge a
-- number that was never issued, and can squat the next legitimate one so the
-- office's own next insert dies on the unique index. The client also holds no
-- column grant on receipt_number or contract_number (0006), so these are the
-- only writers.
--
-- security definer for a second reason: the counter functions above are
-- revoked from anon and authenticated at the end of this file, and a trigger
-- function runs as the inserting role unless it is definer. Being definer is
-- what keeps the insert path working while the direct call stays closed.
create or replace function public.assign_receipt_number() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
  new.receipt_number := public.next_receipt_number(new.org_id);
  return new;
end
$fn$;

create or replace function public.assign_contract_number() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
  new.contract_number := public.next_contract_number(new.org_id);
  return new;
end
$fn$;

-- Lucent's own invoice numbers, and only a platform admin may insert one. The
-- number is still assigned server-side, and definer so that the sequence stays
-- granted to service_role alone.
create or replace function public.assign_subscription_invoice_number() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
  if new.invoice_number is null or new.invoice_number = '' then
    new.invoice_number := public.next_subscription_invoice_number();
  end if;
  return new;
end
$fn$;

-- A receipt that can be renumbered after it is issued is not a receipt: the
-- office hands the tenant a printed number and must be able to find that exact
-- row again years later. The assign triggers only fire on insert, and an
-- UPDATE policy cannot see the old value of a column, so immutability is a
-- trigger. It binds every role, including service_role — correcting an issued
-- number is a data migration, not an application feature.
create or replace function public.freeze_receipt_number() returns trigger
language plpgsql
as $fn$
begin
  if new.receipt_number is distinct from old.receipt_number then
    raise exception 'receipt_number is immutable once issued (% -> %)',
      old.receipt_number, new.receipt_number
      using errcode = 'check_violation';
  end if;
  return new;
end
$fn$;

create or replace function public.freeze_contract_number() returns trigger
language plpgsql
as $fn$
begin
  if new.contract_number is distinct from old.contract_number then
    raise exception 'contract_number is immutable once issued (% -> %)',
      old.contract_number, new.contract_number
      using errcode = 'check_violation';
  end if;
  return new;
end
$fn$;

-- ── who may execute the functions above ─────────────────────────────────────
--
-- `create function` grants EXECUTE to PUBLIC, and PUBLIC includes anon. That
-- default was the whole exploit: an unauthenticated caller could invoke
-- next_receipt_number(any org) and be told that office's receipt prefix, burn
-- a number out of its sequence, and create an org_settings row for an
-- organisation that had none — with no session and regardless of a read_only
-- or cancelled subscription. 0006 revokes on schema app, which never covered
-- these, so they are closed here where they are defined.
--
-- The BEFORE INSERT triggers keep working because the assign_* functions are
-- security definer and therefore call these as the owner, not as the client.

revoke all on function public.next_receipt_number(uuid) from public, anon, authenticated;
revoke all on function public.next_contract_number(uuid) from public, anon, authenticated;
revoke all on function public.next_subscription_invoice_number() from public, anon, authenticated;
revoke all on function public.install_updated_at_triggers() from public, anon, authenticated;
revoke all on function public.touch_updated_at() from public, anon, authenticated;
revoke all on function public.assign_receipt_number() from public, anon, authenticated;
revoke all on function public.assign_contract_number() from public, anon, authenticated;
revoke all on function public.assign_subscription_invoice_number() from public, anon, authenticated;
revoke all on function public.freeze_receipt_number() from public, anon, authenticated;
revoke all on function public.freeze_contract_number() from public, anon, authenticated;

-- Issuing a number from a server action or a background job is legitimate;
-- doing it from a browser token is not.
grant execute on function public.next_receipt_number(uuid) to service_role;
grant execute on function public.next_contract_number(uuid) to service_role;
grant execute on function public.next_subscription_invoice_number() to service_role;

-- ── subscription invoices ───────────────────────────────────────────────────

-- One invoice per organisation covering every product it subscribes to (§4).
-- tax_baisa exists so a tax line can be added without migrating historical
-- rows (§7); VAT itself is out of scope and nothing computes this column yet.
-- total_baisa is gross, net = total_baisa - tax_baisa.
create table if not exists public.subscription_invoices (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations(id) on delete cascade,
  invoice_number    text not null unique,
  period_start      date not null,
  period_end        date not null,
  subtotal_baisa    bigint not null default 0 check (subtotal_baisa >= 0),
  discount_baisa    bigint not null default 0 check (discount_baisa >= 0),
  tax_baisa         bigint not null default 0 check (tax_baisa >= 0),
  total_baisa       bigint not null default 0 check (total_baisa >= 0),
  status            public.invoice_status not null default 'draft',
  issued_at         timestamptz,
  due_at            timestamptz,
  paid_at           timestamptz,
  payment_reference text,
  pdf_url           text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (period_end > period_start)
);

drop trigger if exists subscription_invoices_assign_number on public.subscription_invoices;
create trigger subscription_invoices_assign_number
  before insert on public.subscription_invoices
  for each row execute function public.assign_subscription_invoice_number();

create table if not exists public.subscription_invoice_lines (
  id              uuid primary key default gen_random_uuid(),
  -- org_id is denormalised from the invoice so RLS and every index can lead
  -- with it, exactly like every other customer-data table.
  org_id          uuid not null references public.organizations(id) on delete cascade,
  invoice_id      uuid not null references public.subscription_invoices(id) on delete cascade,
  product         public.product not null,
  quantity        integer not null check (quantity > 0),
  unit_rate_baisa bigint not null check (unit_rate_baisa >= 0),
  period_start    date not null,
  period_end      date not null,
  amount_baisa    bigint not null check (amount_baisa >= 0),
  tax_baisa       bigint not null default 0 check (tax_baisa >= 0),
  description     text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (period_end > period_start)
);

-- ── unit count snapshots ────────────────────────────────────────────────────

create table if not exists public.unit_count_snapshots (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  counted_at timestamptz not null default now(),
  unit_count integer not null check (unit_count >= 0),
  note       text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ── users and per-product roles ─────────────────────────────────────────────

-- No role column by design (§7). A user's authority is per product and lives
-- in user_product_roles; deactivate rather than delete so audit history and
-- receipts keep their author (§8.12).
create table if not exists public.users (
  id           uuid primary key references auth.users(id) on delete cascade,
  org_id       uuid not null references public.organizations(id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 200),
  phone        text,
  email        text,
  language     public.language_code not null default 'en',
  avatar_url   text,
  last_seen_at timestamptz,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.user_product_roles (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  user_id    uuid not null references public.users(id) on delete cascade,
  product    public.product not null,
  role       public.product_role not null,
  granted_by uuid references public.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, user_id, product)
);

-- ── org_products ────────────────────────────────────────────────────────────

-- Billing reads quantity and rate from here, never from a hardcoded product (§4).
create table if not exists public.org_products (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references public.organizations(id) on delete cascade,
  product              public.product not null,
  status               public.subscription_status not null default 'trial',
  billed_quantity      integer not null default 0 check (billed_quantity >= 0),
  unit_rate_baisa      bigint not null default 0 check (unit_rate_baisa >= 0),
  billing_cycle        public.billing_cycle not null default 'monthly',
  activated_at         timestamptz,
  current_period_start timestamptz,
  current_period_end   timestamptz,
  cancelled_at         timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (org_id, product),
  check (current_period_end is null
         or current_period_start is null
         or current_period_end > current_period_start)
);

-- ── invitations ─────────────────────────────────────────────────────────────

create table if not exists public.invitations (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations(id) on delete cascade,
  email            text,
  phone            text,
  role             public.invitation_role not null,
  -- WHICH PRODUCT this invitation belongs to, which is a different question from
  -- what it grants. accept_invitation() still creates no role row — the product
  -- role is a separate, explicit act on the team screen — but without a product
  -- on the row there was no way to say WHO the invitation is any of the business
  -- of, and an office invitation answered the org-wide ladder: a manager of an
  -- unrelated product revoked and repointed the email address of a hire they
  -- have nothing to do with, which denies the onboarding and redirects whatever
  -- the app re-sends on update. app.can_reach_invitation() in 0006 reads this.
  --
  -- Null is meaningful and it is the strict case, not the lax one: an invitation
  -- that names no product is the ORG OWNER's alone to reach.
  product          public.product,
  -- owners.id for an owner_portal invite, tenants.id for a tenant_portal one.
  -- Untyped on purpose: the target table depends on the role.
  linked_entity_id uuid,
  -- Never client-supplied. public.create_invitation() in 0006 mints the token
  -- server-side and stores only this hash; the column is off every client grant
  -- on both sides, because an inviter who knows the token is an inviter who can
  -- redeem it.
  token_hash       text not null unique,
  expires_at       timestamptz not null,
  accepted_at      timestamptz,
  revoked_at       timestamptz,
  invited_by       uuid references public.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (email is not null or phone is not null)
);

-- ── audit log ───────────────────────────────────────────────────────────────

-- Append-only, so it carries no updated_at and gets no touch trigger: a row
-- that can be updated is not evidence. user_id points at auth.users rather
-- than public.users because platform admins acting under impersonation (§11)
-- have no row in public.users.
--
-- ip_address and user_agent are filled by app.request_ip() and
-- app.request_user_agent() in 0006, which read the request headers PostgREST
-- publishes. NULL in either has exactly one meaning: the write did not arrive
-- over HTTP through the API gateway — a cron job, the seed, a migration, a psql
-- session. It never means "an HTTP request whose metadata we forgot". Any
-- server-side path that reaches this database without going through PostgREST
-- has to set request.headers itself, transaction-locally, to keep that true.
create table if not exists public.audit_log (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  user_id     uuid references auth.users(id) on delete set null,
  action      text not null,
  entity_type text not null,
  entity_id   uuid,
  before_json jsonb,
  after_json  jsonb,
  ip_address  inet,
  user_agent  text,
  created_at  timestamptz not null default now()
);

-- ── notifications ───────────────────────────────────────────────────────────

create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  user_id     uuid not null references public.users(id) on delete cascade,
  type        text not null,
  title_en    text not null,
  title_ar    text not null,
  body_en     text,
  body_ar     text,
  entity_type text,
  entity_id   uuid,
  read_at     timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ── indexes ─────────────────────────────────────────────────────────────────

create index if not exists organizations_subscription_status_idx
  on public.organizations (subscription_status);

create index if not exists subscription_invoices_org_issued_idx
  on public.subscription_invoices (org_id, issued_at desc);
create index if not exists subscription_invoices_status_due_idx
  on public.subscription_invoices (status, due_at);

create index if not exists subscription_invoice_lines_invoice_idx
  on public.subscription_invoice_lines (invoice_id);
create index if not exists subscription_invoice_lines_org_product_idx
  on public.subscription_invoice_lines (org_id, product);

create index if not exists unit_count_snapshots_org_counted_idx
  on public.unit_count_snapshots (org_id, counted_at desc);

create index if not exists users_org_idx on public.users (org_id);
create index if not exists users_org_active_idx on public.users (org_id) where is_active;

create index if not exists user_product_roles_org_user_idx
  on public.user_product_roles (org_id, user_id);
create index if not exists user_product_roles_user_idx
  on public.user_product_roles (user_id);
create index if not exists user_product_roles_granted_by_idx
  on public.user_product_roles (granted_by);

create index if not exists org_products_org_idx on public.org_products (org_id);
create index if not exists org_products_product_status_idx
  on public.org_products (product, status);

create index if not exists invitations_org_idx on public.invitations (org_id);
create index if not exists invitations_invited_by_idx on public.invitations (invited_by);
create index if not exists invitations_org_open_idx
  on public.invitations (org_id, expires_at)
  where accepted_at is null and revoked_at is null;

create index if not exists audit_log_org_created_idx
  on public.audit_log (org_id, created_at desc);
create index if not exists audit_log_org_entity_idx
  on public.audit_log (org_id, entity_type, entity_id);
create index if not exists audit_log_user_idx on public.audit_log (user_id);

create index if not exists notifications_user_created_idx
  on public.notifications (org_id, user_id, created_at desc);
create index if not exists notifications_unread_idx
  on public.notifications (org_id, user_id, created_at desc)
  where read_at is null;

select public.install_updated_at_triggers();
