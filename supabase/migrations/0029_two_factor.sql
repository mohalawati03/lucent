-- Lucent Property — real TOTP two-factor authentication, enforced in the
-- AUTHORITY layer (spec §16 auth: "email and password with optional TOTP for
-- staff; enforce 2FA on the org Owner role and on ALL platform admins").
--
-- ── what this migration is, and the one gap it closes ───────────────────────
--
-- 0026 gave Lucent its cross-org admin surface and gated every mutation on
-- app.is_platform_admin(). apps/app already refuses to RENDER that surface below
-- aal2 (requirePlatformAdmin → getAuthenticatorAssuranceLevel). But the six
-- mutation RPCs 0026 defines assert only is_platform_admin(), NOT the assurance
-- level — so an authenticated admin at aal1 (a compromised password, no second
-- factor) could call supabase.rpc('admin_suspend_organization', …) DIRECTLY,
-- past the rendered block, and act cross-org. The rendered gate is a courtesy;
-- the RPC is the real door, and it was unlocked.
--
-- This migration moves the aal2 requirement INTO the door. It adds
-- app.session_is_aal2() — a JWT reader, no table — and create-or-replaces the
-- SIX mutation RPCs from 0026 to assert is_platform_admin() AND session_is_aal2()
-- in-body, every other guard and behaviour byte-for-byte unchanged. A platform
-- admin who has not enrolled and stepped up now cannot mutate anything cross-org
-- even by calling the RPC by hand. The read-only metrics RPCs
-- (admin_metrics_summary, admin_units_growth) are LEFT surface-gated at aal1 on
-- purpose: they return aggregates only — no org id, no name, no customer PII —
-- the layout already blocks an aal1 admin from rendering them, and other suites
-- read them by userId; a leak there is a count or a sum, never a tenant's row.
--
-- It also adds recovery (backup) codes. Supabase MFA has no native backup codes,
-- so the lost-authenticator path needs its own store: N single-use codes, only
-- their sha256 hashes kept server-side, minted and consumed by SECURITY DEFINER
-- functions. The raw codes are returned exactly once, at mint, and stored
-- nowhere. NOTE ON SEMANTICS: consuming a recovery code cannot itself mint an
-- aal2 JWT (only Supabase's mfa.verify does that), so the app treats a consumed
-- code as "identity re-proven, now let the user remove the lost factor and
-- re-enrol", not as a step-up that satisfies session_is_aal2(). consume runs at
-- aal1 for exactly that reason; mint requires only a signed-in session.
--
-- Idempotent like every migration here: create-or-replace throughout, table
-- guarded with if-not-exists, policy dropped before create. Ends, like every
-- migration from 0006 on, with select public.assert_security_invariants().

-- ═══════════════════════════════════════════════════════════════════════════
--  1. session_is_aal2() — the assurance level, read from the JWT
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Supabase stamps the Authenticator Assurance Level onto the access token as the
-- `aal` claim: aal1 for a password-only session, aal2 once a verified TOTP
-- factor has been challenged in this session. app.session_is_aal2() reads that
-- claim the same way every other helper reads identity — through auth.jwt(),
-- which inside a SECURITY DEFINER body still returns the CALLER's claims (the
-- definer swap changes the role, never the request GUC). It defaults to aal1
-- when the claim is absent, so a token minted before this feature, or any token
-- without the claim, is treated as the weaker level — fail closed.
--
-- No table access, so no SECURITY DEFINER and no need for one: it is a pure
-- function of the caller's own token. PUBLIC/anon execute is revoked and it is
-- granted to authenticated and service_role, matching its siblings, so the
-- surface stays tight and the catalogue conventions hold.
create or replace function app.session_is_aal2() returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
$fn$;

revoke all on function app.session_is_aal2() from public, anon;
grant execute on function app.session_is_aal2() to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  2. The six admin MUTATION RPCs — now aal2, not just platform-admin
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Each is a verbatim copy of its 0026 body with ONE addition: immediately after
-- the existing app.is_platform_admin() guard, an app.session_is_aal2() guard
-- that raises insufficient_privilege. Nothing else changes — same reasons, same
-- audit rows, same notifications, same return values. The revoke/grant lines are
-- restated after each per this file's convention (create-or-replace preserves
-- the ACL, but the pattern is to state it beside the definition).

-- start_impersonation — the audit row IS the key (0026 §5). Now: admin AND aal2.
create or replace function public.start_impersonation(
  p_reason         text,
  p_target_org_id  uuid,
  p_target_user_id uuid default null
) returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin      uuid := auth.uid();
  v_session_id uuid;
  v_expires    timestamptz := now() + app.impersonation_window();
begin
  if not app.is_platform_admin() then
    raise exception 'only a platform admin may impersonate a customer user'
      using errcode = 'insufficient_privilege';
  end if;

  -- Authority layer, second lock: a platform admin at aal1 (no verified second
  -- factor in this session) may not cross an org line, even calling this RPC
  -- directly. This is the DB half of the enforcement the app surface renders.
  if not app.session_is_aal2() then
    raise exception 'two-factor authentication is required to impersonate a customer user'
      using errcode = 'insufficient_privilege';
  end if;

  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'impersonation needs a stated reason'
      using errcode = 'check_violation';
  end if;

  if not exists (select 1 from public.organizations o where o.id = p_target_org_id) then
    raise exception 'no such organisation %', p_target_org_id
      using errcode = 'foreign_key_violation';
  end if;

  if p_target_user_id is not null
     and not exists (
       select 1 from public.users u
        where u.id = p_target_user_id and u.org_id = p_target_org_id
     ) then
    raise exception 'target user % is not a member of organisation %',
      p_target_user_id, p_target_org_id
      using errcode = 'foreign_key_violation';
  end if;

  insert into public.impersonation_sessions
    (admin_user_id, target_org_id, target_user_id, reason, expires_at)
  values
    (v_admin, p_target_org_id, p_target_user_id, btrim(p_reason), v_expires)
  returning id into v_session_id;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    p_target_org_id,
    v_admin,
    'platform_impersonation_started',
    'organization',
    p_target_org_id,
    jsonb_build_object(
      'reason', btrim(p_reason),
      'target_user_id', p_target_user_id,
      'session_id', v_session_id,
      'expires_at', v_expires
    ),
    app.request_ip(),
    app.request_user_agent()
  );

  insert into public.notifications (org_id, user_id, type, title_en, title_ar, body_en, body_ar)
  select
    p_target_org_id,
    r.user_id,
    'platform_impersonation',
    'Lucent support accessed your account',
    'دخل دعم لوسنت إلى حسابكم',
    'A Lucent support administrator started a session on your organisation. Reason: ' || btrim(p_reason),
    'بدأ مسؤول دعم لوسنت جلسة على مؤسستكم. السبب: ' || btrim(p_reason)
  from public.user_product_roles r
  join public.users u on u.id = r.user_id and u.is_active
  where r.org_id = p_target_org_id
    and r.role = 'owner';

  return v_session_id;
end
$fn$;

revoke all on function public.start_impersonation(text, uuid, uuid) from public, anon;
grant execute on function public.start_impersonation(text, uuid, uuid) to authenticated, service_role;

-- end_impersonation — idempotent close (0026 §5). Now: admin AND aal2.
create or replace function public.end_impersonation(p_session_id uuid) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := auth.uid();
  v_org   uuid;
begin
  if not app.is_platform_admin() then
    raise exception 'only a platform admin may end an impersonation session'
      using errcode = 'insufficient_privilege';
  end if;

  if not app.session_is_aal2() then
    raise exception 'two-factor authentication is required to end an impersonation session'
      using errcode = 'insufficient_privilege';
  end if;

  update public.impersonation_sessions
     set ended_at = now()
   where id = p_session_id
     and admin_user_id = v_admin
     and ended_at is null
   returning target_org_id into v_org;

  if v_org is null then
    return;
  end if;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    v_org,
    v_admin,
    'platform_impersonation_ended',
    'organization',
    v_org,
    jsonb_build_object('session_id', p_session_id),
    app.request_ip(),
    app.request_user_agent()
  );
end
$fn$;

revoke all on function public.end_impersonation(uuid) from public, anon;
grant execute on function public.end_impersonation(uuid) to authenticated, service_role;

-- admin_create_organization (0026 §7). Now: admin AND aal2.
create or replace function public.admin_create_organization(
  p_name_en          text,
  p_name_ar          text,
  p_slug             text,
  p_default_language public.language_code default 'en'
) returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := auth.uid();
  v_id    uuid;
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  if not app.session_is_aal2() then
    raise exception 'two-factor authentication required' using errcode = 'insufficient_privilege';
  end if;

  insert into public.organizations (name_en, name_ar, slug, default_language)
  values (p_name_en, p_name_ar, p_slug, p_default_language)
  returning id into v_id;

  insert into public.org_settings (org_id) values (v_id)
    on conflict (org_id) do nothing;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    v_id, v_admin, 'platform_org_created', 'organization', v_id,
    jsonb_build_object('slug', p_slug, 'name_en', p_name_en),
    app.request_ip(), app.request_user_agent()
  );

  return v_id;
end
$fn$;

revoke all on function public.admin_create_organization(text, text, text, public.language_code)
  from public, anon;
grant execute on function public.admin_create_organization(text, text, text, public.language_code)
  to authenticated, service_role;

-- admin_suspend_organization (0026 §7). Now: admin AND aal2.
create or replace function public.admin_suspend_organization(
  p_org_id uuid,
  p_reason text
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := auth.uid();
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  if not app.session_is_aal2() then
    raise exception 'two-factor authentication required' using errcode = 'insufficient_privilege';
  end if;

  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'a suspension needs a stated reason' using errcode = 'check_violation';
  end if;

  update public.organizations
     set subscription_status = 'read_only'
   where id = p_org_id;
  if not found then
    raise exception 'no such organisation %', p_org_id using errcode = 'foreign_key_violation';
  end if;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    p_org_id, v_admin, 'platform_org_suspended', 'organization', p_org_id,
    jsonb_build_object('reason', btrim(p_reason)),
    app.request_ip(), app.request_user_agent()
  );
end
$fn$;

revoke all on function public.admin_suspend_organization(uuid, text) from public, anon;
grant execute on function public.admin_suspend_organization(uuid, text) to authenticated, service_role;

-- admin_reactivate_organization (0026 §7). Now: admin AND aal2.
create or replace function public.admin_reactivate_organization(
  p_org_id uuid,
  p_reason text
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := auth.uid();
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  if not app.session_is_aal2() then
    raise exception 'two-factor authentication required' using errcode = 'insufficient_privilege';
  end if;

  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'a reactivation needs a stated reason' using errcode = 'check_violation';
  end if;

  update public.organizations
     set subscription_status = 'active'
   where id = p_org_id;
  if not found then
    raise exception 'no such organisation %', p_org_id using errcode = 'foreign_key_violation';
  end if;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    p_org_id, v_admin, 'platform_org_reactivated', 'organization', p_org_id,
    jsonb_build_object('reason', btrim(p_reason)),
    app.request_ip(), app.request_user_agent()
  );
end
$fn$;

revoke all on function public.admin_reactivate_organization(uuid, text) from public, anon;
grant execute on function public.admin_reactivate_organization(uuid, text) to authenticated, service_role;

-- admin_set_product_status (0026 §7). Now: admin AND aal2.
create or replace function public.admin_set_product_status(
  p_org_id  uuid,
  p_product public.product,
  p_status  public.subscription_status,
  p_reason  text
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin uuid := auth.uid();
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  if not app.session_is_aal2() then
    raise exception 'two-factor authentication required' using errcode = 'insufficient_privilege';
  end if;

  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'a product-status change needs a stated reason' using errcode = 'check_violation';
  end if;

  update public.org_products
     set status = p_status,
         activated_at = case
                          when p_status in ('active', 'trial') and activated_at is null then now()
                          else activated_at
                        end,
         cancelled_at = case when p_status = 'cancelled' then now() else null end
   where org_id = p_org_id
     and product = p_product;
  if not found then
    raise exception 'organisation % has no % product row', p_org_id, p_product
      using errcode = 'foreign_key_violation';
  end if;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    p_org_id, v_admin, 'platform_product_status_set', 'organization', p_org_id,
    jsonb_build_object('product', p_product, 'status', p_status, 'reason', btrim(p_reason)),
    app.request_ip(), app.request_user_agent()
  );
end
$fn$;

revoke all on function public.admin_set_product_status(uuid, public.product, public.subscription_status, text)
  from public, anon;
grant execute on function public.admin_set_product_status(uuid, public.product, public.subscription_status, text)
  to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  3. mfa_recovery_codes — single-use backup codes, hashes only
-- ═══════════════════════════════════════════════════════════════════════════
--
-- HARD RULE 1 in full: a new public table inherits PostgREST's default
-- anon+authenticated grants, so those are stripped BEFORE any column grant, then
-- RLS is enabled and forced, then the self-scoped SELECT grant is handed back on
-- the NON-secret columns only. code_hash is never in any client grant: a client
-- may confirm HOW MANY codes it has and which are spent, never read the material
-- that would let it (or a leaked SELECT) redeem one. The raw code exists only in
-- the mint function's return value, for the length of one response.
create table if not exists public.mfa_recovery_codes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  code_hash  text not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);

revoke all on public.mfa_recovery_codes from anon, authenticated;
alter table public.mfa_recovery_codes enable row level security;
alter table public.mfa_recovery_codes force row level security;
grant all on public.mfa_recovery_codes to service_role;

-- A user may see the STATE of their own codes (how many, which spent) and
-- nothing else — never another user's, never the hash. Writes are the definer
-- functions below, under the migration owner, never a client grant, so no
-- insert/update/delete is granted to any client role.
drop policy if exists mfa_recovery_codes_self_select on public.mfa_recovery_codes;
create policy mfa_recovery_codes_self_select on public.mfa_recovery_codes
  for select to authenticated
  using (user_id = auth.uid());

grant select (id, user_id, used_at, created_at) on public.mfa_recovery_codes to authenticated;

create index if not exists mfa_recovery_codes_user_idx
  on public.mfa_recovery_codes (user_id) where used_at is null;

-- ── mint ─────────────────────────────────────────────────────────────────────
--
-- Retires the caller's prior UNUSED codes and issues a fresh set of ten,
-- returning the raw codes exactly once. Only the sha256 of each is stored (the
-- same encode(sha256(convert_to(…))) construction invitations and share_links
-- use — no pgcrypto needed). Gated on a signed-in session only: enrolling or
-- re-enrolling is something any authenticated user does for their own account.
-- SECURITY DEFINER so it writes past the table's forced RLS; search_path pinned;
-- PUBLIC/anon execute revoked.
create or replace function public.mint_recovery_codes() returns setof text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_user uuid := auth.uid();
  v_code text;
  i      int;
begin
  if v_user is null then
    raise exception 'authentication required' using errcode = 'insufficient_privilege';
  end if;

  -- Minting a new set invalidates any codes not yet spent. Used rows are left as
  -- the audit of a code having been consumed.
  delete from public.mfa_recovery_codes
   where user_id = v_user and used_at is null;

  for i in 1..10 loop
    -- 10 uppercase hex chars from a fresh uuid: ~40 bits, ample for ten codes
    -- guarded behind a login. Uppercased so the consume path can normalise.
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

    insert into public.mfa_recovery_codes (user_id, code_hash)
    values (v_user, encode(sha256(convert_to(v_code, 'utf8')), 'hex'));

    return next v_code;
  end loop;
end
$fn$;

revoke all on function public.mint_recovery_codes() from public, anon;
grant execute on function public.mint_recovery_codes() to authenticated, service_role;

-- ── consume ──────────────────────────────────────────────────────────────────
--
-- Spends one of the caller's own unused codes: hashes the input the same way,
-- finds a matching unused own-row, stamps used_at, and returns whether it
-- matched. Single-use by the used_at IS NULL predicate in the UPDATE — a second
-- attempt with the same code finds nothing and returns false. Deliberately
-- callable at aal1: this is the LOST-AUTHENTICATOR path, so it cannot itself
-- demand the second factor it exists to recover from. It resolves the caller
-- from auth.uid() and touches only their rows, so a foreign code is invisible.
--
-- Consuming a code does not mint an aal2 token (only mfa.verify does); the app
-- uses a true return to admit the user to a re-enrolment flow, not to treat the
-- session as stepped-up.
create or replace function public.consume_recovery_code(p_code text) returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_user uuid := auth.uid();
  v_hash text;
  v_id   uuid;
begin
  if v_user is null then
    raise exception 'authentication required' using errcode = 'insufficient_privilege';
  end if;

  if p_code is null or btrim(p_code) = '' then
    return false;
  end if;

  v_hash := encode(sha256(convert_to(upper(btrim(p_code)), 'utf8')), 'hex');

  update public.mfa_recovery_codes
     set used_at = now()
   where user_id = v_user
     and code_hash = v_hash
     and used_at is null
   returning id into v_id;

  return v_id is not null;
end
$fn$;

revoke all on function public.consume_recovery_code(text) from public, anon;
grant execute on function public.consume_recovery_code(text) to authenticated, service_role;

-- ── self-check ──────────────────────────────────────────────────────────────
-- Forced RLS on the new table, a policy on it, PUBLIC execute revoked from every
-- new definer, no table-wide client write grant, and the schema owner still
-- bypasses row security.
select public.assert_security_invariants();
