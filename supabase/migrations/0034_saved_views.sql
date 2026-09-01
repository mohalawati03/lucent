-- ═══════════════════════════════════════════════════════════════════════════
--  0034 — SAVED VIEWS / WORKSPACE SCOPE (single-product refactor)
--
--  The workspace header carries a scope selector: All properties, one
--  building, one owner, or a named saved view. The chosen scope follows the
--  user across sections by riding the pages' existing query params; THIS table
--  is only where a person's scope and their named views persist between
--  sessions and devices.
--
--  One row shape, two meanings:
--
--    · name IS NULL  — the implicit "current scope" row, one per user, that
--      the header rewrites in place as the person narrows and widens;
--    · name IS TEXT  — a saved view the person created, renamed and deleted
--      by them alone.
--
--  The row with is_active = true (at most one, enforced by a partial unique
--  index) is the scope the header restores on the next visit. No active row
--  means "All properties".
--
--  This is a per-USER workspace preference over property data, not a business
--  record: it carries no money and no PII — a scope kind, two entity
--  references the caller could already read, and a jsonb bag reserved for
--  future filter presets. So it is own-row on both sides, exactly like
--  notifications and nps_responses (0025): a user reads and writes only their
--  own rows, in their own org — a colleague, a manager and another office all
--  see nothing. On top of self, every policy asks app.has_product_role
--  ('property','staff'): the selector is a staff-workspace instrument, so a
--  portal identity (no users row, no product role) never reaches it, and the
--  table answers the product ladder rather than bare membership.
--
--  Deliberately NOT gated on app.org_is_writable(): like nps_responses, this
--  is the individual's own UI preference, not a mutation of the office's
--  records that §11 freezes in read_only — a read-only office still gets to
--  choose what it is looking at.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.saved_views (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  user_id     uuid not null references public.users(id) on delete cascade,

  -- null = the implicit "current scope" row; text = a saved, named view.
  name        text check (name is null or char_length(name) between 1 and 80),

  -- text + check, never a new enum value (a value added to an existing enum
  -- cannot be referenced in the file that adds it). 'custom' is reserved for
  -- filter-bag views a later step may save; nothing writes it yet.
  scope_type  text not null default 'all'
              check (scope_type in ('all', 'building', 'owner', 'custom')),
  building_id uuid references public.buildings(id) on delete cascade,
  owner_id    uuid references public.owners(id)    on delete cascade,

  -- Reserved for future named filter presets (status chips, date ranges).
  filters     jsonb not null default '{}'::jsonb,

  is_active   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  -- A scope that names a kind carries the matching reference.
  check (scope_type <> 'building' or building_id is not null),
  check (scope_type <> 'owner'    or owner_id    is not null)
);

-- The two reads the header makes: "my views" and "my active scope". The org
-- scope rides along so a foreign session's predicate never even indexes here.
create index if not exists saved_views_user_idx
  on public.saved_views (org_id, user_id, created_at desc);

-- At most ONE active scope per person per org: switching scope deactivates
-- before it activates, and a second concurrent activation fails here instead
-- of leaving the header ambiguous about what the person is looking at.
create unique index if not exists saved_views_active_one
  on public.saved_views (org_id, user_id) where is_active;

-- Exactly one implicit "current scope" row per person per org, so the header
-- can update-then-insert it without ever growing duplicates.
create unique index if not exists saved_views_current_one
  on public.saved_views (org_id, user_id) where name is null;

-- Two saved views with one name would make the picker ambiguous.
create unique index if not exists saved_views_name_one
  on public.saved_views (org_id, user_id, name) where name is not null;

-- updated_at is trigger-maintained like every other table that carries it;
-- re-running the installer picks the new table up (its stated contract).
select public.install_updated_at_triggers();

-- ── grants: revoke the inherited default BEFORE granting anything back ───────
--
-- HARD RULE 1 (see 0025): a new public table inherits Supabase's default
-- grants for anon and authenticated. Strip them first, or the live
-- assert_security_invariants() refuses the table. anon holds nothing.
-- authenticated gets a COLUMN-named SELECT (a column added later is withheld
-- until someone widens it) and COLUMN-named INSERT/UPDATE of exactly the
-- fields the user authors — id and the timestamps are the database's.
revoke all on public.saved_views from anon, authenticated;

alter table public.saved_views enable row level security;
alter table public.saved_views force row level security;

grant select (
  id, org_id, user_id, name, scope_type, building_id, owner_id,
  filters, is_active, created_at, updated_at
) on public.saved_views to authenticated;

grant insert (
  org_id, user_id, name, scope_type, building_id, owner_id, filters, is_active
) on public.saved_views to authenticated;

grant update (
  name, scope_type, building_id, owner_id, filters, is_active
) on public.saved_views to authenticated;

-- Whole-row, policy-governed, like notifications: deleting your own saved
-- view is the feature, and a DELETE policy fully narrows it.
grant delete on public.saved_views to authenticated;

grant all on public.saved_views to service_role;

-- ── policies: own-row on both sides, on the property ladder ──────────────────

-- Read: the caller's own scope rows in their own org, and nothing else — not a
-- colleague's, not a manager's, not another office's.
drop policy if exists saved_views_self_select on public.saved_views;
create policy saved_views_self_select on public.saved_views
  for select to authenticated
  using (
    user_id = auth.uid()
    and org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
  );

-- Insert: only a row addressed to yourself, in your own org, while you hold a
-- property role there. The parent checks restate that every reference stays
-- inside the org: a foreign key proves the building exists, not that it is
-- YOURS, and without app.parent_in_current_org a caller who learned another
-- office's building uuid could confirm it exists by saving a view against it.
drop policy if exists saved_views_self_insert on public.saved_views;
create policy saved_views_self_insert on public.saved_views
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and user_id = auth.uid()
    and app.has_product_role('property', 'staff')
    and app.parent_in_current_org('user', user_id)
    and app.parent_in_current_org('building', building_id)
    and app.parent_in_current_org('owner', owner_id)
  );

-- Update: narrowing, widening, renaming and activating land on the caller's
-- own rows and produce rows that are still the caller's own, with the same
-- parent restatement so an update cannot repoint a view across the fence.
drop policy if exists saved_views_self_update on public.saved_views;
create policy saved_views_self_update on public.saved_views
  for update to authenticated
  using (
    user_id = auth.uid()
    and org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
  )
  with check (
    user_id = auth.uid()
    and org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
    and app.parent_in_current_org('building', building_id)
    and app.parent_in_current_org('owner', owner_id)
  );

-- Delete: your own views only. A colleague's rows are invisible to the USING
-- clause, so a delete aimed at one matches zero rows rather than raising.
drop policy if exists saved_views_self_delete on public.saved_views;
create policy saved_views_self_delete on public.saved_views
  for delete to authenticated
  using (
    user_id = auth.uid()
    and org_id = app.current_org_id()
    and app.has_product_role('property', 'staff')
  );

-- Every migration from 0006 on ends here: forced RLS, a policy on every table,
-- no table-wide client write, no PUBLIC-executable definer function.
select public.assert_security_invariants();
