-- Lucent Property — per-user theme preference (Phase-1 UX overhaul, item #3).
--
-- ── what this migration is ───────────────────────────────────────────────────
--
-- The palette used to be a browser preference only: a cookie, never the
-- database. The founder's overhaul makes it a PERSONAL preference that follows
-- the person to their next login and their next machine, exactly the way
-- users.language already does. So: one column on public.users, written by the
-- same self-scoped path language uses, mirrored to the lucent_theme cookie for
-- no-FOUC SSR. Portal users (landlords, tenants) have no users row by design
-- and stay cookie-only; nothing here touches them.
--
-- 'system' is the default and means "follow the operating system", which is
-- what every existing row gets backfilled to — indistinguishable from "never
-- chose", which is the truth for every user on the day this lands.
--
-- Idempotent like every migration here: add-column-if-not-exists (the inline
-- check constraint only applies when the column is actually created, so a
-- re-run is a clean no-op), and a column-level grant, which is additive.
-- Ends, like every migration from 0006 on, with assert_security_invariants().

alter table public.users
  add column if not exists theme text not null default 'system'
    check (theme in ('system', 'light', 'dark'));

-- 0006 gave users COLUMN-LEVEL update grants on purpose (id and org_id are the
-- identity and the org line, and stay off the list — see the note beside
-- users_self_update). Column grants are additive, so restating the new column
-- alone is idempotent and leaves the 0006 list untouched. Row scope is already
-- users_self_update (id = auth.uid()): a person writes their own theme and
-- nobody else's. select needs nothing: users carries a table-wide select grant.
grant update (theme) on public.users to authenticated;

-- Forced RLS everywhere, no table-wide client write grants, every definer
-- pinned — the standing invariants still hold with the new column in place.
select public.assert_security_invariants();
