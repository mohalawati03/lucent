-- Lucent Property — a wide (horizontal) logo per organisation (founder note
-- 48: the office's horizontal lockup at the head of the EXPANDED sidebar,
-- while the square mark keeps the collapsed rail).
--
-- ── what this migration is ───────────────────────────────────────────────────
--
-- public.organizations has carried logo_url since 0003: the square mark drawn
-- on the collapsed rail, the login page, both portals and every PDF. The
-- EXPANDED rail is a different canvas — wide and shallow — and most offices
-- own a horizontal lockup drawn for exactly that shape, which a square crop
-- serves badly. So the lockup is its own OPTIONAL asset: logo_wide_url,
-- consulted only at the expanded rail's head (org-mark.tsx decides), never
-- required anywhere. NULL means "no lockup" — the square mark and the
-- office's name stand, exactly as before — and NULL is what every existing
-- row keeps, so nothing changes on deploy.
--
-- Plain text, no shape check: unlike a brand colour there is no one grammar a
-- storage URL must fit, and the value is only ever written by the branding
-- action, which uploads to the org-logos bucket (0019) under the office's own
-- prefix and stores the public URL it got back. The 0019 storage policies key
-- on the FIRST path segment being the org id, so the ${org_id}/logo-wide
-- object rides them unchanged — no storage work belongs here.
--
-- The grants mirror background_color's from 0037: SELECT for every
-- authenticated member — branding cascades to everyone in the org, tenant and
-- owner portals included, which is the §6 invariant — and UPDATE on the column
-- list, where organizations_owner_update still decides WHO may write it (the
-- org owner alone). Nothing here widens who writes the row; it adds one
-- cosmetic column to a list that was already column-scoped on purpose.
--
-- Idempotent like every migration here: add-column-if-not-exists, a comment,
-- and additive column grants, all safe to re-run. Ends, like every migration
-- from 0006 on, with assert_security_invariants().

alter table public.organizations
  add column if not exists logo_wide_url text;

comment on column public.organizations.logo_wide_url is
  'Public storage URL of the office''s wide (horizontal) logo lockup, shown '
  'at the head of the expanded sidebar in place of mark-plus-name. NULL = no '
  'lockup: the square logo_url mark and the office name stand instead.';

-- Additive, and deliberately restating only the new column: the 0006 lists are
-- left exactly as they are. It joins the public-branding half of the row — the
-- half a tenant may read — never the commercial half.
grant select (logo_wide_url) on public.organizations to authenticated;
grant update (logo_wide_url) on public.organizations to authenticated;

-- Forced RLS everywhere, no table-wide client write grants, every definer
-- pinned — the standing invariants still hold with the new column in place.
select public.assert_security_invariants();
