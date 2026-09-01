-- ═══════════════════════════════════════════════════════════════════════════
--  0025 — DAY-90 REFERRAL / NPS  (§8.17, step 12)
--
--  At day 90 (org age >= 90 days), and at most once per YEAR, the product asks
--  ONE quiet, dismissible question on the dashboard: "How likely are you to
--  recommend Lucent to another office?" on a 0–10 scale.
--
--    · 9–10  → thank them, then ask ONLY "would you be a reference?" (would_reference)
--    · 7–8   → a simple thanks, nothing more
--    · 0–6   → no ask; a "what would improve it?" field, routed to the founder (feedback)
--
--  Every answer, and every quiet dismissal, is one row here. The row is the
--  user's OWN feedback to Lucent-the-platform, so it is own-row on both sides:
--  a user reads and writes only their own responses, in their own org, and
--  nobody — not a colleague, not a manager, not another office — reads it. The
--  future platform-admin surface (step 13) reads these under service_role.
--
--  This table carries no financial effect and no PII: a score, two optional
--  free-text/boolean follow-ups the user authored about themselves, and three
--  timestamps. It is deliberately NOT gated on app.org_is_writable(): the
--  response is the individual's own feedback to the vendor, not a mutation of
--  the office's business records that §11 freezes in read_only, so a churning
--  office's user can still tell Lucent why. (Modelled on the notifications and
--  internal_notes own-row blocks in 0006_rls.sql.)
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.nps_responses (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  user_id         uuid not null references public.users(id) on delete cascade,

  -- null while the prompt was dismissed unanswered; 0–10 once answered.
  score           smallint check (score is null or (score between 0 and 10)),
  -- asked ONLY when score is 9–10 (§8.17). null otherwise.
  would_reference boolean,
  -- captured ONLY when score is 0–6 (§8.17), the "what would improve it?" note
  -- routed to the founder. null otherwise.
  feedback        text,

  -- when the prompt was surfaced / acted on, and the branch it took.
  shown_at        timestamptz not null default now(),
  answered_at     timestamptz,
  dismissed_at    timestamptz,
  created_at      timestamptz not null default now()
);

-- The eligibility read (once per year) is (user_id, created_at desc); the org
-- scope rides along so a foreign session's predicate never even indexes here.
create index if not exists nps_responses_user_recent_idx
  on public.nps_responses (org_id, user_id, created_at desc);

-- ── grants: revoke the inherited default BEFORE granting anything back ────────
--
-- HARD RULE 1: a new public table inherits Supabase's default grants for anon
-- and authenticated. Strip them first, or the live assert_security_invariants()
-- refuses the table (PGlite has no such defaults, so its tests never catch a
-- missing revoke). anon holds nothing. authenticated gets a COLUMN-named SELECT
-- (so a column added later is withheld until someone widens it, rather than
-- silently adopted) and COLUMN-named INSERT/UPDATE of exactly the fields the
-- user authors — never a table-wide write, which no policy could narrow.
revoke all on public.nps_responses from anon, authenticated;

alter table public.nps_responses enable row level security;
alter table public.nps_responses force row level security;

grant select (
  id, org_id, user_id, score, would_reference, feedback,
  shown_at, answered_at, dismissed_at, created_at
) on public.nps_responses to authenticated;

grant insert (
  org_id, user_id, score, would_reference, feedback, answered_at, dismissed_at
) on public.nps_responses to authenticated;

grant update (
  score, would_reference, feedback, answered_at, dismissed_at
) on public.nps_responses to authenticated;

grant all on public.nps_responses to service_role;

-- ── policies: own-row on both sides ──────────────────────────────────────────
--
-- Read: the caller's own responses in their own org, and nothing else. Not a
-- colleague's, not a manager's, not another office's — the score and the note
-- are between the one user and Lucent.
drop policy if exists nps_self_select on public.nps_responses;
create policy nps_self_select on public.nps_responses
  for select to authenticated
  using (user_id = auth.uid() and org_id = app.current_org_id());

-- Insert: only a row addressed to yourself, in your own org, and only while you
-- are a member of it. app.parent_in_current_org('user', user_id) restates that
-- the addressee is a real user of this org, mirroring notifications_member_insert.
drop policy if exists nps_self_insert on public.nps_responses;
create policy nps_self_insert on public.nps_responses
  for insert to authenticated
  with check (
    org_id = app.current_org_id()
    and app.is_org_member()
    and user_id = auth.uid()
    and app.parent_in_current_org('user', user_id)
  );

-- Update: the follow-up (would_reference for a promoter, feedback for a
-- detractor) lands on the same row the score was written to, still own-row on
-- both the visibility and the resulting row.
drop policy if exists nps_self_update on public.nps_responses;
create policy nps_self_update on public.nps_responses
  for update to authenticated
  using (user_id = auth.uid() and org_id = app.current_org_id())
  with check (user_id = auth.uid() and org_id = app.current_org_id());

-- ── eligibility (the once-a-year, day-90 gate) ───────────────────────────────
--
-- One SECURITY DEFINER read that answers only about the caller: is their org at
-- least 90 days old (§8.17), and has this user NOT already responded in the last
-- 365 days? It derives both the org and the user from auth.uid(), so it can
-- never be steered to answer about anyone else — it takes no argument at all,
-- which also keeps it out of the id-taking-function probe in the catalogue.
-- search_path is pinned and the objects are fully qualified (HARD RULE 4).
create or replace function public.nps_prompt_eligible()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select
    exists (
      select 1
        from public.users u
        join public.organizations o on o.id = u.org_id
       where u.id = auth.uid()
         and u.is_active
         and o.created_at <= now() - interval '90 days'
    )
    and not exists (
      select 1
        from public.nps_responses r
       where r.user_id = auth.uid()
         and r.created_at > now() - interval '365 days'
    );
$fn$;

-- A definer function is created with PUBLIC execute by default, which offers the
-- owner's rights to every role including anon. Strip it, then grant exactly the
-- two roles that call it: the office session, and the service role for step 13.
revoke all on function public.nps_prompt_eligible() from public, anon;
grant execute on function public.nps_prompt_eligible() to authenticated, service_role;

-- Every migration from 0006 on ends here: forced RLS, a policy on every table,
-- no table-wide client write, no PUBLIC-executable definer function.
select public.assert_security_invariants();
