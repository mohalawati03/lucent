-- ROLLBACK for 0046_demo_sandboxes.sql
--
-- Run BY HAND, only if 0046 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- What this file does, object by object:
--
-- DELETED FIRST (0046 created them; they cannot outlive the flag):
--   every sandbox organisation (organizations.demo_sandbox = true) and, by
--   cascade, everything it owns. Their auth users are NOT removed here — SQL
--   has no business in auth.users; delete them afterwards from the Supabase
--   dashboard (Authentication → Users, emails ending @demo.lucentsuite.com).
--
-- RESTORED TO THEIR PRE-0046 FORM (bodies verbatim from the live catalogue):
--   public.subdomain_is_available(text)           — 0041's list, no demo/partners
--   public.guard_organization_platform_columns()  — 0043's tuple, no demo_sandbox
--   app.org_is_writable()                         — 0006
--   app.product_is_writable(public.product)       — 0006
--   app.portal_product_is_writable(uuid, product) — as before 0046
--   public.assign_contract_number()               — 0004
--   public.assign_receipt_number()                — 0004
--   public.assign_sale_number()                   — 0044
--   public.sync_contract_balance()                — 0004
--   public.sync_building_unit_counts()            — 0004
--   app.record_audit_row()                        — as before 0046
--   public.org_billing, public.org_product_billing, public.admin_owner_directory
--
-- DROPPED OUTRIGHT: the clone, reaper and helper functions, public.demo_sandboxes,
-- organizations.demo_sandbox.
--
-- ORDER: sandboxes deleted while the 0046 teardown switch still exists; every
-- function and view that reads demo_sandbox is restored to a body that does not
-- BEFORE the column is dropped.

begin;

-- ── the sandboxes themselves ────────────────────────────────────────────────
do $do$
declare
  v_org uuid;
begin
  for v_org in select id from public.organizations where demo_sandbox loop
    perform set_config('lucent.demo_clone', 'on', true);
    delete from public.organizations where id = v_org;
  end loop;
  perform set_config('lucent.demo_clone', 'off', true);
end
$do$;

-- ── subdomain_is_available, 0041 ────────────────────────────────────────────
create or replace function public.subdomain_is_available(p_slug text)
  returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_slug text := lower(btrim(coalesce(p_slug, '')));
begin
  if char_length(v_slug) not between 2 and 63
     or v_slug !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$' then
    return jsonb_build_object('available', false, 'reason', 'format');
  end if;

  -- KEEP IN SYNC with RESERVED_SUBDOMAINS in apps/app/src/lib/supabase/org-lookup.ts.
  if v_slug = any (array[
    'admin', 'api', 'app', 'assets', 'auth', 'cdn', 'mail', 'static', 'status', 'www'
  ]) then
    return jsonb_build_object('available', false, 'reason', 'reserved');
  end if;

  if exists (select 1 from public.organizations o where o.slug = v_slug) then
    return jsonb_build_object('available', false, 'reason', 'taken');
  end if;

  return jsonb_build_object('available', true, 'reason', null);
end
$fn$;

-- ── the platform-columns guard, 0043 ────────────────────────────────────────
create or replace function public.guard_organization_platform_columns() returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if current_user not in ('anon', 'authenticated')
     and coalesce(auth.role(), '') not in ('anon', 'authenticated') then
    return new;
  end if;

  if app.is_platform_admin() then
    return new;
  end if;

  if (new.slug, new.custom_domain,
      new.subscription_status, new.billing_cycle, new.billed_units,
      new.unit_rate_baisa, new.trial_ends_at, new.current_period_start,
      new.current_period_end, new.grace_period_ends_at, new.is_demo)
     is distinct from
     (old.slug, old.custom_domain,
      old.subscription_status, old.billing_cycle, old.billed_units,
      old.unit_rate_baisa, old.trial_ends_at, old.current_period_start,
      old.current_period_end, old.grace_period_ends_at, old.is_demo) then
    raise exception 'subscription and hostname are set by Lucent, not by the organisation'
      using errcode = 'insufficient_privilege';
  end if;

  if (new.currency, new.currency_exponent)
     is distinct from (old.currency, old.currency_exponent)
     and coalesce(current_setting('app.currency_change', true), '') <> 'on' then
    raise exception 'the ledger currency is changed through set_org_currency(), not by a direct update'
      using errcode = 'insufficient_privilege';
  end if;

  if (new.cancel_at_period_end, new.cancellation_requested_at, new.cancellation_reason)
     is distinct from
     (old.cancel_at_period_end, old.cancellation_requested_at, old.cancellation_reason)
     and coalesce(current_setting('app.cancellation_change', true), '') <> 'on' then
    raise exception 'cancellation moves through its own RPCs, not by a direct update'
      using errcode = 'insufficient_privilege';
  end if;

  return new;
end
$fn$;

-- ── the three writability gates, pre-freeze ─────────────────────────────────
create or replace function app.org_is_writable() returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select exists (
    select 1
      from public.users u
      join public.organizations o on o.id = u.org_id
     where u.id = auth.uid()
       and u.is_active
       and o.subscription_status not in ('read_only', 'cancelled')
  )
$fn$;

create or replace function app.product_is_writable(p_product public.product) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select exists (
    select 1
      from public.users u
      join public.organizations o  on o.id = u.org_id
      join public.org_products op  on op.org_id = u.org_id and op.product = p_product
     where u.id = auth.uid()
       and u.is_active
       and o.subscription_status not in ('read_only', 'cancelled')
       and op.status not in ('read_only', 'cancelled')
  )
$fn$;

create or replace function app.portal_product_is_writable(p_org_id uuid, p_product public.product)
  returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select app.caller_holds_org(p_org_id)
     and exists (
       select 1
         from public.organizations o
         join public.org_products op on op.org_id = o.id and op.product = p_product
        where o.id = p_org_id
          and o.subscription_status not in ('read_only', 'cancelled')
          and op.status not in ('read_only', 'cancelled')
     )
$fn$;

-- ── the six trigger functions, without the switch ───────────────────────────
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

create or replace function app.record_audit_row() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_before jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  v_after  jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  v_actor  uuid  := auth.uid();
  v_action text;
begin
  if v_before ? 'token_hash' then
    v_before := jsonb_set(v_before, '{token_hash}', '"[redacted]"'::jsonb);
  end if;
  if v_after ? 'token_hash' then
    v_after := jsonb_set(v_after, '{token_hash}', '"[redacted]"'::jsonb);
  end if;

  if tg_op = 'INSERT' then
    v_action := 'created';
  elsif tg_op = 'DELETE' then
    v_action := 'purged';
  elsif (v_before ->> 'deleted_at') is null and (v_after ->> 'deleted_at') is not null then
    v_action := 'deleted';
  elsif (v_before ->> 'deleted_at') is not null and (v_after ->> 'deleted_at') is null then
    v_action := 'restored';
  else
    v_action := 'updated';
  end if;

  if v_actor is not null
     and not exists (select 1 from auth.users au where au.id = v_actor) then
    v_actor := null;
  end if;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, before_json, after_json,
     ip_address, user_agent)
  values (
    coalesce(v_after ->> 'org_id', v_before ->> 'org_id')::uuid,
    v_actor,
    tg_table_name || '.' || v_action,
    tg_table_name,
    coalesce(v_after ->> 'id', v_before ->> 'id')::uuid,
    v_before,
    v_after,
    app.request_ip(),
    app.request_user_agent()
  );

  return null;
end
$fn$;

-- ── the three admin views, pre-0046 ─────────────────────────────────────────
create or replace view public.org_billing
  with (security_barrier = true, security_invoker = false) as
  select o.id, o.slug, o.custom_domain, o.subscription_status, o.billing_cycle,
         o.billed_units, o.unit_rate_baisa, o.trial_ends_at, o.current_period_start,
         o.current_period_end, o.grace_period_ends_at, o.cancel_at_period_end,
         o.cancellation_requested_at, o.cancellation_reason
    from public.organizations o
   where o.id = app.current_org_id() and app.has_org_role('owner'::public.product_role)
      or app.is_platform_admin();

create or replace view public.org_product_billing
  with (security_barrier = true, security_invoker = false) as
  select p.id, p.org_id, p.product, p.status, p.billed_quantity, p.unit_rate_baisa,
         p.billing_cycle, p.activated_at, p.current_period_start, p.current_period_end,
         p.cancelled_at
    from public.org_products p
   where p.org_id = app.current_org_id() and app.has_org_role('owner'::public.product_role)
      or app.is_platform_admin();

create or replace view public.admin_owner_directory
  with (security_barrier = true, security_invoker = false) as
  select d.org_id, d.kind, d.name, d.name_ar, d.email, d.phone
    from (
      select u.org_id, 'member'::text as kind, u.name, u.name_ar, u.email, u.phone
        from public.users u
        join public.user_product_roles r
          on r.user_id = u.id and r.org_id = u.org_id and r.role = 'owner'::public.product_role
       where u.is_active
      union all
      select i.org_id, 'invited'::text as kind, null::text, null::text, i.email, i.phone
        from public.invitations i
       where i.role::text = 'owner'
         and i.accepted_at is null
         and i.revoked_at is null
         and i.expires_at > now()
    ) d
   where app.is_platform_admin();

-- ── what 0046 created ───────────────────────────────────────────────────────
drop function if exists public.demo_touch_sandbox(uuid, text);
drop function if exists public.demo_delete_sandbox(uuid);
drop function if exists public.demo_expired_sandboxes(integer);
drop function if exists public.demo_clone_organization(uuid, uuid, text, jsonb, jsonb, timestamptz, text, text);
drop function if exists app.demo_map_ids(text, uuid);
drop function if exists app.demo_clone_rows(text, text, uuid, jsonb, text);
drop function if exists app.demo_remap_text(text);
drop function if exists app.demo_cloning();
drop table if exists public.demo_sandboxes;
alter table public.organizations drop column if exists demo_sandbox;

select public.assert_security_invariants();

commit;
