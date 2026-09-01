-- Lucent Property — a white-label background colour per organisation (founder
-- note 30: "changing the BACKGROUND color should also be possible, to match
-- other brands' white-label too — maybe they dont want beige/wool background").
--
-- ── what this migration is ───────────────────────────────────────────────────
--
-- public.organizations has carried primary_color and accent_color since 0003,
-- and §6 turns them into the whole workspace's palette on every request. The
-- GROUND those colours sit on — the warm wool canvas — was the one surface an
-- office could not make its own: a brand whose identity is cool grey, or pale
-- blue, wore Lucent's beige under everything. background_color completes the
-- white-label: the light palette's canvas, chosen by the office.
--
-- NULL means "Lucent's default ground" (the wool, --canvas in globals.css), and
-- it is the value every existing row keeps, so nothing repaints on deploy. The
-- same check as the two sibling colours: a six-digit hex or nothing, because
-- that is the one form the picker emits and contrast.ts can measure. The app
-- never trusts the stored hex raw — resolveCanvasTheme() walks it along its own
-- lightness axis until the workspace's text rungs still read on it, exactly as
-- the primary is walked before it becomes a button.
--
-- The grants mirror primary_color's exactly (0006): SELECT for every
-- authenticated member — branding cascades to everyone in the org, tenant and
-- owner portals included, which is the §6 invariant — and UPDATE on the column
-- list, where organizations_owner_update still decides WHO may write it (the
-- org owner alone; tenants never see a branding control). Nothing here widens
-- who writes the row; it adds one cosmetic column to a list that was already
-- column-scoped on purpose.
--
-- Idempotent like every migration here: add-column-if-not-exists (the inline
-- check only binds when the column is actually created, so a re-run is a clean
-- no-op), a comment, and additive column grants. Ends, like every migration
-- from 0006 on, with assert_security_invariants().

alter table public.organizations
  add column if not exists background_color text
    check (background_color is null or background_color ~ '^#[0-9a-fA-F]{6}$');

comment on column public.organizations.background_color is
  'White-label canvas colour for the light palette, six-digit hex. NULL = the '
  'Lucent default ground. The app contrast-fits it per palette before painting '
  '(resolveCanvasTheme), so a stored value is a request, not a promise.';

-- Additive, and deliberately restating only the new column: the 0006 lists are
-- left exactly as they are. It joins the public-branding half of the row — the
-- half a tenant may read — never the commercial half.
grant select (background_color) on public.organizations to authenticated;
grant update (background_color) on public.organizations to authenticated;

-- Forced RLS everywhere, no table-wide client write grants, every definer
-- pinned — the standing invariants still hold with the new column in place.
select public.assert_security_invariants();
