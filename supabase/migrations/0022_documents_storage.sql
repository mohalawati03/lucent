-- 0022_documents_storage.sql
--
-- Step 10, expense invoice capture (§8.6) and the file-upload security floor
-- (§15). The documents TABLE, its RLS and the visibility guard already exist
-- (0004, 0006): metadata rows for contracts, IDs, invoices and photos, seeded
-- with no bytes behind them. What has never existed is the private Storage
-- BUCKET those rows point at — lib/storage/documents.ts signs against a bucket
-- named `documents`, and until now every signDocument() degraded to null because
-- no such bucket was defined. This migration creates that private bucket and the
-- object-level RLS that scopes it, so the office can store an expense invoice and
-- serve it back through short-lived signed URLs (§15), exactly as cheque images
-- work (0013).
--
-- MUST BE APPLIED TO LIVE. It is idempotent (bucket upsert, drop-then-create
-- policies) and applied by the same packages/db migrate runner. It creates
-- policies on storage.objects and a row in storage.buckets, so the connection
-- role must be able to manage the storage schema (the Supabase `postgres` role
-- can). It adds no type or function to public or app, so the security invariants
-- are untouched; the file re-runs public.assert_security_invariants() at the end
-- to prove it, and the session pooler is sufficient (no 5432 needed).
--
-- ── the bucket ───────────────────────────────────────────────────────────────
--
--   id / name            documents
--   public               false                       -- never world-readable (§15)
--   file_size_limit      5242880                      -- 5 MiB, mirrors MAX_IMAGE_BYTES
--   allowed_mime_types   {image/jpeg, application/pdf} -- a scanned invoice or the
--                                                         supplier's PDF; both are
--                                                         content-sniffed server-side
--
-- ── the object-key convention the policies enforce ──────────────────────────
--
--   ${org_id}/expense/${expense_id}/${uuid}.{jpg,pdf}   an expense invoice
--
-- documents.file_url stores this key prefixed with the bucket name
-- (`documents/${org_id}/...`), which the seed and lib/storage/documents.ts both
-- follow. The FIRST path segment is the org_id. Supabase Storage RLS cannot join
-- an object to a documents row, so isolation rides on this path convention:
-- (storage.foldername(name))[1] must equal app.current_org_id(). One office's
-- objects live under its own org_id prefix, and app.current_org_id() resolves
-- from the caller's own users row (0006), so a caller in office B is refused
-- SELECT/INSERT/UPDATE/DELETE on any A/... object.
--
-- ── who may touch an object ──────────────────────────────────────────────────
--
-- The documents TABLE is staff+ for select and insert (0006), so these object
-- policies match it: app.has_product_role('property','staff') plus the org
-- prefix. That is deliberately WIDER than the expenses table (manager+): the
-- bucket is shared document infrastructure, and the expense surface that writes
-- here today is itself manager-gated in the server action and the expenses RLS,
-- so an invoice is only ever written by a manager in practice while the bucket
-- stays reusable for future staff document uploads. Portal (tenant/owner) read
-- of shared documents through storage is a separate disclosure surface not
-- opened here; those callers continue to receive null from signDocument until a
-- later step grants them a scoped object-read policy, unchanged from today.
-- app.* helpers are SECURITY DEFINER and authenticated already holds execute on
-- them (0006); the policies fully-qualify the calls so they resolve regardless
-- of the storage API's search_path. Uploads and signed-URL minting both run
-- under the caller's session, never the service role (§14 rule 9).
--
-- The whole block is guarded on the storage schema existing: the packages/db
-- isolation suite applies every migration to PGlite, which has no storage
-- schema, so there the block is a no-op and the tests are undisturbed. All
-- storage DDL runs through EXECUTE so nothing is parsed against storage.* when
-- that schema is absent.

do $do$
begin
  if not exists (
    select 1 from information_schema.schemata where schema_name = 'storage'
  ) then
    raise notice
      '0022: storage schema absent (PGlite test harness); skipping bucket and policies.';
    return;
  end if;

  -- The private bucket, with the size and MIME ceilings enforced at the store
  -- itself as defence in depth behind the server action's own sniff and cap.
  execute $sql$
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('documents', 'documents', false, 5242880, array['image/jpeg', 'application/pdf'])
    on conflict (id) do update
      set public             = excluded.public,
          file_size_limit    = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types
  $sql$;

  -- SELECT — staff read only their own office's objects (backs signed-URL
  -- minting; a cross-org key returns no row and no URL is produced).
  execute 'drop policy if exists documents_objects_select on storage.objects';
  execute $sql$
    create policy documents_objects_select on storage.objects
      for select to authenticated
      using (
        bucket_id = 'documents'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and app.has_product_role('property', 'staff')
      )
  $sql$;

  -- INSERT — staff may write only under their own org_id prefix.
  execute 'drop policy if exists documents_objects_insert on storage.objects';
  execute $sql$
    create policy documents_objects_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'documents'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and app.has_product_role('property', 'staff')
      )
  $sql$;

  -- UPDATE — the replace-in-place path. Both the existing object (USING) and the
  -- incoming one (WITH CHECK) must sit under the caller's org prefix.
  execute 'drop policy if exists documents_objects_update on storage.objects';
  execute $sql$
    create policy documents_objects_update on storage.objects
      for update to authenticated
      using (
        bucket_id = 'documents'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and app.has_product_role('property', 'staff')
      )
      with check (
        bucket_id = 'documents'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and app.has_product_role('property', 'staff')
      )
  $sql$;

  -- DELETE — cleaning up an object after a failed attachment or a replaced
  -- invoice, own office only.
  execute 'drop policy if exists documents_objects_delete on storage.objects';
  execute $sql$
    create policy documents_objects_delete on storage.objects
      for delete to authenticated
      using (
        bucket_id = 'documents'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and app.has_product_role('property', 'staff')
      )
  $sql$;
end
$do$;

-- Nothing above added a relation or definer function to public or app, so this
-- still holds; re-running it proves the storage work did not disturb it.
select public.assert_security_invariants();
