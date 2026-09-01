-- Lucent Property — a person's name in both languages (Figma redesign, header).
--
-- ── what this migration is ───────────────────────────────────────────────────
--
-- public.organizations has carried name_en and name_ar since 0003, so an office
-- is named correctly in whichever language the reader chose. A PERSON was not:
-- public.users has a single `name`, and the seeded demo rows store the Arabic
-- form for the Arabic-speaking staff. So the workspace greeted an English
-- reader with "Hello, ناصر العامري!" — half the sentence in the other script,
-- which is exactly the mixed-script problem the bilingual-first rule exists to
-- prevent.
--
-- `name` keeps its meaning and stays required: it is the person's name in the
-- Latin script, the one that goes on an English screen, a PDF letterhead and an
-- invoice. `name_ar` is OPTIONAL and additive: when it is present an Arabic
-- surface uses it, and when it is null every surface falls back to `name`,
-- which is exactly today's behaviour. No existing row becomes invalid and no
-- caller has to change to keep working.
--
-- The column grant matches `name`'s (0006): a person edits their own row under
-- users_self_update, and a manager edits their team's under the policies that
-- already govern this table. Nothing here widens who may write to a user row —
-- it adds one more field to a list that was already column-scoped on purpose.
--
-- Idempotent like every migration here: add-column-if-not-exists (the inline
-- check only binds when the column is actually created, so a re-run is a clean
-- no-op) and an additive column grant. Ends, like every migration from 0006 on,
-- with assert_security_invariants().

alter table public.users
  add column if not exists name_ar text
    check (name_ar is null or char_length(name_ar) between 1 and 200);

-- Additive, and deliberately restating only the new column: the 0006 list
-- (name, phone, email, language, avatar_url, last_seen_at, is_active,
-- updated_at) is left exactly as it is. id and org_id stay off every list,
-- because they are the identity and the org line and are never chosen by a
-- client.
grant update (name_ar) on public.users to authenticated;

-- Forced RLS everywhere, no table-wide client write grants, every definer
-- pinned — the standing invariants still hold with the new column in place.
select public.assert_security_invariants();
