-- 0018_onboarding.sql
--
-- Step 6b, the first-run onboarding wizard (§8.14). Where the wizard's progress
-- lives. §8.14 is explicit: "saved after every step ... to the database, not
-- browser storage. He can close the browser at step 4 and resume at step 4
-- tomorrow." No column or table carried that before this migration. It goes on
-- the organizations row as a jsonb blob plus a completion stamp, rather than a
-- new table, because it is one small object per office that the owner reads and
-- writes and nobody else needs, exactly the shape §6 branding already has beside
-- it.
--
-- The office logo (§8.14 step 3) is NOT here: the public org-logos bucket is
-- owned by 0019_org_logo_storage.sql (the team/account-settings surface, §8.12),
-- which states outright that the wizard's logo step shares that same bucket and
-- key convention. Duplicating it here would be two migrations minting one bucket.
-- The wizard's uploadLogo action writes to that bucket at ${org_id}/logo.
--
-- MUST BE APPLIED TO LIVE. 0015/0016 are already live, so this follows them.
-- Idempotent: add-column-if-not-exists, additive column grants, and a coalescing
-- backfill. The session pooler is enough; it adds no type, function or relation
-- to public/app (the security invariants are untouched) and re-runs
-- public.assert_security_invariants() at the foot to prove it.
--
-- ── the two columns ──────────────────────────────────────────────────────────
--
--   onboarding_state        jsonb   the wizard's own progress: which step he is
--                                    on, the answers with no home of their own
--                                    (how many buildings, who owns them, which
--                                    steps he skipped, the ids of what got
--                                    created), and the dashboard-checklist
--                                    dismissal. Everything with a real home
--                                    (name, phone, colours, logo, the building,
--                                    the units) is written to its own column or
--                                    table as the step runs; this holds only the
--                                    rest.
--   onboarding_completed_at timestamptz  null until the wizard is finished. The
--                                    first-run test is exactly this being null:
--                                    a brand-new office lands in the wizard, a
--                                    set-up one never does.

alter table public.organizations
  add column if not exists onboarding_state jsonb not null default '{}'::jsonb;

alter table public.organizations
  add column if not exists onboarding_completed_at timestamptz;

-- ── the grants ───────────────────────────────────────────────────────────────
--
-- Read is on the member SELECT grant beside logo_url and primary_color: the
-- office's own setup state is the office's own, the same category §6 puts its
-- branding in, and organizations_member_select scopes the rows to the caller's
-- org so a landlord or tenant token reads none of it. These are additive column
-- grants; the existing grant list in 0006 is untouched, and `select *` still
-- fails on the commercial columns it never covered.
grant select (onboarding_state, onboarding_completed_at)
  on public.organizations to authenticated;

-- Write is owner-only, enforced by organizations_owner_update (can_write_shared
-- 'owner') exactly as the branding columns are. The wizard is a new-owner flow,
-- so nobody below owner ever needs to write these.
grant update (onboarding_state, onboarding_completed_at)
  on public.organizations to authenticated;

-- ── mark every existing office as already set up ─────────────────────────────
--
-- Every organisation that exists when this runs was configured by hand before
-- the wizard existed (the seeded demo among them), so none of them should be
-- dragged into a first-run flow. Stamp them complete. coalesce keeps it
-- idempotent, and in the PGlite test harness there are no organisations yet, so
-- it is a no-op there.
update public.organizations
   set onboarding_completed_at = coalesce(onboarding_completed_at, now());

-- Nothing above added a relation or definer function to public or app; the two
-- new columns sit on an existing table behind its existing policies. Re-running
-- the invariant check proves the onboarding work did not disturb it.
select public.assert_security_invariants();
