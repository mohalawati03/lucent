-- Lucent Property: civil-ID duplicate detection for the role that runs imports.
--
-- The bug this closes (a hard §8.10 requirement that silently no-ops):
--
-- Bulk onboarding is a STAFF task, and the import's civil-ID duplicate check
-- read its dedupe set from owners_sensitive / tenants_sensitive. Those two views
-- are manager-gated (§15), so they return a staff token ZERO rows. A staff
-- import of an owner whose civil_id already exists therefore showed a clean
-- preview and committed a duplicate. There is also no unique index to backstop
-- it, and there cannot usefully be a bare one: civil_id is nullable (a company
-- owner has none), and one natural person may legitimately be both an owner and
-- a tenant, so the rule is not "civil_id is globally unique" but "not already
-- used by a NON-DELETED row of the SAME KIND in the SAME ORG". That is what this
-- function answers, without ever revealing whose record holds the number.
--
-- Shape and grants match every definer in 0006: security definer so a staff
-- caller can ask a question the manager-gated views will not answer, org-scoped
-- through app.current_org_id() (which reads the real caller's session even
-- inside a definer body, because auth.uid() is session-level), search_path
-- pinned so the caller cannot choose which `owners` it reads, and PUBLIC execute
-- revoked before authenticated is granted. The revoke is not optional: the blanket
-- `grant execute on all functions in schema app to authenticated` in 0006 does
-- not reach a function created after it, but `create function`'s own default
-- grants EXECUTE to PUBLIC, and assert_security_invariants() at the foot of this
-- file fails the migration if PUBLIC keeps it (which is the check working).
--
-- It lives in PUBLIC, not app, on purpose. The client reaches it through the
-- Data API (supabase.rpc), and the API exposes public but not app. `app` is the
-- schema of RLS-internal authorization helpers that six audit rounds kept OFF
-- the REST surface precisely so a client cannot call them directly with chosen
-- arguments (R4-9, R5-4 were exactly that shape). Exposing the whole `app`
-- schema to reach one function would put every helper back within a POST of any
-- token. A single public definer, org-scoped and revealing only a boolean, does
-- not widen that surface.
--
-- Comparison mirrors the app's norm() (trim, lowercase, collapse internal
-- whitespace) so a match here corresponds exactly to a match in the validator's
-- in-file dedupe key. A null or blank civil_id is never "in use": company owners
-- carry none, and an incomplete key must never collide.

create or replace function public.civil_id_in_use(p_kind text, p_civil_id text)
  returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select case
    when p_civil_id is null or btrim(p_civil_id) = '' then false
    when p_kind = 'owner' then exists (
      select 1
        from public.owners o
       where o.org_id = app.current_org_id()
         and o.deleted_at is null
         and lower(btrim(regexp_replace(o.civil_id, '\s+', ' ', 'g')))
             = lower(btrim(regexp_replace(p_civil_id, '\s+', ' ', 'g')))
    )
    when p_kind = 'tenant' then exists (
      select 1
        from public.tenants t
       where t.org_id = app.current_org_id()
         and t.deleted_at is null
         and lower(btrim(regexp_replace(t.civil_id, '\s+', ' ', 'g')))
             = lower(btrim(regexp_replace(p_civil_id, '\s+', ' ', 'g')))
    )
    else false
  end
$fn$;

revoke all on function public.civil_id_in_use(text, text) from public;
grant execute on function public.civil_id_in_use(text, text) to authenticated, service_role;

-- Re-run 0006's whole self-check with this function in the catalogue: it asserts,
-- among the rest, that no security-definer function in `app` or `public` is still
-- executable by PUBLIC. If the revoke above were missing this call fails the
-- migration here rather than shipping an escalation.
select public.assert_security_invariants();
