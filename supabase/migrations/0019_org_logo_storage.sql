-- 0019_org_logo_storage.sql
--
-- Step 6b, the organisation profile (§8.12) and white-labeling (§6): a place to
-- store the office's logo. §6 says the logo appears "in the sidebar, on both
-- portals, in email headers, and on every generated PDF" — several of those are
-- seen BEFORE anyone signs in (the login page renders the org's logo, and the
-- landlord/tenant portal invitation emails carry it), so unlike cheque images
-- this bucket is PUBLIC read. Writes are the org owner's alone, mirroring
-- organizations_owner_update: branding is the owner's surface (§2), not a
-- manager's, and not staff's.
--
-- No table, type or function is added in public or app, so the security
-- invariants are untouched; the file re-runs public.assert_security_invariants()
-- at the end to prove it.
--
-- MUST BE APPLIED TO LIVE. It is idempotent (bucket upsert, drop-then-create
-- policies) and is applied by the same packages/db migrate runner as 0003..0016.
-- It creates a row in storage.buckets and policies on storage.objects, so the
-- connection role must be able to manage the storage schema (the Supabase
-- `postgres` role can). It touches no type or function, so the session pooler is
-- sufficient; the direct 5432 connection is not required for this file.
--
-- Shared infrastructure: the onboarding wizard's logo step (§8.14 step 3) writes
-- to this same bucket by the same key convention. There is one logo per office.
--
-- ── the bucket ───────────────────────────────────────────────────────────────
--
--   id / name            org-logos
--   public               true             -- shown pre-auth on the login page and
--                                             in portal invitation emails (§6)
--   file_size_limit      2097152          -- 2 MiB; a logo is small, and the cap
--                                             is a security ceiling (§15)
--   allowed_mime_types   {image/png, image/jpeg, image/webp}
--                                          -- raster only; SVG is executable
--                                             markup and is never accepted
--
-- ── the object-key convention the policies enforce ──────────────────────────
--
--   ${org_id}/logo                        the single logo object for an office
--
-- The FIRST path segment is the org_id. Supabase Storage RLS cannot join an
-- object to a row, so isolation rides on this path convention, exactly as 0013's
-- cheque images do: (storage.foldername(name))[1] must equal app.current_org_id().
-- One office's object lives under its own org_id prefix, so an owner in office B
-- fails the equality on any A/... object and is refused INSERT, UPDATE and
-- DELETE. Public SELECT is deliberate — the logo is meant to be world-readable —
-- and carries no other office's data.

do $do$
begin
  if not exists (
    select 1 from information_schema.schemata where schema_name = 'storage'
  ) then
    raise notice
      '0017: storage schema absent (PGlite test harness); skipping bucket and policies.';
    return;
  end if;

  -- The public bucket, with the size and MIME ceilings enforced at the store
  -- itself as defence in depth behind the server action's own checks.
  execute $sql$
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('org-logos', 'org-logos', true, 2097152,
            array['image/png', 'image/jpeg', 'image/webp'])
    on conflict (id) do update
      set public             = excluded.public,
          file_size_limit    = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types
  $sql$;

  -- SELECT — world-readable. The logo is branding, not customer data, and it is
  -- rendered before sign-in (§6), so anon reads it too.
  execute 'drop policy if exists org_logos_public_select on storage.objects';
  execute $sql$
    create policy org_logos_public_select on storage.objects
      for select to anon, authenticated
      using (bucket_id = 'org-logos')
  $sql$;

  -- INSERT — the org owner, under their own org_id prefix only. Branding is the
  -- owner's surface (§2, §6): app.has_org_role('owner') is the org-wide owner
  -- role, the same test organizations_owner_update makes through can_write_shared.
  execute 'drop policy if exists org_logos_owner_insert on storage.objects';
  execute $sql$
    create policy org_logos_owner_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'org-logos'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and app.has_org_role('owner')
        and app.org_is_writable()
      )
  $sql$;

  -- UPDATE — the upsert path when the logo is replaced in place. Both the
  -- existing object and the incoming one sit under the owner's org prefix.
  execute 'drop policy if exists org_logos_owner_update on storage.objects';
  execute $sql$
    create policy org_logos_owner_update on storage.objects
      for update to authenticated
      using (
        bucket_id = 'org-logos'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and app.has_org_role('owner')
        and app.org_is_writable()
      )
      with check (
        bucket_id = 'org-logos'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and app.has_org_role('owner')
        and app.org_is_writable()
      )
  $sql$;

  -- DELETE — clearing the logo, own office only.
  execute 'drop policy if exists org_logos_owner_delete on storage.objects';
  execute $sql$
    create policy org_logos_owner_delete on storage.objects
      for delete to authenticated
      using (
        bucket_id = 'org-logos'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and app.has_org_role('owner')
        and app.org_is_writable()
      )
  $sql$;
end
$do$;

-- Nothing above added a relation or definer function to public or app, so this
-- still holds; re-running it proves the storage work did not disturb it.
select public.assert_security_invariants();
