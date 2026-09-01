-- Lucent Property — the level-1 platform-admin surface (spec §11, §2, §4, §15).
--
-- ── what this migration is, and the one line that makes it safe ─────────────
--
-- Step 13 is Lucent's OWN admin surface: a distinct role that legitimately
-- crosses the org boundary every other line of this schema exists to hold shut.
-- §4 states the rule this file has to obey — "Platform admins are a distinct
-- role that crosses org boundaries — implement narrowly and log every access" —
-- so the whole of the cross-org reach lives in exactly TWO tables and the
-- definer RPCs over them, and nowhere else. No customer-table policy is widened.
-- A guard bug in this file leaks the aggregate billing surface §11 already
-- exposes to a platform admin (org_billing / org_product_billing, shipped in
-- 0006) and the ONE org an admin has an audited, time-boxed impersonation row
-- for — never the whole tenancy. That is the containment argument, and it is
-- structural rather than a matter of getting a WHERE clause right: an admin has
-- no standing SELECT on any customer table (0006 gives them only
-- app.has_support_session(), which cannot be true unless the audit row was
-- written first), and act-as is impossible without a live impersonation_sessions
-- row that app.current_org_id() reads.
--
-- ── what already exists (do NOT recreate) ───────────────────────────────────
--
-- 0003 already created subscription_invoices, subscription_invoice_lines,
-- unit_count_snapshots and org_products, with forced RLS + owner/platform
-- policies in 0006 and a race-safe invoice-number trigger. organizations already
-- carries every subscription column §11 needs. This migration CREATES only the
-- two genuinely-new tables (platform_admins, impersonation_sessions), rewrites
-- app.is_platform_admin() from a JWT claim to a table lookup so the admin roster
-- is grantable/revocable, teaches app.current_org_id() to honour a live
-- impersonation, and adds the cross-org definer RPCs. It ends, like every
-- migration from 0006 on, with select public.assert_security_invariants().

-- ═══════════════════════════════════════════════════════════════════════════
--  1. platform_admins — the roster of who at Lucent may cross org lines
-- ═══════════════════════════════════════════════════════════════════════════
--
-- HARD RULE 1 order, in full: a new public table inherits PostgREST's default
-- anon+authenticated grants, so those are stripped BEFORE any column grant, then
-- RLS is enabled and forced, then the self-scoped grants are handed back.
--
-- The table is the source of truth on purpose. The JWT-claim form
-- app.is_platform_admin() used before could only be changed by minting a new
-- token; a row can be revoked (is_active = false) the moment a laptop is lost,
-- and that revocation takes effect on the admin's next query with no re-auth.

create table if not exists public.platform_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  is_active  boolean not null default true,
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

revoke all on public.platform_admins from anon, authenticated;
alter table public.platform_admins enable row level security;
alter table public.platform_admins force row level security;
grant all on public.platform_admins to service_role;

-- An admin may confirm their OWN membership and nothing else — the roster is not
-- a directory of Lucent's staff for one admin to enumerate. Writes are
-- service_role / migration only: granting or revoking a platform admin is an
-- out-of-band act, never a browser action.
drop policy if exists platform_admins_self_select on public.platform_admins;
create policy platform_admins_self_select on public.platform_admins
  for select to authenticated
  using (user_id = auth.uid());

grant select (user_id, is_active) on public.platform_admins to authenticated;

drop trigger if exists platform_admins_touch on public.platform_admins;
create trigger platform_admins_touch
  before update on public.platform_admins
  for each row execute function public.touch_updated_at();

-- ═══════════════════════════════════════════════════════════════════════════
--  2. impersonation_sessions — Lucent's time-boxed, audited act-as (§4, §11)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- This is the ONLY row that lets a platform admin resolve to a customer org
-- context and act as a user there. Every field is load-bearing: reason is NOT
-- NULL and non-blank (§11 requires a stated reason), expires_at bounds the
-- window (time-boxed, never standing), ended_at closes it early. The row is
-- written only by app.start_impersonation(), which also writes the audit trail
-- and notifies the org owner, so a session cannot exist without both.

create table if not exists public.impersonation_sessions (
  id             uuid primary key default gen_random_uuid(),
  admin_user_id  uuid not null references auth.users(id) on delete cascade,
  target_org_id  uuid not null references public.organizations(id) on delete cascade,
  target_user_id uuid references public.users(id) on delete set null,
  reason         text not null check (btrim(reason) <> ''),
  started_at     timestamptz not null default now(),
  expires_at     timestamptz not null,
  ended_at       timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (expires_at > started_at)
);

revoke all on public.impersonation_sessions from anon, authenticated;
alter table public.impersonation_sessions enable row level security;
alter table public.impersonation_sessions force row level security;
grant all on public.impersonation_sessions to service_role;

-- An admin sees their OWN sessions (for the banner and their support history),
-- and only while they are still a platform admin. The target org does not read
-- this table — it learns of the access through the audit_log row and the email,
-- which is the trail §4 asks for. Writes are the definer RPCs below, under the
-- migration owner, never a client grant.
drop policy if exists impersonation_sessions_admin_select on public.impersonation_sessions;
create policy impersonation_sessions_admin_select on public.impersonation_sessions
  for select to authenticated
  using (admin_user_id = auth.uid() and app.is_platform_admin());

grant select (
  id, admin_user_id, target_org_id, target_user_id, reason,
  started_at, expires_at, ended_at
) on public.impersonation_sessions to authenticated;

drop trigger if exists impersonation_sessions_touch on public.impersonation_sessions;
create trigger impersonation_sessions_touch
  before update on public.impersonation_sessions
  for each row execute function public.touch_updated_at();

-- The resolver hot path. app.current_org_id() runs on every request; for an
-- admin it has to find their live session with a single indexed probe. The
-- partial index keeps only the open rows (the overwhelming majority are closed),
-- and expires_at is filtered in the query rather than in the index because now()
-- is not immutable.
create index if not exists impersonation_sessions_active_idx
  on public.impersonation_sessions (admin_user_id) where ended_at is null;

-- Audit / history per org, newest first.
create index if not exists impersonation_sessions_org_idx
  on public.impersonation_sessions (target_org_id, started_at desc);

-- The metrics "units under management over time" series scans snapshots across
-- ALL orgs by date, not org-first, so the existing (org_id, counted_at) index
-- does not serve it. A date-leading index does.
create index if not exists unit_count_snapshots_counted_at_idx
  on public.unit_count_snapshots (counted_at);

-- ═══════════════════════════════════════════════════════════════════════════
--  3. is_platform_admin() — from a JWT claim to the roster table
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Rewritten in place, so every one of the dozens of policies and views in 0006
-- that names it (organizations_platform_*, subscription_invoices_platform_*,
-- org_billing, org_product_billing, app.begin_support_session, …) picks up the
-- table-backed answer with no edit. SECURITY DEFINER so it reads platform_admins
-- past that table's own force-RLS — exactly the pattern app.current_org_id()
-- already uses. It only ever asks about auth.uid(), so it can never answer about
-- anyone but the caller. Kept `stable`; the primary key on user_id covers the
-- lookup, which matters because this is called once per policy per row.
create or replace function app.is_platform_admin() returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select exists (
    select 1
      from public.platform_admins pa
     where pa.user_id = auth.uid()
       and pa.is_active
  )
$fn$;

revoke all on function app.is_platform_admin() from public, anon;
grant execute on function app.is_platform_admin() to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  4. current_org_id() — honour a live impersonation, and ONLY then
-- ═══════════════════════════════════════════════════════════════════════════
--
-- The single intrusive edit. Before this, app.current_org_id() read only the
-- caller's own public.users row, so a platform admin (who has no such row) had
-- no org and could not act as one — which is correct until Lucent needs to
-- reproduce a customer's bug from inside their workspace.
--
-- The override is gated three ways at once, and the coalesce order is the whole
-- of it: the admin's OWN open, unexpired session is preferred, but only when
-- app.is_platform_admin() is true — so a revoked admin, or a stale row for
-- someone who never was one, resolves to nothing here and falls through to the
-- users-row branch, which is null for them. A normal office user has no
-- impersonation row and is not a platform admin, so the first branch is empty
-- and their org is read exactly as before: this changes nothing for every
-- non-admin session, which is every session in the product today. It is
-- impossible to assume another org without a live row for the calling admin.
create or replace function app.current_org_id() returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select coalesce(
    (
      select s.target_org_id
        from public.impersonation_sessions s
       where s.admin_user_id = auth.uid()
         and s.ended_at is null
         and s.expires_at > now()
         and app.is_platform_admin()
       order by s.started_at desc
       limit 1
    ),
    (
      select u.org_id
        from public.users u
       where u.id = auth.uid()
         and u.is_active
       limit 1
    )
  )
$fn$;

revoke all on function app.current_org_id() from public, anon;
grant execute on function app.current_org_id() to authenticated, service_role;

-- The bounded impersonation window. 30 minutes: long enough for a support
-- session, short enough that a forgotten one closes itself. Immutable so it can
-- be inlined into the index-friendly comparisons above.
create or replace function app.impersonation_window() returns interval
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select interval '30 minutes'
$fn$;

revoke all on function app.impersonation_window() from public, anon;
grant execute on function app.impersonation_window() to authenticated, service_role;

-- What the app reads to render the impersonation banner and to know which user
-- it is acting as. Returns the caller's own live session or nothing; the same
-- three-way gate as current_org_id() so the banner and the org context can never
-- disagree. No id argument: it answers only about auth.uid().
create or replace function app.active_impersonation()
returns table (
  session_id     uuid,
  target_org_id  uuid,
  target_user_id uuid,
  reason         text,
  started_at     timestamptz,
  expires_at     timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select s.id, s.target_org_id, s.target_user_id, s.reason, s.started_at, s.expires_at
    from public.impersonation_sessions s
   where s.admin_user_id = auth.uid()
     and s.ended_at is null
     and s.expires_at > now()
     and app.is_platform_admin()
   order by s.started_at desc
   limit 1
$fn$;

revoke all on function app.active_impersonation() from public, anon;
grant execute on function app.active_impersonation() to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  4b. has_support_session() — an active impersonation IS a read session
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Extended in place so the change reaches every customer table's *_platform_select
-- policy at once (all of them already route through this one helper — that is why
-- it is the chokepoint the 0006 invariant checks). An open impersonation grants
-- the admin READ of exactly the impersonated org, because start_impersonation()
-- has already written the reason and the audit row — the same "the log is the
-- gate" contract begin_support_session() encodes, reached through a single
-- action instead of two. It grants nothing more: the customer WRITE policies ask
-- for a product role or a portal identity, never for this, so an impersonating
-- admin can see the customer's account and still cannot edit it (the boundary
-- platform-boundary.test.ts pins). Still gated on app.is_platform_admin(), so a
-- revoked admin's stale row opens nothing.
create or replace function app.has_support_session(p_org_id uuid) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select app.is_platform_admin()
     and (
       exists (
         select 1
           from public.audit_log a
          where a.org_id = p_org_id
            and a.user_id = auth.uid()
            and a.action = 'platform_support_session_started'
            and a.created_at > now() - app.support_session_window()
       )
       or exists (
         select 1
           from public.impersonation_sessions s
          where s.admin_user_id = auth.uid()
            and s.target_org_id = p_org_id
            and s.ended_at is null
            and s.expires_at > now()
       )
     )
$fn$;

revoke all on function app.has_support_session(uuid) from public, anon;
grant execute on function app.has_support_session(uuid) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  5. start / end impersonation (§11 impersonation, §4, §15)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- The audit row is the key, not a receipt for it — the same principle
-- app.begin_support_session() encodes. start_impersonation() asserts the caller
-- is a platform admin, refuses a blank reason, refuses an unknown org, writes
-- the session AND the audit row AND the owner notification in one transaction,
-- and returns the session id. There is no path that creates a session without
-- the trail, because they are the same INSERT.
--
-- In public, not app: the admin surface CALLS this over the Data API as the
-- signed-in admin, and the app schema is off the Data API (HARD RULE 5). Its
-- security is the same as any other public RPC — definer, pinned search_path,
-- guards restated in-body, execute revoked from public/anon.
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

  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'impersonation needs a stated reason'
      using errcode = 'check_violation';
  end if;

  if not exists (select 1 from public.organizations o where o.id = p_target_org_id) then
    raise exception 'no such organisation %', p_target_org_id
      using errcode = 'foreign_key_violation';
  end if;

  -- A named target user must actually belong to the target org, or the "act as
  -- this person" promise is a way to name a stranger.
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

  -- The trail, in the TARGET org's audit_log, naming the admin, the reason and
  -- the window. app.request_ip()/user_agent() say where from (§15).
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

  -- Notify the org owner(s) in-app (§ security rule line 906). The email itself
  -- is the app's job (Resend, degrading to a no-op without a key, exactly like
  -- the notifications digest); this row is what the digest and the owner's bell
  -- read. Best-effort by design: an owner who has not finished onboarding may
  -- have no user row yet, and that must not block a support session.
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

-- Closing a session early. Idempotent: ending a session that is already ended,
-- absent, or not the caller's is a no-op rather than an error, so a double-click
-- or a retry does no harm. Only the admin who opened it may end it.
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

-- ═══════════════════════════════════════════════════════════════════════════
--  6. Aggregate metrics (§11 dashboard) — numbers, never rows
-- ═══════════════════════════════════════════════════════════════════════════
--
-- The level-1 dashboard is MRR, ARR, units under management, org-status counts
-- and churn. Every one of these RPCs asserts platform-admin and returns
-- AGGREGATES ONLY: no org id, no name, no customer PII ever leaves. A guard bug
-- here therefore leaks a count or a sum across the base, never a tenant's data.
-- MRR/ARR/units read from public.org_products — the §4 billing source of truth
-- generate_subscription_invoice() prices from — at the SAME per-unit-per-MONTH
-- rate app.subscription_unit_rate_baisa() charges (650 monthly, 542 annual), so
-- the money reconciles with what is actually invoiced BY CONSTRUCTION and cannot
-- drift from organizations.billed_units, which nothing keeps in sync with the
-- billed org_products rows. The org-status counts and churn still come from
-- public.organizations, which is legitimately their source.
create or replace function public.admin_metrics_summary()
returns table (
  mrr_baisa              bigint,
  arr_baisa              bigint,
  units_under_management bigint,
  orgs_total             bigint,
  orgs_trial             bigint,
  orgs_active            bigint,
  orgs_past_due          bigint,
  orgs_read_only         bigint,
  orgs_cancelled         bigint,
  churn_rate_pct         numeric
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
  with money as (
    -- The money reconciles with invoicing BY CONSTRUCTION: it reads the very
    -- org_products rows generate_subscription_invoice() bills, at the SAME
    -- per-unit-per-MONTH rate app.subscription_unit_rate_baisa() charges (650
    -- monthly, 542 annual), so the dashboard MRR cannot drift from what is
    -- actually invoiced. An annual line contributes its monthly rate to MRR and
    -- 12× that to ARR — exactly the 12-months-upfront the invoice draws. "Active"
    -- is every product still owed on: active / past_due / read_only (a read-only
    -- org is unpaid, not unbilled). Never reads organizations.billed_units.
    select
      coalesce(sum(op.billed_quantity::bigint
                   * app.subscription_unit_rate_baisa(op.billing_cycle)), 0) as mrr,
      -- Units under management is a PROPERTY concept, so it sums billed_quantity
      -- over the 'property' product only — the same basis admin_units_growth
      -- reconciles to through the unit_count_snapshots it reads.
      coalesce(sum(op.billed_quantity::bigint)
                 filter (where op.product = 'property'), 0)                  as units
      from public.org_products op
     where op.status in ('active', 'past_due', 'read_only')
  ),
  orgs as (
    select
      count(*)                                                            as total,
      count(*) filter (where subscription_status = 'trial')              as t_trial,
      count(*) filter (where subscription_status = 'active')             as t_active,
      count(*) filter (where subscription_status = 'past_due')           as t_past_due,
      count(*) filter (where subscription_status = 'read_only')          as t_read_only,
      count(*) filter (where subscription_status = 'cancelled')          as t_cancelled
    from public.organizations o
  )
  -- sum() over bigint returns numeric, so the money/unit totals are cast back to
  -- bigint to match the declared result type; the counts are already bigint.
  select
    money.mrr::bigint,
    (money.mrr * 12)::bigint,
    money.units::bigint,
    orgs.total,
    orgs.t_trial,
    orgs.t_active,
    orgs.t_past_due,
    orgs.t_read_only,
    orgs.t_cancelled,
    case when orgs.total = 0 then 0::numeric
         else round(orgs.t_cancelled::numeric * 100 / orgs.total, 2) end
  from money, orgs;
end
$fn$;

revoke all on function public.admin_metrics_summary() from public, anon;
grant execute on function public.admin_metrics_summary() to authenticated, service_role;

-- Units under management over time — the headline growth series (§11: units,
-- not logos). One point per org per month (its latest snapshot in the month),
-- summed across orgs. p_months is a window size, not an id, so nothing here
-- names a tenant.
create or replace function public.admin_units_growth(p_months integer default 12)
returns table (
  bucket_month date,
  units        bigint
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
  with latest as (
    select distinct on (s.org_id, date_trunc('month', s.counted_at))
           s.org_id,
           date_trunc('month', s.counted_at)::date as m,
           s.unit_count
      from public.unit_count_snapshots s
     where s.counted_at >= date_trunc('month', now())
                           - make_interval(months => greatest(p_months, 1) - 1)
     order by s.org_id, date_trunc('month', s.counted_at), s.counted_at desc
  )
  select m, sum(unit_count)::bigint
    from latest
   group by m
   order by m;
end
$fn$;

revoke all on function public.admin_units_growth(integer) from public, anon;
grant execute on function public.admin_units_growth(integer) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  7. Organisation management (§11) — create, suspend, reactivate, product
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Each asserts platform-admin and writes an audit row. They live in public
-- because they are client-callable RPCs the admin surface invokes as the
-- signed-in admin (authenticated), the same shape as public.record_payment and
-- public.create_invitation. Suspend/reactivate flip the SAME subscription_status
-- column the customer app already honours through app.org_is_writable() — the
-- read-only enforcement is 0006's, not re-implemented here; this only sets the
-- state, and the audit row is the reason the platform_columns guard cannot
-- provide (organizations carries no trail of its own).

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

-- Suspend = drop to read_only (§11: data fully visible, nothing editable, never
-- locked out, never deleted). The customer app flips to read-only with zero
-- further work because app.org_is_writable() already gates every write policy
-- on this exact status.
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

-- The one-click product switch §11 asks for: enable a second product for an org,
-- or disable one. Writes org_products.status (and its activated_at / cancelled_at
-- stamps) — the same column the org-facing product ladder reads — under the
-- platform's authority, audited.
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

-- ── self-check ──────────────────────────────────────────────────────────────
-- Every migration from 0006 on ends here: forced RLS on every table, a policy on
-- each, PUBLIC execute revoked from every definer, no table-wide client write
-- grant, and the schema owner still bypasses row security.
select public.assert_security_invariants();
