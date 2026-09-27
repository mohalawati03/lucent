-- 0046_demo_sandboxes.sql
--
-- THE PRIVATE DEMO: every visitor gets their own throwaway copy of the demo
-- office, and the demo office itself can no longer be changed by anyone.
--
-- ── what the founder asked for ──────────────────────────────────────────────
--
-- The marketing site opens the Al Manara demo. Instead of a sign-in form, the
-- visitor picks WHO they want to be — office owner, manager, staff, landlord,
-- tenant — and walks straight in. They may edit anything: add a tenant, record
-- a payment, repaint the brand. But nothing they do may ever reach the real
-- demo, no visitor may ever see another visitor's changes, and closing the tab
-- makes it all disappear.
--
-- Edits that show up across pages (a new lease appearing in the rent roll, a
-- payment moving the dashboard) have to be computed by the database, so the
-- only honest way to meet all three at once is a PRIVATE COPY per visitor:
--
--   • public.demo_clone_organization() copies the demo office — every building,
--     unit, lease, cheque, payment and trail row — into a brand-new sandbox
--     organisation with fresh ids, in one transaction, in well under a second
--     (the template is ~6,000 rows).
--   • The sandbox is an ordinary organisation, so RLS isolates it from every
--     other visitor exactly as it isolates one paying office from another.
--   • It lives only as long as the visitor's tab: the app ends it when the tab
--     closes (a sendBeacon marks it closing) and the reaper deletes it — with
--     its auth users and its uploads — minutes later. A hard expiry caps every
--     sandbox at a few hours whatever the browser does.
--
-- ── what this migration adds ────────────────────────────────────────────────
--
--   1. `demo` and `partners` join the reserved subdomains (the demo door and the
--      referral programme's own host), restated in subdomain_is_available().
--   2. organizations.demo_sandbox — the flag that marks a private copy. Lucent's
--      column, joined to the platform-columns guard like is_demo in 0043.
--   3. THE TEMPLATE FREEZE. app.org_is_writable(), app.product_is_writable() and
--      app.portal_product_is_writable() — the three gates every client write
--      policy consults — now refuse a demo TEMPLATE (is_demo and not a sandbox).
--      Before this, anyone holding a demo login could redecorate the office every
--      visitor starts from. Seeds and crons write under service_role and are
--      untouched; the office's sandboxes are fully writable.
--   4. public.demo_sandboxes — the registry: which sandbox, cloned from which
--      template, which auth users it minted, when it dies.
--   5. The clone itself, and the narrow switch that lets it copy numbered rows
--      verbatim: app.demo_cloning() is true only inside the clone's (or the
--      teardown's) own transaction under service_role, and exactly six trigger
--      functions honour it (the three number-assigners, the audit writer and
--      the two derived-counter syncs). Without it every contract, receipt and
--      sale would be RENUMBERED in the copy, every copied row would write an
--      audit entry stamped "just now", each rent charge would recompute its
--      contract — and deleting a sandbox would fail outright, because the
--      cascade's audit entries would name the organisation being deleted.
--   6. The reaper's three service-role doors: list expired, delete one, touch.
--   7. Lucent's own admin lists never see a sandbox: org_billing,
--      org_product_billing and admin_owner_directory drop them from the
--      platform-admin arm (the office's own arm — its subscription page — is
--      untouched).
--
-- Idempotent throughout: add-column-if-not-exists, create-if-not-exists,
-- create-or-replace everywhere a function or view is restated (bodies are the
-- live ones verbatim plus the one change each section names), drop-policy-if-
-- exists before every create policy, revoke-before-grant. Ends, like every
-- migration since 0006, with select public.assert_security_invariants().

-- ═══════════════════════════════════════════════════════════════════════════
--  1. Two more reserved subdomains: the demo door and the partners portal
-- ═══════════════════════════════════════════════════════════════════════════
--
-- 0041's body verbatim with `demo` and `partners` added to the list. KEEP IN
-- SYNC with RESERVED_SUBDOMAINS in apps/app/src/lib/supabase/org-lookup.ts and
-- apps/web/src/lib/checkout/schema.ts — an office that claimed `demo` would own
-- the address the marketing site sends every visitor to.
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
    'admin', 'api', 'app', 'assets', 'auth', 'cdn', 'demo', 'mail', 'partners',
    'static', 'status', 'www'
  ]) then
    return jsonb_build_object('available', false, 'reason', 'reserved');
  end if;

  if exists (select 1 from public.organizations o where o.slug = v_slug) then
    return jsonb_build_object('available', false, 'reason', 'taken');
  end if;

  return jsonb_build_object('available', true, 'reason', null);
end
$fn$;

revoke all on function public.subdomain_is_available(text) from public;
grant execute on function public.subdomain_is_available(text) to anon, authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  2. organizations.demo_sandbox — Lucent's flag, guarded like is_demo
-- ═══════════════════════════════════════════════════════════════════════════
--
-- A sandbox is ALSO is_demo (the clone copies the template's flag), so every
-- 0043 exclusion — the admin figures, the growth series, the revenue summary —
-- already leaves it out. demo_sandbox is the finer question those never needed
-- to ask: is this THE demo office, or a visitor's copy of it? The freeze in §3
-- turns on the difference.
alter table public.organizations
  add column if not exists demo_sandbox boolean not null default false;

comment on column public.organizations.demo_sandbox is
  'A visitor''s private, throwaway copy of a demo office (0046). Writable, isolated, reaped when the visitor leaves.';

-- The guard, restated in full per the 0033/0041/0043 precedent with ONE change:
-- demo_sandbox joins the unconditional Lucent-only tuple beside is_demo. A
-- sandbox owner who could clear the flag would turn their copy into a customer
-- the reaper no longer recognises.
create or replace function public.guard_organization_platform_columns() returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  -- Lucent's own admin surface writes billing under service_role, and the
  -- migration owner writes it during a data fix. Neither is a PostgREST client
  -- role. Both signals are read and either one is enough to stay guarded: this
  -- trigger is not security definer, so current_user is the real invoking role,
  -- and auth.role() still reports the client if a definer function ever calls
  -- in. Bailing out needs both to say "not a client".
  if current_user not in ('anon', 'authenticated')
     and coalesce(auth.role(), '') not in ('anon', 'authenticated') then
    return new;
  end if;

  if app.is_platform_admin() then
    return new;
  end if;

  -- The hostname and the whole subscription/billing block are Lucent's, always.
  -- A client that could write slug or custom_domain could point a browser's
  -- hostname resolution at itself; the rest is Lucent's revenue. is_demo joined
  -- in 0043 and demo_sandbox in 0046: whether a workspace counts as a client,
  -- and whether it is a visitor's throwaway copy, are Lucent's calls.
  if (new.slug, new.custom_domain,
      new.subscription_status, new.billing_cycle, new.billed_units,
      new.unit_rate_baisa, new.trial_ends_at, new.current_period_start,
      new.current_period_end, new.grace_period_ends_at, new.is_demo,
      new.demo_sandbox)
     is distinct from
     (old.slug, old.custom_domain,
      old.subscription_status, old.billing_cycle, old.billed_units,
      old.unit_rate_baisa, old.trial_ends_at, old.current_period_start,
      old.current_period_end, old.grace_period_ends_at, old.is_demo,
      old.demo_sandbox) then
    raise exception 'subscription and hostname are set by Lucent, not by the organisation'
      using errcode = 'insufficient_privilege';
  end if;

  -- The currency pair moves only through public.set_org_currency(), which sets
  -- this transaction-local flag after proving the caller is the org owner, the
  -- workspace is writable, and the ledger is empty. A direct client UPDATE —
  -- which would also have to get past the column grant, where currency is still
  -- absent — never has the flag set and is refused here.
  if (new.currency, new.currency_exponent)
     is distinct from (old.currency, old.currency_exponent)
     and coalesce(current_setting('app.currency_change', true), '') <> 'on' then
    raise exception 'the ledger currency is changed through set_org_currency(), not by a direct update'
      using errcode = 'insufficient_privilege';
  end if;

  -- The cancellation trio moves only through request_subscription_cancellation()
  -- and resume_subscription(), which set this flag after proving the caller is
  -- the org owner — the same one-narrow-door shape as the currency exemption
  -- above, and no wider.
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

revoke all on function public.guard_organization_platform_columns() from public, anon, authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
--  3. The template freeze
-- ═══════════════════════════════════════════════════════════════════════════
--
-- The demo office is now a TEMPLATE: every visitor starts from it, so a change
-- to it is a change to every future visit. Nobody writes it from a browser any
-- more — not a visitor (they are always in a sandbox), and not a leaked demo
-- password either. Each of the three writability gates gains one clause, the
-- same one: the org is not a demo template. A sandbox (is_demo AND
-- demo_sandbox) stays writable; every real office (is_demo false) is untouched.
-- The seed scripts and the crons write under service_role, which no policy
-- consults, so the template can still be refreshed Lucent-side.
--
-- Bodies are the live ones verbatim plus that clause. portal_product_is_writable
-- is a portal ROOT in the ladder walk of assert_security_invariants(); the
-- clause is inlined rather than put in a helper, and consults no org-wide
-- ladder, so the walk stays clean.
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
       and not (o.is_demo and not o.demo_sandbox)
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
       and not (o.is_demo and not o.demo_sandbox)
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
          and not (o.is_demo and not o.demo_sandbox)
     )
$fn$;

revoke all on function app.org_is_writable() from public, anon;
grant execute on function app.org_is_writable() to authenticated, service_role;
revoke all on function app.product_is_writable(public.product) from public, anon;
grant execute on function app.product_is_writable(public.product) to authenticated, service_role;
revoke all on function app.portal_product_is_writable(uuid, public.product) from public, anon;
grant execute on function app.portal_product_is_writable(uuid, public.product) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  4. public.demo_sandboxes — the registry
-- ═══════════════════════════════════════════════════════════════════════════
--
-- One row per live sandbox. The column is sandbox_org_id, deliberately NOT
-- org_id: a table with an org_id is a customer table in this schema's census
-- (every office reads its own rows of it), and this is Lucent's bookkeeping
-- about a visitor, not the office's data.
--
--   auth_user_ids      every auth user the clone was handed — the reaper
--                      deletes them before it deletes the organisation.
--   personas           role → auth user id, so a visitor who signs out and
--                      picks another role re-enters the SAME copy.
--   entry_secret_hash  sha256 of a secret only the visitor's tab holds. Knowing
--                      a sandbox's id is not enough to walk into it.
--   closing_at         set by the tab's farewell beacon; cleared by any sign of
--                      life. The reaper takes a sandbox whose farewell is ten
--                      minutes old, so a reload never loses anything.
create table if not exists public.demo_sandboxes (
  sandbox_org_id    uuid primary key references public.organizations(id) on delete cascade,
  template_org_id   uuid not null references public.organizations(id) on delete cascade,
  auth_user_ids     uuid[] not null default '{}',
  personas          jsonb not null default '{}'::jsonb,
  entry_secret_hash text not null,
  ip_hash           text,
  created_at        timestamptz not null default now(),
  expires_at        timestamptz not null,
  last_seen_at      timestamptz not null default now(),
  closing_at        timestamptz
);

create index if not exists demo_sandboxes_expiry_idx on public.demo_sandboxes (expires_at);
create index if not exists demo_sandboxes_ip_idx on public.demo_sandboxes (ip_hash, created_at);

revoke all on public.demo_sandboxes from anon, authenticated;
alter table public.demo_sandboxes enable row level security;
alter table public.demo_sandboxes force row level security;
grant all on public.demo_sandboxes to service_role;

-- Lucent may look; nobody else. The secret hash, the personas and the
-- visitor's hashed address stay off the grant entirely.
drop policy if exists demo_sandboxes_admin_select on public.demo_sandboxes;
create policy demo_sandboxes_admin_select on public.demo_sandboxes
  for select to authenticated
  using (app.is_platform_admin());

grant select (sandbox_org_id, template_org_id, created_at, expires_at, last_seen_at, closing_at)
  on public.demo_sandboxes to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
--  5. The clone
-- ═══════════════════════════════════════════════════════════════════════════

-- The one switch. True only while demo_clone_organization() or
-- demo_delete_sandbox() is running, and only for a non-client role: the flag
-- is transaction-local and set by those two functions themselves, and even a
-- client that found a way to set it would still be refused by the auth.role()
-- arm. Honoured by exactly the six functions below.
create or replace function app.demo_cloning() returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select coalesce(current_setting('lucent.demo_clone', true), '') = 'on'
     and coalesce(auth.role(), '') not in ('anon', 'authenticated')
$fn$;

revoke all on function app.demo_cloning() from public, anon, authenticated;
grant execute on function app.demo_cloning() to service_role;

-- The three number-assigners (0004, 0004, 0044): a copied contract keeps the
-- number the template gave it. Everywhere else, unchanged.
create or replace function public.assign_contract_number() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
  if app.demo_cloning() then
    return new;
  end if;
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
  if app.demo_cloning() then
    return new;
  end if;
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
  if app.demo_cloning() then
    return new;
  end if;
  new.sale_number := public.next_sale_number(new.org_id);
  return new;
end
$fn$;

revoke all on function public.assign_contract_number() from public, anon, authenticated;
revoke all on function public.assign_receipt_number() from public, anon, authenticated;
revoke all on function public.assign_sale_number() from public, anon, authenticated;

-- The two derived-counter syncs (0004): the clone copies the template's counts
-- and balances as they stand, so recomputing them row by row would only redo
-- arithmetic the template already did — ~950 contract updates for nothing.
create or replace function public.sync_contract_balance() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_ids uuid[];
  v_id  uuid;
begin
  if app.demo_cloning() then
    return null;
  end if;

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
  if app.demo_cloning() then
    return null;
  end if;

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

revoke all on function public.sync_contract_balance() from public, anon, authenticated;
revoke all on function public.sync_building_unit_counts() from public, anon, authenticated;

-- The audit writer: the copy carries the template's own trail (cloned below,
-- re-pointed at the copy's ids). Writing a fresh "created" entry for each of the
-- ~6,000 copied rows would bury that history under a wall of entries stamped
-- the moment the visitor arrived. Body otherwise verbatim.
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
  if app.demo_cloning() then
    return null;
  end if;

  -- An audit row is a verbatim copy of the row it witnessed, which is what makes
  -- it evidence — and it is why token_hash cannot travel in one. The hash IS the
  -- invitation: 0006 withholds the column from every client SELECT grant for
  -- exactly that reason, and copying it into audit_log would hand it straight
  -- back to every org manager who can read the invitations trail. Redacted, not
  -- omitted: the key stays, so the log says a token existed and does not say
  -- what it was.
  if v_before ? 'token_hash' then
    v_before := jsonb_set(v_before, '{token_hash}', '"[redacted]"'::jsonb);
  end if;
  if v_after ? 'token_hash' then
    v_after := jsonb_set(v_after, '{token_hash}', '"[redacted]"'::jsonb);
  end if;

  if tg_op = 'INSERT' then
    v_action := 'created';
  elsif tg_op = 'DELETE' then
    -- The money and identity tables carry no delete policy, so on those this is
    -- reachable only under service_role and the 90-day purge in §11 is the one
    -- thing that runs it. user_product_roles is the exception and deliberately
    -- so: user_product_roles_manager_delete exists because revoking a colleague's
    -- role is ordinary office work, and a revocation is exactly as worth
    -- witnessing as the grant it undoes.
    v_action := 'purged';
  elsif (v_before ->> 'deleted_at') is null and (v_after ->> 'deleted_at') is not null then
    v_action := 'deleted';
  elsif (v_before ->> 'deleted_at') is not null and (v_after ->> 'deleted_at') is null then
    v_action := 'restored';
  else
    v_action := 'updated';
  end if;

  -- audit_log.user_id is a foreign key into auth.users, and a background job or
  -- a webhook carries a token whose subject is not a person. A missing actor is
  -- recorded as no actor rather than failing the write it is meant to witness.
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

revoke all on function app.record_audit_row() from public, anon, authenticated;

-- Re-point every id inside a piece of text at the copy: the uuids a dedupe key
-- or a dashboard series names are replaced by their sandbox twins, and a uuid
-- the map does not know is left alone. Reads the clone's transaction-local
-- map, so it means nothing outside a clone.
create or replace function app.demo_remap_text(p_text text) returns text
language plpgsql
volatile
set search_path = public, pg_temp
as $fn$
declare
  v_out text := p_text;
  v_hit record;
  v_new uuid;
begin
  if p_text is null then
    return null;
  end if;
  for v_hit in
    select distinct m[1] as id
      from regexp_matches(p_text, '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})', 'g') as m
  loop
    v_new := null;
    select d.new into v_new from pg_temp.demo_map d where d.old = v_hit.id::uuid;
    if v_new is not null then
      v_out := replace(v_out, v_hit.id, v_new::text);
    end if;
  end loop;
  return v_out;
end
$fn$;

revoke all on function app.demo_remap_text(text) from public, anon, authenticated;

-- Copy one table's template rows into the sandbox. The column list is read off
-- the catalogue, so a column a later migration adds is copied without anyone
-- remembering to list it: every uuid column is re-pointed through the map
-- (org_id to the sandbox, each id to its twin, each reference to the twin of
-- what it referenced), generated columns are left to regenerate, and the
-- caller may override a column with an SQL expression over the source row `s`.
--
-- Takes SQL fragments, so it is callable by nobody but its owner: no client,
-- no service_role. demo_clone_organization() below is its only caller, and it
-- passes only literals of its own.
create or replace function app.demo_clone_rows(
  p_table     text,
  p_key       text,
  p_template  uuid,
  p_overrides jsonb default '{}'::jsonb,
  p_where     text default null
) returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_cols  text := '';
  v_exprs text := '';
  v_joins text := '';
  v_n     integer := 0;
  v_count integer;
  v_att   record;
begin
  for v_att in
    select a.attname, format_type(a.atttypid, a.atttypmod) as typ
      from pg_attribute a
     where a.attrelid = format('public.%I', p_table)::regclass
       and a.attnum > 0
       and not a.attisdropped
       and a.attgenerated = ''
     order by a.attnum
  loop
    v_cols := v_cols || case when v_cols = '' then '' else ', ' end || quote_ident(v_att.attname);
    if p_overrides ? v_att.attname then
      v_exprs := v_exprs || case when v_exprs = '' then '' else ', ' end
                 || (p_overrides ->> v_att.attname);
    elsif v_att.typ = 'uuid' then
      v_n := v_n + 1;
      v_joins := v_joins || format(' left join pg_temp.demo_map m%s on m%s.old = s.%I', v_n, v_n, v_att.attname);
      v_exprs := v_exprs || case when v_exprs = '' then '' else ', ' end
                 || format('coalesce(m%s.new, s.%I)', v_n, v_att.attname);
    else
      v_exprs := v_exprs || case when v_exprs = '' then '' else ', ' end
                 || format('s.%I', v_att.attname);
    end if;
  end loop;

  execute format(
    'insert into public.%I (%s) select %s from public.%I s%s where s.%I = $1%s',
    p_table, v_cols, v_exprs, p_table, v_joins, p_key,
    case when p_where is null then '' else ' and (' || p_where || ')' end
  ) using p_template;

  get diagnostics v_count = row_count;
  return v_count;
end
$fn$;

revoke all on function app.demo_clone_rows(text, text, uuid, jsonb, text)
  from public, anon, authenticated, service_role;

-- Give every row the clone will copy a fresh id, before any row is copied, so
-- a reference can be re-pointed whatever order the tables go in.
create or replace function app.demo_map_ids(p_table text, p_template uuid)
  returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
begin
  execute format(
    'insert into pg_temp.demo_map (old, new)
       select s.id, gen_random_uuid() from public.%I s
        where s.org_id = $1
       on conflict (old) do nothing',
    p_table
  ) using p_template;
end
$fn$;

revoke all on function app.demo_map_ids(text, uuid)
  from public, anon, authenticated, service_role;

-- THE CLONE. Service role only — the app calls it after minting the sandbox's
-- auth users, and hands it the template-user → new-user map (p_users) plus the
-- role → new-user personas the picker signs visitors in as.
--
-- What is copied: the office and everything it owns. What is NOT, and why:
--   payment_gateway_connections  the office's merchant keys — never copied
--   payment_webhook_events       raw provider callbacks, meaningless in a copy
--   nps_responses                a real person's answer to Lucent
--   impersonation_sessions       Lucent's support sessions
-- Users not in p_users are not copied (the retired read-only demo persona);
-- their rows elsewhere keep pointing at the template's user, which is harmless.
-- Portal links to users not in p_users are cleared, so a template login can
-- never resolve into somebody's sandbox.
create or replace function public.demo_clone_organization(
  p_template          uuid,
  p_org               uuid,
  p_slug              text,
  p_users             jsonb,
  p_personas          jsonb,
  p_expires_at        timestamptz,
  p_entry_secret_hash text,
  p_ip_hash           text default null
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_tpl    public.organizations;
  v_rows   integer := 0;
  v_suffix text := upper(substr(replace(p_org::text, '-', ''), 1, 6));
  v_mapped text := 'exists (select 1 from pg_temp.demo_map mm where mm.old = s.%I)';
  v_token  text := 'encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, ''utf8'')), ''hex'')';
  v_portal text := '(select mm.new from pg_temp.demo_map mm where mm.old = s.portal_user_id)';
  v_table  text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'the demo clone is started by Lucent''s server, not by a client'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_tpl from public.organizations where id = p_template;
  if v_tpl.id is null or not v_tpl.is_demo or v_tpl.demo_sandbox then
    raise exception 'organisation % is not a demo template', p_template
      using errcode = 'check_violation';
  end if;
  if p_org is null or exists (select 1 from public.organizations where id = p_org) then
    raise exception 'the sandbox needs a fresh organisation id' using errcode = 'check_violation';
  end if;
  if coalesce(p_slug, '') !~ '^demo-[a-f0-9]{8,32}$' then
    raise exception 'a sandbox slug reads demo-<hex>' using errcode = 'check_violation';
  end if;
  if p_expires_at is null or p_expires_at <= now() or p_expires_at > now() + interval '1 day' then
    raise exception 'a sandbox lives between now and one day from now' using errcode = 'check_violation';
  end if;
  if coalesce(p_entry_secret_hash, '') !~ '^[a-f0-9]{64}$' then
    raise exception 'the entry secret arrives hashed (sha256 hex)' using errcode = 'check_violation';
  end if;
  if jsonb_typeof(p_users) is distinct from 'object' or p_users = '{}'::jsonb then
    raise exception 'the sandbox needs its users' using errcode = 'check_violation';
  end if;

  perform set_config('lucent.demo_clone', 'on', true);

  create temp table if not exists demo_map (old uuid primary key, new uuid not null) on commit drop;
  delete from pg_temp.demo_map;

  insert into pg_temp.demo_map (old, new) values (p_template, p_org);
  -- Only the users the app minted an auth user for. A users row IS an auth
  -- user (users.id references auth.users), so an unmapped one cannot be copied.
  insert into pg_temp.demo_map (old, new)
    select key::uuid, value::uuid from jsonb_each_text(p_users);

  foreach v_table in array array[
    'org_products', 'user_product_roles', 'owners', 'tenants', 'buildings',
    'building_owners', 'units', 'contracts', 'cheques', 'rent_charges',
    'payments', 'payment_allocations', 'payment_submissions', 'expenses',
    'utility_bills', 'maintenance_requests', 'unit_sale_listings',
    'unit_sale_offers', 'unit_sale_installments', 'documents', 'notifications',
    'invitations', 'share_links', 'saved_views', 'unit_count_snapshots',
    'subscription_invoices', 'subscription_invoice_lines', 'audit_log'
  ] loop
    perform app.demo_map_ids(v_table, p_template);
  end loop;

  -- The office itself: a fresh address, no custom domain, marked a sandbox.
  v_rows := v_rows + app.demo_clone_rows('organizations', 'id', p_template, jsonb_build_object(
    'slug', quote_literal(p_slug),
    'custom_domain', 'null',
    'is_demo', 'true',
    'demo_sandbox', 'true'
  ));
  v_rows := v_rows + app.demo_clone_rows('org_settings', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('org_products', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('users', 'org_id', p_template, '{}'::jsonb,
    format(v_mapped, 'id'));
  v_rows := v_rows + app.demo_clone_rows('user_product_roles', 'org_id', p_template, '{}'::jsonb,
    format(v_mapped, 'user_id'));
  v_rows := v_rows + app.demo_clone_rows('owners', 'org_id', p_template,
    jsonb_build_object('portal_user_id', v_portal));
  v_rows := v_rows + app.demo_clone_rows('tenants', 'org_id', p_template,
    jsonb_build_object('portal_user_id', v_portal));
  v_rows := v_rows + app.demo_clone_rows('buildings', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('building_owners', 'org_id', p_template);
  -- Three references point forward (or at their own table), so they land in a
  -- second pass once every row they could name exists.
  v_rows := v_rows + app.demo_clone_rows('units', 'org_id', p_template,
    jsonb_build_object('sale_listing_id', 'null'));
  v_rows := v_rows + app.demo_clone_rows('contracts', 'org_id', p_template,
    jsonb_build_object('renewed_from_contract_id', 'null'));
  v_rows := v_rows + app.demo_clone_rows('cheques', 'org_id', p_template,
    jsonb_build_object('replaced_by_cheque_id', 'null'));
  v_rows := v_rows + app.demo_clone_rows('rent_charges', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('payments', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('payment_allocations', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('payment_submissions', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('expenses', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('utility_bills', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('maintenance_requests', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('unit_sale_listings', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('unit_sale_offers', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('unit_sale_installments', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('documents', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('notifications', 'org_id', p_template,
    jsonb_build_object('dedupe_key', 'app.demo_remap_text(s.dedupe_key)'),
    format(v_mapped, 'user_id'));
  -- Tokens are never copied: each gets a fresh random hash, so no link minted
  -- for the template (or for another sandbox) opens anything in this one.
  v_rows := v_rows + app.demo_clone_rows('invitations', 'org_id', p_template,
    jsonb_build_object('token_hash', v_token));
  v_rows := v_rows + app.demo_clone_rows('share_links', 'org_id', p_template,
    jsonb_build_object('token_hash', v_token));
  v_rows := v_rows + app.demo_clone_rows('saved_views', 'org_id', p_template, '{}'::jsonb,
    format(v_mapped, 'user_id'));
  v_rows := v_rows + app.demo_clone_rows('unit_count_snapshots', 'org_id', p_template);
  -- Invoice numbers are unique across ALL of Lucent, so the copy's carry a
  -- suffix naming the sandbox.
  v_rows := v_rows + app.demo_clone_rows('subscription_invoices', 'org_id', p_template,
    jsonb_build_object('invoice_number', format('s.invoice_number || %L', '-D' || v_suffix)));
  v_rows := v_rows + app.demo_clone_rows('subscription_invoice_lines', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('dashboard_org_metrics', 'org_id', p_template, jsonb_build_object(
    'collections_series', 'app.demo_remap_text(s.collections_series::text)::jsonb',
    'occupancy_series', 'app.demo_remap_text(s.occupancy_series::text)::jsonb',
    'income_by_building', 'app.demo_remap_text(s.income_by_building::text)::jsonb',
    'due_week_series', 'app.demo_remap_text(s.due_week_series::text)::jsonb'
  ));
  v_rows := v_rows + app.demo_clone_rows('dashboard_metric_daily', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('audit_log', 'org_id', p_template);

  -- The second pass: the forward and self references, re-pointed at the twins.
  update public.units d
     set sale_listing_id = ml.new
    from public.units s
    join pg_temp.demo_map mi on mi.old = s.id
    join pg_temp.demo_map ml on ml.old = s.sale_listing_id
   where s.org_id = p_template
     and d.id = mi.new;

  update public.contracts d
     set renewed_from_contract_id = mr.new
    from public.contracts s
    join pg_temp.demo_map mi on mi.old = s.id
    join pg_temp.demo_map mr on mr.old = s.renewed_from_contract_id
   where s.org_id = p_template
     and d.id = mi.new;

  update public.cheques d
     set replaced_by_cheque_id = mr.new
    from public.cheques s
    join pg_temp.demo_map mi on mi.old = s.id
    join pg_temp.demo_map mr on mr.old = s.replaced_by_cheque_id
   where s.org_id = p_template
     and d.id = mi.new;

  insert into public.demo_sandboxes
    (sandbox_org_id, template_org_id, auth_user_ids, personas, entry_secret_hash,
     ip_hash, expires_at)
  values (
    p_org,
    p_template,
    (select coalesce(array_agg(value::uuid), '{}') from jsonb_each_text(p_users)),
    coalesce(p_personas, '{}'::jsonb),
    p_entry_secret_hash,
    nullif(btrim(coalesce(p_ip_hash, '')), ''),
    p_expires_at
  );

  perform set_config('lucent.demo_clone', 'off', true);

  return jsonb_build_object('org_id', p_org, 'rows', v_rows);
end
$fn$;

revoke all on function public.demo_clone_organization(uuid, uuid, text, jsonb, jsonb, timestamptz, text, text)
  from public, anon, authenticated;
grant execute on function public.demo_clone_organization(uuid, uuid, text, jsonb, jsonb, timestamptz, text, text)
  to service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  6. The reaper's doors — service role only
-- ═══════════════════════════════════════════════════════════════════════════

-- Sandboxes that are finished: past their hard expiry, or whose tab said
-- goodbye more than ten minutes ago with no sign of life since. Listing does
-- not delete — the app removes the auth users and uploads first, then calls
-- demo_delete_sandbox(), so a failure half-way leaves the registry row for
-- the next sweep to finish rather than an orphan nobody can find.
create or replace function public.demo_expired_sandboxes(p_limit integer default 25)
  returns table (sandbox_org_id uuid, auth_user_ids uuid[])
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select d.sandbox_org_id, d.auth_user_ids
    from public.demo_sandboxes d
   where d.expires_at <= now()
      or (d.closing_at is not null and d.closing_at <= now() - interval '10 minutes')
   order by d.expires_at
   limit greatest(1, least(coalesce(p_limit, 25), 200))
$fn$;

revoke all on function public.demo_expired_sandboxes(integer) from public, anon, authenticated;
grant execute on function public.demo_expired_sandboxes(integer) to service_role;

-- Delete ONE sandbox — and nothing that is not one. The organisation row
-- cascades to every table it owns, the registry row with it. The teardown runs
-- under the same switch as the clone: without it the audit writer would try to
-- witness each cascaded row into an audit_log whose organisation is the one
-- being deleted, and the whole delete would fail on that foreign key. A
-- sandbox's trail dies with the sandbox — that is the point of one.
create or replace function public.demo_delete_sandbox(p_org uuid) returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_found boolean;
begin
  select true into v_found
    from public.organizations o
   where o.id = p_org
     and o.demo_sandbox
     and o.is_demo;
  if not coalesce(v_found, false) then
    -- A registry row whose organisation is already gone is tidied too.
    delete from public.demo_sandboxes where sandbox_org_id = p_org;
    return false;
  end if;

  perform set_config('lucent.demo_clone', 'on', true);
  delete from public.organizations where id = p_org and demo_sandbox and is_demo;
  perform set_config('lucent.demo_clone', 'off', true);
  return true;
end
$fn$;

revoke all on function public.demo_delete_sandbox(uuid) from public, anon, authenticated;
grant execute on function public.demo_delete_sandbox(uuid) to service_role;

-- The tab's heartbeat: 'alive' clears a farewell and stamps last_seen_at;
-- 'closing' records the farewell the reaper waits ten minutes on.
create or replace function public.demo_touch_sandbox(p_org uuid, p_state text) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
begin
  if p_state = 'alive' then
    update public.demo_sandboxes
       set closing_at = null, last_seen_at = now()
     where sandbox_org_id = p_org;
  elsif p_state = 'closing' then
    update public.demo_sandboxes
       set closing_at = now()
     where sandbox_org_id = p_org;
  else
    raise exception 'a sandbox is either alive or closing' using errcode = 'check_violation';
  end if;
end
$fn$;

revoke all on function public.demo_touch_sandbox(uuid, text) from public, anon, authenticated;
grant execute on function public.demo_touch_sandbox(uuid, text) to service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  7. Lucent's admin lists never see a sandbox
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Each view keeps its columns, options and grants; only the platform-admin arm
-- learns to skip sandboxes. The office's own arm is untouched: a visitor who
-- opens Settings → Subscription inside their copy still reads their copy's
-- plan, exactly as a paying owner reads theirs.
create or replace view public.org_billing
  with (security_barrier = true, security_invoker = false) as
  select o.id,
         o.slug,
         o.custom_domain,
         o.subscription_status,
         o.billing_cycle,
         o.billed_units,
         o.unit_rate_baisa,
         o.trial_ends_at,
         o.current_period_start,
         o.current_period_end,
         o.grace_period_ends_at,
         o.cancel_at_period_end,
         o.cancellation_requested_at,
         o.cancellation_reason
    from public.organizations o
   where (o.id = app.current_org_id() and app.has_org_role('owner'::public.product_role))
      or (app.is_platform_admin() and not o.demo_sandbox);

create or replace view public.org_product_billing
  with (security_barrier = true, security_invoker = false) as
  select p.id,
         p.org_id,
         p.product,
         p.status,
         p.billed_quantity,
         p.unit_rate_baisa,
         p.billing_cycle,
         p.activated_at,
         p.current_period_start,
         p.current_period_end,
         p.cancelled_at
    from public.org_products p
   where (p.org_id = app.current_org_id() and app.has_org_role('owner'::public.product_role))
      or (app.is_platform_admin()
          and not exists (
            select 1 from public.organizations o where o.id = p.org_id and o.demo_sandbox
          ));

create or replace view public.admin_owner_directory
  with (security_barrier = true, security_invoker = false) as
  select d.org_id,
         d.kind,
         d.name,
         d.name_ar,
         d.email,
         d.phone
    from (
      select u.org_id,
             'member'::text as kind,
             u.name,
             u.name_ar,
             u.email,
             u.phone
        from public.users u
        join public.user_product_roles r
          on r.user_id = u.id and r.org_id = u.org_id and r.role = 'owner'::public.product_role
       where u.is_active
      union all
      select i.org_id,
             'invited'::text as kind,
             null::text as name,
             null::text as name_ar,
             i.email,
             i.phone
        from public.invitations i
       where i.role::text = 'owner'
         and i.accepted_at is null
         and i.revoked_at is null
         and i.expires_at > now()
    ) d
   where app.is_platform_admin()
     and not exists (
       select 1 from public.organizations o where o.id = d.org_id and o.demo_sandbox
     );

-- ── self-check ──────────────────────────────────────────────────────────────
-- Forced RLS on every table, a policy on each, PUBLIC execute revoked from
-- every definer, no table-wide client write grant, the schema owner still
-- bypasses row security.
select public.assert_security_invariants();
