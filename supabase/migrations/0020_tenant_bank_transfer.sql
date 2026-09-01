-- 0020_tenant_bank_transfer.sql
--
-- Step 8 (tenant portal, §10, §8.5, §8.15). The bank-transfer submission flow,
-- the configurable payee, and the office confirmation queue.
--
-- FOUNDER DECISION (§8.5.1: Lucent never moves money). A "bank transfer" is not
-- an online payment. The tenant is shown a CONFIGURABLE PAYEE's bank details and
-- uploads a receipt image as proof; the office reconciles it by hand. The payee
-- defaults to the ORG's own collection account (this file adds it to org_settings)
-- and can be overridden per building to a specific building owner's own account
-- (owners already carry bank_name/bank_account/iban) for the self-managed case.
--
-- A tenant-submitted transfer is recorded here as a PENDING submission and is NOT
-- applied to the rent ledger until someone on the WORKSPACE side (staff+) CONFIRMS
-- it. Confirmation reuses the step-5 money core: it calls public.record_payment
-- (0014) in the same transaction, so the receipt-number trigger, the received_by
-- attribution trigger, the payments audit trigger and the contract-balance trigger
-- all fire exactly as they would for a hand-recorded payment. Until then the
-- submission is inert data: the tenant holds no write path to rent_charges or
-- payments at all, so nothing it carries can touch the ledger.
--
-- MUST BE APPLIED TO LIVE. It adds one table, four columns, an FK column, three
-- app-helper cases, five client-callable RPCs and a private storage bucket, and it
-- re-runs public.assert_security_invariants() at the end. The RPCs are SECURITY
-- DEFINER and read/write as their owner while RESTATING every guard the RLS they
-- bypass would have enforced, exactly as 0014 does for record_payment.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. THE CONFIGURABLE PAYEE
-- ─────────────────────────────────────────────────────────────────────────────

-- The org's own collection account. It sits on org_settings, the per-org config
-- table, beside the numbering scheme. It is NOT a §15 identity document: it is the
-- account the office WANTS its tenants to pay into, so it is readable by every org
-- member through the existing org_settings table-wide SELECT grant, and it is
-- named collection_* rather than bank_account/iban so it stays clear of the
-- identity-column ban (a person's bank_account/iban is manager-gated; an office's
-- own receiving account is not that).
alter table public.org_settings
  add column if not exists collection_bank_name text
    check (collection_bank_name is null or char_length(collection_bank_name) <= 120),
  add column if not exists collection_account_name text
    check (collection_account_name is null or char_length(collection_account_name) <= 120),
  add column if not exists collection_account_number text
    check (collection_account_number is null or char_length(collection_account_number) <= 40),
  add column if not exists collection_iban text
    check (collection_iban is null or char_length(collection_iban) <= 34);

-- The per-building override. NULL = use the org default; set = show that owner's
-- own account (the self-managed building, §8.5.1). It is written ONLY through
-- public.set_building_payee() below (a definer that validates the owner is a
-- current owner of the building), never from a client write grant, so it is added
-- to the buildings SELECT grant alone. A portal identity that can already read the
-- building row may see which owner is the payee; the owner id is not sensitive and
-- the bank details themselves never travel on the buildings row.
alter table public.buildings
  add column if not exists payee_owner_id uuid references public.owners(id) on delete set null;

grant select (payee_owner_id) on public.buildings to authenticated;

-- Configure the org's own collection account. Manager+, §2/§8.15 (the office sets
-- the default). Org-scoped from the session, never from an argument. Not id-taking.
create or replace function public.set_org_collection_account(
  p_bank_name       text,
  p_account_name    text,
  p_account_number  text,
  p_iban            text
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org  uuid := app.current_org_id();
  v_iban text := nullif(btrim(p_iban), '');
begin
  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to configure the collection account for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  -- Minimal IBAN sanity: an Omani IBAN is 23 chars, but offices may hold foreign
  -- accounts, so the floor is "long enough to be an IBAN at all". The account
  -- number is free-form (banks differ) and is only trimmed.
  if v_iban is not null and char_length(regexp_replace(v_iban, '\s', '', 'g')) < 8 then
    raise exception 'that IBAN is too short to be valid'
      using errcode = 'check_violation';
  end if;

  insert into public.org_settings (org_id) values (v_org)
    on conflict (org_id) do nothing;

  update public.org_settings
     set collection_bank_name      = nullif(btrim(p_bank_name), ''),
         collection_account_name   = nullif(btrim(p_account_name), ''),
         collection_account_number = nullif(btrim(p_account_number), ''),
         collection_iban           = v_iban,
         updated_at                = now()
   where org_id = v_org;
end
$fn$;

revoke all on function public.set_org_collection_account(text, text, text, text) from public;
grant execute on function public.set_org_collection_account(text, text, text, text)
  to authenticated, service_role;

-- Set (or clear, with NULL) the per-building payee override. Manager+. The owner,
-- when given, must be a CURRENT owner of that building in the caller's own org
-- (building_owners, not ended, already started) so the override can only point at
-- an account the building legitimately pays out to. id-taking and all-uuid, so the
-- catalogue's generic foreign-scope probe calls it automatically.
create or replace function public.set_building_payee(
  p_building_id uuid,
  p_owner_id    uuid
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org uuid := app.current_org_id();
begin
  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to set a building payee for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  perform 1 from public.buildings
   where id = p_building_id and org_id = v_org and deleted_at is null;
  if not found then
    raise exception 'building % is not available to this caller', p_building_id
      using errcode = 'check_violation';
  end if;

  if p_owner_id is not null then
    perform 1 from public.building_owners bo
     where bo.building_id = p_building_id
       and bo.owner_id    = p_owner_id
       and bo.org_id      = v_org
       and bo.ended_at is null
       and bo.started_at <= current_date;
    if not found then
      raise exception 'owner % is not a current owner of building %', p_owner_id, p_building_id
        using errcode = 'check_violation';
    end if;
  end if;

  update public.buildings
     set payee_owner_id = p_owner_id, updated_at = now()
   where id = p_building_id and org_id = v_org;
end
$fn$;

revoke all on function public.set_building_payee(uuid, uuid) from public;
grant execute on function public.set_building_payee(uuid, uuid) to authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. PAYEE RESOLUTION FOR THE TENANT
-- ─────────────────────────────────────────────────────────────────────────────

-- The tenant must be shown the right bank details for their unit WITHOUT ever
-- reading owners.bank_account/iban directly — those are §15 manager-gated data
-- and there is no tenant policy on owners. So resolution runs here, under a
-- definer that returns only the display fields for the resolved payee, gated on
-- the contract being one of the caller's own (app.tenant_contract_ids()).
--
-- Resolution: the contract's unit → its building. If the building carries a
-- payee_owner_id AND that owner is still a current owner with bank details, show
-- the OWNER's own account (payee_kind 'owner'). Otherwise show the ORG's
-- collection account (payee_kind 'org'). A misconfigured or emptied owner override
-- degrades to the org default rather than showing a blank payee.
create or replace function public.portal_payee_for_contract(p_contract_id uuid)
returns table (
  payee_kind     text,
  payee_owner_id uuid,
  bank_name      text,
  account_name   text,
  account_number text,
  iban           text
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org      uuid;
  v_building uuid;
  v_owner    uuid;
  v_bank     text;
  v_acc_name text;
  v_acc_no   text;
  v_iban     text;
begin
  -- Resolve who is asking from the session: the contract must belong to one of
  -- the caller's own tenant identities (app.tenant_ids_for_current_user()), which
  -- is what app.tenant_contract_ids() is built on. Spelled out here so the guard
  -- reads the session directly rather than through a wrapper.
  select c.org_id, u.building_id
    into v_org, v_building
    from public.contracts c
    join public.units u on u.id = c.unit_id
   where c.id = p_contract_id
     and c.tenant_id in (select app.tenant_ids_for_current_user())
     and c.deleted_at is null;
  if not found then
    raise exception 'contract % is not available to this caller', p_contract_id
      using errcode = 'check_violation';
  end if;

  select b.payee_owner_id into v_owner
    from public.buildings b
   where b.id = v_building;

  -- Honour the override only while it is still a live owner of the building.
  if v_owner is not null and not exists (
       select 1 from public.building_owners bo
        where bo.building_id = v_building and bo.owner_id = v_owner
          and bo.ended_at is null and bo.started_at <= current_date
     ) then
    v_owner := null;
  end if;

  if v_owner is not null then
    select o.bank_name, o.name_en, o.bank_account, o.iban
      into v_bank, v_acc_name, v_acc_no, v_iban
      from public.owners o
     where o.id = v_owner and o.deleted_at is null;
    -- An owner with no account details is not a usable payee: fall back to org.
    if v_acc_no is null and v_iban is null then
      v_owner := null;
    end if;
  end if;

  if v_owner is not null then
    payee_kind     := 'owner';
    payee_owner_id := v_owner;
    bank_name      := v_bank;
    account_name   := v_acc_name;
    account_number := v_acc_no;
    iban           := v_iban;
    return next;
    return;
  end if;

  select s.collection_bank_name, s.collection_account_name,
         s.collection_account_number, s.collection_iban
    into v_bank, v_acc_name, v_acc_no, v_iban
    from public.org_settings s
   where s.org_id = v_org;

  payee_kind     := 'org';
  payee_owner_id := null;
  bank_name      := v_bank;
  account_name   := v_acc_name;
  account_number := v_acc_no;
  iban           := v_iban;
  return next;
end
$fn$;

revoke all on function public.portal_payee_for_contract(uuid) from public;
grant execute on function public.portal_payee_for_contract(uuid) to authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. app.row_entity_in_org: teach it 'contract' and 'owner'
-- ─────────────────────────────────────────────────────────────────────────────
--
-- The tenant insert policy below has to assert that the contract AND the (optional)
-- payee owner it names live in the SAME org the row is stamped with — a tenant may
-- hold portal identities in more than one office, and org_id is a column the client
-- supplies. app.row_entity_in_org() is the definer that already answers exactly
-- this for 'unit' and 'tenant' (0006), caller-scoped through app.caller_holds_org(),
-- so a foreign org id still returns false. Two more kinds join it. The 0006 body is
-- restated verbatim with the two new branches so nothing else moves.
create or replace function app.row_entity_in_org(
  p_kind   text,
  p_id     uuid,
  p_org_id uuid
) returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_ok boolean;
begin
  if p_id is null or p_org_id is null then
    return false;
  end if;

  if not app.caller_holds_org(p_org_id) then
    return false;
  end if;

  case p_kind
    when 'unit' then
      select exists (
        select 1 from public.units x
         where x.id = p_id and x.org_id = p_org_id and x.deleted_at is null
      ) into v_ok;
    when 'tenant' then
      select exists (
        select 1 from public.tenants x
         where x.id = p_id and x.org_id = p_org_id and x.deleted_at is null
      ) into v_ok;
    when 'contract' then
      select exists (
        select 1 from public.contracts x
         where x.id = p_id and x.org_id = p_org_id and x.deleted_at is null
      ) into v_ok;
    when 'owner' then
      select exists (
        select 1 from public.owners x
         where x.id = p_id and x.org_id = p_org_id and x.deleted_at is null
      ) into v_ok;
    else
      raise exception 'row_entity_in_org: unknown kind %', p_kind;
  end case;

  return coalesce(v_ok, false);
end
$fn$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. THE SUBMISSION TABLE
-- ─────────────────────────────────────────────────────────────────────────────
--
-- A separate table, NOT a flag on payments. public.payments means "confirmed
-- money": the balance trigger and the allocation rows fire on insert, so a pending
-- row there would either mis-apply the money or force every reader and trigger to
-- learn a "pending" state. Keeping the tenant's write off the money tables entirely
-- is the whole point — the submission is claimed, unverified data until an office
-- confirm turns it into an audited payment.
create table if not exists public.payment_submissions (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references public.organizations(id) on delete cascade,
  contract_id          uuid not null references public.contracts(id) on delete cascade,
  -- the charge the tenant says they are settling; a hint, re-validated at confirm
  rent_charge_id       uuid references public.rent_charges(id) on delete set null,
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  amount_baisa         bigint not null check (amount_baisa > 0),
  reference            text check (reference is null or char_length(reference) <= 140),
  -- the storage key of the uploaded receipt image (transfer-receipts bucket)
  receipt_image_key    text not null check (char_length(receipt_image_key) between 1 and 300),
  -- a snapshot of which payee the tenant was shown, for the office's reconciliation
  payee_kind           text not null default 'org' check (payee_kind in ('org', 'owner')),
  payee_owner_id       uuid references public.owners(id) on delete set null,
  status               text not null default 'pending'
                         check (status in ('pending', 'confirmed', 'rejected')),
  confirmed_payment_id uuid references public.payments(id) on delete set null,
  rejection_reason     text check (rejection_reason is null or char_length(rejection_reason) <= 500),
  reviewed_by          uuid references auth.users(id) on delete set null,
  reviewed_at          timestamptz,
  submitted_at         timestamptz not null default now(),
  deleted_at           timestamptz,
  deleted_by           uuid,
  created_at           timestamptz not null default now(),
  -- a confirmed/rejected row must carry its verdict; a pending row must not
  check (
    (status = 'pending'   and confirmed_payment_id is null and reviewed_at is null)
    or (status = 'confirmed' and confirmed_payment_id is not null)
    or (status = 'rejected')
  )
);

create index if not exists payment_submissions_org_status_idx
  on public.payment_submissions (org_id, status) where deleted_at is null;
create index if not exists payment_submissions_contract_idx
  on public.payment_submissions (contract_id);
create index if not exists payment_submissions_tenant_idx
  on public.payment_submissions (tenant_id);

alter table public.payment_submissions enable row level security;
alter table public.payment_submissions force row level security;

-- ── the tenant insert, hardened exactly like maintenance_requests (0006) ──────
--
-- staff and tenant are the same database role (`authenticated`), so the split
-- lives in the policy. The tenant may create only their OWN submission, for their
-- OWN contract, in an org they actually hold a portal identity in, and never in a
-- read_only/cancelled org. Every workflow column is PINNED to its "just submitted"
-- value so a crafted insert cannot arrive already confirmed, receipted or reviewed.
drop policy if exists payment_submissions_tenant_insert on public.payment_submissions;
create policy payment_submissions_tenant_insert on public.payment_submissions
  for insert to authenticated
  with check (
    tenant_id in (select app.tenant_ids_for_current_user())
    and contract_id in (select app.tenant_contract_ids())
    and org_id in (select app.portal_org_ids())
    and app.row_entity_in_org('tenant', tenant_id, org_id)
    and app.row_entity_in_org('contract', contract_id, org_id)
    and app.portal_product_is_writable(org_id, 'property')
    -- the charge, if named, must belong to this contract in this org
    and (
      rent_charge_id is null
      or rent_charge_id in (
        select rc.id from public.rent_charges rc
         where rc.contract_id = payment_submissions.contract_id
           and rc.org_id = payment_submissions.org_id
           and rc.deleted_at is null
      )
    )
    -- the payee snapshot must be internally consistent and in-org
    and (
      (payee_kind = 'org' and payee_owner_id is null)
      or (
        payee_kind = 'owner'
        and payee_owner_id is not null
        and app.row_entity_in_org('owner', payee_owner_id, org_id)
      )
    )
    and status = 'pending'
    and confirmed_payment_id is null
    and rejection_reason is null
    and reviewed_by is null
    and reviewed_at is null
    and amount_baisa > 0
    and deleted_at is null
  );

-- ── the reads ────────────────────────────────────────────────────────────────
-- The tenant sees their own submissions ("submitted, awaiting confirmation").
drop policy if exists payment_submissions_tenant_select on public.payment_submissions;
create policy payment_submissions_tenant_select on public.payment_submissions
  for select to authenticated
  using (contract_id in (select app.tenant_contract_ids()) and deleted_at is null);

-- The office queue: staff+ read every submission of their org (all statuses).
drop policy if exists payment_submissions_staff_select on public.payment_submissions;
create policy payment_submissions_staff_select on public.payment_submissions
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_product_role('property', 'staff'));

drop policy if exists payment_submissions_platform_select on public.payment_submissions;
create policy payment_submissions_platform_select on public.payment_submissions
  for select to authenticated
  using (app.has_support_session(org_id));

-- Strip the privileges a new public table inherits (Supabase's default grants
-- give authenticated table-wide insert/update plus truncate/trigger) before
-- re-granting only the columns a tenant may author. Without this the migration's
-- own assert_security_invariants() correctly refuses the table on a real Supabase
-- database, even though PGlite, which grants no such defaults, lets it through.
revoke all on public.payment_submissions from anon, authenticated;

-- No UPDATE or DELETE policy, and no UPDATE/DELETE grant below: every state
-- transition runs through the two definer RPCs in section 5. A client cannot move
-- a submission out of 'pending' by any path.
grant select (
  id, org_id, contract_id, rent_charge_id, tenant_id, amount_baisa, reference,
  receipt_image_key, payee_kind, payee_owner_id, status, confirmed_payment_id,
  rejection_reason, reviewed_by, reviewed_at, submitted_at, deleted_at, created_at
) on public.payment_submissions to authenticated;
grant insert (
  org_id, contract_id, rent_charge_id, tenant_id, amount_baisa, reference,
  receipt_image_key, payee_kind, payee_owner_id
) on public.payment_submissions to authenticated;
grant all on public.payment_submissions to service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. CONFIRM / REJECT (the office confirmation queue)
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Confirming APPLIES the transfer through the SAME step-5 path: it calls
-- public.record_payment (0014) with method 'bank_transfer', the submission's amount
-- and charge, in ONE transaction. That means the receipt number, the oldest-first
-- allocation, the overpayment rejection, the received_by/audit triggers and the
-- contract-balance trigger all fire exactly as for a hand-recorded payment. The
-- submission is then stamped confirmed and pointed at the payment it produced.
--
-- Race-safe: the submission is locked FOR UPDATE and re-checked as 'pending' under
-- the lock, so two confirms cannot both apply it — the second finds no pending row
-- and raises. Staff+ (§2, matching record_payment's floor); a self-managing landlord
-- is an org owner and confirms here through the workspace, which is why the landlord
-- portal stays read-only (step 9).
create or replace function public.confirm_payment_submission(p_submission_id uuid)
returns table (payment_id uuid, receipt_number text)
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org        uuid := app.current_org_id();
  v_sub        record;
  v_payment_id uuid;
  v_receipt    text;
begin
  if v_org is null or not app.can_write_product('property', 'staff') then
    raise exception 'not permitted to confirm a transfer for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  select id, contract_id, rent_charge_id, amount_baisa, reference, submitted_at
    into v_sub
    from public.payment_submissions
   where id = p_submission_id
     and org_id = v_org
     and status = 'pending'
     and deleted_at is null
   for update;
  if not found then
    raise exception 'transfer submission % is not available to confirm', p_submission_id
      using errcode = 'check_violation';
  end if;

  -- The money core. Any failure here (a charge since paid, an overpayment) raises
  -- and rolls the whole confirm back, leaving the submission pending for the office
  -- to reject or retry.
  select rp.payment_id, rp.receipt_number
    into v_payment_id, v_receipt
    from public.record_payment(
      v_sub.contract_id,
      v_sub.amount_baisa,
      'bank_transfer',
      v_sub.rent_charge_id,
      v_sub.reference,
      null,
      v_sub.submitted_at,
      null
    ) as rp;

  update public.payment_submissions
     set status = 'confirmed',
         confirmed_payment_id = v_payment_id,
         reviewed_by = auth.uid(),
         reviewed_at = now()
   where id = p_submission_id;

  payment_id := v_payment_id;
  receipt_number := v_receipt;
  return next;
end
$fn$;

revoke all on function public.confirm_payment_submission(uuid) from public;
grant execute on function public.confirm_payment_submission(uuid) to authenticated, service_role;

-- Reject a submission with a reason (§10 in-app; email is step 12). Staff+. Nothing
-- touches the ledger. Takes (uuid, text), so it is probed by hand in
-- payment-submissions.test.ts (named in catalogue-invariants PROBED_BY_HAND).
create or replace function public.reject_payment_submission(
  p_submission_id uuid,
  p_reason        text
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
    raise exception 'not permitted to reject a transfer for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  update public.payment_submissions
     set status = 'rejected',
         rejection_reason = nullif(btrim(p_reason), ''),
         reviewed_by = auth.uid(),
         reviewed_at = now()
   where id = p_submission_id
     and org_id = v_org
     and status = 'pending'
     and deleted_at is null;
  if not found then
    raise exception 'transfer submission % is not available to reject', p_submission_id
      using errcode = 'check_violation';
  end if;
end
$fn$;

revoke all on function public.reject_payment_submission(uuid, text) from public;
grant execute on function public.reject_payment_submission(uuid, text) to authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. THE RECEIPT-IMAGE STORAGE BUCKET
-- ─────────────────────────────────────────────────────────────────────────────
--
-- A PRIVATE bucket for the tenant's uploaded transfer receipts, separate from
-- cheque-images because the writer here is a TENANT (portal identity, no
-- current_org_id) rather than a manager. Object key convention:
--   ${org_id}/${tenant_id}/${uuid}.jpg
-- The first segment is the org, the second the tenant, and the storage RLS scopes
-- writes to an org the tenant holds AND a tenant identity that is theirs, so a
-- tenant cannot write under another org's prefix or another tenant's folder. The
-- office reads its own org's prefix (staff+). JPEG-only, 5 MiB, mirrored on the
-- bucket. Guarded on the storage schema existing so the PGlite test harness (which
-- has no storage schema) treats the whole block as a no-op.
do $do$
begin
  if not exists (
    select 1 from information_schema.schemata where schema_name = 'storage'
  ) then
    raise notice
      '0020: storage schema absent (PGlite test harness); skipping bucket and policies.';
    return;
  end if;

  execute $sql$
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('transfer-receipts', 'transfer-receipts', false, 5242880, array['image/jpeg'])
    on conflict (id) do update
      set public             = excluded.public,
          file_size_limit    = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types
  $sql$;

  -- INSERT — a tenant writes only under an org they hold AND their own tenant folder.
  execute 'drop policy if exists transfer_receipts_tenant_insert on storage.objects';
  execute $sql$
    create policy transfer_receipts_tenant_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'transfer-receipts'
        and (storage.foldername(name))[1] in (select app.portal_org_ids()::text)
        and (storage.foldername(name))[2] in (select app.tenant_ids_for_current_user()::text)
      )
  $sql$;

  -- SELECT (tenant) — a tenant reads back their own receipt to see it uploaded.
  execute 'drop policy if exists transfer_receipts_tenant_select on storage.objects';
  execute $sql$
    create policy transfer_receipts_tenant_select on storage.objects
      for select to authenticated
      using (
        bucket_id = 'transfer-receipts'
        and (storage.foldername(name))[1] in (select app.portal_org_ids()::text)
        and (storage.foldername(name))[2] in (select app.tenant_ids_for_current_user()::text)
      )
  $sql$;

  -- SELECT (office) — staff+ read every receipt under their own org prefix, which
  -- is what backs the signed-URL minting in the confirmation queue.
  execute 'drop policy if exists transfer_receipts_office_select on storage.objects';
  execute $sql$
    create policy transfer_receipts_office_select on storage.objects
      for select to authenticated
      using (
        bucket_id = 'transfer-receipts'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and app.has_product_role('property', 'staff')
      )
  $sql$;
end
$do$;

-- Re-run 0006's whole self-check with the new table, functions and grants in the
-- catalogue: forced RLS and policies on payment_submissions, no table-wide client
-- write grant on it, every new definer has PUBLIC execute revoked and a pinned
-- search_path, and no portal code path reaches the org-wide ladder.
select public.assert_security_invariants();
