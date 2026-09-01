-- Lucent Property — row level security (spec §4, §14 rule 1, §15).
--
-- ── Threat model this file defends against ──────────────────────────────────
--
-- 1. Cross-organisation read/write. The product is multi-tenant on one
--    database; a bug in a WHERE clause anywhere in the application would leak
--    one property office's tenants, cheques and bank details to another.
--    Defence: every policy derives org_id from the session (auth.uid() -> a
--    public.users row), never from a value the client supplied. There is no
--    `using (true)` in this file.
--
-- 2. Privilege escalation inside an organisation. A data-entry clerk deleting
--    financial history, or granting themselves the owner role, or reading the
--    billing surface. Defence: the role ladder is checked in the policy, not
--    in the UI — staff may insert and correct, only manager and owner may
--    soft-delete or restore, only owner may touch billing, branding and
--    payment-gateway settings, and nobody may grant the owner role unless they
--    already hold it.
--
-- 3. A landlord reaching another landlord's building. Defence: level 3 access
--    is derived only from an ACTIVE building_owners row for an owners row whose
--    portal_user_id is the caller. Landlords get no base-table access to
--    contracts, cheques, rent_charges, payments or expenses — every figure that
--    is their income or their cost reaches them share-adjusted, through the
--    views in 0007. The single deliberate exception is units.market_rent_baisa;
--    see units_owner_portal_select below.
--
-- 4. A tenant reaching another tenant's contract, unit, payment or document.
--    Defence: level 4 access is derived only from tenants.portal_user_id, and
--    every reachable row is reached through that tenant's own contracts.
--
-- 5. A subscription in read_only mode still being written to (§11). Defence:
--    the write policies additionally require the organisation and the product
--    subscription not to be read_only or cancelled. Reads are untouched — the
--    customer is never locked out of their own data.
--
-- 6. A platform admin quietly browsing customer data. Defence: level 1 crosses
--    org boundaries only for the billing tables. For customer data an admin
--    must first open a time-boxed support session with a stated reason, which
--    writes the audit_log row BEFORE any row can be read. No audit row, no
--    access — the logging is the gate, not a side effect of it.
--
-- 7. PostgREST's default table grants. Supabase's default privileges hand anon
--    and authenticated full DML on every new table in public. Every table below
--    is stripped back to nothing and re-granted only what its policies can
--    actually use. anon gets nothing.
--
-- 8. search_path hijacking in a security-definer function. Every definer
--    function below pins search_path and fully qualifies the objects it reads.
--
-- ── Share adjustment is NOT done here ───────────────────────────────────────
--
-- §9 requires every money figure a landlord sees to be multiplied by their
-- ownership share. RLS decides which ROWS are visible; it cannot multiply a
-- column. Faking it in a policy is impossible and pretending otherwise would
-- ship a part-owner the full building's money. So: landlords have no policy on
-- payments, rent_charges, cheques, expenses, contracts or tenants at all, and
-- the landlord portal reads the share-adjusted views in 0007_owner_portal.sql.
--
-- ── One environmental assumption, stated honestly ───────────────────────────
--
-- The helper functions are `security definer` so that a policy on public.users
-- can ask "which org is this user in?" without recursing into itself, and the
-- views at the foot of this file and in 0007 are `security_invoker = false` so
-- they can project columns the caller has no row access to. BOTH depend on the
-- role that owns these objects bypassing row security — postgres on Supabase
-- (BYPASSRLS), the superuser in the PGlite harness.
--
-- That is why the FORCE below is NOT what stops the owner reading past every
-- policy: a superuser or a BYPASSRLS role ignores FORCE entirely, and this file
-- would not work if it did not. FORCE covers the other case — an environment
-- where the schema is owned by an ordinary role — and in that environment the
-- definer helpers see nothing, so every policy denies and the views return no
-- rows. Closed, not open, but also not working. The self-check at the foot of
-- this file asserts the bypass so a change of owner fails the migration loudly
-- instead of quietly changing how much every query returns.

-- ── the app schema ──────────────────────────────────────────────────────────

create schema if not exists app;

revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

-- ── identity: who is calling ────────────────────────────────────────────────

-- Read from app_metadata, never user_metadata: app_metadata can only be
-- written by the service role, user_metadata can be written by the user.
create or replace function app.is_platform_admin() returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select coalesce(auth.jwt() #>> '{app_metadata,lucent_platform_admin}', 'false') = 'true'
$fn$;

create or replace function app.role_rank(p_role public.product_role) returns integer
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case p_role
           when 'owner'   then 3
           when 'manager' then 2
           when 'staff'   then 1
           else 0
         end
$fn$;

-- Null for a landlord or tenant: portal users have no public.users row, and
-- their organisation is reached through owners/tenants instead.
create or replace function app.current_org_id() returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select u.org_id
    from public.users u
   where u.id = auth.uid()
     and u.is_active
   limit 1
$fn$;

create or replace function app.is_org_member() returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select app.current_org_id() is not null
$fn$;

-- The highest role held on any product the organisation actually has. §4: an
-- org 'owner' on ANY product may reach the shared settings and billing surface.
--
-- The org_products join is the whole of the fix. Without it a row in
-- user_product_roles was a live org-wide credential on its own, so a user whose
-- only role was ('daycare', 'manager') — in an organisation that had never
-- subscribed to daycare, or had cancelled it — ranked as an org-wide manager
-- and reached the team roster, the pending invitations and org_settings, where
-- rewriting receipt_prefix renumbers every future receipt of the property
-- business. A role on a product the organisation does not have is not a role.
--
-- Existence, not status: a cancelled product still grants the ladder, for the
-- same reason app.has_product_role() ignores status. §11 promises the office
-- reads and exports its own data to the end of the term and beyond, and the
-- read_only/cancelled lock belongs to app.org_is_writable(), which every write
-- path already runs through.
--
-- `u.org_id = r.org_id` is the third join condition and it is not decoration.
-- Without it the role row and the membership row were never checked against each
-- other: a user_product_roles row belonging to organisation B satisfied the
-- ladder for a user whose users row says organisation A, and every policy that
-- then compares org_id to app.current_org_id() would have been comparing against
-- A while the authority came from B. No client path creates such a row today —
-- the insert policy pins org_id to the session — so this is latent rather than
-- live, but an import, an org merge or a service_role fix-up is all it takes,
-- and the failure mode is cross-organisation privilege escalation.
create or replace function app.max_org_role() returns public.product_role
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select r.role
    from public.user_product_roles r
    join public.users u         on u.id = r.user_id and u.is_active
                               and u.org_id = r.org_id
    join public.org_products op on op.org_id = r.org_id and op.product = r.product
   where r.user_id = auth.uid()
   order by app.role_rank(r.role) desc
   limit 1
$fn$;

create or replace function app.has_org_role(p_min public.product_role) returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select app.role_rank(app.max_org_role()) >= app.role_rank(p_min)
$fn$;

-- §4: a product table checks the role is held for THAT product. An
-- organisation with no org_products row for a product has nobody who can reach
-- its tables — the seed and the onboarding wizard must create that row.
--
-- This is the READ helper and it deliberately does not look at
-- org_products.status. §11 promises that cancellation keeps access to the end
-- of the paid term and that a full export is always available, and §8.10 makes
-- export the cancellation policy; a status test here took every SELECT policy
-- on every property table dark the moment an office cancelled, so the office
-- could not read — let alone export — its own contracts. The subscription
-- state belongs to app.product_is_writable(), which blocks the writes.
create or replace function app.has_product_role(
  p_product public.product,
  p_min     public.product_role
) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select exists (
    select 1
      from public.user_product_roles r
      join public.users u         on u.id = r.user_id and u.is_active
                                 and u.org_id = r.org_id
      join public.org_products op on op.org_id = r.org_id and op.product = r.product
     where r.user_id = auth.uid()
       and r.product = p_product
       and app.role_rank(r.role) >= app.role_rank(p_min)
  )
$fn$;

-- §11: read_only means data fully visible, nothing editable, never locked out.
-- Cancelled blocks writes too; reads survive so the export in §11 still works.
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

create or replace function app.can_write_product(
  p_product public.product,
  p_min     public.product_role
) returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select app.has_product_role(p_product, p_min)
     and app.product_is_writable(p_product)
$fn$;

create or replace function app.can_write_shared(p_min public.product_role) returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select app.has_org_role(p_min) and app.org_is_writable()
$fn$;

-- Who may hand out, change or take away a role ON A GIVEN PRODUCT.
--
-- The split this encodes is deliberate and the two halves come from different
-- parts of the spec, so it is written down rather than left to be rediscovered:
--
--   * A MANAGER's authority is per product. §4: "An accountant may manage
--     property billing and have no access to the gym." So a manager may only
--     grant on a product they themselves hold manager on. Gating this on the
--     org-wide ladder instead was cross-product privilege escalation: a
--     ('daycare', 'manager') granted themselves ('property', 'manager') and
--     read every tenant, cheque and expense in the office, and deleted the
--     property team's role rows on the way past.
--
--   * The ORG OWNER keeps the cross-product grant, on purpose. §2 gives Owner
--     "full access ... delete rights" and §7 says the org 'owner' role "grants
--     access to shared settings/billing". The owner is the person who pays;
--     locking them out of a product they bought would leave nobody able to
--     restore access to it, so their reach across products is the recovery
--     path, not an oversight.
create or replace function app.can_grant_product_role(p_product public.product) returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select app.org_is_writable()
     and (app.has_product_role(p_product, 'manager') or app.has_org_role('owner'))
$fn$;

-- ── identity: portal users ──────────────────────────────────────────────────

create or replace function app.owner_ids_for_current_user() returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select o.id
    from public.owners o
   where o.portal_user_id = auth.uid()
     and o.portal_user_id is not null
     and o.deleted_at is null
$fn$;

create or replace function app.owner_id_for_current_user() returns uuid
language sql
stable
set search_path = public, pg_temp
as $fn$
  select t.id from app.owner_ids_for_current_user() as t(id) limit 1
$fn$;

-- "Active" is the whole of level 3: an ownership that has ended stops granting
-- access the day it ends, and a future-dated transfer grants nothing yet (§9).
create or replace function app.owned_building_ids() returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select bo.building_id
    from public.building_owners bo
   where bo.owner_id in (select app.owner_ids_for_current_user())
     and bo.ended_at is null
     and bo.started_at <= current_date
$fn$;

create or replace function app.tenant_ids_for_current_user() returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select t.id
    from public.tenants t
   where t.portal_user_id = auth.uid()
     and t.portal_user_id is not null
     and t.deleted_at is null
$fn$;

create or replace function app.tenant_id_for_current_user() returns uuid
language sql
stable
set search_path = public, pg_temp
as $fn$
  select t.id from app.tenant_ids_for_current_user() as t(id) limit 1
$fn$;

-- Terminated contracts stay reachable: §10 gives the tenant their payment
-- history, and history does not end when the tenancy does.
create or replace function app.tenant_contract_ids() returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select c.id
    from public.contracts c
   where c.tenant_id in (select app.tenant_ids_for_current_user())
     and c.deleted_at is null
$fn$;

create or replace function app.tenant_unit_ids() returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select distinct c.unit_id
    from public.contracts c
   where c.tenant_id in (select app.tenant_ids_for_current_user())
     and c.deleted_at is null
$fn$;

create or replace function app.tenant_building_ids() returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select distinct u.building_id
    from public.units u
   where u.id in (select app.tenant_unit_ids())
     and u.deleted_at is null
$fn$;

-- The organisations a portal user belongs to, so both portals can read the
-- branding they are supposed to be wearing (§6).
create or replace function app.portal_org_ids() returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select o.org_id
    from public.owners o
   where o.portal_user_id = auth.uid() and o.portal_user_id is not null
     and o.deleted_at is null
  union
  select t.org_id
    from public.tenants t
   where t.portal_user_id = auth.uid() and t.portal_user_id is not null
     and t.deleted_at is null
$fn$;

-- ── the two helpers that are handed an organisation, and why ────────────────
--
-- The file's rule everywhere else is that org_id comes from the session and is
-- never supplied by the client. app.portal_product_is_writable() and
-- app.row_entity_in_org() below break it, because the ROW being checked carries
-- the organisation and a with-check has to ask about that row.
--
-- Unguarded, that made both an oracle. `grant execute on all functions in schema
-- app to authenticated` reaches every helper in this schema, so ANY
-- authenticated token — a tenant of one office included — could call them with a
-- stranger's organisation id and be told the truth: whether that office's
-- subscription is live, and whether a given unit or tenant id belongs to it.
--
-- Revoking execute is not the fix available here. A function named in an RLS
-- policy is resolved against the QUERYING user's privileges, not against the
-- policy's or the table owner's — verified by execution on this schema rather
-- than assumed — so taking the grant away makes
-- maintenance_requests_tenant_portal_insert fail with "permission denied for
-- function" for the tenant the policy exists to serve. The guard goes inside
-- instead: both answer only about a scope the caller actually holds, and false
-- about every other. Every policy that calls them is asking about a row in one
-- of those scopes anyway, so no legitimate answer changes.
-- No exemption for service_role, deliberately. A server-side caller gets false
-- here like anybody else, and that is harmless in both directions: service_role
-- bypasses row security outright, so no policy that calls these two is ever
-- evaluated for it, and a helper that answers "no" to a role which did not need
-- to ask cannot open anything. Exempting it would mean the guard rested entirely
-- on auth.role() — current_user inside a SECURITY DEFINER body is the owner, not
-- the caller — and this is not a place to spend that.
--
-- coalesce, and it is the whole difference between a guard and a decoration.
-- app.current_org_id() is NULL for every portal user — they have no public.users
-- row, which is the entire reason these two helpers take an organisation at all
-- — so `p_org_id = app.current_org_id()` is NULL rather than false for exactly
-- the caller this is meant to stop. NULL then propagates: `NULL or false` is
-- NULL, and `if not <null> then` in the plpgsql caller below does not branch, so
-- the guard falls through and answers truthfully about the stranger's
-- organisation. Written the obvious way, this function was tested by execution
-- against a tenant of another office and let both oracles straight back through.
create or replace function app.caller_holds_org(p_org_id uuid) returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select p_org_id is not null
     and (coalesce(p_org_id = app.current_org_id(), false)
          or exists (
            select 1 from app.portal_org_ids() as t(org_id)
             where t.org_id = p_org_id
          ))
$fn$;

-- The portal equivalent of product_is_writable. A landlord or tenant has no
-- public.users row, so every ladder helper returns null or false for them and
-- the one write §10 allows them — raising a maintenance request — sailed
-- straight past the read_only lock. The organisation is named rather than
-- derived because the caller may hold portal identities in more than one; it is
-- checked against the caller for the reason set out just above.
create or replace function app.portal_product_is_writable(
  p_org_id  uuid,
  p_product public.product
) returns boolean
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

-- A previous tenant must not read the next tenant's bills, so the bill period
-- has to overlap a tenancy of theirs on that unit.
create or replace function app.tenant_can_read_utility_bill(
  p_unit_id uuid,
  p_start   date,
  p_end     date
) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select exists (
    select 1
      from public.contracts c
     where c.tenant_id in (select app.tenant_ids_for_current_user())
       and c.unit_id = p_unit_id
       and c.deleted_at is null
       and c.start_date <= p_end
       and c.end_date   >= p_start
  )
$fn$;

-- ── documents: which entity a portal user may reach ─────────────────────────
--
-- Every branch below repeats `deleted_at is null`. A soft delete is the only
-- delete this schema has, so an entity that skipped the test would keep
-- handing its documents to a portal user after the office had removed it.
-- The tenant_* and owner_* id helpers above already filter their own tables;
-- these branches reach further, into rows those helpers never see.

create or replace function app.document_visible_to_tenant(
  p_entity_type public.document_entity_type,
  p_entity_id   uuid
) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select case p_entity_type
    when 'tenant'   then p_entity_id in (select app.tenant_ids_for_current_user())
    when 'contract' then p_entity_id in (select app.tenant_contract_ids())
    when 'unit'     then exists (
                           select 1 from public.units u
                            where u.id = p_entity_id
                              and u.deleted_at is null
                              and u.id in (select app.tenant_unit_ids())
                         )
    when 'building' then p_entity_id in (select app.tenant_building_ids())
    when 'cheque'   then exists (
                           select 1 from public.cheques ch
                            where ch.id = p_entity_id
                              and ch.deleted_at is null
                              and ch.contract_id in (select app.tenant_contract_ids())
                         )
    when 'payment'  then exists (
                           select 1 from public.payments p
                            where p.id = p_entity_id
                              and p.deleted_at is null
                              and p.contract_id in (select app.tenant_contract_ids())
                         )
    when 'maintenance' then exists (
                           select 1 from public.maintenance_requests m
                            where m.id = p_entity_id
                              and m.deleted_at is null
                              and m.tenant_id in (select app.tenant_ids_for_current_user())
                         )
    else false
  end
$fn$;

create or replace function app.document_visible_to_owner(
  p_entity_type public.document_entity_type,
  p_entity_id   uuid
) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select case p_entity_type
    when 'owner'    then p_entity_id in (select app.owner_ids_for_current_user())
    when 'building' then p_entity_id in (select app.owned_building_ids())
    when 'unit'     then exists (
                           select 1 from public.units u
                            where u.id = p_entity_id
                              and u.deleted_at is null
                              and u.building_id in (select app.owned_building_ids())
                         )
    when 'expense'  then exists (
                           select 1 from public.expenses e
                            where e.id = p_entity_id
                              and e.deleted_at is null
                              and e.building_id in (select app.owned_building_ids())
                         )
    when 'contract' then exists (
                           select 1
                             from public.contracts c
                             join public.units u on u.id = c.unit_id and u.deleted_at is null
                            where c.id = p_entity_id
                              and c.deleted_at is null
                              and u.building_id in (select app.owned_building_ids())
                         )
    when 'maintenance' then exists (
                           select 1
                             from public.maintenance_requests m
                             join public.units u on u.id = m.unit_id and u.deleted_at is null
                            where m.id = p_entity_id
                              and m.deleted_at is null
                              and u.building_id in (select app.owned_building_ids())
                         )
    else false
  end
$fn$;

-- ── parent-row org check for writes ─────────────────────────────────────────

-- A foreign key says the parent exists, not that it belongs to the same
-- organisation. Without this a manager who learned another office's building
-- uuid could insert a unit of their own under it — and that unit would then
-- appear in the other office's landlord portal. Every write policy that
-- carries a foreign key runs its parents through here.
--
-- A soft-deleted parent counts as gone. Nothing in this schema is ever hard
-- deleted, so a foreign key stays satisfiable long after the office has
-- removed the row, and a child attached to a deleted parent is invisible to
-- every read policy while still being counted by none of them: the counter
-- triggers in 0004 skip it, leaving buildings.total_units and
-- contracts.balance_baisa stale on the dashboard §13 tells the office to trust.
create or replace function app.parent_in_current_org(p_kind text, p_id uuid) returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org uuid := app.current_org_id();
  v_ok  boolean;
begin
  if p_id is null then
    return true;
  end if;
  if v_org is null then
    return false;
  end if;

  case p_kind
    when 'building' then
      select exists (select 1 from public.buildings x where x.id = p_id and x.org_id = v_org and x.deleted_at is null) into v_ok;
    when 'unit' then
      select exists (select 1 from public.units x where x.id = p_id and x.org_id = v_org and x.deleted_at is null) into v_ok;
    when 'contract' then
      select exists (select 1 from public.contracts x where x.id = p_id and x.org_id = v_org and x.deleted_at is null) into v_ok;
    when 'tenant' then
      select exists (select 1 from public.tenants x where x.id = p_id and x.org_id = v_org and x.deleted_at is null) into v_ok;
    when 'owner' then
      select exists (select 1 from public.owners x where x.id = p_id and x.org_id = v_org and x.deleted_at is null) into v_ok;
    when 'cheque' then
      select exists (select 1 from public.cheques x where x.id = p_id and x.org_id = v_org and x.deleted_at is null) into v_ok;
    when 'rent_charge' then
      select exists (select 1 from public.rent_charges x where x.id = p_id and x.org_id = v_org and x.deleted_at is null) into v_ok;
    when 'payment' then
      select exists (select 1 from public.payments x where x.id = p_id and x.org_id = v_org and x.deleted_at is null) into v_ok;
    when 'expense' then
      select exists (select 1 from public.expenses x where x.id = p_id and x.org_id = v_org and x.deleted_at is null) into v_ok;
    when 'maintenance' then
      select exists (select 1 from public.maintenance_requests x where x.id = p_id and x.org_id = v_org and x.deleted_at is null) into v_ok;
    -- users and subscription_invoices carry no deleted_at: §8.12 deactivates a
    -- user rather than deleting them, and an invoice Lucent has issued is never
    -- withdrawn. Existence in the organisation is the whole test for both.
    when 'user' then
      select exists (select 1 from public.users x where x.id = p_id and x.org_id = v_org) into v_ok;
    when 'invoice' then
      select exists (select 1 from public.subscription_invoices x where x.id = p_id and x.org_id = v_org) into v_ok;
    else
      raise exception 'parent_in_current_org: unknown kind %', p_kind;
  end case;

  return coalesce(v_ok, false);
end
$fn$;

-- ── platform support access (§11 impersonation, §15) ────────────────────────

-- The audit row is the key, not a receipt for it. An admin calls
-- begin_support_session() with a stated reason, which writes to audit_log;
-- has_support_session() then reads that row back, so a customer-data policy
-- cannot pass unless the access was recorded first. The window is short so the
-- access is time-boxed rather than standing.
create or replace function app.support_session_window() returns interval
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select interval '60 minutes'
$fn$;

create or replace function app.begin_support_session(
  p_org_id uuid,
  p_reason text
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
begin
  if not app.is_platform_admin() then
    raise exception 'only a platform admin may open a support session'
      using errcode = 'insufficient_privilege';
  end if;

  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'a support session needs a stated reason'
      using errcode = 'check_violation';
  end if;

  if not exists (select 1 from public.organizations o where o.id = p_org_id) then
    raise exception 'no such organisation %', p_org_id using errcode = 'foreign_key_violation';
  end if;

  -- §15 wants the impersonation trail to say where from as well as who and why.
  -- app.request_ip() and app.request_user_agent() are defined further down this
  -- file; plpgsql resolves them when the function runs, not when it is created.
  insert into public.audit_log (
    org_id, user_id, action, entity_type, entity_id, after_json,
    ip_address, user_agent
  )
  values (
    p_org_id,
    auth.uid(),
    'platform_support_session_started',
    'organization',
    p_org_id,
    jsonb_build_object('reason', btrim(p_reason), 'expires_at', now() + app.support_session_window()),
    app.request_ip(),
    app.request_user_agent()
  );
end
$fn$;

create or replace function app.has_support_session(p_org_id uuid) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select app.is_platform_admin()
     and exists (
       select 1
         from public.audit_log a
        where a.org_id = p_org_id
          and a.user_id = auth.uid()
          and a.action = 'platform_support_session_started'
          and a.created_at > now() - app.support_session_window()
     )
$fn$;

-- The helpers are the whole authorisation surface. PUBLIC keeps no execute
-- right on any of them; anon has no usage on the schema either.
revoke all on all functions in schema app from public;
grant execute on all functions in schema app to authenticated, service_role;

-- ── enable, force, and strip PostgREST's default grants ─────────────────────

do $do$
declare
  v_table  text;
  v_tables text[] := array[
    'organizations', 'org_settings', 'subscription_invoices', 'subscription_invoice_lines',
    'unit_count_snapshots', 'users', 'user_product_roles', 'org_products', 'invitations',
    'audit_log', 'notifications',
    'owners', 'tenants', 'buildings', 'building_owners', 'units', 'contracts', 'cheques',
    'rent_charges', 'payments', 'expenses', 'utility_bills', 'maintenance_requests',
    'documents', 'payment_gateway_connections', 'payment_webhook_events'
  ];
begin
  foreach v_table in array v_tables loop
    -- force, not merely enable — but not for the reason it looks like. FORCE
    -- does not stop the owner this schema actually has: postgres on Supabase
    -- and the harness superuser both bypass row security outright, and every
    -- app.* definer helper and every security_invoker = false view in this file
    -- and in 0007 depends on exactly that. What FORCE covers is the environment
    -- where the schema is owned by an ordinary role, in which case that role
    -- gets no free pass over the policies below. The self-check at the foot of
    -- this file asserts which of the two we are in.
    execute format('alter table public.%I enable row level security', v_table);
    execute format('alter table public.%I force row level security', v_table);
    execute format('revoke all on public.%I from anon, authenticated', v_table);
    execute format('grant all on public.%I to service_role', v_table);
  end loop;
end
$do$;

-- The marketing lead form is unaffected: it inserts as anon under the policy
-- 0001 gave it. Forcing here only closes the owner's back door.
alter table public.leads force row level security;

-- ═══════════════════════════════════════════════════════════════════════════
--  POLICIES
--  Naming: <table>_<who>_<command>. Permissive policies OR together, so a
--  manager passes both the staff policy and the manager one.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── organizations ───────────────────────────────────────────────────────────

-- Members only. The portals used to sit inside this policy, and a policy cannot
-- hide a column: a TENANT of a property office read that office's slug,
-- custom_domain, subscription_status, billed_units, unit_rate_baisa, cr_number,
-- vat_number and grace_period_ends_at — Lucent's commercial relationship with
-- its customer, leaking to the customer's customers. Portal users now read
-- public.org_branding instead, which projects the name and the brand and
-- nothing else. Which columns a MEMBER may then see is the enumerated select
-- grant at the foot of this file.
drop policy if exists organizations_member_select on public.organizations;
create policy organizations_member_select on public.organizations
  for select to authenticated
  using (id = app.current_org_id());

drop policy if exists organizations_platform_select on public.organizations;
create policy organizations_platform_select on public.organizations
  for select to authenticated
  using (app.is_platform_admin());

-- Branding and billing live on the same row, so §2 puts the row out of a
-- manager's reach entirely. Which COLUMNS the owner may then write is not
-- something a policy can express — with check sees only the new row, so
-- `subscription_status = 'active'` looks identical whether the owner set it or
-- Lucent did. That half is a column grant plus the trigger below.
drop policy if exists organizations_owner_update on public.organizations;
create policy organizations_owner_update on public.organizations
  for update to authenticated
  using (id = app.current_org_id() and app.can_write_shared('owner'))
  with check (id = app.current_org_id() and app.can_write_shared('owner'));

drop policy if exists organizations_platform_insert on public.organizations;
create policy organizations_platform_insert on public.organizations
  for insert to authenticated
  with check (app.is_platform_admin());

drop policy if exists organizations_platform_update on public.organizations;
create policy organizations_platform_update on public.organizations
  for update to authenticated
  using (app.is_platform_admin())
  with check (app.is_platform_admin());

-- The revenue lock. An org Owner in past_due set subscription_status back to
-- 'active', zeroed unit_rate_baisa and billed_units, and rewrote slug and
-- custom_domain — squatting another client's hostname and switching off
-- Lucent's own billing from a browser token. The column grant at the foot of
-- this file is the first lock; this trigger is the second, because a grant is
-- one `grant all` away from being undone and because service_role holds every
-- column anyway.
--
-- Everything listed here is the platform surface of §11: what Lucent sells and
-- where the client is reachable. §6 leaves the client their name, logo,
-- colours, registration numbers, contact details and locale, and those are
-- absent from the list on purpose.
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

  if (new.slug, new.custom_domain, new.currency, new.currency_exponent,
      new.subscription_status, new.billing_cycle, new.billed_units,
      new.unit_rate_baisa, new.trial_ends_at, new.current_period_start,
      new.current_period_end, new.grace_period_ends_at)
     is distinct from
     (old.slug, old.custom_domain, old.currency, old.currency_exponent,
      old.subscription_status, old.billing_cycle, old.billed_units,
      old.unit_rate_baisa, old.trial_ends_at, old.current_period_start,
      old.current_period_end, old.grace_period_ends_at) then
    raise exception 'subscription, currency and hostname are set by Lucent, not by the organisation'
      using errcode = 'insufficient_privilege';
  end if;

  return new;
end
$fn$;

revoke all on function public.guard_organization_platform_columns() from public, anon, authenticated;

drop trigger if exists organizations_guard_platform_columns on public.organizations;
create trigger organizations_guard_platform_columns
  before update on public.organizations
  for each row execute function public.guard_organization_platform_columns();

-- ── org_settings ────────────────────────────────────────────────────────────

-- Plain membership is not enough to read this row. It carries the office's
-- receipt and contract numbering scheme and, through the counters, how many of
-- each it has issued — its volume of business. A person on the payroll who holds
-- no role on any product the office runs has been given no part of that; they
-- can sign in and reach nothing, which is what §7 means by authority living in
-- user_product_roles. app.has_org_role('staff') is the lowest rung of the
-- ladder, not membership: it needs a role row on a product the office has.
drop policy if exists org_settings_member_select on public.org_settings;
create policy org_settings_member_select on public.org_settings
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_org_role('staff'));

drop policy if exists org_settings_platform_select on public.org_settings;
create policy org_settings_platform_select on public.org_settings
  for select to authenticated
  using (app.has_support_session(org_id));

-- Owner, not manager. 0003 works hard to make a receipt number unforgeable —
-- assigned by trigger, frozen against later edits, withheld from every client
-- write grant — and then this row, which is the counter those triggers READ,
-- sat behind the org-wide manager ladder. A ('daycare', 'manager') set
-- receipt_prefix = 'FAKE-' and the office's next receipt printed FAKE-0001, on
-- paper, in a tenant's file. Numbering is the office's own identity in front of
-- its customers and the tax authority, so it belongs with billing and branding:
-- the org owner (§2), and nobody below them.
--
-- The counters themselves are absent from the client write grants entirely (see
-- the grants at the foot of this file) and public.guard_org_numbering() below
-- refuses a rewind from any role at all.
drop policy if exists org_settings_manager_insert on public.org_settings;
drop policy if exists org_settings_owner_insert on public.org_settings;
create policy org_settings_owner_insert on public.org_settings
  for insert to authenticated
  with check (org_id = app.current_org_id() and app.can_write_shared('owner'));

drop policy if exists org_settings_manager_update on public.org_settings;
drop policy if exists org_settings_owner_update on public.org_settings;
create policy org_settings_owner_update on public.org_settings
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_shared('owner'))
  with check (org_id = app.current_org_id() and app.can_write_shared('owner'));

-- The second half of R4-4, and it binds service_role and the migration owner
-- too. Rewinding a counter onto numbers that have already been issued does not
-- fail for the person who rewinds it — it fails later, on the OFFICE'S next
-- legitimate payment, which dies on payments_org_receipt_idx because somebody
-- else edited a settings row. A receipt number is printed on paper the tenant
-- keeps (§8.4, §14 rule 5), so the sequence only ever moves forward.
--
-- The prefix test is the second clause and it is not redundant with the first.
-- While every number comes from these counters, monotonicity alone makes a
-- prefix collision impossible. What breaks that assumption is the import path
-- §8.14 needs in step 2: an office arriving with years of paper receipts writes
-- them with the assign trigger suppressed, so numbers exist that this counter
-- never issued. Adopting the old prefix again then re-issues them. The scan
-- catches exactly that, and it runs ONLY when the prefix moves — the hot path,
-- where next_receipt_number() increments the counter for every single receipt,
-- pays for the monotonicity test and nothing else.
create or replace function public.guard_org_numbering() returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_clash text;
begin
  if new.receipt_next_number < old.receipt_next_number
     or new.contract_next_number < old.contract_next_number then
    raise exception 'a receipt or contract sequence only moves forward: it is already printed on paper'
      using errcode = 'check_violation';
  end if;

  if new.receipt_prefix is distinct from old.receipt_prefix then
    select p.receipt_number into v_clash
      from public.payments p
     where p.org_id = new.org_id
       and p.receipt_number like new.receipt_prefix || '%'
       and substring(p.receipt_number from char_length(new.receipt_prefix) + 1) ~ '^[0-9]+$'
       and substring(p.receipt_number from char_length(new.receipt_prefix) + 1)::bigint
             >= new.receipt_next_number
     limit 1;
    if v_clash is not null then
      raise exception 'receipt prefix % would re-issue %, which this office has already given out',
        new.receipt_prefix, v_clash
        using errcode = 'unique_violation';
    end if;
  end if;

  if new.contract_prefix is distinct from old.contract_prefix then
    select c.contract_number into v_clash
      from public.contracts c
     where c.org_id = new.org_id
       and c.contract_number like new.contract_prefix || '%'
       and substring(c.contract_number from char_length(new.contract_prefix) + 1) ~ '^[0-9]+$'
       and substring(c.contract_number from char_length(new.contract_prefix) + 1)::bigint
             >= new.contract_next_number
     limit 1;
    if v_clash is not null then
      raise exception 'contract prefix % would re-issue %, which this office has already given out',
        new.contract_prefix, v_clash
        using errcode = 'unique_violation';
    end if;
  end if;

  return new;
end
$fn$;

revoke all on function public.guard_org_numbering() from public, anon, authenticated;

drop trigger if exists org_settings_guard_numbering on public.org_settings;
create trigger org_settings_guard_numbering
  before update on public.org_settings
  for each row execute function public.guard_org_numbering();

-- ── subscription_invoices ───────────────────────────────────────────────────
-- Billing is the owner's surface only (§2). Writes are Lucent's.

drop policy if exists subscription_invoices_owner_select on public.subscription_invoices;
create policy subscription_invoices_owner_select on public.subscription_invoices
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_org_role('owner'));

drop policy if exists subscription_invoices_platform_select on public.subscription_invoices;
create policy subscription_invoices_platform_select on public.subscription_invoices
  for select to authenticated
  using (app.is_platform_admin());

drop policy if exists subscription_invoices_platform_insert on public.subscription_invoices;
create policy subscription_invoices_platform_insert on public.subscription_invoices
  for insert to authenticated
  with check (app.is_platform_admin());

drop policy if exists subscription_invoices_platform_update on public.subscription_invoices;
create policy subscription_invoices_platform_update on public.subscription_invoices
  for update to authenticated
  using (app.is_platform_admin())
  with check (app.is_platform_admin());

-- ── subscription_invoice_lines ──────────────────────────────────────────────

drop policy if exists subscription_invoice_lines_owner_select on public.subscription_invoice_lines;
create policy subscription_invoice_lines_owner_select on public.subscription_invoice_lines
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_org_role('owner'));

drop policy if exists subscription_invoice_lines_platform_select on public.subscription_invoice_lines;
create policy subscription_invoice_lines_platform_select on public.subscription_invoice_lines
  for select to authenticated
  using (app.is_platform_admin());

drop policy if exists subscription_invoice_lines_platform_insert on public.subscription_invoice_lines;
create policy subscription_invoice_lines_platform_insert on public.subscription_invoice_lines
  for insert to authenticated
  with check (app.is_platform_admin());

drop policy if exists subscription_invoice_lines_platform_update on public.subscription_invoice_lines;
create policy subscription_invoice_lines_platform_update on public.subscription_invoice_lines
  for update to authenticated
  using (app.is_platform_admin())
  with check (app.is_platform_admin());

-- ── unit_count_snapshots ────────────────────────────────────────────────────

drop policy if exists unit_count_snapshots_owner_select on public.unit_count_snapshots;
create policy unit_count_snapshots_owner_select on public.unit_count_snapshots
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_org_role('owner'));

drop policy if exists unit_count_snapshots_platform_select on public.unit_count_snapshots;
create policy unit_count_snapshots_platform_select on public.unit_count_snapshots
  for select to authenticated
  using (app.is_platform_admin());

drop policy if exists unit_count_snapshots_platform_insert on public.unit_count_snapshots;
create policy unit_count_snapshots_platform_insert on public.unit_count_snapshots
  for insert to authenticated
  with check (app.is_platform_admin());

-- ── users ───────────────────────────────────────────────────────────────────

drop policy if exists users_self_select on public.users;
create policy users_self_select on public.users
  for select to authenticated
  using (id = auth.uid());

-- A DELIBERATE org-wide exception, and it is stated here so the next sweep that
-- narrows everything to the product ladder has to argue with it rather than
-- quietly break the product. The team roster is not a product surface: a
-- property manager assigning a maintenance request picks from
-- maintenance_requests.assigned_to, which is a public.users id and can be any
-- colleague; a payment shows who received it; an audit row shows who acted.
-- Every one of those needs the name of a person the reader may not share a
-- product with. What the roster carries is a name, a work phone and a work
-- email — the office's own staff list — and none of it is a customer's.
--
-- The authority questions all moved: which product someone holds is
-- user_product_roles (product-gated), and who may EDIT a colleague is
-- app.can_manage_user() below.
drop policy if exists users_colleague_select on public.users;
create policy users_colleague_select on public.users
  for select to authenticated
  using (org_id = app.current_org_id() and app.is_org_member());

drop policy if exists users_platform_select on public.users;
create policy users_platform_select on public.users
  for select to authenticated
  using (app.has_support_session(org_id));

-- app.org_is_writable() applies to a user editing their own profile too: §11
-- says read_only means nothing is editable, and a profile row is data like any
-- other. Touching last_seen_at on sign-in is a service_role write, so the lock
-- does not lock anybody out.
drop policy if exists users_self_update on public.users;
create policy users_self_update on public.users
  for update to authenticated
  using (id = auth.uid() and app.org_is_writable())
  with check (id = auth.uid() and org_id = app.current_org_id() and app.org_is_writable());

-- There is deliberately NO insert policy on public.users, and authenticated
-- holds no insert grant on it either (see the grants at the foot of this file).
--
-- users.id is a foreign key into auth.users, so the value is a client-supplied
-- pointer at an identity that already exists — every landlord and tenant of
-- every other customer, and every platform admin. The old policy asked only for
-- org_id and the manager ladder, nothing that tied the identity to an
-- invitation or to the subject's consent, so org A's manager inserted org B's
-- tenant into org A's users and then sent that person a notification reading
-- "Action required: verify your tenancy", from inside the product, which they
-- read. The victim also acquired org A's organisation row and its employee
-- roster on the way in.
--
-- Membership is created by ACCEPTING an invitation, which is a server-side flow:
-- public.accept_invitation() below runs under service_role, matches an
-- unexpired, unrevoked, unaccepted invitation by token hash, and only then
-- writes the row. Holding the token is the consent, and the token only ever
-- went to the address on the invitation.
drop policy if exists users_manager_insert on public.users;

-- A manager may not edit the org Owner's user row. Deactivating them is the
-- interesting case: billing, branding and reactivation are the Owner's alone
-- (§2), so a manager who could set is_active = false would leave the office
-- with nobody able to reach any of the three, and nobody able to undo it.
--
-- The users join is the same scoping app.max_org_role() needed: without it an
-- 'owner' role row belonging to another organisation answered this question, and
-- a colleague of the caller's would have been shielded — or exposed — by a row
-- that has nothing to do with the office asking.
--
-- ── and the answer is scoped to the CALLER's organisation too (R5-4) ─────────
--
-- The users join fixed which rows answer the question. It did not fix who may
-- ask it. `grant execute on all functions in schema app to authenticated`
-- reaches this one like every other helper, and it took a bare uuid and told the
-- truth about it: a TENANT PORTAL user of office A asked about office B's owner
-- and got true. That is an org-membership-and-seniority oracle over the whole
-- platform, answering to a token that holds no public.users row at all.
--
-- Same shape and same remedy as app.caller_holds_org(): the guard goes inside,
-- so the function answers only about the organisation the caller is actually in
-- and false about every other. The one policy that calls it —
-- users_manager_update — is already scoped to `org_id = app.current_org_id()`,
-- so no legitimate answer changes.
--
-- The explicit `is not null` matters and is not belt-and-braces: for a portal
-- user app.current_org_id() is NULL, and `r.org_id = NULL` is NULL rather than
-- false, so without it the exists() would simply return no rows — which happens
-- to be the right answer here, but by accident. Stated, it stays right when
-- somebody adds a branch.
create or replace function app.user_holds_org_owner_role(p_user_id uuid) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select app.current_org_id() is not null
     and exists (
       select 1
         from public.user_product_roles r
         join public.users u on u.id = r.user_id and u.org_id = r.org_id
        where r.user_id = p_user_id
          and r.role = 'owner'
          and r.org_id = app.current_org_id()
     )
$fn$;

-- WHO a manager may edit, and it is not "anybody in the organisation".
--
-- public.users is a shared table, so the old policy asked the ORG-WIDE ladder —
-- and a ('daycare', 'manager') in an office that also runs property used it to
-- deactivate the property manager and to change the property staff member's
-- email to attacker@evil.test, which is the password-reset address. Neither
-- person works on anything the daycare manager runs.
--
-- The rule: a colleague is editable by whoever runs EVERY product that colleague
-- holds a role on. Every, not any, because a person who works on two products is
-- accountable to both, and one product's manager must not be able to lock the
-- other product's team out through the shared row.
--
-- Two deliberate consequences, both wanted. The org OWNER keeps the reach across
-- all of it (§2: they pay, and the recovery path cannot be a product they can be
-- locked out of). And a colleague with NO role row is nobody's to edit but the
-- owner's — which is exactly the newcomer whose identity was worth repointing,
-- because they are the one nobody would notice.
create or replace function app.can_manage_user(p_user_id uuid) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select app.has_org_role('owner')
     or (
       exists (
         select 1
           from public.user_product_roles r
          where r.user_id = p_user_id
            and r.org_id = app.current_org_id()
       )
       and not exists (
         select 1
           from public.user_product_roles r
          where r.user_id = p_user_id
            and r.org_id = app.current_org_id()
            and not app.has_product_role(r.product, 'manager')
       )
     )
$fn$;

drop policy if exists users_manager_update on public.users;
create policy users_manager_update on public.users
  for update to authenticated
  using (
    org_id = app.current_org_id()
    and app.org_is_writable()
    and app.can_manage_user(id)
    and (not app.user_holds_org_owner_role(id) or app.has_org_role('owner'))
  )
  with check (
    org_id = app.current_org_id()
    and app.org_is_writable()
    and app.can_manage_user(id)
    and (not app.user_holds_org_owner_role(id) or app.has_org_role('owner'))
  );

-- No delete policy: §8.12 deactivates a user so their audit history survives.

-- ── user_product_roles ──────────────────────────────────────────────────────

drop policy if exists user_product_roles_self_select on public.user_product_roles;
create policy user_product_roles_self_select on public.user_product_roles
  for select to authenticated
  using (user_id = auth.uid());

-- Round 3 gave insert, update and delete the product ladder and left SELECT on
-- the org-wide one, so a ('daycare', 'manager') still read the property team's
-- roster: who runs the product, who could be demoted, and which single row would
-- lock the office out of it. Reading who holds a product is part of managing
-- that product, so it answers to the same test the three write policies do, less
-- the writability check — §11 keeps reads open when writes are shut.
--
-- Nobody loses sight of themselves: user_product_roles_self_select is a separate
-- permissive policy and the two OR together.
create or replace function app.can_read_product_roles(p_product public.product) returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select app.has_product_role(p_product, 'manager') or app.has_org_role('owner')
$fn$;

drop policy if exists user_product_roles_manager_select on public.user_product_roles;
create policy user_product_roles_manager_select on public.user_product_roles
  for select to authenticated
  using (org_id = app.current_org_id() and app.can_read_product_roles(product));

drop policy if exists user_product_roles_platform_select on public.user_product_roles;
create policy user_product_roles_platform_select on public.user_product_roles
  for select to authenticated
  using (app.has_support_session(org_id));

-- Two ladders, both required, and app.can_grant_product_role() explains the
-- first: authority over a product's roles comes from that product, and the org
-- owner is the deliberate exception. The second is unchanged — a manager may
-- build a team but not mint another owner, because granting 'owner' hands over
-- billing and branding, which §2 keeps for the owner alone.
--
-- UPDATE tests the product on both sides. The USING clause sees the role row as
-- it is and the WITH CHECK sees it as it would become, so a property manager
-- can neither reach into a gym role nor move one of their own rows onto the gym.
drop policy if exists user_product_roles_manager_insert on public.user_product_roles;
create policy user_product_roles_manager_insert on public.user_product_roles
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_grant_product_role(product)
    and app.parent_in_current_org('user', user_id)
    and (role <> 'owner' or app.has_org_role('owner'))
  );

drop policy if exists user_product_roles_manager_update on public.user_product_roles;
create policy user_product_roles_manager_update on public.user_product_roles
  for update to authenticated
  using (
    org_id = app.current_org_id()
    and app.can_grant_product_role(product)
    and (role <> 'owner' or app.has_org_role('owner'))
  )
  with check (
    org_id = app.current_org_id()
    and app.can_grant_product_role(product)
    and app.parent_in_current_org('user', user_id)
    and (role <> 'owner' or app.has_org_role('owner'))
  );

drop policy if exists user_product_roles_manager_delete on public.user_product_roles;
create policy user_product_roles_manager_delete on public.user_product_roles
  for delete to authenticated
  using (
    org_id = app.current_org_id()
    and app.can_grant_product_role(product)
    and (role <> 'owner' or app.has_org_role('owner'))
  );

-- ── org_products ────────────────────────────────────────────────────────────
-- Every member reads it (the product switcher in §4 is on every screen), and
-- only Lucent writes it — an office must not lift its own read_only lock.

-- Members only, and the same reason as organizations above: a landlord and a
-- tenant both read billed_quantity, unit_rate_baisa and the billing cycle off
-- this table, which is what the office pays Lucent, not anything a portal
-- renders. The commercial columns are withheld from the member grant too and
-- reached through public.org_product_billing, which is owner-gated.
drop policy if exists org_products_member_select on public.org_products;
create policy org_products_member_select on public.org_products
  for select to authenticated
  using (org_id = app.current_org_id());

drop policy if exists org_products_platform_select on public.org_products;
create policy org_products_platform_select on public.org_products
  for select to authenticated
  using (app.is_platform_admin());

drop policy if exists org_products_platform_insert on public.org_products;
create policy org_products_platform_insert on public.org_products
  for insert to authenticated
  with check (app.is_platform_admin());

drop policy if exists org_products_platform_update on public.org_products;
create policy org_products_platform_update on public.org_products
  for update to authenticated
  using (app.is_platform_admin())
  with check (app.is_platform_admin());

-- ── invitations ─────────────────────────────────────────────────────────────
-- token_hash sits on this row, so nobody sees it: it is withheld from the
-- select grant at the foot of this file, manager or not. Accepting an invite is
-- a server-side lookup by token under service_role, not a client read.

-- ── which ladder an invitation answers to ───────────────────────────────────
--
-- It depends on what the invitation hands over, and the two halves are genuinely
-- different things.
--
-- A PORTAL invitation (owner_portal, tenant_portal) hands somebody a CUSTOMER'S
-- own records on a product: a landlord's income and expenses, a tenant's
-- contract and payment history. owners and tenants are property entities, so it
-- answers to the property ladder. Round 3 left this on the org-wide one and a
-- ('daycare', 'manager') minted an owner_portal invitation pointing at a
-- property landlord, had it redeemed, and read owner_portal_income and
-- owner_portal_units — tenant names and rents — through a portal identity they
-- had created for themselves. Redemption is the whole attack, so the product
-- test has to be on SELECT, INSERT and UPDATE alike: reading the roster is how
-- you find the landlord worth pointing at, and revoking is how you retire the
-- office's own invitation and replace it with yours.
--
-- An OFFICE invitation (manager, staff) joins the ORGANISATION, which §4 and §7
-- make shared across every product it runs — the same reason the team roster in
-- public.users stays org-wide. It keeps the org-wide manager ladder, deliberately
-- and stated here rather than left to be rediscovered: the new colleague arrives
-- holding no product role at all (accept_invitation creates none), so an office
-- invitation grants nothing on any product until somebody who runs that product
-- says so on the team screen.
create or replace function app.invitation_product(p_role public.invitation_role)
  returns public.product
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case p_role
           when 'owner_portal'  then 'property'::public.product
           when 'tenant_portal' then 'property'::public.product
           else null::public.product
         end
$fn$;

-- ── the escape hatch that survived the narrowing (R5-1b) ────────────────────
--
-- Round 4 moved portal invitations off the org-wide ladder and onto the property
-- one, and left `or app.has_org_role('owner')` standing beside it. That disjunct
-- IS the org-wide ladder: app.max_org_role() ranks a user by the highest role
-- they hold on ANY product the office runs, so a user whose only role was
-- ('daycare', 'owner') satisfied it. The narrowing therefore narrowed nothing on
-- the path that mattered.
--
-- Proven end to end: that daycare owner minted an owner_portal invitation
-- pointing at a PROPERTY landlord, with a token hash they chose themselves,
-- redeemed it as themselves, and read owner_portal_income, owner_portal_units,
-- owner_portal_expenses and the buildings behind them — tenant names, rents,
-- vendors and amounts. The real landlord then opened their portal to 0
-- buildings, 0 income and their own owners row returning 0, because
-- owners_org_portal_user_idx is unique and the redemption had evicted them. The
-- same shape one rung lower: a property manager seized a TENANT's portal
-- identity the same way.
--
-- So the disjunct comes off any path that MINTS OR REACHES a portal invitation,
-- and the reasoning is worth stating because "the org owner may do anything in
-- their own office" is otherwise a fair instinct. Minting a portal identity does
-- not reach the office's own settings or its billing, which is what §2 and §7
-- give the org owner; it reaches a CUSTOMER'S OWN RECORDS — a landlord's income
-- and expenses, a tenant's contract and payment history — through an identity
-- the minter creates. That answers to the property ladder and to nothing else.
--
-- The org owner keeps their recovery path and it is unaffected: they may grant
-- themselves ('property', 'manager') through user_product_roles, which
-- app.can_grant_product_role() still allows them. The point of allowing it was
-- that the recovery runs IN THE OPEN instead of silently, through a portal
-- identity, inside a customer's records — so it has to actually be witnessed,
-- and this comment claimed a witness that did not exist (R6-7). It said the
-- grant was "written to a table the whole office can read and which now carries
-- an audit trigger", and both halves were false: R5-5 had already narrowed
-- user_product_roles_manager_select to that product's managers, the org owner
-- and the row's own subject, and the table carried no audit trigger at all.
-- The trigger is added below, beside the money and identity tables, which makes
-- the sentence true rather than deleting the argument it was supporting: the org
-- owner promoting themselves onto the property ladder now leaves a row in
-- audit_log that the property managers can read, which is precisely the point.
--
-- Split into two functions rather than one with a branch, because the split is
-- the thing being asserted: public.assert_security_invariants() walks the call
-- graph out of app.can_reach_portal_invitation() and fails the migration if
-- anything it reaches consults app.has_org_role() or app.max_org_role() again.
-- A single function carrying the office branch could never pass that check.
--
-- has_product_role(null, ...) is false, not an error, so an office role reaching
-- this function by mistake is denied rather than admitted.
create or replace function app.can_reach_portal_invitation(p_role public.invitation_role)
  returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select app.has_product_role(app.invitation_product(p_role), 'manager')
$fn$;

-- ── and the office half, which is wider than it was documented to be (R5-5) ──
--
-- Round 4 recorded a residual here: an office invitation kept the org-wide
-- manager ladder because joining the ORGANISATION is org business. The residual
-- turned out wider than the note claimed. A manager of an unrelated product
-- could revoke a hire's invitation and repoint its email address — a denial of
-- onboarding, and a redirect of whatever the app re-sends when an invitation is
-- updated — for a person they have nothing to do with. Combined with a
-- client-chosen token_hash it also let them mint the replacement, knowing its
-- token.
--
-- So an office invitation is reachable by whoever manages the product it is
-- about, or by the org owner. invitations.product is what "about" means: 0003
-- carries the column, public.create_invitation() below requires the inviter to
-- manage it, and an invitation naming no product is the org owner's alone.
--
-- This is where `or app.has_org_role('owner')` legitimately stays, and the
-- difference from the portal case above is the whole point: an office invitation
-- reaches the office's own roster, which §4 and §7 make shared across every
-- product it runs, and the new colleague arrives holding no product role at all.
create or replace function app.can_reach_office_invitation(p_product public.product)
  returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select app.has_org_role('owner')
     or (p_product is not null and app.has_product_role(p_product, 'manager'))
$fn$;

-- The three invitations policies are dropped here rather than beside the CREATEs
-- below: app.can_reach_invitation() changes arity, and a function a live policy
-- still references cannot be dropped.
drop policy if exists invitations_manager_select on public.invitations;
drop policy if exists invitations_manager_insert on public.invitations;
drop policy if exists invitations_manager_update on public.invitations;

drop function if exists app.can_reach_invitation(public.invitation_role);
drop function if exists app.invitation_link_valid(public.invitation_role, uuid);

create or replace function app.can_reach_invitation(
  p_role    public.invitation_role,
  p_product public.product
) returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select case
    when app.invitation_product(p_role) is not null
      then app.can_reach_portal_invitation(p_role)
    else app.can_reach_office_invitation(p_product)
  end
$fn$;

-- linked_entity_id decides WHOSE portal the invitee lands in, and the column is
-- untyped because the target table depends on the role. Unconstrained, a
-- manager in org A could issue an owner_portal invitation pointing at org B's
-- landlord; whoever accepted it would arrive holding another office's client's
-- buildings, income and expenses. The acceptance flow is not written yet, which
-- is exactly why the constraint belongs on the row rather than in it.
--
-- The product test is repeated inside rather than left to the policies, so this
-- function is true only when the caller could have reached the linked row on its
-- own table. Same organisation was never the question: a daycare manager and a
-- property landlord share an organisation and nothing else.
create or replace function app.invitation_link_valid(
  p_role      public.invitation_role,
  p_entity_id uuid,
  p_product   public.product
) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select case p_role
    when 'owner_portal' then app.can_reach_invitation(p_role, p_product) and exists (
      select 1 from public.owners o
       where o.id = p_entity_id
         and o.org_id = app.current_org_id()
         and o.deleted_at is null
    )
    when 'tenant_portal' then app.can_reach_invitation(p_role, p_product) and exists (
      select 1 from public.tenants t
       where t.id = p_entity_id
         and t.org_id = app.current_org_id()
         and t.deleted_at is null
    )
    -- A manager or staff invitation joins the office itself, so there is no
    -- entity to link and a value here could only be an attempt to smuggle one.
    else p_entity_id is null
  end
$fn$;

create policy invitations_manager_select on public.invitations
  for select to authenticated
  using (org_id = app.current_org_id() and app.can_reach_invitation(role, product));

-- Every other audited table carries one of these, and invitations was the only
-- one that did not. The gap was not visible on the table: an audit row is a copy
-- of the row it witnesses, so Lucent read the invitation's email, phone and
-- linked_entity_id out of audit_log while being refused the row itself. The
-- derived audit-ladder invariant found it on the day it was written.
drop policy if exists invitations_platform_select on public.invitations;
create policy invitations_platform_select on public.invitations
  for select to authenticated
  using (app.has_support_session(org_id));

-- token_hash is NOT on the insert grant below, and it is `not null`, so this
-- policy no longer has a statement it can admit from a client token: every
-- direct insert now dies either on the column privilege or on the not-null
-- constraint. It stays anyway, and deliberately.
--
-- public.create_invitation() is SECURITY DEFINER, and a definer function owned
-- by a role that bypasses row security does not evaluate policies at all — so
-- the checks have to be repeated in its body, and they are. Keeping the policy
-- means the rules for minting are still WRITTEN DOWN on the table, in the same
-- shape as every other table in this file, and a future migration that puts a
-- default on token_hash or opens another insert path finds a live policy rather
-- than an open door.
create policy invitations_manager_insert on public.invitations
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.org_is_writable()
    and app.can_reach_invitation(role, product)
    and app.invitation_link_valid(role, linked_entity_id, product)
  );

-- UPDATE tests the role AND the product on both sides, the way user_product_roles
-- tests the product on both sides: the USING clause sees the invitation as it
-- stands and the WITH CHECK sees what it would become. So an office invitation
-- cannot be walked across into a portal one by somebody who could not have
-- issued the portal one, and an invitation cannot be moved onto a product the
-- caller does not manage — in either direction.
--
-- ── a spent or revoked invitation is finished, and expiry has a ceiling (R6-2)
--
-- accepted_at, revoked_at and expires_at are all on the client UPDATE grant,
-- and the USING clause above tested only WHO the invitation is about — never
-- WHETHER IT WAS STILL LIVE. So an invitation was not a one-shot credential at
-- all: a manager cleared accepted_at and revoked_at on an invitation that had
-- already been redeemed and REDEEMED IT AGAIN, and set expires_at to the year
-- 2126 on another. public.create_invitation() bounds a token to between an hour
-- and thirty days precisely because a bearer credential with no meaningful
-- expiry is a standing key, and nothing bounded it once the row existed.
--
-- Revocation is the response to a leaked token. It has to be final, or it is
-- not a response — and any manager who could reach the invitation could undo it.
--
-- USING now refuses to reach a spent or revoked row at all, which is what makes
-- revocation and acceptance terminal: the office re-invites through
-- public.create_invitation(), which mints a fresh token nobody has seen, rather
-- than reanimating a row whose token is already in someone else's hands.
--
-- WITH CHECK carries the CEILING and deliberately not the floor.
-- create_invitation()'s one-hour floor is a usability guard — an invitation that
-- expires before it can be read is a support ticket — and a WITH CHECK is
-- evaluated against the WHOLE new row, so a floor here would refuse to let the
-- office revoke an invitation during its final hour, which is exactly the
-- moment revocation matters most. Shortening an expiry is a revocation by
-- another name and stays open; extending one past thirty days is the standing
-- key, and stops.
--
-- revoked_at and accepted_at are absent from the CHECK for the same reason: the
-- CHECK sees the row AFTER the update, so requiring them null there would make
-- revoking and accepting impossible. The USING clause is the correct half to
-- state "the row was still live when you reached it".
create policy invitations_manager_update on public.invitations
  for update to authenticated
  using (
    org_id = app.current_org_id()
    and app.org_is_writable()
    and app.can_reach_invitation(role, product)
    and accepted_at is null
    and revoked_at is null
  )
  with check (
    org_id = app.current_org_id()
    and app.org_is_writable()
    and app.can_reach_invitation(role, product)
    and app.invitation_link_valid(role, linked_entity_id, product)
    and expires_at <= now() + interval '30 days'
  );

-- ═══════════════════════════════════════════════════════════════════════════
--  ISSUING AN INVITATION: the token is minted here and nowhere else (R5-1a)
--
--  token_hash used to sit on the client INSERT grant. That one fact is the
--  first half of the portal-identity seizure, and it is worth being precise
--  about why, because "the client supplies a HASH, not a token" reads as safe.
--
--  A hash the client chose is a token the client knows. Whoever inserts the row
--  picks the hash, therefore holds the preimage, therefore holds the invitation
--  — and an invitation is a bearer credential: accept_invitation() matched it
--  and asked nothing else. So the inviter could redeem their own invitation.
--  Pointed at a landlord, that is the landlord's portal identity; pointed at a
--  tenant, that is the tenant's. The token never had to reach the person it was
--  addressed to at all.
--
--  The fix is that no client ever chooses it. The token is generated in here,
--  only its sha256 is stored, and the raw token is returned to the caller EXACTLY
--  ONCE — this function is the only moment it exists in readable form anywhere
--  in the system — so the app can put it in the email and then forget it. Losing
--  it means revoking and re-issuing, which is the correct and only safe answer.
--
--  gen_random_uuid() rather than gen_random_bytes(): pgcrypto is not installed
--  in every environment this schema runs in (the PGlite harness has no
--  extensions at all), and gen_random_uuid() is backed by the same CSPRNG —
--  pg_strong_random — with no extension required. Two of them, hyphens stripped,
--  is 64 hex characters carrying ~244 bits of entropy, which is not the weak
--  link in anything here.
--
--  Who may call it: `authenticated`, because issuing an invitation is something
--  the office does from its own team screen, and service_role for the server
--  action that emails the result. anon and PUBLIC hold nothing. Being SECURITY
--  DEFINER owned by a role that bypasses row security, this function does not
--  evaluate the policies on public.invitations at all, so every check those
--  policies make is repeated below in the body rather than assumed.
--
--  It takes no org_id, for the reason the rest of this file takes none: the
--  organisation comes from the session, so it cannot be chosen. A server action
--  reaching this database on a pooled connection rather than through PostgREST
--  must therefore set request.jwt.claims for the acting user, transaction-
--  locally — the same requirement app.request_ip() already states for
--  request.headers. Called with a service-role token and no claims, this
--  function refuses rather than guessing an organisation.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.create_invitation(
  p_role             public.invitation_role,
  p_email            text,
  p_product          public.product default null,
  p_linked_entity_id uuid default null,
  p_phone            text default null,
  p_expires_in       interval default interval '7 days'
) returns table (invitation_id uuid, token text)
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org     uuid := app.current_org_id();
  v_product public.product;
  v_email   text := lower(btrim(coalesce(p_email, '')));
  v_phone   text := nullif(btrim(coalesce(p_phone, '')), '');
  v_token   text;
  v_id      uuid;
begin
  if v_org is null then
    raise exception 'only a member of an organisation may issue an invitation'
      using errcode = 'insufficient_privilege';
  end if;

  -- §11: read_only and cancelled mean nothing is editable, and issuing an
  -- invitation is a write like any other.
  if not app.org_is_writable() then
    raise exception 'this organisation may not be written to'
      using errcode = 'insufficient_privilege';
  end if;

  -- An invitation is redeemed by the address it was sent to and by nothing else
  -- (see accept_invitation below), so an invitation with no address could never
  -- be redeemed by anybody. Refusing here rather than at redemption means the
  -- office finds out while it is still looking at the screen.
  if v_email = '' then
    raise exception 'an invitation must name the email address that will redeem it'
      using errcode = 'check_violation';
  end if;

  -- A portal invitation is a property invitation by construction; an office
  -- invitation is about whichever product the hire is being brought in for.
  v_product := coalesce(app.invitation_product(p_role), p_product);

  if not app.can_reach_invitation(p_role, v_product) then
    raise exception 'you may not issue a % invitation here', p_role
      using errcode = 'insufficient_privilege';
  end if;

  if not app.invitation_link_valid(p_role, p_linked_entity_id, v_product) then
    raise exception 'this invitation does not point at a record you may reach'
      using errcode = 'insufficient_privilege';
  end if;

  -- A bearer credential with no meaningful expiry is a standing key. The floor
  -- is here because an invitation that expires before it can be read is a
  -- support ticket, not a security control.
  if p_expires_in is null
     or p_expires_in < interval '1 hour'
     or p_expires_in > interval '30 days' then
    raise exception 'an invitation lasts between an hour and thirty days'
      using errcode = 'check_violation';
  end if;

  v_token := replace(gen_random_uuid()::text, '-', '')
          || replace(gen_random_uuid()::text, '-', '');

  insert into public.invitations
    (org_id, email, phone, role, product, linked_entity_id, token_hash, expires_at)
  values (
    v_org,
    v_email,
    v_phone,
    p_role,
    v_product,
    p_linked_entity_id,
    encode(sha256(convert_to(v_token, 'utf8')), 'hex'),
    now() + p_expires_in
  )
  returning id into v_id;

  -- invited_by is not named above: public.stamp_actor_column() sets it from the
  -- session, and refuses a value the session did not earn.
  return query select v_id, v_token;
end
$fn$;

revoke all on function public.create_invitation(
  public.invitation_role, text, public.product, uuid, text, interval
) from public, anon;
grant execute on function public.create_invitation(
  public.invitation_role, text, public.product, uuid, text, interval
) to authenticated, service_role;

-- ── accepting an invitation is how membership is created ────────────────────
--
-- The one writer of public.users, and the counterpart to the missing insert
-- policy above. This function takes the token, not an org_id, and derives
-- everything else from the invitation row.
--
-- Presenting the token used to be the whole of the invitee's consent, on the
-- reasoning that the token had gone to the address the invitation names and
-- nowhere else. Both halves of that turned out to be assumptions rather than
-- controls: the inviter chose the token hash, so the inviter held the token, and
-- nothing here ever compared the redeeming identity to the address. It is now
-- two things — holding the token AND being the address — and the checks are
-- below.
--
-- Step 2 calls this from a server action holding the service role key:
--
--   select public.accept_invitation(<sha256 of the token>, <auth.users id>, <display name>)
--
-- It returns the organisation the identity now belongs to. It is not reachable
-- from a browser token: the grant is service_role only and the guard below
-- refuses a client role even if that grant is ever widened.
create or replace function public.accept_invitation(
  p_token_hash text,
  p_user_id    uuid,
  p_name       text default null
) returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_inv        public.invitations;
  v_auth_email text;
  v_holder     uuid;
begin
  if coalesce(auth.role(), '') in ('anon', 'authenticated')
     or current_user in ('anon', 'authenticated') then
    raise exception 'accept_invitation runs server-side, never from a client token'
      using errcode = 'insufficient_privilege';
  end if;

  if p_token_hash is null or btrim(p_token_hash) = '' or p_user_id is null then
    raise exception 'accept_invitation needs a token and an identity'
      using errcode = 'check_violation';
  end if;

  -- The row lock is what stops one token being redeemed twice concurrently and
  -- minting two memberships from a single invitation.
  select * into v_inv
    from public.invitations i
   where i.token_hash = p_token_hash
     and i.accepted_at is null
     and i.revoked_at is null
     and i.expires_at > now()
     for update;

  if v_inv.id is null then
    raise exception 'no open invitation for that token'
      using errcode = 'invalid_authorization_specification';
  end if;

  select au.email into v_auth_email from auth.users au where au.id = p_user_id;
  if not found then
    raise exception 'no such identity %', p_user_id using errcode = 'foreign_key_violation';
  end if;

  -- ── redemption binds to the invited identity (R5-1c) ──────────────────────
  --
  -- This function used to relate the redeeming user to the invitation in no way
  -- at all: it matched a token and wrote whatever identity it was handed. Every
  -- other control in this file assumed the token had reached the person the
  -- invitation names, and nothing checked it — so the person who ISSUED the
  -- invitation, who under the old grant also chose its token, redeemed it as
  -- themselves and arrived holding the addressee's identity.
  --
  -- Holding the token is now half the consent and being the addressee is the
  -- other half. Case-insensitively, because an email address is not
  -- case-sensitive in the half that matters here and neither the office typing
  -- it nor the identity provider normalises it the same way; btrim for the same
  -- reason.
  --
  -- An invitation carrying no email cannot be bound to anybody and is refused
  -- rather than admitted. public.create_invitation() will not mint one; a row
  -- written directly under service_role still can, and that is precisely the
  -- case this branch exists for. Phone-only redemption would need a
  -- verified-phone binding, which is a decision about the auth provider and not
  -- one to make silently here.
  if v_inv.email is null or btrim(v_inv.email) = '' then
    raise exception 'this invitation names no email address, so nothing can be bound to it'
      using errcode = 'invalid_authorization_specification';
  end if;

  if v_auth_email is null
     or lower(btrim(v_auth_email)) <> lower(btrim(v_inv.email)) then
    raise exception 'this invitation was addressed to somebody else'
      using errcode = 'invalid_authorization_specification';
  end if;

  -- ── redemption respects the subscription lock (R5-6) ──────────────────────
  --
  -- §11: read_only and cancelled mean nothing is editable. Redemption writes a
  -- users row or a portal_user_id, so it is a write like every other and stops
  -- with them. app.org_is_writable() is no use here — it resolves the caller
  -- from auth.uid(), and this function runs under service_role with no user —
  -- so the organisation named on the invitation is read directly.
  if not exists (
    select 1 from public.organizations o
     where o.id = v_inv.org_id
       and o.subscription_status not in ('read_only', 'cancelled')
  ) then
    raise exception 'this organisation may not be written to'
      using errcode = 'insufficient_privilege';
  end if;

  -- A portal invitation is a write against a PRODUCT, so the product's own lock
  -- applies too, exactly as app.product_is_writable() applies it everywhere else.
  if app.invitation_product(v_inv.role) is not null and not exists (
    select 1 from public.org_products op
     where op.org_id = v_inv.org_id
       and op.product = app.invitation_product(v_inv.role)
       and op.status not in ('read_only', 'cancelled')
  ) then
    raise exception 'this product may not be written to'
      using errcode = 'insufficient_privilege';
  end if;

  if v_inv.role in ('manager', 'staff') then
    insert into public.users (id, org_id, name, email, phone)
    values (
      p_user_id,
      v_inv.org_id,
      coalesce(nullif(btrim(p_name), ''), v_inv.email, v_inv.phone, 'New member'),
      v_inv.email,
      v_inv.phone
    )
    on conflict (id) do nothing;

    -- An identity that already works for another office cannot be pulled into
    -- this one by redeeming a token: users.org_id is single-valued, and the
    -- conflict clause above would otherwise silently report success.
    if not exists (
      select 1 from public.users u where u.id = p_user_id and u.org_id = v_inv.org_id
    ) then
      raise exception 'identity % already belongs to another organisation', p_user_id
        using errcode = 'unique_violation';
    end if;

    -- No role row is created here on purpose. invitations carries no product
    -- column, so which product the new colleague works on is a separate,
    -- explicit decision made on the team screen under the per-product ladder in
    -- user_product_roles. Until it is made they can sign in and reach nothing.

  -- ── a live portal identity is never repointed by accepting a token ────────
  --
  -- The two branches below used to be an unconditional UPDATE, and that is what
  -- made the seizure SILENT rather than merely possible. owners.portal_user_id
  -- carries a unique index per organisation, so writing a new identity onto a
  -- landlord who already had one does not fail and does not warn — it EVICTS
  -- them. The real landlord's next sign-in opened a portal with 0 buildings, 0
  -- income and their own owners row returning nothing, and no error was raised
  -- to anybody at any point.
  --
  -- Re-pointing a live portal identity is a real operation the office needs —
  -- an heir takes over, a tenant changes their email — and it is an explicit
  -- revoke-then-reinvite: clear portal_user_id under service_role, deliberately,
  -- with the audit trigger on owners and tenants recording it, and then issue a
  -- fresh invitation. It is never a side effect of somebody accepting a token.
  --
  -- Redeeming onto the identity that is already there is allowed and is a no-op:
  -- the same person clicking the link twice, or an invitation issued and
  -- redeemed again after a sign-in problem, is not the case this guards.
  elsif v_inv.role = 'owner_portal' then
    select o.portal_user_id into v_holder
      from public.owners o
     where o.id = v_inv.linked_entity_id
       and o.org_id = v_inv.org_id
       and o.deleted_at is null
       for update;
    if not found then
      raise exception 'the landlord this invitation points at is gone'
        using errcode = 'foreign_key_violation';
    end if;
    if v_holder is not null and v_holder <> p_user_id then
      raise exception 'this landlord already has a portal identity; revoke it before re-inviting'
        using errcode = 'unique_violation';
    end if;

    update public.owners
       set portal_user_id = p_user_id
     where id = v_inv.linked_entity_id;

  else
    select t.portal_user_id into v_holder
      from public.tenants t
     where t.id = v_inv.linked_entity_id
       and t.org_id = v_inv.org_id
       and t.deleted_at is null
       for update;
    if not found then
      raise exception 'the tenant this invitation points at is gone'
        using errcode = 'foreign_key_violation';
    end if;
    if v_holder is not null and v_holder <> p_user_id then
      raise exception 'this tenant already has a portal identity; revoke it before re-inviting'
        using errcode = 'unique_violation';
    end if;

    update public.tenants
       set portal_user_id = p_user_id
     where id = v_inv.linked_entity_id;
  end if;

  update public.invitations set accepted_at = now() where id = v_inv.id;

  return v_inv.org_id;
end
$fn$;

revoke all on function public.accept_invitation(text, uuid, text) from public, anon, authenticated;
grant execute on function public.accept_invitation(text, uuid, text) to service_role;

-- ── audit_log ───────────────────────────────────────────────────────────────
-- Append only. There is no update policy and no delete policy anywhere in this
-- file, and none should ever be added: a row that can be rewritten is not
-- evidence (§14 rule 6).

-- An audit row is a copy of the row it witnessed. The triggers below put the
-- whole of contracts, cheques, payments and expenses into before_json and
-- after_json, permanently, so reading this table through the ORG-WIDE ladder
-- handed every entity in the office to anyone who ranked manager on any
-- product: a ('school', 'manager') with no property role read every expense
-- vendor and amount, every contract's rent and deposit and every cheque number
-- and bank — all of which the base tables deny them, and expenses §2 keeps out
-- of Staff entirely.
--
-- So the audit row is gated by the ladder of the thing it is about. The map is
-- deliberately closed: an entity_type that is not listed is readable by nobody
-- holding a client token, because the next product's tables must be added here
-- before its audit rows become visible, and defaulting to the shared ladder is
-- exactly the hole this closes.
--
-- ── the rule, stated once, because four entries broke it (R6-1, R6-3) ───────
--
--   AN AUDIT ROW IS READABLE BY EXACTLY THE ACTORS WHO MAY READ THE ROW IT
--   WITNESSES.
--
-- Four entries were gated by a LADDER THAT NO LONGER MATCHED THEIR BASE TABLE,
-- and the way the first of them broke is worth recording, because it is how the
-- other three would have broken in turn:
--
--   'invitations' sat in the org-manager branch below while round 5 moved the
--   invitations TABLE onto app.can_reach_invitation(role, product) — the
--   property ladder for a portal invitation, the product's own manager or the
--   org owner for an office one. The same round added invitations to the audit
--   trigger set, so a table that had no trail last round acquired one, gated by
--   precisely the ladder that round had just removed from it. A
--   ('daycare', 'manager') read 0 rows from invitations, owners, tenants,
--   owners_sensitive and tenants_internal, then read the trail instead and got a
--   landlord's and a tenant's email, phone, role and linked_entity_id — which
--   names which customer each portal identity belongs to. Not an escalation: a
--   straight §4/§15 cross-product disclosure, through the copy rather than the
--   original.
--
-- The other three carried no trigger yet, so nothing leaked — they were the same
-- defect waiting for the day somebody adds one, exactly as round 5 did here:
--
--   notifications           audit admitted every org manager; the base table
--                           admits user_id = auth.uid() and nobody else, and the
--                           whole argument above notifications_self_select is
--                           that a notification is addressed to ONE person.
--   payment_webhook_events  audit admitted a property manager; the base table is
--                           ORG OWNER ONLY, because payload_json is whatever the
--                           provider sent — payer name, card metadata, billing
--                           address — and §8.5.1 puts the gateway behind the
--                           Owner alone.
--   user_product_roles      audit admitted any org manager, on every row; the
--                           base table admits that PRODUCT's manager, the org
--                           owner, or the row's own subject (R5-5).
--
-- Two of those ladders cannot be decided from entity_type alone: they depend on
-- WHICH invitation and WHICH product's role. So the whole witnessed row is
-- passed in and the BASE TABLE'S OWN HELPER is called on it, rather than the
-- base table's rule being restated here in a second dialect that can drift out
-- of step a third time. app.record_audit_row() copies the row verbatim into
-- after_json (before_json on a delete), so the columns those helpers need are
-- always present.
--
-- The enum casts below are total in practice and are meant to fail loudly if
-- they ever stop being: `authenticated` holds no insert grant on audit_log at
-- the foot of this file, so app.record_audit_row() — which reads the columns
-- off an enum-typed row — is the only writer of these two entity_types that a
-- client can provoke. A malformed payload from a future service_role writer
-- raises here instead of quietly widening the branch to everybody, which is the
-- correct direction for a gate.
--
-- p_row is null for an audit row that carries no copy of anything (a platform
-- action, a support session). Those never name a base table, so they fall past
-- these two branches; a row that DOES name one of the two and carries no
-- payload is unreadable, because there is nothing to test the ladder against.
drop policy if exists audit_log_manager_select on public.audit_log;
drop function if exists app.can_read_audit_entity(text);

create or replace function app.can_read_audit_entity(
  p_entity_type text,
  p_row         jsonb
) returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select case
    when p_entity_type in (
      'owners', 'tenants', 'buildings', 'building_owners', 'units', 'contracts',
      'cheques', 'rent_charges', 'payments', 'expenses', 'utility_bills',
      'maintenance_requests', 'documents'
    ) then app.has_product_role('property', 'manager')

    -- Gateway credentials, the events that gateway sends, and Lucent's own
    -- billing are the owner's surface on the base tables (§8.5.1, §2), and a
    -- copy of the row is still the row.
    when p_entity_type in (
      'payment_gateway_connections', 'payment_webhook_events',
      'subscription_invoices', 'subscription_invoice_lines',
      'unit_count_snapshots'
    ) then app.has_org_role('owner')

    -- The row-dependent ladders, each delegating to the same helper its base
    -- table's SELECT policy calls.
    when p_entity_type = 'invitations' then
      p_row is not null
      and app.can_reach_invitation(
            (p_row ->> 'role')::public.invitation_role,
            (p_row ->> 'product')::public.product
          )

    when p_entity_type = 'user_product_roles' then
      p_row is not null
      and app.can_read_product_roles((p_row ->> 'product')::public.product)

    -- ── where the trail is NARROWER than the base table, deliberately ────────
    --
    -- Two of these base tables hand a row to its own SUBJECT and to nobody else
    -- below the manager rung: user_product_roles_self_select gives you sight of
    -- your own role, notifications_self_select gives you your own notifications.
    -- Read as "exactly the actors who may read the row", that would put a slice
    -- of audit_log in front of every member of the office — and it did: with the
    -- subject admitted, a property STAFF member read the audit row of their own
    -- role grant, and a user whose one role was ('gym', 'owner') on a product the
    -- office has not bought — who ranks as nothing, holds no credential anywhere,
    -- and is the subject of the whole cross-product suite — read one out of
    -- audit_log. Both are surfaces the role ladder has asserted closed since
    -- round 1.
    --
    -- The rule this function enforces is a CEILING, not an equality: an audit row
    -- may never be readable by somebody the witnessed row is not. Narrower is
    -- always safe, and it is right here — audit_log is §14 rule 6's record of
    -- what the OFFICE did, held for the office to inspect and to prove things
    -- with. It is not a per-person feed, and nobody loses anything they need:
    -- the current row is still theirs to read on the base table.
    --
    -- So user_product_roles above stops at app.can_read_product_roles(), which
    -- is that product's managers and the org owner, and notifications is closed
    -- outright rather than left to fall through to the org-manager branch below,
    -- which is what it used to do (R6-3). It carries no trigger today; the entry
    -- is here so that adding one is not the day this reopens.
    when p_entity_type = 'notifications' then false

    -- Shared across products (§4): the organisation, its people and its
    -- settings. 'organization' is what app.begin_support_session records.
    when p_entity_type in (
      'organization', 'organizations', 'org_settings', 'org_products', 'users'
    ) then app.has_org_role('manager')

    else false
  end
$fn$;

create policy audit_log_manager_select on public.audit_log
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.can_read_audit_entity(entity_type, coalesce(after_json, before_json))
  );

-- ── the gate cannot stand outside the thing it gates ────────────────────────
--
-- §11 and threat model 6 above: for CUSTOMER DATA a platform admin must first
-- open a time-boxed support session with a stated reason, which writes the
-- audit_log row before any row can be read. No audit row, no access — the
-- logging is the gate.
--
-- And then this policy read `using (app.is_platform_admin())`, unscoped by
-- organisation and gated on nothing, while every other customer table in this
-- file is gated on app.has_support_session(). That was survivable while the
-- table held whatever the application remembered to insert. It stopped being
-- survivable when the round-3 triggers made audit_log a VERBATIM COPY of
-- contracts, cheques, payments and expenses in before_json and after_json: the
-- gate table became the data. A platform admin with no session read 25 rows
-- across three unrelated organisations — cheque numbers, banks, amounts, rents,
-- deposits — while `select count(*) where action = 'platform_support_session_started'`
-- returned 0. Every customer whose records were read has a log that says nobody
-- looked.
--
-- So the customer's records need the session here too, exactly as they do on
-- owners, contracts, cheques and the rest. What stays open without one is
-- Lucent's own level-1 surface: an audit row is only a copy of a customer row
-- when entity_type NAMES A CUSTOMER TABLE, and that is read from the catalogue
-- rather than from a list, so the day the next product creates its tables their
-- trail closes with them instead of on the day somebody remembers to edit this
-- file. An entity_type naming no table — a platform action, a support session,
-- a domain event — carries no copy of anything and is Lucent's own record of
-- what Lucent did.
create or replace function app.audit_row_is_customer_data(p_entity_type text)
  returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select exists (
    select 1
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind in ('r', 'p')
       and c.relname = p_entity_type
  )
$fn$;

drop policy if exists audit_log_platform_select on public.audit_log;
create policy audit_log_platform_select on public.audit_log
  for select to authenticated
  using (
    app.is_platform_admin()
    and (
      app.has_support_session(org_id)
      or not app.audit_row_is_customer_data(entity_type)
    )
  );

-- No client writes it either. A staff member inserted a fabricated
-- 'payment.deleted' row with a spoofed IP address and a null actor, and a
-- platform admin minted the 'platform_support_session_started' row directly —
-- which is the gate on all customer data — bypassing the stated reason that
-- app.begin_support_session demands. A log anyone can write proves nothing,
-- and §14 rule 6 exists so these offices can prove what happened. authenticated
-- holds no insert grant at the foot of this file; the only writers left are
-- service_role and the definer functions below.
--
-- `to public` rather than `to authenticated` so that app.begin_support_session
-- and app.record_audit_row, which run security definer as the table owner, still
-- pass a check in an environment where the owner does not bypass row security.
-- anon cannot reach it: anon holds no grant here.
--
-- The first branch used to read a GUC — current_setting('app.audit_trigger') —
-- that the trigger raised while it wrote. Any client can set that GUC with
-- set_config, so it was a password written in the source. Nothing could forge
-- an audit row with it today, because authenticated holds no insert grant, but
-- it sat one `grant insert` away from being a forgery key for
-- 'platform_support_session_started', which is the gate on every cross-org read
-- in this file.
--
-- What replaces it cannot be asserted by a session: being the role that owns
-- the table. current_user inside a SECURITY DEFINER function is the function's
-- owner, and no PostgREST role can `set role` to it — anon, authenticated and
-- service_role are all NOLOGIN NOINHERIT and none is a member of the owner.
create or replace function app.acting_as_table_owner(p_table regclass) returns boolean
language sql
stable
set search_path = pg_catalog, pg_temp
as $fn$
  select current_user = (
    select r.rolname
      from pg_catalog.pg_class c
      join pg_catalog.pg_roles r on r.oid = c.relowner
     where c.oid = p_table
  )
$fn$;

drop policy if exists audit_log_actor_insert on public.audit_log;
create policy audit_log_actor_insert on public.audit_log
  for insert to public
  with check (
    app.acting_as_table_owner('public.audit_log'::regclass)
    or (
      (user_id is null or user_id = auth.uid())
      and (
        org_id = app.current_org_id()
        or org_id in (select app.portal_org_ids())
        or app.is_platform_admin()
      )
    )
  );

-- The policy above no longer names it, so the GUC-reading version goes rather
-- than staying behind as something a later policy could pick up again.
drop function if exists app.in_audit_trigger();

-- ── the audit trail itself (§14 rule 6) ─────────────────────────────────────
--
-- "Audit log on every create, update, delete of contracts, cheques, payments
-- and expenses." Nothing wrote those rows: the table held only whatever the
-- application remembered to insert, which was nothing at all, and the one
-- writer that existed was the client. These triggers are the other half of the
-- rule — they run under definer rights on the four tables §14 names, and they
-- record the row as it was and as it became.
--
-- ── where ip_address and user_agent come from (§15) ─────────────────────────
--
-- Both columns sat at 0 of 17 rows: nothing supplied them and nothing in the
-- database could invent them. They are populated here from the request headers
-- PostgREST publishes as the `request.headers` setting, which is the only
-- request context a policy or a trigger ever sees.
--
-- The contract, so that NULL means one thing and not two: a NULL address or
-- user agent means the write did not arrive over HTTP through the API gateway
-- — a cron job, the seed, a migration, a psql session. It never means "an HTTP
-- request whose metadata we forgot to record". Anything reaching the database
-- another way (a direct connection from a server action using a pooled client
-- rather than PostgREST) must set request.headers itself, transaction-locally,
-- to keep that promise true.
--
-- user_agent is client-controlled by nature and is evidence of what the client
-- SAID, never of who it was. The address is taken from the gateway's own
-- x-real-ip / x-forwarded-for, which the client cannot set from outside it.
create or replace function app.request_ip() returns inet
language plpgsql
stable
set search_path = public, pg_temp
as $fn$
declare
  v_headers jsonb;
  v_raw     text;
begin
  v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  if v_headers is null then
    return null;
  end if;

  v_raw := btrim(split_part(
    coalesce(v_headers ->> 'x-real-ip', v_headers ->> 'x-forwarded-for', ''), ',', 1
  ));
  if v_raw = '' then
    return null;
  end if;

  return v_raw::inet;
exception
  -- A malformed or absent header records no address. It must never fail the
  -- write it is only there to witness.
  when others then
    return null;
end
$fn$;

create or replace function app.request_user_agent() returns text
language plpgsql
stable
set search_path = public, pg_temp
as $fn$
declare
  v_headers jsonb;
begin
  v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  return left(v_headers ->> 'user-agent', 500);
exception
  when others then
    return null;
end
$fn$;

-- The trigger no longer announces itself with a GUC any client could set. It
-- runs security definer as the owner of audit_log, and that is what
-- app.acting_as_table_owner() above recognises.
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

-- ── which tables carry the trail, and why three were added ──────────────────
--
-- §14 rule 6 names contracts, cheques, payments and expenses — the money — and
-- that is where this list started. The portal-identity seizure then ran end to
-- end across owners, tenants and invitations and left ZERO rows in the evidence
-- table: an invitation was minted, a landlord's portal_user_id was overwritten,
-- the real landlord was evicted, and afterwards nothing anywhere in this
-- database said any of it had happened. The office could not have found out, and
-- could not have proved it afterwards if they had.
--
-- So the identity tables join the money tables. They are the three rows that
-- decide WHO SOMEBODY IS in this product — which landlord a portal identity
-- belongs to, which tenant, and who was invited to become either — and a change
-- to one of them is at least as worth witnessing as a change to a cheque.
--
-- What it costs, stated rather than discovered later: audit_log now holds copies
-- of owners and tenants rows, which carry civil_id, passport_number, bank_account
-- and iban. app.can_read_audit_entity() already gates 'owners' and 'tenants' on
-- the property MANAGER ladder, which is the same rung owners_sensitive and
-- tenants_sensitive hand those columns back on, so the trail exposes them to
-- nobody the base tables do not. token_hash is redacted in the trigger above.
--
-- ── and user_product_roles, because an argument above depends on it (R6-7) ───
--
-- R5-1b took `or app.has_org_role('owner')` off the portal invitation path, and
-- the reason that narrowing was safe to make is written above
-- app.can_reach_portal_invitation(): the org owner still has a recovery route
-- into the property product — grant themselves ('property', 'manager') — and
-- that route was described as running in the open, on a table that carries an
-- audit trigger. It did not carry one. The recovery path from ZERO property
-- authority to full property authority, which is the exact move R5-1b forces an
-- org owner to make in daylight, left no record anywhere that it had happened.
--
-- A role grant belongs in this list on its own merits anyway. It is the third
-- kind of row that decides WHO SOMEBODY IS — the money tables record what was
-- done, owners/tenants/invitations record which customer an identity belongs
-- to, and this one records what an identity is allowed to do.
--
-- app.can_read_audit_entity() gates the resulting rows on
-- app.can_read_product_roles(product) or the row's own subject, which is what
-- the base table admits (R6-3). That had to be true BEFORE this trigger was
-- added: adding a trail to a table whose audit ladder is wider than its own is
-- how R6-1 happened, and doing it in the other order would have armed the same
-- defect a second time in the same file.
do $do$
declare
  v_table  text;
  v_tables text[] := array[
    'contracts', 'cheques', 'payments', 'expenses',
    'owners', 'tenants', 'invitations', 'user_product_roles'
  ];
begin
  foreach v_table in array v_tables loop
    execute format('drop trigger if exists %I on public.%I',
                   v_table || '_audit', v_table);
    execute format(
      'create trigger %I after insert or update or delete on public.%I
         for each row execute function app.record_audit_row()',
      v_table || '_audit', v_table
    );
  end loop;
end
$do$;

-- ── notifications ───────────────────────────────────────────────────────────

drop policy if exists notifications_self_select on public.notifications;
create policy notifications_self_select on public.notifications
  for select to authenticated
  using (user_id = auth.uid() and org_id = app.current_org_id());

-- Self-addressed only, and that is the whole of it.
--
-- A notification is the one channel inside this product that arrives unasked, in
-- the office's own branding, in the app the recipient already trusts — which is
-- what makes it worth abusing. Any member could address any colleague, and a
-- DAYCARE staff member sent the property Owner "Action required: confirm your
-- bank details" with a link of their choosing. Nothing about that write was
-- anomalous: same organisation, valid addressee, subscription live.
--
-- Constraining who may address whom is not enough on its own, because the
-- interesting sender and the interesting recipient are colleagues by definition.
-- So no client token addresses anybody but itself. Everything a person is
-- legitimately told by the product — a cheque falling due, a request assigned, a
-- contract expiring (§14 rule 11) — is generated by the office's own server-side
-- code under service_role, which is unaffected, and none of it originates in a
-- browser. The self-insert stays because writing yourself a reminder can phish
-- nobody.
--
-- app.org_is_writable(), like every other insert in this file: a read_only or
-- cancelled organisation writes nothing at all.
drop policy if exists notifications_member_insert on public.notifications;
create policy notifications_member_insert on public.notifications
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.is_org_member()
    and app.org_is_writable()
    and user_id = auth.uid()
    and app.parent_in_current_org('user', user_id)
  );

-- The twins of the insert above, and they carried no subscription lock. §11 is
-- "data fully visible, nothing editable": in a read_only organisation a user
-- rewrote the title and body of a notification the office had sent them, and
-- then deleted their whole notification history. A cancelled organisation could
-- delete too. Marking a notification read is an edit like any other and stops
-- with everything else; the sign-in path and the scheduled digests run under
-- service_role and are unaffected.
drop policy if exists notifications_self_update on public.notifications;
create policy notifications_self_update on public.notifications
  for update to authenticated
  using (user_id = auth.uid() and org_id = app.current_org_id() and app.org_is_writable())
  with check (user_id = auth.uid() and org_id = app.current_org_id() and app.org_is_writable());

drop policy if exists notifications_self_delete on public.notifications;
create policy notifications_self_delete on public.notifications
  for delete to authenticated
  using (user_id = auth.uid() and org_id = app.current_org_id() and app.org_is_writable());

-- ═══════════════════════════════════════════════════════════════════════════
--  PROPERTY TABLES (product = 'property')
--
--  Read  : staff and above, own org, soft-deleted rows hidden below manager.
--  Write : staff may insert and correct; only manager and owner may set or
--          clear deleted_at, which is what "staff cannot delete" means when
--          nothing is ever hard-deleted (§7).
--  No DELETE policy exists on any financial or identity table. Purging after
--  the 90-day retention window in §11 is a service_role job.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── owners ──────────────────────────────────────────────────────────────────

drop policy if exists owners_staff_select on public.owners;
create policy owners_staff_select on public.owners
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
    and (deleted_at is null or app.has_product_role('property', 'manager'))
  );

drop policy if exists owners_portal_select on public.owners;
create policy owners_portal_select on public.owners
  for select to authenticated
  using (id in (select app.owner_ids_for_current_user()));

drop policy if exists owners_platform_select on public.owners;
create policy owners_platform_select on public.owners
  for select to authenticated
  using (app.has_support_session(org_id));

drop policy if exists owners_staff_insert on public.owners;
create policy owners_staff_insert on public.owners
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and deleted_at is null
  );

-- ── why the ladder is repeated in the WITH CHECK, at this and nine other
--    staff updates below (R6-6) ─────────────────────────────────────────────
--
-- Every *_staff_update policy in this file used to carry
-- app.can_write_product('property', 'staff') in its USING clause and drop it
-- from its WITH CHECK. No exploit was constructible: USING decides which rows
-- the statement may touch and runs first, so a caller who fails the ladder
-- selects nothing and never reaches the CHECK, and the predicate is
-- session-scoped rather than row-scoped, so it cannot differ between the two
-- halves for one statement.
--
-- It is repaired anyway, at all ten sites, because "the CHECK is unreachable
-- while the USING holds" is a statement about the OTHER policies on the table,
-- not about this one. Policies are permissive and OR together: the day any
-- policy admits a row this one's USING would have refused — a portal policy, a
-- workflow policy, a policy a later product adds — the WITH CHECK is what
-- decides what that row may become, and a CHECK weaker than its own USING
-- silently becomes the widest write path on the table. Making each WITH CHECK
-- at least as strong as its USING costs one conjunct and removes the
-- dependency on a reading of every other policy that will ever exist here.
drop policy if exists owners_staff_update on public.owners;
create policy owners_staff_update on public.owners
  for update to authenticated
  using (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and deleted_at is null
  )
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and deleted_at is null
  );

drop policy if exists owners_manager_update on public.owners;
create policy owners_manager_update on public.owners
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (org_id = app.current_org_id() and app.can_write_product('property', 'manager'));

-- ── tenants ─────────────────────────────────────────────────────────────────
-- Landlords deliberately get no policy here. §9 shows them who is renting
-- their units, but a tenant row carries civil ID, passport and employer, and a
-- policy cannot hide a column — the name reaches the landlord through
-- owner_portal_units in 0007 instead (§15, PII minimisation).

drop policy if exists tenants_staff_select on public.tenants;
create policy tenants_staff_select on public.tenants
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
    and (deleted_at is null or app.has_product_role('property', 'manager'))
  );

drop policy if exists tenants_portal_select on public.tenants;
create policy tenants_portal_select on public.tenants
  for select to authenticated
  using (id in (select app.tenant_ids_for_current_user()));

drop policy if exists tenants_platform_select on public.tenants;
create policy tenants_platform_select on public.tenants
  for select to authenticated
  using (app.has_support_session(org_id));

drop policy if exists tenants_staff_insert on public.tenants;
create policy tenants_staff_insert on public.tenants
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and deleted_at is null
  );

drop policy if exists tenants_staff_update on public.tenants;
create policy tenants_staff_update on public.tenants
  for update to authenticated
  using (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and deleted_at is null
  )
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and deleted_at is null
  );

drop policy if exists tenants_manager_update on public.tenants;
create policy tenants_manager_update on public.tenants
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (org_id = app.current_org_id() and app.can_write_product('property', 'manager'));

-- ── buildings ───────────────────────────────────────────────────────────────

drop policy if exists buildings_staff_select on public.buildings;
create policy buildings_staff_select on public.buildings
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
    and (deleted_at is null or app.has_product_role('property', 'manager'))
  );

drop policy if exists buildings_owner_portal_select on public.buildings;
create policy buildings_owner_portal_select on public.buildings
  for select to authenticated
  using (id in (select app.owned_building_ids()) and deleted_at is null);

drop policy if exists buildings_tenant_portal_select on public.buildings;
create policy buildings_tenant_portal_select on public.buildings
  for select to authenticated
  using (id in (select app.tenant_building_ids()) and deleted_at is null);

drop policy if exists buildings_platform_select on public.buildings;
create policy buildings_platform_select on public.buildings
  for select to authenticated
  using (app.has_support_session(org_id));

drop policy if exists buildings_staff_insert on public.buildings;
create policy buildings_staff_insert on public.buildings
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and deleted_at is null
  );

drop policy if exists buildings_staff_update on public.buildings;
create policy buildings_staff_update on public.buildings
  for update to authenticated
  using (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and deleted_at is null
  )
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and deleted_at is null
  );

drop policy if exists buildings_manager_update on public.buildings;
create policy buildings_manager_update on public.buildings
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (org_id = app.current_org_id() and app.can_write_product('property', 'manager'));

-- ── building_owners ─────────────────────────────────────────────────────────
-- §9 makes shares editable by Owner and Manager only. A landlord sees their
-- own share and not their co-owners' — a family split is not the office's to
-- publish.

drop policy if exists building_owners_staff_select on public.building_owners;
create policy building_owners_staff_select on public.building_owners
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_product_role('property', 'staff'));

drop policy if exists building_owners_portal_select on public.building_owners;
create policy building_owners_portal_select on public.building_owners
  for select to authenticated
  using (owner_id in (select app.owner_ids_for_current_user()));

drop policy if exists building_owners_platform_select on public.building_owners;
create policy building_owners_platform_select on public.building_owners
  for select to authenticated
  using (app.has_support_session(org_id));

drop policy if exists building_owners_manager_insert on public.building_owners;
create policy building_owners_manager_insert on public.building_owners
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and app.parent_in_current_org('building', building_id)
    and app.parent_in_current_org('owner', owner_id)
  );

drop policy if exists building_owners_manager_update on public.building_owners;
create policy building_owners_manager_update on public.building_owners
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and app.parent_in_current_org('building', building_id)
    and app.parent_in_current_org('owner', owner_id)
  );

-- The only hard delete allowed on property data: a mistyped share has no
-- history worth keeping, and the deferred sum-to-100 trigger still guards the
-- result. An ownership that genuinely ended is closed with ended_at instead.
drop policy if exists building_owners_manager_delete on public.building_owners;
create policy building_owners_manager_delete on public.building_owners
  for delete to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'));

-- ── units ───────────────────────────────────────────────────────────────────

drop policy if exists units_staff_select on public.units;
create policy units_staff_select on public.units
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
    and (deleted_at is null or app.has_product_role('property', 'manager'))
  );

-- The documented exception to "no base-table money for a landlord". This policy
-- carries units.market_rent_baisa, which the share-adjustment note below would
-- otherwise forbid. It stays, deliberately: market rent is the asking price of
-- a unit the landlord owns, a fact about their own asset rather than a figure
-- of income or cost, and a part-owner reading it learns nothing about what the
-- building earned or what the co-owners were paid. It is the same reasoning
-- 0007 records for owner_portal_units.rent_baisa, which §9 asks for by name.
-- Every column here that IS income or cost — rent collected, charges
-- outstanding, expenses — lives on other tables, and a landlord has no policy
-- on any of them.
drop policy if exists units_owner_portal_select on public.units;
create policy units_owner_portal_select on public.units
  for select to authenticated
  using (building_id in (select app.owned_building_ids()) and deleted_at is null);

drop policy if exists units_tenant_portal_select on public.units;
create policy units_tenant_portal_select on public.units
  for select to authenticated
  using (id in (select app.tenant_unit_ids()) and deleted_at is null);

drop policy if exists units_platform_select on public.units;
create policy units_platform_select on public.units
  for select to authenticated
  using (app.has_support_session(org_id));

drop policy if exists units_staff_insert on public.units;
create policy units_staff_insert on public.units
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.parent_in_current_org('building', building_id)
    and deleted_at is null
  );

drop policy if exists units_staff_update on public.units;
create policy units_staff_update on public.units
  for update to authenticated
  using (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and deleted_at is null
  )
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.parent_in_current_org('building', building_id)
    and deleted_at is null
  );

drop policy if exists units_manager_update on public.units;
create policy units_manager_update on public.units
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and app.parent_in_current_org('building', building_id)
  );

-- ── contracts ───────────────────────────────────────────────────────────────
-- Landlords have no policy here: a contract carries rent, deposit and
-- outstanding balance at 100%, and §9 forbids showing a part-owner the full
-- building's money. They read owner_portal_units in 0007 instead.

drop policy if exists contracts_staff_select on public.contracts;
create policy contracts_staff_select on public.contracts
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
    and (deleted_at is null or app.has_product_role('property', 'manager'))
  );

drop policy if exists contracts_tenant_portal_select on public.contracts;
create policy contracts_tenant_portal_select on public.contracts
  for select to authenticated
  using (id in (select app.tenant_contract_ids()));

drop policy if exists contracts_platform_select on public.contracts;
create policy contracts_platform_select on public.contracts
  for select to authenticated
  using (app.has_support_session(org_id));

drop policy if exists contracts_staff_insert on public.contracts;
create policy contracts_staff_insert on public.contracts
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.parent_in_current_org('unit', unit_id)
    and app.parent_in_current_org('tenant', tenant_id)
    and deleted_at is null
  );

drop policy if exists contracts_staff_update on public.contracts;
create policy contracts_staff_update on public.contracts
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
    and app.parent_in_current_org('tenant', tenant_id)
    and deleted_at is null
  );

drop policy if exists contracts_manager_update on public.contracts;
create policy contracts_manager_update on public.contracts
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and app.parent_in_current_org('unit', unit_id)
    and app.parent_in_current_org('tenant', tenant_id)
  );

-- ── cheques ─────────────────────────────────────────────────────────────────
-- §10 lists exactly what a tenant sees and cheques are not on it, so the
-- portals have no policy here.

drop policy if exists cheques_staff_select on public.cheques;
create policy cheques_staff_select on public.cheques
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
    and (deleted_at is null or app.has_product_role('property', 'manager'))
  );

drop policy if exists cheques_platform_select on public.cheques;
create policy cheques_platform_select on public.cheques
  for select to authenticated
  using (app.has_support_session(org_id));

drop policy if exists cheques_staff_insert on public.cheques;
create policy cheques_staff_insert on public.cheques
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.parent_in_current_org('contract', contract_id)
    and app.parent_in_current_org('cheque', replaced_by_cheque_id)
    and deleted_at is null
  );

drop policy if exists cheques_staff_update on public.cheques;
create policy cheques_staff_update on public.cheques
  for update to authenticated
  using (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and deleted_at is null
  )
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.parent_in_current_org('contract', contract_id)
    and app.parent_in_current_org('cheque', replaced_by_cheque_id)
    and deleted_at is null
  );

drop policy if exists cheques_manager_update on public.cheques;
create policy cheques_manager_update on public.cheques
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and app.parent_in_current_org('contract', contract_id)
    and app.parent_in_current_org('cheque', replaced_by_cheque_id)
  );

-- ── rent_charges ────────────────────────────────────────────────────────────

drop policy if exists rent_charges_staff_select on public.rent_charges;
create policy rent_charges_staff_select on public.rent_charges
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
    and (deleted_at is null or app.has_product_role('property', 'manager'))
  );

drop policy if exists rent_charges_tenant_portal_select on public.rent_charges;
create policy rent_charges_tenant_portal_select on public.rent_charges
  for select to authenticated
  using (contract_id in (select app.tenant_contract_ids()) and deleted_at is null);

drop policy if exists rent_charges_platform_select on public.rent_charges;
create policy rent_charges_platform_select on public.rent_charges
  for select to authenticated
  using (app.has_support_session(org_id));

drop policy if exists rent_charges_staff_insert on public.rent_charges;
create policy rent_charges_staff_insert on public.rent_charges
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.parent_in_current_org('contract', contract_id)
    and app.parent_in_current_org('cheque', cheque_id)
    and deleted_at is null
  );

drop policy if exists rent_charges_staff_update on public.rent_charges;
create policy rent_charges_staff_update on public.rent_charges
  for update to authenticated
  using (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and deleted_at is null
  )
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.parent_in_current_org('contract', contract_id)
    and app.parent_in_current_org('cheque', cheque_id)
    and deleted_at is null
  );

drop policy if exists rent_charges_manager_update on public.rent_charges;
create policy rent_charges_manager_update on public.rent_charges
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and app.parent_in_current_org('contract', contract_id)
    and app.parent_in_current_org('cheque', cheque_id)
  );

-- ── payments ────────────────────────────────────────────────────────────────
-- Recording money received is data entry, so staff may insert. Changing a
-- payment after the fact is not, so correcting one is a manager's job.

drop policy if exists payments_staff_select on public.payments;
create policy payments_staff_select on public.payments
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
    and (deleted_at is null or app.has_product_role('property', 'manager'))
  );

drop policy if exists payments_tenant_portal_select on public.payments;
create policy payments_tenant_portal_select on public.payments
  for select to authenticated
  using (contract_id in (select app.tenant_contract_ids()) and deleted_at is null);

drop policy if exists payments_platform_select on public.payments;
create policy payments_platform_select on public.payments
  for select to authenticated
  using (app.has_support_session(org_id));

drop policy if exists payments_staff_insert on public.payments;
create policy payments_staff_insert on public.payments
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.parent_in_current_org('contract', contract_id)
    and app.parent_in_current_org('rent_charge', rent_charge_id)
    and app.parent_in_current_org('cheque', cheque_id)
    and deleted_at is null
  );

drop policy if exists payments_manager_update on public.payments;
create policy payments_manager_update on public.payments
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and app.parent_in_current_org('contract', contract_id)
    and app.parent_in_current_org('rent_charge', rent_charge_id)
    and app.parent_in_current_org('cheque', cheque_id)
  );

-- ── expenses ────────────────────────────────────────────────────────────────
-- Manager and above only. An expense is a charge against a landlord's money
-- and it is the input to the management fee and the owner statement (§8.9),
-- which §2 puts outside a data-entry role. Landlords read the share-adjusted
-- owner_portal_expenses view, never these rows.

drop policy if exists expenses_manager_select on public.expenses;
create policy expenses_manager_select on public.expenses
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_product_role('property', 'manager'));

drop policy if exists expenses_platform_select on public.expenses;
create policy expenses_platform_select on public.expenses
  for select to authenticated
  using (app.has_support_session(org_id));

drop policy if exists expenses_manager_insert on public.expenses;
create policy expenses_manager_insert on public.expenses
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and app.parent_in_current_org('building', building_id)
    and app.parent_in_current_org('unit', unit_id)
    and deleted_at is null
  );

drop policy if exists expenses_manager_update on public.expenses;
create policy expenses_manager_update on public.expenses
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and app.parent_in_current_org('building', building_id)
    and app.parent_in_current_org('unit', unit_id)
  );

-- ── utility_bills ───────────────────────────────────────────────────────────

drop policy if exists utility_bills_staff_select on public.utility_bills;
create policy utility_bills_staff_select on public.utility_bills
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
    and (deleted_at is null or app.has_product_role('property', 'manager'))
  );

drop policy if exists utility_bills_tenant_portal_select on public.utility_bills;
create policy utility_bills_tenant_portal_select on public.utility_bills
  for select to authenticated
  using (
    deleted_at is null
    and app.tenant_can_read_utility_bill(unit_id, period_start, period_end)
  );

drop policy if exists utility_bills_platform_select on public.utility_bills;
create policy utility_bills_platform_select on public.utility_bills
  for select to authenticated
  using (app.has_support_session(org_id));

drop policy if exists utility_bills_staff_insert on public.utility_bills;
create policy utility_bills_staff_insert on public.utility_bills
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.parent_in_current_org('unit', unit_id)
    and deleted_at is null
  );

drop policy if exists utility_bills_staff_update on public.utility_bills;
create policy utility_bills_staff_update on public.utility_bills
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
    and deleted_at is null
  );

drop policy if exists utility_bills_manager_update on public.utility_bills;
create policy utility_bills_manager_update on public.utility_bills
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and app.parent_in_current_org('unit', unit_id)
  );

-- ── maintenance_requests ────────────────────────────────────────────────────
-- The one write a portal user is allowed (§10). A tenant may open a request
-- against their own unit and nothing else, cannot price it, cannot assign it,
-- and cannot touch it again once it is filed.

drop policy if exists maintenance_requests_staff_select on public.maintenance_requests;
create policy maintenance_requests_staff_select on public.maintenance_requests
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
    and (deleted_at is null or app.has_product_role('property', 'manager'))
  );

drop policy if exists maintenance_requests_tenant_portal_select on public.maintenance_requests;
create policy maintenance_requests_tenant_portal_select on public.maintenance_requests
  for select to authenticated
  using (
    tenant_id in (select app.tenant_ids_for_current_user())
    and deleted_at is null
  );

drop policy if exists maintenance_requests_platform_select on public.maintenance_requests;
create policy maintenance_requests_platform_select on public.maintenance_requests
  for select to authenticated
  using (app.has_support_session(org_id));

-- The three id tests below used to stand alone, and a person who rents from two
-- offices satisfied all three with parts of two different tenancies: their
-- tenant row in org A, their unit in org A, and org B's id in org_id. The row
-- landed in org B pointing at org A's unit and tenant, where org B's staff read
-- it and org A never saw it. Belonging to the caller is not the same question
-- as belonging together, so both are asked.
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

  -- The organisation is an argument here, which everywhere else in this file it
  -- is not. See app.caller_holds_org() for why, and why the answer is scoped to
  -- the caller rather than the grant being revoked.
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
    else
      raise exception 'row_entity_in_org: unknown kind %', p_kind;
  end case;

  return coalesce(v_ok, false);
end
$fn$;

-- A tenant may report a fault. Everything that follows from reporting one is the
-- office's to write, and a column grant cannot say so: staff and tenant are the
-- same database role, `authenticated`, so the split has to live in this policy.
--
-- Three fields were pinned and the rest of the workflow was not, so a tenant
-- filed a request that arrived already resolved, closed, vendor-attended and
-- billed to the landlord — in columns the office's own screens and the owner
-- statement (§8.9) treat as staff-written, and against a vendor the office had
-- never engaged. Every workflow column is pinned to its "just reported" value
-- now, so the row a tenant creates says only what §10 lets them say: which unit,
-- what is wrong, and how urgent it feels. photo_urls is pinned with them — an
-- attachment reaches the request through the upload path, which writes
-- server-side, never as a raw array of URLs the office and the landlord will
-- render from a client token.
drop policy if exists maintenance_requests_tenant_portal_insert on public.maintenance_requests;
create policy maintenance_requests_tenant_portal_insert on public.maintenance_requests
  for insert to authenticated
  with check (
    tenant_id in (select app.tenant_ids_for_current_user())
    and unit_id in (select app.tenant_unit_ids())
    and org_id in (select app.portal_org_ids())
    and app.row_entity_in_org('unit', unit_id, org_id)
    and app.row_entity_in_org('tenant', tenant_id, org_id)
    and app.portal_product_is_writable(org_id, 'property')
    and status = 'open'
    and cost_baisa = 0
    and assigned_to is null
    and vendor_name is null
    and vendor_phone is null
    and resolution_note is null
    and assigned_at is null
    and resolved_at is null
    and closed_at is null
    and billable_to = 'owner'
    and photo_urls = '{}'::text[]
    and deleted_at is null
  );

drop policy if exists maintenance_requests_staff_insert on public.maintenance_requests;
create policy maintenance_requests_staff_insert on public.maintenance_requests
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.parent_in_current_org('unit', unit_id)
    and app.parent_in_current_org('tenant', tenant_id)
    and deleted_at is null
  );

drop policy if exists maintenance_requests_staff_update on public.maintenance_requests;
create policy maintenance_requests_staff_update on public.maintenance_requests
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
    and app.parent_in_current_org('tenant', tenant_id)
    and deleted_at is null
  );

drop policy if exists maintenance_requests_manager_update on public.maintenance_requests;
create policy maintenance_requests_manager_update on public.maintenance_requests
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and app.parent_in_current_org('unit', unit_id)
    and app.parent_in_current_org('tenant', tenant_id)
  );

-- ── documents ───────────────────────────────────────────────────────────────
-- A document is private until the office shares it: both portal policies need
-- the visibility flag AND a reachable entity, so ticking the box on someone
-- else's contract still shows a portal user nothing.

drop policy if exists documents_staff_select on public.documents;
create policy documents_staff_select on public.documents
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
    and (deleted_at is null or app.has_product_role('property', 'manager'))
  );

drop policy if exists documents_tenant_portal_select on public.documents;
create policy documents_tenant_portal_select on public.documents
  for select to authenticated
  using (
    visible_to_tenant
    and deleted_at is null
    and app.document_visible_to_tenant(entity_type, entity_id)
  );

drop policy if exists documents_owner_portal_select on public.documents;
create policy documents_owner_portal_select on public.documents
  for select to authenticated
  using (
    visible_to_owner
    and deleted_at is null
    and app.document_visible_to_owner(entity_type, entity_id)
  );

drop policy if exists documents_platform_select on public.documents;
create policy documents_platform_select on public.documents
  for select to authenticated
  using (app.has_support_session(org_id));

drop policy if exists documents_staff_insert on public.documents;
create policy documents_staff_insert on public.documents
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.parent_in_current_org(entity_type::text, entity_id)
    and deleted_at is null
  );

drop policy if exists documents_staff_update on public.documents;
create policy documents_staff_update on public.documents
  for update to authenticated
  using (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and deleted_at is null
  )
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'staff')
    and app.parent_in_current_org(entity_type::text, entity_id)
    and deleted_at is null
  );

drop policy if exists documents_manager_update on public.documents;
create policy documents_manager_update on public.documents
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_product('property', 'manager'))
  with check (
    org_id = app.current_org_id()
    and app.can_write_product('property', 'manager')
    and app.parent_in_current_org(entity_type::text, entity_id)
  );

-- Publishing a document to a landlord or a tenant is a disclosure decision, not
-- data entry, and §2 keeps decisions out of the staff role. Uploading the file
-- stays staff work; ticking the box that sends it outside the office does not.
-- A with-check cannot express it — it never sees the old value — so the flags
-- are guarded by trigger for both events at once.
--
-- ── and the flag is not the only half of the decision ───────────────────────
--
-- Who a shared document reaches is decided by (entity_type, entity_id): both
-- portal policies resolve the flag against the entity the row points at. So
-- STAFF, who may not tick the box, repointed a document that was ALREADY ticked
-- — from their own tenant's contract to another tenant's — and the file went to
-- a person the manager never chose to send it to, with no flag changing and
-- nothing in the row looking edited. file_url and file_name are the same shape
-- one level down: the audience stays put and the CONTENT behind the link
-- changes, which is the version a landlord will act on.
--
-- Once a row is shared, those four columns are frozen for every client token,
-- manager included. Un-sharing it first is a manager decision this trigger
-- already guards, and it is deliberately a separate statement: retargeting a
-- document that is out of the office is not an edit, it is a new disclosure.
create or replace function public.guard_document_visibility() returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  -- Same two-signal test as the organizations guard: the office's own import
  -- job under service_role sets these flags legitimately, a browser token does
  -- not, and bailing out needs both signals to agree it is not a client.
  if current_user not in ('anon', 'authenticated')
     and coalesce(auth.role(), '') not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if (new.visible_to_owner or new.visible_to_tenant)
       and not app.has_product_role('property', 'manager') then
      raise exception 'sharing a document with a landlord or tenant is a manager decision'
        using errcode = 'insufficient_privilege';
    end if;
    return new;
  end if;

  if (new.visible_to_owner, new.visible_to_tenant)
     is distinct from (old.visible_to_owner, old.visible_to_tenant)
     and not app.has_product_role('property', 'manager') then
    raise exception 'sharing a document with a landlord or tenant is a manager decision'
      using errcode = 'insufficient_privilege';
  end if;

  if (old.visible_to_owner or old.visible_to_tenant)
     and (new.entity_type, new.entity_id, new.file_url, new.file_name)
         is distinct from
         (old.entity_type, old.entity_id, old.file_url, old.file_name) then
    raise exception 'a shared document cannot be repointed or its file replaced: stop sharing it first'
      using errcode = 'insufficient_privilege';
  end if;

  return new;
end
$fn$;

revoke all on function public.guard_document_visibility() from public, anon, authenticated;

drop trigger if exists documents_guard_visibility on public.documents;
create trigger documents_guard_visibility
  before insert or update on public.documents
  for each row execute function public.guard_document_visibility();

-- ── payment_gateway_connections ─────────────────────────────────────────────
-- §8.5.1: only the org Owner may view or change gateway settings, never a
-- manager, never staff. The encrypted credential columns are additionally
-- withheld at the grant level below, so they cannot leave the database through
-- PostgREST at all — write-only from the UI is enforced, not just intended.

drop policy if exists payment_gateway_connections_owner_select on public.payment_gateway_connections;
create policy payment_gateway_connections_owner_select on public.payment_gateway_connections
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_org_role('owner'));

drop policy if exists payment_gateway_connections_owner_update on public.payment_gateway_connections;
create policy payment_gateway_connections_owner_update on public.payment_gateway_connections
  for update to authenticated
  using (org_id = app.current_org_id() and app.can_write_shared('owner'))
  with check (org_id = app.current_org_id() and app.can_write_shared('owner'));

-- ── payment_webhook_events ──────────────────────────────────────────────────
-- Written only by the webhook handler under service_role.
--
-- Owner, not property manager. payload_json is whatever the PROVIDER sent,
-- stored verbatim and never inspected by this schema: a payer's name, card
-- metadata, billing address, a provider-side customer id, and any field the
-- gateway adds after this file was written. A policy cannot hide a column, and
-- the column cannot be withheld at the grant either — a column-level select
-- grant would take the table-level privilege away, which is the shape the rest
-- of the schema asserts about this table. So the row goes where its parent
-- already lives: §8.5.1 puts the gateway connection, its credentials and its
-- fingerprint behind the org Owner alone, and a webhook event is that gateway
-- talking. Reconciliation against the ledger is server-side work under
-- service_role, which reads every column of it.
drop policy if exists payment_webhook_events_manager_select on public.payment_webhook_events;
drop policy if exists payment_webhook_events_owner_select on public.payment_webhook_events;
create policy payment_webhook_events_owner_select on public.payment_webhook_events
  for select to authenticated
  using (org_id = app.current_org_id() and app.has_org_role('owner'));

-- ═══════════════════════════════════════════════════════════════════════════
--  ATTRIBUTION (§14 rule 6, §15)
--
--  Who recorded this payment, who uploaded this document, who removed this
--  row, who granted this role. Every one of those columns was an ordinary
--  client-writable field with no validation: staff recorded a payment
--  attributed to the org OWNER, and the receipt the office printed and handed
--  to the tenant carried the owner's name as the person who took the money.
--  Attribution nobody can forge is the whole reason §14 rule 6 exists.
--
--  These triggers set the columns from the session and refuse a value the
--  session did not earn. They fire only for a client token — the two-signal
--  test below — because the seed, an import job and a background worker all
--  write history that legitimately belongs to somebody who is not the caller.
-- ═══════════════════════════════════════════════════════════════════════════

-- Same two signals the organizations and documents guards use: current_user is
-- the real invoking role because none of these triggers is security definer,
-- and auth.role() still names the client if a definer function ever calls in.
-- Either one saying "client" is enough to arm the trigger.
create or replace function app.attribution_is_client() returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select current_user in ('anon', 'authenticated')
      or coalesce(auth.role(), '') in ('anon', 'authenticated')
$fn$;

-- Silently correcting a forged attribution would hide the attempt. The write
-- fails instead, loudly, so a client that believes it may choose an author
-- finds out at the first attempt rather than shipping receipts with the wrong
-- name on them.
create or replace function public.stamp_actor_column() returns trigger
language plpgsql
as $fn$
declare
  v_column text := tg_argv[0];
  v_new    jsonb;
  v_sent   uuid;
  v_prev   uuid;
  v_actor  uuid := auth.uid();
begin
  if not app.attribution_is_client() then
    return new;
  end if;

  v_new  := to_jsonb(new);
  v_sent := nullif(v_new ->> v_column, '')::uuid;

  if tg_op = 'INSERT' then
    if v_sent is not null and v_sent is distinct from v_actor then
      raise exception '%.% is recorded from the session, not chosen by the caller',
        tg_table_name, v_column
        using errcode = 'insufficient_privilege';
    end if;
    return jsonb_populate_record(new, jsonb_build_object(v_column, v_actor));
  end if;

  v_prev := nullif(to_jsonb(old) ->> v_column, '')::uuid;
  if v_sent is distinct from v_prev then
    raise exception '%.% is recorded once, when the row is created',
      tg_table_name, v_column
      using errcode = 'insufficient_privilege';
  end if;

  return new;
end
$fn$;

-- deleted_by is not insert-time attribution: it names whoever set deleted_at,
-- it is cleared by a restore, and it does not change when an already-removed
-- row is edited. Naming somebody else as the remover is the forgery that
-- matters here, so that is the one case that raises.
create or replace function public.stamp_deleted_by() returns trigger
language plpgsql
as $fn$
begin
  if not app.attribution_is_client() then
    return new;
  end if;

  if new.deleted_at is null then
    new.deleted_by := null;
  elsif tg_op = 'INSERT' or old.deleted_at is null then
    if new.deleted_by is not null and new.deleted_by is distinct from auth.uid() then
      raise exception '%.deleted_by names the session that removed the row, not a chosen author',
        tg_table_name
        using errcode = 'insufficient_privilege';
    end if;
    new.deleted_by := auth.uid();
  else
    new.deleted_by := old.deleted_by;
  end if;

  return new;
end
$fn$;

revoke all on function public.stamp_actor_column() from public, anon, authenticated;
revoke all on function public.stamp_deleted_by() from public, anon, authenticated;

-- Driven from the catalogue rather than a hand-kept list, for the same reason
-- install_updated_at_triggers() is: the one table someone forgets is the one
-- that keeps taking forged attribution.
do $do$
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
       and a.attname = 'deleted_by'
       and not a.attisdropped
     order by c.relname
  loop
    execute format('drop trigger if exists %I on public.%I',
                   v_table || '_stamp_deleted_by', v_table);
    execute format(
      'create trigger %I before insert or update on public.%I
         for each row execute function public.stamp_deleted_by()',
      v_table || '_stamp_deleted_by', v_table
    );
  end loop;
end
$do$;

-- The insert-time attribution columns, and the list is read from the catalogue
-- for the same reason the deleted_by installer above already is. Hand-kept, it
-- had drifted: payment_gateway_connections.created_by was missing, so the one
-- row in the schema that says who connected the office's merchant account — the
-- account its rent flows into (§8.5) — took whatever author the caller named.
--
-- What makes a column attribution is its NAME, which is a convention this schema
-- keeps consistently: <verb>_by, pointing at public.users, written once when the
-- act happens. Anything matching gets the trigger the day it is created rather
-- than the day somebody remembers this block exists. deleted_by is excluded
-- because it is not insert-time attribution and has its own installer above: it
-- is set by whoever sets deleted_at and cleared again by a restore.
--
-- A table carrying two of these gets two triggers. They fire in name order and
-- each stamps its own column, because stamp_actor_column() returns the row it
-- was handed with one field replaced.
do $do$
declare
  v_row record;
begin
  for v_row in
    select c.relname as tbl, a.attname as col
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid
     where n.nspname = 'public'
       and c.relkind = 'r'
       and a.attname in ('received_by', 'uploaded_by', 'granted_by',
                         'invited_by', 'created_by', 'approved_by',
                         'recorded_by', 'issued_by')
       and not a.attisdropped
     order by c.relname, a.attname
  loop
    execute format('drop trigger if exists %I on public.%I',
                   v_row.tbl || '_stamp_' || v_row.col, v_row.tbl);
    execute format(
      'create trigger %I before insert or update on public.%I
         for each row execute function public.stamp_actor_column(%L)',
      v_row.tbl || '_stamp_' || v_row.col, v_row.tbl, v_row.col
    );
  end loop;
end
$do$;

-- ═══════════════════════════════════════════════════════════════════════════
--  GRANTS
--  RLS is the second lock, not the first. A role that holds no grant on a
--  table never reaches its policies at all, and anon holds none.
--
--  ── why every client write grant below names its columns ──────────────────
--
--  Postgres checks GRANTS BEFORE POLICIES. A column left inside a table-wide
--  `grant insert, update on X to authenticated` is writable no matter how
--  carefully the policy on X is written, and the policy never even runs. Four
--  rounds of auditing produced the same defect over and over from that one
--  fact: a policy would be repaired and the table-wide grant behind it left
--  open, so the repair covered the rows and not the columns.
--
--  Everything that reached production through that gap has the same shape —
--  a column the CLIENT IS NOT THE AUTHOR OF:
--
--    * trigger-maintained figures. A manager set contracts.balance_baisa = 0
--      and buildings.total_units = 999, so the dashboard §13 tells the office
--      to trust, and every arrears figure on it, said whatever the browser
--      last sent.
--    * portal membership. Office STAFF ran
--      `update owners set portal_user_id = <own auth uid>`, became the
--      landlord, read owner_portal_expenses — vendor names and amounts, which
--      §2 keeps out of Staff entirely — and silently evicted the real
--      landlord, who then opened the portal to 0 buildings. Portal membership
--      is created by redeeming an invitation through
--      public.accept_invitation() and by nothing else.
--    * numbering. The counters org_settings.receipt_next_number and
--      contract_next_number are read by the assign triggers in 0003; a client
--      that can move them chooses which receipt number the office prints next.
--    * identity. users.id repoints a colleague at another auth identity;
--      org_id on any row moves it between organisations, and org_id is derived
--      from the session everywhere in this file.
--    * attribution. received_by, granted_by and invited_by are absent from the
--      write lists entirely. uploaded_by and deleted_by are the exceptions and
--      they are deliberate: both are written by the same statement that does
--      the act they record, so the lock on them is public.stamp_actor_column()
--      and public.stamp_deleted_by(), which refuse a value the session did not
--      earn rather than silently correcting it.
--
--  The rule, one line so it survives the next table: a column may appear in a
--  client write grant only if a client is genuinely the author of that value.
--  The self-check at the foot of this file fails the migration if any customer
--  table ever carries a table-wide INSERT or UPDATE grant again.

-- Creating an organisation is Lucent's own act — organizations_platform_insert
-- is the only insert policy — so the list is the whole row. The client's UPDATE
-- surface is a different and much shorter list further down; the two are not
-- the same question, because at insert there is no session organisation to
-- derive anything from.
grant insert (
  id, name_en, name_ar, slug, custom_domain, logo_url, primary_color,
  accent_color, cr_number, vat_number, phone, email, address, governorate,
  default_language, timezone, currency, currency_exponent, subscription_status,
  billing_cycle, billed_units, unit_rate_baisa, trial_ends_at,
  current_period_start, current_period_end, grace_period_ends_at,
  created_at, updated_at
) on public.organizations to authenticated;

-- The two counters are absent. 0003 assigns a receipt number by trigger, freezes
-- it against later edits and withholds the column from every write grant; this
-- is the row that trigger READS, and leaving the counter open undid all of it —
-- a manager set receipt_prefix = 'FAKE-' and receipt_next_number = 1 and the
-- office's next receipt printed FAKE-0001, then rewinding onto issued numbers
-- made the office's own payment inserts die on the unique index. The prefixes
-- stay writable, by the org owner alone (see org_settings_owner_update), and
-- public.guard_org_numbering() refuses a prefix that would re-issue a number.
grant select on public.org_settings to authenticated;
grant insert (
  org_id, receipt_prefix, contract_prefix, notification_preferences_json,
  fiscal_year_start_month, created_at, updated_at
) on public.org_settings to authenticated;
grant update (
  receipt_prefix, contract_prefix, notification_preferences_json,
  fiscal_year_start_month, updated_at
) on public.org_settings to authenticated;

-- Lucent's own invoices. invoice_number is absent for the same reason
-- receipt_number is: it comes from a sequence through the trigger in 0003, and a
-- number a client can choose is a number a client can forge or squat.
grant select on public.subscription_invoices to authenticated;
grant insert (
  id, org_id, period_start, period_end, subtotal_baisa, discount_baisa,
  tax_baisa, total_baisa, status, issued_at, due_at, paid_at, payment_reference,
  pdf_url, created_at, updated_at
) on public.subscription_invoices to authenticated;
grant update (
  period_start, period_end, subtotal_baisa, discount_baisa, tax_baisa,
  total_baisa, status, issued_at, due_at, paid_at, payment_reference, pdf_url,
  updated_at
) on public.subscription_invoices to authenticated;

grant select on public.subscription_invoice_lines to authenticated;
grant insert (
  id, org_id, invoice_id, product, quantity, unit_rate_baisa, period_start,
  period_end, amount_baisa, tax_baisa, description, created_at, updated_at
) on public.subscription_invoice_lines to authenticated;
grant update (
  product, quantity, unit_rate_baisa, period_start, period_end, amount_baisa,
  tax_baisa, description, updated_at
) on public.subscription_invoice_lines to authenticated;

grant select on public.unit_count_snapshots to authenticated;
grant insert (id, org_id, counted_at, unit_count, note, created_at, updated_at)
  on public.unit_count_snapshots to authenticated;

-- No insert on users: membership is minted by public.accept_invitation() under
-- service_role and nowhere else. See the note where users_manager_insert used
-- to be.
--
-- id is absent from the update list, and it is the reason this table needed one.
-- users.id is a foreign key into auth.users, so writing it repoints a colleague
-- at a DIFFERENT identity — the attacker's — while the row keeps the colleague's
-- name, the office's org_id and every role granted to it. org_id is absent for
-- the twin reason: it is derived from the session, never chosen, and writing it
-- moves a person between organisations.
grant select on public.users to authenticated;
grant update (
  name, phone, email, language, avatar_url, last_seen_at, is_active, updated_at
) on public.users to authenticated;

grant select,         delete on public.user_product_roles        to authenticated;
grant select                 on public.audit_log                 to authenticated;
grant select,                 delete on public.notifications     to authenticated;
grant insert (
  id, org_id, user_id, type, title_en, title_ar, body_en, body_ar,
  entity_type, entity_id, read_at, created_at, updated_at
) on public.notifications to authenticated;
grant update (
  type, title_en, title_ar, body_en, body_ar, entity_type, entity_id, read_at,
  updated_at
) on public.notifications to authenticated;

-- §11 and §6 divide this row in two, and a table-wide select grant did not.
-- Everything Lucent sells the office — the subscription, the unit rate, the
-- billing period, the grace period — and everything that routes a browser to
-- it — slug, custom_domain — is absent from this list. A tenant of a property
-- office was reading all of it: billed_units = 24, unit_rate_baisa = 650, the
-- subscription status and the office's CR and VAT numbers. The owner reads the
-- commercial half through public.org_billing below; Lucent reads it through
-- the platform surface under service_role.
grant select (
  id, name_en, name_ar, logo_url, primary_color, accent_color, cr_number,
  vat_number, phone, email, address, governorate, default_language, timezone,
  currency, currency_exponent, created_at, updated_at
) on public.organizations to authenticated;

-- The product switcher in §4 needs to know which products exist and whether
-- each is live. What each one costs is between the office's owner and Lucent.
grant select (id, org_id, product, status, created_at, updated_at)
  on public.org_products to authenticated;
-- Only org_products_platform_* may write this row — an office must not lift its
-- own read_only lock — so the list is the whole row bar the two identity
-- columns, which nothing may repoint after the fact.
grant insert (
  id, org_id, product, status, billed_quantity, unit_rate_baisa, billing_cycle,
  activated_at, current_period_start, current_period_end, cancelled_at,
  created_at, updated_at
) on public.org_products to authenticated;
grant update (
  product, status, billed_quantity, unit_rate_baisa, billing_cycle,
  activated_at, current_period_start, current_period_end, cancelled_at,
  updated_at
) on public.org_products to authenticated;

-- granted_by and invited_by are set by trigger from the session, so no client
-- token may name them. id and org_id leave the UPDATE lists for the reason given
-- at the head of this section: a role row is not moved between organisations,
-- and a row's own identity is not rewritten.
grant insert (id, org_id, user_id, product, role, granted_at, created_at, updated_at)
  on public.user_product_roles to authenticated;
grant update (user_id, product, role, granted_at, updated_at)
  on public.user_product_roles to authenticated;

-- ── token_hash appears on NEITHER list now, and this is R5-1a ───────────────
--
-- It used to appear on INSERT, and the note here argued that was safe because
-- rotating a hash on an existing row would be issuing a new invitation under the
-- old row's history. That reasoning was about the wrong half of the operation.
-- The hash IS the invitation, and a hash the client CHOSE is a token the client
-- KNOWS: whoever inserted the row held the preimage, so the inviter could redeem
-- their own invitation and become whoever it pointed at. Pointed at a landlord
-- that is the landlord's portal identity; pointed at a tenant, the tenant's.
--
-- token_hash is `not null`, so with the column off this list a direct client
-- insert cannot produce a valid row by any route. Invitations are minted by
-- public.create_invitation(), which generates the token server-side, stores only
-- its sha256, and returns the raw token to the caller exactly once so the app
-- can email it.
--
-- `product` is on both lists. It decides who the invitation is any of the
-- business of, and invitations_manager_update tests it on both sides — so it can
-- only be moved between products the caller already manages, in either
-- direction, which is the same shape `role` has carried since round 3.
grant insert (
  id, org_id, email, phone, role, product, linked_entity_id, expires_at,
  accepted_at, revoked_at, created_at, updated_at
) on public.invitations to authenticated;
grant update (
  email, phone, role, product, linked_entity_id, expires_at, accepted_at,
  revoked_at, updated_at
) on public.invitations to authenticated;

-- §6 lists what an organisation customises, and it is this and nothing else.
-- A table-wide update grant here was column-blind, and organizations carries
-- the subscription, the unit rate, the currency, the subdomain slug and the
-- custom domain on the same row as the logo. slug and custom_domain are how a
-- browser resolves which office it is talking to, so a client that could write
-- them could point a hostname at itself; the rest is Lucent's revenue. All of
-- it is the platform surface of §11, reached through service_role.
grant update (
  name_en, name_ar, logo_url, primary_color, accent_color, cr_number,
  vat_number, phone, email, address, governorate, default_language, timezone
) on public.organizations to authenticated;

-- token_hash is the invitation. Anyone who reads it can accept the invite as
-- the person it was addressed to, so no client token selects it — acceptance is
-- a service_role lookup by token (§14 rule 9).
grant select (
  id, org_id, email, phone, role, product, linked_entity_id, expires_at,
  accepted_at, revoked_at, invited_by, created_at, updated_at
) on public.invitations to authenticated;

-- total_units and vacant_units are absent. They are maintained by
-- sync_building_unit_counts() in 0004 from the units table, and §13 puts them on
-- the dashboard the office reads before it does anything else — a manager set
-- total_units = 999 and every occupancy figure in the product agreed with them.
-- A denormalised counter is an answer the database computes, never an input.
grant insert (
  id, org_id, name_en, name_ar, address_en, address_ar, area, governorate,
  municipality_number, plot_number, latitude, longitude, year_built, notes,
  deleted_at, deleted_by, created_at, updated_at
) on public.buildings to authenticated;
grant update (
  name_en, name_ar, address_en, address_ar, area, governorate,
  municipality_number, plot_number, latitude, longitude, year_built, notes,
  deleted_at, deleted_by, updated_at
) on public.buildings to authenticated;

grant delete on public.building_owners to authenticated;
grant insert (
  id, org_id, building_id, owner_id, share_percent, is_primary, started_at,
  ended_at, notes, created_at, updated_at
) on public.building_owners to authenticated;
grant update (
  building_id, owner_id, share_percent, is_primary, started_at, ended_at, notes,
  updated_at
) on public.building_owners to authenticated;

grant insert (
  id, org_id, building_id, unit_number, floor, type, bedrooms, bathrooms,
  area_sqm, furnished, status, market_rent_baisa, electricity_account,
  water_account, vacant_since, notes, deleted_at, deleted_by, created_at,
  updated_at
) on public.units to authenticated;
grant update (
  building_id, unit_number, floor, type, bedrooms, bathrooms, area_sqm,
  furnished, status, market_rent_baisa, electricity_account, water_account,
  vacant_since, notes, deleted_at, deleted_by, updated_at
) on public.units to authenticated;

grant select on public.cheques to authenticated;
grant insert (
  id, org_id, contract_id, cheque_number, bank_name, account_name, amount_baisa,
  due_date, status, deposited_at, cleared_at, bounced_at, bounce_reason,
  replaced_by_cheque_id, image_url, notes, deleted_at, deleted_by, created_at,
  updated_at
) on public.cheques to authenticated;
grant update (
  contract_id, cheque_number, bank_name, account_name, amount_baisa, due_date,
  status, deposited_at, cleared_at, bounced_at, bounce_reason,
  replaced_by_cheque_id, image_url, notes, deleted_at, deleted_by, updated_at
) on public.cheques to authenticated;

grant insert (
  id, org_id, contract_id, due_date, period_start, period_end, amount_baisa,
  amount_paid_baisa, tax_baisa, status, cheque_id, notes, deleted_at,
  deleted_by, created_at, updated_at
) on public.rent_charges to authenticated;
grant update (
  contract_id, due_date, period_start, period_end, amount_baisa,
  amount_paid_baisa, tax_baisa, status, cheque_id, notes, deleted_at,
  deleted_by, updated_at
) on public.rent_charges to authenticated;

grant select on public.expenses to authenticated;
grant insert (
  id, org_id, building_id, unit_id, category, amount_baisa, tax_baisa,
  expense_date, vendor, invoice_number, document_url, billable_to_owner, notes,
  deleted_at, deleted_by, created_at, updated_at
) on public.expenses to authenticated;
grant update (
  building_id, unit_id, category, amount_baisa, tax_baisa, expense_date, vendor,
  invoice_number, document_url, billable_to_owner, notes, deleted_at,
  deleted_by, updated_at
) on public.expenses to authenticated;

grant insert (
  id, org_id, unit_id, type, period_start, period_end, previous_reading,
  current_reading, amount_baisa, tax_baisa, due_date, status, paid_at,
  bill_number, responsible, notes, deleted_at, deleted_by, created_at, updated_at
) on public.utility_bills to authenticated;
grant update (
  unit_id, type, period_start, period_end, previous_reading, current_reading,
  amount_baisa, tax_baisa, due_date, status, paid_at, bill_number, responsible,
  notes, deleted_at, deleted_by, updated_at
) on public.utility_bills to authenticated;

-- Every workflow column here is genuinely written by the office, so they all
-- appear on the WRITE lists. A grant cannot be the lock that keeps a TENANT out
-- of writing them: staff and tenant reach this table as the same database role,
-- `authenticated`. That split is maintenance_requests_tenant_portal_insert,
-- which pins each one to its "just reported" value, and it is the only place it
-- can live.
--
-- ── reading them back is a different question, and this is R5-3 ─────────────
--
-- The internal-notes sweep covered nine tables and missed the one table §10
-- actually puts INSIDE the tenant portal. `grant select on
-- public.maintenance_requests to authenticated` is table-wide, and
-- maintenance_requests_tenant_portal_select gives the tenant their own rows —
-- so the tenant read, verbatim, the office's own handling of their complaint:
--
--   resolution_note = 'INTERNAL: tenant is lying, third callout this year,
--                      bill them'
--
-- along with vendor_name, vendor_phone, cost_baisa, billable_to and assigned_to.
-- §2 keeps expense vendors and amounts out of the STAFF role entirely; the same
-- vendor relationship and the same money reached the TENANT here, in the portal
-- the office pays Lucent to look professional in.
--
-- Same remedy as the other nine: the columns leave the client SELECT grant and
-- come back through public.maintenance_requests_internal below, which carries
-- the organisation, the staff ladder and the soft-delete filter in its own
-- predicate. What stays readable is what §10 promises a tenant — which unit,
-- what is wrong, how urgent, where it has got to and when — and nothing the
-- office said to itself on the way.
grant select (
  id, org_id, unit_id, tenant_id, title, description, priority, category,
  status, photo_urls, assigned_at, resolved_at, closed_at,
  deleted_at, deleted_by, created_at, updated_at
) on public.maintenance_requests to authenticated;
grant insert (
  id, org_id, unit_id, tenant_id, title, description, priority, category,
  status, assigned_to, vendor_name, vendor_phone, cost_baisa, billable_to,
  photo_urls, assigned_at, resolved_at, closed_at, resolution_note, deleted_at,
  deleted_by, created_at, updated_at
) on public.maintenance_requests to authenticated;
grant update (
  unit_id, tenant_id, title, description, priority, category, status,
  assigned_to, vendor_name, vendor_phone, cost_baisa, billable_to, photo_urls,
  assigned_at, resolved_at, closed_at, resolution_note, deleted_at, deleted_by,
  updated_at
) on public.maintenance_requests to authenticated;

-- uploaded_by stays on both lists on purpose: the app names the uploader and
-- public.stamp_actor_column() refuses a name the session did not earn, loudly,
-- so an attempt to forge one is visible rather than silently corrected. What a
-- grant cannot express here is "these four columns are frozen ONCE THE ROW IS
-- SHARED" — entity_type, entity_id, file_url and file_name decide who a shared
-- document actually reaches — so that is public.guard_document_visibility().
grant select on public.documents to authenticated;
grant insert (
  id, org_id, entity_type, entity_id, file_url, file_name, file_size, mime_type,
  category, visible_to_tenant, visible_to_owner, uploaded_by, uploaded_at,
  deleted_at, deleted_by, created_at, updated_at
) on public.documents to authenticated;
grant update (
  entity_type, entity_id, file_url, file_name, file_size, mime_type, category,
  visible_to_tenant, visible_to_owner, uploaded_by, uploaded_at, deleted_at,
  deleted_by, updated_at
) on public.documents to authenticated;

grant select                 on public.payment_webhook_events to authenticated;

-- ── what the office says to itself (§10, §15) ───────────────────────────────
--
-- Both portals read units, buildings, contracts, rent_charges, payments and
-- utility_bills, a landlord reads their own building_owners row and a tenant
-- reads their own tenants row — and a policy cannot hide a column. So a TENANT
-- read units.notes = "INTERNAL: tenant always pays late, do not renew",
-- buildings.notes = "INTERNAL: owner is disputing our fee" and
-- contracts.notes = "INTERNAL: chasing via lawyer", verbatim, in the portal the
-- office pays Lucent to look professional in. §10 enumerates what a tenant
-- sees; the office's private commentary about them is not on the list.
--
-- The rule, one line so it survives the next table: `notes` is never readable
-- by a client token. Staff read it back through the gated views below, which is
-- the same shape owners_sensitive and tenants_sensitive already use for civil
-- ID and bank details. The account and reference numbers travel with it —
-- electricity_account, water_account, municipality_number, plot_number are the
-- office's utility and municipality relationships, not the tenant's — and
-- search_tsv on units and buildings goes too, because 0005 builds it from those
-- columns and a tsvector prints its lexemes in plain text.
grant select (
  id, org_id, name_en, name_ar, address_en, address_ar, area, governorate,
  latitude, longitude, year_built, total_units, vacant_units,
  deleted_at, deleted_by, created_at, updated_at
) on public.buildings to authenticated;

grant select (
  id, org_id, building_id, unit_number, floor, type, bedrooms, bathrooms,
  area_sqm, furnished, status, market_rent_baisa, vacant_since,
  deleted_at, deleted_by, created_at, updated_at
) on public.units to authenticated;

grant select (
  id, org_id, building_id, owner_id, share_percent, is_primary,
  started_at, ended_at, created_at, updated_at
) on public.building_owners to authenticated;

grant select (
  id, org_id, contract_id, due_date, period_start, period_end, amount_baisa,
  amount_paid_baisa, tax_baisa, status, cheque_id,
  deleted_at, deleted_by, created_at, updated_at
) on public.rent_charges to authenticated;

grant select (
  id, org_id, unit_id, type, period_start, period_end, previous_reading,
  current_reading, amount_baisa, tax_baisa, due_date, status, paid_at,
  bill_number, responsible, deleted_at, deleted_by, created_at, updated_at
) on public.utility_bills to authenticated;

-- §15: civil ID, passport number and bank details are read by Owner and
-- Manager, never by Staff. Staff and Manager are the same database role — the
-- ladder is in the policy, not in the grant — so the only way a column grant
-- can express "not Staff" is to withhold the column from every client token and
-- hand it back through the manager-gated views below. search_tsv is withheld
-- with them: 0005 builds it from civil_id and passport_number, and a tsvector
-- prints its lexemes in plain text.
--
-- These columns are still PLAINTEXT at rest. §15 requires encryption, and that
-- decision is the founder's to make (pgsodium/Vault versus application-level
-- envelope encryption) because it changes every read path that touches them.
-- notes leaves both lists for the reason given above the buildings grant: a
-- landlord reads their own owners row and a tenant reads their own tenants row,
-- so whatever the office wrote about them was theirs to read.
grant select (
  id, org_id, name_en, name_ar, phone, email, cr_number, nationality,
  bank_name, management_fee_percent, portal_user_id,
  deleted_at, deleted_by, created_at, updated_at
) on public.owners to authenticated;

-- ── portal_user_id is not on either write list, and this is R4-2 ────────────
--
-- The column is the entire definition of level 3 in this file:
-- app.owner_ids_for_current_user() resolves it from auth.uid(), and everything a
-- landlord may see hangs off that one lookup. It sat inside a table-wide
-- `grant insert, update on public.owners`, so office STAFF — the role §2 limits
-- to data entry, and the role expenses are kept away from entirely — ran
--
--   update owners set portal_user_id = <their own auth uid> where ...
--
-- and became the landlord: owner_portal_expenses handed them every vendor and
-- amount charged against that building, owner_portal_income every rent
-- collected, owner_portal_units every tenant's name and rent. The unique index
-- owners_org_portal_user_idx means the real landlord was evicted by the same
-- statement, so they opened their portal to 0 buildings and no error, and
-- nothing in the row said who had done it. tenants.portal_user_id is the same
-- column one table over, and hands over a stranger's tenancy and payment
-- history the same way.
--
-- Portal membership has exactly one writer: public.accept_invitation(), under
-- service_role, matching an unexpired, unrevoked, unaccepted invitation by token
-- hash. Holding the token is HALF the consent now and being the address on the
-- invitation is the other half, and that function refuses to overwrite a
-- portal_user_id that is already set — see the two branches there for why the
-- eviction described above was the silent part. Reading the column back is fine
-- and the office needs it — "has this landlord signed in yet" — so it stays on
-- the select list.
grant insert (
  id, org_id, name_en, name_ar, phone, email, civil_id, cr_number, nationality,
  bank_name, bank_account, iban, management_fee_percent, notes,
  deleted_at, deleted_by, created_at, updated_at
) on public.owners to authenticated;
grant update (
  name_en, name_ar, phone, email, civil_id, cr_number, nationality,
  bank_name, bank_account, iban, management_fee_percent, notes,
  deleted_at, deleted_by, updated_at
) on public.owners to authenticated;

grant select (
  id, org_id, name_en, name_ar, phone, email, nationality, employer,
  employer_phone, emergency_contact_name, emergency_contact_phone,
  portal_user_id, deleted_at, deleted_by, created_at, updated_at
) on public.tenants to authenticated;

-- portal_user_id is absent from both write lists for the reason set out above
-- the owners grant. accept_invitation() is the only writer.
grant insert (
  id, org_id, name_en, name_ar, phone, email, civil_id, passport_number,
  nationality, employer, employer_phone, emergency_contact_name,
  emergency_contact_phone, notes, deleted_at, deleted_by, created_at, updated_at
) on public.tenants to authenticated;
grant update (
  name_en, name_ar, phone, email, civil_id, passport_number, nationality,
  employer, employer_phone, emergency_contact_name, emergency_contact_phone,
  notes, deleted_at, deleted_by, updated_at
) on public.tenants to authenticated;

-- Recording an identity document is data entry, so the insert and update grants
-- above stay whole; reading one back is not, and RETURNING obeys the select
-- grant like any other read.
create or replace view public.owners_sensitive
with (security_barrier = true, security_invoker = false) as
select o.id, o.org_id, o.civil_id, o.bank_name, o.bank_account, o.iban
  from public.owners o
 where o.org_id = app.current_org_id()
   and app.has_product_role('property', 'manager');

create or replace view public.tenants_sensitive
with (security_barrier = true, security_invoker = false) as
select t.id, t.org_id, t.civil_id, t.passport_number
  from public.tenants t
 where t.org_id = app.current_org_id()
   and app.has_product_role('property', 'manager');

revoke all on public.owners_sensitive  from anon, authenticated;
revoke all on public.tenants_sensitive from anon, authenticated;
grant select on public.owners_sensitive  to authenticated, service_role;
grant select on public.tenants_sensitive to authenticated, service_role;

-- contract_number and receipt_number appear in neither write list. They are
-- assigned by the triggers in 0003 and frozen there against later edits, and
-- withholding the columns means a forged or squatted number never reaches the
-- statement in the first place. Reading them back is fine and necessary — the
-- office prints them. Generated columns (search_tsv) are absent from the write
-- lists because Postgres refuses a write grant on a column nothing may write.
grant select (
  id, org_id, unit_id, tenant_id, contract_number, start_date, end_date,
  rent_baisa, payment_frequency, deposit_baisa, deposit_returned_baisa,
  deposit_returned_at, municipality_attested, attestation_number, attested_at,
  status, renewed_from_contract_id, terminated_at, termination_reason,
  balance_baisa, search_tsv, deleted_at, deleted_by, created_at, updated_at
) on public.contracts to authenticated;
-- balance_baisa has left both write lists. It is maintained by
-- sync_contract_balance() in 0004 from the rent_charges ledger, and it is the
-- number the office answers "does this tenant owe us anything" with: a manager
-- set it to 0 and the contract read as settled while the charges behind it went
-- on saying otherwise. A figure the database computes is not an input.
grant insert (
  id, org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
  payment_frequency, deposit_baisa, deposit_returned_baisa, deposit_returned_at,
  municipality_attested, attestation_number, attested_at, status,
  renewed_from_contract_id, terminated_at, termination_reason,
  notes, deleted_at, deleted_by, created_at, updated_at
) on public.contracts to authenticated;
grant update (
  unit_id, tenant_id, start_date, end_date, rent_baisa,
  payment_frequency, deposit_baisa, deposit_returned_baisa, deposit_returned_at,
  municipality_attested, attestation_number, attested_at, status,
  renewed_from_contract_id, terminated_at, termination_reason,
  notes, deleted_at, deleted_by, updated_at
) on public.contracts to authenticated;

-- received_by is absent from both write lists: it is the name printed on the
-- receipt as the person who took the money, and it is now set from the session
-- by trigger. notes is absent from the select list for the reason given above
-- the buildings grant — the tenant reads their own payment rows.
grant select (
  id, org_id, contract_id, rent_charge_id, cheque_id, amount_baisa, method,
  reference, gateway_session_id, gateway_status, received_at, received_by,
  receipt_number, receipt_pdf_url, deleted_at, deleted_by, created_at, updated_at
) on public.payments to authenticated;
grant insert (
  id, org_id, contract_id, rent_charge_id, cheque_id, amount_baisa, method,
  reference, gateway_session_id, gateway_status, received_at,
  receipt_pdf_url, notes, deleted_at, deleted_by, created_at, updated_at
) on public.payments to authenticated;
grant update (
  contract_id, rent_charge_id, cheque_id, amount_baisa, method,
  reference, gateway_session_id, gateway_status, received_at,
  receipt_pdf_url, notes, deleted_at, deleted_by, updated_at
) on public.payments to authenticated;

-- ── the gated views that hand the withheld columns back ─────────────────────
-- security_invoker = false and security_barrier = true, exactly like
-- owners_sensitive above: the view carries the org scope and the ladder in its
-- own predicate, so the caller reaches the column only through it. Staff level,
-- not manager: recording and reading an internal note is the data-entry work
-- §2 gives them. Landlords and tenants hold no product role at all, so every
-- one of these returns them nothing.
--
-- ── and the view must repeat the base table's filters, not just its scope ───
--
-- These are security_invoker = false, so they run as the owner and row level
-- security on the base table does not apply to them AT ALL. That is the point —
-- it is what lets them project a column the caller has no grant on — but it
-- also means every predicate the base policy carries has to be restated here or
-- it is simply absent. Nine views restated the organisation and the ladder and
-- dropped `deleted_at is null`, which every *_staff_select policy applies below
-- manager. So a STAFF member read the private notes, the meter and utility
-- account numbers and the municipality and plot numbers of rows the office had
-- REMOVED — rows the same person cannot see at all on the table itself, and
-- which are hidden from them precisely because a removed row is a decision above
-- their level (§7, §2).
--
-- The filter is added where the column exists — building_owners carries no
-- deleted_at, because a mistyped share is the one thing this schema hard-deletes
-- — and it mirrors the base policy exactly, manager override included, rather
-- than approximating it.
do $do$
declare
  v_row  record;
  v_gone text;
begin
  for v_row in
    select *
      from (values
        ('owners',          'x.notes'),
        ('tenants',         'x.notes'),
        ('buildings',       'x.notes, x.municipality_number, x.plot_number'),
        ('units',           'x.notes, x.electricity_account, x.water_account'),
        ('building_owners', 'x.notes'),
        ('contracts',       'x.notes'),
        ('rent_charges',    'x.notes'),
        ('payments',        'x.notes'),
        ('utility_bills',   'x.notes'),
        -- The tenth table (R5-3). It carries no `notes` column — what the office
        -- says to itself here is spread across the workflow instead: who it was
        -- given to, which vendor attended, what that cost, who is being billed
        -- for it, and what was written down when it was closed.
        ('maintenance_requests',
         'x.assigned_to, x.vendor_name, x.vendor_phone, x.cost_baisa,'
         || ' x.billable_to, x.resolution_note')
      ) as t(tbl, cols)
  loop
    select case when exists (
             select 1
               from pg_attribute a
              where a.attrelid = ('public.' || v_row.tbl)::regclass
                and a.attname = 'deleted_at'
                and not a.attisdropped
           )
           then ' and (x.deleted_at is null'
                || ' or app.has_product_role(''property'', ''manager''))'
           else '' end
      into v_gone;

    execute format(
      'create or replace view public.%I
         with (security_barrier = true, security_invoker = false) as
         select x.id, x.org_id, %s
           from public.%I x
          where x.org_id = app.current_org_id()
            and app.has_product_role(''property'', ''staff'')%s',
      v_row.tbl || '_internal', v_row.cols, v_row.tbl, v_gone
    );
    execute format('revoke all on public.%I from anon, authenticated',
                   v_row.tbl || '_internal');
    execute format('grant select on public.%I to authenticated, service_role',
                   v_row.tbl || '_internal');
  end loop;
end
$do$;

-- ── the commercial half of the organisation row (§11) ───────────────────────
-- What Lucent sells this office and where a browser resolves it. Read only:
-- writing any of it is the platform surface under service_role, guarded a
-- second time by the trigger on organizations above.
--
-- Two readers, which is the same pair the withheld columns had before. The
-- org's OWNER sees their own subscription (§2 gives them billing). A PLATFORM
-- ADMIN sees every organisation's, unscoped and with no support session,
-- because that is the level-1 surface §11 describes — quantities, statuses,
-- grace periods, MRR — and it is the same boundary organizations_platform_select
-- already draws: Lucent crosses org lines for its own billing and needs a
-- logged, time-boxed session for anything that is the customer's data.
create or replace view public.org_billing
with (security_barrier = true, security_invoker = false) as
select
  o.id, o.slug, o.custom_domain, o.subscription_status, o.billing_cycle,
  o.billed_units, o.unit_rate_baisa, o.trial_ends_at, o.current_period_start,
  o.current_period_end, o.grace_period_ends_at
from public.organizations o
where (o.id = app.current_org_id() and app.has_org_role('owner'))
   or app.is_platform_admin();

create or replace view public.org_product_billing
with (security_barrier = true, security_invoker = false) as
select
  p.id, p.org_id, p.product, p.status, p.billed_quantity, p.unit_rate_baisa,
  p.billing_cycle, p.activated_at, p.current_period_start, p.current_period_end,
  p.cancelled_at
from public.org_products p
where (p.org_id = app.current_org_id() and app.has_org_role('owner'))
   or app.is_platform_admin();

-- ── what a portal user is allowed to know about the office (§6) ─────────────
-- The name and the brand it is wearing, and nothing else. This is the only
-- route a landlord or a tenant has to the organizations row now.
create or replace view public.org_branding
with (security_barrier = true, security_invoker = false) as
select
  o.id, o.name_en, o.name_ar, o.logo_url, o.primary_color, o.accent_color,
  o.default_language, o.timezone
from public.organizations o
where o.id = app.current_org_id()
   or o.id in (select app.portal_org_ids());

revoke all on public.org_billing         from anon, authenticated;
revoke all on public.org_product_billing from anon, authenticated;
revoke all on public.org_branding        from anon, authenticated;
grant select on public.org_billing         to authenticated, service_role;
grant select on public.org_product_billing to authenticated, service_role;
grant select on public.org_branding        to authenticated, service_role;

-- Column-level on purpose: credentials_encrypted and webhook_secret_encrypted
-- appear in neither list, so no client token can read or write them. Rotating
-- a key is a server-side operation under service_role (§8.5.1, §14 rule 9).
grant select (
  id, org_id, provider, display_name, currency, credentials_fingerprint,
  is_enabled, is_default, last_verified_at, last_error, created_by,
  created_at, updated_at
) on public.payment_gateway_connections to authenticated;

grant update (display_name, is_enabled, is_default)
  on public.payment_gateway_connections to authenticated;

-- Subscription invoice numbers come from a sequence, and nextval on a sequence
-- a client holds is a client that can burn Lucent's own invoice numbers. The
-- BEFORE INSERT trigger is security definer (0003) and calls it as the owner,
-- so no client grant is needed for the insert path to work.
grant usage on sequence public.subscription_invoice_number_seq to service_role;

-- Every app helper added below the blanket revoke near the top of this file,
-- closed the same way: PUBLIC keeps no execute right on any of them.
revoke all on all functions in schema app from public;
grant execute on all functions in schema app to authenticated, service_role;

-- ── and one function the blanket grant above must not reach (R5-2) ──────────
--
-- `grant execute on all functions in schema app to authenticated` is written for
-- the authorisation helpers, which every policy in this file calls and which
-- therefore have to be executable by the querying role — a function named in an
-- RLS policy is resolved against the QUERYING user's privileges, not the table
-- owner's. app.record_audit_row() is not one of those. It is a trigger function,
-- no policy names it, and the blanket grant swept it up.
--
-- EXECUTE on a trigger function is what CREATE TRIGGER checks, and any role may
-- create a TEMP table and attach a trigger to it. Proven by execution from a
-- TENANT PORTAL token: attach this function to a temp table, insert a row
-- carrying an org_id and an entity_type of the attacker's choosing, and the
-- definer body writes it into public.audit_log as the table owner — forged
-- evidence in another organisation's evidence table, under an entity_type that
-- decides who can read it back. §14 rule 6 exists so these offices can prove
-- what happened; a log anyone can write proves nothing.
--
-- The triggers installed above are unaffected: CREATE TRIGGER checks EXECUTE
-- when the trigger is created, not each time it fires, and they were created by
-- the owner further up this file.
revoke all on function app.record_audit_row() from public, anon, authenticated;

-- ── self-check ──────────────────────────────────────────────────────────────
-- A table that reaches production with RLS off, or on but with no policy, is
-- the failure this whole file exists to prevent. Fail the migration instead.
--
-- ── why this is a FUNCTION and not the DO block it used to be ───────────────
--
-- A DO block at the foot of 0006 asserts the state of the schema as 0006 leaves
-- it, and nothing else. Migrations run in order, so a table, a grant or a
-- definer function added by 0008 in build step 4 is created long after this
-- block has run and is never examined by it. The check that was written to stop
-- a defect recurring could not see the code it was written to watch.
--
-- So the checks live in a function, and every migration from here on ends with
--
--   select public.assert_security_invariants();
--
-- 0006 and 0007 both do. Any migration that adds a table, a grant, a view or a
-- SECURITY DEFINER function MUST end with the same line — that is the whole
-- mechanism, and it is one line.
--
-- Not SECURITY DEFINER, and no execute right for any client role: it reads the
-- catalogue and reports names, and a function that lists every table a role can
-- write is a map nobody outside a migration needs.
--
-- relkind 'p' is here because a partitioned table is where a large client's
-- cheques would eventually go, and RLS on the partitions is not RLS on the
-- parent. 'm' is here because §13 asks for a materialised view of the
-- dashboard aggregates, and a materialised view ignores row level security
-- entirely — there is no such thing as a policy on one. The only safe shape is
-- that no client role can read it at all and the aggregate is served through a
-- view or a definer function that re-applies the org scope, so an accessible
-- one fails outright rather than being reported as "protected".

create or replace function public.assert_security_invariants() returns void
language plpgsql
volatile
set search_path = public, pg_temp
as $do$
declare
  v_unprotected text;
  v_policyless  text;
  v_matviews    text;
  v_apprels     text;
  v_wideopen    text;
  v_definers    text;
  v_ladder      text;
begin
  -- The environmental assumption at the top of this file, asserted rather than
  -- hoped for. Every app.* helper is security definer and every view here and
  -- in 0007 is security_invoker = false, so both run as the role that owns
  -- them, and both are correct only while that role bypasses row security. If
  -- this schema is ever created by an ordinary role, the helpers stop seeing
  -- the users and org_products rows they resolve identity from and the owner
  -- portal views stop seeing the buildings they adjust — every query quietly
  -- returns a different number of rows. Fail here instead, at the one moment
  -- somebody is watching.
  if not exists (
    select 1 from pg_roles r
     where r.rolname = current_user
       and (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception
      'schema owner % neither bypasses row security nor is a superuser: the app.* definer helpers and the security_invoker = false views cannot work',
      current_user;
  end if;

  -- ── every check below covers BOTH schemas, not just public (R6-5) ─────────
  --
  -- All of these read `n.nspname = 'public'` once, and the 355-test catalogue
  -- suite keyed on public in the same way, so between them the two layers could
  -- not see a relation in schema `app` AT ALL. Line 83 of this file grants
  -- `usage on schema app to authenticated`, which means a client token can
  -- reach anything put there by name.
  --
  -- Proven: a table app.zz_shadow with civil_id and secret columns, with
  -- select/insert/update granted to authenticated, passed this function and
  -- passed all 355 tests. Nothing in this file said a table may not live in
  -- `app` — it just happened that none did, and "no defect has been written yet"
  -- is not a control. `app` is where the authorisation helpers live and the one
  -- schema whose contents are trusted by every policy in this file, which makes
  -- it the worst place for an unpoliced relation to appear.
  --
  -- Naming both schemas rather than banning relations in `app` outright: a
  -- helper table in `app` is a legitimate thing to want one day, and this way it
  -- arrives carrying forced row level security, a policy and column-named
  -- grants like every other table here, instead of being refused.
  select string_agg(n.nspname || '.' || c.relname, ', ' order by n.nspname || '.' || c.relname)
    into v_unprotected
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'app')
     and c.relkind in ('r', 'p')
     and not (c.relrowsecurity and c.relforcerowsecurity);

  if v_unprotected is not null then
    raise exception 'tables without forced row level security: %', v_unprotected;
  end if;

  select string_agg(n.nspname || '.' || c.relname, ', ' order by n.nspname || '.' || c.relname)
    into v_policyless
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'app')
     and c.relkind in ('r', 'p')
     and not exists (select 1 from pg_policy p where p.polrelid = c.oid);

  if v_policyless is not null then
    raise exception 'tables with row level security and no policy: %', v_policyless;
  end if;

  select string_agg(n.nspname || '.' || c.relname, ', ' order by n.nspname || '.' || c.relname)
    into v_matviews
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'app')
     and c.relkind = 'm'
     and (has_table_privilege('anon', c.oid, 'select')
          or has_table_privilege('authenticated', c.oid, 'select'));

  if v_matviews is not null then
    raise exception
      'materialised views readable by a client role, which no policy can scope: %',
      v_matviews;
  end if;

  -- ── and nothing in `app` is reachable by a client role at all ─────────────
  --
  -- The three checks above cover relkind 'r', 'p' and 'm'. A VIEW is none of
  -- those, and a view in `app` would be the same finding wearing a different
  -- relkind: this schema's objects are all owned by the role that bypasses row
  -- security, and a view is `security_invoker = false` by default, so
  -- `create view app.zz_shadow as select * from public.owners` plus one grant is
  -- a complete, silent bypass of every policy in this file.
  --
  -- `app` is a schema of FUNCTIONS. authenticated needs `usage` on it to call
  -- them and needs nothing else, so the invariant is the simple one — no client
  -- role holds any privilege on any relation here, whatever its relkind. The
  -- public views this schema does publish (0007's owner and tenant portal
  -- views) live in `public`, where the rest of the file can see them.
  select string_agg(c.relname, ', ' order by c.relname)
    into v_apprels
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'app'
     and c.relkind in ('r', 'p', 'm', 'v', 'f')
     -- has_table_privilege() answers false when the privilege is held column by
     -- column, so `grant select (civil_id) on app.x to authenticated` migrated
     -- cleanly past the first version of this check. Here, unlike the
     -- table-wide-grant check below, a column grant is exactly as fatal as a
     -- table one, so both questions have to be asked.
     and (has_table_privilege('anon', c.oid, 'select')
          or has_table_privilege('authenticated', c.oid, 'select')
          or has_table_privilege('anon', c.oid, 'insert')
          or has_table_privilege('authenticated', c.oid, 'insert')
          or has_table_privilege('anon', c.oid, 'update')
          or has_table_privilege('authenticated', c.oid, 'update')
          or has_table_privilege('anon', c.oid, 'delete')
          or has_table_privilege('authenticated', c.oid, 'delete')
          or has_any_column_privilege('anon', c.oid, 'select')
          or has_any_column_privilege('authenticated', c.oid, 'select')
          or has_any_column_privilege('anon', c.oid, 'insert')
          or has_any_column_privilege('authenticated', c.oid, 'insert')
          or has_any_column_privilege('anon', c.oid, 'update')
          or has_any_column_privilege('authenticated', c.oid, 'update'));

  if v_apprels is not null then
    raise exception
      'relations in schema app reachable by a client role: %. app holds the authorisation helpers every policy in this file trusts; it holds no data a client reads.',
      v_apprels;
  end if;

  -- ── the check that stops this file's oldest defect from coming back ──────
  --
  -- Postgres checks grants BEFORE policies, so a table-wide
  -- `grant insert, update on X to authenticated` makes every column of X
  -- writable from a browser token no matter what the policy on X says — and the
  -- policy never runs to find out. Four rounds of auditing found the same defect
  -- in six different places, every time as "the policy was repaired and the
  -- grant behind it was left open": the trigger-maintained counters, the portal
  -- membership pointers, the numbering counters, the attribution columns, the
  -- workflow fields a portal policy claims to pin, and users.id.
  --
  -- Reviewing each write grant once fixes today. This fails the migration in
  -- build steps 2 to 14, when nobody is reading the conversation that produced
  -- the six, and when the natural way to add a table is to copy the shortest
  -- grant line above it.
  --
  -- has_table_privilege() is exactly the right test and not an approximation of
  -- one: it answers for the TABLE-level privilege only and returns false when
  -- the privilege is held column by column, which is the distinction being
  -- asserted. (has_any_column_privilege() is the function that conflates them.)
  --
  -- SELECT is deliberately not checked here. Withholding a readable column is a
  -- different decision with a different reason each time — §15's PII list, the
  -- office's private notes, Lucent's commercial terms — and those are argued
  -- one at a time above and re-asserted by the isolation suite. A column
  -- somebody can WRITE without being its author has no such case to make.
  select string_agg(n.nspname || '.' || c.relname, ', ' order by n.nspname || '.' || c.relname)
    into v_wideopen
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'app')
     and c.relkind in ('r', 'p')
     and (has_table_privilege('authenticated', c.oid, 'insert')
          or has_table_privilege('authenticated', c.oid, 'update'));

  if v_wideopen is not null then
    raise exception
      'table-wide insert or update granted to authenticated, which no policy can narrow: %. Name the columns a client is genuinely the author of.',
      v_wideopen;
  end if;

  -- ── the first of round 5's two NEW shapes ─────────────────────────────────
  --
  -- Rounds 1 to 4 all had one shape: a table-wide grant standing behind a
  -- repaired policy, which the check above now catches permanently. Round 5's
  -- findings were not that shape at all. The first of the two:
  --
  --   A NEW OBJECT CREATED WITHOUT THE REVOKE EVERY OLDER OBJECT OF ITS KIND
  --   CARRIES.
  --
  -- 0003 revokes PUBLIC execute on all ten of its definer functions. Round 4
  -- then made public.sync_building_unit_counts() and public.sync_contract_balance()
  -- SECURITY DEFINER and added no revoke at all, so both kept `create function`'s
  -- default EXECUTE to PUBLIC — and app.record_audit_row() got the same through
  -- the blanket `grant execute on all functions in schema app`. A tenant portal
  -- token attached all three to a temp-table trigger and performed cross-org
  -- writes into another organisation's buildings.total_units and
  -- contracts.balance_baisa, and forged rows into that organisation's audit_log
  -- under an entity_type of its own choosing.
  --
  -- The rule this asserts: a SECURITY DEFINER function runs as its owner, so
  -- PUBLIC execute on one is a standing offer of the owner's privileges to every
  -- role in the cluster. Nothing in `public` or `app` may carry it.
  --
  -- Only our two schemas. auth, storage, extensions, graphql and the rest belong
  -- to Supabase, ship definer functions of their own, and are not this file's to
  -- police — failing the migration over them would fail every deploy.
  --
  -- proacl is NULL for a function nobody has touched, which does NOT mean "no
  -- grants": it means the built-in default, which for a function INCLUDES PUBLIC.
  -- acldefault() is what turns that NULL into the ACL it stands for, and reading
  -- proacl without it is how a default-open function reads as closed. Grantee 0
  -- is PUBLIC.
  select string_agg(sig, ', ' order by sig)
    into v_definers
    from (
      select distinct p.oid::regprocedure::text as sig
        from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        cross join lateral aclexplode(
          coalesce(p.proacl, acldefault('f', p.proowner))
        ) as a
       where p.prosecdef
         and n.nspname in ('public', 'app')
         and a.grantee = 0
         and a.privilege_type = 'EXECUTE'
         -- An EVENT trigger function is the one shape that is genuinely
         -- unreachable, and the reason is worth stating because the neighbouring
         -- case is the opposite. A function returning `trigger` is NOT excluded
         -- here: EXECUTE is what CREATE TRIGGER checks, any role may create a
         -- temp table, and that is how a tenant token once drove
         -- sync_contract_balance() across organisations. CREATE EVENT TRIGGER is
         -- superuser-only, so the same move does not exist for `event_trigger`,
         -- and neither kind can be called directly.
         --
         -- Without this, Supabase's own rls_auto_enable() — installed by the
         -- project's "automatic RLS" setting, owned by postgres, PUBLIC execute
         -- by default — fails this check and takes the whole migration with it.
         and p.prorettype <> 'pg_catalog.event_trigger'::regtype
    ) s;

  if v_definers is not null then
    raise exception
      'security definer functions still executable by PUBLIC, which offers the owner''s rights to every role: %. Add an explicit revoke beside each one.',
      v_definers;
  end if;

  -- ── the second of round 5's two NEW shapes ────────────────────────────────
  --
  --   A NARROWING THAT KEPT AN `or app.has_org_role('owner')` ESCAPE HATCH
  --   STANDING BESIDE IT.
  --
  -- Round 4 moved portal invitations off the org-wide ladder onto the property
  -- one and left that disjunct in place. app.max_org_role() ranks a user by the
  -- highest role they hold on ANY product the office runs, so the disjunct IS
  -- the org-wide ladder: a user whose only role was ('daycare', 'owner')
  -- satisfied it, minted an owner_portal invitation pointing at a property
  -- landlord, redeemed it, and read that landlord's income, units, expenses and
  -- buildings. The narrowing narrowed nothing on the path it was written for.
  --
  -- A portal identity reaches a CUSTOMER'S own records — not the office's
  -- settings, not its billing, which is what §2 and §7 give the org owner. So no
  -- helper on a portal code path may consult the org-wide ladder, and this walks
  -- the call graph out of the portal roots to prove it rather than trusting a
  -- reading of the six functions involved.
  --
  -- The roots are the entry points a portal identity is resolved or minted
  -- through. Names that do not exist yet are simply absent from the walk, which
  -- is what lets the same function be called at the foot of 0006 (before 0007
  -- creates app.can_read_owner_scope) and again afterwards.
  --
  -- The edge is "the body of A mentions the name of B", which over-approximates:
  -- it will follow a name that appears in a comment or a string. Over-
  -- approximating is the right direction for a check whose failure mode is a
  -- customer's records — it can only ever walk too far, never stop short.
  with recursive roots as (
    select p.oid
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'app'
       and p.proname = any (array[
         'can_reach_portal_invitation',
         'owner_ids_for_current_user', 'owner_id_for_current_user',
         'owned_building_ids',
         'tenant_ids_for_current_user', 'tenant_id_for_current_user',
         'tenant_contract_ids', 'tenant_unit_ids', 'tenant_building_ids',
         'portal_org_ids', 'portal_product_is_writable',
         'tenant_can_read_utility_bill',
         'document_visible_to_tenant', 'document_visible_to_owner',
         'can_read_owner_scope'
       ])
  ),
  reached as (
    select oid from roots
    union
    select callee.oid
      from reached r
      join pg_catalog.pg_proc caller on caller.oid = r.oid
      -- ── the walk has to be able to leave its own schema (R6-4) ────────────
      --
      -- This join used to read `callee.pronamespace = caller.pronamespace`, so
      -- the walk could never step out of `app`. That is not a narrower version
      -- of the check — it is a hole shaped like the defect the check exists to
      -- catch: a portal root routed through ONE public. definer helper that
      -- consults app.has_org_role() passed this assertion cleanly. The check
      -- written to stop R5-1b would not have caught R5-1b had the disjunct lived
      -- one schema over, and "one schema over" is the ordinary place for a
      -- helper that reads a public table.
      --
      -- Both of our schemas, and only ours, for the same reason the definer
      -- check above names both: auth, storage, extensions and graphql belong to
      -- Supabase, and following proname matches into pg_catalog would walk the
      -- entire built-in call graph on every migration.
      join pg_catalog.pg_proc callee on callee.oid <> caller.oid
      join pg_catalog.pg_namespace cn on cn.oid = callee.pronamespace
     where cn.nspname in ('public', 'app')
       and caller.prosrc ~ ('\m' || callee.proname || '\M')
  )
  select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text)
    into v_ladder
    from reached x
    join pg_catalog.pg_proc p on p.oid = x.oid
   where p.prosrc ~ '\m(has_org_role|max_org_role)\M';

  if v_ladder is not null then
    raise exception
      'these helpers are reachable from a portal code path and consult the org-wide ladder: %. A portal identity reaches a customer''s own records, so it answers to the product ladder and to nothing else.',
      v_ladder;
  end if;
end
$do$;

revoke all on function public.assert_security_invariants() from public, anon, authenticated;

select public.assert_security_invariants();
