-- Lucent Property — per-user dashboard layout (UI redesign §8).
--
-- ── what this migration is ───────────────────────────────────────────────────
--
-- The redesign gives the dashboard customisation: show or hide widgets and
-- reorder them by drag, "saved per user". A layout that resets on every reload
-- is a feature nobody uses, so it lives here rather than in component state —
-- and it follows the person to their next machine, exactly the way
-- users.language and users.theme already do.
--
-- ONE COLUMN, not a table. The alternative was a widget row per user per
-- widget, which buys nothing: the whole layout is read and written as a single
-- unit, on one screen, by its owner alone. A jsonb document is the honest shape
-- for an opaque per-user preference blob, and it costs no policies, no indexes
-- and no new catalogue entry.
--
-- '{}' is the default and means "never customised", which is the truth for
-- every existing row on the day this lands and stays the truth for the majority
-- who never open the Customise control (§8: sensible defaults mean most users
-- never open it). The APP owns the document's shape — order, hidden, sizes —
-- and must treat any missing or unrecognised key as "use the default", so a
-- layout saved by a later version can never break an earlier render.
--
-- Deliberately NOT its own writability rule: users_self_update already gates on
-- app.org_is_writable(), so a read-only office (§11, unpaid subscription) cannot
-- reorder its dashboard — the same constraint theme and language already carry
-- through that policy. Consistent with its neighbours beats a special case.
--
-- Idempotent like every migration here: add-column-if-not-exists (a re-run is a
-- clean no-op) and a column-level grant, which is additive. Ends, like every
-- migration from 0006 on, with assert_security_invariants().

alter table public.users
  add column if not exists dashboard_layout jsonb not null default '{}'::jsonb;

-- 0006 gave users COLUMN-LEVEL update grants on purpose (id and org_id are the
-- identity and the org line, and stay off the list — see the note beside
-- users_self_update). Column grants are additive, so restating the new column
-- alone is idempotent and leaves the 0006 and 0030 lists untouched. Row scope is
-- already users_self_update (id = auth.uid()): a person writes their own layout
-- and nobody else's. select needs nothing: users carries a table-wide select
-- grant.
grant update (dashboard_layout) on public.users to authenticated;

-- Forced RLS everywhere, no table-wide client write grants, every definer
-- pinned — the standing invariants still hold with the new column in place.
select public.assert_security_invariants();
