-- 0013_cheque_image_storage.sql
--
-- Step 4, cheque image capture (§8.2) and the file-upload security floor (§15).
-- This adds a PRIVATE Supabase Storage bucket for cheque images and the
-- object-level RLS that scopes it, so the management UI can store a photo of a
-- cheque and serve it back through short-lived signed URLs. No table, type or
-- function is added in public or app, so the security invariants are untouched;
-- the file re-runs public.assert_security_invariants() at the end to prove it.
--
-- MUST BE APPLIED TO LIVE. It is idempotent (bucket upsert, drop-then-create
-- policies) and is applied by the same packages/db migrate runner as 0003..0011.
-- It creates policies on storage.objects and a row in storage.buckets, so the
-- connection role must be able to manage the storage schema (the Supabase
-- `postgres` role can). It touches no type or function, so the session pooler is
-- sufficient here; the direct 5432 connection is not required for this file.
--
-- ── the bucket ───────────────────────────────────────────────────────────────
--
--   id / name            cheque-images
--   public               false            -- never world-readable (§15)
--   file_size_limit      5242880          -- 5 MiB hard ceiling, mirrors
--                                            MAX_IMAGE_BYTES in lib/storage
--   allowed_mime_types   {image/jpeg}     -- the only type the client emits and
--                                            the only one the server sniffs to
--
-- ── the object-key convention the policies enforce ──────────────────────────
--
--   ${org_id}/${cheque_id}/full.jpg       the compressed full image
--   ${org_id}/${cheque_id}/thumb.jpg      the list thumbnail
--
-- The FIRST path segment is the org_id. Supabase Storage RLS cannot join an
-- object to a cheque row, so isolation rides on this path convention:
-- (storage.foldername(name))[1] must equal app.current_org_id(). One office's
-- objects live under its own org_id prefix and app.current_org_id() resolves
-- from the caller's own users row (0006), so a manager in office B — whose
-- current_org_id is B — fails the equality on any A/... object and is refused
-- SELECT, INSERT, UPDATE and DELETE. cheques.image_url stores the full key; the
-- thumb key is derived from it (lib/storage/limits.ts).
--
-- ── who may touch an object ──────────────────────────────────────────────────
--
-- The cheque surface is manager+ after 0011 (staff hold no SELECT on cheques),
-- so every storage policy below additionally requires
-- app.has_product_role('property','manager'). Both app.* helpers are SECURITY
-- DEFINER and authenticated already holds usage on schema app and execute on
-- them (0006), and the policies fully-qualify the calls, so they resolve
-- regardless of the storage API's search_path. Uploads and signed-URL minting
-- both run under the caller's session in the server action / server component,
-- never the service role (§14 rule 9).
--
-- The whole block is guarded on the storage schema existing: the packages/db
-- isolation suite applies every migration to PGlite, which has no storage
-- schema, so there the block is a no-op and the 666 tests are undisturbed. All
-- storage DDL runs through EXECUTE so nothing in this file is parsed against
-- storage.* when that schema is absent.

do $do$
begin
  if not exists (
    select 1 from information_schema.schemata where schema_name = 'storage'
  ) then
    raise notice
      '0013: storage schema absent (PGlite test harness); skipping bucket and policies.';
    return;
  end if;

  -- The private bucket, with the size and MIME ceilings enforced at the store
  -- itself as defence in depth behind the server action's own checks.
  execute $sql$
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('cheque-images', 'cheque-images', false, 5242880, array['image/jpeg'])
    on conflict (id) do update
      set public             = excluded.public,
          file_size_limit    = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types
  $sql$;

  -- SELECT — a manager reads only their own office's objects (backs signed-URL
  -- minting; a cross-org key returns no row and no URL is produced).
  execute 'drop policy if exists cheque_images_select on storage.objects';
  execute $sql$
    create policy cheque_images_select on storage.objects
      for select to authenticated
      using (
        bucket_id = 'cheque-images'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and app.has_product_role('property', 'manager')
      )
  $sql$;

  -- INSERT — a manager may write only under their own org_id prefix.
  execute 'drop policy if exists cheque_images_insert on storage.objects';
  execute $sql$
    create policy cheque_images_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'cheque-images'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and app.has_product_role('property', 'manager')
      )
  $sql$;

  -- UPDATE — the upsert path when a cheque's image is replaced in place. Both
  -- the existing object (USING) and the incoming one (WITH CHECK) must sit under
  -- the caller's org prefix.
  execute 'drop policy if exists cheque_images_update on storage.objects';
  execute $sql$
    create policy cheque_images_update on storage.objects
      for update to authenticated
      using (
        bucket_id = 'cheque-images'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and app.has_product_role('property', 'manager')
      )
      with check (
        bucket_id = 'cheque-images'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and app.has_product_role('property', 'manager')
      )
  $sql$;

  -- DELETE — removing an image to reclaim quota, own office only.
  execute 'drop policy if exists cheque_images_delete on storage.objects';
  execute $sql$
    create policy cheque_images_delete on storage.objects
      for delete to authenticated
      using (
        bucket_id = 'cheque-images'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and app.has_product_role('property', 'manager')
      )
  $sql$;
end
$do$;

-- Nothing above added a relation or definer function to public or app, so this
-- still holds; re-running it proves the storage work did not disturb it.
select public.assert_security_invariants();
